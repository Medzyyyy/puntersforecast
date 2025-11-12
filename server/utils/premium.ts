import { User } from "@shared/schema";

/**
 * Check if a user has premium access
 * Returns true if:
 * 1. User is an admin (admins get all premium features)
 * 2. User has an active subscription that hasn't expired
 */
export function isPremiumUser(user: User | null | undefined): boolean {
  if (!user) return false;
  
  // Admins always have premium access
  if (user.isAdmin) return true;
  
  // Check subscription status
  if (user.subscriptionStatus !== "active") return false;
  
  // If no expiration date, it's a lifetime subscription
  if (!user.subscriptionExpiresAt) return true;
  
  // Check if subscription hasn't expired
  const now = new Date();
  const expiresAt = new Date(user.subscriptionExpiresAt);
  
  return expiresAt > now;
}

/**
 * Check if a user is an admin
 */
export function isAdmin(user: User | null | undefined): boolean {
  return user?.isAdmin === true;
}

/**
 * Check if a user is banned
 */
export function isBanned(user: User | null | undefined): boolean {
  return user?.isBanned === true;
}
