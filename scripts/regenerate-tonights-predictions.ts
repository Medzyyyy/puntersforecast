import { db } from "../server/db";
import { matches, predictions, communityCounter } from "@shared/schema";
import { eq, and, gt, lt } from "drizzle-orm";
import { batchGeneratePredictions } from "../server/prediction-engine";

async function regenerateTonightsPredictions() {
  console.log("[SCRIPT] Finding tonight's matches to regenerate with new analytics...");

  // Get matches starting in the next 24 hours
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const tonightsMatches = await db
    .select()
    .from(matches)
    .where(
      and(
        eq(matches.status, "SCHEDULED"),
        gt(matches.startTime, now),
        lt(matches.startTime, tomorrow)
      )
    );

  console.log(`[SCRIPT] Found ${tonightsMatches.length} matches in the next 24 hours`);

  const matchIds = tonightsMatches.map(m => m.id);

  // Delete existing predictions and related data
  for (const matchId of matchIds) {
    // Delete prediction
    await db.delete(predictions).where(eq(predictions.matchId, matchId));
    
    // Reset community counter
    await db.delete(communityCounter).where(eq(communityCounter.matchId, matchId));
    
    console.log(`[SCRIPT] Cleared old prediction for match ${matchId}`);
  }

  console.log(`[SCRIPT] ✓ Deleted ${matchIds.length} old predictions`);
  console.log("[SCRIPT] Regenerating with new analytics-driven system...");

  // Generate new predictions with analytics engine
  await batchGeneratePredictions(matchIds);

  console.log("[SCRIPT] ✓ All predictions regenerated with new analytics system!");
  process.exit(0);
}

regenerateTonightsPredictions().catch((error) => {
  console.error("[SCRIPT] Error:", error);
  process.exit(1);
});
