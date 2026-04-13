/**
 * NBA CDN Official API
 *
 * Fetches team rolling Four Factors from the official NBA CDN — no auth required.
 *
 * Endpoints used:
 *   Schedule : cdn.nba.com/static/json/staticData/scheduleLeagueV2_1.json
 *   Boxscore : cdn.nba.com/static/json/liveData/boxscore/boxscore_{gameId}.json
 *
 * Caching:
 *   Schedule  — in-memory, 24 h TTL
 *   Boxscores — in-memory, indefinitely (completed games don't change)
 */

import { wrapServiceCall } from '../utils/serviceWrapper';

const SCHEDULE_URL  = 'https://cdn.nba.com/static/json/staticData/scheduleLeagueV2_1.json';
const BOXSCORE_BASE = 'https://cdn.nba.com/static/json/liveData/boxscore/boxscore_';

const CDN_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
  'Origin'   : 'https://www.nba.com',
  'Referer'  : 'https://www.nba.com/',
};

// ── Team tricode map (DB name → NBA tricode) ──────────────────────────────────

export const NBA_TEAM_TRICODE: Record<string, string> = {
  'Atlanta Hawks'          : 'ATL',
  'Boston Celtics'         : 'BOS',
  'Brooklyn Nets'          : 'BKN',
  'Charlotte Hornets'      : 'CHA',
  'Chicago Bulls'          : 'CHI',
  'Cleveland Cavaliers'    : 'CLE',
  'Dallas Mavericks'       : 'DAL',
  'Denver Nuggets'         : 'DEN',
  'Detroit Pistons'        : 'DET',
  'Golden State Warriors'  : 'GSW',
  'Houston Rockets'        : 'HOU',
  'Indiana Pacers'         : 'IND',
  'LA Clippers'            : 'LAC',
  'LA Lakers'              : 'LAL',
  'Los Angeles Lakers'     : 'LAL',
  'Los Angeles Clippers'   : 'LAC',
  'Memphis Grizzlies'      : 'MEM',
  'Miami Heat'             : 'MIA',
  'Milwaukee Bucks'        : 'MIL',
  'Minnesota Timberwolves' : 'MIN',
  'New Orleans Pelicans'   : 'NOP',
  'New York Knicks'        : 'NYK',
  'Oklahoma City Thunder'  : 'OKC',
  'Orlando Magic'          : 'ORL',
  'Philadelphia 76ers'     : 'PHI',
  'Phoenix Suns'           : 'PHX',
  'Portland Trail Blazers' : 'POR',
  'Sacramento Kings'       : 'SAC',
  'San Antonio Spurs'      : 'SAS',
  'Toronto Raptors'        : 'TOR',
  'Utah Jazz'              : 'UTA',
  'Washington Wizards'     : 'WAS',
};

// ── Internal CDN types ────────────────────────────────────────────────────────

interface CDNTeamRef {
  teamId: number;
  teamCity: string;
  teamName: string;
  teamTricode: string;
  score: number;
}

interface CDNGame {
  gameId: string;
  gameStatus: number; // 1=pre, 2=live, 3=final
  gameDateTimeUTC: string;
  homeTeam: CDNTeamRef;
  awayTeam: CDNTeamRef;
}

interface CDNSchedule {
  leagueSchedule: {
    gameDates: Array<{
      games: CDNGame[];
    }>;
  };
}

interface CDNBoxscoreStats {
  fieldGoalsMade: number;
  fieldGoalsAttempted: number;
  fieldGoalsPercentage: number;
  threePointersMade: number;
  threePointersAttempted: number;
  threePointersPercentage: number;
  freeThrowsMade: number;
  freeThrowsAttempted: number;
  freeThrowsPercentage: number;
  reboundsOffensive: number;
  reboundsDefensive: number;
  reboundsTotal: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  turnoversTeam: number;
  turnoversTotal: number;
  trueShootingPercentage: number;
  assistsTurnoverRatio: number;
  pointsInThePaint: number;
  pointsFastBreak: number;
  pointsSecondChance: number;
  pointsFromTurnovers: number;
  points: number;
  pointsAgainst: number;
}

interface CDNBoxscoreTeam {
  teamId: number;
  teamCity: string;
  teamName: string;
  teamTricode: string;
  score: number;
  statistics: CDNBoxscoreStats;
}

interface CDNBoxscoreGame {
  gameId: string;
  homeTeam: CDNBoxscoreTeam;
  awayTeam: CDNBoxscoreTeam;
}

interface CDNBoxscoreResponse {
  game: CDNBoxscoreGame;
}

// ── Public output type ────────────────────────────────────────────────────────

export interface NBATeamFourFactors {
  gamesAnalyzed: number;

  // Dean Oliver Four Factors — Offense
  efgPct: number;    // Effective FG % (higher = better)
  tovPct: number;    // Turnover % (lower = better)
  orbPct: number;    // Offensive rebound % (higher = better)
  ftr: number;       // Free throw rate = FTA/FGA * 100

  // Shooting
  tsPct: number;     // True shooting % (0–100 scale)
  threePPct: number; // 3-point % (0–100 scale)

  // Scoring profile (each as % of total points)
  astTovRatio: number;        // Assists per turnover
  paintPtsPct: number;        // Points in paint / points
  fastBreakPtsPct: number;    // Fast break pts / points
  secondChancePtsPct: number; // Second chance pts / points

  // Net scoring
  avgPointsFor: number;
  avgPointsAgainst: number;
  avgNetRating: number;
}

// ── In-memory caches ──────────────────────────────────────────────────────────

let scheduleCache: { games: CDNGame[]; fetchedAt: number } | null = null;
const SCHEDULE_TTL_MS = 24 * 60 * 60 * 1000;

const boxscoreCache = new Map<string, CDNBoxscoreGame>();

// ── Schedule loader ───────────────────────────────────────────────────────────

async function loadSchedule(): Promise<CDNGame[]> {
  const now = Date.now();
  if (scheduleCache && now - scheduleCache.fetchedAt < SCHEDULE_TTL_MS) {
    return scheduleCache.games;
  }

  return wrapServiceCall('[NBA-CDN] schedule', async () => {
    const res = await fetch(SCHEDULE_URL, { headers: CDN_HEADERS });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json() as CDNSchedule;

    const games: CDNGame[] = json.leagueSchedule.gameDates.flatMap(gd => gd.games);
    scheduleCache = { games, fetchedAt: Date.now() };
    console.log(`[NBA-CDN] Schedule loaded: ${games.length} games`);
    return games;
  }, [] as CDNGame[]);
}

// ── Boxscore loader ───────────────────────────────────────────────────────────

async function loadBoxscore(gameId: string): Promise<CDNBoxscoreGame | null> {
  const cached = boxscoreCache.get(gameId);
  if (cached) return cached;

  return wrapServiceCall(`[NBA-CDN] boxscore/${gameId}`, async () => {
    const res = await fetch(`${BOXSCORE_BASE}${gameId}.json`, { headers: CDN_HEADERS });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json() as CDNBoxscoreResponse;
    const game = json.game;
    boxscoreCache.set(gameId, game);
    return game;
  }, null);
}

// ── Four Factors computation from a single boxscore ───────────────────────────

interface PerGameFactors {
  efgPct: number;
  tovPct: number;
  orbPct: number;
  ftr: number;
  tsPct: number;
  threePPct: number;
  astTovRatio: number;
  paintPtsPct: number;
  fastBreakPtsPct: number;
  secondChancePtsPct: number;
  pointsFor: number;
  pointsAgainst: number;
}

function computeFactorsFromGame(
  teamStats: CDNBoxscoreStats,
  oppStats: CDNBoxscoreStats
): PerGameFactors {
  const fga = teamStats.fieldGoalsAttempted;
  const fgm = teamStats.fieldGoalsMade;
  const threepm = teamStats.threePointersMade;
  const fta = teamStats.freeThrowsAttempted;
  const ftm = teamStats.freeThrowsMade;
  const orb = teamStats.reboundsOffensive;
  const tov = teamStats.turnoversTotal > 0 ? teamStats.turnoversTotal : teamStats.turnovers;
  const pts = teamStats.points || 1;

  // eFG% = (FGM + 0.5 * 3PM) / FGA
  const efgPct = fga > 0 ? ((fgm + 0.5 * threepm) / fga) * 100 : 0;

  // Possessions ≈ FGA − ORB + TOV + 0.44*FTA
  const poss = Math.max(1, fga - orb + tov + 0.44 * fta);

  // TOV% = TOV / possessions * 100
  const tovPct = (tov / poss) * 100;

  // ORB% = ORB / (ORB + opp DRB)
  const orbDenom = orb + oppStats.reboundsDefensive;
  const orbPct = orbDenom > 0 ? (orb / orbDenom) * 100 : 0;

  // FTr = FTA / FGA * 100
  const ftr = fga > 0 ? (fta / fga) * 100 : 0;

  // TS% is stored as a decimal ratio (0–1) in the CDN — convert to 0–100 scale
  const tsPct = (teamStats.trueShootingPercentage ?? 0) * 100;

  // 3P% as 0–100 scale
  const threePPct = (teamStats.threePointersPercentage ?? 0) * 100;

  // AST/TOV ratio
  const astTovRatio = tov > 0 ? teamStats.assists / tov : teamStats.assists;

  // Scoring profile percentages
  const paintPtsPct = (teamStats.pointsInThePaint / pts) * 100;
  const fastBreakPtsPct = (teamStats.pointsFastBreak / pts) * 100;
  const secondChancePtsPct = (teamStats.pointsSecondChance / pts) * 100;

  return {
    efgPct,
    tovPct,
    orbPct,
    ftr,
    tsPct,
    threePPct,
    astTovRatio,
    paintPtsPct,
    fastBreakPtsPct,
    secondChancePtsPct,
    pointsFor: teamStats.points,
    pointsAgainst: oppStats.points,
  };
}

function avgFactors(list: PerGameFactors[]): Omit<NBATeamFourFactors, 'gamesAnalyzed'> {
  const n = list.length;
  const sum = (fn: (f: PerGameFactors) => number) => list.reduce((acc, f) => acc + fn(f), 0);
  const avg = (fn: (f: PerGameFactors) => number) => n > 0 ? sum(fn) / n : 0;

  const avgPointsFor = avg(f => f.pointsFor);
  const avgPointsAgainst = avg(f => f.pointsAgainst);

  return {
    efgPct           : avg(f => f.efgPct),
    tovPct           : avg(f => f.tovPct),
    orbPct           : avg(f => f.orbPct),
    ftr              : avg(f => f.ftr),
    tsPct            : avg(f => f.tsPct),
    threePPct        : avg(f => f.threePPct),
    astTovRatio      : avg(f => f.astTovRatio),
    paintPtsPct      : avg(f => f.paintPtsPct),
    fastBreakPtsPct  : avg(f => f.fastBreakPtsPct),
    secondChancePtsPct: avg(f => f.secondChancePtsPct),
    avgPointsFor,
    avgPointsAgainst,
    avgNetRating     : avgPointsFor - avgPointsAgainst,
  };
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Returns rolling Four Factors for a team over their last `gameCount` completed games.
 * Returns null if the team is unknown or not enough data is available.
 */
export async function getNBATeamFourFactors(
  teamName: string,
  gameCount = 7
): Promise<NBATeamFourFactors | null> {
  const tricode = NBA_TEAM_TRICODE[teamName];
  if (!tricode) {
    console.warn(`[NBA-CDN] Unknown team name: "${teamName}" — no tricode mapping`);
    return null;
  }

  const schedule = await loadSchedule();
  if (!schedule || schedule.length === 0) return null;

  // Find all completed games for this team
  const teamGames = schedule
    .filter(g =>
      g.gameStatus === 3 &&
      (g.homeTeam.teamTricode === tricode || g.awayTeam.teamTricode === tricode)
    )
    .sort((a, b) => new Date(b.gameDateTimeUTC).getTime() - new Date(a.gameDateTimeUTC).getTime())
    .slice(0, gameCount);

  if (teamGames.length === 0) {
    console.warn(`[NBA-CDN] No completed games found for ${teamName} (${tricode})`);
    return null;
  }

  // Fetch boxscores (in parallel, with concurrency limit)
  const BATCH = 3;
  const perGameFactors: PerGameFactors[] = [];

  for (let i = 0; i < teamGames.length; i += BATCH) {
    const batch = teamGames.slice(i, i + BATCH);
    const results = await Promise.all(batch.map(g => loadBoxscore(g.gameId)));

    for (let j = 0; j < batch.length; j++) {
      const game = results[j];
      if (!game) continue;

      const isHome = game.homeTeam.teamTricode === tricode;
      const teamStats = isHome ? game.homeTeam.statistics : game.awayTeam.statistics;
      const oppStats  = isHome ? game.awayTeam.statistics : game.homeTeam.statistics;

      if (!teamStats || teamStats.fieldGoalsAttempted == null) continue;

      try {
        perGameFactors.push(computeFactorsFromGame(teamStats, oppStats));
      } catch {
        // skip malformed boxscore
      }
    }
  }

  if (perGameFactors.length === 0) return null;

  const rolling = avgFactors(perGameFactors);
  console.log(
    `[NBA-CDN] ${teamName} rolling Four Factors (${perGameFactors.length} games): ` +
    `eFG%=${rolling.efgPct.toFixed(1)} TOV%=${rolling.tovPct.toFixed(1)} ` +
    `ORB%=${rolling.orbPct.toFixed(1)} FTr=${rolling.ftr.toFixed(1)} ` +
    `TS%=${rolling.tsPct.toFixed(1)} net=${rolling.avgNetRating.toFixed(1)}`
  );

  return { gamesAnalyzed: perGameFactors.length, ...rolling };
}

/**
 * Clears the schedule cache (useful for testing or forcing a re-fetch).
 */
export function clearNBACDNCache(): void {
  scheduleCache = null;
  boxscoreCache.clear();
  console.log('[NBA-CDN] Cache cleared');
}
