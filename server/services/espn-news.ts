import memoizee from "memoizee";

const ESPN_BASE_URL = "https://site.api.espn.com/apis/site/v2/sports";

interface ESPNArticle {
  headline: string;
  description?: string;
  published: string;
  type: string;
  premium?: boolean;
  links?: {
    web?: {
      href: string;
    };
  };
}

interface ESPNNewsResponse {
  articles: ESPNArticle[];
}

interface ESPNTeamInfo {
  team: {
    id: string;
    displayName: string;
    abbreviation: string;
    standingSummary?: string;
    record?: {
      items: Array<{
        summary: string;
        stats: Array<{
          name: string;
          value: number;
        }>;
      }>;
    };
    nextEvent?: Array<{
      name: string;
      date: string;
    }>;
  };
}

interface ESPNGameSummary {
  boxscore?: {
    teams: Array<{
      team: {
        displayName: string;
        abbreviation: string;
        id: string;
      };
      statistics: Array<{
        name: string;
        displayValue: string;
      }>;
    }>;
    players?: Array<{
      team: {
        id: string;
        displayName: string;
        abbreviation: string;
      };
      statistics: Array<{
        name: string;
        keys: string[];
        text: string;
        labels: string[];
        descriptions: string[];
        athletes: Array<{
          athlete: {
            id: string;
            displayName: string;
            shortName: string;
            position?: {
              abbreviation: string;
            };
          };
          starter: boolean;
          stats: string[]; // Array of stat values matching keys
        }>;
      }>;
    }>;
  };
  header?: {
    competitions: Array<{
      competitors: Array<{
        team: {
          displayName: string;
        };
        score: string;
        records: Array<{
          summary: string;
        }>;
      }>;
    }>;
  };
  article?: {
    headline: string;
    description: string;
  };
}

async function fetchNBANewsUncached(): Promise<ESPNArticle[]> {
  try {
    const url = `${ESPN_BASE_URL}/basketball/nba/news`;
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`[ESPN-NEWS] NBA news fetch failed: ${response.status}`);
      return [];
    }

    const data: ESPNNewsResponse = await response.json();
    return data.articles || [];
  } catch (error) {
    console.error("[ESPN-NEWS] Error fetching NBA news:", error);
    return [];
  }
}

async function fetchEPLNewsUncached(): Promise<ESPNArticle[]> {
  try {
    const url = `${ESPN_BASE_URL}/soccer/eng.1/news`;
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`[ESPN-NEWS] EPL news fetch failed: ${response.status}`);
      return [];
    }

    const data: ESPNNewsResponse = await response.json();
    return data.articles || [];
  } catch (error) {
    console.error("[ESPN-NEWS] Error fetching EPL news:", error);
    return [];
  }
}

async function fetchNBATeamInfoUncached(teamId: string): Promise<ESPNTeamInfo | null> {
  try {
    const url = `${ESPN_BASE_URL}/basketball/nba/teams/${teamId}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`[ESPN-TEAM] NBA team info fetch failed for ${teamId}: ${response.status}`);
      return null;
    }

    const data: ESPNTeamInfo = await response.json();
    return data;
  } catch (error) {
    console.error(`[ESPN-TEAM] Error fetching NBA team ${teamId}:`, error);
    return null;
  }
}

async function fetchEPLTeamInfoUncached(teamId: string): Promise<ESPNTeamInfo | null> {
  try {
    const url = `${ESPN_BASE_URL}/soccer/eng.1/teams/${teamId}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`[ESPN-TEAM] EPL team info fetch failed for ${teamId}: ${response.status}`);
      return null;
    }

    const data: ESPNTeamInfo = await response.json();
    return data;
  } catch (error) {
    console.error(`[ESPN-TEAM] Error fetching EPL team ${teamId}:`, error);
    return null;
  }
}

async function fetchNBAGameSummaryUncached(gameId: string): Promise<ESPNGameSummary | null> {
  try {
    const url = `${ESPN_BASE_URL}/basketball/nba/summary?event=${gameId}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`[ESPN-GAME] NBA game summary fetch failed for ${gameId}: ${response.status}`);
      return null;
    }

    const data: ESPNGameSummary = await response.json();
    return data;
  } catch (error) {
    console.error(`[ESPN-GAME] Error fetching NBA game ${gameId}:`, error);
    return null;
  }
}

async function fetchEPLGameSummaryUncached(gameId: string): Promise<ESPNGameSummary | null> {
  try {
    const url = `${ESPN_BASE_URL}/soccer/eng.1/summary?event=${gameId}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`[ESPN-GAME] EPL game summary fetch failed for ${gameId}: ${response.status}`);
      return null;
    }

    const data: ESPNGameSummary = await response.json();
    return data;
  } catch (error) {
    console.error(`[ESPN-GAME] Error fetching EPL game ${gameId}:`, error);
    return null;
  }
}

export const fetchNBANews = memoizee(fetchNBANewsUncached, {
  maxAge: 30 * 60 * 1000,
  promise: true,
});

export const fetchEPLNews = memoizee(fetchEPLNewsUncached, {
  maxAge: 30 * 60 * 1000,
  promise: true,
});

export const fetchNBATeamInfo = memoizee(fetchNBATeamInfoUncached, {
  maxAge: 60 * 60 * 1000,
  promise: true,
});

export const fetchEPLTeamInfo = memoizee(fetchEPLTeamInfoUncached, {
  maxAge: 60 * 60 * 1000,
  promise: true,
});

async function fetchMLBTeamInfoUncached(abbr: string): Promise<ESPNTeamInfo | null> {
  try {
    const url = `${ESPN_BASE_URL}/baseball/mlb/teams/${abbr}`;
    const response = await fetch(url);

    if (!response.ok) {
      console.error(`[ESPN-TEAM] MLB team info fetch failed for ${abbr}: ${response.status}`);
      return null;
    }

    const data: ESPNTeamInfo = await response.json();
    return data;
  } catch (error) {
    console.error(`[ESPN-TEAM] Error fetching MLB team ${abbr}:`, error);
    return null;
  }
}

export const fetchMLBTeamInfo = memoizee(fetchMLBTeamInfoUncached, {
  maxAge: 60 * 60 * 1000,
  promise: true,
});

export const fetchNBAGameSummary = memoizee(fetchNBAGameSummaryUncached, {
  maxAge: 60 * 60 * 1000,
  promise: true,
});

export const fetchEPLGameSummary = memoizee(fetchEPLGameSummaryUncached, {
  maxAge: 60 * 60 * 1000,
  promise: true,
});

/**
 * Parse player statistics from ESPN boxscore data
 * @param boxscoreData - ESPN boxscore data from game summary
 * @param matchId - Internal match ID for reference
 * @param teamMappings - Map of ESPN team ID to internal team ID
 * @returns Array of player statistics ready for database insertion
 */
export function parseESPNPlayerStats(
  boxscoreData: ESPNGameSummary['boxscore'],
  matchId: string,
  teamMappings: Map<string, string> // ESPN team ID -> internal team ID
) {
  if (!boxscoreData?.players || !boxscoreData.players.length) {
    return [];
  }

  const playerStats: any[] = [];

  for (const teamData of boxscoreData.players) {
    const espnTeamId = teamData.team.id;
    const internalTeamId = teamMappings.get(espnTeamId);

    if (!internalTeamId) {
      console.warn(`[ESPN-PLAYER-STATS] Team ID mapping not found for ESPN team ${espnTeamId}`);
      continue;
    }

    // ESPN provides different stat categories (usually just one category with all stats)
    for (const statCategory of teamData.statistics) {
      const keys = statCategory.keys; // e.g., ['MIN', 'FG', '3PT', 'FT', 'OREB', 'DREB', 'REB', 'AST', 'STL', 'BLK', 'TO', 'PF', 'PTS']

      for (const athleteData of statCategory.athletes) {
        // Skip entries with no athlete name (e.g. team totals or DNP rows)
        if (!athleteData.athlete?.displayName) continue;
        const stats = athleteData.stats; // Array of values matching keys
        const statMap = new Map<string, string>();

        // Create a map of stat keys to values
        keys.forEach((key, index) => {
          statMap.set(key, stats[index] || '0');
        });

        // Helper to parse stat value (handles "X-Y" format)
        const parseStat = (key: string, index: number = 0): number => {
          const value = statMap.get(key) || '0';
          if (value.includes('-')) {
            const parts = value.split('-');
            return parseInt(parts[index] || '0', 10) || 0;
          }
          return parseInt(value, 10) || 0;
        };

        // Parse NBA stats (using actual ESPN key names)
        const playerStat = {
          matchId,
          teamId: internalTeamId,
          playerName: athleteData.athlete.displayName,
          playerApiId: athleteData.athlete.id,
          isStarter: athleteData.starter,
          position: athleteData.athlete.position?.abbreviation || null,
          
          // Universal
          minutes: statMap.get('minutes') || '0',
          
          // NBA stats
          points: parseStat('points'),
          rebounds: parseStat('rebounds'),
          assists: parseStat('assists'),
          steals: parseStat('steals'),
          blocks: parseStat('blocks'),
          turnovers: parseStat('turnovers'),
          fouls: parseStat('personalFouls'),
          fieldGoalsMade: parseStat('fieldGoalsMade-fieldGoalsAttempted', 0), // "X-Y" format
          fieldGoalsAttempted: parseStat('fieldGoalsMade-fieldGoalsAttempted', 1),
          threePointersMade: parseStat('threePointFieldGoalsMade-threePointFieldGoalsAttempted', 0),
          threePointersAttempted: parseStat('threePointFieldGoalsMade-threePointFieldGoalsAttempted', 1),
          freeThrowsMade: parseStat('freeThrowsMade-freeThrowsAttempted', 0),
          freeThrowsAttempted: parseStat('freeThrowsMade-freeThrowsAttempted', 1),
          plusMinus: parseStat('plusMinus'),
        };

        playerStats.push(playerStat);
      }
    }
  }

  return playerStats;
}

export type { ESPNArticle, ESPNTeamInfo, ESPNGameSummary };
