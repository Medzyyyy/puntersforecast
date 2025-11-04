import { storage } from '../storage';
import type { Match, ValueBet, Parlay, ParlayLeg } from '@shared/schema';

// Calculate payout for American odds
function calculatePayout(stake: number, americanOdds: number): number {
  if (americanOdds > 0) {
    return Math.round((stake * americanOdds) / 100);
  } else {
    return Math.round((stake * 100) / Math.abs(americanOdds));
  }
}

// Grade a single value bet
async function gradeValueBet(
  bet: ValueBet, 
  match: Match,
  officialResult: 'HOME' | 'AWAY' | 'DRAW'
): Promise<{ outcome: string; payout: number }> {
  let outcome: 'won' | 'lost' | 'push' = 'lost';
  let payout = -bet.stake; // Default to loss (negative)

  // Grade based on bet type
  if (bet.betType === 'moneyline') {
    // Moneyline: did the selected team win?
    const selection = bet.selection.toLowerCase();
    
    if ((selection === 'home' && officialResult === 'HOME') ||
        (selection === 'away' && officialResult === 'AWAY') ||
        (selection === 'draw' && officialResult === 'DRAW')) {
      outcome = 'won';
      payout = calculatePayout(bet.stake, bet.odds);
    } else {
      outcome = 'lost';
      payout = -bet.stake;
    }
  } else if (bet.betType === 'spread') {
    // Spread: did the team cover?
    if (!bet.line) {
      console.error(`[BETTING-LAB-GRADER] Spread bet missing line: ${bet.id}`);
      return { outcome: 'lost', payout: -bet.stake };
    }

    const selection = bet.selection.toLowerCase();
    const isHome = selection.includes('home');
    const line = bet.line;

    if (isHome) {
      const adjustedHomeScore = match.scoreHome + line;
      if (adjustedHomeScore > match.scoreAway) {
        outcome = 'won';
        payout = calculatePayout(bet.stake, bet.odds);
      } else if (adjustedHomeScore === match.scoreAway) {
        outcome = 'push';
        payout = 0; // Push returns stake
      } else {
        outcome = 'lost';
        payout = -bet.stake;
      }
    } else {
      const adjustedAwayScore = match.scoreAway + line;
      if (adjustedAwayScore > match.scoreHome) {
        outcome = 'won';
        payout = calculatePayout(bet.stake, bet.odds);
      } else if (adjustedAwayScore === match.scoreHome) {
        outcome = 'push';
        payout = 0;
      } else {
        outcome = 'lost';
        payout = -bet.stake;
      }
    }
  } else if (bet.betType === 'total') {
    // Total: did it go over or under?
    if (!bet.line) {
      console.error(`[BETTING-LAB-GRADER] Total bet missing line: ${bet.id}`);
      return { outcome: 'lost', payout: -bet.stake };
    }

    const totalScore = match.scoreHome + match.scoreAway;
    const selection = bet.selection.toLowerCase();

    if (selection === 'over') {
      if (totalScore > bet.line) {
        outcome = 'won';
        payout = calculatePayout(bet.stake, bet.odds);
      } else if (totalScore === bet.line) {
        outcome = 'push';
        payout = 0;
      } else {
        outcome = 'lost';
        payout = -bet.stake;
      }
    } else if (selection === 'under') {
      if (totalScore < bet.line) {
        outcome = 'won';
        payout = calculatePayout(bet.stake, bet.odds);
      } else if (totalScore === bet.line) {
        outcome = 'push';
        payout = 0;
      } else {
        outcome = 'lost';
        payout = -bet.stake;
      }
    }
  }

  return { outcome, payout };
}

// Grade all parlays that include this match
async function gradeParlaysForMatch(matchId: string) {
  // Find all parlay legs for this match
  const allParlays = await storage.getAllParlays();
  
  for (const parlay of allParlays) {
    // Skip already graded parlays
    if (parlay.outcome) continue;

    const legs = await storage.getParlayLegs(parlay.id);
    const matchLeg = legs.find(leg => leg.matchId === matchId);
    
    if (!matchLeg) continue; // This parlay doesn't include this match

    // Check if all legs are graded
    const allLegsGraded = legs.every(leg => leg.outcome !== null);
    
    if (!allLegsGraded) {
      console.log(`[BETTING-LAB-GRADER] Parlay ${parlay.id} has ungraded legs, skipping for now`);
      continue;
    }

    // All legs are graded - determine parlay outcome
    const hasLoss = legs.some(leg => leg.outcome === 'lost');
    const hasPush = legs.some(leg => leg.outcome === 'push');
    const allWins = legs.every(leg => leg.outcome === 'won');

    let parlayOutcome: 'won' | 'lost' | 'push';
    let parlayPayout: number;

    if (hasLoss) {
      parlayOutcome = 'lost';
      parlayPayout = -parlay.stake;
    } else if (allWins) {
      parlayOutcome = 'won';
      parlayPayout = calculatePayout(parlay.stake, parlay.totalOdds);
    } else if (hasPush) {
      // With pushes, parlay is typically refunded (or odds recalculated)
      // For simplicity, we'll treat it as a push
      parlayOutcome = 'push';
      parlayPayout = 0;
    } else {
      parlayOutcome = 'lost';
      parlayPayout = -parlay.stake;
    }

    // Update parlay
    await storage.updateParlay(parlay.id, {
      outcome: parlayOutcome,
      payout: parlayPayout,
      gradedAt: new Date(),
    });

    // Update bankroll
    const currentBankroll = await storage.getCurrentBankroll();
    const newBankroll = currentBankroll + parlayPayout;

    await storage.createBankrollHistory({
      balance: newBankroll,
      change: parlayPayout,
      betType: 'parlay',
      betId: parlay.id,
      description: `${parlay.name} (${parlayOutcome === 'won' ? 'Won' : parlayOutcome === 'push' ? 'Push' : 'Lost'})`,
    });

    console.log(`[BETTING-LAB-GRADER] Graded parlay ${parlay.id}: ${parlayOutcome}, payout: $${(parlayPayout / 100).toFixed(2)}`);
  }
}

// Main grading function - called after a match is graded
export async function gradeBettingLabBets(matchId: string) {
  console.log(`[BETTING-LAB-GRADER] Grading betting lab bets for match ${matchId}`);

  try {
    const match = await storage.getMatch(matchId);
    if (!match || !match.officialResult) {
      console.log(`[BETTING-LAB-GRADER] Match ${matchId} not found or not officially graded yet`);
      return;
    }

    const officialResult = match.officialResult as 'HOME' | 'AWAY' | 'DRAW';

    // Grade value bets
    const valueBets = await storage.getValueBetsByMatchId(matchId);
    
    for (const bet of valueBets) {
      // Skip already graded bets
      if (bet.outcome) {
        console.log(`[BETTING-LAB-GRADER] Value bet ${bet.id} already graded`);
        continue;
      }

      const { outcome, payout } = await gradeValueBet(bet, match, officialResult);

      // Update value bet
      await storage.updateValueBet(bet.id, {
        outcome,
        payout,
        gradedAt: new Date(),
      });

      // Update bankroll
      const currentBankroll = await storage.getCurrentBankroll();
      const newBankroll = currentBankroll + payout;

      await storage.createBankrollHistory({
        balance: newBankroll,
        change: payout,
        betType: 'value_bet',
        betId: bet.id,
        description: `${bet.league} ${bet.selection} ${bet.odds > 0 ? '+' : ''}${bet.odds} (${outcome === 'won' ? 'Won' : outcome === 'push' ? 'Push' : 'Lost'})`,
      });

      console.log(`[BETTING-LAB-GRADER] Graded value bet ${bet.id}: ${outcome}, payout: $${(payout / 100).toFixed(2)}, new bankroll: $${(newBankroll / 100).toFixed(2)}`);
    }

    // Grade parlay legs for this match
    const allParlays = await storage.getAllParlays();
    
    for (const parlay of allParlays) {
      const legs = await storage.getParlayLegs(parlay.id);
      const matchLeg = legs.find(leg => leg.matchId === matchId);
      
      if (!matchLeg || matchLeg.outcome) continue;

      // Grade this specific leg
      const legBet = {
        id: matchLeg.id,
        matchId: matchLeg.matchId,
        betType: matchLeg.betType,
        selection: matchLeg.selection,
        odds: matchLeg.odds,
        line: matchLeg.line,
        stake: 0, // Not used for legs
      } as ValueBet;

      const { outcome } = await gradeValueBet(legBet, match, officialResult);
      
      await storage.updateParlayLeg(matchLeg.id, { outcome });
      
      console.log(`[BETTING-LAB-GRADER] Graded parlay leg ${matchLeg.id}: ${outcome}`);
    }

    // Check and grade complete parlays
    await gradeParlaysForMatch(matchId);

  } catch (error) {
    console.error(`[BETTING-LAB-GRADER] Error grading bets for match ${matchId}:`, error);
  }
}
