import { storage } from '../storage';
import { getOddsForMatch, extractAllMarkets, type AllMarketsOdds } from './odds-api';
import type { InsertValueBet, InsertParlay, InsertParlayLeg } from '@shared/schema';

// Calculate payout for American odds
function calculatePayout(stake: number, americanOdds: number): number {
  if (americanOdds > 0) {
    // Positive odds: (stake * odds) / 100
    return Math.round((stake * americanOdds) / 100);
  } else {
    // Negative odds: (stake * 100) / abs(odds)
    return Math.round((stake * 100) / Math.abs(americanOdds));
  }
}

// Calculate combined odds for parlay
export function calculateParlayOdds(odds: number[]): number {
  // Convert American odds to decimal, multiply, convert back
  let decimalProduct = 1;
  
  for (const americanOdd of odds) {
    const decimal = americanOdd > 0 
      ? (americanOdd / 100) + 1 
      : (100 / Math.abs(americanOdd)) + 1;
    decimalProduct *= decimal;
  }
  
  // Convert back to American odds
  if (decimalProduct >= 2) {
    return Math.round((decimalProduct - 1) * 100);
  } else {
    return Math.round(-100 / (decimalProduct - 1));
  }
}

interface BetOption {
  betType: 'moneyline' | 'spread' | 'total';
  selection: string;
  odds: number;
  line?: number;
  expectedPayout: number;
}

// Analyze a match and find the best bet option
async function analyzeBestBet(
  matchId: string, 
  homeTeamName: string, 
  awayTeamName: string,
  league: string,
  machinePick: string,
  confidence: number
): Promise<BetOption | null> {
  const sport = league === 'NBA' ? 'basketball_nba' : 'soccer_epl';
  
  const oddsData = await getOddsForMatch(sport, homeTeamName, awayTeamName);
  if (!oddsData) {
    console.log(`[BETTING-LAB] No odds available for match ${matchId}`);
    return null;
  }

  const allMarkets = extractAllMarkets(oddsData);
  if (!allMarkets) {
    console.log(`[BETTING-LAB] Failed to extract markets for match ${matchId}`);
    return null;
  }

  const stake = 500; // $5.00 in cents
  const options: BetOption[] = [];

  // Option 1: Moneyline
  if (allMarkets.moneyline) {
    const mlOdds = machinePick === 'HOME' ? allMarkets.moneyline.home : allMarkets.moneyline.away;
    if (mlOdds && mlOdds !== 0) {
      options.push({
        betType: 'moneyline',
        selection: machinePick === 'HOME' ? 'home' : 'away',
        odds: mlOdds,
        expectedPayout: calculatePayout(stake, mlOdds),
      });
    }
  }

  // Option 2: Spread
  if (allMarkets.spread) {
    const spreadData = machinePick === 'HOME' ? allMarkets.spread.home : allMarkets.spread.away;
    if (spreadData && spreadData.odds !== 0) {
      const selection = machinePick === 'HOME' 
        ? `home ${spreadData.line > 0 ? '+' : ''}${spreadData.line}`
        : `away ${spreadData.line > 0 ? '+' : ''}${spreadData.line}`;
      
      options.push({
        betType: 'spread',
        selection,
        odds: spreadData.odds,
        line: spreadData.line,
        expectedPayout: calculatePayout(stake, spreadData.odds),
      });
    }
  }

  // Option 3: Total (Over/Under)
  // Machine doesn't predict totals, so we'll skip this for value bets
  // but include it in future improvements if we add total predictions

  if (options.length === 0) {
    console.log(`[BETTING-LAB] No valid betting options for match ${matchId}`);
    return null;
  }

  // Pick the option with highest expected payout
  const bestOption = options.reduce((best, current) => 
    current.expectedPayout > best.expectedPayout ? current : best
  );

  console.log(`[BETTING-LAB] Best bet for ${matchId}: ${bestOption.betType} ${bestOption.selection} at ${bestOption.odds} (payout: $${(bestOption.expectedPayout / 100).toFixed(2)})`);
  
  return bestOption;
}

// Main analysis function - runs daily
export async function analyzeValueBets() {
  console.log('[BETTING-LAB] Starting value bet analysis...');

  try {
    // Find today's scheduled matches
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const matches = await storage.getMatches();
    const upcomingMatches = matches.filter(
      m => m.status === 'SCHEDULED' && new Date(m.startTime) >= now && new Date(m.startTime) < tomorrow
    );

    console.log(`[BETTING-LAB] Found ${upcomingMatches.length} upcoming matches`);

    let valueBetsCreated = 0;
    const highConfidencePicks: Array<{
      matchId: string;
      betType: string;
      selection: string;
      odds: number;
      line?: number;
      confidence: number;
      league: string;
    }> = [];

    for (const match of upcomingMatches) {
      const prediction = await storage.getPredictionByMatchId(match.id);
      
      if (!prediction || !prediction.machinePick || prediction.machinePick === 'DRAW') {
        continue;
      }

      // Only bet on high-confidence games (70%+)
      if (prediction.confidencePct < 70) {
        continue;
      }

      const homeTeam = await storage.getTeamById(match.homeTeamId);
      const awayTeam = await storage.getTeamById(match.awayTeamId);

      if (!homeTeam || !awayTeam) {
        console.log(`[BETTING-LAB] Missing team data for match ${match.id}`);
        continue;
      }

      const bestBet = await analyzeBestBet(
        match.id,
        homeTeam.name,
        awayTeam.name,
        match.league,
        prediction.machinePick,
        prediction.confidencePct
      );

      if (!bestBet) {
        continue;
      }

      // Check if we already have a value bet for this match
      const existingBets = await storage.getValueBetsByMatchId(match.id);
      if (existingBets && existingBets.length > 0) {
        console.log(`[BETTING-LAB] Value bet already exists for match ${match.id}`);
        continue;
      }

      // Create value bet
      const valueBet: InsertValueBet = {
        matchId: match.id,
        league: match.league,
        betType: bestBet.betType,
        selection: bestBet.selection,
        odds: bestBet.odds,
        line: bestBet.line,
        confidence: prediction.confidencePct,
        stake: 500, // $5.00
        outcome: null,
        payout: null,
      };

      await storage.createValueBet(valueBet);
      valueBetsCreated++;

      // Track for parlay building
      highConfidencePicks.push({
        matchId: match.id,
        betType: bestBet.betType,
        selection: bestBet.selection,
        odds: bestBet.odds,
        line: bestBet.line,
        confidence: prediction.confidencePct,
        league: match.league,
      });

      console.log(`[BETTING-LAB] Created value bet: ${match.league} ${bestBet.selection} at ${bestBet.odds}`);
    }

    console.log(`[BETTING-LAB] Created ${valueBetsCreated} value bets`);

    // Build parlays from high-confidence picks
    if (highConfidencePicks.length >= 2) {
      await buildParlays(highConfidencePicks);
    } else {
      console.log(`[BETTING-LAB] Not enough high-confidence picks for parlays (need 2+, have ${highConfidencePicks.length})`);
    }

  } catch (error) {
    console.error('[BETTING-LAB] Error in value bet analysis:', error);
  }
}

// Build parlay combinations from high-confidence picks
async function buildParlays(picks: Array<{
  matchId: string;
  betType: string;
  selection: string;
  odds: number;
  line?: number;
  confidence: number;
  league: string;
}>) {
  console.log(`[BETTING-LAB] Building parlays from ${picks.length} high-confidence picks...`);

  // Group picks by league (parlays should only include same-league games)
  const picksByLeague = picks.reduce((acc, pick) => {
    if (!acc[pick.league]) {
      acc[pick.league] = [];
    }
    acc[pick.league].push(pick);
    return acc;
  }, {} as Record<string, typeof picks>);

  let parlaysCreated = 0;

  // Build parlays for each league
  for (const [league, leaguePicks] of Object.entries(picksByLeague)) {
    // Sort by confidence (highest first)
    const sortedPicks = [...leaguePicks].sort((a, b) => b.confidence - a.confidence);

    // Create 2-leg parlay (if we have at least 2 picks)
    if (sortedPicks.length >= 2) {
      await createParlay(sortedPicks.slice(0, 2), `2-Leg ${league} Parlay`, league);
      parlaysCreated++;
    }

    // Create 3-leg parlay (if we have at least 3 picks)
    if (sortedPicks.length >= 3) {
      await createParlay(sortedPicks.slice(0, 3), `3-Leg ${league} Parlay`, league);
      parlaysCreated++;
    }

    // Create 4-leg parlay (if we have at least 4 picks)
    if (sortedPicks.length >= 4) {
      await createParlay(sortedPicks.slice(0, 4), `4-Leg ${league} Parlay`, league);
      parlaysCreated++;
    }

    // Create 5-leg parlay (if we have at least 5 picks)
    if (sortedPicks.length >= 5) {
      await createParlay(sortedPicks.slice(0, 5), `5-Leg ${league} Parlay`, league);
      parlaysCreated++;
    }
  }

  console.log(`[BETTING-LAB] Created ${parlaysCreated} parlays`);
}

async function createParlay(
  legs: Array<{
    matchId: string;
    betType: string;
    selection: string;
    odds: number;
    line?: number;
    confidence: number;
    league: string;
  }>,
  name: string,
  league: string
) {
  const oddsArray = legs.map(leg => leg.odds);
  const totalOdds = calculateParlayOdds(oddsArray);

  const parlay: InsertParlay = {
    name,
    league,
    legsCount: legs.length,
    totalOdds,
    stake: 500, // $5.00
    outcome: null,
    payout: null,
  };

  const parlayId = await storage.createParlay(parlay);

  for (const leg of legs) {
    const parlayLeg: InsertParlayLeg = {
      parlayId,
      matchId: leg.matchId,
      league: leg.league,
      betType: leg.betType,
      selection: leg.selection,
      odds: leg.odds,
      line: leg.line,
      confidence: leg.confidence,
      outcome: null,
    };

    await storage.createParlayLeg(parlayLeg);
  }

  console.log(`[BETTING-LAB] Created ${name} with ${legs.length} legs at combined odds ${totalOdds}`);
}
