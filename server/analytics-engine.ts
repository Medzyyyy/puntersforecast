import type { Team, Match, TeamBettingPatterns } from "@shared/schema";
import type { ESPNTeamInfo } from "./services/espn-news";
import type { InjuryReport } from "./services/espn-injuries";
import { storage } from "./storage";
import type { FourFactors } from "./services/four-factors-calculator";
import type { ShotZoneAnalytics } from "./services/shot-zone-analyzer";
import type { LineupImpact } from "./services/lineup-impact-engine";
import type { RestAnalysis } from "./services/rest-pace-calculator";
import { calculateRestAdvantage as calculateRestAdvantageML } from "./services/ml/rest-curve";
import { calculateBayesianReliability, calculateMemorySignal } from "./services/ml/bayesian-reliability";
import { getActiveWeights, getSeasonFromDate } from "./services/ml/weight-manager";
import { getCurrentElo, getEloProbability, formatDate } from "./services/ml/elo-engine";
import { calculateInjuryImpact as calculatePlayerBasedInjuryImpact } from "./services/ml/player-impact-calculator";
import { getPlayerPropSignals, dedupeSignals, SUPPORTED_PROP_LEAGUES, type PropSignalsResult } from "./services/ml/player-prop-patterns";
import { extractPatternFeatureDiff } from "./services/ml/feature-extraction";
import { getTeamNewsSignals, newsSignalsToReason, type TeamNewsSignals } from "./services/news-signals";

interface AdvancedMetrics {
  fourFactors?: FourFactors;
  shotZones?: ShotZoneAnalytics;
  lineupImpact?: LineupImpact;
  restAnalysis?: RestAnalysis;
}

export interface TeamAnalytics {
  teamName: string;
  offensiveRating: number; // 0-100
  defensiveRating: number; // 0-100
  recentFormScore: number; // 0-100
  injuryImpact: number; // 0-100 (100 = no injuries, 0 = devastated)
  homeAdvantage: number; // 0-15 (bonus for home team)
  restAdvantage: number; // -10 to +10 (based on days rest difference)
  h2hRecord: number; // -20 to +20 (historical head-to-head advantage)
  eloRating?: number; // Elo rating (Phase 2)
  advanced?: AdvancedMetrics; // Advanced analytics from enhanced system
  newsSignals?: TeamNewsSignals; // Phase 8: ESPN news structured signals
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
 * Helper to extract team name from teamInfo (handles both BallDontLie and ESPN formats)
 */
function getTeamName(teamInfo: any): string {
  // BallDontLie uses 'teamName', ESPN might use 'name'
  return teamInfo?.teamName || teamInfo?.name || '';
}

/**
 * Calculate offensive rating based on available data
 * Uses ESPN team info stats when available, falls back to recent results
 */
// Per-league baselines for the recent-results fallback in offensive/defensive
// ratings. The fallback formula is `(avgScored - baseline) * scale` (offensive)
// and `(baseline - avgConceded) * scale` (defensive), both added to a starting
// rating of 50 and clamped to 0-100. Each entry is calibrated so that a team
// scoring at the league average sits near 50, and a team one standard-deviation
// above/below the league average lands a few rating points away from 50 — never
// pegged at the 0 or 100 clamp on routine variance.
//
// Previously every non-NBA sport used a single hard-coded `(x - 1.5) * 20`
// formula that was calibrated for EPL goals/game, which pegged AFL/NRL teams to
// the clamps and gave nonsense values for MLB/NFL.
const LEAGUE_RATING_BASELINES: Record<string, { baseline: number; scale: number }> = {
  EPL: { baseline: 1.5, scale: 20 },
  NRL: { baseline: 22, scale: 2 },
  AFL: { baseline: 85, scale: 0.5 },
  NHL: { baseline: 3.0, scale: 15 },
  MLB: { baseline: 4.5, scale: 10 },
  NFL: { baseline: 23, scale: 2 },
};

const _warnedUnknownLeagues = new Set<string>();
const _MAX_WARNED_UNKNOWN_LEAGUES = 64; // hard cap so a misbehaving caller can't grow this set without bound
function getLeagueRatingBaseline(league: string): { baseline: number; scale: number } {
  // Normalize key so casing/whitespace variants collapse to one entry
  // and the warning cache stays bounded by the real alphabet of leagues.
  const key = (league ?? '').toString().trim().toUpperCase();
  const entry = LEAGUE_RATING_BASELINES[key];
  if (entry) return entry;
  if (!_warnedUnknownLeagues.has(key) && _warnedUnknownLeagues.size < _MAX_WARNED_UNKNOWN_LEAGUES) {
    _warnedUnknownLeagues.add(key);
    console.warn(
      `[ANALYTICS] Unknown league "${league}" in rating fallback — defaulting to EPL baseline (1.5/20). ` +
      `Add an entry to LEAGUE_RATING_BASELINES if this league is supported.`
    );
  }
  return LEAGUE_RATING_BASELINES.EPL;
}

function calculateOffensiveRating(
  teamInfo: any,
  recentResults: any[],
  league: string,
  espnTeamInfo: ESPNTeamInfo | null,
  canonicalTeamName: string
): number {
  let rating = 50; // baseline
  
  // NBA: Use ESPN team stats if available (most accurate)
  if (league === "NBA" && espnTeamInfo?.team?.record?.items?.[0]?.stats) {
    const stats = espnTeamInfo.team.record.items[0].stats;
    
    // Extract key offensive metrics
    const ppgStat = stats.find((s: any) => s.name === "avgPoints" || s.name === "ppg");
    const fgPctStat = stats.find((s: any) => s.name === "fieldGoalPct" || s.name === "fgPct");
    const threePctStat = stats.find((s: any) => s.name === "threePointFieldGoalPct" || s.name === "3pPct");
    
    // Calibrated weights: cap total contribution to ±20 points for realistic variance
    let contributions = 0;
    
    if (ppgStat) {
      const ppg = ppgStat.value;
      // NBA: 118+ PPG is elite, 110-118 good, 105-110 average, <105 below average
      // Weight: 0.75x per PPG (realistic 3-4 PPG gap = ±3 rating points)
      contributions += (ppg - 112) * 0.75;
    }
    
    if (fgPctStat) {
      const fgPct = fgPctStat.value;
      // NBA: 48%+ FG% is elite, 46-48 good, 44-46 average, <44 poor
      // Weight: 3x per FG% (2% gap = ±6 rating points)
      contributions += (fgPct - 46.5) * 3;
    }
    
    if (threePctStat) {
      const threePct = threePctStat.value;
      // NBA: 38%+ 3P% is elite, 36-38 good, 34-36 average, <34 poor
      // Weight: 2x per 3P% (2% gap = ±4 rating points)
      contributions += (threePct - 36.5) * 2;
    }
    
    rating += Math.max(-20, Math.min(20, contributions)); // Cap factor contribution
    return Math.max(30, Math.min(70, rating)); // Keep ratings in realistic 30-70 range
  }

  // Fallback: Use recent results scoring trends
  if (recentResults && recentResults.length > 0) {
    const totalGoals = recentResults.reduce((sum, game) => {
      const homeScore = parseInt(game.homeScore || "0");
      const awayScore = parseInt(game.awayScore || "0");
      
      // Use canonical team name for reliable home/away detection
      const isHome = game.homeTeam?.includes(canonicalTeamName?.substring(0, 8));
      const goalsScored = isHome ? homeScore : awayScore;
      
      return sum + goalsScored;
    }, 0);
    
    const avgGoals = totalGoals / recentResults.length;
    
    if (league === "NBA") {
      // NBA: 115+ PPG is excellent, 108-115 good, 100-108 average, <100 poor
      rating += (avgGoals - 108) * 2;
    } else {
      // Per-league baseline + scale. Replaces the previous hard-coded
      // `(avgGoals - 1.5) * 20` (EPL-only) formula that was clamping every
      // AFL/NRL team to 100 and producing wrong-scale numbers for MLB/NFL.
      const { baseline, scale } = getLeagueRatingBaseline(league);
      rating += (avgGoals - baseline) * scale;
    }
  }

  return Math.max(0, Math.min(100, rating));
}

/**
 * Calculate defensive rating based on available data
 * Uses ESPN team info stats when available, falls back to recent results
 */
function calculateDefensiveRating(
  teamInfo: any,
  recentResults: any[],
  league: string,
  espnTeamInfo: ESPNTeamInfo | null,
  canonicalTeamName: string
): number {
  let rating = 50; // baseline

  // NBA: Use ESPN team stats if available (most accurate)
  if (league === "NBA" && espnTeamInfo?.team?.record?.items?.[0]?.stats) {
    const stats = espnTeamInfo.team.record.items[0].stats;
    
    // Extract defensive metrics (opponent stats)
    const oppPpgStat = stats.find((s: any) => s.name === "avgPointsAgainst" || s.name === "oppPpg");
    const oppFgPctStat = stats.find((s: any) => s.name === "opponentFieldGoalPct" || s.name === "oppFgPct");
    const reboundsStat = stats.find((s: any) => s.name === "avgRebounds" || s.name === "rpg");
    
    // Calibrated weights: cap total contribution to ±20 points for realistic variance
    let contributions = 0;
    
    if (oppPpgStat) {
      const oppPpg = oppPpgStat.value;
      // NBA: <110 PPG allowed is elite defense, 110-114 good, 114-118 average, >118 poor
      // Weight: 0.75x per PPG (3-4 PPG gap = ±3 rating points)
      contributions += (114 - oppPpg) * 0.75;
    }
    
    if (oppFgPctStat) {
      const oppFgPct = oppFgPctStat.value;
      // NBA: <45% opp FG% is elite defense, 45-47 good, 47-48 average, >48 poor
      // Weight: 3x per FG% (2% gap = ±6 rating points)
      contributions += (47 - oppFgPct) * 3;
    }
    
    if (reboundsStat) {
      const rpg = reboundsStat.value;
      // NBA: 46+ RPG is elite, 44-46 good, 42-44 average, <42 poor
      // Weight: 0.5x per rebound (2 rebound gap = ±1 rating point)
      contributions += (rpg - 44) * 0.5;
    }
    
    rating += Math.max(-20, Math.min(20, contributions)); // Cap factor contribution
    return Math.max(30, Math.min(70, rating)); // Keep ratings in realistic 30-70 range
  }

  // Fallback: Use recent results points conceded
  if (recentResults && recentResults.length > 0) {
    const totalConceded = recentResults.reduce((sum, game) => {
      const homeScore = parseInt(game.homeScore || "0");
      const awayScore = parseInt(game.awayScore || "0");
      
      // Use canonical team name for reliable home/away detection
      const isHome = game.homeTeam?.includes(canonicalTeamName?.substring(0, 8));
      const goalsConceded = isHome ? awayScore : homeScore;
      
      return sum + goalsConceded;
    }, 0);
    
    const avgConceded = totalConceded / recentResults.length;
    
    if (league === "NBA") {
      // NBA: <108 PPG conceded is excellent, 108-112 good, 112-116 average, >116 poor
      rating += (112 - avgConceded) * 2;
    } else {
      // Per-league baseline + scale (mirrors offensive fallback). Lower
      // avgConceded → higher rating. Replaces the previous hard-coded
      // `(1.5 - avgConceded) * 20` (EPL-only) formula.
      const { baseline, scale } = getLeagueRatingBaseline(league);
      rating += (baseline - avgConceded) * scale;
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
 * Team memories can mitigate injury impact if team has proven resilience
 * 
 * This is the simple/fallback version using roster position
 */
function calculateInjuryImpactSimple(
  injuries: InjuryReport[],
  teamName: string,
  roster: string,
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

  return Math.min(100, Math.max(0, impact));
}

/**
 * Enhanced injury impact calculation using player box score data.
 *
 * Uses each injured player's historical production (eBPM for NBA, goal contribution
 * for soccer, generic proxy for other sports) to estimate the team performance impact.
 *
 * Accepts an optional `league` parameter so sport-specific formulas are used.
 * Falls back to simple roster-position-based calculation if player stats aren't available.
 */
async function calculateInjuryImpactEnhanced(
  injuries: InjuryReport[],
  teamName: string,
  teamId: string,
  roster: string,
  league: string = 'NBA',
): Promise<number> {
  if (!injuries || injuries.length === 0) return 100;

  const teamInjuries = injuries.filter(
    (inj) => inj.teamName?.toLowerCase().includes(teamName.toLowerCase())
  );

  if (teamInjuries.length === 0) return 100;

  try {
    // Try to use player-based impact calculation (sport-specific formulas)
    const playerImpact = await calculatePlayerBasedInjuryImpact(
      teamId,
      teamName,
      teamInjuries.map(inj => ({
        playerName: inj.playerName,
        status: inj.status
      })),
      league,
    );

    if (playerImpact && playerImpact.injuredPlayers.length > 0) {
      // Check if we have player stats data (at least one player with impact > 0)
      const hasPlayerStats = playerImpact.injuredPlayers.some(p => p.gamesAnalyzed > 0);
      
      if (hasPlayerStats) {
        // Convert adjusted injury rating (-50 to +50) to impact scale (0 to 100)
        // Higher impact score = worse for the team
        // adjustedInjuryRating: positive = losing good players, negative = losing bad players
        let impact = 100 - playerImpact.adjustedInjuryRating;
        
        // Log detailed player impact info
        console.log(`[ANALYTICS-ENHANCED] ${teamName} player-based injury impact:`);
        for (const player of playerImpact.injuredPlayers) {
          if (player.gamesAnalyzed > 0) {
            console.log(`  - ${player.playerName} (${player.status}): Per-36 +/-: ${player.per36PlusMinus.toFixed(1)}, Impact: ${player.impactScore.toFixed(1)}, Games: ${player.gamesAnalyzed}`);
          }
        }
        console.log(`  Total Impact Score: ${playerImpact.totalImpactScore.toFixed(1)}, Adjusted Rating: ${playerImpact.adjustedInjuryRating.toFixed(1)}, Final: ${impact.toFixed(0)}/100`);

        return Math.min(100, Math.max(0, impact));
      }
    }
  } catch (error) {
    console.warn(`[ANALYTICS-ENHANCED] Error calculating player-based injury impact for ${teamName}:`, error);
  }

  // Fallback to simple calculation
  console.log(`[ANALYTICS-ENHANCED] Using simple injury calculation for ${teamName} (no player stats available)`);
  return calculateInjuryImpactSimple(injuries, teamName, roster);
}

/**
 * Wrapper for backward compatibility - uses simple calculation
 * @deprecated Use calculateInjuryImpactEnhanced for better accuracy
 */
function calculateInjuryImpact(
  injuries: InjuryReport[],
  teamName: string,
  roster: string,
): number {
  return calculateInjuryImpactSimple(injuries, teamName, roster);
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
 * Calculate rest advantage based on recent game schedule using non-linear rest curve
 * Uses ML-enhanced algorithm that accounts for B2B fatigue and rust factors
 * Returns advantage in points for the HOME team
 */
function calculateRestAdvantage(
  homeRecentResults: any[],
  awayRecentResults: any[],
  matchStartTime: Date
): number {
  // If we don't have recent results data, return neutral
  if (!homeRecentResults?.length || !awayRecentResults?.length) {
    return 0;
  }

  // Get most recent game date for each team
  const homeMostRecent = homeRecentResults[0]; // Assume sorted by recent first
  const awayMostRecent = awayRecentResults[0];

  if (!homeMostRecent?.dateEvent || !awayMostRecent?.dateEvent) {
    return 0;
  }

  // Calculate days of rest before THIS match (use match start time, not current time)
  const matchTime = matchStartTime.getTime();
  const homeDaysSinceGame = Math.floor(
    (matchTime - new Date(homeMostRecent.dateEvent).getTime()) / (1000 * 60 * 60 * 24)
  );
  const awayDaysSinceGame = Math.floor(
    (matchTime - new Date(awayMostRecent.dateEvent).getTime()) / (1000 * 60 * 60 * 24)
  );

  // Use ML non-linear rest curve (replaces old linear calculation)
  // Returns: B2B=-6, 1day=-2, 2-3days=0, 4-5days=+2, 6+days=0
  return calculateRestAdvantageML(homeDaysSinceGame, awayDaysSinceGame);
}

/**
 * Calculate travel fatigue factor based on consecutive away games
 * Teams on long road trips (multiple consecutive away games) face accumulated fatigue
 * 
 * Impact: -3 to +3 points (negative = fatigued, positive = fresh home stretch)
 * - 3+ consecutive away games: -3 points (severe road fatigue)
 * - 2 consecutive away games: -1.5 points (moderate road fatigue)
 * - Playing at home after road trip: +1 point (fresh legs boost)
 * - Normal schedule: 0 points (neutral)
 */
function calculateTravelFatigue(
  recentResults: any[],
  teamName: string,
  isHomeGame: boolean
): number {
  if (!recentResults?.length || !teamName) return 0;
  
  // Count consecutive away games (most recent first)
  // Use the first 8 characters of team name for matching (handles variations)
  const teamPrefix = teamName.substring(0, 8);
  let consecutiveAwayGames = 0;
  
  for (const result of recentResults) {
    // Check if this game was an away game (team was the away team in the result)
    const homeTeam = result.homeTeam || '';
    const awayTeam = result.awayTeam || '';
    
    const wasHomeTeam = homeTeam.includes(teamPrefix);
    const wasAwayTeam = awayTeam.includes(teamPrefix);
    
    if (wasAwayTeam && !wasHomeTeam) {
      consecutiveAwayGames++;
    } else {
      break; // Stop counting when we hit a home game
    }
  }
  
  // Log for debugging
  if (consecutiveAwayGames > 0) {
    console.log(`[ANALYTICS] Travel fatigue: ${teamName} has ${consecutiveAwayGames} consecutive away games`);
  }
  
  // Calculate fatigue penalty/bonus
  if (isHomeGame && consecutiveAwayGames >= 2) {
    // Coming home after road trip - slight boost
    return 1;
  }
  
  if (!isHomeGame) {
    // Playing away - check road trip length
    if (consecutiveAwayGames >= 3) return -3; // Severe fatigue
    if (consecutiveAwayGames >= 2) return -1.5; // Moderate fatigue
  }
  
  return 0; // Normal schedule
}

/**
 * Query and apply learned weight adjustments based on historical post-mortems
 * Returns adjusted weights and logs what was learned
 */
async function applyLearnedAdjustments(params: {
  homeTeam: Team;
  awayTeam: Team;
  league: string;
  matchDate: Date;
}): Promise<{
  weights: {
    elo: number;
    teamStats: number;
    injuries: number;
    h2h: number;
    rest: number;
    home: number;
    // Phase 5 pattern weights (used for pattern differential scaling)
    atsRate: number;
    hotPlayerNetEdge: number;
    scoringPatternConf: number;
    overTendency: number;
  };
  appliedLearnings: string[];
}> {
  const { homeTeam, awayTeam, league, matchDate } = params;
  
  // Fetch learned weights for current season AND league (Phase 3: Logistic Regression)
  // Falls back to Phase 2 defaults if insufficient training data for this sport
  const season = getSeasonFromDate(matchDate);
  const learnedWeights = await getActiveWeights(season, league);
  
  // Base weights (learned or default)
  // Note: h2h, rest, home remain as point values (not percentages) for compatibility
  // Pattern weights use learned values; fall back to PATTERN_DEFAULT_WEIGHTS (0.025 each)
  const baseWeights = {
    elo: learnedWeights.elo || 0.40,
    teamStats: learnedWeights.teamStats || 0.25,
    injuries: learnedWeights.injuries || 0.20,
    h2h: 5,           // 5 points max (point-based factors not modified by learned weights)
    rest: 5,          // 5 points max
    home: 5,          // 5 points max
    atsRate: learnedWeights.atsRate || 0.025,
    hotPlayerNetEdge: learnedWeights.hotPlayerNetEdge || 0.025,
    scoringPatternConf: learnedWeights.scoringPatternConf || 0.025,
    overTendency: learnedWeights.overTendency || 0.025,
  };
  
  const appliedLearnings: string[] = [];
  
  try {
    // Query learnings for this context (both teams + league-wide)
    const learnings = await storage.getRelevantLearnings(homeTeam.id, awayTeam.id, league);
    
    if (learnings.length === 0) {
      console.log(`[ANALYTICS-LEARNING] No historical learnings found for this matchup`);
      return { weights: baseWeights, appliedLearnings };
    }
    
    console.log(`[ANALYTICS-LEARNING] Found ${learnings.length} relevant learning patterns`);
    
    // Aggregate adjustments by factor type
    const adjustments: Record<string, number[]> = {};
    
    for (const learning of learnings) {
      if (!adjustments[learning.factorType]) {
        adjustments[learning.factorType] = [];
      }
      adjustments[learning.factorType].push(learning.adjustment * learning.confidence);
    }
    
    // Apply average adjustments to weights (capped at ±10%)
    const adjustedWeights = { ...baseWeights };
    
    for (const [factorType, values] of Object.entries(adjustments)) {
      const avgAdjustment = values.reduce((sum, val) => sum + val, 0) / values.length;
      const cappedAdjustment = Math.max(-0.10, Math.min(0.10, avgAdjustment));
      
      switch (factorType) {
        case "offense":
        case "defense":
          adjustedWeights.teamStats += cappedAdjustment;
          appliedLearnings.push(`Team stats ${cappedAdjustment > 0 ? '+' : ''}${(cappedAdjustment * 100).toFixed(1)}% (${factorType})`);
          break;
        case "injuries":
          adjustedWeights.injuries += cappedAdjustment;
          appliedLearnings.push(`Injuries ${cappedAdjustment > 0 ? '+' : ''}${(cappedAdjustment * 100).toFixed(1)}%`);
          break;
        case "h2h":
          adjustedWeights.h2h += cappedAdjustment * 20; // Scale to points
          appliedLearnings.push(`H2H ${cappedAdjustment > 0 ? '+' : ''}${(cappedAdjustment * 100).toFixed(1)}%`);
          break;
        case "rest":
          adjustedWeights.rest += cappedAdjustment * 10; // Scale to points
          appliedLearnings.push(`Rest ${cappedAdjustment > 0 ? '+' : ''}${(cappedAdjustment * 100).toFixed(1)}%`);
          break;
        case "home":
          adjustedWeights.home += cappedAdjustment * 10; // Scale to points
          appliedLearnings.push(`Home ${cappedAdjustment > 0 ? '+' : ''}${(cappedAdjustment * 100).toFixed(1)}%`);
          break;
        case "elo":
          adjustedWeights.elo += cappedAdjustment;
          appliedLearnings.push(`Elo ${cappedAdjustment > 0 ? '+' : ''}${(cappedAdjustment * 100).toFixed(1)}%`);
          break;
      }
    }
    
    console.log(`[ANALYTICS-LEARNING] Applied ${appliedLearnings.length} weight adjustments`);
    
    return { weights: adjustedWeights, appliedLearnings };
  } catch (error) {
    console.error("[ANALYTICS-LEARNING] Error applying learnings:", error);
    return { weights: baseWeights, appliedLearnings };
  }
}

/**
 * Normal CDF approximation (Abramowitz & Stegun §26.2.17).
 * Returns P(X ≤ x) for X ~ N(0, 1).
 */
function normCDF(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const poly = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const pdf = Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
  const p = 1 - pdf * poly;
  return x < 0 ? 1 - p : p;
}

/**
 * Convert a projected home-minus-away margin to a win probability.
 * Uses sport-specific score standard deviations calibrated from historical data.
 */
function marginToWinProbability(margin: number, league: string): number {
  // Sigma = typical standard deviation of final score margin per sport
  const sigma: Record<string, number> = {
    NBA:        11.5,  // ~11-12 pts std dev in NBA games
    EPL:         1.35, // ~1.3 goals std dev in EPL
    NFL:        13.5,  // ~13-14 pts std dev in NFL
    MLB:         2.2,  // ~2 runs std dev in MLB
    AFL:        38,    // AFL margins have σ≈38 pts (60-pt blowouts are routine)
    NHL:         1.2,  // ~1.2 goals std dev in NHL
    NRL:        13,    // ~13 pts std dev in NRL (similar to NFL)
  };
  const s = sigma[league] ?? 12;
  return normCDF(margin / s) * 100;
}

/**
 * Main analytics engine - calculates win probabilities from multiple factors
 */
export async function calculateWinProbability(params: {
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
  projectedHomeMargin?: number; // Optional: from spread prediction service
  propSignals?: PropSignalsResult; // Optional: pre-computed prop signals (avoids duplicate DB queries)
  // Phase 5: Team betting pattern rows for ML pattern differential scoring
  homePattern?: TeamBettingPatterns | null;
  awayPattern?: TeamBettingPatterns | null;
  // Phase 6: FBref advanced squad stats for soccer-specific analytical adjustment
  fbrefHome?: import('./services/fbref').FBrefSquadStats | null;
  fbrefAway?: import('./services/fbref').FBrefSquadStats | null;
}): Promise<AnalyticsResult> {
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
    projectedHomeMargin,
    propSignals,
    homePattern,
    awayPattern,
    fbrefHome,
    fbrefAway,
  } = params;

  console.log(`[ANALYTICS] Calculating win probability for ${homeTeam.name} vs ${awayTeam.name}`);
  
  // Query and apply learned weight adjustments
  const { weights, appliedLearnings } = await applyLearnedAdjustments({
    homeTeam,
    awayTeam,
    league: match.league,
    matchDate: match.startTime,
  });

  // Get Elo ratings for both teams (Phase 2)
  const matchDateStr = formatDate(new Date(match.startTime));
  const homeElo = await getCurrentElo(homeTeam.id, matchDateStr);
  const awayElo = await getCurrentElo(awayTeam.id, matchDateStr);
  
  console.log(`[ANALYTICS] Elo ratings - ${homeTeam.name}: ${homeElo}, ${awayTeam.name}: ${awayElo}`);

  // Calculate individual team analytics
  // Calculate rest advantage from recent game data (using match start time as reference)
  const homeRestAdv = calculateRestAdvantage(homeRecentResults, awayRecentResults, match.startTime);
  
  // Generate advanced metrics summary based on available data (use ESPN team stats when available)
  const homeOffRating = calculateOffensiveRating(homeTeamInfo, homeRecentResults, match.league, homeESPNInfo, homeTeam.name);
  const homeDefRating = calculateDefensiveRating(homeTeamInfo, homeRecentResults, match.league, homeESPNInfo, homeTeam.name);
  const awayOffRating = calculateOffensiveRating(awayTeamInfo, awayRecentResults, match.league, awayESPNInfo, awayTeam.name);
  const awayDefRating = calculateDefensiveRating(awayTeamInfo, awayRecentResults, match.league, awayESPNInfo, awayTeam.name);
  
  // Calculate injury impacts using enhanced player data for all sports.
  // Sport-specific formulas are applied (eBPM for NBA, goal contribution for soccer,
  // generic proxy for other leagues). Falls back to simple roster-position estimate
  // when player-level stats are not available for that sport.
  const [homeInjuryImpact, awayInjuryImpact] = await Promise.all([
    calculateInjuryImpactEnhanced(injuries, homeTeam.name, homeTeam.id, homeRoster, match.league),
    calculateInjuryImpactEnhanced(injuries, awayTeam.name, awayTeam.id, awayRoster, match.league),
  ]);
  
  const homeAnalytics: TeamAnalytics = {
    teamName: homeTeam.name,
    offensiveRating: homeOffRating,
    defensiveRating: homeDefRating,
    recentFormScore: calculateRecentForm(homeRecentResults, homeTeam.name),
    injuryImpact: homeInjuryImpact,
    homeAdvantage: weights.home, // Learned weight for home advantage
    restAdvantage: homeRestAdv, // -10 to +10 based on rest differential
    h2hRecord: 0, // Will be calculated
    eloRating: homeElo, // Elo rating (Phase 2)
    advanced: {
      fourFactors: {
        possessions: 100,
        pace: 100,
        efgPct: (homeOffRating * 0.55), // Proxy: higher offensive rating = better eFG%
        tovPct: Math.max(10, 20 - (homeOffRating * 0.1)), // Lower is better
        orbPct: Math.min(35, homeOffRating * 0.3), // Higher is better
        ftr: Math.min(30, homeOffRating * 0.25), // Free throw rate
        raw: { fgm: 0, fga: 0, threepm: 0, fta: 0, orb: 0, drb: 0, tov: 0 },
      },
      shotZones: {
        rimAttRate: Math.min(40, 25 + (homeOffRating * 0.15)),
        shortMidAttRate: Math.max(8, 20 - (homeOffRating * 0.15)),
        longMidAttRate: Math.max(7, 15 - (homeOffRating * 0.05)),
        corner3AttRate: Math.min(15, homeOffRating * 0.12),
        aboveBreak3AttRate: Math.min(30, homeOffRating * 0.25),
        rimFgPct: Math.min(75, 60 + (homeOffRating * 0.15)),
        shortMidFgPct: Math.min(50, 35 + (homeOffRating * 0.15)),
        longMidFgPct: Math.min(45, 35 + (homeOffRating * 0.1)),
        corner3FgPct: Math.min(45, 35 + (homeOffRating * 0.1)),
        aboveBreak3FgPct: Math.min(40, 32 + (homeOffRating * 0.08)),
        expectedEfg: (homeOffRating * 0.55),
        shotQualityIndex: homeOffRating * 0.8,
        styleProfile: {
          isRimCentric: homeOffRating > 60,
          isThreeHeavy: homeOffRating > 65,
          isMidRangeHeavy: homeOffRating < 50,
          isModern: homeOffRating > 60,
        },
      },
    },
  };

  const awayAnalytics: TeamAnalytics = {
    teamName: awayTeam.name,
    offensiveRating: awayOffRating,
    defensiveRating: awayDefRating,
    recentFormScore: calculateRecentForm(awayRecentResults, awayTeam.name),
    injuryImpact: awayInjuryImpact,
    homeAdvantage: 0,
    restAdvantage: -homeRestAdv, // Opposite of home team's advantage
    h2hRecord: 0,
    eloRating: awayElo, // Elo rating (Phase 2)
    advanced: {
      fourFactors: {
        possessions: 100,
        pace: 100,
        efgPct: (awayOffRating * 0.55),
        tovPct: Math.max(10, 20 - (awayOffRating * 0.1)),
        orbPct: Math.min(35, awayOffRating * 0.3),
        ftr: Math.min(30, awayOffRating * 0.25),
        raw: { fgm: 0, fga: 0, threepm: 0, fta: 0, orb: 0, drb: 0, tov: 0 },
      },
      shotZones: {
        rimAttRate: Math.min(40, 25 + (awayOffRating * 0.15)),
        shortMidAttRate: Math.max(8, 20 - (awayOffRating * 0.15)),
        longMidAttRate: Math.max(7, 15 - (awayOffRating * 0.05)),
        corner3AttRate: Math.min(15, awayOffRating * 0.12),
        aboveBreak3AttRate: Math.min(30, awayOffRating * 0.25),
        rimFgPct: Math.min(75, 60 + (awayOffRating * 0.15)),
        shortMidFgPct: Math.min(50, 35 + (awayOffRating * 0.15)),
        longMidFgPct: Math.min(45, 35 + (awayOffRating * 0.1)),
        corner3FgPct: Math.min(45, 35 + (awayOffRating * 0.1)),
        aboveBreak3FgPct: Math.min(40, 32 + (awayOffRating * 0.08)),
        expectedEfg: (awayOffRating * 0.55),
        shotQualityIndex: awayOffRating * 0.8,
        styleProfile: {
          isRimCentric: awayOffRating > 60,
          isThreeHeavy: awayOffRating > 65,
          isMidRangeHeavy: awayOffRating < 50,
          isModern: awayOffRating > 60,
        },
      },
    },
  };

  // Calculate H2H advantages (scale by learned weight)
  const h2h = calculateH2HAdvantage(historicalMatchups, homeTeam.id, awayTeam.id);
  homeAnalytics.h2hRecord = (h2h.homeAdvantage / 20) * weights.h2h; // Normalize and apply learned weight
  awayAnalytics.h2hRecord = (h2h.awayAdvantage / 20) * weights.h2h;

  // Scale rest advantage by learned weight
  homeAnalytics.restAdvantage = (homeRestAdv / 10) * weights.rest;
  awayAnalytics.restAdvantage = (-homeRestAdv / 10) * weights.rest;

  // Calculate travel fatigue for both teams
  const homeTravelFatigue = calculateTravelFatigue(homeRecentResults, homeTeam.name, true); // Playing at home
  const awayTravelFatigue = calculateTravelFatigue(awayRecentResults, awayTeam.name, false); // Playing away

  // Calculate win probability using differential scoring (home minus away)
  // This ensures away teams can win when they're significantly better
  // Phase 2 Weights: 40% Elo, 25% team stats, 20% injuries, 5% H2H, 5% rest, 5% home
  // Adjusted by historical learnings (±5-10% per factor)
  
  // Calculate Elo-based win probability differential (normalized to -50 to +50)
  const eloProbability = getEloProbability(homeElo, awayElo) * 100; // Convert to percentage
  const eloDiff = (eloProbability - 50) * weights.elo * 2; // Scale: 50% baseline, weight applies to deviation
  
  const homeTeamStatsComponent = (homeAnalytics.offensiveRating + homeAnalytics.defensiveRating) / 2;
  const awayTeamStatsComponent = (awayAnalytics.offensiveRating + awayAnalytics.defensiveRating) / 2;
  
  // Calculate differentials (positive favors home, negative favors away)
  const teamStatsDiff = (homeTeamStatsComponent - awayTeamStatsComponent) * weights.teamStats;
  const injuryDiff = (homeAnalytics.injuryImpact - awayAnalytics.injuryImpact) * weights.injuries;
  const h2hDiff = homeAnalytics.h2hRecord - awayAnalytics.h2hRecord; // Already scaled
  const restDiff = homeAnalytics.restAdvantage - awayAnalytics.restAdvantage; // Already scaled
  
  // Travel fatigue differential (positive favors home when away team is fatigued)
  const travelFatigueDiff = homeTravelFatigue - awayTravelFatigue;
  
  // Home advantage: bounded contextual score (0-2 points for home team, reduced from 4 due to Elo)
  // This gives home teams a modest edge without guaranteeing wins
  const homeAdvantageDiff = Math.min(2, weights.home * 0.4);
  
  // ── Player Prop Pattern Adjustment (Task #121) ──────────────────────────────
  // Apply pattern recognition signals (hot/cold streaks, home/away splits, B2B)
  // as a direct adjustment to the net differential. Cap at ±3 points.
  // Uses pre-computed propSignals if passed in (avoids duplicate DB queries);
  // otherwise computes signals on the fly for supported leagues.
  // resolvedPropSignals is shared with Phase 5 pattern scoring to avoid a second DB hit.
  let propPatternAdj = 0;
  let resolvedPropSignals: PropSignalsResult | null = propSignals ?? null;
  if (SUPPORTED_PROP_LEAGUES.has(match.league)) {
    try {
      if (!resolvedPropSignals) {
        // Compute signals on the fly (e.g. when called from trainer/test contexts)
        const outNames = new Set<string>(
          injuries
            .filter(i => {
              const s = i.status?.toLowerCase() ?? '';
              return s.includes('out') || s.includes('injured');
            })
            .map(i => i.playerName?.toLowerCase().trim())
            .filter((n): n is string => Boolean(n))
        );
        resolvedPropSignals = await getPlayerPropSignals(
          homeTeam.id, awayTeam.id,
          homeTeam.name, awayTeam.name,
          new Date(match.startTime),
          outNames,
          match.league,
        );
      }

      const deduped = dedupeSignals(resolvedPropSignals.activeSignals);
      for (const signal of deduped) {
        const absChange = Math.abs(signal.pctChange);
        const nudge = absChange >= 0.30 ? 1.5 : absChange >= 0.20 ? 1.0 : 0.5;
        propPatternAdj += signal.direction === 'helps_home' ? nudge : -nudge;
      }
      propPatternAdj = Math.max(-3, Math.min(3, propPatternAdj));
      if (deduped.length > 0) {
        console.log(`[ANALYTICS] Prop pattern signals (${deduped.length} deduped): adj=${propPatternAdj.toFixed(2)} pts`);
      }
    } catch (propErr) {
      console.warn('[ANALYTICS] Prop pattern signal error (non-fatal):', propErr);
    }
  }

  // ── Phase 5: ML Pattern Feature Differential Scoring ────────────────────────
  // Apply learned pattern weights to team betting pattern differentials.
  // Converts pattern diffs (ATS rate, hot/cold edges, scoring confidence, O/U tendency)
  // into a net differential contribution, capped at ±3 points.
  // resolvedPropSignals is the same object computed above — no extra DB queries.
  let patternFeatAdj = 0;
  if (homePattern !== undefined || awayPattern !== undefined) {
    try {
      const patternDiffs = extractPatternFeatureDiff(
        homePattern ?? null,
        awayPattern ?? null,
        resolvedPropSignals
      );
      if (patternDiffs.hasPatternFeatures) {
        // Scale each differential by its learned weight (same unit as other differentials)
        // atsRateDiff is in [-1,+1] range; multiply by weight * 10 for points scale
        // scoringPatternConfDiff / overTendencyDiff in [-100,+100]; * weight * 0.1
        // hotPlayerNetEdgeDiff in [-1,+1]; * weight * 10
        patternFeatAdj =
          (patternDiffs.atsRateDiff || 0) * weights.atsRate * 10 +
          (patternDiffs.hotPlayerNetEdgeDiff || 0) * weights.hotPlayerNetEdge * 10 +
          (patternDiffs.scoringPatternConfDiff || 0) * weights.scoringPatternConf * 0.1 +
          (patternDiffs.overTendencyDiff || 0) * weights.overTendency * 0.1;
        // Cap at ±3 points to prevent domination
        patternFeatAdj = Math.max(-3, Math.min(3, patternFeatAdj));
        if (Math.abs(patternFeatAdj) > 0.01) {
          console.log(`[ANALYTICS] Pattern feature adj: ${patternFeatAdj.toFixed(2)} pts (ats=${((patternDiffs.atsRateDiff||0)).toFixed(2)}, hotEdge=${((patternDiffs.hotPlayerNetEdgeDiff||0)).toFixed(2)}, scoringConf=${((patternDiffs.scoringPatternConfDiff||0)).toFixed(1)}, overTend=${((patternDiffs.overTendencyDiff||0)).toFixed(1)})`);
        }
      }
    } catch (patternErr) {
      console.warn('[ANALYTICS] Pattern feature adj error (non-fatal):', patternErr);
    }
  }

  // ── Phase 6: FBref Soccer Advanced Stats Adjustment ─────────────────────────
  // Injects npxG, PPDA (pressing intensity), and progressive play differentials
  // directly into the net differential for soccer leagues with FBref coverage.
  // Conservative caps: ±2 pts from npxG, ±1 pt from pressing, ±1 pt from prog play.
  // Data is only used when fresh (within 14 days); stale rows fall through to Phase 6b.
  const FBREF_STALE_MS = 14 * 24 * 60 * 60 * 1000;
  const nowMs = Date.now();
  const fbrefHomeFresh = fbrefHome != null && (nowMs - (fbrefHome.fetchedAt ?? 0)) <= FBREF_STALE_MS;
  const fbrefAwayFresh = fbrefAway != null && (nowMs - (fbrefAway.fetchedAt ?? 0)) <= FBREF_STALE_MS;
  let fbrefAdj = 0;
  // Phase 6 requires BOTH teams to have fresh FBref data.
  // If only one side is fresh the missing side is substituted with 0-filled values
  // which skew the differential (e.g. a team with no data looks like a league-average
  // team rather than an unknown one).  Route to Understat when either side is stale/absent.
  const isSoccerWithFBref = match.league === 'EPL'
    && fbrefHomeFresh && fbrefAwayFresh;
  if (isSoccerWithFBref) {
    try {
      const homeNpxG = fbrefHome?.npxGPer90 ?? null;
      const awayNpxG = fbrefAway?.npxGPer90 ?? null;
      const homeNpxGA = fbrefHome?.npxGAPer90 ?? null;
      const awayNpxGA = fbrefAway?.npxGAPer90 ?? null;
      // npxG net edge: home attacking quality vs away defensive quality (and vice versa)
      const npxGEdge = ((homeNpxG ?? 0) - (awayNpxGA ?? 0)) - ((awayNpxG ?? 0) - (homeNpxGA ?? 0));
      // Pressing intensity: positive = home presses harder
      const homePressScore = fbrefHome?.pressingIntensity ?? 5;
      const awayPressScore = fbrefAway?.pressingIntensity ?? 5;
      const pressEdge = (homePressScore - awayPressScore) * 0.1; // scale 0–10 diff to ~pts
      // Progressive play edge: home total prog/90 vs away
      const homeProgTotal = (fbrefHome?.progCarriesPer90 ?? 0) + (fbrefHome?.progPassesPer90 ?? 0);
      const awayProgTotal = (fbrefAway?.progCarriesPer90 ?? 0) + (fbrefAway?.progPassesPer90 ?? 0);
      const progEdge = (homeProgTotal - awayProgTotal) * 0.003; // scale prog difference to ~pts
      // Apply learned FBref weights if available, else use defaults
      const npxGWeight = weights.npxGDiff ?? 0.035;
      const pressWeight = weights.pressingIntensityDiff ?? 0.025;
      const progWeight = weights.progressivePlayDiff ?? 0.020;
      fbrefAdj =
        Math.max(-2, Math.min(2, npxGEdge * npxGWeight * 20)) +
        Math.max(-1, Math.min(1, pressEdge * pressWeight * 20)) +
        Math.max(-1, Math.min(1, progEdge * progWeight * 20));
      // Final cap: ±3 pts total from FBref to prevent domination
      fbrefAdj = Math.max(-3, Math.min(3, fbrefAdj));
      if (Math.abs(fbrefAdj) > 0.01) {
        console.log(`[ANALYTICS] FBref adj: ${fbrefAdj.toFixed(2)} pts (npxGEdge=${npxGEdge.toFixed(2)}, pressEdge=${pressEdge.toFixed(2)}, progEdge=${progEdge.toFixed(2)})`);
      }
    } catch (fbrefErr) {
      console.warn('[ANALYTICS] FBref adj error (non-fatal):', fbrefErr);
    }
  }

  // ── Phase 6b: Understat xG Fallback (EPL, when FBref is unavailable/stale) ────
  // When FBref stats are absent OR stale (>14 days) for at least one team, use
  // Understat season-aggregate xG/xGA and PPDA as a substitute signal.
  // Triggers whenever either team is missing/stale — i.e. the exact complement
  // of `isSoccerWithFBref` (which requires BOTH sides fresh). This prevents
  // one-sided zero-substitutions from biasing the npxG differential.
  let understatXGAdj = 0;
  const isSoccerMissingFBref = match.league === 'EPL'
    && !isSoccerWithFBref;
  if (isSoccerMissingFBref) {
    try {
      const { getEPLTeamSeasonXG } = await import('./services/understat');
      const [homeXG, awayXG] = await Promise.all([
        getEPLTeamSeasonXG(homeTeam.name),
        getEPLTeamSeasonXG(awayTeam.name),
      ]);
      if (homeXG || awayXG) {
        const homeNpxG = homeXG?.avgXGPer90 ?? null;
        const awayNpxG = awayXG?.avgXGPer90 ?? null;
        const homeNpxGA = homeXG?.avgXGAPer90 ?? null;
        const awayNpxGA = awayXG?.avgXGAPer90 ?? null;
        // Net xG edge (mirrors FBref npxGEdge formula)
        const npxGEdge = ((homeNpxG ?? 0) - (awayNpxGA ?? 0)) - ((awayNpxG ?? 0) - (homeNpxGA ?? 0));
        // Pressing edge from PPDA (positive = home presses harder)
        const homePPDA = homeXG?.ppda ?? null;
        const awayPPDA = awayXG?.ppda ?? null;
        const pressEdge = (homePPDA !== null && awayPPDA !== null)
          ? (awayPPDA - homePPDA) * 0.1 : 0;
        understatXGAdj =
          Math.max(-2, Math.min(2, npxGEdge * 0.035 * 20)) +
          Math.max(-1, Math.min(1, pressEdge * 0.025 * 20));
        understatXGAdj = Math.max(-2, Math.min(2, understatXGAdj));
        if (Math.abs(understatXGAdj) > 0.01) {
          console.log(`[ANALYTICS] Understat xG fallback adj: ${understatXGAdj.toFixed(2)} pts (npxGEdge=${npxGEdge.toFixed(2)}, pressEdge=${pressEdge.toFixed(2)})`);
        }
      }
    } catch (understatErr) {
      console.warn('[ANALYTICS] Understat xG fallback adj error (non-fatal):', understatErr);
    }
  }

  // ── News Signals Adjustment (Phase 8) ───────────────────────────────────────
  // Pull structured signals from the ESPN news feed (cached league-wide, free)
  // and apply a small differential nudge for confirmed lineup-outs, suspensions,
  // injury reports, and breaking news in the hours before game time.
  let newsSignalsAdj = 0;
  const NEWS_SUPPORTED = new Set(['NBA', 'NFL', 'MLB', 'NHL', 'EPL', 'AFL']);
  if (NEWS_SUPPORTED.has(match.league)) {
    try {
      const sport = match.league as 'NBA' | 'NFL' | 'MLB' | 'NHL' | 'EPL' | 'AFL';
      const [homeNewsSignals, awayNewsSignals] = await Promise.all([
        getTeamNewsSignals(homeTeam.name, sport),
        getTeamNewsSignals(awayTeam.name, sport),
      ]);
      homeAnalytics.newsSignals = homeNewsSignals;
      awayAnalytics.newsSignals = awayNewsSignals;
      const rawDiff = homeNewsSignals.signalScore - awayNewsSignals.signalScore;
      newsSignalsAdj = Math.max(-2, Math.min(2, rawDiff));
      if (Math.abs(newsSignalsAdj) > 0.01) {
        console.log(`[ANALYTICS] News signals adj: ${newsSignalsAdj.toFixed(2)} pts (home=${homeNewsSignals.signalScore}, away=${awayNewsSignals.signalScore})`);
      }
    } catch (newsErr) {
      console.warn('[ANALYTICS] News signals error (non-fatal):', newsErr);
    }
  }

  const netDifferential = eloDiff + teamStatsDiff + injuryDiff + h2hDiff + restDiff + homeAdvantageDiff + travelFatigueDiff + propPatternAdj + patternFeatAdj + fbrefAdj + understatXGAdj + newsSignalsAdj;
  
  console.log(`[ANALYTICS] Differentials - Elo: ${eloDiff.toFixed(1)} (${eloProbability.toFixed(1)}%), TeamStats: ${teamStatsDiff.toFixed(1)}, Injuries: ${injuryDiff.toFixed(1)}, H2H: ${h2hDiff.toFixed(1)}, Rest: ${restDiff.toFixed(1)}, Home: ${homeAdvantageDiff.toFixed(1)}, Travel: ${travelFatigueDiff.toFixed(1)}, PropPatterns: ${propPatternAdj.toFixed(1)}, PatternML: ${patternFeatAdj.toFixed(2)}, FBref: ${fbrefAdj.toFixed(2)}, UnderstatXG: ${understatXGAdj.toFixed(2)}, NewsSig: ${newsSignalsAdj.toFixed(2)}`);
  console.log(`[ANALYTICS] Net differential: ${netDifferential.toFixed(1)} (positive = home favored)`);
  if (appliedLearnings.length > 0) {
    console.log(`[ANALYTICS] Applied learnings: ${appliedLearnings.join(", ")}`);
  }

  // Convert to probabilities
  let homeWinProb: number;
  let awayWinProb: number;
  let drawProb = 0;

  const scoreDiff = netDifferential;

  if (match.league === "EPL") {
    // EPL real-world draw rate: ~26%. Formula keeps a meaningful draw floor
    // and lifts it toward ~34% for evenly matched sides, falls to ~12% for
    // decisive mismatches.
    const drawDecay = Math.abs(scoreDiff) * 0.7;
    drawProb = Math.max(12, 34 - drawDecay);

    // Split remaining probability between home and away via logistic curve
    const remaining = 100 - drawProb;
    homeWinProb = remaining / (1 + Math.exp(-scoreDiff / 15));
    awayWinProb = remaining - homeWinProb;
  } else {
    // NBA - no draws, sigmoid distribution
    homeWinProb = 100 / (1 + Math.exp(-scoreDiff / 10));
    awayWinProb = 100 - homeWinProb;
  }

  // Normalize probabilities
  const rawTotal = homeWinProb + awayWinProb + drawProb;
  homeWinProb = (homeWinProb / rawTotal) * 100;
  awayWinProb = (awayWinProb / rawTotal) * 100;
  drawProb = (drawProb / rawTotal) * 100;

  // --- Margin-based probability blending (sub-task 5) ---
  // When we have projected scores from the spread service, blend in a
  // margin-derived win probability (30% weight) to keep both consistent.
  if (projectedHomeMargin !== undefined) {
    const marginProb = marginToWinProbability(projectedHomeMargin, match.league);
    const marginAwayProb = 100 - marginProb; // no draw consideration here

    const BLEND = 0.50; // 50% margin-based, 50% multi-factor composite
    const existingHomeProb = homeWinProb;
    const existingAwayProb = awayWinProb;

    homeWinProb = existingHomeProb * (1 - BLEND) + marginProb * BLEND;
    awayWinProb = existingAwayProb * (1 - BLEND) + marginAwayProb * BLEND;
    // Keep draw proportional
    const nonDrawScale = (existingHomeProb + existingAwayProb) > 0
      ? (homeWinProb + awayWinProb) / (existingHomeProb + existingAwayProb)
      : 1;
    drawProb = drawProb * nonDrawScale;

    // Re-normalize to 100
    const blendedTotal = homeWinProb + awayWinProb + drawProb;
    homeWinProb = (homeWinProb / blendedTotal) * 100;
    awayWinProb = (awayWinProb / blendedTotal) * 100;
    drawProb = (drawProb / blendedTotal) * 100;

    console.log(`[ANALYTICS] Margin blend (margin=${projectedHomeMargin.toFixed(1)}): marginProb=${marginProb.toFixed(1)}% → blended home=${homeWinProb.toFixed(1)}%`);
  }

  // ── AFL Pattern Adjustment (probability space) ────────────────────────────────
  // Applied AFTER sigmoid/margin-blend conversions so the cap is explicitly in
  // probability terms. playerImpactScore differential: ±5 pct-point cap (task spec).
  // quarterBias (Q4-Q1 momentum): additional ±2 pct-point contribution.
  // Hard cap: total AFL pattern adjustment ≤ ±5 percentage points.
  if (match.league === 'AFL') {
    try {
      const homeSd = (homePattern?.sportData ?? {}) as Record<string, unknown>;
      const awaySd = (awayPattern?.sportData ?? {}) as Record<string, unknown>;

      let probAdj = 0;

      const homeImpact = homeSd.playerImpactScore != null ? Number(homeSd.playerImpactScore) : null;
      const awayImpact = awaySd.playerImpactScore != null ? Number(awaySd.playerImpactScore) : null;
      if (homeImpact !== null && awayImpact !== null) {
        // Impact range 0–100; differential [−100, +100] → ±5 pct-point max
        probAdj += Math.max(-5, Math.min(5, (homeImpact - awayImpact) / 100 * 5.0));
      }

      const homeQBias = homeSd.quarterBias != null ? Number(homeSd.quarterBias) : null;
      const awayQBias = awaySd.quarterBias != null ? Number(awaySd.quarterBias) : null;
      if (homeQBias !== null && awayQBias !== null) {
        // quarterBias in pts-per-quarter; 20pt swing → ±2 pct-point contribution
        probAdj += Math.max(-2, Math.min(2, (homeQBias - awayQBias) * 0.1));
      }

      // Hard cap: total AFL pattern shift ≤ ±5 pct-points
      probAdj = Math.max(-5, Math.min(5, probAdj));

      if (Math.abs(probAdj) > 0.01) {
        homeWinProb = Math.max(1, Math.min(99, homeWinProb + probAdj));
        awayWinProb = Math.max(1, Math.min(99, awayWinProb - probAdj));
        // Re-normalise to 100
        const aflTotal = homeWinProb + awayWinProb + drawProb;
        homeWinProb = (homeWinProb / aflTotal) * 100;
        awayWinProb = (awayWinProb / aflTotal) * 100;
        drawProb = (drawProb / aflTotal) * 100;
        console.log(`[ANALYTICS] AFL pattern prob adj: ${probAdj > 0 ? '+' : ''}${probAdj.toFixed(2)}% (impact: ${homeImpact ?? 'N/A'}→${awayImpact ?? 'N/A'}, qBias: ${homeQBias ?? 'N/A'}→${awayQBias ?? 'N/A'}) → home=${homeWinProb.toFixed(1)}%`);
      }
    } catch {
      // Non-fatal — skip AFL pattern probability adjustment on error
    }
  }

  // ── NRL Pattern Adjustment (probability space) ────────────────────────────────
  // Reads NRL sport_data: B2B flag (home or away team playing second game in 7 days)
  // and State of Origin period (May–July call-up disruption). Both reduce the
  // affected team's win probability modestly (≤ 3 pct-points combined).
  if (match.league === 'NRL') {
    try {
      const homeSd = (homePattern?.sportData ?? {}) as Record<string, unknown>;
      const awaySd = (awayPattern?.sportData ?? {}) as Record<string, unknown>;

      let nrlProbAdj = 0; // positive = home favoured

      // B2B penalty: only applied when a team IS currently on short rest for this fixture.
      // isCurrentB2b is true when the team's most recent FINAL game was ≤ 7 days ago.
      // If on short rest, scale the penalty by their historical B2B loss rate.
      const homeIsB2b = homeSd.isCurrentB2b === true;
      const awayIsB2b = awaySd.isCurrentB2b === true;
      if (homeIsB2b || awayIsB2b) {
        const homeB2bGames = homeSd.b2bGames != null ? Number(homeSd.b2bGames) : 0;
        const awayB2bGames = awaySd.b2bGames != null ? Number(awaySd.b2bGames) : 0;
        const homeB2bLosses = homeSd.b2bLosses != null ? Number(homeSd.b2bLosses) : 0;
        const awayB2bLosses = awaySd.b2bLosses != null ? Number(awaySd.b2bLosses) : 0;
        // Historical B2B loss rate (0–1); default 0.5 if no history to avoid over-penalising
        const homeB2bStress = homeIsB2b ? (homeB2bGames > 0 ? homeB2bLosses / homeB2bGames : 0.5) : 0;
        const awayB2bStress = awayIsB2b ? (awayB2bGames > 0 ? awayB2bLosses / awayB2bGames : 0.5) : 0;
        // Positive = away team more B2B-stressed (benefits home); negative = home more stressed
        nrlProbAdj += Math.max(-2, Math.min(2, (awayB2bStress - homeB2bStress) * 4));
      }

      // State of Origin disruption: only active during the live Origin window (May–July).
      // Uses isCurrentOriginWindow flag — a now-flag set at pattern compute time, not a
      // historical aggregate, so it always reflects the current fixture's seasonal context.
      const homeInOriginWindow = homeSd.isCurrentOriginWindow === true;
      const awayInOriginWindow = awaySd.isCurrentOriginWindow === true;
      if (homeInOriginWindow || awayInOriginWindow) {
        const homeOriginWR = homeSd.originWinRate != null ? Number(homeSd.originWinRate) : 50;
        const awayOriginWR = awaySd.originWinRate != null ? Number(awaySd.originWinRate) : 50;
        // Differential in origin win rate: +50% gap → ±1 pct-point max
        nrlProbAdj += Math.max(-1, Math.min(1, (homeOriginWR - awayOriginWR) / 50));
      }

      // Hard cap: NRL pattern shift ≤ ±3 pct-points
      nrlProbAdj = Math.max(-3, Math.min(3, nrlProbAdj));

      if (Math.abs(nrlProbAdj) > 0.01) {
        homeWinProb = Math.max(1, Math.min(99, homeWinProb + nrlProbAdj));
        awayWinProb = Math.max(1, Math.min(99, awayWinProb - nrlProbAdj));
        const nrlTotal = homeWinProb + awayWinProb + drawProb;
        homeWinProb = (homeWinProb / nrlTotal) * 100;
        awayWinProb = (awayWinProb / nrlTotal) * 100;
        drawProb = (drawProb / nrlTotal) * 100;
        console.log(`[ANALYTICS] NRL pattern prob adj: ${nrlProbAdj > 0 ? '+' : ''}${nrlProbAdj.toFixed(2)}% (b2b/origin) → home=${homeWinProb.toFixed(1)}%`);
      }
    } catch {
      // Non-fatal — skip NRL pattern probability adjustment on error
    }
  }

  // ── NHL Player Impact Adjustment (probability space) ──────────────────────────
  // Mirrors AFL pattern approach: reads playerImpactScore (0–100) from each team's
  // sport_data. Differential capped at ±4 pct-points (NHL is lower variance than AFL).
  if (match.league === 'NHL') {
    try {
      const homeSd = (homePattern?.sportData ?? {}) as Record<string, unknown>;
      const awaySd = (awayPattern?.sportData ?? {}) as Record<string, unknown>;

      const homeImpact = homeSd.playerImpactScore != null ? Number(homeSd.playerImpactScore) : null;
      const awayImpact = awaySd.playerImpactScore != null ? Number(awaySd.playerImpactScore) : null;

      if (homeImpact !== null && awayImpact !== null) {
        // Impact range 0–100; differential [−100, +100] → ±4 pct-point max (NHL is tighter than AFL)
        let nhlImpactAdj = Math.max(-4, Math.min(4, (homeImpact - awayImpact) / 100 * 4.0));

        if (Math.abs(nhlImpactAdj) > 0.01) {
          homeWinProb = Math.max(1, Math.min(99, homeWinProb + nhlImpactAdj));
          awayWinProb = Math.max(1, Math.min(99, awayWinProb - nhlImpactAdj));
          const nhlTotal = homeWinProb + awayWinProb + drawProb;
          homeWinProb = (homeWinProb / nhlTotal) * 100;
          awayWinProb = (awayWinProb / nhlTotal) * 100;
          drawProb = (drawProb / nhlTotal) * 100;
          console.log(`[ANALYTICS] NHL player impact adj: ${nhlImpactAdj > 0 ? '+' : ''}${nhlImpactAdj.toFixed(2)}% (home=${homeImpact}, away=${awayImpact}) → home=${homeWinProb.toFixed(1)}%`);
        }
      }
    } catch {
      // Non-fatal — skip NHL player impact probability adjustment on error
    }
  }

  // ── NBA Rolling Four Factors Adjustment (probability space) ──────────────────
  // Uses official NBA CDN boxscore data (last 7 games per team) stored in sport_data.
  // Applies Dean Oliver's Four Factors weights to compute a net advantage differential.
  // Hard cap: total NBA CDN pattern shift ≤ ±5 pct-points.
  if (match.league === 'NBA') {
    try {
      const homeSd = (homePattern?.sportData ?? {}) as Record<string, unknown>;
      const awaySd = (awayPattern?.sportData ?? {}) as Record<string, unknown>;

      const homeGames = homeSd.cdnGamesAnalyzed != null ? Number(homeSd.cdnGamesAnalyzed) : 0;
      const awayGames = awaySd.cdnGamesAnalyzed != null ? Number(awaySd.cdnGamesAnalyzed) : 0;

      if (homeGames >= 3 && awayGames >= 3) {
        const homeEfg = Number(homeSd.cdnEfgPct ?? 0);
        const awayEfg = Number(awaySd.cdnEfgPct ?? 0);
        const homeTov = Number(homeSd.cdnTovPct ?? 0);
        const awayTov = Number(awaySd.cdnTovPct ?? 0);
        const homeOrb = Number(homeSd.cdnOrbPct ?? 0);
        const awayOrb = Number(awaySd.cdnOrbPct ?? 0);
        const homeFtr = Number(homeSd.cdnFtr ?? 0);
        const awayFtr = Number(awaySd.cdnFtr ?? 0);

        // Dean Oliver weights: eFG 40%, TOV 25%, ORB 20%, FTr 15%
        // Positive = home advantage; note TOV is flipped (lower is better)
        const netAdv =
          (homeEfg - awayEfg) * 0.40 +
          (awayTov - homeTov) * 0.25 +   // flipped: higher away TOV = home advantage
          (homeOrb - awayOrb) * 0.20 +
          (homeFtr - awayFtr) * 0.15;

        // Scale: ±10 combined unit advantage → ±4 pct-points (conservative, not duplicating teamStats)
        let nbaCdnAdj = Math.max(-5, Math.min(5, netAdv * 0.4));

        if (Math.abs(nbaCdnAdj) > 0.01) {
          homeWinProb = Math.max(1, Math.min(99, homeWinProb + nbaCdnAdj));
          awayWinProb = Math.max(1, Math.min(99, awayWinProb - nbaCdnAdj));
          const nbaTotal = homeWinProb + awayWinProb + drawProb;
          homeWinProb = (homeWinProb / nbaTotal) * 100;
          awayWinProb = (awayWinProb / nbaTotal) * 100;
          drawProb    = (drawProb    / nbaTotal) * 100;
          console.log(
            `[ANALYTICS] NBA CDN Four Factors adj: ${nbaCdnAdj > 0 ? '+' : ''}${nbaCdnAdj.toFixed(2)}% ` +
            `(eFG: ${homeEfg.toFixed(1)} vs ${awayEfg.toFixed(1)}, ` +
            `TOV%: ${homeTov.toFixed(1)} vs ${awayTov.toFixed(1)}, ` +
            `ORB%: ${homeOrb.toFixed(1)} vs ${awayOrb.toFixed(1)}) ` +
            `→ home=${homeWinProb.toFixed(1)}%`
          );
        }
      }
    } catch {
      // Non-fatal — skip NBA CDN Four Factors adjustment on error
    }
  }

  console.log(`[ANALYTICS] Probabilities - Home: ${homeWinProb.toFixed(1)}%, Away: ${awayWinProb.toFixed(1)}%, Draw: ${drawProb.toFixed(1)}%`);

  // Determine recommendation
  // CONSISTENCY GUARANTEE: When a projected score margin exists, the moneyline
  // pick MUST align with it. Pattern recognition and ML signals already feed
  // into the projected score via the spread service, so the projected margin
  // is the single source of truth for "who we think wins". This prevents the
  // bad-look case of (e.g.) "Lakers -9 projected, but pick = Houston".
  let recommendation: "HOME" | "AWAY" | "DRAW";
  const isEpl = match.league === "EPL";
  if (projectedHomeMargin !== undefined) {
    // EPL: only call a draw when the projected margin is essentially flat AND
    // the draw probability is meaningfully high. Otherwise follow the margin.
    if (isEpl && Math.abs(projectedHomeMargin) < 0.5 && drawProb >= 26) {
      recommendation = "DRAW";
    } else if (projectedHomeMargin > 0) {
      recommendation = "HOME";
    } else if (projectedHomeMargin < 0) {
      recommendation = "AWAY";
    } else {
      // Exact zero margin — fall back to probabilities
      recommendation = isEpl && drawProb >= 26
        ? "DRAW"
        : (homeWinProb >= awayWinProb ? "HOME" : "AWAY");
    }
  } else {
    // No spread projection available — fall back to pure probability ranking
    if (isEpl && drawProb >= 26) {
      recommendation = "DRAW";
    } else if (homeWinProb > awayWinProb) {
      recommendation = "HOME";
    } else {
      recommendation = "AWAY";
    }
  }
  console.log(
    `[ANALYTICS] Recommendation=${recommendation} ` +
    `(margin=${projectedHomeMargin?.toFixed(1) ?? 'n/a'}, ` +
    `home=${homeWinProb.toFixed(1)}%, away=${awayWinProb.toFixed(1)}%, draw=${drawProb.toFixed(1)}%)`
  );

  // Determine confidence level
  const maxProb = Math.max(homeWinProb, awayWinProb, drawProb);
  let confidence: "very_low" | "low" | "moderate" | "high" | "very_high";
  
  if (maxProb < 40) confidence = "very_low";
  else if (maxProb < 50) confidence = "low";
  else if (maxProb < 60) confidence = "moderate";
  else if (maxProb < 70) confidence = "high";
  else confidence = "very_high";

  // Build key factors with real numbers so the AI has concrete data to cite
  const keyFactors: string[] = [];

  // Elo gap — only flag when meaningful (>30 points)
  const homeEloVal = homeAnalytics.eloRating || 1500;
  const awayEloVal = awayAnalytics.eloRating || 1500;
  const eloDiffAbs = Math.abs(homeEloVal - awayEloVal);
  if (eloDiffAbs > 30) {
    const betterTeam = homeEloVal > awayEloVal ? homeTeam.name : awayTeam.name;
    const higherElo = Math.max(homeEloVal, awayEloVal).toFixed(0);
    const lowerElo = Math.min(homeEloVal, awayEloVal).toFixed(0);
    keyFactors.push(`${betterTeam} hold a ${eloDiffAbs.toFixed(0)}-point Elo advantage (${higherElo} vs ${lowerElo})`);
  }

  // Offensive output gap with actual scores
  if (Math.abs(homeAnalytics.offensiveRating - awayAnalytics.offensiveRating) > 15) {
    const better = homeAnalytics.offensiveRating > awayAnalytics.offensiveRating ? homeTeam.name : awayTeam.name;
    const higherOff = Math.max(homeAnalytics.offensiveRating, awayAnalytics.offensiveRating).toFixed(1);
    const lowerOff = Math.min(homeAnalytics.offensiveRating, awayAnalytics.offensiveRating).toFixed(1);
    const gap = (Math.abs(homeAnalytics.offensiveRating - awayAnalytics.offensiveRating)).toFixed(1);
    keyFactors.push(`${better} offensive output ${higherOff}/100 vs ${lowerOff}/100 — a ${gap}-point gap`);
  }

  // Form comparison with actual scores
  if (Math.abs(homeAnalytics.recentFormScore - awayAnalytics.recentFormScore) > 20) {
    const better = homeAnalytics.recentFormScore > awayAnalytics.recentFormScore ? homeTeam.name : awayTeam.name;
    const homeForm = homeAnalytics.recentFormScore.toFixed(0);
    const awayForm = awayAnalytics.recentFormScore.toFixed(0);
    const gap = Math.abs(homeAnalytics.recentFormScore - awayAnalytics.recentFormScore).toFixed(0);
    keyFactors.push(`${better} in sharply better recent form — ${homeTeam.name} ${homeForm}/100 vs ${awayTeam.name} ${awayForm}/100 (${gap}-point gap)`);
  }

  // Injury impact with actual scores (lower = worse)
  if (homeAnalytics.injuryImpact < 85 || awayAnalytics.injuryImpact < 85) {
    const homeInj = homeAnalytics.injuryImpact.toFixed(0);
    const awayInj = awayAnalytics.injuryImpact.toFixed(0);
    if (homeAnalytics.injuryImpact < awayAnalytics.injuryImpact) {
      keyFactors.push(`${homeTeam.name} injury-depleted — roster health ${homeInj}/100 vs ${awayTeam.name} ${awayInj}/100`);
    } else {
      keyFactors.push(`${awayTeam.name} injury-depleted — roster health ${awayInj}/100 vs ${homeTeam.name} ${homeInj}/100`);
    }
  }

  // H2H with actual win counts — only if at least one team has recorded wins
  if (historicalMatchups.length > 0 && (Math.abs(h2h.homeAdvantage) > 10 || Math.abs(h2h.awayAdvantage) > 10)) {
    let h2hHomeWins = 0;
    let h2hAwayWins = 0;
    for (const g of historicalMatchups) {
      if (g.winnerId === homeTeam.id) h2hHomeWins++;
      else if (g.winnerId === awayTeam.id) h2hAwayWins++;
    }
    if (h2hHomeWins + h2hAwayWins > 0) {
      const dominant = h2hHomeWins > h2hAwayWins ? homeTeam.name : awayTeam.name;
      const domWins = Math.max(h2hHomeWins, h2hAwayWins);
      const subWins = Math.min(h2hHomeWins, h2hAwayWins);
      keyFactors.push(`${dominant} leads head-to-head ${domWins}-${subWins} in last ${historicalMatchups.length} meetings`);
    }
  }

  // Home advantage — always include but with actual point value
  keyFactors.push(`${homeTeam.name} at home (+${homeAnalytics.homeAdvantage.toFixed(1)} pts field advantage, Elo ${homeEloVal.toFixed(0)} vs away Elo ${awayEloVal.toFixed(0)})`);

  // News-feed signals (Phase 8) — surface only when meaningful
  if (homeAnalytics.newsSignals && awayAnalytics.newsSignals) {
    const newsReason = newsSignalsToReason(homeAnalytics.newsSignals, awayAnalytics.newsSignals);
    if (newsReason) keyFactors.push(newsReason);
  }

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
