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
