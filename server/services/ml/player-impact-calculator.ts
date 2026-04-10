/**
 * Player Impact Calculator (Enhanced — Multi-Sport)
 *
 * Computes per-player impact metrics from box score data stored in playerGameStats.
 * Uses sport-specific formulas calibrated to each league's available stats columns.
 *
 * NBA — Estimated Box Plus/Minus (eBPM):
 *   eBPM = PTS*1.0 + REB*0.7 + AST*1.3 + STL*1.5 + BLK*1.0
 *          - TOV*1.0 - (FGA-FGM)*0.5 - (FTA-FTM)*0.25 - PF*0.3
 *          (all per-36 minutes) minus league-average baseline (~28.5)
 *
 * Soccer (EPL/LA_LIGA/BUNDESLIGA/UCL/MLS) — Estimated Goal Contribution (eGC):
 *   eGC = (goals*5.0 + assists*2.5 + shotsOnTarget*0.5 + saves*1.5 - yellowCards*0.5)
 *         per 90 mins — minus league-average baseline (~0.8)
 *
 * Other sports (AFL/NHL/NFL/MLB/NRL):
 *   Impact = points*1.0 + goals*2.0 + assists*1.0 + tackles*0.5
 *            per 80 mins — minus sport-specific baseline.
 *   These sports typically have limited player-level data; the function will
 *   return empty results and the caller will fall back to simple injury estimates.
 *
 * Importance Rating (1-10):
 *   Blends usage (minutes share) + production quality.
 *
 * Injury Impact:
 *   Expected contribution loss = eImpact × (expectedMinutes / refMinutes) × statusMultiplier
 */

import { db } from "../../db";
import { playerGameStats, matches } from "../../../shared/schema";
import { eq, and, desc, inArray } from "drizzle-orm";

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

  /** Estimated Box Plus/Minus (NBA) or league-equivalent contribution (other sports) */
  estimatedBPM: number;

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

const SOCCER_LEAGUES = new Set(['EPL', 'LA_LIGA', 'BUNDESLIGA', 'UCL', 'MLS']);

/** NBA: league-average raw box score contribution per 36 minutes */
const NBA_LEAGUE_AVG_BOX = 28.5;

/** Soccer: league-average goal contribution per 90 minutes */
const SOCCER_LEAGUE_AVG_GC = 0.8;

/** Other sports: generic contribution baseline per 80-minute reference window */
const OTHER_LEAGUE_AVG = 3.0;

function parseMinutes(minutesStr: string | number | null): number {
  if (!minutesStr) return 0;
  if (typeof minutesStr === 'number') return minutesStr;
  const parts = minutesStr.split(':');
  if (parts.length === 2) {
    return parseInt(parts[0]) + (parseInt(parts[1]) || 0) / 60;
  }
  return parseInt(minutesStr) || 0;
}

/**
 * NBA: Estimated BPM from a single game's box score (per-36-minute, league-average-adjusted).
 */
function estimateNBABPM(
  pts: number,
  reb: number,
  ast: number,
  stl: number,
  blk: number,
  tov: number,
  fga: number,
  fgm: number,
  fta: number,
  ftm: number,
  pf: number,
  minutes: number,
): number {
  if (minutes < 1) return 0;

  const rawContribution =
    pts * 1.0 +
    reb * 0.7 +
    ast * 1.3 +
    stl * 1.5 +
    blk * 1.0 -
    tov * 1.0 -
    (fga - fgm) * 0.5 -
    (fta - ftm) * 0.25 -
    pf * 0.3;

  const per36 = (rawContribution / minutes) * 36;
  return per36 - NBA_LEAGUE_AVG_BOX;
}

/**
 * Soccer (EPL and equivalents): Estimated goal contribution per 90 minutes.
 * Uses goals, assists, shots on target, saves, and disciplinary data.
 */
function estimateSoccerGC(
  goals: number,
  assists: number,
  shotsOnTarget: number,
  saves: number,
  yellowCards: number,
  minutes: number,
): number {
  if (minutes < 1) return 0;

  const rawGC =
    goals * 5.0 +
    assists * 2.5 +
    shotsOnTarget * 0.5 +
    saves * 1.5 -
    yellowCards * 0.5;

  const per90 = (rawGC / minutes) * 90;
  return per90 - SOCCER_LEAGUE_AVG_GC;
}

/**
 * Generic: proxy contribution for sports without dedicated stat columns.
 * Uses points + goals + assists + tackles as the scoring contribution proxy.
 */
function estimateGenericContribution(
  points: number,
  goals: number,
  assists: number,
  tackles: number,
  minutes: number,
): number {
  if (minutes < 1) return 0;

  const raw = points * 1.0 + goals * 2.0 + assists * 1.0 + tackles * 0.5;
  const per80 = (raw / minutes) * 80;
  return per80 - OTHER_LEAGUE_AVG;
}

function determineImpactTier(
  estimatedBPM: number,
  avgMinutes: number,
): 'star' | 'starter' | 'rotation' | 'bench' {
  if (avgMinutes >= 28 && estimatedBPM >= 3) return 'star';
  if (avgMinutes >= 22 && estimatedBPM >= -1) return 'starter';
  if (avgMinutes >= 12) return 'rotation';
  return 'bench';
}

/**
 * Get all players' impact metrics for a team over recent games.
 * Dispatches to sport-appropriate formula based on the `league` parameter.
 */
export async function getTeamPlayerImpacts(
  teamId: string,
  gameWindow: number = GAME_WINDOW,
  league: string = 'NBA',
): Promise<PlayerImpactMetrics[]> {
  try {
    const recentMatchIds = await db
      .selectDistinct({
        matchId: playerGameStats.matchId,
        startTime: matches.startTime,
      })
      .from(playerGameStats)
      .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
      .where(
        and(
          eq(playerGameStats.teamId, teamId),
          inArray(matches.status, ['FINAL', 'completed']),
        ),
      )
      .orderBy(desc(matches.startTime))
      .limit(gameWindow);

    if (recentMatchIds.length === 0) return [];

    const matchIdList = recentMatchIds.map(m => m.matchId);

    const playerStats = await db
      .select()
      .from(playerGameStats)
      .where(
        and(
          eq(playerGameStats.teamId, teamId),
          inArray(playerGameStats.matchId, matchIdList),
        ),
      );

    const isSoccer = SOCCER_LEAGUES.has(league);

    const playerAggregates = new Map<
      string,
      {
        playerName: string;
        playerApiId: string | null;
        games: {
          plusMinus: number;
          minutes: number;
          bpmEstimate: number;
        }[];
      }
    >();

    for (const stat of playerStats) {
      const key = stat.playerName.toLowerCase().trim();
      const minutes = parseMinutes(stat.minutes);
      const plusMinus = stat.plusMinus || 0;

      let bpmEstimate: number;

      if (league === 'NBA') {
        bpmEstimate = estimateNBABPM(
          stat.points || 0,
          stat.rebounds || 0,
          stat.assists || 0,
          stat.steals || 0,
          stat.blocks || 0,
          stat.turnovers || 0,
          stat.fieldGoalsAttempted || 0,
          stat.fieldGoalsMade || 0,
          stat.freeThrowsAttempted || 0,
          stat.freeThrowsMade || 0,
          stat.fouls || 0,
          minutes,
        );
      } else if (isSoccer) {
        bpmEstimate = estimateSoccerGC(
          stat.goals || 0,
          stat.assists || 0,
          stat.shotsOnTarget || 0,
          stat.saves || 0,
          stat.yellowCards || 0,
          minutes,
        );
      } else {
        bpmEstimate = estimateGenericContribution(
          stat.points || 0,
          stat.goals || 0,
          stat.assists || 0,
          stat.tackles || 0,
          minutes,
        );
      }

      if (!playerAggregates.has(key)) {
        playerAggregates.set(key, {
          playerName: stat.playerName,
          playerApiId: stat.playerApiId,
          games: [],
        });
      }

      playerAggregates.get(key)!.games.push({ plusMinus, minutes, bpmEstimate });
    }

    const results: PlayerImpactMetrics[] = [];

    for (const data of Array.from(playerAggregates.values())) {
      const gamesPlayed = data.games.length;
      if (gamesPlayed < MIN_GAMES_REQUIRED) continue;

      const totalPlusMinus = data.games.reduce((s, g) => s + g.plusMinus, 0);
      const totalMinutes = data.games.reduce((s, g) => s + g.minutes, 0);

      const avgPlusMinus = totalPlusMinus / gamesPlayed;
      const avgMinutes = totalMinutes / gamesPlayed;

      const per36PlusMinus =
        avgMinutes > 0 ? (avgPlusMinus / avgMinutes) * 36 : 0;

      // Estimated BPM/GC: average across games that had enough minutes
      const minMinutesThreshold = isSoccer ? 15 : 5;
      const validBpmGames = data.games.filter(g => g.minutes >= minMinutesThreshold);
      const estimatedBPM =
        validBpmGames.length > 0
          ? validBpmGames.reduce((s, g) => s + g.bpmEstimate, 0) /
            validBpmGames.length
          : 0;

      // Blend eBPM (production quality) with game +/- (team context)
      // For soccer/other leagues where plusMinus may be 0, rely more on eBPM
      const blendRatio = (league === 'NBA') ? 0.7 : (isSoccer ? 0.85 : 0.9);
      const blendedMetric = estimatedBPM * blendRatio + per36PlusMinus * (1 - blendRatio);

      // Impact score: how many points/goals this player swings per game
      const refMinutes = league === 'NBA' ? 36 : isSoccer ? 90 : 80;
      const impactScore = blendedMetric * (avgMinutes / refMinutes);

      const impactTier = determineImpactTier(estimatedBPM, avgMinutes);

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
        estimatedBPM: Number(estimatedBPM.toFixed(2)),
        impactScore: Number(impactScore.toFixed(2)),
        impactTier,
      });
    }

    return results.sort((a, b) => b.impactScore - a.impactScore);
  } catch (error) {
    console.error(
      `[PLAYER-IMPACT] Error calculating team player impacts for ${teamId}:`,
      error,
    );
    return [];
  }
}

/**
 * Calculate the impact of injured players on a team's expected performance.
 * Accepts an optional `league` parameter to use sport-specific formulas.
 */
export async function calculateInjuryImpact(
  teamId: string,
  teamName: string,
  injuries: { playerName: string; status: string }[],
  league: string = 'NBA',
): Promise<TeamInjuryImpact> {
  const playerImpacts = await getTeamPlayerImpacts(teamId, GAME_WINDOW, league);

  const injuredPlayersWithImpact: TeamInjuryImpact['injuredPlayers'] = [];
  let totalImpactScore = 0;

  for (const injury of injuries) {
    const normalizedInjuryName = injury.playerName.toLowerCase().trim();

    let matchedPlayer = playerImpacts.find(
      p => p.playerName.toLowerCase().trim() === normalizedInjuryName,
    );

    if (!matchedPlayer) {
      const injuryNameParts = normalizedInjuryName.split(' ');
      matchedPlayer = playerImpacts.find(p => {
        const playerNameParts = p.playerName.toLowerCase().split(' ');
        return injuryNameParts.some(
          part => playerNameParts.includes(part) && part.length > 2,
        );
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
      } else if (
        statusLower.includes('probable') ||
        statusLower.includes('day-to-day')
      ) {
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
 * Convert raw impact score to a -50 to +50 injury rating scale.
 */
function calculateAdjustedInjuryRating(totalImpactScore: number): number {
  const cappedImpact = Math.max(-10, Math.min(10, totalImpactScore));
  return cappedImpact * 5;
}

/**
 * Get a single player's impact metrics by name.
 */
export async function getPlayerImpact(
  playerName: string,
  teamId: string,
  league: string = 'NBA',
): Promise<PlayerImpactMetrics | null> {
  const teamImpacts = await getTeamPlayerImpacts(teamId, GAME_WINDOW, league);
  const normalizedName = playerName.toLowerCase().trim();

  let player = teamImpacts.find(
    p => p.playerName.toLowerCase().trim() === normalizedName,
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
 * Get the top impact players for a team.
 */
export async function getTopImpactPlayers(
  teamId: string,
  limit: number = 5,
  league: string = 'NBA',
): Promise<PlayerImpactMetrics[]> {
  const allPlayers = await getTeamPlayerImpacts(teamId, GAME_WINDOW, league);
  return allPlayers.slice(0, limit);
}

/**
 * Compare injury impact between two teams.
 * Returns positive if home team has worse injuries, negative if away team has worse.
 */
export async function compareTeamInjuryImpact(
  homeTeamId: string,
  homeTeamName: string,
  homeInjuries: { playerName: string; status: string }[],
  awayTeamId: string,
  awayTeamName: string,
  awayInjuries: { playerName: string; status: string }[],
  league: string = 'NBA',
): Promise<{
  homeImpact: TeamInjuryImpact;
  awayImpact: TeamInjuryImpact;
  injuryDifferential: number;
}> {
  const [homeImpact, awayImpact] = await Promise.all([
    calculateInjuryImpact(homeTeamId, homeTeamName, homeInjuries, league),
    calculateInjuryImpact(awayTeamId, awayTeamName, awayInjuries, league),
  ]);

  const injuryDifferential =
    awayImpact.adjustedInjuryRating - homeImpact.adjustedInjuryRating;

  return { homeImpact, awayImpact, injuryDifferential };
}
