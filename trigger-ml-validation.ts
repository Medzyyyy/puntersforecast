import { db } from "@db/index";
import { modelPredictionsRaw } from "@shared/schema";
import { sql } from "drizzle-orm";

async function triggerMLValidation() {
  console.log("[ML VALIDATION] Starting manual ML validation...");
  
  const { computeDailyMetrics } = await import("./server/services/ml/metrics");
  const { trainAndSaveIsotonic } = await import("./server/services/ml/calibration");
  
  // Get unique (modelVersion, season, date) combinations
  const combinations = await db
    .selectDistinct({
      modelVersion: modelPredictionsRaw.modelVersion,
      season: modelPredictionsRaw.season,
      date: sql<string>`DATE(${modelPredictionsRaw.createdAt})`,
    })
    .from(modelPredictionsRaw);
  
  console.log(`[ML VALIDATION] Found ${combinations.length} unique combinations to process`);
  
  let metricsComputed = 0;
  const versionsProcessed = new Set<string>();
  const seasonsProcessed = new Set<string>();
  
  // Compute metrics for each combination
  for (const combo of combinations) {
    console.log(`[ML VALIDATION] Processing: ${combo.modelVersion} / ${combo.season} / ${combo.date}`);
    await computeDailyMetrics(combo.modelVersion, combo.season, combo.date);
    metricsComputed++;
    versionsProcessed.add(combo.modelVersion);
    seasonsProcessed.add(combo.season);
  }
  
  console.log(`[ML VALIDATION] Metrics computed: ${metricsComputed}`);
  
  // Train calibration for each season
  let calibrationsTrained = 0;
  for (const season of Array.from(seasonsProcessed)) {
    for (const version of Array.from(versionsProcessed)) {
      console.log(`[ML VALIDATION] Training calibration: ${version} / ${season}`);
      const trained = await trainAndSaveIsotonic(version, season, 200);
      if (trained) {
        calibrationsTrained++;
        console.log(`[ML VALIDATION] ✅ Calibration trained for ${version} / ${season}`);
      } else {
        console.log(`[ML VALIDATION] ⏭️  Skipped calibration for ${version} / ${season} (insufficient data)`);
      }
    }
  }
  
  console.log(`[ML VALIDATION] ✅ Complete! Metrics: ${metricsComputed}, Calibrations: ${calibrationsTrained}`);
  process.exit(0);
}

triggerMLValidation().catch((error) => {
  console.error("[ML VALIDATION] Error:", error);
  process.exit(1);
});
