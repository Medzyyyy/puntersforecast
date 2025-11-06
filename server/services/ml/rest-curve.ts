/**
 * Non-linear rest advantage calculation
 * 
 * Replaces the linear rest calculation with a more accurate curve that reflects
 * how teams actually perform based on days of rest:
 * 
 * - B2B (0 days): -6 points (exhaustion)
 * - 1 day: -2 points (still tired)
 * - 2-3 days: 0 points (optimal recovery window)
 * - 4-5 days: +2 points (well-rested but not rusty)
 * - 6+ days: 0 points (rust factor kicks in)
 */

/**
 * Calculate rest points for a single team based on days since last game
 */
function restPointsForTeam(daysSinceLastGame: number): number {
  if (daysSinceLastGame <= 0) return -6;      // Back-to-back (0 days)
  if (daysSinceLastGame === 1) return -2;     // 1 day rest (tired)
  if (daysSinceLastGame === 2 || daysSinceLastGame === 3) return 0; // Optimal window
  if (daysSinceLastGame === 4 || daysSinceLastGame === 5) return 2; // Fresh but not rusty
  return 0;                                    // 6+ days → rust/neutral
}

/**
 * Calculate rest advantage differential between home and away teams
 * Returns advantage in points for the HOME team
 * 
 * @param daysSinceHome - Days since home team's last game
 * @param daysSinceAway - Days since away team's last game
 * @returns Rest advantage for home team (-12 to +8 typical range)
 */
export function calculateRestAdvantage(daysSinceHome: number, daysSinceAway: number): number {
  const homeRestPoints = restPointsForTeam(daysSinceHome);
  const awayRestPoints = restPointsForTeam(daysSinceAway);
  
  return homeRestPoints - awayRestPoints;
}
