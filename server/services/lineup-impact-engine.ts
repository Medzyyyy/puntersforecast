/**
 * Lineup Impact Engine
 * Models the impact of player availability on team performance
 * Implements injury depth modeling with cluster penalties
 * 
 * Key Concepts:
 * - Individual Impact: Each player's per-100-poss contribution
 * - Replacement Value: Bench/next-man-up replacement level
 * - Cluster Penalty: Synergy loss when multiple key players out
 * - Depth Chart: Minutes redistribution when rotation changes
 */

import type { PlayerImpact } from "@shared/schema";

export interface LineupPlayer {
  name: string;
  status: "ACTIVE" | "OUT" | "QUESTIONABLE" | "DOUBTFUL";
  projectedMinutes: number;
  impactOffPer100: number;  // Offensive impact per 100 possessions
  impactDefPer100: number;  // Defensive impact per 100 possessions
  impactNetPer100: number;  // Net impact (off - def allowed)
  roleTag?: string;         // PRIMARY_HANDLER, WING, BIG, etc.
  spacingIndex?: number;    // 3PT shooting contribution
  rimPressureIndex?: number; // Rim attack contribution
}

export interface LineupImpact {
  // Overall team impact projections
  projectedNetRating: number;        // Expected net rating
  availableMinutes: number;           // Total available rotation minutes
  missingImpact: number;              // Impact lost to injuries (per 100)
  replacementImpact: number;          // Replacement player impact
  netInjuryEffect: number;            // missingImpact - replacementImpact
  
  // Depth analysis
  depthScore: number;                 // 0-100, quality of available rotation
  clusterPenalty: number;             // Additional penalty for grouped absences
  
  // Key absences
  missingPlayers: {
    name: string;
    role: string;
    impactLost: number;
  }[];
  
  // Style impact
  spacingHit: number;                 // Loss in floor spacing (-10 to 0)
  rimPressureHit: number;             // Loss in rim pressure (-10 to 0)
  
  // Risk factors
  questionableCount: number;          // Players listed as questionable
  doubtfulCount: number;              // Players listed as doubtful
  confidenceScore: number;            // 0-100, confidence in projections
}

/**
 * Calculate replacement value for a missing player
 * Uses positional bench strength
 */
export function calculateReplacementValue(
  player: LineupPlayer,
  availableBench: LineupPlayer[]
): number {
  // Find bench players who can fill this role
  const replacements = availableBench.filter(p => 
    p.status === "ACTIVE" && 
    (!player.roleTag || p.roleTag === player.roleTag)
  );
  
  if (replacements.length === 0) {
    // Deep bench or G-League replacement: ~-5 per 100
    return -5;
  }
  
  // Use best available replacement
  const bestReplacement = replacements.reduce((best, current) => 
    current.impactNetPer100 > best.impactNetPer100 ? current : best
  );
  
  return bestReplacement.impactNetPer100;
}

/**
 * Calculate cluster penalty for simultaneous absences
 * When multiple starters/key rotation players are out, synergy suffers
 */
export function calculateClusterPenalty(
  missingPlayers: LineupPlayer[],
  totalRosterImpact: number
): number {
  if (missingPlayers.length === 0) return 0;
  
  // Calculate what % of total team impact is missing
  const missingImpact = missingPlayers.reduce((sum, p) => sum + p.impactNetPer100, 0);
  const impactPctMissing = Math.abs(missingImpact / totalRosterImpact) * 100;
  
  // Cluster penalty scales with number AND importance
  let penalty = 0;
  
  if (missingPlayers.length === 1) {
    penalty = 0; // No cluster effect with 1 player
  } else if (missingPlayers.length === 2) {
    penalty = impactPctMissing * 0.1; // 10% additional penalty
  } else if (missingPlayers.length === 3) {
    penalty = impactPctMissing * 0.2; // 20% additional penalty
  } else {
    penalty = impactPctMissing * 0.3; // 30% additional penalty for 4+
  }
  
  return Math.min(15, penalty); // Cap at -15 per 100
}

/**
 * Calculate spacing impact from absences
 * Teams need floor spacing (3PT threats) to be effective
 */
export function calculateSpacingHit(
  missingPlayers: LineupPlayer[],
  activeSpacing: number
): number {
  const missingSpacing = missingPlayers.reduce(
    (sum, p) => sum + (p.spacingIndex || 0), 
    0
  );
  
  // If missing 20%+ of team spacing, apply penalty
  const totalSpacing = activeSpacing + missingSpacing;
  const spacingPctLost = (missingSpacing / totalSpacing) * 100;
  
  if (spacingPctLost > 20) {
    return -5 - (spacingPctLost - 20) * 0.2; // Scale beyond 20%
  }
  
  return 0;
}

/**
 * Calculate rim pressure hit from absences
 * Teams need drivers/rim attackers to generate paint touches
 */
export function calculateRimPressureHit(
  missingPlayers: LineupPlayer[],
  activeRimPressure: number
): number {
  const missingRimPressure = missingPlayers.reduce(
    (sum, p) => sum + (p.rimPressureIndex || 0), 
    0
  );
  
  const totalRimPressure = activeRimPressure + missingRimPressure;
  const rimPressurePctLost = (missingRimPressure / totalRimPressure) * 100;
  
  if (rimPressurePctLost > 20) {
    return -5 - (rimPressurePctLost - 20) * 0.2;
  }
  
  return 0;
}

/**
 * Calculate depth score based on available rotation quality
 */
export function calculateDepthScore(
  activePlayers: LineupPlayer[]
): number {
  // Need at least 8 healthy rotation players for good depth
  if (activePlayers.length < 7) return 30; // Thin
  if (activePlayers.length < 8) return 50; // Below average
  if (activePlayers.length < 10) return 70; // Average
  
  // Quality matters too - check avg impact of rotation
  const avgImpact = activePlayers
    .slice(0, 9) // Top 9 rotation
    .reduce((sum, p) => sum + p.impactNetPer100, 0) / 9;
  
  if (avgImpact > 5) return 95;  // Elite depth
  if (avgImpact > 2) return 85;  // Good depth
  if (avgImpact > 0) return 75;  // Decent depth
  if (avgImpact > -2) return 60; // Mediocre depth
  return 45; // Poor depth
}

/**
 * Main lineup impact calculation
 */
export function calculateLineupImpact(
  roster: LineupPlayer[]
): LineupImpact {
  // Separate players by status
  const activePlayers = roster.filter(p => p.status === "ACTIVE");
  const outPlayers = roster.filter(p => p.status === "OUT");
  const questionablePlayers = roster.filter(p => p.status === "QUESTIONABLE");
  const doubtfulPlayers = roster.filter(p => p.status === "DOUBTFUL");
  
  // Calculate available minutes (48 * 5 positions = 240 per game)
  const availableMinutes = activePlayers.reduce((sum, p) => sum + p.projectedMinutes, 0);
  
  // Calculate missing impact with replacements
  const missingPlayers = [...outPlayers, ...doubtfulPlayers];
  let totalMissingImpact = 0;
  let totalReplacementImpact = 0;
  const missingPlayerDetails: { name: string; role: string; impactLost: number }[] = [];
  
  missingPlayers.forEach(player => {
    const replacementValue = calculateReplacementValue(player, activePlayers);
    const impactLost = player.impactNetPer100 - replacementValue;
    
    totalMissingImpact += player.impactNetPer100;
    totalReplacementImpact += replacementValue;
    
    missingPlayerDetails.push({
      name: player.name,
      role: player.roleTag || "ROTATION",
      impactLost,
    });
  });
  
  const netInjuryEffect = totalMissingImpact - totalReplacementImpact;
  
  // Calculate total roster impact
  const totalRosterImpact = roster.reduce((sum, p) => sum + Math.abs(p.impactNetPer100), 0);
  
  // Cluster penalty for multiple absences
  const clusterPenalty = calculateClusterPenalty(missingPlayers, totalRosterImpact);
  
  // Calculate spacing & rim pressure hits
  const activeSpacing = activePlayers.reduce((sum, p) => sum + (p.spacingIndex || 0), 0);
  const activeRimPressure = activePlayers.reduce((sum, p) => sum + (p.rimPressureIndex || 0), 0);
  
  const spacingHit = calculateSpacingHit(missingPlayers, activeSpacing);
  const rimPressureHit = calculateRimPressureHit(missingPlayers, activeRimPressure);
  
  // Depth score
  const depthScore = calculateDepthScore(activePlayers);
  
  // Projected net rating (baseline + injury effects)
  const baselineNetRating = activePlayers
    .filter(p => p.projectedMinutes > 20) // Starters/key rotation
    .reduce((sum, p) => sum + p.impactNetPer100, 0) / Math.max(1, activePlayers.filter(p => p.projectedMinutes > 20).length);
  
  const projectedNetRating = baselineNetRating + netInjuryEffect + clusterPenalty + spacingHit + rimPressureHit;
  
  // Confidence score (lower with questionable players)
  let confidenceScore = 100;
  confidenceScore -= questionablePlayers.length * 10; // -10 per questionable
  confidenceScore -= doubtfulPlayers.length * 20;     // -20 per doubtful
  confidenceScore = Math.max(0, confidenceScore);
  
  return {
    projectedNetRating,
    availableMinutes,
    missingImpact: totalMissingImpact,
    replacementImpact: totalReplacementImpact,
    netInjuryEffect,
    depthScore,
    clusterPenalty,
    missingPlayers: missingPlayerDetails.sort((a, b) => b.impactLost - a.impactLost),
    spacingHit,
    rimPressureHit,
    questionableCount: questionablePlayers.length,
    doubtfulCount: doubtfulPlayers.length,
    confidenceScore,
  };
}

/**
 * Compare lineup impacts between two teams
 */
export function compareLineupImpacts(
  homeImpact: LineupImpact,
  awayImpact: LineupImpact
): {
  healthAdvantage: "HOME" | "AWAY" | "NEUTRAL";
  netRatingDiff: number;
  depthAdvantage: "HOME" | "AWAY" | "NEUTRAL";
  insights: string[];
} {
  const netRatingDiff = homeImpact.projectedNetRating - awayImpact.projectedNetRating;
  
  let healthAdvantage: "HOME" | "AWAY" | "NEUTRAL" = "NEUTRAL";
  if (homeImpact.netInjuryEffect > awayImpact.netInjuryEffect + 3) {
    healthAdvantage = "HOME";
  } else if (awayImpact.netInjuryEffect > homeImpact.netInjuryEffect + 3) {
    healthAdvantage = "AWAY";
  }
  
  let depthAdvantage: "HOME" | "AWAY" | "NEUTRAL" = "NEUTRAL";
  if (homeImpact.depthScore > awayImpact.depthScore + 15) {
    depthAdvantage = "HOME";
  } else if (awayImpact.depthScore > homeImpact.depthScore + 15) {
    depthAdvantage = "AWAY";
  }
  
  const insights: string[] = [];
  
  // Injury insights
  if (homeImpact.missingPlayers.length > 2) {
    insights.push(`Home dealing with ${homeImpact.missingPlayers.length} key absences`);
  }
  if (awayImpact.missingPlayers.length > 2) {
    insights.push(`Away dealing with ${awayImpact.missingPlayers.length} key absences`);
  }
  
  // Cluster penalty insights
  if (homeImpact.clusterPenalty > 5) {
    insights.push(`Home suffers major rotation disruption (-${homeImpact.clusterPenalty.toFixed(1)} per 100)`);
  }
  if (awayImpact.clusterPenalty > 5) {
    insights.push(`Away suffers major rotation disruption (-${awayImpact.clusterPenalty.toFixed(1)} per 100)`);
  }
  
  // Style impact insights
  if (homeImpact.spacingHit < -3) {
    insights.push(`Home floor spacing compromised by injuries`);
  }
  if (awayImpact.spacingHit < -3) {
    insights.push(`Away floor spacing compromised by injuries`);
  }
  
  if (homeImpact.rimPressureHit < -3) {
    insights.push(`Home rim pressure weakened by absences`);
  }
  if (awayImpact.rimPressureHit < -3) {
    insights.push(`Away rim pressure weakened by absences`);
  }
  
  return {
    healthAdvantage,
    netRatingDiff,
    depthAdvantage,
    insights,
  };
}

/**
 * Convert database PlayerImpact records to LineupPlayer format
 */
export function convertToLineupPlayer(dbPlayer: PlayerImpact): LineupPlayer {
  return {
    name: dbPlayer.playerName,
    status: dbPlayer.status as any,
    projectedMinutes: dbPlayer.projectedMinutes,
    impactOffPer100: dbPlayer.impactOffPer100 || 0,
    impactDefPer100: dbPlayer.impactDefPer100 || 0,
    impactNetPer100: dbPlayer.impactNetPer100 || 0,
    roleTag: dbPlayer.roleTag || undefined,
    spacingIndex: dbPlayer.spacingIndex || undefined,
    rimPressureIndex: dbPlayer.rimPressureIndex || undefined,
  };
}
