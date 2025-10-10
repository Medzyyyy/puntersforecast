import fetch from 'node-fetch';

const ODDS_API_KEY = process.env.ODDS_API_KEY;
const BASE_URL = 'https://api.the-odds-api.com/v4';

export interface OddsData {
  sport: string;
  id: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers: Array<{
    key: string;
    title: string;
    markets: Array<{
      key: string;
      outcomes: Array<{
        name: string;
        price: number;
      }>;
    }>;
  }>;
}

export interface HistoricalOdds {
  timestamp: string;
  odds: {
    home: number;
    away: number;
  };
}

export async function getOddsForMatch(sport: 'basketball_nba' | 'soccer_epl', homeTeam: string, awayTeam: string): Promise<OddsData | null> {
  if (!ODDS_API_KEY) {
    console.error('[ODDS-API] API key not configured');
    return null;
  }

  try {
    const url = `${BASE_URL}/sports/${sport}/odds?apiKey=${ODDS_API_KEY}&regions=us&markets=h2h&oddsFormat=american`;
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`[ODDS-API] Error: ${response.status} ${response.statusText}`);
      return null;
    }

    const data = await response.json() as OddsData[];
    
    const match = data.find(game => 
      (game.home_team.toLowerCase().includes(homeTeam.toLowerCase()) || homeTeam.toLowerCase().includes(game.home_team.toLowerCase())) &&
      (game.away_team.toLowerCase().includes(awayTeam.toLowerCase()) || awayTeam.toLowerCase().includes(game.away_team.toLowerCase()))
    );

    return match || null;
  } catch (error) {
    console.error('[ODDS-API] Fetch error:', error);
    return null;
  }
}

export async function getHistoricalOdds(sport: 'basketball_nba' | 'soccer_epl', homeTeam: string, awayTeam: string): Promise<HistoricalOdds[]> {
  if (!ODDS_API_KEY) {
    console.error('[ODDS-API] API key not configured');
    return [];
  }

  try {
    const currentOdds = await getOddsForMatch(sport, homeTeam, awayTeam);
    if (!currentOdds || !currentOdds.bookmakers.length) {
      return [];
    }

    const h2hMarket = currentOdds.bookmakers[0].markets.find(m => m.key === 'h2h');
    if (!h2hMarket) {
      return [];
    }

    const homeOdds = h2hMarket.outcomes.find(o => o.name === currentOdds.home_team)?.price || 0;
    const awayOdds = h2hMarket.outcomes.find(o => o.name === currentOdds.away_team)?.price || 0;

    return [{
      timestamp: new Date().toISOString(),
      odds: {
        home: homeOdds,
        away: awayOdds
      }
    }];
  } catch (error) {
    console.error('[ODDS-API] Historical odds error:', error);
    return [];
  }
}

export function analyzeLineMovement(historicalOdds: HistoricalOdds[]): string {
  if (historicalOdds.length < 2) {
    return "Insufficient data for line movement analysis";
  }

  const initial = historicalOdds[0];
  const current = historicalOdds[historicalOdds.length - 1];

  const homeMovement = current.odds.home - initial.odds.home;
  const awayMovement = current.odds.away - initial.odds.away;

  if (Math.abs(homeMovement) < 10 && Math.abs(awayMovement) < 10) {
    return "Minimal line movement, odds relatively stable";
  }

  if (homeMovement > 0) {
    return `Sharp money on away team - home odds lengthened by ${Math.abs(homeMovement)} points`;
  } else if (homeMovement < 0) {
    return `Sharp money on home team - home odds shortened by ${Math.abs(homeMovement)} points`;
  }

  return "Line movement inconclusive";
}
