/**
 * Player Prop Pattern Recognition Service
 *
 * Detects per-player situational tendencies from historical box score data:
 *   - Hot / cold streaks (last-5 vs last-10 average)
 *   - Back-to-back performance drop or boost
 *   - Home / away splits
 *
 * Results are used in two places:
 *   1. The NBA LLM prediction prompt (Task #42)
 *   2. Team profile "Player Patterns" section (Task #41, future)
 */

import { db } from "../../db";
import { playerGameStats, matches } from "../../../shared/schema";
import { eq, and, desc, inArray, or } from "drizzle-orm";

export type PatternType = 'hot' | 'cold' | 'btb_decline' | 'btb_boost' | 'home_boost' | 'home_decline' | 'away_boost' | 'away_decline';
export type StatType = 'points' | 'rebounds' | 'assists' | 'threes';

export interface PlayerPropPattern {
  playerName: string;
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
  points: number;
  rebounds: number;
  assists: number;
  threePointersMade: number;
  startTime: Date;
  isHome: boolean;
  matchId: string;
}

const MIN_SEASON_GAMES = 5;
const MIN_CONTEXT_GAMES = 3;
const SIGNIFICANCE_THRESHOLD = 0.12;
const B2B_WINDOW_HOURS = 28;

async function fetchPlayerHistory(teamId: string, limit = 15): Promise<RawPlayerGameRow[]> {
  const rows = await db
    .select({
      playerName: playerGameStats.playerName,
      points: playerGameStats.points,
      rebounds: playerGameStats.rebounds,
      assists: playerGameStats.assists,
      threePointersMade: playerGameStats.threePointersMade,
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

  return rows.map(r => ({
    playerName: r.playerName,
    points: r.points ?? 0,
    rebounds: r.rebounds ?? 0,
    assists: r.assists ?? 0,
    threePointersMade: r.threePointersMade ?? 0,
    startTime: new Date(r.startTime),
    isHome: r.homeTeamId === teamId,
    matchId: r.matchId,
  }));
}

function getStat(row: RawPlayerGameRow, stat: StatType): number {
  switch (stat) {
    case 'points': return row.points;
    case 'rebounds': return row.rebounds;
    case 'assists': return row.assists;
    case 'threes': return row.threePointersMade;
  }
}

function avg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((s, v) => s + v, 0) / nums.length;
}

function pctChange(base: number, context: number): number {
  if (base === 0) return 0;
  return (context - base) / base;
}

async function isBackToBackTonight(teamId: string, matchStartTime: Date): Promise<boolean> {
  const cutoff = new Date(matchStartTime.getTime() - B2B_WINDOW_HOURS * 60 * 60 * 1000);

  const recent = await db
    .select({ startTime: matches.startTime })
    .from(matches)
    .where(
      and(
        or(eq(matches.homeTeamId, teamId), eq(matches.awayTeamId, teamId)),
        inArray(matches.status, ['FINAL', 'completed'])
      )
    )
    .orderBy(desc(matches.startTime))
    .limit(1);

  if (recent.length === 0) return false;
  const lastGame = new Date(recent[0].startTime);
  return lastGame >= cutoff && lastGame < matchStartTime;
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
    .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());

  const btbValues: number[] = [];
  const restedValues: number[] = [];

  for (let i = 0; i < matchEntries.length; i++) {
    const curr = matchEntries[i];
    const prev = matchEntries[i - 1];
    const isBtb = prev
      ? curr.startTime.getTime() - prev.startTime.getTime() <= B2B_WINDOW_HOURS * 60 * 60 * 1000
      : false;

    const row = playerRows.find(r => r.matchId === curr.matchId);
    if (!row) continue;
    const val = getStat(row, stat);
    if (isBtb) btbValues.push(val); else restedValues.push(val);
  }

  return {
    btbAvg: avg(btbValues),
    restedAvg: avg(restedValues),
    btbGames: btbValues.length,
    restedGames: restedValues.length,
  };
}

async function analyzePlayer(
  playerName: string,
  allRows: RawPlayerGameRow[],
  isHomeTeam: boolean,
  isToightBackToBack: boolean,
  stat: StatType
): Promise<PlayerPropPattern[]> {
  const sorted = [...allRows].sort((a, b) => b.startTime.getTime() - a.startTime.getTime());
  if (sorted.length < MIN_SEASON_GAMES) return [];

  const statVals = sorted.map(r => getStat(r, stat));
  const seasonAvg = avg(statVals);
  if (seasonAvg < 2) return [];

  const patterns: PlayerPropPattern[] = [];
  const direction: PlayerPropPattern['direction'] = isHomeTeam ? 'helps_home' : 'helps_away';

  const statLabel: Record<StatType, string> = {
    points: 'pts', rebounds: 'reb', assists: 'ast', threes: '3PM',
  };

  const last5 = statVals.slice(0, Math.min(5, statVals.length));
  const last5Avg = avg(last5);
  const trendPct = pctChange(seasonAvg, last5Avg);

  if (Math.abs(trendPct) >= SIGNIFICANCE_THRESHOLD && last5.length >= 3) {
    const isHot = trendPct > 0;
    const patternType: PatternType = isHot ? 'hot' : 'cold';
    const label = isHot
      ? `running hot — ${last5Avg.toFixed(1)} ${statLabel[stat]} last 5 vs ${seasonAvg.toFixed(1)} season avg (+${(trendPct * 100).toFixed(0)}%)`
      : `cold — ${last5Avg.toFixed(1)} ${statLabel[stat]} last 5 vs ${seasonAvg.toFixed(1)} season avg (${(trendPct * 100).toFixed(0)}%)`;

    patterns.push({
      playerName,
      statType: stat,
      patternType,
      seasonAvg,
      contextAvg: last5Avg,
      pctChange: trendPct,
      sampleSize: last5.length,
      isActiveTonight: true,
      patternLabel: label,
      tonightNote: `TONIGHT: streak active`,
      direction: isHot ? direction : (direction === 'helps_home' ? 'helps_away' : 'helps_home'),
    });
  }

  const btb = detectBackToBackSplit(sorted, stat);
  if (
    isToightBackToBack &&
    btb.btbGames >= MIN_CONTEXT_GAMES &&
    btb.restedGames >= MIN_CONTEXT_GAMES
  ) {
    const btbPct = pctChange(btb.restedAvg, btb.btbAvg);
    if (Math.abs(btbPct) >= SIGNIFICANCE_THRESHOLD) {
      const isBtbDecline = btbPct < 0;
      const patternType: PatternType = isBtbDecline ? 'btb_decline' : 'btb_boost';
      const label = isBtbDecline
        ? `drops ${(-btbPct * 100).toFixed(0)}% on back-to-backs (${btb.btbAvg.toFixed(1)} vs ${btb.restedAvg.toFixed(1)} ${statLabel[stat]} rested, ${btb.btbGames} B2B games)`
        : `holds up on back-to-backs (${btb.btbAvg.toFixed(1)} vs ${btb.restedAvg.toFixed(1)} ${statLabel[stat]} rested, ${btb.btbGames} B2B games)`;

      patterns.push({
        playerName,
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
      });
    }
  }

  const homeRows = sorted.filter(r => r.isHome);
  const awayRows = sorted.filter(r => !r.isHome);
  if (homeRows.length >= MIN_CONTEXT_GAMES && awayRows.length >= MIN_CONTEXT_GAMES) {
    const homeAvg = avg(homeRows.map(r => getStat(r, stat)));
    const awayAvgVal = avg(awayRows.map(r => getStat(r, stat)));
    const splitPct = pctChange(awayAvgVal, homeAvg);

    const isPlayingHome = isHomeTeam;
    const contextAvg = isPlayingHome ? homeAvg : awayAvgVal;
    const contextPct = pctChange(seasonAvg, contextAvg);

    if (Math.abs(splitPct) >= 0.18) {
      const isHomeBoost = homeAvg > awayAvgVal;
      const patternType: PatternType = isHomeBoost ? 'home_boost' : 'home_decline';
      const activeContext = isPlayingHome ? (isHomeBoost ? 'home_boost' : 'home_decline') : (isHomeBoost ? 'away_decline' : 'away_boost');

      const label = isPlayingHome
        ? (isHomeBoost
          ? `home player: averages ${homeAvg.toFixed(1)} ${statLabel[stat]} at home vs ${awayAvgVal.toFixed(1)} away (+${(splitPct * 100).toFixed(0)}%)`
          : `struggles at home: ${homeAvg.toFixed(1)} vs ${awayAvgVal.toFixed(1)} ${statLabel[stat]} away (${(splitPct * 100).toFixed(0)}%)`)
        : (isHomeBoost
          ? `road drop: ${awayAvgVal.toFixed(1)} vs ${homeAvg.toFixed(1)} ${statLabel[stat]} at home (${(splitPct * 100).toFixed(0)}%)`
          : `better on the road: ${awayAvgVal.toFixed(1)} vs ${homeAvg.toFixed(1)} ${statLabel[stat]} at home`);

      const isActivePositive = (isPlayingHome && isHomeBoost) || (!isPlayingHome && !isHomeBoost);

      patterns.push({
        playerName,
        statType: stat,
        patternType,
        seasonAvg,
        contextAvg,
        pctChange: contextPct,
        sampleSize: isPlayingHome ? homeRows.length : awayRows.length,
        isActiveTonight: true,
        patternLabel: label,
        tonightNote: `TONIGHT: ${isPlayingHome ? 'home game' : 'road game'}`,
        direction: isActivePositive ? direction : (direction === 'helps_home' ? 'helps_away' : 'helps_home'),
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
  matchStartTime: Date
): Promise<PropSignalsResult> {
  try {
    const [
      homeRows,
      awayRows,
      homeB2b,
      awayB2b,
    ] = await Promise.all([
      fetchPlayerHistory(homeTeamId),
      fetchPlayerHistory(awayTeamId),
      isBackToBackTonight(homeTeamId, matchStartTime),
      isBackToBackTonight(awayTeamId, matchStartTime),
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

    const getTopPlayers = (players: Map<string, RawPlayerGameRow[]>, topN = 5): string[] => {
      return Array.from(players.entries())
        .map(([name, rows]) => ({ name, avgPts: avg(rows.map(r => r.points)) }))
        .filter(p => p.avgPts >= 5)
        .sort((a, b) => b.avgPts - a.avgPts)
        .slice(0, topN)
        .map(p => p.name);
    };

    const homeTopPlayers = getTopPlayers(homePlayers);
    const awayTopPlayers = getTopPlayers(awayPlayers);

    const analyzeTeamPatterns = async (
      topPlayers: string[],
      allPlayers: Map<string, RawPlayerGameRow[]>,
      isHome: boolean,
      isB2b: boolean
    ): Promise<PlayerPropPattern[]> => {
      const results: PlayerPropPattern[] = [];
      for (const playerName of topPlayers) {
        const rows = allPlayers.get(playerName);
        if (!rows || rows.length < MIN_SEASON_GAMES) continue;
        const patterns = await analyzePlayer(playerName, rows, isHome, isB2b, 'points');
        results.push(...patterns);
        if (rows.some(r => r.rebounds > 4)) {
          const rebPatterns = await analyzePlayer(playerName, rows, isHome, isB2b, 'rebounds');
          results.push(...rebPatterns);
        }
      }
      return results;
    };

    const [homePatternsList, awayPatternsList] = await Promise.all([
      analyzeTeamPatterns(homeTopPlayers, homePlayers, true, homeB2b),
      analyzeTeamPatterns(awayTopPlayers, awayPlayers, false, awayB2b),
    ]);

    const selectTopPatterns = (patterns: PlayerPropPattern[], maxPerTeam = 3): PlayerPropPattern[] => {
      return patterns
        .filter(p => Math.abs(p.pctChange) >= SIGNIFICANCE_THRESHOLD && p.isActiveTonight)
        .sort((a, b) => Math.abs(b.pctChange) - Math.abs(a.pctChange))
        .slice(0, maxPerTeam);
    };

    const homeTop = selectTopPatterns(homePatternsList);
    const awayTop = selectTopPatterns(awayPatternsList);
    const allActive = [...homeTop, ...awayTop];

    const promptBlock = buildPromptBlock(homeTeamName, awayTeamName, homeTop, awayTop, homeB2b, awayB2b);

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

export function computePropEdgeAdjustment(signals: PlayerPropPattern[], pick: 'HOME' | 'AWAY'): number {
  let adjustment = 0;
  const pickDirection: PlayerPropPattern['direction'] = pick === 'HOME' ? 'helps_home' : 'helps_away';

  for (const signal of signals) {
    const isAligned = signal.direction === pickDirection;
    const magnitude = Math.min(Math.abs(signal.pctChange) * 0.1, 2.0);
    adjustment += isAligned ? magnitude : -magnitude;
  }

  return Math.max(-5, Math.min(5, adjustment));
}

function buildPromptBlock(
  homeTeamName: string,
  awayTeamName: string,
  homePatterns: PlayerPropPattern[],
  awayPatterns: PlayerPropPattern[],
  homeB2b: boolean,
  awayB2b: boolean
): string {
  if (homePatterns.length === 0 && awayPatterns.length === 0) return '';

  const lines: string[] = [
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    '📈 PLAYER PROP SIGNALS (Pattern Recognition — Box Score Data):',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
  ];

  if (homeB2b) lines.push(`⚡ ${homeTeamName} on a BACK-TO-BACK tonight.`);
  if (awayB2b) lines.push(`⚡ ${awayTeamName} on a BACK-TO-BACK tonight.`);

  if (homePatterns.length > 0) {
    lines.push(`\n${homeTeamName} (HOME) — Player Tendencies:`);
    for (const p of homePatterns) {
      lines.push(`  • ${p.playerName}: ${p.patternLabel}. ${p.tonightNote}.`);
    }
  }

  if (awayPatterns.length > 0) {
    lines.push(`\n${awayTeamName} (AWAY) — Player Tendencies:`);
    for (const p of awayPatterns) {
      lines.push(`  • ${p.playerName}: ${p.patternLabel}. ${p.tonightNote}.`);
    }
  }

  lines.push(
    '\n⚠️ INSTRUCTION: Incorporate these player prop signals into your verdict and Edge.',
    'Patterns that align with your pick STRENGTHEN the edge. Contradicting patterns INTRODUCE RISK.',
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
