import type { User } from "@shared/schema";
import { MAY_PROMO_END, MAY_PROMO_TIER, isMayPromoActive } from "@shared/promo";

export async function grantMayPromoIfEligible(
  user: User | null | undefined,
  storage: { updateUser: (id: string, data: Partial<User>) => Promise<User | undefined> },
): Promise<User | null> {
  if (!user) return null;
  if (!isMayPromoActive()) return null;
  if (!user.emailVerified) return null;

  const status = user.subscriptionStatus ?? "free";
  const tier = user.subscriptionTier ?? null;

  // If a Stripe subscription is linked at all, treat them as a paid customer
  // and never touch their subscription fields — even if status drift makes
  // them look 'free'.
  if (user.stripeSubscriptionId || user.stripeCustomerId) {
    return null;
  }

  if (status !== "free" && tier !== MAY_PROMO_TIER) {
    return null;
  }

  if (
    tier === MAY_PROMO_TIER &&
    status === "active" &&
    user.subscriptionExpiresAt &&
    new Date(user.subscriptionExpiresAt).getTime() === MAY_PROMO_END.getTime()
  ) {
    return null;
  }

  const updated = await storage.updateUser(user.id, {
    subscriptionStatus: "active",
    subscriptionTier: MAY_PROMO_TIER,
    subscriptionExpiresAt: MAY_PROMO_END,
  });

  console.log(`[PROMO] Granted ${MAY_PROMO_TIER} to user ${user.id}`);
  return updated ?? null;
}
