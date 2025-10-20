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
      };
      statistics: Array<{
        name: string;
        displayValue: string;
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

export const fetchNBAGameSummary = memoizee(fetchNBAGameSummaryUncached, {
  maxAge: 60 * 60 * 1000,
  promise: true,
});

export const fetchEPLGameSummary = memoizee(fetchEPLGameSummaryUncached, {
  maxAge: 60 * 60 * 1000,
  promise: true,
});

export type { ESPNArticle, ESPNTeamInfo, ESPNGameSummary };
