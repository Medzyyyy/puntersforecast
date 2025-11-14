import { db } from "./db";
import { users, pointsLedger } from "@shared/schema";
import { eq, sql } from "drizzle-orm";

/**
 * Backfill total_career_stars from pointsLedger
 * Run this once to populate the column for existing users
 */
async function backfillCareerStars() {
  console.log("[BACKFILL] Starting total_career_stars backfill...");
  
  try {
    // Get all users with their total points from pointsLedger
    const userTotals = await db
      .select({
        userId: pointsLedger.userId,
        totalPoints: sql<number>`SUM(${pointsLedger.delta})`.as('totalPoints'),
      })
      .from(pointsLedger)
      .groupBy(pointsLedger.userId);
    
    console.log(`[BACKFILL] Found ${userTotals.length} users with point history`);
    
    let updated = 0;
    let skipped = 0;
    
    for (const userTotal of userTotals) {
      const totalPoints = Number(userTotal.totalPoints) || 0;
      
      // Only backfill if positive points (lifetime accumulation)
      if (totalPoints > 0) {
        await db
          .update(users)
          .set({ 
            totalCareerStars: totalPoints,
            // Also update earnedStars if it's 0
            earnedStars: sql`CASE WHEN ${users.earnedStars} = 0 THEN ${totalPoints} ELSE ${users.earnedStars} END`,
          })
          .where(eq(users.id, userTotal.userId));
        
        updated++;
        console.log(`[BACKFILL] Updated user ${userTotal.userId}: ${totalPoints}★`);
      } else {
        skipped++;
      }
    }
    
    console.log(`[BACKFILL] Complete! Updated ${updated} users, skipped ${skipped} users with 0 or negative points`);
    
    // Show the results
    const topUsers = await db
      .select({
        username: users.username,
        email: users.email,
        totalCareerStars: users.totalCareerStars,
      })
      .from(users)
      .orderBy(sql`${users.totalCareerStars} DESC NULLS LAST`)
      .limit(10);
    
    console.log("\n[BACKFILL] Top 10 users by total career stars:");
    topUsers.forEach((user, index) => {
      console.log(`  ${index + 1}. ${user.username || user.email}: ${user.totalCareerStars}★`);
    });
    
  } catch (error) {
    console.error("[BACKFILL] Error:", error);
    throw error;
  }
}

// Run the backfill
backfillCareerStars()
  .then(() => {
    console.log("\n[BACKFILL] Migration complete!");
    process.exit(0);
  })
  .catch((error) => {
    console.error("\n[BACKFILL] Migration failed:", error);
    process.exit(1);
  });
