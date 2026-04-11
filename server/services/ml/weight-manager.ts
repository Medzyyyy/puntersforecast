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

// Default weights for pattern features (Phase 5)
// These are conservative starting points; the model will learn from data.
// They are intentionally small relative to core features (total ~0.10 combined)
// so the existing core signals still dominate until enough training data accumulates.
export const PATTERN_DEFAULT_WEIGHTS = {
  ...DEFAULT_WEIGHTS,
  recentForm: 0.00,
  offensiveEfficiency: 0.00,
  defensiveEfficiency: 0.00,
  depthScore: 0.00,
  shootingEfficiency: 0.00,
  rebounding: 0.00,
  turnoverRate: 0.00,
  clutchPerformance: 0.00,
  atsRate: 0.025,
  hotPlayerNetEdge: 0.025,
  scoringPatternConf: 0.025,
  overTendency: 0.025,
  // FBref soccer advanced stats features (Phase 6)
  // Conservative initial weights; only active for soccer leagues.
  // npxGDiff has highest weight as it is the most predictive soccer metric.
  npxGDiff: 0.035,
  pressingIntensityDiff: 0.025,
  progressivePlayDiff: 0.020,
  // Transfermarkt transfer context features (Phase 7)
  // Conservative starting weights; squad depth signals medium-term quality.
  squadValueDiff: 0.030,
  transferDisruptionScore: 0.030,
};

/**
 * Per-league ML thresholds and learning behaviour.
 *
 * minTrainSamples  — minimum graded games before retraining replaces defaults.
 *                    Set to ~8% of a full season's game count so every league
 *                    starts learning well before the season ends.
 *
 * minCalibrationSamples — minimum samples before the isotonic calibration curve
 *                         is replaced. ~15% of season games.
 *
 * smoothingAlpha   — how much of the newly learned weights to trust vs the
 *                    stable defaults (0 = all defaults, 1 = all learned).
 *                    Smaller leagues get a lower alpha so early corrections
 *                    are more conservative while the dataset is thin.
 *
 * seasonGames      — approximate total games in a full regular season.
 *                    Used only for documentation / future auto-scaling.
 */
export interface LeagueMLConfig {
  minTrainSamples: number;
  minCalibrationSamples: number;
  smoothingAlpha: number;
  seasonGames: number;
}

// minTrainSamples: minimum graded matches before learned weights replace defaults.
// minCalibrationSamples: minimum graded matches for Platt scaling calibration.
//
// Per-league values reflect season length, match frequency, and result variance:
//   NBA/MLB: 100 — high-volume (1230/2430 games/season), need full schedule sample
//   EPL:      80 — large 380-game season, lower match-to-match variance vs hoops/gridiron
//   NFL/AFL:  60 — short seasons (272/198), high per-game variance → need more before trusting
//   NHL:      60 — 1312 games/season but high stochastic variance (goalie hot-streaks etc.)
//   LA_LIGA:  60 — mirrors EPL schedule but regional variance slightly higher
//   BUNDESLIGA:50 — 306-game season, moderate data accumulation rate
//   MLS:      50 — 390 games but expansion-era data noisier
//   UCL:      40 — 125 games/season only; small N is the binding constraint
//   NRL:      30 — 208-game season; league is older/stable, faster convergence expected
export const LEAGUE_ML_CONFIG: Record<string, LeagueMLConfig> = {
  NBA:        { minTrainSamples: 100, minCalibrationSamples: 200, smoothingAlpha: 0.70, seasonGames: 1230 },
  EPL:        { minTrainSamples:  80, minCalibrationSamples: 160, smoothingAlpha: 0.65, seasonGames:  380 },
  MLB:        { minTrainSamples: 100, minCalibrationSamples: 200, smoothingAlpha: 0.70, seasonGames: 2430 },
  NFL:        { minTrainSamples:  60, minCalibrationSamples: 120, smoothingAlpha: 0.55, seasonGames:  272 },
  AFL:        { minTrainSamples:  60, minCalibrationSamples: 120, smoothingAlpha: 0.55, seasonGames:  198 },
  NHL:        { minTrainSamples:  60, minCalibrationSamples: 120, smoothingAlpha: 0.60, seasonGames: 1312 },
  LA_LIGA:    { minTrainSamples:  60, minCalibrationSamples: 120, smoothingAlpha: 0.60, seasonGames:  380 },
  BUNDESLIGA: { minTrainSamples:  50, minCalibrationSamples: 100, smoothingAlpha: 0.60, seasonGames:  306 },
  UCL:        { minTrainSamples:  40, minCalibrationSamples:  80, smoothingAlpha: 0.55, seasonGames:  125 },
  MLS:        { minTrainSamples:  50, minCalibrationSamples: 100, smoothingAlpha: 0.60, seasonGames:  390 },
  NRL:        { minTrainSamples:  30, minCalibrationSamples:  60, smoothingAlpha: 0.55, seasonGames:  208 },
};

/** Returns the config for the given league, falling back to NBA defaults. */
export function getLeagueMLConfig(league: string): LeagueMLConfig {
  return LEAGUE_ML_CONFIG[league] ?? LEAGUE_ML_CONFIG['NBA'];
}

/**
 * Save learned weights to database (per-sport, per-season)
 * 
 * @param weights - Learned model weights
 * @param season - Season identifier (e.g., "2024-25")
 * @param sampleCount - Number of samples used for training
 * @param league - League identifier (e.g., "NBA", "EPL"). Defaults to "NBA".
 */
export async function saveLearnedWeights(
  weights: ModelWeights,
  season: string,
  sampleCount: number,
  league: string = 'NBA'
): Promise<void> {
  console.log(`[WEIGHT MANAGER] Saving learned weights for ${league} season ${season} (${sampleCount} samples)`);
  
  try {
    await db
      .insert(modelCoeffs)
      .values({
        modelVersion: MODEL_VERSION,
        season,
        league,
        coef: weights as any, // JSONB
        trainedOn: sampleCount,
      })
      .onConflictDoUpdate({
        target: [modelCoeffs.modelVersion, modelCoeffs.season, modelCoeffs.league],
        set: {
          coef: weights as any,
          trainedOn: sampleCount,
          updatedAt: new Date(),
        },
      });
    
    console.log(`[WEIGHT MANAGER] ✅ Weights saved successfully for ${league}`);
  } catch (error) {
    console.error(`[WEIGHT MANAGER] Error saving weights:`, error);
    throw error;
  }
}

/**
 * Get learned weights for current season and league.
 * Falls back to default weights if:
 * - No learned weights exist for this league
 * - Sample count is below the league-specific minimum threshold
 * - Database error
 *
 * @param season - Season identifier (e.g. "2024-25")
 * @param league - League identifier (e.g. "NBA", "EPL"). Used to select per-sport weights.
 * @returns Normalized weights (sum to 1.0)
 */
export async function getActiveWeights(season: string, league = 'NBA'): Promise<Record<string, number>> {
  const minSamples = getLeagueMLConfig(league).minTrainSamples;
  try {
    // Fetch latest learned weights for this season AND league
    const result = await db
      .select()
      .from(modelCoeffs)
      .where(and(
        eq(modelCoeffs.modelVersion, MODEL_VERSION),
        eq(modelCoeffs.season, season),
        eq(modelCoeffs.league, league)
      ))
      .orderBy(desc(modelCoeffs.updatedAt))
      .limit(1);
    
    if (result.length === 0) {
      console.log(`[WEIGHT MANAGER] No learned weights for season ${season}, using defaults`);
      return DEFAULT_WEIGHTS;
    }
    
    const record = result[0];
    
    // Check league-specific sample threshold
    if (record.trainedOn < minSamples) {
      console.log(`[WEIGHT MANAGER] Insufficient samples for ${league} (${record.trainedOn} < ${minSamples}), using defaults`);
      return DEFAULT_WEIGHTS;
    }
    
    // Extract coefficients and convert to normalized weights
    const modelWeights = record.coef as unknown as ModelWeights;
    const normalizedWeights = coefficientsToWeights(modelWeights.coefficients);
    
    console.log(`[WEIGHT MANAGER] Using learned weights for ${league} (${record.trainedOn} samples):`, normalizedWeights);
    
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

  // Use pattern defaults if learned weights include pattern features, otherwise use core defaults
  const hasPatternFeatures = Object.keys(learnedWeights).some(k =>
    ['atsRate', 'hotPlayerNetEdge', 'scoringPatternConf', 'overTendency'].includes(k)
  );
  const defaultWeightMap = hasPatternFeatures ? PATTERN_DEFAULT_WEIGHTS : DEFAULT_WEIGHTS;
  
  for (const key of Object.keys(defaultWeightMap)) {
    const defaultWeight = defaultWeightMap[key as keyof typeof defaultWeightMap] ?? 0;
    const learnedWeight = learnedWeights[key] ?? defaultWeight;
    
    // Exponential smoothing: w_smooth = α * w_learned + (1-α) * w_default
    smoothed[key] = alpha * learnedWeight + (1 - alpha) * defaultWeight;
  }
  
  // Renormalize to ensure sum is 1.0
  const sum = Object.values(smoothed).reduce((acc, val) => acc + val, 0);
  if (sum > 0) {
    for (const key of Object.keys(smoothed)) {
      smoothed[key] /= sum;
    }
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
