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

// NFL Team name to BallDontLie ID mapping
const NFL_TEAM_ID_MAP: Record<string, number> = {
  'Arizona Cardinals': 1,
  'Atlanta Falcons': 2,
  'Baltimore Ravens': 3,
  'Buffalo Bills': 4,
  'Carolina Panthers': 5,
  'Chicago Bears': 6,
  'Cincinnati Bengals': 7,
  'Cleveland Browns': 8,
  'Dallas Cowboys': 9,
  'Denver Broncos': 10,
  'Detroit Lions': 11,
  'Green Bay Packers': 12,
  'Houston Texans': 13,
  'Indianapolis Colts': 14,
  'Jacksonville Jaguars': 15,
  'Kansas City Chiefs': 16,
  'Las Vegas Raiders': 17,
  'Los Angeles Chargers': 18,
  'Los Angeles Rams': 19,
  'Miami Dolphins': 20,
  'Minnesota Vikings': 21,
  'New England Patriots': 22,
  'New Orleans Saints': 23,
  'New York Giants': 24,
  'New York Jets': 25,
  'Philadelphia Eagles': 26,
  'Pittsburgh Steelers': 27,
  'San Francisco 49ers': 28,
  'Seattle Seahawks': 29,
  'Tampa Bay Buccaneers': 30,
  'Tennessee Titans': 31,
  'Washington Commanders': 32,
};

// NFL Reverse map
const NFL_ID_TO_TEAM_MAP: Record<number, string> = Object.entries(NFL_TEAM_ID_MAP).reduce(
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

function getNFLTeamId(teamName: string): number | null {
  // Direct match
  if (NFL_TEAM_ID_MAP[teamName]) {
    return NFL_TEAM_ID_MAP[teamName];
  }
  
  // Normalize team name (handle variations)
  const normalized = teamName
    .replace(/^LA\s+/i, 'Los Angeles ')
    .replace(/^L\.A\.\s+/i, 'Los Angeles ')
    .trim();
  
  if (NFL_TEAM_ID_MAP[normalized]) {
    return NFL_TEAM_ID_MAP[normalized];
  }
  
  // Partial match (e.g., "Seahawks" -> "Seattle Seahawks")
  const normalizedSearch = normalized.toLowerCase();
  for (const [fullName, id] of Object.entries(NFL_TEAM_ID_MAP)) {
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

// ============= NFL-SPECIFIC FUNCTIONS =============

interface NFLGame {
  id: number;
  date: string;
  season: number;
  week: number;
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
  venue?: string;
  summary?: string;
}

interface NFLTeamSeasonStats {
  team_id: number;
  season: number;
  wins: number;
  losses: number;
  ties: number;
  points_for: number;
  points_against: number;
  yards_for?: number;
  yards_against?: number;
  turnovers?: number;
  takeaways?: number;
}

export interface NFLTeamStats {
  teamId: number;
  teamName: string;
  conference: string;
  division: string;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  pointsAgainst: number;
  pointDifferential: number;
  winPct: number;
  recentForm: string[];
}

/**
 * Get NFL team info and season stats from BallDontLie
 */
export async function getNFLTeamInfo(teamName: string): Promise<NFLTeamStats | null> {
  const teamId = getNFLTeamId(teamName);
  if (!teamId) {
    console.warn(`[BALLDONTLIE-NFL] Could not find team ID for ${teamName}`);
    return null;
  }
  
  try {
    console.log(`[BALLDONTLIE-NFL] Fetching team info for ${teamName} (ID: ${teamId})`);
    
    // Get team details
    const teamData = await makeRequest(`/nfl/v1/teams/${teamId}`);
    if (!teamData || !teamData.data) {
      console.warn(`[BALLDONTLIE-NFL] No team data returned for ${teamName}`);
      return null;
    }
    
    const team = teamData.data;
    
    // Get season stats (current season is 2024)
    const seasonStatsData = await makeRequest(`/nfl/v1/teams/${teamId}/season_stats?season=2024`);
    
    // Get recent games for form
    const recentForm = await getNFLTeamRecentResults(teamName, 5);
    
    // Calculate stats from season data if available
    let wins = 0, losses = 0, ties = 0, pointsFor = 0, pointsAgainst = 0;
    
    if (seasonStatsData && seasonStatsData.data) {
      const stats = seasonStatsData.data;
      wins = stats.wins || 0;
      losses = stats.losses || 0;
      ties = stats.ties || 0;
      pointsFor = stats.points_for || 0;
      pointsAgainst = stats.points_against || 0;
    }
    
    const gamesPlayed = wins + losses + ties;
    const winPct = gamesPlayed > 0 ? wins / gamesPlayed : 0;
    
    console.log(`[BALLDONTLIE-NFL] ${teamName}: ${wins}-${losses}-${ties}, PF: ${pointsFor}, PA: ${pointsAgainst}`);
    
    return {
      teamId: team.id,
      teamName: team.full_name || teamName,
      conference: team.conference || 'Unknown',
      division: team.division || 'Unknown',
      wins,
      losses,
      ties,
      pointsFor,
      pointsAgainst,
      pointDifferential: pointsFor - pointsAgainst,
      winPct,
      recentForm,
    };
  } catch (error) {
    console.error(`[BALLDONTLIE-NFL] Error fetching team info for ${teamName}:`, error);
    return null;
  }
}

/**
 * Get NFL team's recent game results (W/L form)
 */
export async function getNFLTeamRecentResults(teamName: string, count: number = 5): Promise<string[]> {
  const teamId = getNFLTeamId(teamName);
  if (!teamId) {
    return [];
  }
  
  try {
    // Get games for current season
    const data = await makeRequest(`/nfl/v1/games?seasons[]=2024&team_ids[]=${teamId}&per_page=50`);
    
    if (!data || !data.data) {
      return [];
    }
    
    const games = data.data as NFLGame[];
    
    // Filter completed games and sort by date (most recent first)
    const completedGames = games
      .filter((g: NFLGame) => g.status === 'Final' || g.status === 'final')
      .sort((a: NFLGame, b: NFLGame) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, count);
    
    return completedGames.map((game: NFLGame) => {
      const isHome = game.home_team.id === teamId;
      const teamScore = isHome ? game.home_team_score : game.visitor_team_score;
      const opponentScore = isHome ? game.visitor_team_score : game.home_team_score;
      
      if (teamScore > opponentScore) return 'W';
      if (teamScore < opponentScore) return 'L';
      return 'T'; // Tie
    });
  } catch (error) {
    console.error(`[BALLDONTLIE-NFL] Error fetching recent results for ${teamName}:`, error);
    return [];
  }
}

/**
 * Get NFL recent games with full details for analytics
 */
export async function getNFLRecentGames(teamName: string, count: number = 5): Promise<NFLGame[]> {
  const teamId = getNFLTeamId(teamName);
  if (!teamId) {
    return [];
  }
  
  try {
    const data = await makeRequest(`/nfl/v1/games?seasons[]=2024&team_ids[]=${teamId}&per_page=50`);
    
    if (!data || !data.data) {
      return [];
    }
    
    const games = data.data as NFLGame[];
    
    return games
      .filter((g: NFLGame) => g.status === 'Final' || g.status === 'final')
      .sort((a: NFLGame, b: NFLGame) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, count);
  } catch (error) {
    console.error(`[BALLDONTLIE-NFL] Error fetching recent games for ${teamName}:`, error);
    return [];
  }
}

/**
 * Get NFL recent matches in analytics engine format
 */
export async function getNFLRecentMatches(teamName: string, count: number = 5): Promise<RecentMatch[]> {
  const games = await getNFLRecentGames(teamName, count);
  
  return games.map(game => ({
    homeScore: String(game.home_team_score),
    awayScore: String(game.visitor_team_score),
    homeTeam: game.home_team.full_name,
    awayTeam: game.visitor_team.full_name,
    dateEvent: game.date,
  }));
}

/**
 * Get head-to-head records between two NFL teams
 */
export async function getNFLHeadToHead(homeTeam: string, awayTeam: string, seasons: number = 3): Promise<{
  homeWins: number;
  awayWins: number;
  ties: number;
  recentGames: NFLGame[];
}> {
  const homeTeamId = getNFLTeamId(homeTeam);
  const awayTeamId = getNFLTeamId(awayTeam);
  
  if (!homeTeamId || !awayTeamId) {
    return { homeWins: 0, awayWins: 0, ties: 0, recentGames: [] };
  }
  
  try {
    // Get games for both teams over multiple seasons
    const seasonYears = Array.from({ length: seasons }, (_, i) => 2024 - i);
    const seasonParams = seasonYears.map(s => `seasons[]=${s}`).join('&');
    
    const data = await makeRequest(`/nfl/v1/games?${seasonParams}&team_ids[]=${homeTeamId}&per_page=100`);
    
    if (!data || !data.data) {
      return { homeWins: 0, awayWins: 0, ties: 0, recentGames: [] };
    }
    
    const games = data.data as NFLGame[];
    
    // Filter to only head-to-head matchups
    const h2hGames = games.filter((g: NFLGame) => {
      const homeMatch = g.home_team.id === homeTeamId && g.visitor_team.id === awayTeamId;
      const awayMatch = g.home_team.id === awayTeamId && g.visitor_team.id === homeTeamId;
      return (homeMatch || awayMatch) && (g.status === 'Final' || g.status === 'final');
    });
    
    let homeWins = 0, awayWins = 0, ties = 0;
    
    for (const game of h2hGames) {
      if (game.home_team_score === game.visitor_team_score) {
        ties++;
      } else if (game.home_team.id === homeTeamId) {
        // Home team was home in this game
        if (game.home_team_score > game.visitor_team_score) {
          homeWins++;
        } else {
          awayWins++;
        }
      } else {
        // Home team was visitor in this game
        if (game.visitor_team_score > game.home_team_score) {
          homeWins++;
        } else {
          awayWins++;
        }
      }
    }
    
    console.log(`[BALLDONTLIE-NFL] H2H ${homeTeam} vs ${awayTeam}: ${homeWins}-${awayWins}-${ties} (${h2hGames.length} games)`);
    
    return {
      homeWins,
      awayWins,
      ties,
      recentGames: h2hGames.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    };
  } catch (error) {
    console.error(`[BALLDONTLIE-NFL] Error fetching H2H for ${homeTeam} vs ${awayTeam}:`, error);
    return { homeWins: 0, awayWins: 0, ties: 0, recentGames: [] };
  }
}
