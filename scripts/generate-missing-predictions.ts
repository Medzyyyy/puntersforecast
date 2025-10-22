import { batchGeneratePredictions } from "../server/prediction-engine";
import { db } from "../server/db";
import { matches, predictions } from "@shared/schema";
import { eq, and, gt } from "drizzle-orm";

async function generateMissingPredictions() {
  console.log("[SCRIPT] Finding matches without predictions...");

  // Get all scheduled matches that haven't started yet
  const allMatches = await db
    .select()
    .from(matches)
    .where(
      and(
        eq(matches.status, "SCHEDULED"),
        gt(matches.startTime, new Date())
      )
    );

  console.log(`[SCRIPT] Found ${allMatches.length} scheduled future matches`);

  // Filter out matches that already have predictions
  const matchesNeedingPredictions = [];
  for (const match of allMatches) {
    const [existingPrediction] = await db
      .select()
      .from(predictions)
      .where(eq(predictions.matchId, match.id));

    if (!existingPrediction) {
      matchesNeedingPredictions.push(match);
      console.log(`[SCRIPT] Missing prediction: ${match.id}`);
    }
  }

  console.log(`[SCRIPT] ${matchesNeedingPredictions.length} matches need predictions`);

  if (matchesNeedingPredictions.length === 0) {
    console.log("[SCRIPT] ✓ All upcoming matches already have predictions!");
    process.exit(0);
  }

  // Generate predictions
  const matchIds = matchesNeedingPredictions.map(m => m.id);
  console.log(`[SCRIPT] Generating predictions for ${matchIds.length} matches...`);

  await batchGeneratePredictions(matchIds);

  console.log("[SCRIPT] ✓ Prediction generation complete!");
  process.exit(0);
}

generateMissingPredictions().catch((error) => {
  console.error("[SCRIPT] Error:", error);
  process.exit(1);
});
