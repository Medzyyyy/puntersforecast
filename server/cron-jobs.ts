import cron from "node-cron";
import { storage } from "./storage";
import { notifyMatchStart } from "./notifications";
import { syncNBAMatches, syncEPLMatches, updateLiveScores, fetchNBAPlayByPlay, fetchEPLPlayByPlay } from "./sports-api";
import { batchGeneratePredictions } from "./prediction-engine";
import type { InsertMatch, InsertPrediction, InsertDailyGold } from "@shared/schema";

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

async function dailyPredictionGeneration() {
  console.log("[CRON] Running daily prediction generation at 00:00 UTC");

  try {
    console.log("[CRON] Syncing match data from ESPN API...");
    await syncNBAMatches();
    await syncEPLMatches();

    const now = new Date();
    const today = new Date(Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      0, 0, 0, 0
    ));

    const tomorrow = new Date(today);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

    const scheduledMatches = await storage.getMatches();
    const todayMatches = scheduledMatches.filter(
      (match) => {
        const matchDate = new Date(match.startTime);
        const matchUTCDay = new Date(Date.UTC(
          matchDate.getUTCFullYear(),
          matchDate.getUTCMonth(),
          matchDate.getUTCDate(),
          0, 0, 0, 0
        ));
        return match.status === "SCHEDULED" && matchUTCDay.getTime() === today.getTime();
      }
    );

    console.log(`[CRON] Found ${todayMatches.length} scheduled matches for today (UTC)`);

    const matchIdsNeedingPredictions = [];
    for (const match of todayMatches) {
      const existingPrediction = await storage.getPredictionByMatchId(match.id);
      if (!existingPrediction) {
        matchIdsNeedingPredictions.push(match.id);
      }
    }

    if (matchIdsNeedingPredictions.length > 0) {
      console.log(`[CRON] Generating AI predictions for ${matchIdsNeedingPredictions.length} matches using Groq...`);
      await batchGeneratePredictions(matchIdsNeedingPredictions);
    }

    console.log("[CRON] Daily prediction generation complete");
  } catch (error) {
    console.error("[CRON] Error in daily prediction generation:", error);
  }
}

export async function dailyGoldSelection() {
  console.log("[CRON] Running daily gold selection at 00:00 UTC");

  try {
    const now = new Date();
    const today = new Date(Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      0, 0, 0, 0
    ));

    const existingGold = await storage.getDailyGold(today);
    if (existingGold) {
      console.log("[CRON] Gold already selected for today");
      return;
    }

    const allMatches = await storage.getMatches();
    const todayMatches = allMatches.filter(
      (match) => {
        const matchDate = new Date(match.startTime);
        const matchUTCDay = new Date(Date.UTC(
          matchDate.getUTCFullYear(),
          matchDate.getUTCMonth(),
          matchDate.getUTCDate(),
          0, 0, 0, 0
        ));
        return match.status !== "FINAL" && matchUTCDay.getTime() === today.getTime();
      }
    );

    if (todayMatches.length === 0) {
      console.log("[CRON] No matches available for gold selection today");
      return;
    }

    const allPicks = [];
    for (const match of todayMatches) {
      const picks = await storage.getPicksByMatch(match.id);
      for (const pick of picks) {
        allPicks.push({ match, pick });
      }
    }

    if (allPicks.length > 0) {
      const randomIndex = Math.floor(Math.random() * allPicks.length);
      const { match: selectedMatch, pick: selectedPick } = allPicks[randomIndex];

      const goldData: InsertDailyGold = {
        goldDate: today,
        matchId: selectedMatch.id,
        status: "REVEALED",
        revealedBy: selectedPick.userId,
        revealedAt: now,
      };

      await storage.createDailyGold(goldData);
      console.log(`[CRON] Selected user ${selectedPick.userId} as daily gold winner for match ${selectedMatch.id} on ${today.toISOString()}`);
    } else {
      console.log("[CRON] No picks yet for today's matches, gold selection deferred until first pick");
    }
  } catch (error) {
    console.error("[CRON] Error in daily gold selection:", error);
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

    const matches = await storage.getMatches();
    const startingSoon = matches.filter(
      (match) =>
        match.status === "SCHEDULED" &&
        match.startTime >= now &&
        match.startTime <= in15Minutes
    );

    for (const match of startingSoon) {
      await storage.updateMatch(match.id, { status: "LIVE" });
      await notifyMatchStart(match.id);
      console.log(`[CRON] Match ${match.id} starting soon, sent notifications`);
    }

    if (startingSoon.length === 0) {
      console.log("[CRON] No matches starting in the next 15 minutes");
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
          events = await fetchEPLPlayByPlay(match.externalId!);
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

async function dailyChatCleanup() {
  console.log("[CRON] Running daily chat cleanup at 01:00 UTC");

  try {
    const deletedCount = await storage.deleteOldMatchChatMessages(24);
    console.log(`[CRON] Deleted ${deletedCount} match chat messages older than 24 hours`);
  } catch (error) {
    console.error("[CRON] Error in daily chat cleanup:", error);
  }
}

export function initializeCronJobs() {
  console.log("[CRON] Initializing cron jobs...");

  cron.schedule("0 0 * * *", dailyPredictionGeneration, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Daily prediction generation at 00:00 UTC");

  cron.schedule("0 0 * * *", dailyGoldSelection, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Daily gold selection at 00:00 UTC");

  cron.schedule("0 18 * * *", goldAutoReveal, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Gold auto-reveal at 18:00 UTC");

  cron.schedule("*/15 * * * *", checkMatchStarts, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Match start notifications every 15 minutes");

  cron.schedule("*/2 * * * *", updateLiveScores, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Live score updates every 2 minutes");

  cron.schedule("*/2 * * * *", updatePlayByPlay, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Play-by-play updates every 2 minutes");

  cron.schedule("0 1 * * *", dailyChatCleanup, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Daily chat cleanup at 01:00 UTC");

  console.log("[CRON] All cron jobs initialized successfully");
}
