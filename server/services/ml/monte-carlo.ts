/**
 * Monte Carlo Simulation for Prediction Uncertainty (Phase 5)
 * 
 * Uses bootstrap resampling to estimate confidence intervals for predictions.
 * Provides uncertainty quantification so users understand prediction reliability.
 * 
 * Features:
 * - Bootstrap resampling with replacement
 * - 95% confidence intervals
 * - Prediction volatility metrics
 * - Risk assessment scores
 */

import { db } from "../../db";
import { modelPredictionsRaw } from "@shared/schema";
import { eq, and } from "drizzle-orm";

const BOOTSTRAP_ITERATIONS = 1000;
const CONFIDENCE_LEVEL = 0.95;

export interface UncertaintyEstimate {
  meanPrediction: number;
  confidenceInterval: {
    lower: number; // 2.5th percentile
    upper: number; // 97.5th percentile
  };
  volatility: number; // Standard deviation of bootstrap samples
  riskScore: number; // 0-100, higher = more uncertain
}

/**
 * Bootstrap resample a dataset with replacement
 * 
 * @param data - Original dataset
 * @param size - Sample size (default: same as original)
 * @returns Resampled dataset
 */
function bootstrapSample<T>(data: T[], size?: number): T[] {
  const sampleSize = size || data.length;
  const sample: T[] = [];
  
  for (let i = 0; i < sampleSize; i++) {
    const randomIndex = Math.floor(Math.random() * data.length);
    sample.push(data[randomIndex]);
  }
  
  return sample;
}

/**
 * Calculate percentile from sorted array
 * 
 * @param sortedArray - Pre-sorted array of numbers
 * @param percentile - Percentile to calculate (0-1)
 * @returns Value at the given percentile
 */
function calculatePercentile(sortedArray: number[], percentile: number): number {
  if (sortedArray.length === 0) return 0;
  
  const index = (sortedArray.length - 1) * percentile;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;
  
  return sortedArray[lower] * (1 - weight) + sortedArray[upper] * weight;
}

/**
 * Estimate prediction uncertainty using Monte Carlo bootstrap
 * 
 * @param modelVersion - Model version identifier
 * @param season - Season identifier
 * @param minSamples - Minimum historical samples required (default: 50)
 * @returns Uncertainty estimate with confidence intervals
 */
export async function estimateUncertainty(
  modelVersion: string,
  season: string,
  minSamples: number = 50
): Promise<UncertaintyEstimate | null> {
  // Fetch historical predictions for this model/season
  const historicalData = await db
    .select({
      pRaw: modelPredictionsRaw.pRaw,
      yActual: modelPredictionsRaw.yActual,
    })
    .from(modelPredictionsRaw)
    .where(and(
      eq(modelPredictionsRaw.modelVersion, modelVersion),
      eq(modelPredictionsRaw.season, season)
    ));
  
  if (historicalData.length < minSamples) {
    console.log(`[MONTE CARLO] Insufficient data: ${historicalData.length} samples (need ${minSamples})`);
    return null;
  }
  
  // Perform bootstrap resampling
  const bootstrapAccuracies: number[] = [];
  
  for (let i = 0; i < BOOTSTRAP_ITERATIONS; i++) {
    const sample = bootstrapSample(historicalData);
    
    // Calculate accuracy for this bootstrap sample
    let correct = 0;
    for (const prediction of sample) {
      const predicted = prediction.pRaw >= 0.5 ? 1 : 0;
      const actual = prediction.yActual ? 1 : 0;
      if (predicted === actual) correct++;
    }
    
    const accuracy = correct / sample.length;
    bootstrapAccuracies.push(accuracy);
  }
  
  // Sort for percentile calculations
  bootstrapAccuracies.sort((a, b) => a - b);
  
  // Calculate statistics
  const meanAccuracy = bootstrapAccuracies.reduce((sum, acc) => sum + acc, 0) / bootstrapAccuracies.length;
  
  const alpha = 1 - CONFIDENCE_LEVEL;
  const lowerPercentile = alpha / 2;
  const upperPercentile = 1 - (alpha / 2);
  
  const lowerBound = calculatePercentile(bootstrapAccuracies, lowerPercentile);
  const upperBound = calculatePercentile(bootstrapAccuracies, upperPercentile);
  
  // Calculate volatility (standard deviation)
  const variance = bootstrapAccuracies.reduce((sum, acc) => {
    const diff = acc - meanAccuracy;
    return sum + diff * diff;
  }, 0) / bootstrapAccuracies.length;
  
  const volatility = Math.sqrt(variance);
  
  // Calculate risk score (0-100)
  // Higher volatility and wider CI = higher risk
  const intervalWidth = upperBound - lowerBound;
  const riskScore = Math.min(100, Math.round((volatility * 200 + intervalWidth * 100)));
  
  return {
    meanPrediction: meanAccuracy,
    confidenceInterval: {
      lower: lowerBound,
      upper: upperBound,
    },
    volatility,
    riskScore,
  };
}

/**
 * Estimate prediction-specific uncertainty
 * 
 * Uses historical similar predictions to estimate confidence
 * 
 * @param pRaw - Raw prediction probability
 * @param modelVersion - Model version identifier
 * @param season - Season identifier
 * @returns Uncertainty estimate for this specific prediction
 */
export async function estimatePredictionUncertainty(
  pRaw: number,
  modelVersion: string,
  season: string
): Promise<UncertaintyEstimate | null> {
  // Fetch historical predictions in similar confidence range (±10%)
  const lowerBound = Math.max(0, pRaw - 0.10);
  const upperBound = Math.min(1, pRaw + 0.10);
  
  const similarPredictions = await db
    .select({
      pRaw: modelPredictionsRaw.pRaw,
      yActual: modelPredictionsRaw.yActual,
    })
    .from(modelPredictionsRaw)
    .where(and(
      eq(modelPredictionsRaw.modelVersion, modelVersion),
      eq(modelPredictionsRaw.season, season)
    ));
  
  // Filter to similar range
  const filteredPredictions = similarPredictions.filter(
    p => p.pRaw >= lowerBound && p.pRaw <= upperBound
  );
  
  if (filteredPredictions.length < 20) {
    console.log(`[MONTE CARLO] Insufficient similar predictions: ${filteredPredictions.length}`);
    return null;
  }
  
  // Bootstrap resample from similar predictions
  const bootstrapCalibrations: number[] = [];
  
  for (let i = 0; i < BOOTSTRAP_ITERATIONS; i++) {
    const sample = bootstrapSample(filteredPredictions);
    
    // Calculate empirical win rate for this sample
    const wins = sample.filter(p => p.yActual).length;
    const empiricalWinRate = wins / sample.length;
    
    bootstrapCalibrations.push(empiricalWinRate);
  }
  
  // Sort for percentile calculations
  bootstrapCalibrations.sort((a, b) => a - b);
  
  // Calculate statistics
  const meanCalibrated = bootstrapCalibrations.reduce((sum, cal) => sum + cal, 0) / bootstrapCalibrations.length;
  
  const alpha = 1 - CONFIDENCE_LEVEL;
  const lowerPercentile = alpha / 2;
  const upperPercentile = 1 - (alpha / 2);
  
  const lowerCI = calculatePercentile(bootstrapCalibrations, lowerPercentile);
  const upperCI = calculatePercentile(bootstrapCalibrations, upperPercentile);
  
  // Calculate volatility
  const variance = bootstrapCalibrations.reduce((sum, cal) => {
    const diff = cal - meanCalibrated;
    return sum + diff * diff;
  }, 0) / bootstrapCalibrations.length;
  
  const volatility = Math.sqrt(variance);
  
  // Risk score based on CI width and volatility
  const intervalWidth = upperCI - lowerCI;
  const riskScore = Math.min(100, Math.round((volatility * 200 + intervalWidth * 100)));
  
  return {
    meanPrediction: meanCalibrated,
    confidenceInterval: {
      lower: lowerCI,
      upper: upperCI,
    },
    volatility,
    riskScore,
  };
}

/**
 * Get uncertainty category for display
 * 
 * @param riskScore - Risk score (0-100)
 * @returns Category label
 */
export function getUncertaintyCategory(riskScore: number): string {
  if (riskScore < 20) return "Very Confident";
  if (riskScore < 40) return "Confident";
  if (riskScore < 60) return "Moderate";
  if (riskScore < 80) return "Uncertain";
  return "Very Uncertain";
}
