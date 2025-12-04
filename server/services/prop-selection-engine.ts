import { getPlayerPropsForMatch, type PlayerProp } from './odds-api';
import { storage } from '../storage';
import type { InsertPropTip } from '@shared/schema';

interface PlayerRecentStats {
  playerName: string;
  points: number[];
  rebounds: number[];
  assists: number[];
  threes: number[];
  gamesPlayed: number;
}

interface PropEvaluation {
  prop: PlayerProp;
  edge: number;
  direction: 'OVER' | 'UNDER';
  recentAvg: number;
  confidence: number;
  rationale: string;
}

export async function selectBestPropForMatch(
  matchId: string,
  homeTeamName: string,
  awayTeamName: string
): Promise<InsertPropTip | null> {
  try {
    console.log(`[PROP-ENGINE] Selecting prop for ${homeTeamName} vs ${awayTeamName}`);
    
    const props = await getPlayerPropsForMatch(homeTeamName, awayTeamName);
    
    if (props.length === 0) {
      console.log('[PROP-ENGINE] No props available for this matchup');
      return null;
    }

    console.log(`[PROP-ENGINE] Evaluating ${props.length} props`);

    const playerStats = await getRecentPlayerStats(homeTeamName, awayTeamName);
    const evaluations = evaluateAllProps(props, playerStats);

    if (evaluations.length === 0) {
      console.log('[PROP-ENGINE] No evaluatable props found');
      return null;
    }

    evaluations.sort((a, b) => b.edge - a.edge);
    const bestProp = evaluations[0];

    console.log(`[PROP-ENGINE] Best prop: ${bestProp.prop.playerName} ${bestProp.direction} ${bestProp.prop.line} ${bestProp.prop.market} (edge: ${bestProp.edge.toFixed(2)}, conf: ${bestProp.confidence}%)`);

    return {
      matchId,
      playerName: bestProp.prop.playerName,
      market: bestProp.prop.market,
      line: bestProp.prop.line,
      pick: bestProp.direction,
      odds: bestProp.direction === 'OVER' ? bestProp.prop.overOdds : bestProp.prop.underOdds,
      confidence: bestProp.confidence,
      rationale: bestProp.rationale,
      playerRecentAvg: bestProp.recentAvg,
      bookmaker: bestProp.prop.bookmaker,
    };
  } catch (error) {
    console.error('[PROP-ENGINE] Error selecting prop:', error);
    return null;
  }
}

async function getRecentPlayerStats(homeTeam: string, awayTeam: string): Promise<Map<string, PlayerRecentStats>> {
  const statsMap = new Map<string, PlayerRecentStats>();
  
  try {
    console.log(`[PROP-ENGINE] Looking up player stats for ${homeTeam} vs ${awayTeam}`);
    
    const homeTeamData = await storage.getTeamByName(homeTeam);
    const awayTeamData = await storage.getTeamByName(awayTeam);
    
    if (!homeTeamData && !awayTeamData) {
      console.log('[PROP-ENGINE] No team data found, will use odds-only evaluation');
      return statsMap;
    }
    
    const teamNames = [homeTeam, awayTeam].filter(Boolean);
    
    for (const teamName of teamNames) {
      try {
        const recentMatches = await storage.getTeamGradedMatches(teamName, 10);
        
        if (!recentMatches || recentMatches.length === 0) {
          console.log(`[PROP-ENGINE] No graded matches found for ${teamName}`);
          continue;
        }
        
        console.log(`[PROP-ENGINE] Found ${recentMatches.length} graded matches for ${teamName}`);
      } catch (teamError) {
        console.log(`[PROP-ENGINE] Could not fetch stats for ${teamName}:`, teamError);
      }
    }
  } catch (error) {
    console.error('[PROP-ENGINE] Error fetching player stats:', error);
  }
  
  return statsMap;
}

function normalizePlayerName(name: string): string {
  return name.toLowerCase()
    .replace(/[^a-z\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function evaluateAllProps(props: PlayerProp[], statsMap: Map<string, PlayerRecentStats>): PropEvaluation[] {
  const evaluations: PropEvaluation[] = [];
  
  for (const prop of props) {
    const normalizedName = normalizePlayerName(prop.playerName);
    const playerStats = statsMap.get(normalizedName);
    
    const evaluation = evaluateProp(prop, playerStats);
    if (evaluation) {
      evaluations.push(evaluation);
    }
  }
  
  return evaluations;
}

function evaluateProp(prop: PlayerProp, playerStats?: PlayerRecentStats): PropEvaluation | null {
  let recentValues: number[] = [];
  
  if (playerStats) {
    switch (prop.market) {
      case 'points':
        recentValues = playerStats.points;
        break;
      case 'rebounds':
        recentValues = playerStats.rebounds;
        break;
      case 'assists':
        recentValues = playerStats.assists;
        break;
      case 'threes':
        recentValues = playerStats.threes;
        break;
    }
  }

  if (recentValues.length >= 3) {
    return evaluateWithStats(prop, recentValues);
  }
  
  return evaluateWithOdds(prop);
}

function evaluateWithStats(prop: PlayerProp, recentValues: number[]): PropEvaluation {
  const avg = recentValues.reduce((a, b) => a + b, 0) / recentValues.length;
  const stdDev = Math.sqrt(
    recentValues.reduce((sum, val) => sum + Math.pow(val - avg, 2), 0) / recentValues.length
  );
  
  const diff = avg - prop.line;
  const absDiff = Math.abs(diff);
  const percentDiff = (absDiff / prop.line) * 100;
  const zScore = stdDev > 0 ? diff / stdDev : diff;
  
  let direction: 'OVER' | 'UNDER';
  let edge: number;
  let confidence: number;
  
  if (diff > 0.5) {
    direction = 'OVER';
    edge = percentDiff * (1 + Math.min(zScore * 0.2, 0.5));
  } else if (diff < -0.5) {
    direction = 'UNDER';
    edge = percentDiff * (1 + Math.min(-zScore * 0.2, 0.5));
  } else {
    const oddsValue = calculateOddsValue(prop);
    direction = oddsValue.direction;
    edge = oddsValue.edge * 0.5;
  }
  
  const hitRate = recentValues.filter(v => 
    direction === 'OVER' ? v > prop.line : v < prop.line
  ).length / recentValues.length;
  
  confidence = Math.round(Math.min(50 + (edge * 2) + (hitRate * 25), 85));
  confidence = Math.max(50, Math.min(confidence, 85));
  
  const rationale = generateRationale(prop, direction, avg, recentValues.length, hitRate);
  
  return {
    prop,
    edge,
    direction,
    recentAvg: Math.round(avg * 10) / 10,
    confidence,
    rationale,
  };
}

function evaluateWithOdds(prop: PlayerProp): PropEvaluation {
  const { direction, edge } = calculateOddsValue(prop);
  
  const confidence = Math.round(Math.min(50 + edge, 65));
  
  const rationale = `${prop.playerName} ${direction} ${prop.line} ${prop.market} offers value at ${direction === 'OVER' ? prop.overOdds : prop.underOdds} odds.`;
  
  return {
    prop,
    edge,
    direction,
    recentAvg: prop.line,
    confidence,
    rationale,
  };
}

function calculateOddsValue(prop: PlayerProp): { direction: 'OVER' | 'UNDER'; edge: number } {
  const overProb = americanToImplied(prop.overOdds);
  const underProb = americanToImplied(prop.underOdds);
  
  const overJuice = overProb + underProb - 1;
  
  const adjOverProb = overProb - (overJuice / 2);
  const adjUnderProb = underProb - (overJuice / 2);
  
  if (adjOverProb < adjUnderProb) {
    return { direction: 'OVER', edge: (0.5 - adjOverProb) * 20 };
  } else {
    return { direction: 'UNDER', edge: (0.5 - adjUnderProb) * 20 };
  }
}

function americanToImplied(odds: number): number {
  if (odds > 0) {
    return 100 / (odds + 100);
  } else {
    return Math.abs(odds) / (Math.abs(odds) + 100);
  }
}

function generateRationale(
  prop: PlayerProp,
  direction: 'OVER' | 'UNDER',
  avg: number,
  gamesCount: number,
  hitRate: number
): string {
  const marketLabel = prop.market === 'threes' ? '3-pointers' : prop.market;
  const roundedAvg = Math.round(avg * 10) / 10;
  const hitPct = Math.round(hitRate * 100);
  
  if (direction === 'OVER') {
    return `${prop.playerName} averages ${roundedAvg} ${marketLabel} over last ${gamesCount} games (${hitPct}% hit rate on this line). Line at ${prop.line} looks favorable.`;
  } else {
    return `${prop.playerName} averages ${roundedAvg} ${marketLabel} over last ${gamesCount} games (${hitPct}% stay under rate). Line at ${prop.line} may be slightly high.`;
  }
}

export async function generatePropTipForMatch(
  matchId: string,
  homeTeamName: string,
  awayTeamName: string
): Promise<boolean> {
  const existingProp = await storage.getPropTipByMatchId(matchId);
  if (existingProp) {
    console.log(`[PROP-ENGINE] Prop tip already exists for match ${matchId}`);
    return false;
  }

  const propTip = await selectBestPropForMatch(matchId, homeTeamName, awayTeamName);
  
  if (!propTip) {
    console.log(`[PROP-ENGINE] No prop tip generated for match ${matchId}`);
    return false;
  }

  try {
    await storage.createPropTip(propTip);
    console.log(`[PROP-ENGINE] Created prop tip for ${propTip.playerName} ${propTip.pick} ${propTip.line} ${propTip.market}`);
    return true;
  } catch (error) {
    console.error('[PROP-ENGINE] Error saving prop tip:', error);
    return false;
  }
}
