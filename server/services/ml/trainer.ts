/**
 * Model Trainer (Phase 3)
 * 
 * Orchestrates the training pipeline:
 * 1. Fetch historical match data with outcomes
 * 2. Extract features from analytics snapshots
 * 3. Train logistic regression model
 * 4. Save learned weights to database
 * 
 * Requirements:
 * - Minimum 100 completed matches with predictions
 * - Only trains on decisive outcomes (excludes draws for binary classification)
 * - Separate models per league (NBA, EPL, NFL, MLB have different dynamics)
 */

import { db } from "../../db";
import { matches, predictions, teamBettingPatterns, teams } from "@shared/schema";
import { eq, and, isNotNull } from "drizzle-orm";
import { extractEnhancedFeatures } from "./feature-extraction";
import { trainLogisticRegression, type TrainingExample } from "./logistic-regression";
import { saveLearnedWeights, getSeasonFromDate, smoothWeights, getLeagueMLConfig } from "./weight-manager";
import { calculateWinProbability } from "../../analytics-engine";
import { getPlayerPropSignals, SUPPORTED_PROP_LEAGUES } from "./player-prop-patterns";
import type { TeamBettingPatterns } from "@shared/schema";
import type { PropSignalsResult } from "./player-prop-patterns";

/**
 * Fetch the most recent team_betting_patterns row for a team (or null if none).
 */
async function fetchTeamPattern(teamId: string): Promise<TeamBettingPatterns | null> {
  try {
    const rows = await db
      .select()
      .from(teamBettingPatterns)
      .where(eq(teamBettingPatterns.teamId, teamId))
      .limit(1);
    return rows.length > 0 ? rows[0] : null;
  } catch {
    return null;
  }
}

/**
 * Reconstruct features from historical match.
 * Re-runs the analytics engine with minimal reconstructed params to get consistent
 * feature values. Also queries team_betting_patterns to include pattern features.
 *
 * @param match - Historical match record
 * @returns Training example with features and outcome, or null to skip
 */
async function reconstructFeatures(match: any): Promise<TrainingExample | null> {
  try {
    // Determine actual outcome (1 = home win, 0 = away win, null = draw/excluded)
    let outcome: number | null = null;
    if (match.scoreHome !== null && match.scoreAway !== null) {
      if (match.scoreHome > match.scoreAway) {
        outcome = 1;
      } else if (match.scoreHome < match.scoreAway) {
        outcome = 0;
      } else {
        outcome = null; // Draw - exclude from training
      }
    }
    if (outcome === null) return null;

    // Fetch both teams from DB
    const [homeTeamRows, awayTeamRows] = await Promise.all([
      db.select().from(teams).where(eq(teams.id, match.homeTeamId)).limit(1),
      db.select().from(teams).where(eq(teams.id, match.awayTeamId)).limit(1),
    ]);
    if (homeTeamRows.length === 0 || awayTeamRows.length === 0) {
      return null;
    }
    const homeTeam = homeTeamRows[0];
    const awayTeam = awayTeamRows[0];

    // Re-run analytics engine with minimal reconstructed params to get feature values.
    // We pass empty arrays/nulls for expensive external data — the analytics engine
    // falls back gracefully and still produces consistent core features (Elo, injury, H2H, rest).
    const analyticsResult = await calculateWinProbability({
      match,
      homeTeam,
      awayTeam,
      homeTeamInfo: null,
      awayTeamInfo: null,
      homeRecentResults: [],
      awayRecentResults: [],
      injuries: [],
      homeRoster: '',
      awayRoster: '',
      historicalMatchups: [],
      homeESPNInfo: null,
      awayESPNInfo: null,
      oddsData: null,
    });

    if (!analyticsResult) {
      console.log(`[TRAINER] Could not reconstruct analytics for match ${match.id}`);
      return null;
    }

    // Fetch current team pattern snapshots and prop signals for pattern features.
    // Best-effort: failures are non-fatal and fall back to null (neutral values used).
    const [homePattern, awayPattern] = await Promise.all([
      fetchTeamPattern(match.homeTeamId),
      fetchTeamPattern(match.awayTeamId),
    ]);

    // Attempt to fetch prop signals for supported leagues (non-fatal on failure)
    let propSignals: PropSignalsResult | null = null;
    if (SUPPORTED_PROP_LEAGUES.has(match.league)) {
      try {
        propSignals = await getPlayerPropSignals(
          match.homeTeamId,
          match.awayTeamId,
          homeTeam.name,
          awayTeam.name,
          new Date(match.startTime)
        );
      } catch {
        // Non-fatal: continue without prop signals
      }
    }

    // Extract enhanced features (includes player stats + pattern features if available)
    const features = await extractEnhancedFeatures(
      analyticsResult.homeAnalytics,
      analyticsResult.awayAnalytics,
      match.league,
      match.homeTeamId,
      match.awayTeamId,
      homePattern,
      awayPattern,
      propSignals
    );

    return { features, outcome };
  } catch (error) {
    console.error(`[TRAINER] Error reconstructing features for match ${match.id}:`, error);
    return null;
  }
}

/**
 * Train model for a specific league and season
 * 
 * @param league - League identifier (NBA or EPL)
 * @param season - Season identifier (e.g., "2024-25")
 * @returns Training success status
 */
export async function trainModelForSeason(league: string, season: string): Promise<boolean> {
  const leagueConfig = getLeagueMLConfig(league);
  const minSamples = leagueConfig.minTrainSamples;
  const smoothingAlpha = leagueConfig.smoothingAlpha;

  console.log(`[TRAINER] ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  console.log(`[TRAINER] Starting training for ${league} ${season}`);
  console.log(`[TRAINER] Config: minSamples=${minSamples}, smoothingAlpha=${smoothingAlpha} (season≈${leagueConfig.seasonGames} games)`);
  console.log(`[TRAINER] ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  
  try {
    // Fetch completed matches with predictions and final scores
    const completedMatches = await db
      .select({
        match: matches,
        prediction: predictions,
      })
      .from(matches)
      .innerJoin(predictions, eq(matches.id, predictions.matchId))
      .where(and(
        eq(matches.league, league),
        eq(matches.status, "FINAL"),
        isNotNull(matches.scoreHome),
        isNotNull(matches.scoreAway)
      ));
    
    // Filter by season
    const seasonMatches = completedMatches.filter(row => {
      const matchSeason = getSeasonFromDate(new Date(row.match.startTime));
      return matchSeason === season;
    });
    
    console.log(`[TRAINER] Found ${seasonMatches.length} completed matches for ${league} ${season}`);
    
    if (seasonMatches.length < minSamples) {
      console.log(`[TRAINER] ⚠️  Insufficient data (${seasonMatches.length} < ${minSamples} for ${league})`);
      console.log(`[TRAINER] Keeping default weights until more data available`);
      return false;
    }
    
    // Reconstruct features for each match
    console.log(`[TRAINER] Reconstructing features from analytics...`);
    const trainingExamples: TrainingExample[] = [];
    
    for (const row of seasonMatches) {
      const example = await reconstructFeatures(row.match);
      if (example) {
        trainingExamples.push(example);
      }
    }
    
    console.log(`[TRAINER] Successfully extracted ${trainingExamples.length} training examples`);
    
    if (trainingExamples.length < minSamples) {
      console.log(`[TRAINER] ⚠️  Too few valid examples after feature extraction`);
      return false;
    }
    
    // Count home wins vs away wins for balance check
    const homeWins = trainingExamples.filter(ex => ex.outcome === 1).length;
    const awayWins = trainingExamples.filter(ex => ex.outcome === 0).length;
    console.log(`[TRAINER] Dataset balance: ${homeWins} home wins, ${awayWins} away wins`);
    
    // Check if player stats are available in the dataset
    const hasPlayerStats = trainingExamples.some(ex => ex.features.hasPlayerStats === true);
    const playerStatsCount = trainingExamples.filter(ex => ex.features.hasPlayerStats === true).length;
    const playerStatsPct = (playerStatsCount / trainingExamples.length) * 100;

    // Check if pattern features are available in the dataset
    const hasPatternFeatures = trainingExamples.some(ex => ex.features.hasPatternFeatures === true);
    const patternCount = trainingExamples.filter(ex => ex.features.hasPatternFeatures === true).length;
    const patternPct = (patternCount / trainingExamples.length) * 100;
    
    if (hasPlayerStats) {
      console.log(`[TRAINER] 📊 Player stats available: ${playerStatsCount}/${trainingExamples.length} examples (${playerStatsPct.toFixed(1)}%)`);
    }
    if (hasPatternFeatures) {
      console.log(`[TRAINER] 🔍 Pattern features available: ${patternCount}/${trainingExamples.length} examples (${patternPct.toFixed(1)}%)`);
    }

    // Decide which feature set to use:
    // - Use pattern features if >= 20% of examples have them (superset of enhanced)
    // - Use enhanced features if >= 20% have player stats and patterns unavailable
    // - Fall back to core features otherwise
    const usePatternFeatures = hasPatternFeatures && patternPct >= 20;
    const useEnhancedFeatures = !usePatternFeatures && hasPlayerStats && playerStatsPct >= 20;

    const modelLabel = usePatternFeatures ? 'PATTERN' : useEnhancedFeatures ? 'ENHANCED' : 'CORE';
    
    // Train logistic regression model
    console.log(`[TRAINER] Training ${modelLabel} logistic regression model...`);
    const { weights, metrics } = trainLogisticRegression(trainingExamples, {
      learningRate: 0.1,
      lambda: 0.01,      // L2 regularization
      maxIterations: 1000,
      convergenceThreshold: 1e-6,
      useEnhancedFeatures,
      usePatternFeatures,
    });
    
    // Apply smoothing to prevent overfitting.
    // Alpha is league-specific: smaller leagues blend more conservatively with defaults.
    const normalizedWeights = await import("./logistic-regression").then(m => 
      m.coefficientsToWeights(weights.coefficients)
    );
    const smoothedWeights = smoothWeights(normalizedWeights, smoothingAlpha);
    
    console.log(`[TRAINER] Raw learned weights:`, normalizedWeights);
    console.log(`[TRAINER] Smoothed weights (${Math.round(smoothingAlpha * 100)}% learned, ${Math.round((1 - smoothingAlpha) * 100)}% default):`, smoothedWeights);
    
    // Convert back to ModelWeights format for storage
    const finalWeights = {
      intercept: weights.intercept,
      coefficients: smoothedWeights,
    };
    
    // Save to database (keyed by league for per-sport weights)
    await saveLearnedWeights(finalWeights, season, trainingExamples.length, league);
    
    console.log(`[TRAINER] ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    console.log(`[TRAINER] ✅ Training complete for ${league} ${season}`);
    console.log(`[TRAINER] Final loss: ${metrics.finalLoss.toFixed(4)}`);
    console.log(`[TRAINER] Training accuracy: ${(metrics.trainingAccuracy * 100).toFixed(1)}%`);
    console.log(`[TRAINER] Iterations: ${metrics.iterations}`);
    console.log(`[TRAINER] Converged: ${metrics.converged}`);
    console.log(`[TRAINER] ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    
    return true;
  } catch (error) {
    console.error(`[TRAINER] Training failed for ${league} ${season}:`, error);
    return false;
  }
}

/**
 * Train models for all active leagues and seasons
 * Called by daily cron job
 */
export async function trainAllModels(): Promise<void> {
  console.log(`[TRAINER] ═══════════════════════════════════════════════`);
  console.log(`[TRAINER] STARTING DAILY MODEL TRAINING`);
  console.log(`[TRAINER] ═══════════════════════════════════════════════`);
  
  // Determine current season
  const currentSeason = getSeasonFromDate(new Date());
  
  // Train for all 11 leagues
  const leagues = ["NBA", "EPL", "NFL", "MLB", "AFL", "NHL", "LA_LIGA", "BUNDESLIGA", "UCL", "MLS", "NRL"];
  
  for (const league of leagues) {
    await trainModelForSeason(league, currentSeason);
  }
  
  console.log(`[TRAINER] ═══════════════════════════════════════════════`);
  console.log(`[TRAINER] DAILY TRAINING COMPLETE`);
  console.log(`[TRAINER] ═══════════════════════════════════════════════`);
}
