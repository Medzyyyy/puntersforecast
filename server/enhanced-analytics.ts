/**
 * Enhanced Analytics Module
 * 
 * Provides advanced analytics calculations using Four Factors, shot zones,
 * lineup impact, and rest/pace analysis while maintaining compatibility
 * with the existing weight structure (35% team, 25% injuries, etc.)
 * 
 * This module enhances accuracy WITHOUT changing the weight distribution
 * so the post-mortem learning system continues to function.
 */

import type { TeamGameStats, PlayerImpact } from "@shared/schema";
import { 
  calculateFourFactors,
  calculateFactorDifferential,
  type BoxScoreStats,
  type FourFactors 
} from "./services/four-factors-calculator";
import {
  analyzeShotZones,
  compareShotZones,
  type ShotZoneData,
  type ShotZoneAnalytics,
  estimateShotZones,
} from "./services/shot-zone-analyzer";
import {
  calculateLineupImpact,
  compareLineupImpacts,
  convertToLineupPlayer,
  type LineupPlayer,
  type LineupImpact,
} from "./services/lineup-impact-engine";
import {
  analyzeRest,
  compareRest,
  calculateRestSituation,
  projectGamePace,
  type RestSituation,
  type RestAnalysis,
  type PaceProjection,
} from "./services/rest-pace-calculator";

export interface EnhancedTeamMetrics {
  // Four Factors (0-100 scale for compatibility)
  offensiveRating: number;       // Derived from eFG%, FTr, ORB% (0-100)
  defensiveRating: number;       // Derived from opponent Four Factors (0-100)
  
  // Shot quality
  shotQuality: number;           // 0-100, shot selection quality
  expectedEfg: number;           // Expected eFG% based on shot distribution
  
  // Pace & style
  pace: number;                  // Possessions per 48 minutes
  playstyleModern: boolean;      // Analytics-driven (rim + 3s)?
  
  // Four Factors breakdown (for detailed analysis)
  fourFactors: FourFactors;
  
  // Shot zones (for detailed analysis)
  shotZones: ShotZoneAnalytics | null;
}

export interface EnhancedLineupMetrics {
  // Injury impact (0-100 scale, 100 = healthy)
  injuryImpact: number;          // Compatible with existing 0-100 scale
  
  // Detailed lineup analysis
  lineupAnalysis: LineupImpact;
  
  // Key absences summary
  keyAbsences: string[];         // List of missing key players
  
  // Confidence (0-100)
  healthConfidence: number;      // Confidence in health projections
}

export interface EnhancedRestMetrics {
  // Rest advantage (-10 to +10 for compatibility)
  restAdvantage: number;         // Compatible with existing scale
  
  // Detailed rest analysis
  restAnalysis: RestAnalysis;
  
  // Fatigue factors
  fatigueIndex: number;          // 0-10
  scheduleWarnings: string[];    // B2B, 3-in-4, etc.
}

export interface EnhancedMatchupInsights {
  // Compatible with existing analytics structure
  homeEnhanced: {
    team: EnhancedTeamMetrics;
    lineup: EnhancedLineupMetrics;
    rest: EnhancedRestMetrics;
  };
  awayEnhanced: {
    team: EnhancedTeamMetrics;
    lineup: EnhancedLineupMetrics;
    rest: EnhancedRestMetrics;
  };
  
  // Matchup-level insights
  paceProjection: PaceProjection;
  styleMismatch: string[];       // Play style clash insights
  keyFactors: string[];          // Enhanced key factors using advanced metrics
}

/**
 * Calculate enhanced offensive rating using Four Factors
 * Returns 0-100 scale for compatibility with existing system
 */
export function calculateEnhancedOffensiveRating(
  fourFactors: FourFactors
): number {
  // Dean Oliver's Four Factors weights for offense:
  // eFG%: 40%, TOV%: 25%, ORB%: 20%, FTr: 15%
  
  // Normalize each factor to 0-100 scale
  const efgScore = Math.min(100, (fourFactors.efgPct / 60) * 100); // 60% eFG is elite
  const tovScore = Math.max(0, 100 - (fourFactors.tovPct / 20) * 100); // Lower TOV% is better, 20% is very poor
  const orbScore = Math.min(100, (fourFactors.orbPct / 35) * 100); // 35% ORB is elite
  const ftrScore = Math.min(100, (fourFactors.ftr / 30) * 100); // 30% FTr is elite
  
  // Weighted composite
  const rating = (
    efgScore * 0.40 +
    tovScore * 0.25 +
    orbScore * 0.20 +
    ftrScore * 0.15
  );
  
  return Math.max(0, Math.min(100, rating));
}

/**
 * Calculate enhanced defensive rating using opponent Four Factors
 * Returns 0-100 scale (higher = better defense)
 */
export function calculateEnhancedDefensiveRating(
  oppFourFactors: FourFactors
): number {
  // Defense = how well you limit opponent's Four Factors
  // Lower opponent eFG%, higher opponent TOV%, lower opponent ORB%, lower opponent FTr
  
  const efgDefScore = Math.max(0, 100 - (oppFourFactors.efgPct / 60) * 100); // Limit opp eFG%
  const tovDefScore = Math.min(100, (oppFourFactors.tovPct / 20) * 100); // Force opp TOV%, 20% is very poor
  const orbDefScore = Math.max(0, 100 - (oppFourFactors.orbPct / 35) * 100); // Limit opp ORB%
  const ftrDefScore = Math.max(0, 100 - (oppFourFactors.ftr / 30) * 100); // Limit opp FTr
  
  const rating = (
    efgDefScore * 0.40 +
    tovDefScore * 0.25 +
    orbDefScore * 0.20 +
    ftrDefScore * 0.15
  );
  
  return Math.max(0, Math.min(100, rating));
}

/**
 * Calculate enhanced injury impact using lineup impact engine
 * Returns 0-100 scale (100 = fully healthy) for compatibility
 */
export function calculateEnhancedInjuryImpact(
  lineupImpact: LineupImpact
): number {
  // Start at 100 (fully healthy)
  let impact = 100;
  
  // Apply net injury effect (typically negative)
  // Scale: -10 per 100 possessions = -20 impact points
  impact += lineupImpact.netInjuryEffect * 2;
  
  // Apply cluster penalty (additional disruption)
  impact -= lineupImpact.clusterPenalty * 2;
  
  // Apply spacing/rim pressure hits
  impact += lineupImpact.spacingHit * 1.5;
  impact += lineupImpact.rimPressureHit * 1.5;
  
  // Depth score influences bottom line
  // Poor depth (< 50) amplifies injury impact
  if (lineupImpact.depthScore < 50) {
    const depthPenalty = (50 - lineupImpact.depthScore) * 0.3;
    impact -= depthPenalty;
  }
  
  return Math.max(0, Math.min(100, impact));
}

/**
 * Calculate enhanced rest advantage using rest-pace calculator
 * Returns -10 to +10 scale for compatibility
 */
export function calculateEnhancedRestAdvantage(
  homeRest: RestSituation,
  awayRest: RestSituation
): number {
  const comparison = compareRest(homeRest, awayRest);
  return Math.max(-10, Math.min(10, comparison.impactDifferential));
}

/**
 * Build enhanced matchup insights with all advanced metrics
 */
export async function buildEnhancedMatchupInsights(params: {
  // Home team data
  homeFourFactors: FourFactors;
  homeShotZones: ShotZoneAnalytics | null;
  homeLineupPlayers: LineupPlayer[];
  homeRestSituation: RestSituation;
  homeBasePace: number;
  
  // Away team data
  awayFourFactors: FourFactors;
  awayShotZones: ShotZoneAnalytics | null;
  awayLineupPlayers: LineupPlayer[];
  awayRestSituation: RestSituation;
  awayBasePace: number;
}): Promise<EnhancedMatchupInsights> {
  const {
    homeFourFactors,
    homeShotZones,
    homeLineupPlayers,
    homeRestSituation,
    homeBasePace,
    awayFourFactors,
    awayShotZones,
    awayLineupPlayers,
    awayRestSituation,
    awayBasePace,
  } = params;
  
  // Calculate enhanced team metrics
  const homeTeamMetrics: EnhancedTeamMetrics = {
    offensiveRating: calculateEnhancedOffensiveRating(homeFourFactors),
    defensiveRating: calculateEnhancedDefensiveRating(awayFourFactors), // Defense vs opponent offense
    shotQuality: homeShotZones?.shotQualityIndex || 50,
    expectedEfg: homeShotZones?.expectedEfg || homeFourFactors.efgPct,
    pace: homeFourFactors.pace,
    playstyleModern: homeShotZones?.styleProfile.isModern || false,
    fourFactors: homeFourFactors,
    shotZones: homeShotZones,
  };
  
  const awayTeamMetrics: EnhancedTeamMetrics = {
    offensiveRating: calculateEnhancedOffensiveRating(awayFourFactors),
    defensiveRating: calculateEnhancedDefensiveRating(homeFourFactors), // Defense vs opponent offense
    shotQuality: awayShotZones?.shotQualityIndex || 50,
    expectedEfg: awayShotZones?.expectedEfg || awayFourFactors.efgPct,
    pace: awayFourFactors.pace,
    playstyleModern: awayShotZones?.styleProfile.isModern || false,
    fourFactors: awayFourFactors,
    shotZones: awayShotZones,
  };
  
  // Calculate lineup metrics
  const homeLineupImpact = calculateLineupImpact(homeLineupPlayers);
  const awayLineupImpact = calculateLineupImpact(awayLineupPlayers);
  
  const homeLineupMetrics: EnhancedLineupMetrics = {
    injuryImpact: calculateEnhancedInjuryImpact(homeLineupImpact),
    lineupAnalysis: homeLineupImpact,
    keyAbsences: homeLineupImpact.missingPlayers.map(p => p.name),
    healthConfidence: homeLineupImpact.confidenceScore,
  };
  
  const awayLineupMetrics: EnhancedLineupMetrics = {
    injuryImpact: calculateEnhancedInjuryImpact(awayLineupImpact),
    lineupAnalysis: awayLineupImpact,
    keyAbsences: awayLineupImpact.missingPlayers.map(p => p.name),
    healthConfidence: awayLineupImpact.confidenceScore,
  };
  
  // Calculate rest metrics
  const restComparison = compareRest(homeRestSituation, awayRestSituation);
  
  const homeRestMetrics: EnhancedRestMetrics = {
    restAdvantage: restComparison.homeAnalysis.restAdvantage,
    restAnalysis: restComparison.homeAnalysis,
    fatigueIndex: restComparison.homeAnalysis.fatigueIndex,
    scheduleWarnings: restComparison.homeAnalysis.warnings,
  };
  
  const awayRestMetrics: EnhancedRestMetrics = {
    restAdvantage: restComparison.awayAnalysis.restAdvantage,
    restAnalysis: restComparison.awayAnalysis,
    fatigueIndex: restComparison.awayAnalysis.fatigueIndex,
    scheduleWarnings: restComparison.awayAnalysis.warnings,
  };
  
  // Project game pace
  const paceProjection = projectGamePace(
    homeBasePace,
    awayBasePace,
    homeRestSituation,
    awayRestSituation
  );
  
  // Build style mismatch insights
  const styleMismatch: string[] = [];
  
  if (homeShotZones && awayShotZones) {
    const shotComparison = compareShotZones(homeShotZones, awayShotZones);
    styleMismatch.push(...shotComparison.matchupInsights);
  }
  
  // Build enhanced key factors
  const keyFactors: string[] = [];
  
  // Four Factors differential
  const factorDiff = calculateFactorDifferential(homeFourFactors, awayFourFactors);
  if (Math.abs(factorDiff.efgDiff) > 5) {
    const leader = factorDiff.efgDiff > 0 ? "Home" : "Away";
    keyFactors.push(`${leader} has significant shooting efficiency edge (eFG% +${Math.abs(factorDiff.efgDiff).toFixed(1)})`);
  }
  
  if (Math.abs(factorDiff.tovDiff) > 3) {
    const leader = factorDiff.tovDiff > 0 ? "Home" : "Away";
    keyFactors.push(`${leader} protects ball better (TOV% advantage)`);
  }
  
  // Lineup impact differential
  const lineupComparison = compareLineupImpacts(homeLineupImpact, awayLineupImpact);
  keyFactors.push(...lineupComparison.insights);
  
  // Rest differential
  keyFactors.push(...restComparison.insights);
  
  // Pace insights
  if (paceProjection.isPaceUpGame) {
    keyFactors.push(`Expected high-pace game (${paceProjection.expectedPace.toFixed(1)} possessions)`);
  } else if (paceProjection.isPaceDownGame) {
    keyFactors.push(`Expected slow-pace grind (${paceProjection.expectedPace.toFixed(1)} possessions)`);
  }
  
  return {
    homeEnhanced: {
      team: homeTeamMetrics,
      lineup: homeLineupMetrics,
      rest: homeRestMetrics,
    },
    awayEnhanced: {
      team: awayTeamMetrics,
      lineup: awayLineupMetrics,
      rest: awayRestMetrics,
    },
    paceProjection,
    styleMismatch,
    keyFactors,
  };
}

/**
 * Generate detailed analytics summary for LLM prompt
 * Provides comprehensive breakdown of all advanced metrics
 */
export function generateAnalyticsSummary(insights: EnhancedMatchupInsights): string {
  const { homeEnhanced, awayEnhanced, paceProjection, keyFactors } = insights;
  
  let summary = "=== ADVANCED ANALYTICS BREAKDOWN ===\n\n";
  
  // Four Factors
  summary += "FOUR FACTORS (Dean Oliver):\n";
  summary += `Home: eFG% ${homeEnhanced.team.fourFactors.efgPct.toFixed(1)}%, TOV% ${homeEnhanced.team.fourFactors.tovPct.toFixed(1)}%, `;
  summary += `ORB% ${homeEnhanced.team.fourFactors.orbPct.toFixed(1)}%, FTr ${homeEnhanced.team.fourFactors.ftr.toFixed(1)}%\n`;
  summary += `Away: eFG% ${awayEnhanced.team.fourFactors.efgPct.toFixed(1)}%, TOV% ${awayEnhanced.team.fourFactors.tovPct.toFixed(1)}%, `;
  summary += `ORB% ${awayEnhanced.team.fourFactors.orbPct.toFixed(1)}%, FTr ${awayEnhanced.team.fourFactors.ftr.toFixed(1)}%\n\n`;
  
  // Shot quality
  if (homeEnhanced.team.shotZones && awayEnhanced.team.shotZones) {
    summary += "SHOT QUALITY:\n";
    summary += `Home: Quality Index ${homeEnhanced.team.shotQuality.toFixed(0)}/100, Expected eFG% ${homeEnhanced.team.expectedEfg.toFixed(1)}%\n`;
    summary += `Away: Quality Index ${awayEnhanced.team.shotQuality.toFixed(0)}/100, Expected eFG% ${awayEnhanced.team.expectedEfg.toFixed(1)}%\n\n`;
  }
  
  // Lineup impact
  summary += "LINEUP IMPACT:\n";
  summary += `Home: Health ${homeEnhanced.lineup.injuryImpact.toFixed(0)}/100, Net Impact ${homeEnhanced.lineup.lineupAnalysis.netInjuryEffect.toFixed(1)} per 100\n`;
  if (homeEnhanced.lineup.keyAbsences.length > 0) {
    summary += `  Missing: ${homeEnhanced.lineup.keyAbsences.join(", ")}\n`;
  }
  summary += `Away: Health ${awayEnhanced.lineup.injuryImpact.toFixed(0)}/100, Net Impact ${awayEnhanced.lineup.lineupAnalysis.netInjuryEffect.toFixed(1)} per 100\n`;
  if (awayEnhanced.lineup.keyAbsences.length > 0) {
    summary += `  Missing: ${awayEnhanced.lineup.keyAbsences.join(", ")}\n`;
  }
  summary += "\n";
  
  // Rest & fatigue
  summary += "REST & FATIGUE:\n";
  summary += `Home: Fatigue ${homeEnhanced.rest.fatigueIndex}/10, Rest Score ${homeEnhanced.rest.restAnalysis.restScore}/100\n`;
  summary += `Away: Fatigue ${awayEnhanced.rest.fatigueIndex}/10, Rest Score ${awayEnhanced.rest.restAnalysis.restScore}/100\n\n`;
  
  // Pace projection
  summary += `PROJECTED PACE: ${paceProjection.expectedPace.toFixed(1)} possessions per 48 min\n\n`;
  
  // Key factors
  summary += "KEY FACTORS:\n";
  keyFactors.forEach(factor => {
    summary += `- ${factor}\n`;
  });
  
  return summary;
}
