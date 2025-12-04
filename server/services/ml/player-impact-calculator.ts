/**
 * Player Impact Calculator (Enhanced Injury Analysis)
 * 
 * Calculates individual player impact using plus/minus box score data.
 * When a player is injured, we can estimate the team's expected point
 * differential loss based on their historical +/- performance.
 * 
 * Key Metrics:
 * - Rolling +/- average over recent games
 * - Minutes-weighted impact (players who play more matter more)
 * - Per-36-minute +/- (standardized comparison)
 * 
 * Formula for Injury Impact:
 * Expected Impact = (Player's Per-36 +/-) × (Expected Minutes / 36) × Game Weight
 */

import { db } from "../../db";
import { playerGameStats, matches } from "../../../shared/schema";
import { eq, and, desc, sql, inArray } from "drizzle-orm";

export interface PlayerImpactMetrics {
  playerName: string;
  playerApiId?: string | null;
  teamId: string;
  gamesPlayed: number;
  
  totalPlusMinus: number;
  totalMinutes: number;
  
  avgPlusMinus: number;
  avgMinutes: number;
  per36PlusMinus: number;
  
  impactScore: number;
  impactTier: 'star' | 'starter' | 'rotation' | 'bench';
}

export interface TeamInjuryImpact {
  teamName: string;
  teamId: string;
  
  injuredPlayers: {
    playerName: string;
    status: string;
    impactScore: number;
    per36PlusMinus: number;
    avgMinutes: number;
    gamesAnalyzed: number;
  }[];
  
  totalImpactScore: number;
  adjustedInjuryRating: number;
}

const GAME_WINDOW = 15;
const MIN_GAMES_REQUIRED = 3;

function parseMinutes(minutesStr: string | number | null): number {
  if (!minutesStr) return 0;
  if (typeof minutesStr === 'number') return minutesStr;
  
  const parts = minutesStr.split(':');
  if (parts.length === 2) {
    return parseInt(parts[0]) + (parseInt(parts[1]) || 0) / 60;
  }
  return parseInt(minutesStr) || 0;
}

function determineImpactTier(per36PlusMinus: number, avgMinutes: number): 'star' | 'starter' | 'rotation' | 'bench' {
  if (avgMinutes >= 30 && per36PlusMinus >= 5) return 'star';
  if (avgMinutes >= 24 && per36PlusMinus >= 0) return 'starter';
  if (avgMinutes >= 15) return 'rotation';
  return 'bench';
}

/**
 * Get all players' impact metrics for a team over recent games
 */
export async function getTeamPlayerImpacts(
  teamId: string,
  gameWindow: number = GAME_WINDOW
): Promise<PlayerImpactMetrics[]> {
  try {
    const recentMatchIds = await db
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
      .limit(gameWindow);

    if (recentMatchIds.length === 0) {
      return [];
    }

    const matchIdList = recentMatchIds.map(m => m.matchId);

    const playerStats = await db
      .select()
      .from(playerGameStats)
      .where(and(
        eq(playerGameStats.teamId, teamId),
        inArray(playerGameStats.matchId, matchIdList)
      ));

    const playerAggregates = new Map<string, {
      playerName: string;
      playerApiId: string | null;
      games: { plusMinus: number; minutes: number }[];
    }>();

    for (const stat of playerStats) {
      const key = stat.playerName.toLowerCase().trim();
      const minutes = parseMinutes(stat.minutes);
      const plusMinus = stat.plusMinus || 0;

      if (!playerAggregates.has(key)) {
        playerAggregates.set(key, {
          playerName: stat.playerName,
          playerApiId: stat.playerApiId,
          games: [],
        });
      }

      playerAggregates.get(key)!.games.push({ plusMinus, minutes });
    }

    const results: PlayerImpactMetrics[] = [];

    for (const data of Array.from(playerAggregates.values())) {
      const gamesPlayed = data.games.length;
      
      if (gamesPlayed < MIN_GAMES_REQUIRED) continue;

      const totalPlusMinus = data.games.reduce((sum: number, g: { plusMinus: number; minutes: number }) => sum + g.plusMinus, 0);
      const totalMinutes = data.games.reduce((sum: number, g: { plusMinus: number; minutes: number }) => sum + g.minutes, 0);

      const avgPlusMinus = totalPlusMinus / gamesPlayed;
      const avgMinutes = totalMinutes / gamesPlayed;

      const per36PlusMinus = avgMinutes > 0 
        ? (avgPlusMinus / avgMinutes) * 36 
        : 0;

      const impactScore = (per36PlusMinus * (avgMinutes / 36));

      const impactTier = determineImpactTier(per36PlusMinus, avgMinutes);

      results.push({
        playerName: data.playerName,
        playerApiId: data.playerApiId,
        teamId,
        gamesPlayed,
        totalPlusMinus,
        totalMinutes: Math.round(totalMinutes),
        avgPlusMinus: Number(avgPlusMinus.toFixed(2)),
        avgMinutes: Number(avgMinutes.toFixed(1)),
        per36PlusMinus: Number(per36PlusMinus.toFixed(2)),
        impactScore: Number(impactScore.toFixed(2)),
        impactTier,
      });
    }

    return results.sort((a, b) => b.impactScore - a.impactScore);
  } catch (error) {
    console.error(`[PLAYER-IMPACT] Error calculating team player impacts for ${teamId}:`, error);
    return [];
  }
}

/**
 * Calculate the impact of injured players on a team's expected performance
 * 
 * @param teamId - Team ID
 * @param teamName - Team name for matching
 * @param injuries - List of injured players with their status
 * @returns TeamInjuryImpact with calculated impact scores
 */
export async function calculateInjuryImpact(
  teamId: string,
  teamName: string,
  injuries: { playerName: string; status: string }[]
): Promise<TeamInjuryImpact> {
  const playerImpacts = await getTeamPlayerImpacts(teamId);

  const injuredPlayersWithImpact: TeamInjuryImpact['injuredPlayers'] = [];
  let totalImpactScore = 0;

  for (const injury of injuries) {
    const normalizedInjuryName = injury.playerName.toLowerCase().trim();

    let matchedPlayer = playerImpacts.find(p => 
      p.playerName.toLowerCase().trim() === normalizedInjuryName
    );

    if (!matchedPlayer) {
      const injuryNameParts = normalizedInjuryName.split(' ');
      matchedPlayer = playerImpacts.find(p => {
        const playerNameParts = p.playerName.toLowerCase().split(' ');
        return injuryNameParts.some(part => playerNameParts.includes(part) && part.length > 2);
      });
    }

    if (matchedPlayer) {
      let statusMultiplier = 1.0;
      const statusLower = injury.status.toLowerCase();
      
      if (statusLower.includes('out') || statusLower.includes('injured')) {
        statusMultiplier = 1.0;
      } else if (statusLower.includes('doubtful')) {
        statusMultiplier = 0.8;
      } else if (statusLower.includes('questionable')) {
        statusMultiplier = 0.5;
      } else if (statusLower.includes('probable') || statusLower.includes('day-to-day')) {
        statusMultiplier = 0.25;
      }

      const adjustedImpact = matchedPlayer.impactScore * statusMultiplier;

      injuredPlayersWithImpact.push({
        playerName: matchedPlayer.playerName,
        status: injury.status,
        impactScore: Number(adjustedImpact.toFixed(2)),
        per36PlusMinus: matchedPlayer.per36PlusMinus,
        avgMinutes: matchedPlayer.avgMinutes,
        gamesAnalyzed: matchedPlayer.gamesPlayed,
      });

      totalImpactScore += adjustedImpact;
    } else {
      injuredPlayersWithImpact.push({
        playerName: injury.playerName,
        status: injury.status,
        impactScore: 0,
        per36PlusMinus: 0,
        avgMinutes: 0,
        gamesAnalyzed: 0,
      });
    }
  }

  const adjustedInjuryRating = calculateAdjustedInjuryRating(totalImpactScore);

  return {
    teamName,
    teamId,
    injuredPlayers: injuredPlayersWithImpact,
    totalImpactScore: Number(totalImpactScore.toFixed(2)),
    adjustedInjuryRating: Number(adjustedInjuryRating.toFixed(1)),
  };
}

/**
 * Convert raw impact score to a -50 to +50 injury rating scale
 * 
 * Positive impact = team is losing good players (bad for team)
 * Negative impact = team is losing negative contributors (less bad)
 */
function calculateAdjustedInjuryRating(totalImpactScore: number): number {
  const cappedImpact = Math.max(-10, Math.min(10, totalImpactScore));
  return cappedImpact * 5;
}

/**
 * Get a single player's impact metrics by name
 */
export async function getPlayerImpact(
  playerName: string,
  teamId: string
): Promise<PlayerImpactMetrics | null> {
  const teamImpacts = await getTeamPlayerImpacts(teamId);
  
  const normalizedName = playerName.toLowerCase().trim();
  
  let player = teamImpacts.find(p => 
    p.playerName.toLowerCase().trim() === normalizedName
  );
  
  if (!player) {
    const nameParts = normalizedName.split(' ');
    player = teamImpacts.find(p => {
      const playerParts = p.playerName.toLowerCase().split(' ');
      return nameParts.some(part => playerParts.includes(part) && part.length > 2);
    });
  }
  
  return player || null;
}

/**
 * Get the top impact players for a team (for display/analysis)
 */
export async function getTopImpactPlayers(
  teamId: string,
  limit: number = 5
): Promise<PlayerImpactMetrics[]> {
  const allPlayers = await getTeamPlayerImpacts(teamId);
  return allPlayers.slice(0, limit);
}

/**
 * Compare injury impact between two teams
 * Returns positive if home team has worse injuries, negative if away team has worse injuries
 */
export async function compareTeamInjuryImpact(
  homeTeamId: string,
  homeTeamName: string,
  homeInjuries: { playerName: string; status: string }[],
  awayTeamId: string,
  awayTeamName: string,
  awayInjuries: { playerName: string; status: string }[]
): Promise<{
  homeImpact: TeamInjuryImpact;
  awayImpact: TeamInjuryImpact;
  injuryDifferential: number;
}> {
  const [homeImpact, awayImpact] = await Promise.all([
    calculateInjuryImpact(homeTeamId, homeTeamName, homeInjuries),
    calculateInjuryImpact(awayTeamId, awayTeamName, awayInjuries),
  ]);

  const injuryDifferential = awayImpact.adjustedInjuryRating - homeImpact.adjustedInjuryRating;

  return {
    homeImpact,
    awayImpact,
    injuryDifferential,
  };
}
