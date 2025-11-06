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
  
  // Metadata (not used as features, but stored for analysis)
  league: string;
  homeTeamId: string;
  awayTeamId: string;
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
 * @returns Normalized feature vector [elo, stats, injury, h2h, rest, home]
 */
export function featuresToVector(features: PredictionFeatures): number[] {
  return [
    features.eloDiff / 100,        // Normalize: 100 Elo points = 1.0
    features.teamStatsDiff / 25,   // Normalize: 25 rating points = 1.0
    features.injuryDiff / 25,      // Normalize: 25 impact points = 1.0
    features.h2hDiff / 5,          // Normalize: 5 h2h points = 1.0
    features.restDiff / 5,         // Normalize: 5 rest points = 1.0
    features.homeDiff / 5,         // Normalize: 5 home points = 1.0
  ];
}

/**
 * Feature names for coefficient mapping
 */
export const FEATURE_NAMES = [
  'elo',
  'teamStats',
  'injuries',
  'h2h',
  'rest',
  'home',
] as const;

export type FeatureName = typeof FEATURE_NAMES[number];
