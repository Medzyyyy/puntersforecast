import { db } from "./db";
import { users } from "@shared/schema";
import { 
  normalizeRank, 
  calculateRank, 
  getStarsNeededForCurrentRank, 
  RANK_THRESHOLDS,
  getRankTier,
  getProphetThreshold,
  getBaseRank
} from "@shared/ranks";
import { eq, sql } from "drizzle-orm";

/**
 * Migration script to convert existing users from total stars to within-tier stars
 * Run this once to update all users to the new star reset system
 * 
 * This migration:
 * 1. Treats current user.stars as total career stars
 * 2. Calculates correct rank based on total stars
 * 3. Calculates within-tier stars for that rank
 * 4. Updates user.stars to within-tier value
 * 5. Sets totalCareerStars to original total
 */
export async function migrateStarsToWithinTier() {
  console.log("[MIGRATION] Starting star reset system migration...");
  
  try {
    const allUsers = await db.select().from(users);
    console.log(`[MIGRATION] Found ${allUsers.length} users to migrate`);
    
    let migrated = 0;
    let skipped = 0;
    
    for (const user of allUsers) {
      try {
        const totalStars = user.stars || 0;
        const totalCareerStars = user.totalCareerStars || 0;
        
        // Skip if already migrated (totalCareerStars > 0 means already processed)
        if (totalCareerStars > 0) {
          skipped++;
          continue;
        }
        
        // Calculate correct rank based on total stars
        const correctRank = calculateRank(totalStars);
        const baseRank = getBaseRank(correctRank);
        
        // Calculate within-tier stars
        let withinTierStars = 0;
        
        if (baseRank === "Prophet") {
          const tier = getRankTier(correctRank);
          const threshold = getProphetThreshold(tier);
          withinTierStars = totalStars - threshold;
        } else {
          const threshold = RANK_THRESHOLDS[correctRank] || 0;
          withinTierStars = totalStars - threshold;
        }
        
        // Ensure within-tier stars is within valid range
        const maxStars = getStarsNeededForCurrentRank(correctRank);
        withinTierStars = Math.max(0, Math.min(withinTierStars, maxStars - 1));
        
        // Update user
        await db.update(users)
          .set({
            rank: correctRank,
            stars: withinTierStars,
            totalCareerStars: totalStars, // Preserve original total
            updatedAt: new Date(),
          })
          .where(eq(users.id, user.id));
        
        migrated++;
        console.log(`[MIGRATION] User ${user.id}: ${totalStars}★ → ${correctRank} with ${withinTierStars}★/${maxStars}★`);
      } catch (error) {
        console.error(`[MIGRATION] Error migrating user ${user.id}:`, error);
      }
    }
    
    console.log(`[MIGRATION] ✅ Migration complete: ${migrated} users migrated, ${skipped} skipped`);
    return { migrated, skipped };
  } catch (error) {
    console.error("[MIGRATION] Fatal error during migration:", error);
    throw error;
  }
}

// Run migration if called directly (ESM-compatible)
import { fileURLToPath } from 'url';
import { resolve } from 'path';

const isMainModule = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMainModule) {
  console.log("[MIGRATION] Running migration as main module...");
  migrateStarsToWithinTier()
    .then(async ({ migrated, skipped }) => {
      console.log(`[MIGRATION] Final stats: ${migrated} migrated, ${skipped} skipped`);
      
      // Verification: Check for any users with totalCareerStars = 0
      const unmigrated = await db.select().from(users).where(sql`${users.totalCareerStars} = 0`);
      if (unmigrated.length > 0) {
        console.warn(`[MIGRATION] ⚠️ Warning: ${unmigrated.length} users still have totalCareerStars = 0`);
      } else {
        console.log("[MIGRATION] ✅ All users successfully migrated!");
      }
      
      process.exit(0);
    })
    .catch((error) => {
      console.error("[MIGRATION] Fatal error:", error);
      process.exit(1);
    });
}
