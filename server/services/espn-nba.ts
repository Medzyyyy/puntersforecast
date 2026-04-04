import memoizee from "memoizee";
import { wrapServiceCall } from '../utils/serviceWrapper';

const BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";

// ESPN Team ID mapping for our DB team names
const TEAM_ESPN_ID_MAPPING: Record<string, string> = {
  'Atlanta Hawks': '1',
  'Boston Celtics': '2',
  'Brooklyn Nets': '17',
  'Charlotte Hornets': '30',
  'Chicago Bulls': '4',
  'Cleveland Cavaliers': '5',
  'Dallas Mavericks': '6',
  'Denver Nuggets': '7',
  'Detroit Pistons': '8',
  'Golden State Warriors': '9',
  'Houston Rockets': '10',
  'Indiana Pacers': '11',
  'LA Clippers': '12',
  'LA Lakers': '13',
  'Memphis Grizzlies': '29',
  'Miami Heat': '14',
  'Milwaukee Bucks': '15',
  'Minnesota Timberwolves': '16',
  'New Orleans Pelicans': '3',
  'New York Knicks': '18',
  'Oklahoma City Thunder': '25',
  'Orlando Magic': '19',
  'Philadelphia 76ers': '20',
  'Phoenix Suns': '21',
  'Portland Trail Blazers': '22',
  'Sacramento Kings': '23',
  'San Antonio Spurs': '24',
  'Toronto Raptors': '28',
  'Utah Jazz': '26',
  'Washington Wizards': '27',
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

async function makeApiRequest(endpoint: string): Promise<any> {
  try {
    const response = await fetch(endpoint);

    if (!response.ok) {
      console.error(`[ESPN-NBA] HTTP ${response.status} for ${endpoint}`);
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error(`[ESPN-NBA] Error fetching ${endpoint}:`, error);
    return null;
  }
}

async function getTeamRosterUncached(teamName: string): Promise<TeamRoster | null> {
  const espnTeamId = TEAM_ESPN_ID_MAPPING[teamName];
  
  if (!espnTeamId) {
    console.warn(`[ESPN-NBA] No ESPN team ID mapping for: ${teamName}`);
    return null;
  }

  const data = await makeApiRequest(`${BASE_URL}/teams/${espnTeamId}`);

  if (!data || !data.team) {
    console.warn(`[ESPN-NBA] No team data found for: ${teamName}`);
    return null;
  }

  const team = data.team;
  
  // ESPN returns athletes grouped in team.athletes.items (array of group objects)
  // Each group has items array with actual athlete data
  let allAthletes: any[] = [];
  
  if (team.athletes?.items && Array.isArray(team.athletes.items)) {
    // Flatten all groups into a single array
    allAthletes = team.athletes.items.flatMap((group: any) => group.items || []);
  } else if (Array.isArray(team.athletes)) {
    // Fallback for older/different API response format
    allAthletes = team.athletes;
  }

  const players: PlayerInfo[] = allAthletes.slice(0, 15).map((athlete: any) => ({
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
  maxAge: 24 * 60 * 60 * 1000, // Cache for 24 hours
  preFetch: true,
});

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
      if (p.jerseyNumber && p.jerseyNumber !== "N/A") {
        parts.push(`#${p.jerseyNumber}`);
      }
      return parts.join(" ");
    })
    .join(", ");
}
