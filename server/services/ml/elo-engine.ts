/**
 * Elo Rating System Engine (Phase 2)
 * 
 * Implements a robust Elo rating system for NBA, EPL, NFL, and MLB teams.
 * 
 * Key Features:
 * - Standard Elo formula with sport-specific K-factors
 * - Home advantage modeling (+100 Elo points)
 * - Season initialization with regression to mean
 * - Daily rating snapshots for historical tracking
 * 
 * Formula:
 * - Expected Score: E = 1 / (1 + 10^((R_opponent - R_player) / 400))
 * - Rating Update: R_new = R_old + K * (actual - expected)
 * 
 * K-factors:
 * - NBA: 32 (more volatile, higher scoring variance)
 * - EPL: 20 (more stable, lower scoring variance)
 * - NFL: 28 (medium volatility, 17-game season)
 * - MLB: 24 (lower volatility, 162-game season)
 */

import { db } from "../../db";
import { teamEloDaily, teams, matches, type Team } from "@shared/schema";
import { eq, and, desc, asc, inArray, sql } from "drizzle-orm";

// Default Elo ratings
const DEFAULT_ELO = 1500;
const LEAGUE_AVERAGE_ELO = 1500;

// K-factors (determines rating volatility)
const K_FACTOR_NBA = 32;
const K_FACTOR_EPL = 20;
const K_FACTOR_NFL = 28; // Medium volatility (17-game season)
const K_FACTOR_MLB = 24; // Lower volatility (162-game season)
const K_FACTOR_AFL = 28; // Similar match cadence to NFL (22-round season)
const K_FACTOR_NHL = 28; // Similar cadence to NBA (82-game season, more volatile)
const K_FACTOR_SOCCER = 24; // Soccer leagues — more draws = lower volatility

// Home advantage in Elo points
const HOME_ADVANTAGE = 100;

// Season carryover (75% of previous + 25% league average)
const SEASON_CARRYOVER = 0.75;

/**
 * Calculate expected score (win probability) for home team
 * @param eloHome - Home team Elo rating
 * @param eloAway - Away team Elo rating
 * @param homeAdvantage - Home advantage in Elo points (default 100)
 * @returns Expected score for home team (0-1 probability)
 */
export function calculateExpectedScore(
  eloHome: number,
  eloAway: number,
  homeAdvantage: number = HOME_ADVANTAGE
): number {
  const eloDiff = (eloAway - (eloHome + homeAdvantage));
  return 1 / (1 + Math.pow(10, eloDiff / 400));
}

/**
 * Get K-factor for a league
 * @param league - League identifier (NBA, EPL, NFL, or MLB)
 * @returns K-factor for Elo updates
 */
export function getKFactor(league: string): number {
  switch (league) {
    case "NBA": return K_FACTOR_NBA;
    case "EPL": return K_FACTOR_EPL;
    case "NFL": return K_FACTOR_NFL;
    case "MLB": return K_FACTOR_MLB;
    case "AFL": return K_FACTOR_AFL;
    case "NHL": return K_FACTOR_NHL;
    case "LA_LIGA":
    case "BUNDESLIGA":
    case "UCL":
    case "MLS":
      return K_FACTOR_SOCCER;
    default: return K_FACTOR_NBA;
  }
}

/**
 * Update Elo ratings after a match
 * @param eloWinner - Winner's current Elo
 * @param eloLoser - Loser's current Elo
 * @param isWinnerHome - Whether winner was home team
 * @param league - League identifier
 * @param isDraw - Whether match was a draw (EPL only)
 * @returns Updated Elo ratings [newEloWinner, newEloLoser]
 */
export function updateEloRatings(
  eloWinner: number,
  eloLoser: number,
  isWinnerHome: boolean,
  league: string,
  isDraw: boolean = false
): [number, number] {
  const k = getKFactor(league);
  
  if (isDraw) {
    // For draws, both teams get 0.5 actual score
    const eloHome = isWinnerHome ? eloWinner : eloLoser;
    const eloAway = isWinnerHome ? eloLoser : eloWinner;
    const expectedHome = calculateExpectedScore(eloHome, eloAway);
    const expectedAway = 1 - expectedHome;
    
    const newEloHome = eloHome + k * (0.5 - expectedHome);
    const newEloAway = eloAway + k * (0.5 - expectedAway);
    
    return isWinnerHome ? [newEloHome, newEloAway] : [newEloAway, newEloHome];
  }
  
  // Calculate expected scores
  const eloHome = isWinnerHome ? eloWinner : eloLoser;
  const eloAway = isWinnerHome ? eloLoser : eloWinner;
  const expectedHome = calculateExpectedScore(eloHome, eloAway);
  const expectedAway = 1 - expectedHome;
  
  // Actual scores (1 for winner, 0 for loser)
  const actualHome = isWinnerHome ? 1 : 0;
  const actualAway = isWinnerHome ? 0 : 1;
  
  // Update ratings
  const newEloHome = eloHome + k * (actualHome - expectedHome);
  const newEloAway = eloAway + k * (actualAway - expectedAway);
  
  return isWinnerHome ? [newEloHome, newEloAway] : [newEloAway, newEloHome];
}

/**
 * Get current Elo rating for a team
 * @param teamId - Team identifier
 * @param date - Date to get rating for (YYYY-MM-DD)
 * @returns Current Elo rating or default if not found
 */
export async function getCurrentElo(teamId: string, date: string): Promise<number> {
  try {
    // Get most recent Elo rating on or before this date
    // Use SQL to filter by date <= target date
    const result = await db
      .select()
      .from(teamEloDaily)
      .where(and(
        eq(teamEloDaily.teamId, teamId),
        // Only get snapshots on or before the requested date
       sql`${teamEloDaily.date} <= ${date}`
      ))
      .orderBy(desc(teamEloDaily.date))
      .limit(1);
    
    if (result.length > 0) {
      return result[0].eloPost;
    }
    
    return DEFAULT_ELO;
  } catch (error) {
    console.error(`[ELO] Error fetching Elo for team ${teamId}:`, error);
    return DEFAULT_ELO;
  }
}

/**
 * Initialize Elo ratings for a new season
 * Carries over 75% of previous season's final rating + 25% league average
 * @param teamId - Team identifier
 * @param newSeason - New season identifier (e.g., "2024-25")
 * @param previousSeason - Previous season identifier (e.g., "2023-24")
 * @returns Initialized Elo rating
 */
export async function initializeSeasonElo(
  teamId: string,
  newSeason: string,
  previousSeason: string
): Promise<number> {
  try {
    // Get final Elo from previous season
    const previousElo = await db
      .select()
      .from(teamEloDaily)
      .where(and(
        eq(teamEloDaily.teamId, teamId),
        eq(teamEloDaily.season, previousSeason)
      ))
      .orderBy(desc(teamEloDaily.date))
      .limit(1);
    
    if (previousElo.length > 0) {
      // Regress to mean: 75% previous + 25% league average
      return previousElo[0].eloPost * SEASON_CARRYOVER + 
             LEAGUE_AVERAGE_ELO * (1 - SEASON_CARRYOVER);
    }
    
    // New team or no previous data
    return DEFAULT_ELO;
  } catch (error) {
    console.error(`[ELO] Error initializing season Elo for team ${teamId}:`, error);
    return DEFAULT_ELO;
  }
}

/**
 * Save Elo rating snapshot to database
 * @param teamId - Team identifier
 * @param date - Date (YYYY-MM-DD)
 * @param season - Season identifier
 * @param eloPre - Elo before games on this date
 * @param eloPost - Elo after games on this date
 * @param gamesPlayed - Total games played up to this date
 */
export async function saveEloSnapshot(
  teamId: string,
  date: string,
  season: string,
  eloPre: number,
  eloPost: number,
  gamesPlayed: number
): Promise<void> {
  try {
    await db.insert(teamEloDaily).values({
      teamId,
      date,
      season,
      eloPre,
      eloPost,
      homeAdvEst: HOME_ADVANTAGE, // Could be learned per-team in future
      gamesPlayed,
    }).onConflictDoUpdate({
      target: [teamEloDaily.teamId, teamEloDaily.date],
      set: {
        eloPre,
        eloPost,
        gamesPlayed,
      },
    });
  } catch (error) {
    console.error(`[ELO] Error saving Elo snapshot for team ${teamId}:`, error);
  }
}

/**
 * Get Elo-based win probability for a match
 * @param eloHome - Home team Elo rating
 * @param eloAway - Away team Elo rating
 * @returns Win probability for home team (0-1)
 */
export function getEloProbability(eloHome: number, eloAway: number): number {
  return calculateExpectedScore(eloHome, eloAway);
}

/**
 * Calculate season identifier from match date
 * @param matchDate - Match date
 * @returns Season string (e.g., "2024-25")
 */
export function getSeasonFromDate(matchDate: Date): string {
  const year = matchDate.getFullYear();
  const month = matchDate.getMonth() + 1; // 0-indexed
  
  // NBA/EPL seasons typically start in August/September
  // If match is Aug-Dec, season is YYYY-(YY+1)
  // If match is Jan-Jul, season is (YYYY-1)-YY
  return month >= 8 
    ? `${year}-${(year + 1) % 100}`
    : `${year - 1}-${year % 100}`;
}

/**
 * Format date as YYYY-MM-DD
 * @param date - Date object
 * @returns Formatted date string
 */
export function formatDate(date: Date): string {
  return date.toISOString().split('T')[0];
}

/**
 * Build Elo ratings from all completed matches for a league.
 * Processes matches chronologically, computes Elo updates, and saves snapshots.
 * Idempotent: clears existing Elo rows for the league before rebuilding.
 *
 * @param league - League identifier (NFL, EPL, MLB, AFL, NBA)
 * @returns Number of matches processed
 */
export async function buildEloFromMatches(league: string): Promise<number> {
  // Step 1: Get all teams in the league
  const leagueTeams = await db
    .select({ id: teams.id })
    .from(teams)
    .where(eq(teams.league, league));

  const teamIds = leagueTeams.map((t) => t.id);
  if (teamIds.length === 0) {
    console.log(`[ELO-BACKFILL] No teams found for league ${league}`);
    return 0;
  }

  // Step 2: Delete existing Elo snapshots for this league (idempotency)
  await db.delete(teamEloDaily).where(inArray(teamEloDaily.teamId, teamIds));
  console.log(`[ELO-BACKFILL] Cleared existing Elo rows for ${teamIds.length} ${league} teams`);

  // Step 3: Get all FINAL matches for this league, sorted chronologically
  const completedMatches = await db
    .select()
    .from(matches)
    .where(and(eq(matches.league, league), eq(matches.status, "FINAL")))
    .orderBy(asc(matches.startTime));

  console.log(`[ELO-BACKFILL] Processing ${completedMatches.length} completed ${league} matches`);

  // Step 4: Running Elo state and games-played counters (in memory)
  const currentElo = new Map<string, number>(); // teamId → current Elo
  const gamesPlayed = new Map<string, number>(); // teamId → games played so far

  function getElo(teamId: string): number {
    return currentElo.get(teamId) ?? DEFAULT_ELO;
  }

  function incrementGames(teamId: string): number {
    const prev = gamesPlayed.get(teamId) ?? 0;
    gamesPlayed.set(teamId, prev + 1);
    return prev + 1;
  }

  // Step 5a: If no completed matches exist yet, save a seed ELO row for every
  // team at the default rating so the analytics filter can discover the league.
  // Without this, the bootstrap clears ELO rows and then saves nothing back,
  // leaving the league invisible until its first completed match is graded.
  if (completedMatches.length === 0) {
    const today = formatDate(new Date());
    const season = getSeasonFromDate(new Date());
    for (const teamId of teamIds) {
      await saveEloSnapshot(teamId, today, season, DEFAULT_ELO, DEFAULT_ELO, 0);
    }
    console.log(`[ELO-BACKFILL] Saved seed Elo rows for ${teamIds.length} ${league} teams (no completed matches yet)`);
  }

  // Step 5b: Process each match
  let processed = 0;
  for (const match of completedMatches) {
    try {
      const { homeTeamId, awayTeamId, scoreHome, scoreAway, startTime } = match;
      if (!homeTeamId || !awayTeamId) continue;

      const date = formatDate(startTime);
      const season = getSeasonFromDate(startTime);

      const homeElo = getElo(homeTeamId);
      const awayElo = getElo(awayTeamId);

      const homeWon = (scoreHome ?? 0) > (scoreAway ?? 0);
      const awayWon = (scoreAway ?? 0) > (scoreHome ?? 0);
      const isDraw = !homeWon && !awayWon;

      let newHomeElo: number;
      let newAwayElo: number;

      if (isDraw) {
        // updateEloRatings(eloWinner, eloLoser, isWinnerHome, league, isDraw)
        // For draw we pass homeElo as "winner" with isWinnerHome=true — the function uses home advantage calc
        const [h, a] = updateEloRatings(homeElo, awayElo, true, league, true);
        newHomeElo = h;
        newAwayElo = a;
      } else if (homeWon) {
        // Home wins: winner=home, loser=away, isWinnerHome=true
        // Returns [newWinnerElo, newLoserElo]
        const [winnerElo, loserElo] = updateEloRatings(homeElo, awayElo, true, league, false);
        newHomeElo = winnerElo;
        newAwayElo = loserElo;
      } else {
        // Away wins: winner=away, loser=home, isWinnerHome=false
        // Returns [newWinnerElo, newLoserElo]
        const [winnerElo, loserElo] = updateEloRatings(awayElo, homeElo, false, league, false);
        newHomeElo = loserElo;
        newAwayElo = winnerElo;
      }

      // Update in-memory state
      currentElo.set(homeTeamId, newHomeElo);
      currentElo.set(awayTeamId, newAwayElo);

      const homeGames = incrementGames(homeTeamId);
      const awayGames = incrementGames(awayTeamId);

      // Save snapshots
      await saveEloSnapshot(homeTeamId, date, season, homeElo, newHomeElo, homeGames);
      await saveEloSnapshot(awayTeamId, date, season, awayElo, newAwayElo, awayGames);

      processed++;
    } catch (err) {
      console.error(`[ELO-BACKFILL] Error processing match ${match.id}:`, err);
    }
  }

  console.log(`[ELO-BACKFILL] Done — processed ${processed} ${league} matches, Elo snapshots saved for ${teamIds.length} teams`);
  return processed;
}
