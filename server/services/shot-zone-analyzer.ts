/**
 * Shot Zone Analyzer
 * Tracks shooting distribution and efficiency by court zone
 * 
 * Court Zones:
 * 1. Rim (0-4 feet) - Highest efficiency, most valuable
 * 2. Short Mid (5-14 feet) - Paint/floater range
 * 3. Long Mid (15-23 feet) - Inefficient zone
 * 4. Corner 3 (24+ feet, corners) - Shorter 3PT line
 * 5. Above-Break 3 (24+ feet, wings/top) - Standard 3PT line
 */

export interface ShotZoneData {
  // Shot attempts by zone
  rimAttempts: number;
  shortMidAttempts: number;
  longMidAttempts: number;
  corner3Attempts: number;
  aboveBreak3Attempts: number;
  
  // Shot makes by zone
  rimMakes: number;
  shortMidMakes: number;
  longMidMakes: number;
  corner3Makes: number;
  aboveBreak3Makes: number;
  
  // Total FGA for validation
  totalFga: number;
}

export interface ShotZoneAnalytics {
  // Attempt distribution (percentage of total FGA)
  rimAttRate: number;
  shortMidAttRate: number;
  longMidAttRate: number;
  corner3AttRate: number;
  aboveBreak3AttRate: number;
  
  // Efficiency by zone (FG%)
  rimFgPct: number;
  shortMidFgPct: number;
  longMidFgPct: number;
  corner3FgPct: number;
  aboveBreak3FgPct: number;
  
  // Expected eFG% (weighted average)
  expectedEfg: number;
  
  // Shot quality index (0-100, higher = better shot selection)
  shotQualityIndex: number;
  
  // Play style tags
  styleProfile: {
    isRimCentric: boolean;      // >35% rim attempts
    isThreeHeavy: boolean;       // >40% 3PA
    isMidRangeHeavy: boolean;    // >25% mid-range
    isModern: boolean;           // Low mid-range, high rim+3
  };
}

/**
 * Calculate shot attempt rates by zone
 */
export function calculateAttemptrRates(data: ShotZoneData): Record<string, number> {
  if (data.totalFga === 0) {
    return {
      rimAttRate: 0,
      shortMidAttRate: 0,
      longMidAttRate: 0,
      corner3AttRate: 0,
      aboveBreak3AttRate: 0,
    };
  }
  
  return {
    rimAttRate: (data.rimAttempts / data.totalFga) * 100,
    shortMidAttRate: (data.shortMidAttempts / data.totalFga) * 100,
    longMidAttRate: (data.longMidAttempts / data.totalFga) * 100,
    corner3AttRate: (data.corner3Attempts / data.totalFga) * 100,
    aboveBreak3AttRate: (data.aboveBreak3Attempts / data.totalFga) * 100,
  };
}

/**
 * Calculate FG% by zone
 */
export function calculateZoneFgPct(data: ShotZoneData): Record<string, number> {
  const calculate = (makes: number, attempts: number): number => {
    if (attempts === 0) return 0;
    return (makes / attempts) * 100;
  };
  
  return {
    rimFgPct: calculate(data.rimMakes, data.rimAttempts),
    shortMidFgPct: calculate(data.shortMidMakes, data.shortMidAttempts),
    longMidFgPct: calculate(data.longMidMakes, data.longMidAttempts),
    corner3FgPct: calculate(data.corner3Makes, data.corner3Attempts),
    aboveBreak3FgPct: calculate(data.aboveBreak3Makes, data.aboveBreak3Attempts),
  };
}

/**
 * Calculate expected eFG% based on shot distribution
 * Weights each zone's efficiency by attempt rate
 */
export function calculateExpectedEfg(
  attemptRates: Record<string, number>,
  zoneFgPct: Record<string, number>
): number {
  // 3-pointers are worth 1.5x in eFG% calculation
  const expectedEfg = 
    (attemptRates.rimAttRate / 100) * zoneFgPct.rimFgPct +
    (attemptRates.shortMidAttRate / 100) * zoneFgPct.shortMidFgPct +
    (attemptRates.longMidAttRate / 100) * zoneFgPct.longMidFgPct +
    (attemptRates.corner3AttRate / 100) * zoneFgPct.corner3FgPct * 1.5 +
    (attemptRates.aboveBreak3AttRate / 100) * zoneFgPct.aboveBreak3FgPct * 1.5;
  
  return expectedEfg;
}

/**
 * Calculate shot quality index
 * Rewards rim attempts and 3-pointers, penalizes mid-range
 */
export function calculateShotQualityIndex(
  attemptRates: Record<string, number>
): number {
  const rimWeight = 1.0;        // Best shots
  const corner3Weight = 0.95;   // Very good shots
  const aboveBreak3Weight = 0.9; // Good shots
  const shortMidWeight = 0.5;   // Okay shots
  const longMidWeight = 0.3;    // Poor shots
  
  const weightedQuality = 
    (attemptRates.rimAttRate * rimWeight) +
    (attemptRates.corner3AttRate * corner3Weight) +
    (attemptRates.aboveBreak3AttRate * aboveBreak3Weight) +
    (attemptRates.shortMidAttRate * shortMidWeight) +
    (attemptRates.longMidAttRate * longMidWeight);
  
  return Math.min(100, weightedQuality);
}

/**
 * Determine play style profile based on shot distribution
 */
export function determineStyleProfile(attemptRates: Record<string, number>): {
  isRimCentric: boolean;
  isThreeHeavy: boolean;
  isMidRangeHeavy: boolean;
  isModern: boolean;
} {
  const total3PA = attemptRates.corner3AttRate + attemptRates.aboveBreak3AttRate;
  const totalMidRange = attemptRates.shortMidAttRate + attemptRates.longMidAttRate;
  
  return {
    isRimCentric: attemptRates.rimAttRate > 35,
    isThreeHeavy: total3PA > 40,
    isMidRangeHeavy: totalMidRange > 25,
    isModern: totalMidRange < 20 && (attemptRates.rimAttRate + total3PA) > 70,
  };
}

/**
 * Analyze all shot zone metrics
 */
export function analyzeShotZones(data: ShotZoneData): ShotZoneAnalytics {
  const attemptRates = calculateAttemptrRates(data);
  const zoneFgPct = calculateZoneFgPct(data);
  const expectedEfg = calculateExpectedEfg(attemptRates, zoneFgPct);
  const shotQualityIndex = calculateShotQualityIndex(attemptRates);
  const styleProfile = determineStyleProfile(attemptRates);
  
  return {
    rimAttRate: attemptRates.rimAttRate,
    shortMidAttRate: attemptRates.shortMidAttRate,
    longMidAttRate: attemptRates.longMidAttRate,
    corner3AttRate: attemptRates.corner3AttRate,
    aboveBreak3AttRate: attemptRates.aboveBreak3AttRate,
    
    rimFgPct: zoneFgPct.rimFgPct,
    shortMidFgPct: zoneFgPct.shortMidFgPct,
    longMidFgPct: zoneFgPct.longMidFgPct,
    corner3FgPct: zoneFgPct.corner3FgPct,
    aboveBreak3FgPct: zoneFgPct.aboveBreak3FgPct,
    
    expectedEfg,
    shotQualityIndex,
    styleProfile,
  };
}

/**
 * Compare two teams' shot zone profiles
 */
export function compareShotZones(
  teamA: ShotZoneAnalytics,
  teamB: ShotZoneAnalytics
): {
  qualityDiff: number;
  expectedEfgDiff: number;
  matchupInsights: string[];
} {
  const qualityDiff = teamA.shotQualityIndex - teamB.shotQualityIndex;
  const expectedEfgDiff = teamA.expectedEfg - teamB.expectedEfg;
  
  const insights: string[] = [];
  
  // Rim attack advantage
  if (Math.abs(teamA.rimAttRate - teamB.rimAttRate) > 10) {
    const leader = teamA.rimAttRate > teamB.rimAttRate ? "Team A" : "Team B";
    const rate = Math.max(teamA.rimAttRate, teamB.rimAttRate).toFixed(1);
    insights.push(`${leader} attacks rim more frequently (${rate}% FGA at rim)`);
  }
  
  // 3-point volume
  const teamA3PA = teamA.corner3AttRate + teamA.aboveBreak3AttRate;
  const teamB3PA = teamB.corner3AttRate + teamB.aboveBreak3AttRate;
  if (Math.abs(teamA3PA - teamB3PA) > 15) {
    const leader = teamA3PA > teamB3PA ? "Team A" : "Team B";
    const rate = Math.max(teamA3PA, teamB3PA).toFixed(1);
    insights.push(`${leader} relies heavily on 3-pointers (${rate}% FGA from deep)`);
  }
  
  // Mid-range reliance
  const teamAMid = teamA.shortMidAttRate + teamA.longMidAttRate;
  const teamBMid = teamB.shortMidAttRate + teamB.longMidAttRate;
  if (teamAMid > 25) {
    insights.push(`Team A leans on mid-range (${teamAMid.toFixed(1)}% FGA)`);
  }
  if (teamBMid > 25) {
    insights.push(`Team B leans on mid-range (${teamBMid.toFixed(1)}% FGA)`);
  }
  
  // Modern vs traditional
  if (teamA.styleProfile.isModern && !teamB.styleProfile.isModern) {
    insights.push("Team A plays modern analytics-driven style (rim + 3s)");
  } else if (!teamA.styleProfile.isModern && teamB.styleProfile.isModern) {
    insights.push("Team B plays modern analytics-driven style (rim + 3s)");
  }
  
  return {
    qualityDiff,
    expectedEfgDiff,
    matchupInsights: insights,
  };
}

/**
 * Parse ESPN shot chart data into zone format
 * Note: ESPN doesn't always provide zone breakdowns, so this may use heuristics
 */
export function parseESPNShotChart(espnData: any): ShotZoneData | null {
  try {
    // ESPN shot chart structure varies by API endpoint
    // This is a placeholder that would need real ESPN data structure
    
    // If ESPN provides zone-based stats:
    if (espnData.shotZones && Array.isArray(espnData.shotZones)) {
      const data: ShotZoneData = {
        rimAttempts: 0,
        shortMidAttempts: 0,
        longMidAttempts: 0,
        corner3Attempts: 0,
        aboveBreak3Attempts: 0,
        rimMakes: 0,
        shortMidMakes: 0,
        longMidMakes: 0,
        corner3Makes: 0,
        aboveBreak3Makes: 0,
        totalFga: 0,
      };
      
      // Map ESPN zones to our zones
      espnData.shotZones.forEach((zone: any) => {
        const zoneName = zone.name?.toLowerCase() || "";
        const makes = parseInt(zone.makes || "0");
        const attempts = parseInt(zone.attempts || "0");
        
        if (zoneName.includes("rim") || zoneName.includes("paint restricted")) {
          data.rimAttempts += attempts;
          data.rimMakes += makes;
        } else if (zoneName.includes("short mid") || zoneName.includes("paint non-ra")) {
          data.shortMidAttempts += attempts;
          data.shortMidMakes += makes;
        } else if (zoneName.includes("long mid") || zoneName.includes("mid-range")) {
          data.longMidAttempts += attempts;
          data.longMidMakes += makes;
        } else if (zoneName.includes("corner 3")) {
          data.corner3Attempts += attempts;
          data.corner3Makes += makes;
        } else if (zoneName.includes("3") || zoneName.includes("above")) {
          data.aboveBreak3Attempts += attempts;
          data.aboveBreak3Makes += makes;
        }
        
        data.totalFga += attempts;
      });
      
      return data;
    }
    
    // Fallback: estimate from basic box score
    // Use league averages as rough estimate
    return null;
    
  } catch (error) {
    console.error("[SHOT-ZONE] Error parsing ESPN shot chart:", error);
    return null;
  }
}

/**
 * Estimate shot zones from basic box score (when detailed data unavailable)
 * Uses NBA league average distributions as baseline
 */
export function estimateShotZones(
  fga: number,
  threePA: number,
  fgPct: number,
  threePct: number
): ShotZoneData {
  // NBA league average zone distributions (2023-24 season)
  const avgRimRate = 0.30;       // 30% at rim
  const avgShortMidRate = 0.12;  // 12% short mid
  const avgLongMidRate = 0.10;   // 10% long mid
  const avgCorner3Rate = 0.08;   // 8% corner 3
  const avgAboveBreak3Rate = 0.40; // 40% above-break 3
  
  const twoPA = fga - threePA;
  
  // Distribute 2PA among rim and mid-range zones
  const rimAttempts = Math.round(fga * avgRimRate);
  const shortMidAttempts = Math.round(fga * avgShortMidRate);
  const longMidAttempts = Math.round(fga * avgLongMidRate);
  
  // Distribute 3PA between corners and wings/top
  const corner3Attempts = Math.round(threePA * 0.20); // ~20% of 3PA from corners
  const aboveBreak3Attempts = threePA - corner3Attempts;
  
  // Estimate makes using provided FG%
  const rimMakes = Math.round(rimAttempts * 0.65);      // Rim typically ~65%
  const shortMidMakes = Math.round(shortMidAttempts * 0.42); // Short mid ~42%
  const longMidMakes = Math.round(longMidAttempts * 0.38);   // Long mid ~38%
  const corner3Makes = Math.round(corner3Attempts * (threePct / 100));
  const aboveBreak3Makes = Math.round(aboveBreak3Attempts * (threePct / 100));
  
  return {
    rimAttempts,
    shortMidAttempts,
    longMidAttempts,
    corner3Attempts,
    aboveBreak3Attempts,
    rimMakes,
    shortMidMakes,
    longMidMakes,
    corner3Makes,
    aboveBreak3Makes,
    totalFga: fga,
  };
}
