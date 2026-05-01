import OpenAI from "openai";
import { storage } from "./storage";
import type { InsertPrediction, Team, Match } from "@shared/schema";
import { getOddsForMatch, getHistoricalOdds, analyzeLineMovement } from "./services/odds-api";
import { getNBARecentMatches, getNFLRecentMatches, getNFLTeamStats, getNFLH2H, getNBATeamInfo, type NFLTeamStats, type H2HRecord } from "./services/espn-team-stats";
import { getEPLRecentMatches } from "./services/epl-form-calculator";
import { getMatchXGForms, getTeamXGForm, getTeamXGFormForUCL, formatXGFormForPrompt, type EPLTeamXGForm } from "./services/understat";
import { 
  searchMatchNews, 
  searchPlayerNews, 
  searchTeamForm, 
  searchBreakingNews, 
  summarizeNews 
} from "./services/brave-search-api";
import { getHistoricalMatchups, formatHistoryForPrompt } from "./matchup-history";
import { getESPNInjuries, formatInjuriesForAI, getCriticalInjuries, isLikelyNonRotationPlayer, type InjuryReport } from "./services/espn-injuries";
import { getTeamTopPlayers as getTeamTopPlayersBasketball } from "./services/espn-nba";
import { getTeamTopPlayers as getTeamTopPlayersFootball, getEPLInjuries } from "./services/espn-epl";
import { getNFLInjuries, getTeamTopPlayers as getTeamTopPlayersNFL } from "./services/espn-nfl";
import { getMLBInjuries, getTeamTopPlayers as getTeamTopPlayersMLB, MLB_TEAM_ABBR_MAP, getMLBGamePitchers, type MLBGamePitchers } from "./services/espn-mlb";
import { getTeamTopPlayers as getTeamTopPlayersNHL } from "./services/nhl-api";
import { getSoccerTeamStats, formatSoccerAnalyticsForPrompt, type SoccerTeamStats } from "./services/soccer-analytics";
import { getFBrefMatchStats, formatFBrefForPrompt, hasFBrefData, type FBrefSquadStats } from "./services/fbref";
import { getNBAAdvancedStats, getNFLAdvancedStats, getNHLAdvancedStats, type NBAAdvancedStats, type NFLAdvancedStats, type NHLAdvancedStats } from "./services/espn-advanced-stats";
import { getNBAStandings, getNBATeamSeasonStats, getNBAH2H, type NBAStanding, type NBATeamSeasonStats, type NBAH2HResult } from "./services/nba-stats";
import { getBaseballSavantStats, type BaseballSavantStats } from "./services/baseball-savant";
import { 
  fetchNBANews, 
  fetchEPLNews, 
  fetchNBATeamInfo, 
  fetchEPLTeamInfo,
  fetchMLBTeamInfo,
  fetchNBAGameSummary,
  fetchEPLGameSummary,
  type ESPNArticle,
  type ESPNTeamInfo,
  type ESPNGameSummary
} from "./services/espn-news";
import { calculateWinProbability } from "./analytics-engine";
import { calibrateProjectedScores } from "./services/score-calibration";
import { detectSeasonContext, type SeasonContext } from "./services/season-context";
import { detectMatchContext, type MatchContext } from "./services/match-context";
import { db } from "./db";
import { teamPerformanceMemory, playerGameStats, teams, matches, teamScoreBias, teamBettingPatterns, type TeamBettingPatterns } from "@shared/schema";
import { eq, and, desc, sql, or } from "drizzle-orm";
import { calculateTeamMetrics, type TeamPerformanceMetrics } from "./services/ml/player-stats-aggregator";
import { calculateBayesianReliability } from "./services/ml/bayesian-reliability";
import { generatePropTipForMatch } from "./services/prop-selection-engine";
import { calculateProjectedScores as calculateSpreadPredictionScores } from "./services/spread-prediction-service";
import { getPlayerPropSignals, computePropEdgeAdjustment, dedupeSignals, type PropSignalsResult } from "./services/ml/player-prop-patterns";
import { getAFLGameTips, getAFLStandings, findStanding, getAFLH2H } from "./services/squiggle-api";
import { getSBRSignalsForMatch, formatSBRSignalsForPrompt } from "./services/sbr";
import {
  buildKnownPlayerMap,
  validateNames,
  stripViolations,
  extractCandidateNames,
  type PlayerViolation,
  type KnownPlayer,
} from "./services/player-name-validator";

interface ProjectedScores {
  homeScore: number;
  awayScore: number;
  homeTeamName: string;
  awayTeamName: string;
  dataQuality: 'high' | 'medium' | 'low';
  headToHeadAdjusted?: boolean;
}

interface HeadToHeadResult {
  homeTeamScore: number;
  awayTeamScore: number;
  matchCount: number;
  source?: 'current_season' | 'historical' | 'combined';
}

/**
 * Get head-to-head matchup history between two teams from completed matches
 * For EPL: Also uses historical data from football.json (openfootball)
 * Returns average scores from previous matchups
 */
async function getHeadToHeadScores(
  homeTeamId: string, 
  awayTeamId: string,
  homeTeamName?: string,
  awayTeamName?: string,
  league?: string
): Promise<HeadToHeadResult | null> {
  try {
    // Find previous matchups between these two teams from current season (either direction)
    const previousMatchups = await db
      .select({
        homeTeamId: matches.homeTeamId,
        awayTeamId: matches.awayTeamId,
        scoreHome: matches.scoreHome,
        scoreAway: matches.scoreAway,
      })
      .from(matches)
      .where(
        and(
          eq(matches.status, 'FINAL'),
          or(
            and(eq(matches.homeTeamId, homeTeamId), eq(matches.awayTeamId, awayTeamId)),
            and(eq(matches.homeTeamId, awayTeamId), eq(matches.awayTeamId, homeTeamId))
          )
        )
      )
      .orderBy(desc(matches.startTime))
      .limit(5); // Last 5 head-to-head matchups
    
    // Calculate current season H2H
    let homeTeamTotalScore = 0;
    let awayTeamTotalScore = 0;
    let currentSeasonCount = 0;
    
    for (const match of previousMatchups) {
      if (match.scoreHome === null || match.scoreAway === null) continue;
      
      if (match.homeTeamId === homeTeamId) {
        homeTeamTotalScore += match.scoreHome;
        awayTeamTotalScore += match.scoreAway;
      } else {
        homeTeamTotalScore += match.scoreAway;
        awayTeamTotalScore += match.scoreHome;
      }
      currentSeasonCount++;
    }
    
    // For EPL: Also fetch historical data from football.json
    if (league === 'EPL' && homeTeamName && awayTeamName) {
      try {
        const { getHeadToHead } = await import('./football-json-service');
        const historicalH2H = await getHeadToHead(homeTeamName, awayTeamName, 10);
        
        if (historicalH2H.matches.length > 0) {
          let histHomeTotal = 0;
          let histAwayTotal = 0;
          
          for (const match of historicalH2H.matches) {
            const isHomeTeamHome = match.homeTeam.toLowerCase().includes(homeTeamName.toLowerCase()) ||
                                   homeTeamName.toLowerCase().includes(match.homeTeam.toLowerCase());
            
            if (isHomeTeamHome) {
              histHomeTotal += match.homeScore;
              histAwayTotal += match.awayScore;
            } else {
              histHomeTotal += match.awayScore;
              histAwayTotal += match.homeScore;
            }
          }
          
          const histCount = historicalH2H.matches.length;
          
          // Combine current season (weight 60%) with historical (weight 40%)
          if (currentSeasonCount > 0) {
            const currentWeight = 0.6;
            const histWeight = 0.4;
            
            const combinedHome = ((homeTeamTotalScore / currentSeasonCount) * currentWeight) + 
                                 ((histHomeTotal / histCount) * histWeight);
            const combinedAway = ((awayTeamTotalScore / currentSeasonCount) * currentWeight) + 
                                 ((histAwayTotal / histCount) * histWeight);
            
            console.log(`[H2H] EPL Combined: ${currentSeasonCount} current + ${histCount} historical matches`);
            
            return {
              homeTeamScore: combinedHome,
              awayTeamScore: combinedAway,
              matchCount: currentSeasonCount + histCount,
              source: 'combined',
            };
          } else {
            // Only historical data available
            console.log(`[H2H] EPL Historical only: ${histCount} matches from football.json`);
            
            return {
              homeTeamScore: histHomeTotal / histCount,
              awayTeamScore: histAwayTotal / histCount,
              matchCount: histCount,
              source: 'historical',
            };
          }
        }
      } catch (histError) {
        console.log('[H2H] Historical data not available, using current season only');
      }
    }
    
    // Return current season data only (for non-EPL or if historical lookup failed)
    if (currentSeasonCount === 0) return null;
    
    return {
      homeTeamScore: homeTeamTotalScore / currentSeasonCount,
      awayTeamScore: awayTeamTotalScore / currentSeasonCount,
      matchCount: currentSeasonCount,
      source: 'current_season',
    };
  } catch (error) {
    console.error('[H2H] Error fetching head-to-head data:', error);
    return null;
  }
}

/**
 * Get league-specific default average score
 */
function getLeagueDefaultScore(league: string): number {
  switch (league) {
    case 'NBA': return 112;
    case 'EPL': return 1.5;
    case 'NFL': return 23;
    case 'MLB': return 4.5;
    case 'AFL': return 88;
    case 'NHL': return 2.8;
    case 'NRL': return 20;
    default: return 100;
  }
}

function isSoccerLeague(league: string): boolean {
  return league === 'EPL';
}

/**
 * Calculate projected team score based on player stats
 * NBA: Uses player points from last 10 games (~112 avg)
 * EPL: Uses player goals from last 10 games (~1.5 avg)
 * NFL: Uses team points (~23 avg)
 * MLB: Uses team runs (~4.5 avg)
 */
async function calculateTeamProjectedScore(teamId: string, league: string): Promise<{ projectedScore: number; gamesAnalyzed: number }> {
  try {
    // Get all player stats for this team from recent games (last 10 games)
    // Select the appropriate stat field based on league
    const recentStats = await db
      .select({
        points: playerGameStats.points, // NBA/NFL scoring stat
        goals: playerGameStats.goals, // EPL/MLB scoring stat
        matchId: playerGameStats.matchId,
      })
      .from(playerGameStats)
      .where(eq(playerGameStats.teamId, teamId))
      .orderBy(desc(playerGameStats.id))
      .limit(150); // ~15 players * 10 games
    
    if (recentStats.length === 0) {
      // Fallback: Use league average
      console.log(`[SCORE PROJECTION] No stats found for team ${teamId}, using league average`);
      return { projectedScore: getLeagueDefaultScore(league), gamesAnalyzed: 0 };
    }
    
    // Group stats by match to get team totals per game
    // Use appropriate stat based on league
    // IMPORTANT: Include ALL matches, even 0-0 results (don't skip zero-stat matches)
    const matchTotals = new Map<string, number>();
    for (const stat of recentStats) {
      if (!stat.matchId) continue;
      
      // Initialize match if we haven't seen it (ensures 0-0 games are counted)
      if (!matchTotals.has(stat.matchId)) {
        matchTotals.set(stat.matchId, 0);
      }
      
      // NBA/NFL/NRL: sum points, soccer/NHL: sum goals, MLB: sum runs (stored as goals)
      const statValue = (league === 'NBA' || league === 'NFL' || league === 'NRL')
        ? (stat.points || 0)
        : (stat.goals || 0);
      const current = matchTotals.get(stat.matchId) || 0;
      matchTotals.set(stat.matchId, current + statValue);
    }
    
    if (matchTotals.size === 0) {
      const statType = (league === 'NBA' || league === 'NFL' || league === 'NRL') ? 'points' : (league === 'MLB' ? 'runs' : 'goals');
      console.log(`[SCORE PROJECTION] No valid ${statType} data for team ${teamId}, using fallback`);
      return { projectedScore: getLeagueDefaultScore(league), gamesAnalyzed: 0 };
    }
    
    // Calculate average team score - DON'T round here to preserve decimals for EPL/MLB
    const teamScores = Array.from(matchTotals.values());
    const avgScore = teamScores.reduce((sum, s) => sum + s, 0) / teamScores.length;
    
    console.log(`[SCORE PROJECTION] Team ${teamId} (${league}): ${avgScore.toFixed(2)} avg from ${teamScores.length} games`);
    
    return { 
      projectedScore: avgScore, // Don't round - let formatScore handle precision 
      gamesAnalyzed: teamScores.length 
    };
  } catch (error) {
    console.error(`[SCORE PROJECTION] Error calculating score for team ${teamId}:`, error);
    return { projectedScore: getLeagueDefaultScore(league), gamesAnalyzed: 0 };
  }
}

/**
 * Calculate projected scores for a match based on:
 * 1. Player point/goal averages from last 10 games
 * 2. Head-to-head matchup history (weighted blend if available)
 * 3. Home court/field advantage
 * 4. Injury adjustments
 */
// NFL venue-aware home advantage lookup by home team name
// Dome teams: controlled environment, lower weather factor → +2.0
// Cold-weather outdoor teams: historically higher home advantage → +3.5
// Others: generic outdoor → +2.5
const NFL_DOME_HOME_TEAMS: Record<string, string> = {
  // Team name (or partial) → stadium name
  'Las Vegas Raiders': 'Allegiant Stadium',
  'Raiders': 'Allegiant Stadium',
  'Dallas Cowboys': 'AT&T Stadium',
  'Cowboys': 'AT&T Stadium',
  'New Orleans Saints': 'Caesars Superdome',
  'Saints': 'Caesars Superdome',
  'Indianapolis Colts': 'Lucas Oil Stadium',
  'Colts': 'Lucas Oil Stadium',
  'Atlanta Falcons': 'Mercedes-Benz Stadium',
  'Falcons': 'Mercedes-Benz Stadium',
  'Los Angeles Rams': 'SoFi Stadium',
  'Rams': 'SoFi Stadium',
  'Los Angeles Chargers': 'SoFi Stadium',
  'Chargers': 'SoFi Stadium',
  'Arizona Cardinals': 'State Farm Stadium',
  'Cardinals': 'State Farm Stadium',
  'Detroit Lions': 'Ford Field',
  'Lions': 'Ford Field',
  'Minnesota Vikings': 'U.S. Bank Stadium',
  'Vikings': 'U.S. Bank Stadium',
  'Houston Texans': 'NRG Stadium',
  'Texans': 'NRG Stadium',
};

const NFL_COLD_OUTDOOR_HOME_TEAMS: Record<string, string> = {
  'Green Bay Packers': 'Lambeau Field',
  'Packers': 'Lambeau Field',
  'Buffalo Bills': 'Highmark Stadium',
  'Bills': 'Highmark Stadium',
  'Kansas City Chiefs': 'Arrowhead Stadium',
  'Chiefs': 'Arrowhead Stadium',
  'Cleveland Browns': 'Huntington Bank Field',
  'Browns': 'Huntington Bank Field',
  'Chicago Bears': 'Soldier Field',
  'Bears': 'Soldier Field',
  'New England Patriots': 'Gillette Stadium',
  'Patriots': 'Gillette Stadium',
  'New York Giants': 'MetLife Stadium',
  'Giants': 'MetLife Stadium',
  'New York Jets': 'MetLife Stadium',
  'Jets': 'MetLife Stadium',
  'Pittsburgh Steelers': 'Acrisure Stadium',
  'Steelers': 'Acrisure Stadium',
  'Baltimore Ravens': 'M&T Bank Stadium',
  'Ravens': 'M&T Bank Stadium',
};

// ── AFL Venue-Aware Home Advantage ─────────────────────────────────────────
// Perth venues (+8): 5-hour flight barrier creates the largest home advantage in the competition
// MCG (+6): 100,000-cap; suits tall marking/running teams; high crowd noise; biggest pitch in AFL
// Marvel/Docklands (+4): roofed, smaller oval (135m), keeps ball dry; handball-friendly surface
// Adelaide Oval / Gabba / SCG / UTAS Stadium (+5): strong state-based crowds, moderate advantage
// Neutral venues: Darwin, Cairns, Jiangwan (China) — no established crowd base → 0
// Unknown or generic → +4 (conservative default)
const AFL_VENUE_HOME_ADVANTAGE: Array<{ keywords: string[]; pts: number; label: string }> = [
  { keywords: ['optus stadium', 'domain stadium', 'subiaco', 'west australian', 'perth stadium'], pts: 8, label: 'Perth venue — 5-hour travel barrier gives strongest home advantage in AFL' },
  { keywords: ['mcg', 'melbourne cricket ground'], pts: 6, label: 'MCG — largest AFL ground (100k cap), suits running/marking teams, enormous crowd advantage' },
  { keywords: ['marvel stadium', 'docklands', 'etihad stadium', 'colonial stadium'], pts: 4, label: 'Marvel Stadium — roofed 56k-cap ground; dry ball, smaller oval, handball-friendly surface' },
  { keywords: ['adelaide oval'], pts: 5, label: 'Adelaide Oval — passionate home crowd in State Government precinct' },
  { keywords: ['gabba', 'brisbane cricket ground', 'the gabba'], pts: 5, label: 'Gabba — tight ground, raucous home crowd, strong Brisbane advantage' },
  { keywords: ['scg', 'sydney cricket ground'], pts: 5, label: 'SCG — historic venue; loyal Sydney crowd advantage' },
  { keywords: ['utas stadium', 'york park', 'university of tasmania'], pts: 5, label: 'UTAS Stadium — Northern Tasmania; remote venue, strong local support' },
  { keywords: ['cazalys stadium', 'cairns'], pts: 0, label: 'Cairns neutral venue — no established crowd base' },
  { keywords: ['tio stadium', 'marrara', 'darwin'], pts: 0, label: 'Darwin neutral venue — no established AFL crowd base' },
  { keywords: ['jiangwan', 'china', 'shanghai'], pts: 0, label: 'International neutral venue — zero home advantage' },
  { keywords: ['heritage bank stadium', 'people first stadium', 'carrara', 'gold coast stadium'], pts: 5, label: 'Gold Coast Stadium — moderate home advantage' },
  { keywords: ['blundstone arena', 'bellerive'], pts: 5, label: 'Blundstone Arena — Tasmania; passionate crowds' },
  { keywords: ['mars stadium', 'ballarat'], pts: 4, label: 'Mars Stadium — regional Ballarat venue' },
  { keywords: ['manuka oval', 'canberra'], pts: 4, label: 'Manuka Oval — Canberra; moderate advantage' },
  { keywords: ['traeger park', 'alice springs'], pts: 0, label: 'Traeger Park — neutral outback venue' },
  { keywords: ['norwood oval', 'richmond oval', 'princes park'], pts: 3, label: 'Training/secondary ground — reduced advantage' },
];

/**
 * Get AFL home advantage points based on match.venue string.
 * venue = string stored from Squiggle's game.venue field.
 */
function getAFLHomeAdvantage(venue?: string | null): number {
  if (!venue) return 4; // conservative default for unknown venues
  const v = venue.toLowerCase();
  for (const entry of AFL_VENUE_HOME_ADVANTAGE) {
    if (entry.keywords.some(kw => v.includes(kw))) return entry.pts;
  }
  return 4; // generic home advantage fallback
}

/** Get AFL venue profile label for the AI guidance. */
function getAFLVenueProfile(venue?: string | null): string {
  if (!venue) return 'Venue: Unknown (default home advantage applied)';
  const v = venue.toLowerCase();
  for (const entry of AFL_VENUE_HOME_ADVANTAGE) {
    if (entry.keywords.some(kw => v.includes(kw))) {
      return `${venue} — ${entry.label} (+${entry.pts} pts home advantage)`;
    }
  }
  return `${venue} (+4 pts generic home advantage)`;
}

// ── NFL Venue Reverse Maps ──────────────────────────────────────────────────
// Reverse map from stadium name → venue type (used when match.venue is available)
const NFL_DOME_STADIUM_NAMES: string[] = [
  'allegiant stadium', 'at&t stadium', "at't stadium", 'caesars superdome', 'lucas oil stadium',
  'mercedes-benz stadium', 'sofi stadium', 'state farm stadium', 'ford field',
  'u.s. bank stadium', 'us bank stadium', 'nrg stadium',
];
const NFL_COLD_OUTDOOR_STADIUM_NAMES: string[] = [
  'lambeau field', 'highmark stadium', 'arrowhead stadium', 'geha field at arrowhead stadium',
  'huntington bank field', 'firstenergy stadium', 'soldier field', 'gillette stadium',
  'metlife stadium', 'acrisure stadium', 'm&t bank stadium',
];

/**
 * Get NFL home advantage using match.venue as primary, homeTeamName as fallback.
 * venue parameter = match.venue from DB (may be null for older records).
 */
function getNFLHomeAdvantageByTeam(homeTeamName: string, venueOverride?: string | null): { pts: number; venueType: string; stadium: string } {
  // Primary: use actual venue string from match record if available
  if (venueOverride) {
    const v = venueOverride.toLowerCase();
    if (NFL_DOME_STADIUM_NAMES.some(dome => v.includes(dome))) {
      return { pts: 2.0, venueType: 'dome', stadium: venueOverride };
    }
    if (NFL_COLD_OUTDOOR_STADIUM_NAMES.some(cold => v.includes(cold))) {
      return { pts: 3.5, venueType: 'cold-outdoor', stadium: venueOverride };
    }
    // Venue is known but not in dome/cold lists — generic outdoor
    return { pts: 2.5, venueType: 'outdoor', stadium: venueOverride };
  }
  // Fallback: use home team name to identify venue type
  for (const [team, stadium] of Object.entries(NFL_DOME_HOME_TEAMS)) {
    if (homeTeamName.toLowerCase().includes(team.toLowerCase())) {
      return { pts: 2.0, venueType: 'dome', stadium };
    }
  }
  for (const [team, stadium] of Object.entries(NFL_COLD_OUTDOOR_HOME_TEAMS)) {
    if (homeTeamName.toLowerCase().includes(team.toLowerCase())) {
      return { pts: 3.5, venueType: 'cold-outdoor', stadium };
    }
  }
  return { pts: 2.5, venueType: 'outdoor', stadium: homeTeamName + ' Stadium' };
}

async function calculateProjectedScores(
  homeTeam: Team,
  awayTeam: Team,
  league: string,
  homeInjuries?: InjuryReport[],
  awayInjuries?: InjuryReport[],
  matchVenue?: string | null
): Promise<ProjectedScores> {
  // Fetch team averages AND head-to-head data in parallel
  const [homeData, awayData, h2hData] = await Promise.all([
    calculateTeamProjectedScore(homeTeam.id, league),
    calculateTeamProjectedScore(awayTeam.id, league),
    getHeadToHeadScores(homeTeam.id, awayTeam.id, homeTeam.name, awayTeam.name, league),
  ]);
  
  let homeScore = homeData.projectedScore;
  let awayScore = awayData.projectedScore;
  let headToHeadAdjusted = false;
  
  // Blend with head-to-head data if available (30% weight for H2H, 70% team average)
  if (h2hData && h2hData.matchCount > 0) {
    const h2hWeight = Math.min(0.3, h2hData.matchCount * 0.1); // Up to 30% for 3+ H2H games
    const teamWeight = 1 - h2hWeight;
    
    homeScore = (homeScore * teamWeight) + (h2hData.homeTeamScore * h2hWeight);
    awayScore = (awayScore * teamWeight) + (h2hData.awayTeamScore * h2hWeight);
    headToHeadAdjusted = true;
    
    console.log(`[SCORE PROJECTION] H2H blend: ${h2hData.matchCount} past matchups (${(h2hWeight * 100).toFixed(0)}% weight) - ${homeTeam.name}: ${h2hData.homeTeamScore.toFixed(1)} avg, ${awayTeam.name}: ${h2hData.awayTeamScore.toFixed(1)} avg`);
  }
  
  // Apply home court/field advantage by sport
  switch (league) {
    case 'NBA':
      homeScore += 3;
      break;
    case 'EPL':
    case 'LA_LIGA':
    case 'MLS':
      homeScore += 0.3;
      break;
    case 'BUNDESLIGA':
      homeScore += 0.35;
      break;
    case 'NFL':
      homeScore += getNFLHomeAdvantageByTeam(homeTeam.name, matchVenue).pts;
      break;
    case 'MLB':
      homeScore += 0.2;
      break;
    case 'AFL':
      homeScore += getAFLHomeAdvantage(matchVenue);
      break;
    case 'NHL':
      homeScore += 0.15;
      break;
    case 'NRL':
      homeScore += 2.5;
      break;
  }
  
  // Adjust for significant injuries (OUT players)
  // NBA: ~8 PPG, NFL: ~4 PPG, EPL: ~0.15 goals, MLB: ~0.1 runs
  const getInjuryParams = (lg: string): { multiplier: number; cap: number } => {
    switch (lg) {
      case 'NBA': return { multiplier: 1, cap: 25 };
      case 'NFL': return { multiplier: 0.5, cap: 14 };
      case 'EPL':
      case 'LA_LIGA':
      case 'BUNDESLIGA':
      case 'MLS':
        return { multiplier: 0.02, cap: 0.5 };
      case 'MLB': return { multiplier: 0.015, cap: 0.4 };
      case 'AFL': return { multiplier: 1.5, cap: 15 };
      case 'NHL': return { multiplier: 0.03, cap: 0.6 };
      case 'NRL': return { multiplier: 1.5, cap: 15 };
      default: return { multiplier: 1, cap: 25 };
    }
  };
  
  const adjustForInjuries = (injuries: InjuryReport[] | undefined, lg: string): number => {
    if (!injuries || injuries.length === 0) return 0;
    
    const { multiplier, cap } = getInjuryParams(lg);
    
    // Normalize injury status strings (works across all sports)
    const normalizeStatus = (status: string): 'out' | 'doubtful' | 'questionable' | 'active' => {
      const lower = status.toLowerCase();
      // OUT equivalents (definitely not playing)
      if (lower === 'out' || lower === 'injured' || lower === 'missing fixture' || 
          lower === 'suspended' || lower === 'illness' || lower === 'day-to-day' ||
          lower === 'ir' || lower === 'injured reserve' || lower === '60-day il' || lower === '10-day il') {
        return 'out';
      }
      // DOUBTFUL equivalents (likely not playing)
      if (lower === 'doubtful' || lower === 'doubt' || lower.includes('uncertain')) {
        return 'doubtful';
      }
      // QUESTIONABLE equivalents (may play)
      if (lower === 'questionable' || lower === 'probable' || lower.includes('minor')) {
        return 'questionable';
      }
      return 'active';
    };
    
    let totalImpact = 0;
    for (const injury of injuries) {
      const normalizedStatus = normalizeStatus(injury.status || '');
      if (normalizedStatus === 'out') {
        totalImpact += 8 * multiplier;
      } else if (normalizedStatus === 'doubtful') {
        totalImpact += 5 * multiplier;
      } else if (normalizedStatus === 'questionable') {
        totalImpact += 2 * multiplier;
      }
    }
    return Math.min(totalImpact, cap);
  };
  
  homeScore -= adjustForInjuries(homeInjuries, league);
  awayScore -= adjustForInjuries(awayInjuries, league);
  
  // Determine data quality
  const totalGames = homeData.gamesAnalyzed + awayData.gamesAnalyzed;
  let dataQuality: 'high' | 'medium' | 'low' = 'low';
  if (totalGames >= 16) dataQuality = 'high';
  else if (totalGames >= 8) dataQuality = 'medium';
  
  // Format scores: round appropriately by sport
  const formatScore = (score: number, lg: string) => {
    if (lg === 'MLB' || isSoccerLeague(lg) || lg === 'NHL') {
      return Math.round(score * 10) / 10;
    }
    return Math.round(score);
  };

  return {
    homeScore: formatScore(homeScore, league),
    awayScore: formatScore(awayScore, league),
    homeTeamName: homeTeam.name,
    awayTeamName: awayTeam.name,
    dataQuality,
    headToHeadAdjusted,
  };
}

if (!process.env.GROQ_API_KEY) {
  console.warn("[PREDICTION ENGINE] WARNING: GROQ_API_KEY not set - predictions will use fallback logic");
}

const groq = new OpenAI({
  apiKey: process.env.GROQ_API_KEY || "",
  baseURL: "https://api.groq.com/openai/v1",
});

interface PredictionContext {
  match: Match;
  homeTeam: Team;
  awayTeam: Team;
  // Pre-calculated spread prediction scores to ensure consistency with UI
  spreadPredictionScores?: {
    predictedHomeScore: number;
    predictedAwayScore: number;
    predictedSpread: number;
    predictedTotal: number;
    spreadConfidence: number;
    h2hSummary: string | null;
  };
}

interface PredictionResult {
  machinePick: "HOME" | "AWAY" | "DRAW";
  confidencePct: number; // Calibrated confidence shown to users
  rawConfidencePct: number; // Raw pre-calibration confidence for ML training
  analyticsWinProb?: number; // Analytics engine home win probability (0-1) for v3.0-analytics training
  rationaleBullets: string[];
  fullAnalysis: string;
  sources: Array<{
    title: string;
    url: string;
    kind: string;
    capturedAt: string;
  }>;
  leagueInjuries?: InjuryReport[];
  featureVector?: Record<string, number>; // 23-dim named vector (TRANSFER_FEATURE_NAMES keys)
  calibrationScope?: 'global' | 'league'; // Which PAV curve was applied
  historicalSampleSize?: number; // Count of past matchups injected into the prompt (for low-data UI warnings)
  preShrinkageConfidencePct?: number; // Confidence before late-stage shrinkage (null when no shrinkage applied)
  confidenceShrinkagePct?: number; // Points removed by late-stage shrinkage (null when none applied)
}

interface TeamRanking {
  teamName: string;
  rank: number;
  netStrength: number;
  edgeScore: number;
  signal: string;
  totalValidations: number;
  sampleSize: number;
}

async function getTeamRankings(league: string): Promise<TeamRanking[]> {
  try {
    // Helper function: Calculate recency decay weight
    const calculateRecencyWeight = (lastValidatedAt: Date | null): number => {
      if (!lastValidatedAt) return 0.4;
      const daysSinceValidation = (Date.now() - new Date(lastValidatedAt).getTime()) / (1000 * 60 * 60 * 24);
      
      if (daysSinceValidation <= 7) return 1.0;
      if (daysSinceValidation <= 30) return 0.85;
      if (daysSinceValidation <= 60) return 0.6;
      return 0.3;
    };

    const calculateOpponentMultiplier = (avgOpponentStrength: number): number => {
      if (avgOpponentStrength >= 0.75) return 2.0;
      if (avgOpponentStrength >= 0.5) return 1.5;
      if (avgOpponentStrength >= 0.25) return 1.0;
      return 0.5;
    };

    const calculateSampleSizeMultiplier = (totalTests: number): number => {
      if (totalTests >= 15) return 1.2;
      if (totalTests >= 10) return 1.0;
      if (totalTests >= 5) return 0.8;
      return 0.5;
    };

    // Fetch all team memories for this league (optimized with WHERE clause)
    const leagueMemories = await db
      .select({
        teamId: teamPerformanceMemory.teamId,
        league: teamPerformanceMemory.league,
        memoryType: teamPerformanceMemory.memoryType,
        timesValidated: teamPerformanceMemory.timesValidated,
        timesInvalidated: teamPerformanceMemory.timesInvalidated,
        confidenceScore: teamPerformanceMemory.confidenceScore,
        avgOpponentStrength: teamPerformanceMemory.avgOpponentStrength,
        lastValidatedAt: teamPerformanceMemory.lastValidatedAt,
      })
      .from(teamPerformanceMemory)
      .where(eq(teamPerformanceMemory.league, league));
    
    // Aggregate by team using weighted scoring
    const teamAggregates: Record<string, { 
      teamId: string;
      weightedStrengths: number;
      weightedWeaknesses: number;
      rawStrengths: number;
      rawWeaknesses: number;
      totalValidations: number;
      avgConfidence: number;
      avgSampleSize: number;
    }> = {};
    
    leagueMemories.forEach(memory => {
      if (!teamAggregates[memory.teamId]) {
        teamAggregates[memory.teamId] = {
          teamId: memory.teamId,
          weightedStrengths: 0,
          weightedWeaknesses: 0,
          rawStrengths: 0,
          rawWeaknesses: 0,
          totalValidations: 0,
          avgConfidence: 0,
          avgSampleSize: 0,
        };
      }
      
      const totalTests = memory.timesValidated + memory.timesInvalidated;
      const recencyWeight = calculateRecencyWeight(memory.lastValidatedAt);
      const opponentWeight = calculateOpponentMultiplier(memory.avgOpponentStrength);
      const sampleSizeWeight = calculateSampleSizeMultiplier(totalTests);
      
      // Use Bayesian reliability instead of raw confidence score
      // This prevents small-sample overfitting by adding a prior (α=2, β=2)
      const bayesianReliability = calculateBayesianReliability(
        memory.timesValidated,
        memory.timesInvalidated
      );
      
      const weightedScore = memory.timesValidated * recencyWeight * opponentWeight * sampleSizeWeight * bayesianReliability;
      
      teamAggregates[memory.teamId].totalValidations += memory.timesValidated;
      teamAggregates[memory.teamId].avgConfidence += bayesianReliability;
      teamAggregates[memory.teamId].avgSampleSize += totalTests;
      
      if (memory.memoryType === 'strength') {
        teamAggregates[memory.teamId].weightedStrengths += weightedScore;
        teamAggregates[memory.teamId].rawStrengths += memory.timesValidated;
      } else {
        teamAggregates[memory.teamId].weightedWeaknesses += weightedScore;
        teamAggregates[memory.teamId].rawWeaknesses += memory.timesValidated;
      }
    });
    
    // Convert to ranked list with team names
    const teamRankings = await Promise.all(
      Object.values(teamAggregates).map(async (agg) => {
        const team = await storage.getTeam(agg.teamId);
        const memoryCount = leagueMemories.filter(m => m.teamId === agg.teamId).length;
        const avgConfidence = memoryCount > 0 ? (agg.avgConfidence / memoryCount) * 100 : 50;
        const avgSampleSize = memoryCount > 0 ? Math.round(agg.avgSampleSize / memoryCount) : 0;
        
        const weightedNetStrength = agg.weightedStrengths - agg.weightedWeaknesses;
        const edgeScore = agg.totalValidations > 0 
          ? Math.round((agg.rawStrengths / agg.totalValidations) * 100)
          : 50;
        
        let signal = 'NEUTRAL';
        if (weightedNetStrength > 0) signal = 'BACK';
        else if (weightedNetStrength < 0) signal = 'FADE';
        
        return {
          teamName: team?.name || 'Unknown',
          rank: 0,
          netStrength: Math.round(weightedNetStrength * 10) / 10,
          edgeScore,
          signal,
          totalValidations: agg.totalValidations,
          sampleSize: avgSampleSize,
        };
      })
    );
    
    // Sort by weighted net strength and assign ranks
    const sortedRankings = teamRankings
      .sort((a, b) => b.netStrength - a.netStrength)
      .map((team, index) => ({
        ...team,
        rank: index + 1,
      }));
    
    return sortedRankings;
  } catch (error) {
    console.error('[PREDICTION ENGINE] Error fetching team rankings:', error);
    return [];
  }
}

interface NBABoxScoreBias {
  scoreBias: number;
  sampleSize: number;
}

// Magnitude band for /100 composite ratings used by per-sport prompt builders.
function ratingMagnitude(x: number): string {
  if (x < 35) return 'WELL-BELOW-AVERAGE';
  if (x < 45) return 'BELOW-AVERAGE';
  if (x < 55) return 'LEAGUE-AVERAGE';
  if (x < 65) return 'ABOVE-AVERAGE';
  return 'ELITE';
}

// English ordinal suffix for ladder positions ("1st", "2nd", "3rd", …).
// Used by the NRL/AFL prompt builders so the LLM cites real ladder rank
// rather than a numeric placeholder.
function ordinalSuffix(n: number): string {
  const v = Math.abs(n) % 100;
  if (v >= 11 && v <= 13) return 'th';
  switch (v % 10) {
    case 1: return 'st';
    case 2: return 'nd';
    case 3: return 'rd';
    default: return 'th';
  }
}

function buildNBAAnalyticsGuidance(analyticsResult: any, homeTeam: Team, awayTeam: Team, match: Match, hasOdds: boolean, homeRanking: TeamRanking | undefined, awayRanking: TeamRanking | undefined, homeAdvanced?: NBAAdvancedStats | null, awayAdvanced?: NBAAdvancedStats | null, homeBoxScore?: TeamPerformanceMetrics | null, awayBoxScore?: TeamPerformanceMetrics | null, homeScoreBias?: NBABoxScoreBias | null, awayScoreBias?: NBABoxScoreBias | null, homePattern?: TeamBettingPatterns | null, awayPattern?: TeamBettingPatterns | null, nbaStandings?: NBAStanding[] | null, nbaHomeSeasonStats?: NBATeamSeasonStats | null, nbaAwaySeasonStats?: NBATeamSeasonStats | null, nbaH2H?: NBAH2HResult | null, nbaHomeRecentForm?: Array<{ homeTeam: string; awayTeam: string; homeScore: number; awayScore: number; date: string }>, nbaAwayRecentForm?: Array<{ homeTeam: string; awayTeam: string; homeScore: number; awayScore: number; date: string }>): string {
  const rankingsSection = (homeRanking || awayRanking) ? `

📊 TEAM POWER RANKINGS (Memory-Validated Performance):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${homeRanking ? `${homeTeam.name}: Rank #${homeRanking.rank} | Net Strength: ${homeRanking.netStrength > 0 ? '+' : ''}${homeRanking.netStrength} | Edge: ${homeRanking.edgeScore}% | Signal: ${homeRanking.signal} (${homeRanking.totalValidations} validations)` : `${homeTeam.name}: Not yet ranked (insufficient validation data)`}
${awayRanking ? `${awayTeam.name}: Rank #${awayRanking.rank} | Net Strength: ${awayRanking.netStrength > 0 ? '+' : ''}${awayRanking.netStrength} | Edge: ${awayRanking.edgeScore}% | Signal: ${awayRanking.signal} (${awayRanking.totalValidations} validations)` : `${awayTeam.name}: Not yet ranked (insufficient validation data)`}

📖 RANKINGS EXPLANATION:
- Net Strength: Weighted validation score (positive = validated strengths > weaknesses)
- Edge Score: % of validated memories that were strengths (>50% = more reliable strengths)
- Signal: BACK (bet on them), FADE (bet against them), or NEUTRAL
- These rankings reflect PROVEN patterns validated against actual game results
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
` : '';

  // Build box score performance section (NBA only - from player stats aggregator)
  const buildBoxScoreSection = (): string => {
    if (!homeBoxScore && !awayBoxScore) return '';

    const formatTeamBoxScore = (metrics: TeamPerformanceMetrics | null | undefined, teamName: string, bias: NBABoxScoreBias | null | undefined, venue: 'HOME' | 'AWAY'): string => {
      if (!metrics) {
        return `${teamName} (${venue}): No box score data available (new team or insufficient game history)`;
      }
      const biasStr = bias && bias.sampleSize >= 3
        ? ` | Hist. score bias signal: ${bias.scoreBias >= 0 ? '+' : ''}${bias.scoreBias.toFixed(1)}pt (n=${bias.sampleSize})`
        : '';
      const formTrend = metrics.recentFormScore > 2 ? 'HOT' : metrics.recentFormScore < -2 ? 'COLD' : 'NEUTRAL';
      return [
        `${teamName} (${venue}) — Last ${metrics.gamesAnalyzed} games:`,
        `  • OffRtg: ${metrics.offensiveRating.toFixed(1)} | DefRtg: ${metrics.defensiveRating.toFixed(1)} | NetRtg: ${(metrics.offensiveRating - metrics.defensiveRating).toFixed(1)}`,
        `  • TS%: ${(metrics.trueShootingPct * 100).toFixed(1)}% | eFG%: ${(metrics.effectiveFieldGoalPct * 100).toFixed(1)}% | 3P%: ${(metrics.threePointPct * 100).toFixed(1)}% | Pace: ${metrics.pace.toFixed(1)} poss/game`,
        `  • Bench contribution: ${(metrics.benchPointsPct * 100).toFixed(0)}% of pts | AST/TO: ${metrics.assistToTurnoverRatio.toFixed(2)}`,
        `  • Recent form trend: ${formTrend} (${metrics.recentFormScore >= 0 ? '+' : ''}${metrics.recentFormScore.toFixed(1)} net rating vs season avg)${biasStr}`,
      ].join('\n');
    };

    return `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📦 RECENT BOX SCORE PERFORMANCE (Player Stats Aggregated):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${formatTeamBoxScore(homeBoxScore, homeTeam.name, homeScoreBias, 'HOME')}

${formatTeamBoxScore(awayBoxScore, awayTeam.name, awayScoreBias, 'AWAY')}
${(homeScoreBias && homeScoreBias.sampleSize >= 3) || (awayScoreBias && awayScoreBias.sampleSize >= 3) ? '⚠️ Per-team 60-day historical score bias signals are factored into projected score totals.' : ''}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`;
  };

  const boxScoreSection = buildBoxScoreSection();

  // ── Live conference standings (one fetch returns both confs) ──────────────
  const buildLadderSection = (): string => {
    if (!nbaStandings || nbaStandings.length === 0) return '';
    const east = nbaStandings.filter(s => s.conference === 'East').sort((a, b) => a.conferenceRank - b.conferenceRank);
    const west = nbaStandings.filter(s => s.conference === 'West').sort((a, b) => a.conferenceRank - b.conferenceRank);
    const fmtRow = (s: NBAStanding): string => {
      const gb = s.gamesBehind === 0 ? '—' : s.gamesBehind.toFixed(1);
      return `  ${String(s.conferenceRank).padStart(2)}. ${s.teamName.padEnd(24)} ${String(s.wins).padStart(2)}-${String(s.losses).padStart(2)}  GB ${gb.padStart(4)}  PPG ${s.ppg.toFixed(1)}/${s.oppPpg.toFixed(1)} (${s.differential >= 0 ? '+' : ''}${s.differential.toFixed(1)})  L10 ${s.last10}  Strk ${s.streak}`;
    };
    const homeStanding = nbaHomeSeasonStats;
    const awayStanding = nbaAwaySeasonStats;
    const focusedNote = (homeStanding && awayStanding)
      ? `\n${homeTeam.name} sits ${homeStanding.conferenceRank}${ordinalSuffix(homeStanding.conferenceRank)} in the ${homeStanding.conference}; ${awayTeam.name} sits ${awayStanding.conferenceRank}${ordinalSuffix(awayStanding.conferenceRank)} in the ${awayStanding.conference}.`
      : '';
    return `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🏆 LIVE NBA CONFERENCE STANDINGS (ESPN, current season):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
EASTERN CONFERENCE (top 8 = playoff seeding):
${east.slice(0, 15).map(fmtRow).join('\n')}

WESTERN CONFERENCE (top 8 = playoff seeding):
${west.slice(0, 15).map(fmtRow).join('\n')}
${focusedNote}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`;
  };
  const ladderSection = buildLadderSection();

  // ── Per-team season averages with home/away splits ────────────────────────
  const buildSeasonAveragesSection = (): string => {
    if (!nbaHomeSeasonStats && !nbaAwaySeasonStats) return '';
    const fmtTeam = (s: NBATeamSeasonStats | null | undefined, teamName: string, venue: 'HOME' | 'AWAY'): string => {
      if (!s) return `${teamName} (${venue}): No live season stats available.`;
      const diffSign = s.differential >= 0 ? '+' : '';
      return [
        `${teamName} (${venue}) — ${s.conference} #${s.conferenceRank} | ${s.wins}-${s.losses} (${s.winPct.toFixed(1)}%) | GB ${s.gamesBehind === 0 ? '—' : s.gamesBehind.toFixed(1)}`,
        `  • PPG ${s.ppg.toFixed(1)} | Opp PPG ${s.oppPpg.toFixed(1)} | Net ${diffSign}${s.differential.toFixed(1)} pts/game`,
        `  • Home record ${s.homeRecord} | Road record ${s.awayRecord} | Last 10 ${s.last10} | Streak ${s.streak}`,
      ].join('\n');
    };
    return `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📈 NBA SEASON AVERAGES & HOME/ROAD SPLITS:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${fmtTeam(nbaHomeSeasonStats, homeTeam.name, 'HOME')}

${fmtTeam(nbaAwaySeasonStats, awayTeam.name, 'AWAY')}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`;
  };
  const seasonAveragesSection = buildSeasonAveragesSection();

  // ── Head-to-head over last 3 seasons ──────────────────────────────────────
  const buildH2HSection = (): string => {
    if (!nbaH2H || nbaH2H.totalMeetings === 0) return '';
    const homeWinsInSeries = nbaH2H.team1 === homeTeam.name ? nbaH2H.team1Wins : nbaH2H.team2Wins;
    const awayWinsInSeries = nbaH2H.team1 === homeTeam.name ? nbaH2H.team2Wins : nbaH2H.team1Wins;
    const meetings = nbaH2H.recentMeetings.slice(0, 5).map(m => {
      const dt = m.date ? new Date(m.date).toISOString().slice(0, 10) : '';
      return `  • ${dt} — ${m.homeTeam} ${m.homeScore} – ${m.awayScore} ${m.awayTeam} (${m.season})`;
    }).join('\n');
    return `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🤝 HEAD-TO-HEAD (last 3 seasons, ${nbaH2H.totalMeetings} meeting${nbaH2H.totalMeetings === 1 ? '' : 's'}):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Series: ${homeTeam.name} ${homeWinsInSeries} – ${awayWinsInSeries} ${awayTeam.name}${(nbaH2H.team1AvgScore != null && nbaH2H.team2AvgScore != null) ? `\nAvg score in series: ${nbaH2H.team1} ${nbaH2H.team1AvgScore} vs ${nbaH2H.team2} ${nbaH2H.team2AvgScore}` : ''}

Recent meetings:
${meetings}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`;
  };
  const h2hSection = buildH2HSection();

  // ── Last-5 recent form scoreboards per team ───────────────────────────────
  // Robust home/away detection: try mascot, then full-name, then any token overlap.
  const teamPlaysHome = (m: { homeTeam: string; awayTeam: string }, teamName: string): boolean => {
    const home = m.homeTeam.toLowerCase();
    const away = m.awayTeam.toLowerCase();
    const full = teamName.toLowerCase();
    if (home === full) return true;
    if (away === full) return false;
    const tokens = teamName.toLowerCase().split(/\s+/).filter(t => t.length >= 4);
    const mascot = tokens[tokens.length - 1] ?? '';
    if (mascot && home.includes(mascot) && !away.includes(mascot)) return true;
    if (mascot && away.includes(mascot) && !home.includes(mascot)) return false;
    const homeMatches = tokens.filter(t => home.includes(t)).length;
    const awayMatches = tokens.filter(t => away.includes(t)).length;
    return homeMatches >= awayMatches;
  };
  const buildRecentFormSection = (): string => {
    const homeForm = nbaHomeRecentForm ?? [];
    const awayForm = nbaAwayRecentForm ?? [];
    if (homeForm.length === 0 && awayForm.length === 0) return '';
    const fmtRow = (m: { homeTeam: string; awayTeam: string; homeScore: number; awayScore: number; date: string }, teamName: string): string => {
      const dt = m.date ? new Date(m.date).toISOString().slice(0, 10) : '';
      const isHome = teamPlaysHome(m, teamName);
      const teamScore = isHome ? m.homeScore : m.awayScore;
      const oppScore = isHome ? m.awayScore : m.homeScore;
      const opponent = isHome ? m.awayTeam : m.homeTeam;
      const venue = isHome ? 'vs' : '@';
      const result = teamScore > oppScore ? 'W' : teamScore < oppScore ? 'L' : 'D';
      return `  • ${dt} ${result} ${teamScore}-${oppScore} ${venue} ${opponent}`;
    };
    const homeBlock = homeForm.length > 0
      ? `${homeTeam.name} — Last ${homeForm.length}:\n${homeForm.map(m => fmtRow(m, homeTeam.name)).join('\n')}`
      : `${homeTeam.name}: No recent form data available.`;
    const awayBlock = awayForm.length > 0
      ? `${awayTeam.name} — Last ${awayForm.length}:\n${awayForm.map(m => fmtRow(m, awayTeam.name)).join('\n')}`
      : `${awayTeam.name}: No recent form data available.`;
    return `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📅 RECENT FORM (last 5 completed games per team):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${homeBlock}

${awayBlock}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`;
  };
  const recentFormSection = buildRecentFormSection();

  // ── Official NBA CDN rolling Four Factors section ──────────────────────────
  const buildCDNFourFactorsSection = (): string => {
    const homeSd = (homePattern?.sportData ?? {}) as Record<string, unknown>;
    const awaySd = (awayPattern?.sportData ?? {}) as Record<string, unknown>;
    const homeN = homeSd.cdnGamesAnalyzed != null ? Number(homeSd.cdnGamesAnalyzed) : 0;
    const awayN = awaySd.cdnGamesAnalyzed != null ? Number(awaySd.cdnGamesAnalyzed) : 0;
    if (homeN < 3 && awayN < 3) return '';

    const fmt1 = (v: unknown) => v != null ? Number(v).toFixed(1) : 'N/A';
    const fmt2 = (v: unknown) => v != null ? Number(v).toFixed(2) : 'N/A';

    const homeLine = homeN >= 3 ? [
      `${homeTeam.name} (${homeN} games) — Official NBA CDN Profile:`,
      `  • eFG%: ${fmt1(homeSd.cdnEfgPct)}% | TOV%: ${fmt1(homeSd.cdnTovPct)}% | ORB%: ${fmt1(homeSd.cdnOrbPct)}% | FTr: ${fmt1(homeSd.cdnFtr)}`,
      `  • TS%: ${fmt1(homeSd.cdnTsPct)}% | 3P%: ${fmt1(homeSd.cdnThreePPct)}% | AST/TOV: ${fmt2(homeSd.cdnAstTovRatio)}`,
      `  • Paint pts: ${fmt1(homeSd.cdnPaintPtsPct)}% of pts | Fast-break pts: ${fmt1(homeSd.cdnFastBreakPtsPct)}% | 2nd-chance pts: ${fmt1(homeSd.cdnSecondChancePtsPct)}%`,
      `  • Avg pts for: ${fmt1(homeSd.cdnAvgPointsFor)} | Avg pts against: ${fmt1(homeSd.cdnAvgPointsAgainst)} | Net: ${fmt1(homeSd.cdnAvgNetRating)}`,
    ].join('\n') : `${homeTeam.name}: insufficient CDN data`;

    const awayLine = awayN >= 3 ? [
      `${awayTeam.name} (${awayN} games) — Official NBA CDN Profile:`,
      `  • eFG%: ${fmt1(awaySd.cdnEfgPct)}% | TOV%: ${fmt1(awaySd.cdnTovPct)}% | ORB%: ${fmt1(awaySd.cdnOrbPct)}% | FTr: ${fmt1(awaySd.cdnFtr)}`,
      `  • TS%: ${fmt1(awaySd.cdnTsPct)}% | 3P%: ${fmt1(awaySd.cdnThreePPct)}% | AST/TOV: ${fmt2(awaySd.cdnAstTovRatio)}`,
      `  • Paint pts: ${fmt1(awaySd.cdnPaintPtsPct)}% of pts | Fast-break pts: ${fmt1(awaySd.cdnFastBreakPtsPct)}% | 2nd-chance pts: ${fmt1(awaySd.cdnSecondChancePtsPct)}%`,
      `  • Avg pts for: ${fmt1(awaySd.cdnAvgPointsFor)} | Avg pts against: ${fmt1(awaySd.cdnAvgPointsAgainst)} | Net: ${fmt1(awaySd.cdnAvgNetRating)}`,
    ].join('\n') : `${awayTeam.name}: insufficient CDN data`;

    // Four Factors edge summary
    const edgeLines: string[] = [];
    if (homeN >= 3 && awayN >= 3) {
      const hEfg = Number(homeSd.cdnEfgPct ?? 0);
      const aEfg = Number(awaySd.cdnEfgPct ?? 0);
      const hTov = Number(homeSd.cdnTovPct ?? 0);
      const aTov = Number(awaySd.cdnTovPct ?? 0);
      const hOrb = Number(homeSd.cdnOrbPct ?? 0);
      const aOrb = Number(awaySd.cdnOrbPct ?? 0);
      const hFtr = Number(homeSd.cdnFtr ?? 0);
      const aFtr = Number(awaySd.cdnFtr ?? 0);
      const efgWinner = hEfg > aEfg ? homeTeam.name : awayTeam.name;
      const tovWinner = hTov < aTov ? homeTeam.name : awayTeam.name;
      const orbWinner = hOrb > aOrb ? homeTeam.name : awayTeam.name;
      const ftrWinner = hFtr > aFtr ? homeTeam.name : awayTeam.name;
      edgeLines.push(
        `Four Factors Edge (Dean Oliver weights):`,
        `  • eFG% [40% weight]: ${efgWinner} leads (${fmt1(Math.max(hEfg, aEfg))} vs ${fmt1(Math.min(hEfg, aEfg))})`,
        `  • TOV% [25% weight]: ${tovWinner} protects ball better (${fmt1(Math.min(hTov, aTov))} vs ${fmt1(Math.max(hTov, aTov))})`,
        `  • ORB% [20% weight]: ${orbWinner} wins glass (${fmt1(Math.max(hOrb, aOrb))} vs ${fmt1(Math.min(hOrb, aOrb))})`,
        `  • FTr  [15% weight]: ${ftrWinner} gets to the line more (${fmt1(Math.max(hFtr, aFtr))} vs ${fmt1(Math.min(hFtr, aFtr))})`,
      );
    }

    return `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🏀 OFFICIAL NBA CDN ROLLING FOUR FACTORS (Last 7 Games):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${homeLine}

${awayLine}
${edgeLines.length > 0 ? '\n' + edgeLines.join('\n') : ''}
⚡ These stats come directly from official NBA boxscores and directly informed the Four Factors probability adjustment.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`;
  };
  const cdnFourFactorsSection = buildCDNFourFactorsSection();

  return `
=================================================================
🎯 THE MACHINE'S ANALYTICS-FIRST PREDICTION (PRIMARY DIRECTIVE):
=================================================================
The Machine uses INDEPENDENT multi-factor statistical analysis to make predictions.
Betting odds are NOT a decision factor - they're reference data for VALUE detection.

PREDICTION METHODOLOGY - Analytics weights (100% total):
• 40% Elo Rating System (team strength, momentum, historical performance)
• 25% Team Performance Stats (offensive/defensive efficiency, pace, shooting)
• 20% Injury Impact (roster health, key player availability)  
• 5% Head-to-Head History (recent matchup results, trends)
• 5% Rest Advantage (fatigue, days between games)
• 5% Home Court Advantage (venue factors, travel)
• 0% Betting Odds (reference only - NOT a prediction factor)
${rankingsSection}
⚡ THE MACHINE'S FINAL DECISION: ${analyticsResult.recommendation}

INDEPENDENT WIN PROBABILITIES (analytics-calculated):
- ${homeTeam.name}: ${analyticsResult.homeWinProbability}%
- ${awayTeam.name}: ${analyticsResult.awayWinProbability}%

CONFIDENCE LEVEL: ${analyticsResult.confidence.toUpperCase()}

KEY ANALYTICAL FACTORS (what drove this pick):
${analyticsResult.keyFactors.map((f: string) => `✓ ${f}`).join('\n')}

TEAM ANALYTICS BREAKDOWN:
${homeTeam.name} (HOME):
- Elo Rating: ${analyticsResult.homeAnalytics.eloRating || 1500} (league avg: 1500, elite: 1600+)
- Offensive Rating: ${analyticsResult.homeAnalytics.offensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.homeAnalytics.offensiveRating)})
- Defensive Rating: ${analyticsResult.homeAnalytics.defensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.homeAnalytics.defensiveRating)})
- Recent Form Score: ${analyticsResult.homeAnalytics.recentFormScore.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.homeAnalytics.recentFormScore)})
- Injury Impact: ${analyticsResult.homeAnalytics.injuryImpact.toFixed(1)}/100 (100=fully healthy)
- Home Advantage: +${analyticsResult.homeAnalytics.homeAdvantage} points

ADVANCED ANALYTICS - ${homeTeam.name}:
Four Factors (Dean Oliver's Framework):
  • eFG%: ${analyticsResult.homeAnalytics.advanced?.fourFactors?.efgPct.toFixed(1)}% (league avg ~52%)
  • TOV%: ${analyticsResult.homeAnalytics.advanced?.fourFactors?.tovPct.toFixed(1)}% (lower is better, avg ~14%)
  • ORB%: ${analyticsResult.homeAnalytics.advanced?.fourFactors?.orbPct.toFixed(1)}% (league avg ~23%)
  • FTr: ${analyticsResult.homeAnalytics.advanced?.fourFactors?.ftr.toFixed(1)} (free throw rate, avg ~20)
Shot Quality Zones:
  • Rim Attempt Rate: ${analyticsResult.homeAnalytics.advanced?.shotZones?.rimAttRate.toFixed(1)}% (modern offense >35%)
  • Corner-3 Rate: ${analyticsResult.homeAnalytics.advanced?.shotZones?.corner3AttRate.toFixed(1)}% (elite >12%)
  • Above-Break-3 Rate: ${analyticsResult.homeAnalytics.advanced?.shotZones?.aboveBreak3AttRate.toFixed(1)}%
  • Mid-Range Rate: ${((analyticsResult.homeAnalytics.advanced?.shotZones?.shortMidAttRate || 0) + (analyticsResult.homeAnalytics.advanced?.shotZones?.longMidAttRate || 0)).toFixed(1)}% (modern offense <20%)
  • Expected eFG%: ${analyticsResult.homeAnalytics.advanced?.shotZones?.expectedEfg.toFixed(1)}%
  • Shot Quality Index: ${analyticsResult.homeAnalytics.advanced?.shotZones?.shotQualityIndex.toFixed(1)}/100

${awayTeam.name} (AWAY):
- Elo Rating: ${analyticsResult.awayAnalytics.eloRating || 1500} (league avg: 1500, elite: 1600+)
- Offensive Rating: ${analyticsResult.awayAnalytics.offensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.awayAnalytics.offensiveRating)})
- Defensive Rating: ${analyticsResult.awayAnalytics.defensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.awayAnalytics.defensiveRating)})
- Recent Form Score: ${analyticsResult.awayAnalytics.recentFormScore.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.awayAnalytics.recentFormScore)})
- Injury Impact: ${analyticsResult.awayAnalytics.injuryImpact.toFixed(1)}/100 (100=fully healthy)

ADVANCED ANALYTICS - ${awayTeam.name}:
Four Factors (Dean Oliver's Framework):
  • eFG%: ${analyticsResult.awayAnalytics.advanced?.fourFactors?.efgPct.toFixed(1)}% (league avg ~52%)
  • TOV%: ${analyticsResult.awayAnalytics.advanced?.fourFactors?.tovPct.toFixed(1)}% (lower is better, avg ~14%)
  • ORB%: ${analyticsResult.awayAnalytics.advanced?.fourFactors?.orbPct.toFixed(1)}% (league avg ~23%)
  • FTr: ${analyticsResult.awayAnalytics.advanced?.fourFactors?.ftr.toFixed(1)} (free throw rate, avg ~20)
Shot Quality Zones:
  • Rim Attempt Rate: ${analyticsResult.awayAnalytics.advanced?.shotZones?.rimAttRate.toFixed(1)}% (modern offense >35%)
  • Corner-3 Rate: ${analyticsResult.awayAnalytics.advanced?.shotZones?.corner3AttRate.toFixed(1)}% (elite >12%)
  • Above-Break-3 Rate: ${analyticsResult.awayAnalytics.advanced?.shotZones?.aboveBreak3AttRate.toFixed(1)}%
  • Mid-Range Rate: ${((analyticsResult.awayAnalytics.advanced?.shotZones?.shortMidAttRate || 0) + (analyticsResult.awayAnalytics.advanced?.shotZones?.longMidAttRate || 0)).toFixed(1)}% (modern offense <20%)
  • Expected eFG%: ${analyticsResult.awayAnalytics.advanced?.shotZones?.expectedEfg.toFixed(1)}%
  • Shot Quality Index: ${analyticsResult.awayAnalytics.advanced?.shotZones?.shotQualityIndex.toFixed(1)}/100

MATCHUP ANALYSIS:
  • Elo Differential: ${(analyticsResult.homeAnalytics.eloRating || 1500) - (analyticsResult.awayAnalytics.eloRating || 1500) > 0 ? homeTeam.name : awayTeam.name} has +${Math.abs((analyticsResult.homeAnalytics.eloRating || 1500) - (analyticsResult.awayAnalytics.eloRating || 1500)).toFixed(0)} Elo advantage (${Math.abs((analyticsResult.homeAnalytics.eloRating || 1500) - (analyticsResult.awayAnalytics.eloRating || 1500)) > 100 ? 'SIGNIFICANT' : Math.abs((analyticsResult.homeAnalytics.eloRating || 1500) - (analyticsResult.awayAnalytics.eloRating || 1500)) > 50 ? 'MODERATE' : 'SLIGHT'})
  • eFG% Differential: ${(analyticsResult.homeAnalytics.advanced?.fourFactors?.efgPct || 0) - (analyticsResult.awayAnalytics.advanced?.fourFactors?.efgPct || 0) > 0 ? homeTeam.name : awayTeam.name} has +${Math.abs((analyticsResult.homeAnalytics.advanced?.fourFactors?.efgPct || 0) - (analyticsResult.awayAnalytics.advanced?.fourFactors?.efgPct || 0)).toFixed(1)}% eFG advantage
  • Turnover Battle: ${(analyticsResult.homeAnalytics.advanced?.fourFactors?.tovPct || 0) < (analyticsResult.awayAnalytics.advanced?.fourFactors?.tovPct || 0) ? homeTeam.name : awayTeam.name} protects ball better (lower TOV%)
  • Shot Quality Edge: ${(analyticsResult.homeAnalytics.advanced?.shotZones?.shotQualityIndex || 0) > (analyticsResult.awayAnalytics.advanced?.shotZones?.shotQualityIndex || 0) ? homeTeam.name : awayTeam.name} has superior shot selection

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📌 STORY HOOKS (USE THESE — do not invent alternatives):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
These are the pre-computed facts you MUST reference in your Edge and Key Metrics.
Pick the 2-3 most decisive ones and build your narrative around them.
${(() => {
  const hooks: string[] = [];

  // ── LIVE NBA STATS HOOKS (lead with these — real ladder/season/H2H facts) ──
  if (nbaHomeSeasonStats && nbaAwaySeasonStats) {
    const h = nbaHomeSeasonStats;
    const a = nbaAwaySeasonStats;
    // Conference-rank gap
    if (h.conference === a.conference) {
      const rankGap = Math.abs(h.conferenceRank - a.conferenceRank);
      if (rankGap >= 3) {
        const higher = h.conferenceRank < a.conferenceRank ? homeTeam.name : awayTeam.name;
        const lower = h.conferenceRank < a.conferenceRank ? awayTeam.name : homeTeam.name;
        const hi = Math.min(h.conferenceRank, a.conferenceRank);
        const lo = Math.max(h.conferenceRank, a.conferenceRank);
        hooks.push(`🏆 Standings gap (${h.conference}): ${higher} sit ${hi}${ordinalSuffix(hi)} vs ${lower} ${lo}${ordinalSuffix(lo)} — ${rankGap >= 8 ? 'a dramatic seeding chasm' : rankGap >= 5 ? 'a clear class divide' : 'a meaningful seeding gap'}`);
      }
    } else {
      hooks.push(`🏆 Conference standing: ${homeTeam.name} ${h.conferenceRank}${ordinalSuffix(h.conferenceRank)} ${h.conference} vs ${awayTeam.name} ${a.conferenceRank}${ordinalSuffix(a.conferenceRank)} ${a.conference} — cross-conference matchup`);
    }
    // Win% gap
    const wpGap = Math.abs(h.winPct - a.winPct);
    if (wpGap >= 8) {
      const better = h.winPct > a.winPct ? homeTeam.name : awayTeam.name;
      const worse = h.winPct > a.winPct ? awayTeam.name : homeTeam.name;
      hooks.push(`📊 Win-pct gap: ${better} ${Math.max(h.winPct, a.winPct).toFixed(1)}% vs ${worse} ${Math.min(h.winPct, a.winPct).toFixed(1)}% — ${wpGap >= 20 ? 'one team is in a different tier' : 'a clear quality differential'}`);
    }
    // Net differential gap (PPG - OppPPG per game)
    const diffGap = Math.abs(h.differential - a.differential);
    if (diffGap >= 3) {
      const better = h.differential > a.differential ? homeTeam.name : awayTeam.name;
      const worse = h.differential > a.differential ? awayTeam.name : homeTeam.name;
      const bigSign = Math.max(h.differential, a.differential) >= 0 ? '+' : '';
      const smallSign = Math.min(h.differential, a.differential) >= 0 ? '+' : '';
      hooks.push(`⚖️ Season net (PPG − Opp PPG): ${better} ${bigSign}${Math.max(h.differential, a.differential).toFixed(1)} vs ${worse} ${smallSign}${Math.min(h.differential, a.differential).toFixed(1)} — ${diffGap >= 8 ? 'a dramatic two-way gap over the full season' : 'a consistent edge across all games'}`);
    }
    // Pace (PPG sum) — game total signal
    const totalPpg = h.ppg + a.oppPpg;
    const altTotalPpg = a.ppg + h.oppPpg;
    const projTotal = (totalPpg + altTotalPpg) / 2;
    if (projTotal > 0) {
      hooks.push(`🎯 Projected total signal: blending both teams' PPG and Opp PPG → ~${projTotal.toFixed(0)} pts (use as anchor for over/under takes)`);
    }
    // Home/road split mismatch — when home team thrives at home OR road team thrives away
    const parseRecord = (r: string): { w: number; l: number; pct: number } | null => {
      const m = r?.match(/(\d+)-(\d+)/);
      if (!m) return null;
      const w = parseInt(m[1], 10);
      const l = parseInt(m[2], 10);
      const t = w + l;
      return t > 0 ? { w, l, pct: (w / t) * 100 } : null;
    };
    const homeAtHome = parseRecord(h.homeRecord);
    const awayOnRoad = parseRecord(a.awayRecord);
    if (homeAtHome && awayOnRoad) {
      if (homeAtHome.pct >= 70) hooks.push(`🏠 Home fortress: ${homeTeam.name} ${homeAtHome.w}-${homeAtHome.l} (${homeAtHome.pct.toFixed(0)}%) at home this season — they protect this floor`);
      if (awayOnRoad.pct <= 35) hooks.push(`✈️ Road struggles: ${awayTeam.name} just ${awayOnRoad.w}-${awayOnRoad.l} (${awayOnRoad.pct.toFixed(0)}%) on the road — they don't travel well`);
      else if (awayOnRoad.pct >= 65) hooks.push(`✈️ Strong travelers: ${awayTeam.name} ${awayOnRoad.w}-${awayOnRoad.l} (${awayOnRoad.pct.toFixed(0)}%) on the road — venue won't slow them`);
    }
    // Last-10 momentum
    const homeL10 = parseRecord(h.last10);
    const awayL10 = parseRecord(a.last10);
    if (homeL10 && awayL10) {
      const l10Gap = Math.abs(homeL10.w - awayL10.w);
      if (l10Gap >= 3) {
        const hot = homeL10.w > awayL10.w ? homeTeam.name : awayTeam.name;
        const cold = homeL10.w > awayL10.w ? awayTeam.name : homeTeam.name;
        const hotRec = homeL10.w > awayL10.w ? h.last10 : a.last10;
        const coldRec = homeL10.w > awayL10.w ? a.last10 : h.last10;
        hooks.push(`📈 Last-10 momentum: ${hot} ${hotRec} vs ${cold} ${coldRec} — ${l10Gap >= 5 ? 'one team is rolling, the other is sliding' : 'a clear recent form edge'}`);
      }
    }
    // Streak signals — lean on raw streak strings (W3, L4, etc.)
    const streakHook = (s: string, name: string) => {
      const m = s?.match(/^([WL])(\d+)$/);
      if (!m) return;
      const dir = m[1];
      const len = parseInt(m[2], 10);
      if (dir === 'W' && len >= 3) hooks.push(`🔥 ${name} ride a ${len}-game win streak — confidence and chemistry compounding`);
      if (dir === 'L' && len >= 3) hooks.push(`❄️ ${name} on a ${len}-game skid — locker-room pressure and late-game execution likely shaky`);
    };
    streakHook(h.streak, homeTeam.name);
    streakHook(a.streak, awayTeam.name);
  }

  // H2H hooks — recent series direction
  if (nbaH2H && nbaH2H.totalMeetings > 0) {
    const t1IsHome = nbaH2H.team1 === homeTeam.name;
    const homeWinsH2H = t1IsHome ? nbaH2H.team1Wins : nbaH2H.team2Wins;
    const awayWinsH2H = t1IsHome ? nbaH2H.team2Wins : nbaH2H.team1Wins;
    const seriesGap = Math.abs(homeWinsH2H - awayWinsH2H);
    if (seriesGap >= 2) {
      const dom = homeWinsH2H > awayWinsH2H ? homeTeam.name : awayTeam.name;
      const sub = homeWinsH2H > awayWinsH2H ? awayTeam.name : homeTeam.name;
      hooks.push(`🤝 H2H trend (last 3 seasons): ${dom} lead the series ${Math.max(homeWinsH2H, awayWinsH2H)}-${Math.min(homeWinsH2H, awayWinsH2H)} over ${sub} — recent matchup ownership`);
    } else if (nbaH2H.totalMeetings >= 2) {
      hooks.push(`🤝 H2H trend: ${homeTeam.name} ${homeWinsH2H}-${awayWinsH2H} ${awayTeam.name} across ${nbaH2H.totalMeetings} recent meetings — a true coin-flip series`);
    }
    // Most recent meeting — concrete scoreboard
    const last = nbaH2H.recentMeetings[0];
    if (last && last.date) {
      const dt = new Date(last.date).toISOString().slice(0, 10);
      hooks.push(`📅 Last meeting (${dt}): ${last.homeTeam} ${last.homeScore} – ${last.awayScore} ${last.awayTeam} — anchor your narrative on this scoreboard, not abstract ratings`);
    }
  }

  // Recent form scoreboards — count wins in last 5 (same robust home/away logic as the section)
  const teamPlaysHomeIn = (m: { homeTeam: string; awayTeam: string }, teamName: string): boolean => {
    const home = m.homeTeam.toLowerCase();
    const away = m.awayTeam.toLowerCase();
    const full = teamName.toLowerCase();
    if (home === full) return true;
    if (away === full) return false;
    const tokens = teamName.toLowerCase().split(/\s+/).filter(t => t.length >= 4);
    const mascot = tokens[tokens.length - 1] ?? '';
    if (mascot && home.includes(mascot) && !away.includes(mascot)) return true;
    if (mascot && away.includes(mascot) && !home.includes(mascot)) return false;
    const hM = tokens.filter(t => home.includes(t)).length;
    const aM = tokens.filter(t => away.includes(t)).length;
    return hM >= aM;
  };
  const countWins = (form: typeof nbaHomeRecentForm, teamName: string): number => {
    if (!form || form.length === 0) return -1;
    let w = 0;
    for (const m of form) {
      const isHome = teamPlaysHomeIn(m, teamName);
      const teamScore = isHome ? m.homeScore : m.awayScore;
      const oppScore = isHome ? m.awayScore : m.homeScore;
      if (teamScore > oppScore) w++;
    }
    return w;
  };
  const homeWinsL5 = countWins(nbaHomeRecentForm, homeTeam.name);
  const awayWinsL5 = countWins(nbaAwayRecentForm, awayTeam.name);
  if (homeWinsL5 >= 0 && awayWinsL5 >= 0) {
    const formGap = Math.abs(homeWinsL5 - awayWinsL5);
    if (formGap >= 2) {
      const hot = homeWinsL5 > awayWinsL5 ? homeTeam.name : awayTeam.name;
      const cold = homeWinsL5 > awayWinsL5 ? awayTeam.name : homeTeam.name;
      hooks.push(`📅 Last 5 games: ${hot} ${Math.max(homeWinsL5, awayWinsL5)}-${5 - Math.max(homeWinsL5, awayWinsL5)} vs ${cold} ${Math.min(homeWinsL5, awayWinsL5)}-${5 - Math.min(homeWinsL5, awayWinsL5)} — concrete recent results, not abstract form score`);
    }
  }

  const homeElo = analyticsResult.homeAnalytics.eloRating || 1500;
  const awayElo = analyticsResult.awayAnalytics.eloRating || 1500;
  const eloDiff = Math.abs(homeElo - awayElo);
  const eloLeader = homeElo > awayElo ? homeTeam.name : awayTeam.name;
  const eloTrailer = homeElo > awayElo ? awayTeam.name : homeTeam.name;
  if (eloDiff > 30) hooks.push(`🏀 Elo gap: ${eloLeader} rated ${eloDiff.toFixed(0)} points higher than ${eloTrailer} — ${eloDiff > 150 ? 'a dominant talent gap' : eloDiff > 80 ? 'a clear quality edge' : 'a meaningful but closeable gap'}`);
  
  const homeEfg = analyticsResult.homeAnalytics.advanced?.fourFactors?.efgPct || 0;
  const awayEfg = analyticsResult.awayAnalytics.advanced?.fourFactors?.efgPct || 0;
  const efgDiff = Math.abs(homeEfg - awayEfg);
  if (efgDiff > 2) hooks.push(`🎯 Shooting efficiency: ${homeEfg > awayEfg ? homeTeam.name : awayTeam.name} eFG% ${Math.max(homeEfg, awayEfg).toFixed(1)}% vs ${Math.min(homeEfg, awayEfg).toFixed(1)}% — ${efgDiff > 5 ? 'a significant shot-making gap' : 'a real but tight efficiency edge'}`);
  
  const homeTov = analyticsResult.homeAnalytics.advanced?.fourFactors?.tovPct || 0;
  const awayTov = analyticsResult.awayAnalytics.advanced?.fourFactors?.tovPct || 0;
  const tovDiff = Math.abs(homeTov - awayTov);
  if (tovDiff > 2) hooks.push(`🔄 Turnover rate: ${homeTov < awayTov ? homeTeam.name : awayTeam.name} turns it over on ${Math.min(homeTov, awayTov).toFixed(1)}% of possessions vs ${Math.max(homeTov, awayTov).toFixed(1)}% — ${tovDiff > 4 ? 'a huge ball-security advantage' : 'a meaningful possession edge'}`);
  
  const homeForm = analyticsResult.homeAnalytics.recentFormScore || 0;
  const awayForm = analyticsResult.awayAnalytics.recentFormScore || 0;
  const formDiff = Math.abs(homeForm - awayForm);
  if (formDiff > 20) hooks.push(`📈 Form gap: ${homeForm > awayForm ? homeTeam.name : awayTeam.name} is in ${homeForm > awayForm ? homeForm : awayForm > 70 ? 'hot' : 'decent'} form (${Math.max(homeForm, awayForm).toFixed(0)}/100) while ${homeForm > awayForm ? awayTeam.name : homeTeam.name} is ${Math.min(homeForm, awayForm) < 30 ? 'in freefall' : 'struggling'} (${Math.min(homeForm, awayForm).toFixed(0)}/100)`);
  
  const homeInjury = analyticsResult.homeAnalytics.injuryImpact || 100;
  const awayInjury = analyticsResult.awayAnalytics.injuryImpact || 100;
  if (homeInjury < 80) hooks.push(`🩼 ${homeTeam.name} health: ${homeInjury.toFixed(0)}/100 — their roster is missing meaningful rotation pieces`);
  if (awayInjury < 80) hooks.push(`🩼 ${awayTeam.name} health: ${awayInjury.toFixed(0)}/100 — their roster is missing meaningful rotation pieces`);
  if (homeInjury < 60) hooks.push(`🚨 ${homeTeam.name} heavily depleted: health score ${homeInjury.toFixed(0)}/100 — this is a major impact on their game`);
  if (awayInjury < 60) hooks.push(`🚨 ${awayTeam.name} heavily depleted: health score ${awayInjury.toFixed(0)}/100 — this is a major impact on their game`);

  // ESPN live season advanced stats: ORTG, DRTG, TS%, Pace, AST/TOV
  if (homeAdvanced && awayAdvanced) {
    // Offensive Rating (per 100 possessions)
    if (homeAdvanced.ortg > 0 && awayAdvanced.ortg > 0) {
      const ortgDiff = Math.abs(homeAdvanced.ortg - awayAdvanced.ortg);
      if (ortgDiff > 3) hooks.push(`📊 Offensive Rating: ${homeAdvanced.ortg > awayAdvanced.ortg ? homeTeam.name : awayTeam.name} ORTG ${Math.max(homeAdvanced.ortg, awayAdvanced.ortg).toFixed(1)} vs ${Math.min(homeAdvanced.ortg, awayAdvanced.ortg).toFixed(1)} per 100 possessions — ${ortgDiff > 8 ? 'a dominant scoring efficiency gap' : 'a consistent offensive quality edge'}`);
    }
    // Defensive Rating (per 100 possessions)
    if (homeAdvanced.drtg > 0 && awayAdvanced.drtg > 0) {
      const drtgDiff = Math.abs(homeAdvanced.drtg - awayAdvanced.drtg);
      if (drtgDiff > 3) hooks.push(`🛡️ Defensive Rating: ${homeAdvanced.drtg < awayAdvanced.drtg ? homeTeam.name : awayTeam.name} DRTG ${Math.min(homeAdvanced.drtg, awayAdvanced.drtg).toFixed(1)} vs ${Math.max(homeAdvanced.drtg, awayAdvanced.drtg).toFixed(1)} — ${drtgDiff > 7 ? 'a massive defensive suppression gap' : 'a measurable ability to limit opponent scoring'}`);
    }
    // Net Rating (ORTG − DRTG) — overall dominance
    if (homeAdvanced.netRtg !== 0 && awayAdvanced.netRtg !== 0) {
      const netDiff = Math.abs(homeAdvanced.netRtg - awayAdvanced.netRtg);
      if (netDiff > 5) hooks.push(`⚖️ Net Rating: ${homeAdvanced.netRtg > awayAdvanced.netRtg ? homeTeam.name : awayTeam.name} net ${(Math.max(homeAdvanced.netRtg, awayAdvanced.netRtg) > 0 ? '+' : '')}${Math.max(homeAdvanced.netRtg, awayAdvanced.netRtg).toFixed(1)} vs ${(Math.min(homeAdvanced.netRtg, awayAdvanced.netRtg) > 0 ? '+' : '')}${Math.min(homeAdvanced.netRtg, awayAdvanced.netRtg).toFixed(1)} — overall two-way dominance advantage`);
    }
    // True Shooting %
    const tsDiff = Math.abs(homeAdvanced.tsPercent - awayAdvanced.tsPercent);
    if (tsDiff > 2) hooks.push(`🎯 True Shooting%: ${homeAdvanced.tsPercent > awayAdvanced.tsPercent ? homeTeam.name : awayTeam.name} TS% ${Math.max(homeAdvanced.tsPercent, awayAdvanced.tsPercent).toFixed(1)}% vs ${Math.min(homeAdvanced.tsPercent, awayAdvanced.tsPercent).toFixed(1)}% — ${tsDiff > 5 ? 'a massive shot quality gap across the entire season' : 'a measurable scoring efficiency edge'}`);
    // Pace
    const paceDiff = Math.abs(homeAdvanced.pace - awayAdvanced.pace);
    if (paceDiff > 4) hooks.push(`⚡ Pace mismatch: ${homeAdvanced.pace > awayAdvanced.pace ? homeTeam.name : awayTeam.name} plays at ${Math.max(homeAdvanced.pace, awayAdvanced.pace).toFixed(1)} possessions/game vs ${Math.min(homeAdvanced.pace, awayAdvanced.pace).toFixed(1)} — ${paceDiff > 8 ? 'a dramatic tempo clash that favors the faster team in transitions' : 'a tempo difference that can exploit defensive recovery time'}`);
    // AST/TOV
    const ratDiff = Math.abs(homeAdvanced.astTovRatio - awayAdvanced.astTovRatio);
    if (ratDiff > 0.3) hooks.push(`🔄 AST/TOV ratio: ${homeAdvanced.astTovRatio > awayAdvanced.astTovRatio ? homeTeam.name : awayTeam.name} ratio ${Math.max(homeAdvanced.astTovRatio, awayAdvanced.astTovRatio).toFixed(2)} vs ${Math.min(homeAdvanced.astTovRatio, awayAdvanced.astTovRatio).toFixed(2)} — ${ratDiff > 0.6 ? 'one team moves the ball far more efficiently' : 'a meaningful ball-movement and care quality edge'}`);
  } else if (homeAdvanced || awayAdvanced) {
    const adv = homeAdvanced || awayAdvanced!;
    const teamName = homeAdvanced ? homeTeam.name : awayTeam.name;
    if (adv.ortg > 115) hooks.push(`📊 ${teamName} ORTG ${adv.ortg.toFixed(1)} — elite offensive production per 100 possessions`);
    if (adv.tsPercent > 60) hooks.push(`🎯 ${teamName} TS% ${adv.tsPercent.toFixed(1)}% — top-tier scoring efficiency`);
    if (adv.netRtg > 5) hooks.push(`⚖️ ${teamName} net rating +${adv.netRtg.toFixed(1)} — genuinely elite two-way team this season`);
  }

  // Official NBA CDN rolling Four Factors hooks (last 7 games)
  const homeSdHook = (homePattern?.sportData ?? {}) as Record<string, unknown>;
  const awaySdHook = (awayPattern?.sportData ?? {}) as Record<string, unknown>;
  const homeNHook = homeSdHook.cdnGamesAnalyzed != null ? Number(homeSdHook.cdnGamesAnalyzed) : 0;
  const awayNHook = awaySdHook.cdnGamesAnalyzed != null ? Number(awaySdHook.cdnGamesAnalyzed) : 0;
  if (homeNHook >= 3 && awayNHook >= 3) {
    // Net rating hook
    const homeNet = Number(homeSdHook.cdnAvgNetRating ?? 0);
    const awayNet = Number(awaySdHook.cdnAvgNetRating ?? 0);
    const netDiff = Math.abs(homeNet - awayNet);
    if (netDiff > 5) {
      const netLeader = homeNet > awayNet ? homeTeam.name : awayTeam.name;
      const netTrailer = homeNet > awayNet ? awayTeam.name : homeTeam.name;
      const netBig = Math.max(homeNet, awayNet);
      const netSmall = Math.min(homeNet, awayNet);
      hooks.push(`⚖️ Scoring net (CDN, last 7 games): ${netLeader} ${netBig >= 0 ? '+' : ''}${netBig.toFixed(1)} vs ${netTrailer} ${netSmall >= 0 ? '+' : ''}${netSmall.toFixed(1)} pts/game — ${netDiff > 12 ? 'a dramatic two-way gap' : 'a consistent recent edge'}`);
    }
    // TS% hook
    const homeTs = Number(homeSdHook.cdnTsPct ?? 0);
    const awayTs = Number(awaySdHook.cdnTsPct ?? 0);
    const tsDiff = Math.abs(homeTs - awayTs);
    if (tsDiff > 2) {
      hooks.push(`🎯 True Shooting% (CDN, last 7 games): ${homeTs > awayTs ? homeTeam.name : awayTeam.name} ${Math.max(homeTs, awayTs).toFixed(1)}% vs ${Math.min(homeTs, awayTs).toFixed(1)}% — ${tsDiff > 5 ? 'a dominant shot-making edge' : 'a real scoring efficiency advantage in recent form'}`);
    }
    // Fast break hook — style signal
    const homeFb = Number(homeSdHook.cdnFastBreakPtsPct ?? 0);
    const awayFb = Number(awaySdHook.cdnFastBreakPtsPct ?? 0);
    if (homeFb > 15 || awayFb > 15) {
      const fbTeam = homeFb > awayFb ? homeTeam.name : awayTeam.name;
      const fbPct = Math.max(homeFb, awayFb);
      hooks.push(`💨 Fast-break identity (CDN, last 7): ${fbTeam} generates ${fbPct.toFixed(0)}% of points in transition — look for pace/turnover impact`);
    }
    // Paint dominance hook
    const homePaint = Number(homeSdHook.cdnPaintPtsPct ?? 0);
    const awayPaint = Number(awaySdHook.cdnPaintPtsPct ?? 0);
    const paintDiff = Math.abs(homePaint - awayPaint);
    if (paintDiff > 5) {
      hooks.push(`🏀 Paint dominance (CDN, last 7): ${homePaint > awayPaint ? homeTeam.name : awayTeam.name} scores ${Math.max(homePaint, awayPaint).toFixed(0)}% of pts in the paint vs ${Math.min(homePaint, awayPaint).toFixed(0)}% — interior vs perimeter battle is a key game factor`);
    }
  }

  return hooks.length > 0 ? hooks.join('\n') : '• Limited data available — build your analysis from what IS provided above';
})()}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${ladderSection}${seasonAveragesSection}${h2hSection}${recentFormSection}${cdnFourFactorsSection}${boxScoreSection}
${analyticsResult.marketComparison?.disagrees ? `\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🎯 VALUE OPPORTUNITY ALERT! 🎯
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
The Machine's analytics DISAGREE with the betting market!

${analyticsResult.marketComparison.reason}

This is a VALUE opportunity where analytics identify an edge the market missed.
Your analysis should HIGHLIGHT why analytics see value that Vegas doesn't.
This disagreement INCREASES confidence - explain the analytical edge clearly.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` : ''}
⚠️ MANDATORY INSTRUCTION - THIS IS YOUR FINAL PICK:
The analytics decision above is FINAL. This is what you're predicting.
The analytics engine ran FIRST and calculated this pick independently.
Your job: EXPLAIN the analytical reasoning behind this pick using the STORY HOOKS above.
DO NOT second-guess or override the analytics recommendation.
${hasOdds ? 'Betting odds are provided below for market comparison ONLY.' : 'No betting odds available - pure analytics-driven prediction.'}
=================================================================
`;
}

interface TeamVenueRecord {
  venue: 'home' | 'away';
  wins: number; draws: number; losses: number;
  avgGoalsScored: number; avgGoalsConceded: number;
  matchesCount: number;
}

/** Query DB match history for a team's home or away record in a given league.
 *  Uses matches.scoreHome / matches.scoreAway (the correct columns in the matches table).
 */
async function getTeamVenueRecord(teamId: string, league: string, venue: 'home' | 'away', limit = 10): Promise<TeamVenueRecord> {
  const empty: TeamVenueRecord = { venue, wins: 0, draws: 0, losses: 0, avgGoalsScored: 0, avgGoalsConceded: 0, matchesCount: 0 };
  try {
    const rows = await db.select({ scoreHome: matches.scoreHome, scoreAway: matches.scoreAway })
      .from(matches)
      .where(and(
        venue === 'home' ? eq(matches.homeTeamId, teamId) : eq(matches.awayTeamId, teamId),
        eq(matches.league, league),
        eq(matches.status, 'FINAL'),
      ))
      .orderBy(desc(matches.startTime))
      .limit(limit);
    if (rows.length === 0) return empty;
    let wins = 0, draws = 0, losses = 0, goalsScored = 0, goalsConceded = 0;
    for (const row of rows) {
      const scored = venue === 'home' ? row.scoreHome : row.scoreAway;
      const conceded = venue === 'home' ? row.scoreAway : row.scoreHome;
      goalsScored += scored;
      goalsConceded += conceded;
      if (scored > conceded) wins++;
      else if (scored === conceded) draws++;
      else losses++;
    }
    return {
      venue,
      wins, draws, losses,
      avgGoalsScored: Math.round(goalsScored / rows.length * 100) / 100,
      avgGoalsConceded: Math.round(goalsConceded / rows.length * 100) / 100,
      matchesCount: rows.length,
    };
  } catch (err) {
    console.warn(`[HOME FORTRESS] getTeamVenueRecord failed for team ${teamId} in ${league}:`, err);
    return empty;
  }
}

function buildEPLAnalyticsGuidance(analyticsResult: any, homeTeam: Team, awayTeam: Team, match: Match, hasOdds: boolean, homeRanking: TeamRanking | undefined, awayRanking: TeamRanking | undefined, homeXGForm?: EPLTeamXGForm | null, awayXGForm?: EPLTeamXGForm | null, soccerHomeStats?: SoccerTeamStats | null, soccerAwayStats?: SoccerTeamStats | null, homeVenueRecord?: TeamVenueRecord | null, awayVenueRecord?: TeamVenueRecord | null, fbrefHome?: FBrefSquadStats | null, fbrefAway?: FBrefSquadStats | null): string {
  const xgSection = formatXGFormForPrompt(homeXGForm ?? null, awayXGForm ?? null, homeTeam.name, awayTeam.name);
  const soccerAnalyticsSection = (soccerHomeStats || soccerAwayStats)
    ? formatSoccerAnalyticsForPrompt(soccerHomeStats ?? null, soccerAwayStats ?? null, homeTeam.name, awayTeam.name)
    : '';
  const fbrefSection = (fbrefHome || fbrefAway)
    ? formatFBrefForPrompt(fbrefHome ?? null, fbrefAway ?? null, homeTeam.name, awayTeam.name)
    : '';
  const uclDomesticFormNote = '';

  // Home fortress section: DB-sourced home W/D/L record + goal averages
  const homeFortressSection = (match.league === 'EPL' && (homeVenueRecord || awayVenueRecord)) ? (() => {
    const fmtRecord = (r: TeamVenueRecord | null | undefined, teamName: string, isHome: boolean) => {
      if (!r || r.matchesCount < 3) return `  ${teamName}: insufficient ${isHome ? 'home' : 'away'} record in database (${r?.matchesCount ?? 0} games)`;
      const label = isHome ? '🏠 HOME RECORD' : '✈️ AWAY RECORD';
      const wdl = `${r.wins}W-${r.draws}D-${r.losses}L`;
      const goalLine = `Avg ${r.avgGoalsScored} scored / ${r.avgGoalsConceded} conceded`;
      const winPct = r.matchesCount > 0 ? Math.round((r.wins / r.matchesCount) * 100) : 0;
      return `  ${teamName} ${label} (last ${r.matchesCount}): ${wdl} (${winPct}% win) | ${goalLine}`;
    };
    return `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🏟️ HOME FORTRESS + AWAY FORM (Platform Match History):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${fmtRecord(homeVenueRecord, homeTeam.name, true)}
${fmtRecord(awayVenueRecord, awayTeam.name, false)}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`;
  })() : '';

  const rankingsSection = (homeRanking || awayRanking) ? `

📊 TEAM POWER RANKINGS (Memory-Validated Performance):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${homeRanking ? `${homeTeam.name}: Rank #${homeRanking.rank} | Net Strength: ${homeRanking.netStrength > 0 ? '+' : ''}${homeRanking.netStrength} | Edge: ${homeRanking.edgeScore}% | Signal: ${homeRanking.signal} (${homeRanking.totalValidations} validations)` : `${homeTeam.name}: Not yet ranked (insufficient validation data)`}
${awayRanking ? `${awayTeam.name}: Rank #${awayRanking.rank} | Net Strength: ${awayRanking.netStrength > 0 ? '+' : ''}${awayRanking.netStrength} | Edge: ${awayRanking.edgeScore}% | Signal: ${awayRanking.signal} (${awayRanking.totalValidations} validations)` : `${awayTeam.name}: Not yet ranked (insufficient validation data)`}

📖 RANKINGS EXPLANATION:
- Net Strength: Weighted validation score (positive = validated strengths > weaknesses)
- Edge Score: % of validated memories that were strengths (>50% = more reliable strengths)
- Signal: BACK (bet on them), FADE (bet against them), or NEUTRAL
- These rankings reflect PROVEN patterns validated against actual game results
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
` : '';

  return `
=================================================================
⚽ THE MACHINE'S ANALYTICS-FIRST PREDICTION (PRIMARY DIRECTIVE):
=================================================================
The Machine uses INDEPENDENT multi-factor statistical analysis to make predictions.
Betting odds are NOT a decision factor - they're reference data for VALUE detection.

PREDICTION METHODOLOGY - Analytics weights (100% total):
• 40% Elo Rating System (team strength, momentum, historical performance)
• 25% Team Performance Stats (goals scored/conceded, possession, shots on target)
• 20% Injury Impact (squad depth, key player availability)  
• 5% Head-to-Head History (recent matchup results, trends)
• 5% Rest Advantage (fixture congestion, days between matches)
• 5% Home Ground Advantage (home form, travel factors)
• 0% Betting Odds (reference only - NOT a prediction factor)
${rankingsSection}
⚡ THE MACHINE'S FINAL DECISION: ${analyticsResult.recommendation}

INDEPENDENT WIN PROBABILITIES (analytics-calculated):
- ${homeTeam.name}: ${analyticsResult.homeWinProbability}%
- ${awayTeam.name}: ${analyticsResult.awayWinProbability}%
- Draw: ${analyticsResult.drawProbability}%

CONFIDENCE LEVEL: ${analyticsResult.confidence.toUpperCase()}

KEY ANALYTICAL FACTORS (what drove this pick):
${analyticsResult.keyFactors.map((f: string) => `✓ ${f}`).join('\n')}

TEAM ANALYTICS BREAKDOWN:
${homeTeam.name} (HOME):
- Elo Rating: ${analyticsResult.homeAnalytics.eloRating || 1500} (league avg: 1500, elite: 1600+)
- Offensive Rating: ${analyticsResult.homeAnalytics.offensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.homeAnalytics.offensiveRating)} — attacking threat)
- Defensive Rating: ${analyticsResult.homeAnalytics.defensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.homeAnalytics.defensiveRating)} — defensive solidity)
- Recent Form Score: ${analyticsResult.homeAnalytics.recentFormScore.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.homeAnalytics.recentFormScore)})
- Injury Impact: ${analyticsResult.homeAnalytics.injuryImpact.toFixed(1)}/100 (100=fully healthy squad)
- Home Advantage: +${analyticsResult.homeAnalytics.homeAdvantage} points

${awayTeam.name} (AWAY):
- Elo Rating: ${analyticsResult.awayAnalytics.eloRating || 1500} (league avg: 1500, elite: 1600+)
- Offensive Rating: ${analyticsResult.awayAnalytics.offensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.awayAnalytics.offensiveRating)} — attacking threat)
- Defensive Rating: ${analyticsResult.awayAnalytics.defensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.awayAnalytics.defensiveRating)} — defensive solidity)
- Recent Form Score: ${analyticsResult.awayAnalytics.recentFormScore.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.awayAnalytics.recentFormScore)})
- Injury Impact: ${analyticsResult.awayAnalytics.injuryImpact.toFixed(1)}/100 (100=fully healthy squad)

FOOTBALL-SPECIFIC ANALYSIS:
  • Elo Differential: ${(analyticsResult.homeAnalytics.eloRating || 1500) - (analyticsResult.awayAnalytics.eloRating || 1500) > 0 ? homeTeam.name : awayTeam.name} has +${Math.abs((analyticsResult.homeAnalytics.eloRating || 1500) - (analyticsResult.awayAnalytics.eloRating || 1500)).toFixed(0)} Elo advantage (${Math.abs((analyticsResult.homeAnalytics.eloRating || 1500) - (analyticsResult.awayAnalytics.eloRating || 1500)) > 100 ? 'SIGNIFICANT' : Math.abs((analyticsResult.homeAnalytics.eloRating || 1500) - (analyticsResult.awayAnalytics.eloRating || 1500)) > 50 ? 'MODERATE' : 'SLIGHT'})
  • Attacking Efficiency: Compare goals scored per match, shots on target, conversion rates
  • Defensive Stability: Compare clean sheets, goals conceded, defensive organization
  • Form Momentum: Recent results trend (wins, draws, losses in last 5-10 matches)
  • Squad Depth: Impact of injuries on starting XI and tactical flexibility
  • Home Form vs Away Form: How teams perform at home vs on the road
${xgSection}${uclDomesticFormNote}${soccerAnalyticsSection}${fbrefSection}${homeFortressSection}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📌 STORY HOOKS (USE THESE — do not invent alternatives):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
These are the pre-computed facts you MUST reference in your Edge and Key Metrics.
Pick the 2-3 most decisive ones and build your narrative around them.
${(() => {
  const hooks: string[] = [];
  const homeElo = analyticsResult.homeAnalytics.eloRating || 1500;
  const awayElo = analyticsResult.awayAnalytics.eloRating || 1500;
  const eloDiff = Math.abs(homeElo - awayElo);
  const eloLeader = homeElo > awayElo ? homeTeam.name : awayTeam.name;
  const eloTrailer = homeElo > awayElo ? awayTeam.name : homeTeam.name;
  if (eloDiff > 30) hooks.push(`⚽ Elo gap: ${eloLeader} rated ${eloDiff.toFixed(0)} points higher than ${eloTrailer} — ${eloDiff > 150 ? 'a significant quality gap' : eloDiff > 80 ? 'a clear class difference' : 'a meaningful but closeable gap'}`);
  
  const homeAtk = analyticsResult.homeAnalytics.offensiveRating || 50;
  const awayAtk = analyticsResult.awayAnalytics.offensiveRating || 50;
  const atkDiff = Math.abs(homeAtk - awayAtk);
  if (atkDiff > 10) {
    const atkLeader = homeAtk > awayAtk ? homeTeam.name : awayTeam.name;
    hooks.push(`🎯 Attack vs Defence: ${homeTeam.name} are ${ratingMagnitude(homeAtk)} offensively, ${awayTeam.name} are ${ratingMagnitude(awayAtk)} — ${atkLeader} is the more dangerous attacking side.`);
  }

  const homeDef = analyticsResult.homeAnalytics.defensiveRating || 50;
  const awayDef = analyticsResult.awayAnalytics.defensiveRating || 50;
  const defDiff = Math.abs(homeDef - awayDef);
  if (defDiff > 10) {
    const defLeader = homeDef > awayDef ? homeTeam.name : awayTeam.name;
    hooks.push(`🛡️ Defensive edge: ${homeTeam.name} are ${ratingMagnitude(homeDef)} defensively, ${awayTeam.name} are ${ratingMagnitude(awayDef)} — ${defLeader}'s backline is the more organised unit.`);
  }

  const homeForm = analyticsResult.homeAnalytics.recentFormScore || 0;
  const awayForm = analyticsResult.awayAnalytics.recentFormScore || 0;
  const formDiff = Math.abs(homeForm - awayForm);
  if (formDiff > 20) {
    const formLeader = homeForm > awayForm ? homeTeam.name : awayTeam.name;
    hooks.push(`📈 Form gap: ${homeTeam.name} are in ${ratingMagnitude(homeForm)} form, ${awayTeam.name} are in ${ratingMagnitude(awayForm)} form — ${formLeader} arrives with the better recent run.`);
  }
  
  const homeInjury = analyticsResult.homeAnalytics.injuryImpact || 100;
  const awayInjury = analyticsResult.awayAnalytics.injuryInjury || analyticsResult.awayAnalytics.injuryImpact || 100;
  if (homeInjury < 80) hooks.push(`🩼 ${homeTeam.name} squad: health score ${homeInjury.toFixed(0)}/100 — missing key players from their starting XI`);
  if (awayInjury < 80) hooks.push(`🩼 ${awayTeam.name} squad: health score ${awayInjury.toFixed(0)}/100 — missing key players from their starting XI`);

  // Understat xG story hooks — concrete chance quality differentials
  if (homeXGForm && awayXGForm) {
    const xgDiff = Math.abs(homeXGForm.avgXG - awayXGForm.avgXG);
    if (xgDiff > 0.15) hooks.push(`📐 xG created: ${homeXGForm.avgXG > awayXGForm.avgXG ? homeTeam.name : awayTeam.name} generating ${Math.max(homeXGForm.avgXG, awayXGForm.avgXG).toFixed(2)} xG/game vs ${Math.min(homeXGForm.avgXG, awayXGForm.avgXG).toFixed(2)} — ${xgDiff > 0.40 ? 'a dominant chance-creation gap' : 'a real attacking quality edge based on shot quality, not luck'}`);
    const xgaDiff = Math.abs(homeXGForm.avgXGA - awayXGForm.avgXGA);
    if (xgaDiff > 0.15) hooks.push(`🛡️ xG conceded: ${homeXGForm.avgXGA < awayXGForm.avgXGA ? homeTeam.name : awayTeam.name} conceding only ${Math.min(homeXGForm.avgXGA, awayXGForm.avgXGA).toFixed(2)} xGA/game vs ${Math.max(homeXGForm.avgXGA, awayXGForm.avgXGA).toFixed(2)} — ${xgaDiff > 0.35 ? 'a dominant defensive solidity gap' : 'one defence is genuinely better at limiting quality chances'}`);
    const homeNetXg = homeXGForm.avgXG - homeXGForm.avgXGA;
    const awayNetXg = awayXGForm.avgXG - awayXGForm.avgXGA;
    const netDiff = Math.abs(homeNetXg - awayNetXg);
    if (netDiff > 0.25) hooks.push(`⚽ Net xG (xG minus xGA): ${homeNetXg > awayNetXg ? homeTeam.name : awayTeam.name} net xG ${(Math.max(homeNetXg, awayNetXg) > 0 ? '+' : '')}${Math.max(homeNetXg, awayNetXg).toFixed(2)} vs ${(Math.min(homeNetXg, awayNetXg) > 0 ? '+' : '')}${Math.min(homeNetXg, awayNetXg).toFixed(2)} — overall game control advantage`);

    // Home/Away xG split fortress factor — home xG significantly > away xG
    if (homeXGForm.homeAvgXG !== undefined && homeXGForm.awayAvgXG !== undefined &&
        homeXGForm.homeMatches && homeXGForm.homeMatches >= 5 &&
        homeXGForm.awayMatches && homeXGForm.awayMatches >= 5) {
      const homeFortressDiff = homeXGForm.homeAvgXG - homeXGForm.awayAvgXG;
      if (homeFortressDiff >= 0.25) hooks.push(`🏟️ ${homeTeam.name} fortress factor: ${homeXGForm.homeAvgXG.toFixed(2)} home xG/game vs ${homeXGForm.awayAvgXG.toFixed(2)} on the road — they are significantly more dangerous at home`);
    }
    if (awayXGForm.homeAvgXG !== undefined && awayXGForm.awayAvgXG !== undefined &&
        awayXGForm.homeMatches && awayXGForm.homeMatches >= 5 &&
        awayXGForm.awayMatches && awayXGForm.awayMatches >= 5) {
      const awayFortressDiff = awayXGForm.homeAvgXG - awayXGForm.awayAvgXG;
      if (awayFortressDiff >= 0.25) hooks.push(`🚌 ${awayTeam.name} away drop-off: ${awayXGForm.homeAvgXG.toFixed(2)} home xG/game vs only ${awayXGForm.awayAvgXG.toFixed(2)} on the road — their attacking output drops significantly away from home`);
    }

    // PPDA pressing intensity contrast — high press vs low block
    if (homeXGForm.ppda !== undefined && awayXGForm.ppda !== undefined) {
      const homeIsHighPress = homeXGForm.ppda <= 10;
      const awayIsHighPress = awayXGForm.ppda <= 10;
      const homeIsLowBlock = homeXGForm.ppda >= 14;
      const awayIsLowBlock = awayXGForm.ppda >= 14;
      if ((homeIsHighPress && awayIsLowBlock) || (awayIsHighPress && homeIsLowBlock)) {
        const pressingTeam = homeIsHighPress ? homeTeam.name : awayTeam.name;
        const blockingTeam = homeIsLowBlock ? homeTeam.name : awayTeam.name;
        const pressPPDA = homeIsHighPress ? homeXGForm.ppda : awayXGForm.ppda;
        const blockPPDA = homeIsLowBlock ? homeXGForm.ppda : awayXGForm.ppda;
        hooks.push(`⚡ Tactical contrast: ${pressingTeam} PPDA ${pressPPDA.toFixed(1)} (high press) vs ${blockingTeam} PPDA ${blockPPDA.toFixed(1)} (low block) — a classic pressing vs compact defence clash; ${pressingTeam} will look to win the ball high and create chaos`);
      } else if (homeIsHighPress || awayIsHighPress) {
        const pressingTeam = homeIsHighPress ? homeTeam.name : awayTeam.name;
        const pressPPDA = homeIsHighPress ? homeXGForm.ppda : awayXGForm.ppda;
        hooks.push(`⚡ ${pressingTeam} pressing intensity: PPDA ${pressPPDA.toFixed(1)} — a high-press side that wins the ball in dangerous areas and disrupts build-up play`);
      }
    }
  } else if (homeXGForm || awayXGForm) {
    const xgf = homeXGForm || awayXGForm!;
    const teamName = homeXGForm ? homeTeam.name : awayTeam.name;
    if (xgf.avgXG > 1.8) hooks.push(`📐 ${teamName} creating ${xgf.avgXG.toFixed(2)} xG/game (last ${xgf.matches.length} games) — elite chance generation`);
    if (xgf.avgXGA < 0.9) hooks.push(`🛡️ ${teamName} conceding only ${xgf.avgXGA.toFixed(2)} xGA/game — elite defensive structure`);
    if (xgf.ppda !== undefined && xgf.ppda <= 10) hooks.push(`⚡ ${teamName} pressing intensity: PPDA ${xgf.ppda.toFixed(1)} — one of the league's highest-pressing sides`);
  }

  // MLS ESPN xG proxy hooks
  if (soccerHomeStats && soccerAwayStats) {
    const xgDiff = Math.abs(soccerHomeStats.xGProxy - soccerAwayStats.xGProxy);
    if (xgDiff > 0.12) hooks.push(`📐 xG proxy: ${soccerHomeStats.xGProxy > soccerAwayStats.xGProxy ? homeTeam.name : awayTeam.name} generating ${Math.max(soccerHomeStats.xGProxy, soccerAwayStats.xGProxy).toFixed(2)} xG/game vs ${Math.min(soccerHomeStats.xGProxy, soccerAwayStats.xGProxy).toFixed(2)} — a meaningful chance-creation edge`);
    const possEdge = Math.abs(soccerHomeStats.possessionPct - soccerAwayStats.possessionPct);
    if (possEdge > 6) hooks.push(`⚽ Possession dominance: ${soccerHomeStats.possessionPct > soccerAwayStats.possessionPct ? homeTeam.name : awayTeam.name} controls ${Math.max(soccerHomeStats.possessionPct, soccerAwayStats.possessionPct).toFixed(0)}% vs ${Math.min(soccerHomeStats.possessionPct, soccerAwayStats.possessionPct).toFixed(0)}% — one team dictates tempo`);
  }

  return hooks.length > 0 ? hooks.join('\n') : '• Limited data available — build your analysis from what IS provided above';
})()}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

${analyticsResult.marketComparison?.disagrees ? `\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚽ VALUE OPPORTUNITY ALERT! ⚽
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
The Machine's analytics DISAGREE with the betting market!

${analyticsResult.marketComparison.reason}

This is a VALUE opportunity where analytics identify an edge the market missed.
Your analysis should HIGHLIGHT why analytics see value that bookmakers don't.
This disagreement INCREASES confidence - explain the analytical edge clearly.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` : ''}
⚠️ MANDATORY INSTRUCTION - THIS IS YOUR FINAL PICK:
The analytics decision above is FINAL. This is what you're predicting.
The analytics engine ran FIRST and calculated this pick independently.
Your job: EXPLAIN the analytical reasoning behind this pick using the STORY HOOKS above.
DO NOT second-guess or override the analytics recommendation.
DO NOT use basketball terms (eFG%, turnovers, free throws, etc.).
USE football-specific language: possession, shots on target, clean sheets, set pieces, etc.
${hasOdds ? 'Betting odds are provided below for market comparison ONLY.' : 'No betting odds available - pure analytics-driven prediction.'}
=================================================================
`;
}

function buildNFLAnalyticsGuidance(analyticsResult: any, homeTeam: Team, awayTeam: Team, match: Match, hasOdds: boolean, homeRanking: TeamRanking | undefined, awayRanking: TeamRanking | undefined, homeAdvanced?: NFLAdvancedStats | null, awayAdvanced?: NFLAdvancedStats | null): string {
  const rankingsSection = (homeRanking || awayRanking) ? `

📊 TEAM POWER RANKINGS (Memory-Validated Performance):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${homeRanking ? `${homeTeam.name}: Rank #${homeRanking.rank} | Net Strength: ${homeRanking.netStrength > 0 ? '+' : ''}${homeRanking.netStrength} | Edge: ${homeRanking.edgeScore}% | Signal: ${homeRanking.signal} (${homeRanking.totalValidations} validations)` : `${homeTeam.name}: Not yet ranked (insufficient validation data)`}
${awayRanking ? `${awayTeam.name}: Rank #${awayRanking.rank} | Net Strength: ${awayRanking.netStrength > 0 ? '+' : ''}${awayRanking.netStrength} | Edge: ${awayRanking.edgeScore}% | Signal: ${awayRanking.signal} (${awayRanking.totalValidations} validations)` : `${awayTeam.name}: Not yet ranked (insufficient validation data)`}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
` : '';

  return `
=================================================================
🏈 THE MACHINE'S ANALYTICS-FIRST NFL PREDICTION:
=================================================================
The Machine uses INDEPENDENT multi-factor statistical analysis to make predictions.
Betting odds are NOT a decision factor - they're reference data for VALUE detection.

PREDICTION METHODOLOGY - Analytics weights (100% total):
• 40% Elo Rating System (team strength, momentum, historical performance)
• 25% Offensive/Defensive Efficiency (points scored/allowed, yards per play)
• 20% Injury Impact (key players, depth chart disruptions)
• 5% Head-to-Head History (divisional matchups, recent results)
• 5% Rest Advantage (short weeks, bye weeks, travel)
• 5% Home Field Advantage
• 0% Betting Odds (reference only - NOT a prediction factor)
${rankingsSection}
⚡ THE MACHINE'S FINAL DECISION: ${analyticsResult.recommendation}

INDEPENDENT WIN PROBABILITIES (analytics-calculated):
- ${homeTeam.name}: ${analyticsResult.homeWinProbability}%
- ${awayTeam.name}: ${analyticsResult.awayWinProbability}%
- Tie: ${analyticsResult.drawProbability}%

CONFIDENCE LEVEL: ${analyticsResult.confidence.toUpperCase()}

KEY ANALYTICAL FACTORS (what drove this pick):
${analyticsResult.keyFactors.map((f: string) => `✓ ${f}`).join('\n')}

TEAM ANALYTICS BREAKDOWN:
${homeTeam.name} (HOME):
- Elo Rating: ${analyticsResult.homeAnalytics.eloRating || 1500} (league avg: 1500, elite: 1600+)
- Offensive Rating: ${analyticsResult.homeAnalytics.offensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.homeAnalytics.offensiveRating)} — scoring efficiency)
- Defensive Rating: ${analyticsResult.homeAnalytics.defensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.homeAnalytics.defensiveRating)} — points allowed)
- Recent Form Score: ${analyticsResult.homeAnalytics.recentFormScore.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.homeAnalytics.recentFormScore)})
- Injury Impact: ${analyticsResult.homeAnalytics.injuryImpact.toFixed(1)}/100 (100=fully healthy)
${(() => { const nflVenue = getNFLHomeAdvantageByTeam(homeTeam.name, match.venue); return `- Home Advantage: +${nflVenue.pts} points [${nflVenue.venueType === 'dome' ? 'dome — controlled environment, lower weather factor' : nflVenue.venueType === 'cold-outdoor' ? 'cold-weather outdoor — historically higher home advantage' : 'outdoor stadium'}]\n- Venue: ${nflVenue.stadium}`; })()}

${awayTeam.name} (AWAY):
- Elo Rating: ${analyticsResult.awayAnalytics.eloRating || 1500} (league avg: 1500, elite: 1600+)
- Offensive Rating: ${analyticsResult.awayAnalytics.offensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.awayAnalytics.offensiveRating)} — scoring efficiency)
- Defensive Rating: ${analyticsResult.awayAnalytics.defensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.awayAnalytics.defensiveRating)} — points allowed)
- Recent Form Score: ${analyticsResult.awayAnalytics.recentFormScore.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.awayAnalytics.recentFormScore)})
- Injury Impact: ${analyticsResult.awayAnalytics.injuryImpact.toFixed(1)}/100 (100=fully healthy)

NFL-SPECIFIC ANALYSIS:
  • Elo Differential: ${(analyticsResult.homeAnalytics.eloRating || 1500) - (analyticsResult.awayAnalytics.eloRating || 1500) > 0 ? homeTeam.name : awayTeam.name} has +${Math.abs((analyticsResult.homeAnalytics.eloRating || 1500) - (analyticsResult.awayAnalytics.eloRating || 1500)).toFixed(0)} Elo advantage
  • Offensive Efficiency: Points per drive, red zone scoring, third-down conversion
  • Defensive Strength: Points allowed, sacks, turnovers forced
  • Special Teams: Field goal accuracy, punt/kick return averages
  • Turnover Margin: Ball security vs takeaways
  • Time of Possession: Ball control and tempo
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
NFL QUARTERBACK & KEY SKILL-POSITION CONTEXT (you MUST address):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  • QB COMPLETION RATE: Elite QBs complete >67% of passes; below 60% signals inaccuracy or heavy pressure. If a starter is injured (listed in the injury data above), the backup-vs-starter quality gap is often 15-25 points of PPG difference — this is THE most important single-player factor in NFL.
  • SKILL POSITION INJURIES: WR1/WR2 injuries reduce the passing attack by 15-30% efficiency. RB1 injuries matter more in run-heavy schemes. TE injuries hurt red zone efficiency most.
  • OFFENSIVE LINE HEALTH: Multiple OL injuries dramatically inflate sack rate — check the sack differential in the ESPN stats above. A team with 3+ OL starters out typically sees 40-60% more sacks allowed.
  • DEFENSIVE SECONDARY: CB1 injuries allow opposing WR1 matchup advantages — a top WR vs. a backup CB can be worth 50+ yards/game extra receiving.
  • SHORT WEEK IMPACT: Thursday Night Games (TNF) — teams on 3 days rest after a Sunday game show a ~4% win-rate drop. Factor this if the prior game was particularly physical.
  • NOTE: Use the ESPN advanced stats (PPG, 3rd-down %, turnover diff, yards/play above) to quantify these impact points numerically wherever possible.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📌 STORY HOOKS (USE THESE — do not invent alternatives):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
These are the pre-computed facts you MUST reference in your Edge and Key Metrics.
${(() => {
  const hooks: string[] = [];
  const homeElo = analyticsResult.homeAnalytics.eloRating || 1500;
  const awayElo = analyticsResult.awayAnalytics.eloRating || 1500;
  const eloDiff = Math.abs(homeElo - awayElo);
  const eloLeader = homeElo > awayElo ? homeTeam.name : awayTeam.name;
  const eloTrailer = homeElo > awayElo ? awayTeam.name : homeTeam.name;
  if (eloDiff > 30) hooks.push(`🏈 Elo gap: ${eloLeader} rated ${eloDiff.toFixed(0)} points higher than ${eloTrailer} — ${eloDiff > 150 ? 'a dominant talent gap' : eloDiff > 80 ? 'a clear quality edge' : 'a meaningful but closeable gap'}`);
  const homeOff = analyticsResult.homeAnalytics.offensiveRating || 50;
  const awayOff = analyticsResult.awayAnalytics.offensiveRating || 50;
  const offDiff = Math.abs(homeOff - awayOff);
  if (offDiff > 10) hooks.push(`🎯 Scoring edge: ${homeOff > awayOff ? homeTeam.name : awayTeam.name} offensive rating ${Math.max(homeOff, awayOff).toFixed(0)}/100 vs ${Math.min(homeOff, awayOff).toFixed(0)}/100 — one side moves the ball consistently better`);
  const homeForm = analyticsResult.homeAnalytics.recentFormScore || 0;
  const awayForm = analyticsResult.awayAnalytics.recentFormScore || 0;
  const formDiff = Math.abs(homeForm - awayForm);
  if (formDiff > 20) hooks.push(`📈 Form gap: ${homeForm > awayForm ? homeTeam.name : awayTeam.name} in ${Math.max(homeForm, awayForm) > 70 ? 'strong' : 'decent'} form (${Math.max(homeForm, awayForm).toFixed(0)}/100) vs ${homeForm > awayForm ? awayTeam.name : homeTeam.name} ${Math.min(homeForm, awayForm) < 30 ? 'struggling' : 'inconsistent'} (${Math.min(homeForm, awayForm).toFixed(0)}/100)`);
  const homeInjury = analyticsResult.homeAnalytics.injuryImpact || 100;
  const awayInjury = analyticsResult.awayAnalytics.injuryImpact || 100;
  if (homeInjury < 80) hooks.push(`🩼 ${homeTeam.name} roster health: ${homeInjury.toFixed(0)}/100 — key players missing from their lineup`);
  if (awayInjury < 80) hooks.push(`🩼 ${awayTeam.name} roster health: ${awayInjury.toFixed(0)}/100 — key players missing from their lineup`);

  // ESPN live season advanced stats hooks for NFL: PPG, yards/play, 3rd down, turnover diff
  if (homeAdvanced && awayAdvanced) {
    const ppgDiff = Math.abs(homeAdvanced.ppg - awayAdvanced.ppg);
    if (ppgDiff > 3) hooks.push(`📊 Season scoring: ${homeAdvanced.ppg > awayAdvanced.ppg ? homeTeam.name : awayTeam.name} averaging ${Math.max(homeAdvanced.ppg, awayAdvanced.ppg).toFixed(1)} PPG vs ${Math.min(homeAdvanced.ppg, awayAdvanced.ppg).toFixed(1)} — ${ppgDiff > 7 ? 'a dominant touchdown production gap' : 'a consistent offensive output edge'}`);
    // Yards per play is the correct efficiency metric (not yards per game)
    if (homeAdvanced.yardsPerPlay > 0 && awayAdvanced.yardsPerPlay > 0) {
      const yppDiff = Math.abs(homeAdvanced.yardsPerPlay - awayAdvanced.yardsPerPlay);
      if (yppDiff > 0.3) hooks.push(`📏 Yards per play: ${homeAdvanced.yardsPerPlay > awayAdvanced.yardsPerPlay ? homeTeam.name : awayTeam.name} generates ${Math.max(homeAdvanced.yardsPerPlay, awayAdvanced.yardsPerPlay).toFixed(2)} yds/play vs ${Math.min(homeAdvanced.yardsPerPlay, awayAdvanced.yardsPerPlay).toFixed(2)} — ${yppDiff > 0.7 ? 'a dominant offensive efficiency gap on every snap' : 'a meaningful play-by-play offensive quality edge'}`);
    }
    const thirdDiff = Math.abs(homeAdvanced.thirdDownConvPct - awayAdvanced.thirdDownConvPct);
    if (thirdDiff > 4) hooks.push(`🏈 3rd-down rate: ${homeAdvanced.thirdDownConvPct > awayAdvanced.thirdDownConvPct ? homeTeam.name : awayTeam.name} converts ${Math.max(homeAdvanced.thirdDownConvPct, awayAdvanced.thirdDownConvPct).toFixed(1)}% vs ${Math.min(homeAdvanced.thirdDownConvPct, awayAdvanced.thirdDownConvPct).toFixed(1)}% — ${thirdDiff > 10 ? 'one offense extends drives far more efficiently' : 'a meaningful sustained-drive advantage'}`);
    const toDiff = homeAdvanced.turnoverDifferential - awayAdvanced.turnoverDifferential;
    if (Math.abs(toDiff) >= 4) {
      const betterTeam = toDiff > 0 ? homeTeam.name : awayTeam.name;
      const betterVal = toDiff > 0 ? homeAdvanced.turnoverDifferential : awayAdvanced.turnoverDifferential;
      const worseVal = toDiff > 0 ? awayAdvanced.turnoverDifferential : homeAdvanced.turnoverDifferential;
      hooks.push(`🔄 Turnover margin: ${betterTeam} at ${betterVal > 0 ? '+' : ''}${betterVal} vs ${worseVal > 0 ? '+' : ''}${worseVal} — ${Math.abs(toDiff) >= 8 ? 'a massive ball security and takeaway contrast' : 'a real edge in the turnover battle'}`);
    }
    if (homeAdvanced.rushingYardsPerGame > 0 && awayAdvanced.rushingYardsPerGame > 0) {
      const rushDiff = Math.abs(homeAdvanced.rushingYardsPerGame - awayAdvanced.rushingYardsPerGame);
      if (rushDiff > 35) hooks.push(`🏃 Ground game: ${homeAdvanced.rushingYardsPerGame > awayAdvanced.rushingYardsPerGame ? homeTeam.name : awayTeam.name} runs for ${Math.max(homeAdvanced.rushingYardsPerGame, awayAdvanced.rushingYardsPerGame).toFixed(0)} yds/game vs ${Math.min(homeAdvanced.rushingYardsPerGame, awayAdvanced.rushingYardsPerGame).toFixed(0)} — ${rushDiff > 70 ? 'a dominant ground game that controls clock and field position' : 'a clear rushing productivity advantage'}`);
    }
    // Red zone conversion — direct scoring efficiency in enemy territory
    if (homeAdvanced.redzoneScoringPct > 0 && awayAdvanced.redzoneScoringPct > 0) {
      const rzDiff = Math.abs(homeAdvanced.redzoneScoringPct - awayAdvanced.redzoneScoringPct);
      if (rzDiff >= 8) hooks.push(`🎯 Red zone efficiency: ${homeAdvanced.redzoneScoringPct > awayAdvanced.redzoneScoringPct ? homeTeam.name : awayTeam.name} scores ${Math.max(homeAdvanced.redzoneScoringPct, awayAdvanced.redzoneScoringPct).toFixed(1)}% of red zone trips vs ${Math.min(homeAdvanced.redzoneScoringPct, awayAdvanced.redzoneScoringPct).toFixed(1)}% — ${rzDiff >= 15 ? 'a massive finishing gap that directly drives the scoring difference' : 'one offense consistently turns field position into points'}`);
    }
    // Sack differential — pass rush vs pass protection contrast
    const sackDiff = homeAdvanced.sacks - awayAdvanced.sacks;
    if (Math.abs(sackDiff) >= 6) {
      const betterRush = sackDiff > 0 ? homeTeam.name : awayTeam.name;
      const betterSacks = sackDiff > 0 ? homeAdvanced.sacks : awayAdvanced.sacks;
      const worseSacks = sackDiff > 0 ? awayAdvanced.sacks : homeAdvanced.sacks;
      hooks.push(`💥 Pass rush: ${betterRush} with ${betterSacks.toFixed(0)} sacks vs ${worseSacks.toFixed(0)} — ${Math.abs(sackDiff) >= 12 ? 'a dominant defensive front that disrupts every passing game' : 'a clear edge in pressuring the quarterback and disrupting rhythm'}`);
    }
    // Yards per pass attempt — passing efficiency (better predictor than total yards)
    if (homeAdvanced.yardsPerPassAttempt > 0 && awayAdvanced.yardsPerPassAttempt > 0) {
      const ypaDiff = Math.abs(homeAdvanced.yardsPerPassAttempt - awayAdvanced.yardsPerPassAttempt);
      if (ypaDiff >= 0.4) hooks.push(`✈️ Passing efficiency: ${homeAdvanced.yardsPerPassAttempt > awayAdvanced.yardsPerPassAttempt ? homeTeam.name : awayTeam.name} averages ${Math.max(homeAdvanced.yardsPerPassAttempt, awayAdvanced.yardsPerPassAttempt).toFixed(1)} yds/attempt vs ${Math.min(homeAdvanced.yardsPerPassAttempt, awayAdvanced.yardsPerPassAttempt).toFixed(1)} — ${ypaDiff >= 1.0 ? 'a dominant passing efficiency gap on every attempt' : 'a meaningful aerial productivity edge that compounds over drives'}`);
    }
  } else if (homeAdvanced || awayAdvanced) {
    const adv = homeAdvanced || awayAdvanced!;
    const teamName = homeAdvanced ? homeTeam.name : awayTeam.name;
    if (adv.ppg > 25) hooks.push(`📊 ${teamName}: ${adv.ppg.toFixed(1)} PPG this season — one of the more productive offenses in the league`);
    if (adv.yardsPerPlay > 6.0) hooks.push(`📏 ${teamName}: ${adv.yardsPerPlay.toFixed(2)} yards per play — elite offensive efficiency this season`);
    if (adv.thirdDownConvPct > 42) hooks.push(`🏈 ${teamName}: ${adv.thirdDownConvPct.toFixed(1)}% 3rd down conversion — elite drive extension`);
    if (adv.redzoneScoringPct > 65) hooks.push(`🎯 ${teamName}: ${adv.redzoneScoringPct.toFixed(1)}% red zone scoring — elite touchdown finishing`);
    if (adv.yardsPerPassAttempt > 7.5) hooks.push(`✈️ ${teamName}: ${adv.yardsPerPassAttempt.toFixed(1)} yds/pass attempt — elite aerial efficiency`);
  }

  return hooks.length > 0 ? hooks.join('\n') : '• Limited data available — build your analysis from what IS provided above';
})()}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

${analyticsResult.marketComparison?.disagrees ? `\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🏈 VALUE OPPORTUNITY ALERT! 🏈
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
The Machine's analytics DISAGREE with the betting market!

${analyticsResult.marketComparison.reason}

This is a VALUE opportunity where analytics identify an edge the market missed.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` : ''}
⚠️ MANDATORY INSTRUCTION - THIS IS YOUR FINAL PICK:
The analytics decision above is FINAL. This is what you're predicting.
Your job: EXPLAIN the analytical reasoning behind this pick using the STORY HOOKS and AMERICAN FOOTBALL terminology.
DO NOT use basketball or soccer terms.
USE NFL-specific language: touchdowns, field goals, turnovers, red zone efficiency, etc.
${hasOdds ? 'Betting odds are provided below for market comparison ONLY.' : 'No betting odds available - pure analytics-driven prediction.'}
=================================================================
`;
}

function buildMLBAnalyticsGuidance(analyticsResult: any, homeTeam: Team, awayTeam: Team, match: Match, hasOdds: boolean, homeRanking: TeamRanking | undefined, awayRanking: TeamRanking | undefined, homeAdvanced?: BaseballSavantStats | null, awayAdvanced?: BaseballSavantStats | null, pitchers?: MLBGamePitchers | null): string {
  const fmtPitcherStats = (name: string, s: {era: number|null, whip: number|null, wins: number|null, losses: number|null, strikeouts: number|null, inningsPitched: number|null} | null) => {
    if (!s) return `  ${name}: Season stats unavailable`;
    const record = (s.wins !== null && s.losses !== null) ? `${s.wins}-${s.losses}` : '?-?';
    const era = s.era !== null ? s.era.toFixed(2) : 'N/A';
    const whip = s.whip !== null ? s.whip.toFixed(2) : 'N/A';
    const k = s.strikeouts !== null ? s.strikeouts : 'N/A';
    const ip = s.inningsPitched !== null ? s.inningsPitched.toFixed(1) : 'N/A';
    return `  ${name}: ${record} W-L | ERA ${era} | WHIP ${whip} | K: ${k} | IP: ${ip}`;
  };

  const pitcherSection = pitchers && (pitchers.home.pitcher || pitchers.away.pitcher) ? `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚾ PROBABLE STARTING PITCHERS (ESPN):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${homeTeam.name} (HOME) — ${pitchers.home.pitcher ? pitchers.home.pitcher.fullName : 'TBD / Not announced'}
${pitchers.home.pitcher ? fmtPitcherStats(pitchers.home.pitcher.fullName, pitchers.home.stats) : '  Stats: unavailable'}

${awayTeam.name} (AWAY) — ${pitchers.away.pitcher ? pitchers.away.pitcher.fullName : 'TBD / Not announced'}
${pitchers.away.pitcher ? fmtPitcherStats(pitchers.away.pitcher.fullName, pitchers.away.stats) : '  Stats: unavailable'}
${(() => {
  if (!pitchers.home.stats || !pitchers.away.stats) return '';
  const homeEra = pitchers.home.stats.era;
  const awayEra = pitchers.away.stats.era;
  if (homeEra === null || awayEra === null) return '';
  const diff = Math.abs(homeEra - awayEra);
  if (diff < 0.30) return '';
  const betterPitcher = homeEra < awayEra ? (pitchers.home.pitcher?.fullName ?? homeTeam.name) : (pitchers.away.pitcher?.fullName ?? awayTeam.name);
  const betterTeam = homeEra < awayEra ? homeTeam.name : awayTeam.name;
  const betterEra = Math.min(homeEra, awayEra).toFixed(2);
  const worseEra = Math.max(homeEra, awayEra).toFixed(2);
  return `\nPITCHER EDGE: ${betterPitcher} (ERA ${betterEra}) holds a meaningful pitching advantage over the opposing starter (ERA ${worseEra}) — a ${diff > 1.0 ? 'significant' : 'real'} gap in expected run prevention for ${betterTeam}.`;
})()}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━` : '';

  const rankingsSection = (homeRanking || awayRanking) ? `

📊 TEAM POWER RANKINGS (Memory-Validated Performance):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${homeRanking ? `${homeTeam.name}: Rank #${homeRanking.rank} | Net Strength: ${homeRanking.netStrength > 0 ? '+' : ''}${homeRanking.netStrength} | Edge: ${homeRanking.edgeScore}% | Signal: ${homeRanking.signal} (${homeRanking.totalValidations} validations)` : `${homeTeam.name}: Not yet ranked (insufficient validation data)`}
${awayRanking ? `${awayTeam.name}: Rank #${awayRanking.rank} | Net Strength: ${awayRanking.netStrength > 0 ? '+' : ''}${awayRanking.netStrength} | Edge: ${awayRanking.edgeScore}% | Signal: ${awayRanking.signal} (${awayRanking.totalValidations} validations)` : `${awayTeam.name}: Not yet ranked (insufficient validation data)`}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
` : '';

  return `
=================================================================
⚾ THE MACHINE'S ANALYTICS-FIRST MLB PREDICTION:
=================================================================
The Machine uses INDEPENDENT multi-factor statistical analysis to make predictions.
Betting odds are NOT a decision factor - they're reference data for VALUE detection.

PREDICTION METHODOLOGY - Analytics weights (100% total):
• 40% Elo Rating System (team strength, historical performance)
• 25% Run Differential (runs scored vs runs allowed)
• 20% Pitching Matchup (starting pitcher quality, bullpen depth)
• 5% Head-to-Head History (recent series results)
• 5% Rest/Travel (day games after night games, road trip length)
• 5% Home Field Advantage
• 0% Betting Odds (reference only - NOT a prediction factor)
${pitcherSection}${rankingsSection}
⚡ THE MACHINE'S FINAL DECISION: ${analyticsResult.recommendation}

INDEPENDENT WIN PROBABILITIES (analytics-calculated):
- ${homeTeam.name}: ${analyticsResult.homeWinProbability}%
- ${awayTeam.name}: ${analyticsResult.awayWinProbability}%

CONFIDENCE LEVEL: ${analyticsResult.confidence.toUpperCase()}

KEY ANALYTICAL FACTORS (what drove this pick):
${analyticsResult.keyFactors.map((f: string) => `✓ ${f}`).join('\n')}

TEAM ANALYTICS BREAKDOWN:
${homeTeam.name} (HOME):
- Elo Rating: ${analyticsResult.homeAnalytics.eloRating || 1500} (league avg: 1500, elite: 1550+)
- Offensive Rating: ${analyticsResult.homeAnalytics.offensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.homeAnalytics.offensiveRating)} — run production)
- Pitching Rating: ${analyticsResult.homeAnalytics.defensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.homeAnalytics.defensiveRating)} — run prevention)
- Recent Form Score: ${analyticsResult.homeAnalytics.recentFormScore.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.homeAnalytics.recentFormScore)})
- Injury Impact: ${analyticsResult.homeAnalytics.injuryImpact.toFixed(1)}/100 (100=fully healthy)
- Home Advantage: +${analyticsResult.homeAnalytics.homeAdvantage} runs

${awayTeam.name} (AWAY):
- Elo Rating: ${analyticsResult.awayAnalytics.eloRating || 1500} (league avg: 1500, elite: 1550+)
- Offensive Rating: ${analyticsResult.awayAnalytics.offensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.awayAnalytics.offensiveRating)} — run production)
- Pitching Rating: ${analyticsResult.awayAnalytics.defensiveRating.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.awayAnalytics.defensiveRating)} — run prevention)
- Recent Form Score: ${analyticsResult.awayAnalytics.recentFormScore.toFixed(1)}/100 (${ratingMagnitude(analyticsResult.awayAnalytics.recentFormScore)})
- Injury Impact: ${analyticsResult.awayAnalytics.injuryImpact.toFixed(1)}/100 (100=fully healthy)

BASEBALL-SPECIFIC ANALYSIS:
  • Elo Differential: ${(analyticsResult.homeAnalytics.eloRating || 1500) - (analyticsResult.awayAnalytics.eloRating || 1500) > 0 ? homeTeam.name : awayTeam.name} has +${Math.abs((analyticsResult.homeAnalytics.eloRating || 1500) - (analyticsResult.awayAnalytics.eloRating || 1500)).toFixed(0)} Elo advantage
  • Batting: Team OPS, runs per game, clutch hitting
  • Pitching: ERA, WHIP, strikeout rate, bullpen quality
  • Defense: Fielding percentage, errors, defensive runs saved
  • Run Differential: Season run margin trends
  • Recent Form: Hot/cold streaks, series momentum
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
MLB BATTING ORDER DEPTH & BULLPEN CONTEXT (you MUST address):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  • BATTING ORDER DEPTH vs HANDEDNESS: Righties vs. lefties — if the starting pitcher is RHP, a lineup stacked with LHBs (left-handed batters) has a platoon advantage. Teams with mostly right-handed lineups against a RHP starter face an unfavorable platoon split (typically 20-30 OPS points of batting disadvantage).
  • BATTING ORDER TOP-3 IMPORTANCE: Spots 1-3 generate the most plate appearances and drive the most runs. If any of the top-3 hitters (by batting average or OPS) are injured or on paternity/IL, this disproportionately reduces run production.
  • BULLPEN DEPTH & AVAILABILITY: Closers and key setup men pitching on consecutive days lose 5-8% effectiveness. After a team plays extra innings or uses their bullpen heavily (3+ relievers), the next-day bullpen is severely compromised.
  • STARTING PITCHER CONTEXT: SP with 5+ days rest (fully fresh) shows +0.3 ERA improvement vs. 4-day rest. Ace SPs going on 5+ days rest vs. a 5th starter is often the single most decisive pitching context factor.
  • PLATOON & BULLPEN HOOKS (from injury data above): If an elite reliever or closer is listed as injured/questionable, the team's late-inning hold probability drops significantly — especially in 1-run game scenarios.
  • NOTE: Use the Baseball Savant Statcast data (xERA, K-BB%, batter xwOBA, barrel rate above) to anchor your pitching and batting quality comparisons with hard numbers.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📌 STORY HOOKS (USE THESE — do not invent alternatives):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
These are the pre-computed facts you MUST reference in your Edge and Key Metrics.
${(() => {
  const hooks: string[] = [];
  const homeElo = analyticsResult.homeAnalytics.eloRating || 1500;
  const awayElo = analyticsResult.awayAnalytics.eloRating || 1500;
  const eloDiff = Math.abs(homeElo - awayElo);
  const eloLeader = homeElo > awayElo ? homeTeam.name : awayTeam.name;
  const eloTrailer = homeElo > awayElo ? awayTeam.name : homeTeam.name;
  if (eloDiff > 30) hooks.push(`⚾ Elo gap: ${eloLeader} rated ${eloDiff.toFixed(0)} points higher than ${eloTrailer} — ${eloDiff > 100 ? 'a significant roster quality gap' : eloDiff > 50 ? 'a clear edge in overall talent' : 'a meaningful but closeable gap'}`);
  const homeOff = analyticsResult.homeAnalytics.offensiveRating || 50;
  const awayOff = analyticsResult.awayAnalytics.offensiveRating || 50;
  const offDiff = Math.abs(homeOff - awayOff);
  if (offDiff > 10) hooks.push(`🎯 Run production: ${homeOff > awayOff ? homeTeam.name : awayTeam.name} offensive rating ${Math.max(homeOff, awayOff).toFixed(0)}/100 vs ${Math.min(homeOff, awayOff).toFixed(0)}/100 — one lineup is generating considerably more run-scoring opportunities`);
  const homePitch = analyticsResult.homeAnalytics.defensiveRating || 50;
  const awayPitch = analyticsResult.awayAnalytics.defensiveRating || 50;
  const pitchDiff = Math.abs(homePitch - awayPitch);
  if (pitchDiff > 10) hooks.push(`⚾ Pitching edge: ${homePitch > awayPitch ? homeTeam.name : awayTeam.name} pitching rating ${Math.max(homePitch, awayPitch).toFixed(0)}/100 — their rotation and bullpen suppress runs more effectively`);
  const homeForm = analyticsResult.homeAnalytics.recentFormScore || 0;
  const awayForm = analyticsResult.awayAnalytics.recentFormScore || 0;
  const formDiff = Math.abs(homeForm - awayForm);
  if (formDiff > 20) hooks.push(`📈 Form gap: ${homeForm > awayForm ? homeTeam.name : awayTeam.name} in ${Math.max(homeForm, awayForm) > 70 ? 'hot' : 'decent'} form (${Math.max(homeForm, awayForm).toFixed(0)}/100) vs ${homeForm > awayForm ? awayTeam.name : homeTeam.name} ${Math.min(homeForm, awayForm) < 30 ? 'slumping' : 'inconsistent'} (${Math.min(homeForm, awayForm).toFixed(0)}/100)`);
  const homeInjury = analyticsResult.homeAnalytics.injuryImpact || 100;
  const awayInjury = analyticsResult.awayAnalytics.injuryImpact || 100;
  if (homeInjury < 80) hooks.push(`🩼 ${homeTeam.name} roster: health ${homeInjury.toFixed(0)}/100 — missing pieces from their rotation or lineup`);
  if (awayInjury < 80) hooks.push(`🩼 ${awayTeam.name} roster: health ${awayInjury.toFixed(0)}/100 — missing pieces from their rotation or lineup`);

  // Baseball Savant Statcast hooks (pitcher xERA, K-BB%, batter xwOBA, barrel rate)
  if (homeAdvanced && awayAdvanced) {
    if (homeAdvanced.pitcherXEra > 0 && awayAdvanced.pitcherXEra > 0) {
      const eraDiff = Math.abs(homeAdvanced.pitcherXEra - awayAdvanced.pitcherXEra);
      if (eraDiff > 0.30) hooks.push(`🎯 Pitcher xERA: ${homeAdvanced.pitcherXEra < awayAdvanced.pitcherXEra ? homeTeam.name : awayTeam.name} staff xERA ${Math.min(homeAdvanced.pitcherXEra, awayAdvanced.pitcherXEra).toFixed(2)} vs ${Math.max(homeAdvanced.pitcherXEra, awayAdvanced.pitcherXEra).toFixed(2)} — ${eraDiff > 0.80 ? 'a dominant expected run prevention gap (Statcast-based)' : 'one rotation is genuinely suppressing expected runs more effectively'}`);
    }
    // K-BB%: Best luck-neutral pitcher quality metric (strikeout rate minus walk rate)
    if (homeAdvanced.kMinusBBPct !== 0 && awayAdvanced.kMinusBBPct !== 0) {
      const kbbDiff = Math.abs(homeAdvanced.kMinusBBPct - awayAdvanced.kMinusBBPct);
      if (kbbDiff >= 4) hooks.push(`⚾ K-BB% (pitching quality): ${homeAdvanced.kMinusBBPct > awayAdvanced.kMinusBBPct ? homeTeam.name : awayTeam.name} staff K-BB% ${Math.max(homeAdvanced.kMinusBBPct, awayAdvanced.kMinusBBPct).toFixed(1)}% vs ${Math.min(homeAdvanced.kMinusBBPct, awayAdvanced.kMinusBBPct).toFixed(1)}% — ${kbbDiff >= 8 ? 'a dominant strikeout-to-walk edge that removes fielding luck entirely' : 'one pitching staff is generating far more outs while conceding fewer free passes — the purest pitching quality signal'}`);
    }
    if (homeAdvanced.batterXwOba > 0 && awayAdvanced.batterXwOba > 0) {
      const xwobaDiff = Math.abs(homeAdvanced.batterXwOba - awayAdvanced.batterXwOba);
      if (xwobaDiff > 0.015) hooks.push(`🎯 Batter xwOBA: ${homeAdvanced.batterXwOba > awayAdvanced.batterXwOba ? homeTeam.name : awayTeam.name} lineup xwOBA .${String(Math.round(Math.max(homeAdvanced.batterXwOba, awayAdvanced.batterXwOba) * 1000)).padStart(3, '0')} vs .${String(Math.round(Math.min(homeAdvanced.batterXwOba, awayAdvanced.batterXwOba) * 1000)).padStart(3, '0')} — ${xwobaDiff > 0.030 ? 'a statistically significant expected hitting quality gap' : 'one lineup is producing higher-quality contact this season'}`);
    }
    if (homeAdvanced.barrelPct > 0 && awayAdvanced.barrelPct > 0) {
      const barrelDiff = Math.abs(homeAdvanced.barrelPct - awayAdvanced.barrelPct);
      if (barrelDiff > 1.5) hooks.push(`💥 Barrel rate: ${homeAdvanced.barrelPct > awayAdvanced.barrelPct ? homeTeam.name : awayTeam.name} barrels ${Math.max(homeAdvanced.barrelPct, awayAdvanced.barrelPct).toFixed(1)}% vs ${Math.min(homeAdvanced.barrelPct, awayAdvanced.barrelPct).toFixed(1)}% — ${barrelDiff > 3.0 ? 'a dominant hard-contact edge that drives scoring' : 'a real power and run-scoring production edge'}`);
    }
  } else if (homeAdvanced || awayAdvanced) {
    const adv = homeAdvanced || awayAdvanced!;
    const teamName = homeAdvanced ? homeTeam.name : awayTeam.name;
    if (adv.pitcherXEra > 0 && adv.pitcherXEra < 3.50) hooks.push(`🎯 ${teamName} staff xERA ${adv.pitcherXEra.toFixed(2)} — Statcast projects elite run prevention`);
    if (adv.kMinusBBPct > 8) hooks.push(`⚾ ${teamName} K-BB% ${adv.kMinusBBPct.toFixed(1)}% — elite command and strikeout rate from the pitching staff`);
    if (adv.batterXwOba > 0.340) hooks.push(`🎯 ${teamName} lineup xwOBA .${String(Math.round(adv.batterXwOba * 1000)).padStart(3, '0')} — elite expected contact quality`);
    if (adv.barrelPct > 10) hooks.push(`💥 ${teamName} barrel rate ${adv.barrelPct.toFixed(1)}% — top-tier hard-contact production`);
  }

  // Ballpark factor story hook — adjust expected run environment for the venue
  // Run factor: 100 = neutral, >110 = hitter's park, <92 = pitcher's park
  const MLB_PARK_FACTORS: Record<string, number> = {
    // Hitter-friendly parks
    'Coors Field': 130,
    'Great American Ball Park': 112,
    'Fenway Park': 110,
    'Yankee Stadium': 108,
    'Globe Life Field': 106,
    'Minute Maid Park': 105,
    'Camden Yards': 104,
    'Wrigley Field': 104,
    'Angel Stadium': 103,
    'Truist Park': 102,
    // Neutral parks
    'Citizens Bank Park': 101,
    'American Family Field': 100,
    'T-Mobile Park': 100,
    'Oracle Park': 99,
    'Busch Stadium': 99,
    'Target Field': 98,
    'Chase Field': 97,
    'LoanDepot Park': 97,
    'Progressive Field': 96,
    'PNC Park': 96,
    'Nationals Park': 96,
    // Pitcher-friendly parks
    'Dodger Stadium': 95,
    'Kauffman Stadium': 94,
    'Tropicana Field': 94,
    'Oakland Coliseum': 93,
    'Citi Field': 93,
    'Comerica Park': 92,
    'Petco Park': 88,
    'Oakland Athletics': 93,
  };
  // Map home team name to ballpark (most reliable proxy without venue field)
  const MLB_TEAM_TO_PARK: Record<string, string> = {
    'Colorado Rockies': 'Coors Field', 'Rockies': 'Coors Field',
    'Cincinnati Reds': 'Great American Ball Park', 'Reds': 'Great American Ball Park',
    'Boston Red Sox': 'Fenway Park', 'Red Sox': 'Fenway Park',
    'New York Yankees': 'Yankee Stadium', 'Yankees': 'Yankee Stadium',
    'Texas Rangers': 'Globe Life Field', 'Rangers': 'Globe Life Field',
    'Houston Astros': 'Minute Maid Park', 'Astros': 'Minute Maid Park',
    'Baltimore Orioles': 'Camden Yards', 'Orioles': 'Camden Yards',
    'Chicago Cubs': 'Wrigley Field', 'Cubs': 'Wrigley Field',
    'Los Angeles Angels': 'Angel Stadium', 'Angels': 'Angel Stadium',
    'Atlanta Braves': 'Truist Park', 'Braves': 'Truist Park',
    'Philadelphia Phillies': 'Citizens Bank Park', 'Phillies': 'Citizens Bank Park',
    'Milwaukee Brewers': 'American Family Field', 'Brewers': 'American Family Field',
    'Seattle Mariners': 'T-Mobile Park', 'Mariners': 'T-Mobile Park',
    'San Francisco Giants': 'Oracle Park', 'Giants': 'Oracle Park',
    'St. Louis Cardinals': 'Busch Stadium', 'Cardinals': 'Busch Stadium',
    'Minnesota Twins': 'Target Field', 'Twins': 'Target Field',
    'Arizona Diamondbacks': 'Chase Field', 'Diamondbacks': 'Chase Field',
    'Miami Marlins': 'LoanDepot Park', 'Marlins': 'LoanDepot Park',
    'Cleveland Guardians': 'Progressive Field', 'Guardians': 'Progressive Field',
    'Pittsburgh Pirates': 'PNC Park', 'Pirates': 'PNC Park',
    'Washington Nationals': 'Nationals Park', 'Nationals': 'Nationals Park',
    'Los Angeles Dodgers': 'Dodger Stadium', 'Dodgers': 'Dodger Stadium',
    'Kansas City Royals': 'Kauffman Stadium', 'Royals': 'Kauffman Stadium',
    'Tampa Bay Rays': 'Tropicana Field', 'Rays': 'Tropicana Field',
    'Oakland Athletics': 'Oakland Coliseum', 'Athletics': 'Oakland Coliseum',
    'New York Mets': 'Citi Field', 'Mets': 'Citi Field',
    'Detroit Tigers': 'Comerica Park', 'Tigers': 'Comerica Park',
    'San Diego Padres': 'Petco Park', 'Padres': 'Petco Park',
  };
  // Use match.venue as primary source for ballpark identification; fall back to team-name mapping
  const matchVenueLC = match.venue?.toLowerCase() ?? '';
  const parkNameFromVenue = match.venue
    ? Object.keys(MLB_PARK_FACTORS).find(park => matchVenueLC.includes(park.toLowerCase()))
    : undefined;
  const homeParkName = parkNameFromVenue ||
    MLB_TEAM_TO_PARK[homeTeam.name] ||
    Object.entries(MLB_TEAM_TO_PARK).find(([team]) =>
      homeTeam.name.toLowerCase().includes(team.toLowerCase()))?.[1];
  if (homeParkName) {
    const factor = MLB_PARK_FACTORS[homeParkName] || 100;
    if (factor >= 110) {
      hooks.push(`🏟️ Ballpark: ${homeParkName} (run factor ${factor}/100) — a hitter's park that inflates scoring by ~${factor - 100}% vs neutral. Both offenses benefit; strong pitching matters more here`);
    } else if (factor <= 92) {
      hooks.push(`🏟️ Ballpark: ${homeParkName} (run factor ${factor}/100) — a pitcher's park that suppresses run scoring. Low-scoring game likely; pitching and defence edge has more leverage here`);
    }
  }

  // Probable starter hooks — ERA differential creates direct run-prevention edge
  if (pitchers?.home.stats && pitchers?.away.stats) {
    const hEra = pitchers.home.stats.era;
    const aEra = pitchers.away.stats.era;
    if (hEra !== null && aEra !== null) {
      const diff = Math.abs(hEra - aEra);
      if (diff >= 0.50) {
        const betterName = hEra < aEra ? (pitchers.home.pitcher?.fullName ?? homeTeam.name) : (pitchers.away.pitcher?.fullName ?? awayTeam.name);
        const betterEra = Math.min(hEra, aEra).toFixed(2);
        const worseEra = Math.max(hEra, aEra).toFixed(2);
        hooks.push(`⚾ Starter ERA edge: ${betterName} (ERA ${betterEra}) vs opposition ERA ${worseEra} — a ${diff >= 1.0 ? 'significant' : 'real'} pitching advantage on the mound tonight`);
      }
    }
    const hWhip = pitchers.home.stats.whip;
    const aWhip = pitchers.away.stats.whip;
    if (hWhip !== null && aWhip !== null) {
      const whipDiff = Math.abs(hWhip - aWhip);
      if (whipDiff >= 0.15) {
        const betterName = hWhip < aWhip ? (pitchers.home.pitcher?.fullName ?? homeTeam.name) : (pitchers.away.pitcher?.fullName ?? awayTeam.name);
        hooks.push(`⚾ WHIP edge: ${betterName} WHIP ${Math.min(hWhip, aWhip).toFixed(2)} vs ${Math.max(hWhip, aWhip).toFixed(2)} — one starter is suppressing baserunners more effectively (key for preventing rallies)`);
      }
    }
  }

  return hooks.length > 0 ? hooks.join('\n') : '• Limited data available — build your analysis from what IS provided above';
})()}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

${analyticsResult.marketComparison?.disagrees ? `\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚾ VALUE OPPORTUNITY ALERT! ⚾
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
The Machine's analytics DISAGREE with the betting market!

${analyticsResult.marketComparison.reason}

This is a VALUE opportunity where analytics identify an edge the market missed.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` : ''}
⚠️ MANDATORY INSTRUCTION - THIS IS YOUR FINAL PICK:
The analytics decision above is FINAL. This is what you're predicting.
Your job: EXPLAIN the analytical reasoning behind this pick using the STORY HOOKS and BASEBALL terminology.
DO NOT use basketball, soccer, or football terms.
USE MLB-specific language: runs, ERA, batting average, bullpen, innings, etc.
${hasOdds ? 'Betting odds are provided below for market comparison ONLY.' : 'No betting odds available - pure analytics-driven prediction.'}
=================================================================
`;
}

// ── AFL Squiggle standing helper ────────────────────────────────────────────
function formatAFLStanding(standing: any | undefined, teamName: string): string {
  if (!standing) return `${teamName}: No ladder data available`;
  const pct = standing.percentage != null ? `${Number(standing.percentage).toFixed(1)}%` : 'N/A';
  const pts = standing.pts != null ? standing.pts : '?';
  const rank = standing.rank != null ? `#${standing.rank}` : '?';
  return `${teamName}: Ladder ${rank}, ${pts} pts, Pct ${pct} (${standing.wins ?? '?'}W-${standing.losses ?? '?'}L-${standing.draws ?? '?'}D)`;
}

// ── buildNHLAnalyticsGuidance ───────────────────────────────────────────────

/**
 * Normalize NHL team save% into a 0–10 Goaltender Rating.
 * League average ~91.0% → 5.0/10. Elite (93%+) → ~8.3/10. Poor (88%) → 0/10.
 * Formula: (savePercent - 88) / (94 - 88) * 10, clamped to [0, 10].
 */
function computeGoaltenderRating(savePercent: number): number {
  return Math.max(0, Math.min(10, ((savePercent - 88) / (94 - 88)) * 10));
}

// No /100 composite ratings are emitted here; uses Elo + Goaltender Rating /10.
function buildNHLAnalyticsGuidance(
  analyticsResult: any,
  homeTeam: Team,
  awayTeam: Team,
  match: Match,
  hasOdds: boolean,
  homeRanking: TeamRanking | undefined,
  awayRanking: TeamRanking | undefined,
  homeAdvanced: NHLAdvancedStats | null,
  awayAdvanced: NHLAdvancedStats | null,
): string {
  const homeElo = analyticsResult?.homeAnalytics?.eloRating ?? 1500;
  const awayElo = analyticsResult?.awayAnalytics?.eloRating ?? 1500;
  const eloDiff = homeElo - awayElo;

  const homeGoaltenderRating = homeAdvanced ? computeGoaltenderRating(homeAdvanced.savePercent) : null;
  const awayGoaltenderRating = awayAdvanced ? computeGoaltenderRating(awayAdvanced.savePercent) : null;

  const rankingsSection = (homeRanking || awayRanking) ? `
📊 TEAM POWER RANKINGS (Memory-Validated Performance):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${homeRanking ? `${homeTeam.name}: Rank #${homeRanking.rank} | Net Strength: ${homeRanking.netStrength > 0 ? '+' : ''}${homeRanking.netStrength} | Edge: ${homeRanking.edgeScore}% | Signal: ${homeRanking.signal} (${homeRanking.totalValidations} validations)` : `${homeTeam.name}: Not yet ranked`}
${awayRanking ? `${awayTeam.name}: Rank #${awayRanking.rank} | Net Strength: ${awayRanking.netStrength > 0 ? '+' : ''}${awayRanking.netStrength} | Edge: ${awayRanking.edgeScore}% | Signal: ${awayRanking.signal} (${awayRanking.totalValidations} validations)` : `${awayTeam.name}: Not yet ranked`}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
` : '';

  const advancedSection = (homeAdvanced || awayAdvanced) ? `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🏒 NHL SEASON STATISTICS (Official NHL API):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${homeAdvanced ? `${homeTeam.name} (HOME):
  • Record: ${homeAdvanced.wins}-${homeAdvanced.losses}-${homeAdvanced.otLosses} (${homeAdvanced.points} pts)
  • Goals/Game: ${homeAdvanced.goalsPerGame} | GA/Game: ${homeAdvanced.goalsAgainstPerGame} | Net: ${(homeAdvanced.goalsPerGame - homeAdvanced.goalsAgainstPerGame).toFixed(2)}
  • Power Play: ${homeAdvanced.powerPlayPct}% | Penalty Kill: ${homeAdvanced.penaltyKillPct}%
  • Shots/Game: ${homeAdvanced.shotsPerGame} | Save%: ${homeAdvanced.savePercent}% | Goaltender Rating: ${homeGoaltenderRating !== null ? homeGoaltenderRating.toFixed(1) + '/10' : 'N/A'} ${homeGoaltenderRating !== null ? (homeGoaltenderRating >= 7 ? '← ELITE' : homeGoaltenderRating >= 5 ? '← ABOVE AVG' : homeGoaltenderRating >= 3 ? '← AVERAGE' : '← BELOW AVG') : ''}` : `${homeTeam.name}: Advanced stats unavailable`}
${awayAdvanced ? `${awayTeam.name} (AWAY):
  • Record: ${awayAdvanced.wins}-${awayAdvanced.losses}-${awayAdvanced.otLosses} (${awayAdvanced.points} pts)
  • Goals/Game: ${awayAdvanced.goalsPerGame} | GA/Game: ${awayAdvanced.goalsAgainstPerGame} | Net: ${(awayAdvanced.goalsPerGame - awayAdvanced.goalsAgainstPerGame).toFixed(2)}
  • Power Play: ${awayAdvanced.powerPlayPct}% | Penalty Kill: ${awayAdvanced.penaltyKillPct}%
  • Shots/Game: ${awayAdvanced.shotsPerGame} | Save%: ${awayAdvanced.savePercent}% | Goaltender Rating: ${awayGoaltenderRating !== null ? awayGoaltenderRating.toFixed(1) + '/10' : 'N/A'} ${awayGoaltenderRating !== null ? (awayGoaltenderRating >= 7 ? '← ELITE' : awayGoaltenderRating >= 5 ? '← ABOVE AVG' : awayGoaltenderRating >= 3 ? '← AVERAGE' : '← BELOW AVG') : ''}` : `${awayTeam.name}: Advanced stats unavailable`}
${homeAdvanced && awayAdvanced ? `
SPECIAL TEAMS MATCHUP:
  • PP% edge: ${homeAdvanced.powerPlayPct > awayAdvanced.powerPlayPct ? `${homeTeam.name} +${(homeAdvanced.powerPlayPct - awayAdvanced.powerPlayPct).toFixed(1)}%` : `${awayTeam.name} +${(awayAdvanced.powerPlayPct - homeAdvanced.powerPlayPct).toFixed(1)}%`}
  • PK% edge: ${homeAdvanced.penaltyKillPct > awayAdvanced.penaltyKillPct ? `${homeTeam.name} kills penalties better (+${(homeAdvanced.penaltyKillPct - awayAdvanced.penaltyKillPct).toFixed(1)}%)` : `${awayTeam.name} kills penalties better (+${(awayAdvanced.penaltyKillPct - homeAdvanced.penaltyKillPct).toFixed(1)}%)`}
  • Combined special teams: ${homeTeam.name} ${(homeAdvanced.powerPlayPct + homeAdvanced.penaltyKillPct).toFixed(1)} vs ${awayTeam.name} ${(awayAdvanced.powerPlayPct + awayAdvanced.penaltyKillPct).toFixed(1)}
  • Shot volume: ${homeAdvanced.shotsPerGame > awayAdvanced.shotsPerGame ? `${homeTeam.name} generating more shots (${homeAdvanced.shotsPerGame} vs ${awayAdvanced.shotsPerGame}/game)` : `${awayTeam.name} generating more shots (${awayAdvanced.shotsPerGame} vs ${homeAdvanced.shotsPerGame}/game)`}
${homeGoaltenderRating !== null && awayGoaltenderRating !== null ? `  • Goaltender matchup: ${homeGoaltenderRating >= awayGoaltenderRating ? homeTeam.name : awayTeam.name} holds the goaltending edge (${Math.max(homeGoaltenderRating, awayGoaltenderRating).toFixed(1)}/10 vs ${Math.min(homeGoaltenderRating, awayGoaltenderRating).toFixed(1)}/10)${Math.abs(homeGoaltenderRating - awayGoaltenderRating) >= 2.0 ? ' — a significant gap between the pipes' : ''}` : ''}
` : ''}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━` : '';

  const projectedHomeScore = analyticsResult?.homeScore ?? null;
  const projectedAwayScore = analyticsResult?.awayScore ?? null;

  return `
=================================================================
NHL ANALYTICS ENGINE — ${homeTeam.name.toUpperCase()} vs ${awayTeam.name.toUpperCase()}
=================================================================

METHODOLOGY WEIGHTS (NHL-specific):
  • Elo Rating Differential ........ 35%
  • Goals For/Against (GPG/GAPG) ... 20%
  • Special Teams (PP% + PK%) ...... 15%
  • Recent Form (last 5 games) ..... 15%
  • Goaltender Matchup ............. 10%
  • Head-to-Head History ............. 5%

ELO RATINGS (current):
  ${homeTeam.name}: ${homeElo.toFixed(0)} | ${awayTeam.name}: ${awayElo.toFixed(0)}
  Differential: ${eloDiff >= 0 ? '+' : ''}${eloDiff.toFixed(0)} pts favour ${eloDiff >= 0 ? homeTeam.name : awayTeam.name}
${rankingsSection}${advancedSection}

PROJECTED SCORES:
  ${homeTeam.name}: ${projectedHomeScore ?? 'N/A'} | ${awayTeam.name}: ${projectedAwayScore ?? 'N/A'}
  Analytics confidence: ${analyticsResult?.confidence ?? 'N/A'}%

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📌 STORY HOOKS (USE THESE — do not invent alternatives):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${(() => {
  const hooks: string[] = [];
  const homeEloR = analyticsResult?.homeAnalytics?.eloRating ?? 1500;
  const awayEloR = analyticsResult?.awayAnalytics?.eloRating ?? 1500;
  const eloDiffR = Math.abs(homeEloR - awayEloR);
  if (eloDiffR > 30) hooks.push(`🏒 Elo gap: ${homeEloR > awayEloR ? homeTeam.name : awayTeam.name} rated ${eloDiffR.toFixed(0)} points higher — ${eloDiffR > 80 ? 'a significant quality gap' : 'a meaningful edge'}`);
  if (homeAdvanced && awayAdvanced) {
    const gpgDiff = Math.abs(homeAdvanced.goalsPerGame - awayAdvanced.goalsPerGame);
    if (gpgDiff > 0.3) hooks.push(`🎯 Scoring edge: ${homeAdvanced.goalsPerGame > awayAdvanced.goalsPerGame ? homeTeam.name : awayTeam.name} averaging ${Math.max(homeAdvanced.goalsPerGame, awayAdvanced.goalsPerGame).toFixed(2)} goals/game vs ${Math.min(homeAdvanced.goalsPerGame, awayAdvanced.goalsPerGame).toFixed(2)} — a real offensive gap`);
    const netDiff = Math.abs((homeAdvanced.goalsPerGame - homeAdvanced.goalsAgainstPerGame) - (awayAdvanced.goalsPerGame - awayAdvanced.goalsAgainstPerGame));
    if (netDiff > 0.4) hooks.push(`📊 Goal differential: ${(homeAdvanced.goalsPerGame - homeAdvanced.goalsAgainstPerGame) > (awayAdvanced.goalsPerGame - awayAdvanced.goalsAgainstPerGame) ? homeTeam.name : awayTeam.name} with superior net goal differential`);
    const ppDiff = Math.abs(homeAdvanced.powerPlayPct - awayAdvanced.powerPlayPct);
    if (ppDiff > 3) hooks.push(`⚡ PP% edge: ${homeAdvanced.powerPlayPct > awayAdvanced.powerPlayPct ? homeTeam.name : awayTeam.name} power play ${Math.max(homeAdvanced.powerPlayPct, awayAdvanced.powerPlayPct).toFixed(1)}% vs ${Math.min(homeAdvanced.powerPlayPct, awayAdvanced.powerPlayPct).toFixed(1)}% — one team is converting power plays at a meaningfully higher rate`);
    if (homeGoaltenderRating !== null && awayGoaltenderRating !== null) {
      const gRatingDiff = Math.abs(homeGoaltenderRating - awayGoaltenderRating);
      if (gRatingDiff >= 1.5) {
        const betterTeam = homeGoaltenderRating > awayGoaltenderRating ? homeTeam.name : awayTeam.name;
        const betterRating = Math.max(homeGoaltenderRating, awayGoaltenderRating).toFixed(1);
        const worseSave = homeGoaltenderRating > awayGoaltenderRating ? awayAdvanced.savePercent : homeAdvanced.savePercent;
        const betterSave = homeGoaltenderRating > awayGoaltenderRating ? homeAdvanced.savePercent : awayAdvanced.savePercent;
        hooks.push(`🥅 Goaltender edge: ${betterTeam} Goaltender Rating ${betterRating}/10 (save% ${betterSave}%) vs opposition ${Math.min(homeGoaltenderRating, awayGoaltenderRating).toFixed(1)}/10 (save% ${worseSave}%) — the single most decisive factor in a close game`);
      }
    }
  } else if (homeGoaltenderRating !== null || awayGoaltenderRating !== null) {
    const gRating = homeGoaltenderRating ?? awayGoaltenderRating!;
    const teamName = homeGoaltenderRating !== null ? homeTeam.name : awayTeam.name;
    const savePct = homeGoaltenderRating !== null ? homeAdvanced?.savePercent : awayAdvanced?.savePercent;
    if (gRating >= 7) hooks.push(`🥅 ${teamName} goaltending: ${gRating.toFixed(1)}/10 rating (save% ${savePct}%) — elite between-the-pipes performance this season`);
    else if (gRating < 3) hooks.push(`🥅 ${teamName} goaltending vulnerability: ${gRating.toFixed(1)}/10 rating (save% ${savePct}%) — below-average save rate creates a target for high-volume shooting`);
  }
  return hooks.length > 0 ? hooks.join('\n') : '• Build analysis from the season stats and Elo data above';
})()}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

NHL-SPECIFIC RULES & FACTORS:
  • Overtime/Shootout (OT/SO) losses count differently from regulation losses — teams earn 1 point for OT loss
  • Home ice advantage is real but smaller than in other sports (~55% home win rate vs ~58% in NBA)
  • Goaltender matchup is THE most critical factor — starting goalie has the single largest impact on outcome
  • Special teams efficiency (PP% and PK%) often decides tight games — 1 power play goal can swing the game
  • Back-to-back game disadvantage: teams playing second night in a row face significant fatigue
  • NHL draws are NOT possible in regulation — overtime is played until a winner is determined
  • Playoff hockey is fundamentally different from regular season (goaltenders become more dominant)
  • Trade deadline acquisitions can dramatically change team quality mid-season
  • Injury to starting goalie is an immediate game-changer — backup goalie quality matters enormously
  • Check if either team is on a long road trip or playing 3rd game in 4 nights (fatigue multiplier)
${hasOdds ? '\nBetting market odds provided for comparison — pay close attention to line movement for NHL goalie news.' : '\nNo betting odds available — prediction is purely analytics-driven.'}
=================================================================
`;
}

// ── buildAFLAnalyticsGuidance ───────────────────────────────────────────────
type AFLGameTipsResult = {
  consensusHomeConfidence: number;
  consensusTipTeam: string | null;
  predictedHomeMargin: number | null;
  tips: Array<{ source: string; tip: string; confidence: number; margin: number | null }>;
} | null;

// No /100 composite ratings are emitted here; uses Elo + ladder + form + per-game points.
function buildAFLAnalyticsGuidance(
  analyticsResult: any,
  homeTeam: Team,
  awayTeam: Team,
  match: Match,
  hasOdds: boolean,
  _homeRanking: TeamRanking | undefined,
  _awayRanking: TeamRanking | undefined,
  aflTips: AFLGameTipsResult,
  aflStandings: any[],
  aflH2H: any | null,
  aflHomeForm: Array<{ homeScore: string; awayScore: string; homeTeam: string; awayTeam: string; dateEvent: string }>,
  aflAwayForm: Array<{ homeScore: string; awayScore: string; homeTeam: string; awayTeam: string; dateEvent: string }>,
  homeSeasonAvgs: import('./services/afltables').AFLTeamSeasonAverages | null,
  awaySeasonAvgs: import('./services/afltables').AFLTeamSeasonAverages | null,
  homePlayerStats: import('./services/afltables').AFLPlayerSeasonAvg[],
  awayPlayerStats: import('./services/afltables').AFLPlayerSeasonAvg[],
): string {
  const homeElo = analyticsResult?.homeAnalytics?.eloRating ?? 1500;
  const awayElo = analyticsResult?.awayAnalytics?.eloRating ?? 1500;
  const eloDiff = homeElo - awayElo;

  // Ladder standing lookup
  const homeStanding = findStanding(aflStandings, homeTeam.name);
  const awayStanding = findStanding(aflStandings, awayTeam.name);

  // Squiggle consensus tips
  let squiggleTipsBlock = '';
  if (aflTips && aflTips.tips.length > 0) {
    const tipCounts: Record<string, number> = {};
    let totalConfidence = 0;
    let confCount = 0;
    for (const tip of aflTips.tips) {
      tipCounts[tip.tip] = (tipCounts[tip.tip] ?? 0) + 1;
      if (!isNaN(tip.confidence)) {
        totalConfidence += tip.confidence;
        confCount++;
      }
    }
    const totalTips = aflTips.tips.length;
    const tipSummary = Object.entries(tipCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([team, count]) => `${team} (${count}/${totalTips} models = ${Math.round(count/totalTips*100)}%)`)
      .join(', ');
    const avgConf = confCount > 0 ? ` | Avg model confidence: ${(totalConfidence / confCount).toFixed(1)}%` : '';
    const marginNote = aflTips.predictedHomeMargin != null
      ? ` | Predicted margin: ${Math.abs(aflTips.predictedHomeMargin).toFixed(1)} pts favour ${aflTips.predictedHomeMargin >= 0 ? homeTeam.name : awayTeam.name}`
      : '';
    squiggleTipsBlock = `SQUIGGLE CONSENSUS (${totalTips} AFL models): ${tipSummary}${avgConf}${marginNote}`;
  } else {
    squiggleTipsBlock = 'SQUIGGLE CONSENSUS: Tips not available for this round';
  }

  // H2H summary — getAFLH2H uses team1/team2 (team1 = homeTeam here)
  let h2hBlock = '';
  if (aflH2H && (aflH2H.team1Wins != null || aflH2H.team2Wins != null)) {
    const total = (aflH2H.team1Wins ?? 0) + (aflH2H.team2Wins ?? 0) + (aflH2H.draws ?? 0);
    h2hBlock = `H2H (last 3 seasons, ${total} meetings): ${homeTeam.name} ${aflH2H.team1Wins ?? 0}W, ${awayTeam.name} ${aflH2H.team2Wins ?? 0}W, ${aflH2H.draws ?? 0} draws`;
    if (aflH2H.team1AvgScore != null && aflH2H.team2AvgScore != null) {
      const marginFavour = aflH2H.team1AvgScore - aflH2H.team2AvgScore;
      h2hBlock += ` | Avg score: ${homeTeam.name} ${aflH2H.team1AvgScore} vs ${awayTeam.name} ${aflH2H.team2AvgScore} (${Math.abs(marginFavour).toFixed(1)} pts favour ${marginFavour >= 0 ? homeTeam.name : awayTeam.name})`;
    }
  } else {
    h2hBlock = 'H2H: Insufficient historical data for this period';
  }

  // Venue profile
  const venueProfile = getAFLVenueProfile(match.venue);
  const homeAdv = getAFLHomeAdvantage(match.venue);

  // ── Player-level impact summaries ──────────────────────────────────────────
  // Derive key positional role summaries from season player stats
  const buildPlayerImpactBlock = (
    teamName: string,
    players: import('./services/afltables').AFLPlayerSeasonAvg[]
  ): string => {
    if (!players || players.length === 0) return `  ${teamName}: Player stats unavailable`;
    const minGames = 3;
    const eligible = players.filter(p => p.gamesPlayed >= minGames);
    // Top forward: highest avg goals (minimum 3 games played)
    const topForward = [...eligible].sort((a, b) => b.avgGoals - a.avgGoals)[0];
    // Top ruckman: highest avg hit-outs (rucks dominate hitouts; 8+ hitouts/game = key ruckman)
    const topRuck = [...eligible].sort((a, b) => b.avgHitOuts - a.avgHitOuts)[0];
    // Top midfielder: highest avg disposals (midfielders dominate disposal counts)
    const topMid = [...eligible].sort((a, b) => b.avgDisposals - a.avgDisposals)[0];
    const lines: string[] = [`  ${teamName} KEY PLAYERS (last 8 games avg):`];
    if (topForward && topForward.avgGoals >= 0.5) {
      const goalsGrade = topForward.avgGoals >= 2.5 ? 'elite' : topForward.avgGoals >= 1.5 ? 'good' : 'moderate';
      lines.push(`    • Top forward: ${topForward.name} — ${topForward.avgGoals} goals/game (${goalsGrade} scoring threat, ${topForward.gamesPlayed} games)`);
    }
    if (topRuck && topRuck.avgHitOuts >= 5) {
      const ruckGrade = topRuck.avgHitOuts >= 25 ? 'dominant ruckman' : topRuck.avgHitOuts >= 15 ? 'solid ruck presence' : 'backup ruck level';
      lines.push(`    • Ruckman: ${topRuck.name} — ${topRuck.avgHitOuts} hit-outs/game (${ruckGrade})`);
    }
    if (topMid && topMid.avgDisposals >= 15) {
      const dispGrade = topMid.avgDisposals >= 30 ? 'elite ball-winner' : topMid.avgDisposals >= 22 ? 'strong midfielder' : 'workrate midfielder';
      lines.push(`    • Top midfielder: ${topMid.name} — ${topMid.avgDisposals} disposals/game (${dispGrade}, ${topMid.avgKicks} kicks, ${topMid.avgHandballs} handballs)`);
    }
    // Team disposal efficiency proxy: avg disposals per player (top 5) vs behinds
    const top5 = eligible.slice(0, 5);
    if (top5.length >= 3) {
      const avgDisp = top5.reduce((s, p) => s + p.avgDisposals, 0) / top5.length;
      lines.push(`    • Top-5 avg disposals/game: ${avgDisp.toFixed(1)} (${avgDisp >= 25 ? 'high' : avgDisp >= 20 ? 'average' : 'low'} midfield activity)`);
    }
    return lines.join('\n');
  };

  // Analytics data extraction (Elo carries most weight)
  const homeScore = analyticsResult?.homeScore ?? null;
  const awayScore = analyticsResult?.awayScore ?? null;
  const projectedMargin = (homeScore != null && awayScore != null) ? (homeScore - awayScore).toFixed(1) : 'N/A';
  const confidencePct = analyticsResult?.confidence ?? null;

  // Score format hint: goals.behinds (G.B) → total points = G*6 + B
  let goalsBehindNote = '';
  if (homeScore != null && awayScore != null) {
    const homeG = Math.floor(homeScore / 6);
    const homeB = Math.round(homeScore - homeG * 6);
    const awayG = Math.floor(awayScore / 6);
    const awayB = Math.round(awayScore - awayG * 6);
    goalsBehindNote = `Projected: ${homeTeam.name} ${homeG}.${homeB} (${homeScore}) vs ${awayTeam.name} ${awayG}.${awayB} (${awayScore})`;
  }

  // Interstate travel note — the TRAVELLING team is always the VISITOR at a Perth venue
  // (Perth home: away team travels west; Perth away: home team travels east to Perth)
  const PERTH_TEAMS = ['west coast', 'fremantle', 'dockers', 'eagles'];
  const GC_TEAMS = ['gold coast', 'suns'];
  const isHomePerth = PERTH_TEAMS.some(t => homeTeam.name.toLowerCase().includes(t));
  const isAwayPerth = PERTH_TEAMS.some(t => awayTeam.name.toLowerCase().includes(t));
  const isHomeGC = GC_TEAMS.some(t => homeTeam.name.toLowerCase().includes(t));
  const isAwayGC = GC_TEAMS.some(t => awayTeam.name.toLowerCase().includes(t));
  let travelNote = '';
  // At a Perth venue (homeAdv >= 8), the AWAY team is always the traveller flying west
  if (homeAdv >= 8 && isHomePerth) {
    travelNote = `TRAVEL FACTOR: ${awayTeam.name} travelling west to Perth — 5-hour time zone shift; arriving at the AFL's most isolated venue. Perth home teams have the largest home-ground advantage in the competition.`;
  } else if (isAwayPerth && homeAdv > 0) {
    // Perth team travelling east to play
    travelNote = `TRAVEL FACTOR: ${awayTeam.name} (Perth) travelling east — 5-hour time zone shift disadvantage on the road; Perth teams are strongest at home.`;
  } else if (isHomeGC || isAwayGC) {
    travelNote = 'TRAVEL FACTOR: Gold Coast fixture — interstate travel involved; mid-sized crowd base.';
  }

  // AFL recent form helper: calculate W/L/D and scoring stats from last 5 results
  type AFLRecentFormEntry = { homeScore: string; awayScore: string; homeTeam: string; awayTeam: string; dateEvent: string };
  function getAFLFormBlock(teamName: string, recentMatches: AFLRecentFormEntry[]): string {
    if (recentMatches.length === 0) return `${teamName}: No recent AFL form data available`;
    let wins = 0, losses = 0, draws = 0;
    let totalScored = 0, totalConceded = 0;
    // Goals:Behinds accuracy ratio tracking (goals / (goals+behinds) = kicking accuracy %)
    // We don't have individual goals/behinds breakdown, but can note per-game score pattern
    const results: string[] = [];
    for (const m of recentMatches) {
      const hs = parseFloat(m.homeScore), as = parseFloat(m.awayScore);
      const isHome = m.homeTeam.toLowerCase().includes(teamName.split(' ').pop()?.toLowerCase() ?? '') || m.homeTeam.toLowerCase() === teamName.toLowerCase();
      const scored = isHome ? hs : as;
      const conceded = isHome ? as : hs;
      totalScored += scored;
      totalConceded += conceded;
      const outcome = scored > conceded ? 'W' : scored < conceded ? 'L' : 'D';
      if (outcome === 'W') wins++;
      else if (outcome === 'L') losses++;
      else draws++;
      const date = new Date(m.dateEvent).toLocaleDateString('en-AU', { month: 'short', day: 'numeric' });
      const opp = isHome ? m.awayTeam : m.homeTeam;
      results.push(`${outcome} ${scored.toFixed(0)}-${conceded.toFixed(0)} vs ${opp} (${date})`);
    }
    const n = recentMatches.length;
    const avgScored = (totalScored / n).toFixed(1);
    const avgConceded = (totalConceded / n).toFixed(1);
    const formString = `${wins}W-${losses}L-${draws}D`;
    return `${teamName} [Last ${n}]: ${formString} | Avg: ${avgScored} scored / ${avgConceded} conceded | ${results.join(', ')}`;
  }

  const homeFormBlock = getAFLFormBlock(homeTeam.name, aflHomeForm);
  const awayFormBlock = getAFLFormBlock(awayTeam.name, aflAwayForm);

  // Goals:Behinds scoring accuracy note
  // Goals:Behinds scoring context — NOTE: Squiggle stores only total points, not individual
  // goals/behinds. We use point totals to derive a scoring-efficiency proxy.
  // Higher total points in AFL generally correlates with better kicking accuracy (fewer behinds).
  // Thresholds are calibrated to 2020-2024 AFL season averages (~83 pts/game league avg).
  let scoringNote = '';
  if (aflHomeForm.length > 0 || aflAwayForm.length > 0) {
    const calcAvgScore = (form: AFLRecentFormEntry[], tName: string): number | null => {
      if (form.length === 0) return null;
      let total = 0;
      for (const m of form) {
        const isH = m.homeTeam.toLowerCase() === tName.toLowerCase() || m.homeTeam.toLowerCase().includes(tName.split(' ').pop()?.toLowerCase() ?? '');
        total += parseFloat(isH ? m.homeScore : m.awayScore);
      }
      return total / form.length;
    };
    const homeAvg = calcAvgScore(aflHomeForm, homeTeam.name);
    const awayAvg = calcAvgScore(aflAwayForm, awayTeam.name);
    // Labels calibrated to AFL league average ~83 pts/game
    const scoreLabel = (avg: number | null): string => {
      if (avg == null) return 'N/A (no recent data)';
      if (avg >= 95) return `${avg.toFixed(1)} pts avg (above-average scoring/efficiency)`;
      if (avg >= 75) return `${avg.toFixed(1)} pts avg (near league average ~83 pts)`;
      return `${avg.toFixed(1)} pts avg (below league average — accuracy or structure concerns)`;
    };
    scoringNote = `Note: G:B split unavailable; total-points proxy used.\n  ${homeTeam.name}: ${scoreLabel(homeAvg)}\n  ${awayTeam.name}: ${scoreLabel(awayAvg)}`;
  }

  return `
=================================================================
AFL ANALYTICS ENGINE — ${homeTeam.name.toUpperCase()} vs ${awayTeam.name.toUpperCase()}
=================================================================

METHODOLOGY WEIGHTS (AFL-specific):
  • Elo Rating Differential ...... 30%
  • Ladder Position + Points% .... 25%
  • Venue / Travel Penalty ........ 15%
  • Recent Form (last 5 games) ... 15%
  • Injury Report ................. 10%
  • Head-to-Head History ........... 5%

ELO RATINGS (current):
  ${homeTeam.name}: ${homeElo.toFixed(0)} | ${awayTeam.name}: ${awayElo.toFixed(0)}
  Differential: ${eloDiff >= 0 ? '+' : ''}${eloDiff.toFixed(0)} pts favour ${eloDiff >= 0 ? homeTeam.name : awayTeam.name}

LADDER STANDINGS (${match.startTime.getFullYear()} season):
  ${formatAFLStanding(homeStanding, homeTeam.name)}
  ${formatAFLStanding(awayStanding, awayTeam.name)}

RECENT FORM (last 5 completed AFL matches — Win/Loss/Draw with scores):
  ${homeFormBlock}
  ${awayFormBlock}

${scoringNote ? `SCORING EFFICIENCY (Goals:Behinds ratio proxy — higher avg = better accuracy):\n  ${scoringNote}\n` : ''}
VENUE PROFILE:
  ${venueProfile}
${travelNote ? `\n  ${travelNote}` : ''}

${squiggleTipsBlock}

${h2hBlock}

${(homeSeasonAvgs || awaySeasonAvgs) ? (() => {
  // Compute kicking accuracy: goals / (goals + behinds) where behinds = pts - goals*6
  const kickAcc = (avgs: typeof homeSeasonAvgs): string => {
    if (!avgs || avgs.avgGoalsFor <= 0) return '';
    const behinds = avgs.avgPointsFor - avgs.avgGoalsFor * 6;
    const total = avgs.avgGoalsFor + behinds;
    const acc = total > 0 ? (avgs.avgGoalsFor / total * 100).toFixed(1) : '?';
    const grade = parseFloat(acc) >= 60 ? ' (elite accuracy)' : parseFloat(acc) >= 52 ? ' (average accuracy)' : ' (poor accuracy)';
    return ` | Kicking acc: ${acc}%${grade}`;
  };
  return `SEASON AVERAGES (afltables.com — current ${new Date().getFullYear()} season to date):
${homeSeasonAvgs ? `  ${homeTeam.name}: ${homeSeasonAvgs.gamesPlayed}G played | Avg pts: ${homeSeasonAvgs.avgPointsFor} for (${homeSeasonAvgs.avgGoalsFor} goals${kickAcc(homeSeasonAvgs)}) / ${homeSeasonAvgs.avgPointsAgainst} against | Win%: ${homeSeasonAvgs.winPct}% | Home win%: ${homeSeasonAvgs.homeWinPct}%` : `  ${homeTeam.name}: Season averages unavailable`}
${awaySeasonAvgs ? `  ${awayTeam.name}: ${awaySeasonAvgs.gamesPlayed}G played | Avg pts: ${awaySeasonAvgs.avgPointsFor} for (${awaySeasonAvgs.avgGoalsFor} goals${kickAcc(awaySeasonAvgs)}) / ${awaySeasonAvgs.avgPointsAgainst} against | Win%: ${awaySeasonAvgs.winPct}% | Away win%: ${awaySeasonAvgs.awayWinPct}%` : `  ${awayTeam.name}: Season averages unavailable`}`;
})() : ''}

PROJECTED SCORES:
  ${goalsBehindNote || `${homeTeam.name}: ${homeScore ?? 'N/A'} | ${awayTeam.name}: ${awayScore ?? 'N/A'}`}
  Projected margin: ${projectedMargin} pts${projectedMargin !== 'N/A' ? ` favour ${parseFloat(projectedMargin) >= 0 ? homeTeam.name : awayTeam.name}` : ''}
  Analytics confidence: ${confidencePct != null ? `${confidencePct}%` : 'N/A'}

${(homePlayerStats?.length > 0 || awayPlayerStats?.length > 0) ? `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
AFL PLAYER SEASON STATISTICS (afltables.com — last 8 games avg):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${buildPlayerImpactBlock(homeTeam.name, homePlayerStats ?? [])}
${buildPlayerImpactBlock(awayTeam.name, awayPlayerStats ?? [])}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━` : ''}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
AFL PLAYER-LEVEL IMPACT FACTORS (you MUST consider these):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
KEY POSITIONAL ROLES THAT SWING AFL MATCHES:
  • FORWARD IMPACT — Top forwards contribute 3-5 goals/game; loss of a Coleman Medal-contending key forward is worth ~15-20 pts in expected margin. Check if a team's leading goalkicker is listed/available.
  • RUCK DOMINANCE — Ruck clearance wins are the strongest predictor of inside-50s and scoring. A dominant ruckman (Grundy, Gawn, English, De Goey level) against a backup ruck creates a 15-20 contested-ball edge per game.
  • MIDFIELDER DISPOSAL — Teams that win the clearance and disposal count by 10+ tend to win 75%+ of games. Look for whether the top ball-winners (midfield engine) are fit and available.
  • INSIDE-50 DIFFERENTIAL — Teams generating 50+ inside-50s per game convert at much higher rates than 40-50 inside-50 teams. Disposal efficiency (% effective disposals) drives this.
SPECIFIC HOOKS TO REFERENCE (use the injury data and team context above):
  • If a key forward is injured: estimate the scoring loss and adjust expected margin
  • If the ruck matchup is uncontested: note the clearance advantage for the dominant ruck team
  • If a team's disposal efficiency is poor from season avgs: connect this to likely turnover rate
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

AFL-SPECIFIC RULES REMINDER:
  • AFL draws ARE valid outcomes (rare but genuinely possible — include DRAW in options)
  • Scores expressed as goals.behinds (e.g. 12.8 = 12×6 + 8 = 80 pts; G×6+B = total pts)
  • Goals:Behinds accuracy = goals / (goals+behinds); elite teams >60%, poor teams <50%
  • Margin >30 pts = comfortable win, 10-30 pts = competitive, <10 pts = very tight
  • Finals series uses different travel/venue dynamics — neutral venues common
  • 4 quarters of ~20+ minutes play each; game length varies (no clock stoppage)
${hasOdds ? '\nBetting market odds are provided below for comparison ONLY — do not weight them over the analytics.' : '\nNo betting odds available for AFL — prediction is purely analytics-driven.'}
=================================================================
`;
}

// NRL guidance: Elo + magnitude-labelled /100 ratings + rugby-league story hooks.
type NRLRecentForm = { homeScore: string; awayScore: string; homeTeam: string; awayTeam: string; dateEvent: string };

// Aggregate W-L-D and points scored/conceded for a team across its recent NRL matches.
function summariseNRLForm(teamName: string, recent: NRLRecentForm[]): {
  wins: number; losses: number; draws: number; gp: number;
  ppg: number | null; pcg: number | null; record: string;
} {
  if (!recent || recent.length === 0) return { wins: 0, losses: 0, draws: 0, gp: 0, ppg: null, pcg: null, record: 'N/A' };
  let wins = 0, losses = 0, draws = 0, scored = 0, conceded = 0;
  const lastTok = teamName.split(' ').pop()?.toLowerCase() ?? '';
  for (const m of recent) {
    const hs = parseFloat(m.homeScore);
    const as = parseFloat(m.awayScore);
    if (Number.isNaN(hs) || Number.isNaN(as)) continue;
    const isHome = m.homeTeam.toLowerCase() === teamName.toLowerCase()
      || (lastTok.length > 0 && m.homeTeam.toLowerCase().includes(lastTok));
    const teamScore = isHome ? hs : as;
    const oppScore = isHome ? as : hs;
    scored += teamScore;
    conceded += oppScore;
    if (teamScore > oppScore) wins++;
    else if (teamScore < oppScore) losses++;
    else draws++;
  }
  const gp = wins + losses + draws;
  const ppg = gp > 0 ? scored / gp : null;
  const pcg = gp > 0 ? conceded / gp : null;
  const record = gp > 0 ? `${wins}W-${losses}L${draws > 0 ? `-${draws}D` : ''}` : 'N/A';
  return { wins, losses, draws, gp, ppg, pcg, record };
}

function buildNRLAnalyticsGuidance(
  analyticsResult: any,
  homeTeam: Team,
  awayTeam: Team,
  match: Match,
  hasOdds: boolean,
  _homeRanking: TeamRanking | undefined,
  _awayRanking: TeamRanking | undefined,
  nrlHomeForm: NRLRecentForm[] = [],
  nrlAwayForm: NRLRecentForm[] = [],
  nrlStandings: import('./services/nrl-stats').NRLStanding[] = [],
  nrlHomeSeasonStats: import('./services/nrl-stats').NRLTeamSeasonStats | null = null,
  nrlAwaySeasonStats: import('./services/nrl-stats').NRLTeamSeasonStats | null = null,
  nrlH2H: import('./services/nrl-stats').NRLH2HResult | null = null,
): string {
  const homeElo = analyticsResult?.homeAnalytics?.eloRating ?? 1500;
  const awayElo = analyticsResult?.awayAnalytics?.eloRating ?? 1500;
  const eloDiff = homeElo - awayElo;

  const homeAtk = analyticsResult?.homeAnalytics?.offensiveRating ?? 50;
  const awayAtk = analyticsResult?.awayAnalytics?.offensiveRating ?? 50;
  const homeDef = analyticsResult?.homeAnalytics?.defensiveRating ?? 50;
  const awayDef = analyticsResult?.awayAnalytics?.defensiveRating ?? 50;
  const homeFormScore = analyticsResult?.homeAnalytics?.recentFormScore ?? 50;
  const awayFormScore = analyticsResult?.awayAnalytics?.recentFormScore ?? 50;
  const homeInjury = analyticsResult?.homeAnalytics?.injuryImpact ?? 100;
  const awayInjury = analyticsResult?.awayAnalytics?.injuryImpact ?? 100;
  const homeAdv = analyticsResult?.homeAnalytics?.homeAdvantage ?? 5;

  const homeProjScore = analyticsResult?.homeScore ?? null;
  const awayProjScore = analyticsResult?.awayScore ?? null;
  const projectedMargin = (homeProjScore != null && awayProjScore != null) ? (homeProjScore - awayProjScore).toFixed(1) : 'N/A';
  const confidencePct = analyticsResult?.confidence ?? null;

  const homeForm = summariseNRLForm(homeTeam.name, nrlHomeForm);
  const awayForm = summariseNRLForm(awayTeam.name, nrlAwayForm);
  const fmtPpg = (v: number | null) => v == null ? 'N/A' : v.toFixed(1);

  // Lookup ladder rows (may be null when standings are unavailable)
  const homeStanding = nrlStandings.find(s => s.teamName.toLowerCase() === homeTeam.name.toLowerCase())
    ?? nrlStandings.find(s => {
      const last = homeTeam.name.split(/\s+/).pop()?.toLowerCase() ?? '';
      return last.length >= 3 && s.teamName.toLowerCase().includes(last);
    })
    ?? null;
  const awayStanding = nrlStandings.find(s => s.teamName.toLowerCase() === awayTeam.name.toLowerCase())
    ?? nrlStandings.find(s => {
      const last = awayTeam.name.split(/\s+/).pop()?.toLowerCase() ?? '';
      return last.length >= 3 && s.teamName.toLowerCase().includes(last);
    })
    ?? null;

  const hooks: string[] = [];
  if (Math.abs(eloDiff) > 30) {
    const eloLeader = eloDiff > 0 ? homeTeam.name : awayTeam.name;
    const eloTrailer = eloDiff > 0 ? awayTeam.name : homeTeam.name;
    const eloDescriptor = Math.abs(eloDiff) > 150 ? 'a significant quality gap' : Math.abs(eloDiff) > 80 ? 'a clear class difference' : 'a meaningful but closeable gap';
    hooks.push(`🏉 Elo gap: ${eloLeader} rated ${Math.abs(eloDiff).toFixed(0)} points higher than ${eloTrailer} — ${eloDescriptor}.`);
  }

  // Ladder hook — only fires when both teams appear on the standings table
  if (homeStanding && awayStanding) {
    const ladderLeader = homeStanding.rank < awayStanding.rank ? homeTeam.name : awayTeam.name;
    const leaderRow = homeStanding.rank < awayStanding.rank ? homeStanding : awayStanding;
    const trailerRow = homeStanding.rank < awayStanding.rank ? awayStanding : homeStanding;
    const rankGap = Math.abs(homeStanding.rank - awayStanding.rank);
    if (rankGap >= 1) {
      hooks.push(`🪜 Ladder: ${ladderLeader} sit ${leaderRow.rank}${ordinalSuffix(leaderRow.rank)} (${leaderRow.wins}-${leaderRow.losses}${leaderRow.draws > 0 ? `-${leaderRow.draws}` : ''}, ${leaderRow.points} pts, ${leaderRow.percentage.toFixed(1)}%) vs ${trailerRow.rank}${ordinalSuffix(trailerRow.rank)} for ${trailerRow === homeStanding ? homeTeam.name : awayTeam.name} (${trailerRow.wins}-${trailerRow.losses}${trailerRow.draws > 0 ? `-${trailerRow.draws}` : ''}, ${trailerRow.points} pts, ${trailerRow.percentage.toFixed(1)}%).`);
    }
  }

  // Season-average attack/defence hooks (live NRL data — replaces /100 abstractions)
  if (nrlHomeSeasonStats && nrlAwaySeasonStats) {
    const ppgDiffSeason = Math.abs(nrlHomeSeasonStats.avgPointsFor - nrlAwaySeasonStats.avgPointsFor);
    if (ppgDiffSeason >= 3) {
      const leader = nrlHomeSeasonStats.avgPointsFor > nrlAwaySeasonStats.avgPointsFor ? homeTeam.name : awayTeam.name;
      hooks.push(`⚡ Season attack: ${homeTeam.name} ${nrlHomeSeasonStats.avgPointsFor} pts/game vs ${awayTeam.name} ${nrlAwaySeasonStats.avgPointsFor} pts/game (${nrlHomeSeasonStats.gamesPlayed} & ${nrlAwaySeasonStats.gamesPlayed} games played) — ${leader} have been the more productive scoring unit this season.`);
    }
    const pcgDiffSeason = Math.abs(nrlHomeSeasonStats.avgPointsAgainst - nrlAwaySeasonStats.avgPointsAgainst);
    if (pcgDiffSeason >= 3) {
      const leader = nrlHomeSeasonStats.avgPointsAgainst < nrlAwaySeasonStats.avgPointsAgainst ? homeTeam.name : awayTeam.name;
      hooks.push(`🛡️ Season defence: ${homeTeam.name} conceding ${nrlHomeSeasonStats.avgPointsAgainst} pts/game vs ${awayTeam.name} ${nrlAwaySeasonStats.avgPointsAgainst} pts/game — ${leader}'s line speed and edge defence have held up better.`);
    }
    // Home-fortress / road-warrior split
    if (nrlHomeSeasonStats.homeGames >= 2 && nrlAwaySeasonStats.awayGames >= 2) {
      hooks.push(`🏟️ Venue splits: ${homeTeam.name} ${nrlHomeSeasonStats.homeWinPct}% at home (${nrlHomeSeasonStats.homeGames} games) vs ${awayTeam.name} ${nrlAwaySeasonStats.awayWinPct}% on the road (${nrlAwaySeasonStats.awayGames} games).`);
    }
  } else if (nrlHomeSeasonStats || nrlAwaySeasonStats) {
    const s = nrlHomeSeasonStats ?? nrlAwaySeasonStats!;
    const tn = nrlHomeSeasonStats ? homeTeam.name : awayTeam.name;
    hooks.push(`📊 Season form: ${tn} averaging ${s.avgPointsFor} for / ${s.avgPointsAgainst} against per game (${s.wins}-${s.losses}${s.draws > 0 ? `-${s.draws}` : ''}, ${s.winPct}% win rate).`);
  }

  // Recent-DB form hooks (last-5)
  if (homeForm.gp > 0 && awayForm.gp > 0) {
    hooks.push(`📋 Recent record (last ${homeForm.gp}/${awayForm.gp}): ${homeTeam.name} ${homeForm.record} vs ${awayTeam.name} ${awayForm.record}.`);
  } else if (homeForm.gp > 0) {
    hooks.push(`📋 Recent record (last ${homeForm.gp}): ${homeTeam.name} ${homeForm.record}.`);
  } else if (awayForm.gp > 0) {
    hooks.push(`📋 Recent record (last ${awayForm.gp}): ${awayTeam.name} ${awayForm.record}.`);
  }
  if (homeForm.ppg != null && awayForm.ppg != null) {
    const ppgDiff = Math.abs(homeForm.ppg - awayForm.ppg);
    if (ppgDiff > 4) {
      const ppgLeader = homeForm.ppg > awayForm.ppg ? homeTeam.name : awayTeam.name;
      hooks.push(`⚡ Attack form (last 5): ${homeTeam.name} averaging ${fmtPpg(homeForm.ppg)} pts/game vs ${awayTeam.name} ${fmtPpg(awayForm.ppg)} — ${ppgLeader} have been the more productive scoring unit recently.`);
    }
  }
  if (homeForm.pcg != null && awayForm.pcg != null) {
    const pcgDiff = Math.abs(homeForm.pcg - awayForm.pcg);
    if (pcgDiff > 4) {
      const pcgLeader = homeForm.pcg < awayForm.pcg ? homeTeam.name : awayTeam.name;
      hooks.push(`🛡️ Defence form (last 5): ${homeTeam.name} conceding ${fmtPpg(homeForm.pcg)} pts/game vs ${awayTeam.name} ${fmtPpg(awayForm.pcg)} — ${pcgLeader}'s edge defence and goal-line scramble has been the more reliable unit.`);
    }
  }

  // H2H hook — cite real recent meeting scoreboards when we have them
  if (nrlH2H && nrlH2H.totalMeetings >= 2) {
    const lead = nrlH2H.team1Wins > nrlH2H.team2Wins ? homeTeam.name : nrlH2H.team2Wins > nrlH2H.team1Wins ? awayTeam.name : null;
    const recent = nrlH2H.recentMeetings[0];
    let h2hLine = `🤝 H2H (last 3 seasons, ${nrlH2H.totalMeetings} meetings): ${homeTeam.name} ${nrlH2H.team1Wins}W, ${awayTeam.name} ${nrlH2H.team2Wins}W${nrlH2H.draws > 0 ? `, ${nrlH2H.draws} draws` : ''}`;
    if (lead) h2hLine += ` — ${lead} have held the head-to-head edge`;
    if (nrlH2H.team1AvgScore != null && nrlH2H.team2AvgScore != null) {
      h2hLine += ` (avg score ${nrlH2H.team1AvgScore}-${nrlH2H.team2AvgScore})`;
    }
    if (recent) {
      const dt = new Date(recent.date).toLocaleDateString('en-AU', { month: 'short', day: 'numeric', year: 'numeric' });
      h2hLine += `. Last meeting (${dt}): ${recent.homeTeam} ${recent.homeScore} — ${recent.awayTeam} ${recent.awayScore}.`;
    } else {
      h2hLine += '.';
    }
    hooks.push(h2hLine);
  }

  if (Math.abs(homeFormScore - awayFormScore) > 20 && (homeForm.gp === 0 || awayForm.gp === 0)) {
    const formLeader = homeFormScore > awayFormScore ? homeTeam.name : awayTeam.name;
    hooks.push(`📈 Form: ${homeTeam.name} in ${ratingMagnitude(homeFormScore)} form vs ${awayTeam.name} in ${ratingMagnitude(awayFormScore)} form — ${formLeader} carries the better recent run.`);
  }
  if (homeInjury < 80) hooks.push(`🩼 ${homeTeam.name} squad: missing key starters from their 17 — forward-pack rotation and halves combination both affected.`);
  if (awayInjury < 80) hooks.push(`🩼 ${awayTeam.name} squad: missing key starters from their 17 — forward-pack rotation and halves combination both affected.`);
  const hooksBlock = hooks.length > 0 ? hooks.join('\n') : '• Limited differentiating data — build your analysis from the Elo, recent record, and ratings above.';

  const homeFormLine = homeForm.gp > 0
    ? `  Last ${homeForm.gp}: ${homeForm.record} | ${fmtPpg(homeForm.ppg)} pts scored / ${fmtPpg(homeForm.pcg)} pts conceded per game`
    : '  Last 5: no completed NRL matches available for this team';
  const awayFormLine = awayForm.gp > 0
    ? `  Last ${awayForm.gp}: ${awayForm.record} | ${fmtPpg(awayForm.ppg)} pts scored / ${fmtPpg(awayForm.pcg)} pts conceded per game`
    : '  Last 5: no completed NRL matches available for this team';

  // Ladder + season-averages block (uses live NRL standings derived from completed fixtures)
  const fmtStanding = (s: typeof homeStanding, teamName: string) =>
    s
      ? `  ${teamName}: ${s.rank}${ordinalSuffix(s.rank)} on the ladder (${s.wins}-${s.losses}${s.draws > 0 ? `-${s.draws}` : ''}, ${s.points} comp pts, ${s.percentage.toFixed(1)}% for/against, ${s.forPerGame} pts for / ${s.againstPerGame} pts against per game over ${s.played} games)`
      : `  ${teamName}: ladder position unavailable`;
  const fmtSeasonStats = (s: typeof nrlHomeSeasonStats, teamName: string) =>
    s
      ? `  ${teamName}: ${s.gamesPlayed} games | ${s.wins}-${s.losses}${s.draws > 0 ? `-${s.draws}` : ''} (${s.winPct}% win) | ${s.avgPointsFor} pts for / ${s.avgPointsAgainst} pts against per game (${s.pointsDiffPerGame >= 0 ? '+' : ''}${s.pointsDiffPerGame} diff) | Home ${s.homeWinPct}% (${s.homeGames}G) | Away ${s.awayWinPct}% (${s.awayGames}G)`
      : `  ${teamName}: NRL season averages unavailable`;
  const ladderBlock = `LADDER STANDINGS (${match.startTime.getFullYear()} season, derived from completed fixtures):
${fmtStanding(homeStanding, homeTeam.name)}
${fmtStanding(awayStanding, awayTeam.name)}`;
  const seasonAveragesBlock = (nrlHomeSeasonStats || nrlAwaySeasonStats) ? `\nSEASON AVERAGES (NRL.com — current ${match.startTime.getFullYear()} season to date):
${fmtSeasonStats(nrlHomeSeasonStats, homeTeam.name)}
${fmtSeasonStats(nrlAwaySeasonStats, awayTeam.name)}\n` : '';

  // H2H block (real scoreboards from last 3 NRL seasons)
  let h2hBlock = '';
  if (nrlH2H && nrlH2H.totalMeetings > 0) {
    const lines: string[] = [];
    lines.push(`HEAD-TO-HEAD (last 3 NRL seasons, ${nrlH2H.totalMeetings} meetings): ${homeTeam.name} ${nrlH2H.team1Wins}W, ${awayTeam.name} ${nrlH2H.team2Wins}W${nrlH2H.draws > 0 ? `, ${nrlH2H.draws} draws` : ''}${nrlH2H.team1AvgScore != null && nrlH2H.team2AvgScore != null ? ` | avg score ${homeTeam.name} ${nrlH2H.team1AvgScore} vs ${awayTeam.name} ${nrlH2H.team2AvgScore}` : ''}`);
    if (nrlH2H.recentMeetings.length > 0) {
      lines.push('  Recent meetings:');
      for (const m of nrlH2H.recentMeetings) {
        const dt = new Date(m.date).toLocaleDateString('en-AU', { month: 'short', day: 'numeric', year: 'numeric' });
        lines.push(`    • ${dt} (Season ${m.season}): ${m.homeTeam} ${m.homeScore} — ${m.awayTeam} ${m.awayScore}`);
      }
    }
    h2hBlock = '\n' + lines.join('\n') + '\n';
  } else {
    h2hBlock = '\nHEAD-TO-HEAD: No completed NRL meetings in the last 3 seasons.\n';
  }

  return `
=================================================================
NRL ANALYTICS ENGINE — ${homeTeam.name.toUpperCase()} vs ${awayTeam.name.toUpperCase()}
=================================================================

METHODOLOGY WEIGHTS (NRL-specific):
  • Elo Rating Differential ...... 40%
  • Recent Form (last 5 games) ... 25%
  • Injury Impact ................. 20%
  • Home Ground Advantage .......... 10%
  • Head-to-Head History ............ 5%

ELO RATINGS (current):
  ${homeTeam.name}: ${homeElo.toFixed(0)} | ${awayTeam.name}: ${awayElo.toFixed(0)}
  Differential: ${eloDiff >= 0 ? '+' : ''}${eloDiff.toFixed(0)} pts favour ${eloDiff >= 0 ? homeTeam.name : awayTeam.name}

${ladderBlock}
${seasonAveragesBlock}${h2hBlock}
TEAM ANALYTICS BREAKDOWN:
${homeTeam.name} (HOME):
- Elo Rating: ${homeElo.toFixed(0)} (league avg: 1500, elite: 1600+)
- Offensive Rating: ${homeAtk.toFixed(1)}/100 (${ratingMagnitude(homeAtk)})
- Defensive Rating: ${homeDef.toFixed(1)}/100 (${ratingMagnitude(homeDef)})
- Recent Form Score: ${homeFormScore.toFixed(1)}/100 (${ratingMagnitude(homeFormScore)})
- Recent NRL form (last 5):
${homeFormLine}
- Injury Impact: ${homeInjury.toFixed(1)}/100 (100=full-strength 17)
- Home Advantage: +${homeAdv} points

${awayTeam.name} (AWAY):
- Elo Rating: ${awayElo.toFixed(0)} (league avg: 1500, elite: 1600+)
- Offensive Rating: ${awayAtk.toFixed(1)}/100 (${ratingMagnitude(awayAtk)})
- Defensive Rating: ${awayDef.toFixed(1)}/100 (${ratingMagnitude(awayDef)})
- Recent Form Score: ${awayFormScore.toFixed(1)}/100 (${ratingMagnitude(awayFormScore)})
- Recent NRL form (last 5):
${awayFormLine}
- Injury Impact: ${awayInjury.toFixed(1)}/100 (100=full-strength 17)

PROJECTED SCORES:
  ${homeTeam.name}: ${homeProjScore ?? 'N/A'} | ${awayTeam.name}: ${awayProjScore ?? 'N/A'}
  Projected margin: ${projectedMargin} pts${projectedMargin !== 'N/A' ? ` favour ${parseFloat(projectedMargin) >= 0 ? homeTeam.name : awayTeam.name}` : ''}
  Analytics confidence: ${confidencePct != null ? `${confidencePct}%` : 'N/A'}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📌 STORY HOOKS (USE THESE — do not invent alternatives):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
These are the pre-computed facts you MUST reference in your Edge and Key Metrics.
Pick the 2-3 most decisive ones and build your narrative around them.
${hooksBlock}

NRL-SPECIFIC RULES REMINDER:
  • A draw is possible after golden point but rare — only mention it if the projected margin is < 2 pts.
  • Score format: e.g. "Broncos 28 — Cowboys 18" (whole points; no goals.behinds, no PPG).
  • Margin >18 pts = comfortable, 8-18 pts = competitive, <8 pts = tight one-score game.
  • Legitimate NRL position groupings: edge defence / middle forwards / halves combination / fullback / hooker / outside backs.
  • Legitimate NRL terminology: tries, try assists, completion rate, field position, metres / post-contact metres, line breaks, tackle busts. Use these only when the data above supports them.
${hasOdds ? '\nBetting market odds are provided below for comparison ONLY — do not weight them over the analytics.' : '\nNo betting odds available for NRL — prediction is purely analytics-driven.'}
=================================================================
`;
}

/**
 * Pull recent box-score player names for a team, deduplicated, restricted to
 * players who actually appeared in the most recent N games for that team.
 *
 * Used as the per-league plug point for the verifiedPlayerPool in leagues
 * that don't have a live web roster fetcher (NRL today; AFL / NFL / NHL / MLB
 * follow-on tasks). Filtering to recent appearances ensures the pool reflects
 * the active squad — not retired or transferred players still sitting in
 * historical playerGameStats rows — so the validator doesn't reject names
 * the LLM would otherwise reasonably cite.
 *
 * Returns the shape `buildKnownPlayerMap.boxScoreHome / boxScoreAway` accepts.
 */
async function getRecentBoxScorePlayers(
  teamId: string,
  recentGames: number = 6,
  minAppearances: number = 1,
): Promise<{ teamId: string; playerName: string }[]> {
  // Order by match.startTime — NOT by playerGameStats.id, which is a random
  // UUID (gen_random_uuid()) and therefore non-chronological. Joining keeps
  // recency well-defined regardless of when the row was backfilled.
  const rows = await db
    .select({
      playerName: playerGameStats.playerName,
      matchId: playerGameStats.matchId,
      startTime: matches.startTime,
    })
    .from(playerGameStats)
    .innerJoin(matches, eq(matches.id, playerGameStats.matchId))
    .where(eq(playerGameStats.teamId, teamId))
    .orderBy(desc(matches.startTime))
    .limit(400);
  if (rows.length === 0) return [];

  // Identify the most recent N distinct match ids in chronological order.
  const seenMatchIds: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!seen.has(r.matchId)) {
      seen.add(r.matchId);
      seenMatchIds.push(r.matchId);
      if (seenMatchIds.length >= recentGames) break;
    }
  }
  const recentMatchSet = new Set(seenMatchIds);

  // Tally appearances per DISTINCT (player, match) within the recent-match
  // window — guards against duplicate rows inflating the count when
  // minAppearances > 1.
  const seenPlayerMatch = new Set<string>();
  const appearancesByPlayer = new Map<string, number>();
  for (const r of rows) {
    if (!recentMatchSet.has(r.matchId)) continue;
    const key = `${r.playerName}::${r.matchId}`;
    if (seenPlayerMatch.has(key)) continue;
    seenPlayerMatch.add(key);
    appearancesByPlayer.set(r.playerName, (appearancesByPlayer.get(r.playerName) ?? 0) + 1);
  }

  return Array.from(appearancesByPlayer.entries())
    .filter(([, n]) => n >= minAppearances)
    .map(([playerName]) => ({ teamId, playerName }));
}

async function generatePredictionWithGroq(context: PredictionContext): Promise<PredictionResult> {
  const { match, homeTeam, awayTeam, spreadPredictionScores } = context;

  console.log(`[PREDICTION ENGINE] Gathering data for ${homeTeam.name} vs ${awayTeam.name}`);
  console.log(`[PREDICTION ENGINE] Match: ${match.id}, League: ${match.league}, Time: ${match.startTime.toISOString()}`);

  // Map league to odds API sport key and display name
  const getSportConfig = (league: string) => {
    switch (league) {
      case 'NBA': return { oddsKey: 'basketball_nba' as const, displayName: 'NBA' };
      case 'EPL': return { oddsKey: 'soccer_epl' as const, displayName: 'EPL' };
      case 'NFL': return { oddsKey: 'americanfootball_nfl' as const, displayName: 'NFL' };
      case 'MLB': return { oddsKey: 'baseball_mlb' as const, displayName: 'MLB' };
      case 'LA_LIGA': return { oddsKey: 'soccer_spain_la_liga' as const, displayName: 'La Liga' };
      case 'BUNDESLIGA': return { oddsKey: 'soccer_germany_bundesliga' as const, displayName: 'Bundesliga' };
      case 'MLS': return { oddsKey: 'soccer_usa_mls' as const, displayName: 'MLS' };
      case 'NHL': return { oddsKey: 'icehockey_nhl' as const, displayName: 'NHL' };
      default: return { oddsKey: 'basketball_nba' as const, displayName: league };
    }
  };
  
  const sportConfig = getSportConfig(match.league);
  const sportName = sportConfig.displayName;

  // Fetch injury data by sport
  let injuryData: InjuryReport[] = [];
  
  if (match.league === 'NBA') {
    injuryData = await getESPNInjuries(homeTeam.name, awayTeam.name);
  } else if (isSoccerLeague(match.league)) {
    // All soccer leagues reuse the EPL ESPN injury format
    try {
      const soccerInjuries = await getEPLInjuries(homeTeam.name, awayTeam.name);
      injuryData = soccerInjuries.map(inj => ({
        playerName: inj.player,
        status: inj.type,
        description: inj.status,
        date: new Date().toISOString(),
        teamName: inj.team,
      }));
    } catch (_e) {
      injuryData = [];
    }
  } else if (match.league === 'NFL') {
    // NFL uses ESPN NFL injuries
    const nflInjuries = await getNFLInjuries(homeTeam.name, awayTeam.name);
    injuryData = nflInjuries.map(inj => ({
      playerName: inj.playerName,
      status: inj.status,
      description: inj.description,
      date: inj.date || new Date().toISOString(),
      teamName: inj.teamName,
    }));
  } else if (match.league === 'MLB') {
    // MLB uses official MLB Stats API
    const mlbInjuries = await getMLBInjuries(homeTeam.name, awayTeam.name);
    injuryData = mlbInjuries.map(inj => ({
      playerName: inj.playerName,
      status: inj.status,
      description: inj.description,
      date: inj.date || new Date().toISOString(),
      teamName: inj.teamName,
    }));
  }
  
  // Filter out G-League / two-way / inactive-list players who don't impact the
  // active rotation. Same heuristic used by getCriticalInjuries.
  if (match.league === 'NBA' && injuryData.length > 0) {
    const beforeCount = injuryData.length;
    injuryData = injuryData.filter(i => !isLikelyNonRotationPlayer(i));
    if (injuryData.length < beforeCount) {
      console.log(`[PREDICTION ENGINE] Filtered ${beforeCount - injuryData.length} non-rotation/G-League players from injury list`);
    }
  }

  console.log(`[PREDICTION ENGINE] Found ${injuryData.length} injuries for ${match.league} match`);
  
  // Check if game is within 2 hours - fetch breaking news if so
  const timeUntilGame = match.startTime.getTime() - Date.now();
  const hoursUntilGame = timeUntilGame / (1000 * 60 * 60);
  const isGameSoon = hoursUntilGame > 0 && hoursUntilGame <= 2;
  
  // Helper to get roster by sport
  const getRosterForSport = async (teamName: string, league: string, limit: number = 5): Promise<string> => {
    switch (league) {
      case 'NBA': return getTeamTopPlayersBasketball(teamName, limit);
      case 'EPL': return getTeamTopPlayersFootball(teamName, limit);
      case 'NFL': return getTeamTopPlayersNFL(teamName, limit);
      case 'MLB': return getTeamTopPlayersMLB(teamName, limit);
      case 'NHL': return getTeamTopPlayersNHL(teamName, limit);
      default: return Promise.resolve('');
    }
  };
  
  const [oddsData, homeTeamInfo, awayTeamInfo, newsArticles, historicalMatchups, homeRoster, awayRoster, homeFormNews, awayFormNews, breakingNews, espnHomeTeamInfo, espnAwayTeamInfo, espnGameSummary, nflHomeStats, nflAwayStats, nflH2H, homeXGForm, awayXGForm, nbaHomeAdvanced, nbaAwayAdvanced, nflHomeAdvanced, nflAwayAdvanced, mlbHomeAdvanced, mlbAwayAdvanced, aflTips, aflStandings, aflH2H, aflHomeForm, aflAwayForm, nrlHomeForm, nrlAwayForm, aflHomeSeasonAvgs, aflAwaySeasonAvgs, nhlHomeAdvanced, nhlAwayAdvanced, aflHomePlayerStats, aflAwayPlayerStats, mlbGamePitchers, mlsHomeStats, mlsAwayStats, soccerHomeVenueRecord, soccerAwayVenueRecord, fbrefMatchStats, nrlStandings, nrlHomeSeasonStats, nrlAwaySeasonStats, nrlH2H, nbaStandings, nbaHomeSeasonStats, nbaAwaySeasonStats, nbaH2H, nbaHomeRecentForm, nbaAwayRecentForm] = await Promise.all([
    // Odds - only fetch for NBA/EPL (Odds API key needs renewal for other sports)
    (match.league === 'NBA' || match.league === 'EPL') 
      ? getOddsForMatch(match.league === 'NBA' ? 'basketball_nba' : 'soccer_epl', homeTeam.name, awayTeam.name) 
      : Promise.resolve(null),
    // Team info - NBA uses ESPN schedule-derived stats
    match.league === 'NBA' ? getNBATeamInfo(homeTeam.name) : Promise.resolve(null),
    match.league === 'NBA' ? getNBATeamInfo(awayTeam.name) : Promise.resolve(null),
    // News search for all sports
    searchMatchNews(homeTeam.name, awayTeam.name, sportName as 'NBA' | 'EPL' | 'NFL' | 'MLB'),
    getHistoricalMatchups(storage, match.homeTeamId, match.awayTeamId, match.sport, match.league, 5),
    // Rosters by sport
    getRosterForSport(homeTeam.name, match.league, 12),
    getRosterForSport(awayTeam.name, match.league, 12),
    searchTeamForm(homeTeam.name, sportName as 'NBA' | 'EPL' | 'NFL' | 'MLB'),
    searchTeamForm(awayTeam.name, sportName as 'NBA' | 'EPL' | 'NFL' | 'MLB'),
    isGameSoon ? searchBreakingNews(homeTeam.name, awayTeam.name, sportName as 'NBA' | 'EPL' | 'NFL' | 'MLB') : Promise.resolve([]),
    // ESPN team info for applicable sports
    match.league === 'NBA' 
      ? fetchNBATeamInfo(homeTeam.abbreviation || homeTeam.shortCode) 
      : match.league === 'EPL' && homeTeam.espnTeamId 
        ? fetchEPLTeamInfo(homeTeam.espnTeamId) 
        : match.league === 'MLB' && MLB_TEAM_ABBR_MAP[homeTeam.name]
          ? fetchMLBTeamInfo(MLB_TEAM_ABBR_MAP[homeTeam.name])
          : Promise.resolve(null),
    match.league === 'NBA' 
      ? fetchNBATeamInfo(awayTeam.abbreviation || awayTeam.shortCode) 
      : match.league === 'EPL' && awayTeam.espnTeamId 
        ? fetchEPLTeamInfo(awayTeam.espnTeamId) 
        : match.league === 'MLB' && MLB_TEAM_ABBR_MAP[awayTeam.name]
          ? fetchMLBTeamInfo(MLB_TEAM_ABBR_MAP[awayTeam.name])
          : Promise.resolve(null),
    match.externalId && (match.league === 'NBA' || match.league === 'EPL')
      ? (match.league === 'NBA' ? fetchNBAGameSummary(match.externalId) : fetchEPLGameSummary(match.externalId)) 
      : Promise.resolve(null),
    // NFL-specific data from ESPN schedule
    match.league === 'NFL' ? getNFLTeamStats(homeTeam.name) : Promise.resolve(null),
    match.league === 'NFL' ? getNFLTeamStats(awayTeam.name) : Promise.resolve(null),
    match.league === 'NFL' ? getNFLH2H(homeTeam.name, awayTeam.name) : Promise.resolve(null),
    // Soccer xG form data from Understat (EPL — gold-standard expected goals)
    match.league === 'EPL' ? getTeamXGForm(homeTeam.name, 5) : Promise.resolve(null),
    match.league === 'EPL' ? getTeamXGForm(awayTeam.name, 5) : Promise.resolve(null),
    // NBA advanced stats from ESPN (TS%, AST/TOV, PPG, defensive metrics)
    match.league === 'NBA' ? getNBAAdvancedStats(homeTeam.name) : Promise.resolve(null),
    match.league === 'NBA' ? getNBAAdvancedStats(awayTeam.name) : Promise.resolve(null),
    // NFL advanced stats from ESPN (PPG, 3rd down %, turnover diff, yards/game)
    match.league === 'NFL' ? getNFLAdvancedStats(homeTeam.name) : Promise.resolve(null),
    match.league === 'NFL' ? getNFLAdvancedStats(awayTeam.name) : Promise.resolve(null),
    // MLB advanced stats from Baseball Savant (pitcher xERA, batter xwOBA, barrel rate)
    match.league === 'MLB' ? getBaseballSavantStats(homeTeam.name) : Promise.resolve(null),
    match.league === 'MLB' ? getBaseballSavantStats(awayTeam.name) : Promise.resolve(null),
    // AFL: Squiggle consensus tips for this game (round derived from startTime proximity)
    match.league === 'AFL' ? (async () => {
      const year = match.startTime.getFullYear();
      // Locate the squiggle game record to get the round number, then fetch tips
      try {
        const { getAFLGames } = await import('./services/squiggle-api');
        const allGames = await getAFLGames(year);
        const homeLast = homeTeam.name.split(' ').pop()?.toLowerCase() ?? '';
        const awayLast = awayTeam.name.split(' ').pop()?.toLowerCase() ?? '';
        const squiggleGame = allGames.find(g => {
          if (!g.hteam || !g.ateam) return false;
          const hLower = g.hteam.toLowerCase();
          const aLower = g.ateam.toLowerCase();
          const teamsMatch =
            (hLower.includes(homeLast) || homeTeam.name.toLowerCase().includes(hLower)) &&
            (aLower.includes(awayLast) || awayTeam.name.toLowerCase().includes(aLower));
          const dateMatch = Math.abs(new Date(g.date).getTime() - match.startTime.getTime()) < 4 * 24 * 60 * 60 * 1000;
          return teamsMatch && dateMatch;
        });
        if (!squiggleGame) {
          console.log(`[AFL-TIPS] No Squiggle game found for ${homeTeam.name} vs ${awayTeam.name} on ${match.startTime.toISOString().split('T')[0]} (year=${year})`);
          return null;
        }
        console.log(`[AFL-TIPS] Squiggle game matched: ${squiggleGame.hteam} vs ${squiggleGame.ateam} round=${squiggleGame.round} (${squiggleGame.date})`);
        return getAFLGameTips(year, squiggleGame.round, homeTeam.name, awayTeam.name);
      } catch { return null; }
    })() : Promise.resolve(null),
    // AFL: current season ladder standings for context
    match.league === 'AFL' ? getAFLStandings(match.startTime.getFullYear()) : Promise.resolve([]),
    // AFL: H2H record for last 3 seasons
    match.league === 'AFL' ? getAFLH2H(homeTeam.name, awayTeam.name, 3) : Promise.resolve(null),
    // AFL: recent form (last 5 completed matches per team from database)
    match.league === 'AFL' ? getEPLRecentMatches(storage, homeTeam.id, homeTeam.name, 5, 'AFL') : Promise.resolve([]),
    match.league === 'AFL' ? getEPLRecentMatches(storage, awayTeam.id, awayTeam.name, 5, 'AFL') : Promise.resolve([]),
    // NRL: recent form (last 5 completed matches per team) — used for W-L, PPG, PCG hooks.
    // Sourced from live NRL.com fixtures via nrl-stats so the prompt cites the
    // same scoreboards that drive the ladder/season-averages blocks. Falls back
    // to the DB-derived form if the live source is empty (preseason / cold cache).
    match.league === 'NRL' ? (async () => {
      try {
        const { getNRLRecentForm } = await import('./services/nrl-stats');
        const live = await getNRLRecentForm(homeTeam.name, match.startTime.getFullYear(), 5);
        if (live.length > 0) return live;
        return await getEPLRecentMatches(storage, homeTeam.id, homeTeam.name, 5, 'NRL');
      } catch {
        return getEPLRecentMatches(storage, homeTeam.id, homeTeam.name, 5, 'NRL');
      }
    })() : Promise.resolve([]),
    match.league === 'NRL' ? (async () => {
      try {
        const { getNRLRecentForm } = await import('./services/nrl-stats');
        const live = await getNRLRecentForm(awayTeam.name, match.startTime.getFullYear(), 5);
        if (live.length > 0) return live;
        return await getEPLRecentMatches(storage, awayTeam.id, awayTeam.name, 5, 'NRL');
      } catch {
        return getEPLRecentMatches(storage, awayTeam.id, awayTeam.name, 5, 'NRL');
      }
    })() : Promise.resolve([]),
    // AFL: season averages from afltables.com (goals for/against, win%, avg points)
    match.league === 'AFL' ? (async () => {
      try {
        const { getAFLTeamSeasonAverages } = await import('./services/afltables');
        return await getAFLTeamSeasonAverages(homeTeam.name, match.startTime.getFullYear());
      } catch { return null; }
    })() : Promise.resolve(null),
    match.league === 'AFL' ? (async () => {
      try {
        const { getAFLTeamSeasonAverages } = await import('./services/afltables');
        return await getAFLTeamSeasonAverages(awayTeam.name, match.startTime.getFullYear());
      } catch { return null; }
    })() : Promise.resolve(null),
    // NHL advanced stats from official NHL Stats REST API (GPG, GAPG, PP%, PK%, shots, save%)
    match.league === 'NHL' ? getNHLAdvancedStats(homeTeam.name) : Promise.resolve(null),
    match.league === 'NHL' ? getNHLAdvancedStats(awayTeam.name) : Promise.resolve(null),
    // AFL: player season averages (top forward goals/game, ruckman hitouts, midfielder disposals)
    match.league === 'AFL' ? (async () => {
      try {
        const { getAFLTeamPlayerSeasonStats } = await import('./services/afltables');
        return await getAFLTeamPlayerSeasonStats(homeTeam.name, match.startTime.getFullYear(), 8);
      } catch { return []; }
    })() : Promise.resolve([]),
    match.league === 'AFL' ? (async () => {
      try {
        const { getAFLTeamPlayerSeasonStats } = await import('./services/afltables');
        return await getAFLTeamPlayerSeasonStats(awayTeam.name, match.startTime.getFullYear(), 8);
      } catch { return []; }
    })() : Promise.resolve([]),
    // MLB: probable starters + season stats (ERA, WHIP, W-L, K)
    match.league === 'MLB' ? getMLBGamePitchers(homeTeam.name, awayTeam.name, match.startTime) : Promise.resolve(null),
    // Soccer (all 5 leagues): ESPN-based xG proxy + possession + pressing stats
    // MLS uses hardcoded ESPN IDs; EPL/La Liga/Bundesliga/UCL use dynamic ESPN team search.
    // For EPL, this supplements Understat xG with possession%.
    (match.league === 'EPL')
      ? getSoccerTeamStats(homeTeam.name, match.league)
      : Promise.resolve(null),
    (match.league === 'EPL')
      ? getSoccerTeamStats(awayTeam.name, match.league)
      : Promise.resolve(null),
    // Soccer home fortress: DB-sourced home W/D/L + avg goals
    (match.league === 'EPL')
      ? getTeamVenueRecord(homeTeam.id, match.league, 'home', 10)
      : Promise.resolve(null),
    (match.league === 'EPL')
      ? getTeamVenueRecord(awayTeam.id, match.league, 'away', 10)
      : Promise.resolve(null),
    // FBref advanced squad stats: npxG, xA, progressive carries/passes, PPDA pressing intensity
    // Only EPL is supported in the current platform scope.
    (match.league === 'EPL')
      ? getFBrefMatchStats(homeTeam.name, awayTeam.name, match.league).catch(() => null)
      : Promise.resolve(null),
    // NRL: ladder standings derived from completed fixtures (current season).
    // Used by the NRL guidance block to cite real ladder positions and points%.
    match.league === 'NRL' ? (async () => {
      try {
        const { getNRLStandings } = await import('./services/nrl-stats');
        return await getNRLStandings(match.startTime.getFullYear());
      } catch { return []; }
    })() : Promise.resolve([]),
    // NRL: per-team season averages (PPG for/against, win%, home/away splits)
    match.league === 'NRL' ? (async () => {
      try {
        const { getNRLTeamSeasonStats } = await import('./services/nrl-stats');
        return await getNRLTeamSeasonStats(homeTeam.name, match.startTime.getFullYear());
      } catch { return null; }
    })() : Promise.resolve(null),
    match.league === 'NRL' ? (async () => {
      try {
        const { getNRLTeamSeasonStats } = await import('./services/nrl-stats');
        return await getNRLTeamSeasonStats(awayTeam.name, match.startTime.getFullYear());
      } catch { return null; }
    })() : Promise.resolve(null),
    // NRL: head-to-head over the last 3 seasons (counts + recent meeting scoreboards)
    match.league === 'NRL' ? (async () => {
      try {
        const { getNRLH2H } = await import('./services/nrl-stats');
        // Anchor the 3-season H2H window to the match's season (not "today")
        // so historical/backfilled predictions get a temporally correct window.
        return await getNRLH2H(homeTeam.name, awayTeam.name, 3, match.startTime.getFullYear());
      } catch { return null; }
    })() : Promise.resolve(null),
    // NBA: live conference standings (one-shot ESPN fetch returns both confs).
    match.league === 'NBA' ? getNBAStandings().catch(() => []) : Promise.resolve([]),
    // NBA: per-team season averages with home/away splits, conf rank, last-10, streak.
    match.league === 'NBA' ? getNBATeamSeasonStats(homeTeam.name).catch(() => null) : Promise.resolve(null),
    match.league === 'NBA' ? getNBATeamSeasonStats(awayTeam.name).catch(() => null) : Promise.resolve(null),
    // NBA: head-to-head over the last 3 seasons (counts + recent meeting scoreboards).
    match.league === 'NBA' ? getNBAH2H(homeTeam.name, awayTeam.name, 3, match.startTime.getFullYear()).catch(() => null) : Promise.resolve(null),
    // NBA: last 5 completed games per team (live ESPN schedule, falls back to DB).
    match.league === 'NBA' ? (async () => {
      try {
        const { getNBARecentMatches } = await import('./services/espn-team-stats');
        const live = await getNBARecentMatches(homeTeam.name, 5);
        if (live.length > 0) return live;
        const db = await getEPLRecentMatches(storage, homeTeam.id, homeTeam.name, 5, 'NBA');
        return db.map(m => ({ homeTeam: m.homeTeam, awayTeam: m.awayTeam, homeScore: Number(m.homeScore), awayScore: Number(m.awayScore), date: m.dateEvent }));
      } catch { return []; }
    })() : Promise.resolve([]),
    match.league === 'NBA' ? (async () => {
      try {
        const { getNBARecentMatches } = await import('./services/espn-team-stats');
        const live = await getNBARecentMatches(awayTeam.name, 5);
        if (live.length > 0) return live;
        const db = await getEPLRecentMatches(storage, awayTeam.id, awayTeam.name, 5, 'NBA');
        return db.map(m => ({ homeTeam: m.homeTeam, awayTeam: m.awayTeam, homeScore: Number(m.homeScore), awayScore: Number(m.awayScore), date: m.dateEvent }));
      } catch { return []; }
    })() : Promise.resolve([]),
  ]);
  
  if (isGameSoon && breakingNews.length > 0) {
    console.log(`[PREDICTION ENGINE] Game is within 2 hours - fetched ${breakingNews.length} breaking news articles`);
  }
  
  // Log NFL-specific data if available
  if (match.league === 'NFL' && (nflHomeStats || nflAwayStats)) {
    console.log(`[PREDICTION ENGINE] NFL team stats loaded from ESPN`);
    if (nflHomeStats) {
      console.log(`[PREDICTION ENGINE] ${nflHomeStats.teamName}: ${nflHomeStats.wins}-${nflHomeStats.losses}-${nflHomeStats.ties} (${(nflHomeStats.winPct * 100).toFixed(1)}%), PF/PA: ${nflHomeStats.pointsFor}/${nflHomeStats.pointsAgainst} (${nflHomeStats.pointDifferential >= 0 ? '+' : ''}${nflHomeStats.pointDifferential})`);
    }
    if (nflAwayStats) {
      console.log(`[PREDICTION ENGINE] ${nflAwayStats.teamName}: ${nflAwayStats.wins}-${nflAwayStats.losses}-${nflAwayStats.ties} (${(nflAwayStats.winPct * 100).toFixed(1)}%), PF/PA: ${nflAwayStats.pointsFor}/${nflAwayStats.pointsAgainst} (${nflAwayStats.pointDifferential >= 0 ? '+' : ''}${nflAwayStats.pointDifferential})`);
    }
    if (nflH2H && (nflH2H.homeWins > 0 || nflH2H.awayWins > 0 || nflH2H.ties > 0)) {
      console.log(`[PREDICTION ENGINE] NFL H2H (last 3 seasons): ${homeTeam.name} ${nflH2H.homeWins}-${nflH2H.awayWins}-${nflH2H.ties} ${awayTeam.name}`);
    }
  }
  
  // Log EPL xG form data if available
  if (match.league === 'EPL') {
    if (homeXGForm) {
      console.log(`[PREDICTION ENGINE] xG ${homeTeam.name}: avg xG ${homeXGForm.avgXG.toFixed(2)}, avg xGA ${homeXGForm.avgXGA.toFixed(2)} (${homeXGForm.matches.length} matches from Understat)`);
    } else {
      console.log(`[PREDICTION ENGINE] xG ${homeTeam.name}: no Understat data available`);
    }
    if (awayXGForm) {
      console.log(`[PREDICTION ENGINE] xG ${awayTeam.name}: avg xG ${awayXGForm.avgXG.toFixed(2)}, avg xGA ${awayXGForm.avgXGA.toFixed(2)} (${awayXGForm.matches.length} matches from Understat)`);
    } else {
      console.log(`[PREDICTION ENGINE] xG ${awayTeam.name}: no Understat data available`);
    }
  }

  // Extract per-team FBref stats from the combined match result
  const fbrefHome: FBrefSquadStats | null = fbrefMatchStats?.home ?? null;
  const fbrefAway: FBrefSquadStats | null = fbrefMatchStats?.away ?? null;
  if (fbrefHome || fbrefAway) {
    console.log(`[PREDICTION ENGINE] FBref data: ${homeTeam.name} npxG/90=${fbrefHome?.npxGPer90?.toFixed(2) ?? 'n/a'} PPDA=${fbrefHome?.ppda?.toFixed(1) ?? 'n/a'} | ${awayTeam.name} npxG/90=${fbrefAway?.npxGPer90?.toFixed(2) ?? 'n/a'} PPDA=${fbrefAway?.ppda?.toFixed(1) ?? 'n/a'}`);
  } else if (match.league === 'EPL') {
    console.log(`[PREDICTION ENGINE] FBref data unavailable for ${homeTeam.name} vs ${awayTeam.name}`);
  }

  // Get team recent results - NBA and NFL use ESPN schedule API, EPL/MLB use database matches
  const getRecentResultsForSport = async (league: string, teamId: string, teamName: string, limit: number = 5) => {
    switch (league) {
      case 'NBA':
        return getNBARecentMatches(teamName, limit);
      case 'NFL':
        return getNFLRecentMatches(teamName, limit);
      default:
        // EPL, MLB, AFL and others use database matches — pass the league so only
        // same-sport matches are returned (avoids EPL hardcode for AFL teams)
        return getEPLRecentMatches(storage, teamId, teamName, limit, league);
    }
  };
  
  const [homeRecentResults, awayRecentResults] = await Promise.all([
    getRecentResultsForSport(match.league, homeTeam.id, homeTeam.name, 5),
    getRecentResultsForSport(match.league, awayTeam.id, awayTeam.name, 5),
  ]);
  
  // Extract player names from roster for player-specific news searches
  // Roster format is lines like "- Guard: Stephen Curry (#30)"
  const extractPlayerNames = (rosterText: string, limit: number = 3): string[] => {
    if (!rosterText) return [];
    const lines = rosterText.split('\n');
    const playerNames: string[] = [];
    
    for (const line of lines) {
      if (playerNames.length >= limit) break;
      // Match pattern like "- Guard: Stephen Curry (#30)"
      const match = line.match(/- (?:Guard|Forward|Center|Midfielder|Defender|Goalkeeper):\s+([^(]+)\s*\(/i);
      if (match && match[1]) {
        playerNames.push(match[1].trim());
      }
    }
    
    return playerNames;
  };
  
  const homePlayerNames = extractPlayerNames(homeRoster as string, 3);
  const awayPlayerNames = extractPlayerNames(awayRoster as string, 3);
  
  // Fetch player-specific news for key players (top 3 per team) - NBA only for now
  let playerNews: any[] = [];
  if (match.league === 'NBA') {
    const playerNewsPromises = [
      ...homePlayerNames.map(name => searchPlayerNews(name, homeTeam.name, 'NBA' as const)),
      ...awayPlayerNames.map(name => searchPlayerNews(name, awayTeam.name, 'NBA' as const)),
    ];
    
    const allPlayerNews = await Promise.all(playerNewsPromises);
    playerNews = allPlayerNews.flat();
    
    if (playerNews.length > 0) {
      console.log(`[PREDICTION ENGINE] Fetched ${playerNews.length} player-specific news articles for ${homePlayerNames.concat(awayPlayerNames).join(', ')}`);
    }
  }

  // PLAYER PROP SIGNALS — NBA only, fetched before the LLM call
  let propSignals: PropSignalsResult | null = null;
  if (match.league === 'NBA') {
    try {
      propSignals = await getPlayerPropSignals(
        homeTeam.id,
        awayTeam.id,
        homeTeam.name,
        awayTeam.name,
        new Date(match.startTime)
      );
      if (propSignals.activeSignals.length > 0) {
        console.log(`[PROP-PATTERNS] ${propSignals.activeSignals.length} active player signals for ${homeTeam.name} vs ${awayTeam.name}: ${propSignals.activeSignals.map(s => `${s.playerName}(${s.patternType})`).join(', ')}`);
      } else {
        console.log(`[PROP-PATTERNS] No significant player patterns found (insufficient box score history)`);
      }
    } catch (err) {
      console.error('[PROP-PATTERNS] Non-fatal error fetching prop signals:', err);
    }
  }

  // Historical odds - only for NBA/EPL
  const historicalOdds = oddsData && (match.league === 'NBA' || match.league === 'EPL')
    ? await getHistoricalOdds(match.league === 'NBA' ? 'basketball_nba' : 'soccer_epl', homeTeam.name, awayTeam.name) 
    : [];
  const lineMovement = analyzeLineMovement(historicalOdds);
  const newsSummary = summarizeNews(newsArticles);
  
  // Convert match results to form strings (W-L-D) for display
  const convertMatchesToForm = (matches: any[], teamName: string): string[] => {
    if (!matches || matches.length === 0) return [];
    // If already strings (unlikely now), return as-is
    if (typeof matches[0] === 'string') return matches;
    // Convert match objects to W/L/D
    return matches.map(match => {
      const teamScore = match.homeTeam === teamName 
        ? parseInt(match.homeScore) 
        : parseInt(match.awayScore);
      const oppScore = match.homeTeam === teamName 
        ? parseInt(match.awayScore) 
        : parseInt(match.homeScore);
      if (teamScore > oppScore) return 'W';
      if (teamScore < oppScore) return 'L';
      return 'D';
    });
  };
  
  const homeFormDisplay = convertMatchesToForm(homeRecentResults, homeTeam.name);
  const awayFormDisplay = convertMatchesToForm(awayRecentResults, awayTeam.name);

  // DATA QUALITY CHECK - Require minimum data to make meaningful predictions
  // All sports: prefer recent game results; fall back to ESPN standings/record when unavailable (e.g. Opening Day)
  // Odds are optional (0% weight in analytics) but shown for transparency when available
  const hasOdds = !!(oddsData && oddsData.bookmakers.length > 0);
  
  // All sports can use ESPN team info as fallback since it includes standings/record
  const hasEspnHomeData = !!(espnHomeTeamInfo?.team?.standingSummary || espnHomeTeamInfo?.team?.record);
  const hasEspnAwayData = !!(espnAwayTeamInfo?.team?.standingSummary || espnAwayTeamInfo?.team?.record);
  
  // NFL also has injuries data which is valuable for predictions
  const hasNflInjuryData = match.league === 'NFL' && injuryData && injuryData.length > 0;
  
  // NBA: prefer BallDontLie team info + recent results; ESPN team info is a valid Opening Day fallback
  // EPL/NFL/MLB: ESPN standings are an acceptable fallback when no DB game history exists yet
  const hasHomeStats = match.league === 'NBA' 
    ? !!(homeTeamInfo && homeRecentResults.length > 0) || hasEspnHomeData
    : homeRecentResults.length > 0 || hasEspnHomeData || hasNflInjuryData;
  const hasAwayStats = match.league === 'NBA'
    ? !!(awayTeamInfo && awayRecentResults.length > 0) || hasEspnAwayData
    : awayRecentResults.length > 0 || hasEspnAwayData || hasNflInjuryData;
  const hasBothTeamStats = hasHomeStats && hasAwayStats;
  
  if (!hasBothTeamStats) {
    console.log(`[PREDICTION ENGINE] ⚠️ INSUFFICIENT DATA for ${homeTeam.name} vs ${awayTeam.name}`);
    console.log(`[PREDICTION ENGINE] - Home Stats: ${hasHomeStats ? '✓' : '✗'}, Away Stats: ${hasAwayStats ? '✓' : '✗'}`);
    console.log(`[PREDICTION ENGINE] - ESPN Home Data: ${hasEspnHomeData ? '✓' : '✗'}, ESPN Away Data: ${hasEspnAwayData ? '✓' : '✗'}`);
    throw new Error("INSUFFICIENT_DATA: Require both teams' stats for balanced analytics. Will retry when data is available.");
  }
  
  // Log when using ESPN fallback (Opening Day or season-start with no DB game history)
  if (hasEspnHomeData || hasEspnAwayData) {
    const usingFallback = [];
    if (homeRecentResults.length === 0 && hasEspnHomeData) usingFallback.push(homeTeam.name);
    if (awayRecentResults.length === 0 && hasEspnAwayData) usingFallback.push(awayTeam.name);
    if (usingFallback.length > 0) {
      console.log(`[PREDICTION ENGINE] ℹ️ Using ESPN standings fallback for: ${usingFallback.join(', ')} (${match.league})`);
    }
  }
  
  if (!hasOdds) {
    console.log(`[PREDICTION ENGINE] ⚠️ Odds unavailable for ${homeTeam.name} vs ${awayTeam.name} - proceeding with analytics-only prediction`);
  }
  
  console.log(`[PREDICTION ENGINE] ✓ Data quality check passed (both teams' stats available) - proceeding with prediction`);

  // PHASE 5: Fetch team betting pattern rows BEFORE analytics so they can be passed
  // into calculateWinProbability for ML pattern differential scoring.
  let homePattern: TeamBettingPatterns | null = null;
  let awayPattern: TeamBettingPatterns | null = null;
  try {
    const [homeRows, awayRows] = await Promise.all([
      db.select().from(teamBettingPatterns).where(eq(teamBettingPatterns.teamId, homeTeam.id)).limit(1),
      db.select().from(teamBettingPatterns).where(eq(teamBettingPatterns.teamId, awayTeam.id)).limit(1),
    ]);
    homePattern = homeRows.length > 0 ? homeRows[0] : null;
    awayPattern = awayRows.length > 0 ? awayRows[0] : null;
    if (homePattern || awayPattern) {
      console.log(`[PREDICTION ENGINE] ✓ Team pattern data fetched for ML pattern scoring`);
    }
  } catch (patternErr) {
    console.warn('[PREDICTION ENGINE] Non-fatal: could not fetch team patterns:', patternErr);
  }

  // ANALYTICS ENGINE - Calculate independent prediction BEFORE prompting LLM
  // Pattern rows and prop signals are passed in so the analytics engine can apply
  // Phase 5 ML pattern differential scoring within netDifferential computation.
  const projectedHomeMargin = spreadPredictionScores
    ? spreadPredictionScores.predictedHomeScore - spreadPredictionScores.predictedAwayScore
    : undefined;

  const analyticsResult = await calculateWinProbability({
    match,
    homeTeam,
    awayTeam,
    homeTeamInfo,
    awayTeamInfo,
    homeRecentResults,
    awayRecentResults,
    injuries: injuryData,
    homeRoster: homeRoster as string,
    awayRoster: awayRoster as string,
    historicalMatchups,
    homeESPNInfo: espnHomeTeamInfo,
    awayESPNInfo: espnAwayTeamInfo,
    oddsData,
    projectedHomeMargin,
    propSignals: propSignals ?? undefined, // undefined triggers on-the-fly fetch inside engine if patterns not yet fetched
    homePattern,
    awayPattern,
    fbrefHome,
    fbrefAway,
  });

  console.log(`[ANALYTICS] Independent prediction: ${analyticsResult.recommendation} (${Math.max(analyticsResult.homeWinProbability, analyticsResult.awayWinProbability, analyticsResult.drawProbability).toFixed(1)}% confidence)`);
  console.log(`[ANALYTICS] Key factors: ${analyticsResult.keyFactors.join(', ')}`);
  
  if (analyticsResult.marketComparison?.disagrees) {
    console.log(`[ANALYTICS] ⚠️ DISAGREEMENT WITH MARKET: ${analyticsResult.marketComparison.reason}`);
  }

  // FEATURE EXTRACTION - Extract combined ML feature vector for audit/storage.
  // Pattern rows are already fetched above (shared reference, no duplicate DB queries).
  let extractedFeatures = null;
  let namedFeatureVector: Record<string, number> | undefined;
  try {
    const { extractEnhancedFeatures, featuresToVector, TRANSFER_FEATURE_NAMES } = await import('./services/ml/feature-extraction');
    extractedFeatures = await extractEnhancedFeatures(
      analyticsResult.homeAnalytics,
      analyticsResult.awayAnalytics,
      match.league,
      homeTeam.id,
      awayTeam.id,
      homePattern,
      awayPattern,
      propSignals,
      homeTeam.name,
      awayTeam.name,
    );
    
    if (extractedFeatures.hasPatternFeatures) {
      console.log(`[PREDICTION ENGINE] ✓ Pattern features active in ML pipeline`);
    }
    if (extractedFeatures.hasFBrefFeatures) {
      console.log(`[PREDICTION ENGINE] ✓ FBref soccer features active (npxGDiff=${extractedFeatures.npxGDiff?.toFixed(2)}, pressDiff=${extractedFeatures.pressingIntensityDiff?.toFixed(2)}, progDiff=${extractedFeatures.progressivePlayDiff?.toFixed(1)})`);
    }
    if (extractedFeatures.hasPlayerStats) {
      console.log(`[PREDICTION ENGINE] ✓ Enhanced features extracted with player stats`);
    } else {
      console.log(`[PREDICTION ENGINE] ℹ️ Core features extracted (player stats unavailable)`);
    }

    // Serialize the full 23-dim vector with named keys — stored for audit trail and backtesting.
    // Always use pattern mode (usePatternFeatures=true) so the vector dimension is deterministic
    // and all 23 TRANSFER_FEATURE_NAMES positions are always populated (zeros for missing blocks).
    const vec = featuresToVector(extractedFeatures, true, true);
    namedFeatureVector = Object.fromEntries(
      (TRANSFER_FEATURE_NAMES as readonly string[]).map((name, i) => [name, vec[i] ?? 0])
    );
  } catch (error) {
    console.error('[PREDICTION ENGINE] Error extracting features:', error);
  }

  // TEAM POWER RANKINGS - Fetch validated team rankings from analytics
  const teamRankings = await getTeamRankings(match.league);
  const homeRanking = teamRankings.find(r => r.teamName === homeTeam.name);
  const awayRanking = teamRankings.find(r => r.teamName === awayTeam.name);
  
  if (homeRanking || awayRanking) {
    console.log(`[PREDICTION ENGINE] 📊 Team rankings: ${homeTeam.name} ${homeRanking ? `#${homeRanking.rank} (${homeRanking.signal})` : 'unranked'} vs ${awayTeam.name} ${awayRanking ? `#${awayRanking.rank} (${awayRanking.signal})` : 'unranked'}`);
  }

  // NBA BOX SCORE METRICS - Fetch aggregated player stats for injection into AI prompt
  let nbaHomeBoxScore: TeamPerformanceMetrics | null = null;
  let nbaAwayBoxScore: TeamPerformanceMetrics | null = null;
  let nbaHomeScoreBias: NBABoxScoreBias | null = null;
  let nbaAwayScoreBias: NBABoxScoreBias | null = null;

  if (match.league === 'NBA') {
    try {
      // Fetch box score metrics and score bias in parallel
      const [homeMetrics, awayMetrics, homeBiasRows, awayBiasRows] = await Promise.all([
        calculateTeamMetrics(homeTeam.id, 10).catch(() => null),
        calculateTeamMetrics(awayTeam.id, 10).catch(() => null),
        db.select().from(teamScoreBias).where(and(eq(teamScoreBias.teamId, homeTeam.id), eq(teamScoreBias.league, 'NBA'))).limit(1),
        db.select().from(teamScoreBias).where(and(eq(teamScoreBias.teamId, awayTeam.id), eq(teamScoreBias.league, 'NBA'))).limit(1),
      ]);

      nbaHomeBoxScore = homeMetrics;
      nbaAwayBoxScore = awayMetrics;

      if (homeBiasRows.length > 0 && homeBiasRows[0].sampleCount >= 3) {
        const row = homeBiasRows[0];
        const homeBias = row.avgHomeBias !== null ? row.avgHomeBias : (row.avgTotalBias / 2);
        nbaHomeScoreBias = { scoreBias: Math.max(-15, Math.min(15, homeBias)), sampleSize: row.sampleCount };
      }
      if (awayBiasRows.length > 0 && awayBiasRows[0].sampleCount >= 3) {
        const row = awayBiasRows[0];
        const awayBias = row.avgAwayBias !== null ? row.avgAwayBias : (row.avgTotalBias / 2);
        nbaAwayScoreBias = { scoreBias: Math.max(-15, Math.min(15, awayBias)), sampleSize: row.sampleCount };
      }

      // Log injected metrics
      if (nbaHomeBoxScore) {
        console.log(`[PRED] Injected box score metrics for ${homeTeam.name}: OffRtg ${nbaHomeBoxScore.offensiveRating}, DefRtg ${nbaHomeBoxScore.defensiveRating}, TS% ${(nbaHomeBoxScore.trueShootingPct * 100).toFixed(1)}%`);
      } else {
        console.warn(`[PRED] No box score metrics available for ${homeTeam.name} — insufficient game history`);
      }
      if (nbaAwayBoxScore) {
        console.log(`[PRED] Injected box score metrics for ${awayTeam.name}: OffRtg ${nbaAwayBoxScore.offensiveRating}, DefRtg ${nbaAwayBoxScore.defensiveRating}, TS% ${(nbaAwayBoxScore.trueShootingPct * 100).toFixed(1)}%`);
      } else {
        console.warn(`[PRED] No box score metrics available for ${awayTeam.name} — insufficient game history`);
      }
    } catch (err) {
      console.error('[PRED] Non-fatal error fetching NBA box score metrics:', err);
    }
  }

  // PROJECTED SCORES - Use pre-calculated spread prediction scores if provided
  // This ensures the AI analysis references the SAME scores displayed in the UI
  let projectedScores: ProjectedScores;
  
  if (spreadPredictionScores) {
    // Use the pre-calculated scores from spread prediction (ensures consistency with UI)
    // Use actual confidence and H2H data from the saved spread prediction
    const confidence = spreadPredictionScores.spreadConfidence;
    const dataQuality: 'high' | 'medium' | 'low' = confidence >= 70 ? 'high' : confidence >= 55 ? 'medium' : 'low';
    const headToHeadAdjusted = spreadPredictionScores.h2hSummary !== null && spreadPredictionScores.h2hSummary !== "No recent H2H data";
    
    projectedScores = {
      homeScore: spreadPredictionScores.predictedHomeScore,
      awayScore: spreadPredictionScores.predictedAwayScore,
      homeTeamName: homeTeam.name,
      awayTeamName: awayTeam.name,
      dataQuality,
      headToHeadAdjusted,
    };
    console.log(`[PREDICTION ENGINE] 📊 Using pre-calculated spread scores: ${homeTeam.name} ${projectedScores.homeScore} - ${awayTeam.name} ${projectedScores.awayScore} (quality: ${dataQuality}, H2H: ${headToHeadAdjusted})`);
  } else {
    // Fallback: Calculate scores on-the-fly (for backwards compatibility)
    const spreadAnalysis = await calculateSpreadPredictionScores(
      homeTeam.id,
      awayTeam.id,
      homeTeam.name,
      awayTeam.name,
      match.league,
      match.venue  // venue-aware home advantage for NFL
    );
    
    projectedScores = spreadAnalysis ? {
      homeScore: spreadAnalysis.homeScore,
      awayScore: spreadAnalysis.awayScore,
      homeTeamName: homeTeam.name,
      awayTeamName: awayTeam.name,
      dataQuality: spreadAnalysis.spreadConfidence >= 70 ? 'high' : spreadAnalysis.spreadConfidence >= 55 ? 'medium' : 'low',
      headToHeadAdjusted: spreadAnalysis.h2hSummary !== "No recent H2H data",
    } : {
      homeScore: 100,
      awayScore: 100,
      homeTeamName: homeTeam.name,
      awayTeamName: awayTeam.name,
      dataQuality: 'low',
      headToHeadAdjusted: false,
    };
    
    console.log(`[PREDICTION ENGINE] 📊 Projected scores: ${homeTeam.name} ${projectedScores.homeScore} - ${awayTeam.name} ${projectedScores.awayScore} (quality: ${projectedScores.dataQuality}${projectedScores.headToHeadAdjusted ? ', H2H adjusted' : ''})`);
  }

  // SEASON CONTEXT — detect playoffs / preseason / cup so calibration sigma
  // and projected pace can be tuned, and so the LLM gets explicit context
  // (e.g. "Game 4 of NBA Eastern Conference First Round, Lakers lead 2-1").
  let seasonContext: SeasonContext = {
    stage: "unknown",
    isPlayoff: false,
    isPreseason: false,
    sigmaMultiplier: 1.0,
    paceMultiplier: 1.0,
    homeAdvBonus: 0,
    llmContext: "",
    detectionNote: "skipped",
  };
  try {
    seasonContext = await detectSeasonContext(match);
    console.log(
      `[SEASON CTX] ${homeTeam.name} vs ${awayTeam.name}: stage=${seasonContext.stage} ` +
      `(sigma×${seasonContext.sigmaMultiplier}, pace×${seasonContext.paceMultiplier}, homeAdv+${seasonContext.homeAdvBonus}) — ${seasonContext.detectionNote}`
    );
    if (seasonContext.series) {
      const s = seasonContext.series;
      console.log(`[SEASON CTX] Series: round=${s.round ?? '?'}, game=${s.gameNumber ?? '?'}/${s.totalGames ?? '?'}, score=${s.seriesScore ?? '?'}`);
    }
  } catch (ctxErr) {
    console.warn('[SEASON CTX] Non-fatal: could not detect season context:', ctxErr);
  }

  // MATCH-SPECIFIC CONTEXT — rest, travel, weather, MLB pitcher, NBA Play-In,
  // NBA Cup, All-Star return, international break, trade-deadline window.
  // Composes multiplicatively with seasonContext so the engine reacts to BOTH
  // "what kind of game is this" and "what's different about this instance".
  let matchContext: MatchContext = {
    signals: [],
    sigmaMultiplier: 1.0,
    paceMultiplier: 1.0,
    homeAdvBonus: 0,
    llmContext: "",
    detectionNote: "skipped",
  };
  try {
    matchContext = await detectMatchContext(match, homeTeam.name, awayTeam.name);
    if (matchContext.signals.length > 0) {
      console.log(
        `[MATCH CTX] ${homeTeam.name} vs ${awayTeam.name}: ${matchContext.signals.length} signals ` +
        `(sigma×${matchContext.sigmaMultiplier.toFixed(2)}, pace×${matchContext.paceMultiplier.toFixed(2)}, homeAdv${matchContext.homeAdvBonus >= 0 ? "+" : ""}${matchContext.homeAdvBonus.toFixed(1)}) — ${matchContext.detectionNote}`
      );
    }
  } catch (mctxErr) {
    console.warn('[MATCH CTX] Non-fatal: could not detect match context:', mctxErr);
  }

  // Compose multipliers — both contexts apply. Apply final post-composition
  // clamps as a guardrail against signal-storm scenarios (e.g. playoff +
  // severe rest + travel + weather all stacking simultaneously).
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const composedSigma = clamp(
    seasonContext.sigmaMultiplier * matchContext.sigmaMultiplier,
    0.7,
    1.5,
  );
  const composedPace = clamp(
    seasonContext.paceMultiplier * matchContext.paceMultiplier,
    0.85,
    1.15,
  );
  const composedHomeAdv = clamp(
    seasonContext.homeAdvBonus + matchContext.homeAdvBonus,
    -3,
    3,
  );

  // PACE ADJUSTMENT — apply composed paceMultiplier to projected scores BEFORE
  // calibration shifts the margin. Calibration preserves the (now adjusted)
  // total, so this is the right order: lower the total first, then redistribute.
  if (composedPace !== 1.0) {
    const oldHome = projectedScores.homeScore;
    const oldAway = projectedScores.awayScore;
    const newHome = Math.round(oldHome * composedPace * 2) / 2;
    const newAway = Math.round(oldAway * composedPace * 2) / 2;
    console.log(
      `[PACE ADJ] ${homeTeam.name} vs ${awayTeam.name}: composed pace×${composedPace.toFixed(3)} — ` +
      `${homeTeam.name} ${oldHome}→${newHome}, ${awayTeam.name} ${oldAway}→${newAway} ` +
      `(total ${oldHome + oldAway}→${newHome + newAway})`
    );
    projectedScores = { ...projectedScores, homeScore: newHome, awayScore: newAway };
  }

  // HOME-ADV BONUS — small additive shift to projected margin. Apply by
  // moving half a point per side so calibration sees a slightly different
  // raw margin to start from. We split it between home (+) and away (-) so
  // total is preserved.
  if (composedHomeAdv !== 0) {
    const half = composedHomeAdv / 2;
    projectedScores = {
      ...projectedScores,
      homeScore: Math.round((projectedScores.homeScore + half) * 2) / 2,
      awayScore: Math.round((projectedScores.awayScore - half) * 2) / 2,
    };
    console.log(
      `[HOME ADV ADJ] ${homeTeam.name} vs ${awayTeam.name}: composed homeAdv${composedHomeAdv >= 0 ? "+" : ""}${composedHomeAdv.toFixed(1)} pts shifted into projection`
    );
  }

  // SCORE / WIN-PROBABILITY CALIBRATION
  // The spread service can produce a near-tie projection (e.g. 113-112) while
  // the AI engine reports 67% home-win confidence — leaving the displayed
  // margin visually contradicting the verdict. Re-balance the projected score
  // so its implied margin matches the calibrated win probability while
  // preserving the projected total.
  try {
    const calibrated = calibrateProjectedScores(
      projectedScores.homeScore,
      projectedScores.awayScore,
      analyticsResult.homeWinProbability,
      match.league,
      { sigmaMultiplier: composedSigma },
    );
    if (calibrated.applied) {
      console.log(
        `[CALIBRATION] ${homeTeam.name} vs ${awayTeam.name}: raw margin ${calibrated.rawMargin.toFixed(1)} → calibrated margin ${calibrated.finalMargin.toFixed(1)} ` +
        `(homeWinProb=${analyticsResult.homeWinProbability.toFixed(1)}%, target=${calibrated.calibratedMargin.toFixed(1)}, composed sigma×${composedSigma.toFixed(2)}) — ` +
        `score: ${homeTeam.name} ${projectedScores.homeScore}→${calibrated.homeScore}, ${awayTeam.name} ${projectedScores.awayScore}→${calibrated.awayScore}`
      );
      projectedScores = {
        ...projectedScores,
        homeScore: calibrated.homeScore,
        awayScore: calibrated.awayScore,
      };
    } else {
      console.log(
        `[CALIBRATION] ${homeTeam.name} vs ${awayTeam.name}: raw margin ${calibrated.rawMargin.toFixed(1)} already aligned with winProb ${analyticsResult.homeWinProbability.toFixed(1)}% — no shift`
      );
    }
  } catch (calibErr) {
    console.warn('[CALIBRATION] Non-fatal: could not calibrate projected scores:', calibErr);
  }

  // NBA SCORE BIAS — Note: the spread prediction service (calculateSpreadPredictionScores /
  // calculateProjectedScores) already applies per-team venue-split bias corrections internally.
  // We log the bias metadata here for observability; no additional correction is applied.
  if (match.league === 'NBA') {
    if (nbaHomeScoreBias) {
      console.log(`[PRED] Score bias for ${homeTeam.name}: ${nbaHomeScoreBias.scoreBias >= 0 ? '+' : ''}${nbaHomeScoreBias.scoreBias.toFixed(1)}pt (n=${nbaHomeScoreBias.sampleSize}) — applied by spread prediction service`);
    }
    if (nbaAwayScoreBias) {
      console.log(`[PRED] Score bias for ${awayTeam.name}: ${nbaAwayScoreBias.scoreBias >= 0 ? '+' : ''}${nbaAwayScoreBias.scoreBias.toFixed(1)}pt (n=${nbaAwayScoreBias.sampleSize}) — applied by spread prediction service`);
    }
  }

  const oddsInfo = hasOdds
    ? `BETTING ODDS (${oddsData.bookmakers[0].title}):\n${oddsData.bookmakers[0].markets
        .filter(m => m.key === 'h2h')
        .map(m => m.outcomes.map(o => `- ${o.name}: ${o.price > 0 ? '+' : ''}${o.price}`).join('\n'))
        .join('\n')}\nLine Movement: ${lineMovement}`
    : '⚠️ BETTING ODDS: NOT AVAILABLE - Do not invent or estimate odds';

  // Player-attribution memory: surface previous "named-but-DNP / wrong-team"
  // mistakes the engine made for these teams so the LLM is reminded to stick
  // strictly to the LIVE ROSTERS block below. Pulled from analytics_learnings
  // rows persisted by the validator (pre-match) and post-mortem (post-game).
  let playerAttributionInfo = "";
  try {
    const allLearnings = await storage.getRelevantLearnings(homeTeam.id, awayTeam.id, match.league);
    const attrRows = allLearnings
      .filter((l) => l.factorType === "player_attribution" && Boolean(l.pattern))
      .slice(0, 5);
    if (attrRows.length > 0) {
      const lines = attrRows.map((l) => `  - ${l.pattern}`).join("\n");
      playerAttributionInfo = `\nPRIOR PLAYER-ATTRIBUTION MISTAKES (do not repeat these — only name players that appear in the VERIFIED PLAYER POOL above):\n${lines}\n`;
    }
  } catch (err) {
    console.error("[PROMPT] Failed to load player_attribution learnings:", err);
  }

  // === SINGLE SOURCE OF TRUTH FOR PLAYER NAMES ===
  // Build the verified player pool ONCE here, then reuse it both in the prompt
  // (so the LLM sees the exact allowlist it must obey) AND in the post-generation
  // validator (so the validator enforces the exact same list). Eliminates the
  // historical drift where the prompt parsed roster strings one way and the
  // validator parsed them another way, letting names slip through. Built from
  // the same inputs the validator used previously: roster strings + injury data.
  //
  // PER-LEAGUE PLUG POINT: leagues without a live web roster source (NRL today;
  // AFL / NFL / NHL / MLB in follow-on tasks) seed the pool from recent
  // playerGameStats rows for each team via getRecentBoxScorePlayers. The same
  // helper gives every sport a single, consistent pool source so adding a new
  // league is one branch, not a new fetcher pipeline. The boxScoreHome /
  // boxScoreAway inputs on buildKnownPlayerMap are exactly the seam the
  // validator already accepts as proof a player plays for that team.
  const POOL_RECENT_GAMES = 6;
  const POOL_MIN_APPEARANCES = 1;
  const leagueUsesBoxScorePool = (lg: string): boolean =>
    lg === 'NRL' || lg === 'AFL' || lg === 'NFL' || lg === 'NHL' || lg === 'MLB';
  const [poolBoxScoreHome, poolBoxScoreAway] = leagueUsesBoxScorePool(match.league)
    ? await Promise.all([
        getRecentBoxScorePlayers(homeTeam.id, POOL_RECENT_GAMES, POOL_MIN_APPEARANCES),
        getRecentBoxScorePlayers(awayTeam.id, POOL_RECENT_GAMES, POOL_MIN_APPEARANCES),
      ])
    : [[] as { teamId: string; playerName: string }[], [] as { teamId: string; playerName: string }[]];
  if (leagueUsesBoxScorePool(match.league)) {
    console.log(`[PROMPT] match=${match.id} ${match.league} box-score pool seed: home=${poolBoxScoreHome.length}, away=${poolBoxScoreAway.length} (last ${POOL_RECENT_GAMES} games)`);
  }

  // MLB-only: guarantee the probable starting pitchers are in the verified
  // pool even when they haven't appeared in the last 6 games (e.g. a pitcher
  // who throws once a week, or who's just been called up). The pitcher
  // matchup is the single most-cited fact in any baseball preview, so the
  // model MUST be able to name them. We append to the box-score arrays so
  // buildKnownPlayerMap treats them with the same "actually plays for that
  // team" trust level as a player who showed up in last week's box score.
  // The names + season stats are also kept at function scope so the
  // PLAYER IMPACT block can guarantee a line for the probable starter even
  // when they have no recent per-game window data to aggregate.
  let mlbHomePitcherName: string | null = null;
  let mlbAwayPitcherName: string | null = null;
  const poolBoxScoreHomeWithPitcher = [...poolBoxScoreHome];
  const poolBoxScoreAwayWithPitcher = [...poolBoxScoreAway];
  if (match.league === 'MLB' && mlbGamePitchers) {
    mlbHomePitcherName = (mlbGamePitchers as MLBGamePitchers).home?.pitcher?.fullName
      ?? (mlbGamePitchers as MLBGamePitchers).home?.pitcher?.displayName
      ?? null;
    mlbAwayPitcherName = (mlbGamePitchers as MLBGamePitchers).away?.pitcher?.fullName
      ?? (mlbGamePitchers as MLBGamePitchers).away?.pitcher?.displayName
      ?? null;
    if (mlbHomePitcherName) {
      poolBoxScoreHomeWithPitcher.push({ teamId: homeTeam.id, playerName: mlbHomePitcherName });
    }
    if (mlbAwayPitcherName) {
      poolBoxScoreAwayWithPitcher.push({ teamId: awayTeam.id, playerName: mlbAwayPitcherName });
    }
    if (mlbHomePitcherName || mlbAwayPitcherName) {
      console.log(`[PROMPT] match=${match.id} MLB probable pitchers added to pool: home=${mlbHomePitcherName ?? 'unknown'}, away=${mlbAwayPitcherName ?? 'unknown'}`);
    }
  }

  const verifiedPlayerPool = buildKnownPlayerMap({
    homeTeamId: homeTeam.id,
    homeTeamName: homeTeam.name,
    awayTeamId: awayTeam.id,
    awayTeamName: awayTeam.name,
    homeRoster: homeRoster as string,
    awayRoster: awayRoster as string,
    injuries: injuryData,
    boxScoreHome: poolBoxScoreHomeWithPitcher,
    boxScoreAway: poolBoxScoreAwayWithPitcher,
  });
  const homePoolPlayers: KnownPlayer[] = Array.from(verifiedPlayerPool.values()).filter(p => p.teamId === homeTeam.id);
  const awayPoolPlayers: KnownPlayer[] = Array.from(verifiedPlayerPool.values()).filter(p => p.teamId === awayTeam.id);
  const poolHasAnyPlayers = homePoolPlayers.length > 0 || awayPoolPlayers.length > 0;
  const poolComplete = homePoolPlayers.length >= 3 && awayPoolPlayers.length >= 3;
  console.log(`[PROMPT] match=${match.id} verified player pool: home=${homePoolPlayers.length}, away=${awayPoolPlayers.length}, complete=${poolComplete}`);

  const formatPoolEntry = (p: KnownPlayer): string => `  - ${p.name}`;
  const rosterInfo = poolHasAnyPlayers
    ? `

=== VERIFIED PLAYER POOL (the ONLY player names you may use) ===
This list was built from live roster data and the injury report at generation time.
It is the SINGLE source of truth for player names. A post-generation validator
will scan your output and DELETE any sentence containing a name that is not in
this list — including surname-only references. The pool is also the source of
truth for which team a player belongs to; never attribute a player to the wrong side.

${homeTeam.name} (${homePoolPlayers.length} verified player${homePoolPlayers.length === 1 ? '' : 's'}):
${homePoolPlayers.length > 0 ? homePoolPlayers.map(formatPoolEntry).join("\n") : "  (no verified players for this team — do not name any)"}

${awayTeam.name} (${awayPoolPlayers.length} verified player${awayPoolPlayers.length === 1 ? '' : 's'}):
${awayPoolPlayers.length > 0 ? awayPoolPlayers.map(formatPoolEntry).join("\n") : "  (no verified players for this team — do not name any)"}

⚠️⚠️⚠️ HARD CONSTRAINT — PLAYER NAMING (enforced by post-generation validator):
1. You may name a player ONLY if their full name appears in the VERIFIED PLAYER POOL above. This applies to the analysis prose, the X-FACTOR, the rationale, and the VERDICT.
2. Surname-only references count too — "Embiid" is treated as identical to "Joel Embiid". If the surname's full name is NOT in the pool, do NOT use the surname either.
3. Your training data about which player is on which team is OUTDATED and OFTEN WRONG. Trust the pool above over your memory — even when you are confident.
4. Players appear under exactly ONE team in the pool. Never attribute a pooled player to the other side.
5. If a player you want to discuss is NOT in the pool, do NOT mention them in any form — neither by name NOR by vague placeholder. The following placeholder phrases are FORBIDDEN as subjects of any stat or narrative claim: "their lead scorer", "their leading scorer", "a key starter", "their key player", "their star", "their star player", "their ace", "their ace pitcher", "their starting forward/guard/center/QB/etc", "their top scorer", "their best player", "their main man", "the team's best [anything]", or any equivalent. These were previously allowed as a workaround; they are now treated as fabricated subjects and the validator will DELETE every sentence using them.
6. When you cannot back a claim with a verified pool player, switch to TEAM-LEVEL analysis only — pace, offensive/defensive rating, points per game, recent form, head-to-head, schedule density. Do not invent a "lead scorer" or fabricate a stat for a masked subject.
7. The validator runs AFTER you finish. Sentences that mention an un-pooled name OR a forbidden placeholder phrase are deleted entirely — your remaining text must still read cleanly. When in doubt, write at the team level rather than naming or hinting at a player you cannot verify.`
    : `

=== VERIFIED PLAYER POOL: EMPTY ===
Live roster and injury data were unavailable for this match.

⚠️⚠️⚠️ HARD CONSTRAINT — NO PLAYER NAMES AND NO PLACEHOLDER WORKAROUNDS:
You MUST NOT name any specific player anywhere in your output (analysis, X-factor, rationale, or VERDICT). You ALSO MUST NOT use vague placeholder phrases as a workaround — phrases like "their lead scorer", "their leading scorer", "a key starter", "their key player", "their star", "their ace", "their starting [position]", "their top scorer", "their best player", or any equivalent are FORBIDDEN as subjects of any stat or narrative claim. The validator will delete every sentence that contains a specific player name OR one of these placeholder phrases. Stick to TEAM-LEVEL analysis only — pace, offensive/defensive rating, points per game, recent form, head-to-head, schedule density, and the predicted score / confidence.`;
  
  // Format ESPN team info (standings, records)
  const espnTeamStatsInfo = (espnHomeTeamInfo || espnAwayTeamInfo) ? `
ESPN TEAM STANDINGS & RECORDS:
${espnHomeTeamInfo?.team?.standingSummary ? `- ${homeTeam.name}: ${espnHomeTeamInfo.team.standingSummary}` : ''}
${espnAwayTeamInfo?.team?.standingSummary ? `- ${awayTeam.name}: ${espnAwayTeamInfo.team.standingSummary}` : ''}
${espnHomeTeamInfo?.team?.record?.items?.[0]?.summary ? `- ${homeTeam.name} Record: ${espnHomeTeamInfo.team.record.items[0].summary}` : ''}
${espnAwayTeamInfo?.team?.record?.items?.[0]?.summary ? `- ${awayTeam.name} Record: ${espnAwayTeamInfo.team.record.items[0].summary}` : ''}
` : '';

  // Format ESPN game summary statistics (for recent matchups or relevant context)
  const espnGameStats = espnGameSummary?.boxscore?.teams ? `
ESPN GAME STATISTICS (Latest available):
${espnGameSummary.boxscore.teams.map((team: any) => {
    const stats = team.statistics?.slice(0, 5).map((stat: any) => `${stat.name}: ${stat.displayValue}`).join(', ') || 'No stats available';
    return `- ${team.team.displayName}: ${stats}`;
  }).join('\n')}
${espnGameSummary.article?.headline ? `\nRecap: ${espnGameSummary.article.headline}` : ''}
` : '';

  // Format NFL-specific stats from ESPN
  const nflStatsSection = (nflHomeStats || nflAwayStats) ? `

NFL SEASON STATISTICS (ESPN):
${nflHomeStats ? `${nflHomeStats.teamName}:
  - Record: ${nflHomeStats.wins}-${nflHomeStats.losses}${nflHomeStats.ties > 0 ? `-${nflHomeStats.ties}` : ''} (${(nflHomeStats.winPct * 100).toFixed(1)}% win rate)
  - Points: ${nflHomeStats.pointsFor} PF / ${nflHomeStats.pointsAgainst} PA (${nflHomeStats.pointDifferential >= 0 ? '+' : ''}${nflHomeStats.pointDifferential} differential)
  - Division: ${nflHomeStats.division}, ${nflHomeStats.conference}
  - Recent Form: ${nflHomeStats.recentForm.length > 0 ? nflHomeStats.recentForm.join('-') : 'N/A'}` : ''}
${nflAwayStats ? `${nflAwayStats.teamName}:
  - Record: ${nflAwayStats.wins}-${nflAwayStats.losses}${nflAwayStats.ties > 0 ? `-${nflAwayStats.ties}` : ''} (${(nflAwayStats.winPct * 100).toFixed(1)}% win rate)
  - Points: ${nflAwayStats.pointsFor} PF / ${nflAwayStats.pointsAgainst} PA (${nflAwayStats.pointDifferential >= 0 ? '+' : ''}${nflAwayStats.pointDifferential} differential)
  - Division: ${nflAwayStats.division}, ${nflAwayStats.conference}
  - Recent Form: ${nflAwayStats.recentForm.length > 0 ? nflAwayStats.recentForm.join('-') : 'N/A'}` : ''}
${nflH2H && (nflH2H.homeWins > 0 || nflH2H.awayWins > 0 || nflH2H.ties > 0) ? `
Head-to-Head (Last 3 Seasons):
  - ${homeTeam.name}: ${nflH2H.homeWins} wins
  - ${awayTeam.name}: ${nflH2H.awayWins} wins${nflH2H.ties > 0 ? `\n  - Ties: ${nflH2H.ties}` : ''}` : ''}
` : '';
  
  const teamStatsInfo = `
HOME TEAM (${homeTeam.name}):
${hasHomeStats ? `- Recent Form (last 5): ${homeFormDisplay.join('-')}` : '- ⚠️ Recent form data NOT AVAILABLE'}

AWAY TEAM (${awayTeam.name}):
${hasAwayStats ? `- Recent Form (last 5): ${awayFormDisplay.join('-')}` : '- ⚠️ Recent form data NOT AVAILABLE'}${espnTeamStatsInfo}${espnGameStats}${nflStatsSection}`;

  // ESPN News headlines (free, high-quality source) - disabled for now
  const espnNews: any[] = []; // ESPN news not currently fetched
  const espnNewsHeadlines = espnNews && espnNews.length > 0
    ? `\nESPN ${sportName} HEADLINES (Latest):
${espnNews.slice(0, 5).filter((a: any) => !a.premium).map((a: any) => `- ${a.headline}`).join('\n')}`
    : '';

  // Combine all news sources
  const allNews = [...newsArticles, ...homeFormNews, ...awayFormNews, ...playerNews, ...breakingNews];
  const newsInfo = (allNews.length > 0 || espnNewsHeadlines)
    ? `\nRECENT NEWS & ANALYSIS:${espnNewsHeadlines}

Match Preview:
${newsArticles.slice(0, 3).map(a => `- ${a.title} (${a.source})`).join('\n') || '- No match preview news available'}

Team Form & Performance:
${homeFormNews.slice(0, 2).map(a => `- ${homeTeam.name}: ${a.title} (${a.source})`).join('\n') || ''}
${awayFormNews.slice(0, 2).map(a => `- ${awayTeam.name}: ${a.title} (${a.source})`).join('\n') || ''}

${playerNews.length > 0 ? `Player News & Updates:
${playerNews.slice(0, 4).map(a => `- ${a.title} (${a.source})`).join('\n')}` : ''}

${breakingNews.length > 0 ? `⚠️ BREAKING NEWS (LAST HOUR):
${breakingNews.map(a => `- ${a.title} (${a.source})`).join('\n')}` : ''}`
    : '';

  const historicalInfo = historicalMatchups.length > 0
    ? `\n${formatHistoryForPrompt(historicalMatchups)}\n\nLEARNING DIRECTIVE: Review past predictions and post-mortem analyses above. Identify patterns in what went wrong before and adjust your analysis accordingly. If past predictions failed due to overlooking certain factors, prioritize those factors now.`
    : '';

  // Format injury information for AI analysis
  const hasInjuryData = injuryData.length > 0;
  const injuryInfo = hasInjuryData
    ? `\nINJURY REPORT (CRITICAL FACTOR):\n${formatInjuriesForAI(injuryData)}\n\n⚠️ IMPORTANT: Injuries significantly impact game outcomes. Players listed as OUT cannot play. Questionable players may be limited or miss the game. Factor this heavily into your analysis.`
    : '\n⚠️ INJURY DATA: NOT AVAILABLE - Do not invent or estimate player injury statuses';

  // Create data availability summary
  const hasNews = newsArticles.length > 0;
  const hasTeamFormNews = homeFormNews.length > 0 || awayFormNews.length > 0;
  const hasPlayerNews = playerNews.length > 0;
  const hasBreakingNews = breakingNews.length > 0;
  const hasRoster = !!(homeRoster && (homeRoster as string).length > 0) || !!(awayRoster && (awayRoster as string).length > 0);
  const hasESPNNews = espnNews && espnNews.length > 0;
  const hasESPNTeamInfo = espnHomeTeamInfo || espnAwayTeamInfo;
  const hasESPNGameStats = espnGameSummary?.boxscore?.teams;
  const hasNFLStats = !!(nflHomeStats || nflAwayStats);
  const hasNFLH2H = !!(nflH2H && (nflH2H.homeWins > 0 || nflH2H.awayWins > 0 || nflH2H.ties > 0));
  
  // Log data availability for debugging
  console.log(`[PREDICTION ENGINE] Data availability: Odds=${hasOdds}, HomeStats=${hasHomeStats}, AwayStats=${hasAwayStats}, Injuries=${hasInjuryData}, Roster=${hasRoster}, News=${hasNews}, TeamFormNews=${hasTeamFormNews}, PlayerNews=${hasPlayerNews}, BreakingNews=${hasBreakingNews}, ESPNNews=${hasESPNNews}, ESPNTeamInfo=${hasESPNTeamInfo}, ESPNGameStats=${hasESPNGameStats}${match.league === 'NFL' ? `, NFLStats=${hasNFLStats}, NFLH2H=${hasNFLH2H}` : ''}`);
  
  const dataAvailability = `
=================================================================
DATA AVAILABILITY SUMMARY - READ THIS FIRST:
=================================================================
Betting Odds: ${hasOdds ? 'AVAILABLE' : 'NOT AVAILABLE'}
Team Form Stats: HOME ${hasHomeStats ? 'AVAILABLE' : 'NOT AVAILABLE'} | AWAY ${hasAwayStats ? 'AVAILABLE' : 'NOT AVAILABLE'}${match.league === 'NFL' ? `
NFL Season Stats: ${hasNFLStats ? 'AVAILABLE' : 'NOT AVAILABLE'}
NFL Head-to-Head: ${hasNFLH2H ? 'AVAILABLE' : 'NOT AVAILABLE'}` : ''}
Injury Reports: ${hasInjuryData ? 'AVAILABLE' : 'NOT AVAILABLE'}
Current Rosters: ${hasRoster ? 'AVAILABLE' : 'NOT AVAILABLE'}
Match Preview News: ${hasNews ? 'AVAILABLE' : 'NOT AVAILABLE'}
Team Form News: ${hasTeamFormNews ? 'AVAILABLE' : 'NOT AVAILABLE'}
Player-Specific News: ${hasPlayerNews ? 'AVAILABLE' : 'NOT AVAILABLE'}
Breaking News (last hour): ${hasBreakingNews ? 'AVAILABLE' : 'NOT AVAILABLE'}

CRITICAL INSTRUCTION: You MUST ONLY use data marked as "AVAILABLE" above.
- If odds are NOT AVAILABLE, say "betting odds unavailable" - DO NOT invent odds
- If stats are NOT AVAILABLE, acknowledge this - DO NOT fabricate win/loss records
- If injuries NOT AVAILABLE, do not mention specific player injuries
- If rosters NOT AVAILABLE, do not cite specific player names/stats
- Use news sources when available to enrich your analysis with current context
- Breaking news may contain critical last-minute information (lineup changes, injuries)
- NEVER make up specific numbers, percentages, or statistics
=================================================================
`;

  // Build sport-specific analytics guidance
  const getAnalyticsGuidance = () => {
    switch (match.league) {
      case 'NBA':
        return buildNBAAnalyticsGuidance(analyticsResult, homeTeam, awayTeam, match, hasOdds, homeRanking, awayRanking, nbaHomeAdvanced, nbaAwayAdvanced, nbaHomeBoxScore, nbaAwayBoxScore, nbaHomeScoreBias, nbaAwayScoreBias, homePattern, awayPattern, nbaStandings ?? [], nbaHomeSeasonStats ?? null, nbaAwaySeasonStats ?? null, nbaH2H ?? null, nbaHomeRecentForm ?? [], nbaAwayRecentForm ?? []);
      case 'EPL':
        // EPL: Understat xG (primary) + ESPN possession/pressing (supplementary) + FBref npxG/PPDA + DB home fortress
        return buildEPLAnalyticsGuidance(analyticsResult, homeTeam, awayTeam, match, hasOdds, homeRanking, awayRanking, homeXGForm, awayXGForm, mlsHomeStats as SoccerTeamStats | null, mlsAwayStats as SoccerTeamStats | null, soccerHomeVenueRecord as TeamVenueRecord | null, soccerAwayVenueRecord as TeamVenueRecord | null, fbrefHome, fbrefAway);
      case 'NFL':
        return buildNFLAnalyticsGuidance(analyticsResult, homeTeam, awayTeam, match, hasOdds, homeRanking, awayRanking, nflHomeAdvanced, nflAwayAdvanced);
      case 'MLB':
        return buildMLBAnalyticsGuidance(analyticsResult, homeTeam, awayTeam, match, hasOdds, homeRanking, awayRanking, mlbHomeAdvanced, mlbAwayAdvanced, mlbGamePitchers as MLBGamePitchers | null);
      case 'AFL':
        return buildAFLAnalyticsGuidance(analyticsResult, homeTeam, awayTeam, match, hasOdds, homeRanking, awayRanking, aflTips, aflStandings, aflH2H, aflHomeForm ?? [], aflAwayForm ?? [], aflHomeSeasonAvgs ?? null, aflAwaySeasonAvgs ?? null, aflHomePlayerStats ?? [], aflAwayPlayerStats ?? []);
      case 'NHL':
        return buildNHLAnalyticsGuidance(analyticsResult, homeTeam, awayTeam, match, hasOdds, homeRanking, awayRanking, nhlHomeAdvanced, nhlAwayAdvanced);
      case 'NRL':
        return buildNRLAnalyticsGuidance(analyticsResult, homeTeam, awayTeam, match, hasOdds, homeRanking, awayRanking, nrlHomeForm ?? [], nrlAwayForm ?? [], nrlStandings ?? [], nrlHomeSeasonStats ?? null, nrlAwaySeasonStats ?? null, nrlH2H ?? null);
      default:
        return buildNBAAnalyticsGuidance(analyticsResult, homeTeam, awayTeam, match, hasOdds, homeRanking, awayRanking, null, null, null, null, null, null, homePattern, awayPattern);
    }
  };
  const analyticsGuidance = getAnalyticsGuidance();

  // Season-context block — injected so the LLM knows whether this is a
  // playoff / preseason / cup game and adapts its narrative accordingly.
  const seasonContextBlock = seasonContext.llmContext
    ? `\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n${seasonContext.llmContext}\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`
    : '';

  // Match-context block — rest, travel, weather, calendar special-periods.
  const matchContextBlock = matchContext.llmContext
    ? `\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n${matchContext.llmContext}\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`
    : '';

  const oddsContextEducation = hasOdds ? `

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 BETTING MARKET REFERENCE (Context Only - Not Decision Factor):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
The odds below show what the betting market thinks.
This is NOT how The Machine makes predictions - it's reference data.

Purpose of odds data:
✓ Detect VALUE when analytics disagree with market
✓ Provide market context to users for transparency
✓ Show implied probability for comparison
✗ NOT used as a decision-making factor

The Machine's pick is based purely on statistical analysis above.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
` : '';


  const propSignalsBlock = (propSignals && propSignals.promptBlock) ? `\n${propSignals.promptBlock}\n` : '';

  // MARKET SIGNALS — public-betting consensus % + opening→current line
  // movement aggregated across major US books. Lets the verdict reference
  // sharp-vs-public divergence (e.g. "line moved -2.5 → -4.5 with only 38%
  // on the favorite — sharps are on the dog"). Best-effort, non-fatal.
  let sbrMarketBlock = '';
  let marketImpliedHomeProb: number | null = null;
  try {
    const sbrSignals = await getSBRSignalsForMatch(
      homeTeam.name,
      awayTeam.name,
      match.league,
      match.startTime instanceof Date ? match.startTime : new Date(match.startTime),
    );
    sbrMarketBlock = formatSBRSignalsForPrompt(sbrSignals, homeTeam.name, awayTeam.name);
    const { getMarketImpliedHomeProb } = await import('./services/sbr');
    marketImpliedHomeProb = getMarketImpliedHomeProb(sbrSignals);
    if (sbrMarketBlock) {
      console.log(`[PRED] Market signals attached for ${homeTeam.name} vs ${awayTeam.name}`);
    }
  } catch (err: any) {
    console.log(`[PRED] Market signal fetch failed: ${err?.message ?? err}`);
  }

  // PLAYER IMPACT BLOCK — feeds the LLM real per-player recent averages so the
  // VERDICT can name a player AND a number (PPG, goals, etc.) instead of a generic
  // "scoring prowess" phrase. Aggregates last ~10 games per team, picks top 5 by
  // total scoring contribution, and shows their per-game averages.
  const playerImpactBlock = await (async () => {
    try {
      const buildTeamBlock = async (teamId: string, teamName: string): Promise<string | null> => {
        // For leagues whose verified pool is seeded from the box-score table
        // (NRL added in #219, AFL added in #220, NFL/NHL/MLB to follow), we
        // order by match.startTime (chronological) so the surfaced
        // "over his last N games" window is genuinely the most recent N games.
        // For all OTHER leagues (NBA / EPL / etc.) we preserve the pre-existing
        // orderBy(desc(id)) behaviour — those leagues already had verdict text
        // calibrated against that ordering, and changing it belongs in a
        // separate, regression-reviewed task.
        const usesChronologicalOrder = leagueUsesBoxScorePool(match.league);
        const baseSelect = {
          playerName: playerGameStats.playerName,
          points: playerGameStats.points,
          rebounds: playerGameStats.rebounds,
          assists: playerGameStats.assists,
          threePointersMade: playerGameStats.threePointersMade,
          goals: playerGameStats.goals,
          shots: playerGameStats.shots,
          shotsOnTarget: playerGameStats.shotsOnTarget,
          disposals: playerGameStats.disposals,
          marks: playerGameStats.marks,
          passingYards: playerGameStats.passingYards,
          passingTouchdowns: playerGameStats.passingTouchdowns,
          passAttempts: playerGameStats.passAttempts,
          passCompletions: playerGameStats.passCompletions,
          interceptionsThrown: playerGameStats.interceptionsThrown,
          rushingYards: playerGameStats.rushingYards,
          rushingTouchdowns: playerGameStats.rushingTouchdowns,
          rushingAttempts: playerGameStats.rushingAttempts,
          receivingYards: playerGameStats.receivingYards,
          receivingTouchdowns: playerGameStats.receivingTouchdowns,
          receptions: playerGameStats.receptions,
          hits: playerGameStats.hits,
          homeRuns: playerGameStats.homeRuns,
          rbi: playerGameStats.rbi,
          // MLB additional columns. Batters: atBats lets us compute batting
          // average (hits / atBats); walks + strikeoutsBatter give plate
          // discipline. Pitchers: inningsPitched is stored as "X.Y" where
          // .1 = 1 out and .2 = 2 outs (MLB convention) — we parse it into
          // total outs. earnedRuns + walksPitcher + hitsAllowed +
          // strikeoutsPitcher derive ERA / WHIP / K/9.
          atBats: playerGameStats.atBats,
          walks: playerGameStats.walks,
          strikeoutsBatter: playerGameStats.strikeoutsBatter,
          inningsPitched: playerGameStats.inningsPitched,
          earnedRuns: playerGameStats.earnedRuns,
          strikeoutsPitcher: playerGameStats.strikeoutsPitcher,
          walksPitcher: playerGameStats.walksPitcher,
          hitsAllowed: playerGameStats.hitsAllowed,
          // NRL: tackles + passes are reused as tackles + passes (no rename).
          // NFL: tackles is also used for defenders (totalTackles); interceptions
          // is the defensive INT stat (NOT interceptionsThrown which is the QB
          // pick stat); sacks is defender pressure.
          tackles: playerGameStats.tackles,
          interceptions: playerGameStats.interceptions,
          sacks: playerGameStats.sacks,
          passes: playerGameStats.passes,
          // NHL: skater shots reuse `shots`; goalies store `saves` +
          // `shotsOnTarget` (= shots-against). `minutes` is TOI as a "MM:SS"
          // string for both. plusMinus is a skater +/- only. We need these
          // here so the per-game window can compute G/A/SOG/g for skaters and
          // SV%, GAA, saves/g for goalies.
          saves: playerGameStats.saves,
          minutes: playerGameStats.minutes,
          plusMinus: playerGameStats.plusMinus,
          matchId: playerGameStats.matchId,
        };
        const rows = usesChronologicalOrder
          ? await db
              .select(baseSelect)
              .from(playerGameStats)
              .innerJoin(matches, eq(matches.id, playerGameStats.matchId))
              .where(eq(playerGameStats.teamId, teamId))
              .orderBy(desc(matches.startTime))
              .limit(250)
          : await db
              .select(baseSelect)
              .from(playerGameStats)
              .where(eq(playerGameStats.teamId, teamId))
              .orderBy(desc(playerGameStats.id))
              .limit(250);
        if (rows.length === 0) return null;

        // Group by player, capped to most recent ~10 games per player
        type Agg = { games: number; sums: Record<string, number> };
        const byPlayer = new Map<string, Agg>();
        const playerGameCount = new Map<string, number>();
        for (const r of rows) {
          const cnt = playerGameCount.get(r.playerName) ?? 0;
          if (cnt >= 10) continue;
          playerGameCount.set(r.playerName, cnt + 1);
          const agg = byPlayer.get(r.playerName) ?? { games: 0, sums: {} };
          agg.games += 1;
          const add = (k: string, v: number | null | undefined) => {
            if (v == null) return;
            agg.sums[k] = (agg.sums[k] ?? 0) + v;
          };
          add('points', r.points);
          add('rebounds', r.rebounds);
          add('assists', r.assists);
          add('threes', r.threePointersMade);
          add('goals', r.goals);
          add('shots', r.shots);
          add('sot', r.shotsOnTarget);
          add('disposals', r.disposals);
          add('marks', r.marks);
          add('passYds', r.passingYards);
          add('passTD', r.passingTouchdowns);
          add('passAtt', r.passAttempts);
          add('passComp', r.passCompletions);
          add('intThrown', r.interceptionsThrown);
          add('rushYds', r.rushingYards);
          add('rushTD', r.rushingTouchdowns);
          add('rushAtt', r.rushingAttempts);
          add('recYds', r.receivingYards);
          add('recTD', r.receivingTouchdowns);
          add('rec', r.receptions);
          add('hits', r.hits);
          add('hr', r.homeRuns);
          add('rbi', r.rbi);
          // MLB additional aggregations. Batter: ab/walks/kBatter for BA +
          // OBP-ish context. Pitcher: er/walksP/hitsAllowed/kPitcher for
          // ERA + WHIP + K/9. inningsPitched is stored per-game as "X.Y"
          // (.1 = 1 out, .2 = 2 outs) — convert to total outs and divide
          // by 3 to get true innings.
          add('ab', r.atBats);
          add('walks', r.walks);
          add('kBatter', r.strikeoutsBatter);
          add('er', r.earnedRuns);
          add('walksP', r.walksPitcher);
          add('hitsAllowed', r.hitsAllowed);
          add('kPitcher', r.strikeoutsPitcher);
          if (typeof r.inningsPitched === 'string' && /^\d+(\.\d)?$/.test(r.inningsPitched)) {
            const [whole, frac] = r.inningsPitched.split('.');
            const fullInnings = parseInt(whole, 10) || 0;
            const partOuts = frac ? Math.min(2, parseInt(frac, 10) || 0) : 0;
            agg.sums.outs = (agg.sums.outs ?? 0) + (fullInnings * 3 + partOuts);
          }
          // NRL-relevant stats. Schema reuses generic columns for NRL:
          //   tries -> goals, tryAssists -> assists, tackles -> tackles,
          //   passes -> passes, points -> points (see parseNRLPlayerStats).
          add('tackles', r.tackles);
          add('intDef', r.interceptions);
          add('sacks', r.sacks);
          add('passes', r.passes);
          // NHL stats. `saves` is goalie-only and stays null for skaters
          // (filtered in the formatter). TOI is parsed from a "MM:SS" string
          // into total seconds so SV% / GAA / TOI/g can be derived.
          add('saves', r.saves);
          if (typeof r.minutes === 'string' && /^\d+:\d{2}$/.test(r.minutes)) {
            const [mm, ss] = r.minutes.split(':').map(Number);
            agg.sums.toiSec = (agg.sums.toiSec ?? 0) + (mm * 60 + ss);
          }
          byPlayer.set(r.playerName, agg);
        }

        // Score per player by primary stat for sport (used only for ranking).
        const isNBA = match.league === 'NBA';
        const isNFL = match.league === 'NFL';
        const isMLB = match.league === 'MLB';
        const isAFLLeague = match.league === 'AFL';
        const isNRL = match.league === 'NRL';
        const isNHL = match.league === 'NHL';
        const rankScore = (a: Agg) => {
          const s = a.sums;
          if (isNBA) return (s.points ?? 0);
          if (isNFL) {
            // Offense: yards are roughly comparable across pass / rush / rec.
            // Defense: weight tackles + INTs + sacks so a star pass-rusher,
            // LB, or safety can outrank a 4th-string RB. Rough yards-equivalent
            // weights: 1 tackle ≈ 5 yds, 1 sack ≈ 25 yds, 1 INT ≈ 30 yds.
            return (s.passYds ?? 0)
              + (s.rushYds ?? 0)
              + (s.recYds ?? 0)
              + ((s.tackles ?? 0) * 5)
              + ((s.sacks ?? 0) * 25)
              + ((s.intDef ?? 0) * 30);
          }
          if (isMLB) {
            // MLB is split into batters vs pitchers by data signature:
            // a pitcher has innings (outs) > 0 and typically no atBats; a
            // batter has atBats > 0. A typical starter throws 6 IP with
            // ~6 K and ~2 ER, so the pitcher term should land them above
            // most depth bench bats but below a 2-HR night. Innings * 4
            // (a 6-IP outing ≈ 24) + K * 1.5 + (ER negative) puts a clean
            // 6-IP, 8-K, 1-ER start at ~33 — comparable to a 2-HR, 4-RBI
            // hitter (12 + 4 = 16 from the batter weights below).
            const battingScore = (s.hits ?? 0) + (s.hr ?? 0) * 4 + (s.rbi ?? 0);
            const innings = (s.outs ?? 0) / 3;
            const pitchingScore = innings * 4 + (s.kPitcher ?? 0) * 1.5 - (s.er ?? 0);
            return battingScore + pitchingScore;
          }
          if (isAFLLeague) return (s.disposals ?? 0);
          // NRL: tries are by far the highest-leverage stat, then try assists,
          // then total points (goal-kickers + try scorers). Tackles surface
          // forwards / defensive workhorses as a tiebreaker.
          if (isNRL) return (s.goals ?? 0) * 6 + (s.assists ?? 0) * 3 + (s.points ?? 0) * 0.5 + (s.tackles ?? 0) * 0.05;
          if (isNHL) {
            // Skaters: goals dominate, assists ~half, shots a small tiebreaker.
            // Goalies: weight by saves (busy starting goalie should outrank a
            // 4th-line winger with 0 stats). A typical starter has ~25 saves
            // a night, so saves * 0.6 lands the goalie above most depth
            // skaters but below a 2-goal night (12 pts) — exactly the
            // ordering a hockey fan expects.
            return (s.goals ?? 0) * 6
              + (s.assists ?? 0) * 3
              + (s.shots ?? 0) * 0.5
              + (s.saves ?? 0) * 0.6;
          }
          return (s.goals ?? 0) * 3 + (s.shots ?? 0); // soccer fallback
        };

        // Cross-filter against the verified player pool: only show stats for
        // players that the validator will accept as named. Otherwise the LLM
        // sees stats for a name (e.g. a recently-traded player still in our
        // playerGameStats history) and confidently cites it — only to have
        // the validator strip the sentence post-generation. This is the
        // single biggest source of "horoscope filler" output.
        const isInPool = (playerName: string): boolean => {
          // Empty pool means the prompt is in NO-PLAYER-NAMES mode and the
          // validator is in strict mode (every detected name will be stripped).
          // Surfacing names here would just create stripped-sentence filler.
          if (verifiedPlayerPool.size === 0) return false;
          const norm = playerName
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-zA-Z0-9 .'-]/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .toLowerCase();
          return verifiedPlayerPool.has(norm);
        };
        const top = Array.from(byPlayer.entries())
          .filter(([name, a]) => a.games >= 2 && rankScore(a) > 0 && isInPool(name))
          .sort((a, b) => rankScore(b[1]) - rankScore(a[1]))
          .slice(0, 5);

        // MLB-only: guarantee the probable starting pitcher for THIS team is
        // surfaced in PLAYER IMPACT, even if they have 0–1 recent box-score
        // entries (which is common for a pitcher who throws once a week, was
        // just called up, or is making their first start of the season). The
        // pool already includes them, but without an entry in PLAYER IMPACT
        // the model has no per-game numbers to anchor a sentence on. We
        // synthesise an Agg from mlbGamePitchers season stats so a
        // "ERA / WHIP / IP" line still appears.
        if (match.league === 'MLB' && mlbGamePitchers) {
          const isHomeTeam = teamId === homeTeam.id;
          const probName = isHomeTeam ? mlbHomePitcherName : mlbAwayPitcherName;
          const probSide = isHomeTeam
            ? (mlbGamePitchers as MLBGamePitchers).home
            : (mlbGamePitchers as MLBGamePitchers).away;
          if (probName) {
            const alreadyShown = top.some(([n]) => n === probName);
            if (!alreadyShown) {
              const existing = byPlayer.get(probName);
              if (existing && rankScore(existing) > 0) {
                // The pitcher had recent games but was filtered out by the
                // top-5 cutoff or games>=2 floor — promote them in.
                if (top.length >= 5) top.pop();
                top.push([probName, existing]);
              } else {
                // No recent games (or only 1) — synthesise a single-game Agg
                // from season totals so the PLAYER IMPACT formatter renders
                // ERA / WHIP / K/9 against the season window.
                const season = probSide?.stats;
                if (season && season.inningsPitched && season.inningsPitched > 0) {
                  // Estimate season starts from total IP at ~5.5 IP/start so
                  // the formatter's IP/start divisor lands in a realistic
                  // range. ERA / WHIP / K/9 are rate stats so they read
                  // identically regardless of the games denominator.
                  const estStarts = Math.max(1, Math.round(season.inningsPitched / 5.5));
                  const synth: Agg = { games: estStarts, sums: {} };
                  synth.sums.outs = Math.round(season.inningsPitched * 3);
                  // ERA = ER * 9 / IP  =>  ER = ERA * IP / 9
                  if (season.era != null) synth.sums.er = Math.round((season.era * season.inningsPitched) / 9);
                  // WHIP = (H + BB) / IP. The MLB formatter computes WHIP
                  // from (hitsAllowed + walksP) / innings, so only the SUM
                  // matters for the surfaced number. Park the entire
                  // baserunner total in hitsAllowed and leave walksP = 0
                  // rather than guessing a H/BB split that the source data
                  // does not give us.
                  if (season.whip != null) {
                    synth.sums.hitsAllowed = Math.round(season.whip * season.inningsPitched);
                    synth.sums.walksP = 0;
                  }
                  if (season.strikeouts != null) synth.sums.kPitcher = season.strikeouts;
                  if (top.length >= 5) top.pop();
                  top.push([probName, synth]);
                }
              }
            }
          }
        }

        if (top.length === 0) return null;

        const fmt = (n: number, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toFixed(d);

        // MLB renders as two clearly labelled subsections per team — Batters
        // (BA/HR/OPS/RBI over the last N games) and Pitchers (ERA/WHIP/K/9
        // and IP/start over the last N starts) — so the model knows which
        // numbers belong to which type of player and can phrase the verdict
        // accordingly. OPS is approximated from (H, BB, HR, AB) since the
        // schema does not store 2B/3B; the formula is a known lower bound:
        //   approxOBP = (H + BB) / (AB + BB)         [omits HBP / SF]
        //   approxSLG = (H + 3*HR) / AB              [treats non-HR hits as 1B]
        //   approxOPS = approxOBP + approxSLG
        // Typical undercount versus true OPS is ~0.03-0.08, well within the
        // model's tolerance for "hot vs cold" framing.
        if (isMLB) {
          const batterLines: string[] = [];
          const pitcherLines: string[] = [];
          for (const [name, a] of top) {
            const s = a.sums;
            const g = a.games || 1;
            const isPitcher = (s.outs ?? 0) > 0 && (s.ab ?? 0) === 0;
            const parts: string[] = [];
            if (isPitcher) {
              const innings = (s.outs ?? 0) / 3;
              const er = s.er ?? 0;
              const ha = s.hitsAllowed ?? 0;
              const wp = s.walksP ?? 0;
              const kp = s.kPitcher ?? 0;
              const era = innings > 0 ? (er * 9) / innings : 0;
              const whip = innings > 0 ? (ha + wp) / innings : 0;
              const k9 = innings > 0 ? (kp * 9) / innings : 0;
              if (innings > 0) parts.push(`${fmt(era, 2)} ERA`);
              if (innings > 0) parts.push(`${fmt(whip, 2)} WHIP`);
              if (innings > 0) parts.push(`${fmt(k9, 1)} K/9`);
              if (innings > 0) parts.push(`${fmt(innings / g, 1)} IP/start`);
              const statsStr = parts.join(', ') || 'limited stats';
              pitcherLines.push(`    - ${name}: ${statsStr} (over his last ${g} starts)`);
            } else {
              const ab = s.ab ?? 0;
              const hits = s.hits ?? 0;
              const hr = s.hr ?? 0;
              const bb = s.walks ?? 0;
              const ba = ab > 0 ? hits / ab : 0;
              const obpDen = ab + bb;
              const approxOBP = obpDen > 0 ? (hits + bb) / obpDen : 0;
              const approxSLG = ab > 0 ? (hits + 3 * hr) / ab : 0;
              const approxOPS = approxOBP + approxSLG;
              if (ab > 0) parts.push(`.${Math.round(ba * 1000).toString().padStart(3, '0')} BA`);
              if (s.hr != null) parts.push(`${hr} HR`);
              if (obpDen > 0) parts.push(`${fmt(approxOPS, 3)} OPS`);
              if (s.rbi != null) parts.push(`${s.rbi} RBI`);
              if (s.hits != null) parts.push(`${fmt(s.hits / g, 1)} H/g`);
              if (bb > 0) parts.push(`${bb} BB`);
              const statsStr = parts.join(', ') || 'limited stats';
              batterLines.push(`    - ${name}: ${statsStr} (over his last ${g} games)`);
            }
          }
          const sections: string[] = [];
          if (batterLines.length) sections.push(`  Batters:\n${batterLines.join('\n')}`);
          if (pitcherLines.length) sections.push(`  Pitchers:\n${pitcherLines.join('\n')}`);
          if (leagueUsesBoxScorePool(match.league)) {
            console.log(`[PROMPT] match=${match.id} ${match.league} player_impact: team=${teamName} surfaced=${top.length} player(s) (batters=${batterLines.length}, pitchers=${pitcherLines.length})`);
          }
          if (sections.length === 0) return null;
          return `${teamName}:\n${sections.join('\n')}`;
        }

        const lines = top.map(([name, a]) => {
          const s = a.sums;
          const g = a.games || 1;
          const parts: string[] = [];
          if (isNBA) {
            if (s.points != null) parts.push(`${fmt(s.points / g)} PPG`);
            if (s.rebounds != null) parts.push(`${fmt(s.rebounds / g)} REB`);
            if (s.assists != null) parts.push(`${fmt(s.assists / g)} AST`);
            if (s.threes != null) parts.push(`${fmt(s.threes / g)} 3PM`);
          } else if (isNFL) {
            // NFL is position-aware via the data signature itself rather than
            // a position label: a player who attempted passes is treated as a
            // passer; one who attempted rushes as a rusher; one with receptions
            // as a receiver; one with only defensive stats (tackles / sacks /
            // INTs) as a defender. A dual-threat QB will get both passing AND
            // rushing lines, which is exactly what we want for a Lamar / Allen
            // verdict.
            if ((s.passAtt ?? 0) > 0) {
              if ((s.passYds ?? 0) > 0) parts.push(`${fmt(s.passYds / g, 0)} pass yds/g`);
              if ((s.passTD ?? 0) > 0) parts.push(`${fmt(s.passTD / g, 1)} pass TD/g`);
              if ((s.intThrown ?? 0) > 0) parts.push(`${fmt(s.intThrown / g, 1)} INT/g`);
              const att = s.passAtt;
              const cmp = s.passComp ?? 0;
              if (att > 0) parts.push(`${fmt((cmp / att) * 100, 0)}% comp`);
            }
            if ((s.rushAtt ?? 0) > 0) {
              if ((s.rushYds ?? 0) > 0) parts.push(`${fmt(s.rushYds / g, 0)} rush yds/g`);
              const att = s.rushAtt;
              const yds = s.rushYds ?? 0;
              if (att > 0) parts.push(`${fmt(yds / att, 1)} YPC`);
              if ((s.rushTD ?? 0) > 0) parts.push(`${fmt(s.rushTD / g, 1)} rush TD/g`);
            }
            if ((s.rec ?? 0) > 0 || (s.recYds ?? 0) > 0) {
              if ((s.rec ?? 0) > 0) parts.push(`${fmt(s.rec / g, 1)} rec/g`);
              if ((s.recYds ?? 0) > 0) parts.push(`${fmt(s.recYds / g, 0)} rec yds/g`);
              if ((s.recTD ?? 0) > 0) parts.push(`${fmt(s.recTD / g, 1)} rec TD/g`);
            }
            // Defender-shaped row: tackles, sacks, or defensive INTs and no
            // offensive workload. We only add a "defender" line when the
            // player has visible defensive stats so a dual-role LB/RB doesn't
            // get a confusing duplicate.
            const hasOffenseLoad = (s.passAtt ?? 0) > 0 || (s.rushAtt ?? 0) > 0 || (s.rec ?? 0) > 0;
            if (!hasOffenseLoad) {
              if ((s.tackles ?? 0) > 0) parts.push(`${fmt(s.tackles / g, 1)} tackles/g`);
              if ((s.sacks ?? 0) > 0) parts.push(`${fmt(s.sacks / g, 2)} sacks/g`);
              if ((s.intDef ?? 0) > 0) parts.push(`${fmt(s.intDef / g, 2)} INT/g`);
            }
          } else if (isAFLLeague) {
            // AFL: disposals + marks + goals + tackles. afltables also gives
            // kicks/handballs/behinds/hitOuts but those are surfaced in the
            // analytics block; here we keep the verdict-line short and stick
            // to the four stats fans most often quote.
            if (s.disposals != null) parts.push(`${fmt(s.disposals / g)} disp/g`);
            if (s.marks != null) parts.push(`${fmt(s.marks / g)} marks/g`);
            if (s.goals != null) parts.push(`${fmt(s.goals / g, 2)} G/g`);
            if (s.tackles != null) parts.push(`${fmt(s.tackles / g)} tackles/g`);
          } else if (isNRL) {
            // NRL stat surfacing (column-reuse: goals=tries, assists=tryAssists).
            if (s.goals != null) parts.push(`${fmt(s.goals / g, 2)} tries/g`);
            if (s.assists != null) parts.push(`${fmt(s.assists / g, 2)} try assists/g`);
            if (s.points != null) parts.push(`${fmt(s.points / g)} pts/g`);
            if (s.tackles != null) parts.push(`${fmt(s.tackles / g, 0)} tackles/g`);
          } else if (isNHL) {
            // NHL is split into skaters vs goalies by the data signature:
            // goalies appear with `saves` populated (and no goals/assists);
            // skaters appear with goals/assists/shots populated. A goalie
            // line surfaces SV%, GAA, and saves/g; a skater line surfaces
            // G/g, A/g, P/g (= G+A), SOG/g, and TOI as MM:SS per game.
            const isGoalie = (s.saves ?? 0) > 0 && (s.goals ?? 0) === 0 && (s.assists ?? 0) === 0;
            if (isGoalie) {
              const sa = s.sot ?? 0;        // shots-against (stored in shotsOnTarget)
              const sv = s.saves ?? 0;
              const ga = Math.max(0, sa - sv);
              const svPct = sa > 0 ? (sv / sa) * 100 : 0;
              const totalSec = s.toiSec ?? 0;
              const gaaDen = totalSec / 60; // total minutes played across the window
              const gaa = gaaDen > 0 ? (ga * 60) / gaaDen : 0;
              if (sa > 0) parts.push(`${fmt(svPct, 1)}% SV%`);
              if (gaaDen > 0) parts.push(`${fmt(gaa, 2)} GAA`);
              if (sv > 0) parts.push(`${fmt(sv / g, 1)} saves/g`);
            } else {
              if (s.goals != null) parts.push(`${fmt(s.goals / g, 2)} G/g`);
              if (s.assists != null) parts.push(`${fmt(s.assists / g, 2)} A/g`);
              if (s.goals != null && s.assists != null) {
                parts.push(`${fmt((s.goals + s.assists) / g, 2)} pts/g`);
              }
              if (s.shots != null) parts.push(`${fmt(s.shots / g, 1)} SOG/g`);
              if (s.toiSec != null && s.toiSec > 0) {
                const avgSec = s.toiSec / g;
                const mm = Math.floor(avgSec / 60);
                const ss = Math.round(avgSec % 60).toString().padStart(2, '0');
                parts.push(`${mm}:${ss} TOI`);
              }
            }
          } else {
            if (s.goals != null) parts.push(`${fmt(s.goals / g, 2)} G/g`);
            if (s.sot != null) parts.push(`${fmt(s.sot / g)} SoT/g`);
            if (s.assists != null) parts.push(`${fmt(s.assists / g, 2)} A/g`);
          }
          const statsStr = parts.join(', ') || 'limited stats';
          return `  - ${name}: ${statsStr} (over his last ${g} games)`;
        });
        // Observability: how many players this league surfaced for this team.
        // Gated on the same league-plug switch as the box-score pool seed so
        // downstream tasks #220–#223 (AFL / NFL / NHL / MLB) inherit this
        // observability automatically the moment they're added to
        // leagueUsesBoxScorePool — no per-league code change needed here.
        if (leagueUsesBoxScorePool(match.league)) {
          console.log(`[PROMPT] match=${match.id} ${match.league} player_impact: team=${teamName} surfaced=${top.length} player(s)`);
        }
        return `${teamName}:\n${lines.join('\n')}`;
      };

      const [homeBlock, awayBlock] = await Promise.all([
        buildTeamBlock(homeTeam.id, homeTeam.name),
        buildTeamBlock(awayTeam.id, awayTeam.name),
      ]);
      if (!homeBlock && !awayBlock) return '';
      return `\n\nPLAYER IMPACT (recent per-game averages — these are the ONLY player numbers you may cite, and you MUST copy both the number and the "over his last N games" window verbatim):\n${homeBlock ?? `${homeTeam.name}: no recent player stats`}\n\n${awayBlock ?? `${awayTeam.name}: no recent player stats`}\n`;
    } catch (err) {
      console.warn('[PREDICTION ENGINE] Failed to build player impact block:', err);
      return '';
    }
  })();

  // MARKET DISAGREEMENT FLAG — when our model and the consensus market disagree
  // by >10 percentage points, force the verdict to acknowledge it. This stops
  // the model from quietly going against the books with high confidence.
  let marketDisagreementBlock = '';
  if (marketImpliedHomeProb != null && analyticsResult?.homeWinProbability != null) {
    const modelHomeProb = analyticsResult.homeWinProbability / 100;
    const gap = modelHomeProb - marketImpliedHomeProb; // positive = we're higher on home
    const gapPct = Math.abs(gap) * 100;
    if (gapPct > 10) {
      const ourSide = modelHomeProb > marketImpliedHomeProb ? homeTeam.name : awayTeam.name;
      const marketSide = marketImpliedHomeProb > 0.5 ? homeTeam.name : awayTeam.name;
      marketDisagreementBlock = `
=== MARKET DISAGREEMENT FLAG ===
Our model: ${(modelHomeProb * 100).toFixed(0)}% on ${homeTeam.name} | Market consensus: ${(marketImpliedHomeProb * 100).toFixed(0)}% on ${homeTeam.name}
That is a ${gapPct.toFixed(0)}-point gap. The market favors ${marketSide}; we are leaning ${ourSide}.
MANDATORY in your verdict: explicitly acknowledge this gap with a phrase like "the market disagrees with us here" or "we're going against the consensus on this one" — and give the SPECIFIC reason from the data above (a player-impact number, a matchup mismatch, an injury) that justifies overriding the consensus. If you cannot point to a specific data-backed reason, lower your confidence to 50-58 instead of forcing the pick.
`;
    }
  }

  const prompt = `You are "The Machine" - an elite sports prediction AI system with learning capabilities. Analyze this ${match.league} match using real data, past predictions, and lessons learned from previous matchups.${historicalInfo}
${dataAvailability}${analyticsGuidance}${seasonContextBlock}${matchContextBlock}${propSignalsBlock}${sbrMarketBlock}${marketDisagreementBlock}${playerImpactBlock}${oddsContextEducation}
MATCH DETAILS:
- League: ${match.league}
- Home Team: ${homeTeam.name}
- Away Team: ${awayTeam.name}
- Match Time: ${match.startTime.toISOString()}

${oddsInfo}

${teamStatsInfo}${rosterInfo}${newsInfo}${injuryInfo}${playerAttributionInfo}

TASK: Generate a prediction with the following structure:

1. PREDICTION: ${isSoccerLeague(match.league) ? `Choose either "HOME", "AWAY", or "DRAW" as the outcome. DRAW is a fully valid and expected result in EPL (~26% of matches end in draws). The analytics draw probability is ${analyticsResult.drawProbability}% — if it is above 20%, DRAW should be strongly considered as your pick. Do NOT default to HOME or AWAY just because they are familiar; pick DRAW whenever the data supports it.` : match.league === 'AFL' ? 'Choose either "HOME", "AWAY", or "DRAW" as the outcome. AFL draws ARE valid (rare but real) - include DRAW if analytics suggest a very tight, evenly matched contest' : 'Choose either "HOME" or "AWAY" as the winner. This sport does not have draws - you MUST pick either HOME or AWAY'}
2. CONFIDENCE: Provide a confidence percentage (35-85%) based on ANALYTICS STRENGTH
   - Use 35-50% for very uncertain matches (evenly matched analytics, conflicting factors, limited data quality)
   - Use 50-65% for moderately confident picks (slight analytical edge, one or two favorable factors)
   - Use 65-80% for fairly confident picks (clear analytical advantage, multiple strong factors aligned)
   - Use 80-85% for very strong picks (overwhelming analytical consensus, all major factors decisive)
   - NOTE: If analytics disagree with market (VALUE), this typically INCREASES confidence by 5-10%
3. FULL ANALYSIS: Write a STRUCTURED analysis in this EXACT format (copy this structure precisely):

   VERDICT: [One blunt, memorable sentence about THIS specific game. HARD RULES — every verdict MUST satisfy ALL of:
   A. Name a SPECIFIC player by name (use the PLAYER IMPACT block above for the actual numbers). The player name MUST appear in the VERIFIED PLAYER POOL above — if not, do NOT name them, refer generically. Never assign a player to a team they are not listed on. Surnames count: "Embiid" must also be in the pool.
   B. Cite at least ONE concrete number — PPG, recent form, a percentage, an injury impact, a recent stat line. No adjectives standing in for stats.
   C. State the on-court / on-pitch MECHANISM that decides the game (matchup, defensive scheme, lineup gap, pitcher hand, venue split). Not "advantage", not "factor".
   D. Sound like a sharp human analyst, not an AI summary.

   BANNED PHRASES — if you use ANY of these your verdict FAILS and gets rewritten:
   ✗ "decisive factor" / "the decisive factor in this matchup"
   ✗ "in this matchup"
   ✗ "home court advantage" / "home-field advantage" / "home ground advantage" (say WHY home matters — crowd, altitude, dimensions, travel — with a number)
   ✗ "scoring prowess" / "offensive prowess" / "defensive prowess"
   ✗ "recent struggles" / "recent form" (give the actual record or stat)
   ✗ "X will be the [anything]" — passive future-tense fortune-telling
   ✗ "the X factor" / "X-factor" (this belongs in the X-Factor section, not the verdict)
   ✗ "with [Team]'s ... and [Team]'s ..., [Player]'s ... will be ..." — this is the AI-template sentence shape; do NOT write it
   ✗ "superior" / "elite" / "dominant" without a number attached
   ✗ "look poised to" / "set to" / "primed to"

   STRONG MOVES (use these — they make verdicts feel sharp, not generic):
   ✓ Cite the PLAYER IMPACT block. Copy BOTH the number AND the "over his last N games" window VERBATIM from the block. If the block says "Edwards: 31.4 PPG, 4.2 REB (over his last 10 games)", you may write "Edwards is averaging 31.4 PPG over his last 10 games" — but you MAY NOT write "31 PPG over his last 5" or "32 PPG over his last 8" or any other made-up number/window combination.
   ✓ Cite the MARKET SIGNALS block when present (refer to it generically as "the market", "books", or "consensus" — NEVER name a data source or website):
     - Sharp/public divergence: "line moved 1.5 toward Denver but only 38% of tickets are on them — that's sharp money on the dog"
     - Line movement: "the total opened at 224.5 and is now 229 — books are chasing over money"
     - Lopsided public: "78% of public tickets on the Lakers and the line still hasn't moved — books are happy to take that side"
     - Market-implied prob vs our model: "market is pricing the Heat at 47% and our model has them at 56% — that's a 9-point edge"
     - Key-number crossing: "spread crossed 3 from -2.5 to -3.5 — that half-point swing changes the whole cover math in the NFL"
     - Soft-line outliers: "one book still has Boston -5.5 while the rest of the market sits on -7 — that's the price to grab"
   ✓ Cite a real injury, lineup change, or pitcher matchup from the data above

   STRUCTURE TO AVOID (rejected on sight):
   "With [Team A]'s [generic strength] and [Team B]'s [generic weakness], [Player]'s [adjective + noun] will be the decisive factor in this matchup."

   BAD (the exact pattern to avoid): "With the Minnesota Timberwolves' home court advantage and the Denver Nuggets' recent struggles on the road, Anthony Edwards' scoring prowess will be the decisive factor in this matchup."
   GOOD (NBA, rewrite of above): "Anthony Edwards is averaging 31.4 points and 9 threes per game over his last 10, and Denver has no perimeter defender who can stay in front of him without help — every Wolves possession ends in a switch onto Murray or Jokić." (the "31.4", "9", and "last 10" all match the PLAYER IMPACT block exactly — no rounding, no window-substitution)

   BAD: "The Lakers will dominate the Clippers with their superior Elo rating."
   GOOD (NBA): "With Anthony Davis questionable and their backup centre logging 12 minutes a night all season, the Lakers walk into the second half missing their only real rim protection while Kawhi has been getting to the line 9 times a game."

   BAD: "Manchester City will overpower Brentford through their superior quality."
   GOOD (EPL): "Haaland against a Brentford backline missing their first-choice centre-back is the clearest mismatch of the weekend — he is on 0.94 xG per 90 against bottom-half sides this season."

   BAD: "The Chiefs will dominate the Raiders with their superior record."
   GOOD (NFL): "Mahomes has 11 TDs and zero picks in his last three games against Las Vegas, and the Raiders' pass rush ranks 28th in pressure rate — he gets a clean pocket and the game ends in the third quarter."

   BAD: "The Dodgers will beat the Padres due to their better pitching."
   GOOD (MLB): "Kershaw is throwing to a Padres lineup hitting .198 against lefties, and their two best bats — Tatis and Machado — are a combined 4-for-31 against him lifetime."]

   📊 Key Metrics
   - [Most decisive stat with sharp context, e.g., "Warriors Home ORtg: 118.4 (Top 6 in NBA)"]
   - [Injury or health impact metric, e.g., "Grizzlies Missing PPG: −48.3 (gutted rotation)"]
   - [Third metric — defensive, Elo, or form, e.g., "Opponent 3PT% Allowed: 31.9% (GSW Top 5)"]
   - [Optional 4th-5th metrics if highly decisive]

   🩼 Injuries
   ${match.league === 'NBA' ? '[Team]: [Player 1] (Out), [Player 2] (Questionable)' : '[Team]: [Player 1] (Out), [Player 2] (Questionable)'}
   [Only list teams WITH injuries - omit entirely if both teams are healthy]

   🔑 The Edge:
   [MANDATORY STRUCTURE — follow this exactly:
   Sentence 1: Open with ONE concrete number or player name from the analytics/injury data above. Not a general statement — a specific fact. Any player named MUST appear in the VERIFIED PLAYER POOL above — never invent or misattribute a player. Examples: "Jalen Williams is out and OKC's bench scores 14 fewer points without him." or "Brooklyn's eFG% of 48.3% ranks 27th in the league."
   Sentence 2: Describe the specific on-court mechanism — HOW does this lead to the outcome? Name positions, matchups, or systems. Examples: "Without Williams as a ball-handler, OKC's half-court offence collapses into Gilgeous-Alexander iso, which Brooklyn's switching defence was built to stop." or "Brooklyn has to switch everything, and that means Nicolas Claxton — a non-shooter — ends up on the perimeter."
   Sentence 3 (OPTIONAL — include ONLY if the analytics block contains data that supports a specific timing claim, e.g. quarter-by-quarter splits, late-game collapse stats, bench rotation depth). If you do not have such data, OMIT sentence 3 entirely — do NOT fabricate "the decisive moment will come in the fourth quarter" or any similar quarter/timing claim. A 2-sentence Edge with a real fact and a real mechanism is FAR better than a 3-sentence Edge with a fabricated timing claim.

   FORBIDDEN PHRASES — if you use any of these, your Edge FAILS:
   ✗ "team cohesion"
   ✗ "well-executed game plan"
   ✗ "exploit defensive weaknesses" (too vague — say WHICH weakness and HOW)
   ✗ "decisive factor" (don't state it, show it)
   ✗ "ability to capitalize"
   ✗ "tactical flexibility"
   ✗ "strong offense" / "strong defense" (say WHY — eFG%, turnover rate, etc.)
   ✗ "record-breaking performance" (state the actual record or stat)
   ✗ "overwhelming advantage" (quantify it)
   ✗ "well-documented" / "well-known"

   Sport-specific questions to answer in your 3 sentences:
   ${match.league === 'NBA' ? 'NBA: Which star player creates the key mismatch? What does the turnover/eFG% differential translate to in actual scoring? When does the gap open up (1st half, 4th quarter)?' : ''}
   ${match.league === 'EPL' ? 'EPL: Which specific player exploits which specific opposing weakness? How does the Elo/form differential translate to chances created? Where on the pitch does the decisive moment happen?' : ''}
   ${match.league === 'NFL' ? 'NFL: Which QB/receiver matchup wins the day? What does the turnover differential translate to in field position? Which red zone situation matters most?' : ''}
   ${match.league === 'MLB' ? 'MLB: What does the starting pitcher matchup mean for the first 5 innings? Which lineup weakness gets exposed? How does the bullpen situation affect late-game scoring?' : ''}]
   Projected Score: ${projectedScores.awayTeamName} ${projectedScores.awayScore} - ${projectedScores.homeScore} ${projectedScores.homeTeamName}

   ⚡ X-Factor: [1 sentence about the one thing that could flip this game. Name a specific player or situation — not a generic "if they play better" statement.]

   CRITICAL RULES:
   - VERDICT: One blunt sentence. Name a specific player OR specific mismatch. Never use "analytical advantage" or "superior quality" as the reason.
   - Key Metrics: 3-5 bullet points with REAL numbers from analytics with sharp context
   - Injuries: List each player individually with their status. If both teams healthy, omit section
   - The Edge: 3 sentences, each one specific — open with a concrete fact, explain the mechanism, describe when it unfolds
   - X-Factor: 1 sentence naming a specific player or situation.
   - Projected Score: USE THE CALCULATED SCORES: ${projectedScores.awayTeamName} ${projectedScores.awayScore} - ${projectedScores.homeScore} ${projectedScores.homeTeamName}

   VOICE RULES (MANDATORY - "The Machine" voice):
   - BANNED WORDS: may, could, might, should, appears to, seems to, likely, potentially, possibly, arguably, it looks like, tends to
   - Every sentence MUST be declarative. State what IS, not what "could be"
   - Use active voice. "Golden State controls the paint" NOT "Golden State may control the paint"
   - Be vivid and specific — name players, describe dynamics, paint a picture
   - No generic filler phrases. Every sentence must earn its place.

   ANTI-HALLUCINATION RULES (MANDATORY):
   - Use ONLY metrics from the ANALYTICS BREAKDOWN above
   - NEVER fabricate specific odds, exact player stats not provided, or records
   - PLAYER STATS ARE THE BIGGEST HALLUCINATION RISK. For any sentence that contains a player name AND a number, ALL THREE of (the player name, the number, the window "over his last N games") MUST appear together on the SAME LINE of the PLAYER IMPACT block. You may NOT recompute, round, average, substitute a different window, OR ATTRIBUTE ONE PLAYER'S STAT TO A DIFFERENT PLAYER. Two specific failure modes that get rejected:
     ✗ Window/number fabrication: "Tatum has 12.6 RPG over his last 5" when the block says "Tatum: 9.9 REB (over his last 22 games)"
     ✗ Cross-player transposition: "Tatum is averaging 26.7 PPG over his last 10 games" when the block shows "Tatum: 24.3 PPG (over his last 10 games)" and "Brown: 26.7 PPG (over his last 10 games)" — you grabbed Brown's number and put it on Tatum.
     Before writing any stat sentence, find the EXACT line in the PLAYER IMPACT block for that player and copy the number from THAT line only.
   - If a number is NOT available, describe it qualitatively: "superior defensive efficiency" not "DRTG 108.5"
   - /100 COMPOSITE RATINGS (offensive rating, defensive rating, recent form score, pitching rating, health score, injury impact) ARE ABSTRACT INDEX SCORES, NOT SPORT-MEANINGFUL UNITS. You MAY NOT subtract two of these scores and frame the difference as a gap in goals, points, runs, tries, or any real-world unit. Use ONLY the magnitude labels already supplied in the analytics block (WELL-BELOW-AVERAGE, BELOW-AVERAGE, LEAGUE-AVERAGE, ABOVE-AVERAGE, ELITE) — describe each team's level individually, never the numeric difference. Specific examples that get rejected:
     ✗ "a 24.0-point gap in offensive output" (built from 78/100 minus 54/100 — 24 is not goals or points)
     ✗ "their defensive rating of 64/100 will keep the score down" (a /100 index does not predict goals conceded)
     ✗ "a 30-point form gap" (recentFormScore is /100, not actual points)
     ✓ "Leeds are ELITE offensively, Burnley are LEAGUE-AVERAGE — Leeds is the more dangerous attacking side."
   - NEVER use "dominate", "comprehensive win", or "walk all over" unless the injury data shows the opponent is missing 10+ PPG — if the analytics show a modest edge, describe a modest edge
   - NEVER write fabricated narrative dressing around real numbers. The following are all FABRICATIONS unless backed by a specific data point:
     ✗ "the decisive moment will come in the [first/second/third/fourth] quarter" — you do not have quarter-by-quarter data
     ✗ "[Team]'s bench will outscore [Other Team]'s bench" — unless the analytics block has both bench numbers
     ✗ "running hot" / "on a hot streak" / "in form" — cite the actual stat, not the vibe
     ✗ "[Player] struggles to contain [other player]" / "the [position] battle favours" — unless explicitly in the matchup data

   FINAL VERIFICATION CHECKLIST — before you submit, you MUST run this check on every player name you wrote:
   1. For EACH player name appearing anywhere in your VERDICT, Key Metrics, Injuries, Edge, X-Factor, or Rationale sections, locate that exact name in the VERIFIED PLAYER POOL above. If you cannot find it (including surname-only references), REWRITE that sentence to remove the player from it entirely. Do NOT swap in a placeholder like "their lead scorer", "a key starter", or "their star" — those are also stripped by the validator. Either reference a different verified pool player, or rewrite the sentence at the team level (pace, ratings, recent form, head-to-head).
   2. For EACH player name, verify they are listed under the team you are attributing them to. If you put a player on the wrong team, REWRITE.
   3. Your training data is OUTDATED. The live data above is the only valid source for which player is on which team — never override it from memory.
   4. Scan your output for forbidden placeholder phrases ("their lead scorer", "their leading scorer", "a key starter", "their key player", "their star", "their ace", "their starting [position]", "their top scorer", "their best player"). REWRITE every sentence containing one of these to use a verified pool name OR pure team-level analysis.

4. RATIONALE: Provide exactly 4 sharp bullet points — each one a decisive reason. Under 100 characters each. Write them like a sharp analyst, not a stat sheet.

EXAMPLE of required format (NBA — adapt the sport-specific language for ${match.league}):

VERDICT: Memphis walked into this game missing half their rotation and Golden State's switch-everything defence has no one to switch against.

📊 Key Metrics
- Warriors Home ORtg: 118.4 (Top 6 in NBA)
- Grizzlies Missing PPG: −48.3 (skeleton crew)
- Opponent 3PT% Allowed: 31.9% (GSW Top 5)
- Home Advantage: +10 points

🩼 Injuries
Grizzlies: Vince Williams Jr. (Out), Ty Jerome (Out), Brandon Clarke (Out), Zach Edey (Out)

🔑 The Edge:
Memphis can't generate half-court offence without their bigs setting screens — Draymond Green reads every action before it starts. Curry and Thompson feast on the transition buckets that come after Memphis' desperate push-pass turnovers. Golden State doesn't need to run anything special; they just have to play their game against a team that can't run anything at all.
Projected Score: [Use the calculated scores provided above]

⚡ X-Factor: If Draymond picks up two quick fouls, Memphis' pace-and-space attack suddenly has room to breathe.${match.league === 'NRL' ? `

ADDITIONAL NRL-SPECIFIC EXAMPLE (this is the style and vocabulary you must use — names and per-game stats taken VERBATIM from the PLAYER IMPACT block above; do NOT invent NBA-style stats for an NRL match):

VERDICT: Reece Walsh's 1.20 tries per game over his last 5 games will exploit the Cowboys' fragile right-edge defence as the Broncos turn early possession into points.

📊 Key Metrics
- Broncos Tries Per Game: 4.2 (Top 4 in NRL)
- Cowboys Tries Conceded Per Game: 4.1 (Bottom 6)
- Home Advantage: +5 points

🩼 Injuries
Cowboys: Reuben Cotter (Out)

🔑 The Edge:
Reece Walsh is averaging 1.20 tries per game over his last 5 games and the Cowboys' edge defence has been leaking line breaks all season. Adam Reynolds' kicking game pins teams deep, then Brisbane's forward pack churns through metres until Walsh and Payne Haas get the ball in space. North Queensland's response usually comes through Tom Dearden, but their forwards aren't winning the post-contact metres they need to set up clean attacking platforms.
Projected Score: [Use the calculated scores provided above]

⚡ X-Factor: If Tom Dearden can keep the Cowboys' completion rate above 80%, Brisbane's middle has to defend long sets and the early-game momentum swings.

NRL VOCABULARY HINTS (use only stats / phrasing the data above supports):
  • "tries" not "goals" for line-ins; "try assists" not "passes"; "metres" / "post-contact metres" / "line breaks" / "tackle busts" only when explicitly cited in the analytics block.
  • Score format is e.g. "Broncos 28 - Cowboys 18" (no goals.behinds notation — that's AFL; no PPG — that's NBA).
  • "edge defence" / "middle forwards" / "halves combination" are the legitimate position groupings.
  • A draw is possible after golden point but rare — only mention it if the projected margin is < 2.
  • NRL-ONLY VOCABULARY RULE: You MUST NOT reference soccer/football metrics (xG, xGA, possession %, PPDA, npxG), basketball metrics (eFG%, TOV%, ORB%, FTr, pace, ORtg/DRtg per 100 possessions, Four Factors, shot quality index), gridiron metrics (pass yds, rush yds, comp%, sacks/g), baseball metrics (ERA, OPS, WHIP), or AFL terminology (disposals, marks, hit-outs, behinds, goals.behinds). NRL is rugby league — stick to tries, try assists, completion rate, field position, metres, line breaks, and the position groupings above.
` : ''}${match.league === 'AFL' ? `

ADDITIONAL AFL-SPECIFIC EXAMPLE (this is the style and vocabulary you must use — names and per-game stats taken VERBATIM from the PLAYER IMPACT block above; do NOT invent NBA-style stats for an AFL match):

VERDICT: Marcus Bontempelli's 30.1 disposals and 0.83 goals per game over his last 6 games will be too much for Geelong's mids to handle as the Bulldogs control the contest at the coalface.

📊 Key Metrics
- Bulldogs Disposal Differential: +18.4 (Top 3 in AFL)
- Geelong Tackles Inside 50: 8.1/g (Bottom 6)
- Home Advantage: +9 points

🩼 Injuries
Cats: Patrick Dangerfield (Out)

🔑 The Edge:
Marcus Bontempelli is averaging 30.1 disposals and 0.83 goals per game over his last 6 games and the Cats are missing the midfield strength to slow him down. Tim English provides the ruck platform, and Aaron Naughton's 5.2 marks per game punishes any one-on-one. Geelong's response usually starts with Jeremy Cameron up forward, but without Dangerfield winning the contested ball through the middle, the supply line dries up by the third quarter.
Projected Score: [Use the calculated scores provided above]

⚡ X-Factor: If Geelong can win the early hit-out battle and slow the Bulldogs' clearance work, the contest stays close into the last quarter.

AFL VOCABULARY HINTS (use only stats / phrasing the data above supports):
  • "disposals" / "marks" / "goals" / "tackles" — these are the four stats in the PLAYER IMPACT block. Other AFL terms ("clearances", "inside 50s", "contested possessions", "hit-outs") are only valid if quoted from the analytics block above.
  • Score format is "Bulldogs 14.10 (94) — Geelong 11.8 (74)" — goals.behinds (total). Never PPG (that's NBA), never tries (that's NRL).
  • Use "the contest" / "at the coalface" / "stoppages" / "forward 50" / "ruck contest" for AFL flavour.
  • A draw is genuinely possible — if the projected margin is under 4 points, mention the draw scenario.
` : ''}${match.league === 'NFL' ? `

ADDITIONAL NFL-SPECIFIC EXAMPLE (this is the style and vocabulary you must use — names and per-game stats taken VERBATIM from the PLAYER IMPACT block above; do NOT invent NBA-style stats for an NFL match):

VERDICT: Patrick Mahomes' 287 pass yds and 2.4 pass TD/g over his last 5 games will pick apart a Broncos secondary that's surrendered 280+ pass yds in 6 of 8 home games.

📊 Key Metrics
- Chiefs Pass Yds Per Game: 281 (Top 6 in NFL)
- Broncos Pass Yds Allowed: 254/g (Bottom 10)
- Home Advantage: +2.5 points

🩼 Injuries
Broncos: Patrick Surtain II (Questionable)

🔑 The Edge:
Patrick Mahomes is averaging 287 pass yds and 2.4 pass TD/g over his last 5 games and the Broncos are without their top corner. Travis Kelce is averaging 6.2 rec/g and 71 rec yds/g, and Denver's linebackers have struggled in coverage all year. Bo Nix has had moments but is averaging 1.0 INT/g, and a one-score game with Mahomes on the other sideline rarely ends well for the Broncos.
Projected Score: [Use the calculated scores provided above]

⚡ X-Factor: If the Chiefs' offensive line gives up 3+ sacks like they did last week, the Broncos can stay in the game by bleeding clock with Javonte Williams.

NFL VOCABULARY HINTS (use only stats / phrasing the data above supports):
  • "pass yds" / "pass TD" / "INT" / "comp%" for QBs; "rush yds" / "YPC" / "rush TD" for RBs; "rec" / "rec yds" / "rec TD" for WRs/TEs; "tackles/g" / "sacks/g" / "INT/g" for defenders (DE / LB / DB / S). These are the only player stats in the PLAYER IMPACT block — do not invent stats not present in it.
  • Score format is e.g. "Chiefs 27 - Broncos 20" — never PPG (that's NBA), never tries (NRL), never goals.behinds (AFL).
  • "secondary" / "front seven" / "offensive line" / "red zone" / "third-down conversion" are legitimate NFL position groupings — only cite specific numbers if the analytics block provides them.
  • A tie is technically possible but vanishingly rare — only mention if the projected margin is exactly 0.
` : ''}${match.league === 'NHL' ? `

ADDITIONAL NHL-SPECIFIC EXAMPLE (this is the style and vocabulary you must use — names and per-game stats taken VERBATIM from the PLAYER IMPACT block above; do NOT invent NBA-style stats for an NHL match):

VERDICT: Connor McDavid's 1.60 pts/g and 3.8 SOG/g over his last 10 games will be too much for a Kings team that's surrendered 3+ goals in 6 of their last 8 home tilts.

📊 Key Metrics
- Oilers Goals For/Game: 3.6 (Top 5 in NHL)
- Kings Goals Against/Game: 3.1 (Bottom 12)
- Home Advantage: +0.3 goals

🩼 Injuries
Kings: Drew Doughty (Out)

🔑 The Edge:
Connor McDavid is averaging 1.60 pts/g and 3.8 SOG/g over his last 10 games and the Kings are missing the right-shot D-man who normally takes the McDavid matchup. Leon Draisaitl is averaging 1.30 pts/g and the Oilers' top power-play unit converts at over 28%, which punishes a Kings PK that ranks bottom-10 in the league. Stuart Skinner is posting a 91.2% SV% over his last 10 starts, and Anze Kopitar's even-strength line is going to need to bury its few looks to make this competitive.
Projected Score: [Use the calculated scores provided above]

⚡ X-Factor: If Darcy Kuemper steals one in net, the Kings can frustrate the Oilers' top six and the chalk pick gets uncomfortable.

NHL VOCABULARY HINTS (use only stats / phrasing the data above supports):
  • Skater stats: "G/g" / "A/g" / "pts/g" / "SOG/g" (shots on goal per game) / "TOI" (time on ice as MM:SS).
  • Goalie stats: "SV%" / "GAA" / "saves/g". These are the only goalie stats surfaced; do not invent W-L records, quality starts, or shutouts.
  • Score format is "Oilers 4 - Kings 2" — never PPG (NBA), never tries (NRL), never goals.behinds (AFL), never pass yds (NFL).
  • Legitimate NHL position groupings: "top six" / "fourth line" / "first PP unit" / "PK" (penalty kill) / "right-shot D" / "shutdown pair" — only cite specific percentages (PP%, PK%) if the analytics block provides them.
  • Overtime / shootout decides ties in the regular season, so a "draw" is impossible — pick HOME or AWAY.
` : ''}${match.league === 'MLB' ? `

ADDITIONAL MLB-SPECIFIC EXAMPLE (this is the style and vocabulary you must use — names and per-game stats taken VERBATIM from the PLAYER IMPACT block above; do NOT invent NBA-style stats for an MLB match):

VERDICT: Aaron Judge is hitting .312 with 8 HR and a .985 OPS over his last 15 games and Boston's Kutter Crawford has carried a 5.10 ERA over his last 4 starts, giving the Yankees the bat-vs-arm edge in the Bronx tonight.

📊 Key Metrics
- Yankees Runs/Game: 5.1 (Top 6 in MLB)
- Red Sox Bullpen ERA: 4.62 (Bottom 10)
- Home Advantage: +0.4 runs

🩼 Injuries
Red Sox: Triston Casas (Out)

🔑 The Edge:
Aaron Judge is averaging .312 BA with 8 HR and a .985 OPS over his last 15 games and the Red Sox are running Kutter Crawford out as the probable starter with a 5.10 ERA and 1.42 WHIP over his last 4 starts. Anthony Volpe is getting on base ahead of Judge often enough that the slugger keeps coming up with traffic. New York's Gerrit Cole has a 2.85 ERA and 9.8 K/9 over his last 5 starts, which is a tough top-of-the-order matchup for a Boston lineup missing Casas in the middle.
Projected Score: [Use the calculated scores provided above]

⚡ X-Factor: If Boston's bullpen can get to the 7th down only one or two, their lefty matchups against Judge late in the game could swing things — but that's a tall ask against this Yankees order.

MLB VOCABULARY HINTS (use only stats / phrasing the data above supports):
  • Hitter stats: "BA" (batting average, e.g. .312) / "HR" / "OPS" (on-base + slugging, e.g. .985) / "RBI" / "H/g" / "BB" (walks). The PLAYER IMPACT block lists each batter under a "Batters:" subsection; do NOT cite OBP or SLG individually unless surfaced.
  • Pitcher stats: "ERA" / "WHIP" / "K/9" / "IP/start". The PLAYER IMPACT block lists each pitcher under a "Pitchers:" subsection. Quality-starts, holds, blown saves and W-L records are only valid if quoted from the analytics block.
  • Score format is "Yankees 6 - Red Sox 3" — runs, never PPG (NBA), never tries (NRL), never goals.behinds (AFL), never pass yds (NFL).
  • Legitimate MLB position groupings: "top of the order" / "the heart of the lineup" / "bullpen" / "starting rotation" / "lefty matchup" / "RHP vs LHB" — only cite specific splits if the analytics block provides them.
  • A tie is impossible (extra innings decides every game) — pick HOME or AWAY.
` : ''}

Respond in this exact JSON format:
{
  "pick": ${(isSoccerLeague(match.league) || match.league === 'AFL') ? '"HOME" or "AWAY" or "DRAW"' : '"HOME" or "AWAY"'},
  "confidence": 35-85,
  "verdict": "one punchy sentence about the game outcome",
  "fullAnalysis": "full structured analysis starting with VERDICT line, then sections as shown...",
  "rationale": ["sharp analyst take 1", "sharp analyst take 2", "sharp analyst take 3", "sharp analyst take 4"]
}`;

  try {
    const startTime = Date.now();
    
    const completion = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [
        {
          role: "system",
          content: "You are The Machine, an expert sports prediction AI. Always respond with valid JSON only.",
        },
        {
          role: "user",
          content: prompt,
        },
      ],
      temperature: 0.70,
      max_tokens: 2200,
    });

    const latency = Date.now() - startTime;
    console.log(`[PREDICTION ENGINE] Groq request completed in ${latency}ms`);

    let responseText = completion.choices[0]?.message?.content || "";
    
    // Extract JSON object from response (may have markdown code blocks)
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error("No JSON found in LLM response");
    }
    
    responseText = jsonMatch[0];

    // Pre-process: convert backtick-delimited string values to proper JSON strings.
    // Groq sometimes emits: "fullAnalysis": `...multiline...` instead of valid JSON strings.
    const convertBacktickStrings = (text: string): string => {
      return text.replace(/"(\w+)":\s*`([\s\S]*?)`/g, (_m, key, content) => {
        const escaped = content
          .replace(/\\/g, '\\\\')
          .replace(/"/g, '\\"')
          .replace(/\r\n/g, '\\n')
          .replace(/\n/g, '\\n')
          .replace(/\r/g, '\\n')
          .replace(/\t/g, '\\t');
        return `"${key}": "${escaped}"`;
      });
    };
    responseText = convertBacktickStrings(responseText);

    // Robust JSON parsing that handles control characters and malformed strings
    // Strategy: Normalize control characters BEFORE attempting to parse
    const normalizeJsonString = (json: string): string => {
      // This approach fixes literal newlines/tabs/etc that break JSON parsing
      // We'll manually walk through the string and fix unescaped control chars in string contexts
      
      let result = '';
      let inString = false;
      let escapeNext = false;
      
      for (let i = 0; i < json.length; i++) {
        const char = json[i];
        
        if (escapeNext) {
          // Previous char was backslash, keep current char as-is
          result += char;
          escapeNext = false;
          continue;
        }
        
        if (char === '\\') {
          result += char;
          escapeNext = true;
          continue;
        }
        
        if (char === '"') {
          result += char;
          inString = !inString;
          continue;
        }
        
        // Only process control characters when inside a string
        if (inString) {
          if (char === '\n') {
            result += '\\n';
            continue;
          }
          if (char === '\r') {
            result += '\\r';
            continue;
          }
          if (char === '\t') {
            result += '\\t';
            continue;
          }
          // Handle other control characters (ASCII 0-31 except those above)
          const charCode = char.charCodeAt(0);
          if (charCode < 32) {
            // Skip other control chars
            continue;
          }
        }
        
        result += char;
      }
      
      return result;
    };
    
    let parsed;
    try {
      // Try parsing directly first
      parsed = JSON.parse(responseText);
    } catch (parseError) {
      // If that fails, normalize control characters and try again
      try {
        const normalizedJson = normalizeJsonString(responseText);
        parsed = JSON.parse(normalizedJson);
      } catch (secondError) {
        console.error('[PREDICTION ENGINE] Original error:', parseError);
        console.error('[PREDICTION ENGINE] Normalized parsing error:', secondError);
        console.error('[PREDICTION ENGINE] Response text:', responseText.substring(0, 1000));
        throw new Error("Failed to parse LLM JSON response");
      }
    }

    const sources = [];
    
    if (oddsData) {
      sources.push({
        title: `Odds from ${oddsData.bookmakers[0]?.title || 'The Odds API'}`,
        url: "https://the-odds-api.com",
        kind: "odds",
        capturedAt: new Date().toISOString(),
      });
    }
    
    if (homeTeamInfo || awayTeamInfo) {
      sources.push({
        title: "Team Statistics - ESPN",
        url: "https://www.espn.com",
        kind: "stats",
        capturedAt: new Date().toISOString(),
      });
    }

    // Add match preview news
    if (newsArticles.length > 0) {
      newsArticles.slice(0, 2).forEach(article => {
        sources.push({
          title: article.title,
          url: article.link,
          kind: "news",
          capturedAt: new Date().toISOString(),
        });
      });
    }
    
    // Add team form news
    if (homeFormNews.length > 0 || awayFormNews.length > 0) {
      const formArticles = [...homeFormNews, ...awayFormNews].slice(0, 2);
      formArticles.forEach(article => {
        sources.push({
          title: article.title,
          url: article.link,
          kind: "news",
          capturedAt: new Date().toISOString(),
        });
      });
    }
    
    // Add player-specific news
    if (playerNews.length > 0) {
      playerNews.slice(0, 2).forEach(article => {
        sources.push({
          title: article.title,
          url: article.link,
          kind: "news",
          capturedAt: new Date().toISOString(),
        });
      });
    }
    
    // Add breaking news if available
    if (breakingNews.length > 0) {
      breakingNews.forEach(article => {
        sources.push({
          title: `⚠️ BREAKING: ${article.title}`,
          url: article.link,
          kind: "news",
          capturedAt: new Date().toISOString(),
        });
      });
    }

    if (sources.length === 0) {
      sources.push({
        title: "ESPN Stats & Analytics",
        url: "https://www.espn.com",
        kind: "stats",
        capturedAt: new Date().toISOString(),
      });
    }

    // Add injury data source if available
    if (injuryData.length > 0) {
      sources.push({
        title: "NBA Injury Reports - RapidAPI",
        url: "https://rapidapi.com/nichustm/api/nba-injuries-reports",
        kind: "injuries",
        capturedAt: new Date().toISOString(),
      });
    }

    // Get critical injuries for storage
    // Note: RapidAPI returns league-wide injuries without team associations.
    // We store them as league context, and the AI uses this data when
    // making predictions by contextualizing which players affect each matchup.
    const criticalInjuries = getCriticalInjuries(injuryData);

    // Apply isotonic calibration to raw confidence (Phase 1 ML enhancement)
    const rawConfidencePct = Math.min(Math.max(parsed.confidence || 65, 55), 85);
    let calibratedConfidencePct = rawConfidencePct; // Default to raw if calibration unavailable
    let calibrationScope: 'global' | 'league' = 'global';

    try {
      const { applyCalibratedProb } = await import('./services/ml/calibration');
      const matchDate = new Date(match.startTime);
      const year = matchDate.getFullYear();
      const month = matchDate.getMonth() + 1;
      const season = month >= 8 ? `${year}-${(year + 1) % 100}` : `${year - 1}-${year % 100}`;
      
      const pRaw = rawConfidencePct / 100.0;
      const calibResult = await applyCalibratedProb("v2.0", season, pRaw, match.league);
      calibratedConfidencePct = Math.round(calibResult.prob * 100);
      calibrationScope = calibResult.scope;
      
      console.log(`[PREDICTION ENGINE] 📊 Calibration applied (${calibrationScope}): raw=${rawConfidencePct}% → calibrated=${calibratedConfidencePct}%`);
    } catch (error) {
      console.error("[PREDICTION ENGINE] Failed to apply calibration, using raw confidence:", error);
    }

    // PROP SIGNALS EDGE ADJUSTMENT — NBA only, applied after calibration
    // Aligned player patterns sharpen the edge; conflicting ones flatten it (±5% cap)
    // Track direction of last adjustment so the downstream shrinkage step can
    // skip when prop edge already pulled confidence DOWN (avoid double-penalty).
    let priorAdjustmentDir: 'up' | 'down' | 'none' = 'none';
    const llmPick: "HOME" | "AWAY" | "DRAW" =
      parsed.pick === "HOME" ? "HOME"
      : parsed.pick === "DRAW" && (isSoccerLeague(match.league) || match.league === 'AFL') ? "DRAW"
      : "AWAY";
    if (propSignals && propSignals.activeSignals.length > 0) {
      const pickDir = llmPick === 'HOME' ? 'helps_home' : llmPick === 'DRAW' ? 'neutral' : 'helps_away';

      // De-duplicate once so logging and adjustment use the identical signal set
      const signalsForAdjustment = dedupeSignals(propSignals.activeSignals);

      // Per-signal alignment trace for downstream calibration analysis
      for (const sig of signalsForAdjustment) {
        const aligned = sig.direction === pickDir;
        console.log(`[PROP-PATTERNS] signal=${sig.playerName}(${sig.patternType}) pctChange=${(sig.pctChange * 100).toFixed(1)}% direction=${sig.direction} aligned=${aligned} pick=${llmPick}`);
      }

      // Pass the already-deduped set so adjustment and logging use the exact same signals
      // DRAW picks do not apply prop-signal edge adjustment (no directional signal)
      const edgeAdj = llmPick !== 'DRAW' ? computePropEdgeAdjustment(signalsForAdjustment, llmPick) : 0;
      if (edgeAdj !== 0) {
        const alignedCount = signalsForAdjustment.filter(s => s.direction === pickDir).length;
        const opposingCount = signalsForAdjustment.length - alignedCount;
        const before = calibratedConfidencePct;
        calibratedConfidencePct = Math.max(35, Math.min(85, Math.round(calibratedConfidencePct + edgeAdj)));
        priorAdjustmentDir = edgeAdj < 0 ? 'down' : edgeAdj > 0 ? 'up' : 'none';
        console.log(`[PROP-PATTERNS] Edge adjustment: ${edgeAdj > 0 ? '+' : ''}${edgeAdj.toFixed(1)}% (${before}% → ${calibratedConfidencePct}%) — ${alignedCount} aligned, ${opposingCount} opposing (${signalsForAdjustment.length} total after dedup)`);
      }
    }

    // ── DIRECTION-PRESERVING CONFIDENCE SHRINKAGE ──────────────────────────────
    // When our model strongly disagrees with the consensus market AND no prior
    // adjustment already pulled confidence down, shave a small, capped amount
    // off the displayed confidence. This NEVER flips the pick (only subtracts)
    // and NEVER drops below 50. The pick direction and analyticsWinProb are
    // untouched. Internal-only — no user-facing copy mentions the source.
    let preShrinkageConfidencePct: number | undefined;
    let confidenceShrinkagePct: number | undefined;
    if (
      marketImpliedHomeProb != null &&
      analyticsResult?.homeWinProbability != null &&
      priorAdjustmentDir !== 'down' // skip if prop edge already shrunk us
    ) {
      const modelHomeProb = analyticsResult.homeWinProbability / 100;
      const gapPct = Math.abs(modelHomeProb - marketImpliedHomeProb) * 100;
      const SHRINK_THRESHOLD_PCT = 12; // gaps below this = no shrinkage
      const SHRINK_RATE = 0.4;         // points removed per 1pp of gap above threshold
      const SHRINK_CAP_PCT = 8;        // never remove more than 8 confidence points
      const SHRINK_FLOOR_PCT = 50;     // hard floor — pick direction always preserved
      if (gapPct > SHRINK_THRESHOLD_PCT) {
        const desiredShrink = Math.min(SHRINK_CAP_PCT, (gapPct - SHRINK_THRESHOLD_PCT) * SHRINK_RATE);
        const beforeShrink = calibratedConfidencePct;
        const afterShrink = Math.max(SHRINK_FLOOR_PCT, Math.round(beforeShrink - desiredShrink));
        const actualShrink = beforeShrink - afterShrink;
        if (actualShrink > 0) {
          preShrinkageConfidencePct = beforeShrink;
          confidenceShrinkagePct = actualShrink;
          calibratedConfidencePct = afterShrink;
          console.log(
            `[CONF-SHRINK] match=${match.id} gap=${gapPct.toFixed(1)}pp ` +
            `before=${beforeShrink}% shrink=-${actualShrink} after=${afterShrink}% ` +
            `(model=${(modelHomeProb * 100).toFixed(0)}%, marketImplied=${(marketImpliedHomeProb * 100).toFixed(0)}%, priorAdj=${priorAdjustmentDir})`,
          );
        }
      }
    }

    // Store extracted features for ML training (Phase 4)
    if (extractedFeatures) {
      try {
        await storage.createFeatureAudit({
          matchId: match.id,
          modelVersion: "v2.0",
          features: extractedFeatures,
          probRaw: rawConfidencePct / 100.0,
          probCalibrated: calibratedConfidencePct / 100.0,
        });
        console.log(`[PREDICTION ENGINE] ✓ Feature audit stored for match ${match.id}`);
      } catch (error) {
        console.error('[PREDICTION ENGINE] Error storing feature audit:', error);
      }
    }

    // Post-process fullAnalysis to ensure projected score matches the predicted winner
    let finalAnalysis: string =
      typeof parsed.fullAnalysis === "string" && parsed.fullAnalysis.trim().length > 0
        ? parsed.fullAnalysis
        : (parsed.fullAnalysis != null ? String(parsed.fullAnalysis) : "Analysis unavailable.");

    // Format normalization: the LLM occasionally returns the prompt template
    // verbatim with leading indentation and the four section-header emojis
    // used in the template (📊 Key Metrics, 🩼 Injuries, 🔑 The Edge,
    // ⚡ X-Factor). Strip those specific characters and indentation so output
    // is consistent regardless of how literally the model follows formatting
    // hints. Allowlisted to those four headers — every other character is
    // preserved verbatim.
    const SECTION_HEADER_EMOJIS = /[\u{1F4CA}\u{1FA7C}\u{1F511}\u{26A1}]\s*/gu;
    finalAnalysis = finalAnalysis
      .split("\n")
      .map((line) => line.replace(/^[ \t]+/, ""))
      .join("\n")
      .replace(SECTION_HEADER_EMOJIS, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    const machinePick: "HOME" | "AWAY" | "DRAW" =
      parsed.pick === "HOME" ? "HOME"
      : parsed.pick === "DRAW" && (isSoccerLeague(match.league) || match.league === 'AFL') ? "DRAW"
      : "AWAY";

    // Ensure VERDICT line is embedded at the top of fullAnalysis
    // (LLM may return verdict separately; prepend if missing from fullAnalysis)
    if (parsed.verdict && !finalAnalysis.trimStart().toUpperCase().startsWith('VERDICT:')) {
      finalAnalysis = `VERDICT: ${parsed.verdict.trim()}\n\n${finalAnalysis}`;
    }
    
    // ALWAYS replace AI-generated projected score with the calculated spread prediction scores
    // This ensures consistency between the UI display and the analysis text
    // Match various formats: "Team1 Score - Score Team2", "Team1 Score – Team2 Score", etc.
    const scoreRegex = /Projected Score:\s*[^\n]+/i;
    const scoreMatch = finalAnalysis.match(scoreRegex);
    
    if (scoreMatch) {
      const originalScoreLine = scoreMatch[0];
      // Use the calculated projectedScores (Away @ Home format to match UI)
      const correctScoreLine = `Projected Score: ${projectedScores.awayTeamName} ${Math.round(projectedScores.awayScore)} - ${Math.round(projectedScores.homeScore)} ${projectedScores.homeTeamName}`;
      
      if (originalScoreLine !== correctScoreLine) {
        finalAnalysis = finalAnalysis.replace(originalScoreLine, correctScoreLine);
        console.log(`[PREDICTION ENGINE] 📊 Replaced AI score with calculated: "${originalScoreLine}" → "${correctScoreLine}"`);
      }
    } else {
      // No projected score line found - append one at the end of analysis (before any trailing whitespace)
      const correctScoreLine = `Projected Score: ${projectedScores.awayTeamName} ${Math.round(projectedScores.awayScore)} - ${Math.round(projectedScores.homeScore)} ${projectedScores.homeTeamName}`;
      finalAnalysis = finalAnalysis.trimEnd() + `\n${correctScoreLine}`;
      console.log(`[PREDICTION ENGINE] 📊 Added missing projected score: "${correctScoreLine}"`);
    }

    // ── HARD PLAYER-NAME VALIDATOR ─────────────────────────────────────────────
    // Backstop behind the Stage A prompt. Scans the analysis for capitalised
    // player-name patterns and verifies them against the same roster + injury
    // data we just fed to the LLM. Logs match id, offending name, and resolution.
    try {
      // Reuse the pool we built upstream for the prompt — guarantees the
      // validator's allowlist is identical to what the LLM was told it could
      // use. No drift possible. (Previously the prompt and validator each
      // built their own map from the raw roster strings, which let names
      // slip past one but not the other.)
      const knownPlayers = verifiedPlayerPool;
      const rosterComplete = poolComplete;
      if (!rosterComplete) {
        console.log(`[VALIDATOR] match=${match.id} entering strict mode — incomplete roster (home=${homePoolPlayers.length}, away=${awayPoolPlayers.length}); every detected name will be flagged`);
      }

      // Run validation unconditionally — the validator is the hard backstop.
      // When the roster universe is incomplete, we cannot tell *which* names
      // are legitimate, so we strictly flag every detected name candidate as
      // unknown and let the retry/strip path enforce generic-only prose.
      const dynamicTeamStop = new Set<string>();
      for (const teamName of [homeTeam.name, awayTeam.name]) {
        if (!teamName) continue;
        for (const tok of teamName.split(/\s+/)) {
          const norm = tok
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase();
          if (norm && norm.length >= 2) dynamicTeamStop.add(norm);
        }
      }
      // Strict-mode validator used both for the initial check AND for the
      // retry output when roster data is incomplete. By centralizing the
      // logic we guarantee that retry text is held to the same generic-only
      // bar — no surname-only references can slip through.
      const strictValidate = (text: string): PlayerViolation[] =>
        extractCandidateNames(text)
          .filter((c) => {
            const tokens = c
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .split(/\s+/);
            if (tokens.every((t) => dynamicTeamStop.has(t))) return false;
            const last = tokens[tokens.length - 1];
            if (!last || last.length < 3) return false;
            if (dynamicTeamStop.has(last)) return false;
            return true;
          })
          .map((playerName) => ({
            playerName,
            kind: "unknown" as const,
            note: "Roster data incomplete — falling back to generic-only prose so no specific player name can ship without verification.",
          }));

      const initialViolations: PlayerViolation[] = rosterComplete
        ? validateNames(finalAnalysis, knownPlayers, homeTeam.name, awayTeam.name)
        : strictValidate(finalAnalysis);
      let violations = initialViolations.slice();

      if (!rosterComplete && initialViolations.length > 0) {
        console.log(`[VALIDATOR] match=${match.id} strict-mode hit (incomplete roster) — flagging ${initialViolations.length} name(s) for generic rewrite`);
      }

      if (initialViolations.length > 0) {
        const offending = initialViolations.map(v => `${v.playerName} (${v.kind})`).join(", ");
        console.log(`[VALIDATOR] match=${match.id} hit — offending=${offending} — attempting one stricter retry`);

        // Build an extremely focused retry: rewrite the analysis without the
        // offending names, keeping the structure and verdict intact.
        const validNamesList = Array.from(knownPlayers.values())
          .map(k => `${k.name} — ${k.teamName}`)
          .join("\n");
        const retryUserMessage = `You wrote this analysis but it contains player names that are NOT on either team's current roster, OR are attributed to the wrong team:

OFFENDING NAMES: ${violations.map(v => `"${v.playerName}" (${v.note ?? v.kind})`).join("; ")}

VALID PLAYERS FOR THIS GAME (only use names from this list, attributed to the correct team):
${validNamesList || "(no roster data available — do not name any specific players)"}

Rewrite the analysis below. Keep the same length, same VERDICT line, same structure, and the same predicted winner. For every offending name, EITHER swap in a correct player from the verified pool above OR rewrite the sentence at the team level (pace, ratings, recent form, head-to-head). Do NOT introduce any new player names. Do NOT use placeholder phrases like "their lead scorer", "their leading scorer", "a key starter", "their key player", "their star", "their ace", or "their starting [position]" — those are stripped by the same validator.

ORIGINAL ANALYSIS:
${finalAnalysis}

Return ONLY the rewritten analysis text — no JSON, no commentary, no markdown fences.`;

        try {
          // Deterministic retry — temperature 0 so the rewrite is purely
          // mechanical name substitution, not creative regeneration. Stops
          // the retry from inventing fresh names while trying to "improve"
          // the prose.
          const retry = await groq.chat.completions.create({
            model: "llama-3.3-70b-versatile",
            messages: [
              {
                role: "system",
                content: "You are The Machine. You ONLY name players that exist in the provided VALID PLAYERS list, and ONLY attribute them to the team listed beside their name. Never invent names from memory. Surname-only references are forbidden unless the surname's full name is in the list.",
              },
              { role: "user", content: retryUserMessage },
            ],
            temperature: 0,
            max_tokens: 1800,
          });

          const retryText = (retry.choices[0]?.message?.content ?? "").trim();
          if (retryText.length > 0) {
            // Re-validate the retry output with the SAME bar as the initial
            // pass — strict-mode if the roster universe is incomplete, full
            // roster validation otherwise. This prevents surname-only or
            // freshly invented names from sneaking past the second pass.
            const retryViolations = rosterComplete
              ? validateNames(retryText, knownPlayers, homeTeam.name, awayTeam.name)
              : strictValidate(retryText);
            if (retryViolations.length === 0) {
              console.log(`[VALIDATOR] match=${match.id} retry passed — using rewritten analysis`);
              finalAnalysis = retryText;
              violations = [];
            } else {
              console.log(`[VALIDATOR] match=${match.id} retry still failed — stripping ${retryViolations.length} name(s) from retry output`);
              finalAnalysis = stripViolations(retryText, retryViolations);
              violations = retryViolations;
            }
          } else {
            console.log(`[VALIDATOR] match=${match.id} retry returned empty — stripping originals`);
            finalAnalysis = stripViolations(finalAnalysis, violations);
          }
        } catch (retryErr) {
          console.error(`[VALIDATOR] match=${match.id} retry call failed:`, retryErr);
          finalAnalysis = stripViolations(finalAnalysis, violations);
        }

        // Persist a player_attribution learning row for EVERY violation the
        // first generation produced — even ones the retry caught and fixed —
        // so future predictions for the same team are reminded of the slip.
        // Residual violations (still bad after retry+strip) are tagged so the
        // memory makes the severity clear.
        //
        // Team scoping is mandatory for this factor type: when we cannot
        // resolve the candidate to a single side (unknown name with no
        // surname match), we write ONE row per side so both teams in this
        // match get the reminder. Null teamId is never persisted here.
        const residualKeys = new Set(violations.map(v => v.playerName.toLowerCase()));
        for (const v of initialViolations) {
          const normKey = v.playerName
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase();
          const attributedTeam = knownPlayers.get(normKey) ?? null;
          const wasResidual = residualKeys.has(v.playerName.toLowerCase());
          const severityNote = wasResidual
            ? "Even the stricter retry could not place this name on the live roster — the engine had to strip it."
            : "Caught by the validator and fixed on the first retry.";
          const teamIdsForLearning = attributedTeam?.teamId
            ? [attributedTeam.teamId]
            : [homeTeam.id, awayTeam.id];
          for (const tid of teamIdsForLearning) {
            try {
              // Idempotent insert: re-running the validator on the same
              // match/team/pattern is a no-op so we never accumulate dupes.
              await storage.createAnalyticsLearningIfNew({
                matchId: match.id,
                teamId: tid,
                league: match.league,
                factorType: "player_attribution",
                adjustment: 0,
                confidence: 1.0,
                pattern: `Pre-match named "${v.playerName}" — ${v.note ?? v.kind}. ${severityNote} Stick to the live roster + injury list when describing who plays for ${homeTeam.name} or ${awayTeam.name}.`,
              });
            } catch (learnErr) {
              console.error(`[VALIDATOR] failed to persist learning for ${v.playerName} (team=${tid}):`, learnErr);
            }
          }
        }
      }
    } catch (validatorErr) {
      console.error(`[VALIDATOR] match=${match.id} unexpected validator failure:`, validatorErr);
    }

    return {
      machinePick,
      confidencePct: calibratedConfidencePct, // Calibrated confidence shown to users
      rawConfidencePct, // Raw confidence preserved for ML training
      analyticsWinProb: analyticsResult.homeWinProbability / 100, // Analytics engine home win prob for v3.0-analytics
      rationaleBullets: parsed.rationale.slice(0, 4),
      fullAnalysis: finalAnalysis,
      sources,
      leagueInjuries: criticalInjuries,
      featureVector: namedFeatureVector, // 23-dim named vector for audit/backtest
      calibrationScope, // "global" or "league" — which PAV curve was used
      historicalSampleSize: historicalMatchups.length, // # of past matchups injected into the prompt
      preShrinkageConfidencePct, // undefined unless late-stage shrinkage actually fired
      confidenceShrinkagePct,    // undefined unless late-stage shrinkage actually fired
    };
  } catch (error) {
    console.error("[PREDICTION ENGINE] Groq API error:", error);
    console.error("[PREDICTION ENGINE] ⏭️  Skipping prediction generation due to AI failure (will retry next hour)");
    
    // Throw error to skip this prediction rather than using placeholder text
    throw new Error(`AI prediction generation failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

export async function generatePrediction(matchId: string): Promise<InsertPrediction> {
  const match = await storage.getMatch(matchId);
  if (!match) {
    throw new Error(`Match not found: ${matchId}`);
  }

  const homeTeam = await storage.getTeam(match.homeTeamId);
  const awayTeam = await storage.getTeam(match.awayTeamId);

  if (!homeTeam || !awayTeam) {
    throw new Error(`Teams not found for match: ${matchId}`);
  }

  // Create spread prediction FIRST and SAVE IT to ensure UI and AI analysis use the SAME values
  // This is the single source of truth for projected scores
  let spreadPredictionScores: {
    predictedHomeScore: number;
    predictedAwayScore: number;
    predictedSpread: number;
    predictedTotal: number;
    spreadConfidence: number;
    h2hSummary: string | null;
  } | undefined;

  try {
    const { createSpreadPrediction } = await import('./services/spread-prediction-service');
    const savedSpreadPrediction = await createSpreadPrediction(
      matchId,
      match.league,
      homeTeam.id,
      awayTeam.id,
      homeTeam.name,
      awayTeam.name
    );
    
    if (savedSpreadPrediction) {
      spreadPredictionScores = {
        predictedHomeScore: savedSpreadPrediction.predictedHomeScore,
        predictedAwayScore: savedSpreadPrediction.predictedAwayScore,
        predictedSpread: savedSpreadPrediction.predictedSpread,
        predictedTotal: savedSpreadPrediction.predictedTotal,
        spreadConfidence: savedSpreadPrediction.spreadConfidence,
        h2hSummary: savedSpreadPrediction.h2hSummary,
      };
      console.log(`[PREDICTION ENGINE] Using SAVED spread prediction for AI: ${homeTeam.name} ${savedSpreadPrediction.predictedHomeScore} - ${awayTeam.name} ${savedSpreadPrediction.predictedAwayScore} (confidence: ${savedSpreadPrediction.spreadConfidence}%)`);
    }
  } catch (err) {
    console.log(`[PREDICTION ENGINE] Could not create spread prediction, will calculate in AI prompt:`, err);
  }

  const result = await generatePredictionWithGroq({
    match,
    homeTeam,
    awayTeam,
    spreadPredictionScores,
  });

  const contentHash = `groq-${Date.now()}-${match.id}`;
  const generatedAt = new Date();

  // Resolve true odds snapshot time from the persisted odds_log table.
  // If a recent entry exists, odds were available at generation time — use fetched_at for audit fidelity.
  // No gate on hasOdds (defined in inner scope) — DB presence of a log entry is the authoritative signal.
  let oddsLoggedAt: Date | undefined;
  try {
    const latestLog = await storage.getLatestOddsLog(homeTeam.name, awayTeam.name, { league: match.league, matchId: match.id });
    if (latestLog) {
      oddsLoggedAt = latestLog.fetchedAt;
      // Backfill match_id on those rows so audit trail is complete
      storage.resolveOddsLogMatchId(homeTeam.name, awayTeam.name, match.id).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.debug('[PREDICTION ENGINE] resolveOddsLogMatchId failed (non-fatal):', msg);
      });
    }
  } catch {
    // Non-fatal — oddsLoggedAt stays undefined; card will fall back to analysisAt
  }

  return {
    matchId: match.id,
    machinePick: result.machinePick,
    confidencePct: result.confidencePct,
    rawConfidencePct: result.rawConfidencePct, // Store raw confidence for ML training
    analyticsWinProb: result.analyticsWinProb, // Analytics engine home win prob for v3.0-analytics calibration
    analysisAt: generatedAt,
    modelVersion: "v2.0", // Align with ML metrics system
    rationaleBullets: result.rationaleBullets,
    fullAnalysis: result.fullAnalysis,
    sources: result.sources,
    contentHash,
    leagueInjuries: result.leagueInjuries || [],
    oddsLoggedAt,
    featureVector: result.featureVector ?? null, // 23-dim named vector; null if extraction failed
    calibrationScope: result.calibrationScope ?? null, // "global" or "league" — which PAV curve was used
    historicalSampleSize: result.historicalSampleSize ?? 0, // # of prior matchups in the prompt (UI uses this for low-data badges)
    preShrinkageConfidencePct: result.preShrinkageConfidencePct ?? null, // null when no shrinkage applied
    confidenceShrinkagePct: result.confidenceShrinkagePct ?? null,        // null when no shrinkage applied
  };
}

// Per-match wall-clock budget. If data-gathering or LLM call hangs (e.g. an
// upstream API never resolves inside the Promise.all), we bail and move on
// rather than blocking the entire batch — which previously starved later
// matches (e.g. an NBA game stuck behind a hung MLB game).
const PER_MATCH_BUDGET_MS = 3 * 60 * 1000; // 3 minutes

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`TIMEOUT: ${label} exceeded ${ms}ms`)), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

export async function batchGeneratePredictions(matchIds: string[]): Promise<void> {
  console.log(`[PREDICTION ENGINE] Generating ${matchIds.length} predictions...`);

  for (const matchId of matchIds) {
    const matchStart = Date.now();
    try {
      const existingPrediction = await storage.getPredictionByMatchId(matchId);
      
      if (existingPrediction) {
        console.log(`[PREDICTION ENGINE] Skipping ${matchId} - prediction exists`);
        continue;
      }

      const prediction = await withTimeout(
        generatePrediction(matchId),
        PER_MATCH_BUDGET_MS,
        `generatePrediction(${matchId})`,
      );
      await storage.createPrediction(prediction);

      // Log v3.0-analytics pRaw at generation time (yActual=null — will be set when match is graded)
      if (prediction.analyticsWinProb != null) {
        try {
          const { logRawPrediction, computeSeason } = await import('./services/ml/metrics');
          const batchMatch = await storage.getMatch(matchId);
          const season = computeSeason(batchMatch?.startTime ? new Date(batchMatch.startTime) : new Date());
          await logRawPrediction(matchId, 'v3.0-analytics', season, prediction.analyticsWinProb, null);
          console.log(`[PREDICTION ENGINE] Logged v3.0-analytics pRaw=${prediction.analyticsWinProb.toFixed(3)} at generation time`);
        } catch (mlErr) {
          console.warn(`[PREDICTION ENGINE] Failed to log v3.0-analytics pRaw:`, mlErr);
        }
      }

      await storage.updateCommunityCounter(matchId, {
        agreeCount: 0,
        disagreeCount: 0,
      });

      const match = await storage.getMatch(matchId);
      if (match && !match.roomThreadId) {
        const thread = await storage.createThread({ isDM: false });
        await storage.updateMatch(matchId, { roomThreadId: thread.id });
        console.log(`[PREDICTION ENGINE] Created thread ${thread.id} for match ${matchId}`);
      }

      // Generate prop tips for all supported leagues. The pattern engine
      // (player-prop-patterns.ts) handles per-sport stat selection internally
      // and returns zero signals for leagues that lack box-score data, so
      // generatePropTipForMatch is a no-op when there's nothing to surface.
      if (match) {
        const homeTeam = await storage.getTeam(match.homeTeamId);
        const awayTeam = await storage.getTeam(match.awayTeamId);
        if (homeTeam && awayTeam) {
          try {
            await generatePropTipForMatch(matchId, homeTeam.name, awayTeam.name);
          } catch (propError) {
            console.log(`[PREDICTION ENGINE] Prop tip generation failed for ${matchId}:`, propError);
          }
        }
      }

      console.log(`[PREDICTION ENGINE] Generated prediction for ${matchId}: ${prediction.machinePick} (${prediction.confidencePct}%) in ${((Date.now() - matchStart) / 1000).toFixed(1)}s`);
    } catch (error: any) {
      const elapsedSec = ((Date.now() - matchStart) / 1000).toFixed(1);
      if (error.message?.includes('INSUFFICIENT_DATA')) {
        console.log(`[PREDICTION ENGINE] ⏭️  Skipping ${matchId}: Insufficient data (will retry next hour) [${elapsedSec}s]`);
      } else if (error.message?.startsWith('TIMEOUT:')) {
        // Hung upstream API or LLM call — log loudly and move on to the next match so the rest of the batch can proceed.
        console.error(`[PREDICTION ENGINE] ⏱️  TIMED OUT on ${matchId} after ${elapsedSec}s — skipping so the rest of the batch can run. ${error.message}`);
      } else {
        console.error(`[PREDICTION ENGINE] Error generating prediction for ${matchId} after ${elapsedSec}s:`, error);
      }
    }
  }

  console.log("[PREDICTION ENGINE] Batch generation complete");
}
