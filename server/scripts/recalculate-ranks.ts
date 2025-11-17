import { db } from "../db";
import { users } from "@shared/schema";
import { 
  calculateRank, 
  getBaseRank, 
  getRankTier, 
  getProphetThreshold,
  getStarsNeededForCurrentRank,
  RANK_THRESHOLDS
} from "@shared/ranks";
import { sql } from "drizzle-orm";

/**
 * Recalculates all user ranks based on their current totalCareerStars
 * This script updates the rank progression to the new system with Prophet I at 3000★
 */
export async function recalculateAllRanks() {
  console.log("[RANK MIGRATION] Starting rank recalculation for all users...");
  
  try {
    // Fetch all users with their current stars
    const allUsers = await db.select({
      id: users.id,
      username: users.username,
      totalCareerStars: users.totalCareerStars,
      currentRank: users.rank,
    }).from(users);

    console.log(`[RANK MIGRATION] Found ${allUsers.length} users to update`);

    let updatedCount = 0;
    let unchangedCount = 0;

    // Process each user
    for (const user of allUsers) {
      const stars = user.totalCareerStars || 0;
      
      // Calculate new rank using the updated progression system
      const newRank = calculateRank(stars);
      const baseRank = getBaseRank(newRank);
      
      // Calculate within-tier stars
      let withinTierStars = 0;
      
      if (baseRank === "Prophet") {
        const tier = getRankTier(newRank);
        const threshold = getProphetThreshold(tier);
        withinTierStars = stars - threshold;
      } else {
        const threshold = RANK_THRESHOLDS[newRank] || 0;
        withinTierStars = stars - threshold;
      }
      
      // Ensure within-tier stars is within valid range
      const maxStars = getStarsNeededForCurrentRank(newRank);
      withinTierStars = Math.max(0, Math.min(withinTierStars, maxStars - 1));

      // Update the user's rank if it changed
      if (newRank !== user.currentRank) {
        await db.update(users)
          .set({
            rank: newRank,
            stars: withinTierStars,
          })
          .where(sql`${users.id} = ${user.id}`);

        console.log(`[RANK MIGRATION] Updated ${user.username}: ${user.currentRank} → ${newRank} (${stars}★)`);
        updatedCount++;
      } else {
        // Even if rank didn't change, update stars within tier to ensure accuracy
        await db.update(users)
          .set({
            stars: withinTierStars,
          })
          .where(sql`${users.id} = ${user.id}`);
        unchangedCount++;
      }
    }

    console.log(`[RANK MIGRATION] ✅ Migration complete!`);
    console.log(`[RANK MIGRATION] - Updated ranks: ${updatedCount}`);
    console.log(`[RANK MIGRATION] - Unchanged ranks: ${unchangedCount}`);
    console.log(`[RANK MIGRATION] - Total processed: ${allUsers.length}`);

  } catch (error) {
    console.error("[RANK MIGRATION] ❌ Error during migration:", error);
    throw error;
  }
}

// Only run standalone if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  recalculateAllRanks()
    .then(() => {
      console.log("[RANK MIGRATION] Script completed successfully");
      process.exit(0);
    })
    .catch((error) => {
      console.error("[RANK MIGRATION] Script failed:", error);
      process.exit(1);
    });
}
