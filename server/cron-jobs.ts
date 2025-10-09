import cron from "node-cron";
import { storage } from "./storage";
import { notifyMatchStart } from "./notifications";
import { syncNBAMatches, syncEPLMatches, updateLiveScores } from "./sports-api";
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

async function dailyGoldSelection() {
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

    if (todayMatches.length > 0) {
      const randomIndex = Math.floor(Math.random() * todayMatches.length);
      const selectedMatch = todayMatches[randomIndex];

      const goldData: InsertDailyGold = {
        goldDate: today,
        matchId: selectedMatch.id,
        status: "PENDING",
      };

      await storage.createDailyGold(goldData);
      console.log(`[CRON] Selected match ${selectedMatch.id} as daily gold for ${today.toISOString()}`);
    } else {
      console.log("[CRON] No matches available for gold selection today");
    }
  } catch (error) {
    console.error("[CRON] Error in daily gold selection:", error);
  }
}

async function goldAutoReveal() {
  console.log("[CRON] Running gold auto-reveal at 18:00 UTC");

  try {
    const now = new Date();
    const today = new Date(Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      0, 0, 0, 0
    ));

    const gold = await storage.getDailyGold(today);

    if (gold && gold.status === "PENDING") {
      await storage.updateDailyGold(today, {
        status: "REVEALED",
      });
      console.log(`[CRON] Auto-revealed gold for match ${gold.matchId} at ${now.toISOString()}`);
    } else {
      console.log("[CRON] No pending gold to reveal");
    }
  } catch (error) {
    console.error("[CRON] Error in gold auto-reveal:", error);
  }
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

  console.log("[CRON] All cron jobs initialized successfully");
}
