/**
 * Weight Manager (Phase 3)
 * 
 * Manages storage and retrieval of learned model weights.
 * Provides fallback to default weights if learned weights unavailable.
 * 
 * Features:
 * - Season-aware weight storage
 * - Automatic fallback to defaults
 * - Weight smoothing to prevent overfitting
 * - Minimum sample threshold enforcement
 */

import { db } from "../../db";
import { modelCoeffs } from "@shared/schema";
import { eq, and, desc } from "drizzle-orm";
import type { ModelWeights } from "./logistic-regression";
import { coefficientsToWeights } from "./logistic-regression";

const MODEL_VERSION = "v2.0";
const MIN_SAMPLES_FOR_LEARNED_WEIGHTS = 100;

// Default weights (Phase 2 values) used as fallback
export const DEFAULT_WEIGHTS = {
  elo: 0.40,
  teamStats: 0.25,
  injuries: 0.20,
  h2h: 0.05,
  rest: 0.05,
  home: 0.05,
};

/**
 * Save learned weights to database
 * 
 * @param weights - Learned model weights
 * @param season - Season identifier (e.g., "2024-25")
 * @param sampleCount - Number of samples used for training
 */
export async function saveLearnedWeights(
  weights: ModelWeights,
  season: string,
  sampleCount: number
): Promise<void> {
  console.log(`[WEIGHT MANAGER] Saving learned weights for season ${season} (${sampleCount} samples)`);
  
  try {
    await db
      .insert(modelCoeffs)
      .values({
        modelVersion: MODEL_VERSION,
        season,
        coef: weights as any, // JSONB
        trainedOn: sampleCount,
      })
      .onConflictDoUpdate({
        target: [modelCoeffs.modelVersion, modelCoeffs.season],
        set: {
          coef: weights as any,
          trainedOn: sampleCount,
          updatedAt: new Date(),
        },
      });
    
    console.log(`[WEIGHT MANAGER] ✅ Weights saved successfully`);
  } catch (error) {
    console.error(`[WEIGHT MANAGER] Error saving weights:`, error);
    throw error;
  }
}

/**
 * Get learned weights for current season
 * Falls back to default weights if:
 * - No learned weights exist
 * - Sample count below threshold
 * - Database error
 * 
 * @param season - Season identifier
 * @returns Normalized weights (sum to 1.0)
 */
export async function getActiveWeights(season: string): Promise<Record<string, number>> {
  try {
    // Fetch latest learned weights for this season
    const result = await db
      .select()
      .from(modelCoeffs)
      .where(and(
        eq(modelCoeffs.modelVersion, MODEL_VERSION),
        eq(modelCoeffs.season, season)
      ))
      .orderBy(desc(modelCoeffs.updatedAt))
      .limit(1);
    
    if (result.length === 0) {
      console.log(`[WEIGHT MANAGER] No learned weights for season ${season}, using defaults`);
      return DEFAULT_WEIGHTS;
    }
    
    const record = result[0];
    
    // Check sample threshold
    if (record.trainedOn < MIN_SAMPLES_FOR_LEARNED_WEIGHTS) {
      console.log(`[WEIGHT MANAGER] Insufficient samples (${record.trainedOn} < ${MIN_SAMPLES_FOR_LEARNED_WEIGHTS}), using defaults`);
      return DEFAULT_WEIGHTS;
    }
    
    // Extract coefficients and convert to normalized weights
    const modelWeights = record.coef as unknown as ModelWeights;
    const normalizedWeights = coefficientsToWeights(modelWeights.coefficients);
    
    console.log(`[WEIGHT MANAGER] Using learned weights (${record.trainedOn} samples):`, normalizedWeights);
    
    return normalizedWeights;
  } catch (error) {
    console.error(`[WEIGHT MANAGER] Error fetching weights, using defaults:`, error);
    return DEFAULT_WEIGHTS;
  }
}

/**
 * Apply weight smoothing to prevent overfitting
 * Blends learned weights with defaults using exponential smoothing
 * 
 * @param learnedWeights - Weights from logistic regression
 * @param alpha - Smoothing factor (0 = all default, 1 = all learned)
 * @returns Smoothed weights
 */
export function smoothWeights(
  learnedWeights: Record<string, number>,
  alpha: number = 0.7
): Record<string, number> {
  const smoothed: Record<string, number> = {};
  
  for (const key of Object.keys(DEFAULT_WEIGHTS)) {
    const defaultWeight = DEFAULT_WEIGHTS[key as keyof typeof DEFAULT_WEIGHTS];
    const learnedWeight = learnedWeights[key] || defaultWeight;
    
    // Exponential smoothing: w_smooth = α * w_learned + (1-α) * w_default
    smoothed[key] = alpha * learnedWeight + (1 - alpha) * defaultWeight;
  }
  
  // Renormalize to ensure sum is 1.0
  const sum = Object.values(smoothed).reduce((acc, val) => acc + val, 0);
  for (const key of Object.keys(smoothed)) {
    smoothed[key] /= sum;
  }
  
  return smoothed;
}

/**
 * Get season identifier from date
 * 
 * @param date - Match date
 * @returns Season string (e.g., "2024-25")
 */
export function getSeasonFromDate(date: Date): string {
  const year = date.getFullYear();
  const month = date.getMonth(); // 0-indexed
  
  // NBA/EPL seasons typically run Oct-Jun
  // If before July (month < 6), use previous year as start
  if (month < 6) {
    return `${year - 1}-${year.toString().slice(-2)}`;
  } else {
    return `${year}-${(year + 1).toString().slice(-2)}`;
  }
}
