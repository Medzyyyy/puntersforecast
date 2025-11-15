import { db } from "./db";
import { users, dailyGold, predictions, matches } from "@shared/schema";
import type { InsertDailyGold } from "@shared/schema";
import { eq, desc } from "drizzle-orm";

/**
 * Creates mock gold lottery winners and predictions for testing
 * Run with: npx tsx server/create-gold-mocks.ts
 */
async function createGoldMocks() {
  console.log("🎯 Creating mock gold predictions...\n");

  try {
    // Get all users
    const allUsers = await db.select().from(users).orderBy(desc(users.createdAt));
    
    if (allUsers.length === 0) {
      console.error("❌ No users found. Please create some users first.");
      return;
    }

    console.log(`Found ${allUsers.length} users`);

    // Get some matches to attach gold predictions to
    const availableMatches = await db
      .select()
      .from(matches)
      .where(eq(matches.status, "SCHEDULED"))
      .limit(5);

    if (availableMatches.length === 0) {
      console.error("❌ No scheduled matches found. Please create some matches first.");
      return;
    }

    console.log(`Found ${availableMatches.length} scheduled matches\n`);

    // Create gold winners for the past 5 days
    const goldsCreated: Array<{claimed: boolean}> = [];
    let createdCount = 0;
    
    for (let i = 0; i < Math.min(5, allUsers.length); i++) {
      const daysAgo = i;
      const goldDate = new Date();
      goldDate.setDate(goldDate.getDate() - daysAgo);
      goldDate.setHours(0, 0, 0, 0);

      const user = allUsers[i];
      const match = availableMatches[i % availableMatches.length];

      // Check if gold already exists for this date
      const existing = await db
        .select()
        .from(dailyGold)
        .where(eq(dailyGold.goldDate, goldDate));

      if (existing.length > 0) {
        console.log(`⏭️  Gold already exists for ${goldDate.toISOString().split('T')[0]}`);
        continue;
      }

      // First 3 created entries are claimed
      const shouldClaim = createdCount < 3;

      // Create gold entry
      const goldData: InsertDailyGold = {
        goldDate: goldDate,
        winnerId: user.id,
        claimed: shouldClaim,
        claimedAt: shouldClaim ? new Date(goldDate.getTime() + 1000 * 60 * 60 * 2) : null, // Claimed 2 hours later
        claimedMatchId: shouldClaim ? match.id : null,
      };

      await db.insert(dailyGold).values(goldData);
      goldsCreated.push({claimed: shouldClaim});
      createdCount++;

      console.log(`✅ Created gold for ${goldDate.toISOString().split('T')[0]}`);
      console.log(`   Winner: ${user.username} (${user.id})`);
      console.log(`   Claimed: ${goldData.claimed ? 'Yes' : 'No'}`);
      if (goldData.claimed) {
        console.log(`   Match: ${match.homeTeamId} vs ${match.awayTeamId}`);
      }
      console.log();
    }

    console.log(`\n🎉 Created ${goldsCreated.length} gold lottery entries!`);
    console.log("\n📝 Summary:");
    console.log(`   - ${goldsCreated.filter(g => g.claimed).length} claimed (with predictions)`);
    console.log(`   - ${goldsCreated.filter(g => !g.claimed).length} unclaimed (pending)`);
    console.log("\n💡 To view gold predictions:");
    console.log("   1. Visit the home page while logged in as one of the winners");
    console.log("   2. Look for the [ GOLD ] 3 stars! badge on predictions");
    console.log("   3. Check the daily challenges section for gold lottery info\n");

  } catch (error) {
    console.error("❌ Error creating gold mocks:", error);
    throw error;
  } finally {
    process.exit(0);
  }
}

// Run the script
createGoldMocks();
