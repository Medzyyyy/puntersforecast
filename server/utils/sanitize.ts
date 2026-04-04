import type { User } from "@shared/schema";

/**
 * Explicit allowlist of fields safe to include in PUBLIC-facing API responses.
 * Intentionally excludes: password, stripeCustomerId, stripeSubscriptionId,
 * referredBy, referralBonusClaimed, isAdmin, isModerator, isSuperAdmin, bannedReason.
 *
 * Using an explicit Pick allowlist (not Omit) so that any new sensitive fields
 * added to the User schema are automatically excluded until explicitly opted in.
 */
export type SafeUser = Pick<
  User,
  | "id"
  | "email"
  | "firstName"
  | "lastName"
  | "profileImageUrl"
  | "username"
  | "rank"
  | "stars"
  | "bestStreak"
  | "currentStreak"
  | "losingStreak"
  | "streakProtectionsUsedToday"
  | "lastPowerUpReset"
  | "emailVerified"
  | "country"
  | "emailNotifications"
  | "notifyRankUp"
  | "notifyAchievement"
  | "notifyMatchStart"
  | "notifyFollowerPick"
  | "lastBountyCompletionDate"
  | "lastBountyDateKey"
  | "subscriptionStatus"
  | "subscriptionTier"
  | "subscriptionExpiresAt"
  | "isBanned"
  | "bannedAt"
  | "currentWeeklyChampion"
  | "currentMonthlyChampion"
  | "referralCode"
  | "createdAt"
  | "updatedAt"
>;

/**
 * Role string computed from internal boolean flags.
 * Returned instead of raw isAdmin/isModerator/isSuperAdmin booleans.
 */
export type UserRole = "superadmin" | "admin" | "moderator" | "user";

function computeRole(user: User): UserRole {
  if (user.isSuperAdmin) return "superadmin";
  if (user.isAdmin) return "admin";
  if (user.isModerator) return "moderator";
  return "user";
}

/**
 * Admin-facing user shape: SafeUser fields + computed role string + bannedReason.
 * Boolean auth flags (isAdmin/isModerator/isSuperAdmin) are NOT included;
 * clients derive them from the `role` field.
 * bannedReason is included because admin user-management UI needs it for moderation.
 */
export type AdminUserView = SafeUser & {
  role: UserRole;
  bannedReason: string | null;
};

/**
 * Returns a safe public representation of a user.
 * Strips all secrets AND internal role flags.
 * Use for any endpoint accessible to non-admin users.
 */
export function sanitizeUser(user: User): SafeUser {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    profileImageUrl: user.profileImageUrl,
    username: user.username,
    rank: user.rank,
    stars: user.stars,
    bestStreak: user.bestStreak,
    currentStreak: user.currentStreak,
    losingStreak: user.losingStreak,
    streakProtectionsUsedToday: user.streakProtectionsUsedToday,
    lastPowerUpReset: user.lastPowerUpReset,
    emailVerified: user.emailVerified,
    country: user.country,
    emailNotifications: user.emailNotifications,
    notifyRankUp: user.notifyRankUp,
    notifyAchievement: user.notifyAchievement,
    notifyMatchStart: user.notifyMatchStart,
    notifyFollowerPick: user.notifyFollowerPick,
    lastBountyCompletionDate: user.lastBountyCompletionDate,
    lastBountyDateKey: user.lastBountyDateKey,
    subscriptionStatus: user.subscriptionStatus,
    subscriptionTier: user.subscriptionTier,
    subscriptionExpiresAt: user.subscriptionExpiresAt,
    isBanned: user.isBanned,
    bannedAt: user.bannedAt,
    currentWeeklyChampion: user.currentWeeklyChampion,
    currentMonthlyChampion: user.currentMonthlyChampion,
    referralCode: user.referralCode,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

/**
 * Returns an admin-safe representation of a user for admin-tool API endpoints.
 * Exposes a computed `role` string and `bannedReason` for user management visibility.
 * Raw boolean flags (isAdmin/isModerator/isSuperAdmin) are intentionally excluded;
 * admin UI derives them from the `role` field.
 * Still excludes all secret fields (password, Stripe IDs, referral internals).
 */
export function sanitizeAdminUser(user: User): AdminUserView {
  return {
    ...sanitizeUser(user),
    role: computeRole(user),
    bannedReason: user.bannedReason ?? null,
  };
}
