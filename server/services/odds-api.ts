import fetch from 'node-fetch';
import { wrapServiceCall } from '../utils/serviceWrapper';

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
    
    if (overOutcome && underOutcome && overOutcome.point !== undefined && underOutcome.point !== undefined) {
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

// Player Props Types
export interface PlayerPropOutcome {
  name: string; // Player name
  description: string; // "Over" or "Under"
  price: number; // American odds
  point: number; // The line (e.g., 25.5 points)
}

export interface PlayerPropMarket {
  key: string; // e.g., "player_points", "player_rebounds", "player_assists"
  last_update: string;
  outcomes: PlayerPropOutcome[];
}

export interface PlayerPropBookmaker {
  key: string;
  title: string;
  markets: PlayerPropMarket[];
}

export interface PlayerPropsData {
  id: string;
  sport_key: string;
  sport_title: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers: PlayerPropBookmaker[];
}

export interface PlayerProp {
  playerName: string;
  market: string; // "points", "rebounds", "assists", "threes", "pra" (points+rebounds+assists)
  line: number;
  overOdds: number;
  underOdds: number;
  bookmaker: string;
}

// Mapping from API market keys to friendly names
const PROP_MARKET_NAMES: Record<string, string> = {
  'player_points': 'points',
  'player_rebounds': 'rebounds',
  'player_assists': 'assists',
  'player_threes': 'threes',
  'player_points_rebounds_assists': 'pra',
  'player_points_rebounds': 'pts+reb',
  'player_points_assists': 'pts+ast',
  'player_rebounds_assists': 'reb+ast',
  'player_steals': 'steals',
  'player_blocks': 'blocks',
  'player_turnovers': 'turnovers',
  'player_double_double': 'double_double',
};

// Get event ID for a specific match
export async function getEventId(sport: 'basketball_nba' | 'soccer_epl', homeTeam: string, awayTeam: string): Promise<string | null> {
  if (!ODDS_API_KEY) {
    console.error('[ODDS-API] API key not configured');
    return null;
  }

  try {
    const url = `${BASE_URL}/sports/${sport}/events?apiKey=${ODDS_API_KEY}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`[ODDS-API] Events error: ${response.status} ${response.statusText}`);
      return null;
    }

    const events = await response.json() as Array<{ id: string; home_team: string; away_team: string }>;
    
    const match = events.find(event => 
      (event.home_team.toLowerCase().includes(homeTeam.toLowerCase()) || homeTeam.toLowerCase().includes(event.home_team.toLowerCase())) &&
      (event.away_team.toLowerCase().includes(awayTeam.toLowerCase()) || awayTeam.toLowerCase().includes(event.away_team.toLowerCase()))
    );

    return match?.id || null;
  } catch (error) {
    console.error('[ODDS-API] Get event ID error:', error);
    return null;
  }
}

// Fetch player props for an NBA game
export async function getPlayerProps(eventId: string): Promise<PlayerProp[]> {
  if (!ODDS_API_KEY) {
    console.error('[ODDS-API] API key not configured');
    return [];
  }

  try {
    // Request the main prop markets - this is 1 API request
    const markets = 'player_points,player_rebounds,player_assists,player_threes';
    const url = `${BASE_URL}/sports/basketball_nba/events/${eventId}/odds?apiKey=${ODDS_API_KEY}&regions=us&markets=${markets}&oddsFormat=american`;
    
    console.log(`[ODDS-API] Fetching player props for event ${eventId}`);
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`[ODDS-API] Player props error: ${response.status} ${response.statusText}`);
      return [];
    }

    const data = await response.json() as PlayerPropsData;
    
    if (!data.bookmakers || data.bookmakers.length === 0) {
      console.log('[ODDS-API] No bookmaker data for player props');
      return [];
    }

    const props: PlayerProp[] = [];
    const bookmaker = data.bookmakers[0]; // Use first available bookmaker

    for (const market of bookmaker.markets) {
      const marketName = PROP_MARKET_NAMES[market.key] || market.key;
      
      // Group outcomes by player name
      const playerOutcomes: Record<string, { over?: PlayerPropOutcome; under?: PlayerPropOutcome }> = {};
      
      for (const outcome of market.outcomes) {
        if (!playerOutcomes[outcome.name]) {
          playerOutcomes[outcome.name] = {};
        }
        
        if (outcome.description === 'Over') {
          playerOutcomes[outcome.name].over = outcome;
        } else if (outcome.description === 'Under') {
          playerOutcomes[outcome.name].under = outcome;
        }
      }

      // Create prop entries for each player
      for (const [playerName, outcomes] of Object.entries(playerOutcomes)) {
        if (outcomes.over && outcomes.under) {
          props.push({
            playerName,
            market: marketName,
            line: outcomes.over.point,
            overOdds: outcomes.over.price,
            underOdds: outcomes.under.price,
            bookmaker: bookmaker.title,
          });
        }
      }
    }

    console.log(`[ODDS-API] Found ${props.length} player props`);
    return props;
  } catch (error) {
    console.error('[ODDS-API] Player props fetch error:', error);
    return [];
  }
}

// Get player props for a match by team names
export async function getPlayerPropsForMatch(homeTeam: string, awayTeam: string): Promise<PlayerProp[]> {
  const eventId = await getEventId('basketball_nba', homeTeam, awayTeam);
  if (!eventId) {
    console.log(`[ODDS-API] No event found for ${homeTeam} vs ${awayTeam}`);
    return [];
  }
  return getPlayerProps(eventId);
}
