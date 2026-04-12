/**
 * NRL Official API integration using nrl.com/draw/data
 * Replaces ESPN-based NRL data for match sync and live scores.
 *
 * Endpoints used:
 *   - Draw:  https://www.nrl.com/draw/data?competition=111&season={year}&round={n}
 *
 * Match states: Upcoming/Pre → SCHEDULED, InProgress/Playing → LIVE, FullTime/Post → FINAL
 * External ID format: nrl-{year}-round-{n}-{home-slug}-v-{away-slug}
 */

const NRL_DRAW_BASE = "https://www.nrl.com/draw/data";
const NRL_COMPETITION_ID = 111; // NRL Telstra Premiership

// NRL CDN logo base — badge SVGs keyed by team theme key (e.g. "bulldogs")
// Season segment in the path may change; update NRL_LOGO_CDN_SEASON when the CDN rolls over.
const NRL_LOGO_CDN_SEASON = "2024";
const NRL_LOGO_CDN_BASE = `https://media.aws.nrl.com/${NRL_LOGO_CDN_SEASON}/NRL/Logos`;

/**
 * Construct the NRL CDN logo URL for a team theme key.
 * e.g. getNRLLogoUrl("bulldogs") → "https://media.aws.nrl.com/2024/NRL/Logos/bulldogs.svg"
 */
export function getNRLLogoUrl(themeKey: string): string {
  return `${NRL_LOGO_CDN_BASE}/${themeKey}.svg`;
}

// ── Team name mappings ─────────────────────────────────────────────────────
// Maps NRL API nickName (short form) → canonical full team name
// Must match names already stored in the DB from previous ESPN sync
export const NRL_NICKNAME_TO_NAME: Record<string, string> = {
  'Broncos': 'Brisbane Broncos',
  'Brisbane Broncos': 'Brisbane Broncos',
  'Raiders': 'Canberra Raiders',
  'Canberra Raiders': 'Canberra Raiders',
  'Bulldogs': 'Canterbury-Bankstown Bulldogs',
  'Canterbury Bulldogs': 'Canterbury-Bankstown Bulldogs',
  'Canterbury-Bankstown Bulldogs': 'Canterbury-Bankstown Bulldogs',
  'Sharks': 'Cronulla-Sutherland Sharks',
  'Cronulla Sharks': 'Cronulla-Sutherland Sharks',
  'Cronulla-Sutherland Sharks': 'Cronulla-Sutherland Sharks',
  'Titans': 'Gold Coast Titans',
  'Gold Coast Titans': 'Gold Coast Titans',
  'Sea Eagles': 'Manly Warringah Sea Eagles',
  'Manly Sea Eagles': 'Manly Warringah Sea Eagles',
  'Manly Warringah Sea Eagles': 'Manly Warringah Sea Eagles',
  'Storm': 'Melbourne Storm',
  'Melbourne Storm': 'Melbourne Storm',
  'Warriors': 'New Zealand Warriors',
  'NZ Warriors': 'New Zealand Warriors',
  'New Zealand Warriors': 'New Zealand Warriors',
  'Knights': 'Newcastle Knights',
  'Newcastle Knights': 'Newcastle Knights',
  'Cowboys': 'North Queensland Cowboys',
  'NQ Cowboys': 'North Queensland Cowboys',
  'North Queensland Cowboys': 'North Queensland Cowboys',
  'Eels': 'Parramatta Eels',
  'Parramatta Eels': 'Parramatta Eels',
  'Panthers': 'Penrith Panthers',
  'Penrith Panthers': 'Penrith Panthers',
  'Rabbitohs': 'South Sydney Rabbitohs',
  'South Sydney Rabbitohs': 'South Sydney Rabbitohs',
  'Dragons': 'St. George Illawarra Dragons',
  'St George Illawarra Dragons': 'St. George Illawarra Dragons',
  'St. George Illawarra Dragons': 'St. George Illawarra Dragons',
  'Roosters': 'Sydney Roosters',
  'Sydney Roosters': 'Sydney Roosters',
  'Tigers': 'Wests Tigers',
  'Wests Tigers': 'Wests Tigers',
  'Dolphins': 'Dolphins',
  'Redcliffe Dolphins': 'Dolphins',
};

export function resolveNRLTeamName(nickName: string): string {
  return NRL_NICKNAME_TO_NAME[nickName] ?? nickName;
}

// ── NRL team abbreviations ─────────────────────────────────────────────────
// Short codes for each NRL team (used when creating new teams)
export const NRL_TEAM_ABBREVIATION: Record<string, string> = {
  'Brisbane Broncos': 'BRI',
  'Canberra Raiders': 'CAN',
  'Canterbury-Bankstown Bulldogs': 'CBY',
  'Cronulla-Sutherland Sharks': 'CRO',
  'Gold Coast Titans': 'GLD',
  'Manly Warringah Sea Eagles': 'MAN',
  'Melbourne Storm': 'MEL',
  'New Zealand Warriors': 'NZW',
  'Newcastle Knights': 'NEW',
  'North Queensland Cowboys': 'NQC',
  'Parramatta Eels': 'PAR',
  'Penrith Panthers': 'PEN',
  'South Sydney Rabbitohs': 'SSY',
  'St. George Illawarra Dragons': 'SGI',
  'Sydney Roosters': 'SYD',
  'Wests Tigers': 'WST',
  'Dolphins': 'DOL',
};

// ── Game state mapping ─────────────────────────────────────────────────────

export type NRLMatchState = 'Upcoming' | 'InProgress' | 'Playing' | 'Live' | 'FullTime' | string;

export function mapNRLMatchState(matchState: NRLMatchState): 'SCHEDULED' | 'LIVE' | 'FINAL' {
  switch (matchState) {
    case 'FullTime':
    case 'Post':
      return 'FINAL';
    case 'InProgress':
    case 'Playing':
    case 'Live':
      return 'LIVE';
    default:
      return 'SCHEDULED'; // Upcoming, Pre, or any unknown
  }
}

// ── NRL Draw API types ─────────────────────────────────────────────────────

export interface NRLFixture {
  matchState: NRLMatchState;
  matchMode: string;
  matchCentreUrl: string;    // e.g. "/draw/nrl-premiership/2026/round-7/cowboys-v-sea-eagles/"
  venue: string;
  homeTeam: {
    teamId: number;
    nickName: string;
    score: number;
    theme: { key: string };
  };
  awayTeam: {
    teamId: number;
    nickName: string;
    score: number;
    theme: { key: string };
  };
  clock: {
    kickOffTimeLong: string; // ISO 8601 UTC
    gameTime?: string;
  };
}

interface NRLDrawResponse {
  fixtures: NRLFixture[];
  selectedRoundId: number;
  selectedSeasonId: number;
  filterRounds: Array<{ name: string; value: number }>;
}

// ── Fetch helpers ──────────────────────────────────────────────────────────

async function fetchNRLJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ── External ID construction ───────────────────────────────────────────────

/**
 * Build a stable external ID from the matchCentreUrl.
 * Input:  "/draw/nrl-premiership/2026/round-7/cowboys-v-sea-eagles/"
 * Output: "nrl-2026-round-7-cowboys-v-sea-eagles"
 */
export function buildNRLExternalId(matchCentreUrl: string): string {
  const stripped = matchCentreUrl
    .replace(/^\/draw\/nrl-premiership\//, '')
    .replace(/\/$/, '');
  return 'nrl-' + stripped.replace(/\//g, '-');
}

// ── Current round discovery ────────────────────────────────────────────────

/**
 * Fetch the current (selected) round number for a given season.
 * Returns null if the API is unreachable.
 */
export async function fetchNRLCurrentRound(season: number): Promise<number | null> {
  const url = `${NRL_DRAW_BASE}?competition=${NRL_COMPETITION_ID}&season=${season}`;
  const data: NRLDrawResponse | null = await fetchNRLJson(url);
  return data?.selectedRoundId ?? null;
}

// ── Round-based schedule fetching ─────────────────────────────────────────

/**
 * Fetch NRL fixtures for a single round.
 */
export async function fetchNRLRound(season: number, round: number): Promise<NRLFixture[]> {
  const url = `${NRL_DRAW_BASE}?competition=${NRL_COMPETITION_ID}&season=${season}&round=${round}`;
  const data: NRLDrawResponse | null = await fetchNRLJson(url);
  return data?.fixtures ?? [];
}

/**
 * Fetch NRL fixtures across a window of rounds to cover the 14-day sync range.
 * Queries currentRound−1 through currentRound+3 (5 rounds total).
 * When a `dates` array is provided (YYYYMMDD strings), fixtures are filtered to only
 * those whose kick-off time falls within the requested date window.
 * Deduplicates by external ID.
 */
export async function fetchNRLFixturesForWindow(
  dates?: string[],
): Promise<NRLFixture[]> {
  const season = new Date().getFullYear();
  const currentRound = await fetchNRLCurrentRound(season);

  if (currentRound === null) {
    console.warn('[NRL API] Could not determine current round; skipping NRL sync');
    return [];
  }

  // Build a Set of requested date strings (YYYY-MM-DD) for fast filtering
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

  // Scan previous round + current + next 3 rounds to cover the 14-day window
  const roundsToFetch: number[] = [];
  for (let offset = -1; offset <= 3; offset++) {
    const r = currentRound + offset;
    if (r >= 1) roundsToFetch.push(r);
  }

  const allFixtures: NRLFixture[] = [];
  const seen = new Set<string>();

  for (const round of roundsToFetch) {
    const fixtures = await fetchNRLRound(season, round);
    for (const f of fixtures) {
      const externalId = buildNRLExternalId(f.matchCentreUrl);
      if (seen.has(externalId)) continue;

      // If specific dates were requested, filter to fixtures in that window
      if (requestedDates !== null) {
        const fixtureDate = f.clock.kickOffTimeLong.slice(0, 10); // "YYYY-MM-DD"
        if (!requestedDates.has(fixtureDate)) continue;
      }

      seen.add(externalId);
      allFixtures.push(f);
    }
  }

  return allFixtures;
}

// ── Live score fetching ────────────────────────────────────────────────────

/**
 * Fetch live/current scores for a single NRL match by its external ID.
 * Parses the external ID to determine season and round, then fetches that round's data.
 *
 * External ID format: "nrl-{year}-round-{n}-{home}-v-{away}"
 * e.g.: "nrl-2026-round-7-cowboys-v-sea-eagles"
 */
export async function fetchNRLMatchScore(externalId: string): Promise<NRLFixture | null> {
  const match = externalId.match(/^nrl-(\d{4})-round-(\d+)-/);
  if (!match) return null;

  const season = parseInt(match[1]);
  const round = parseInt(match[2]);

  const fixtures = await fetchNRLRound(season, round);
  return fixtures.find(f => buildNRLExternalId(f.matchCentreUrl) === externalId) ?? null;
}
