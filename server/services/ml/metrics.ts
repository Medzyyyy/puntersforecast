/**
 * Model Performance Metrics
 * 
 * Tracks prediction accuracy using proper scoring rules:
 * - Brier Score: Measures calibration (lower = better, 0-1 range)
 * - Log Loss: Penalizes confident wrong predictions (lower = better)
 */

import { db } from "../../db";
import { modelPredictionsRaw, modelMetricsDaily } from "@shared/schema";
import { and, eq, sql } from "drizzle-orm";

/**
 * Log a raw prediction for later evaluation
 * 
 * @param matchId - Match identifier
 * @param modelVersion - Model version
 * @param season - Season (e.g., "2024-25")
 * @param pRaw - Raw home win probability (0-1)
 * @param yActual - Actual outcome (true = home won)
 */
export async function logRawPrediction(
  matchId: string,
  modelVersion: string,
  season: string,
  pRaw: number,
  yActual: boolean
): Promise<void> {
  await db.insert(modelPredictionsRaw).values({
    matchId,
    modelVersion,
    season,
    pRaw,
    yActual,
  });
  
  console.log(`[METRICS] Logged prediction for match ${matchId}: p=${pRaw.toFixed(3)}, y=${yActual}`);
}

/**
 * Calculate Brier Score
 * Formula: (1/N) * Σ(p - y)²
 * Perfect score = 0, worst score = 1
 * 
 * @param predictions - Array of {probability, outcome} pairs
 * @returns Brier score
 */
export function calculateBrierScore(predictions: Array<{ p: number; y: number }>): number {
  if (predictions.length === 0) return 0;
  
  let sum = 0;
  for (const pred of predictions) {
    const error = pred.p - pred.y;
    sum += error * error;
  }
  
  return sum / predictions.length;
}

/**
 * Calculate Log Loss (Cross-Entropy)
 * Formula: -(1/N) * Σ[y*log(p) + (1-y)*log(1-p)]
 * Perfect score = 0, unbounded above
 * 
 * @param predictions - Array of {probability, outcome} pairs
 * @returns Log loss
 */
export function calculateLogLoss(predictions: Array<{ p: number; y: number }>): number {
  if (predictions.length === 0) return 0;
  
  const epsilon = 1e-12; // Prevent log(0)
  let sum = 0;
  
  for (const pred of predictions) {
    const p = Math.min(1 - epsilon, Math.max(epsilon, pred.p));
    const y = pred.y;
    sum += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
  }
  
  return sum / predictions.length;
}

/**
 * Compute and save daily metrics for a specific date
 * 
 * @param modelVersion - Model version
 * @param season - Season
 * @param dateISO - Date in YYYY-MM-DD format
 */
export async function computeDailyMetrics(
  modelVersion: string,
  season: string,
  dateISO: string
): Promise<void> {
  // Fetch predictions for this date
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
        sql`DATE(${modelPredictionsRaw.createdAt}) = ${dateISO}`
      )
    );
  
  if (rows.length === 0) {
    console.log(`[METRICS] No predictions for ${dateISO}`);
    return;
  }
  
  // Convert to format for metrics calculation
  const predictions = rows.map(r => ({
    p: r.pRaw,
    y: r.yActual ? 1 : 0,
  }));
  
  // Calculate metrics
  const brier = calculateBrierScore(predictions);
  const logloss = calculateLogLoss(predictions);
  
  // Upsert to database
  await db
    .insert(modelMetricsDaily)
    .values({
      modelVersion,
      season,
      metricDate: dateISO,
      brier,
      logloss,
      n: rows.length,
    })
    .onConflictDoUpdate({
      target: [modelMetricsDaily.modelVersion, modelMetricsDaily.season, modelMetricsDaily.metricDate],
      set: {
        brier,
        logloss,
        n: rows.length,
      },
    });
  
  console.log(`[METRICS] ${dateISO}: Brier=${brier.toFixed(4)}, LogLoss=${logloss.toFixed(4)} (n=${rows.length})`);
}

/**
 * Get recent metrics for dashboard display
 * 
 * @param modelVersion - Model version
 * @param season - Season
 * @param days - Number of days to fetch (default: 30)
 * @returns Array of daily metrics
 */
export async function getRecentMetrics(
  modelVersion: string,
  season: string,
  days: number = 30
): Promise<Array<{
  date: string;
  brier: number;
  logloss: number;
  n: number;
}>> {
  const results = await db
    .select({
      date: modelMetricsDaily.metricDate,
      brier: modelMetricsDaily.brier,
      logloss: modelMetricsDaily.logloss,
      n: modelMetricsDaily.n,
    })
    .from(modelMetricsDaily)
    .where(
      and(
        eq(modelMetricsDaily.modelVersion, modelVersion),
        eq(modelMetricsDaily.season, season)
      )
    )
    .orderBy(sql`${modelMetricsDaily.metricDate} DESC`)
    .limit(days);
  
  return results;
}

/**
 * Calculate aggregated metrics over a period
 * 
 * @param modelVersion - Model version
 * @param season - Season
 * @param startDate - Start date (YYYY-MM-DD)
 * @param endDate - End date (YYYY-MM-DD)
 * @returns Aggregated Brier and Log Loss
 */
export async function getAggregatedMetrics(
  modelVersion: string,
  season: string,
  startDate?: string,
  endDate?: string
): Promise<{
  brier: number;
  logloss: number;
  n: number;
}> {
  let query = db
    .select({
      pRaw: modelPredictionsRaw.pRaw,
      yActual: modelPredictionsRaw.yActual,
    })
    .from(modelPredictionsRaw)
    .where(
      and(
        eq(modelPredictionsRaw.modelVersion, modelVersion),
        eq(modelPredictionsRaw.season, season),
        startDate ? sql`DATE(${modelPredictionsRaw.createdAt}) >= ${startDate}` : undefined,
        endDate ? sql`DATE(${modelPredictionsRaw.createdAt}) <= ${endDate}` : undefined
      )
    );
  
  const rows = await query;
  
  if (rows.length === 0) {
    return { brier: 0, logloss: 0, n: 0 };
  }
  
  const predictions = rows.map(r => ({
    p: r.pRaw,
    y: r.yActual ? 1 : 0,
  }));
  
  return {
    brier: calculateBrierScore(predictions),
    logloss: calculateLogLoss(predictions),
    n: rows.length,
  };
}
