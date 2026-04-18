/**
 * Squiggle AFL API Service
 * Docs: https://api.squiggle.com.au/
 * Provides AFL game data, standings, team info, and predictive tips.
 */

const SQUIGGLE_BASE = 'https://api.squiggle.com.au';

// ── Cache ────────────────────────────────────────────────────────────────────
const cache = new Map<string, { data: any; expiry: number }>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (entry && Date.now() < entry.expiry) return entry.data as T;
  return null;
}

function setCached<T>(key: string, data: T, ttlMs = 60 * 60 * 1000): void {
  cache.set(key, { data, expiry: Date.now() + ttlMs });
}

async function squiggleFetch(query: string): Promise<any> {
  const url = `${SQUIGGLE_BASE}/?${query}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'SportsPredictionApp/1.0 (contact@app.com)' },
  });
  if (!res.ok) throw new Error(`Squiggle API error ${res.status}: ${url}`);
  return res.json();
}

// ── Types ────────────────────────────────────────────────────────────────────

export interface SquiggleGame {
  id: number;
  year: number;
  round: number;
  roundname: string;
  hteam: string;
  ateam: string;
  hteamid: number;
  ateamid: number;
  hscore: number;
  ascore: number;
  hgoals: number;
  agoals: number;
  hbehinds: number;
  abehinds: number;
  complete: number; // 0=scheduled, 1-99=live, 100=final
  winner: string | null;
  winnerteamid: number | null;
  venue: string;
  date: string;
  unixtime: number;
  tz: string;
  timestr: string;
  is_final: number;
  is_grand_final: number;
}

export interface SquiggleTeam {
  id: number;
  name: string;
  abbrev: string;
  logo: string;
  debut: number;
  retirement: number;
}

export interface SquiggleStanding {
  id: number;
  name: string;
  rank: number;
  wins: number;
  losses: number;
  draws: number;
  played: number;
  pts: number;
  percentage: number;
  for: number;
  against: number;
  goals_for: number;
  goals_against: number;
  behinds_for: number;
  behinds_against: number;
}

export interface SquiggleTip {
  gameid: number;
  year: number;
  round: number;
  source: string;
  sourceid: number;
  tip: string;
  tipteamid: number;
  hteam: string;
  ateam: string;
  hteamid: number;
  ateamid: number;
  confidence: string; // win% for the tip team
  hconfidence: string; // win% for home team
  margin: string; // predicted winning margin
  hmargin: string; // predicted home margin (negative = away favoured)
  correct: number; // 1 if correct, 0 if not yet settled
  date: string;
  venue: string;
}

// ── API Functions ────────────────────────────────────────────────────────────

/** All AFL games for a given year. Cached 1h. */
export async function getAFLGames(year: number): Promise<SquiggleGame[]> {
  const key = `afl_games_${year}`;
  const cached = getCached<SquiggleGame[]>(key);
  if (cached) return cached;

  try {
    const data = await squiggleFetch(`q=games;year=${year}`);
    const games: SquiggleGame[] = data.games ?? [];
    // Use a shorter TTL for the current season so live scores refresh faster
    const isCurrentYear = year === new Date().getFullYear();
    setCached(key, games, isCurrentYear ? 15 * 60 * 1000 : 24 * 60 * 60 * 1000);
    return games;
  } catch (err) {
    console.error('[SQUIGGLE] Failed to fetch games:', err);
    return [];
  }
}

/** AFL games for a specific round. Cached 15 min. */
export async function getAFLGamesForRound(year: number, round: number): Promise<SquiggleGame[]> {
  const key = `afl_games_${year}_r${round}`;
  const cached = getCached<SquiggleGame[]>(key);
  if (cached) return cached;

  try {
    const data = await squiggleFetch(`q=games;year=${year};round=${round}`);
    const games: SquiggleGame[] = data.games ?? [];
    setCached(key, games, 15 * 60 * 1000);
    return games;
  } catch (err) {
    console.error(`[SQUIGGLE] Failed to fetch games for round ${round}:`, err);
    return [];
  }
}

/**
 * Live-score lookup for a single AFL match via Squiggle.
 *
 * Used as a fallback when the official AFL API (aflapi.afl.com.au) returns no
 * data — e.g. for matches whose externalId came from the older Squiggle import
 * (IDs > 20000) or when the official API is rate-limiting.
 *
 * We match on team names + start time (within ±6h tolerance) instead of ID,
 * so the lookup works regardless of which provider seeded the externalId.
 *
 * Returns null if no match can be found in the current Squiggle round.
 */
export async function fetchAFLLiveScoreFromSquiggle(opts: {
  homeTeamName: string;
  awayTeamName: string;
  startTime: Date;
}): Promise<{
  homeScore: number;
  awayScore: number;
  status: 'SCHEDULED' | 'LIVE' | 'FINAL';
  squiggleGameId: number;
} | null> {
  const year = opts.startTime.getUTCFullYear();
  // Use the cached-for-15-min year-wide endpoint; Squiggle returns scores live.
  const games = await getAFLGames(year);
  if (games.length === 0) return null;

  // Normalize team names — Squiggle uses short names ("Geelong"), our DB may
  // store either short or long ("Geelong Cats"). Strip nicknames and lowercase.
  const norm = (s: string) =>
    s.toLowerCase()
      .replace(/\b(cats|crows|suns|giants|swans|eagles|kangaroos|tigers|magpies|hawks|lions|saints|demons|dockers|bombers|blues|power|bulldogs)\b/g, '')
      .replace(/[^a-z]/g, '')
      .trim();

  const targetHome = norm(opts.homeTeamName);
  const targetAway = norm(opts.awayTeamName);
  const targetTimeMs = opts.startTime.getTime();
  const TOLERANCE_MS = 6 * 60 * 60 * 1000; // ±6h

  const candidate = games.find((g) => {
    const sqHome = norm(g.hteam);
    const sqAway = norm(g.ateam);
    if (sqHome !== targetHome || sqAway !== targetAway) return false;
    const sqTimeMs = g.unixtime * 1000;
    return Math.abs(sqTimeMs - targetTimeMs) <= TOLERANCE_MS;
  });

  if (!candidate) return null;

  // Squiggle status mapping:
  //   complete = 0      → SCHEDULED (or just-started, no scores yet)
  //   complete = 1..99  → LIVE (the number is % of game completed)
  //   complete = 100    → FINAL
  let status: 'SCHEDULED' | 'LIVE' | 'FINAL';
  if (candidate.complete >= 100) status = 'FINAL';
  else if (candidate.complete > 0) status = 'LIVE';
  else status = 'SCHEDULED';

  return {
    homeScore: candidate.hscore ?? 0,
    awayScore: candidate.ascore ?? 0,
    status,
    squiggleGameId: candidate.id,
  };
}

/** Upcoming/incomplete AFL games for the current year. Cached 15 min. */
export async function getAFLUpcomingGames(): Promise<SquiggleGame[]> {
  const year = new Date().getFullYear();
  const key = `afl_upcoming_${year}`;
  const cached = getCached<SquiggleGame[]>(key);
  if (cached) return cached;

  try {
    const data = await squiggleFetch(`q=games;year=${year};complete=!100`);
    const games: SquiggleGame[] = data.games ?? [];
    setCached(key, games, 15 * 60 * 1000);
    return games;
  } catch (err) {
    console.error('[SQUIGGLE] Failed to fetch upcoming games:', err);
    return [];
  }
}

/** AFL ladder standings for a given year. Cached 1h. */
export async function getAFLStandings(year: number): Promise<SquiggleStanding[]> {
  const key = `afl_standings_${year}`;
  const cached = getCached<SquiggleStanding[]>(key);
  if (cached) return cached;

  try {
    const data = await squiggleFetch(`q=standings;year=${year}`);
    const standings: SquiggleStanding[] = data.standings ?? [];
    setCached(key, standings, 60 * 60 * 1000);
    return standings;
  } catch (err) {
    console.error('[SQUIGGLE] Failed to fetch standings:', err);
    return [];
  }
}

/** All 18 AFL teams. Cached 24h. */
export async function getAFLTeams(): Promise<SquiggleTeam[]> {
  const key = 'afl_teams';
  const cached = getCached<SquiggleTeam[]>(key);
  if (cached) return cached;

  try {
    const data = await squiggleFetch('q=teams');
    const teams: SquiggleTeam[] = data.teams ?? [];
    setCached(key, teams, 24 * 60 * 60 * 1000);
    return teams;
  } catch (err) {
    console.error('[SQUIGGLE] Failed to fetch teams:', err);
    return [];
  }
}

/** Tips/predictions for a specific round from all sources. Cached 1h. */
export async function getAFLTips(year: number, round: number): Promise<SquiggleTip[]> {
  const key = `afl_tips_${year}_r${round}`;
  const cached = getCached<SquiggleTip[]>(key);
  if (cached) return cached;

  try {
    const data = await squiggleFetch(`q=tips;year=${year};round=${round}`);
    const tips: SquiggleTip[] = data.tips ?? [];
    setCached(key, tips, 60 * 60 * 1000);
    return tips;
  } catch (err) {
    console.error(`[SQUIGGLE] Failed to fetch tips for round ${round}:`, err);
    return [];
  }
}

/**
 * Get H2H record between two AFL teams from recent seasons.
 * Searches the last 3 seasons of game data.
 */
export async function getAFLH2H(
  team1Name: string,
  team2Name: string,
  seasons = 3
): Promise<{
  team1Wins: number;
  team2Wins: number;
  draws: number;
  recentGames: SquiggleGame[];
  team1AvgScore: number;
  team2AvgScore: number;
}> {
  const currentYear = new Date().getFullYear();
  const allGames: SquiggleGame[] = [];

  // Fetch last N seasons in parallel
  const yearsToFetch = Array.from({ length: seasons }, (_, i) => currentYear - i);
  const results = await Promise.all(yearsToFetch.map(y => getAFLGames(y)));
  for (const games of results) allGames.push(...games);

  // Filter to matchups between these two teams only (guard against null team names from API)
  const h2hGames = allGames.filter(g => {
    if (!g.hteam || !g.ateam) return false;
    const teams = new Set([g.hteam.toLowerCase(), g.ateam.toLowerCase()]);
    return teams.has(team1Name.toLowerCase()) && teams.has(team2Name.toLowerCase());
  }).filter(g => g.complete === 100); // only completed games

  const recentGames = h2hGames.sort((a, b) => b.unixtime - a.unixtime).slice(0, 10);

  let team1Wins = 0;
  let team2Wins = 0;
  let draws = 0;
  let team1TotalScore = 0;
  let team2TotalScore = 0;

  for (const g of recentGames) {
    const isTeam1Home = g.hteam.toLowerCase() === team1Name.toLowerCase();
    const team1Score = isTeam1Home ? g.hscore : g.ascore;
    const team2Score = isTeam1Home ? g.ascore : g.hscore;
    team1TotalScore += team1Score;
    team2TotalScore += team2Score;

    if (g.winner && g.winner.toLowerCase() === team1Name.toLowerCase()) team1Wins++;
    else if (g.winner && g.winner.toLowerCase() === team2Name.toLowerCase()) team2Wins++;
    else draws++;
  }

  const gamesCount = recentGames.length || 1;
  return {
    team1Wins,
    team2Wins,
    draws,
    recentGames,
    team1AvgScore: Math.round(team1TotalScore / gamesCount),
    team2AvgScore: Math.round(team2TotalScore / gamesCount),
  };
}

/**
 * Get aggregated tips for a specific AFL game from Squiggle's tipping models.
 * Returns consensus confidence, predicted winner, and individual model tips.
 */
export async function getAFLGameTips(
  year: number,
  round: number,
  homeTeamName: string,
  awayTeamName: string
): Promise<{
  consensusHomeConfidence: number;
  consensusTipTeam: string | null;
  predictedHomeMargin: number | null;
  tips: Array<{ source: string; tip: string; confidence: number; margin: number | null }>;
} | null> {
  try {
    const tips = await getAFLTips(year, round);
    // Find tips for this specific matchup
    const gameTips = tips.filter(t =>
      (t.hteam.toLowerCase() === homeTeamName.toLowerCase() &&
       t.ateam.toLowerCase() === awayTeamName.toLowerCase()) ||
      (t.hteam.toLowerCase() === awayTeamName.toLowerCase() &&
       t.ateam.toLowerCase() === homeTeamName.toLowerCase())
    );

    if (gameTips.length === 0) return null;

    // Normalise so we always express confidence from the homeTeamName perspective
    const normalisedTips = gameTips.map(t => {
      const isFlipped = t.hteam.toLowerCase() !== homeTeamName.toLowerCase();
      const homeConf = isFlipped
        ? 100 - parseFloat(t.hconfidence)
        : parseFloat(t.hconfidence);
      const homeMargin = isFlipped
        ? -parseFloat(t.hmargin)
        : parseFloat(t.hmargin);
      const tipTeam = t.tip;
      return {
        source: t.source,
        tip: tipTeam,
        confidence: parseFloat(t.confidence),
        homeConfidence: homeConf,
        margin: isNaN(homeMargin) ? null : homeMargin,
      };
    });

    const avgHomeConf = normalisedTips.reduce((s, t) => s + t.homeConfidence, 0) / normalisedTips.length;
    const avgHomeMargin = normalisedTips.filter(t => t.margin !== null).length > 0
      ? normalisedTips
          .filter(t => t.margin !== null)
          .reduce((s, t) => s + (t.margin as number), 0) /
        normalisedTips.filter(t => t.margin !== null).length
      : null;

    const homeWins = normalisedTips.filter(t => t.tip.toLowerCase() === homeTeamName.toLowerCase()).length;
    const consensusTipTeam = homeWins > normalisedTips.length / 2
      ? homeTeamName
      : normalisedTips.filter(t => t.tip.toLowerCase() === awayTeamName.toLowerCase()).length > normalisedTips.length / 2
        ? awayTeamName
        : null;

    return {
      consensusHomeConfidence: Math.round(avgHomeConf * 10) / 10,
      consensusTipTeam,
      predictedHomeMargin: avgHomeMargin !== null ? Math.round(avgHomeMargin * 10) / 10 : null,
      tips: normalisedTips.map(t => ({
        source: t.source,
        tip: t.tip,
        confidence: t.confidence,
        margin: t.margin,
      })),
    };
  } catch (err) {
    console.error('[SQUIGGLE] Failed to get game tips:', err);
    return null;
  }
}

/** Get a standing entry by team name (fuzzy). */
export function findStanding(
  standings: SquiggleStanding[],
  teamName: string
): SquiggleStanding | null {
  const lower = teamName.toLowerCase();
  return (
    standings.find(s => s.name.toLowerCase() === lower) ??
    standings.find(s => lower.includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(lower)) ??
    null
  );
}

/** Format an AFL score in Goals.Behinds (Total) format. */
export function formatAFLScore(goals: number, behinds: number): string {
  return `${goals}.${behinds} (${goals * 6 + behinds})`;
}
