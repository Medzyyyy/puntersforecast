/**
 * NRL season-stats service
 * Derives ladder standings, per-team season averages, and head-to-head
 * records by aggregating completed fixtures from the official NRL.com
 * draw endpoint (already wrapped by `fetchNRLRound` in `nrl-api.ts`).
 *
 * No separate ladder/standings endpoint is consumed — every figure here
 * is derived from completed fixture scores so the source of truth is the
 * same as the data the prediction engine already trusts for live scores
 * and player stats. This keeps the surface area small and avoids a second
 * NRL endpoint that might rate-limit independently.
 *
 * Caching:
 *   season-fixtures   30 min (current season) / 24 h (past seasons)
 *   ladder            30 min (re-derived from cached fixtures)
 *   season averages   30 min (re-derived from cached fixtures)
 *   h2h               30 min (re-derived from cached fixtures)
 *
 * The cache key for fixtures is per-season; downstream derivations are
 * cached separately so identical requests don't re-aggregate.
 */

import { fetchNRLRound, fetchNRLCurrentRound, resolveNRLTeamName } from './nrl-api';
import type { NRLFixture } from './nrl-api';

const CURRENT_SEASON_TTL_MS = 30 * 60 * 1000;
const PAST_SEASON_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_REGULAR_ROUND = 30; // 27 regular rounds + finals → scan to 30
const REGULAR_SEASON_ROUNDS = 27; // rounds 28-30 are finals (qualifying / preliminary / grand)

/**
 * Extracts the round number from a fixture's matchCentreUrl
 * (e.g. "/draw/nrl-premiership/2026/round-7/...") so we can distinguish
 * regular-season games from finals when aggregating ladder/season averages.
 * Returns null when the URL doesn't conform to the expected shape.
 */
function fixtureRound(f: NRLFixture): number | null {
  const m = f.matchCentreUrl?.match(/\/round-(\d+)\//);
  return m ? parseInt(m[1], 10) : null;
}

function isRegularSeason(f: NRLFixture): boolean {
  const r = fixtureRound(f);
  // If the round can't be determined, default to including the fixture so we
  // don't silently drop legitimate regular-season games due to URL drift.
  return r === null || r <= REGULAR_SEASON_ROUNDS;
}

type CacheEntry = { value: unknown; expiry: number };
const cache = new Map<string, CacheEntry>();

// In-flight promise registry. Prevents overlapping concurrent fetches for the
// same key (e.g. standings + two team season-stats + H2H all kicking off
// season-fixture scans simultaneously on a cold cache). Subsequent callers
// hitting the same key while a fetch is in progress await the same promise
// instead of spinning up their own scan.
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

/**
 * Wrap an async producer so concurrent callers for the same key share one
 * pending promise. The producer is responsible for writing the result into
 * the long-lived cache via `setCached`; the inflight slot is cleared as soon
 * as the producer settles so the next miss re-runs cleanly.
 */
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

export interface NRLStanding {
  teamName: string;          // canonical full name (e.g. "Brisbane Broncos")
  rank: number;              // 1-based ladder position
  played: number;
  wins: number;
  losses: number;
  draws: number;
  points: number;            // competition points (W*2 + D*1)
  pointsFor: number;
  pointsAgainst: number;
  pointsDiff: number;
  forPerGame: number;
  againstPerGame: number;
  /** Points percentage = pointsFor / (pointsFor + pointsAgainst) * 100 */
  percentage: number;
}

export interface NRLTeamSeasonStats {
  teamName: string;
  year: number;
  gamesPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  avgPointsFor: number;
  avgPointsAgainst: number;
  pointsDiffPerGame: number;
  winPct: number;
  homeWinPct: number;
  awayWinPct: number;
  homeGames: number;
  awayGames: number;
  ladderPosition: number | null;
  ladderPoints: number | null;
}

export interface NRLH2HResult {
  team1: string;
  team2: string;
  team1Wins: number;
  team2Wins: number;
  draws: number;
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

// ── Internal: fetch every completed fixture across a season ──────────────────

/**
 * Returns all completed (FullTime/Post) NRL fixtures for the given season.
 * Scans rounds 1..30 once and caches the aggregated list.
 *
 * The official NRL.com draw endpoint is paged per round; aggregation here is
 * the cheapest way to derive ladder + per-team averages without standing up a
 * second data source. A small inter-round delay keeps us a polite scraper.
 */
async function getNRLSeasonFixtures(season: number): Promise<NRLFixture[]> {
  const key = `nrl_season_fixtures_${season}`;
  const hit = getCached<NRLFixture[]>(key);
  if (hit.found) return hit.value ?? [];

  return runDeduped(key, async () => {
    // Re-check the cache once we own the inflight slot — another caller may
    // have populated it while we were queued.
    const recheck = getCached<NRLFixture[]>(key);
    if (recheck.found) return recheck.value ?? [];

    const isCurrent = season === new Date().getFullYear();
    const ttl = isCurrent ? CURRENT_SEASON_TTL_MS : PAST_SEASON_TTL_MS;

    // For past seasons, scan every round (the season is over).
    // For the current season, stop a couple of rounds past the current round
    // to avoid pointless 404-ish requests.
    let upperRound = MAX_REGULAR_ROUND;
    if (isCurrent) {
      try {
        const cr = await fetchNRLCurrentRound(season);
        if (cr) upperRound = Math.min(MAX_REGULAR_ROUND, cr + 1);
      } catch {
        // fall back to MAX_REGULAR_ROUND
      }
    }

    const all: NRLFixture[] = [];
    const seen = new Set<string>();

    for (let round = 1; round <= upperRound; round++) {
      let fixtures: NRLFixture[] = [];
      try {
        fixtures = await fetchNRLRound(season, round);
      } catch (e) {
        console.warn(`[NRL STATS] Round ${round}/${season} fetch failed:`, e);
        continue;
      }
      for (const f of fixtures) {
        // Dedupe defensively in case adjacent rounds re-list a fixture
        const key2 = `${f.clock?.kickOffTimeLong ?? ''}|${f.homeTeam?.nickName ?? ''}|${f.awayTeam?.nickName ?? ''}`;
        if (seen.has(key2)) continue;
        seen.add(key2);
        all.push(f);
      }
      // Politeness delay between round fetches — same as nrl-api.ts uses.
      await new Promise(r => setTimeout(r, 150));
    }

    setCached(key, all, ttl);
    return all;
  });
}

function isCompleted(f: NRLFixture): boolean {
  // FullTime/Post = final; Upcoming/InProgress excluded
  const state = f.matchState as string;
  return state === 'FullTime' || state === 'Post';
}

// ── Standings (derived from completed fixtures) ──────────────────────────────

/**
 * Build the NRL ladder for the given season from completed fixtures.
 * Standings are sorted by competition points, then for/against percentage,
 * then point differential — the same tie-break order the official NRL ladder
 * uses for regular-season rankings.
 */
export async function getNRLStandings(season: number): Promise<NRLStanding[]> {
  const key = `nrl_standings_${season}`;
  const hit = getCached<NRLStanding[]>(key);
  if (hit.found) return hit.value ?? [];

  return runDeduped(key, () => computeNRLStandings(season, key));
}

async function computeNRLStandings(season: number, key: string): Promise<NRLStanding[]> {
  const recheck = getCached<NRLStanding[]>(key);
  if (recheck.found) return recheck.value ?? [];

  const isCurrent = season === new Date().getFullYear();
  const ttl = isCurrent ? CURRENT_SEASON_TTL_MS : PAST_SEASON_TTL_MS;

  try {
    // Ladder is a regular-season construct in the NRL — official standings
    // never include finals games. Excluding rounds 28-30 keeps our derived
    // ladder/percentage figures consistent with what nrl.com publishes.
    const fixtures = (await getNRLSeasonFixtures(season))
      .filter(isCompleted)
      .filter(isRegularSeason);
    if (fixtures.length === 0) {
      setCached(key, [], ttl);
      return [];
    }

    type Tally = {
      played: number; wins: number; losses: number; draws: number;
      pf: number; pa: number;
    };
    const byTeam = new Map<string, Tally>();
    const bump = (name: string): Tally => {
      let t = byTeam.get(name);
      if (!t) { t = { played: 0, wins: 0, losses: 0, draws: 0, pf: 0, pa: 0 }; byTeam.set(name, t); }
      return t;
    };

    for (const f of fixtures) {
      const home = resolveNRLTeamName(f.homeTeam.nickName);
      const away = resolveNRLTeamName(f.awayTeam.nickName);
      const hs = f.homeTeam.score ?? 0;
      const as = f.awayTeam.score ?? 0;

      const ht = bump(home);
      const at = bump(away);
      ht.played++; at.played++;
      ht.pf += hs; ht.pa += as;
      at.pf += as; at.pa += hs;

      if (hs > as) { ht.wins++; at.losses++; }
      else if (hs < as) { at.wins++; ht.losses++; }
      else { ht.draws++; at.draws++; }
    }

    const rows: NRLStanding[] = Array.from(byTeam.entries()).map(([teamName, t]) => {
      const points = t.wins * 2 + t.draws;
      const totalPoints = t.pf + t.pa;
      const percentage = totalPoints > 0 ? (t.pf / totalPoints) * 100 : 0;
      const forPerGame = t.played > 0 ? t.pf / t.played : 0;
      const againstPerGame = t.played > 0 ? t.pa / t.played : 0;
      return {
        teamName,
        rank: 0, // assigned after sort
        played: t.played,
        wins: t.wins,
        losses: t.losses,
        draws: t.draws,
        points,
        pointsFor: t.pf,
        pointsAgainst: t.pa,
        pointsDiff: t.pf - t.pa,
        forPerGame: parseFloat(forPerGame.toFixed(1)),
        againstPerGame: parseFloat(againstPerGame.toFixed(1)),
        percentage: parseFloat(percentage.toFixed(1)),
      };
    });

    rows.sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.percentage !== a.percentage) return b.percentage - a.percentage;
      return b.pointsDiff - a.pointsDiff;
    });
    rows.forEach((r, i) => { r.rank = i + 1; });

    setCached(key, rows, ttl);
    return rows;
  } catch (err) {
    console.error(`[NRL STATS] getNRLStandings error for ${season}:`, err);
    setCached(key, null, ttl);
    return [];
  }
}

/** Fuzzy team-name lookup over the derived ladder. */
export function findNRLStanding(rows: NRLStanding[], teamName: string): NRLStanding | null {
  if (!teamName) return null;
  const lower = teamName.toLowerCase();
  const exact = rows.find(r => r.teamName.toLowerCase() === lower);
  if (exact) return exact;
  // Try last-token (nickname) match
  const last = teamName.split(/\s+/).pop()?.toLowerCase() ?? '';
  if (last.length >= 3) {
    const partial = rows.find(r => r.teamName.toLowerCase().includes(last));
    if (partial) return partial;
  }
  // Try the canonical-name-from-nickname path
  const canonical = resolveNRLTeamName(teamName).toLowerCase();
  return rows.find(r => r.teamName.toLowerCase() === canonical) ?? null;
}

// ── Season averages ──────────────────────────────────────────────────────────

/**
 * Per-team season summary: PPG for/against, win%, home/away splits, ladder
 * position. Returns null when the team has no completed games (preseason or
 * very early Round 1) so the prompt block can fall through cleanly.
 */
export async function getNRLTeamSeasonStats(
  teamName: string,
  season: number,
): Promise<NRLTeamSeasonStats | null> {
  const key = `nrl_season_team_${teamName}_${season}`;
  const hit = getCached<NRLTeamSeasonStats>(key);
  if (hit.found) return hit.value;

  return runDeduped(key, () => computeNRLTeamSeasonStats(teamName, season, key));
}

async function computeNRLTeamSeasonStats(
  teamName: string,
  season: number,
  key: string,
): Promise<NRLTeamSeasonStats | null> {
  const recheck = getCached<NRLTeamSeasonStats>(key);
  if (recheck.found) return recheck.value;

  const isCurrent = season === new Date().getFullYear();
  const ttl = isCurrent ? CURRENT_SEASON_TTL_MS : PAST_SEASON_TTL_MS;

  try {
    // Season averages mirror the ladder source — regular-season only — so the
    // PPG/win% we cite matches what fans see on the published ladder.
    const fixtures = (await getNRLSeasonFixtures(season))
      .filter(isCompleted)
      .filter(isRegularSeason);
    const standings = await getNRLStandings(season);
    const standing = findNRLStanding(standings, teamName);

    const targetCanonical = resolveNRLTeamName(teamName).toLowerCase();
    const targetLast = teamName.split(/\s+/).pop()?.toLowerCase() ?? '';
    const matchesTeam = (apiNickname: string): boolean => {
      const nick = apiNickname.toLowerCase();
      if (nick === targetCanonical) return true;
      const canon = resolveNRLTeamName(apiNickname).toLowerCase();
      if (canon === targetCanonical) return true;
      if (targetLast.length >= 3 && (nick.includes(targetLast) || canon.includes(targetLast))) return true;
      return false;
    };

    let played = 0, wins = 0, losses = 0, draws = 0;
    let scored = 0, conceded = 0;
    let homeGames = 0, homeWins = 0;
    let awayGames = 0, awayWins = 0;

    for (const f of fixtures) {
      const isHome = matchesTeam(f.homeTeam.nickName);
      const isAway = matchesTeam(f.awayTeam.nickName);
      if (!isHome && !isAway) continue;

      const teamScore = isHome ? (f.homeTeam.score ?? 0) : (f.awayTeam.score ?? 0);
      const oppScore = isHome ? (f.awayTeam.score ?? 0) : (f.homeTeam.score ?? 0);

      played++;
      scored += teamScore;
      conceded += oppScore;

      const won = teamScore > oppScore;
      const drew = teamScore === oppScore;
      if (won) wins++;
      else if (drew) draws++;
      else losses++;

      if (isHome) {
        homeGames++;
        if (won) homeWins++;
      } else {
        awayGames++;
        if (won) awayWins++;
      }
    }

    if (played === 0) {
      setCached(key, null, ttl);
      return null;
    }

    const result: NRLTeamSeasonStats = {
      teamName: standing?.teamName ?? resolveNRLTeamName(teamName),
      year: season,
      gamesPlayed: played,
      wins,
      losses,
      draws,
      avgPointsFor: parseFloat((scored / played).toFixed(1)),
      avgPointsAgainst: parseFloat((conceded / played).toFixed(1)),
      pointsDiffPerGame: parseFloat(((scored - conceded) / played).toFixed(1)),
      winPct: parseFloat(((wins / played) * 100).toFixed(1)),
      homeWinPct: homeGames > 0 ? parseFloat(((homeWins / homeGames) * 100).toFixed(1)) : 0,
      awayWinPct: awayGames > 0 ? parseFloat(((awayWins / awayGames) * 100).toFixed(1)) : 0,
      homeGames,
      awayGames,
      ladderPosition: standing?.rank ?? null,
      ladderPoints: standing?.points ?? null,
    };

    setCached(key, result, ttl);
    return result;
  } catch (err) {
    console.error(`[NRL STATS] getNRLTeamSeasonStats error for ${teamName}/${season}:`, err);
    setCached(key, null, ttl);
    return null;
  }
}

// ── Head-to-head ─────────────────────────────────────────────────────────────

/**
 * Aggregate the head-to-head record between two NRL teams across the last
 * `seasons` completed seasons (default 3, matching the AFL H2H window).
 *
 * Returns counts plus the most recent 5 meetings so the prompt can cite
 * specific scoreboards rather than just W-L tallies.
 */
export async function getNRLH2H(
  team1Name: string,
  team2Name: string,
  seasons = 3,
  baseSeason?: number,
): Promise<NRLH2HResult> {
  // Default to the current calendar year, but allow callers (especially the
  // prediction dispatcher for historical/backfilled predictions) to anchor
  // the 3-season window to the match's actual season instead of "today".
  const anchor = baseSeason ?? new Date().getFullYear();
  const key = `nrl_h2h_${team1Name}__${team2Name}__${seasons}__${anchor}`;
  const hit = getCached<NRLH2HResult>(key);
  if (hit.found) return hit.value ?? emptyH2H(team1Name, team2Name);

  return runDeduped(key, () => computeNRLH2H(team1Name, team2Name, seasons, anchor, key));
}

async function computeNRLH2H(
  team1Name: string,
  team2Name: string,
  seasons: number,
  anchor: number,
  key: string,
): Promise<NRLH2HResult> {
  const recheck = getCached<NRLH2HResult>(key);
  if (recheck.found) return recheck.value ?? emptyH2H(team1Name, team2Name);

  const empty = emptyH2H(team1Name, team2Name);

  const seasonsToFetch: number[] = [];
  for (let i = 0; i < seasons; i++) seasonsToFetch.push(anchor - i);

  try {
    const fixturesPerSeason = await Promise.all(
      seasonsToFetch.map(async (year) => ({
        year,
        fixtures: (await getNRLSeasonFixtures(year)).filter(isCompleted),
      })),
    );

    const t1Canon = resolveNRLTeamName(team1Name).toLowerCase();
    const t2Canon = resolveNRLTeamName(team2Name).toLowerCase();
    const t1Last = team1Name.split(/\s+/).pop()?.toLowerCase() ?? '';
    const t2Last = team2Name.split(/\s+/).pop()?.toLowerCase() ?? '';
    const matches = (apiNickname: string, targetCanon: string, targetLast: string): boolean => {
      const nick = apiNickname.toLowerCase();
      if (nick === targetCanon) return true;
      const canon = resolveNRLTeamName(apiNickname).toLowerCase();
      if (canon === targetCanon) return true;
      if (targetLast.length >= 3 && (nick.includes(targetLast) || canon.includes(targetLast))) return true;
      return false;
    };

    let t1Wins = 0, t2Wins = 0, draws = 0;
    let t1Total = 0, t2Total = 0;
    const meetings: NRLH2HResult['recentMeetings'] = [];

    for (const { year, fixtures } of fixturesPerSeason) {
      for (const f of fixtures) {
        const homeIsT1 = matches(f.homeTeam.nickName, t1Canon, t1Last);
        const awayIsT1 = matches(f.awayTeam.nickName, t1Canon, t1Last);
        const homeIsT2 = matches(f.homeTeam.nickName, t2Canon, t2Last);
        const awayIsT2 = matches(f.awayTeam.nickName, t2Canon, t2Last);
        // Need exactly one side per team
        const t1IsHome = homeIsT1 && awayIsT2;
        const t1IsAway = awayIsT1 && homeIsT2;
        if (!t1IsHome && !t1IsAway) continue;

        const hs = f.homeTeam.score ?? 0;
        const as = f.awayTeam.score ?? 0;
        const t1Score = t1IsHome ? hs : as;
        const t2Score = t1IsHome ? as : hs;
        t1Total += t1Score;
        t2Total += t2Score;
        if (t1Score > t2Score) t1Wins++;
        else if (t1Score < t2Score) t2Wins++;
        else draws++;

        meetings.push({
          date: f.clock.kickOffTimeLong,
          homeTeam: resolveNRLTeamName(f.homeTeam.nickName),
          awayTeam: resolveNRLTeamName(f.awayTeam.nickName),
          homeScore: hs,
          awayScore: as,
          season: year,
        });
      }
    }

    meetings.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const recentMeetings = meetings.slice(0, 5);
    const total = t1Wins + t2Wins + draws;

    const result: NRLH2HResult = {
      team1: resolveNRLTeamName(team1Name),
      team2: resolveNRLTeamName(team2Name),
      team1Wins: t1Wins,
      team2Wins: t2Wins,
      draws,
      totalMeetings: total,
      team1AvgScore: total > 0 ? parseFloat((t1Total / total).toFixed(1)) : null,
      team2AvgScore: total > 0 ? parseFloat((t2Total / total).toFixed(1)) : null,
      recentMeetings,
    };

    setCached(key, result, CURRENT_SEASON_TTL_MS);
    return result;
  } catch (err) {
    console.error(`[NRL STATS] getNRLH2H error for ${team1Name} vs ${team2Name}:`, err);
    setCached(key, empty, CURRENT_SEASON_TTL_MS);
    return empty;
  }
}

// ── Last-N recent form (derived from completed fixtures) ────────────────────

/**
 * Shape that matches the DB-derived `getEPLRecentMatches` rows, so the
 * existing `summariseNRLForm` builder can consume either source unchanged.
 */
export interface NRLRecentMatch {
  homeScore: string;
  awayScore: string;
  homeTeam: string;
  awayTeam: string;
  dateEvent: string;
}

/**
 * Last-N completed NRL fixtures for a team, drawn from live NRL.com fixture
 * data (most-recent first). Returns the same shape `getEPLRecentMatches`
 * returns so the prompt builder is source-agnostic. Falls back to the empty
 * list when the team has no completed games in the season window.
 *
 * Looks back across the last two seasons so a Round-1 prediction still
 * surfaces meaningful form (e.g. the prior season's finals series).
 */
export async function getNRLRecentForm(
  teamName: string,
  season: number,
  n: number = 5,
): Promise<NRLRecentMatch[]> {
  const key = `nrl_recent_form_${teamName}_${season}_${n}`;
  const hit = getCached<NRLRecentMatch[]>(key);
  if (hit.found) return hit.value ?? [];

  return runDeduped(key, async () => {
    const recheck = getCached<NRLRecentMatch[]>(key);
    if (recheck.found) return recheck.value ?? [];

    try {
      const targetCanonical = resolveNRLTeamName(teamName).toLowerCase();
      const targetLast = teamName.split(/\s+/).pop()?.toLowerCase() ?? '';
      const matchesTeam = (apiNickname: string): boolean => {
        const nick = apiNickname.toLowerCase();
        if (nick === targetCanonical) return true;
        const canon = resolveNRLTeamName(apiNickname).toLowerCase();
        if (canon === targetCanonical) return true;
        if (targetLast.length >= 3 && (nick.includes(targetLast) || canon.includes(targetLast))) return true;
        return false;
      };

      // Look at the current season first; if we don't have enough completed
      // games, dip into the prior season so Round-1 / preseason predictions
      // still get a meaningful form line.
      const currentFixtures = (await getNRLSeasonFixtures(season)).filter(isCompleted);
      const teamFixtures = currentFixtures.filter(f =>
        matchesTeam(f.homeTeam.nickName) || matchesTeam(f.awayTeam.nickName));

      let pool = teamFixtures;
      if (pool.length < n) {
        const prior = (await getNRLSeasonFixtures(season - 1)).filter(isCompleted);
        const priorTeam = prior.filter(f =>
          matchesTeam(f.homeTeam.nickName) || matchesTeam(f.awayTeam.nickName));
        pool = [...pool, ...priorTeam];
      }

      pool.sort((a, b) =>
        new Date(b.clock.kickOffTimeLong).getTime()
          - new Date(a.clock.kickOffTimeLong).getTime());

      const rows: NRLRecentMatch[] = pool.slice(0, n).map(f => ({
        homeScore: String(f.homeTeam.score ?? 0),
        awayScore: String(f.awayTeam.score ?? 0),
        homeTeam: resolveNRLTeamName(f.homeTeam.nickName),
        awayTeam: resolveNRLTeamName(f.awayTeam.nickName),
        dateEvent: f.clock.kickOffTimeLong,
      }));

      setCached(key, rows, CURRENT_SEASON_TTL_MS);
      return rows;
    } catch (err) {
      console.error(`[NRL STATS] getNRLRecentForm error for ${teamName}/${season}:`, err);
      setCached(key, [], CURRENT_SEASON_TTL_MS);
      return [];
    }
  });
}

function emptyH2H(t1: string, t2: string): NRLH2HResult {
  return {
    team1: resolveNRLTeamName(t1),
    team2: resolveNRLTeamName(t2),
    team1Wins: 0,
    team2Wins: 0,
    draws: 0,
    totalMeetings: 0,
    team1AvgScore: null,
    team2AvgScore: null,
    recentMeetings: [],
  };
}
