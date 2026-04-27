import { User } from "@shared/schema";
import type { Request, Response, NextFunction } from "express";
import { isPremiumLeague } from '../config/premium-leagues';

/**
 * Returns true if the given user has an active paid developer API key
 * (data or pro tier). Paying API customers get the consumer Pro Punter
 * subscription thrown in for free.
 */
export async function userHasPaidApiKey(userId: string | undefined | null, storage: any): Promise<boolean> {
  if (!userId) return false;
  try {
    const apiKey = await storage.getApiKeyByUserId(userId);
    if (!apiKey) return false;
    return apiKey.tier === 'data' || apiKey.tier === 'pro';
  } catch {
    return false;
  }
}

/**
 * Returns true if the user has an active or trialing subscription that has
 * not yet expired. A null/missing expiry counts as a lifetime subscription.
 */
export function hasActiveSubscription(user: User | null | undefined): boolean {
  if (!user) return false;
  const status = user.subscriptionStatus;
  if (status !== 'active' && status !== 'trialing') return false;
  if (!user.subscriptionExpiresAt) return true;
  return new Date(user.subscriptionExpiresAt).getTime() > Date.now();
}

/**
 * Check if a user can access premium league data.
 * Only premium subscribers, admins, super admins, and moderators can see premium leagues.
 * Guests and free users see nothing related to premium leagues.
 */
export function canAccessPremiumLeagues(user: User | null | undefined): boolean {
  if (!user) return false;
  return hasActiveSubscription(user) || !!user.isAdmin || !!user.isSuperAdmin || !!user.isModerator;
}

export { isPremiumLeague };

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
 * Express middleware to require premium access
 * Checks if the authenticated user has premium status
 */
export function requirePremium(storage: any) {
  return async (req: any, res: Response, next: NextFunction) => {
    const userId = req.session?.userId;
    
    if (!userId) {
      return res.status(401).json({ message: "Authentication required" });
    }
    
    try {
      const user = await storage.getUser(userId);
      
      if (!isPremiumUser(user)) {
        // Paying API customers (data/pro tier key) get Pro Punter access too.
        const hasPaidKey = await userHasPaidApiKey(userId, storage);
        if (!hasPaidKey) {
          return res.status(403).json({
            message: "Premium subscription required",
            upgradeUrl: "/subscribe"
          });
        }
      }

      next();
    } catch (error) {
      console.error("Error checking premium status:", error);
      return res.status(500).json({ message: "Failed to verify premium status" });
    }
  };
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
