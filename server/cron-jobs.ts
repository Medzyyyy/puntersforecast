import cron from "node-cron";
import { storage } from "./storage";
import { db } from "./db";
import { users, messages, matches, userCosmetics } from "@shared/schema";
import { eq, gte, and, isNotNull, sql } from "drizzle-orm";
import { notifyMatchStart } from "./notifications";
import { syncNBAMatches, syncEPLMatches, updateLiveScores, fetchNBAPlayByPlay, fetchEPLPlayByPlay } from "./sports-api";
import { batchGeneratePredictions } from "./prediction-engine";
import type { InsertMatch, InsertPrediction, InsertDailyGold } from "@shared/schema";
import { computeDailyMetrics } from "./services/ml/metrics";
import { trainAndSaveIsotonic } from "./services/ml/calibration";
import { trainAllModels } from "./services/ml/trainer";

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
    // Sync matches for yesterday, today, and tomorrow
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const today = new Date(now);
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const yesterdayStr = yesterday.toISOString().split('T')[0].replace(/-/g, '');
    const todayStr = today.toISOString().split('T')[0].replace(/-/g, '');
    const tomorrowStr = tomorrow.toISOString().split('T')[0].replace(/-/g, '');

    console.log("[CRON] Syncing match data from ESPN API for 3-day range...");
    await syncNBAMatches([yesterdayStr, todayStr, tomorrowStr]);
    await syncEPLMatches([yesterdayStr, todayStr, tomorrowStr]);

    // Find scheduled games within 16-hour prediction window
    // Predictions are only generated 16 hours before game time for fresher analysis
    const currentTime = now.getTime();
    const PREDICTION_WINDOW_HOURS = 16;
    const predictionWindowMs = PREDICTION_WINDOW_HOURS * 60 * 60 * 1000;

    const scheduledMatches = await storage.getMatches();
    const matchesNeedingPredictions = scheduledMatches.filter(
      (match) => {
        if (match.status !== "SCHEDULED") return false;
        const matchTime = new Date(match.startTime).getTime();
        const timeUntilMatch = matchTime - currentTime;
        
        // Only predict matches that:
        // 1. Haven't started yet (matchTime >= currentTime)
        // 2. Are within the 16-hour prediction window
        return matchTime >= currentTime && timeUntilMatch <= predictionWindowMs;
      }
    );

    console.log(`[CRON] Found ${matchesNeedingPredictions.length} scheduled matches within ${PREDICTION_WINDOW_HOURS}h prediction window`);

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
      return matchTime >= currentTime && timeUntilMatch > predictionWindowMs;
    });
    
    if (outsideWindow.length > 0) {
      console.log(`[CRON] ⏳ ${outsideWindow.length} matches beyond ${PREDICTION_WINDOW_HOURS}h window (predictions will generate closer to game time)`);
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
    
    // Store the winner permanently
    await storage.createWeeklyWinner({
      weekStartDate: start,
      weekEndDate: end,
      userId: winner.userId,
      username: winner.username,
      stars: winner.stars || 0,
      rank: winner.rank,
      prizeAmount: 100,
    });
    
    console.log(`[CRON] Weekly winner captured: ${winner.username} with ${winner.stars} stars`);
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
    const winnerUser = await storage.getUser(winner.userId);
    const isPremium = winnerUser?.subscriptionStatus === 'active' && winnerUser?.subscriptionTier === 'pro_punter';
    
    // Store the winner permanently
    await storage.createMonthlyWinner({
      monthStartDate: start,
      monthEndDate: end,
      userId: winner.userId,
      username: winner.username || "Unknown",
      stars: winner.stars || 0,
      rank: winner.rank,
      prizeAmount: 50,
      isPremium,
    });
    
    console.log(`[CRON] Monthly winner captured: ${winner.username} with ${winner.stars} stars (Premium: ${isPremium})`);
  } catch (error) {
    console.error("[CRON] Error capturing monthly winner:", error);
  }
}

async function runBettingLabAnalysis() {
  console.log("[CRON] Running betting lab analysis");
  
  try {
    const { analyzeValueBets } = await import('./services/betting-lab');
    await analyzeValueBets();
  } catch (error) {
    console.error("[CRON] Error in betting lab analysis:", error);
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
    
    // Train isotonic calibration if we have enough samples (200+)
    // This only trains if sufficient data exists
    const trained = await trainAndSaveIsotonic(modelVersion, season, 200);
    
    if (trained) {
      console.log(`[CRON] Successfully trained calibration model for ${season}`);
    } else {
      console.log(`[CRON] Insufficient data for calibration training (need 200+ samples)`);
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

async function cleanupExpiredDayPasses() {
  console.log("[CRON] Cleaning up expired day passes");
  
  try {
    await storage.cleanupExpiredDayPasses();
    console.log("[CRON] ✅ Expired day passes cleaned up");
  } catch (error) {
    console.error("[CRON] Error cleaning up expired day passes:", error);
  }
}

async function rotateBounties() {
  console.log("[CRON] Running daily bounty rotation at midnight ET");
  
  try {
    const { featureFlags } = await import("./config/feature-flags");
    
    // Skip if bounties are not enabled
    if (!featureFlags.ENABLE_BOUNTIES) {
      console.log("[CRON] Bounties feature disabled, skipping rotation");
      return;
    }
    
    const { rotateDailyBounties, getCurrentDateET } = await import("./bounty-system");
    const dateET = getCurrentDateET();
    
    console.log(`[CRON] Generating 4 daily bounties for ${dateET}`);
    await rotateDailyBounties(dateET);
    
    console.log("[CRON] ✅ Daily bounty rotation complete");
  } catch (error) {
    console.error("[CRON] Error in daily bounty rotation:", error);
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
    
    // Reset earned power-up inventory for ALL users (free & premium)
    try {
      await storage.resetWeeklyPowerUpInventory();
      console.log(`[CRON] ⚡ Reset earned power-up inventory for all users`);
    } catch (error) {
      console.error(`[CRON] Error resetting power-up inventory:`, error);
    }
    
    // Reset Safety Net weekly limits for premium users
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
    
    console.log(`[CRON] ⚡ Reset weekly Safety Net limits for ${resetCount} premium users`);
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

async function processRankDecay() {
  console.log("[CRON] Running daily rank decay check at midnight ET");
  
  try {
    const now = new Date();
    
    // Rank decay rules:
    // - Inactivity threshold: 14 days
    // - Decay rate: 5 stars per 14 days of inactivity
    // - Minimum floor: Challenger I (cannot decay below this rank)
    const INACTIVITY_THRESHOLD_DAYS = 14;
    const DECAY_STARS_PER_PERIOD = 5;
    const DECAY_PERIOD_DAYS = 14;
    const MINIMUM_RANK = "Challenger I";
    
    // Get all users who are above Challenger I
    const allUsers = await db.select({
      id: users.id,
      stars: users.stars,
      rank: users.rank,
      lastActiveDate: users.lastActiveDate,
    }).from(users);
    
    let decayedCount = 0;
    let totalStarsDecayed = 0;
    
    for (const user of allUsers) {
      const lastActive = user.lastActiveDate ? new Date(user.lastActiveDate) : new Date();
      const daysSinceActivity = Math.floor((now.getTime() - lastActive.getTime()) / (1000 * 60 * 60 * 24));
      
      // Only decay if inactive for more than threshold
      if (daysSinceActivity <= INACTIVITY_THRESHOLD_DAYS) {
        continue;
      }
      
      // Skip if at or below minimum rank floor
      const { normalizeRank, getBaseRank } = await import("@shared/ranks");
      const currentRank = normalizeRank(user.rank);
      const baseRank = getBaseRank(currentRank);
      
      // Skip Rookie and Challenger ranks (floor is Challenger I)
      if (baseRank === "Rookie" || currentRank === MINIMUM_RANK) {
        continue;
      }
      
      // Calculate decay periods (every 14 days of inactivity = 5 stars lost)
      const decayPeriods = Math.floor(daysSinceActivity / DECAY_PERIOD_DAYS);
      const totalDecay = decayPeriods * DECAY_STARS_PER_PERIOD;
      
      if (totalDecay <= 0) {
        continue;
      }
      
      try {
        // Apply decay using applyStarDelta (handles demotions automatically)
        const { applyStarDelta } = await import("@shared/ranks");
        let rankResult = applyStarDelta(currentRank, user.stars, -totalDecay);
        
        // Clamp at Challenger I floor if demotion would go below it
        const resultBaseRank = getBaseRank(rankResult.rank);
        if (resultBaseRank === "Rookie") {
          // Clamp at Challenger I with 0 stars (minimum floor)
          rankResult = {
            rank: MINIMUM_RANK,
            stars: 0,
            rankChanged: true,
            direction: "demotion",
          };
        }
        
        // Only update if something changed
        if (rankResult.stars !== user.stars || rankResult.rank !== currentRank) {
          await db.update(users)
            .set({
              stars: rankResult.stars,
              rank: rankResult.rank,
              updatedAt: now,
            })
            .where(eq(users.id, user.id));
          
          decayedCount++;
          totalStarsDecayed += totalDecay;
          
          console.log(`[CRON] Decayed user ${user.id}: ${currentRank} (${user.stars}★) → ${rankResult.rank} (${rankResult.stars}★) [${totalDecay}★ decay applied, ${daysSinceActivity} days inactive]`);
        }
      } catch (error) {
        console.error(`[CRON] Error applying decay to user ${user.id}:`, error);
      }
    }
    
    console.log(`[CRON] 📉 Rank decay complete: ${decayedCount} users decayed, ${totalStarsDecayed} total stars removed`);
  } catch (error) {
    console.error("[CRON] Error in rank decay process:", error);
  }
}

async function cleanupExpiredBadges() {
  console.log("[CRON] Cleaning up expired badges...");

  try {
    const now = new Date();
    
    // Delete expired badges from user_cosmetics table
    const result = await db
      .delete(userCosmetics)
      .where(
        and(
          isNotNull(userCosmetics.expiresAt),
          sql`${userCosmetics.expiresAt} < ${now}`
        )
      );
    
    console.log(`[CRON] 🗑️ Expired badge cleanup complete: ${result.rowCount || 0} badges removed`);
  } catch (error) {
    console.error("[CRON] Error cleaning up expired badges:", error);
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

  cron.schedule("0 0 * * *", rotateBounties, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Daily bounty rotation at 00:00 ET (behind ENABLE_BOUNTIES flag)");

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

  cron.schedule("30 10 * * *", runBettingLabAnalysis, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Betting lab analysis daily at 10:30 AM ET");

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

  cron.schedule("0 6 * * *", processRankDecay, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Rank decay check daily at 6:00 AM UTC (midnight ET)");

  cron.schedule("0 0 * * *", cleanupExpiredDayPasses, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Expired day pass cleanup daily at midnight ET");

  cron.schedule("0 0 * * *", cleanupExpiredBadges, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Expired badge cleanup daily at midnight ET");

  console.log("[CRON] All cron jobs initialized successfully");
}
