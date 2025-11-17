#!/usr/bin/env node
import { recalculateAllRanks } from "./recalculate-ranks";

/**
 * Standalone script to manually run rank recalculation
 * Usage: npx tsx server/scripts/run-rank-migration.ts
 */

recalculateAllRanks()
  .then(() => {
    console.log("[RANK MIGRATION] Script completed successfully");
    process.exit(0);
  })
  .catch((error) => {
    console.error("[RANK MIGRATION] Script failed:", error);
    process.exit(1);
  });
