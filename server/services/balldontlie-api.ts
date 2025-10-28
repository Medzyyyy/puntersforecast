import fetch from 'node-fetch';

const API_KEY = process.env.BALLDONTLIE_API_KEY;
const BASE_URL = 'https://api.balldontlie.io';

if (!API_KEY) {
  console.warn("[BALLDONTLIE-API] WARNING: BALLDONTLIE_API_KEY not set");
}

// Team name to BallDontLie ID mapping (NBA only for now)
const TEAM_ID_MAP: Record<string, number> = {
  'Atlanta Hawks': 1,
  'Boston Celtics': 2,
  'Brooklyn Nets': 3,
  'Charlotte Hornets': 4,
  'Chicago Bulls': 5,
  'Cleveland Cavaliers': 6,
  'Dallas Mavericks': 7,
  'Denver Nuggets': 8,
  'Detroit Pistons': 9,
  'Golden State Warriors': 10,
  'Houston Rockets': 11,
  'Indiana Pacers': 12,
  'Los Angeles Clippers': 13,
  'Los Angeles Lakers': 14,
  'Memphis Grizzlies': 15,
  'Miami Heat': 16,
  'Milwaukee Bucks': 17,
  'Minnesota Timberwolves': 18,
  'New Orleans Pelicans': 19,
  'New York Knicks': 20,
  'Oklahoma City Thunder': 21,
  'Orlando Magic': 22,
  'Philadelphia 76ers': 23,
  'Phoenix Suns': 24,
  'Portland Trail Blazers': 25,
  'Sacramento Kings': 26,
  'San Antonio Spurs': 27,
  'Toronto Raptors': 28,
  'Utah Jazz': 29,
  'Washington Wizards': 30,
};

// Reverse map for looking up team name by ID
const ID_TO_TEAM_MAP: Record<number, string> = Object.entries(TEAM_ID_MAP).reduce(
  (acc, [name, id]) => ({ ...acc, [id]: name }),
  {} as Record<number, string>
);

export interface InjuryReport {
  playerName: string;
  status: string;
  description: string;
  returnDate?: string;
  teamName: string;
}

export interface TeamStats {
  teamId: string;
  teamName: string;
  formed?: string;
  league: string;
  description?: string;
  badge?: string;
  recentForm?: string[];
}

export interface PlayerInfo {
  playerId: string;
  playerName: string;
  position: string;
  thumbnail?: string;
}

interface BallDontLieTeam {
  id: number;
  conference: string;
  division: string;
  city: string;
  name: string;
  full_name: string;
  abbreviation: string;
}

interface BallDontLieInjury {
  player: {
    id: number;
    first_name: string;
    last_name: string;
    position: string;
    team_id: number;
  };
  return_date: string | null;
  description: string;
  status: string;
}

interface BallDontLieGame {
  id: number;
  date: string;
  season: number;
  status: string;
  home_team_score: number;
  visitor_team_score: number;
  home_team: {
    id: number;
    full_name: string;
    abbreviation: string;
  };
  visitor_team: {
    id: number;
    full_name: string;
    abbreviation: string;
  };
}

async function makeRequest(endpoint: string): Promise<any> {
  if (!API_KEY) {
    console.warn(`[BALLDONTLIE-API] Skipping ${endpoint} - no API key`);
    return null;
  }

  try {
    const response = await fetch(`${BASE_URL}${endpoint}`, {
      headers: {
        'Authorization': API_KEY,
      },
    });

    if (!response.ok) {
      console.error(`[BALLDONTLIE-API] HTTP ${response.status} for ${endpoint}`);
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error(`[BALLDONTLIE-API] Error fetching ${endpoint}:`, error);
    return null;
  }
}

function getTeamId(teamName: string): number | null {
  // Direct match
  if (TEAM_ID_MAP[teamName]) {
    return TEAM_ID_MAP[teamName];
  }
  
  // Normalize team name (handle variations)
  const normalized = teamName
    .replace(/^LA\s+/i, 'Los Angeles ')
    .replace(/^L\.A\.\s+/i, 'Los Angeles ')
    .trim();
  
  if (TEAM_ID_MAP[normalized]) {
    return TEAM_ID_MAP[normalized];
  }
  
  // Partial match (e.g., "Lakers" -> "Los Angeles Lakers")
  const normalizedSearch = normalized.toLowerCase();
  for (const [fullName, id] of Object.entries(TEAM_ID_MAP)) {
    const fullNameLower = fullName.toLowerCase();
    if (fullNameLower.includes(normalizedSearch) || normalizedSearch.includes(fullNameLower)) {
      return id;
    }
    // Check if just the team nickname matches
    const teamNickname = fullName.split(' ').pop()?.toLowerCase();
    if (teamNickname && normalizedSearch.includes(teamNickname)) {
      return id;
    }
  }
  
  return null;
}

/**
 * Fetch NBA injury data from BallDontLie GOAT tier
 * Premium endpoint with real-time updates
 */
export async function getNBAInjuries(homeTeam: string, awayTeam: string): Promise<InjuryReport[]> {
  const homeTeamId = getTeamId(homeTeam);
  const awayTeamId = getTeamId(awayTeam);
  
  if (!homeTeamId || !awayTeamId) {
    console.warn(`[BALLDONTLIE-API] Could not find team IDs for ${homeTeam} or ${awayTeam}`);
    return [];
  }
  
  try {
    console.log(`[BALLDONTLIE-API] Fetching injury data for ${homeTeam} vs ${awayTeam}`);
    
    // BallDontLie returns all injuries, we filter by team
    const data = await makeRequest('/nba/injuries?per_page=100');
    
    if (!data || !data.data) {
      console.warn(`[BALLDONTLIE-API] No injury data returned`);
      return [];
    }
    
    const injuries: InjuryReport[] = [];
    
    // Filter injuries for both teams
    for (const injury of data.data as BallDontLieInjury[]) {
      if (injury.player.team_id === homeTeamId || injury.player.team_id === awayTeamId) {
        const teamName = injury.player.team_id === homeTeamId ? homeTeam : awayTeam;
        
        injuries.push({
          playerName: `${injury.player.first_name} ${injury.player.last_name}`,
          status: injury.status,
          description: injury.description,
          returnDate: injury.return_date || undefined,
          teamName,
        });
      }
    }
    
    console.log(`[BALLDONTLIE-API] Found ${injuries.length} injuries (${injuries.filter(i => i.teamName === homeTeam).length} for ${homeTeam}, ${injuries.filter(i => i.teamName === awayTeam).length} for ${awayTeam})`);
    return injuries;
  } catch (error) {
    console.error(`[BALLDONTLIE-API] Error fetching injuries:`, error);
    return [];
  }
}

/**
 * Get team information from BallDontLie
 */
export async function getTeamInfo(teamName: string, league: 'NBA' | 'English Premier League'): Promise<TeamStats | null> {
  // Only NBA is supported for now
  if (league !== 'NBA') {
    console.warn(`[BALLDONTLIE-API] League ${league} not yet supported`);
    return null;
  }
  
  const teamId = getTeamId(teamName);
  if (!teamId) {
    console.warn(`[BALLDONTLIE-API] Could not find team ID for ${teamName}`);
    return null;
  }
  
  try {
    const data = await makeRequest(`/nba/v1/teams/${teamId}`);
    
    if (!data) {
      return null;
    }
    
    const team = data as BallDontLieTeam;
    
    return {
      teamId: String(team.id),
      teamName: team.full_name,
      league: 'NBA',
      formed: undefined, // BallDontLie doesn't provide this
      description: `${team.full_name} - ${team.conference} Conference, ${team.division} Division`,
      badge: undefined, // BallDontLie doesn't provide logos
    };
  } catch (error) {
    console.error(`[BALLDONTLIE-API] Error fetching team info for ${teamName}:`, error);
    return null;
  }
}

/**
 * Get team's recent game results (W/L/D form)
 * Returns array of results like ['W', 'L', 'W', 'W', 'L']
 */
export async function getTeamLastResults(teamName: string, count: number = 5): Promise<string[]> {
  const teamId = getTeamId(teamName);
  if (!teamId) {
    console.warn(`[BALLDONTLIE-API] Could not find team ID for ${teamName}`);
    return [];
  }
  
  try {
    // Get current season (2024 = 2024-25 season)
    const currentSeason = 2024;
    
    // Fetch recent games for this team
    const data = await makeRequest(`/nba/v1/games?season=${currentSeason}&team_ids[]=${teamId}&per_page=100`);
    
    if (!data || !data.data) {
      return [];
    }
    
    const games = data.data as BallDontLieGame[];
    
    // Filter only completed games
    const completedGames = games
      .filter((g: BallDontLieGame) => g.status === 'Final')
      .sort((a: BallDontLieGame, b: BallDontLieGame) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, count);
    
    return completedGames.map((game: BallDontLieGame) => {
      const isHome = game.home_team.id === teamId;
      const teamScore = isHome ? game.home_team_score : game.visitor_team_score;
      const opponentScore = isHome ? game.visitor_team_score : game.home_team_score;
      
      if (teamScore > opponentScore) return 'W';
      if (teamScore < opponentScore) return 'L';
      return 'D'; // Rare in NBA but possible in overtime scenarios
    });
  } catch (error) {
    console.error(`[BALLDONTLIE-API] Error fetching recent results for ${teamName}:`, error);
    return [];
  }
}

/**
 * Get recent games with full details (for memory backfill and analysis)
 */
export async function getTeamRecentGames(teamName: string, count: number = 5): Promise<BallDontLieGame[]> {
  const teamId = getTeamId(teamName);
  if (!teamId) {
    console.warn(`[BALLDONTLIE-API] Could not find team ID for ${teamName}`);
    return [];
  }
  
  try {
    const currentSeason = 2024;
    const data = await makeRequest(`/nba/v1/games?season=${currentSeason}&team_ids[]=${teamId}&per_page=100`);
    
    if (!data || !data.data) {
      return [];
    }
    
    const games = data.data as BallDontLieGame[];
    
    return games
      .filter((g: BallDontLieGame) => g.status === 'Final')
      .sort((a: BallDontLieGame, b: BallDontLieGame) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, count);
  } catch (error) {
    console.error(`[BALLDONTLIE-API] Error fetching recent games for ${teamName}:`, error);
    return [];
  }
}

interface RecentMatch {
  homeScore: string;
  awayScore: string;
  homeTeam: string;
  awayTeam: string;
  dateEvent: string;
}

/**
 * Get NBA recent matches in analytics engine format
 * Converts BallDontLie game objects to match the format expected by analytics
 */
export async function getNBARecentMatches(teamName: string, count: number = 5): Promise<RecentMatch[]> {
  const games = await getTeamRecentGames(teamName, count);
  
  return games.map(game => ({
    homeScore: String(game.home_team_score),
    awayScore: String(game.visitor_team_score),
    homeTeam: game.home_team.full_name,
    awayTeam: game.visitor_team.full_name,
    dateEvent: game.date,
  }));
}

/**
 * Get team players (limited data from BallDontLie - they focus on stats not rosters)
 * Note: BallDontLie's primary focus is stats, not detailed roster info
 */
export async function getTeamPlayers(teamName: string): Promise<PlayerInfo[]> {
  console.warn(`[BALLDONTLIE-API] Player roster endpoint not prioritized - use API-Sports for detailed rosters`);
  return [];
}
