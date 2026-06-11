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
import type { TeamBettingPatterns } from "@shared/schema";
import type { PropSignalsResult } from "./player-prop-patterns";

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

  // Pattern recognition features (Phase 5)
  atsRateDiff?: number;                // ATS win-rate differential (-1 to +1)
  hotPlayerNetEdgeDiff?: number;       // Net hot/cold player edge differential (-1 to +1)
  scoringPatternConfDiff?: number;     // Scoring pattern confidence differential (-100 to +100)
  overTendencyDiff?: number;           // Over/under tendency differential (-100 to +100)

  // FBref soccer advanced stats features (Phase 6 — soccer leagues only)
  npxGDiff?: number;                   // npxG per 90 differential (home - away) [-2 to +2]
  pressingIntensityDiff?: number;      // PPDA differential: away PPDA - home PPDA (positive = home presses harder) [-10 to +10]
  progressivePlayDiff?: number;        // Combined prog carries+passes per 90 differential [-60 to +60]

  // Transfermarkt transfer context features (Phase 7 — soccer leagues only)
  squadValueDiff?: number;             // Normalised squad value differential (home - away) / max [-1 to +1]
  transferDisruptionScore?: number;    // Disruption differential: away score - home score, capped at 0.3 [-0.3 to +0.3]

  // News-feed structured signals (Phase 8 — all leagues)
  newsSignalsDiff?: number;            // Home minus away news signal score [-10 to +10]

  // Metadata (not used as features, but stored for analysis)
  league: string;
  homeTeamId: string;
  awayTeamId: string;
  hasPlayerStats?: boolean;  // Whether player stats were available
  hasPatternFeatures?: boolean; // Whether pattern features were available
  hasFBrefFeatures?: boolean;   // Whether FBref soccer advanced stats were available
  hasTransferFeatures?: boolean; // Whether Transfermarkt transfer context was available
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
  
  // News-feed signal differential (Phase 8) — home minus away
  const homeNewsScore = homeAnalytics.newsSignals?.signalScore ?? 0;
  const awayNewsScore = awayAnalytics.newsSignals?.signalScore ?? 0;
  const newsSignalsDiff = homeNewsScore - awayNewsScore;

  return {
    eloDiff,
    teamStatsDiff,
    injuryDiff,
    h2hDiff,
    restDiff,
    homeDiff,
    newsSignalsDiff,
    league,
    homeTeamId,
    awayTeamId,
  };
}

/**
 * Convert pattern recognition data into four numerical differentials (home - away)
 * and merge them into the provided features object.
 *
 * The four differentials:
 *   atsRateDiff           — ATS win-rate home minus away  (-1 to +1)
 *   hotPlayerNetEdgeDiff  — net hot/cold player pct-change home minus away (-1 to +1)
 *   scoringPatternConfDiff — scoring-pattern confidence home minus away (-100 to +100)
 *   overTendencyDiff      — (scoring conf as over-tendency) home minus away (-100 to +100)
 *
 * @param homePattern - Stored team_betting_patterns row for the home team (or null)
 * @param awayPattern - Stored team_betting_patterns row for the away team (or null)
 * @param propSignals - Player prop pattern signals (or null)
 * @returns Partial PredictionFeatures with pattern fields set (or empty if no data)
 */
export function extractPatternFeatureDiff(
  homePattern: TeamBettingPatterns | null,
  awayPattern: TeamBettingPatterns | null,
  propSignals: PropSignalsResult | null
): Partial<PredictionFeatures> {
  // We need at least one of: team patterns or prop signals to produce pattern features.
  const hasTeamPatterns = homePattern !== null || awayPattern !== null;
  const hasPropSignals = propSignals !== null && propSignals.activeSignals.length > 0;
  if (!hasTeamPatterns && !hasPropSignals) {
    return {};
  }

  // ── ATS rate differential ───────────────────────────────────────────────────
  // ATS rate = atsWins / (atsWins + atsLosses), neutral 0.5 when unknown
  function atsRate(p: TeamBettingPatterns | null): number {
    if (!p) return 0.5;
    const total = (p.atsWins ?? 0) + (p.atsLosses ?? 0);
    if (total === 0) return 0.5;
    return (p.atsWins ?? 0) / total;
  }
  const atsRateDiff = atsRate(homePattern) - atsRate(awayPattern);

  // ── Hot/cold player net edge differential ───────────────────────────────────
  // Sum pctChange for home signals minus away signals (normalized to [-1,+1]).
  // pctChange is already a ratio (e.g., 0.20 = +20%) — NOT a 0-100 percentage.
  // Always computed when prop signals exist, even when team pattern rows are absent.
  let hotPlayerNetEdgeDiff = 0;
  if (propSignals) {
    let homeEdge = 0;
    let awayEdge = 0;
    for (const signal of propSignals.activeSignals) {
      const edge = signal.pctChange ?? 0; // ratio units — no division needed
      if (signal.direction === 'helps_home') {
        homeEdge += edge;
      } else if (signal.direction === 'helps_away') {
        awayEdge += edge;
      }
    }
    // Cap to [-1, +1] range
    hotPlayerNetEdgeDiff = Math.max(-1, Math.min(1, homeEdge - awayEdge));
  }

  // ── Scoring pattern confidence differential ─────────────────────────────────
  // scorePatternConfidence is stored as a percentage (0-100)
  const homeConf = homePattern?.scorePatternConfidence ?? null;
  const awayConf = awayPattern?.scorePatternConfidence ?? null;
  const scoringPatternConfDiff =
    homeConf !== null || awayConf !== null
      ? (homeConf ?? 50) - (awayConf ?? 50)
      : 0;

  // ── Over/under tendency differential ───────────────────────────────────────
  // avg_scored vs avg_allowed as a high/low scoring tendency.
  function overTendencyScore(p: TeamBettingPatterns | null): number {
    if (!p) return 50; // neutral
    const scored = p.avgScoredHome ?? p.avgScoredAway ?? null;
    const allowed = p.avgAllowedHome ?? p.avgAllowedAway ?? null;
    if (scored === null && allowed === null) return 50;
    const net = (scored ?? 0) - (allowed ?? 0);
    // Scale net margin to 0-100 range (NBA ~+/- 15 pts is very strong, use /15 * 25 + 50)
    return Math.max(0, Math.min(100, (net / 15) * 25 + 50));
  }
  const overTendencyDiff = overTendencyScore(homePattern) - overTendencyScore(awayPattern);

  return {
    atsRateDiff,
    hotPlayerNetEdgeDiff,
    scoringPatternConfDiff,
    overTendencyDiff,
    hasPatternFeatures: true,
  };
}

/**
 * Convert features to normalized vector for logistic regression.
 * Normalization ensures all features contribute on similar scales.
 *
 * Vector layout rules (deterministic — must match feature name arrays exactly):
 *   CORE model   (usePatternFeatures=false, useEnhancedFeatures=false):
 *     6 features: core only
 *   ENHANCED model (useEnhancedFeatures=true, usePatternFeatures=false):
 *     14 features: core + enhanced (only when hasPlayerStats=true; else 6 core)
 *   PATTERN model  (usePatternFeatures=true):
 *     21 features: core + enhanced (zeros if unavailable) + pattern (zeros if unavailable) + fbref soccer (zeros if unavailable)
 *     All blocks are ALWAYS included (as zeros when unavailable) so the PATTERN
 *     vector length is always exactly 21 and coefficients map to fixed positions.
 *
 * @param features - Raw features
 * @param useEnhancedFeatures - Whether enhanced-only model is active (ignored when usePatternFeatures=true)
 * @param usePatternFeatures - Whether pattern model is active (forces 21-dim vector)
 * @returns Normalized feature vector
 */
export function featuresToVector(
  features: PredictionFeatures,
  useEnhancedFeatures: boolean = false,
  usePatternFeatures: boolean = false
): number[] {
  const coreFeatures = [
    features.eloDiff / 100,        // Normalize: 100 Elo points = 1.0
    features.teamStatsDiff / 25,   // Normalize: 25 rating points = 1.0
    features.injuryDiff / 25,      // Normalize: 25 impact points = 1.0
    features.h2hDiff / 5,          // Normalize: 5 h2h points = 1.0
    features.restDiff / 5,         // Normalize: 5 rest points = 1.0
    features.homeDiff / 5,         // Normalize: 5 home points = 1.0
  ];

  // PATTERN model: always emit all 23 features (core 6 + enhanced 8 + pattern 4 + fbref 3 + transfer 2).
  // All blocks use zeros when data is unavailable so the vector dimension is
  // always deterministic and coefficient positions are stable.
  // Must stay in sync with TRANSFER_FEATURE_NAMES (23 names) in this file
  // and TRANSFER_FEATURE_NAMES usage in logistic-regression.ts.
  if (usePatternFeatures) {
    const enhancedBlock = [
      (features.recentFormDiff || 0) / 15,
      (features.offensiveEfficiencyDiff || 0) / 10,
      (features.defensiveEfficiencyDiff || 0) / 10,
      (features.depthScoreDiff || 0) / 0.15,
      (features.shootingEfficiencyDiff || 0) / 0.075,
      (features.reboundingDiff || 0) / 0.10,
      (features.turnoverRateDiff || 0) / 2.5,
      (features.clutchPerformanceDiff || 0) / 5,
    ];
    const patternBlock = [
      (features.atsRateDiff || 0) / 0.5,
      (features.hotPlayerNetEdgeDiff || 0) / 0.5,
      (features.scoringPatternConfDiff || 0) / 50,
      (features.overTendencyDiff || 0) / 50,
    ];
    // FBref soccer block (zeros for non-soccer leagues)
    const fbrefBlock = [
      (features.npxGDiff || 0) / 1.0,              // Normalize: 1.0 npxG diff = 1.0
      (features.pressingIntensityDiff || 0) / 5.0,  // Normalize: 5 PPDA diff = 1.0
      (features.progressivePlayDiff || 0) / 30.0,   // Normalize: 30 prog play diff = 1.0
    ];
    // Transfermarkt transfer context block (zeros for non-soccer leagues)
    const transferBlock = [
      (features.squadValueDiff || 0) / 0.5,           // Normalize: 0.5 squad value diff = 1.0
      (features.transferDisruptionScore || 0) / 0.15, // Normalize: 0.15 disruption diff = 1.0
    ];
    return [...coreFeatures, ...enhancedBlock, ...patternBlock, ...fbrefBlock, ...transferBlock];
  }

  // ENHANCED model: include enhanced block only when player stats are available.
  if (useEnhancedFeatures && features.hasPlayerStats) {
    const enhancedBlock = [
      (features.recentFormDiff || 0) / 15,
      (features.offensiveEfficiencyDiff || 0) / 10,
      (features.defensiveEfficiencyDiff || 0) / 10,
      (features.depthScoreDiff || 0) / 0.15,
      (features.shootingEfficiencyDiff || 0) / 0.075,
      (features.reboundingDiff || 0) / 0.10,
      (features.turnoverRateDiff || 0) / 2.5,
      (features.clutchPerformanceDiff || 0) / 5,
    ];
    return [...coreFeatures, ...enhancedBlock];
  }

  // CORE model: 6 features only.
  return coreFeatures;
}

/**
 * Feature names for coefficient mapping
 * Core features (Phase 3) + Enhanced features (Phase 4) + Pattern features (Phase 5)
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

export const PATTERN_FEATURE_NAMES = [
  ...ENHANCED_FEATURE_NAMES,
  'atsRate',
  'hotPlayerNetEdge',
  'scoringPatternConf',
  'overTendency',
] as const;

// FBref soccer feature names (Phase 6)
export const FBREF_FEATURE_NAMES = [
  ...PATTERN_FEATURE_NAMES,
  'npxGDiff',
  'pressingIntensityDiff',
  'progressivePlayDiff',
] as const;

// Transfermarkt transfer context feature names (Phase 7 — soccer leagues only)
export const TRANSFER_FEATURE_NAMES = [
  ...FBREF_FEATURE_NAMES,
  'squadValueDiff',
  'transferDisruptionScore',
] as const;

export type FeatureName = typeof FEATURE_NAMES[number];
export type EnhancedFeatureName = typeof ENHANCED_FEATURE_NAMES[number];
export type PatternFeatureName = typeof PATTERN_FEATURE_NAMES[number];
export type FBrefFeatureName = typeof FBREF_FEATURE_NAMES[number];
export type TransferFeatureName = typeof TRANSFER_FEATURE_NAMES[number];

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
 * Extract Transfermarkt transfer context features (Phase 7).
 * Returns empty object for non-soccer leagues or when data is unavailable.
 *
 * @param homeTeamId - Home team database ID
 * @param awayTeamId - Away team database ID
 * @param league - League identifier
 * @returns Partial transfer features or empty object
 */
export async function extractTransferFeatures(
  homeTeamId: string,
  awayTeamId: string,
  league: string,
): Promise<Partial<PredictionFeatures>> {
  try {
    const { hasTransferData, getTeamTransferContext } = await import('../transfermarkt');
    if (!hasTransferData(league)) return {};

    const [homeCtx, awayCtx] = await Promise.all([
      getTeamTransferContext(homeTeamId),
      getTeamTransferContext(awayTeamId),
    ]);

    if (!homeCtx && !awayCtx) return {};

    const homeValue = homeCtx?.squadMarketValueEur ?? null;
    const awayValue = awayCtx?.squadMarketValueEur ?? null;
    const homeDisruption = homeCtx?.transferDisruptionScore ?? null;
    const awayDisruption = awayCtx?.transferDisruptionScore ?? null;

    // Normalised squad value differential: (home - away) / max(home, away)
    // Only computed when both sides have data; missing context → omitted (no synthetic bias).
    let squadValueDiff: number | undefined;
    if (homeValue !== null && awayValue !== null) {
      const maxVal = Math.max(homeValue, awayValue);
      squadValueDiff = maxVal > 0 ? (homeValue - awayValue) / maxVal : 0;
    }
    // If only one side has data, leave squadValueDiff undefined so the feature
    // vector defaults to 0 (neutral) — avoids fabricated directional bias.

    // Transfer disruption score differential: away disruption - home disruption
    // Positive = away team more disrupted (home advantage on stability).
    // Each team's disruption score is already capped at 0.3 (departed value / squad value).
    let transferDisruptionScore: number | undefined;
    if (homeDisruption !== null && awayDisruption !== null) {
      transferDisruptionScore = (awayDisruption ?? 0) - (homeDisruption ?? 0);
    } else if (homeDisruption !== null || awayDisruption !== null) {
      transferDisruptionScore = homeDisruption !== null ? 0 - homeDisruption : awayDisruption! - 0;
    }

    const hasData = squadValueDiff !== undefined || transferDisruptionScore !== undefined;
    if (!hasData) return {};

    return {
      squadValueDiff,
      transferDisruptionScore,
      hasTransferFeatures: true,
    };
  } catch (err) {
    console.warn('[FEATURE-EXTRACTION] Transfer features unavailable:', err instanceof Error ? err.message : String(err));
    return {};
  }
}

/**
 * Understat xG fallback for EPL when FBref is blocked (e.g. Cloudflare WAF).
 *
 * Features produced:
 *   npxGDiff           — home avgXG/match - away avgXGA/match (direct xG edge)
 *   pressingIntensityDiff — away PPDA - home PPDA (positive = home presses harder)
 *   progressivePlayDiff — (homeAvgXG - awayAvgXG) × 15 as a proxy:
 *     teams creating more xG per match are typically more progressive in build-up.
 *     Scale: 1.0 xG gap → 15 units; normalised by /30 in featuresToVector, so a
 *     typical 0.3–0.5 xG gap contributes a modest 0.15–0.25 normalised units.
 *     This is intentionally conservative — it approximates the direction of the
 *     progressive play signal without overstating Understat's data precision.
 */
async function extractUnderstatFallbackFeatures(
  homeTeamName: string,
  awayTeamName: string,
): Promise<Partial<PredictionFeatures>> {
  try {
    const { getEPLTeamSeasonXG } = await import('../understat');
    const [homeXG, awayXG] = await Promise.all([
      getEPLTeamSeasonXG(homeTeamName),
      getEPLTeamSeasonXG(awayTeamName),
    ]);

    if (!homeXG && !awayXG) return {};

    const homeNpxG = homeXG?.avgXGPer90 ?? null;
    const awayNpxG = awayXG?.avgXGPer90 ?? null;
    const awayNpxGA = awayXG?.avgXGAPer90 ?? null;

    // Net expected goals edge: home attack vs away defence
    const npxGDiff = (homeNpxG !== null || awayNpxGA !== null)
      ? (homeNpxG ?? 0) - (awayNpxGA ?? 0)
      : null;

    // Pressing: away PPDA - home PPDA (positive = home presses harder)
    const homePPDA = homeXG?.ppda ?? null;
    const awayPPDA = awayXG?.ppda ?? null;
    const pressingIntensityDiff = (homePPDA !== null || awayPPDA !== null)
      ? (awayPPDA ?? 10) - (homePPDA ?? 10)
      : null;

    // Progressive play proxy: xG creation differential scaled to prog-play units.
    // Teams creating more xG per game are proxied as having better progressive play.
    const progressivePlayDiff = (homeNpxG !== null || awayNpxG !== null)
      ? ((homeNpxG ?? 0) - (awayNpxG ?? 0)) * 15
      : null;

    const hasData = npxGDiff !== null || pressingIntensityDiff !== null || progressivePlayDiff !== null;
    if (!hasData) return {};

    console.log(
      `[FEATURE-EXTRACTION] Understat xG fallback: ${homeTeamName} vs ${awayTeamName} — ` +
      `npxGDiff=${npxGDiff?.toFixed(2)}, pressingDiff=${pressingIntensityDiff?.toFixed(1)}, ` +
      `progPlayProxy=${progressivePlayDiff?.toFixed(1)} ` +
      `(home ${homeXG?.matchesPlayed ?? 0} matches, away ${awayXG?.matchesPlayed ?? 0} matches)`
    );

    return {
      npxGDiff: npxGDiff ?? undefined,
      pressingIntensityDiff: pressingIntensityDiff ?? undefined,
      progressivePlayDiff: progressivePlayDiff ?? undefined,
      hasFBrefFeatures: true,
    };
  } catch (err) {
    console.warn(
      '[FEATURE-EXTRACTION] Understat xG fallback failed:',
      err instanceof Error ? err.message : String(err)
    );
    return {};
  }
}

/**
 * Extract FBref soccer advanced stats features (Phase 6).
 * Returns zero-filled block for non-soccer leagues.
 * Falls back to Understat xG data for EPL when FBref is unavailable.
 *
 * @param homeTeamName - Home team name
 * @param awayTeamName - Away team name
 * @param league - League identifier
 * @returns Partial FBref features or empty object
 */
export async function extractFBrefFeatures(
  homeTeamName: string,
  awayTeamName: string,
  league: string,
): Promise<Partial<PredictionFeatures>> {
  try {
    const { hasFBrefData, getFBrefMatchStats } = await import('../fbref');
    if (!hasFBrefData(league)) return {};

    const { home: homeStats, away: awayStats } = await getFBrefMatchStats(
      homeTeamName,
      awayTeamName,
      league,
    );

    // Treat FBref data as missing when either team's stats are absent OR stale (>14 days).
    // Stale data means the block has been active for two weeks+ — Understat is more reliable.
    const FBREF_STALE_MS = 14 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    const homeStale = homeStats != null && (now - homeStats.fetchedAt) > FBREF_STALE_MS;
    const awayStale = awayStats != null && (now - awayStats.fetchedAt) > FBREF_STALE_MS;
    const needsFallback = !homeStats || !awayStats || homeStale || awayStale;

    if (needsFallback) {
      // FBref data is absent or too old for at least one team. Try Understat xG fallback for EPL.
      // Triggers on partial-match too (e.g. promoted team not yet in the FBref name map).
      if (league === 'EPL') {
        if (homeStale || awayStale) {
          console.warn(
            `[FEATURE-EXTRACTION] FBref data stale (>14d) for ${homeStale ? homeTeamName : awayTeamName} — using Understat xG fallback`
          );
        }
        return extractUnderstatFallbackFeatures(homeTeamName, awayTeamName);
      }
      return {};
    }

    // npxG differential (home advantage = home npxG/90 - away npxGA/90)
    const homeNpxG = homeStats?.npxGPer90 ?? null;
    const awayNpxG = awayStats?.npxGPer90 ?? null;
    const homeNpxGA = homeStats?.npxGAPer90 ?? null;
    const awayNpxGA = awayStats?.npxGAPer90 ?? null;

    // Net expected goals edge: how much better is the home team's attack vs the away team's defence
    const npxGDiff = (homeNpxG !== null || awayNpxGA !== null)
      ? (homeNpxG ?? 0) - (awayNpxGA ?? 0)
      : null;

    // Pressing intensity: PPDA differential (away PPDA - home PPDA)
    // Positive = home team presses harder; raw PPDA lower = more intense
    const homePPDA = homeStats?.ppda ?? null;
    const awayPPDA = awayStats?.ppda ?? null;
    const pressingIntensityDiff = (homePPDA !== null || awayPPDA !== null)
      ? (awayPPDA ?? 10) - (homePPDA ?? 10)
      : null;

    // Progressive play differential (home total prog actions/90 - away)
    const homeProgTotal = (homeStats?.progCarriesPer90 ?? 0) + (homeStats?.progPassesPer90 ?? 0);
    const awayProgTotal = (awayStats?.progCarriesPer90 ?? 0) + (awayStats?.progPassesPer90 ?? 0);
    const progressivePlayDiff = (homeStats !== null || awayStats !== null)
      ? homeProgTotal - awayProgTotal
      : null;

    const hasData = npxGDiff !== null || pressingIntensityDiff !== null || progressivePlayDiff !== null;
    if (!hasData) return {};

    return {
      npxGDiff: npxGDiff ?? undefined,
      pressingIntensityDiff: pressingIntensityDiff ?? undefined,
      progressivePlayDiff: progressivePlayDiff ?? undefined,
      hasFBrefFeatures: true,
    };
  } catch (err) {
    console.warn('[FEATURE-EXTRACTION] FBref features unavailable:', err);
    return {};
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
 * @param homePattern - Stored team betting patterns for home team (optional)
 * @param awayPattern - Stored team betting patterns for away team (optional)
 * @param propSignals - Player prop pattern signals (optional)
 * @param homeTeamName - Home team name (needed for FBref lookup)
 * @param awayTeamName - Away team name (needed for FBref lookup)
 * @returns Complete prediction features with player stats and pattern features if available
 */
export async function extractEnhancedFeatures(
  homeAnalytics: TeamAnalytics,
  awayAnalytics: TeamAnalytics,
  league: string,
  homeTeamId: string,
  awayTeamId: string,
  homePattern?: TeamBettingPatterns | null,
  awayPattern?: TeamBettingPatterns | null,
  propSignals?: PropSignalsResult | null,
  homeTeamName?: string,
  awayTeamName?: string,
): Promise<PredictionFeatures> {
  // Get core features
  const coreFeatures = extractFeatures(homeAnalytics, awayAnalytics, league, homeTeamId, awayTeamId);
  
  // Try to get player-stats-based features
  const playerStatsFeatures = await extractPlayerStatsFeatures(homeTeamId, awayTeamId);

  // Extract pattern feature differentials
  const patternFeatures = extractPatternFeatureDiff(
    homePattern ?? null,
    awayPattern ?? null,
    propSignals ?? null
  );

  // Extract FBref soccer advanced stats (soccer leagues only)
  const fbrefFeatures = (homeTeamName && awayTeamName)
    ? await extractFBrefFeatures(homeTeamName, awayTeamName, league)
    : {};

  // Extract Transfermarkt transfer context features (soccer leagues only)
  const transferFeatures = await extractTransferFeatures(homeTeamId, awayTeamId, league);

  // Merge features
  return {
    ...coreFeatures,
    ...(playerStatsFeatures || { hasPlayerStats: false }),
    ...patternFeatures,
    ...fbrefFeatures,
    ...transferFeatures,
  };
}
