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
        point?: number; // For spreads and totals
      }>;
    }>;
  }>;
}

// Structured odds for all three bet types
export interface AllMarketsOdds {
  moneyline?: {
    home: number;
    away: number;
    draw?: number; // For soccer
  };
  spread?: {
    home: { line: number; odds: number };
    away: { line: number; odds: number };
  };
  total?: {
    over: { line: number; odds: number };
    under: { line: number; odds: number };
  };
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
    // Fetch all three markets: moneyline (h2h), spreads, and totals
    const url = `${BASE_URL}/sports/${sport}/odds?apiKey=${ODDS_API_KEY}&regions=us&markets=h2h,spreads,totals&oddsFormat=american`;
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

// Extract structured odds from all three markets
export function extractAllMarkets(oddsData: OddsData | null): AllMarketsOdds | null {
  if (!oddsData || !oddsData.bookmakers || oddsData.bookmakers.length === 0) {
    return null;
  }

  const bookmaker = oddsData.bookmakers[0]; // Use first available bookmaker
  const result: AllMarketsOdds = {};

  // Extract moneyline (h2h)
  const h2hMarket = bookmaker.markets.find(m => m.key === 'h2h');
  if (h2hMarket) {
    const homeOutcome = h2hMarket.outcomes.find(o => o.name === oddsData.home_team);
    const awayOutcome = h2hMarket.outcomes.find(o => o.name === oddsData.away_team);
    const drawOutcome = h2hMarket.outcomes.find(o => o.name === 'Draw');
    
    result.moneyline = {
      home: homeOutcome?.price || 0,
      away: awayOutcome?.price || 0,
      ...(drawOutcome && { draw: drawOutcome.price })
    };
  }

  // Extract spreads
  const spreadsMarket = bookmaker.markets.find(m => m.key === 'spreads');
  if (spreadsMarket && spreadsMarket.outcomes.length >= 2) {
    const homeOutcome = spreadsMarket.outcomes.find(o => o.name === oddsData.home_team);
    const awayOutcome = spreadsMarket.outcomes.find(o => o.name === oddsData.away_team);
    
    if (homeOutcome && awayOutcome && homeOutcome.point !== undefined && awayOutcome.point !== undefined) {
      result.spread = {
        home: { line: homeOutcome.point, odds: homeOutcome.price },
        away: { line: awayOutcome.point, odds: awayOutcome.price }
      };
    }
  }

  // Extract totals (over/under)
  const totalsMarket = bookmaker.markets.find(m => m.key === 'totals');
  if (totalsMarket && totalsMarket.outcomes.length >= 2) {
    const overOutcome = totalsMarket.outcomes.find(o => o.name === 'Over');
    const underOutcome = totalsMarket.outcomes.find(o => o.name === 'Under');
    
    if (overOutcome && underOutcome && overOutcome.point !== undefined) {
      result.total = {
        over: { line: overOutcome.point, odds: overOutcome.price },
        under: { line: underOutcome.point, odds: underOutcome.price }
      };
    }
  }

  return result;
}

export async function getHistoricalOdds(sport: 'basketball_nba' | 'soccer_epl', homeTeam: string, awayTeam: string): Promise<HistoricalOdds[]> {
  if (!ODDS_API_KEY) {
    console.error('[ODDS-API] API key not configured');
    return [];
  }

  try {
    const currentOdds = await getOddsForMatch(sport, homeTeam, awayTeam);
    if (!currentOdds || !currentOdds.bookmakers.length) {
      console.log('[ODDS-API] No current odds available for historical analysis');
      return [];
    }

    const eventId = currentOdds.id;
    const historicalUrl = `${BASE_URL}/historical/sports/${sport}/events/${eventId}/odds?apiKey=${ODDS_API_KEY}&regions=us&markets=h2h&oddsFormat=american`;
    
    const historicalResponse = await fetch(historicalUrl);
    
    if (!historicalResponse.ok) {
      console.log('[ODDS-API] Historical odds endpoint unavailable, using snapshot only');
      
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
    }

    const historicalData = await historicalResponse.json() as any;
    
    if (!historicalData.data || historicalData.data.length === 0) {
      console.log('[ODDS-API] No historical data points available');
      return [];
    }

    const historicalOdds: HistoricalOdds[] = historicalData.data.map((snapshot: any) => {
      const bookmaker = snapshot.bookmakers?.[0];
      const h2hMarket = bookmaker?.markets?.find((m: any) => m.key === 'h2h');
      
      const homeOdds = h2hMarket?.outcomes?.find((o: any) => o.name === currentOdds.home_team)?.price || 0;
      const awayOdds = h2hMarket?.outcomes?.find((o: any) => o.name === currentOdds.away_team)?.price || 0;

      return {
        timestamp: snapshot.timestamp || new Date().toISOString(),
        odds: {
          home: homeOdds,
          away: awayOdds
        }
      };
    });

    return historicalOdds.filter(h => h.odds.home !== 0 || h.odds.away !== 0);
  } catch (error) {
    console.error('[ODDS-API] Historical odds error:', error);
    return [];
  }
}

export function analyzeLineMovement(historicalOdds: HistoricalOdds[]): string {
  if (historicalOdds.length === 0) {
    return "No odds data available";
  }

  if (historicalOdds.length === 1) {
    const current = historicalOdds[0];
    if (current.odds.home === 0 && current.odds.away === 0) {
      return "No valid odds data";
    }
    return `Current snapshot only - Home: ${current.odds.home > 0 ? '+' : ''}${current.odds.home}, Away: ${current.odds.away > 0 ? '+' : ''}${current.odds.away}`;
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
