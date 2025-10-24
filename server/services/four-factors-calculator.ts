/**
 * Four Factors Calculator
 * Implements possession-based basketball analytics per ChatGPT recommendation
 * 
 * The Four Factors (Dean Oliver):
 * 1. Shooting (eFG%) - Most important
 * 2. Turnovers (TOV%)
 * 3. Rebounds (ORB%, DRB%)
 * 4. Free Throws (FTr)
 */

export interface BoxScoreStats {
  // Basic box score stats
  fgMade: number;          // Field goals made
  fgAttempted: number;     // Field goals attempted
  threePMade: number;      // 3-pointers made
  threePAttempted: number; // 3-pointers attempted
  ftMade: number;          // Free throws made
  ftAttempted: number;     // Free throws attempted
  orb: number;             // Offensive rebounds
  drb: number;             // Defensive rebounds
  turnovers: number;       // Turnovers
  
  // Opponent stats (needed for percentages)
  oppDrb?: number;         // Opponent defensive rebounds (for ORB%)
  oppOrb?: number;         // Opponent offensive rebounds (for DRB%)
}

export interface FourFactors {
  // Possessions
  possessions: number;
  pace: number; // Per 48 minutes
  
  // Four Factors - Offense
  efgPct: number;    // Effective Field Goal %
  tovPct: number;    // Turnover %
  orbPct: number;    // Offensive Rebound %
  ftr: number;       // Free Throw Rate
  
  // Raw values for debugging
  raw: {
    fgm: number;
    fga: number;
    threepm: number;
    orb: number;
    drb: number;
    tov: number;
    fta: number;
  };
}

/**
 * Estimate possessions using the standard formula:
 * Poss ≈ FGA − ORB + TOV + 0.44*FTA
 */
export function calculatePossessions(stats: BoxScoreStats): number {
  const poss = stats.fgAttempted - stats.orb + stats.turnovers + (0.44 * stats.ftAttempted);
  return Math.max(1, poss); // Avoid division by zero
}

/**
 * Calculate pace (possessions per 48 minutes)
 * In a full game, both teams have roughly same possessions
 */
export function calculatePace(possessions: number, minutesPlayed: number = 48): number {
  if (minutesPlayed <= 0) return 100; // Default NBA pace
  return (possessions / minutesPlayed) * 48;
}

/**
 * Calculate Effective Field Goal Percentage
 * eFG% = (FGM + 0.5*3PM) / FGA
 * Adjusts for the fact that 3-pointers are worth more
 */
export function calculateEfgPct(stats: BoxScoreStats): number {
  if (stats.fgAttempted === 0) return 0;
  return ((stats.fgMade + 0.5 * stats.threePMade) / stats.fgAttempted) * 100;
}

/**
 * Calculate Turnover Percentage
 * TOV% = TOV / Possessions
 */
export function calculateTovPct(stats: BoxScoreStats, possessions: number): number {
  if (possessions === 0) return 0;
  return (stats.turnovers / possessions) * 100;
}

/**
 * Calculate Offensive Rebound Percentage
 * ORB% = ORB / (ORB + OppDRB)
 */
export function calculateOrbPct(stats: BoxScoreStats): number {
  if (!stats.oppDrb) return 0;
  const total = stats.orb + stats.oppDrb;
  if (total === 0) return 0;
  return (stats.orb / total) * 100;
}

/**
 * Calculate Defensive Rebound Percentage
 * DRB% = DRB / (DRB + OppORB)
 */
export function calculateDrbPct(stats: BoxScoreStats): number {
  if (!stats.oppOrb) return 0;
  const total = stats.drb + stats.oppOrb;
  if (total === 0) return 0;
  return (stats.drb / total) * 100;
}

/**
 * Calculate Free Throw Rate
 * FTr = FTA / FGA
 * Measures ability to get to the line
 */
export function calculateFtr(stats: BoxScoreStats): number {
  if (stats.fgAttempted === 0) return 0;
  return (stats.ftAttempted / stats.fgAttempted) * 100;
}

/**
 * Calculate all Four Factors for a team
 */
export function calculateFourFactors(
  stats: BoxScoreStats,
  minutesPlayed: number = 48
): FourFactors {
  const possessions = calculatePossessions(stats);
  const pace = calculatePace(possessions, minutesPlayed);
  
  return {
    possessions,
    pace,
    efgPct: calculateEfgPct(stats),
    tovPct: calculateTovPct(stats, possessions),
    orbPct: calculateOrbPct(stats),
    ftr: calculateFtr(stats),
    raw: {
      fgm: stats.fgMade,
      fga: stats.fgAttempted,
      threepm: stats.threePMade,
      orb: stats.orb,
      drb: stats.drb,
      tov: stats.turnovers,
      fta: stats.ftAttempted,
    },
  };
}

/**
 * Normalize stats to per 100 possessions
 * Useful for comparing teams with different paces
 */
export function normalizePer100(value: number, possessions: number): number {
  if (possessions === 0) return 0;
  return (value / possessions) * 100;
}

/**
 * Calculate Four Factor differential
 * Positive = team advantage, Negative = opponent advantage
 */
export function calculateFactorDifferential(
  teamFactors: FourFactors,
  oppFactors: FourFactors
): {
  efgDiff: number;
  tovDiff: number; // Lower is better for team
  orbDiff: number;
  ftrDiff: number;
  netAdvantage: number; // Weighted combination
} {
  // eFG%: higher is better
  const efgDiff = teamFactors.efgPct - oppFactors.efgPct;
  
  // TOV%: lower is better (so we flip the sign)
  const tovDiff = oppFactors.tovPct - teamFactors.tovPct;
  
  // ORB%: higher is better
  const orbDiff = teamFactors.orbPct - oppFactors.orbPct;
  
  // FTr: higher is better
  const ftrDiff = teamFactors.ftr - oppFactors.ftr;
  
  // Weighted net advantage (Dean Oliver's weights):
  // eFG%: 40%, TOV%: 25%, ORB%: 20%, FTr: 15%
  const netAdvantage = (
    efgDiff * 0.40 +
    tovDiff * 0.25 +
    orbDiff * 0.20 +
    ftrDiff * 0.15
  );
  
  return {
    efgDiff,
    tovDiff,
    orbDiff,
    ftrDiff,
    netAdvantage,
  };
}

/**
 * Parse ESPN box score data into our format
 * ESPN provides stats in their own structure
 */
export function parseESPNBoxScore(espnData: any): BoxScoreStats | null {
  try {
    // ESPN box score structure varies, this is a generic parser
    const stats: BoxScoreStats = {
      fgMade: 0,
      fgAttempted: 0,
      threePMade: 0,
      threePAttempted: 0,
      ftMade: 0,
      ftAttempted: 0,
      orb: 0,
      drb: 0,
      turnovers: 0,
    };
    
    // ESPN typically has a statistics array
    if (espnData.statistics && Array.isArray(espnData.statistics)) {
      espnData.statistics.forEach((stat: any) => {
        const name = stat.name?.toLowerCase() || "";
        const value = parseFloat(stat.displayValue || stat.value || "0");
        
        // Map ESPN stat names to our format
        if (name.includes("field goals")) {
          const parts = stat.displayValue?.split("-") || [];
          if (parts.length === 2) {
            stats.fgMade = parseInt(parts[0]) || 0;
            stats.fgAttempted = parseInt(parts[1]) || 0;
          }
        } else if (name.includes("3 pt")) {
          const parts = stat.displayValue?.split("-") || [];
          if (parts.length === 2) {
            stats.threePMade = parseInt(parts[0]) || 0;
            stats.threePAttempted = parseInt(parts[1]) || 0;
          }
        } else if (name.includes("free throws")) {
          const parts = stat.displayValue?.split("-") || [];
          if (parts.length === 2) {
            stats.ftMade = parseInt(parts[0]) || 0;
            stats.ftAttempted = parseInt(parts[1]) || 0;
          }
        } else if (name.includes("offensive rebounds")) {
          stats.orb = value;
        } else if (name.includes("defensive rebounds")) {
          stats.drb = value;
        } else if (name.includes("turnovers")) {
          stats.turnovers = value;
        }
      });
    }
    
    return stats;
  } catch (error) {
    console.error("[FOUR-FACTORS] Error parsing ESPN box score:", error);
    return null;
  }
}
