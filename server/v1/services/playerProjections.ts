/**
 * Player projection + signal data exposure for the public /v1 API
 * (Task #181).
 *
 * Both /v1/:sport/projections and /v1/:sport/player-signals re-use the
 * pattern engine output (`getPlayerPropSignals`) — the projections endpoint
 * surfaces the raw per-player projected stat value WITHOUT going through the
 * selection step (which would pick one tip per match), while player-signals
 * flattens the full signal array per player so customers can build their own
 * composite scoring.
 *
 * We cache per match for ~3 minutes to avoid spamming the engine when bots
 * poll. Cache scope is the match id; lifetime is short because pattern
 * outputs change as new player_game_stats roll in throughout the day.
 */
import { db } from '../../db';
import { matches, teams } from '@shared/schema';
import { and, eq, inArray, gte, lte, asc } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { getPlayerPropSignals, PropSignalsResult, PlayerPropPattern } from '../../services/ml/player-prop-patterns';
import { normalizePlayerName } from '@shared/prop-thresholds';
import { SportConfig } from '../config/sports';

const CACHE_TTL_MS = 3 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

interface CachedResult {
  data: PropSignalsResult;
  cachedAt: number;
}

// Insertion-ordered Map: bounded LRU-ish cache. We prune expired entries on
// each set, and if the map ever exceeds CACHE_MAX_ENTRIES we drop the oldest
// inserted keys. This prevents unbounded growth across long server runtimes
// (matches roll over daily; without eviction completed match ids would
// accumulate forever).
const cache = new Map<string, CachedResult>();

function evictIfNeeded(): void {
  if (cache.size <= CACHE_MAX_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of cache) {
    if (now - v.cachedAt >= CACHE_TTL_MS) cache.delete(k);
    if (cache.size <= CACHE_MAX_ENTRIES) return;
  }
  // If still over after expiring stale entries, drop oldest insertion order.
  const overflow = cache.size - CACHE_MAX_ENTRIES;
  let i = 0;
  for (const k of cache.keys()) {
    if (i++ >= overflow) break;
    cache.delete(k);
  }
}

export interface ProjectionRow {
  match_id: string;
  game: string;
  home_team: string;
  away_team: string;
  commence_time: string;
  player_name: string;          // canonical (raw) player name
  player_name_normalized: string; // lowercased/punctuation-stripped key (matches /v1 player-stats join key)
  team: 'home' | 'away';
  team_name: string;
  market: string;               // e.g., 'points', 'goals', 'disposals'
  projected_value: number;      // contextAvg used by the selection engine
  season_avg: number;
  recent_avg: number;           // alias for projected_value to avoid breaking callers
  sample_size: number;
  signal_summary: string;       // patternLabel (rationale text)
}

export interface PlayerSignalRow {
  match_id: string;
  game: string;
  commence_time: string;
  player_name: string;
  player_name_normalized: string;
  team: 'home' | 'away';
  team_name: string;
  signals: Array<{
    type: string;               // 'hot' | 'cold' | 'btb_decline' | 'btb_boost' | 'home_boost' | ...
    market: string;
    strength: number;           // |pctChange| × recencyScore, 0..~1+
    direction: 'helps_home' | 'helps_away';
    sample_size: number;
    season_avg: number;
    context_avg: number;
    pct_change: number;
    evidence_summary: string;   // patternLabel + tonightNote (+ optional defContextNote)
  }>;
}

/**
 * Upcoming + recently-started games for the sport. We only run pattern
 * analysis on matches in the next ~36h (and any LIVE ones) so the cost is
 * bounded.
 */
async function fetchUpcomingMatches(sport: SportConfig) {
  const now = new Date();
  const horizon = new Date(Date.now() + 36 * 60 * 60 * 1000);
  const homeT = alias(teams, 'ht');
  const awayT = alias(teams, 'at');

  return db
    .select({
      matchId: matches.id,
      league: matches.league,
      startTime: matches.startTime,
      status: matches.status,
      homeTeamId: matches.homeTeamId,
      awayTeamId: matches.awayTeamId,
      homeTeam: homeT.name,
      awayTeam: awayT.name,
    })
    .from(matches)
    .innerJoin(homeT, eq(matches.homeTeamId, homeT.id))
    .innerJoin(awayT, eq(matches.awayTeamId, awayT.id))
    .where(
      and(
        eq(matches.league, sport.id),
        inArray(matches.status, ['SCHEDULED', 'LIVE']),
        gte(matches.startTime, new Date(now.getTime() - 2 * 60 * 60 * 1000)),
        lte(matches.startTime, horizon),
      ),
    )
    .orderBy(asc(matches.startTime));
}

async function getCachedSignals(
  matchId: string,
  homeTeamId: string,
  awayTeamId: string,
  homeTeamName: string,
  awayTeamName: string,
  startTime: Date,
  league: string,
): Promise<PropSignalsResult | null> {
  const cached = cache.get(matchId);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    // True LRU: refresh recency by re-inserting so this key moves to the
    // back of the Map's insertion order.
    cache.delete(matchId);
    cache.set(matchId, cached);
    return cached.data;
  }
  try {
    const result = await getPlayerPropSignals(
      homeTeamId,
      awayTeamId,
      homeTeamName,
      awayTeamName,
      startTime,
      undefined,
      league,
    );
    cache.set(matchId, { data: result, cachedAt: Date.now() });
    evictIfNeeded();
    return result;
  } catch (err) {
    // Don't poison the cache on transient errors — let the next request retry.
    console.error(`[v1/player-projections] pattern engine failed for match ${matchId}:`, err);
    return null;
  }
}

function dedupeByPlayerStat(patterns: PlayerPropPattern[]): PlayerPropPattern[] {
  // Engine emits multiple signals per player+stat (hot, b2b, home/away). For
  // projections we only need one row per player+market — pick the one with
  // the largest |pctChange| × recencyScore (same metric the selection engine
  // uses to rank candidates).
  const map = new Map<string, PlayerPropPattern>();
  for (const p of patterns) {
    const key = `${normalizePlayerName(p.playerName)}::${p.statType}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, p);
      continue;
    }
    const score = (s: PlayerPropPattern) => Math.abs(s.pctChange) * s.recencyScore;
    if (score(p) > score(existing)) map.set(key, p);
  }
  return Array.from(map.values());
}

function buildEvidenceSummary(p: PlayerPropPattern): string {
  const parts = [p.patternLabel, p.tonightNote];
  if (p.defContextNote) parts.push(p.defContextNote);
  return parts.join(' · ');
}

export async function getProjections(sport: SportConfig): Promise<ProjectionRow[]> {
  const upcoming = await fetchUpcomingMatches(sport);
  if (upcoming.length === 0) return [];

  const out: ProjectionRow[] = [];
  for (const m of upcoming) {
    const startTime = m.startTime instanceof Date ? m.startTime : new Date(m.startTime as unknown as string);
    const signals = await getCachedSignals(
      m.matchId,
      m.homeTeamId,
      m.awayTeamId,
      m.homeTeam,
      m.awayTeam,
      startTime,
      m.league,
    );
    if (!signals) continue;

    const deduped = dedupeByPlayerStat(signals.activeSignals);
    for (const p of deduped) {
      const isHome = p.teamSide === 'home';
      out.push({
        match_id: m.matchId,
        game: `${m.homeTeam} vs ${m.awayTeam}`,
        home_team: m.homeTeam,
        away_team: m.awayTeam,
        commence_time: startTime.toISOString(),
        player_name: p.playerName,
        player_name_normalized: normalizePlayerName(p.playerName),
        team: isHome ? 'home' : 'away',
        team_name: isHome ? m.homeTeam : m.awayTeam,
        market: p.statType,
        projected_value: Math.round(p.contextAvg * 100) / 100,
        recent_avg: Math.round(p.contextAvg * 100) / 100,
        season_avg: Math.round(p.seasonAvg * 100) / 100,
        sample_size: p.sampleSize,
        signal_summary: buildEvidenceSummary(p),
      });
    }
  }
  return out;
}

export async function getPlayerSignals(sport: SportConfig): Promise<PlayerSignalRow[]> {
  const upcoming = await fetchUpcomingMatches(sport);
  if (upcoming.length === 0) return [];

  const out: PlayerSignalRow[] = [];
  for (const m of upcoming) {
    const startTime = m.startTime instanceof Date ? m.startTime : new Date(m.startTime as unknown as string);
    const signals = await getCachedSignals(
      m.matchId,
      m.homeTeamId,
      m.awayTeamId,
      m.homeTeam,
      m.awayTeam,
      startTime,
      m.league,
    );
    if (!signals) continue;

    // Group all signals by player (a player can have hot + b2b + home, all valid).
    const byPlayer = new Map<string, PlayerPropPattern[]>();
    for (const p of signals.activeSignals) {
      const key = `${normalizePlayerName(p.playerName)}::${p.teamSide}`;
      const arr = byPlayer.get(key) ?? [];
      arr.push(p);
      byPlayer.set(key, arr);
    }

    for (const [, patterns] of byPlayer) {
      const first = patterns[0];
      const isHome = first.teamSide === 'home';
      out.push({
        match_id: m.matchId,
        game: `${m.homeTeam} vs ${m.awayTeam}`,
        commence_time: startTime.toISOString(),
        player_name: first.playerName,
        player_name_normalized: normalizePlayerName(first.playerName),
        team: isHome ? 'home' : 'away',
        team_name: isHome ? m.homeTeam : m.awayTeam,
        signals: patterns.map(p => ({
          type: p.patternType,
          market: p.statType,
          strength: Math.round(Math.abs(p.pctChange) * p.recencyScore * 1000) / 1000,
          direction: p.direction,
          sample_size: p.sampleSize,
          season_avg: Math.round(p.seasonAvg * 100) / 100,
          context_avg: Math.round(p.contextAvg * 100) / 100,
          pct_change: Math.round(p.pctChange * 1000) / 1000,
          evidence_summary: buildEvidenceSummary(p),
        })),
      });
    }
  }
  return out;
}
