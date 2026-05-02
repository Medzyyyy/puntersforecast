/**
 * afltables.com scraper service
 * Provides quarter-by-quarter match scoring, per-game player stats, and team season
 * averages for AFL matches. Squiggle handles tips/standings; afltables adds game stats.
 *
 * Page structure verified against live site (April 2026):
 * - Team allgames page: year sections use <a name="YEAR"> anchors
 * - Table columns: Rnd/link | T(H/A) | Opponent | OurScoring | F | OppScoring | A | R | M | W-D-L | Venue | Crowd | Date
 * - Scoring format: cumulative "G.B G.B G.B G.B" per quarter; "F" column = total points
 * - Game stats page: player tables found by scanning all rows for KI/DI header; zero values = &nbsp;
 */

import * as cheerio from 'cheerio';

const AFLTABLES_BASE = 'https://afltables.com/afl';
const USER_AGENT = 'SportsPredictionApp/1.0 (contact@app.com)';

const TEAM_GAMES_TTL_MS = 10 * 60 * 1000;
const GAME_STATS_TTL_MS = 10 * 60 * 1000;

// ── In-memory cache with null sentinel ──────────────────────────────────────
// { value: unknown } wrapper caches both data and null (null = "scrape attempted; no result").
// This avoids repeated scrape misses hammering afltables.com on every request.
type CacheEntry = { value: unknown; expiry: number };
const cache = new Map<string, CacheEntry>();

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
// Verified against live afltables.com team URLs (April 2026):
// https://afltables.com/afl/teams/{slug}/allgames.html must return HTTP 200
const TEAM_SLUG_MAP: Record<string, string> = {
  'Adelaide Crows': 'adelaide',
  Adelaide: 'adelaide',
  'Brisbane Lions': 'brisbanel',
  Brisbane: 'brisbanel',
  Carlton: 'carlton',
  Collingwood: 'collingwood',
  Essendon: 'essendon',
  Fremantle: 'fremantle',
  Geelong: 'geelong',
  'Geelong Cats': 'geelong',
  'Gold Coast Suns': 'goldcoast',
  'Gold Coast': 'goldcoast',
  'GWS Giants': 'gws',
  'Greater Western Sydney': 'gws',
  Hawthorn: 'hawthorn',
  Melbourne: 'melbourne',
  'North Melbourne': 'kangaroos',
  Kangaroos: 'kangaroos',
  'Port Adelaide': 'padelaide',
  Richmond: 'richmond',
  'St Kilda': 'stkilda',
  Sydney: 'swans',
  'Sydney Swans': 'swans',
  'West Coast Eagles': 'westcoast',
  'West Coast': 'westcoast',
  'Western Bulldogs': 'bullldogs',
  Bulldogs: 'bullldogs',
};

export function getTeamSlug(teamName: string): string | null {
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
  ourGoals: number | null;
  ourBehinds: number | null;
  oppGoals: number | null;
  oppBehinds: number | null;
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

export interface AFLTeamSeasonAverages {
  teamName: string;
  year: number;
  gamesPlayed: number;
  avgGoalsFor: number;
  avgGoalsAgainst: number;
  avgPointsFor: number;
  avgPointsAgainst: number;
  winPct: number;
  homeWinPct: number;
  awayWinPct: number;
  avgCrowd: number | null;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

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

/** Extract Goals and Behinds from cumulative quarter scoring string "G.B G.B G.B G.B".
 *  Returns the final quarter's G and B (the last space-separated group). */
function parseFinalGB(scoringStr: string): { goals: number; behinds: number } | null {
  const groups = scoringStr.trim().split(/\s+/);
  const last = groups[groups.length - 1];
  const m = last?.match(/^(\d+)\.(\d+)/);
  if (!m) return null;
  return { goals: parseInt(m[1], 10), behinds: parseInt(m[2], 10) };
}

/** Resolve a relative href from team allgames page to an absolute URL. */
function resolveGameHref(href: string): string | null {
  if (!href) return null;
  if (href.startsWith('../../')) {
    return `${AFLTABLES_BASE}/${href.replace('../../', '')}`;
  }
  if (href.startsWith('../')) {
    return `${AFLTABLES_BASE}/teams/${href.replace('../', '')}`;
  }
  if (href.startsWith('/')) {
    return `https://afltables.com${href}`;
  }
  return null;
}

// ── Core team allgames scraper ───────────────────────────────────────────────

/**
 * Fetch and parse a team's full game log for the given year from afltables.com.
 * Returns an array of AFLGameRow objects (one per match played to date).
 *
 * Columns on afltables team/allgames.html (verified April 2026):
 *   [0]=Rnd/link  [1]=T(H/A)  [2]=Opponent  [3]=OurScoring  [4]=F(our pts)
 *   [5]=OppScoring  [6]=A(opp pts)  [7]=R(result)  [8]=M(margin)  [9]=W-D-L
 *   [10]=Venue  [11]=Crowd  [12]=Date
 */
export async function getAFLTeamGames(teamSlug: string, year: number): Promise<AFLGameRow[]> {
  const cacheKey = `team_games_${teamSlug}_${year}`;
  const hit = getCached<AFLGameRow[]>(cacheKey);
  if (hit.found) return hit.value ?? [];

  const url = `${AFLTABLES_BASE}/teams/${teamSlug}/allgames.html`;
  try {
    const html = await aflFetch(url);
    const $ = cheerio.load(html);

    const rows: AFLGameRow[] = [];
    const yearStr = String(year);

    $(`a[name="${yearStr}"]`).each((_i, anchorEl) => {
      const table = $(anchorEl).next('table');
      if (!table.length) return;

      table.find('tr').each((_r, row) => {
        const cells = $(row).find('td');
        if (cells.length < 13) return;

        const round = $(cells[0]).text().trim();
        if (!round || round.toLowerCase() === 'rnd') return;

        const homeAway = $(cells[1]).text().trim();
        const isHome = homeAway === 'H';

        const opponent = $(cells[2]).text().trim();
        const ourScoring = $(cells[3]).text().trim();
        const ourFinalText = $(cells[4]).text().trim();
        const oppScoring = $(cells[5]).text().trim();
        const oppFinalText = $(cells[6]).text().trim();
        const resultText = $(cells[7]).text().trim();
        const marginText = $(cells[8]).text().trim();
        const venue = $(cells[10]).text().trim();
        const crowdText = $(cells[11]).text().trim().replace(/,/g, '');
        const dateStr = $(cells[12]).text().trim();

        const ourFinalScore = ourFinalText ? parseInt(ourFinalText, 10) || null : null;
        const oppFinalScore = oppFinalText ? parseInt(oppFinalText, 10) || null : null;
        const margin = marginText ? parseInt(marginText, 10) || null : null;
        const crowd = crowdText ? parseInt(crowdText, 10) || null : null;

        const ourGB = parseFinalGB(ourScoring);
        const oppGB = parseFinalGB(oppScoring);

        const result: AFLGameRow['result'] =
          resultText === 'W' ? 'W' : resultText === 'L' ? 'L' : resultText === 'D' ? 'D' : null;

        const linkEl = $(cells[0]).find('a[href]').first();
        const gameUrl = linkEl.length ? resolveGameHref(linkEl.attr('href') || '') : null;

        rows.push({
          round,
          date: dateStr,
          isHome,
          opponent,
          venue,
          crowd,
          ourFinalScore,
          oppFinalScore,
          ourGoals: ourGB?.goals ?? null,
          ourBehinds: ourGB?.behinds ?? null,
          oppGoals: oppGB?.goals ?? null,
          oppBehinds: oppGB?.behinds ?? null,
          result,
          margin,
          gameUrl,
        });
      });
    });

    setCached(cacheKey, rows, TEAM_GAMES_TTL_MS);
    return rows;
  } catch (err) {
    console.error(`[AFLTABLES] getAFLTeamGames error for slug=${teamSlug} year=${year}:`, err);
    setCached(cacheKey, null, TEAM_GAMES_TTL_MS);
    return [];
  }
}

// ── Game URL finder ──────────────────────────────────────────────────────────

/**
 * Find the afltables game stats URL for a specific match.
 * Searches from the home team's perspective.
 * Returns the absolute game page URL, or null if not found.
 */
export async function findAFLGameLink(
  homeTeamName: string,
  awayTeamName: string,
  matchDateStr: string,
  year: number
): Promise<string | null> {
  const cacheKey = `game_link_${homeTeamName}_vs_${awayTeamName}_${year}_${matchDateStr.slice(0, 10)}`;
  const hit = getCached<string>(cacheKey);
  if (hit.found) return hit.value;

  const slug = getTeamSlug(homeTeamName);
  if (!slug) {
    console.warn(`[AFLTABLES] Unknown team slug for: ${homeTeamName}`);
    setCached(cacheKey, null, TEAM_GAMES_TTL_MS);
    return null;
  }

  try {
    const games = await getAFLTeamGames(slug, year);
    const targetDate = new Date(matchDateStr);
    const awaySlug = getTeamSlug(awayTeamName);

    const match = games.find(g => {
      if (!g.isHome) return false;

      const oppSlug = getTeamSlug(g.opponent);
      const nameMatch =
        g.opponent.toLowerCase().includes(awayTeamName.toLowerCase().split(' ').pop()!) ||
        awayTeamName.toLowerCase().includes(g.opponent.toLowerCase().split(' ').pop()!) ||
        (awaySlug && oppSlug && awaySlug === oppSlug);

      if (!nameMatch) return false;

      const rowDate = parseAFLTableDate(g.date, year);
      if (!rowDate) return true;
      return Math.abs(rowDate.getTime() - targetDate.getTime()) <= 5 * 24 * 60 * 60 * 1000;
    });

    const gameUrl = match?.gameUrl ?? null;
    setCached(cacheKey, gameUrl, TEAM_GAMES_TTL_MS);
    return gameUrl;
  } catch (err) {
    console.error(`[AFLTABLES] findAFLGameLink error:`, err);
    setCached(cacheKey, null, TEAM_GAMES_TTL_MS);
    return null;
  }
}

/** @deprecated Use findAFLGameLink instead */
export const findAFLGameUrl = findAFLGameLink;

// ── Team season averages ─────────────────────────────────────────────────────

/**
 * Compute season-to-date averages for a team: avg goals for/against,
 * avg points for/against, win%, home win%, away win%, avg crowd.
 * Used as edge factors in the prediction engine.
 */
export async function getAFLTeamSeasonAverages(
  teamName: string,
  year: number
): Promise<AFLTeamSeasonAverages | null> {
  const cacheKey = `season_avgs_${teamName}_${year}`;
  const hit = getCached<AFLTeamSeasonAverages>(cacheKey);
  if (hit.found) return hit.value;

  const slug = getTeamSlug(teamName);
  if (!slug) {
    console.warn(`[AFLTABLES] getAFLTeamSeasonAverages: unknown slug for ${teamName}`);
    setCached(cacheKey, null, TEAM_GAMES_TTL_MS);
    return null;
  }

  try {
    const games = await getAFLTeamGames(slug, year);
    const played = games.filter(g => g.result !== null);
    if (played.length === 0) {
      setCached(cacheKey, null, TEAM_GAMES_TTL_MS);
      return null;
    }

    const sum = (arr: (number | null)[]): number => arr.reduce((acc: number, v) => acc + (v ?? 0), 0);
    const avg = (arr: (number | null)[]): number => played.length > 0 ? sum(arr) / played.length : 0;

    const goalsFor = played.map(g => g.ourGoals);
    const goalsAgainst = played.map(g => g.oppGoals);
    const ptsFor = played.map(g => g.ourFinalScore);
    const ptsAgainst = played.map(g => g.oppFinalScore);

    const homeGames = played.filter(g => g.isHome);
    const awayGames = played.filter(g => !g.isHome);

    const wins = played.filter(g => g.result === 'W').length;
    const homeWins = homeGames.filter(g => g.result === 'W').length;
    const awayWins = awayGames.filter(g => g.result === 'W').length;

    const crowds = played.map(g => g.crowd).filter(c => c !== null) as number[];
    const avgCrowd = crowds.length > 0 ? Math.round(crowds.reduce((a, b) => a + b, 0) / crowds.length) : null;

    const result: AFLTeamSeasonAverages = {
      teamName,
      year,
      gamesPlayed: played.length,
      avgGoalsFor: parseFloat(avg(goalsFor).toFixed(1)),
      avgGoalsAgainst: parseFloat(avg(goalsAgainst).toFixed(1)),
      avgPointsFor: parseFloat(avg(ptsFor).toFixed(1)),
      avgPointsAgainst: parseFloat(avg(ptsAgainst).toFixed(1)),
      winPct: parseFloat((wins / played.length * 100).toFixed(1)),
      homeWinPct: homeGames.length > 0 ? parseFloat((homeWins / homeGames.length * 100).toFixed(1)) : 0,
      awayWinPct: awayGames.length > 0 ? parseFloat((awayWins / awayGames.length * 100).toFixed(1)) : 0,
      avgCrowd,
    };

    setCached(cacheKey, result, TEAM_GAMES_TTL_MS);
    return result;
  } catch (err) {
    console.error(`[AFLTABLES] getAFLTeamSeasonAverages error for ${teamName}:`, err);
    setCached(cacheKey, null, TEAM_GAMES_TTL_MS);
    return null;
  }
}

// ── Game stats scraper ───────────────────────────────────────────────────────

/**
 * Fetch quarter-by-quarter scores and player stats from an afltables game page.
 * The game stats page serves all content as static HTML (often on very few lines).
 */
export async function getAFLGamePlayerStats(gameUrl: string): Promise<AFLGameStats | null> {
  const cacheKey = `game_stats_${gameUrl}`;
  const hit = getCached<AFLGameStats>(cacheKey);
  if (hit.found) return hit.value;

  try {
    const html = await aflFetch(gameUrl);
    const $ = cheerio.load(html);

    const title = $('title').text();
    let homeTeam = '';
    let awayTeam = '';
    const titleMatch = title.match(/AFL Tables - (.+?) v (.+?) -/);
    if (titleMatch) {
      homeTeam = titleMatch[1].trim();
      awayTeam = titleMatch[2].trim();
    }

    // ── Quarter scores ─────────────────────────────────────────────────────
    // Score table rows: [team name] [G.B.Q1total] [G.B.Q2total] [G.B.Q3total] [G.B.Q4total]
    // Skip rows: "Qrt margin", "Qrt scores", "Field umpires"
    const quarterHome: (number | null)[] = [null, null, null, null];
    const quarterAway: (number | null)[] = [null, null, null, null];
    let homeTeamRowFound = false;
    let awayTeamRowFound = false;

    $('table').each((_i, tbl) => {
      const rows = $(tbl).find('tr');
      if (rows.length < 3) return;

      rows.each((_r, row) => {
        if (homeTeamRowFound && awayTeamRowFound) return;

        const cells = $(row).find('td');
        if (cells.length < 5) return;

        const firstCellText = $(cells[0]).text().trim();
        if (['Qrt margin', 'Qrt scores', 'Field umpires'].some(s => firstCellText.includes(s))) return;

        const cell1Text = $(cells[1]).text().trim();
        if (!/^\d+\.\d+\.\d+$/.test(cell1Text)) return;

        const cumuls: number[] = [];
        for (let c = 1; c <= 4; c++) {
          const m = $(cells[c]).text().trim().match(/(\d+)$/);
          cumuls.push(m ? parseInt(m[1], 10) : 0);
        }

        const perQ = [cumuls[0], cumuls[1] - cumuls[0], cumuls[2] - cumuls[1], cumuls[3] - cumuls[2]];

        if (!homeTeamRowFound) {
          [quarterHome[0], quarterHome[1], quarterHome[2], quarterHome[3]] = perQ;
          homeTeamRowFound = true;
        } else if (!awayTeamRowFound) {
          [quarterAway[0], quarterAway[1], quarterAway[2], quarterAway[3]] = perQ;
          awayTeamRowFound = true;
        }
      });

      if (homeTeamRowFound && awayTeamRowFound) return false;
    });

    // ── Player stats tables ────────────────────────────────────────────────
    const playerTables: AFLPlayerStat[][] = [];

    $('table').each((_i, tbl) => {
      let headerRowIdx = -1;
      let headers: string[] = [];

      $(tbl).find('tr').each((rIdx, row) => {
        if (headerRowIdx >= 0) return;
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
      $(tbl).find('tr').slice(headerRowIdx + 1).each((_r, row) => {
        const cells = $(row).find('td');
        if (cells.length < 10) return;

        const numText = $(cells[0]).text().trim();
        const num = parseInt(numText, 10) || null;

        const nameRaw = $(cells[1]).text().trim();
        if (!nameRaw || nameRaw.toLowerCase().startsWith('totals') || nameRaw.toLowerCase() === 'player') return;
        // Reject pure-numeric or single-character cells — these occur when the
        // afltables table layout shifts (e.g. cells[1] holding a jersey number
        // instead of the player name) and would otherwise be persisted as
        // junk player rows like "211" or "33".
        if (/^\d+$/.test(nameRaw)) return;
        if (nameRaw.length < 2) return;

        const name = nameRaw.includes(',')
          ? nameRaw.split(',').map(s => s.trim()).reverse().join(' ')
          : nameRaw;
        // Final guard: even after Last,First reordering the result must still
        // contain at least one alphabetic character.
        if (!/[A-Za-z]/.test(name)) return;

        const getStat = (idx: number): number => {
          if (idx < 0 || idx >= cells.length) return 0;
          return parseInt($(cells[idx]).text().trim().replace(/\u00a0/g, ''), 10) || 0;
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
      quarters: { home: quarterHome, away: quarterAway },
      homePlayerStats: playerTables[0] ?? [],
      awayPlayerStats: playerTables[1] ?? [],
    };

    setCached(cacheKey, result, GAME_STATS_TTL_MS);
    return result;
  } catch (err) {
    console.error(`[AFLTABLES] getAFLGamePlayerStats error for ${gameUrl}:`, err);
    setCached(cacheKey, null, GAME_STATS_TTL_MS);
    return null;
  }
}

// ── High-level match stats ───────────────────────────────────────────────────

/**
 * Find game URL via findAFLGameLink then return full AFL match stats.
 * Returns null gracefully on any failure.
 */
export async function getAFLMatchStats(
  homeTeamName: string,
  awayTeamName: string,
  matchDateStr: string,
  year: number
): Promise<AFLGameStats | null> {
  try {
    const gameUrl = await findAFLGameLink(homeTeamName, awayTeamName, matchDateStr, year);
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

// ── Team player season averages (used by team-players.ts for team profiles) ──

export interface AFLPlayerSeasonAvg {
  name: string;
  gamesPlayed: number;
  avgKicks: number;
  avgMarks: number;
  avgHandballs: number;
  avgDisposals: number;
  avgGoals: number;
  avgBehinds: number;
  avgHitOuts: number;
  avgTackles: number;
}

export async function getAFLTeamPlayerSeasonStats(
  teamName: string,
  year: number,
  maxGames = 8
): Promise<AFLPlayerSeasonAvg[]> {
  const cacheKey = `player_season_${teamName}_${year}_${maxGames}`;
  const hit = getCached<AFLPlayerSeasonAvg[]>(cacheKey);
  if (hit.found) return hit.value ?? [];

  const slug = getTeamSlug(teamName);
  if (!slug) {
    setCached(cacheKey, null, TEAM_GAMES_TTL_MS);
    return [];
  }

  try {
    const games = await getAFLTeamGames(slug, year);
    const completedGames = games
      .filter(g => g.result !== null && g.gameUrl !== null)
      .slice(-maxGames);

    if (completedGames.length === 0) {
      setCached(cacheKey, [], TEAM_GAMES_TTL_MS);
      return [];
    }

    const gameStats = await Promise.all(
      completedGames.map(g => getAFLGamePlayerStats(g.gameUrl!))
    );

    type Totals = {
      kicks: number; marks: number; handballs: number; disposals: number;
      goals: number; behinds: number; hitOuts: number; tackles: number; count: number;
    };
    const playerTotals = new Map<string, Totals>();

    for (let i = 0; i < completedGames.length; i++) {
      const game = completedGames[i];
      const stats = gameStats[i];
      if (!stats) continue;
      const playerStats = game.isHome ? stats.homePlayerStats : stats.awayPlayerStats;
      for (const p of playerStats) {
        if (!p.name) continue;
        const existing = playerTotals.get(p.name) ?? {
          kicks: 0, marks: 0, handballs: 0, disposals: 0,
          goals: 0, behinds: 0, hitOuts: 0, tackles: 0, count: 0,
        };
        existing.kicks += p.kicks;
        existing.marks += p.marks;
        existing.handballs += p.handballs;
        existing.disposals += p.disposals;
        existing.goals += p.goals;
        existing.behinds += p.behinds;
        existing.hitOuts += p.hitOuts;
        existing.tackles += p.tackles;
        existing.count += 1;
        playerTotals.set(p.name, existing);
      }
    }

    const result: AFLPlayerSeasonAvg[] = Array.from(playerTotals.entries())
      .map(([name, t]) => ({
        name,
        gamesPlayed: t.count,
        avgKicks: parseFloat((t.kicks / t.count).toFixed(1)),
        avgMarks: parseFloat((t.marks / t.count).toFixed(1)),
        avgHandballs: parseFloat((t.handballs / t.count).toFixed(1)),
        avgDisposals: parseFloat((t.disposals / t.count).toFixed(1)),
        avgGoals: parseFloat((t.goals / t.count).toFixed(1)),
        avgBehinds: parseFloat((t.behinds / t.count).toFixed(1)),
        avgHitOuts: parseFloat((t.hitOuts / t.count).toFixed(1)),
        avgTackles: parseFloat((t.tackles / t.count).toFixed(1)),
      }))
      .sort((a, b) => b.avgDisposals - a.avgDisposals);

    setCached(cacheKey, result, TEAM_GAMES_TTL_MS);
    return result;
  } catch (err) {
    console.error(`[AFLTABLES] getAFLTeamPlayerSeasonStats error for ${teamName}:`, err);
    setCached(cacheKey, null, TEAM_GAMES_TTL_MS);
    return [];
  }
}

