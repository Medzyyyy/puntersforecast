import { db } from "../server/db";
import { users } from "../shared/schema";
import { eq } from "drizzle-orm";
import {
  MAY_PROMO_END,
  MAY_PROMO_TIER,
  isMayPromoActive,
} from "../shared/promo";

async function main() {
  if (!isMayPromoActive()) {
    console.log("Promo is no longer active — nothing to do.");
    return;
  }

  const allVerified = await db
    .select()
    .from(users)
    .where(eq(users.emailVerified, true));

  console.log(`Found ${allVerified.length} verified users.`);

  let granted = 0;
  let skipped = 0;
  let alreadyOnPromo = 0;
  let paidSubscribers = 0;

  for (const u of allVerified) {
    const status = u.subscriptionStatus ?? "free";
    const tier = u.subscriptionTier ?? null;

    if (u.stripeSubscriptionId || u.stripeCustomerId) {
      paidSubscribers++;
      skipped++;
      continue;
    }

    if (status !== "free" && tier !== MAY_PROMO_TIER) {
      paidSubscribers++;
      skipped++;
      continue;
    }

    if (
      tier === MAY_PROMO_TIER &&
      status === "active" &&
      u.subscriptionExpiresAt &&
      new Date(u.subscriptionExpiresAt).getTime() === MAY_PROMO_END.getTime()
    ) {
      alreadyOnPromo++;
      skipped++;
      continue;
    }

    await db
      .update(users)
      .set({
        subscriptionStatus: "active",
        subscriptionTier: MAY_PROMO_TIER,
        subscriptionExpiresAt: MAY_PROMO_END,
      })
      .where(eq(users.id, u.id));
    granted++;
  }

  console.log(`Backfill complete.`);
  console.log(`  Granted promo:      ${granted}`);
  console.log(`  Already on promo:   ${alreadyOnPromo}`);
  console.log(`  Paid subscribers:   ${paidSubscribers}`);
  console.log(`  Total skipped:      ${skipped}`);
  process.exit(0);
}

main().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
