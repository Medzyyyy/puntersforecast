/**
 * Feature Extraction System (Phase 3)
 * 
 * Captures prediction features for model training and analysis.
 * Features are normalized differentials (home - away) to create a symmetric model.
 * 
 * Design:
 * - All features are differentials (positive = home advantage, negative = away advantage)
 * - This creates a binary classification problem: home win (1) vs away win (0)
 * - Draws are excluded from training data (EPL only)
 * - Features are normalized to similar scales for gradient descent stability
 */

import type { TeamAnalytics } from "../../analytics-engine";

export interface PredictionFeatures {
  // Core features (all as differentials: home - away)
  eloDiff: number;           // Elo rating differential (-500 to +500 typical range)
  teamStatsDiff: number;     // Combined off/def rating differential (-50 to +50)
  injuryDiff: number;        // Injury impact differential (-50 to +50)
  h2hDiff: number;           // Head-to-head record differential (-10 to +10)
  restDiff: number;          // Rest advantage differential (-10 to +10)
  homeDiff: number;          // Home advantage (always positive for home team, 0-5)
  
  // Enhanced features from player statistics (Phase 4)
  recentFormDiff?: number;             // Recent form trend (-30 to +30)
  offensiveEfficiencyDiff?: number;    // Offensive rating differential (-20 to +20)
  defensiveEfficiencyDiff?: number;    // Defensive rating differential (-20 to +20)
  depthScoreDiff?: number;             // Bench production differential (-0.3 to +0.3)
  shootingEfficiencyDiff?: number;     // True shooting % differential (-0.15 to +0.15)
  reboundingDiff?: number;             // Rebounding rate differential (-0.2 to +0.2)
  turnoverRateDiff?: number;           // Turnover rate differential (-5 to +5)
  clutchPerformanceDiff?: number;      // Clutch plus/minus differential (-10 to +10)
  
  // Metadata (not used as features, but stored for analysis)
  league: string;
  homeTeamId: string;
  awayTeamId: string;
  hasPlayerStats?: boolean;  // Whether player stats were available
}

/**
 * Extract features from analytics result for model training
 * 
 * @param homeAnalytics - Home team analytics
 * @param awayAnalytics - Away team analytics
 * @param league - League identifier
 * @param homeTeamId - Home team ID
 * @param awayTeamId - Away team ID
 * @returns Normalized feature vector
 */
export function extractFeatures(
  homeAnalytics: TeamAnalytics,
  awayAnalytics: TeamAnalytics,
  league: string,
  homeTeamId: string,
  awayTeamId: string
): PredictionFeatures {
  // Elo differential (already calculated in analytics)
  const eloDiff = (homeAnalytics.eloRating || 1500) - (awayAnalytics.eloRating || 1500);
  
  // Team stats differential (combine offensive and defensive ratings)
  const homeStats = (homeAnalytics.offensiveRating + homeAnalytics.defensiveRating) / 2;
  const awayStats = (awayAnalytics.offensiveRating + awayAnalytics.defensiveRating) / 2;
  const teamStatsDiff = homeStats - awayStats;
  
  // Injury impact differential
  const injuryDiff = homeAnalytics.injuryImpact - awayAnalytics.injuryImpact;
  
  // H2H differential
  const h2hDiff = homeAnalytics.h2hRecord - awayAnalytics.h2hRecord;
  
  // Rest advantage differential
  const restDiff = homeAnalytics.restAdvantage - awayAnalytics.restAdvantage;
  
  // Home advantage (home team only, away team always 0)
  const homeDiff = homeAnalytics.homeAdvantage;
  
  return {
    eloDiff,
    teamStatsDiff,
    injuryDiff,
    h2hDiff,
    restDiff,
    homeDiff,
    league,
    homeTeamId,
    awayTeamId,
  };
}

/**
 * Convert features to normalized vector for logistic regression
 * Normalization ensures all features contribute on similar scales
 * 
 * @param features - Raw features
 * @param useEnhancedFeatures - Whether to include player-stats-based features
 * @returns Normalized feature vector
 */
export function featuresToVector(features: PredictionFeatures, useEnhancedFeatures: boolean = false): number[] {
  const coreFeatures = [
    features.eloDiff / 100,        // Normalize: 100 Elo points = 1.0
    features.teamStatsDiff / 25,   // Normalize: 25 rating points = 1.0
    features.injuryDiff / 25,      // Normalize: 25 impact points = 1.0
    features.h2hDiff / 5,          // Normalize: 5 h2h points = 1.0
    features.restDiff / 5,         // Normalize: 5 rest points = 1.0
    features.homeDiff / 5,         // Normalize: 5 home points = 1.0
  ];
  
  // If enhanced features not requested or not available, return core features only
  if (!useEnhancedFeatures || !features.hasPlayerStats) {
    return coreFeatures;
  }
  
  // Add enhanced features with appropriate normalization
  const enhancedFeatures = [
    (features.recentFormDiff || 0) / 15,            // Normalize: 15 points = 1.0
    (features.offensiveEfficiencyDiff || 0) / 10,   // Normalize: 10 points = 1.0
    (features.defensiveEfficiencyDiff || 0) / 10,   // Normalize: 10 points = 1.0
    (features.depthScoreDiff || 0) / 0.15,          // Normalize: 0.15 = 1.0
    (features.shootingEfficiencyDiff || 0) / 0.075, // Normalize: 0.075 = 1.0
    (features.reboundingDiff || 0) / 0.10,          // Normalize: 0.10 = 1.0
    (features.turnoverRateDiff || 0) / 2.5,         // Normalize: 2.5 points = 1.0
    (features.clutchPerformanceDiff || 0) / 5,      // Normalize: 5 points = 1.0
  ];
  
  return [...coreFeatures, ...enhancedFeatures];
}

/**
 * Feature names for coefficient mapping
 * Core features (Phase 3) + Enhanced features (Phase 4)
 */
export const FEATURE_NAMES = [
  'elo',
  'teamStats',
  'injuries',
  'h2h',
  'rest',
  'home',
] as const;

export const ENHANCED_FEATURE_NAMES = [
  ...FEATURE_NAMES,
  'recentForm',
  'offensiveEfficiency',
  'defensiveEfficiency',
  'depthScore',
  'shootingEfficiency',
  'rebounding',
  'turnoverRate',
  'clutchPerformance',
] as const;

export type FeatureName = typeof FEATURE_NAMES[number];
export type EnhancedFeatureName = typeof ENHANCED_FEATURE_NAMES[number];

/**
 * Extract player-stats-based features for enhanced predictions
 * 
 * @param homeTeamId - Home team ID
 * @param awayTeamId - Away team ID
 * @param gameWindow - Number of games to analyze (default: 10)
 * @returns Enhanced features or null if player stats unavailable
 */
export async function extractPlayerStatsFeatures(
  homeTeamId: string,
  awayTeamId: string,
  gameWindow: number = 10
): Promise<Partial<PredictionFeatures> | null> {
  try {
    // Import the player stats aggregator (dynamic to avoid circular deps)
    const { calculateTeamMetrics, getClutchPerformance } = await import('./player-stats-aggregator');
    
    // Calculate metrics for both teams
    const [homeMetrics, awayMetrics, homeClutch, awayClutch] = await Promise.all([
      calculateTeamMetrics(homeTeamId, gameWindow),
      calculateTeamMetrics(awayTeamId, gameWindow),
      getClutchPerformance(homeTeamId, 15),
      getClutchPerformance(awayTeamId, 15),
    ]);
    
    // If either team doesn't have player stats, return null
    if (!homeMetrics || !awayMetrics) {
      return null;
    }
    
    // Calculate differentials (home - away)
    return {
      recentFormDiff: homeMetrics.recentFormScore - awayMetrics.recentFormScore,
      offensiveEfficiencyDiff: homeMetrics.offensiveRating - awayMetrics.offensiveRating,
      defensiveEfficiencyDiff: awayMetrics.defensiveRating - homeMetrics.defensiveRating, // Inverted (lower is better)
      depthScoreDiff: homeMetrics.depthScore - awayMetrics.depthScore,
      shootingEfficiencyDiff: homeMetrics.trueShootingPct - awayMetrics.trueShootingPct,
      reboundingDiff: homeMetrics.totalReboundPct - awayMetrics.totalReboundPct,
      turnoverRateDiff: awayMetrics.turnoverRate - homeMetrics.turnoverRate, // Inverted (lower is better)
      clutchPerformanceDiff: homeClutch - awayClutch,
      hasPlayerStats: true,
    };
  } catch (error) {
    console.error('[FEATURE-EXTRACTION] Error extracting player stats features:', error);
    return null;
  }
}

/**
 * Extract complete features including both core and player-stats-based features
 * 
 * @param homeAnalytics - Home team analytics
 * @param awayAnalytics - Away team analytics
 * @param league - League identifier
 * @param homeTeamId - Home team ID
 * @param awayTeamId - Away team ID
 * @returns Complete prediction features with player stats if available
 */
export async function extractEnhancedFeatures(
  homeAnalytics: TeamAnalytics,
  awayAnalytics: TeamAnalytics,
  league: string,
  homeTeamId: string,
  awayTeamId: string
): Promise<PredictionFeatures> {
  // Get core features
  const coreFeatures = extractFeatures(homeAnalytics, awayAnalytics, league, homeTeamId, awayTeamId);
  
  // Try to get player-stats-based features
  const playerStatsFeatures = await extractPlayerStatsFeatures(homeTeamId, awayTeamId);
  
  // Merge features
  if (playerStatsFeatures) {
    return {
      ...coreFeatures,
      ...playerStatsFeatures,
    };
  }
  
  // Fall back to core features only
  return {
    ...coreFeatures,
    hasPlayerStats: false,
  };
}
