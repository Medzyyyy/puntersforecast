/**
 * NBA season-stats service
 * Live conference standings, per-team season averages with home/away splits,
 * and head-to-head records sourced from the public ESPN site API.
 *
 * Endpoints used:
 *   - https://site.api.espn.com/apis/v2/sports/basketball/nba/standings
 *     (one shot returns both conferences with W-L, PPG, OppPPG, GB,
 *      conference seed, streak, last-10, home/away records)
 *   - https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/{id}/schedule?season=YYYY
 *     (per-team season schedule, used for H2H aggregation)
 *
 * Caching mirrors nrl-stats.ts: 30-min TTL during the live season,
 * 24h for past seasons. Concurrent overlapping callers share a single
 * in-flight promise so a cold cache doesn't trigger N parallel scans.
 */

import { NBA_TEAM_ESPN_ID } from './espn-advanced-stats';

const CURRENT_SEASON_TTL_MS = 30 * 60 * 1000;
const PAST_SEASON_TTL_MS = 24 * 60 * 60 * 1000;

type CacheEntry = { value: unknown; expiry: number };
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();

function getCached<T>(key: string): { found: true; value: T | null } | { found: false } {
  const entry = cache.get(key);
  if (entry && Date.now() < entry.expiry) {
    return { found: true, value: entry.value as T | null };
  }
  return { found: false };
}

function setCached<T>(key: string, value: T | null, ttlMs: number): void {
  cache.set(key, { value: value as unknown, expiry: Date.now() + ttlMs });
}

async function runDeduped<T>(key: string, producer: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const p = (async () => {
    try { return await producer(); }
    finally { inflight.delete(key); }
  })();
  inflight.set(key, p);
  return p;
}

// ── Types ────────────────────────────────────────────────────────────────────

export interface NBAStanding {
  teamName: string;
  conference: 'East' | 'West';
  conferenceRank: number;
  wins: number;
  losses: number;
  winPct: number;
  gamesBehind: number;
  ppg: number;
  oppPpg: number;
  differential: number;
  streak: string;
  last10: string;
  homeRecord: string;
  awayRecord: string;
}

export interface NBATeamSeasonStats {
  teamName: string;
  conference: 'East' | 'West';
  conferenceRank: number;
  wins: number;
  losses: number;
  winPct: number;
  gamesBehind: number;
  ppg: number;
  oppPpg: number;
  differential: number;
  streak: string;
  last10: string;
  homeRecord: string;
  awayRecord: string;
}

export interface NBAH2HResult {
  team1: string;
  team2: string;
  team1Wins: number;
  team2Wins: number;
  totalMeetings: number;
  team1AvgScore: number | null;
  team2AvgScore: number | null;
  recentMeetings: Array<{
    date: string;
    homeTeam: string;
    awayTeam: string;
    homeScore: number;
    awayScore: number;
    season: number;
  }>;
}

// ── Standings ────────────────────────────────────────────────────────────────

export async function getNBAStandings(): Promise<NBAStanding[]> {
  const key = 'nba_standings';
  const hit = getCached<NBAStanding[]>(key);
  if (hit.found) return hit.value ?? [];
  return runDeduped(key, () => computeNBAStandings(key));
}

async function computeNBAStandings(key: string): Promise<NBAStanding[]> {
  const recheck = getCached<NBAStanding[]>(key);
  if (recheck.found) return recheck.value ?? [];
  try {
    const res = await fetch('https://site.api.espn.com/apis/v2/sports/basketball/nba/standings');
    if (!res.ok) {
      setCached(key, [], CURRENT_SEASON_TTL_MS);
      return [];
    }
    const data = await res.json() as any;
    const out: NBAStanding[] = [];
    for (const conf of data.children ?? []) {
      const confName: 'East' | 'West' = String(conf.name ?? '').includes('East') ? 'East' : 'West';
      const entries = conf.standings?.entries ?? [];
      for (const e of entries) {
        const stats = (e.stats ?? []) as Array<{ name: string; value?: number; displayValue?: string }>;
        const get = (n: string) => stats.find(s => s.name === n);
        out.push({
          teamName: e.team?.displayName ?? '',
          conference: confName,
          conferenceRank: Number(get('playoffSeed')?.value ?? 0),
          wins: Number(get('wins')?.value ?? 0),
          losses: Number(get('losses')?.value ?? 0),
          winPct: Number(get('winPercent')?.value ?? 0),
          gamesBehind: Number(get('gamesBehind')?.value ?? 0),
          ppg: Number(get('avgPointsFor')?.value ?? 0),
          oppPpg: Number(get('avgPointsAgainst')?.value ?? 0),
          differential: Number(get('differential')?.value ?? 0),
          streak: String(get('streak')?.displayValue ?? ''),
          last10: String(get('Last Ten Games')?.displayValue ?? ''),
          homeRecord: String(get('Home')?.displayValue ?? ''),
          awayRecord: String(get('Road')?.displayValue ?? ''),
        });
      }
    }
    setCached(key, out, CURRENT_SEASON_TTL_MS);
    return out;
  } catch (err) {
    console.error('[NBA STATS] getNBAStandings error:', err);
    setCached(key, [], CURRENT_SEASON_TTL_MS);
    return [];
  }
}

export function findNBAStanding(rows: NBAStanding[], teamName: string): NBAStanding | null {
  if (!teamName) return null;
  const lower = teamName.toLowerCase();
  const exact = rows.find(r => r.teamName.toLowerCase() === lower);
  if (exact) return exact;
  const last = teamName.split(/\s+/).pop()?.toLowerCase() ?? '';
  if (last.length >= 3) {
    const partial = rows.find(r => r.teamName.toLowerCase().includes(last));
    if (partial) return partial;
  }
  return null;
}

// ── Per-team season summary ──────────────────────────────────────────────────

export async function getNBATeamSeasonStats(teamName: string): Promise<NBATeamSeasonStats | null> {
  const standings = await getNBAStandings();
  const s = findNBAStanding(standings, teamName);
  if (!s) return null;
  return {
    teamName: s.teamName,
    conference: s.conference,
    conferenceRank: s.conferenceRank,
    wins: s.wins,
    losses: s.losses,
    winPct: parseFloat((s.winPct * 100).toFixed(1)),
    gamesBehind: s.gamesBehind,
    ppg: parseFloat(s.ppg.toFixed(1)),
    oppPpg: parseFloat(s.oppPpg.toFixed(1)),
    differential: parseFloat(s.differential.toFixed(1)),
    streak: s.streak,
    last10: s.last10,
    homeRecord: s.homeRecord,
    awayRecord: s.awayRecord,
  };
}

// ── Head-to-head ─────────────────────────────────────────────────────────────

interface ScheduleEvent {
  date: string;
  season: number;
  homeTeam: string;
  awayTeam: string;
  homeId: string;
  awayId: string;
  homeScore: number;
  awayScore: number;
  completed: boolean;
}

async function fetchTeamSchedule(espnId: string, season: number): Promise<ScheduleEvent[]> {
  const key = `nba_schedule_${espnId}_${season}`;
  const hit = getCached<ScheduleEvent[]>(key);
  if (hit.found) return hit.value ?? [];
  return runDeduped(key, async () => {
    const recheck = getCached<ScheduleEvent[]>(key);
    if (recheck.found) return recheck.value ?? [];
    const isCurrent = season === new Date().getFullYear() || season === new Date().getFullYear() + 1;
    const ttl = isCurrent ? CURRENT_SEASON_TTL_MS : PAST_SEASON_TTL_MS;
    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${espnId}/schedule?season=${season}`;
      const res = await fetch(url);
      if (!res.ok) {
        setCached(key, [], ttl);
        return [];
      }
      const data = await res.json() as any;
      const events: ScheduleEvent[] = [];
      for (const ev of data.events ?? []) {
        const c = ev.competitions?.[0];
        if (!c) continue;
        const home = c.competitors?.find((t: any) => t.homeAway === 'home');
        const away = c.competitors?.find((t: any) => t.homeAway === 'away');
        if (!home || !away) continue;
        events.push({
          date: c.date ?? ev.date ?? '',
          season,
          homeTeam: home.team?.displayName ?? '',
          awayTeam: away.team?.displayName ?? '',
          homeId: String(home.team?.id ?? ''),
          awayId: String(away.team?.id ?? ''),
          homeScore: Number(home.score?.value ?? home.score ?? 0),
          awayScore: Number(away.score?.value ?? away.score ?? 0),
          completed: Boolean(c.status?.type?.completed),
        });
      }
      setCached(key, events, ttl);
      return events;
    } catch (err) {
      console.error(`[NBA STATS] schedule fetch failed for ${espnId}/${season}:`, err);
      setCached(key, [], ttl);
      return [];
    }
  });
}

export async function getNBAH2H(
  team1Name: string,
  team2Name: string,
  seasons: number = 3,
  baseSeason?: number,
): Promise<NBAH2HResult> {
  const id1 = NBA_TEAM_ESPN_ID[team1Name];
  const id2 = NBA_TEAM_ESPN_ID[team2Name];
  const empty = emptyH2H(team1Name, team2Name);
  if (!id1 || !id2) return empty;

  const anchor = baseSeason ?? new Date().getFullYear();
  const key = `nba_h2h_${id1}__${id2}__${seasons}__${anchor}`;
  const hit = getCached<NBAH2HResult>(key);
  if (hit.found) return hit.value ?? empty;

  return runDeduped(key, async () => {
    const recheck = getCached<NBAH2HResult>(key);
    if (recheck.found) return recheck.value ?? empty;

    const seasonsToFetch: number[] = [];
    for (let i = 0; i < seasons; i++) seasonsToFetch.push(anchor - i);

    try {
      const allEvents: ScheduleEvent[] = [];
      for (const yr of seasonsToFetch) {
        const evs = await fetchTeamSchedule(id1, yr);
        allEvents.push(...evs);
      }
      let t1Wins = 0, t2Wins = 0;
      let t1Total = 0, t2Total = 0;
      const meetings: NBAH2HResult['recentMeetings'] = [];
      for (const e of allEvents) {
        if (!e.completed) continue;
        const t1IsHome = e.homeId === id1 && e.awayId === id2;
        const t1IsAway = e.awayId === id1 && e.homeId === id2;
        if (!t1IsHome && !t1IsAway) continue;
        const t1Score = t1IsHome ? e.homeScore : e.awayScore;
        const t2Score = t1IsHome ? e.awayScore : e.homeScore;
        t1Total += t1Score;
        t2Total += t2Score;
        if (t1Score > t2Score) t1Wins++;
        else if (t1Score < t2Score) t2Wins++;
        meetings.push({
          date: e.date,
          homeTeam: e.homeTeam,
          awayTeam: e.awayTeam,
          homeScore: e.homeScore,
          awayScore: e.awayScore,
          season: e.season,
        });
      }
      meetings.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      const total = t1Wins + t2Wins;
      const result: NBAH2HResult = {
        team1: team1Name,
        team2: team2Name,
        team1Wins: t1Wins,
        team2Wins: t2Wins,
        totalMeetings: total,
        team1AvgScore: total > 0 ? parseFloat((t1Total / total).toFixed(1)) : null,
        team2AvgScore: total > 0 ? parseFloat((t2Total / total).toFixed(1)) : null,
        recentMeetings: meetings.slice(0, 5),
      };
      setCached(key, result, CURRENT_SEASON_TTL_MS);
      return result;
    } catch (err) {
      console.error(`[NBA STATS] getNBAH2H error for ${team1Name} vs ${team2Name}:`, err);
      setCached(key, empty, CURRENT_SEASON_TTL_MS);
      return empty;
    }
  });
}

function emptyH2H(t1: string, t2: string): NBAH2HResult {
  return {
    team1: t1,
    team2: t2,
    team1Wins: 0,
    team2Wins: 0,
    totalMeetings: 0,
    team1AvgScore: null,
    team2AvgScore: null,
    recentMeetings: [],
  };
}
