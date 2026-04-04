import type { User } from "@shared/schema";

const SENSITIVE_FIELDS: (keyof User)[] = [
  "password",
  "stripeCustomerId",
  "stripeSubscriptionId",
  "bannedReason",
  "referredBy",
  "referralBonusClaimed",
];

export function sanitizeUser<T extends Partial<User>>(user: T): Omit<T, typeof SENSITIVE_FIELDS[number]> {
  const result = { ...user } as any;
  for (const field of SENSITIVE_FIELDS) {
    delete result[field];
  }
  return result;
}
