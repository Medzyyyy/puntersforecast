import type { User } from "@shared/schema";

type SensitiveField =
  | "password"
  | "stripeCustomerId"
  | "stripeSubscriptionId"
  | "bannedReason"
  | "referredBy"
  | "referralBonusClaimed"
  | "isAdmin"
  | "isModerator"
  | "isSuperAdmin";

export type SafeUser = Omit<User, SensitiveField>;

export function sanitizeUser(user: User): SafeUser {
  const {
    password,
    stripeCustomerId,
    stripeSubscriptionId,
    bannedReason,
    referredBy,
    referralBonusClaimed,
    isAdmin,
    isModerator,
    isSuperAdmin,
    ...safe
  } = user;
  return safe;
}
