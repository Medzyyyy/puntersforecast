/**
 * Bayesian Reliability Scoring for Team Memories
 * 
 * Prevents small-sample overfitting by using Bayesian smoothing.
 * Formula: (validated + α) / (validated + invalidated + α + β)
 * 
 * Where α = 2 (prior validated count) and β = 2 (prior invalidated count)
 * This represents a prior belief of "2-2" performance before any real data.
 */

/**
 * Calculate Bayesian reliability score for a team memory
 * 
 * @param timesValidated - Number of times the pattern proved correct
 * @param timesInvalidated - Number of times the pattern failed
 * @returns Reliability score between 0 and 1
 * 
 * Examples:
 * - 0 validated, 0 invalidated → 0.50 (no data, neutral)
 * - 10 validated, 0 invalidated → 0.83 (strong but smoothed)
 * - 2 validated, 2 invalidated → 0.50 (inconclusive)
 * - 20 validated, 5 invalidated → 0.76 (reliable with enough data)
 */
export function calculateBayesianReliability(
  timesValidated: number,
  timesInvalidated: number
): number {
  const alpha = 2.0; // Prior validated count
  const beta = 2.0;  // Prior invalidated count
  
  const reliability = (timesValidated + alpha) / (timesValidated + timesInvalidated + alpha + beta);
  
  return reliability;
}

/**
 * Calculate recency-decayed memory signal for a team
 * Uses exponential decay with a half-life of ~21 days
 * 
 * @param memories - Array of team memories with validation counts and last validation dates
 * @returns Aggregated signal strength considering reliability and recency
 */
export function calculateMemorySignal(memories: Array<{
  timesValidated: number;
  timesInvalidated: number;
  lastValidatedAt: Date | null;
  memoryType: 'strength' | 'weakness';
  category: string;
}>): {
  strengthSignal: number;
  weaknessSignal: number;
  byCategory: Record<string, { strength: number; weakness: number }>;
} {
  const byCategory: Record<string, { strength: number; weakness: number }> = {};
  let strengthSignal = 0;
  let weaknessSignal = 0;
  
  const now = Date.now();
  
  for (const memory of memories) {
    // Calculate Bayesian reliability
    const reliability = calculateBayesianReliability(
      memory.timesValidated,
      memory.timesInvalidated
    );
    
    // Calculate recency decay (exponential with 21-day characteristic time)
    let recencyFactor = 1.0;
    if (memory.lastValidatedAt) {
      const daysSinceValidation = (now - memory.lastValidatedAt.getTime()) / (1000 * 60 * 60 * 24);
      recencyFactor = Math.exp(-daysSinceValidation / 21.0);
    } else {
      // Never validated = heavily penalize
      recencyFactor = 0.1;
    }
    
    // Combined signal = reliability × recency
    const signal = reliability * recencyFactor;
    
    // Initialize category if needed
    const cat = memory.category || 'uncategorized';
    if (!byCategory[cat]) {
      byCategory[cat] = { strength: 0, weakness: 0 };
    }
    
    // Accumulate by type
    if (memory.memoryType === 'strength') {
      byCategory[cat].strength += signal;
      strengthSignal += signal;
    } else {
      byCategory[cat].weakness += signal;
      weaknessSignal += signal;
    }
  }
  
  return { strengthSignal, weaknessSignal, byCategory };
}

/**
 * Calculate confidence multiplier based on sample size
 * Small samples get heavily penalized to prevent overfitting
 * 
 * @param totalTests - Total number of validations + invalidations
 * @returns Multiplier between 0.5 and 1.0
 */
export function calculateSampleSizeMultiplier(totalTests: number): number {
  if (totalTests >= 20) return 1.0;   // Full confidence with 20+ tests
  if (totalTests >= 10) return 0.95;  // High confidence with 10-19 tests
  if (totalTests >= 5) return 0.85;   // Moderate confidence with 5-9 tests
  if (totalTests >= 3) return 0.70;   // Low confidence with 3-4 tests
  return 0.50;                         // Very low confidence with <3 tests
}
