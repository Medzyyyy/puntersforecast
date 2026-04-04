import memoizee from "memoizee";
import { wrapServiceCall } from '../utils/serviceWrapper';

const BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const CORE_API_URL = "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl";

export const NFL_TEAM_ESPN_ID_MAPPING: Record<string, string> = {
  'Arizona Cardinals': '22',
  'Atlanta Falcons': '1',
  'Baltimore Ravens': '33',
  'Buffalo Bills': '2',
  'Carolina Panthers': '29',
  'Chicago Bears': '3',
  'Cincinnati Bengals': '4',
  'Cleveland Browns': '5',
  'Dallas Cowboys': '6',
  'Denver Broncos': '7',
  'Detroit Lions': '8',
  'Green Bay Packers': '9',
  'Houston Texans': '34',
  'Indianapolis Colts': '11',
  'Jacksonville Jaguars': '30',
  'Kansas City Chiefs': '12',
  'Las Vegas Raiders': '13',
  'Los Angeles Chargers': '24',
  'Los Angeles Rams': '14',
  'Miami Dolphins': '15',
  'Minnesota Vikings': '16',
  'New England Patriots': '17',
  'New Orleans Saints': '18',
  'New York Giants': '19',
  'New York Jets': '20',
  'Philadelphia Eagles': '21',
  'Pittsburgh Steelers': '23',
  'San Francisco 49ers': '25',
  'Seattle Seahawks': '26',
  'Tampa Bay Buccaneers': '27',
  'Tennessee Titans': '10',
  'Washington Commanders': '28',
};

export const NFL_TEAM_ABBR_MAP: Record<string, string> = {
  'Arizona Cardinals': 'ARI',
  'Atlanta Falcons': 'ATL',
  'Baltimore Ravens': 'BAL',
  'Buffalo Bills': 'BUF',
  'Carolina Panthers': 'CAR',
  'Chicago Bears': 'CHI',
  'Cincinnati Bengals': 'CIN',
  'Cleveland Browns': 'CLE',
  'Dallas Cowboys': 'DAL',
  'Denver Broncos': 'DEN',
  'Detroit Lions': 'DET',
  'Green Bay Packers': 'GB',
  'Houston Texans': 'HOU',
  'Indianapolis Colts': 'IND',
  'Jacksonville Jaguars': 'JAX',
  'Kansas City Chiefs': 'KC',
  'Las Vegas Raiders': 'LV',
  'Los Angeles Chargers': 'LAC',
  'Los Angeles Rams': 'LAR',
  'Miami Dolphins': 'MIA',
  'Minnesota Vikings': 'MIN',
  'New England Patriots': 'NE',
  'New Orleans Saints': 'NO',
  'New York Giants': 'NYG',
  'New York Jets': 'NYJ',
  'Philadelphia Eagles': 'PHI',
  'Pittsburgh Steelers': 'PIT',
  'San Francisco 49ers': 'SF',
  'Seattle Seahawks': 'SEA',
  'Tampa Bay Buccaneers': 'TB',
  'Tennessee Titans': 'TEN',
  'Washington Commanders': 'WSH',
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

export interface NFLInjuryReport {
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
      console.error(`[ESPN-NFL] HTTP ${response.status} for ${endpoint}`);
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error(`[ESPN-NFL] Error fetching ${endpoint}:`, error);
    return null;
  }
}

async function getTeamRosterUncached(teamName: string): Promise<TeamRoster | null> {
  const espnTeamId = NFL_TEAM_ESPN_ID_MAPPING[teamName];
  
  if (!espnTeamId) {
    console.warn(`[ESPN-NFL] No ESPN team ID mapping for: ${teamName}`);
    return null;
  }

  const data = await makeApiRequest(`${BASE_URL}/teams/${espnTeamId}`);

  if (!data || !data.team) {
    console.warn(`[ESPN-NFL] No team data found for: ${teamName}`);
    return null;
  }

  const team = data.team;
  let allAthletes: any[] = [];
  
  if (team.athletes?.items && Array.isArray(team.athletes.items)) {
    allAthletes = team.athletes.items.flatMap((group: any) => group.items || []);
  } else if (Array.isArray(team.athletes)) {
    allAthletes = team.athletes;
  }

  const players: PlayerInfo[] = allAthletes.slice(0, 20).map((athlete: any) => ({
    playerId: athlete.id?.toString() || "",
    playerName: athlete.displayName || athlete.fullName || "Unknown",
    position: athlete.position?.abbreviation || athlete.position?.displayName || "N/A",
    jerseyNumber: athlete.jersey || "N/A",
    age: athlete.age || undefined,
  }));

  return {
    teamId: espnTeamId,
    teamName: team.displayName || teamName,
    players,
  };
}

export const getTeamRoster = memoizee(getTeamRosterUncached, {
  promise: true,
  maxAge: 24 * 60 * 60 * 1000,
  preFetch: true,
});

const injuryCache = new Map<string, { data: NFLInjuryReport[]; timestamp: number }>();
const CACHE_TTL = 1000 * 60 * 60;

export async function getNFLInjuries(homeTeam: string, awayTeam: string): Promise<NFLInjuryReport[]> {
  const homeId = NFL_TEAM_ESPN_ID_MAPPING[homeTeam];
  const awayId = NFL_TEAM_ESPN_ID_MAPPING[awayTeam];
  
  if (!homeId || !awayId) {
    console.warn(`[ESPN-NFL] Could not find team IDs for ${homeTeam} or ${awayTeam}`);
    return [];
  }
  
  const cacheKey = `${homeId}-${awayId}`;
  const cached = injuryCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }
  
  try {
    const injuries: NFLInjuryReport[] = [];
    
    for (const [teamName, teamId] of [[homeTeam, homeId], [awayTeam, awayId]]) {
      const response = await fetch(`${CORE_API_URL}/teams/${teamId}/injuries`);
      if (response.ok) {
        const data = await response.json();
        if (data.items && Array.isArray(data.items)) {
          for (const item of data.items) {
            const injuryData = await fetch(item.$ref).then(r => r.json()).catch(() => null);
            if (injuryData && injuryData.athlete) {
              const athleteData = await fetch(injuryData.athlete.$ref).then(r => r.json()).catch(() => null);
              injuries.push({
                playerName: athleteData?.displayName || 'Unknown',
                status: injuryData.status || 'Unknown',
                description: injuryData.longComment || injuryData.shortComment || 'Injury details unavailable',
                date: injuryData.date,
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
    console.error('[ESPN-NFL] Error fetching injuries:', error);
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
