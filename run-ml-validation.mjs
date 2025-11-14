import { db } from './server/db.js';
import { modelPredictionsRaw } from './shared/schema.js';

async function runValidation() {
  try {
    console.log("[ML] Starting validation...");
    
    // Import ML functions  
    const metrics = await import('./server/services/ml/metrics.js');
    const calibration = await import('./server/services/ml/calibration.js');
    const { computeDailyMetrics } = metrics;
    const { trainAndSaveIsotonic } = calibration;
    
    // Run for yesterday and today
    const dates = [new Date(), new Date(Date.now() - 86400000)];
    
    for (const date of dates) {
      const dateISO = date.toISOString().split('T')[0];
      const year = date.getFullYear();
      const month = date.getMonth() + 1;
      const season = month >= 8 ? `${year}-${(year + 1) % 100}` : `${year - 1}-${year % 100}`;
      const modelVersion = "v2.0";
      
      console.log(`[ML] Processing ${dateISO} (season ${season})...`);
      await computeDailyMetrics(modelVersion, season, dateISO);
      
      const trained = await trainAndSaveIsotonic(modelVersion, season, 200);
      console.log(`[ML] Calibration: ${trained ? "trained" : "skipped (insufficient data)"}`);
    }
    
    console.log("[ML] ✅ Validation complete!");
    process.exit(0);
  } catch (error) {
    console.error("[ML] Error:", error);
    process.exit(1);
  }
}

runValidation();
