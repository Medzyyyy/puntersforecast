import type { Team, Match } from "@shared/schema";
import type { ESPNTeamInfo } from "./services/espn-news";
import type { InjuryReport } from "./services/espn-injuries";

interface TeamAnalytics {
  teamName: string;
  offensiveRating: number; // 0-100
  defensiveRating: number; // 0-100
  recentFormScore: number; // 0-100
  injuryImpact: number; // 0-100 (100 = no injuries, 0 = devastated)
  homeAdvantage: number; // 0-15 (bonus for home team)
  restAdvantage: number; // -10 to +10 (based on days rest difference)
  h2hRecord: number; // -20 to +20 (historical head-to-head advantage)
}

interface AnalyticsResult {
  homeWinProbability: number; // 0-100
  awayWinProbability: number; // 0-100
  drawProbability: number; // 0-100 (EPL only)
  confidence: "very_low" | "low" | "moderate" | "high" | "very_high";
  keyFactors: string[];
  homeAnalytics: TeamAnalytics;
  awayAnalytics: TeamAnalytics;
  recommendation: "HOME" | "AWAY" | "DRAW";
  marketComparison?: {
    ourPick: "HOME" | "AWAY" | "DRAW";
    marketFavorite: "HOME" | "AWAY" | "DRAW";
    disagrees: boolean;
    reason?: string;
  };
}

/**
 * Calculate offensive rating based on available data
 */
function calculateOffensiveRating(
  teamInfo: any,
  recentResults: any[],
  league: string
): number {
  let rating = 50; // baseline

  // From SportsDB team info (has win/loss/draw counts, founded year, etc)
  if (teamInfo) {
    // League position/standing (if available in description)
    const standing = teamInfo.standing;
    if (standing) {
      // Higher standing = better offense assumed
      const standingBonus = Math.max(0, 20 - parseInt(standing)) * 2;
      rating += standingBonus;
    }
  }

  // Recent results - analyze scoring trends
  if (recentResults && recentResults.length > 0) {
    const totalGoals = recentResults.reduce((sum, game) => {
      // Game format varies, try to extract goals scored
      const homeScore = parseInt(game.homeScore || "0");
      const awayScore = parseInt(game.awayScore || "0");
      
      // Determine if this team was home or away
      const isHome = game.homeTeam?.includes(teamInfo?.name?.substring(0, 8));
      const goalsScored = isHome ? homeScore : awayScore;
      
      return sum + goalsScored;
    }, 0);
    
    const avgGoals = totalGoals / recentResults.length;
    
    if (league === "NBA") {
      // NBA: 110+ PPG is excellent, 100-110 good, <95 poor
      rating += (avgGoals - 105) * 0.5;
    } else {
      // EPL: 2+ GPG is excellent, 1.5 good, <1 poor
      rating += (avgGoals - 1.5) * 20;
    }
  }

  return Math.max(0, Math.min(100, rating));
}

/**
 * Calculate defensive rating based on available data
 */
function calculateDefensiveRating(
  teamInfo: any,
  recentResults: any[],
  league: string
): number {
  let rating = 50; // baseline

  // Analyze goals/points conceded in recent games
  if (recentResults && recentResults.length > 0) {
    const totalConceded = recentResults.reduce((sum, game) => {
      const homeScore = parseInt(game.homeScore || "0");
      const awayScore = parseInt(game.awayScore || "0");
      
      const isHome = game.homeTeam?.includes(teamInfo?.name?.substring(0, 8));
      const goalsConceded = isHome ? awayScore : homeScore;
      
      return sum + goalsConceded;
    }, 0);
    
    const avgConceded = totalConceded / recentResults.length;
    
    if (league === "NBA") {
      // NBA: <100 PPG conceded is excellent, 100-110 average, >115 poor
      rating += (105 - avgConceded) * 0.5;
    } else {
      // EPL: <1 GPG conceded excellent, 1-1.5 good, >2 poor
      rating += (1.5 - avgConceded) * 20;
    }
  }

  return Math.max(0, Math.min(100, rating));
}

/**
 * Calculate recent form score (last 5 games)
 */
function calculateRecentForm(recentResults: any[], teamName: string): number {
  if (!recentResults || recentResults.length === 0) return 50;

  let points = 0;
  let gamesAnalyzed = 0;

  for (const game of recentResults) {
    const homeScore = parseInt(game.homeScore || "0");
    const awayScore = parseInt(game.awayScore || "0");
    
    const isHome = game.homeTeam?.includes(teamName?.substring(0, 8));
    const teamScore = isHome ? homeScore : awayScore;
    const oppScore = isHome ? awayScore : homeScore;

    if (teamScore > oppScore) {
      points += 20; // Win
    } else if (teamScore === oppScore) {
      points += 10; // Draw
    }
    // Loss = 0 points

    gamesAnalyzed++;
  }

  return gamesAnalyzed > 0 ? (points / gamesAnalyzed) * 5 : 50;
}

/**
 * Calculate injury impact (100 = healthy, 0 = devastated)
 */
function calculateInjuryImpact(
  injuries: InjuryReport[],
  teamName: string,
  roster: string
): number {
  if (!injuries || injuries.length === 0) return 100;

  const teamInjuries = injuries.filter(
    (inj) => inj.teamName?.toLowerCase().includes(teamName.toLowerCase())
  );

  if (teamInjuries.length === 0) return 100;

  let impact = 100;

  for (const injury of teamInjuries) {
    // OUT = severe impact, Day-to-Day = moderate, Questionable = minor
    if (injury.status === "OUT" || injury.status === "Out") {
      // Check if it's a starter/key player
      const isKeyPlayer = roster?.toLowerCase().includes(injury.playerName?.toLowerCase());
      impact -= isKeyPlayer ? 15 : 8;
    } else if (injury.status?.includes("Day-To-Day") || injury.status?.includes("Doubtful")) {
      impact -= 5;
    } else if (injury.status?.includes("Questionable")) {
      impact -= 3;
    }
  }

  return Math.max(0, impact);
}

/**
 * Calculate head-to-head advantage (-20 to +20)
 */
function calculateH2HAdvantage(
  historicalMatchups: any[],
  homeTeamId: string,
  awayTeamId: string
): { homeAdvantage: number; awayAdvantage: number } {
  if (!historicalMatchups || historicalMatchups.length === 0) {
    return { homeAdvantage: 0, awayAdvantage: 0 };
  }

  let homeWins = 0;
  let awayWins = 0;

  for (const game of historicalMatchups) {
    if (game.winnerId === homeTeamId) homeWins++;
    if (game.winnerId === awayTeamId) awayWins++;
  }

  const totalGames = historicalMatchups.length;
  const homeWinRate = homeWins / totalGames;
  const awayWinRate = awayWins / totalGames;

  return {
    homeAdvantage: (homeWinRate - 0.5) * 40, // -20 to +20
    awayAdvantage: (awayWinRate - 0.5) * 40,
  };
}

/**
 * Main analytics engine - calculates win probabilities from multiple factors
 */
export function calculateWinProbability(params: {
  match: Match;
  homeTeam: Team;
  awayTeam: Team;
  homeTeamInfo: any;
  awayTeamInfo: any;
  homeRecentResults: any[];
  awayRecentResults: any[];
  injuries: InjuryReport[];
  homeRoster: string;
  awayRoster: string;
  historicalMatchups: any[];
  homeESPNInfo: ESPNTeamInfo | null;
  awayESPNInfo: ESPNTeamInfo | null;
  oddsData: any;
}): AnalyticsResult {
  const {
    match,
    homeTeam,
    awayTeam,
    homeTeamInfo,
    awayTeamInfo,
    homeRecentResults,
    awayRecentResults,
    injuries,
    homeRoster,
    awayRoster,
    historicalMatchups,
    homeESPNInfo,
    awayESPNInfo,
    oddsData,
  } = params;

  console.log(`[ANALYTICS] Calculating win probability for ${homeTeam.name} vs ${awayTeam.name}`);

  // Calculate individual team analytics
  const homeAnalytics: TeamAnalytics = {
    teamName: homeTeam.name,
    offensiveRating: calculateOffensiveRating(homeTeamInfo, homeRecentResults, match.league),
    defensiveRating: calculateDefensiveRating(homeTeamInfo, homeRecentResults, match.league),
    recentFormScore: calculateRecentForm(homeRecentResults, homeTeam.name),
    injuryImpact: calculateInjuryImpact(injuries, homeTeam.name, homeRoster),
    homeAdvantage: match.league === "NBA" ? 6 : 8, // Home court/field advantage
    restAdvantage: 0, // TODO: Calculate from schedule data
    h2hRecord: 0, // Will be calculated
  };

  const awayAnalytics: TeamAnalytics = {
    teamName: awayTeam.name,
    offensiveRating: calculateOffensiveRating(awayTeamInfo, awayRecentResults, match.league),
    defensiveRating: calculateDefensiveRating(awayTeamInfo, awayRecentResults, match.league),
    recentFormScore: calculateRecentForm(awayRecentResults, awayTeam.name),
    injuryImpact: calculateInjuryImpact(injuries, awayTeam.name, awayRoster),
    homeAdvantage: 0,
    restAdvantage: 0,
    h2hRecord: 0,
  };

  // Calculate H2H advantages
  const h2h = calculateH2HAdvantage(historicalMatchups, homeTeam.id, awayTeam.id);
  homeAnalytics.h2hRecord = h2h.homeAdvantage;
  awayAnalytics.h2hRecord = h2h.awayAdvantage;

  // Calculate composite scores (weighted sum)
  const homeScore =
    homeAnalytics.offensiveRating * 0.25 +
    homeAnalytics.defensiveRating * 0.25 +
    homeAnalytics.recentFormScore * 0.20 +
    homeAnalytics.injuryImpact * 0.15 +
    homeAnalytics.homeAdvantage +
    homeAnalytics.h2hRecord * 0.15;

  const awayScore =
    awayAnalytics.offensiveRating * 0.25 +
    awayAnalytics.defensiveRating * 0.25 +
    awayAnalytics.recentFormScore * 0.20 +
    awayAnalytics.injuryImpact * 0.15 +
    awayAnalytics.h2hRecord * 0.15;

  console.log(`[ANALYTICS] Home score: ${homeScore.toFixed(1)}, Away score: ${awayScore.toFixed(1)}`);

  // Convert to probabilities
  let homeWinProb: number;
  let awayWinProb: number;
  let drawProb = 0;

  const scoreDiff = homeScore - awayScore;

  if (match.league === "EPL") {
    // EPL has draws - use sigmoid function with draw zone
    if (Math.abs(scoreDiff) < 5) {
      // Very close match - significant draw probability
      drawProb = 35 - Math.abs(scoreDiff) * 3;
      homeWinProb = 50 + scoreDiff * 3;
      awayWinProb = 100 - homeWinProb - drawProb;
    } else {
      // More decisive match
      drawProb = 15 - Math.abs(scoreDiff) * 0.5;
      drawProb = Math.max(5, Math.min(30, drawProb));
      
      const remainingProb = 100 - drawProb;
      homeWinProb = remainingProb / (1 + Math.exp(-scoreDiff / 15));
      awayWinProb = remainingProb - homeWinProb;
    }
  } else {
    // NBA - no draws, sigmoid distribution
    homeWinProb = 100 / (1 + Math.exp(-scoreDiff / 10));
    awayWinProb = 100 - homeWinProb;
  }

  // Normalize probabilities
  const total = homeWinProb + awayWinProb + drawProb;
  homeWinProb = (homeWinProb / total) * 100;
  awayWinProb = (awayWinProb / total) * 100;
  drawProb = (drawProb / total) * 100;

  console.log(`[ANALYTICS] Probabilities - Home: ${homeWinProb.toFixed(1)}%, Away: ${awayWinProb.toFixed(1)}%, Draw: ${drawProb.toFixed(1)}%`);

  // Determine recommendation
  let recommendation: "HOME" | "AWAY" | "DRAW";
  if (match.league === "EPL" && drawProb > 30) {
    recommendation = "DRAW";
  } else if (homeWinProb > awayWinProb) {
    recommendation = "HOME";
  } else {
    recommendation = "AWAY";
  }

  // Determine confidence level
  const maxProb = Math.max(homeWinProb, awayWinProb, drawProb);
  let confidence: "very_low" | "low" | "moderate" | "high" | "very_high";
  
  if (maxProb < 40) confidence = "very_low";
  else if (maxProb < 50) confidence = "low";
  else if (maxProb < 60) confidence = "moderate";
  else if (maxProb < 70) confidence = "high";
  else confidence = "very_high";

  // Build key factors explanation
  const keyFactors: string[] = [];
  
  if (Math.abs(homeAnalytics.offensiveRating - awayAnalytics.offensiveRating) > 15) {
    const better = homeAnalytics.offensiveRating > awayAnalytics.offensiveRating ? homeTeam.name : awayTeam.name;
    keyFactors.push(`${better} has superior offensive firepower`);
  }
  
  if (Math.abs(homeAnalytics.recentFormScore - awayAnalytics.recentFormScore) > 20) {
    const better = homeAnalytics.recentFormScore > awayAnalytics.recentFormScore ? homeTeam.name : awayTeam.name;
    keyFactors.push(`${better} in much better recent form`);
  }
  
  if (homeAnalytics.injuryImpact < 85 || awayAnalytics.injuryImpact < 85) {
    const affected = homeAnalytics.injuryImpact < awayAnalytics.injuryImpact ? homeTeam.name : awayTeam.name;
    keyFactors.push(`${affected} dealing with significant injuries`);
  }
  
  if (Math.abs(h2h.homeAdvantage) > 10 || Math.abs(h2h.awayAdvantage) > 10) {
    const dominant = h2h.homeAdvantage > h2h.awayAdvantage ? homeTeam.name : awayTeam.name;
    keyFactors.push(`${dominant} dominates recent head-to-head matchups`);
  }
  
  keyFactors.push(`${homeTeam.name} has home court/field advantage`);

  // Market comparison
  let marketComparison: AnalyticsResult["marketComparison"] | undefined;
  
  if (oddsData && oddsData.bookmakers?.[0]?.markets?.[0]?.outcomes) {
    const outcomes = oddsData.bookmakers[0].markets[0].outcomes;
    const homeOdds = outcomes.find((o: any) => o.name === homeTeam.name)?.price || 2.0;
    const awayOdds = outcomes.find((o: any) => o.name === awayTeam.name)?.price || 2.0;
    const drawOdds = outcomes.find((o: any) => o.name === "Draw")?.price || 3.0;

    // Lower odds = favorite (2.0 = 50%, 1.5 = 67%, etc)
    const homeImplied = (1 / homeOdds) * 100;
    const awayImplied = (1 / awayOdds) * 100;
    const drawImplied = match.league === "EPL" ? (1 / drawOdds) * 100 : 0;

    let marketFavorite: "HOME" | "AWAY" | "DRAW";
    if (match.league === "EPL" && drawImplied > homeImplied && drawImplied > awayImplied) {
      marketFavorite = "DRAW";
    } else if (homeImplied > awayImplied) {
      marketFavorite = "HOME";
    } else {
      marketFavorite = "AWAY";
    }

    const disagrees = recommendation !== marketFavorite;
    
    let reason: string | undefined;
    if (disagrees) {
      if (recommendation === "HOME") {
        reason = `Analytics favor ${homeTeam.name} despite betting market backing ${awayTeam.name}`;
      } else if (recommendation === "AWAY") {
        reason = `Analytics favor ${awayTeam.name} despite betting market backing ${homeTeam.name}`;
      } else {
        reason = `Analytics predict DRAW but betting market favors a winner`;
      }
    }

    marketComparison = {
      ourPick: recommendation,
      marketFavorite,
      disagrees,
      reason,
    };
  }

  return {
    homeWinProbability: Math.round(homeWinProb * 10) / 10,
    awayWinProbability: Math.round(awayWinProb * 10) / 10,
    drawProbability: Math.round(drawProb * 10) / 10,
    confidence,
    keyFactors,
    homeAnalytics,
    awayAnalytics,
    recommendation,
    marketComparison,
  };
}
