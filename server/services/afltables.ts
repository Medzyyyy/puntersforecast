/**
 * afltables.com scraper service
 * Provides quarter-by-quarter match scoring and per-game player stats for AFL matches.
 * Squiggle handles tips/standings; afltables adds game stats.
 *
 * Page structure verified against live site (April 2026):
 * - Team allgames page: year sections use <a name="YEAR"> anchors
 * - Table columns: Rnd/link | T(H/A) | Opponent | OurScoring | F | OppScoring | A | R | M | W-D-L | Venue | Crowd | Date
 * - Scoring format: cumulative "G.B G.B G.B G.B" per quarter
 * - Game stats page: single-line HTML; player tables found by KI/DI header; zero values shown as &nbsp;
 */

import * as cheerio from 'cheerio';

const AFLTABLES_BASE = 'https://afltables.com/afl';
const USER_AGENT = 'SportsPredictionApp/1.0 (contact@app.com)';

// ── In-memory cache ─────────────────────────────────────────────────────────
const cache = new Map<string, { data: any; expiry: number }>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (entry && Date.now() < entry.expiry) return entry.data as T;
  return null;
}

function setCached<T>(key: string, data: T, ttlMs: number): void {
  cache.set(key, { data, expiry: Date.now() + ttlMs });
}

async function aflFetch(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept': 'text/html,application/xhtml+xml',
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`afltables fetch error ${res.status}: ${url}`);
  return res.text();
}

// ── Team slug mapping ────────────────────────────────────────────────────────
const TEAM_SLUG_MAP: Record<string, string> = {
  'Adelaide Crows': 'adelaide',
  Adelaide: 'adelaide',
  'Brisbane Lions': 'brisbane_lions',
  Brisbane: 'brisbane_lions',
  Carlton: 'carlton',
  Collingwood: 'collingwood',
  Essendon: 'essendon',
  Fremantle: 'fremantle',
  Geelong: 'geelong',
  'Geelong Cats': 'geelong',
  'Gold Coast Suns': 'gold_coast',
  'Gold Coast': 'gold_coast',
  'GWS Giants': 'gws',
  'Greater Western Sydney': 'gws',
  Hawthorn: 'hawthorn',
  Melbourne: 'melbourne',
  'North Melbourne': 'north_melbourne',
  'Port Adelaide': 'port_adelaide',
  Richmond: 'richmond',
  'St Kilda': 'st_kilda',
  Sydney: 'sydney',
  'Sydney Swans': 'sydney',
  'West Coast Eagles': 'west_coast',
  'West Coast': 'west_coast',
  'Western Bulldogs': 'western_bulldogs',
  Bulldogs: 'western_bulldogs',
};

function getTeamSlug(teamName: string): string | null {
  if (!teamName) return null;
  if (TEAM_SLUG_MAP[teamName]) return TEAM_SLUG_MAP[teamName];
  const lower = teamName.toLowerCase();
  for (const [name, slug] of Object.entries(TEAM_SLUG_MAP)) {
    if (lower.includes(name.toLowerCase()) || name.toLowerCase().includes(lower)) {
      return slug;
    }
  }
  return null;
}

// ── Types ────────────────────────────────────────────────────────────────────

export interface AFLGameRow {
  round: string;
  date: string;
  isHome: boolean;
  opponent: string;
  venue: string;
  crowd: number | null;
  ourFinalScore: number | null;
  oppFinalScore: number | null;
  result: 'W' | 'L' | 'D' | null;
  margin: number | null;
  gameUrl: string | null;
}

export interface AFLPlayerStat {
  number: number | null;
  name: string;
  kicks: number;
  marks: number;
  handballs: number;
  disposals: number;
  goals: number;
  behinds: number;
  hitOuts: number;
  tackles: number;
}

export interface AFLGameStats {
  homeTeam: string;
  awayTeam: string;
  quarters: {
    home: (number | null)[];
    away: (number | null)[];
  };
  homePlayerStats: AFLPlayerStat[];
  awayPlayerStats: AFLPlayerStat[];
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Parse "G.B.Total" AFL score format, returning the total points integer. */
function parseAFLScoreCell(text: string): number | null {
  // Format: "3.3.21" or "3.3.<b>21</b>" → total is the last number
  const m = text.match(/(\d+)\s*$/);
  if (m) return parseInt(m[1], 10);
  return null;
}

/** Convert cheerio text() where &nbsp; → 0, number string → number */
function cellInt($: ReturnType<typeof cheerio.load>, el: any): number {
  const text = $(el).text().trim().replace(/\u00a0/g, '').replace(/&nbsp;/g, '');
  if (!text) return 0;
  return parseInt(text, 10) || 0;
}

// ── Team allgames scraper ────────────────────────────────────────────────────

/**
 * Find a specific game's stats page URL from the team allgames page.
 * Returns the absolute game stats URL, or null if not found.
 */
export async function findAFLGameUrl(
  homeTeamName: string,
  awayTeamName: string,
  matchDateStr: string,
  year: number
): Promise<string | null> {
  const cacheKey = `game_url_${homeTeamName}_vs_${awayTeamName}_${year}_${matchDateStr.slice(0, 10)}`;
  const cached = getCached<string | null>(cacheKey);
  if (cached !== undefined && cached !== null) return cached;

  const slug = getTeamSlug(homeTeamName);
  if (!slug) {
    console.warn(`[AFLTABLES] Unknown team slug for: ${homeTeamName}`);
    return null;
  }

  const url = `${AFLTABLES_BASE}/teams/${slug}/allgames.html`;
  try {
    const html = await aflFetch(url);
    const $ = cheerio.load(html);

    const targetDate = new Date(matchDateStr);
    const targetYear = String(year);

    // Find the <a name="YEAR"> anchor, then get the next sibling table
    let gameUrl: string | null = null;

    $(`a[name="${targetYear}"]`).each((_i, anchorEl) => {
      // The table immediately follows the anchor
      const table = $(anchorEl).next('table');
      if (!table.length) return;

      table.find('tr').each((_r, row) => {
        if (gameUrl) return; // Already found

        const cells = $(row).find('td');
        if (cells.length < 12) return;

        const homeAway = $(cells[1]).text().trim();
        if (homeAway !== 'H') return; // Home team only (we're searching from home team's perspective)

        const opponent = $(cells[2]).text().trim();
        const awaySlug = getTeamSlug(awayTeamName);
        const oppSlug = getTeamSlug(opponent);
        const nameMatch =
          opponent.toLowerCase().includes(awayTeamName.toLowerCase().split(' ').pop()!) ||
          awayTeamName.toLowerCase().includes(opponent.toLowerCase().split(' ').pop()!) ||
          (awaySlug && oppSlug && awaySlug === oppSlug);

        if (!nameMatch) return;

        // Check date within ±4 days
        const dateStr = $(cells[12]).text().trim();
        const rowDate = parseAFLTableDate(dateStr, year);
        if (rowDate) {
          const diff = Math.abs(rowDate.getTime() - targetDate.getTime());
          if (diff > 5 * 24 * 60 * 60 * 1000) return; // >5 days away — wrong game
        }

        // Game URL is in the first cell as an <a href>
        // href is like ../../stats/games/2026/091020260406.html
        // Base URL is https://afltables.com/afl/teams/{slug}/allgames.html
        // ../../ from that resolves to https://afltables.com/afl/
        const linkEl = $(cells[0]).find('a[href]').first();
        if (linkEl.length) {
          const href = linkEl.attr('href') || '';
          if (href.startsWith('../../')) {
            // ../../stats/games/... → https://afltables.com/afl/stats/games/...
            gameUrl = `${AFLTABLES_BASE}/${href.replace('../../', '')}`;
          } else if (href.startsWith('../')) {
            gameUrl = `${AFLTABLES_BASE}/teams/${href.replace('../', '')}`;
          } else if (href.startsWith('/')) {
            gameUrl = `https://afltables.com${href}`;
          }
        }
      });
    });

    setCached(cacheKey, gameUrl, 60 * 60 * 1000);
    return gameUrl;
  } catch (err) {
    console.error(`[AFLTABLES] findAFLGameUrl error for ${homeTeamName} vs ${awayTeamName}:`, err);
    return null;
  }
}

/** Parse afltables date strings like "Mon 06-Apr-2026 3:15 PM" */
function parseAFLTableDate(dateStr: string, year: number): Date | null {
  try {
    const m = dateStr.match(/(\d{1,2})-([A-Za-z]{3})-(\d{4})/);
    if (m) return new Date(`${m[2]} ${m[1]} ${m[3]}`);
    const m2 = dateStr.match(/(\d{1,2})-([A-Za-z]{3})/);
    if (m2) return new Date(`${m2[2]} ${m2[1]} ${year}`);
    return null;
  } catch {
    return null;
  }
}

// ── Game stats scraper ───────────────────────────────────────────────────────

/**
 * Fetch quarter-by-quarter scores and player stats from an afltables game page.
 * The game stats page serves all content as static HTML (albeit on a single long line).
 */
export async function getAFLGamePlayerStats(gameUrl: string): Promise<AFLGameStats | null> {
  const cacheKey = `game_stats_${gameUrl}`;
  const cached = getCached<AFLGameStats | null>(cacheKey);
  if (cached !== undefined && cached !== null) return cached;

  try {
    const html = await aflFetch(gameUrl);
    const $ = cheerio.load(html);

    // ── Team names from title ──────────────────────────────────────────────
    const title = $('title').text();
    let homeTeam = '';
    let awayTeam = '';
    const titleMatch = title.match(/AFL Tables - (.+?) v (.+?) -/);
    if (titleMatch) {
      homeTeam = titleMatch[1].trim();
      awayTeam = titleMatch[2].trim();
    }

    // ── Quarter scores from score summary table ────────────────────────────
    // The top score table has rows: [homeTeam] [Q1_cumul] [Q2_cumul] [Q3_cumul] [Q4_cumul]
    // Score cells are "G.B.<b>total</b>" format
    const quarterHome: (number | null)[] = [null, null, null, null];
    const quarterAway: (number | null)[] = [null, null, null, null];
    let homeTeamRowFound = false;
    let awayTeamRowFound = false;

    $('table').each((_i, tbl) => {
      // Look for the score table — it has 6 rows and the second/third have team names
      const rows = $(tbl).find('tr');
      if (rows.length < 3) return;

      let scannedHome = false;
      let scannedAway = false;

      rows.each((_r, row) => {
        const cells = $(row).find('td');
        if (cells.length < 5) return;

        const firstCellText = $(cells[0]).text().trim();
        // Skip header/margin/scores rows
        if (['Qrt margin', 'Qrt scores', 'Field umpires'].some(s => firstCellText.includes(s))) return;

        // Check if this row has AFL score cells (format: digits.digits.digits)
        const cell1Text = $(cells[1]).text().trim();
        if (!/^\d+\.\d+\.\d+$/.test(cell1Text.replace(/<[^>]+>/g, ''))) return;

        // Parse cumulative quarter totals
        const cumuls: number[] = [];
        for (let c = 1; c <= 4; c++) {
          const cellText = $(cells[c]).text().trim();
          const m = cellText.match(/(\d+)$/);
          cumuls.push(m ? parseInt(m[1], 10) : 0);
        }

        // Convert cumulative to per-quarter
        const perQ = [
          cumuls[0],
          cumuls[1] - cumuls[0],
          cumuls[2] - cumuls[1],
          cumuls[3] - cumuls[2],
        ];

        if (!scannedHome && !homeTeamRowFound) {
          [quarterHome[0], quarterHome[1], quarterHome[2], quarterHome[3]] = perQ;
          homeTeamRowFound = true;
          scannedHome = true;
        } else if (!scannedAway && !awayTeamRowFound) {
          [quarterAway[0], quarterAway[1], quarterAway[2], quarterAway[3]] = perQ;
          awayTeamRowFound = true;
          scannedAway = true;
        }
      });

      if (homeTeamRowFound && awayTeamRowFound) return false; // Stop iterating tables
    });

    // ── Player stats tables ────────────────────────────────────────────────
    // Find tables that have ANY header row with "KI" column.
    // The player stats table has a title row first, then the KI/DI header row.
    const playerTables: AFLPlayerStat[][] = [];

    $('table').each((_i, tbl) => {
      // Search all rows for a th row containing KI and DI
      let headerRowIdx = -1;
      let headers: string[] = [];

      $(tbl).find('tr').each((rIdx, row) => {
        if (headerRowIdx >= 0) return; // Already found
        const ths = $(row).find('th').map((_j, th) => $(th).text().trim()).get();
        if (ths.includes('KI') && ths.includes('DI')) {
          headerRowIdx = rIdx;
          headers = ths;
        }
      });

      if (headerRowIdx < 0) return;

      const kiIdx = headers.indexOf('KI');
      const mkIdx = headers.indexOf('MK');
      const hbIdx = headers.indexOf('HB');
      const diIdx = headers.indexOf('DI');
      const glIdx = headers.indexOf('GL');
      const bhIdx = headers.indexOf('BH');
      const hoIdx = headers.indexOf('HO');
      const tkIdx = headers.indexOf('TK');

      const stats: AFLPlayerStat[] = [];
      // Only process data rows AFTER the header row
      $(tbl).find('tr').slice(headerRowIdx + 1).each((_r, row) => {
        const cells = $(row).find('td');
        if (cells.length < 10) return;

        // First cell: jersey number
        const numText = $(cells[0]).text().trim();
        const num = parseInt(numText, 10) || null;

        // Second cell: player name (may be a link, in "Lastname, Firstname" format)
        const nameRaw = $(cells[1]).text().trim();
        if (!nameRaw || nameRaw.toLowerCase().startsWith('totals') || nameRaw.toLowerCase() === 'player') return;

        // Normalise to "Firstname Lastname"
        const name = nameRaw.includes(',')
          ? nameRaw.split(',').map(s => s.trim()).reverse().join(' ')
          : nameRaw;

        const getStat = (idx: number): number => {
          if (idx < 0 || idx >= cells.length) return 0;
          const text = $(cells[idx]).text().trim().replace(/\u00a0/g, '');
          return parseInt(text, 10) || 0;
        };

        stats.push({
          number: num,
          name,
          kicks: getStat(kiIdx),
          marks: getStat(mkIdx),
          handballs: getStat(hbIdx),
          disposals: getStat(diIdx),
          goals: getStat(glIdx),
          behinds: getStat(bhIdx),
          hitOuts: getStat(hoIdx),
          tackles: getStat(tkIdx),
        });
      });

      if (stats.length > 0) playerTables.push(stats);
    });

    const result: AFLGameStats = {
      homeTeam,
      awayTeam,
      quarters: {
        home: quarterHome,
        away: quarterAway,
      },
      homePlayerStats: playerTables[0] ?? [],
      awayPlayerStats: playerTables[1] ?? [],
    };

    setCached(cacheKey, result, 60 * 60 * 1000);
    return result;
  } catch (err) {
    console.error(`[AFLTABLES] getAFLGamePlayerStats error for ${gameUrl}:`, err);
    return null;
  }
}

/**
 * High-level: find game URL and return full AFL match stats.
 * Returns null gracefully on any failure.
 */
export async function getAFLMatchStats(
  homeTeamName: string,
  awayTeamName: string,
  matchDateStr: string,
  year: number
): Promise<AFLGameStats | null> {
  try {
    const gameUrl = await findAFLGameUrl(homeTeamName, awayTeamName, matchDateStr, year);
    if (!gameUrl) {
      console.log(`[AFLTABLES] No game URL found for ${homeTeamName} vs ${awayTeamName} (${matchDateStr.slice(0, 10)})`);
      return null;
    }
    console.log(`[AFLTABLES] Fetching stats from: ${gameUrl}`);
    return await getAFLGamePlayerStats(gameUrl);
  } catch (err) {
    console.error('[AFLTABLES] getAFLMatchStats error:', err);
    return null;
  }
}

/** Get top N players sorted by disposals from a player stats array. */
export function getTopPerformers(players: AFLPlayerStat[], n = 3): AFLPlayerStat[] {
  return [...players]
    .sort((a, b) => b.disposals - a.disposals)
    .slice(0, n);
}
