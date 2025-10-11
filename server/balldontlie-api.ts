import fetch from 'node-fetch';

const BALLDONTLIE_API_KEY = process.env.BALLDONTLIE_API_KEY;
const BASE_URL = 'https://api.balldontlie.io/v1';

interface BalldontlieTeam {
  id: number;
  conference: string;
  division: string;
  city: string;
  name: string;
  full_name: string;
  abbreviation: string;
}

interface BalldontlieGame {
  id: number;
  date: string;
  season: number;
  status: string; // "7:00 pm ET", "1st Qtr", "2nd Qtr", "Halftime", "3rd Qtr", "4th Qtr", "Final"
  period: number; // 0 = not started, 1-4 = quarters, 4 = complete or in 4th
  time: string; // "3:44" during game, "" when not started/complete
  home_team: BalldontlieTeam;
  visitor_team: BalldontlieTeam;
  home_team_score: number;
  visitor_team_score: number;
}

interface BalldontlieResponse<T> {
  data: T;
  meta?: {
    next_cursor?: number;
    per_page: number;
  };
}

async function makeRequest<T>(endpoint: string, params: Record<string, any> = {}): Promise<BalldontlieResponse<T>> {
  const queryString = new URLSearchParams(
    Object.entries(params)
      .filter(([_, v]) => v !== undefined && v !== null)
      .map(([k, v]) => [k, String(v)])
  ).toString();

  const url = `${BASE_URL}${endpoint}${queryString ? `?${queryString}` : ''}`;

  const response = await fetch(url, {
    headers: {
      'Authorization': BALLDONTLIE_API_KEY || '',
    },
  });

  if (!response.ok) {
    throw new Error(`BALLDONTLIE API error: ${response.status} ${response.statusText}`);
  }

  return await response.json() as BalldontlieResponse<T>;
}

export async function getNBAGames(dates?: string[]): Promise<BalldontlieGame[]> {
  console.log('[BALLDONTLIE] Fetching NBA games...', dates ? `dates: ${dates.join(',')}` : 'all');
  
  const params: Record<string, any> = {
    per_page: 100,
  };

  if (dates && dates.length > 0) {
    dates.forEach((date, index) => {
      params[`dates[${index}]`] = date;
    });
  }

  const response = await makeRequest<BalldontlieGame[]>('/games', params);
  console.log(`[BALLDONTLIE] Retrieved ${response.data.length} NBA games`);
  return response.data;
}

export async function getLiveNBAGames(): Promise<BalldontlieGame[]> {
  console.log('[BALLDONTLIE] Fetching live NBA games...');
  const today = new Date().toISOString().split('T')[0];
  const games = await getNBAGames([today]);
  
  // Filter for games that are currently in progress
  const liveGames = games.filter(game => 
    game.period > 0 && 
    game.period <= 4 && 
    game.status !== 'Final'
  );
  
  console.log(`[BALLDONTLIE] Found ${liveGames.length} live NBA games`);
  return liveGames;
}

export function parseBalldontlieStatus(game: BalldontlieGame): 'SCHEDULED' | 'LIVE' | 'FINAL' {
  if (game.status === 'Final') return 'FINAL';
  if (game.period > 0 && game.period <= 4 && game.status !== 'Final') return 'LIVE';
  return 'SCHEDULED';
}
