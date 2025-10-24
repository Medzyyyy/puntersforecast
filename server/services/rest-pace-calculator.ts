/**
 * Rest & Pace Calculator
 * Analyzes schedule congestion and expected game pace
 * 
 * Rest Factors:
 * - Back-to-back (B2B): Second game in consecutive days
 * - 3-in-4: Three games in four nights
 * - 4-in-6: Four games in six nights
 * - Rest advantage: Days off differential between teams
 * 
 * Pace Factors:
 * - Team pace tendencies
 * - Matchup pace (faster vs slower teams)
 * - Rest impact on pace (tired teams play slower)
 */

export interface RestSituation {
  restDays: number;              // Days since last game
  isBackToBack: boolean;         // Playing second night of B2B
  isThreeInFour: boolean;        // Part of 3-in-4 stretch
  isFourInSix: boolean;          // Part of 4-in-6 stretch
  gamesInLast7Days: number;      // Recent game load
  totalMinutesLast3Games: number; // Cumulative minutes (fatigue indicator)
}

export interface RestAnalysis {
  restScore: number;             // 0-100, higher = more rested
  fatigueIndex: number;          // 0-10, higher = more fatigued
  expectedImpact: number;        // -10 to +10 (impact on performance)
  restAdvantage: number;         // Relative to opponent (-10 to +10)
  warnings: string[];            // Schedule alerts
}

export interface PaceProjection {
  teamBasePace: number;          // Team's avg pace (possessions per 48)
  oppBasePace: number;           // Opponent's avg pace
  expectedPace: number;          // Projected game pace
  paceVariance: number;          // Expected variance (+/- possessions)
  isPaceUpGame: boolean;         // Expected to be faster than avg
  isPaceDownGame: boolean;       // Expected to be slower than avg
  factors: {
    restAdjustment: number;      // Pace change due to fatigue
    matchupAdjustment: number;   // Pace change due to styles
    situationAdjustment: number; // Other situational factors
  };
}

/**
 * Calculate rest score (0-100)
 * 100 = fully rested, 0 = severely fatigued
 */
export function calculateRestScore(rest: RestSituation): number {
  let score = 100;
  
  // Back-to-back penalty (significant)
  if (rest.isBackToBack) {
    score -= 25;
  }
  
  // 3-in-4 penalty (moderate)
  if (rest.isThreeInFour) {
    score -= 15;
  }
  
  // 4-in-6 penalty (mild but cumulative)
  if (rest.isFourInSix) {
    score -= 10;
  }
  
  // Recent game load penalty
  if (rest.gamesInLast7Days >= 5) {
    score -= 15; // Heavy load
  } else if (rest.gamesInLast7Days >= 4) {
    score -= 10; // Above average
  }
  
  // Rest days bonus (more than 2 days)
  if (rest.restDays >= 3) {
    score += 10; // Well rested
  } else if (rest.restDays === 2) {
    score += 5; // Normal rest
  }
  
  return Math.max(0, Math.min(100, score));
}

/**
 * Calculate fatigue index (0-10)
 * Higher = more fatigued
 */
export function calculateFatigueIndex(rest: RestSituation): number {
  let fatigue = 0;
  
  // Back-to-back adds significant fatigue
  if (rest.isBackToBack) {
    fatigue += 3;
  }
  
  // Dense schedule adds fatigue
  if (rest.isThreeInFour) {
    fatigue += 2;
  }
  if (rest.isFourInSix) {
    fatigue += 1;
  }
  
  // Recent game load
  if (rest.gamesInLast7Days >= 5) {
    fatigue += 2;
  } else if (rest.gamesInLast7Days >= 4) {
    fatigue += 1;
  }
  
  // Minutes load (if available)
  if (rest.totalMinutesLast3Games > 720) {
    // 720 minutes = 240 per game avg (very heavy)
    fatigue += 2;
  } else if (rest.totalMinutesLast3Games > 600) {
    fatigue += 1;
  }
  
  return Math.min(10, fatigue);
}

/**
 * Calculate expected performance impact from rest
 * Returns adjustment to net rating (-10 to +10)
 */
export function calculateRestImpact(rest: RestSituation): number {
  const fatigueIndex = calculateFatigueIndex(rest);
  
  // Fatigue has diminishing returns on performance
  // First few points of fatigue matter more
  let impact = 0;
  
  if (fatigueIndex >= 7) {
    impact = -8; // Severe fatigue
  } else if (fatigueIndex >= 5) {
    impact = -5; // High fatigue
  } else if (fatigueIndex >= 3) {
    impact = -3; // Moderate fatigue
  } else if (fatigueIndex >= 1) {
    impact = -1; // Mild fatigue
  }
  
  // Well-rested bonus
  if (rest.restDays >= 3 && fatigueIndex === 0) {
    impact = +2; // Fresh legs bonus
  }
  
  return impact;
}

/**
 * Analyze rest situation and generate insights
 */
export function analyzeRest(rest: RestSituation): RestAnalysis {
  const restScore = calculateRestScore(rest);
  const fatigueIndex = calculateFatigueIndex(rest);
  const expectedImpact = calculateRestImpact(rest);
  
  const warnings: string[] = [];
  
  // Generate warnings for concerning rest situations
  if (rest.isBackToBack) {
    warnings.push("Playing on zero days rest (back-to-back)");
  }
  
  if (rest.isThreeInFour) {
    warnings.push("Third game in four nights (schedule congestion)");
  }
  
  if (rest.isFourInSix) {
    warnings.push("Fourth game in six nights (heavy schedule)");
  }
  
  if (rest.gamesInLast7Days >= 5) {
    warnings.push(`Played ${rest.gamesInLast7Days} games in last 7 days (fatigue risk)`);
  }
  
  if (rest.restDays >= 4) {
    warnings.push(`${rest.restDays} days rest (possible rust factor)`);
  }
  
  return {
    restScore,
    fatigueIndex,
    expectedImpact,
    restAdvantage: 0, // Set by compareRest function
    warnings,
  };
}

/**
 * Compare rest situations between two teams
 */
export function compareRest(
  homeRest: RestSituation,
  awayRest: RestSituation
): {
  homeAnalysis: RestAnalysis;
  awayAnalysis: RestAnalysis;
  advantage: "HOME" | "AWAY" | "NEUTRAL";
  impactDifferential: number;
  insights: string[];
} {
  const homeAnalysis = analyzeRest(homeRest);
  const awayAnalysis = analyzeRest(awayRest);
  
  const impactDifferential = homeAnalysis.expectedImpact - awayAnalysis.expectedImpact;
  
  // Set relative rest advantages
  homeAnalysis.restAdvantage = impactDifferential;
  awayAnalysis.restAdvantage = -impactDifferential;
  
  let advantage: "HOME" | "AWAY" | "NEUTRAL" = "NEUTRAL";
  if (impactDifferential >= 3) {
    advantage = "HOME";
  } else if (impactDifferential <= -3) {
    advantage = "AWAY";
  }
  
  const insights: string[] = [];
  
  // Schedule mismatch insights
  if (homeRest.isBackToBack && !awayRest.isBackToBack) {
    insights.push("Home on B2B while away is rested (major rest disadvantage)");
  } else if (!homeRest.isBackToBack && awayRest.isBackToBack) {
    insights.push("Away on B2B while home is rested (major rest advantage)");
  }
  
  if (Math.abs(homeRest.restDays - awayRest.restDays) >= 2) {
    const moreRested = homeRest.restDays > awayRest.restDays ? "Home" : "Away";
    const daysDiff = Math.abs(homeRest.restDays - awayRest.restDays);
    insights.push(`${moreRested} has ${daysDiff} extra days rest`);
  }
  
  // Fatigue differential
  const fatigueDiff = Math.abs(homeAnalysis.fatigueIndex - awayAnalysis.fatigueIndex);
  if (fatigueDiff >= 3) {
    const moreFatigued = homeAnalysis.fatigueIndex > awayAnalysis.fatigueIndex ? "Home" : "Away";
    insights.push(`${moreFatigued} significantly more fatigued (schedule wear)`);
  }
  
  return {
    homeAnalysis,
    awayAnalysis,
    advantage,
    impactDifferential,
    insights,
  };
}

/**
 * Project expected game pace
 */
export function projectGamePace(
  teamBasePace: number,
  oppBasePace: number,
  teamRest: RestSituation,
  oppRest: RestSituation
): PaceProjection {
  // Average of both team paces (they control pace together)
  let expectedPace = (teamBasePace + oppBasePace) / 2;
  
  // Rest adjustment (fatigue slows pace)
  const teamFatigue = calculateFatigueIndex(teamRest);
  const oppFatigue = calculateFatigueIndex(oppRest);
  const avgFatigue = (teamFatigue + oppFatigue) / 2;
  
  const restAdjustment = -avgFatigue * 0.5; // Each fatigue point slows pace by 0.5
  expectedPace += restAdjustment;
  
  // Matchup adjustment (faster team pulls slower team up, slower pulls faster down)
  const paceDiff = Math.abs(teamBasePace - oppBasePace);
  const matchupAdjustment = paceDiff * 0.2; // Converge toward middle
  
  // If one team is significantly faster, game trends up slightly
  if (Math.max(teamBasePace, oppBasePace) > 102) {
    expectedPace += matchupAdjustment * 0.3;
  } else if (Math.min(teamBasePace, oppBasePace) < 96) {
    expectedPace -= matchupAdjustment * 0.3;
  }
  
  // Situational adjustment (B2B games tend to be slower)
  let situationAdjustment = 0;
  if (teamRest.isBackToBack || oppRest.isBackToBack) {
    situationAdjustment -= 2; // B2B games slower
  }
  expectedPace += situationAdjustment;
  
  // Pace variance (standard deviation)
  const paceVariance = 3 + (paceDiff * 0.1); // More variance when styles clash
  
  const leagueAvgPace = 99; // 2024-25 NBA average
  const isPaceUpGame = expectedPace > leagueAvgPace + 3;
  const isPaceDownGame = expectedPace < leagueAvgPace - 3;
  
  return {
    teamBasePace,
    oppBasePace,
    expectedPace: Math.max(90, Math.min(110, expectedPace)), // Realistic bounds
    paceVariance,
    isPaceUpGame,
    isPaceDownGame,
    factors: {
      restAdjustment,
      matchupAdjustment,
      situationAdjustment,
    },
  };
}

/**
 * Parse schedule data to determine rest situation
 */
export function calculateRestSituation(
  gameDate: Date,
  recentGames: { date: Date }[]
): RestSituation {
  if (recentGames.length === 0) {
    return {
      restDays: 7, // Assume well-rested if no history
      isBackToBack: false,
      isThreeInFour: false,
      isFourInSix: false,
      gamesInLast7Days: 0,
      totalMinutesLast3Games: 0,
    };
  }
  
  // Sort games by date (most recent first)
  const sortedGames = recentGames
    .map(g => g.date)
    .sort((a, b) => b.getTime() - a.getTime());
  
  const lastGame = sortedGames[0];
  const daysSinceLastGame = Math.floor(
    (gameDate.getTime() - lastGame.getTime()) / (1000 * 60 * 60 * 24)
  );
  
  // Check for back-to-back
  const isBackToBack = daysSinceLastGame === 1;
  
  // Check for 3-in-4
  const gamesInLast4Days = sortedGames.filter(d => 
    (gameDate.getTime() - d.getTime()) / (1000 * 60 * 60 * 24) <= 4
  ).length + 1; // +1 for current game
  const isThreeInFour = gamesInLast4Days >= 3;
  
  // Check for 4-in-6
  const gamesInLast6Days = sortedGames.filter(d =>
    (gameDate.getTime() - d.getTime()) / (1000 * 60 * 60 * 24) <= 6
  ).length + 1;
  const isFourInSix = gamesInLast6Days >= 4;
  
  // Games in last 7 days
  const gamesInLast7Days = sortedGames.filter(d =>
    (gameDate.getTime() - d.getTime()) / (1000 * 60 * 60 * 24) <= 7
  ).length;
  
  return {
    restDays: daysSinceLastGame,
    isBackToBack,
    isThreeInFour,
    isFourInSix,
    gamesInLast7Days,
    totalMinutesLast3Games: 0, // Would need player minute data
  };
}
