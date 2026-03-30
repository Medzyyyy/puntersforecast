/**
 * Player Stats Aggregation Service
 * 
 * Calculates team-level performance metrics from individual player box scores.
 * Provides rolling averages, efficiency ratings, and advanced analytics.
 * 
 * Key Features:
 * - Offensive/Defensive ratings (per 100 possessions)
 * - True shooting percentage
 * - Rebounding rates
 * - Turnover rates
 * - Bench vs starter production
 * - Clutch performance (close games)
 * - Recent form (momentum)
 */

import { db } from "../../db";
import { playerGameStats, matches } from "../../../shared/schema";
import { eq, and, desc, sql, inArray } from "drizzle-orm";

/**
 * Team performance metrics aggregated from player stats
 */
export interface TeamPerformanceMetrics {
  teamId: string;
  gamesAnalyzed: number;
  
  // Offensive metrics
  offensiveRating: number;        // Points per 100 possessions
  trueShootingPct: number;        // TS% = PTS / (2 * (FGA + 0.44 * FTA))
  effectiveFieldGoalPct: number;  // eFG% = (FG + 0.5 * 3P) / FGA
  threePointPct: number;          // 3P% = 3PM / 3PA
  
  // Defensive metrics
  defensiveRating: number;        // Points allowed per 100 possessions
  
  // Rebounding
  offensiveReboundPct: number;    // Team ORB% approximation
  defensiveReboundPct: number;    // Team DRB% approximation
  totalReboundPct: number;        // Combined rebounding
  
  // Ball security
  turnoverRate: number;           // Turnovers per 100 possessions (estimate)
  assistToTurnoverRatio: number;  // AST / TO ratio
  
  // Depth metrics
  benchPointsPct: number;         // Bench points / total points
  benchMinutesPct: number;        // Bench minutes / total minutes
  depthScore: number;             // (benchPoints% + benchMinutes%) / 2
  
  // Pace
  pace: number;                   // Estimated possessions per game
  
  // Recent form (net rating trend)
  recentFormScore: number;        // Net rating last 5 games vs season avg
}

/**
 * Game-level aggregation for a single team
 */
interface GameTeamStats {
  matchId: string;
  teamId: string;
  date: Date;
  isCloseGame: boolean;  // Decided by 5 points or less
  
  // Box score totals
  points: number;
  fieldGoalsMade: number;
  fieldGoalsAttempted: number;
  threePointersMade: number;
  threePointersAttempted: number;
  freeThrowsMade: number;
  freeThrowsAttempted: number;
  offensiveRebounds: number;
  defensiveRebounds: number;
  totalRebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fouls: number;
  plusMinus: number;
  
  // Starter vs bench breakdown
  starterPoints: number;
  benchPoints: number;
  starterMinutes: number;
  benchMinutes: number;
  totalMinutes: number;
}

/**
 * Calculate estimated possessions for a team
 * Formula: FGA + 0.44 * FTA - ORB + TOV
 */
function calculatePossessions(stats: GameTeamStats): number {
  return stats.fieldGoalsAttempted + 
         (0.44 * stats.freeThrowsAttempted) - 
         stats.offensiveRebounds + 
         stats.turnovers;
}

/**
 * Calculate true shooting percentage
 * TS% = PTS / (2 * (FGA + 0.44 * FTA))
 */
function calculateTrueShootingPct(points: number, fga: number, fta: number): number {
  const denominator = 2 * (fga + 0.44 * fta);
  if (denominator === 0) return 0;
  return points / denominator;
}

/**
 * Calculate effective field goal percentage
 * eFG% = (FG + 0.5 * 3P) / FGA
 */
function calculateEffectiveFGPct(fgm: number, tpm: number, fga: number): number {
  if (fga === 0) return 0;
  return (fgm + 0.5 * tpm) / fga;
}

/**
 * Aggregate player stats for a single game into team-level metrics
 */
async function aggregateGameStats(matchId: string, teamId: string): Promise<GameTeamStats | null> {
  // Fetch all player stats for this team in this match
  const playerStats = await db
    .select()
    .from(playerGameStats)
    .where(and(
      eq(playerGameStats.matchId, matchId),
      eq(playerGameStats.teamId, teamId)
    ));
  
  if (playerStats.length === 0) {
    return null;
  }
  
  // Get match info for date and score differential
  const match = await db
    .select()
    .from(matches)
    .where(eq(matches.id, matchId))
    .limit(1);
  
  if (match.length === 0) {
    return null;
  }
  
  const matchData = match[0];
  const scoreDiff = Math.abs((matchData.scoreHome || 0) - (matchData.scoreAway || 0));
  const isCloseGame = scoreDiff <= 5;
  
  // Aggregate all player stats
  const totals = playerStats.reduce((acc, player) => {
    // Parse minutes (format: "MM:SS" or just number)
    const minutes = typeof player.minutes === 'string' 
      ? parseInt(player.minutes.split(':')[0]) || 0
      : player.minutes || 0;
    
    // Separate starter vs bench
    const isStarter = player.isStarter;
    
    return {
      points: acc.points + (player.points || 0),
      fieldGoalsMade: acc.fieldGoalsMade + (player.fieldGoalsMade || 0),
      fieldGoalsAttempted: acc.fieldGoalsAttempted + (player.fieldGoalsAttempted || 0),
      threePointersMade: acc.threePointersMade + (player.threePointersMade || 0),
      threePointersAttempted: acc.threePointersAttempted + (player.threePointersAttempted || 0),
      freeThrowsMade: acc.freeThrowsMade + (player.freeThrowsMade || 0),
      freeThrowsAttempted: acc.freeThrowsAttempted + (player.freeThrowsAttempted || 0),
      offensiveRebounds: acc.offensiveRebounds + 0, // Not stored separately, use total
      defensiveRebounds: acc.defensiveRebounds + 0,
      totalRebounds: acc.totalRebounds + (player.rebounds || 0),
      assists: acc.assists + (player.assists || 0),
      steals: acc.steals + (player.steals || 0),
      blocks: acc.blocks + (player.blocks || 0),
      turnovers: acc.turnovers + (player.turnovers || 0),
      fouls: acc.fouls + (player.fouls || 0),
      plusMinus: acc.plusMinus + (player.plusMinus || 0),
      
      starterPoints: acc.starterPoints + (isStarter ? (player.points || 0) : 0),
      benchPoints: acc.benchPoints + (!isStarter ? (player.points || 0) : 0),
      starterMinutes: acc.starterMinutes + (isStarter ? minutes : 0),
      benchMinutes: acc.benchMinutes + (!isStarter ? minutes : 0),
      totalMinutes: acc.totalMinutes + minutes,
    };
  }, {
    points: 0,
    fieldGoalsMade: 0,
    fieldGoalsAttempted: 0,
    threePointersMade: 0,
    threePointersAttempted: 0,
    freeThrowsMade: 0,
    freeThrowsAttempted: 0,
    offensiveRebounds: 0,
    defensiveRebounds: 0,
    totalRebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    plusMinus: 0,
    starterPoints: 0,
    benchPoints: 0,
    starterMinutes: 0,
    benchMinutes: 0,
    totalMinutes: 0,
  });
  
  return {
    matchId,
    teamId,
    date: new Date(matchData.startTime),
    isCloseGame,
    ...totals,
  };
}

/**
 * Get recent completed matches for a team with player stats
 */
async function getRecentMatchesWithPlayerStats(
  teamId: string,
  limit: number = 10
): Promise<string[]> {
  // Find matches where this team played and we have player stats
  const recentMatches = await db
    .selectDistinct({
      matchId: playerGameStats.matchId,
      startTime: matches.startTime,
    })
    .from(playerGameStats)
    .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
    .where(and(
      eq(playerGameStats.teamId, teamId),
      inArray(matches.status, ['FINAL', 'completed'])
    ))
    .orderBy(desc(matches.startTime))
    .limit(limit);
  
  return recentMatches.map(m => m.matchId);
}

/**
 * Calculate team performance metrics for a given window of games
 */
export async function calculateTeamMetrics(
  teamId: string,
  gameWindow: number = 10
): Promise<TeamPerformanceMetrics | null> {
  // Get recent matches with player stats
  const matchIds = await getRecentMatchesWithPlayerStats(teamId, gameWindow);
  
  if (matchIds.length === 0) {
    console.log(`[PLAYER-STATS-AGG] No player stats found for team ${teamId}`);
    return null;
  }
  
  // Aggregate stats for each game
  const gameStats: GameTeamStats[] = [];
  for (const matchId of matchIds) {
    const stats = await aggregateGameStats(matchId, teamId);
    if (stats) {
      gameStats.push(stats);
    }
  }
  
  if (gameStats.length === 0) {
    return null;
  }
  
  // Calculate season-level aggregates
  const seasonTotals = gameStats.reduce((acc, game) => ({
    points: acc.points + game.points,
    fieldGoalsMade: acc.fieldGoalsMade + game.fieldGoalsMade,
    fieldGoalsAttempted: acc.fieldGoalsAttempted + game.fieldGoalsAttempted,
    threePointersMade: acc.threePointersMade + game.threePointersMade,
    threePointersAttempted: acc.threePointersAttempted + game.threePointersAttempted,
    freeThrowsMade: acc.freeThrowsMade + game.freeThrowsMade,
    freeThrowsAttempted: acc.freeThrowsAttempted + game.freeThrowsAttempted,
    totalRebounds: acc.totalRebounds + game.totalRebounds,
    assists: acc.assists + game.assists,
    turnovers: acc.turnovers + game.turnovers,
    possessions: acc.possessions + calculatePossessions(game),
    starterPoints: acc.starterPoints + game.starterPoints,
    benchPoints: acc.benchPoints + game.benchPoints,
    starterMinutes: acc.starterMinutes + game.starterMinutes,
    benchMinutes: acc.benchMinutes + game.benchMinutes,
    totalMinutes: acc.totalMinutes + game.totalMinutes,
  }), {
    points: 0,
    fieldGoalsMade: 0,
    fieldGoalsAttempted: 0,
    threePointersMade: 0,
    threePointersAttempted: 0,
    freeThrowsMade: 0,
    freeThrowsAttempted: 0,
    totalRebounds: 0,
    assists: 0,
    turnovers: 0,
    possessions: 0,
    starterPoints: 0,
    benchPoints: 0,
    starterMinutes: 0,
    benchMinutes: 0,
    totalMinutes: 0,
  });
  
  const gamesAnalyzed = gameStats.length;
  const avgPossessions = seasonTotals.possessions / gamesAnalyzed;
  
  // Calculate metrics
  const offensiveRating = (seasonTotals.points / seasonTotals.possessions) * 100;
  
  // For defensive rating, we need opponent points (not available from player stats alone)
  // We'll approximate using the negative of plus/minus converted to rating
  const avgPlusMinus = gameStats.reduce((sum, g) => sum + g.plusMinus, 0) / gamesAnalyzed;
  const defensiveRating = offensiveRating - avgPlusMinus; // Approximation
  
  const trueShootingPct = calculateTrueShootingPct(
    seasonTotals.points,
    seasonTotals.fieldGoalsAttempted,
    seasonTotals.freeThrowsAttempted
  );
  
  const effectiveFieldGoalPct = calculateEffectiveFGPct(
    seasonTotals.fieldGoalsMade,
    seasonTotals.threePointersMade,
    seasonTotals.fieldGoalsAttempted
  );

  const threePointPct = seasonTotals.threePointersAttempted > 0
    ? seasonTotals.threePointersMade / seasonTotals.threePointersAttempted
    : 0;
  
  const turnoverRate = (seasonTotals.turnovers / seasonTotals.possessions) * 100;
  
  const assistToTurnoverRatio = seasonTotals.turnovers > 0
    ? seasonTotals.assists / seasonTotals.turnovers
    : seasonTotals.assists;
  
  const benchPointsPct = seasonTotals.points > 0
    ? seasonTotals.benchPoints / seasonTotals.points
    : 0;
  
  const benchMinutesPct = seasonTotals.totalMinutes > 0
    ? seasonTotals.benchMinutes / seasonTotals.totalMinutes
    : 0;
  
  const depthScore = (benchPointsPct + benchMinutesPct) / 2;
  
  // Recent form: compare last 5 games net rating to full window
  const recentGames = gameStats.slice(0, Math.min(5, gamesAnalyzed));
  const recentNetRating = recentGames.reduce((sum, g) => sum + g.plusMinus, 0) / recentGames.length;
  const seasonNetRating = avgPlusMinus;
  const recentFormScore = recentNetRating - seasonNetRating;
  
  return {
    teamId,
    gamesAnalyzed,
    offensiveRating: Number(offensiveRating.toFixed(2)),
    trueShootingPct: Number(trueShootingPct.toFixed(3)),
    effectiveFieldGoalPct: Number(effectiveFieldGoalPct.toFixed(3)),
    threePointPct: Number(threePointPct.toFixed(3)),
    defensiveRating: Number(defensiveRating.toFixed(2)),
    offensiveReboundPct: 0.25,  // Placeholder - would need opponent rebounds
    defensiveReboundPct: 0.75,  // Placeholder
    totalReboundPct: 0.50,      // Placeholder
    turnoverRate: Number(turnoverRate.toFixed(2)),
    assistToTurnoverRatio: Number(assistToTurnoverRatio.toFixed(2)),
    benchPointsPct: Number(benchPointsPct.toFixed(3)),
    benchMinutesPct: Number(benchMinutesPct.toFixed(3)),
    depthScore: Number(depthScore.toFixed(3)),
    pace: Number(avgPossessions.toFixed(1)),
    recentFormScore: Number(recentFormScore.toFixed(2)),
  };
}

/**
 * Calculate metrics for multiple game windows
 */
export async function calculateMultiWindowMetrics(teamId: string): Promise<{
  last5: TeamPerformanceMetrics | null;
  last10: TeamPerformanceMetrics | null;
  last15: TeamPerformanceMetrics | null;
}> {
  const [last5, last10, last15] = await Promise.all([
    calculateTeamMetrics(teamId, 5),
    calculateTeamMetrics(teamId, 10),
    calculateTeamMetrics(teamId, 15),
  ]);
  
  return { last5, last10, last15 };
}

/**
 * Get clutch performance for a team (performance in close games)
 */
export async function getClutchPerformance(
  teamId: string,
  gameWindow: number = 15
): Promise<number> {
  const matchIds = await getRecentMatchesWithPlayerStats(teamId, gameWindow);
  
  const closeGameStats: GameTeamStats[] = [];
  for (const matchId of matchIds) {
    const stats = await aggregateGameStats(matchId, teamId);
    if (stats && stats.isCloseGame) {
      closeGameStats.push(stats);
    }
  }
  
  if (closeGameStats.length === 0) {
    return 0; // No clutch games to analyze
  }
  
  // Average plus/minus in close games
  const clutchPlusMinus = closeGameStats.reduce((sum, g) => sum + g.plusMinus, 0) / closeGameStats.length;
  
  return Number(clutchPlusMinus.toFixed(2));
}
