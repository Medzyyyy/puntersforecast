/**
 * Feature Flag System
 * 
 * Controls which features are enabled in the application.
 * Use environment variables to override defaults.
 * 
 * Development: Flags default to FALSE for safety
 * Production: Must explicitly enable via environment variables
 */

export const featureFlags = {
  /**
   * Enable Bounty System
   * - Replaces daily challenges with user-choice bounties
   * - User picks 1 bounty per day from 4 options
   * - Completion awards power-ups
   * 
   * Set ENABLE_BOUNTIES=true to enable
   */
  ENABLE_BOUNTIES: process.env.ENABLE_BOUNTIES === 'true',

  /**
   * Enable V2 Scoring System
   * - Removes LOW/MEDIUM/HIGH confidence levels
   * - Adds simple AGREE/DISAGREE with AI
   * - Scoring: AGREE+correct = +1★, DISAGREE+correct = +2★, wrong = 0★
   * - Removes 6-win streak bonus
   * 
   * Set ENABLE_V2_SCORING=true to enable
   */
  ENABLE_V2_SCORING: process.env.ENABLE_V2_SCORING === 'true',
} as const;

/**
 * Helper function to check if a feature is enabled
 */
export function isFeatureEnabled(feature: keyof typeof featureFlags): boolean {
  return featureFlags[feature];
}

/**
 * Log feature flag status on startup
 */
export function logFeatureFlags() {
  console.log('[FEATURE FLAGS] Current status:');
  console.log(`  - ENABLE_BOUNTIES: ${featureFlags.ENABLE_BOUNTIES}`);
  console.log(`  - ENABLE_V2_SCORING: ${featureFlags.ENABLE_V2_SCORING}`);
}
