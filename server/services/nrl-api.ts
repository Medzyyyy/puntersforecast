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

// ── Circuit breaker for NRL match-page scraping ────────────────────────────
// NRL.com IP-blocks Replit server addresses on HTML match-page requests,
// returning near-empty responses (~862 bytes, no JSON blob). The /draw/data
// JSON API is NOT blocked but carries only match-level scores — no per-player
// statistics. Research summary (June 2026): stats.nrl.com / live.nrl.com /
// media.aws.nrl.com do not resolve; api.nrl.com returns empty; Squiggle API
// has no NRL player data; Underdog Fantasy has 0 NRL appearances. The only
// avenue is the match-centre HTML blob, which is IP-gated.
//
// The breaker requires NRL_BLOCK_THRESHOLD consecutive source-block signals
// before it trips, preventing a single network blip from halting the run.
// It auto-resets after NRL_BLOCK_COOLDOWN_MS to allow retry on the next
// scheduled backfill run without a server restart.

const NRL_BLOCK_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours
const NRL_BLOCK_THRESHOLD = 2; // consecutive source-block signals before breaker trips
let nrlSourceBlockedAt: number | null = null;
let nrlConsecutiveBlocks = 0;

/** Returns true when the NRL HTML scraping source is currently circuit-broken. */
export function isNRLSourceBlocked(): boolean {
  if (nrlSourceBlockedAt === null) return false;
  if (Date.now() - nrlSourceBlockedAt > NRL_BLOCK_COOLDOWN_MS) {
    nrlSourceBlockedAt = null;
    nrlConsecutiveBlocks = 0;
    return false;
  }
  return true;
}

/** Called by the backfill at the start of each run to clear stale breaker state. */
export function resetNRLCircuitBreaker(): void {
  nrlSourceBlockedAt = null;
  nrlConsecutiveBlocks = 0;
}

/**
 * Increment the consecutive-block counter. The breaker only trips after
 * NRL_BLOCK_THRESHOLD signals in the current run, so a single network blip
 * does not skip all remaining matches.
 */
function activateNRLCircuitBreaker(reason: string): void {
  nrlConsecutiveBlocks++;
  if (nrlConsecutiveBlocks >= NRL_BLOCK_THRESHOLD) {
    if (!nrlSourceBlockedAt) {
      console.warn(
        `[NRL PLAYER STATS] Source blocked — ${reason}` +
        ` (${nrlConsecutiveBlocks}/${NRL_BLOCK_THRESHOLD} consecutive failures — skipping remaining matches)`,
      );
    }
    nrlSourceBlockedAt = Date.now();
  } else {
    console.warn(
      `[NRL PLAYER STATS] Source block signal ${nrlConsecutiveBlocks}/${NRL_BLOCK_THRESHOLD} — ${reason}`,
    );
  }
}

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

async function fetchNRLJson(url: string, extraHeaders?: Record<string, string>): Promise<any | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'en-AU,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate, br',
        'Origin': 'https://www.nrl.com',
        'Referer': 'https://www.nrl.com/',
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin',
        ...extraHeaders,
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      console.warn(`[NRL API] HTTP ${res.status} for ${url}`);
      return null;
    }
    const text = await res.text();
    if (!text || text.trim().startsWith('<')) {
      console.warn(`[NRL API] HTML response (not JSON) for ${url}`);
      return null;
    }
    return JSON.parse(text);
  } catch (e: any) {
    console.warn(`[NRL API] Fetch error for ${url}: ${e?.message ?? e}`);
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

// ── Player statistics fetching ─────────────────────────────────────────────

export interface NRLPlayerStatRow {
  matchId: string;
  teamId: string;
  playerName: string;
  playerApiId: string | null;
  position: string;
  isStarter: boolean;
  minutes: number;
  /** tries scored → stored in goals column (eTC formula) */
  goals: number | null;
  /** try assists / linebreak assists → stored in assists column */
  assists: number | null;
  /** defensive tackles → stored in tackles column */
  tackles: number | null;
  /** total passes → stored in passes column */
  passes: number | null;
  /** total points (tries×4 + conversions×2 + field goals) → stored in points column */
  points: number | null;
}

/**
 * Reconstruct the relative matchCentreUrl path from a stored NRL external ID.
 * e.g. "nrl-2026-round-7-cowboys-v-sea-eagles"
 *   →  "/draw/nrl-premiership/2026/round-7/cowboys-v-sea-eagles/"
 */
function externalIdToMatchCentrePath(externalId: string): string | null {
  // Format: nrl-{year}-round-{n}-{slug}
  const m = externalId.match(/^nrl-(\d{4})-(round-\d+)-(.+)$/);
  if (!m) return null;
  const [, year, round, slug] = m;
  return `/draw/nrl-premiership/${year}/${round}/${slug}/`;
}

// In-memory cache: season → round → fixtures.
// Keeps fallback lookups cheap when many legacy matches share a season.
const seasonRoundsCache = new Map<number, Map<number, NRLFixture[]>>();

/**
 * Locate an NRL fixture by team identifiers and kickoff date.
 *
 * Used as a fallback when a stored externalId predates the
 * "nrl-{year}-round-{n}-{slug}" format (e.g. legacy numeric IDs like "603293").
 * Scans every round of the given season until a fixture matches the supplied
 * team identifiers (nickname OR canonical name on either side) and the
 * kickoff date.
 *
 * Returns null if nothing is found.
 */
export async function findNRLFixtureByTeamsAndDate(
  startTime: Date,
  homeTeamId: string | undefined,
  awayTeamId: string | undefined,
): Promise<NRLFixture | null> {
  const season = startTime.getUTCFullYear();
  const targetDate = startTime.toISOString().slice(0, 10); // YYYY-MM-DD

  let roundsCache = seasonRoundsCache.get(season);
  if (!roundsCache) {
    roundsCache = new Map();
    seasonRoundsCache.set(season, roundsCache);
  }

  const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();
  const homeKey = norm(homeTeamId);
  const awayKey = norm(awayTeamId);

  const teamMatches = (apiNickname: string, target: string): boolean => {
    if (!target) return false;
    const apiNick = norm(apiNickname);
    const apiCanonical = norm(resolveNRLTeamName(apiNickname));
    return apiNick === target || apiCanonical === target;
  };

  // NRL season is 27 regular rounds + finals (max ~30). Scan up to 30.
  for (let round = 1; round <= 30; round++) {
    let fixtures = roundsCache.get(round);
    if (fixtures === undefined) {
      try {
        fixtures = await fetchNRLRound(season, round);
      } catch {
        fixtures = [];
      }
      roundsCache.set(round, fixtures);
      // Politeness delay between round fetches
      await new Promise(r => setTimeout(r, 200));
    }
    if (fixtures.length === 0) continue;

    const found = fixtures.find(f => {
      const fxDate = f.clock.kickOffTimeLong.slice(0, 10);
      if (fxDate !== targetDate) return false;
      return (
        teamMatches(f.homeTeam.nickName, homeKey) &&
        teamMatches(f.awayTeam.nickName, awayKey)
      );
    });
    if (found) return found;
  }

  return null;
}

/**
 * Parse a raw NRL match centre player-stats response into NRLPlayerStatRow[].
 * Handles two common formats:
 *   A) { homeTeam: { players: [...] }, awayTeam: { players: [...] } }
 *   B) { data: { homeTeam: { players: [...] }, awayTeam: { players: [...] } } }
 */
function parseNRLPlayerStats(
  data: any,
  matchId: string,
  homeTeamId: string,
  awayTeamId: string,
): NRLPlayerStatRow[] {
  const rows: NRLPlayerStatRow[] = [];

  // Unwrap envelope if present
  const root = data?.data ?? data;
  if (!root) return rows;

  const processTeam = (teamData: any, teamId: string) => {
    const players: any[] = teamData?.players ?? teamData?.playerStats ?? [];
    if (!Array.isArray(players)) return;

    for (const p of players) {
      // Support various name field formats
      const name: string =
        p.fullName ?? p.name ?? p.playerName ??
        ((p.firstName && p.lastName) ? `${p.firstName} ${p.lastName}` : null) ?? '';
      if (!name) continue;

      const stats = p.stats ?? p;

      // Tries: various field names across NRL API versions
      const tries: number | null =
        typeof stats.tries === 'number' ? stats.tries :
        typeof stats.triesScored === 'number' ? stats.triesScored :
        typeof p.tries === 'number' ? p.tries : null;

      // Try assists
      const tryAssists: number | null =
        typeof stats.tryAssists === 'number' ? stats.tryAssists :
        typeof stats.lineBreakAssists === 'number' ? stats.lineBreakAssists :
        typeof p.tryAssists === 'number' ? p.tryAssists : null;

      // Tackles
      const tackles: number | null =
        typeof stats.tackles === 'number' ? stats.tackles :
        typeof stats.tacklesMade === 'number' ? stats.tacklesMade :
        typeof p.tackles === 'number' ? p.tackles : null;

      // Passes
      const passes: number | null =
        typeof stats.passes === 'number' ? stats.passes :
        typeof stats.totalPasses === 'number' ? stats.totalPasses :
        typeof p.passes === 'number' ? p.passes : null;

      // Points
      const points: number | null =
        typeof stats.points === 'number' ? stats.points :
        typeof stats.pointsScored === 'number' ? stats.pointsScored :
        typeof p.points === 'number' ? p.points : null;

      // Minutes played
      const minutes: number =
        typeof stats.minutesPlayed === 'number' ? stats.minutesPlayed :
        typeof stats.minutes === 'number' ? stats.minutes :
        typeof p.minutesPlayed === 'number' ? p.minutesPlayed :
        typeof p.minutes === 'number' ? p.minutes : 0;

      const position: string = p.position ?? p.pos ?? stats.position ?? '';
      const isStarter: boolean = p.isStarter ?? p.starter ?? true;
      const playerApiId: string | null =
        p.playerId != null ? String(p.playerId) :
        p.playerApiId != null ? String(p.playerApiId) : null;

      rows.push({
        matchId,
        teamId,
        playerName: name,
        playerApiId,
        position,
        isStarter,
        minutes,
        goals: tries,
        assists: tryAssists,
        tackles,
        passes,
        points,
      });
    }
  };

  processTeam(root.homeTeam ?? root.home, homeTeamId);
  processTeam(root.awayTeam ?? root.away, awayTeamId);

  return rows;
}

/**
 * Extract the match centre JSON blob embedded in an NRL match page HTML response.
 *
 * The NRL website embeds the full match data as an HTML-entity-encoded JSON blob
 * in a data attribute on the page. This function decodes and parses it.
 *
 * @returns Parsed match data or null if not found / parse error
 */
function extractNRLMatchCentreJson(html: string): any | null {
  // Decode HTML entities
  const decoded = html
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

  // Find the first occurrence of "homeTeam" — that's the start of the match data blob
  const idx = decoded.indexOf('"homeTeam"');
  if (idx === -1) return null;

  // Scan backward to find the opening { of the JSON object
  let start = -1;
  let depth = 0;
  for (let i = idx; i >= Math.max(0, idx - 8000); i--) {
    if (decoded[i] === '}') depth++;
    if (decoded[i] === '{') {
      if (depth === 0) { start = i; break; }
      depth--;
    }
  }
  if (start === -1) return null;

  // Find the matching closing }
  let end = -1;
  let braceDepth = 0;
  for (let i = start; i < Math.min(decoded.length, start + 500000); i++) {
    if (decoded[i] === '{') braceDepth++;
    if (decoded[i] === '}') {
      braceDepth--;
      if (braceDepth === 0) { end = i; break; }
    }
  }
  if (end === -1) return null;

  try {
    return JSON.parse(decoded.substring(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Probe the NRL /draw/data JSON API for per-player statistics.
 *
 * As of June 2026, the draw API returns only fixture-level data (scores,
 * venue, round info). There is no "stats", "players", or "playerStats" key
 * in any draw response. This function is the JSON-first probe step:
 *   - Fetches the round JSON for the match's year/round
 *   - Looks for player-stats fields in the matching fixture
 *   - Returns NRLPlayerStatRow[] if player stats are present
 *   - Returns null if the draw API has no player stats (current behaviour)
 *
 * Returning null (not []) signals to the caller that JSON-first came up
 * empty and HTML scraping should be attempted next.
 */
async function getNRLPlayerStatsFromDrawAPI(
  matchCentrePath: string,
  matchId: string,
  homeTeamId: string,
  awayTeamId: string,
): Promise<NRLPlayerStatRow[] | null> {
  // Extract year and round number from the matchCentrePath.
  // Path format: /draw/nrl-premiership/{year}/{round}/{slug}
  // e.g. /draw/nrl-premiership/2026/round-14/bulldogs-v-eels
  const pathMatch = matchCentrePath.match(/\/(\d{4})\/(round-\d+)\//i);
  if (!pathMatch) return null;

  const [, year, roundSlug] = pathMatch;
  const roundNum = parseInt(roundSlug.replace(/\D/g, ''), 10);
  if (!roundNum) return null;

  let fixtures: any[] = [];
  try {
    const drawUrl = `${NRL_DRAW_BASE}?competition=${NRL_COMPETITION_ID}&season=${year}&round=${roundNum}`;
    const res = await fetch(drawUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const json = await res.json() as { fixtures?: any[] };
    fixtures = json.fixtures ?? [];
  } catch {
    return null;
  }

  // Find the fixture matching our matchCentrePath
  const slug = matchCentrePath.split('/').filter(Boolean).pop() ?? '';
  const fixture = fixtures.find((f: any) =>
    typeof f.matchCentreUrl === 'string' && f.matchCentreUrl.includes(slug),
  );
  if (!fixture) return null;

  // The draw API fixture currently has no player-stats fields.
  // If a future API update adds them (e.g. fixture.stats?.players), they
  // would be parsed here and returned as NRLPlayerStatRow[].
  const fixtureStats = fixture.stats?.players;
  if (!fixtureStats) {
    // No player stats in draw API — fall through to HTML scraping.
    return null;
  }

  // Future-proof parsing branch (unreachable with current NRL API):
  const rows: NRLPlayerStatRow[] = [];
  const parse = (players: any[], teamId: string) => {
    for (const p of (Array.isArray(players) ? players : [])) {
      rows.push({
        matchId,
        teamId,
        playerName: `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim(),
        playerApiId: String(p.playerId ?? ''),
        position: p.position ?? '',
        isStarter: Boolean(p.isStarter),
        minutes: typeof p.minutesPlayed === 'number' ? p.minutesPlayed : 0,
        goals: typeof p.tries === 'number' ? p.tries : null,
        assists: typeof p.tryAssists === 'number' ? p.tryAssists : null,
        tackles: typeof p.tacklesMade === 'number' ? p.tacklesMade : null,
        passes: typeof p.passes === 'number' ? p.passes : null,
        points: typeof p.points === 'number' ? p.points : null,
      });
    }
  };
  parse(fixtureStats.homeTeam ?? [], homeTeamId);
  parse(fixtureStats.awayTeam ?? [], awayTeamId);
  return rows.length > 0 ? rows : null;
}

/**
 * Fetch per-player statistics for a completed NRL match.
 *
 * STRATEGY (JSON-first, HTML-fallback):
 *  1. Probe the NRL /draw/data JSON API for player statistics.
 *     This API is reachable from Replit IPs and returns JSON fixture data.
 *     As of June 2026 it contains only match-level scores — no per-player
 *     statistics exist in any draw/data response field. If a future API update
 *     ever adds player stats here, the JSON branch will parse and return them.
 *  2. Fall back to HTML match-centre page scraping.
 *     NRL.com returns near-empty HTML pages (~862 bytes, no JSON blob) for
 *     Replit-range IPs. When this is detected the circuit breaker activates
 *     after NRL_BLOCK_THRESHOLD consecutive failures to stop hammering the
 *     blocked URL for every remaining match in the current run.
 *
 * Returns NRLPlayerStatRow[] on success, [] when no stats are available from
 * an accessible source, or null when the HTML source is confirmed blocked
 * (caller should count this as skipped, not failed).
 *
 * URL format: https://www.nrl.com/draw/nrl-premiership/{year}/{round}/{slug}
 * (no trailing slash — the NRL site 404s with a trailing slash)
 */
export async function fetchNRLPlayerStats(
  externalId: string,
  matchId: string,
  homeTeamId: string,
  awayTeamId: string,
  fallback?: {
    startTime: Date;
    homeTeamName: string;
    awayTeamName: string;
  },
): Promise<NRLPlayerStatRow[] | null> {
  let path = externalIdToMatchCentrePath(externalId);

  // Fallback: legacy externalIds (e.g. bare numeric "603293" from older syncs)
  // can't be parsed into a matchCentrePath. Look up the fixture by team
  // identifiers + date, then persist the migrated externalId so future calls
  // hit the fast path.
  if (!path && fallback) {
    console.log(`[NRL PLAYER STATS] Reconstructing matchCentrePath via team+date fallback (externalId=${externalId})`);
    const fixture = await findNRLFixtureByTeamsAndDate(
      fallback.startTime,
      fallback.homeTeamName,
      fallback.awayTeamName,
    );
    if (fixture) {
      path = fixture.matchCentreUrl;
      const newExternalId = buildNRLExternalId(fixture.matchCentreUrl);
      console.log(`[NRL PLAYER STATS] Resolved via fallback: ${externalId} → ${newExternalId}`);
      try {
        const { storage } = await import('../storage');
        await storage.updateMatch(matchId, { externalId: newExternalId });
        console.log(`[NRL PLAYER STATS] Migrated externalId for match ${matchId}`);
      } catch (e: any) {
        console.warn(`[NRL PLAYER STATS] Failed to persist externalId migration for ${matchId}: ${e?.message ?? e}`);
      }
    }
  }

  if (!path) {
    console.warn(`[NRL PLAYER STATS] Could not reconstruct matchCentrePath from externalId: ${externalId}`);
    return []; // [] = not applicable (no path), not a source-block signal
  }

  // ── Step 1: Try the NRL draw/data JSON API (JSON-first) ──────────────────
  // The /draw/data endpoint is accessible from Replit IPs. However, as of
  // June 2026 it only returns match-level fixture data (scores, venue, round)
  // with no per-player statistics. The fixture object keys are: matchMode,
  // matchState, venue, venueCity, homeTeam.{teamId,nickName,score},
  // awayTeam.{teamId,nickName,score}, clock, callToAction, matchCentreUrl.
  // There is no "stats", "players", or "playerStats" key in any draw response.
  // This probe is retained so that if a future NRL API update ever surfaces
  // player stats here, this branch will catch and return them.
  const drawPlayerStats = await getNRLPlayerStatsFromDrawAPI(path, matchId, homeTeamId, awayTeamId);
  if (drawPlayerStats !== null) {
    console.log(`[NRL PLAYER STATS] JSON draw API returned ${drawPlayerStats.length} rows for ${externalId}`);
    return drawPlayerStats;
  }

  // ── Step 2: HTML match-centre page scraping ───────────────────────────────
  // Fast-exit if the circuit breaker is already active for this run.
  // The scraper will be re-enabled on the next backfill run (resetNRLCircuitBreaker
  // is called at the start of each run) or after the 6-hour auto-reset.
  if (isNRLSourceBlocked()) {
    return null; // null = source blocked (caller counts as skipped)
  }

  // Strip trailing slash — NRL.com 404s on paths with trailing slash
  const pageUrl = `https://www.nrl.com${path.replace(/\/$/, '')}`;
  console.log(`[NRL PLAYER STATS] Fetching match centre page: ${pageUrl}`);

  const res = await fetch(pageUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-AU,en;q=0.9',
      'Referer': 'https://www.nrl.com/',
    },
    signal: AbortSignal.timeout(15000),
  }).catch((e: any) => {
    console.warn(`[NRL PLAYER STATS] Fetch error for ${pageUrl}: ${e?.message ?? e}`);
    return null;
  });

  if (!res || !res.ok) {
    activateNRLCircuitBreaker(`HTTP ${res?.status ?? 'ERR'} from ${pageUrl}`);
    return isNRLSourceBlocked() ? null : [];
  }

  const html = await res.text();

  // NRL.com returns a 200 OK with either a near-empty body (~862 bytes, hard
  // IP block) or a client-side-only HTML shell without the embedded JSON blob.
  // Both are source-block signals — the JSON blob is absent in both cases.
  if (html.length < 1024) {
    activateNRLCircuitBreaker(`near-empty response from ${pageUrl} (${html.length} bytes)`);
    return isNRLSourceBlocked() ? null : [];
  }

  const data = extractNRLMatchCentreJson(html);

  if (!data) {
    // HTML was returned but contained no embedded JSON blob. This is the
    // client-side-only rendering case — also a source-block signal.
    activateNRLCircuitBreaker(
      `no match-centre JSON blob in ${pageUrl} (${html.length} bytes — client-side-only rendering or IP block)`,
    );
    return isNRLSourceBlocked() ? null : [];
  }

  // Build playerId → player info map from the roster arrays
  const rosterMap = new Map<number, { name: string; position: string; isStarter: boolean }>();
  const buildRoster = (teamData: any) => {
    for (const p of (teamData?.players ?? [])) {
      if (p.playerId == null) continue;
      rosterMap.set(Number(p.playerId), {
        name: `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim(),
        position: p.position ?? '',
        isStarter: p.number != null && p.number <= 13,
      });
    }
  };
  buildRoster(data.homeTeam);
  buildRoster(data.awayTeam);

  const rows: NRLPlayerStatRow[] = [];

  const processTeamStats = (statPlayers: any[], teamId: string) => {
    if (!Array.isArray(statPlayers)) return;
    for (const s of statPlayers) {
      const pid = Number(s.playerId);
      const roster = rosterMap.get(pid);
      const playerName = roster?.name ?? `Player ${pid}`;
      const position = roster?.position ?? '';
      const isStarter = roster?.isStarter ?? true;

      rows.push({
        matchId,
        teamId,
        playerName,
        playerApiId: String(pid),
        position,
        isStarter,
        minutes: typeof s.minutesPlayed === 'number' ? s.minutesPlayed : 0,
        goals: typeof s.tries === 'number' ? s.tries : null,
        assists: typeof s.tryAssists === 'number' ? s.tryAssists : null,
        tackles: typeof s.tacklesMade === 'number' ? s.tacklesMade : null,
        passes: typeof s.passes === 'number' ? s.passes : null,
        points: typeof s.points === 'number' ? s.points : null,
      });
    }
  };

  processTeamStats(data.stats?.players?.homeTeam ?? [], homeTeamId);
  processTeamStats(data.stats?.players?.awayTeam ?? [], awayTeamId);

  console.log(`[NRL PLAYER STATS] Parsed ${rows.length} player rows for ${externalId} (matchId: ${data.matchId})`);
  return rows;
}
