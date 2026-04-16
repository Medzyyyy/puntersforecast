import memoizee from "memoizee";

const MLB_STATS_API = "https://statsapi.mlb.com/api/v1";

export const MLB_TEAM_ID_MAPPING: Record<string, string> = {
  'Arizona Diamondbacks': '109',
  'Atlanta Braves': '144',
  'Baltimore Orioles': '110',
  'Boston Red Sox': '111',
  'Chicago Cubs': '112',
  'Chicago White Sox': '145',
  'Cincinnati Reds': '113',
  'Cleveland Guardians': '114',
  'Colorado Rockies': '115',
  'Detroit Tigers': '116',
  'Houston Astros': '117',
  'Kansas City Royals': '118',
  'Los Angeles Angels': '108',
  'Los Angeles Dodgers': '119',
  'Miami Marlins': '146',
  'Milwaukee Brewers': '158',
  'Minnesota Twins': '142',
  'New York Mets': '121',
  'New York Yankees': '147',
  'Oakland Athletics': '133',
  'Philadelphia Phillies': '143',
  'Pittsburgh Pirates': '134',
  'San Diego Padres': '135',
  'San Francisco Giants': '137',
  'Seattle Mariners': '136',
  'St. Louis Cardinals': '138',
  'Tampa Bay Rays': '139',
  'Texas Rangers': '140',
  'Toronto Blue Jays': '141',
  'Washington Nationals': '120',
};

export const MLB_TEAM_ABBR_MAP: Record<string, string> = {
  'Arizona Diamondbacks': 'ARI',
  'Atlanta Braves': 'ATL',
  'Baltimore Orioles': 'BAL',
  'Boston Red Sox': 'BOS',
  'Chicago Cubs': 'CHC',
  'Chicago White Sox': 'CHW',
  'Cincinnati Reds': 'CIN',
  'Cleveland Guardians': 'CLE',
  'Colorado Rockies': 'COL',
  'Detroit Tigers': 'DET',
  'Houston Astros': 'HOU',
  'Kansas City Royals': 'KC',
  'Los Angeles Angels': 'LAA',
  'Los Angeles Dodgers': 'LAD',
  'Miami Marlins': 'MIA',
  'Milwaukee Brewers': 'MIL',
  'Minnesota Twins': 'MIN',
  'New York Mets': 'NYM',
  'New York Yankees': 'NYY',
  'Oakland Athletics': 'OAK',
  'Philadelphia Phillies': 'PHI',
  'Pittsburgh Pirates': 'PIT',
  'San Diego Padres': 'SD',
  'San Francisco Giants': 'SF',
  'Seattle Mariners': 'SEA',
  'St. Louis Cardinals': 'STL',
  'Tampa Bay Rays': 'TB',
  'Texas Rangers': 'TEX',
  'Toronto Blue Jays': 'TOR',
  'Washington Nationals': 'WSH',
};

interface PlayerInfo {
  playerId: string;
  playerName: string;
  position: string;
  jerseyNumber: string;
  age?: number;
}

interface TeamRoster {
  teamId: string;
  teamName: string;
  players: PlayerInfo[];
}

export interface MLBInjuryReport {
  playerName: string;
  status: string;
  description: string;
  date?: string;
  teamName?: string;
}

async function makeApiRequest(endpoint: string): Promise<any> {
  try {
    const response = await fetch(endpoint);

    if (!response.ok) {
      console.error(`[MLB-STATS] HTTP ${response.status} for ${endpoint}`);
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error(`[MLB-STATS] Error fetching ${endpoint}:`, error);
    return null;
  }
}

async function getTeamRosterUncached(teamName: string): Promise<TeamRoster | null> {
  const teamId = MLB_TEAM_ID_MAPPING[teamName];
  
  if (!teamId) {
    console.warn(`[MLB-STATS] No team ID mapping for: ${teamName}`);
    return null;
  }

  const data = await makeApiRequest(`${MLB_STATS_API}/teams/${teamId}/roster?rosterType=active`);

  if (!data || !data.roster) {
    console.warn(`[MLB-STATS] No roster data found for: ${teamName}`);
    return null;
  }

  const players: PlayerInfo[] = data.roster.slice(0, 25).map((player: any) => ({
    playerId: player.person?.id?.toString() || "",
    playerName: player.person?.fullName || "Unknown",
    position: player.position?.abbreviation || "N/A",
    jerseyNumber: player.jerseyNumber || "N/A",
  }));

  return {
    teamId,
    teamName,
    players,
  };
}

export const getTeamRoster = memoizee(getTeamRosterUncached, {
  promise: true,
  maxAge: 24 * 60 * 60 * 1000,
  preFetch: true,
});

const injuryCache = new Map<string, { data: MLBInjuryReport[]; timestamp: number }>();
const CACHE_TTL = 1000 * 60 * 60;

export async function getMLBInjuries(homeTeam: string, awayTeam: string): Promise<MLBInjuryReport[]> {
  const homeId = MLB_TEAM_ID_MAPPING[homeTeam];
  const awayId = MLB_TEAM_ID_MAPPING[awayTeam];
  
  if (!homeId || !awayId) {
    console.warn(`[MLB-STATS] Could not find team IDs for ${homeTeam} or ${awayTeam}`);
    return [];
  }
  
  const cacheKey = `${homeId}-${awayId}`;
  const cached = injuryCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }
  
  try {
    const injuries: MLBInjuryReport[] = [];
    
    for (const [teamName, teamId] of [[homeTeam, homeId], [awayTeam, awayId]]) {
      const data = await makeApiRequest(`${MLB_STATS_API}/teams/${teamId}/roster?rosterType=depthChart&hydrate=person(injuries)`);
      
      if (data?.roster) {
        for (const player of data.roster) {
          if (player.person?.injuries && player.person.injuries.length > 0) {
            for (const injury of player.person.injuries) {
              injuries.push({
                playerName: player.person.fullName || 'Unknown',
                status: injury.status || 'IL',
                description: injury.notes || 'On injured list',
                date: injury.date,
                teamName: teamName as string,
              });
            }
          }
        }
      }
    }
    
    injuryCache.set(cacheKey, { data: injuries, timestamp: Date.now() });
    return injuries;
  } catch (error) {
    console.error('[MLB-STATS] Error fetching injuries:', error);
    return [];
  }
}

export async function getTeamTopPlayers(teamName: string, limit: number = 5): Promise<string> {
  const roster = await getTeamRoster(teamName);
  
  if (!roster || roster.players.length === 0) {
    return `Roster data unavailable for ${teamName}`;
  }

  const topPlayers = roster.players.slice(0, limit);
  
  return topPlayers
    .map(p => {
      const parts = [`${p.playerName}`];
      if (p.position && p.position !== "N/A") {
        parts.push(`(${p.position})`);
      }
      return parts.join(" ");
    })
    .join(", ");
}

export async function getMLBSchedule(date?: string): Promise<any[]> {
  const dateStr = date || new Date().toISOString().split('T')[0];
  const data = await makeApiRequest(`${MLB_STATS_API}/schedule?sportId=1&date=${dateStr}`);
  
  if (!data?.dates?.[0]?.games) {
    return [];
  }
  
  return data.dates[0].games;
}

export async function getMLBStandings(): Promise<any> {
  const data = await makeApiRequest(`${MLB_STATS_API}/standings?leagueId=103,104`);
  return data;
}

export interface MLBProbablePitchers {
  home: { id: number; name: string; throws: string } | null;
  away: { id: number; name: string; throws: string } | null;
}

export interface MLBPitcherStats {
  era: number | null;
  whip: number | null;
  wins: number;
  losses: number;
  strikeOuts: number;
  inningsPitched: string;
}

export interface MLBTeamSeasonStats {
  battingAvg: number | null;
  ops: number | null;
  homeRuns: number | null;
  runsScored: number | null;
  gamesPlayed: number | null;
  teamEra: number | null;
  teamWhip: number | null;
}

async function getMLBProbablePitchersUncached(gamePk: number): Promise<MLBProbablePitchers> {
  const data = await makeApiRequest(
    `${MLB_STATS_API}/schedule?gamePk=${gamePk}&hydrate=probablePitcher(note),person`
  );
  const game = data?.dates?.[0]?.games?.[0];
  if (!game) return { home: null, away: null };

  function extractPitcher(side: any): { id: number; name: string; throws: string } | null {
    const pp = side?.probablePitcher;
    if (!pp) return null;
    return {
      id: pp.id,
      name: pp.fullName || pp.lastName || 'Unknown',
      throws: pp.pitchHand?.code || '?',
    };
  }

  return {
    home: extractPitcher(game.teams?.home),
    away: extractPitcher(game.teams?.away),
  };
}

export const getMLBProbablePitchers = memoizee(getMLBProbablePitchersUncached, {
  promise: true,
  maxAge: 60 * 60 * 1000, // 1 hour
  normalizer: (args) => String(args[0]),
});

async function getMLBPitcherSeasonStatsUncached(pitcherId: number, season: number): Promise<MLBPitcherStats | null> {
  const data = await makeApiRequest(
    `${MLB_STATS_API}/people/${pitcherId}/stats?stats=season&group=pitching&season=${season}`
  );
  const stat = data?.stats?.[0]?.splits?.[0]?.stat;
  if (!stat) return null;

  const parseNum = (v: any): number | null => {
    const n = parseFloat(v);
    return isNaN(n) ? null : Math.round(n * 100) / 100;
  };

  return {
    era: parseNum(stat.era),
    whip: parseNum(stat.whip),
    wins: parseInt(stat.wins ?? 0),
    losses: parseInt(stat.losses ?? 0),
    strikeOuts: parseInt(stat.strikeOuts ?? 0),
    inningsPitched: stat.inningsPitched ?? '0.0',
  };
}

export const getMLBPitcherSeasonStats = memoizee(getMLBPitcherSeasonStatsUncached, {
  promise: true,
  maxAge: 60 * 60 * 1000,
  normalizer: (args) => `${args[0]}-${args[1]}`,
});

async function getMLBTeamSeasonStatsUncached(mlbTeamId: string, season: number): Promise<MLBTeamSeasonStats | null> {
  const [hittingData, pitchingData] = await Promise.all([
    makeApiRequest(`${MLB_STATS_API}/teams/${mlbTeamId}/stats?stats=season&season=${season}&group=hitting`),
    makeApiRequest(`${MLB_STATS_API}/teams/${mlbTeamId}/stats?stats=season&season=${season}&group=pitching`),
  ]);

  const hStat = hittingData?.stats?.[0]?.splits?.[0]?.stat ?? null;
  const pStat = pitchingData?.stats?.[0]?.splits?.[0]?.stat ?? null;

  if (!hStat && !pStat) return null;

  const parseNum = (v: any): number | null => {
    const n = parseFloat(v);
    return isNaN(n) ? null : Math.round(n * 1000) / 1000;
  };
  const parseInt2 = (v: any): number | null => {
    const n = parseInt(v ?? '');
    return isNaN(n) ? null : n;
  };

  return {
    battingAvg: parseNum(hStat?.avg),
    ops: parseNum(hStat?.ops),
    homeRuns: parseInt2(hStat?.homeRuns),
    runsScored: parseInt2(hStat?.runs),
    gamesPlayed: parseInt2(hStat?.gamesPlayed),
    teamEra: parseNum(pStat?.era),
    teamWhip: parseNum(pStat?.whip),
  };
}

export const getMLBTeamSeasonStats = memoizee(getMLBTeamSeasonStatsUncached, {
  promise: true,
  maxAge: 60 * 60 * 1000,
  normalizer: (args) => `${args[0]}-${args[1]}`,
});

// ─────────────────────────────────────────────────────────────────────────────
// Player boxscore (used by nightly stats backfill)
// ─────────────────────────────────────────────────────────────────────────────

const MLB_ESPN_SUMMARY_BASE = "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb";
const MLB_STATSAPI_BASE = "https://statsapi.mlb.com/api/v1";

export interface MLBPlayerStatRow {
  matchId: string;
  teamId: string;
  playerName: string;
  playerApiId: string | null;
  position: string | null;
  isStarter: boolean;
  minutes: string;
  // Batting
  atBats: number | null;
  hits: number | null;
  runs: number | null;
  rbi: number | null;
  homeRuns: number | null;
  walks: number | null;
  strikeoutsBatter: number | null;
  stolenBases: number | null;
  // Pitching
  inningsPitched: string | null;
  earnedRuns: number | null;
  strikeoutsPitcher: number | null;
  walksPitcher: number | null;
  hitsAllowed: number | null;
}

/**
 * Fetch ESPN MLB summary boxscore for an event and parse per-player batting +
 * pitching stats. `espnEventId` is the ESPN event ID stored in
 * `matches.externalId` (e.g. "401814958").
 *
 * ESPN MLB stat-group keys (verified):
 *   batting:  ["hits-atBats","atBats","runs","hits","RBIs","homeRuns","walks","strikeouts","pitches","avg","onBasePct","slugAvg"]
 *   pitching: ["fullInnings.partInnings","hits","runs","earnedRuns","walks","strikeouts","homeRuns","pitches-strikes","ERA","pitches"]
 */
export async function fetchMLBPlayerStats(
  espnEventId: string | number,
  matchId: string,
  espnHomeTeamId: string | null,
  espnAwayTeamId: string | null,
  internalHomeTeamId: string,
  internalAwayTeamId: string,
): Promise<MLBPlayerStatRow[]> {
  let data: any = null;
  try {
    const res = await fetch(`${MLB_ESPN_SUMMARY_BASE}/summary?event=${espnEventId}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    data = await res.json();
  } catch {
    return [];
  }

  const teamGroups = data?.boxscore?.players;
  if (!Array.isArray(teamGroups) || teamGroups.length === 0) return [];

  const num = (idx: number, stats: string[]): number | null => {
    if (idx < 0) return null;
    const v = stats[idx];
    if (v === undefined || v === null || v === "-" || v === "") return null;
    const n = parseInt(String(v).split(/[\-\/]/)[0], 10);
    return Number.isFinite(n) ? n : null;
  };

  // playerName -> partial row (a player may appear in both batting + pitching groups)
  const byPlayer = new Map<string, MLBPlayerStatRow>();

  for (const teamGroup of teamGroups) {
    const espnTeamId = String(teamGroup.team?.id ?? "");
    let teamId: string | null = null;
    if (espnHomeTeamId && espnTeamId === espnHomeTeamId) teamId = internalHomeTeamId;
    else if (espnAwayTeamId && espnTeamId === espnAwayTeamId) teamId = internalAwayTeamId;
    else {
      const ho = String(teamGroup.homeAway ?? "").toLowerCase();
      if (ho === "home") teamId = internalHomeTeamId;
      else if (ho === "away") teamId = internalAwayTeamId;
    }
    if (!teamId) continue;

    for (const grp of teamGroup.statistics ?? []) {
      const groupType = String(grp.type ?? grp.name ?? "").toLowerCase();
      const keys: string[] = Array.isArray(grp.keys) ? grp.keys : [];
      const idx = (k: string) => keys.indexOf(k);

      for (const a of grp.athletes ?? []) {
        const ath = a.athlete ?? {};
        if (!ath.displayName) continue;
        const stats: string[] = Array.isArray(a.stats) ? a.stats : [];
        const key = `${teamId}|${ath.displayName}`;
        let row = byPlayer.get(key);
        if (!row) {
          row = {
            matchId,
            teamId,
            playerName: ath.displayName,
            playerApiId: ath.id ? String(ath.id) : null,
            position: ath.position?.abbreviation ?? null,
            isStarter: a.starter === true,
            minutes: "",
            atBats: null, hits: null, runs: null, rbi: null, homeRuns: null,
            walks: null, strikeoutsBatter: null, stolenBases: null,
            inningsPitched: null, earnedRuns: null, strikeoutsPitcher: null,
            walksPitcher: null, hitsAllowed: null,
          };
          byPlayer.set(key, row);
        }

        if (groupType.includes("bat")) {
          row.atBats = num(idx("atBats"), stats);
          row.hits = num(idx("hits"), stats);
          row.runs = num(idx("runs"), stats);
          row.rbi = num(idx("RBIs"), stats);
          row.homeRuns = num(idx("homeRuns"), stats);
          row.walks = num(idx("walks"), stats);
          row.strikeoutsBatter = num(idx("strikeouts"), stats);
        } else if (groupType.includes("pitch")) {
          const ipIdx = idx("fullInnings.partInnings");
          row.inningsPitched = ipIdx >= 0 ? String(stats[ipIdx] ?? "") : null;
          row.hitsAllowed = num(idx("hits"), stats);
          row.earnedRuns = num(idx("earnedRuns"), stats);
          row.walksPitcher = num(idx("walks"), stats);
          row.strikeoutsPitcher = num(idx("strikeouts"), stats);
        }
      }
    }
  }

  return Array.from(byPlayer.values());
}

/**
 * Fallback: fetch player stats via official MLB Stats API for matches whose
 * `externalId` is stored as `mlb-{gamePk}`. The MLB Stats API team IDs do
 * NOT match our ESPN-derived `teams.espnTeamId`, so this routine falls back
 * on the home/away convention.
 */
export async function fetchMLBPlayerStatsViaStatsAPI(
  gamePk: string | number,
  matchId: string,
  internalHomeTeamId: string,
  internalAwayTeamId: string,
): Promise<MLBPlayerStatRow[]> {
  let data: any = null;
  try {
    const res = await fetch(`${MLB_STATSAPI_BASE}/game/${gamePk}/boxscore`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    data = await res.json();
  } catch {
    return [];
  }

  const num = (v: any): number | null => {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const rows: MLBPlayerStatRow[] = [];
  for (const side of ["home", "away"] as const) {
    const node = data?.teams?.[side];
    if (!node) continue;
    const teamId = side === "home" ? internalHomeTeamId : internalAwayTeamId;
    const players = node.players ?? {};
    const battingOrder: string[] = Array.isArray(node.battingOrder)
      ? node.battingOrder.map((id: any) => `ID${id}`)
      : [];

    for (const playerKey of Object.keys(players)) {
      const p = players[playerKey];
      const fullName: string = p.person?.fullName ?? "";
      if (!fullName) continue;
      const batting = p.stats?.batting ?? {};
      const pitching = p.stats?.pitching ?? {};

      const hasBatting = (batting.atBats ?? 0) > 0;
      const hasPitching = pitching.inningsPitched && pitching.inningsPitched !== "0.0";
      const isInBattingOrder = battingOrder.includes(playerKey);
      if (!hasBatting && !hasPitching && !isInBattingOrder) continue;

      rows.push({
        matchId,
        teamId,
        playerName: fullName,
        playerApiId: p.person?.id ? String(p.person.id) : null,
        position: p.position?.abbreviation ?? null,
        isStarter: isInBattingOrder || (pitching.gamesStarted ?? 0) > 0,
        minutes: "",
        atBats: num(batting.atBats),
        hits: num(batting.hits),
        runs: num(batting.runs),
        rbi: num(batting.rbi),
        homeRuns: num(batting.homeRuns),
        walks: num(batting.baseOnBalls),
        strikeoutsBatter: num(batting.strikeOuts),
        stolenBases: num(batting.stolenBases),
        inningsPitched: pitching.inningsPitched ? String(pitching.inningsPitched) : null,
        earnedRuns: num(pitching.earnedRuns),
        strikeoutsPitcher: num(pitching.strikeOuts),
        walksPitcher: num(pitching.baseOnBalls),
        hitsAllowed: num(pitching.hits),
      });
    }
  }
  return rows;
}
