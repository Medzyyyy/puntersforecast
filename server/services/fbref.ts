/**
 * FBref Advanced Stats Service
 *
 * Scrapes npxG (non-penalty expected goals), xA (expected assists),
 * progressive carries/passes, and PPDA-based pressing intensity from FBref.
 *
 * Supported competitions:
 *   EPL (9)
 *
 * Rate-limiting: 3 s inter-request delay, 6 h in-memory cache TTL.
 * FBref blocks rapid scrapers — the delay is mandatory.
 *
 * All data is season-level (2024-25). Per-90 rates are calculated from squad totals.
 */

const FBREF_BASE = 'https://fbref.com';

// FBref competition IDs (used in URL paths) — EPL only
const COMP_ID: Record<string, number> = {
  EPL: 9,
};

const CURRENT_SEASON = '2024-2025';

// ── Rate-limiting ──────────────────────────────────────────────────────────────
let lastFBrefRequest = 0;
const FBREF_DELAY_MS = 3200; // 3.2 s between requests

async function fbrefDelay(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastFBrefRequest;
  if (elapsed < FBREF_DELAY_MS) {
    await new Promise(res => setTimeout(res, FBREF_DELAY_MS - elapsed));
  }
  lastFBrefRequest = Date.now();
}

// ── Cloudflare block tracking ──────────────────────────────────────────────────
// Set to true when a Cloudflare WAF challenge page is detected.
// Cleared when a successful (non-challenge) response is received.
let _isFBrefBlocked = false;
let _cfBlockLoggedAt = 0;
const CF_BLOCK_LOG_COOLDOWN_MS = 60 * 60 * 1000; // log at most once per hour

/**
 * Returns true if the last FBref fetch attempt was blocked by a Cloudflare
 * WAF challenge. Used by the cron guard to skip DB overwrites.
 */
export function isFBrefCloudflareBlocked(): boolean {
  return _isFBrefBlocked;
}

async function fetchFBref(url: string): Promise<string | null> {
  await fbrefDelay();
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; PuntersForecastBot/1.0)',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      console.warn(`[FBREF] HTTP ${res.status} for ${url}`);
      return null;
    }
    const html = await res.text();

    // Detect Cloudflare WAF challenge page.
    // Trigger: page is tiny (<20 KB — real FBref pages are >100 KB)
    //          OR contains a challenge-specific marker string.
    // Using OR so a challenge page is caught even if it's unexpectedly larger,
    // and so pages with the marker are caught regardless of size.
    if (
      html.length < 20_000 ||
      html.includes('cf-chl') ||
      html.includes('cf_chl_opt') ||
      html.includes('Checking if the site connection is secure')
    ) {
      _isFBrefBlocked = true;
      const now = Date.now();
      if (now - _cfBlockLoggedAt > CF_BLOCK_LOG_COOLDOWN_MS) {
        console.error(
          `[FBREF] Cloudflare WAF challenge detected (${html.length} bytes) — ` +
          `FBref is blocking requests from this IP. Stats unavailable until block lifts. ` +
          `Understat xG fallback will be used for EPL features.`
        );
        _cfBlockLoggedAt = now;
      }
      return null;
    }

    // Successful real response — clear the block flag.
    _isFBrefBlocked = false;
    return html;
  } catch (err) {
    console.warn(`[FBREF] Fetch error for ${url}:`, err);
    return null;
  }
}

// ── In-memory cache (6 h TTL) ─────────────────────────────────────────────────
interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const statsCache = new Map<string, CacheEntry<FBrefSquadStats[]>>();
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

// Single-flight deduplication: prevents parallel callers from each kicking off
// their own expensive network fetch for the same league when the cache is cold.
// Once an in-flight promise is registered, all subsequent callers for the same
// key share the same Promise and resolve together.
const inFlightFetches = new Map<string, Promise<FBrefSquadStats[]>>();

function getCached(key: string): FBrefSquadStats[] | null {
  const entry = statsCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    statsCache.delete(key);
    return null;
  }
  return entry.data;
}

function setCache(key: string, data: FBrefSquadStats[]): void {
  statsCache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
}

// ── Data types ─────────────────────────────────────────────────────────────────

export interface FBrefSquadStats {
  teamName: string;
  league: string;

  // Shooting table (per 90 where applicable)
  npxGPer90: number | null;       // Non-penalty xG per 90
  npxGAPer90: number | null;      // Non-penalty xGA per 90 (opponent npxG)
  xAPer90: number | null;         // Expected assists per 90

  // Shooting quality
  shotsOnTargetPct: number | null; // Shots on target % (sot / sh * 100)
  goalsVsXg: number | null;        // Goals scored minus npxG (positive = overperforming xG)

  // Possession table
  progCarriesPer90: number | null;  // Progressive carries per 90
  progPassesPer90: number | null;   // Progressive passes per 90

  // Pressing table — PPDA proxy
  ppda: number | null;              // Passes allowed per defensive action (lower = more intense press)
  pressingIntensity: number | null; // Derived 0–10 score from PPDA (10 = elite press)
  pressureSuccessRate: number | null; // % of pressures that dispossess the opponent

  // Minutes played (used for per-90 calculations)
  minutesPlayed: number | null;

  gamesPlayed: number | null;
  fetchedAt: number;
}

// ── HTML parsing helpers ───────────────────────────────────────────────────────

/**
 * Extract a table from FBref HTML by its id attribute.
 * FBref wraps some tables in <!-- --> comments — strip first.
 */
function extractTable(html: string, tableId: string): string | null {
  // Remove comment wrappers around tables (FBref anti-scrape obfuscation)
  const uncommented = html.replace(/<!--([\s\S]*?)-->/g, (_, inner) => {
    if (inner.includes(`id="${tableId}"`)) return inner;
    return '';
  });

  const startIdx = uncommented.indexOf(`id="${tableId}"`);
  if (startIdx === -1) return null;

  // Find enclosing <table>
  const tableStart = uncommented.lastIndexOf('<table', startIdx);
  if (tableStart === -1) return null;

  let depth = 0;
  let pos = tableStart;
  while (pos < uncommented.length) {
    if (uncommented.startsWith('<table', pos)) { depth++; pos += 6; }
    else if (uncommented.startsWith('</table>', pos)) {
      depth--;
      if (depth === 0) return uncommented.slice(tableStart, pos + 8);
      pos += 8;
    } else {
      pos++;
    }
  }
  return null;
}

/**
 * Parse all <tr> rows from an HTML table string.
 * Returns an array of {[data-stat]: cellText} maps.
 */
function parseTableRows(tableHtml: string): Array<Record<string, string>> {
  const rows: Array<Record<string, string>> = [];

  // Split by <tr>
  const trParts = tableHtml.split(/<tr[\s>]/i);

  for (const trPart of trParts.slice(1)) {
    const row: Record<string, string> = {};

    // Match all <td> and <th> with data-stat
    const cellRegex = /<(?:td|th)[^>]*data-stat="([^"]+)"[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
    let match: RegExpExecArray | null;

    while ((match = cellRegex.exec(trPart)) !== null) {
      const stat = match[1];
      // Strip HTML tags from cell content
      const value = match[2].replace(/<[^>]+>/g, '').trim();
      row[stat] = value;
    }

    if (Object.keys(row).length > 2) {
      rows.push(row);
    }
  }

  return rows;
}

function toFloat(val: string | undefined): number | null {
  if (!val || val === '' || val === '-') return null;
  // Strip thousands separators (e.g. "3,420" → "3420") before parsing
  const cleaned = val.replace(/,/g, '');
  const n = parseFloat(cleaned);
  return isNaN(n) ? null : n;
}

function toInt(val: string | undefined): number | null {
  if (!val || val === '' || val === '-') return null;
  // Strip thousands separators (e.g. "3,420" → "3420") before parsing
  const cleaned = val.replace(/,/g, '');
  const n = parseInt(cleaned, 10);
  return isNaN(n) ? null : n;
}

// ── Per-table scrapers ─────────────────────────────────────────────────────────

interface ShootingRow {
  teamName: string;
  gamesPlayed: number | null;
  minutes: number | null;
  npxG: number | null;
  xA: number | null;
  goals: number | null;          // Total goals scored (for goalsVsXg computation)
  shotsTotal: number | null;     // Total shots (sh)
  shotsOnTarget: number | null;  // Shots on target (sot)
}

async function fetchShootingTable(compId: number, season: string): Promise<ShootingRow[]> {
  // FBref shooting URL: /en/comps/{id}/{season}/shooting/
  const url = `${FBREF_BASE}/en/comps/${compId}/${season}/shooting/`;
  const html = await fetchFBref(url);
  if (!html) return [];

  // FBref uses table ids like "stats_squads_shooting_for"
  const tableHtml = extractTable(html, 'stats_squads_shooting_for');
  if (!tableHtml) {
    console.warn(`[FBREF] No shooting table found at ${url}`);
    return [];
  }

  const rows = parseTableRows(tableHtml);
  const results: ShootingRow[] = [];

  for (const row of rows) {
    // Skip header/separator rows
    const team = row['team'] || row['squad'];
    if (!team || team === 'Squad' || team === '') continue;

    const shotsTotal = toInt(row['sh']) ?? toInt(row['shots']);
    const shotsOnTarget = toInt(row['sot']);
    results.push({
      teamName: team,
      gamesPlayed: toInt(row['games']),
      minutes: toInt(row['minutes']) ?? toInt(row['min']),
      npxG: toFloat(row['npxg']) ?? toFloat(row['np_xg']),
      xA: toFloat(row['xa']) ?? toFloat(row['xg_assist']),
      goals: toInt(row['gls']) ?? toInt(row['goals']),
      shotsTotal,
      shotsOnTarget,
    });
  }

  console.log(`[FBREF] Shooting table: ${results.length} teams from comp ${compId}`);
  return results;
}

interface ShootingAgainstRow {
  teamName: string;
  npxGA: number | null;
}

async function fetchShootingAgainstTable(compId: number, season: string): Promise<ShootingAgainstRow[]> {
  const url = `${FBREF_BASE}/en/comps/${compId}/${season}/shooting/`;
  const html = await fetchFBref(url);
  if (!html) return [];

  const tableHtml = extractTable(html, 'stats_squads_shooting_against');
  if (!tableHtml) return [];

  const rows = parseTableRows(tableHtml);
  const results: ShootingAgainstRow[] = [];

  for (const row of rows) {
    const team = row['team'] || row['squad'];
    if (!team || team === 'Squad' || team === '') continue;

    results.push({
      teamName: team,
      npxGA: toFloat(row['npxg']) ?? toFloat(row['np_xg']),
    });
  }

  return results;
}

interface PossessionRow {
  teamName: string;
  minutes: number | null;
  progCarries: number | null;
  progPasses: number | null;
}

async function fetchPossessionTable(compId: number, season: string): Promise<PossessionRow[]> {
  const url = `${FBREF_BASE}/en/comps/${compId}/${season}/possession/`;
  const html = await fetchFBref(url);
  if (!html) return [];

  const tableHtml = extractTable(html, 'stats_squads_possession');
  if (!tableHtml) {
    console.warn(`[FBREF] No possession table at ${url}`);
    return [];
  }

  const rows = parseTableRows(tableHtml);
  const results: PossessionRow[] = [];

  for (const row of rows) {
    const team = row['team'] || row['squad'];
    if (!team || team === 'Squad' || team === '') continue;

    results.push({
      teamName: team,
      minutes: toInt(row['minutes']) ?? toInt(row['min']),
      progCarries: toInt(row['prog_carries']) ?? toInt(row['carries_prog']),
      progPasses: toInt(row['prog_passes']) ?? toInt(row['passes_prog']),
    });
  }

  console.log(`[FBREF] Possession table: ${results.length} teams from comp ${compId}`);
  return results;
}

interface MiscRow {
  teamName: string;
  ppa: number | null;              // Passes allowed per defensive action (used as PPDA proxy)
  pressureSuccessRate: number | null; // % of pressures that win the ball (press_succ / presses * 100)
}

async function fetchMiscTable(compId: number, season: string): Promise<MiscRow[]> {
  const url = `${FBREF_BASE}/en/comps/${compId}/${season}/misc/`;
  const html = await fetchFBref(url);
  if (!html) return [];

  // Try pressing table first, then misc
  let tableHtml = extractTable(html, 'stats_squads_misc');
  if (!tableHtml) tableHtml = extractTable(html, 'stats_squads_defense');
  if (!tableHtml) return [];

  const rows = parseTableRows(tableHtml);
  const results: MiscRow[] = [];

  for (const row of rows) {
    const team = row['team'] || row['squad'];
    if (!team || team === 'Squad' || team === '') continue;

    // FBref misc table has 'ppa' = passes per press action (a PPDA proxy)
    // 'press_succ' = successful pressures, 'press' = total pressures
    const presses = toFloat(row['press']) ?? toFloat(row['pressures']);
    const pressSucc = toFloat(row['press_succ']) ?? toFloat(row['pressures_succ']);
    const pressureSuccessRate = (presses !== null && pressSucc !== null && presses > 0)
      ? Math.round((pressSucc / presses) * 1000) / 10
      : toFloat(row['press_succ_pct']) ?? toFloat(row['pressures_succ_pct']);

    results.push({
      teamName: team,
      ppa: toFloat(row['ppa']) ?? toFloat(row['ppda']),
      pressureSuccessRate,
    });
  }

  return results;
}

// ── PPDA to pressing intensity conversion ─────────────────────────────────────
// PPDA (passes per defensive action): lower = more aggressive pressing
// FBref "ppa" is equivalent. Typical range: 5 (elite press) to 15+ (passive)
// We map it to 0–10 scale: ppa=5 → 10, ppa=15 → 0

function ppdaToPressingIntensity(ppda: number | null): number | null {
  if (ppda === null) return null;
  // Map PPDA → pressing intensity score 0–10 (higher = more intense press)
  // Formula: score = clamp(10 - (ppda - 5) * (10/15), 0, 10)
  // Calibration: PPDA=5 → 10 (elite press), PPDA=10 → ~6.7, PPDA=20 → 0
  return Math.round(Math.max(0, Math.min(10, 10 - (ppda - 5) * (10 / 15))) * 10) / 10;
}

// ── Team name normalisation ────────────────────────────────────────────────────
// FBref team names (English or local) → our internal team names
// These mappings handle common discrepancies
const FBREF_NAME_MAP: Record<string, string> = {
  // EPL
  'Manchester City': 'Man City',
  'Manchester Utd': 'Man United',
  'Manchester United': 'Man United',
  'Newcastle Utd': 'Newcastle',
  'Tottenham': 'Tottenham Hotspur',
  'Spurs': 'Tottenham Hotspur',
  'Nott\'m Forest': 'Nottingham Forest',
  'Wolverhampton Wanderers': 'Wolves',
  // Non-EPL competitions (La Liga / Bundesliga / Serie A / Ligue 1) removed
  // alongside the deletion of MLS / Bundesliga / La Liga / UCL from the
  // platform. Only EPL is supported by FBref fetchers now.
};

function normaliseName(fbrefName: string): string {
  return FBREF_NAME_MAP[fbrefName] ?? fbrefName;
}

// ── Main fetch function: merge all tables for a league ─────────────────────────

async function fetchLeagueStats(league: string): Promise<FBrefSquadStats[]> {
  const cacheKey = `${league}:${CURRENT_SEASON}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  // Single-flight deduplication: if a fetch for this league is already in-flight
  // (e.g. two concurrent v1 API calls hit a cold cache), share the same Promise
  // rather than launching a second sequential batch of 4 HTTP requests.
  const inflight = inFlightFetches.get(cacheKey);
  if (inflight) {
    console.log(`[FBREF] ${league}: awaiting in-flight fetch (dedup)`);
    return inflight;
  }

  const compId = COMP_ID[league];
  if (!compId) {
    console.warn(`[FBREF] Unsupported league: ${league}`);
    return [];
  }

  console.log(`[FBREF] Fetching ${league} (comp ${compId}) stats for ${CURRENT_SEASON}...`);

  // Wrap the actual network work in a single-flight promise so concurrent
  // callers (e.g. parallel v1 API requests for EPL) don't each spawn their
  // own 4-request batch.
  const fetchPromise = (async (): Promise<FBrefSquadStats[]> => {
    try {
      // Fetch all tables SEQUENTIALLY to respect the 3.2 s inter-request rate limit.
      // Promise.allSettled would cause concurrent fetches that breach the strict FBref delay.
      let shooting: Awaited<ReturnType<typeof fetchShootingTable>> = [];
      let shootingAgainst: Awaited<ReturnType<typeof fetchShootingAgainstTable>> = [];
      let possession: Awaited<ReturnType<typeof fetchPossessionTable>> = [];
      let misc: Awaited<ReturnType<typeof fetchMiscTable>> = [];
      try { shooting = await fetchShootingTable(compId, CURRENT_SEASON); } catch { /* handled below */ }
      try { shootingAgainst = await fetchShootingAgainstTable(compId, CURRENT_SEASON); } catch { /* handled below */ }
      try { possession = await fetchPossessionTable(compId, CURRENT_SEASON); } catch { /* handled below */ }
      try { misc = await fetchMiscTable(compId, CURRENT_SEASON); } catch { /* handled below */ }

      // Index lookup maps
      const againstMap = new Map(shootingAgainst.map(r => [r.teamName, r]));
      const possMap = new Map(possession.map(r => [r.teamName, r]));
      const miscMap = new Map(misc.map(r => [r.teamName, r]));

      const results: FBrefSquadStats[] = [];
      const now = Date.now();

      for (const sh of shooting) {
        const minutes = sh.minutes ?? 0;
        const per90 = minutes > 0 ? (90 / minutes) : null;

        const ag = againstMap.get(sh.teamName);
        const poss = possMap.get(sh.teamName);
        const miscRow = miscMap.get(sh.teamName);

        const npxGPer90 = (per90 !== null && sh.npxG !== null)
          ? Math.round(sh.npxG * per90 * 100) / 100 : null;
        const xAPer90 = (per90 !== null && sh.xA !== null)
          ? Math.round(sh.xA * per90 * 100) / 100 : null;
        const npxGAPer90 = (per90 !== null && ag?.npxGA !== null && ag?.npxGA !== undefined)
          ? Math.round(ag.npxGA * per90 * 100) / 100 : null;

        const possMin = poss?.minutes ?? minutes;
        const possPer90 = possMin > 0 ? (90 / possMin) : per90;
        const progCarriesPer90 = (possPer90 !== null && poss?.progCarries !== null && poss?.progCarries !== undefined)
          ? Math.round(poss.progCarries * possPer90 * 10) / 10 : null;
        const progPassesPer90 = (possPer90 !== null && poss?.progPasses !== null && poss?.progPasses !== undefined)
          ? Math.round(poss.progPasses * possPer90 * 10) / 10 : null;

        const ppda = miscRow?.ppa ?? null;
        const pressingIntensity = ppdaToPressingIntensity(ppda);
        const pressureSuccessRate = miscRow?.pressureSuccessRate ?? null;

        // Shots on target % — (shotsOnTarget / shotsTotal) * 100, rounded to 1dp
        const shotsOnTargetPct = (sh.shotsTotal !== null && sh.shotsTotal > 0 && sh.shotsOnTarget !== null)
          ? Math.round((sh.shotsOnTarget / sh.shotsTotal) * 1000) / 10
          : null;

        // Goals vs xG — how many more goals the team scored than their npxG predicted
        const goalsVsXg = (sh.goals !== null && sh.npxG !== null)
          ? Math.round((sh.goals - sh.npxG) * 100) / 100
          : null;

        results.push({
          teamName: normaliseName(sh.teamName),
          league,
          npxGPer90,
          npxGAPer90,
          xAPer90,
          progCarriesPer90,
          progPassesPer90,
          ppda,
          pressingIntensity,
          pressureSuccessRate,
          shotsOnTargetPct,
          goalsVsXg,
          minutesPlayed: minutes > 0 ? minutes : null,
          gamesPlayed: sh.gamesPlayed,
          fetchedAt: now,
        });
      }

      console.log(`[FBREF] ${league}: merged ${results.length} team records`);
      setCache(cacheKey, results);
      return results;
    } finally {
      // Always clean up the in-flight slot so future callers after expiry get a fresh fetch
      inFlightFetches.delete(cacheKey);
    }
  })();

  inFlightFetches.set(cacheKey, fetchPromise);
  return fetchPromise;
}

// ── Public API ─────────────────────────────────────────────────────────────────

/**
 * Get FBref advanced stats for a specific team in a league.
 * Returns null if the team is not found or data is unavailable.
 */
export async function getFBrefTeamStats(
  teamName: string,
  league: string,
): Promise<FBrefSquadStats | null> {
  const allStats = await fetchLeagueStats(league).catch(err => {
    console.warn(`[FBREF] League fetch failed for ${league}:`, err);
    return [] as FBrefSquadStats[];
  });

  if (allStats.length === 0) return null;

  const needle = teamName.toLowerCase().replace(/\s+/g, ' ').trim();

  // Exact match first
  let found = allStats.find(s =>
    s.teamName.toLowerCase() === needle
  );

  // Partial match fallback
  if (!found) {
    found = allStats.find(s =>
      s.teamName.toLowerCase().includes(needle) ||
      needle.includes(s.teamName.toLowerCase())
    );
  }

  return found ?? null;
}

/**
 * Load FBref stats from the persisted `fbref_team_stats` DB table for a
 * single team by name.  Used as a fallback when the live scrape is blocked
 * (Cloudflare WAF) or the in-memory cache is cold after a server restart.
 *
 * Critically, `fetchedAt` is set to the DB row's `fbref_fetched_at` value
 * (not `Date.now()`), so the 14-day staleness check in analytics-engine /
 * feature-extraction correctly routes through to the Understat fallback when
 * the DB row itself is old.
 */
async function loadFBrefTeamFromDB(
  teamName: string,
  league: string,
): Promise<FBrefSquadStats | null> {
  try {
    const { db } = await import('../db');
    const { fbrefTeamStats, teams: teamsTable } = await import('@shared/schema');
    const { eq, and } = await import('drizzle-orm');
    const CURRENT_SEASON_KEY = CURRENT_SEASON.replace('/', '-');

    const allTeams = await db.select({ id: teamsTable.id, name: teamsTable.name })
      .from(teamsTable)
      .where(eq(teamsTable.league, league));

    const needle = teamName.toLowerCase().replace(/\s+/g, ' ').trim();
    const matched = allTeams.find(t => t.name.toLowerCase() === needle)
      ?? allTeams.find(t =>
        t.name.toLowerCase().includes(needle) ||
        needle.includes(t.name.toLowerCase())
      );

    if (!matched) return null;

    const [row] = await db.select()
      .from(fbrefTeamStats)
      .where(and(
        eq(fbrefTeamStats.teamId, matched.id),
        eq(fbrefTeamStats.league, league),
        eq(fbrefTeamStats.season, CURRENT_SEASON_KEY),
      ))
      .limit(1);

    if (!row) return null;

    return {
      teamName: matched.name,
      league,
      npxGPer90: row.npxGPer90,
      npxGAPer90: row.npxGAPer90,
      xAPer90: row.xAPer90,
      progCarriesPer90: row.progCarriesPer90,
      progPassesPer90: row.progPassesPer90,
      ppda: row.ppda,
      pressingIntensity: row.pressingIntensity,
      pressureSuccessRate: row.pressureSuccessRate,
      shotsOnTargetPct: row.shotsOnTargetPct,
      goalsVsXg: row.goalsVsXg,
      minutesPlayed: row.minutesPlayed,
      gamesPlayed: row.gamesPlayed,
      // Use DB fbref_fetched_at so the 14-day staleness check is anchored to
      // the real scrape date, not the current server clock.
      fetchedAt: row.fbrefFetchedAt ? new Date(row.fbrefFetchedAt).getTime() : 0,
    };
  } catch (err) {
    console.warn('[FBREF] DB fallback load failed for', teamName, ':', err);
    return null;
  }
}

/**
 * Get FBref stats for both teams in a match.
 * Only fetches the league table once (shared cache hit).
 *
 * When the live scrape cache is empty (e.g. Cloudflare WAF active or cold
 * start), falls back to the last persisted rows in `fbref_team_stats` with
 * `fetchedAt` set to the DB `fbref_fetched_at` timestamp so downstream
 * staleness checks remain accurate.
 */
export async function getFBrefMatchStats(
  homeTeamName: string,
  awayTeamName: string,
  league: string,
): Promise<{ home: FBrefSquadStats | null; away: FBrefSquadStats | null }> {
  const allStats = await fetchLeagueStats(league).catch(() => [] as FBrefSquadStats[]);

  const find = (name: string) => {
    const needle = name.toLowerCase().replace(/\s+/g, ' ').trim();
    return allStats.find(s => s.teamName.toLowerCase() === needle)
      ?? allStats.find(s =>
        s.teamName.toLowerCase().includes(needle) ||
        needle.includes(s.teamName.toLowerCase())
      ) ?? null;
  };

  const homeResult = find(homeTeamName);
  const awayResult = find(awayTeamName);

  // Both found in live/cache — fast path.
  if (homeResult && awayResult) {
    return { home: homeResult, away: awayResult };
  }

  // At least one team is missing from the live cache (Cloudflare block or
  // scrape failure).  Attempt DB fallback for missing team(s) only; teams
  // already found from the live cache keep their fresh fetchedAt timestamp.
  const [homeDb, awayDb] = await Promise.all([
    homeResult ? Promise.resolve(null) : loadFBrefTeamFromDB(homeTeamName, league),
    awayResult ? Promise.resolve(null) : loadFBrefTeamFromDB(awayTeamName, league),
  ]);

  const home = homeResult ?? homeDb;
  const away = awayResult ?? awayDb;

  if (homeDb || awayDb) {
    console.log(
      `[FBREF] DB fallback: ${homeTeamName} vs ${awayTeamName} — ` +
      `home=${home ? (homeDb ? 'DB' : 'live') : 'missing'}, ` +
      `away=${away ? (awayDb ? 'DB' : 'live') : 'missing'} ` +
      `(home fetchedAt: ${home?.fetchedAt ? new Date(home.fetchedAt).toISOString() : 'n/a'})`,
    );
  }

  return { home, away };
}

/**
 * Format FBref advanced stats for injection into AI prediction prompt.
 */
export function formatFBrefForPrompt(
  homeStats: FBrefSquadStats | null,
  awayStats: FBrefSquadStats | null,
  homeTeamName: string,
  awayTeamName: string,
): string {
  if (!homeStats && !awayStats) return '';

  const fmt = (n: number | null, d = 2): string =>
    n !== null ? n.toFixed(d) : 'n/a';

  const pressLabel = (ppda: number | null): string => {
    if (ppda === null) return '';
    if (ppda <= 7) return ' [ELITE HIGH PRESS]';
    if (ppda <= 9) return ' [ACTIVE PRESS]';
    if (ppda <= 11) return ' [MID BLOCK]';
    return ' [DEEP DEFENCE / LOW PRESS]';
  };

  let out = `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 FBREF ADVANCED STATS (npxG, xA, Progressive Play, PPDA)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
npxG = non-penalty expected goals per 90 | xA = expected assists per 90
Progressive plays = carries+passes that move ball toward goal
PPDA = passes allowed per defensive action (lower = more intense pressing)`;

  if (homeStats) {
    out += `

${homeTeamName} (HOME):
  npxG/90: ${fmt(homeStats.npxGPer90)} | npxGA/90: ${fmt(homeStats.npxGAPer90)} | xA/90: ${fmt(homeStats.xAPer90)}
  Progressive Carries/90: ${fmt(homeStats.progCarriesPer90, 1)} | Progressive Passes/90: ${fmt(homeStats.progPassesPer90, 1)}
  PPDA (pressing): ${fmt(homeStats.ppda, 1)}${pressLabel(homeStats.ppda)}`;
  }

  if (awayStats) {
    out += `

${awayTeamName} (AWAY):
  npxG/90: ${fmt(awayStats.npxGPer90)} | npxGA/90: ${fmt(awayStats.npxGAPer90)} | xA/90: ${fmt(awayStats.xAPer90)}
  Progressive Carries/90: ${fmt(awayStats.progCarriesPer90, 1)} | Progressive Passes/90: ${fmt(awayStats.progPassesPer90, 1)}
  PPDA (pressing): ${fmt(awayStats.ppda, 1)}${pressLabel(awayStats.ppda)}`;
  }

  if (homeStats && awayStats) {
    const npxgEdge = (homeStats.npxGPer90 ?? 0) - (awayStats.npxGAPer90 ?? 0);
    const awayNpxgEdge = (awayStats.npxGPer90 ?? 0) - (homeStats.npxGAPer90 ?? 0);
    const progEdge = ((homeStats.progCarriesPer90 ?? 0) + (homeStats.progPassesPer90 ?? 0))
                   - ((awayStats.progCarriesPer90 ?? 0) + (awayStats.progPassesPer90 ?? 0));
    const pressDiff = (awayStats.ppda ?? 10) - (homeStats.ppda ?? 10); // positive = home presses harder

    out += `

ADVANCED MATCHUP EDGE:
  ${homeTeamName} npxG (${fmt(homeStats.npxGPer90)}) vs ${awayTeamName} npxGA (${fmt(awayStats.npxGAPer90)}) → Net: ${npxgEdge >= 0 ? '+' : ''}${npxgEdge.toFixed(2)} ${Math.abs(npxgEdge) > 0.10 ? (npxgEdge > 0 ? `(${homeTeamName} ATTACKING EDGE)` : `(${awayTeamName} DEFENSIVE EDGE)`) : '(EVEN)'}
  ${awayTeamName} npxG (${fmt(awayStats.npxGPer90)}) vs ${homeTeamName} npxGA (${fmt(homeStats.npxGAPer90)}) → Net: ${awayNpxgEdge >= 0 ? '+' : ''}${awayNpxgEdge.toFixed(2)} ${Math.abs(awayNpxgEdge) > 0.10 ? (awayNpxgEdge > 0 ? `(${awayTeamName} ATTACKING EDGE)` : `(${homeTeamName} DEFENSIVE EDGE)`) : '(EVEN)'}
  Progressive play edge: ${Math.abs(progEdge) < 5 ? 'Even' : progEdge > 0 ? `${homeTeamName} more direct (+${progEdge.toFixed(0)})` : `${awayTeamName} more direct (+${(-progEdge).toFixed(0)})`}
  Pressing intensity: ${Math.abs(pressDiff) < 0.5 ? 'Similar press levels' : pressDiff > 0 ? `${homeTeamName} presses harder (PPDA ${fmt(homeStats.ppda, 1)} vs ${fmt(awayStats.ppda, 1)})` : `${awayTeamName} presses harder (PPDA ${fmt(awayStats.ppda, 1)} vs ${fmt(homeStats.ppda, 1)})`}`;
  }

  out += `\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`;
  return out;
}

/**
 * Derive a pressing intensity score (0–10) from PPDA.
 * Used by ML feature extraction.
 * Lower PPDA = more intense pressing = higher score.
 * Delegates to the private `ppdaToPressingIntensity` formula.
 */
export function ppdaToPressingScore(ppda: number | null): number | null {
  return ppdaToPressingIntensity(ppda);
}

/**
 * FBref leagues supported by this service (league IDs that have COMP_ID entries)
 */
export const FBREF_SUPPORTED_LEAGUES = Object.keys(COMP_ID);

/**
 * Returns true if FBref data is available for this league.
 */
export function hasFBrefData(league: string): boolean {
  return league in COMP_ID;
}

/**
 * Proactively warm the FBref stats cache for all supported leagues
 * and persist the results to the fbref_team_stats DB table.
 *
 * Called by the daily cron job at 07:00 UTC. The 6h in-memory cache prevents
 * redundant network requests if the cache was already populated today.
 *
 * Uses fuzzy team name matching against the DB teams table so that small
 * name discrepancies (e.g. "Man Utd" vs "Manchester United") are resolved.
 */
export async function refreshFBrefCache(): Promise<void> {
  const { db } = await import('../db');
  const { teams: teamsTable, fbrefTeamStats } = await import('@shared/schema');

  const CURRENT_SEASON_KEY = CURRENT_SEASON.replace('/', '-');
  const leagues = Object.keys(COMP_ID);

  for (const league of leagues) {
    try {
      const stats = await fetchLeagueStats(league);
      if (!stats.length) {
        if (_isFBrefBlocked) {
          console.warn(
            `[FBREF] refreshFBrefCache: Cloudflare block active for ${league} — ` +
            `DB NOT updated (preserving existing rows). Understat xG fallback is active.`
          );
        } else {
          console.log(`[FBREF] No stats returned for ${league} — skipping DB upsert`);
        }
        continue;
      }
      console.log(`[FBREF] Persisting ${stats.length} team records for ${league}...`);

      // Load all teams from DB for this league (or all teams if league not filterable)
      const allTeams = await db.select({ id: teamsTable.id, name: teamsTable.name })
        .from(teamsTable);

      let upserted = 0;
      let unmatched = 0;

      for (const stat of stats) {
        // Fuzzy match: exact → startsWith → includes
        const needle = stat.teamName.toLowerCase().trim();
        let matched = allTeams.find(t => t.name.toLowerCase().trim() === needle)
          ?? allTeams.find(t =>
            t.name.toLowerCase().includes(needle) ||
            needle.includes(t.name.toLowerCase())
          );

        if (!matched) {
          // Normalise common abbreviations and try again
          const normalised = needle
            .replace(/\bman\b/g, 'manchester')
            .replace(/\bspurs\b/g, 'tottenham')
            .replace(/\bwolverhampton\b/g, 'wolves')
            .replace(/\batletico\b/g, 'atlético');
          matched = allTeams.find(t =>
            t.name.toLowerCase().includes(normalised) ||
            normalised.includes(t.name.toLowerCase())
          );
        }

        if (!matched) {
          console.warn(`[FBREF] Could not match team "${stat.teamName}" to DB teams table`);
          unmatched++;
          continue;
        }

        try {
          await db.insert(fbrefTeamStats).values({
            teamId: matched.id,
            league,
            season: CURRENT_SEASON_KEY,
            npxGPer90: stat.npxGPer90,
            npxGAPer90: stat.npxGAPer90,
            xAPer90: stat.xAPer90,
            progCarriesPer90: stat.progCarriesPer90,
            progPassesPer90: stat.progPassesPer90,
            ppda: stat.ppda,
            pressingIntensity: stat.pressingIntensity,
            pressureSuccessRate: stat.pressureSuccessRate,
            shotsOnTargetPct: stat.shotsOnTargetPct,
            goalsVsXg: stat.goalsVsXg,
            gamesPlayed: stat.gamesPlayed,
            minutesPlayed: stat.minutesPlayed,
          }).onConflictDoUpdate({
            target: [fbrefTeamStats.teamId, fbrefTeamStats.league, fbrefTeamStats.season],
            set: {
              npxGPer90: stat.npxGPer90,
              npxGAPer90: stat.npxGAPer90,
              xAPer90: stat.xAPer90,
              progCarriesPer90: stat.progCarriesPer90,
              progPassesPer90: stat.progPassesPer90,
              ppda: stat.ppda,
              pressingIntensity: stat.pressingIntensity,
              pressureSuccessRate: stat.pressureSuccessRate,
              shotsOnTargetPct: stat.shotsOnTargetPct,
              goalsVsXg: stat.goalsVsXg,
              gamesPlayed: stat.gamesPlayed,
              minutesPlayed: stat.minutesPlayed,
              fbrefFetchedAt: new Date(),
            },
          });
          upserted++;

          // Seed tactical memories from FBref stats (isBackfilled=true, no match source required)
          try {
            const { seedFBrefMemories } = await import('./team-memory-extraction');
            const { teamPerformanceMemory } = await import('@shared/schema');
            const { eq, and } = await import('drizzle-orm');
            const memories = seedFBrefMemories(matched.id, stat);
            if (memories.length > 0) {
              // Clear previous FBref-seeded memories for this team before re-inserting
              await db.delete(teamPerformanceMemory).where(
                and(
                  eq(teamPerformanceMemory.teamId, matched.id),
                  eq(teamPerformanceMemory.league, league),
                  eq(teamPerformanceMemory.isBackfilled, true)
                )
              );
              for (const mem of memories) {
                await db.insert(teamPerformanceMemory).values({
                  teamId: mem.teamId,
                  matchId: null,
                  league,
                  memoryType: mem.memoryType,
                  category: mem.category,
                  insight: mem.insight,
                  context: mem.context,
                  timesValidated: 0,
                  timesInvalidated: 0,
                  confidenceScore: 0.5,
                  avgOpponentStrength: 0.5,
                  bayesianReliability: 0.5,
                  reliabilityAlpha: 2.0,
                  reliabilityBeta: 2.0,
                  lastSeenAt: new Date(),
                  isBackfilled: true,
                });
              }
              console.log(`[FBREF] Seeded ${memories.length} tactical memories for ${stat.teamName}`);
            }
          } catch (memErr) {
            console.warn(`[FBREF] Memory seeding failed for ${stat.teamName}:`, memErr);
          }
        } catch (upsertErr) {
          console.error(`[FBREF] DB upsert failed for ${stat.teamName} (${league}):`, upsertErr);
        }
      }

      console.log(`[FBREF] ${league}: ${upserted} upserted, ${unmatched} unmatched team names`);
    } catch (err) {
      console.error(`[FBREF] Cache/DB refresh failed for ${league}:`, err);
    }
  }
}
