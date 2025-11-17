import { db } from "../db";
import { users } from "@shared/schema";
import { eq } from "drizzle-orm";

/**
 * One-time script to make a user admin in production
 * Usage: npx tsx server/scripts/make-admin.ts <userId>
 */
async function makeAdmin() {
  const userId = process.argv[2];
  
  if (!userId) {
    console.error("❌ Usage: npx tsx server/scripts/make-admin.ts <userId>");
    console.error("   Example: npx tsx server/scripts/make-admin.ts 12326046");
    process.exit(1);
  }

  console.log(`[ADMIN] Making user ${userId} an admin...`);

  try {
    // Check if user exists
    const [user] = await db.select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      console.error(`❌ User ${userId} not found`);
      process.exit(1);
    }

    console.log(`[ADMIN] Found user: ${user.username}`);
    console.log(`[ADMIN] Current admin status: ${user.isAdmin}`);

    if (user.isAdmin) {
      console.log(`✅ User ${userId} is already an admin. Nothing to do.`);
      process.exit(0);
    }

    // Update user to admin
    await db.update(users)
      .set({ isAdmin: true })
      .where(eq(users.id, userId));

    console.log(`✅ Successfully promoted ${user.username} to admin!`);

  } catch (error) {
    console.error("❌ Error making user admin:", error);
    process.exit(1);
  }

  process.exit(0);
}

makeAdmin();
