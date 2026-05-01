/**
 * NHL Official API integration using api-web.nhle.com and api.nhle.com
 * Replaces ESPN-based NHL data for match sync, team stats, and live scores.
 *
 * Endpoints used:
 *   - Schedule:     https://api-web.nhle.com/v1/schedule/{date}  (YYYY-MM-DD)
 *   - Boxscore:     https://api-web.nhle.com/v1/gamecenter/{gameId}/boxscore
 *   - Play-by-play: https://api-web.nhle.com/v1/gamecenter/{gameId}/play-by-play
 *   - Team Stats:   https://api.nhle.com/stats/rest/en/team/summary?cayenneExp=seasonId=20242025
 *
 * Game states: FUT → SCHEDULED, LIVE → LIVE, OFF/FINAL → FINAL
 * GameId format: YYYYTTGGGG (no external separator needed)
 */

import memoizee from "memoizee";

const NHL_SCHEDULE_BASE = "https://api-web.nhle.com/v1/schedule";
const NHL_GAMECENTER_BASE = "https://api-web.nhle.com/v1/gamecenter";
const NHL_STATS_BASE = "https://api.nhle.com/stats/rest/en/team";

// ── Team name mappings ─────────────────────────────────────────────────────
// Maps NHL API triCode abbreviations → canonical full team names
// These must match names already stored in the DB from ESPN sync
export const NHL_ABBR_TO_NAME: Record<string, string> = {
  ANA: 'Anaheim Ducks',
  BOS: 'Boston Bruins',
  BUF: 'Buffalo Sabres',
  CGY: 'Calgary Flames',
  CAR: 'Carolina Hurricanes',
  CHI: 'Chicago Blackhawks',
  COL: 'Colorado Avalanche',
  CBJ: 'Columbus Blue Jackets',
  DAL: 'Dallas Stars',
  DET: 'Detroit Red Wings',
  EDM: 'Edmonton Oilers',
  FLA: 'Florida Panthers',
  LAK: 'Los Angeles Kings',
  MIN: 'Minnesota Wild',
  MTL: 'Montreal Canadiens',
  NSH: 'Nashville Predators',
  NJD: 'New Jersey Devils',
  NYI: 'New York Islanders',
  NYR: 'New York Rangers',
  OTT: 'Ottawa Senators',
  PHI: 'Philadelphia Flyers',
  PIT: 'Pittsburgh Penguins',
  SJS: 'San Jose Sharks',
  SEA: 'Seattle Kraken',
  STL: 'St. Louis Blues',
  TBL: 'Tampa Bay Lightning',
  TOR: 'Toronto Maple Leafs',
  UTA: 'Utah Hockey Club',
  VAN: 'Vancouver Canucks',
  VGK: 'Vegas Golden Knights',
  WSH: 'Washington Capitals',
  WPG: 'Winnipeg Jets',
};

// Default NHL logo base (svg format from nhle)
const NHL_LOGO_BASE = "https://assets.nhle.com/logos/nhl/svg";

export function getNHLLogoUrl(abbr: string): string {
  return `${NHL_LOGO_BASE}/${abbr}_light.svg`;
}

// ── Game state mapping ─────────────────────────────────────────────────────

export type NHLGameState = 'FUT' | 'PRE' | 'LIVE' | 'CRIT' | 'OFF' | 'FINAL' | string;

export function mapNHLGameState(gameState: NHLGameState): 'SCHEDULED' | 'LIVE' | 'FINAL' {
  switch (gameState) {
    case 'LIVE':
    case 'CRIT': // "critical" state — final minutes, still live
      return 'LIVE';
    case 'OFF':
    case 'FINAL':
      return 'FINAL';
    default:
      return 'SCHEDULED'; // FUT, PRE, or any unknown
  }
}

// ── Schedule response types ────────────────────────────────────────────────

export interface NHLScheduleGame {
  id: number;                      // gameId (e.g. 2024020001)
  gameDate: string;                // "2024-10-09"
  startTimeUTC: string;            // ISO 8601
  gameState: NHLGameState;
  homeTeam: { abbrev: string; score?: number };
  awayTeam: { abbrev: string; score?: number };
  venue?: { default?: string };
}

interface NHLScheduleDay {
  date: string;
  games: NHLScheduleGame[];
}

interface NHLScheduleResponse {
  gameWeek?: NHLScheduleDay[];   // future schedule endpoint
  gameDate?: string;             // current schedule endpoint uses gameWeek array
}

// ── Fetch helpers ──────────────────────────────────────────────────────────

async function fetchNHLJson(url: string): Promise<any | null> {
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

// ── Schedule fetching ──────────────────────────────────────────────────────

/**
 * Fetch NHL games for a single calendar date (YYYY-MM-DD).
 * The API returns a `gameWeek` array spanning several days; we filter to only
 * the requested date to avoid over-syncing games from adjacent days.
 */
export async function fetchNHLScheduleForDate(date: string): Promise<NHLScheduleGame[]> {
  const data = await fetchNHLJson(`${NHL_SCHEDULE_BASE}/${date}`);
  if (!data?.gameWeek) return [];
  const days: NHLScheduleDay[] = data.gameWeek;
  // Filter to exactly the requested date — the API may include surrounding days
  const exactDay = days.find(d => d.date === date);
  return exactDay?.games ?? [];
}

/**
 * Fetch NHL games for an array of dates (YYYYMMDD format, as used by other sync functions).
 * Converts YYYYMMDD → YYYY-MM-DD for the NHL API.
 */
export async function fetchNHLGamesForDates(dates: string[]): Promise<NHLScheduleGame[]> {
  const allGames: NHLScheduleGame[] = [];
  const seen = new Set<number>();

  for (const rawDate of dates) {
    // Accept both YYYYMMDD (8 digits) and YYYY-MM-DD (10 chars)
    const apiDate = rawDate.length === 8
      ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
      : rawDate;

    const games = await fetchNHLScheduleForDate(apiDate);
    for (const g of games) {
      if (!seen.has(g.id)) {
        seen.add(g.id);
        allGames.push(g);
      }
    }
  }

  return allGames;
}

// ── Boxscore (live score) fetching ─────────────────────────────────────────

export interface NHLBoxscore {
  gameId: number;
  gameState: NHLGameState;
  homeTeam: { abbrev: string; score: number };
  awayTeam: { abbrev: string; score: number };
  clock?: { timeRemaining: string; inIntermission: boolean };
  periodDescriptor?: { number: number; periodType: string };
}

export async function fetchNHLBoxscore(gameId: string | number): Promise<NHLBoxscore | null> {
  const data = await fetchNHLJson(`${NHL_GAMECENTER_BASE}/${gameId}/boxscore`);
  if (!data) return null;

  return {
    gameId: data.id ?? Number(gameId),
    gameState: data.gameState ?? 'FUT',
    homeTeam: {
      abbrev: data.homeTeam?.abbrev ?? '',
      score: data.homeTeam?.score ?? 0,
    },
    awayTeam: {
      abbrev: data.awayTeam?.abbrev ?? '',
      score: data.awayTeam?.score ?? 0,
    },
    clock: data.clock,
    periodDescriptor: data.periodDescriptor,
  };
}

/**
 * Fetch the full raw boxscore payload for a game (including `playerByGameStats`).
 * Returns the unmodified API response, or null on any error.
 * Use this when you need player-level data (e.g. goals, assists, +/-) beyond
 * the summarised score fields exposed by `fetchNHLBoxscore`.
 */
export async function fetchNHLBoxscoreRaw(gameId: string | number): Promise<Record<string, any> | null> {
  return fetchNHLJson(`${NHL_GAMECENTER_BASE}/${gameId}/boxscore`);
}

// ── Play-by-play ───────────────────────────────────────────────────────────

export interface NHLPlayEvent {
  eventId: number;
  periodDescriptor: { number: number; periodType: string };
  timeInPeriod: string;       // e.g. "17:23"
  timeRemaining: string;
  situationCode?: string;
  typeDescKey: string;        // e.g. "goal", "shot-on-goal", "hit", "faceoff"
  typeCode: number;
  details?: Record<string, any>;
}

export interface NHLPlayByPlay {
  gameId: number;
  gameState: NHLGameState;
  homeTeam: { abbrev: string; score: number };
  awayTeam: { abbrev: string; score: number };
  plays: NHLPlayEvent[];
  periodDescriptor?: { number: number; periodType: string };
}

export async function fetchNHLPlayByPlay(gameId: string | number): Promise<NHLPlayByPlay | null> {
  const data = await fetchNHLJson(`${NHL_GAMECENTER_BASE}/${gameId}/play-by-play`);
  if (!data) return null;

  return {
    gameId: data.id ?? Number(gameId),
    gameState: data.gameState ?? 'FUT',
    homeTeam: {
      abbrev: data.homeTeam?.abbrev ?? '',
      score: data.homeTeam?.score ?? 0,
    },
    awayTeam: {
      abbrev: data.awayTeam?.abbrev ?? '',
      score: data.awayTeam?.score ?? 0,
    },
    plays: (data.plays ?? []) as NHLPlayEvent[],
    periodDescriptor: data.periodDescriptor,
  };
}

// ── NHL Player Stats parsing ────────────────────────────────────────────────

export interface NHLPlayerStatRow {
  matchId: string;
  teamId: string;
  playerName: string;
  playerApiId: string;
  position: string;
  isStarter: boolean;
  minutes: string;
  // Skater fields
  goals: number | null;
  assists: number | null;
  shots: number | null;
  plusMinus: number | null;
  // Goalie fields (stored in saves + shots for saves/shots-against)
  saves: number | null;
  shotsOnTarget: number | null; // used for shots-against on goalies
}

// ── NHL Active Roster (full names) ─────────────────────────────────────────
// The boxscore returns abbreviated names like "C. McDavid" only. The roster
// endpoint returns proper firstName + lastName. We cache rosters per triCode
// for 6 hours and use them to (a) enrich abbreviated boxscore names into full
// names before storage and (b) feed the verifier with full-name roster strings.

interface NHLRosterPlayer {
  playerId: number;
  firstName: string;
  lastName: string;
  positionCode: string;
  sweaterNumber: number | null;
}

interface NHLRoster {
  forwards: NHLRosterPlayer[];
  defensemen: NHLRosterPlayer[];
  goalies: NHLRosterPlayer[];
}

async function fetchNHLRosterUncached(triCode: string): Promise<NHLRoster | null> {
  const data = await fetchNHLJson(`https://api-web.nhle.com/v1/roster/${triCode}/current`);
  if (!data) return null;
  const map = (arr: any[]): NHLRosterPlayer[] => (Array.isArray(arr) ? arr : []).map(p => ({
    playerId: Number(p.id ?? 0),
    firstName: p.firstName?.default ?? '',
    lastName: p.lastName?.default ?? '',
    positionCode: p.positionCode ?? '',
    sweaterNumber: typeof p.sweaterNumber === 'number' ? p.sweaterNumber : null,
  })).filter(p => p.playerId > 0 && p.lastName);
  return {
    forwards: map(data.forwards),
    defensemen: map(data.defensemen),
    goalies: map(data.goalies),
  };
}

export const fetchNHLRoster = memoizee(fetchNHLRosterUncached, {
  maxAge: 6 * 60 * 60 * 1000,
  promise: true,
  normalizer: ([t]) => t,
});

/**
 * Build a Map<playerId, "First Last"> from a roster payload, used to upgrade
 * abbreviated boxscore names ("C. McDavid") to full names ("Connor McDavid").
 */
function buildPlayerIdNameMap(roster: NHLRoster | null): Map<number, string> {
  const m = new Map<number, string>();
  if (!roster) return m;
  for (const group of [roster.forwards, roster.defensemen, roster.goalies]) {
    for (const p of group) {
      const full = `${p.firstName} ${p.lastName}`.trim();
      if (full) m.set(p.playerId, full);
    }
  }
  return m;
}

/**
 * Top-N roster string for an NHL team (used by the verified player pool).
 * Returns full names ("- C: Connor McDavid", "- LW: Zach Hyman", ...) so the
 * validator's roster-name extractor finds them. Order: forwards → defensemen
 * → goalies, capped at `limit`.
 */
export async function getTeamTopPlayers(teamName: string, limit: number = 12): Promise<string> {
  const triCode = NHL_NAME_TO_ABBR[teamName];
  if (!triCode) return `Roster data unavailable for ${teamName}`;
  const roster = await fetchNHLRoster(triCode);
  if (!roster) return `Roster data unavailable for ${teamName}`;
  const ordered: NHLRosterPlayer[] = [
    ...roster.forwards,
    ...roster.defensemen,
    ...roster.goalies,
  ];
  if (ordered.length === 0) return `Roster data unavailable for ${teamName}`;
  const lines = ordered.slice(0, limit).map(p => {
    const full = `${p.firstName} ${p.lastName}`.trim();
    const pos = p.positionCode || 'F';
    return `- ${pos}: ${full}${p.sweaterNumber != null ? ` (#${p.sweaterNumber})` : ''}`;
  });
  return lines.join('\n');
}

/**
 * Parse NHL boxscore playerByGameStats into player_game_stats rows.
 * Returns an array ready for storage.savePlayerGameStats().
 *
 * If `nameById` is provided, abbreviated boxscore names ("C. McDavid") are
 * upgraded to full names ("Connor McDavid") so the verified player pool and
 * PLAYER IMPACT block expose names that match what fans (and the LLM) actually
 * use. Falls back to the abbreviated name when the playerId is unknown.
 */
export function parseNHLPlayerStats(
  boxscoreData: any,
  matchId: string,
  homeTeamId: string,
  awayTeamId: string,
  nameById?: Map<number, string>,
): NHLPlayerStatRow[] {
  const rows: NHLPlayerStatRow[] = [];

  const processSection = (
    players: any[],
    teamId: string,
    isGoalie: boolean,
  ) => {
    if (!Array.isArray(players)) return;
    for (const p of players) {
      const nameObj = p.name ?? {};
      const abbreviated: string = nameObj.default ?? nameObj.cs ?? '';
      const pid = typeof p.playerId === 'number' ? p.playerId : null;
      const fullName = (pid && nameById?.get(pid)) || '';
      const name = fullName || abbreviated;
      if (!name) continue;

      if (isGoalie) {
        rows.push({
          matchId,
          teamId,
          playerName: name,
          playerApiId: String(p.playerId ?? ''),
          position: 'G',
          isStarter: p.starter === true,
          minutes: p.toi ?? '',
          goals: null,
          assists: null,
          shots: null,
          plusMinus: null,
          saves: typeof p.saves === 'number' ? p.saves : null,
          shotsOnTarget: typeof p.shotsAgainst === 'number' ? p.shotsAgainst : null,
        });
      } else {
        rows.push({
          matchId,
          teamId,
          playerName: name,
          playerApiId: String(p.playerId ?? ''),
          position: p.position ?? '',
          isStarter: true, // NHL API doesn't distinguish starters for skaters
          minutes: p.toi ?? '',
          goals: typeof p.goals === 'number' ? p.goals : null,
          assists: typeof p.assists === 'number' ? p.assists : null,
          shots: typeof p.sog === 'number' ? p.sog : null,
          plusMinus: typeof p.plusMinus === 'number' ? p.plusMinus : null,
          saves: null,
          shotsOnTarget: null,
        });
      }
    }
  };

  const pgs = boxscoreData?.playerByGameStats;
  if (!pgs) return rows;

  // Home team
  const ht = pgs.homeTeam ?? {};
  processSection(ht.forwards ?? [], homeTeamId, false);
  processSection(ht.defense ?? [], homeTeamId, false);
  processSection(ht.goalies ?? [], homeTeamId, true);

  // Away team
  const at = pgs.awayTeam ?? {};
  processSection(at.forwards ?? [], awayTeamId, false);
  processSection(at.defense ?? [], awayTeamId, false);
  processSection(at.goalies ?? [], awayTeamId, true);

  return rows;
}

/**
 * Fetch NHL boxscore and return parsed player stats rows.
 *
 * Also fetches both team rosters (cached) so abbreviated boxscore names
 * ("C. McDavid") are upgraded to full names ("Connor McDavid") before being
 * stored in playerGameStats. This is what makes the verified player pool
 * recognise the names the LLM is going to write in the verdict.
 */
export async function fetchNHLPlayerStats(
  gameId: string | number,
  matchId: string,
  homeTeamId: string,
  awayTeamId: string,
): Promise<NHLPlayerStatRow[]> {
  const data = await fetchNHLJson(`${NHL_GAMECENTER_BASE}/${gameId}/boxscore`);
  if (!data) return [];

  // Best-effort name enrichment via current rosters. If either roster fetch
  // fails we still return abbreviated names so this never strands a backfill.
  const homeAbbr: string = data?.homeTeam?.abbrev ?? '';
  const awayAbbr: string = data?.awayTeam?.abbrev ?? '';
  let nameById: Map<number, string> | undefined;
  try {
    const [homeRoster, awayRoster] = await Promise.all([
      homeAbbr ? fetchNHLRoster(homeAbbr) : Promise.resolve(null),
      awayAbbr ? fetchNHLRoster(awayAbbr) : Promise.resolve(null),
    ]);
    const merged = new Map<number, string>();
    for (const [k, v] of buildPlayerIdNameMap(homeRoster)) merged.set(k, v);
    for (const [k, v] of buildPlayerIdNameMap(awayRoster)) merged.set(k, v);
    if (merged.size > 0) nameById = merged;
  } catch {
    // non-fatal — fall through with abbreviated names
  }

  return parseNHLPlayerStats(data, matchId, homeTeamId, awayTeamId, nameById);
}

// ── Team Stats (NHLe Stats REST API) ──────────────────────────────────────

export interface NHLTeamStats {
  teamName: string;
  triCode: string;
  gamesPlayed: number;
  wins: number;
  losses: number;
  otLosses: number;
  points: number;
  goalsForPerGame: number;
  goalsAgainstPerGame: number;
  powerPlayPct: number;
  penaltyKillPct: number;
  shotsForPerGame: number;
  savePercent: number;
}

interface NHLStatsRow {
  teamFullName: string;
  teamId: number;
  gamesPlayed: number;
  wins: number;
  losses: number;
  otLosses: number;
  points: number;
  goalsForPerGame: number;
  goalsAgainstPerGame: number;
  powerPlayPct: number;
  penaltyKillPct: number;
  shotsForPerGame: number;
  shotsAgainstPerGame: number;
}

let cachedNHLSeasonId: string | null = null;

/**
 * Get current NHL season ID (e.g. "20242025") from the season endpoint.
 * Falls back to a computed value if the API fails.
 */
async function getCurrentNHLSeasonId(): Promise<string> {
  if (cachedNHLSeasonId) return cachedNHLSeasonId;

  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  // NHL season starts in October; before October use previous season
  const seasonStart = month >= 10 ? year : year - 1;
  const computed = `${seasonStart}${seasonStart + 1}`;

  try {
    const data = await fetchNHLJson('https://api-web.nhle.com/v1/season');
    if (Array.isArray(data) && data.length > 0) {
      const latest = data[data.length - 1];
      if (latest && typeof latest === 'number') {
        cachedNHLSeasonId = String(latest);
        return cachedNHLSeasonId;
      }
    }
  } catch {
    // fall through
  }

  cachedNHLSeasonId = computed;
  return cachedNHLSeasonId;
}

// NHL team name → abbreviation reverse map (built from NHL_ABBR_TO_NAME)
const NHL_NAME_TO_ABBR: Record<string, string> = {};
for (const [abbr, name] of Object.entries(NHL_ABBR_TO_NAME)) {
  NHL_NAME_TO_ABBR[name] = abbr;
}

/**
 * Fetch NHL team stats for the current season from the official stats REST API.
 * Returns a map of teamFullName → NHLTeamStats.
 * Save% is computed from shotsAgainstPerGame and goalsAgainstPerGame.
 */
async function fetchAllNHLTeamStatsUncached(): Promise<Map<string, NHLTeamStats>> {
  const seasonId = await getCurrentNHLSeasonId();
  const url = `${NHL_STATS_BASE}/summary?cayenneExp=seasonId%3D${seasonId}&sort=points&dir=DESC&start=0&limit=40`;
  const data = await fetchNHLJson(url);

  const result = new Map<string, NHLTeamStats>();
  if (!data?.data) return result;

  for (const row of (data.data as NHLStatsRow[])) {
    const fullName: string = row.teamFullName?.trim();
    if (!fullName) continue;

    // Look up triCode from our reverse map; fallback to empty string
    const abbr = NHL_NAME_TO_ABBR[fullName] ?? '';

    // Compute save% from shots against and goals against
    // SV% = 1 − (GA/G ÷ SA/G), expressed as a percentage (e.g. 91.2)
    const shotsAgainstPerGame = row.shotsAgainstPerGame ?? 0;
    const goalsAgainstPerGame = row.goalsAgainstPerGame ?? 0;
    const savePercent = shotsAgainstPerGame > 0
      ? Math.round((1 - goalsAgainstPerGame / shotsAgainstPerGame) * 1000) / 10
      : 0;

    // PP% and PK% from the API come as fractions (e.g. 0.239) — convert to percentage
    const powerPlayPct = Math.round((row.powerPlayPct ?? 0) * 1000) / 10;
    const penaltyKillPct = Math.round((row.penaltyKillPct ?? 0) * 1000) / 10;

    result.set(fullName, {
      teamName: fullName,
      triCode: abbr,
      gamesPlayed: row.gamesPlayed ?? 0,
      wins: row.wins ?? 0,
      losses: row.losses ?? 0,
      otLosses: row.otLosses ?? 0,
      points: row.points ?? 0,
      goalsForPerGame: Math.round((row.goalsForPerGame ?? 0) * 100) / 100,
      goalsAgainstPerGame: Math.round(goalsAgainstPerGame * 100) / 100,
      powerPlayPct,
      penaltyKillPct,
      shotsForPerGame: Math.round((row.shotsForPerGame ?? 0) * 10) / 10,
      savePercent,
    });
  }

  return result;
}

// Cache team stats for 6 hours — stats are only updated daily during the season
export const fetchAllNHLTeamStats = memoizee(fetchAllNHLTeamStatsUncached, {
  maxAge: 6 * 60 * 60 * 1000,
  promise: true,
});

/**
 * Normalise a team name for fuzzy matching:
 * - lower-case
 * - strip diacritics (é → e, ö → o, etc.)
 * - remove punctuation (dots, dashes, apostrophes)
 * - collapse multiple spaces
 */
function normaliseTeamName(name: string): string {
  return name
    .normalize('NFD')                    // decompose accented chars
    .replace(/[\u0300-\u036f]/g, '')     // strip combining diacritical marks
    .replace(/[.\-']/g, '')              // remove dots, hyphens, apostrophes
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
}

/**
 * Get NHL team stats for a single team by full name or abbreviation.
 * Map is keyed by teamFullName (e.g. "Toronto Maple Leafs").
 * Falls back to normalised fuzzy matching to handle diacritics and punctuation variants.
 */
export async function getNHLTeamStats(teamName: string): Promise<NHLTeamStats | null> {
  const statsMap = await fetchAllNHLTeamStats();

  // 1. Direct lookup by full name (fast path)
  if (statsMap.has(teamName)) return statsMap.get(teamName)!;

  // 2. Normalised fuzzy match — handles St. vs St, diacritics, case differences
  const normInput = normaliseTeamName(teamName);
  for (const [key, stats] of statsMap) {
    if (normaliseTeamName(key) === normInput) return stats;
  }

  // 3. If caller passed an abbreviation (e.g. "TOR"), resolve via NHL_ABBR_TO_NAME
  const resolvedName = NHL_ABBR_TO_NAME[teamName];
  if (resolvedName) {
    const byAbbr = statsMap.get(resolvedName);
    if (byAbbr) return byAbbr;
    // Still try normalised match on the resolved name
    const normResolved = normaliseTeamName(resolvedName);
    for (const [key, stats] of statsMap) {
      if (normaliseTeamName(key) === normResolved) return stats;
    }
  }

  console.warn(`[NHL-STATS] No stats found for team: "${teamName}" (normalised: "${normInput}") — check NHL_ABBR_TO_NAME or API payload`);
  return null;
}
