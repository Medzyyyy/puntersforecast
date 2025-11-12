import type { Request, Response, NextFunction } from "express";
import { isPremiumUser, isAdmin, isBanned } from "../utils/premium";
import { storage } from "../storage";

/**
 * Middleware to require premium access
 * Checks if user is admin OR has active subscription
 */
export async function requirePremium(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: "Authentication required" });
  }
  
  const sessionUser = req.user as any;
  const userId = sessionUser.claims?.sub;
  
  if (!userId) {
    return res.status(401).json({ error: "Invalid session" });
  }
  
  const user = await storage.getUser(userId);
  
  if (!user) {
    return res.status(401).json({ error: "User not found" });
  }
  
  if (isBanned(user)) {
    return res.status(403).json({ error: "Account suspended" });
  }
  
  if (!isPremiumUser(user)) {
    return res.status(403).json({ 
      error: "Premium subscription required",
      upgradeUrl: "/pricing"
    });
  }
  
  next();
}

/**
 * Middleware to require admin access
 */
export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: "Authentication required" });
  }
  
  const sessionUser = req.user as any;
  const userId = sessionUser.claims?.sub;
  
  if (!userId) {
    return res.status(401).json({ error: "Invalid session" });
  }
  
  const user = await storage.getUser(userId);
  
  if (!user) {
    return res.status(401).json({ error: "User not found" });
  }
  
  if (!isAdmin(user)) {
    return res.status(403).json({ error: "Admin access required" });
  }
  
  next();
}
