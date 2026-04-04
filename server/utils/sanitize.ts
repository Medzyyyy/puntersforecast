import type { User } from "@shared/schema";

/**
 * Fields that are NEVER safe to send to any browser client under any circumstances.
 * These are secret/internal implementation details.
 */
type SecretField =
  | "password"
  | "stripeCustomerId"
  | "stripeSubscriptionId"
  | "referredBy"
  | "referralBonusClaimed";

/**
 * Additional internal flags that should not be exposed on public-facing responses.
 * Admin-only endpoints may still need these for user management purposes.
 */
type InternalFlag =
  | "isAdmin"
  | "isModerator"
  | "isSuperAdmin"
  | "bannedReason";

export type SafeUser = Omit<User, SecretField | InternalFlag>;
export type AdminSafeUser = Omit<User, SecretField>;

/**
 * Strip all sensitive fields from a user object before returning it in any
 * public-facing API response (leaderboards, follower lists, profiles, etc.)
 * Removes secrets AND internal role flags.
 */
export function sanitizeUser(user: User): SafeUser {
  const {
    password,
    stripeCustomerId,
    stripeSubscriptionId,
    referredBy,
    referralBonusClaimed,
    isAdmin,
    isModerator,
    isSuperAdmin,
    bannedReason,
    ...safe
  } = user;
  return safe;
}

/**
 * Strip secret fields from a user object before returning it in an
 * admin-facing API response. Keeps role flags visible to admins for
 * user management, but removes passwords and payment/internal IDs.
 */
export function sanitizeAdminUser(user: User): AdminSafeUser {
  const {
    password,
    stripeCustomerId,
    stripeSubscriptionId,
    referredBy,
    referralBonusClaimed,
    ...adminSafe
  } = user;
  return adminSafe;
}
