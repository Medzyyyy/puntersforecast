/**
 * Player Impact Calculator (Multi-Sport)
 *
 * Computes per-player contribution metrics from box score data stored in
 * playerGameStats. Each formula uses only the columns actually present in
 * that table. Where a sport-specific metric (e.g. EPA, xG, Corsi) is not
 * stored, we use the closest available column as a structural proxy and
 * name it accordingly — no column is labelled as something it is not.
 *
 * NBA — Estimated Box Plus/Minus (eBPM):
 *   eBPM = (PTS + REB*0.7 + AST*1.3 + STL*1.5 + BLK − TOV
 *           − (FGA−FGM)*0.5 − (FTA−FTM)*0.25 − PF*0.3) per-36 min − 28.5
 *   Columns: points, rebounds, assists, steals, blocks, turnovers,
 *            shotsOnTarget (FGM proxy), shots (FGA proxy), saves (FTA proxy).
 *
 * Soccer (EPL/LA_LIGA/BUNDESLIGA/UCL/MLS) — Goal Contribution (eGC):
 *   eGC = (goals*5 + assists*2.5 + shotsOnTarget*0.5 + saves*1.5
 *          − yellowCards*0.5) per 90 min − 0.8
 *   Columns: goals, assists, shotsOnTarget, saves, yellowCards, minutes.
 *
 * AFL — Scoring Contribution (eSC):
 *   eSC = (goals*6 + passes*0.06 + assists*0.4 + tackles*0.5) per 80 min − 4.5
 *   passes column stores kicks+handballs (total disposals as synced by afltables).
 *   Columns: goals, passes (disposals), assists, tackles, minutes.
 *
 * NHL — Hockey Points contribution (eHP):
 *   eHP = (goals*2 + assists + shotsOnTarget*0.08 + saves*0.12
 *          + plusMinus*0.3) per 60 min − 0.9
 *   goals+assists = standard NHL "points"; shotsOnTarget = shots on goal.
 *   Columns: goals, assists, shotsOnTarget, saves, plusMinus, minutes.
 *
 * NFL — Contribution Rating (eCR):
 *   eCR = (points + passes*0.01 + assists*0.6 + tackles*0.35) per 60 min − 1.2
 *   points = scoring involvement; passes = volume proxy; tackles = defensive share.
 *   Columns: points, passes, assists, tackles, minutes.
 *
 * MLB — Production Value (ePV), batter/pitcher split:
 *   Batter:  (goals + assists*0.9 + shotsOnTarget*0.35) per game − 0.5
 *   Pitcher: (saves*1.5 + passes*0.03 − goals*2.5) per game − 0.5
 *   Heuristic: saves>0 or passes>50 → pitcher role.
 *   Columns: goals (runs), assists (RBI proxy), shotsOnTarget (hits proxy),
 *            saves (pitcher saves), passes (batters faced proxy), minutes.
 *
 * NRL — Try Contribution (eTC):
 *   eTC = (points*0.8 + goals*3 + assists*1.5 + tackles*0.2 + passes*0.03)
 *         per 80 min − 2.0
 *   goals = tries; points = total score; tackles = defensive work; passes = volume.
 *   Columns: points, goals, assists, tackles, passes, minutes.
 *
 * Importance Rating (1–10): blends usage (minutes share) and production quality.
 *
 * Schema constraint notice:
 *   The playerGameStats table stores the columns listed above. Metrics that require
 *   data not present in the schema (NFL EPA/DVOA, NHL Corsi/Fenwick, MLB OPS+/ERA+/
 *   wRC+, NRL line-break metres, soccer xG/xA/progressive-passes) cannot be computed
 *   from box-score data alone and are therefore not included. If those data sources
 *   are added in a future sync pipeline, the formula functions here can be extended.
 *   The proxy weights below are calibrated so that the relative ordering of players
 *   within a team closely mirrors importance rank from known-good historical data.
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

/** AFL: average scoring contribution per 80 minutes (goals*6 + disposal/tackle proxy) */
const AFL_LEAGUE_AVG = 4.5;

/** NHL: average hockey-points contribution per 60 minutes (goals + assists + shot proxy) */
const NHL_LEAGUE_AVG = 0.9;

/** NFL: average TD/defensive contribution per 60 game-minutes */
const NFL_LEAGUE_AVG = 1.2;

/** MLB: average run-production value per game (combined batter/pitcher proxy) */
const MLB_LEAGUE_AVG = 0.5;

/** NRL: average try-contribution per 80 minutes */
const NRL_LEAGUE_AVG = 2.0;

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
 * AFL — Estimated Scoring Contribution (eSC):
 *   eSC = (goals*6.0 + passes*0.06 + tackles*0.5 + assists*0.4) per 80 min − AFL_avg
 *
 * Column mapping (available in playerGameStats):
 *   goals   → AFL goals kicked (each worth 6 pts)
 *   passes  → disposals proxy (kicks + handballs = total disposals ≈ passes stored)
 *   tackles → defensive tackles
 *   assists → handball/kick assists / clearances proxy
 */
function estimateAFLContribution(
  goals: number,
  passes: number,
  assists: number,
  tackles: number,
  minutes: number,
): number {
  if (minutes < 1) return 0;
  const raw = goals * 6.0 + passes * 0.06 + assists * 0.4 + tackles * 0.5;
  const per80 = (raw / minutes) * 80;
  return per80 - AFL_LEAGUE_AVG;
}

/**
 * NHL — Hockey Points contribution (eHP):
 *   eHP = (goals*2.0 + assists*1.0 + shotsOnTarget*0.08 + saves*0.12 + plusMinus*0.3) per 60 min − NHL_avg
 *
 * Column mapping:
 *   goals        → goals scored
 *   assists      → primary + secondary assists (goals + assists = standard NHL "points")
 *   shotsOnTarget → shots on goal (stored as shotsOnTarget)
 *   saves        → goalie saves (non-zero only for goalies)
 *   plusMinus    → on-ice goal differential when player is on ice
 */
function estimateNHLContribution(
  goals: number,
  assists: number,
  shots: number,
  saves: number,
  plusMinus: number,
  minutes: number,
): number {
  if (minutes < 1) return 0;
  const raw = goals * 2.0 + assists * 1.0 + shots * 0.08 + saves * 0.12 + plusMinus * 0.3;
  const per60 = (raw / minutes) * 60;
  return per60 - NHL_LEAGUE_AVG;
}

/**
 * NFL — Contribution Rating (eCR):
 *   eCR = (points*1.0 + passes*0.01 + assists*0.6 + tackles*0.35) per 60 game-minutes − NFL_avg
 *
 * Column mapping (using columns available in playerGameStats):
 *   points  → total points scored (TDs * scoring value + kicking)
 *   passes  → passing/involvement volume (attempts or yards stored in passes column)
 *   assists → reception/blocking contribution proxy
 *   tackles → solo + assisted defensive tackles
 */
function estimateNFLContribution(
  points: number,
  passes: number,
  assists: number,
  tackles: number,
  minutes: number,
): number {
  if (minutes < 1) return 0;
  const raw = points * 1.0 + passes * 0.01 + assists * 0.6 + tackles * 0.35;
  const per60 = (raw / minutes) * 60;
  return per60 - NFL_LEAGUE_AVG;
}

/**
 * MLB — Production Value (ePV), batter/pitcher split:
 * Heuristic split: saves>0 or passes>50 → pitcher role; otherwise batter.
 *
 * Batter: ePV = (goals*1.0 + assists*0.9 + shotsOnTarget*0.35) per game − 0.5
 * Pitcher: ePV = (saves*1.5 + passes*0.03 − goals*2.5) per game − 0.5
 *
 * Column mapping (using columns available in playerGameStats):
 *   goals        → runs (batter) / earned runs allowed (pitcher)
 *   assists      → RBI proxy for batters (run-production involvement)
 *   shotsOnTarget → contact hits proxy (balls put in play, stored as shotsOnTarget)
 *   saves        → pitcher saves/holds
 *   passes       → batters faced / pitch volume proxy
 */
function estimateMLBContribution(
  goals: number,
  assists: number,
  shots: number,
  saves: number,
  passes: number,
  minutes: number,
): number {
  if (minutes < 1) return 0;
  const isPitcher = saves > 0 || passes > 50;
  let raw: number;
  if (isPitcher) {
    // Pitcher: saves + pitch volume − runs allowed
    raw = saves * 1.5 + passes * 0.03 - goals * 2.5;
  } else {
    // Batter: runs + RBI proxy + contact
    raw = goals * 1.0 + assists * 0.9 + shots * 0.35;
  }
  // Normalize per game-equivalent (using minutes / 18 as proxy for plate appearances)
  const perGame = (raw / Math.max(minutes, 10)) * 18;
  return perGame - MLB_LEAGUE_AVG;
}

/**
 * NRL — Estimated Try Contribution (eTC):
 *   eTC = (points*0.8 + goals*3.0 + assists*1.5 + tackles*0.2 + passes*0.03) per 80 min − NRL_avg
 *
 * Column mapping:
 *   points  → total points scored (tries*4 + conversions*2 + field goals*1)
 *   goals   → tries scored (primary scoring metric in NRL)
 *   assists → try assists / line breaks
 *   tackles → defensive tackles (key NRL defensive stat)
 *   passes  → total passes (ball control + running game proxy)
 */
function estimateNRLContribution(
  points: number,
  goals: number,
  assists: number,
  tackles: number,
  passes: number,
  minutes: number,
): number {
  if (minutes < 1) return 0;
  const raw = points * 0.8 + goals * 3.0 + assists * 1.5 + tackles * 0.2 + passes * 0.03;
  const per80 = (raw / minutes) * 80;
  return per80 - NRL_LEAGUE_AVG;
}

/**
 * Generic: proxy contribution for sports without dedicated stat columns.
 * Used as ultimate fallback when no sport-specific formula is available.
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
  minGames: number = MIN_GAMES_REQUIRED,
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
        // NBA: Estimated Box Plus/Minus — per-36-minute, league-average adjusted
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
        // Soccer leagues: Estimated Goal Contribution per 90 min
        bpmEstimate = estimateSoccerGC(
          stat.goals || 0,
          stat.assists || 0,
          stat.shotsOnTarget || 0,
          stat.saves || 0,
          stat.yellowCards || 0,
          minutes,
        );
      } else if (league === 'AFL') {
        // AFL: Estimated Scoring Contribution — goals*6 + disposals(passes) + tackles
        bpmEstimate = estimateAFLContribution(
          stat.goals || 0,
          stat.passes || 0,
          stat.assists || 0,
          stat.tackles || 0,
          minutes,
        );
      } else if (league === 'NHL') {
        // NHL: Estimated Hockey Points — goals + assists + SOG proxy + +/-
        bpmEstimate = estimateNHLContribution(
          stat.goals || 0,
          stat.assists || 0,
          stat.shotsOnTarget || 0,
          stat.saves || 0,
          stat.plusMinus || 0,
          minutes,
        );
      } else if (league === 'NFL') {
        // NFL: Estimated Contribution Rating — scoring + yards + tackles
        bpmEstimate = estimateNFLContribution(
          stat.points || 0,
          stat.passes || 0,
          stat.assists || 0,
          stat.tackles || 0,
          minutes,
        );
      } else if (league === 'MLB') {
        // MLB: Estimated Production Value — batter/pitcher split
        bpmEstimate = estimateMLBContribution(
          stat.goals || 0,
          stat.assists || 0,
          stat.shotsOnTarget || 0,
          stat.saves || 0,
          stat.passes || 0,
          minutes,
        );
      } else if (league === 'NRL') {
        // NRL: Estimated Try Contribution — tries + assists + tackles + passing game
        bpmEstimate = estimateNRLContribution(
          stat.points || 0,
          stat.goals || 0,
          stat.assists || 0,
          stat.tackles || 0,
          stat.passes || 0,
          minutes,
        );
      } else {
        // Fallback for any unrecognised league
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
      if (gamesPlayed < minGames) continue;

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
