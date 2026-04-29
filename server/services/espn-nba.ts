import memoizee from "memoizee";
import { wrapServiceCall } from '../utils/serviceWrapper';

const BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";

// ESPN Team ID mapping for our DB team names
export const NBA_TEAM_ESPN_ID_MAPPING: Record<string, string> = {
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
  'Los Angeles Clippers': '12',
  'LA Lakers': '13',
  'Los Angeles Lakers': '13',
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
  return wrapServiceCall(`[ESPN-NBA] ${endpoint}`, async () => {
    const response = await fetch(endpoint);

    if (!response.ok) {
      console.error(`[ESPN-NBA] HTTP ${response.status} for ${endpoint}`);
      return null;
    }

    return await response.json();
  }, null);
}

async function getTeamRosterUncached(teamName: string): Promise<TeamRoster | null> {
  const espnTeamId = NBA_TEAM_ESPN_ID_MAPPING[teamName];
  
  if (!espnTeamId) {
    console.warn(`[ESPN-NBA] No ESPN team ID mapping for: ${teamName}`);
    return null;
  }

  // ESPN's /teams/{id} endpoint no longer returns athletes inline; the
  // dedicated /teams/{id}/roster endpoint returns the full athletes array.
  const data = await makeApiRequest(`${BASE_URL}/teams/${espnTeamId}/roster`);

  if (!data) {
    console.warn(`[ESPN-NBA] No roster data found for: ${teamName}`);
    return null;
  }

  let allAthletes: any[] = [];

  if (Array.isArray(data.athletes)) {
    // Some endpoints return groups (with .items), others return athletes directly.
    if (data.athletes.length > 0 && data.athletes[0]?.items && Array.isArray(data.athletes[0].items)) {
      allAthletes = data.athletes.flatMap((group: any) => group.items || []);
    } else {
      allAthletes = data.athletes;
    }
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
    teamName: data.team?.displayName || teamName,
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
