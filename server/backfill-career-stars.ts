import { db } from './db';
import { users, pointsLedger } from '../shared/schema';
import { eq, sql } from 'drizzle-orm';

/**
 * One-time script to backfill totalCareerStars for all users
 * Run this once to fix the all-time leaderboard showing zeros
 */
async function backfillCareerStars() {
  console.log('[BACKFILL] Starting totalCareerStars backfill...');
  
  try {
    // Get all users
    const allUsers = await db.select({ id: users.id }).from(users);
    console.log(`[BACKFILL] Found ${allUsers.length} users to process`);
    
    let updated = 0;
    for (const user of allUsers) {
      // Calculate total stars from points ledger
      const result = await db
        .select({
          totalStars: sql<number>`COALESCE(SUM(${pointsLedger.delta}), 0)`.as('totalStars')
        })
        .from(pointsLedger)
        .where(eq(pointsLedger.userId, user.id));
      
      const totalStars = result[0]?.totalStars || 0;
      
      // Update user's totalCareerStars
      await db
        .update(users)
        .set({ totalCareerStars: totalStars })
        .where(eq(users.id, user.id));
      
      updated++;
      
      if (updated % 10 === 0) {
        console.log(`[BACKFILL] Processed ${updated}/${allUsers.length} users...`);
      }
    }
    
    console.log(`[BACKFILL] ✅ Successfully backfilled totalCareerStars for ${updated} users`);
    process.exit(0);
  } catch (error) {
    console.error('[BACKFILL] ❌ Error during backfill:', error);
    process.exit(1);
  }
}

backfillCareerStars();
