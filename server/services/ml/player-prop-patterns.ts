/**
 * Player Prop Pattern Recognition Service
 *
 * Detects per-player situational tendencies from historical box score data:
 *   - Hot / cold streaks (last-5 vs season average, recency-weighted)
 *   - Back-to-back performance drop or boost
 *   - Home / away splits
 *
 * Signal selection enforces:
 *   - playerImpact importance >= 6 (falls back to 10+ ppg)
 *   - Opponent defensive context scales hot/cold reliability
 *   - Recency weighting in final ranking
 *
 * Results are used in two places:
 *   1. The NBA LLM prediction prompt (Task #42)
 *   2. Team profile "Player Patterns" section (Task #41)
 */

import { db } from "../../db";
import { playerGameStats, matches, playerImpact } from "../../../shared/schema";
import { eq, and, desc, inArray, or, sql } from "drizzle-orm";
import { getTeamPlayerImpacts } from "./player-impact-calculator";

export type PatternType = 'hot' | 'cold' | 'btb_decline' | 'btb_boost' | 'home_boost' | 'home_decline' | 'away_boost' | 'away_decline';

/**
 * Stat types supported by pattern recognition.
 * Sport-specific mapping (via LEAGUE_STATS and getStat()):
 *
 *   NBA:    points (scoring), assists (playmaking)
 *   Soccer: goals (scoring), shots (shotsOnTarget — Corsi-lite / xG proxy)
 *   AFL:    goals (goal kicks, 6 pts each), disposals (passes column ≈ kicks+handballs),
 *           tackles (defensive work rate)
 *   NHL:    goals (goals scored), hockeyPts (goals+assists = real "points" in hockey),
 *           shots (shotsOnTarget = shot generation proxy, Corsi-lite)
 *   NFL:    points (TD contribution), passes (yards-volume proxy), tackles (defensive rating)
 *   MLB:    goals (runs scored), assists (RBI proxy), shots (hits on contact = shotsOnTarget)
 *   NRL:    points (total scoring), goals (tries, worth 4 pts), assists (try assists)
 */
export type StatType =
  | 'points'     // NBA pts; NFL TD-pts; NRL total scoring
  | 'rebounds'   // NBA only
  | 'assists'    // NBA ast; Soccer ast; AFL clearances proxy; MLB RBI proxy; NRL try assists
  | 'threes'     // NBA 3PM
  | 'goals'      // Soccer goals; AFL goal kicks; NHL goals; MLB runs (stored as goals); NRL tries
  | 'shots'      // Soccer shots on target; AFL shots at goal; NHL shots on goal; MLB contact proxy
  | 'disposals'  // AFL: passes column used as disposals proxy (kicks + handballs)
  | 'hockeyPts'  // NHL: goals + assists per game (real "points" in hockey parlance)
  | 'tackles'    // AFL/NFL/NRL: defensive tackles
  | 'passes';    // NFL: passing yards proxy; AFL: same as disposals (alt label)

export interface PlayerPropPattern {
  playerName: string;
  teamSide: 'home' | 'away';
  statType: StatType;
  patternType: PatternType;
  seasonAvg: number;
  contextAvg: number;
  pctChange: number;
  sampleSize: number;
  isActiveTonight: boolean;
  patternLabel: string;
  tonightNote: string;
  direction: 'helps_home' | 'helps_away';
  recencyScore: number;
  defContextNote?: string;
}

export interface TeamPlayerPatterns {
  teamId: string;
  teamName: string;
  isHome: boolean;
  patterns: PlayerPropPattern[];
}

export interface PropSignalsResult {
  homePatterns: TeamPlayerPatterns;
  awayPatterns: TeamPlayerPatterns;
  activeSignals: PlayerPropPattern[];
  promptBlock: string;
}

interface RawPlayerGameRow {
  playerName: string;
  // NBA
  points: number;
  rebounds: number;
  assists: number;
  threePointersMade: number;
  // Soccer / multi-sport
  goals: number;
  shotsOnTarget: number;
  // Extended sport columns
  passes: number;       // AFL disposals proxy; NFL yards-volume proxy
  tackles: number;      // AFL/NFL/NRL defensive tackles
  saves: number;        // NHL goalie saves; MLB pitcher saves
  // Derived (computed at read time)
  hockeyPts: number;    // NHL only: goals + assists
  startTime: Date;
  isHome: boolean;
  matchId: string;
}

const MIN_SEASON_GAMES = 5;  // used by buildImportanceMap (defensive-stat gate only)
const B2B_WINDOW_HOURS = 28;
const NBA_AVG_PTS_ALLOWED = 112;

/**
 * Per-league pattern recognition thresholds.
 *
 * seedThreshold      — minimum per-game average of the PRIMARY stat before a player
 *                      is even included in pattern analysis. Filters out fringe players.
 * qualifyThreshold   — minimum per-game average to be considered a "significant" player
 *                      (used when no importance score from box scores is available).
 * minSeasonGames     — minimum historical games required before computing a streak/split.
 * minContextGames    — minimum context games (B2B / home / away) for that pattern to fire.
 * significanceThresh — minimum |pctChange| for a hot/cold/split signal to be emitted.
 *                      Higher → fewer, stronger signals (reduces noise in volatile sports).
 *
 * Calibration notes:
 *   NBA:   high signal frequency (82 games), tight significance (0.12)
 *   Soccer:low-scoring, very tight seed/qualify on goals (0.05/0.15), relax shots threshold
 *   AFL:   primary = disposals (15-30/game for starters), gates calibrated accordingly
 *   NHL:   hockey pts ≈ 0.3-1.2/game for scorers; goalie saves handled separately
 *   NFL:   short season (17 games) — require more context games, tighter significance
 *   MLB:   162-game season, lower per-game variance → looser significance OK
 *   NRL:   tries are rare (0.3-0.8/g for regular scorers) → low seed/qualify on goals
 */
interface LeaguePatternConfig {
  seedThreshold: number;
  qualifyThreshold: number;
  minSeasonGames: number;
  minContextGames: number;
  significanceThresh: number;
}

const LEAGUE_PATTERN_CONFIG: Record<string, LeaguePatternConfig> = {
  // Primary = points (scoring)
  NBA:        { seedThreshold: 5,    qualifyThreshold: 10,   minSeasonGames: 5, minContextGames: 3, significanceThresh: 0.12 },
  // Primary = goals (scoring, < 10/game)
  EPL:        { seedThreshold: 0.05, qualifyThreshold: 0.15, minSeasonGames: 5, minContextGames: 3, significanceThresh: 0.18 },
  LA_LIGA:    { seedThreshold: 0.05, qualifyThreshold: 0.15, minSeasonGames: 5, minContextGames: 3, significanceThresh: 0.18 },
  BUNDESLIGA: { seedThreshold: 0.05, qualifyThreshold: 0.15, minSeasonGames: 5, minContextGames: 3, significanceThresh: 0.18 },
  UCL:        { seedThreshold: 0.04, qualifyThreshold: 0.12, minSeasonGames: 4, minContextGames: 3, significanceThresh: 0.20 },
  MLS:        { seedThreshold: 0.05, qualifyThreshold: 0.15, minSeasonGames: 5, minContextGames: 3, significanceThresh: 0.18 },
  // Primary = disposals (passes column, 10-30/game for key players)
  AFL:        { seedThreshold: 8,    qualifyThreshold: 15,   minSeasonGames: 5, minContextGames: 3, significanceThresh: 0.15 },
  // Primary = hockeyPts (goals+assists; 0.3-1.2/game for scorers)
  NHL:        { seedThreshold: 0.10, qualifyThreshold: 0.35, minSeasonGames: 5, minContextGames: 3, significanceThresh: 0.16 },
  // Primary = points (TD-pts; short 17-game season → higher thresholds)
  NFL:        { seedThreshold: 3,    qualifyThreshold: 6,    minSeasonGames: 4, minContextGames: 4, significanceThresh: 0.20 },
  // Primary = goals (runs scored; 162-game season)
  MLB:        { seedThreshold: 0.10, qualifyThreshold: 0.30, minSeasonGames: 8, minContextGames: 4, significanceThresh: 0.14 },
  // Primary = points (total scoring; tries=4pts, conversions=2pts)
  NRL:        { seedThreshold: 3,    qualifyThreshold: 6,    minSeasonGames: 5, minContextGames: 3, significanceThresh: 0.16 },
};

/**
 * All 11 leagues are registered here. Pattern recognition runs for all of them,
 * returning empty results for sports where playerGameStats has no player-level data.
 * This future-proofs the architecture: when player data is added for AFL/NHL/NFL/MLB/NRL,
 * patterns will automatically activate without code changes.
 */
export const SUPPORTED_PROP_LEAGUES = new Set([
  'NBA', 'EPL', 'LA_LIGA', 'BUNDESLIGA', 'UCL', 'MLS',
  'AFL', 'NHL', 'NFL', 'MLB', 'NRL',
]);

// Average score conceded per team per game — used for defensive context scaling.
// Values < 10 use decimal formatting (goals/game); values >= 10 use integer (pts/game).
const LEAGUE_AVG_SCORE: Record<string, number> = {
  NBA:        112,
  EPL:        1.35,
  LA_LIGA:    1.35,
  BUNDESLIGA: 1.70,
  UCL:        1.30,
  MLS:        1.30,
  AFL:        88,   // avg pts allowed per game
  NHL:        2.80, // avg goals allowed per game
  NFL:        23,   // avg pts allowed per game
  MLB:        4.50, // avg runs allowed per game (stored as goals)
  NRL:        20,   // avg pts allowed per game
};

// Which stats to analyse per league (primary stat first — primary drives player selection).
// All StatType values here must be handled by getStat() and exist in RawPlayerGameRow.
//
// NBA:    points (scoring productivity) + assists (playmaking)
// Soccer: goals (scoring) + shots (shotsOnTarget — xG / Corsi-lite proxy)
//
// AFL:    disposals (kicks+handballs stored in passes column — primary AFL metric)
//         + goals (goal kicks, 6 pts each) + tackles (defensive rating)
// NHL:    hockeyPts (goals+assists = real hockey "points") + shots (SOG = shot generation)
//         + goals (raw goal count for finishing streaks)
// NFL:    points (TD contribution proxy) + passes (yards-volume / involvement proxy)
//         + tackles (defensive production)
// MLB:    goals (runs scored) + assists (RBI proxy) + shots (hits on contact = shotsOnTarget)
// NRL:    points (total scoring — tries+conversions) + goals (tries stored as goals)
//         + assists (try assists — key playmaking metric in NRL)
const LEAGUE_STATS: Record<string, StatType[]> = {
  NBA:        ['points', 'assists'],
  EPL:        ['goals', 'shots'],
  LA_LIGA:    ['goals', 'shots'],
  BUNDESLIGA: ['goals', 'shots'],
  UCL:        ['goals', 'shots'],
  MLS:        ['goals', 'shots'],
  AFL:        ['disposals', 'goals', 'tackles'],
  NHL:        ['hockeyPts', 'shots', 'goals'],
  NFL:        ['points', 'passes', 'tackles'],
  MLB:        ['goals', 'assists', 'shots'],
  NRL:        ['points', 'goals', 'assists'],
};

const statLabel: Record<StatType, string> = {
  points:     'pts',
  rebounds:   'reb',
  assists:    'ast',
  threes:     '3PM',
  goals:      'goals',
  shots:      'SOG',       // shots on target (Corsi-lite / xG proxy)
  disposals:  'disp',      // AFL: kicks + handballs (passes column)
  hockeyPts:  'hky-pts',   // NHL: goals + assists
  tackles:    'tkl',       // AFL/NFL/NRL defensive tackles
  passes:     'passes',    // NFL yards-volume proxy
};

async function fetchPlayerHistory(teamId: string, limit = 15): Promise<RawPlayerGameRow[]> {
  const rows = await db
    .select({
      playerName: playerGameStats.playerName,
      // NBA
      points: playerGameStats.points,
      rebounds: playerGameStats.rebounds,
      assists: playerGameStats.assists,
      threePointersMade: playerGameStats.threePointersMade,
      // Soccer / multi-sport
      goals: playerGameStats.goals,
      shotsOnTarget: playerGameStats.shotsOnTarget,
      // Extended sport columns (AFL disposals/tackles, NHL saves, NFL passes)
      passes: playerGameStats.passes,
      tackles: playerGameStats.tackles,
      saves: playerGameStats.saves,
      matchId: playerGameStats.matchId,
      startTime: matches.startTime,
      homeTeamId: matches.homeTeamId,
    })
    .from(playerGameStats)
    .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
    .where(
      and(
        eq(playerGameStats.teamId, teamId),
        inArray(matches.status, ['FINAL', 'completed'])
      )
    )
    .orderBy(desc(matches.startTime))
    .limit(limit * 20);

  return rows.map(r => {
    const goals = r.goals ?? 0;
    const assists = r.assists ?? 0;
    return {
      playerName: r.playerName,
      points: r.points ?? 0,
      rebounds: r.rebounds ?? 0,
      assists,
      threePointersMade: r.threePointersMade ?? 0,
      goals,
      shotsOnTarget: r.shotsOnTarget ?? 0,
      passes: r.passes ?? 0,
      tackles: r.tackles ?? 0,
      saves: r.saves ?? 0,
      hockeyPts: goals + assists,  // NHL: real "points" = goals + assists
      startTime: new Date(r.startTime),
      isHome: r.homeTeamId === teamId,
      matchId: r.matchId,
    };
  });
}

/**
 * Returns average score allowed per game (pts/goals the team gave up) over the last 10 games.
 * Falls back to the league average when insufficient data.
 */
async function fetchTeamPointsAllowed(teamId: string, league = 'NBA'): Promise<number> {
  const leagueAvg = LEAGUE_AVG_SCORE[league] ?? NBA_AVG_PTS_ALLOWED;
  try {
    const rows = await db
      .select({
        homeTeamId: matches.homeTeamId,
        scoreHome: matches.scoreHome,
        scoreAway: matches.scoreAway,
      })
      .from(matches)
      .where(
        and(
          or(eq(matches.homeTeamId, teamId), eq(matches.awayTeamId, teamId)),
          inArray(matches.status, ['FINAL', 'completed'])
        )
      )
      .orderBy(desc(matches.startTime))
      .limit(10);

    if (rows.length < 3) return leagueAvg;

    const ptsAllowed = rows.map(r => {
      const isHome = r.homeTeamId === teamId;
      return isHome ? (r.scoreAway ?? leagueAvg) : (r.scoreHome ?? leagueAvg);
    });

    return ptsAllowed.reduce((s, v) => s + v, 0) / ptsAllowed.length;
  } catch {
    return leagueAvg;
  }
}

/**
 * Build a name→importanceRating map for a team using box score data.
 * Uses getTeamPlayerImpacts() (reads playerGameStats) as the primary source,
 * falling back to the playerImpact table if box scores are unavailable.
 * For non-NBA leagues, uses goals+assists as the importance proxy instead of BPM/minutes.
 */
const SOCCER_LEAGUES_PROP = new Set(['EPL', 'LA_LIGA', 'BUNDESLIGA', 'UCL', 'MLS']);

async function buildImportanceMap(teamId: string, league = 'NBA'): Promise<Map<string, number>> {
  const map = new Map<string, number>();

  if (league === 'NBA') {
    // NBA primary: compute from box score data using BPM/minutes
    try {
      const metrics = await getTeamPlayerImpacts(teamId, 15, 'NBA');
      for (const m of metrics) {
        const importanceRating = Math.min(10, Math.max(1,
          Math.round(
            (m.avgMinutes / 40) * 6.0 +
            Math.max(m.estimatedBPM * 0.35, 0)
          )
        ));
        map.set(m.playerName.toLowerCase().trim(), importanceRating);
      }
      if (map.size > 0) return map;
    } catch { /* fall through */ }
  } else if (SOCCER_LEAGUES_PROP.has(league)) {
    // Soccer leagues: use goals + assists + shots from playerGameStats as importance proxy
    try {
      const rows = await db
        .select({
          playerName: playerGameStats.playerName,
          goals: playerGameStats.goals,
          assists: playerGameStats.assists,
          shots: playerGameStats.shotsOnTarget,
        })
        .from(playerGameStats)
        .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
        .where(
          and(
            eq(playerGameStats.teamId, teamId),
            inArray(matches.status, ['FINAL', 'completed'])
          )
        )
        .orderBy(desc(matches.startTime))
        .limit(200);

      const playerStats = new Map<string, { goals: number; assists: number; shots: number; games: number }>();
      for (const r of rows) {
        const key = r.playerName.toLowerCase().trim();
        const existing = playerStats.get(key) ?? { goals: 0, assists: 0, shots: 0, games: 0 };
        existing.goals += r.goals ?? 0;
        existing.assists += r.assists ?? 0;
        existing.shots += r.shots ?? 0;
        existing.games += 1;
        playerStats.set(key, existing);
      }
      for (const [key, s] of Array.from(playerStats.entries())) {
        if (s.games < MIN_SEASON_GAMES) continue;
        const avgGoals = s.goals / s.games;
        const avgAssists = s.assists / s.games;
        const avgShots = s.shots / s.games;
        // importance scale: key striker (1+ goals/g) → 9-10, regular scorer → 5-7, low → 2-4
        const rating = Math.min(10, Math.max(1,
          Math.round(avgGoals * 5 + avgAssists * 2.5 + avgShots * 0.5 + 1)
        ));
        map.set(key, rating);
      }
      if (map.size > 0) return map;
    } catch { /* fall through */ }
  } else if (league === 'NHL') {
    // NHL: hockey points (goals + assists) + shot generation
    try {
      const rows = await db
        .select({
          playerName: playerGameStats.playerName,
          goals: playerGameStats.goals,
          assists: playerGameStats.assists,
          shots: playerGameStats.shotsOnTarget,
          saves: playerGameStats.saves,
        })
        .from(playerGameStats)
        .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
        .where(and(eq(playerGameStats.teamId, teamId), inArray(matches.status, ['FINAL', 'completed'])))
        .orderBy(desc(matches.startTime))
        .limit(200);

      const agg = new Map<string, { goals: number; assists: number; shots: number; saves: number; games: number }>();
      for (const r of rows) {
        const key = r.playerName.toLowerCase().trim();
        const e = agg.get(key) ?? { goals: 0, assists: 0, shots: 0, saves: 0, games: 0 };
        e.goals += r.goals ?? 0; e.assists += r.assists ?? 0; e.shots += r.shots ?? 0; e.saves += r.saves ?? 0; e.games += 1;
        agg.set(key, e);
      }
      for (const [key, s] of Array.from(agg.entries())) {
        if (s.games < MIN_SEASON_GAMES) continue;
        const avgPts = (s.goals + s.assists) / s.games;   // hockey "points"
        const avgShots = s.shots / s.games;
        const avgSaves = s.saves / s.games;
        // Scorers: 1+ pts/g → 9-10; role players: → 4-7; goalies by saves
        const rating = Math.min(10, Math.max(1, Math.round(
          avgPts >= 1.0 ? 9 + Math.min(1, avgPts - 1.0)
          : avgSaves > 5 ? 8    // goalie with real save volume
          : avgPts * 5 + avgShots * 0.3 + 1
        )));
        map.set(key, rating);
      }
      if (map.size > 0) return map;
    } catch { /* fall through */ }
  } else if (league === 'NFL') {
    // NFL: scoring (TDs→points) + yards proxy (passes) + tackles (defense)
    try {
      const rows = await db
        .select({
          playerName: playerGameStats.playerName,
          points: playerGameStats.points,
          passes: playerGameStats.passes,
          assists: playerGameStats.assists,
          tackles: playerGameStats.tackles,
        })
        .from(playerGameStats)
        .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
        .where(and(eq(playerGameStats.teamId, teamId), inArray(matches.status, ['FINAL', 'completed'])))
        .orderBy(desc(matches.startTime))
        .limit(200);

      const agg = new Map<string, { points: number; passes: number; assists: number; tackles: number; games: number }>();
      for (const r of rows) {
        const key = r.playerName.toLowerCase().trim();
        const e = agg.get(key) ?? { points: 0, passes: 0, assists: 0, tackles: 0, games: 0 };
        e.points += r.points ?? 0; e.passes += r.passes ?? 0; e.assists += r.assists ?? 0; e.tackles += r.tackles ?? 0; e.games += 1;
        agg.set(key, e);
      }
      for (const [key, s] of Array.from(agg.entries())) {
        if (s.games < MIN_SEASON_GAMES) continue;
        const avgPts = s.points / s.games;
        const avgPasses = s.passes / s.games;
        const avgTackles = s.tackles / s.games;
        // High-usage QB/WR/RB: high passes + points; defensive starters: tackles
        const rating = Math.min(10, Math.max(1, Math.round(
          avgPts * 0.8 + avgPasses * 0.04 + avgTackles * 0.4 + 1
        )));
        map.set(key, rating);
      }
      if (map.size > 0) return map;
    } catch { /* fall through */ }
  } else if (league === 'AFL') {
    // AFL: goals (6pts each) + disposals proxy (passes) + tackles
    try {
      const rows = await db
        .select({
          playerName: playerGameStats.playerName,
          goals: playerGameStats.goals,
          passes: playerGameStats.passes,
          assists: playerGameStats.assists,
          tackles: playerGameStats.tackles,
        })
        .from(playerGameStats)
        .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
        .where(and(eq(playerGameStats.teamId, teamId), inArray(matches.status, ['FINAL', 'completed'])))
        .orderBy(desc(matches.startTime))
        .limit(200);

      const agg = new Map<string, { goals: number; passes: number; assists: number; tackles: number; games: number }>();
      for (const r of rows) {
        const key = r.playerName.toLowerCase().trim();
        const e = agg.get(key) ?? { goals: 0, passes: 0, assists: 0, tackles: 0, games: 0 };
        e.goals += r.goals ?? 0; e.passes += r.passes ?? 0; e.assists += r.assists ?? 0; e.tackles += r.tackles ?? 0; e.games += 1;
        agg.set(key, e);
      }
      for (const [key, s] of Array.from(agg.entries())) {
        if (s.games < MIN_SEASON_GAMES) continue;
        const avgGoals = s.goals / s.games;
        const avgDisposals = s.passes / s.games;    // passes ≈ disposals
        const avgTackles = s.tackles / s.games;
        // Key forwards: high goals (2+/g) → 9-10; midfielders: high disposals (25+/g)
        const rating = Math.min(10, Math.max(1, Math.round(
          avgGoals >= 2 ? 9 + Math.min(1, avgGoals - 2)
          : avgDisposals >= 25 ? 8
          : avgGoals * 3 + avgDisposals * 0.12 + avgTackles * 0.4 + 1
        )));
        map.set(key, rating);
      }
      if (map.size > 0) return map;
    } catch { /* fall through */ }
  } else if (league === 'MLB') {
    // MLB: runs (goals) + RBI proxy (assists) + hit contact (shots) + pitcher saves
    try {
      const rows = await db
        .select({
          playerName: playerGameStats.playerName,
          goals: playerGameStats.goals,
          assists: playerGameStats.assists,
          shots: playerGameStats.shotsOnTarget,
          saves: playerGameStats.saves,
          passes: playerGameStats.passes,
        })
        .from(playerGameStats)
        .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
        .where(and(eq(playerGameStats.teamId, teamId), inArray(matches.status, ['FINAL', 'completed'])))
        .orderBy(desc(matches.startTime))
        .limit(200);

      const agg = new Map<string, { goals: number; assists: number; shots: number; saves: number; passes: number; games: number }>();
      for (const r of rows) {
        const key = r.playerName.toLowerCase().trim();
        const e = agg.get(key) ?? { goals: 0, assists: 0, shots: 0, saves: 0, passes: 0, games: 0 };
        e.goals += r.goals ?? 0; e.assists += r.assists ?? 0; e.shots += r.shots ?? 0; e.saves += r.saves ?? 0; e.passes += r.passes ?? 0; e.games += 1;
        agg.set(key, e);
      }
      for (const [key, s] of Array.from(agg.entries())) {
        if (s.games < MIN_SEASON_GAMES) continue;
        const avgRuns = s.goals / s.games;
        const avgRBI = s.assists / s.games;
        const avgHits = s.shots / s.games;
        const avgSaves = s.saves / s.games;
        const isPitcher = s.saves > 0 || s.passes / s.games > 50;
        const rating = Math.min(10, Math.max(1, Math.round(
          isPitcher
            ? avgSaves * 2 + 5        // starting pitcher/closer by save volume
            : avgRuns * 2 + avgRBI * 1.5 + avgHits * 0.8 + 1
        )));
        map.set(key, rating);
      }
      if (map.size > 0) return map;
    } catch { /* fall through */ }
  } else if (league === 'NRL') {
    // NRL: tries (goals) + try assists + tackles + scoring contribution (points)
    try {
      const rows = await db
        .select({
          playerName: playerGameStats.playerName,
          points: playerGameStats.points,
          goals: playerGameStats.goals,
          assists: playerGameStats.assists,
          tackles: playerGameStats.tackles,
        })
        .from(playerGameStats)
        .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
        .where(and(eq(playerGameStats.teamId, teamId), inArray(matches.status, ['FINAL', 'completed'])))
        .orderBy(desc(matches.startTime))
        .limit(200);

      const agg = new Map<string, { points: number; goals: number; assists: number; tackles: number; games: number }>();
      for (const r of rows) {
        const key = r.playerName.toLowerCase().trim();
        const e = agg.get(key) ?? { points: 0, goals: 0, assists: 0, tackles: 0, games: 0 };
        e.points += r.points ?? 0; e.goals += r.goals ?? 0; e.assists += r.assists ?? 0; e.tackles += r.tackles ?? 0; e.games += 1;
        agg.set(key, e);
      }
      for (const [key, s] of Array.from(agg.entries())) {
        if (s.games < MIN_SEASON_GAMES) continue;
        const avgPts = s.points / s.games;
        const avgTries = s.goals / s.games;        // tries stored as goals
        const avgAssists = s.assists / s.games;
        const avgTackles = s.tackles / s.games;
        // Try scorers: 0.5+/g → 8-10; halves/playmakers: high assists; big forwards: tackles
        const rating = Math.min(10, Math.max(1, Math.round(
          avgTries >= 0.5 ? 8 + Math.min(2, avgTries * 2)
          : avgAssists >= 1 ? 7
          : avgPts * 0.5 + avgTackles * 0.3 + 1
        )));
        map.set(key, rating);
      }
      if (map.size > 0) return map;
    } catch { /* fall through */ }
  } else {
    // Generic fallback (unrecognised league): use points + goals as scoring proxy
    try {
      const rows = await db
        .select({
          playerName: playerGameStats.playerName,
          points: playerGameStats.points,
          goals: playerGameStats.goals,
          assists: playerGameStats.assists,
        })
        .from(playerGameStats)
        .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
        .where(
          and(
            eq(playerGameStats.teamId, teamId),
            inArray(matches.status, ['FINAL', 'completed'])
          )
        )
        .orderBy(desc(matches.startTime))
        .limit(200);

      const playerStats = new Map<string, { points: number; goals: number; assists: number; games: number }>();
      for (const r of rows) {
        const key = r.playerName.toLowerCase().trim();
        const existing = playerStats.get(key) ?? { points: 0, goals: 0, assists: 0, games: 0 };
        existing.points += r.points ?? 0;
        existing.goals += r.goals ?? 0;
        existing.assists += r.assists ?? 0;
        existing.games += 1;
        playerStats.set(key, existing);
      }
      for (const [key, s] of Array.from(playerStats.entries())) {
        if (s.games < MIN_SEASON_GAMES) continue;
        const avgPts = s.points / s.games;
        const avgGoals = s.goals / s.games;
        const avgAssists = s.assists / s.games;
        // Scale importance: high scorer/contributor → 8-10, moderate → 4-7, low → 1-3
        const rating = Math.min(10, Math.max(1,
          Math.round(avgPts * 0.4 + avgGoals * 2.0 + avgAssists * 0.8 + 1)
        ));
        map.set(key, rating);
      }
      if (map.size > 0) return map;
    } catch { /* fall through */ }
  }

  // Universal fallback: playerImpact table (legacy, may be empty)
  try {
    const rows = await db
      .select({
        playerName: playerImpact.playerName,
        projectedMinutes: playerImpact.projectedMinutes,
        impactNetPer100: playerImpact.impactNetPer100,
      })
      .from(playerImpact)
      .where(eq(playerImpact.teamId, teamId))
      .orderBy(desc(playerImpact.gameDate))
      .limit(20);

    for (const p of rows) {
      const key = p.playerName.toLowerCase().trim();
      if (!map.has(key)) {
        const minutes = p.projectedMinutes ?? 0;
        const netDelta = p.impactNetPer100 ?? 0;
        const rating = Math.min(10, Math.max(1,
          Math.round((minutes / 40) * 7.5 + Math.max(netDelta * 0.25, 0))
        ));
        map.set(key, rating);
      }
    }
  } catch { /* ignore */ }

  return map;
}

function getStat(row: RawPlayerGameRow, stat: StatType): number {
  switch (stat) {
    // NBA core
    case 'points':    return row.points;
    case 'rebounds':  return row.rebounds;
    case 'assists':   return row.assists;
    case 'threes':    return row.threePointersMade;
    // Soccer / universal scoring
    case 'goals':     return row.goals;
    case 'shots':     return row.shotsOnTarget;  // Corsi-lite / xG proxy / shots at goal
    // AFL
    case 'disposals': return row.passes;          // passes column ≈ kicks + handballs
    case 'tackles':   return row.tackles;
    // NHL
    case 'hockeyPts': return row.hockeyPts;       // goals + assists (pre-computed in fetchPlayerHistory)
    // NFL
    case 'passes':    return row.passes;           // yards-volume / involvement proxy
  }
}

function avg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((s, v) => s + v, 0) / nums.length;
}

/** Recency-weighted average: more recent games weighted more heavily (linear decay). */
function weightedAvg(nums: number[]): number {
  if (nums.length === 0) return 0;
  const weights = nums.map((_, i) => nums.length - i);
  const totalWeight = weights.reduce((s, w) => s + w, 0);
  return nums.reduce((s, v, i) => s + v * weights[i], 0) / totalWeight;
}

function pctChange(base: number, context: number): number {
  if (base === 0) return 0;
  return (context - base) / base;
}

/**
 * Opponent defensive strength context note + reliability scaling.
 * Uses the league-specific average as the reference point.
 * Returns { scale: 0.7-1.3, note: string | null }
 */
function getDefContextScaling(opponentAllowed: number, leagueAvg: number, statUnit: string): { scale: number; note: string | null } {
  const hi4 = leagueAvg * 1.035;
  const hi1 = leagueAvg * 1.009;
  const lo4 = leagueAvg * 0.965;
  const lo1 = leagueAvg * 0.991;
  const fmt = leagueAvg < 10
    ? opponentAllowed.toFixed(2)
    : opponentAllowed.toFixed(0);
  if (opponentAllowed >= hi4) {
    return { scale: 1.2, note: `opponent allows ${fmt} ${statUnit}/g (weak D — scoring patterns more reliable)` };
  }
  if (opponentAllowed >= hi1) {
    return { scale: 1.05, note: null };
  }
  if (opponentAllowed <= lo4) {
    return { scale: 0.75, note: `opponent allows only ${fmt} ${statUnit}/g (elite D — scoring patterns less reliable)` };
  }
  if (opponentAllowed <= lo1) {
    return { scale: 0.90, note: null };
  }
  return { scale: 1.0, note: null };
}

async function isBackToBackTonight(teamId: string, matchStartTime: Date): Promise<boolean> {
  const cutoff = new Date(matchStartTime.getTime() - B2B_WINDOW_HOURS * 60 * 60 * 1000);

  const recent = await db
    .select({ startTime: matches.startTime })
    .from(matches)
    .where(
      and(
        or(eq(matches.homeTeamId, teamId), eq(matches.awayTeamId, teamId)),
        inArray(matches.status, ['FINAL', 'completed']),
        // Strictly before tonight's match to avoid misclassification in historical runs
        sql`${matches.startTime} < ${matchStartTime.toISOString()}`
      )
    )
    .orderBy(desc(matches.startTime))
    .limit(1);

  if (recent.length === 0) return false;
  const lastGame = new Date(recent[0].startTime);
  return lastGame >= cutoff;
}

function detectBackToBackSplit(
  playerRows: RawPlayerGameRow[],
  stat: StatType
): { btbAvg: number; restedAvg: number; btbGames: number; restedGames: number } {
  const matchesByDate = new Map<string, RawPlayerGameRow[]>();
  for (const row of playerRows) {
    const key = row.matchId;
    if (!matchesByDate.has(key)) matchesByDate.set(key, []);
    matchesByDate.get(key)!.push(row);
  }

  const matchEntries = Array.from(matchesByDate.entries())
    .map(([matchId, rows]) => ({ matchId, startTime: rows[0].startTime }))
    .sort((a, b) => b.startTime.getTime() - a.startTime.getTime());

  const btbValues: number[] = [];
  const restedValues: number[] = [];

  for (let i = 0; i < matchEntries.length - 1; i++) {
    const curr = matchEntries[i];
    const prev = matchEntries[i + 1];
    const hoursBetween = (curr.startTime.getTime() - prev.startTime.getTime()) / (1000 * 60 * 60);
    const currRows = matchesByDate.get(curr.matchId) || [];
    const statVal = avg(currRows.map(r => getStat(r, stat)));

    if (hoursBetween <= B2B_WINDOW_HOURS) {
      btbValues.push(statVal);
    } else {
      restedValues.push(statVal);
    }
  }

  return {
    btbAvg: avg(btbValues),
    restedAvg: avg(restedValues),
    btbGames: btbValues.length,
    restedGames: restedValues.length,
  };
}

/**
 * Analyze a single player's patterns for a given stat.
 * opponentAllowed is used to scale hot/cold signal reliability.
 * primaryStat is the lead stat for the league (def-context scaling applies to it).
 */
async function analyzePlayer(
  playerName: string,
  playerRows: RawPlayerGameRow[],
  isHomeTeam: boolean,
  isBackToBack: boolean,
  stat: StatType,
  opponentAllowed: number,
  leagueAvg = NBA_AVG_PTS_ALLOWED,
  statUnit = 'pts',
  primaryStat: StatType = 'points',
  leaguePatternCfg?: LeaguePatternConfig,
): Promise<PlayerPropPattern[]> {
  const cfg = leaguePatternCfg ?? LEAGUE_PATTERN_CONFIG['NBA']!;

  const sorted = [...playerRows].sort((a, b) => b.startTime.getTime() - a.startTime.getTime());
  if (sorted.length < cfg.minSeasonGames) return [];

  const allValues = sorted.map(r => getStat(r, stat));
  const seasonAvg = avg(allValues);
  // Gate: for the primary stat, apply the full seedThreshold (meaningful volume required).
  // For secondary stats (e.g. AFL tackles when primary is disposals), only require seasonAvg > 0
  // so that legitimate but low-count stats aren't silently rejected.
  const statMinThreshold = stat === primaryStat ? cfg.seedThreshold : 0;
  if (seasonAvg <= statMinThreshold) return [];

  const direction: PlayerPropPattern['direction'] = isHomeTeam ? 'helps_home' : 'helps_away';
  const patterns: PlayerPropPattern[] = [];

  const defCtx = getDefContextScaling(opponentAllowed, leagueAvg, statUnit);

  // HOT / COLD STREAK — recency weighted last-5 vs season average
  const last5Raw = allValues.slice(0, 5);
  if (last5Raw.length >= 3) {
    const last5Avg = weightedAvg(last5Raw);
    const rawTrendPct = pctChange(seasonAvg, last5Avg);
    const scaledTrendPct = rawTrendPct * (stat === primaryStat ? defCtx.scale : 1.0);

    if (Math.abs(scaledTrendPct) >= cfg.significanceThresh) {
      const isHot = scaledTrendPct > 0;
      const patternType: PatternType = isHot ? 'hot' : 'cold';
      const label = isHot
        ? `running hot — ${last5Avg.toFixed(1)} ${statLabel[stat]} last 5 vs ${seasonAvg.toFixed(1)} season avg (+${(rawTrendPct * 100).toFixed(0)}%)`
        : `cold — ${last5Avg.toFixed(1)} ${statLabel[stat]} last 5 vs ${seasonAvg.toFixed(1)} season avg (${(rawTrendPct * 100).toFixed(0)}%)`;

      patterns.push({
        playerName,
        teamSide: isHomeTeam ? 'home' : 'away',
        statType: stat,
        patternType,
        seasonAvg,
        contextAvg: last5Avg,
        pctChange: scaledTrendPct,
        sampleSize: last5Raw.length,
        isActiveTonight: true,
        patternLabel: label,
        tonightNote: `TONIGHT: streak active`,
        direction: isHot ? direction : (direction === 'helps_home' ? 'helps_away' : 'helps_home'),
        recencyScore: last5Raw.length / 5,
        defContextNote: defCtx.note ?? undefined,
      });
    }
  }

  // BACK-TO-BACK SPLIT
  const btb = detectBackToBackSplit(sorted, stat);
  if (
    isBackToBack &&
    btb.btbGames >= cfg.minContextGames &&
    btb.restedGames >= cfg.minContextGames
  ) {
    const btbPct = pctChange(btb.restedAvg, btb.btbAvg);
    if (Math.abs(btbPct) >= cfg.significanceThresh) {
      const isBtbDecline = btbPct < 0;
      const patternType: PatternType = isBtbDecline ? 'btb_decline' : 'btb_boost';
      const label = isBtbDecline
        ? `drops ${(-btbPct * 100).toFixed(0)}% on back-to-backs (${btb.btbAvg.toFixed(1)} vs ${btb.restedAvg.toFixed(1)} ${statLabel[stat]} rested, ${btb.btbGames} B2B games)`
        : `holds up on back-to-backs (${btb.btbAvg.toFixed(1)} vs ${btb.restedAvg.toFixed(1)} ${statLabel[stat]} rested, ${btb.btbGames} B2B games)`;

      patterns.push({
        playerName,
        teamSide: isHomeTeam ? 'home' : 'away',
        statType: stat,
        patternType,
        seasonAvg: btb.restedAvg,
        contextAvg: btb.btbAvg,
        pctChange: btbPct,
        sampleSize: btb.btbGames,
        isActiveTonight: true,
        patternLabel: label,
        tonightNote: 'TONIGHT: back-to-back game',
        direction: isBtbDecline
          ? (direction === 'helps_home' ? 'helps_away' : 'helps_home')
          : direction,
        recencyScore: 1.0,
      });
    }
  }

  // HOME / AWAY SPLIT
  const homeRowsStat = sorted.filter(r => r.isHome);
  const awayRowsStat = sorted.filter(r => !r.isHome);
  if (homeRowsStat.length >= cfg.minContextGames && awayRowsStat.length >= cfg.minContextGames) {
    const homeAvg = avg(homeRowsStat.map(r => getStat(r, stat)));
    const awayAvgVal = avg(awayRowsStat.map(r => getStat(r, stat)));
    const splitPct = pctChange(awayAvgVal, homeAvg);

    const isPlayingHome = isHomeTeam;
    const contextAvg = isPlayingHome ? homeAvg : awayAvgVal;
    const contextPct = pctChange(seasonAvg, contextAvg);

    if (Math.abs(splitPct) >= cfg.significanceThresh * 1.5) {  // splits need stronger evidence than streaks
      const isHomeBoost = homeAvg > awayAvgVal;
      // Use semantically correct enum based on tonight's context
      const patternType: PatternType = isPlayingHome
        ? (isHomeBoost ? 'home_boost' : 'home_decline')
        : (isHomeBoost ? 'away_decline' : 'away_boost');
      const isActivePositive = (isPlayingHome && isHomeBoost) || (!isPlayingHome && !isHomeBoost);

      const label = isPlayingHome
        ? (isHomeBoost
          ? `home player: averages ${homeAvg.toFixed(1)} ${statLabel[stat]} at home vs ${awayAvgVal.toFixed(1)} away (+${(splitPct * 100).toFixed(0)}%)`
          : `struggles at home: ${homeAvg.toFixed(1)} vs ${awayAvgVal.toFixed(1)} ${statLabel[stat]} away (${(splitPct * 100).toFixed(0)}%)`)
        : (isHomeBoost
          ? `road drop: ${awayAvgVal.toFixed(1)} vs ${homeAvg.toFixed(1)} ${statLabel[stat]} at home (${(splitPct * 100).toFixed(0)}%)`
          : `better on the road: ${awayAvgVal.toFixed(1)} vs ${homeAvg.toFixed(1)} ${statLabel[stat]} at home`);

      patterns.push({
        playerName,
        teamSide: isHomeTeam ? 'home' : 'away',
        statType: stat,
        patternType,
        seasonAvg,
        contextAvg,
        pctChange: contextPct,
        sampleSize: isPlayingHome ? homeRowsStat.length : awayRowsStat.length,
        isActiveTonight: true,
        patternLabel: label,
        tonightNote: `TONIGHT: ${isPlayingHome ? 'home game' : 'road game'}`,
        direction: isActivePositive ? direction : (direction === 'helps_home' ? 'helps_away' : 'helps_home'),
        recencyScore: 0.7,
      });
    }
  }

  return patterns;
}

export async function getPlayerPropSignals(
  homeTeamId: string,
  awayTeamId: string,
  homeTeamName: string,
  awayTeamName: string,
  matchStartTime: Date,
  outPlayerNames?: Set<string>,
  league = 'NBA'
): Promise<PropSignalsResult> {
  const leagueAvg = LEAGUE_AVG_SCORE[league] ?? NBA_AVG_PTS_ALLOWED;
  const leagueStats = LEAGUE_STATS[league] ?? LEAGUE_STATS['NBA'];
  const primaryStat = leagueStats[0];
  // Human-readable unit for defensive context notes
  const defStatUnit = primaryStat === 'goals' ? 'goals' : 'pts';

  try {
    const [
      homeRows,
      awayRows,
      homeB2b,
      awayB2b,
      homePtsAllowed,
      awayPtsAllowed,
    ] = await Promise.all([
      fetchPlayerHistory(homeTeamId),
      fetchPlayerHistory(awayTeamId),
      isBackToBackTonight(homeTeamId, matchStartTime),
      isBackToBackTonight(awayTeamId, matchStartTime),
      fetchTeamPointsAllowed(homeTeamId, league),
      fetchTeamPointsAllowed(awayTeamId, league),
    ]);

    if (homeRows.length === 0 && awayRows.length === 0) {
      return emptyResult(homeTeamId, awayTeamId, homeTeamName, awayTeamName);
    }

    const groupByPlayer = (rows: RawPlayerGameRow[]): Map<string, RawPlayerGameRow[]> => {
      const map = new Map<string, RawPlayerGameRow[]>();
      for (const row of rows) {
        if (!map.has(row.playerName)) map.set(row.playerName, []);
        map.get(row.playerName)!.push(row);
      }
      return map;
    };

    const homePlayers = groupByPlayer(homeRows);
    const awayPlayers = groupByPlayer(awayRows);

    /**
     * Select top players:
     * 1. Prefer players with computed importance >= 6 (from box scores via buildImportanceMap)
     * 2. Fall back to avg primary-stat >= threshold if no importance record
     * 3. Take top 5 by importance rating (or avg primary stat)
     *
     * Primary-stat thresholds (per-league, calibrated in LEAGUE_PATTERN_CONFIG):
     *   NBA  points    → seed ≥ 5/g,    qualified ≥ 10/g
     *   Soccer goals   → seed ≥ 0.05/g, qualified ≥ 0.15/g
     *   AFL  disposals → seed ≥ 8/g,    qualified ≥ 15/g
     *   NHL  hockeyPts → seed ≥ 0.10/g, qualified ≥ 0.35/g
     *   NFL  points    → seed ≥ 3/g,    qualified ≥ 6/g
     *   MLB  goals     → seed ≥ 0.10/g, qualified ≥ 0.30/g
     *   NRL  points    → seed ≥ 3/g,    qualified ≥ 6/g
     */
    const patternCfg = LEAGUE_PATTERN_CONFIG[league] ?? LEAGUE_PATTERN_CONFIG['NBA']!;

    const getTopPlayers = (
      players: Map<string, RawPlayerGameRow[]>,
      importanceMap: Map<string, number>,
      topN = 5
    ): string[] => {
      const withImportance = Array.from(players.entries())
        .filter(([name]) => {
          if (!outPlayerNames) return true;
          const lower = name.toLowerCase().trim();
          for (const out of outPlayerNames) {
            if (lower.includes(out.toLowerCase().trim()) || out.toLowerCase().trim().includes(lower)) return false;
          }
          return true;
        })
        .filter(([, rows]) => avg(rows.map(r => getStat(r, primaryStat))) >= patternCfg.seedThreshold)
        .map(([name, rows]) => {
          const importance = importanceMap.get(name.toLowerCase().trim()) ?? null;
          const avgPrimaryStat = avg(rows.map(r => getStat(r, primaryStat)));
          return { name, importance, avgPrimaryStat };
        });

      const qualified = withImportance
        .filter(p => {
          if (p.importance !== null) return p.importance >= 6;
          return p.avgPrimaryStat >= patternCfg.qualifyThreshold;
        })
        .sort((a, b) => {
          const aScore = a.importance ?? (a.avgPrimaryStat / 2);
          const bScore = b.importance ?? (b.avgPrimaryStat / 2);
          return bScore - aScore;
        })
        .slice(0, topN)
        .map(p => p.name);

      // If nothing passes importance filter, fall back to top-N by avgPts
      if (qualified.length === 0) {
        return Array.from(players.entries())
          .filter(([name]) => {
            if (!outPlayerNames) return true;
            const lower = name.toLowerCase().trim();
            for (const out of outPlayerNames) {
              if (lower.includes(out.toLowerCase().trim()) || out.toLowerCase().trim().includes(lower)) return false;
            }
            return true;
          })
          .map(([name, rows]) => ({ name, avgPrimary: avg(rows.map(r => getStat(r, primaryStat))) }))
          .filter(p => p.avgPrimary >= patternCfg.qualifyThreshold)
          .sort((a, b) => b.avgPrimary - a.avgPrimary)
          .slice(0, topN)
          .map(p => p.name);
      }

      return qualified;
    };

    // Pre-fetch importance maps for both teams once (uses box score data from playerGameStats)
    const [homeImportanceMap, awayImportanceMap] = await Promise.all([
      buildImportanceMap(homeTeamId, league),
      buildImportanceMap(awayTeamId, league),
    ]);

    const homeTopPlayers = getTopPlayers(homePlayers, homeImportanceMap);
    const awayTopPlayers = getTopPlayers(awayPlayers, awayImportanceMap);

    /**
     * Analyze patterns for all top players on a team using league-appropriate stats.
     * opponentAllowed is the OPPONENT's defensive avg (used to scale primary-stat signals).
     */
    const analyzeTeamPatterns = async (
      topPlayers: string[],
      allPlayers: Map<string, RawPlayerGameRow[]>,
      isHome: boolean,
      isB2b: boolean,
      opponentAllowed: number
    ): Promise<PlayerPropPattern[]> => {
      const results: PlayerPropPattern[] = [];
      for (const playerName of topPlayers) {
        const rows = allPlayers.get(playerName);
        if (!rows || rows.length < patternCfg.minSeasonGames) continue;

        // Always analyse all league-appropriate stats for the primary player
        for (const stat of leagueStats) {
          const patterns = await analyzePlayer(
            playerName, rows, isHome, isB2b, stat, opponentAllowed,
            leagueAvg, defStatUnit, primaryStat, patternCfg
          );
          results.push(...patterns);
        }

        // NBA-only: add rebounds as a secondary signal when the player is a rebounder
        if (league === 'NBA' && !leagueStats.includes('rebounds') && rows.some(r => r.rebounds > 4)) {
          const rebPatterns = await analyzePlayer(
            playerName, rows, isHome, isB2b, 'rebounds', leagueAvg,
            leagueAvg, 'pts', primaryStat, patternCfg
          );
          results.push(...rebPatterns);
        }
      }
      return results;
    };

    // Home team faces the away team's defense; away team faces the home team's defense
    const [homePatternsList, awayPatternsList] = await Promise.all([
      analyzeTeamPatterns(homeTopPlayers, homePlayers, true, homeB2b, awayPtsAllowed),
      analyzeTeamPatterns(awayTopPlayers, awayPlayers, false, awayB2b, homePtsAllowed),
    ]);

    /**
     * Select top patterns per team:
     * Sort by a composite score: magnitude × recencyScore
     * This gives recent strong patterns priority over older moderate ones.
     */
    const selectTopPatterns = (patterns: PlayerPropPattern[], maxPerTeam = 3): PlayerPropPattern[] => {
      return patterns
        .filter(p => Math.abs(p.pctChange) >= patternCfg.significanceThresh && p.isActiveTonight)
        .sort((a, b) => {
          const scoreA = Math.abs(a.pctChange) * a.recencyScore;
          const scoreB = Math.abs(b.pctChange) * b.recencyScore;
          return scoreB - scoreA;
        })
        .slice(0, maxPerTeam);
    };

    const homeTop = selectTopPatterns(homePatternsList);
    const awayTop = selectTopPatterns(awayPatternsList);
    const allActive = [...homeTop, ...awayTop];

    const promptBlock = buildPromptBlock(homeTeamName, awayTeamName, homeTop, awayTop, homeB2b, awayB2b, homePtsAllowed, awayPtsAllowed);

    return {
      homePatterns: { teamId: homeTeamId, teamName: homeTeamName, isHome: true, patterns: homeTop },
      awayPatterns: { teamId: awayTeamId, teamName: awayTeamName, isHome: false, patterns: awayTop },
      activeSignals: allActive,
      promptBlock,
    };
  } catch (err) {
    console.error('[PROP-PATTERNS] Error:', err);
    return emptyResult(homeTeamId, awayTeamId, homeTeamName, awayTeamName);
  }
}

/**
 * De-duplicate signals to one per player (strongest by |pctChange|).
 * This is the exact set used by computePropEdgeAdjustment — call this
 * first if you want per-signal logging to match the actual nudges applied.
 */
export function dedupeSignals(signals: PlayerPropPattern[]): PlayerPropPattern[] {
  // Key by teamSide+playerName for true per-player-per-team deduplication.
  // This prevents same-name players on opposing teams from colliding, and also
  // prevents a single player with conflicting-direction patterns (e.g., hot + away_decline)
  // from contributing multiple nudges — only the strongest pattern survives.
  const bestPerPlayer = new Map<string, PlayerPropPattern>();
  for (const signal of signals) {
    const key = `${signal.teamSide}::${signal.playerName}`;
    const existing = bestPerPlayer.get(key);
    if (!existing || Math.abs(signal.pctChange) > Math.abs(existing.pctChange)) {
      bestPerPlayer.set(key, signal);
    }
  }
  return Array.from(bestPerPlayer.values());
}

/**
 * Apply per-signal tiered nudges to confidence (±5% total cap).
 *
 * IMPORTANT: Pass the output of dedupeSignals() — NOT raw activeSignals.
 * This ensures the set used for logging is identical to the set that drives
 * the confidence adjustment, preventing future drift.
 *
 * Tiered nudges (applied AFTER calibration):
 *   Strong signal  (|pctChange| >= 0.30): ±2.0%
 *   Medium signal  (|pctChange| >= 0.20): ±1.5%
 *   Weak signal    (|pctChange| >= 0.12): ±1.0%
 *
 * Aligned signals (direction matches pick) strengthen the edge;
 * opposing signals flatten it.
 */
export function computePropEdgeAdjustment(dedupedSignals: PlayerPropPattern[], pick: 'HOME' | 'AWAY'): number {
  const pickDirection: PlayerPropPattern['direction'] = pick === 'HOME' ? 'helps_home' : 'helps_away';

  let adjustment = 0;
  for (const signal of dedupedSignals) {
    const absChange = Math.abs(signal.pctChange);
    let nudge: number;
    if (absChange >= 0.30) {
      nudge = 2.0;
    } else if (absChange >= 0.20) {
      nudge = 1.5;
    } else {
      nudge = 1.0;
    }

    const isAligned = signal.direction === pickDirection;
    adjustment += isAligned ? nudge : -nudge;
  }

  return Math.max(-5, Math.min(5, adjustment));
}

function buildPromptBlock(
  homeTeamName: string,
  awayTeamName: string,
  homePatterns: PlayerPropPattern[],
  awayPatterns: PlayerPropPattern[],
  homeB2b: boolean,
  awayB2b: boolean,
  homePtsAllowed: number,
  awayPtsAllowed: number
): string {
  if (homePatterns.length === 0 && awayPatterns.length === 0) return '';

  const lines: string[] = [
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    'PLAYER PROP SIGNALS (Pattern Recognition — Box Score Data):',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
  ];

  if (homeB2b) lines.push(`* ${homeTeamName} on a BACK-TO-BACK tonight.`);
  if (awayB2b) lines.push(`* ${awayTeamName} on a BACK-TO-BACK tonight.`);

  const homeDef = homePtsAllowed.toFixed(0);
  const awayDef = awayPtsAllowed.toFixed(0);
  lines.push(`Defensive context: ${homeTeamName} allows ${homeDef} pts/g | ${awayTeamName} allows ${awayDef} pts/g (NBA avg: ${NBA_AVG_PTS_ALLOWED})`);

  if (homePatterns.length > 0) {
    lines.push(`\n${homeTeamName} (HOME) — Player Tendencies:`);
    for (const p of homePatterns) {
      const defNote = p.defContextNote ? ` [${p.defContextNote}]` : '';
      lines.push(`  • ${p.playerName}: ${p.patternLabel}. ${p.tonightNote}.${defNote}`);
    }
  }

  if (awayPatterns.length > 0) {
    lines.push(`\n${awayTeamName} (AWAY) — Player Tendencies:`);
    for (const p of awayPatterns) {
      const defNote = p.defContextNote ? ` [${p.defContextNote}]` : '';
      lines.push(`  • ${p.playerName}: ${p.patternLabel}. ${p.tonightNote}.${defNote}`);
    }
  }

  lines.push(
    '\nINSTRUCTION: Incorporate these player prop signals into your verdict and edge.',
    'Patterns that align with your pick STRENGTHEN the edge. Contradicting patterns INTRODUCE RISK.',
    'Adjust for defensive context — hot scoring streaks are worth less vs elite defenses.',
    'Reference specific players and their situational tendencies in your analysis.',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'
  );

  return lines.join('\n');
}

function emptyResult(
  homeTeamId: string,
  awayTeamId: string,
  homeTeamName: string,
  awayTeamName: string
): PropSignalsResult {
  return {
    homePatterns: { teamId: homeTeamId, teamName: homeTeamName, isHome: true, patterns: [] },
    awayPatterns: { teamId: awayTeamId, teamName: awayTeamName, isHome: false, patterns: [] },
    activeSignals: [],
    promptBlock: '',
  };
}

export { isBackToBackTonight };
