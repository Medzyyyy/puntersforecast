import { db } from "../db";
import { spreadPredictions, matches, teams, type SpreadPrediction } from "@shared/schema";
import { eq, desc, isNull, sql, or, and } from "drizzle-orm";
import { calculateTeamMetrics } from "./ml/player-stats-aggregator";
import { getTeamLastResults, getNBAInjuries, getTeamRecentGames } from "./balldontlie-api";

const MODEL_VERSION = "1.2"; // Updated to use real team averages

const LEAGUE_DEFAULTS: Record<string, { avgScore: number; minGames: number }> = {
  NBA: { avgScore: 112, minGames: 3 },
  EPL: { avgScore: 1.5, minGames: 3 },
  NFL: { avgScore: 23, minGames: 2 },
  MLB: { avgScore: 4.5, minGames: 3 },
};

const HOME_COURT_ADVANTAGE: Record<string, number> = {
  NBA: 2.5,
  EPL: 0.3,
  NFL: 2.5,
  MLB: 0.3,
};

/**
 * Calculate team's average score from completed matches in our database
 * Uses last N games where team played (home or away)
 */
async function getTeamAverageScore(
  teamId: string,
  league: string,
  lastNGames: number = 10
): Promise<{ avgScored: number; avgAllowed: number; gamesFound: number; form: string[] }> {
  const defaults = LEAGUE_DEFAULTS[league] || LEAGUE_DEFAULTS.NBA;
  
  try {
    // Get completed matches where this team played (home or away)
    const completedMatches = await db
      .select({
        homeTeamId: matches.homeTeamId,
        awayTeamId: matches.awayTeamId,
        scoreHome: matches.scoreHome,
        scoreAway: matches.scoreAway,
      })
      .from(matches)
      .where(
        and(
          eq(matches.status, "FINAL"),
          eq(matches.league, league),
          or(
            eq(matches.homeTeamId, teamId),
            eq(matches.awayTeamId, teamId)
          )
        )
      )
      .orderBy(desc(matches.createdAt))
      .limit(lastNGames);

    if (completedMatches.length === 0) {
      console.log(`[TEAM-AVG] No completed games found for team ${teamId} in ${league}`);
      return { 
        avgScored: defaults.avgScore, 
        avgAllowed: defaults.avgScore, 
        gamesFound: 0,
        form: []
      };
    }

    let totalScored = 0;
    let totalAllowed = 0;
    const form: string[] = [];

    for (const match of completedMatches) {
      const isHome = match.homeTeamId === teamId;
      const scored = isHome ? match.scoreHome : match.scoreAway;
      const allowed = isHome ? match.scoreAway : match.scoreHome;
      
      totalScored += scored;
      totalAllowed += allowed;
      
      // Track W/L for form
      form.push(scored > allowed ? 'W' : scored < allowed ? 'L' : 'D');
    }

    const avgScored = totalScored / completedMatches.length;
    const avgAllowed = totalAllowed / completedMatches.length;

    console.log(`[TEAM-AVG] ${teamId}: ${completedMatches.length} games, avg scored ${avgScored.toFixed(1)}, avg allowed ${avgAllowed.toFixed(1)}, form ${form.slice(0, 5).join('-')}`);
    
    return {
      avgScored,
      avgAllowed,
      gamesFound: completedMatches.length,
      form: form.slice(0, 5), // Last 5 for form display
    };
  } catch (error) {
    console.error(`[TEAM-AVG] Error calculating team average for ${teamId}:`, error);
    return { 
      avgScored: defaults.avgScore, 
      avgAllowed: defaults.avgScore, 
      gamesFound: 0,
      form: []
    };
  }
}

interface SpreadAnalysis {
  homeScore: number;
  awayScore: number;
  spread: number;
  total: number;
  spreadConfidence: number;
  totalConfidence: number;
  homeTeamForm: string;
  awayTeamForm: string;
  keyFactors: string[];
  injuries: { player: string; team: string; status: string }[];
  h2hSummary: string;
  analysis: string;
}

export async function calculateProjectedScores(
  homeTeamId: string,
  awayTeamId: string,
  homeTeamName: string,
  awayTeamName: string,
  league: string
): Promise<SpreadAnalysis | null> {
  try {
    const leagueDefaults = LEAGUE_DEFAULTS[league] || LEAGUE_DEFAULTS.NBA;
    const homeAdvantage = HOME_COURT_ADVANTAGE[league] || 2.5;
    const keyFactors: string[] = [];

    console.log(`[SPREAD-PREDICT] Calculating for ${awayTeamName} @ ${homeTeamName} (${league})`);

    // Get REAL team averages from our completed matches database
    const [homeStats, awayStats] = await Promise.all([
      getTeamAverageScore(homeTeamId, league, 10),
      getTeamAverageScore(awayTeamId, league, 10),
    ]);

    // Use form from our database
    const homeTeamForm = homeStats.form.join("-") || "N/A";
    const awayTeamForm = awayStats.form.join("-") || "N/A";

    // Calculate data quality based on actual games found
    const totalGamesFound = homeStats.gamesFound + awayStats.gamesFound;
    const dataQuality = Math.min(totalGamesFound * 5, 100); // 0-100 based on data
    
    console.log(`[SPREAD-PREDICT] ${homeTeamName}: ${homeStats.gamesFound} games, avg ${homeStats.avgScored.toFixed(1)} PPG, allows ${homeStats.avgAllowed.toFixed(1)} PPG`);
    console.log(`[SPREAD-PREDICT] ${awayTeamName}: ${awayStats.gamesFound} games, avg ${awayStats.avgScored.toFixed(1)} PPG, allows ${awayStats.avgAllowed.toFixed(1)} PPG`);

    // Generate form-based key factors from our data
    const homeWins = homeStats.form.filter(r => r === 'W').length;
    const awayWins = awayStats.form.filter(r => r === 'W').length;
    
    if (homeWins >= 4) keyFactors.push(`${homeTeamName} on hot streak (${homeWins}-${homeStats.form.length - homeWins} last ${homeStats.form.length})`);
    if (awayWins >= 4) keyFactors.push(`${awayTeamName} on hot streak (${awayWins}-${awayStats.form.length - awayWins} last ${awayStats.form.length})`);
    if (homeWins <= 1 && homeStats.form.length >= 3) keyFactors.push(`${homeTeamName} struggling (${homeWins}-${homeStats.form.length - homeWins} last ${homeStats.form.length})`);
    if (awayWins <= 1 && awayStats.form.length >= 3) keyFactors.push(`${awayTeamName} struggling (${awayWins}-${awayStats.form.length - awayWins} last ${awayStats.form.length})`);

    // Add scoring trend factors
    if (homeStats.avgScored > leagueDefaults.avgScore * 1.08) {
      keyFactors.push(`${homeTeamName} high-scoring (${homeStats.avgScored.toFixed(1)} PPG)`);
    }
    if (awayStats.avgScored > leagueDefaults.avgScore * 1.08) {
      keyFactors.push(`${awayTeamName} high-scoring (${awayStats.avgScored.toFixed(1)} PPG)`);
    }
    if (homeStats.avgAllowed < leagueDefaults.avgScore * 0.92) {
      keyFactors.push(`${homeTeamName} strong defense (${homeStats.avgAllowed.toFixed(1)} allowed)`);
    }
    if (awayStats.avgAllowed < leagueDefaults.avgScore * 0.92) {
      keyFactors.push(`${awayTeamName} strong defense (${awayStats.avgAllowed.toFixed(1)} allowed)`);
    }

    // Calculate projected scores using REAL averages
    // Home team: (their avg scored + opponent's avg allowed) / 2 + home advantage
    // Away team: (their avg scored + opponent's avg allowed) / 2
    let homeScore = ((homeStats.avgScored + awayStats.avgAllowed) / 2) + homeAdvantage;
    let awayScore = ((awayStats.avgScored + homeStats.avgAllowed) / 2);

    // Round to nearest 0.5
    homeScore = Math.round(homeScore * 2) / 2;
    awayScore = Math.round(awayScore * 2) / 2;

    const spread = awayScore - homeScore;
    const total = homeScore + awayScore;

    // Confidence based on data quality
    const minGames = leagueDefaults.minGames;
    const hasEnoughData = homeStats.gamesFound >= minGames && awayStats.gamesFound >= minGames;
    const baseConfidence = hasEnoughData ? 60 : 50;
    const dataBonus = Math.min(dataQuality * 0.2, 20);
    const spreadConfidence = Math.round(baseConfidence + dataBonus);
    const totalConfidence = Math.round(baseConfidence + dataBonus - 5);

    // Try to get injuries from external API (optional enhancement)
    const injuries: { player: string; team: string; status: string }[] = [];
    if (league === "NBA") {
      try {
        const injuryData = await getNBAInjuries(homeTeamName, awayTeamName);
        for (const inj of injuryData) {
          injuries.push({
            player: inj.playerName,
            team: inj.teamName,
            status: inj.status,
          });
          if (inj.status === 'Out' || inj.status === 'Doubtful') {
            keyFactors.push(`${inj.playerName} (${inj.teamName}) ${inj.status.toLowerCase()}`);
          }
        }
      } catch (err) {
        // Injuries are optional enhancement
      }
    }

    // Build H2H summary from our own database
    let h2hSummary = "No recent H2H data";
    try {
      const h2hMatches = await db
        .select({
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          scoreHome: matches.scoreHome,
          scoreAway: matches.scoreAway,
        })
        .from(matches)
        .where(
          and(
            eq(matches.status, "FINAL"),
            eq(matches.league, league),
            or(
              and(eq(matches.homeTeamId, homeTeamId), eq(matches.awayTeamId, awayTeamId)),
              and(eq(matches.homeTeamId, awayTeamId), eq(matches.awayTeamId, homeTeamId))
            )
          )
        )
        .orderBy(desc(matches.startTime))
        .limit(5);

      if (h2hMatches.length > 0) {
        let homeTeamWins = 0;
        let awayTeamWins = 0;
        
        for (const match of h2hMatches) {
          const homeTeamIsHome = match.homeTeamId === homeTeamId;
          const homeTeamScore = homeTeamIsHome ? match.scoreHome : match.scoreAway;
          const awayTeamScore = homeTeamIsHome ? match.scoreAway : match.scoreHome;
          
          if (homeTeamScore > awayTeamScore) homeTeamWins++;
          else if (awayTeamScore > homeTeamScore) awayTeamWins++;
        }
        
        h2hSummary = `Last ${h2hMatches.length}: ${homeTeamName.split(' ').pop()} ${homeTeamWins}-${awayTeamWins}`;
        if (homeTeamWins > awayTeamWins) keyFactors.push(`${homeTeamName} leads H2H ${homeTeamWins}-${awayTeamWins}`);
        if (awayTeamWins > homeTeamWins) keyFactors.push(`${awayTeamName} leads H2H ${awayTeamWins}-${homeTeamWins}`);
      }
    } catch (err) {
      // H2H is optional enhancement
    }

    // Generate analysis text with real data
    const spreadFavorite = spread < 0 ? awayTeamName : homeTeamName;
    const spreadUnderdog = spread < 0 ? homeTeamName : awayTeamName;
    const spreadAmount = Math.abs(spread).toFixed(1);
    
    let analysis = "";
    if (hasEnoughData) {
      analysis = `${spreadFavorite} (${spread < 0 ? awayStats.avgScored.toFixed(1) : homeStats.avgScored.toFixed(1)} PPG) favored by ${spreadAmount} over ${spreadUnderdog} (${spread < 0 ? homeStats.avgScored.toFixed(1) : awayStats.avgScored.toFixed(1)} PPG). `;
      analysis += `Projected total: ${total.toFixed(1)} based on ${homeStats.gamesFound + awayStats.gamesFound} games of data. `;
    } else {
      analysis = `Limited data available (${totalGamesFound} games). ${spreadFavorite} projected favorite by ${spreadAmount}. `;
    }
    
    if (keyFactors.length > 0) {
      analysis += keyFactors.slice(0, 2).join("; ") + ".";
    }

    console.log(`[SPREAD-PREDICT] RESULT: ${awayTeamName} ${awayScore} @ ${homeTeamName} ${homeScore}`);
    console.log(`[SPREAD-PREDICT] Spread: ${spread > 0 ? '+' : ''}${spread.toFixed(1)}, Total: ${total.toFixed(1)}, Confidence: ${spreadConfidence}%`);

    return {
      homeScore,
      awayScore,
      spread,
      total,
      spreadConfidence: Math.min(Math.max(spreadConfidence, 50), 85),
      totalConfidence: Math.min(Math.max(totalConfidence, 50), 80),
      homeTeamForm,
      awayTeamForm,
      keyFactors,
      injuries,
      h2hSummary,
      analysis,
    };
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error calculating scores:`, error);
    return null;
  }
}

export async function createSpreadPrediction(
  matchId: string,
  league: string,
  homeTeamId: string,
  awayTeamId: string,
  homeTeamName: string,
  awayTeamName: string
): Promise<SpreadPrediction | null> {
  try {
    const existing = await db
      .select()
      .from(spreadPredictions)
      .where(eq(spreadPredictions.matchId, matchId))
      .limit(1);

    if (existing.length > 0) {
      console.log(`[SPREAD-PREDICT] Prediction already exists for match ${matchId}`);
      return existing[0];
    }

    const scores = await calculateProjectedScores(homeTeamId, awayTeamId, homeTeamName, awayTeamName, league);
    if (!scores) {
      return null;
    }

    const [prediction] = await db
      .insert(spreadPredictions)
      .values({
        matchId,
        league,
        predictedHomeScore: scores.homeScore,
        predictedAwayScore: scores.awayScore,
        predictedSpread: scores.spread,
        predictedTotal: scores.total,
        spreadConfidence: scores.spreadConfidence,
        totalConfidence: scores.totalConfidence,
        analysis: scores.analysis,
        homeTeamForm: scores.homeTeamForm,
        awayTeamForm: scores.awayTeamForm,
        keyFactors: JSON.stringify(scores.keyFactors),
        injuries: JSON.stringify(scores.injuries),
        h2hSummary: scores.h2hSummary,
        modelVersion: MODEL_VERSION,
      })
      .returning();

    console.log(`[SPREAD-PREDICT] Created prediction for ${matchId}: Spread ${scores.spread}, Total ${scores.total}, Analysis: ${scores.analysis}`);
    return prediction;
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error creating prediction:`, error);
    return null;
  }
}

export async function getSpreadPredictions(league?: string): Promise<SpreadPrediction[]> {
  try {
    const query = league
      ? db.select().from(spreadPredictions).where(eq(spreadPredictions.league, league))
      : db.select().from(spreadPredictions);

    return await query.orderBy(desc(spreadPredictions.createdAt));
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error fetching predictions:`, error);
    return [];
  }
}

export async function getPendingSpreadPredictions(): Promise<any[]> {
  try {
    const homeTeams = db.$with('home_teams').as(
      db.select({ id: teams.id, name: teams.name }).from(teams)
    );
    const awayTeams = db.$with('away_teams').as(
      db.select({ id: teams.id, name: teams.name }).from(teams)
    );

    const predictions = await db
      .with(homeTeams, awayTeams)
      .select({
        id: spreadPredictions.id,
        matchId: spreadPredictions.matchId,
        league: spreadPredictions.league,
        predictedHomeScore: spreadPredictions.predictedHomeScore,
        predictedAwayScore: spreadPredictions.predictedAwayScore,
        predictedSpread: spreadPredictions.predictedSpread,
        predictedTotal: spreadPredictions.predictedTotal,
        spreadConfidence: spreadPredictions.spreadConfidence,
        totalConfidence: spreadPredictions.totalConfidence,
        spreadResult: spreadPredictions.spreadResult,
        totalResult: spreadPredictions.totalResult,
        analysis: spreadPredictions.analysis,
        homeTeamForm: spreadPredictions.homeTeamForm,
        awayTeamForm: spreadPredictions.awayTeamForm,
        keyFactors: spreadPredictions.keyFactors,
        injuries: spreadPredictions.injuries,
        h2hSummary: spreadPredictions.h2hSummary,
        createdAt: spreadPredictions.createdAt,
        homeTeamName: homeTeams.name,
        awayTeamName: awayTeams.name,
        matchStartTime: matches.startTime,
        matchStatus: matches.status,
        actualHomeScore: matches.scoreHome,
        actualAwayScore: matches.scoreAway,
      })
      .from(spreadPredictions)
      .innerJoin(matches, eq(spreadPredictions.matchId, matches.id))
      .innerJoin(homeTeams, eq(matches.homeTeamId, homeTeams.id))
      .innerJoin(awayTeams, eq(matches.awayTeamId, awayTeams.id))
      .where(isNull(spreadPredictions.spreadResult))
      .orderBy(desc(spreadPredictions.createdAt));

    return predictions;
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error fetching pending predictions:`, error);
    return [];
  }
}

export async function getGradedSpreadPredictions(limit: number = 20): Promise<any[]> {
  try {
    const homeTeams = db.$with('home_teams').as(
      db.select({ id: teams.id, name: teams.name }).from(teams)
    );
    const awayTeams = db.$with('away_teams').as(
      db.select({ id: teams.id, name: teams.name }).from(teams)
    );

    const predictions = await db
      .with(homeTeams, awayTeams)
      .select({
        id: spreadPredictions.id,
        matchId: spreadPredictions.matchId,
        league: spreadPredictions.league,
        predictedHomeScore: spreadPredictions.predictedHomeScore,
        predictedAwayScore: spreadPredictions.predictedAwayScore,
        predictedSpread: spreadPredictions.predictedSpread,
        predictedTotal: spreadPredictions.predictedTotal,
        spreadConfidence: spreadPredictions.spreadConfidence,
        totalConfidence: spreadPredictions.totalConfidence,
        spreadResult: spreadPredictions.spreadResult,
        totalResult: spreadPredictions.totalResult,
        spreadError: spreadPredictions.spreadError,
        totalError: spreadPredictions.totalError,
        actualHomeScore: spreadPredictions.actualHomeScore,
        actualAwayScore: spreadPredictions.actualAwayScore,
        analysis: spreadPredictions.analysis,
        homeTeamForm: spreadPredictions.homeTeamForm,
        awayTeamForm: spreadPredictions.awayTeamForm,
        keyFactors: spreadPredictions.keyFactors,
        injuries: spreadPredictions.injuries,
        h2hSummary: spreadPredictions.h2hSummary,
        createdAt: spreadPredictions.createdAt,
        gradedAt: spreadPredictions.gradedAt,
        homeTeamName: homeTeams.name,
        awayTeamName: awayTeams.name,
        matchStartTime: matches.startTime,
      })
      .from(spreadPredictions)
      .innerJoin(matches, eq(spreadPredictions.matchId, matches.id))
      .innerJoin(homeTeams, eq(matches.homeTeamId, homeTeams.id))
      .innerJoin(awayTeams, eq(matches.awayTeamId, awayTeams.id))
      .where(sql`${spreadPredictions.spreadResult} IS NOT NULL`)
      .orderBy(desc(spreadPredictions.gradedAt))
      .limit(limit);

    return predictions;
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error fetching graded predictions:`, error);
    return [];
  }
}

export async function gradeSpreadPrediction(
  predictionId: string,
  spreadResult: "WON" | "LOST" | "PUSH",
  totalResult: "OVER_WON" | "UNDER_WON" | "PUSH",
  actualHomeScore?: number,
  actualAwayScore?: number
): Promise<SpreadPrediction | null> {
  try {
    const [existing] = await db
      .select()
      .from(spreadPredictions)
      .where(eq(spreadPredictions.id, predictionId))
      .limit(1);

    if (!existing) {
      console.log(`[SPREAD-PREDICT] Prediction ${predictionId} not found`);
      return null;
    }

    let spreadError: number | undefined;
    let totalError: number | undefined;

    if (actualHomeScore !== undefined && actualAwayScore !== undefined) {
      const actualMargin = actualHomeScore - actualAwayScore;
      const predictedMargin = existing.predictedHomeScore - existing.predictedAwayScore;
      spreadError = Math.abs(predictedMargin - actualMargin);

      const actualTotal = actualHomeScore + actualAwayScore;
      totalError = Math.abs(existing.predictedTotal - actualTotal);
    }

    const [updated] = await db
      .update(spreadPredictions)
      .set({
        spreadResult,
        totalResult,
        actualHomeScore,
        actualAwayScore,
        spreadError,
        totalError,
        gradedAt: new Date(),
      })
      .where(eq(spreadPredictions.id, predictionId))
      .returning();

    console.log(`[SPREAD-PREDICT] Graded prediction ${predictionId}: Spread=${spreadResult}, Total=${totalResult}`);

    if (spreadError !== undefined) {
      console.log(`[SPREAD-PREDICT] Error tracking: SpreadError=${spreadError.toFixed(1)}, TotalError=${totalError?.toFixed(1)}`);
    }

    return updated;
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error grading prediction:`, error);
    return null;
  }
}

export async function getSpreadPredictionStats(): Promise<{
  totalPredictions: number;
  gradedPredictions: number;
  spreadWins: number;
  spreadLosses: number;
  totalWins: number;
  totalLosses: number;
  avgSpreadError: number | null;
  avgTotalError: number | null;
}> {
  try {
    const all = await db.select().from(spreadPredictions);

    const graded = all.filter((p) => p.spreadResult !== null);
    const spreadWins = graded.filter((p) => p.spreadResult === "WON").length;
    const spreadLosses = graded.filter((p) => p.spreadResult === "LOST").length;
    const totalWins = graded.filter((p) => p.totalResult?.includes("WON")).length;
    const totalLosses = graded.filter((p) => p.totalResult && !p.totalResult.includes("WON") && p.totalResult !== "PUSH").length;

    const spreadErrors = graded.filter((p) => p.spreadError !== null).map((p) => p.spreadError as number);
    const totalErrors = graded.filter((p) => p.totalError !== null).map((p) => p.totalError as number);

    const avgSpreadError = spreadErrors.length > 0
      ? spreadErrors.reduce((a, b) => a + b, 0) / spreadErrors.length
      : null;
    const avgTotalError = totalErrors.length > 0
      ? totalErrors.reduce((a, b) => a + b, 0) / totalErrors.length
      : null;

    return {
      totalPredictions: all.length,
      gradedPredictions: graded.length,
      spreadWins,
      spreadLosses,
      totalWins,
      totalLosses,
      avgSpreadError,
      avgTotalError,
    };
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error fetching stats:`, error);
    return {
      totalPredictions: 0,
      gradedPredictions: 0,
      spreadWins: 0,
      spreadLosses: 0,
      totalWins: 0,
      totalLosses: 0,
      avgSpreadError: null,
      avgTotalError: null,
    };
  }
}
