import { db } from "../db";
import { spreadPredictions, matches, teams, type SpreadPrediction } from "@shared/schema";
import { eq, desc, isNull, sql } from "drizzle-orm";
import { calculateTeamMetrics } from "./ml/player-stats-aggregator";
import { getTeamLastResults, getNBAInjuries, getTeamRecentGames } from "./balldontlie-api";

const MODEL_VERSION = "1.1";

const NBA_DEFAULTS = {
  offensiveRating: 112,
  defensiveRating: 112,
  pace: 100,
};

const HOME_COURT_ADVANTAGE = 2.5;
const PACE_FACTOR = 0.48;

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
    if (league !== "NBA") {
      console.log(`[SPREAD-PREDICT] Only NBA supported for now, got ${league}`);
      return null;
    }

    let homeMetrics = { ...NBA_DEFAULTS };
    let awayMetrics = { ...NBA_DEFAULTS };
    let dataQuality = 0;
    const keyFactors: string[] = [];

    // Fetch team stats
    try {
      const homeStats = await calculateTeamMetrics(homeTeamId, 10);
      if (homeStats) {
        homeMetrics = {
          offensiveRating: homeStats.offensiveRating || NBA_DEFAULTS.offensiveRating,
          defensiveRating: homeStats.defensiveRating || NBA_DEFAULTS.defensiveRating,
          pace: homeStats.pace || NBA_DEFAULTS.pace,
        };
        dataQuality += 40;
        console.log(`[SPREAD-PREDICT] ${homeTeamName} stats: ORtg=${homeMetrics.offensiveRating.toFixed(1)}, DRtg=${homeMetrics.defensiveRating.toFixed(1)}, Pace=${homeMetrics.pace.toFixed(1)}`);
      }
    } catch (err) {
      console.log(`[SPREAD-PREDICT] Using defaults for ${homeTeamName}`);
    }

    try {
      const awayStats = await calculateTeamMetrics(awayTeamId, 10);
      if (awayStats) {
        awayMetrics = {
          offensiveRating: awayStats.offensiveRating || NBA_DEFAULTS.offensiveRating,
          defensiveRating: awayStats.defensiveRating || NBA_DEFAULTS.defensiveRating,
          pace: awayStats.pace || NBA_DEFAULTS.pace,
        };
        dataQuality += 40;
        console.log(`[SPREAD-PREDICT] ${awayTeamName} stats: ORtg=${awayMetrics.offensiveRating.toFixed(1)}, DRtg=${awayMetrics.defensiveRating.toFixed(1)}, Pace=${awayMetrics.pace.toFixed(1)}`);
      }
    } catch (err) {
      console.log(`[SPREAD-PREDICT] Using defaults for ${awayTeamName}`);
    }

    // Fetch team form (last 5 results)
    let homeTeamForm = "";
    let awayTeamForm = "";
    try {
      const [homeResults, awayResults] = await Promise.all([
        getTeamLastResults(homeTeamName, 5),
        getTeamLastResults(awayTeamName, 5),
      ]);
      homeTeamForm = homeResults.join("-") || "N/A";
      awayTeamForm = awayResults.join("-") || "N/A";
      
      const homeWins = homeResults.filter(r => r === 'W').length;
      const awayWins = awayResults.filter(r => r === 'W').length;
      
      if (homeWins >= 4) keyFactors.push(`${homeTeamName} on hot streak (${homeWins}-${5-homeWins} last 5)`);
      if (awayWins >= 4) keyFactors.push(`${awayTeamName} on hot streak (${awayWins}-${5-awayWins} last 5)`);
      if (homeWins <= 1) keyFactors.push(`${homeTeamName} struggling (${homeWins}-${5-homeWins} last 5)`);
      if (awayWins <= 1) keyFactors.push(`${awayTeamName} struggling (${awayWins}-${5-awayWins} last 5)`);
      
      console.log(`[SPREAD-PREDICT] Form: ${homeTeamName} ${homeTeamForm} | ${awayTeamName} ${awayTeamForm}`);
    } catch (err) {
      console.log(`[SPREAD-PREDICT] Could not fetch team form`);
    }

    // Fetch injuries
    const injuries: { player: string; team: string; status: string }[] = [];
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
      console.log(`[SPREAD-PREDICT] Injuries: ${injuries.length} players listed`);
    } catch (err) {
      console.log(`[SPREAD-PREDICT] Could not fetch injuries`);
    }

    // Build H2H summary from recent games
    let h2hSummary = "No recent H2H data";
    try {
      const homeGames = await getTeamRecentGames(homeTeamName, 20);
      const h2hGames = homeGames.filter(g => 
        g.home_team.full_name.includes(awayTeamName.split(' ').pop() || '') ||
        g.visitor_team.full_name.includes(awayTeamName.split(' ').pop() || '')
      ).slice(0, 3);
      
      if (h2hGames.length > 0) {
        let homeWins = 0;
        let awayWins = 0;
        for (const g of h2hGames) {
          const isHomeTeamHome = g.home_team.full_name.includes(homeTeamName.split(' ').pop() || '');
          const homeTeamScore = isHomeTeamHome ? g.home_team_score : g.visitor_team_score;
          const awayTeamScore = isHomeTeamHome ? g.visitor_team_score : g.home_team_score;
          if (homeTeamScore > awayTeamScore) homeWins++;
          else awayWins++;
        }
        h2hSummary = `Last ${h2hGames.length}: ${homeTeamName} ${homeWins}-${awayWins}`;
        if (homeWins > awayWins) keyFactors.push(`${homeTeamName} leads recent H2H ${homeWins}-${awayWins}`);
        if (awayWins > homeWins) keyFactors.push(`${awayTeamName} leads recent H2H ${awayWins}-${homeWins}`);
      }
      console.log(`[SPREAD-PREDICT] H2H: ${h2hSummary}`);
    } catch (err) {
      console.log(`[SPREAD-PREDICT] Could not fetch H2H data`);
    }

    // Add offensive/defensive rating factors
    if (homeMetrics.offensiveRating > 115) keyFactors.push(`${homeTeamName} elite offense (${homeMetrics.offensiveRating.toFixed(1)} ORtg)`);
    if (awayMetrics.offensiveRating > 115) keyFactors.push(`${awayTeamName} elite offense (${awayMetrics.offensiveRating.toFixed(1)} ORtg)`);
    if (homeMetrics.defensiveRating < 108) keyFactors.push(`${homeTeamName} strong defense (${homeMetrics.defensiveRating.toFixed(1)} DRtg)`);
    if (awayMetrics.defensiveRating < 108) keyFactors.push(`${awayTeamName} strong defense (${awayMetrics.defensiveRating.toFixed(1)} DRtg)`);

    // Calculate scores
    const avgPace = (homeMetrics.pace + awayMetrics.pace) / 2;
    const possessions = avgPace * PACE_FACTOR;

    const homeOffenseVsAwayDefense = (homeMetrics.offensiveRating + awayMetrics.defensiveRating) / 2;
    const awayOffenseVsHomeDefense = (awayMetrics.offensiveRating + homeMetrics.defensiveRating) / 2;

    let homeScore = (homeOffenseVsAwayDefense * possessions / 100) + HOME_COURT_ADVANTAGE;
    let awayScore = (awayOffenseVsHomeDefense * possessions / 100);

    homeScore = Math.round(homeScore * 2) / 2;
    awayScore = Math.round(awayScore * 2) / 2;

    const spread = awayScore - homeScore;
    const total = homeScore + awayScore;

    const baseConfidence = 55;
    const dataBonus = Math.min(dataQuality * 0.3, 25);
    const spreadConfidence = Math.round(baseConfidence + dataBonus);
    const totalConfidence = Math.round(baseConfidence + dataBonus - 5);

    // Generate analysis text
    const spreadFavorite = spread < 0 ? awayTeamName : homeTeamName;
    const spreadAmount = Math.abs(spread);
    const totalType = total > 220 ? "high-scoring" : total < 210 ? "defensive" : "moderate-paced";
    
    let analysis = `${spreadFavorite} favored by ${spreadAmount} points. `;
    analysis += `Expecting a ${totalType} game with projected total of ${total}. `;
    
    if (keyFactors.length > 0) {
      analysis += `Key factors: ${keyFactors.slice(0, 3).join("; ")}.`;
    }

    console.log(`[SPREAD-PREDICT] ${awayTeamName} @ ${homeTeamName}: Home ${homeScore} - Away ${awayScore}`);
    console.log(`[SPREAD-PREDICT] Spread: ${spread > 0 ? '+' : ''}${spread}, Total: ${total}, Confidence: ${spreadConfidence}%`);
    console.log(`[SPREAD-PREDICT] Analysis: ${analysis}`);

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
