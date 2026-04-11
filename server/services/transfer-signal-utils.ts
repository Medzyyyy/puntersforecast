/**
 * Pure utility functions for Transfermarkt transfer signal gating logic.
 *
 * Extracted from sportsApiService.ts so they can be independently tested
 * without database or network dependencies.
 *
 * Used by:
 *   - server/v1/services/sportsApiService.ts  (production signal generation)
 *   - server/services/__tests__/transfermarkt-signal.test.ts  (unit tests)
 */

/**
 * Compute squad value differential ratio: (home - away) / max(home, away).
 * Ranges [-1..+1]; positive means home squad is more valuable.
 */
export function computeSquadValueDiffRatio(homeVal: number, awayVal: number): number {
  const maxVal = Math.max(homeVal, awayVal);
  return maxVal > 0 ? (homeVal - awayVal) / maxVal : 0;
}

/**
 * Returns true when |ratio| > 0.40 (40% value gap threshold).
 */
export function isAboveValueThreshold(ratio: number | null): boolean {
  return ratio !== null && Math.abs(ratio) > 0.40;
}

/**
 * Derive signal direction from available evidence.
 *
 * Priority:
 *   1. If above value threshold → direction from ratio sign (positive = home edge)
 *   2. If only home had high-value departure → away holds stability edge
 *   3. If only away had high-value departure → home holds stability edge
 *   4. Both sides (or neither) → fall back to ratio sign (or 'home' if null)
 */
export function computeTransferSignalDirection(
  diffRatio: number | null,
  homeHasHighValueDep: boolean,
  awayHasHighValueDep: boolean,
  aboveValueThreshold: boolean,
): 'home' | 'away' {
  if (aboveValueThreshold) {
    return (diffRatio ?? 0) >= 0 ? 'home' : 'away';
  } else if (homeHasHighValueDep && !awayHasHighValueDep) {
    return 'away'; // away team benefits from home squad disruption
  } else if (awayHasHighValueDep && !homeHasHighValueDep) {
    return 'home'; // home team benefits from away squad disruption
  } else {
    // Both sides had qualifying departures, or neither — fall back to value diff
    return (diffRatio ?? 0) >= 0 ? 'home' : 'away';
  }
}

/**
 * Returns true when a transfer qualifies as a "high-value departure" signal:
 *   - player valuation >= €15M (inclusive; exact €15M counts)
 *   - transfer date within the last 45 days (transferDate >= cutoffDate, inclusive)
 *
 * Note: the threshold is >= €15M (inclusive), not > €15M. All call sites,
 * comments, and tests in this codebase should use "≥ €15M" or ">= €15M"
 * for consistency.
 */
export function isHighValueDeparture(
  valuationEur: number,
  transferDate: string,
  cutoffDate: string,
): boolean {
  return valuationEur >= 15_000_000 && transferDate >= cutoffDate;
}

/**
 * Returns the ISO date string for the 45-day lookback cutoff.
 */
export function getHighValueDepartureCutoff(): string {
  return new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
