/**
 * Isotonic Calibration using Pool Adjacent Violators (PAV) Algorithm
 * 
 * Ensures that predicted probabilities are well-calibrated:
 * - If model says 70%, it should actually win ~70% of the time
 * - Corrects for systematic over/under-confidence
 * 
 * This is a post-processing step applied to raw model probabilities.
 */

import { db } from "../../db";
import { calibrationIsotonic, modelPredictionsRaw } from "@shared/schema";
import { eq, and, sql } from "drizzle-orm";

interface Pair {
  x: number;  // Input probability
  y: number;  // Actual outcome (0 or 1)
  w: number;  // Weight
}

interface Block {
  sumW: number;
  sumY: number;
  minX: number;
  maxX: number;
}

interface CalibrationMapping {
  x: number;  // Breakpoint (right edge of block)
  y: number;  // Calibrated value for this block
}

/**
 * Train isotonic regression using Pool Adjacent Violators algorithm
 * 
 * @param p - Array of raw probabilities
 * @param y - Array of outcomes (0 or 1)
 * @param w - Optional array of weights
 * @returns Mapping function and calibration points
 */
export function trainIsotonicPAV(
  p: number[],
  y: number[],
  w?: number[]
): {
  mapping: CalibrationMapping[];
  apply: (pIn: number) => number;
} {
  const n = p.length;
  if (n === 0) {
    return {
      mapping: [],
      apply: (pIn: number) => clamp01(pIn)
    };
  }
  
  // Create data points
  const data: Pair[] = [];
  for (let i = 0; i < n; i++) {
    data.push({ 
      x: p[i], 
      y: y[i], 
      w: w?.[i] ?? 1 
    });
  }
  
  // Sort by x (input probability)
  data.sort((a, b) => a.x - b.x);
  
  // Pool adjacent violators
  let blocks: Block[] = [];
  for (const d of data) {
    blocks.push({ 
      sumW: d.w, 
      sumY: d.y * d.w, 
      minX: d.x, 
      maxX: d.x 
    });
    
    // Merge violating blocks (where mean decreases)
    while (
      blocks.length >= 2 &&
      blocks[blocks.length - 2].sumY / blocks[blocks.length - 2].sumW >
        blocks[blocks.length - 1].sumY / blocks[blocks.length - 1].sumW
    ) {
      const b = blocks.pop()!;
      const a = blocks.pop()!;
      blocks.push({
        sumW: a.sumW + b.sumW,
        sumY: a.sumY + b.sumY,
        minX: a.minX,
        maxX: b.maxX
      });
    }
  }
  
  // Produce stepwise mapping
  const mapping: CalibrationMapping[] = blocks.map(b => ({
    x: b.maxX,                                  // Right edge of block
    y: b.sumY / Math.max(1e-9, b.sumW)          // Calibrated value
  }));
  
  return {
    mapping,
    apply: (pIn: number) => {
      // Find first breakpoint >= pIn
      for (const m of mapping) {
        if (pIn <= m.x) return clamp01(m.y);
      }
      return clamp01(mapping[mapping.length - 1].y);
    }
  };
}

/**
 * Train and save isotonic calibration to database
 * 
 * @param modelVersion - Model version identifier
 * @param season - Season identifier (e.g., "2024-25")
 * @param minSamples - Minimum samples required (default: 200)
 */
export async function trainAndSaveIsotonic(
  modelVersion: string,
  season: string,
  minSamples: number = 200
): Promise<boolean> {
  // Fetch raw predictions for this model/season
  const rows = await db
    .select({
      pRaw: modelPredictionsRaw.pRaw,
      yActual: modelPredictionsRaw.yActual,
    })
    .from(modelPredictionsRaw)
    .where(
      and(
        eq(modelPredictionsRaw.modelVersion, modelVersion),
        eq(modelPredictionsRaw.season, season),
        sql`${modelPredictionsRaw.yActual} IS NOT NULL` // Only use graded samples
      )
    );
  
  if (rows.length < minSamples) {
    console.log(`[CALIBRATION] Insufficient data: ${rows.length} samples (need ${minSamples})`);
    return false;
  }
  
  // Prepare data (yActual is guaranteed non-null by the WHERE clause above)
  const p = rows.map(r => r.pRaw);
  const y = rows.map(r => (r.yActual! ? 1 : 0));
  
  // Train isotonic regression
  const iso = trainIsotonicPAV(p, y);
  
  // Delete old calibration
  await db
    .delete(calibrationIsotonic)
    .where(
      and(
        eq(calibrationIsotonic.modelVersion, modelVersion),
        eq(calibrationIsotonic.season, season)
      )
    );
  
  // Insert new calibration mapping
  if (iso.mapping.length > 0) {
    await db.insert(calibrationIsotonic).values(
      iso.mapping.map(m => ({
        modelVersion,
        season,
        pIn: m.x,
        pOut: m.y,
      }))
    );
  }
  
  console.log(`[CALIBRATION] Trained isotonic regression with ${rows.length} samples, ${iso.mapping.length} breakpoints`);
  return true;
}

/**
 * Apply calibration to a raw probability
 * Fetches mapping from database and applies transformation
 * 
 * @param modelVersion - Model version identifier
 * @param season - Season identifier
 * @param pRaw - Raw probability (0-1)
 * @returns Calibrated probability (0-1)
 */
let calibrationCache: Record<string, CalibrationMapping[]> = {};

export async function applyCalibratedProb(
  modelVersion: string,
  season: string,
  pRaw: number
): Promise<number> {
  const cacheKey = `${modelVersion}:${season}`;
  
  // Load mapping from database if not cached
  if (!calibrationCache[cacheKey]) {
    const rows = await db
      .select({
        pIn: calibrationIsotonic.pIn,
        pOut: calibrationIsotonic.pOut,
      })
      .from(calibrationIsotonic)
      .where(
        and(
          eq(calibrationIsotonic.modelVersion, modelVersion),
          eq(calibrationIsotonic.season, season)
        )
      )
      .orderBy(calibrationIsotonic.pIn);
    
    calibrationCache[cacheKey] = rows.map(r => ({
      x: r.pIn,
      y: r.pOut,
    }));
  }
  
  const mapping = calibrationCache[cacheKey];
  
  // If no mapping exists, return raw probability
  if (!mapping || mapping.length === 0) {
    return clamp01(pRaw);
  }
  
  // Apply mapping
  for (const m of mapping) {
    if (pRaw <= m.x) return clamp01(m.y);
  }
  return clamp01(mapping[mapping.length - 1].y);
}

/**
 * Clear calibration cache (call when new calibration is trained)
 */
export function clearCalibrationCache() {
  calibrationCache = {};
}

/**
 * Clamp value to [0, 1]
 */
function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
