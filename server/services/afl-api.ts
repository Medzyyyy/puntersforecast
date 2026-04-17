/**
 * AFL Official API integration using aflapi.afl.com.au
 * Replaces Squiggle-based AFL match sync.
 *
 * Endpoints used:
 *   - Seasons:  https://aflapi.afl.com.au/afl/v2/seasons
 *   - Matches:  https://aflapi.afl.com.au/afl/v2/matches?competitionId=1&seasonId={id}&roundNumber={n}
 *   - Match:    https://aflapi.afl.com.au/afl/v2/matches/{matchId}
 *
 * Match statuses: CONCLUDED → FINAL, SCHEDULED → SCHEDULED,
 *                 IN_PROGRESS (and any other) → LIVE, PLACEHOLDER → skip
 * External ID format: afl-{matchId}   (same prefix as Squiggle-era ids)
 */

const AFL_API_BASE = "https://aflapi.afl.com.au/afl/v2";
const AFL_COMPETITION_ID = 1; // Toyota AFL Premiership

// ── Match state mapping ────────────────────────────────────────────────────

export type AFLMatchStatus = 'CONCLUDED' | 'SCHEDULED' | 'IN_PROGRESS' | 'LIVE' | 'PLACEHOLDER' | 'UNCONFIRMED_TEAMS' | 'POSTPONED' | 'CANCELLED' | string;

export function mapAFLMatchStatus(status: AFLMatchStatus): 'SCHEDULED' | 'LIVE' | 'FINAL' | null {
  switch (status) {
    case 'CONCLUDED':
      return 'FINAL';
    case 'IN_PROGRESS':
    case 'LIVE':
      return 'LIVE';
    case 'PLACEHOLDER':
      return null; // Skip — TBD opponents not yet determined
    case 'SCHEDULED':
    case 'UNCONFIRMED_TEAMS': // Future fixture, finals seeding not yet locked
    case 'POSTPONED':
    case 'CANCELLED':
    default:
      // Anything not explicitly LIVE or FINAL is treated as scheduled.
      // Previous behavior of defaulting to LIVE caused future fixtures with
      // status 'UNCONFIRMED_TEAMS' to be shown as in-progress for days.
      return 'SCHEDULED';
  }
}

// ── Team name normalization ────────────────────────────────────────────────
// The AFL official API uses long names ("Geelong Cats") while older Squiggle
// data used short names ("Geelong"). To prevent duplicate team rows we
// canonicalize to the short form on lookup.
const AFL_TEAM_ALIAS: Record<string, string> = {
  'Adelaide Crows': 'Adelaide',
  'Geelong Cats': 'Geelong',
  'Gold Coast SUNS': 'Gold Coast',
  'GWS GIANTS': 'Greater Western Sydney',
  'Sydney Swans': 'Sydney',
  'West Coast Eagles': 'West Coast',
};

export function canonicalAFLTeamName(name: string): string {
  return AFL_TEAM_ALIAS[name] ?? name;
}

// ── AFL API types ──────────────────────────────────────────────────────────

export interface AFLTeamInfo {
  id: number;
  name: string;
  abbreviation: string;
  nickname: string;
}

export interface AFLScore {
  goals: number;
  behinds: number;
  totalScore: number;
  superGoals: number;
}

export interface AFLMatch {
  id: number;
  providerId: string;
  compSeason: {
    id: number;
    currentRoundNumber: number;
  };
  round: {
    id: number;
    roundNumber: number;
    name: string;
  };
  home: { team: AFLTeamInfo; score?: AFLScore };
  away: { team: AFLTeamInfo; score?: AFLScore };
  utcStartTime: string;  // ISO 8601
  status: AFLMatchStatus;
  venue?: { name: string; timezone: string };
}

// ── Fetch helpers ──────────────────────────────────────────────────────────

async function fetchAFLJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ── Season ID resolution ───────────────────────────────────────────────────

let cachedSeasonMap: Map<number, number> | null = null;

/**
 * Build a year → AFL API seasonId map from the seasons endpoint.
 * The AFL API uses internal IDs (not calendar years) for seasons.
 */
async function getSeasonMap(): Promise<Map<number, number>> {
  if (cachedSeasonMap) return cachedSeasonMap;

  const data = await fetchAFLJson(`${AFL_API_BASE}/seasons`);
  const map = new Map<number, number>();

  if (data?.seasons) {
    for (const s of data.seasons) {
      if (s.year && s.id) map.set(s.year, s.id);
    }
  }

  // Fallback hardcoded map in case the endpoint fails
  if (map.size === 0) {
    const fallback: [number, number][] = [
      [2012, 1], [2013, 2], [2014, 3], [2015, 4], [2016, 5],
      [2017, 6], [2018, 7], [2019, 8], [2020, 9], [2021, 10],
      [2022, 11], [2023, 13], [2024, 14], [2025, 15], [2026, 16],
    ];
    for (const [year, id] of fallback) map.set(year, id);
  }

  cachedSeasonMap = map;
  return map;
}

/**
 * Resolve AFL API internal season ID from a calendar year.
 * Returns null if the year is not found.
 */
export async function fetchAFLSeasonId(year: number): Promise<number | null> {
  const map = await getSeasonMap();
  return map.get(year) ?? null;
}

// ── External ID construction ───────────────────────────────────────────────

/**
 * Build the external ID for an AFL match.
 * Uses the same "afl-{id}" prefix as the Squiggle-era external IDs for easy
 * identification, but the numeric ID is the AFL API match ID (not Squiggle's).
 */
export function buildAFLExternalId(matchId: number): string {
  return `afl-${matchId}`;
}

// ── Match fetching ─────────────────────────────────────────────────────────

/**
 * Fetch AFL matches for a specific round by season ID and round number.
 * Uses pageSize=50 to capture all matches in the round (max 9 in regular season,
 * more during special events like Gather Round).
 */
export async function fetchAFLRound(
  seasonId: number,
  roundNumber: number,
): Promise<AFLMatch[]> {
  const url = `${AFL_API_BASE}/matches?competitionId=${AFL_COMPETITION_ID}&seasonId=${seasonId}&roundNumber=${roundNumber}&pageSize=50`;
  const data = await fetchAFLJson(url);
  return (data?.matches ?? []) as AFLMatch[];
}

/**
 * Get the current round number from the season by fetching any match
 * and reading `compSeason.currentRoundNumber`.
 * Returns null if the season has no matches yet.
 */
export async function fetchAFLCurrentRound(seasonId: number): Promise<number | null> {
  const url = `${AFL_API_BASE}/matches?competitionId=${AFL_COMPETITION_ID}&seasonId=${seasonId}&pageSize=1`;
  const data = await fetchAFLJson(url);
  const match = data?.matches?.[0] as AFLMatch | undefined;
  return match?.compSeason?.currentRoundNumber ?? null;
}

/**
 * Fetch AFL matches across a window of rounds (current round ±offsets) to
 * cover the 14-day sync range.
 * - PLACEHOLDER matches (TBD opponents) are excluded.
 * - When `dates` are provided (YYYYMMDD strings), fixtures are further
 *   filtered to only those with start times on those dates.
 */
export async function fetchAFLMatchesForWindow(
  dates?: string[],
): Promise<AFLMatch[]> {
  const year = new Date().getFullYear();
  const seasonId = await fetchAFLSeasonId(year);

  if (!seasonId) {
    console.warn('[AFL API] Could not resolve seasonId; skipping AFL sync');
    return [];
  }

  const currentRound = await fetchAFLCurrentRound(seasonId);
  if (currentRound === null) {
    console.warn('[AFL API] Could not determine current round; skipping AFL sync');
    return [];
  }

  // Build a Set of requested dates (YYYY-MM-DD) for fast filtering
  let requestedDates: Set<string> | null = null;
  if (dates && dates.length > 0) {
    requestedDates = new Set(
      dates.map(d =>
        d.length === 8
          ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`
          : d
      )
    );
  }

  // Also include the Opening Round (round 0) when syncing early in the season
  const roundsToFetch: number[] = [];
  if (currentRound <= 2) roundsToFetch.push(0); // Opening Round
  for (let offset = -1; offset <= 3; offset++) {
    const r = currentRound + offset;
    if (r >= 0) roundsToFetch.push(r);
  }
  // Deduplicate
  const uniqueRounds = [...new Set(roundsToFetch)].sort((a, b) => a - b);

  const allMatches: AFLMatch[] = [];
  const seen = new Set<number>();

  for (const round of uniqueRounds) {
    const matches = await fetchAFLRound(seasonId, round);
    for (const m of matches) {
      if (seen.has(m.id)) continue;

      // Skip matches with TBD opponents
      if (m.status === 'PLACEHOLDER') continue;
      if (!m.home?.team?.name || !m.away?.team?.name) continue;

      // If specific dates were requested, filter to those kickoff dates
      if (requestedDates !== null) {
        const matchDate = m.utcStartTime.slice(0, 10); // "YYYY-MM-DD"
        if (!requestedDates.has(matchDate)) continue;
      }

      seen.add(m.id);
      allMatches.push(m);
    }
  }

  return allMatches;
}

// ── Live score fetching ────────────────────────────────────────────────────

/**
 * Fetch a single AFL match by its external ID for live score polling.
 * External ID format: "afl-{matchId}"
 *
 * Handles both AFL API match IDs (new format) and Squiggle IDs (old format,
 * which won't resolve via AFL API — returns null gracefully in that case).
 */
export async function fetchAFLMatchScore(externalId: string): Promise<AFLMatch | null> {
  const matchIdStr = externalId.replace(/^afl-/, '');
  const matchId = parseInt(matchIdStr, 10);

  // Squiggle-era IDs are in the 30000-40000+ range; AFL API IDs are in the 8000 range (2026).
  // If the parsed ID looks like it's from Squiggle, return null to allow fallback.
  if (isNaN(matchId) || matchId > 20000) return null;

  const data = await fetchAFLJson(`${AFL_API_BASE}/matches/${matchId}`);
  const match = data?.matches?.[0] as AFLMatch | undefined;
  return match ?? null;
}
