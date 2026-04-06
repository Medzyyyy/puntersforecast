import cron from "node-cron";
import { storage } from "./storage";
import { db } from "./db";
import { users, messages, matches, staffMatchIntel, playerImpactJobs } from "@shared/schema";
import { eq, and, gte, lte, sql } from "drizzle-orm";
import { notifyMatchStart } from "./notifications";
import { syncNBAMatches, syncEPLMatches, syncNFLMatches, syncMLBMatches, syncAFLMatches, updateLiveScores, fetchNBAPlayByPlay, fetchEPLPlayByPlay } from "./sports-api";
import { batchGeneratePredictions } from "./prediction-engine";
import type { InsertMatch, InsertPrediction, InsertDailyGold } from "@shared/schema";
import { computeDailyMetrics } from "./services/ml/metrics";
import { trainAndSaveIsotonic } from "./services/ml/calibration";
import { trainAllModels } from "./services/ml/trainer";
import { LEAGUE_ML_CONFIG } from "./services/ml/weight-manager";

// Helper function to get today's date in ET timezone for gold lottery
// Returns a normalized UTC date key based on ET's calendar date
export function getETDateKey(referenceDate?: Date): Date {
  const now = referenceDate || new Date();
  
  // Get date components in ET timezone (America/New_York)
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  
  const parts = formatter.formatToParts(now);
  const year = parseInt(parts.find(p => p.type === 'year')!.value);
  const month = parseInt(parts.find(p => p.type === 'month')!.value) - 1; // JS months are 0-indexed
  const day = parseInt(parts.find(p => p.type === 'day')!.value);
  
  // Return normalized UTC date using ET's calendar date
  return new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
}

function generateMockPrediction(matchId: string): InsertPrediction {
  const confidencePct = Math.floor(Math.random() * 30) + 55;
  const machinePick = Math.random() > 0.5 ? "HOME" : "AWAY";

  return {
    matchId,
    machinePick,
    confidencePct,
    analysisAt: new Date(),
    modelVersion: "v1.0-mock",
    rationaleBullets: [
      "Historical data suggests favorable outcome",
      "Recent form indicates strong momentum",
      "Head-to-head record supports this prediction",
      "Statistical analysis shows competitive advantage",
    ],
    sources: [
      { 
        title: "ESPN Game Preview", 
        url: "https://espn.com", 
        kind: "preview", 
        capturedAt: new Date().toISOString() 
      },
      { 
        title: "Sports Statistics", 
        url: "https://stats.com", 
        kind: "stats", 
        capturedAt: new Date().toISOString() 
      },
    ],
    contentHash: `mock-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
  };
}

export async function hourlyPredictionGeneration() {
  console.log("[CRON] Running hourly prediction generation");

  try {
    // Sync matches for yesterday through +6 days (8 days total)
    const now = new Date();
    const datesToSync: string[] = [];
    for (let i = -1; i <= 6; i++) {
      const d = new Date(now);
      d.setDate(d.getDate() + i);
      datesToSync.push(d.toISOString().split('T')[0].replace(/-/g, ''));
    }

    console.log("[CRON] Syncing match data from APIs for 8-day range...");
    await syncNBAMatches(datesToSync);
    await syncEPLMatches(datesToSync);
    await syncNFLMatches(datesToSync);
    await syncMLBMatches(datesToSync);
    // AFL sync fetches the entire current season from Squiggle (date params not needed)
    await syncAFLMatches();

    // Find scheduled games within prediction window
    // Different windows per sport: NFL/AFL get extended windows (weekly schedule), others get 16h
    const currentTime = now.getTime();
    const DEFAULT_WINDOW_HOURS = 16;
    const NFL_WINDOW_HOURS = 72;  // NFL games are sparse (Thu/Sun/Mon only)
    const AFL_WINDOW_HOURS = 168; // AFL rounds span Thu-Sun, next round always ~7 days away
    
    const defaultWindowMs = DEFAULT_WINDOW_HOURS * 60 * 60 * 1000;
    const nflWindowMs = NFL_WINDOW_HOURS * 60 * 60 * 1000;
    const aflWindowMs = AFL_WINDOW_HOURS * 60 * 60 * 1000;

    const scheduledMatches = await storage.getMatches();
    const matchesNeedingPredictions = scheduledMatches.filter(
      (match) => {
        if (match.status !== "SCHEDULED") return false;
        const matchTime = new Date(match.startTime).getTime();
        const timeUntilMatch = matchTime - currentTime;
        
        // Use sport-appropriate prediction windows
        let windowMs = defaultWindowMs;
        if (match.league === 'NFL') windowMs = nflWindowMs;
        if (match.league === 'AFL') windowMs = aflWindowMs;
        
        // Only predict matches that:
        // 1. Haven't started yet (matchTime >= currentTime)
        // 2. Are within the prediction window for that sport
        return matchTime >= currentTime && timeUntilMatch <= windowMs;
      }
    );

    console.log(`[CRON] Found ${matchesNeedingPredictions.length} scheduled matches within prediction windows (AFL: ${AFL_WINDOW_HOURS}h, NFL: ${NFL_WINDOW_HOURS}h, others: ${DEFAULT_WINDOW_HOURS}h)`);

    const matchIdsNeedingPredictions = [];
    
    for (const match of matchesNeedingPredictions) {
      const existingPrediction = await storage.getPredictionByMatchId(match.id);
      if (!existingPrediction) {
        matchIdsNeedingPredictions.push(match.id);
      }
    }
    
    // Log matches outside window (for visibility)
    const allScheduled = scheduledMatches.filter(m => m.status === "SCHEDULED");
    const outsideWindow = allScheduled.filter(match => {
      const matchTime = new Date(match.startTime).getTime();
      const timeUntilMatch = matchTime - currentTime;
      const windowMs = match.league === 'NFL' ? nflWindowMs : defaultWindowMs;
      return matchTime >= currentTime && timeUntilMatch > windowMs;
    });
    
    if (outsideWindow.length > 0) {
      console.log(`[CRON] ⏳ ${outsideWindow.length} matches beyond their prediction windows`);
    }

    if (matchIdsNeedingPredictions.length > 0) {
      console.log(`[CRON] Generating AI predictions for ${matchIdsNeedingPredictions.length} matches using Groq...`);
      await batchGeneratePredictions(matchIdsNeedingPredictions);
    }

    console.log("[CRON] Hourly prediction generation complete");
  } catch (error) {
    console.error("[CRON] Error in hourly prediction generation:", error);
  }
}

export async function dailyGoldSelection() {
  console.log("[CRON] Running daily gold lottery at 00:00 ET");

  try {
    const today = getETDateKey();
    const existingGold = await storage.getDailyGold(today);
    if (existingGold) {
      console.log("[CRON] Gold lottery already completed for today");
      return;
    }

    // Count total registered users
    const allUsers = await db.select({ id: users.id }).from(users);
    const userCount = allUsers.length;

    console.log(`[CRON] Total registered users: ${userCount}`);

    if (userCount < 100) {
      console.log("[CRON] Not enough users (need 100+). No gold lottery today.");
      return;
    }

    // Pick a random user
    const randomIndex = Math.floor(Math.random() * userCount);
    const winner = allUsers[randomIndex];

    const goldData: InsertDailyGold = {
      goldDate: today,
      winnerId: winner.id,
      claimed: false,
    };

    await storage.createDailyGold(goldData);
    console.log(`[CRON] 🎯 User ${winner.id} won today's gold lottery! (3 stars available on first prediction)`);
  } catch (error) {
    console.error("[CRON] Error in daily gold lottery:", error);
  }
}

async function goldAutoReveal() {
  console.log("[CRON] Gold auto-reveal at 18:00 UTC (now handled during selection)");
}

async function checkMatchStarts() {
  console.log("[CRON] Checking for matches starting soon");

  try {
    const now = new Date();
    const in15Minutes = new Date(now.getTime() + 15 * 60 * 1000);
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000); // Check games that started up to 1 hour ago

    const matches = await storage.getMatches();
    
    // Find matches starting in the next 15 minutes OR that started in the last hour but are still SCHEDULED
    const matchesNeedingUpdate = matches.filter(
      (match) =>
        match.status === "SCHEDULED" && (
          // Starting in the next 15 minutes
          (match.startTime >= now && match.startTime <= in15Minutes) ||
          // OR already started (within last hour) but still marked SCHEDULED (missed window)
          (match.startTime >= oneHourAgo && match.startTime < now)
        )
    );

    for (const match of matchesNeedingUpdate) {
      const alreadyStarted = match.startTime < now;
      await storage.updateMatch(match.id, { status: "LIVE" });
      
      // Only send notifications for matches that haven't started yet
      if (!alreadyStarted) {
        await notifyMatchStart(match.id);
        console.log(`[CRON] Match ${match.id} starting soon, sent notifications`);
      } else {
        console.log(`[CRON] Match ${match.id} already started (missed detection window), marked LIVE without notifications`);
      }
    }

    if (matchesNeedingUpdate.length === 0) {
      console.log("[CRON] No matches need status updates");
    }
  } catch (error) {
    console.error("[CRON] Error checking match starts:", error);
  }
}

async function updatePlayByPlay() {
  console.log("[CRON] Updating play-by-play events for live matches");

  try {
    const matches = await storage.getMatches();
    const liveMatches = matches.filter(match => match.status === "LIVE" && match.externalId);

    for (const match of liveMatches) {
      try {
        let events = [];
        
        if (match.league === "NBA") {
          events = await fetchNBAPlayByPlay(match.externalId!);
        } else if (match.league === "EPL") {
          events = await fetchEPLPlayByPlay(match.id); // Pass match ID to look up API-Sports fixture ID
        }

        const existingEvents = await storage.getPlayByPlayEvents(match.id);
        let insertedCount = 0;

        for (const event of events) {
          const isDuplicate = event.espnId 
            ? existingEvents.some(e => e.espnId === event.espnId)
            : existingEvents.some(e => e.description === event.description && e.clock === event.clock);

          if (!isDuplicate) {
            await storage.createPlayByPlayEvent({
              matchId: match.id,
              ...event,
            });
            insertedCount++;
          }
        }

        if (insertedCount > 0) {
          console.log(`[CRON] Inserted ${insertedCount} new play-by-play events for match ${match.id} (${events.length} total fetched)`);
        }
      } catch (error) {
        console.error(`[CRON] Error updating play-by-play for match ${match.id}:`, error);
      }
    }
  } catch (error) {
    console.error("[CRON] Error in play-by-play update:", error);
  }
}

async function gradeUngradedMatches() {
  console.log("[CRON] Checking for ungraded FINAL matches");

  try {
    const { autoGradeMatch } = await import('./sports-api');
    
    // Find all FINAL matches
    const allMatches = await storage.getMatches();
    const finalMatches = allMatches.filter(m => m.status === 'FINAL');
    
    let gradedCount = 0;
    
    for (const match of finalMatches) {
      const existingGrading = await storage.getGradingByMatchId(match.id);
      if (!existingGrading) {
        const prediction = await storage.getPredictionByMatchId(match.id);
        if (!prediction) {
          continue;
        }
        console.log(`[CRON] Found ungraded FINAL match: ${match.id} - Triggering auto-grade`);
        await autoGradeMatch(match.id);
        gradedCount++;
      }
    }
    
    if (gradedCount > 0) {
      console.log(`[CRON] Graded ${gradedCount} previously ungraded FINAL matches`);
    } else {
      console.log("[CRON] No ungraded FINAL matches found");
    }

    // Create player impact jobs for FINAL non-NBA matches (idempotent)
    const NON_NBA_LEAGUES = ['EPL', 'AFL', 'NFL', 'MLB'];
    const nonNbaFinal = finalMatches.filter(m => NON_NBA_LEAGUES.includes(m.league));
    let jobsCreated = 0;
    for (const match of nonNbaFinal) {
      for (const teamId of [match.homeTeamId, match.awayTeamId]) {
        try {
          const result = await db.insert(playerImpactJobs).values({
            matchId: match.id,
            teamId,
            league: match.league,
            status: 'PENDING',
          }).onConflictDoNothing().returning({ id: playerImpactJobs.id });
          if (result.length > 0) jobsCreated++;
        } catch (jobErr) {
          console.error(`[CRON] Failed to create player-impact job for match ${match.id} team ${teamId}:`, jobErr);
        }
      }
    }
    if (jobsCreated > 0) {
      console.log(`[CRON] Created ${jobsCreated} new player-impact job(s) for FINAL non-NBA matches`);
    }
  } catch (error) {
    console.error("[CRON] Error grading ungraded matches:", error);
  }
}

async function matchChatCleanup() {
  console.log("[CRON] Running match chat cleanup (1 hour after game ends)");

  try {
    // Find all FINAL matches
    const allMatches = await storage.getMatches();
    const finalMatches = allMatches.filter(m => m.status === 'FINAL');
    
    let totalDeleted = 0;
    let totalCleared = 0;
    
    for (const match of finalMatches) {
      // Check if game ended more than 1 hour ago
      const now = new Date();
      const matchEndTime = new Date(match.startTime);
      // Assume game duration: NBA = 3 hours, EPL = 2 hours
      const gameDuration = match.league === 'NBA' ? 3 : 2;
      matchEndTime.setHours(matchEndTime.getHours() + gameDuration);
      
      const oneHourAfterEnd = new Date(matchEndTime);
      oneHourAfterEnd.setHours(oneHourAfterEnd.getHours() + 1);
      
      if (now >= oneHourAfterEnd && match.roomThreadId) {
        // Delete messages for this specific match thread
        const result = await db.delete(messages)
          .where(eq(messages.threadId, match.roomThreadId))
          .returning();
        
        if (result.length > 0) {
          console.log(`[CRON] Deleted ${result.length} messages for match ${match.id} (ended ${oneHourAfterEnd.toISOString()})`);
          totalDeleted += result.length;
        }
        
        // Clear thread reference from match
        await db.update(matches)
          .set({ roomThreadId: null })
          .where(eq(matches.id, match.id));
        totalCleared++;
      }
    }
    
    if (totalDeleted > 0) {
      console.log(`[CRON] Total: Deleted ${totalDeleted} messages from ${totalCleared} match threads`);
    }
  } catch (error) {
    console.error("[CRON] Error in match chat cleanup:", error);
  }
}

async function captureWeeklyWinner() {
  try {
    console.log("[CRON] Capturing weekly winner...");
    
    const { start, end } = storage.getCurrentWeekBoundaries();
    
    // Check if we already have a winner for this week
    const existingWinner = await storage.getWeeklyWinnerByWeek(end);
    if (existingWinner) {
      console.log("[CRON] Weekly winner already captured for this week");
      return;
    }
    
    // Get weekly leaderboard (top player by stars)
    const leaderboard = await storage.getLeaderboard("weekly", "stars");
    
    if (!leaderboard || leaderboard.length === 0) {
      console.log("[CRON] No players on weekly leaderboard - skipping winner capture");
      return;
    }
    
    const winner = leaderboard[0];
    
    // Clear previous weekly champion badge (set all to false)
    await db.update(users).set({ currentWeeklyChampion: false });
    
    // Set new weekly champion badge
    await db.update(users)
      .set({ currentWeeklyChampion: true })
      .where(eq(users.id, winner.userId));
    
    // Store the winner permanently
    await storage.createWeeklyWinner({
      weekStartDate: start,
      weekEndDate: end,
      userId: winner.userId,
      username: winner.username,
      stars: winner.stars || 0,
      rank: winner.rank,
      prizeAmount: null, // No cash prize - trophy badge only
    });
    
    console.log(`[CRON] Weekly winner captured: ${winner.username} with ${winner.stars} stars (Trophy badge awarded)`);
  } catch (error) {
    console.error("[CRON] Error capturing weekly winner:", error);
  }
}

async function captureMonthlyWinner() {
  try {
    console.log("[CRON] Checking if this is the last day of the month...");
    
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    
    const parts = formatter.formatToParts(now);
    const currentYear = parseInt(parts.find(p => p.type === 'year')!.value);
    const currentMonth = parseInt(parts.find(p => p.type === 'month')!.value) - 1;
    const currentDay = parseInt(parts.find(p => p.type === 'day')!.value);
    
    const lastDayOfMonth = new Date(Date.UTC(currentYear, currentMonth + 1, 0)).getUTCDate();
    
    if (currentDay !== lastDayOfMonth) {
      console.log(`[CRON] Not the last day of month (${currentDay}/${lastDayOfMonth}), skipping monthly winner capture`);
      return;
    }
    
    console.log("[CRON] Last day of month confirmed, capturing monthly winner...");
    
    const { start, end } = storage.getCurrentMonthBoundaries();
    
    // Check if we already have a winner for this month
    const existingWinner = await storage.getMonthlyWinnerByMonth(end);
    if (existingWinner) {
      console.log("[CRON] Monthly winner already captured for this month");
      return;
    }
    
    // Get monthly leaderboard by aggregating stars from pointsLedger
    const { pointsLedger, users } = await import("@shared/schema");
    const { sql, gte, lte, and, desc, eq } = await import("drizzle-orm");
    
    const leaderboard = await db
      .select({
        userId: pointsLedger.userId,
        username: users.username,
        rank: users.rank,
        stars: sql<number>`SUM(${pointsLedger.delta})`.as("stars"),
      })
      .from(pointsLedger)
      .innerJoin(users, eq(pointsLedger.userId, users.id))
      .where(and(gte(pointsLedger.createdAt, start), lte(pointsLedger.createdAt, end)))
      .groupBy(pointsLedger.userId, users.username, users.rank)
      .orderBy(desc(sql`SUM(${pointsLedger.delta})`))
      .limit(1);
    
    if (!leaderboard || leaderboard.length === 0) {
      console.log("[CRON] No players on monthly leaderboard - skipping winner capture");
      return;
    }
    
    const winner = leaderboard[0];
    
    // Clear previous monthly champion badge (set all to false)
    await db.update(users).set({ currentMonthlyChampion: false });
    
    // Set new monthly champion badge
    await db.update(users)
      .set({ currentMonthlyChampion: true })
      .where(eq(users.id, winner.userId));
    
    // Store the winner permanently
    await storage.createMonthlyWinner({
      monthStartDate: start,
      monthEndDate: end,
      userId: winner.userId,
      username: winner.username || "Unknown",
      stars: winner.stars || 0,
      rank: winner.rank,
      prizeAmount: null, // No cash prize - crown badge only
    });
    
    console.log(`[CRON] Monthly winner captured: ${winner.username} with ${winner.stars} stars (Crown badge awarded)`);
  } catch (error) {
    console.error("[CRON] Error capturing monthly winner:", error);
  }
}

async function runScoreProjectionBiasAndMetrics() {
  console.log("[CRON] Running nightly score projection bias computation and daily metrics");
  try {
    const { computeTeamScoreBias, populateDailyScoreProjectionMetrics } = await import('./services/spread-prediction-service');
    await computeTeamScoreBias();
    await populateDailyScoreProjectionMetrics();
    console.log("[CRON] Score projection bias and metrics complete");
  } catch (error) {
    console.error("[CRON] Error in score projection bias/metrics job:", error);
  }
}

async function runMLMetricsAndCalibration() {
  console.log("[CRON] Running ML metrics computation and calibration training");
  
  try {
    // Compute daily metrics for yesterday (when all games should be graded)
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const dateISO = yesterday.toISOString().split('T')[0]; // YYYY-MM-DD
    
    // Extract season from date
    const year = yesterday.getFullYear();
    const month = yesterday.getMonth() + 1;
    const season = month >= 8 ? `${year}-${(year + 1) % 100}` : `${year - 1}-${year % 100}`;
    
    const modelVersion = "v2.0"; // Current model version
    
    // Compute and store daily metrics (Brier Score, Log Loss)
    await computeDailyMetrics(modelVersion, season, dateISO);

    // Calibration pools predictions from all leagues, so use the smallest
    // per-league minCalibrationSamples as the combined threshold. This lets
    // calibration activate as soon as the cross-league pool is meaningful
    // for every sport — not just NBA. Defaults to 80 if config is missing.
    const minCalibSamples = Math.min(
      ...Object.values(LEAGUE_ML_CONFIG).map(c => c.minCalibrationSamples)
    );
    
    const trained = await trainAndSaveIsotonic(modelVersion, season, minCalibSamples);
    if (trained) {
      console.log(`[CRON] Successfully trained calibration model for ${season}`);
    } else {
      console.log(`[CRON] Insufficient data for v2.0 calibration training (need ${minCalibSamples}+ samples)`);
    }

    // Train v3.0-analytics (ELO-derived) isotonic calibration — lower threshold since it's newer
    const trainedAnalytics = await trainAndSaveIsotonic("v3.0-analytics", season, 30);
    if (trainedAnalytics) {
      console.log(`[CRON] Successfully trained v3.0-analytics calibration model for ${season}`);
    } else {
      console.log(`[CRON] Insufficient data for v3.0-analytics calibration (need 30+ samples)`);
    }
    
    console.log(`[CRON] ML metrics and calibration complete for ${dateISO}`);
  } catch (error) {
    console.error("[CRON] Error in ML metrics computation:", error);
  }
}

async function runModelTraining() {
  console.log("[CRON] ═══════════════════════════════════════════════");
  console.log("[CRON] Running daily model weight training");
  console.log("[CRON] ═══════════════════════════════════════════════");
  
  try {
    await trainAllModels();
  } catch (error) {
    console.error("[CRON] Error in model training:", error);
  }
}

async function runDailyEloUpdate() {
  console.log("[CRON] Running daily Elo rating updates");
  
  try {
    const { 
      getCurrentElo, 
      updateEloRatings, 
      saveEloSnapshot,
      getSeasonFromDate,
      formatDate
    } = await import("./services/ml/elo-engine");
    
    // Get all completed matches from the previous day
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = formatDate(yesterday);
    
    const allMatches = await storage.getMatches();
    const completedMatches = allMatches.filter(match => {
      const matchDateStr = formatDate(new Date(match.startTime));
      return matchDateStr === yesterdayStr && match.status === "FINAL";
    });
    
    console.log(`[CRON] Found ${completedMatches.length} completed matches from ${yesterdayStr}`);
    
    // Group matches by team to process in order and track games played
    const teamGamesCount: Record<string, number> = {};
    
    for (const match of completedMatches) {
      try {
        // Get current Elo ratings for both teams
        const homeElo = await getCurrentElo(match.homeTeamId, yesterdayStr);
        const awayElo = await getCurrentElo(match.awayTeamId, yesterdayStr);
        
        console.log(`[CRON] Processing match: ${match.homeTeamId} (${homeElo}) vs ${match.awayTeamId} (${awayElo})`);
        
        // Determine winner
        const isDraw = match.scoreHome === match.scoreAway;
        const homeWon = match.scoreHome! > match.scoreAway!;
        
        // Update Elo ratings
        // Pass winner first, loser second, and indicate if winner was home team
        let newHomeElo: number, newAwayElo: number;
        
        if (isDraw) {
          [newHomeElo, newAwayElo] = updateEloRatings(
            homeElo,
            awayElo,
            true, // Home team position
            match.league,
            true // Is draw
          );
        } else if (homeWon) {
          [newHomeElo, newAwayElo] = updateEloRatings(
            homeElo, // Winner Elo
            awayElo, // Loser Elo
            true, // Winner is home team
            match.league,
            false // Not a draw
          );
        } else {
          // Away won
          [newAwayElo, newHomeElo] = updateEloRatings(
            awayElo, // Winner Elo
            homeElo, // Loser Elo
            false, // Winner is NOT home team (away team)
            match.league,
            false // Not a draw
          );
        }
        
        // Track games played
        teamGamesCount[match.homeTeamId] = (teamGamesCount[match.homeTeamId] || 0) + 1;
        teamGamesCount[match.awayTeamId] = (teamGamesCount[match.awayTeamId] || 0) + 1;
        
        const season = getSeasonFromDate(new Date(match.startTime));
        
        // Save snapshots for both teams (always save updated ratings)
        await saveEloSnapshot(
          match.homeTeamId,
          yesterdayStr,
          season,
          homeElo, // Pre-game Elo
          newHomeElo, // Post-game Elo (always updated)
          teamGamesCount[match.homeTeamId]
        );
        
        await saveEloSnapshot(
          match.awayTeamId,
          yesterdayStr,
          season,
          awayElo, // Pre-game Elo
          newAwayElo, // Post-game Elo (always updated)
          teamGamesCount[match.awayTeamId]
        );
        
        console.log(`[CRON] ✅ Updated Elo: ${match.homeTeamId} ${homeElo}→${newHomeElo}, ${match.awayTeamId} ${awayElo}→${newAwayElo}`);
      } catch (error) {
        console.error(`[CRON] Error updating Elo for match ${match.id}:`, error);
      }
    }
    
    console.log("[CRON] ✅ Daily Elo updates completed");
  } catch (error) {
    console.error("[CRON] Error in Elo update job:", error);
  }
}

async function resetWeeklyPowerUps() {
  console.log("[CRON] Running weekly power-up reset at 11:59 PM ET on Sunday");
  
  try {
    const now = new Date();
    
    // Get next week start (this Sunday at midnight ET)
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short'
    });
    
    const parts = formatter.formatToParts(now);
    const year = parseInt(parts.find(p => p.type === 'year')!.value);
    const month = parseInt(parts.find(p => p.type === 'month')!.value) - 1;
    const day = parseInt(parts.find(p => p.type === 'day')!.value);
    
    // Since this runs at 11:59 PM Sunday, next week starts in 1 minute (midnight)
    const nextWeekStart = new Date(Date.UTC(year, month, day + 1, 0, 0, 0, 0));
    
    // Get all premium users
    const allUsers = await db.select({ id: users.id }).from(users).where(
      eq(users.subscriptionStatus, 'active')
    );
    
    let resetCount = 0;
    for (const user of allUsers) {
      try {
        await storage.resetWeeklyPowerUps(user.id, nextWeekStart);
        resetCount++;
      } catch (error) {
        console.error(`[CRON] Error resetting weekly power-ups for user ${user.id}:`, error);
      }
    }
    
    console.log(`[CRON] ⚡ Reset weekly power-ups for ${resetCount} premium users`);
  } catch (error) {
    console.error("[CRON] Error in weekly power-up reset:", error);
  }
}

async function resetMonthlyPowerUps() {
  console.log("[CRON] Running monthly power-up reset at 11:59 PM ET on last day of month");
  
  try {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    
    const parts = formatter.formatToParts(now);
    const year = parseInt(parts.find(p => p.type === 'year')!.value);
    const month = parseInt(parts.find(p => p.type === 'month')!.value) - 1;
    const day = parseInt(parts.find(p => p.type === 'day')!.value);
    
    // Check if tomorrow is first day of next month
    const tomorrow = new Date(year, month, day + 1);
    if (tomorrow.getDate() !== 1) {
      console.log("[CRON] Not last day of month, skipping monthly reset");
      return;
    }
    
    // Next month starts tomorrow at midnight
    const nextMonthStart = new Date(Date.UTC(tomorrow.getFullYear(), tomorrow.getMonth(), 1, 0, 0, 0, 0));
    
    // Get all premium users
    const allUsers = await db.select({ id: users.id }).from(users).where(
      eq(users.subscriptionStatus, 'active')
    );
    
    let resetCount = 0;
    for (const user of allUsers) {
      try {
        await storage.resetMonthlyPowerUps(user.id, nextMonthStart);
        resetCount++;
      } catch (error) {
        console.error(`[CRON] Error resetting monthly power-ups for user ${user.id}:`, error);
      }
    }
    
    console.log(`[CRON] 🎁 Reset monthly power-ups for ${resetCount} premium users`);
  } catch (error) {
    console.error("[CRON] Error in monthly power-up reset:", error);
  }
}

/**
 * Nightly freeze job - compute and snapshot rank-based multipliers
 * Phase 1 (<25 users): Step function (1.0x/1.15x/1.30x)
 * Phase 2 (25+ users): Percentile-based linear decay (1.0x-1.5x)
 * Runs at 00:05 ET every night
 */
export async function nightlyMultiplierFreeze() {
  console.log("[CRON] Starting nightly multiplier freeze at 00:05 ET");
  
  try {
    const { calculateRankMultiplier } = await import("./rank-system");
    const { userPeriodMultipliers, picks } = await import("@shared/schema");
    const { sql, desc, and, gte } = await import("drizzle-orm");
    
    // Get current ET date
    const now = new Date();
    const etDate = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));
    etDate.setHours(0, 0, 0, 0);
    
    // Minimum picks required to qualify for multipliers
    const MIN_WEEKLY_PICKS = 5;
    const MIN_MONTHLY_PICKS = 15;
    
    // Calculate week start (Sunday at midnight ET)
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short'
    });
    
    const parts = formatter.formatToParts(now);
    const year = parseInt(parts.find(p => p.type === 'year')!.value);
    const month = parseInt(parts.find(p => p.type === 'month')!.value) - 1;
    const day = parseInt(parts.find(p => p.type === 'day')!.value);
    const weekday = parts.find(p => p.type === 'weekday')!.value;
    
    const weekdayMap: { [key: string]: number } = {
      'Sun': 0, 'Mon': 1, 'Tue': 2, 'Wed': 3, 'Thu': 4, 'Fri': 5, 'Sat': 6
    };
    const daysSinceSunday = weekdayMap[weekday];
    
    const weekStart = new Date(Date.UTC(year, month, day - daysSinceSunday, 0, 0, 0, 0));
    
    const monthStart = new Date(etDate.getFullYear(), etDate.getMonth(), 1);
    monthStart.setHours(0, 0, 0, 0);
    
    // Fetch all users with their pick counts for weekly/monthly periods
    console.log("[CRON] Computing weekly multipliers with pick count gating...");
    const weeklyData = await db
      .select({
        userId: users.id,
        stars: users.stars,
        pickCount: sql<number>`(SELECT COUNT(*) FROM picks WHERE picks.user_id = users.id AND picks.created_at >= ${weekStart})`,
      })
      .from(users)
      .orderBy(desc(users.stars))
      .execute();
    
    // Phase 2: Count qualified users for percentile calculation
    const weeklyQualified = weeklyData.filter(u => u.pickCount >= MIN_WEEKLY_PICKS);
    const totalWeeklyUsers = weeklyQualified.length;
    
    console.log(`[CRON] Weekly: ${totalWeeklyUsers} qualified users (${totalWeeklyUsers >= 25 ? 'Phase 2: Percentile' : 'Phase 1: Step'} system)`);
    
    let weeklyRank = 1;
    for (const user of weeklyData) {
      // Only assign multiplier if user meets minimum pick threshold
      if (user.pickCount >= MIN_WEEKLY_PICKS) {
        const multiplier = calculateRankMultiplier(weeklyRank, totalWeeklyUsers, "weekly");
        
        await db
          .insert(userPeriodMultipliers)
          .values({
            userId: user.userId,
            period: "weekly",
            effectiveDate: etDate,
            multiplier,
            rank: weeklyRank,
            picksCount: user.pickCount,
          })
          .onConflictDoUpdate({
            target: [userPeriodMultipliers.userId, userPeriodMultipliers.period, userPeriodMultipliers.effectiveDate],
            set: { multiplier, rank: weeklyRank, picksCount: user.pickCount },
          });
        
        weeklyRank++;
      }
    }
    
    console.log("[CRON] Computing monthly multipliers with pick count gating...");
    const monthlyData = await db
      .select({
        userId: users.id,
        stars: users.stars,
        pickCount: sql<number>`(SELECT COUNT(*) FROM picks WHERE picks.user_id = users.id AND picks.created_at >= ${monthStart})`,
      })
      .from(users)
      .orderBy(desc(users.stars))
      .execute();
    
    // Phase 2: Count qualified users for percentile calculation
    const monthlyQualified = monthlyData.filter(u => u.pickCount >= MIN_MONTHLY_PICKS);
    const totalMonthlyUsers = monthlyQualified.length;
    
    console.log(`[CRON] Monthly: ${totalMonthlyUsers} qualified users (${totalMonthlyUsers >= 25 ? 'Phase 2: Percentile' : 'Phase 1: Step'} system)`);
    
    let monthlyRank = 1;
    for (const user of monthlyData) {
      // Only assign multiplier if user meets minimum pick threshold
      if (user.pickCount >= MIN_MONTHLY_PICKS) {
        const multiplier = calculateRankMultiplier(monthlyRank, totalMonthlyUsers, "monthly");
        
        await db
          .insert(userPeriodMultipliers)
          .values({
            userId: user.userId,
            period: "monthly",
            effectiveDate: etDate,
            multiplier,
            rank: monthlyRank,
            picksCount: user.pickCount,
          })
          .onConflictDoUpdate({
            target: [userPeriodMultipliers.userId, userPeriodMultipliers.period, userPeriodMultipliers.effectiveDate],
            set: { multiplier, rank: monthlyRank, picksCount: user.pickCount },
          });
        
        monthlyRank++;
      }
    }
    
    console.log(`[CRON] ✅ Multipliers frozen: ${weeklyRank - 1} weekly, ${monthlyRank - 1} monthly qualifiers`);
  } catch (error) {
    console.error("[CRON] Error in nightly multiplier freeze:", error);
  }
}

/**
 * Daily midnight UTC job:
 * - Auto-creates PENDING staff_match_intel rows for upcoming SCHEDULED matches (next 72h)
 *   that don't already have an intel entry.
 * - Auto-expires (deletes) intel rows whose match has already started (past matches).
 */
async function staffIntelDailyMaintenance() {
  console.log("[CRON] Running staff intel daily maintenance");

  try {
    const now = new Date();
    const windowEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // 7-day window

    // 1. Find upcoming scheduled matches without existing intel entries
    const upcomingMatches = await db
      .select({ id: matches.id, sport: matches.sport })
      .from(matches)
      .where(
        and(
          gte(matches.startTime, now),
          lte(matches.startTime, windowEnd),
          eq(matches.status, "SCHEDULED"),
          sql`NOT EXISTS (SELECT 1 FROM staff_match_intel smi WHERE smi.match_id = matches.id)`
        )
      );

    if (upcomingMatches.length > 0) {
      for (const match of upcomingMatches) {
        try {
          await db
            .insert(staffMatchIntel)
            .values({
              matchId: match.id,
              sport: match.sport as "NBA" | "EPL" | "NFL" | "MLB" | "AFL",
              submittedBy: null,
              homeInjuries: [],
              awayInjuries: [],
              homeLineup: [],
              awayLineup: [],
              status: "pending",
            })
            .onConflictDoNothing();
        } catch (e: any) {
          // Ignore unique constraint violations (already exists), but warn on other errors
          if (!e?.message?.includes("unique") && !e?.message?.includes("duplicate")) {
            console.warn(`[CRON] Staff intel: failed to insert pending row for match ${match.id}:`, e?.message);
          }
        }
      }
      console.log(`[CRON] Staff intel: auto-created entries for ${upcomingMatches.length} upcoming matches`);
    }

    // 2. Mark stale pending intel entries as 'expired' (match start time is now in the past)
    // Preserves lifecycle history instead of deleting records.
    const expired = await db
      .update(staffMatchIntel)
      .set({ status: "expired", updatedAt: now })
      .where(
        and(
          eq(staffMatchIntel.status, "pending"),
          sql`EXISTS (
            SELECT 1 FROM matches m
            WHERE m.id = staff_match_intel.match_id
            AND m.start_time < ${now}
          )`
        )
      )
      .returning({ id: staffMatchIntel.id });

    if (expired.length > 0) {
      console.log(`[CRON] Staff intel: marked ${expired.length} pending entries as expired`);
    }
  } catch (error) {
    console.error("[CRON] Error in staff intel daily maintenance:", error);
  }
}

export function initializeCronJobs() {
  console.log("[CRON] Initializing cron jobs...");

  cron.schedule("0 * * * *", hourlyPredictionGeneration, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Hourly prediction generation (every hour)");

  cron.schedule("0 0 * * *", dailyGoldSelection, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Daily gold selection at 00:00 ET");

  cron.schedule("0 18 * * *", goldAutoReveal, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Gold auto-reveal at 18:00 UTC");

  cron.schedule("*/15 * * * *", checkMatchStarts, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Match start notifications every 15 minutes");

  cron.schedule("*/1 * * * *", updateLiveScores, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Live score updates every 1 minute (BALLDONTLIE)");

  cron.schedule("*/2 * * * *", updatePlayByPlay, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Play-by-play updates every 2 minutes");

  cron.schedule("*/5 * * * *", gradeUngradedMatches, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Ungraded match check every 5 minutes");

  cron.schedule("*/15 * * * *", matchChatCleanup, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Match chat cleanup every 15 minutes (1h after game ends)");

  cron.schedule("59 23 * * 0", captureWeeklyWinner, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Weekly winner capture every Sunday at 11:59 PM ET");

  cron.schedule("59 23 28-31 * *", captureMonthlyWinner, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Monthly winner capture on last day of month at 11:59 PM ET");

  cron.schedule("0 2 * * *", runScoreProjectionBiasAndMetrics, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Score projection bias and metrics daily at 2:00 AM UTC");

  cron.schedule("0 3 * * *", runMLMetricsAndCalibration, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: ML metrics and calibration daily at 3:00 AM UTC");

  cron.schedule("0 4 * * *", runDailyEloUpdate, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Elo rating updates daily at 4:00 AM UTC");

  cron.schedule("0 5 * * *", runModelTraining, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Model weight training daily at 5:00 AM UTC");

  cron.schedule("59 23 * * 0", resetWeeklyPowerUps, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Weekly power-up reset every Sunday at 11:59 PM ET");

  cron.schedule("59 23 28-31 * *", resetMonthlyPowerUps, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Monthly power-up reset on last day of month at 11:59 PM ET");

  cron.schedule("5 0 * * *", nightlyMultiplierFreeze, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Phase 1/2 multiplier freeze daily at 00:05 ET");

  cron.schedule("0 0 * * *", staffIntelDailyMaintenance, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Staff intel daily maintenance at 00:00 UTC");

  console.log("[CRON] All cron jobs initialized successfully");

  // Run a full sync + prediction generation at startup so all sports (including AFL)
  // have fresh matches and predictions without waiting for the first hourly cron tick.
  setTimeout(async () => {
    try {
      console.log("[CRON] Startup: running initial sync and prediction generation...");
      await hourlyPredictionGeneration();
      console.log("[CRON] Startup: initial sync complete");
    } catch (err) {
      console.error("[CRON] Startup sync failed:", err);
    }

    // Bootstrap ELO for any sport that has completed matches but no ELO rows.
    // This handles first-boot and post-deploy scenarios where ELO wasn't seeded yet.
    try {
      const { buildEloFromMatches } = await import("./services/ml/elo-engine");
      const { pool } = await import("./db");

      const SPORTS = ['NBA', 'EPL', 'NFL', 'MLB', 'AFL'];
      for (const sport of SPORTS) {
        const { rows } = await pool.query<{ cnt: string }>(
          `SELECT COUNT(ted.id) AS cnt
           FROM team_elo_daily ted
           JOIN teams t ON t.id = ted.team_id
           WHERE t.league = $1`,
          [sport]
        );
        const eloCount = Number(rows[0]?.cnt ?? 0);
        if (eloCount === 0) {
          console.log(`[CRON] Startup: no ELO rows found for ${sport}, bootstrapping...`);
          const built = await buildEloFromMatches(sport);
          console.log(`[CRON] Startup: bootstrapped ${built} ELO rows for ${sport}`);
        }
      }
    } catch (err) {
      console.error("[CRON] Startup ELO bootstrap failed:", err);
    }
  }, 5000);
}
