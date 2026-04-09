import { User } from "@shared/schema";
import type { Request, Response, NextFunction } from "express";
import { isPremiumLeague } from '../config/premium-leagues';

/**
 * Check if a user can access premium league data.
 * Only premium subscribers, admins, super admins, and moderators can see premium leagues.
 * Guests and free users see nothing related to premium leagues.
 */
export function canAccessPremiumLeagues(user: User | null | undefined): boolean {
  if (!user) return false;
  const hasPremium = user.subscriptionStatus === 'active' || user.subscriptionStatus === 'trialing';
  return hasPremium || !!user.isAdmin || !!user.isSuperAdmin || !!user.isModerator;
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
        return res.status(403).json({ 
          message: "Premium subscription required",
          upgradeUrl: "/subscribe"
        });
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
