import type { Express } from "express";
import { isAuthenticated } from "./custom-auth";
import { storage } from "./storage";
import { sanitizeUser, sanitizeAdminUser } from "./utils/sanitize";
import { z } from "zod";
import { db } from "./db";
import { messages, matches, users, adminActionLog, socialPosts, communityPosts, picks, contentReports, threads, threadParticipants, teams, grading, predictions, spreadPredictions, ingestionRuns } from "@shared/schema";
import { eq, isNotNull, desc, sql, and, gte, lte, lt, isNull, inArray } from "drizzle-orm";
import crypto from "crypto";
import { API_KEY_STORE, createApiKey, revokeApiKey, updateApiKeyTier, updateApiKeyAllowedSports, resetApiKeyUsage, getApiKeyStore } from "./v1/middleware/apiKey";
import { getCacheStats, clearAllCache, clearSportCache, setStaleMode } from "./v1/utils/cache";
import * as cacheModule from "./v1/utils/cache";
import { getErrorLog, getErrorStats } from "./v1/utils/errorLog";
import { getAllSports, toggleSport, getActiveSports } from "./v1/config/sports";

/**
 * Fire-and-forget helper — logs an admin/mod action to the audit log.
 * Never throws; failures are silently swallowed.
 */
export async function logAdminAction(opts: {
  performedBy: string;
  actionType: string;
  targetUserId?: string;
  detail?: string;
}): Promise<void> {
  try {
    await db.insert(adminActionLog).values({
      performedBy: opts.performedBy,
      actionType: opts.actionType,
      targetUserId: opts.targetUserId ?? null,
      detail: opts.detail ?? null,
    });
  } catch (err) {
    console.error("[audit] Failed to log admin action:", err);
  }
}

async function requireAdmin(req: any, res: any, next: any) {
  const userId = req.session?.userId;
  if (!userId) return res.status(401).json({ error: "Authentication required" });
  const user = await storage.getUser(userId);
  if (!user) return res.status(401).json({ error: "User not found" });
  if (!user.isAdmin) return res.status(403).json({ error: "Admin access required" });
  req.adminUser = user;
  next();
}

async function requireSuperAdmin(req: any, res: any, next: any) {
  const userId = req.session?.userId;
  if (!userId) return res.status(401).json({ error: "Authentication required" });
  const user = await storage.getUser(userId);
  if (!user) return res.status(401).json({ error: "User not found" });
  if (!user.isSuperAdmin) return res.status(403).json({ error: "Super admin access required" });
  req.adminUser = user;
  next();
}

async function requireAdminOrModerator(req: any, res: any, next: any) {
  const userId = req.session?.userId;
  if (!userId) return res.status(401).json({ error: "Authentication required" });
  const user = await storage.getUser(userId);
  if (!user) return res.status(401).json({ error: "User not found" });
  if (!user.isAdmin && !user.isModerator) return res.status(403).json({ error: "Admin or moderator access required" });
  req.adminUser = user;
  next();
}

async function requireAnalyst(req: any, res: any, next: any) {
  const userId = req.session?.userId;
  if (!userId) return res.status(401).json({ error: "Authentication required" });
  const user = await storage.getUser(userId);
  if (!user) return res.status(401).json({ error: "User not found" });
  if (!user.isSuperAdmin && !user.isAdmin && !user.isAnalyst) return res.status(403).json({ error: "Analyst access required" });
  req.adminUser = user;
  next();
}

function generateInviteCode(): string {
  return crypto.randomBytes(4).toString('hex').toUpperCase(); // e.g. "A1B2C3D4"
}

/**
 * Returns true if the given user should be treated as a super admin.
 * Combines DB flag and optional SUPER_ADMIN_USER_ID env var as a safety net.
 */
function isSuperAdminTarget(user: { id: string; isSuperAdmin: boolean }): boolean {
  const envId = process.env.SUPER_ADMIN_USER_ID;
  return user.isSuperAdmin || (!!envId && user.id === envId);
}

export function registerAdminRoutes(app: Express) {
  registerV1AdminRoutes(app);

  /**
   * GET /api/admin/users - List all users with pagination and search
   */
  app.get("/api/admin/users", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const search = req.query.search as string | undefined;
      const page = parseInt(req.query.page as string) || 1;
      const limit = parseInt(req.query.limit as string) || 50;
      const offset = (page - 1) * limit;
      
      const rawUsers = await storage.getAllUsers({ search, limit, offset });
      const total = await storage.getUserCount(search);
      
      res.json({
        users: rawUsers.map(sanitizeAdminUser),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      });
    } catch (error) {
      console.error("Error fetching users:", error);
      res.status(500).json({ error: "Failed to fetch users" });
    }
  });
  
  /**
   * GET /api/admin/users/search - Search users (mod or admin)
   * NOTE: must be registered BEFORE /api/admin/users/:id to avoid Express route shadowing
   */
  app.get("/api/admin/users/search", isAuthenticated, requireAdminOrModerator, async (req: any, res) => {
    try {
      const query = (req.query.q as string) || "";
      if (!query || query.trim().length < 2) {
        return res.json([]);
      }
      const results = await storage.searchUsers(query.trim());
      res.json(results.map(sanitizeAdminUser));
    } catch (error) {
      console.error("Error searching users:", error);
      res.status(500).json({ error: "Failed to search users" });
    }
  });

  /**
   * GET /api/admin/users/:id - Get user details by ID
   */
  app.get("/api/admin/users/:id", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const user = await storage.getUser(id);
      
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      
      // Get user's pick stats
      const stats = await storage.getUserPickStats(id);
      
      res.json({
        ...sanitizeAdminUser(user),
        stats,
      });
    } catch (error) {
      console.error("Error fetching user:", error);
      res.status(500).json({ error: "Failed to fetch user" });
    }
  });
  
  /**
   * POST /api/admin/users/:id/grant-premium - Grant premium to user
   */
  app.post("/api/admin/users/:id/grant-premium", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      
      const schema = z.object({
        tier: z.enum(["pro", "premium"]).default("pro"),
        expiresAt: z.string().nullable(), // ISO date string or null for forever
      });
      
      const validated = schema.parse(req.body);
      
      const expiresAt = validated.expiresAt ? new Date(validated.expiresAt) : null;
      
      await storage.updateUserSubscription(id, {
        subscriptionStatus: "active",
        subscriptionTier: validated.tier,
        subscriptionExpiresAt: expiresAt,
      });

      logAdminAction({ performedBy: req.adminUser.id, actionType: "GRANT_PREMIUM", targetUserId: id, detail: `tier=${validated.tier} expires=${expiresAt?.toISOString() ?? "never"}` });
      
      const updatedUser = await storage.getUser(id);
      
      res.json({
        success: true,
        user: updatedUser ? sanitizeAdminUser(updatedUser) : null,
        message: expiresAt 
          ? `Premium granted until ${expiresAt.toISOString().split('T')[0]}`
          : "Lifetime premium granted",
      });
    } catch (error) {
      console.error("Error granting premium:", error);
      res.status(500).json({ error: "Failed to grant premium" });
    }
  });
  
  /**
   * POST /api/admin/users/:id/revoke-premium - Revoke premium from user
   */
  app.post("/api/admin/users/:id/revoke-premium", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      
      await storage.updateUserSubscription(id, {
        subscriptionStatus: "free",
        subscriptionTier: null,
        subscriptionExpiresAt: null,
      });

      logAdminAction({ performedBy: req.adminUser.id, actionType: "REVOKE_PREMIUM", targetUserId: id });
      
      const updatedUser = await storage.getUser(id);
      
      res.json({
        success: true,
        user: updatedUser ? sanitizeAdminUser(updatedUser) : null,
        message: "Premium revoked",
      });
    } catch (error) {
      console.error("Error revoking premium:", error);
      res.status(500).json({ error: "Failed to revoke premium" });
    }
  });
  
  /**
   * POST /api/admin/users/:id/ban - Ban a user (admin or moderator)
   */
  app.post("/api/admin/users/:id/ban", isAuthenticated, requireAdminOrModerator, async (req: any, res) => {
    try {
      const { id } = req.params;
      
      const schema = z.object({
        reason: z.string().min(1, "Ban reason is required"),
      });
      
      const validated = schema.parse(req.body);

      // Prevent banning super admin accounts or other admins/mods (mods can only ban regular users)
      const target = await storage.getUser(id);
      if (!target) return res.status(404).json({ error: "User not found" });
      if (isSuperAdminTarget(target)) return res.status(403).json({ error: "Cannot ban a super admin account" });
      if (!req.adminUser.isAdmin && (target.isAdmin || target.isModerator)) {
        return res.status(403).json({ error: "Moderators cannot ban admins or other moderators" });
      }

      await storage.banUser(id, validated.reason);
      logAdminAction({ performedBy: req.adminUser.id, actionType: "BAN_USER", targetUserId: id, detail: validated.reason });
      
      const updatedUser = await storage.getUser(id);
      
      res.json({
        success: true,
        user: updatedUser ? sanitizeAdminUser(updatedUser) : null,
        message: "User banned",
      });
    } catch (error) {
      console.error("Error banning user:", error);
      res.status(500).json({ error: "Failed to ban user" });
    }
  });
  
  /**
   * POST /api/admin/users/:id/unban - Unban a user (admin or moderator)
   */
  app.post("/api/admin/users/:id/unban", isAuthenticated, requireAdminOrModerator, async (req: any, res) => {
    try {
      const { id } = req.params;

      const target = await storage.getUser(id);
      if (!target) return res.status(404).json({ error: "User not found" });
      if (isSuperAdminTarget(target)) return res.status(403).json({ error: "Cannot modify a super admin account" });
      if (!req.adminUser.isAdmin && (target.isAdmin || target.isModerator)) {
        return res.status(403).json({ error: "Moderators cannot unban admins or other moderators" });
      }
      
      await storage.unbanUser(id);
      logAdminAction({ performedBy: req.adminUser.id, actionType: "UNBAN_USER", targetUserId: id });
      
      const updatedUser = await storage.getUser(id);
      
      res.json({
        success: true,
        user: updatedUser ? sanitizeAdminUser(updatedUser) : null,
        message: "User unbanned",
      });
    } catch (error) {
      console.error("Error unbanning user:", error);
      res.status(500).json({ error: "Failed to unban user" });
    }
  });
  
  /**
   * DELETE /api/admin/users/:id - Delete a user account (GDPR compliance) — super admin only
   */
  app.delete("/api/admin/users/:id", isAuthenticated, requireSuperAdmin, async (req, res) => {
    try {
      const { id } = req.params;

      // Prevent deleting super admin accounts (by DB flag or env-var safety net)
      const target = await storage.getUser(id);
      if (!target) return res.status(404).json({ error: "User not found" });
      if (isSuperAdminTarget(target)) return res.status(403).json({ error: "Cannot delete a super admin account" });

      await storage.deleteUser(id);
      logAdminAction({ performedBy: req.adminUser.id, actionType: "DELETE_USER", targetUserId: id, detail: `username=${target.username}` });

      res.json({
        success: true,
        message: "User account deleted",
      });
    } catch (error) {
      console.error("Error deleting user:", error);
      res.status(500).json({ error: "Failed to delete user" });
    }
  });
  
  /**
   * GET /api/admin/stats - Get system statistics
   */
  app.get("/api/admin/stats", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getAdminStats();
      
      res.json(stats);
    } catch (error) {
      console.error("Error fetching admin stats:", error);
      res.status(500).json({ error: "Failed to fetch stats" });
    }
  });

  /**
   * POST /api/admin/validate-ml - Manually trigger ML metrics calculation
   */
  app.post("/api/admin/validate-ml", isAuthenticated, requireAnalyst, async (req, res) => {
    try {
      const { computeDailyMetrics } = await import("./services/ml/metrics");
      const { trainAndSaveIsotonic } = await import("./services/ml/calibration");
      const { db } = await import("./db");
      const { modelPredictionsRaw } = await import("@shared/schema");
      const { sql } = await import("drizzle-orm");
      
      // Get unique (modelVersion, season, date) combinations from model_predictions_raw
      const combinations = await db
        .selectDistinct({
          modelVersion: modelPredictionsRaw.modelVersion,
          season: modelPredictionsRaw.season,
          date: sql<string>`DATE(${modelPredictionsRaw.createdAt})`,
        })
        .from(modelPredictionsRaw);
      
      let metricsComputed = 0;
      const versionsProcessed = new Set<string>();
      const seasonsProcessed = new Set<string>();
      
      // Compute metrics for each unique combination
      for (const combo of combinations) {
        await computeDailyMetrics(combo.modelVersion, combo.season, combo.date);
        metricsComputed++;
        versionsProcessed.add(combo.modelVersion);
        seasonsProcessed.add(combo.season);
      }
      
      // Train calibration for each season with enough samples
      let calibrationsTrained = 0;
      for (const season of Array.from(seasonsProcessed)) {
        for (const version of Array.from(versionsProcessed)) {
          const trained = await trainAndSaveIsotonic(version, season, 200);
          if (trained) calibrationsTrained++;
        }
      }
      
      res.json({
        success: true,
        metricsComputed,
        combinationsProcessed: combinations.length,
        modelVersions: Array.from(versionsProcessed),
        seasons: Array.from(seasonsProcessed),
        calibrationsTrained,
        message: `ML validation complete. Computed ${metricsComputed} metrics across ${versionsProcessed.size} model version(s) and ${seasonsProcessed.size} season(s).`,
      });
    } catch (error) {
      console.error("Error validating ML:", error);
      res.status(500).json({ error: "Failed to validate ML metrics" });
    }
  });
  
  /**
   * POST /api/admin/run-value-bet-analysis - Manually trigger value bet analysis
   */
  // Manually trigger the nightly data sync (rosters, injuries, prop projections,
  // score predictions backfill). Useful immediately after a deploy when the
  // production tables (player_impact, player_prop_predictions, score_predictions)
  // are empty and we don't want to wait until 00:00 UTC for the cron to run.
  app.post("/api/admin/run-nightly-data-sync", isAuthenticated, requireAdmin, async (_req, res) => {
    try {
      const { nightlyDataSync, backfillScorePredictionsFromSpread } = await import('./cron-jobs');
      // Kick off the sync in the background so the request doesn't time out —
      // the work takes minutes (boxscores + ESPN injury fetch per team + prop
      // projections per upcoming match).
      (async () => {
        try {
          console.log('[ADMIN] Manual nightly data sync triggered');
          await nightlyDataSync();
          await backfillScorePredictionsFromSpread();
          console.log('[ADMIN] Manual nightly data sync complete');
        } catch (err) {
          console.error('[ADMIN] Manual nightly data sync failed:', err);
        }
      })();
      res.json({
        success: true,
        message: 'Nightly data sync started in background. Check server logs for progress (typically 2-10 minutes).',
      });
    } catch (error) {
      console.error("Error triggering nightly data sync:", error);
      res.status(500).json({ error: "Failed to trigger nightly data sync" });
    }
  });

  app.post("/api/admin/run-value-bet-analysis", isAuthenticated, requireAnalyst, async (_req, res) => {
    try {
      const { analyzeValueBets } = await import('./services/betting-lab');
      await analyzeValueBets();
      
      const valueBets = await storage.getAllValueBets();
      const pendingBets = valueBets.filter(b => !b.outcome);
      
      res.json({
        success: true,
        message: `Value bet analysis complete. ${pendingBets.length} pending bets available.`,
        pendingBets: pendingBets.length,
      });
    } catch (error) {
      console.error("Error running value bet analysis:", error);
      res.status(500).json({ error: "Failed to run value bet analysis" });
    }
  });

  /**
   * PATCH /api/admin/users/:id/toggle-moderator - Toggle moderator role (super admin only)
   */
  app.patch("/api/admin/users/:id/toggle-moderator", isAuthenticated, requireSuperAdmin, async (req: any, res) => {
    try {
      const { id } = req.params;
      const user = await storage.getUser(id);
      if (!user) return res.status(404).json({ error: "User not found" });

      const grantingModerator = !user.isModerator;
      // Roles are mutually exclusive: granting moderator must clear analyst flag
      const updatePayload: { isModerator: boolean; isAnalyst?: boolean } = { isModerator: grantingModerator };
      if (grantingModerator && user.isAnalyst) {
        updatePayload.isAnalyst = false;
      }

      const updatedUser = await storage.updateUser(id, updatePayload);
      logAdminAction({ performedBy: req.adminUser.id, actionType: "TOGGLE_MODERATOR", targetUserId: id, detail: grantingModerator ? "granted" : "revoked" });

      res.json({
        success: true,
        user: updatedUser ? sanitizeAdminUser(updatedUser) : null,
        message: grantingModerator ? "Moderator role granted" : "Moderator role revoked",
      });
    } catch (error) {
      console.error("Error toggling moderator:", error);
      res.status(500).json({ error: "Failed to toggle moderator role" });
    }
  });

  /**
   * PATCH /api/admin/users/:id/toggle-analyst - Toggle analyst role (super admin only)
   * Normal admins must issue an invite code instead.
   */
  app.patch("/api/admin/users/:id/toggle-analyst", isAuthenticated, requireSuperAdmin, async (req: any, res) => {
    try {
      const callerUser = req.adminUser;

      const { id } = req.params;
      const user = await storage.getUser(id);
      if (!user) return res.status(404).json({ error: "User not found" });
      if (isSuperAdminTarget(user)) return res.status(403).json({ error: "Cannot modify a super admin account" });
      if (user.isAdmin) return res.status(403).json({ error: "Cannot assign analyst role to an admin" });

      const grantingAnalyst = !user.isAnalyst;
      // Roles are mutually exclusive: granting analyst must clear moderator flag
      const updatePayload: { isAnalyst: boolean; isModerator?: boolean } = { isAnalyst: grantingAnalyst };
      if (grantingAnalyst && user.isModerator) {
        updatePayload.isModerator = false;
      }

      const updatedUser = await storage.updateUser(id, updatePayload);
      logAdminAction({ performedBy: callerUser.id, actionType: "TOGGLE_ANALYST", targetUserId: id, detail: grantingAnalyst ? "granted" : "revoked" });

      res.json({
        success: true,
        user: updatedUser ? sanitizeAdminUser(updatedUser) : null,
        message: grantingAnalyst ? "Analyst role granted" : "Analyst role revoked",
      });
    } catch (error) {
      console.error("Error toggling analyst:", error);
      res.status(500).json({ error: "Failed to toggle analyst role" });
    }
  });

  /**
   * PATCH /api/admin/users/:id/role - Instantly set a user's role (super admin only).
   * Normal admins must use the invite-code flow instead.
   * Body: { role: 'admin' | 'moderator' | 'analyst' | 'user' }
   */
  app.patch("/api/admin/users/:id/role", isAuthenticated, requireSuperAdmin, async (req: any, res) => {
    try {
      const schema = z.object({ role: z.enum(['admin', 'moderator', 'analyst', 'user']) });
      const { role } = schema.parse(req.body);

      const { id } = req.params;
      const target = await storage.getUser(id);
      if (!target) return res.status(404).json({ error: "User not found" });
      if (isSuperAdminTarget(target)) return res.status(403).json({ error: "Cannot modify a super admin account" });

      // Roles are mutually exclusive — set the chosen one true, all others false.
      const updatePayload = {
        isAdmin: role === 'admin',
        isModerator: role === 'moderator',
        isAnalyst: role === 'analyst',
      };

      const updatedUser = await storage.updateUser(id, updatePayload);
      logAdminAction({
        performedBy: req.adminUser.id,
        actionType: "SET_ROLE",
        targetUserId: id,
        detail: `set to ${role}`,
      });

      res.json({
        success: true,
        user: updatedUser ? sanitizeAdminUser(updatedUser) : null,
        message: `Role set to ${role}`,
      });
    } catch (error: any) {
      if (error?.name === 'ZodError') {
        return res.status(400).json({ error: "Invalid role. Must be one of: admin, moderator, analyst, user" });
      }
      console.error("Error setting role:", error);
      res.status(500).json({ error: "Failed to set role" });
    }
  });

  /**
   * GET /api/admin/moderators - List all moderators
   */
  app.get("/api/admin/moderators", isAuthenticated, requireAdmin, async (_req, res) => {
    try {
      const allUsers = await storage.getAllUsers({ limit: 1000, offset: 0 });
      const moderators = allUsers.filter((u) => u.isModerator);
      res.json(moderators.map(sanitizeAdminUser));
    } catch (error) {
      console.error("Error fetching moderators:", error);
      res.status(500).json({ error: "Failed to fetch moderators" });
    }
  });

  /**
   * GET /api/admin/social-posts - Recent social posts for moderation
   * Accessible to admins and moderators
   */
  app.get("/api/admin/social-posts", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const user = await storage.getUser(userId);
      if (!user || (!user.isAdmin && !user.isModerator)) {
        return res.status(403).json({ error: "Admin or moderator access required" });
      }

      const posts = await db
        .select({
          id: socialPosts.id,
          authorId: socialPosts.authorId,
          username: socialPosts.username,
          realUsername: users.username,
          content: socialPosts.content,
          upvotes: socialPosts.upvotes,
          downvotes: socialPosts.downvotes,
          parentId: socialPosts.parentId,
          matchId: socialPosts.matchId,
          isAnonymous: socialPosts.isAnonymous,
          postAsRole: socialPosts.postAsRole,
          createdAt: socialPosts.createdAt,
          deletedAt: socialPosts.deletedAt,
          deletedBy: socialPosts.deletedBy,
          deletionReason: socialPosts.deletionReason,
        })
        .from(socialPosts)
        .leftJoin(users, eq(socialPosts.authorId, users.id))
        .where(sql`${socialPosts.parentId} IS NULL AND ${socialPosts.matchId} IS NULL`)
        .orderBy(desc(socialPosts.createdAt))
        .limit(50);

      res.json(posts);
    } catch (error) {
      console.error("Error fetching social posts for moderation:", error);
      res.status(500).json({ error: "Failed to fetch social posts" });
    }
  });

  /**
   * GET /api/admin/requests - All bulletin requests for moderation
   * Accessible to admins and moderators
   */
  app.get("/api/admin/requests", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const user = await storage.getUser(userId);
      if (!user || (!user.isAdmin && !user.isModerator)) {
        return res.status(403).json({ error: "Admin or moderator access required" });
      }

      const posts = await db.execute(sql`
        SELECT
          cp.id,
          cp.author_id AS "authorId",
          au.username AS "realUsername",
          cp.content,
          cp.is_anonymous AS "isAnonymous",
          cp.category,
          cp.status,
          cp.resolved_by AS "resolvedBy",
          cp.resolved_at AS "resolvedAt",
          ru.username AS "resolvedByUsername",
          cp.created_at AS "createdAt"
        FROM community_posts cp
        LEFT JOIN users au ON cp.author_id = au.id
        LEFT JOIN users ru ON cp.resolved_by = ru.id
        WHERE cp.deleted_at IS NULL
        ORDER BY cp.created_at DESC
        LIMIT 100
      `);

      res.json(posts.rows);
    } catch (error) {
      console.error("Error fetching bulletin requests for moderation:", error);
      res.status(500).json({ error: "Failed to fetch requests" });
    }
  });

  /**
   * GET /api/admin/match-chats - Matches with active chat threads for moderation
   * Accessible to admins and moderators
   */
  app.get("/api/admin/match-chats", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const user = await storage.getUser(userId);
      if (!user || (!user.isAdmin && !user.isModerator)) {
        return res.status(403).json({ error: "Admin or moderator access required" });
      }

      // Today = from 2 hours before midnight UTC (to catch late-night games) to next midnight UTC
      const todayStart = new Date();
      todayStart.setUTCHours(0, 0, 0, 0);
      const lookback = new Date(todayStart.getTime() - 2 * 60 * 60 * 1000); // 2h before today midnight
      const tomorrowEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000); // next midnight UTC

      const matchesWithChats = await db
        .select({
          id: matches.id,
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          league: matches.league,
          sport: matches.sport,
          startTime: matches.startTime,
          status: matches.status,
          roomThreadId: matches.roomThreadId,
          messageCount: sql<number>`(SELECT COUNT(*) FROM ${messages} WHERE thread_id = ${matches.roomThreadId})::int`,
          lastMessageAt: sql<string>`(SELECT MAX(created_at) FROM ${messages} WHERE thread_id = ${matches.roomThreadId})`,
        })
        .from(matches)
        .where(and(isNotNull(matches.roomThreadId), gte(matches.startTime, lookback), lt(matches.startTime, tomorrowEnd)))
        .orderBy(desc(sql`(SELECT MAX(created_at) FROM ${messages} WHERE thread_id = ${matches.roomThreadId})`))
        .limit(30);

      const enriched = await Promise.all(
        matchesWithChats.map(async (m) => {
          const homeTeam = await storage.getTeam(m.homeTeamId);
          const awayTeam = await storage.getTeam(m.awayTeamId);
          return { ...m, homeTeamName: homeTeam?.name || m.homeTeamId, awayTeamName: awayTeam?.name || m.awayTeamId };
        })
      );

      res.json(enriched);
    } catch (error) {
      console.error("Error fetching match chats:", error);
      res.status(500).json({ error: "Failed to fetch match chats" });
    }
  });

  /**
   * GET /api/admin/match-chats/:matchId/messages - Get messages for a match chat
   * Accessible to admins and moderators
   */
  app.get("/api/admin/match-chats/:matchId/messages", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const user = await storage.getUser(userId);
      if (!user || (!user.isAdmin && !user.isModerator)) {
        return res.status(403).json({ error: "Admin or moderator access required" });
      }

      const match = await storage.getMatch(req.params.matchId);
      if (!match || !match.roomThreadId) return res.json([]);

      const msgs = await storage.getThreadMessages(match.roomThreadId);
      const withUsers = await Promise.all(
        msgs.map(async (msg) => {
          const sender = msg.userId ? await storage.getUser(msg.userId) : null;
          return {
            ...msg,
            username: sender?.username || msg.guestUsername || "Unknown",
            displayName: sender?.displayName || null,
            isBanned: sender?.isBanned || false,
            senderId: sender?.id || null,
          };
        })
      );

      res.json(withUsers.reverse());
    } catch (error) {
      console.error("Error fetching chat messages:", error);
      res.status(500).json({ error: "Failed to fetch messages" });
    }
  });

  /**
   * DELETE /api/admin/messages/:id - Delete a chat message (admin or moderator)
   */
  app.delete("/api/admin/messages/:id", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const user = await storage.getUser(userId);
      if (!user || (!user.isAdmin && !user.isModerator)) {
        return res.status(403).json({ error: "Admin or moderator access required" });
      }

      await db.delete(messages).where(eq(messages.id, req.params.id));
      logAdminAction({ performedBy: userId, actionType: "DELETE_CHAT_MESSAGE", detail: `messageId=${req.params.id}` });
      res.json({ success: true, message: "Message deleted" });
    } catch (error) {
      console.error("Error deleting message:", error);
      res.status(500).json({ error: "Failed to delete message" });
    }
  });

  /**
   * GET /api/admin/projection-knowledge-base
   * Returns projection accuracy insights derived from all graded spread_predictions.
   * Shows league-level MAE/bias, top over/under-predicted teams, and 30-day vs prior trend.
   */
  app.get("/api/admin/projection-knowledge-base", isAuthenticated, requireAdmin, async (_req, res) => {
    try {
      const leagues = ['NBA', 'EPL', 'NFL', 'MLB'];

      // -- League-level summary --
      const leagueStatsRaw = await db.execute(sql`
        SELECT
          league,
          COUNT(*)::int AS n,
          AVG(ABS((predicted_home_score + predicted_away_score) - (actual_home_score + actual_away_score)))::float AS mae_total,
          AVG((predicted_home_score + predicted_away_score) - (actual_home_score + actual_away_score))::float AS avg_total_bias,
          AVG(ABS(predicted_home_score - actual_home_score))::float AS mae_home,
          AVG(ABS(predicted_away_score - actual_away_score))::float AS mae_away
        FROM spread_predictions
        WHERE spread_result IS NOT NULL
          AND actual_home_score IS NOT NULL
          AND actual_away_score IS NOT NULL
        GROUP BY league
        ORDER BY league
      `);

      const leagueStats = (leagueStatsRaw.rows as any[]).map(r => ({
        league: r.league,
        n: r.n,
        maeTotal: parseFloat(r.mae_total) || 0,
        avgTotalBias: parseFloat(r.avg_total_bias) || 0,
        maeHome: parseFloat(r.mae_home) || 0,
        maeAway: parseFloat(r.mae_away) || 0,
      }));

      // -- 30-day trend vs prior 30 days --
      const trendRaw = await db.execute(sql`
        SELECT
          league,
          SUM(CASE WHEN created_at >= NOW() - INTERVAL '30 days' THEN 1 ELSE 0 END)::int AS n_recent,
          AVG(CASE WHEN created_at >= NOW() - INTERVAL '30 days'
            THEN ABS((predicted_home_score + predicted_away_score) - (actual_home_score + actual_away_score))
          END)::float AS mae_recent,
          AVG(CASE WHEN created_at >= NOW() - INTERVAL '30 days'
            THEN (predicted_home_score + predicted_away_score) - (actual_home_score + actual_away_score)
          END)::float AS bias_recent,
          SUM(CASE WHEN created_at < NOW() - INTERVAL '30 days' AND created_at >= NOW() - INTERVAL '60 days' THEN 1 ELSE 0 END)::int AS n_prior,
          AVG(CASE WHEN created_at < NOW() - INTERVAL '30 days' AND created_at >= NOW() - INTERVAL '60 days'
            THEN ABS((predicted_home_score + predicted_away_score) - (actual_home_score + actual_away_score))
          END)::float AS mae_prior,
          AVG(CASE WHEN created_at < NOW() - INTERVAL '30 days' AND created_at >= NOW() - INTERVAL '60 days'
            THEN (predicted_home_score + predicted_away_score) - (actual_home_score + actual_away_score)
          END)::float AS bias_prior
        FROM spread_predictions
        WHERE spread_result IS NOT NULL
          AND actual_home_score IS NOT NULL
          AND actual_away_score IS NOT NULL
        GROUP BY league
        ORDER BY league
      `);

      const trendStats = (trendRaw.rows as any[]).map(r => ({
        league: r.league,
        recent: { n: r.n_recent, mae: parseFloat(r.mae_recent) || 0, bias: parseFloat(r.bias_recent) || 0 },
        prior: { n: r.n_prior, mae: parseFloat(r.mae_prior) || 0, bias: parseFloat(r.bias_prior) || 0 },
      }));

      // -- Top over/under-predicted teams per league (min 3 graded games) --
      const teamBiasRaw = await db.execute(sql`
        SELECT
          league,
          team_id,
          team_name,
          sample_count,
          avg_total_bias,
          avg_home_bias,
          avg_away_bias,
          mae_home,
          mae_away
        FROM team_score_bias
        WHERE sample_count >= 3
        ORDER BY league, avg_total_bias ASC
      `);

      const teamBiasRows = (teamBiasRaw.rows as any[]).map(r => ({
        league: r.league,
        teamId: r.team_id,
        teamName: r.team_name,
        n: parseInt(r.sample_count),
        avgTotalBias: parseFloat(r.avg_total_bias) || 0,
        avgHomeBias: parseFloat(r.avg_home_bias) || null,
        avgAwayBias: parseFloat(r.avg_away_bias) || null,
        maeHome: parseFloat(r.mae_home) || null,
        maeAway: parseFloat(r.mae_away) || null,
      }));

      // Group by league: top 5 under-predicted (most negative bias) and top 5 over-predicted
      const teamBiasByLeague: Record<string, { underPredicted: any[]; overPredicted: any[] }> = {};
      for (const lg of leagues) {
        const rows = teamBiasRows.filter(r => r.league === lg);
        // Sort ascending (most negative = under-predicted) and descending (most positive = over-predicted)
        const sorted = [...rows].sort((a, b) => a.avgTotalBias - b.avgTotalBias);
        teamBiasByLeague[lg] = {
          underPredicted: sorted.slice(0, 5),
          overPredicted: sorted.slice(-5).reverse(),
        };
      }

      res.json({
        leagueStats,
        trendStats,
        teamBiasByLeague,
        generatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error("Error fetching projection knowledge base:", error);
      res.status(500).json({ error: "Failed to fetch projection knowledge base" });
    }
  });

  // ─── Role Hierarchy ──────────────────────────────────────────────────────

  /**
   * GET /api/admin/role-hierarchy — returns all admins and mods with their roles (admin only)
   * Note: isSuperAdmin is deliberately excluded — it is a backend-only enforcement flag.
   */
  app.get("/api/admin/role-hierarchy", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const allPrivileged = await db
        .select({
          id: users.id,
          username: users.username,
          isSuperAdmin: users.isSuperAdmin,
          isAdmin: users.isAdmin,
          isAnalyst: users.isAnalyst,
          isModerator: users.isModerator,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(
          sql`${users.isAdmin} = true OR ${users.isModerator} = true OR ${users.isAnalyst} = true`
        )
        .orderBy(desc(users.isAdmin), desc(users.isAnalyst), desc(users.isModerator), users.username);

      const staff = allPrivileged.map(({ isSuperAdmin, isAdmin, isAnalyst, isModerator, ...rest }) => ({
        ...rest,
        role: isSuperAdmin ? "superadmin" : isAdmin ? "admin" : isAnalyst ? "analyst" : "moderator",
      }));

      res.json({ staff });
    } catch (error) {
      console.error("Error fetching role hierarchy:", error);
      res.status(500).json({ error: "Failed to fetch role hierarchy" });
    }
  });

  // ─── Invite Code Routes ──────────────────────────────────────────────────

  /**
   * POST /api/admin/invite-codes - Generate invite code for a user (super admin for admin role, admin for moderator)
   */
  app.post("/api/admin/invite-codes", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      const schema = z.object({
        userId: z.string().min(1),
        role: z.enum(["admin", "moderator"]),
      });
      const { userId, role } = schema.parse(req.body);
      const callerUser = req.adminUser;

      // Only super admins can generate admin invite codes
      if (role === "admin" && !callerUser.isSuperAdmin) {
        return res.status(403).json({ error: "Only super admins can generate admin invite codes" });
      }

      const target = await storage.getUser(userId);
      if (!target) return res.status(404).json({ error: "Target user not found" });

      // Revoke any existing active code for this user+role
      const existing = await storage.getRoleInviteCodeByUser(userId);
      if (existing) await storage.revokeRoleInviteCode(existing.id);

      const code = generateInviteCode();
      const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48h

      const invite = await storage.createRoleInviteCode({
        code,
        role,
        assignedToUserId: userId,
        createdBy: callerUser.id,
        expiresAt,
      });

      logAdminAction({ performedBy: callerUser.id, actionType: "GENERATE_INVITE_CODE", targetUserId: userId, detail: `role=${role} code=${code}` });
      res.json({ success: true, invite });
    } catch (error) {
      console.error("Error generating invite code:", error);
      res.status(500).json({ error: "Failed to generate invite code" });
    }
  });

  /**
   * DELETE /api/admin/invite-codes/:id - Revoke an invite code
   */
  app.delete("/api/admin/invite-codes/:id", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      await storage.revokeRoleInviteCode(req.params.id);
      logAdminAction({ performedBy: req.adminUser.id, actionType: "REVOKE_INVITE_CODE", detail: `codeId=${req.params.id}` });
      res.json({ success: true });
    } catch (error) {
      console.error("Error revoking invite code:", error);
      res.status(500).json({ error: "Failed to revoke invite code" });
    }
  });

  /**
   * GET /api/admin/invite-codes/user/:userId - Get active invite for a user (admin only)
   */
  app.get("/api/admin/invite-codes/user/:userId", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const code = await storage.getRoleInviteCodeByUser(req.params.userId);
      res.json({ invite: code });
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch invite code" });
    }
  });

  // ─── Power Tool Routes ───────────────────────────────────────────────────

  /**
   * POST /api/admin/users/:id/adjust-stars — super admin only
   */
  app.post("/api/admin/users/:id/adjust-stars", isAuthenticated, requireSuperAdmin, async (req: any, res) => {
    try {
      const schema = z.object({
        delta: z.number().int().min(-10000).max(10000),
        reason: z.string().min(1).max(200),
      });
      const { delta, reason } = schema.parse(req.body);
      const target = await storage.getUser(req.params.id);
      if (!target) return res.status(404).json({ error: "User not found" });
      if (isSuperAdminTarget(target)) return res.status(403).json({ error: "Cannot adjust stars for a super admin account" });

      await storage.adminAdjustStars(req.params.id, delta, reason, req.adminUser.id);
      logAdminAction({ performedBy: req.adminUser.id, actionType: "ADJUST_STARS", targetUserId: req.params.id, detail: `delta=${delta >= 0 ? "+" : ""}${delta} reason=${reason}` });
      const updated = await storage.getUser(req.params.id);
      res.json({ success: true, user: updated ? sanitizeUser(updated) : null });
    } catch (error) {
      console.error("Error adjusting stars:", error);
      res.status(500).json({ error: "Failed to adjust stars" });
    }
  });

  /**
   * PATCH /api/admin/users/:id/username — super admin only
   */
  app.patch("/api/admin/users/:id/username", isAuthenticated, requireSuperAdmin, async (req: any, res) => {
    try {
      const schema = z.object({ username: z.string().min(2).max(30) });
      const { username } = schema.parse(req.body);

      const targetUser = await storage.getUser(req.params.id);
      if (!targetUser) return res.status(404).json({ error: "User not found" });
      if (isSuperAdminTarget(targetUser)) return res.status(403).json({ error: "Cannot edit username of a super admin account" });

      // Check uniqueness
      const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.username, username)).limit(1);
      if (existing && existing.id !== req.params.id) {
        return res.status(409).json({ error: "Username already taken" });
      }

      const updated = await storage.updateUser(req.params.id, { username });
      logAdminAction({ performedBy: req.adminUser.id, actionType: "EDIT_USERNAME", targetUserId: req.params.id, detail: `newUsername=${username}` });
      res.json({ success: true, user: updated ? sanitizeUser(updated) : null });
    } catch (error) {
      console.error("Error updating username:", error);
      res.status(500).json({ error: "Failed to update username" });
    }
  });

  /**
   * POST /api/admin/users/:id/grant-achievement — admin or super admin
   */
  app.post("/api/admin/users/:id/grant-achievement", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const schema = z.object({ achievementId: z.string().min(1) });
      const { achievementId } = schema.parse(req.body);
      const achievementTarget = await storage.getUser(req.params.id);
      if (!achievementTarget) return res.status(404).json({ error: "User not found" });
      if (isSuperAdminTarget(achievementTarget)) return res.status(403).json({ error: "Cannot grant achievements to a super admin account" });
      const granted = await storage.adminGrantAchievement(req.params.id, achievementId);
      if (!granted) return res.status(409).json({ error: "User already has this achievement" });
      logAdminAction({ performedBy: req.adminUser.id, actionType: "GRANT_ACHIEVEMENT", targetUserId: req.params.id, detail: `achievementId=${achievementId}` });
      res.json({ success: true, message: "Achievement granted" });
    } catch (error) {
      console.error("Error granting achievement:", error);
      res.status(500).json({ error: "Failed to grant achievement" });
    }
  });

  /**
   * DELETE /api/admin/users/:id/leaderboard/:period — super admin only
   */
  app.delete("/api/admin/users/:id/leaderboard/:period", isAuthenticated, requireSuperAdmin, async (req, res) => {
    try {
      const period = req.params.period as 'weekly' | 'monthly';
      if (!['weekly', 'monthly'].includes(period)) {
        return res.status(400).json({ error: "Period must be 'weekly' or 'monthly'" });
      }
      const leaderboardTarget = await storage.getUser(req.params.id);
      if (!leaderboardTarget) return res.status(404).json({ error: "User not found" });
      if (isSuperAdminTarget(leaderboardTarget)) return res.status(403).json({ error: "Cannot remove leaderboard entries for a super admin account" });
      const count = await storage.adminRemoveLeaderboardEntries(req.params.id, period);
      logAdminAction({ performedBy: req.adminUser.id, actionType: "REMOVE_LEADERBOARD_ENTRIES", targetUserId: req.params.id, detail: `period=${period} removed=${count}` });
      res.json({ success: true, removedEntries: count });
    } catch (error) {
      console.error("Error removing leaderboard entries:", error);
      res.status(500).json({ error: "Failed to remove leaderboard entries" });
    }
  });

  /**
   * DELETE /api/admin/users/:id/arcade-scores — admin or super admin
   */
  app.delete("/api/admin/users/:id/arcade-scores", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const arcadeTarget = await storage.getUser(req.params.id);
      if (!arcadeTarget) return res.status(404).json({ error: "User not found" });
      if (isSuperAdminTarget(arcadeTarget)) return res.status(403).json({ error: "Cannot clear arcade scores for a super admin account" });
      const count = await storage.adminRemoveArcadeScores(req.params.id);
      logAdminAction({ performedBy: req.adminUser.id, actionType: "CLEAR_ARCADE_SCORES", targetUserId: req.params.id, detail: `removed=${count}` });
      res.json({ success: true, removedScores: count });
    } catch (error) {
      console.error("Error removing arcade scores:", error);
      res.status(500).json({ error: "Failed to remove arcade scores" });
    }
  });

  // ─── User-facing invite code redemption ─────────────────────────────────

  /**
   * GET /api/user/pending-invite — check if logged-in user has a pending invite
   */
  app.get("/api/user/pending-invite", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Not authenticated" });
      const invite = await storage.getRoleInviteCodeByUser(userId);
      res.json({ invite: invite ? { id: invite.id, role: invite.role, expiresAt: invite.expiresAt } : null });
    } catch (error) {
      res.status(500).json({ error: "Failed to check invite" });
    }
  });

  /**
   * POST /api/user/redeem-invite — user redeems their invite code
   */
  app.post("/api/user/redeem-invite", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Not authenticated" });
      const schema = z.object({ code: z.string().min(1) });
      const { code } = schema.parse(req.body);
      const result = await storage.redeemRoleInviteCode(code.trim().toUpperCase(), userId);
      if (!result.success) {
        return res.status(400).json({ error: "Invalid, expired, or already-used code" });
      }
      logAdminAction({ performedBy: userId, actionType: "REDEEM_INVITE_CODE", detail: `role=${result.role}` });
      const updatedUser = await storage.getUser(userId);
      res.json({ success: true, role: result.role, user: updatedUser ? sanitizeUser(updatedUser) : null });
    } catch (error) {
      console.error("Error redeeming invite code:", error);
      res.status(500).json({ error: "Failed to redeem invite code" });
    }
  });

  // ─── Audit Log ───────────────────────────────────────────────────────────

  /**
   * GET /api/admin/audit-log — paginated audit log (admin + moderator)
   * Query params: page, limit, performedBy (userId), actionType
   */
  app.get("/api/admin/audit-log", isAuthenticated, async (req: any, res) => {
    const userId = req.session?.userId;
    const caller = await storage.getUser(userId);
    if (!caller || (!caller.isAdmin && !caller.isModerator)) {
      return res.status(403).json({ error: "Admin or moderator access required" });
    }
    try {
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const limit = Math.min(100, parseInt(req.query.limit as string) || 50);
      const offset = (page - 1) * limit;
      const performedBy = req.query.performedBy as string | undefined;
      const actionType = req.query.actionType as string | undefined;

      const { entries, total } = await storage.getAdminActionLog({
        limit,
        offset,
        performedBy: performedBy || undefined,
        actionType: actionType || undefined,
      });

      // Collect all unique user IDs and batch-fetch in a single query
      const userIds = [...new Set([
        ...entries.map(e => e.performedBy),
        ...entries.map(e => e.targetUserId).filter(Boolean) as string[],
      ])];
      const userMap = new Map<string, string>();
      if (userIds.length > 0) {
        const batchedUsers = await Promise.all(userIds.map(uid => storage.getUser(uid)));
        batchedUsers.forEach(u => { if (u) userMap.set(u.id, u.username ?? u.id); });
      }
      const enriched = entries.map(e => ({
        ...e,
        performerUsername: userMap.get(e.performedBy) ?? e.performedBy,
        targetUsername: e.targetUserId ? (userMap.get(e.targetUserId) ?? e.targetUserId) : null,
      }));

      res.json({
        entries: enriched,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      });
    } catch (error) {
      console.error("Error fetching audit log:", error);
      res.status(500).json({ error: "Failed to fetch audit log" });
    }
  });

  /**
   * POST /api/reports - Submit a content report (any authenticated user)
   */
  app.post("/api/reports", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Authentication required" });

      const schema = z.object({
        contentType: z.enum(["social_post", "community_post", "chat_message"]),
        contentId: z.string().min(1),
        matchId: z.string().optional(),
        reason: z.enum(["Spam", "Harassment", "Misinformation", "Inappropriate", "Other"]),
      });

      const validated = schema.parse(req.body);

      // Verify content exists for the given type
      if (validated.contentType === "social_post") {
        const [post] = await db.select({ id: socialPosts.id }).from(socialPosts).where(eq(socialPosts.id, validated.contentId));
        if (!post) return res.status(404).json({ error: "Content not found" });
      } else if (validated.contentType === "community_post") {
        const [post] = await db.select({ id: communityPosts.id }).from(communityPosts).where(eq(communityPosts.id, validated.contentId));
        if (!post) return res.status(404).json({ error: "Content not found" });
      } else if (validated.contentType === "chat_message") {
        const [msg] = await db.select({ id: messages.id }).from(messages).where(eq(messages.id, validated.contentId));
        if (!msg) return res.status(404).json({ error: "Content not found" });
      }

      // Check for duplicate report
      const alreadyReported = await storage.hasUserReported(userId, validated.contentType, validated.contentId);
      if (alreadyReported) {
        return res.status(409).json({ error: "You have already reported this content" });
      }

      const report = await storage.createContentReport({
        reporterId: userId,
        contentType: validated.contentType,
        contentId: validated.contentId,
        matchId: validated.matchId,
        reason: validated.reason,
      });

      res.json({ success: true, reportId: report.id });
    } catch (error: any) {
      if (error?.name === "ZodError") return res.status(400).json({ error: error.errors[0].message });
      console.error("Error creating report:", error);
      res.status(500).json({ error: "Failed to submit report" });
    }
  });

  /**
   * GET /api/admin/reports - List content reports (mod or admin)
   */
  app.get("/api/admin/reports", isAuthenticated, requireAdminOrModerator, async (req: any, res) => {
    try {
      const status = (req.query.status as string) || "";
      const page = Math.max(1, parseInt(String(req.query.page)) || 1);
      const limit = 50;
      const offset = (page - 1) * limit;

      const { reports, total } = await storage.getContentReports({
        status: status || undefined,
        limit,
        offset,
      });

      // Enrich with reporter username + content snippet + author
      const enriched = await Promise.all(
        reports.map(async (r) => {
          const reporter = await storage.getUser(r.reporterId);
          const reviewer = r.reviewedBy ? await storage.getUser(r.reviewedBy) : null;

          // Fetch content snippet and author for context
          let contentSnippet: string | null = null;
          let contentAuthorId: string | null = null;
          let contentAuthorUsername: string | null = null;

          try {
            if (r.contentType === "social_post") {
              const [post] = await db.select({ content: socialPosts.content, authorId: socialPosts.authorId }).from(socialPosts).where(eq(socialPosts.id, r.contentId));
              if (post) {
                contentSnippet = post.content?.slice(0, 200) || null;
                contentAuthorId = post.authorId;
                if (post.authorId) {
                  const author = await storage.getUser(post.authorId);
                  contentAuthorUsername = author?.username || null;
                }
              }
            } else if (r.contentType === "community_post") {
              const [post] = await db.select({ content: communityPosts.content, authorId: communityPosts.authorId }).from(communityPosts).where(eq(communityPosts.id, r.contentId));
              if (post) {
                contentSnippet = post.content?.slice(0, 200) || null;
                contentAuthorId = post.authorId;
                if (post.authorId) {
                  const author = await storage.getUser(post.authorId);
                  contentAuthorUsername = author?.username || null;
                }
              }
            } else if (r.contentType === "chat_message") {
              const [msg] = await db.select({ text: messages.text, userId: messages.userId }).from(messages).where(eq(messages.id, r.contentId));
              if (msg) {
                contentSnippet = msg.text?.slice(0, 200) || null;
                contentAuthorId = msg.userId;
                if (msg.userId) {
                  const author = await storage.getUser(msg.userId);
                  contentAuthorUsername = author?.username || null;
                }
              }
            }
          } catch (_) {}

          // For chat_message reports: fetch ±5 message context in the same thread
          let contextMessages: { id: string; text: string; username: string; createdAt: Date; isFlagged: boolean }[] = [];
          if (r.contentType === "chat_message") {
            try {
              const [flaggedMsg] = await db.select({ threadId: messages.threadId, createdAt: messages.createdAt }).from(messages).where(eq(messages.id, r.contentId));
              if (flaggedMsg && flaggedMsg.createdAt) {
                const flaggedAt = flaggedMsg.createdAt as Date;
                // Get 5 messages before and 6 after (sorted by createdAt)
                const [before, after] = await Promise.all([
                  db.select({ id: messages.id, text: messages.text, userId: messages.userId, guestUsername: messages.guestUsername, createdAt: messages.createdAt })
                    .from(messages)
                    .where(and(eq(messages.threadId, flaggedMsg.threadId), lt(messages.createdAt, flaggedAt), sql`${messages.kind} != 'SYSTEM'`))
                    .orderBy(desc(messages.createdAt)).limit(5),
                  db.select({ id: messages.id, text: messages.text, userId: messages.userId, guestUsername: messages.guestUsername, createdAt: messages.createdAt })
                    .from(messages)
                    .where(and(eq(messages.threadId, flaggedMsg.threadId), gte(messages.createdAt, flaggedAt), sql`${messages.kind} != 'SYSTEM'`))
                    .orderBy(messages.createdAt).limit(6),
                ]);
                const allCtx = [...before.reverse(), ...after];
                contextMessages = await Promise.all(allCtx.map(async (m) => {
                  const sender = m.userId ? await storage.getUser(m.userId) : null;
                  return {
                    id: m.id,
                    text: m.text,
                    username: sender?.username || m.guestUsername || "Unknown",
                    createdAt: m.createdAt as unknown as Date,
                    isFlagged: m.id === r.contentId,
                  };
                }));
              }
            } catch (_) {}
          }

          return {
            ...r,
            reporterUsername: reporter?.username || "Unknown",
            reviewerUsername: reviewer?.username || null,
            contentSnippet,
            contentAuthorId,
            contentAuthorUsername,
            contextMessages,
          };
        })
      );

      res.json({
        reports: enriched,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      });
    } catch (error) {
      console.error("Error fetching reports:", error);
      res.status(500).json({ error: "Failed to fetch reports" });
    }
  });

  /**
   * PATCH /api/admin/reports/:id - Update report status (mod or admin)
   */
  app.patch("/api/admin/reports/:id", isAuthenticated, requireAdminOrModerator, async (req: any, res) => {
    try {
      const { id } = req.params;
      const schema = z.object({
        status: z.enum(["reviewed", "dismissed"]),
        deleteContent: z.boolean().optional(), // delete the flagged content before dismissing
      });
      const { status, deleteContent } = schema.parse(req.body);

      const reviewerId = req.session?.userId;
      const [report] = await db.select().from(contentReports).where(eq(contentReports.id, id));
      if (!report) return res.status(404).json({ error: "Report not found" });

      // Optionally delete the flagged content first
      if (deleteContent) {
        try {
          if (report.contentType === "social_post") {
            await db.update(socialPosts).set({ deletedAt: new Date() }).where(eq(socialPosts.id, report.contentId));
          } else if (report.contentType === "community_post") {
            await db.update(communityPosts).set({ deletedAt: new Date() }).where(eq(communityPosts.id, report.contentId));
          } else if (report.contentType === "chat_message") {
            await db.delete(messages).where(eq(messages.id, report.contentId));
          }
          logAdminAction({ performedBy: reviewerId, actionType: "DELETE_REPORTED_CONTENT", detail: `Deleted ${report.contentType} ${report.contentId} via report ${id}` });
        } catch (deleteErr) {
          console.error("Error deleting content during report action:", deleteErr);
        }
      }

      const updated = await storage.updateContentReport(id, { status, reviewedBy: reviewerId });

      logAdminAction({
        performedBy: reviewerId,
        actionType: "REVIEW_REPORT",
        detail: `Report ${id} marked as ${status}${deleteContent ? " + content deleted" : ""}`,
      });

      res.json({ success: true, report: updated });
    } catch (error: any) {
      if (error?.name === "ZodError") return res.status(400).json({ error: error.errors[0].message });
      console.error("Error updating report:", error);
      res.status(500).json({ error: "Failed to update report" });
    }
  });

  /**
   * GET /api/admin/users/:id/activity - Get recent activity for a user (last 10 picks, posts, community posts, chat)
   */
  app.get("/api/admin/users/:id/activity", isAuthenticated, requireAdminOrModerator, async (req: any, res) => {
    try {
      const { id: targetUserId } = req.params;

      // Last 10 picks with match context (raw SQL to allow double-join on teams)
      const picksRaw = await db.execute(sql`
        SELECT p.id, p.match_id AS "matchId", p.choice, p.is_correct AS "isCorrect", p.created_at AS "createdAt",
               ht.name AS "homeTeamName", at.name AS "awayTeamName",
               m.official_result AS "officialResult", m.league
        FROM picks p
        LEFT JOIN matches m ON m.id = p.match_id
        LEFT JOIN teams ht ON ht.id = m.home_team_id
        LEFT JOIN teams at ON at.id = m.away_team_id
        WHERE p.user_id = ${targetUserId}
        ORDER BY p.created_at DESC
        LIMIT 10
      `);
      const userPicksList = picksRaw.rows as any[];

      // Last 10 social posts (non-deleted)
      const posts = await db
        .select({ id: socialPosts.id, content: socialPosts.content, createdAt: socialPosts.createdAt, isAnonymous: socialPosts.isAnonymous })
        .from(socialPosts)
        .where(and(eq(socialPosts.authorId, targetUserId), sql`${socialPosts.deletedAt} IS NULL`))
        .orderBy(desc(socialPosts.createdAt))
        .limit(10);

      // Last 10 community posts
      const communityPostsList = await db
        .select({ id: communityPosts.id, content: communityPosts.content, createdAt: communityPosts.createdAt })
        .from(communityPosts)
        .where(and(eq(communityPosts.authorId, targetUserId), sql`${communityPosts.deletedAt} IS NULL`))
        .orderBy(desc(communityPosts.createdAt))
        .limit(10);

      // Last 10 match chat messages only (INNER JOIN ensures only match-linked threads; DMs excluded)
      const chatRaw = await db.execute(sql`
        SELECT msg.id, msg.text, msg.thread_id AS "threadId", msg.created_at AS "createdAt",
               m.id AS "matchId", ht.name AS "homeTeamName", at.name AS "awayTeamName", m.league
        FROM messages msg
        INNER JOIN matches m ON m.room_thread_id = msg.thread_id
        LEFT JOIN teams ht ON ht.id = m.home_team_id
        LEFT JOIN teams at ON at.id = m.away_team_id
        WHERE msg.user_id = ${targetUserId}
          AND msg.kind != 'SYSTEM'
        ORDER BY msg.created_at DESC
        LIMIT 10
      `);
      const chatMessages = chatRaw.rows as any[];

      // DM aggregate stats (last 30 days): count DMs sent + unique recipients
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const dmStats = await db.execute(sql`
        SELECT
          COUNT(m.id)::int AS sent_count,
          COUNT(DISTINCT tp.user_id)::int AS unique_recipients
        FROM messages m
        JOIN threads t ON t.id = m.thread_id AND t.is_dm = true
        JOIN thread_participants tp ON tp.thread_id = t.id AND tp.user_id != ${targetUserId}
        WHERE m.user_id = ${targetUserId}
          AND m.kind = 'USER'
          AND m.created_at >= ${thirtyDaysAgo}::timestamptz
      `);
      const dmRow = (dmStats.rows as any[])[0] || {};

      res.json({
        picks: userPicksList,
        posts,
        communityPosts: communityPostsList,
        chatMessages,
        dmStats: {
          sentCount: dmRow.sent_count ?? 0,
          uniqueRecipients: dmRow.unique_recipients ?? 0,
        },
      });
    } catch (error) {
      console.error("Error fetching user activity:", error);
      res.status(500).json({ error: "Failed to fetch user activity" });
    }
  });

  /**
   * POST /api/admin/backfill-historical/:sport
   * Backfill season match data for AFL (2025), NFL (2024), or MLB (2025),
   * then rebuild Elo ratings and generate team performance memories.
   *
   * Responds with a jobId. Poll GET /api/admin/backfill-historical/:sport/status
   * or check server logs for progress.
   */
  app.post("/api/admin/backfill-historical/:sport", isAuthenticated, requireAnalyst, async (req: any, res) => {
    const sport = (req.params.sport || "").toUpperCase();
    const allowed = ["AFL", "NFL", "MLB"];
    if (!allowed.includes(sport)) {
      return res.status(400).json({ error: `Invalid sport. Use one of: ${allowed.join(", ")}` });
    }

    // Optional year override in request body; defaults to most recent season per sport
    const bodyYear = req.body?.year;
    const defaultYear = sport === "NFL" ? 2024 : 2025; // NFL: 2024-25; AFL/MLB: 2025
    const year: number = typeof bodyYear === "number" ? bodyYear : defaultYear;
    const seasonLabel = sport === "NFL" ? `${year}-${String(year + 1).slice(2)}` : String(year);

    // Optional: also backfill per-player box-score stats for the FINAL matches.
    // The nightly cron only does 30 games/night, which is too slow to bootstrap
    // an empty MLB/AFL stats table. Set withPlayerStats=true to fill the hole
    // in one call. playerStatsLimit caps how many missing matches we process.
    const withPlayerStats: boolean = req.body?.withPlayerStats === true;
    const playerStatsLimit: number = Number.isFinite(req.body?.playerStatsLimit)
      ? Math.max(1, Math.min(5000, Number(req.body.playerStatsLimit)))
      : 500;

    const jobId = `${sport}-${Date.now()}`;
    backfillJobs.set(jobId, {
      sport, season: seasonLabel, year, status: "running",
      withPlayerStats, playerStatsLimit,
      startedAt: new Date().toISOString(),
    });

    // Respond immediately with job metadata
    res.json({
      success: true,
      sport,
      jobId,
      season: seasonLabel,
      year,
      status: "running",
      message: `Backfill job started for ${sport} ${seasonLabel}. Poll /api/admin/backfill-historical/${sport}/status for results.`,
    });

    // Fire-and-forget background task
    setImmediate(async () => {
      try {
        const { buildEloFromMatches } = await import("./services/ml/elo-engine");
        const { backfillTeamMemories } = await import("./services/memory-backfill");

        console.log(`[BACKFILL] Job ${jobId}: starting ${sport} ${seasonLabel} backfill...`);

        let matchesSynced = 0;

        if (sport === "AFL") {
          matchesSynced = await backfillAFLSeason(year);
        } else if (sport === "NFL") {
          matchesSynced = await backfillNFLSeason(year);
        } else if (sport === "MLB") {
          matchesSynced = await backfillMLBSeason(year);
        }

        console.log(`[BACKFILL] Job ${jobId}: ${matchesSynced} matches synced. Rebuilding Elo...`);
        const eloCount = await buildEloFromMatches(sport);

        console.log(`[BACKFILL] Job ${jobId}: ${eloCount} Elo rows. Backfilling team memories...`);
        const memoriesCount = await backfillTeamMemories(sport as "AFL" | "NFL" | "MLB" | "NBA" | "EPL");

        let playerStatsResult: {
          processed: number; successful: number; failed: number; skipped: number;
        } | null = null;
        if (withPlayerStats) {
          console.log(`[BACKFILL] Job ${jobId}: chaining player-stats backfill (limit=${playerStatsLimit})...`);
          const psModule = await import("./services/player-stats-backfill");
          if (sport === "AFL") {
            playerStatsResult = await psModule.backfillAFLPlayerStats(playerStatsLimit);
          } else if (sport === "MLB") {
            playerStatsResult = await psModule.backfillMLBPlayerStats(playerStatsLimit);
          } else if (sport === "NFL") {
            playerStatsResult = await psModule.backfillNFLPlayerStats(playerStatsLimit);
          }
          if (playerStatsResult) {
            console.log(`[BACKFILL] Job ${jobId}: player stats →`, playerStatsResult);
          }
        }

        const summary = {
          sport,
          season: seasonLabel,
          year,
          matchesSynced,
          eloRowsProcessed: eloCount,
          memoriesCreated: memoriesCount,
          playerStats: playerStatsResult,
          status: "complete" as const,
          completedAt: new Date().toISOString(),
        };
        backfillJobs.set(jobId, { ...backfillJobs.get(jobId)!, ...summary });
        console.log(`[BACKFILL] Job ${jobId} complete:`, summary);

      } catch (err: any) {
        console.error(`[BACKFILL] Job ${jobId} error:`, err?.message ?? err);
        const existing = backfillJobs.get(jobId);
        if (existing) {
          backfillJobs.set(jobId, { ...existing, status: "error", error: err?.message ?? String(err) });
        }
      }
    });
  });

  /**
   * GET /api/admin/backfill-historical/:sport/status
   * Returns the summary/result of the most recent backfill job for the given sport.
   */
  app.get("/api/admin/backfill-historical/:sport/status", isAuthenticated, requireAnalyst, (req: any, res) => {
    const sport = (req.params.sport || "").toUpperCase();
    // Find most recent job for this sport
    let latest: any = null;
    for (const [, job] of backfillJobs) {
      if (job.sport === sport) {
        if (!latest || job.startedAt > latest.startedAt) latest = job;
      }
    }
    if (!latest) {
      return res.status(404).json({ error: `No backfill job found for ${sport}` });
    }
    res.json(latest);
  });

  /**
   * POST /api/admin/rebuild-elo
   * Re-compute Elo ratings from existing DB matches (no API sync).
   * Useful after match data is already present but Elo is stale.
   *
   * Body: { league: "AFL" | "NFL" | "MLB" | "NBA" | "EPL" }
   */
  app.post("/api/admin/rebuild-elo", isAuthenticated, requireAnalyst, async (req: any, res) => {
    const schema = z.object({
      league: z.enum(["AFL", "NFL", "EPL", "MLB", "NBA"]),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid league." });
    }

    const { league } = parsed.data;
    res.json({ success: true, message: `Elo rebuild started for ${league}. Check server logs.` });

    setImmediate(async () => {
      try {
        const { buildEloFromMatches } = await import("./services/ml/elo-engine");
        console.log(`[ELO-REBUILD] Starting Elo rebuild for ${league}...`);
        const count = await buildEloFromMatches(league);
        console.log(`[ELO-REBUILD] ${league} Elo rebuild complete — ${count} matches processed.`);
      } catch (err: any) {
        console.error(`[ELO-REBUILD] Error:`, err?.message ?? err);
      }
    });
  });

  // ── Grading Management ───────────────────────────────────────────────────
  // Status: per-sport breakdown of FINAL matches vs graded matches
  app.get('/api/admin/grading/status', requireAdmin, async (_req, res) => {
    try {
      const rows = await db.execute(sql`
        SELECT
          m.league,
          COUNT(*)                                          AS total_final,
          COUNT(g.id)                                      AS graded,
          COUNT(*) - COUNT(g.id)                           AS ungraded,
          COUNT(p.id)                                      AS has_prediction,
          COUNT(CASE WHEN p.id IS NOT NULL AND g.id IS NULL THEN 1 END) AS needs_grading
        FROM matches m
        LEFT JOIN grading g ON g.match_id = m.id
        LEFT JOIN predictions p ON p.match_id = m.id
        WHERE m.status = 'FINAL'
        GROUP BY m.league
        ORDER BY m.league
      `);
      res.json({ bySport: rows.rows });
    } catch (err: any) {
      console.error('[ADMIN-GRADE] Status error:', err);
      res.status(500).json({ error: err?.message ?? 'Failed to fetch grading status' });
    }
  });

  // Ungraded matches: all FINAL matches that have a prediction but no grading
  app.get('/api/admin/grading/ungraded', requireAdmin, async (req, res) => {
    try {
      const sport = req.query.sport as string | undefined;
      const rows = await db.execute(sql`
        SELECT
          m.id, m.league, m.status, m.score_home, m.score_away, m.start_time,
          ht.name AS home_team, at.name AS away_team,
          p.machine_pick, g.is_machine_correct
        FROM matches m
        JOIN teams ht ON ht.id = m.home_team_id
        JOIN teams at ON at.id = m.away_team_id
        JOIN predictions p ON p.match_id = m.id
        LEFT JOIN grading g ON g.match_id = m.id
        WHERE m.status = 'FINAL'
          ${sport ? sql`AND m.league = ${sport}` : sql``}
          AND g.id IS NULL
        ORDER BY m.start_time DESC
        LIMIT 200
      `);
      res.json({ matches: rows.rows });
    } catch (err: any) {
      console.error('[ADMIN-GRADE] Ungraded fetch error:', err);
      res.status(500).json({ error: err?.message ?? 'Failed to fetch ungraded matches' });
    }
  });

  // Grade all ungraded FINAL matches (that have predictions)
  app.post('/api/admin/grading/run', requireAdmin, async (req: any, res) => {
    try {
      const sport = req.body.sport as string | undefined;
      const { autoGradeMatch } = await import('./sports-api');

      // Find all FINAL matches without grading that have a prediction
      const ungradedRows = await db.execute(sql`
        SELECT m.id, m.league
        FROM matches m
        JOIN predictions p ON p.match_id = m.id
        LEFT JOIN grading g ON g.match_id = m.id
        WHERE m.status = 'FINAL'
          ${sport ? sql`AND m.league = ${sport}` : sql``}
          AND g.id IS NULL
        ORDER BY m.start_time DESC
        LIMIT 500
      `);

      const matchIds = (ungradedRows.rows as { id: string }[]).map(r => r.id);
      let graded = 0;
      let skipped = 0;
      const errors: string[] = [];

      for (const matchId of matchIds) {
        try {
          await autoGradeMatch(matchId);
          graded++;
        } catch (err: any) {
          errors.push(`${matchId}: ${err?.message}`);
          skipped++;
        }
      }

      await logAdminAction({
        performedBy: req.adminUser.id,
        actionType: 'GRADING_RUN',
        detail: `Graded ${graded} matches${sport ? ` (${sport})` : ''}, skipped ${skipped}`,
      });

      console.log(`[ADMIN-GRADE] Graded ${graded}, skipped ${skipped}${errors.length ? `, errors: ${errors.slice(0, 5).join('; ')}` : ''}`);
      res.json({ success: true, graded, skipped, errors: errors.slice(0, 10) });
    } catch (err: any) {
      console.error('[ADMIN-GRADE] Run error:', err);
      res.status(500).json({ error: err?.message ?? 'Grading run failed' });
    }
  });

  // Force re-grade a single match (deletes existing grading first)
  app.post('/api/admin/grading/regrade-match', requireAdmin, async (req: any, res) => {
    try {
      const { matchId } = req.body;
      if (!matchId) return res.status(400).json({ error: 'matchId required' });

      const match = await storage.getMatch(matchId);
      if (!match) return res.status(404).json({ error: 'Match not found' });
      if (match.status !== 'FINAL') return res.status(400).json({ error: 'Match is not FINAL' });

      // Delete existing grading so autoGradeMatch can re-run it
      await db.delete(grading).where(eq(grading.matchId, matchId));

      const { autoGradeMatch } = await import('./sports-api');
      await autoGradeMatch(matchId);

      const newGrading = await storage.getGradingByMatchId(matchId);

      await logAdminAction({
        performedBy: req.adminUser.id,
        actionType: 'GRADING_REGRADE',
        detail: `Force re-graded match ${matchId} (${match.league}: ${matchId})`,
      });

      res.json({ success: true, grading: newGrading });
    } catch (err: any) {
      console.error('[ADMIN-GRADE] Re-grade error:', err);
      res.status(500).json({ error: err?.message ?? 'Re-grade failed' });
    }
  });

  // Sync a sport's recent matches (today + past 7 days) and grade any newly-FINAL matches
  app.post('/api/admin/grading/sync-sport', requireAdmin, async (req: any, res) => {
    try {
      const { sport } = req.body;
      if (!sport) return res.status(400).json({ error: 'sport required' });

      const {
        syncNBAMatches, syncEPLMatches, syncMLBMatches, syncAFLMatches,
        syncNHLMatches, syncNFLMatches, syncNRLMatches, syncSoccerLeague,
      } = await import('./sports-api');

      // Build last-7-days date strings
      const dates: string[] = [];
      for (let i = 0; i <= 7; i++) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        dates.push(d.toISOString().slice(0, 10).replace(/-/g, ''));
      }

      let synced = 0;
      switch (sport.toUpperCase()) {
        case 'NBA':  synced = await syncNBAMatches(dates); break;
        case 'MLB':  synced = await syncMLBMatches(dates); break;
        case 'AFL':  synced = await syncAFLMatches(); break;
        case 'EPL':  synced = await syncEPLMatches(); break;
        case 'NHL':  synced = await syncNHLMatches(); break;
        case 'NFL':  synced = await syncNFLMatches(); break;
        case 'NRL':  synced = await syncNRLMatches(); break;
        case 'LA_LIGA': synced = await syncSoccerLeague('LA_LIGA', 'esp.1'); break;
        case 'BUNDESLIGA': synced = await syncSoccerLeague('BUNDESLIGA', 'ger.1'); break;
        case 'MLS':  synced = await syncSoccerLeague('MLS', 'usa.1'); break;
        default: return res.status(400).json({ error: `Unknown sport: ${sport}` });
      }

      await logAdminAction({
        performedBy: req.adminUser.id,
        actionType: 'GRADING_RUN',
        detail: `Force-synced ${sport} (${synced} matches updated)`,
      });

      console.log(`[ADMIN-SYNC] Force synced ${sport}: ${synced} matches`);
      res.json({ success: true, synced, sport });
    } catch (err: any) {
      console.error('[ADMIN-SYNC] Sync error:', err);
      res.status(500).json({ error: err?.message ?? 'Sync failed' });
    }
  });

  // Delete FINAL matches that have no predictions (unpredicted zombie matches)
  // Cascades through dependent tables safely (player_impact_jobs, player_impact, etc.)
  app.post('/api/admin/grading/clean-unpredicted', requireAdmin, async (req: any, res) => {
    try {
      const { sport } = req.body;

      // Step 1: Identify zombie match IDs (FINAL, no prediction, no picks, no grading)
      const zombieRows = await db.execute(sql`
        SELECT m.id FROM matches m
        LEFT JOIN predictions p ON p.match_id = m.id
        LEFT JOIN picks pk ON pk.match_id = m.id
        LEFT JOIN grading g ON g.match_id = m.id
        WHERE m.status = 'FINAL'
          ${sport ? sql`AND m.league = ${sport}` : sql``}
          AND p.id IS NULL
          AND pk.id IS NULL
          AND g.id IS NULL
      `);
      const zombieIds = (zombieRows.rows as { id: string }[]).map(r => r.id);
      if (zombieIds.length === 0) {
        return res.json({ success: true, deleted: 0 });
      }

      // Step 2: Cascade delete from all dependent tables
      const idList = sql.join(zombieIds.map(id => sql`${id}`), sql`, `);
      const dependentTables = [
        'player_impact_jobs', 'player_impact', 'community_counter',
        'feature_audit', 'model_predictions_raw', 'play_by_play_events',
        'player_game_stats', 'team_game_stats', 'memory_validation_events',
        'analytics_learnings', 'spread_predictions', 'value_bets',
        'user_seen_predictions',
      ];
      for (const tbl of dependentTables) {
        try {
          await db.execute(sql.raw(`DELETE FROM ${tbl} WHERE match_id = ANY(ARRAY[${zombieIds.map(id => `'${id}'`).join(',')}])`));
        } catch (_) { /* table may not have data, continue */ }
      }

      // Step 3: Now delete the zombie matches
      const deleted = await db.execute(sql`
        DELETE FROM matches WHERE id IN (${idList}) RETURNING id
      `);
      const count = (deleted.rows as { id: string }[]).length;

      await logAdminAction({
        performedBy: req.adminUser.id,
        actionType: 'GRADING_RUN',
        detail: `Cleaned ${count} unpredicted FINAL matches${sport ? ` (${sport})` : ''}`,
      });

      console.log(`[ADMIN-CLEAN] Deleted ${count} unpredicted FINAL matches${sport ? ` for ${sport}` : ''}`);
      res.json({ success: true, deleted: count });
    } catch (err: any) {
      console.error('[ADMIN-CLEAN] Clean error:', err);
      res.status(500).json({ error: err?.message ?? 'Clean failed' });
    }
  });
}

// ─── In-memory job tracker for backfill jobs ──────────────────────────────

const backfillJobs = new Map<string, Record<string, any>>();

// ─── Per-sport historical backfill helpers ─────────────────────────────────

/**
 * Backfill AFL season for the given year (defaults to 2025).
 * Squiggle API fetches the full year in one call.
 */
async function backfillAFLSeason(year: number = 2025): Promise<number> {
  const { syncAFLMatches } = await import("./sports-api");
  console.log(`[BACKFILL] AFL: syncing ${year} season via Squiggle...`);
  return syncAFLMatches(year);
}

/**
 * Backfill NFL regular season + playoffs for the given season year.
 * e.g. year=2024 covers Sep 2024 – Feb 2025.
 */
async function backfillNFLSeason(year: number): Promise<number> {
  const { syncNFLMatches } = await import("./sports-api");
  const start = `${year}-09-01`;
  const end   = `${year + 1}-02-15`; // through Super Bowl
  const dates = generateDateRange(start, end);
  console.log(`[BACKFILL] NFL ${year}: syncing ${dates.length} dates (${start} → ${end})...`);
  return syncNFLMatches(dates);
}

/**
 * Backfill MLB season for the given calendar year.
 * e.g. year=2025 covers Mar 20 – Oct 31 (or today if in-season).
 */
async function backfillMLBSeason(year: number): Promise<number> {
  const { syncMLBMatches } = await import("./sports-api");
  const start = `${year}-03-20`;
  const today = new Date().toISOString().split("T")[0];
  const seasonEnd = `${year}-10-31`;
  const end = today < seasonEnd ? today : seasonEnd;
  const dates = generateDateRange(start, end);
  console.log(`[BACKFILL] MLB ${year}: syncing ${dates.length} dates (${start} → ${end})...`);
  return syncMLBMatches(dates);
}

/**
 * Generate an array of YYYYMMDD date strings from startDate to endDate (inclusive).
 * ESPN sync functions accept this format.
 */
function generateDateRange(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const start = new Date(startDate + "T00:00:00Z");
  const end = new Date(endDate + "T00:00:00Z");

  const cur = new Date(start);
  while (cur <= end) {
    const yyyy = cur.getUTCFullYear();
    const mm = String(cur.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(cur.getUTCDate()).padStart(2, "0");
    dates.push(`${yyyy}${mm}${dd}`);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  return dates;
}

// ─────────────────────────────────────────────
// API v1 Admin Routes
// ─────────────────────────────────────────────

function registerV1AdminRoutes(app: Express) {
  // GET /api/admin/v1/keys — list all API keys with usage stats + owner identity
  app.get("/api/admin/v1/keys", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      const store = getApiKeyStore();
      const now = Date.now();
      const WINDOW_MS = 60 * 60 * 1000;

      // Fetch DB records to get userId for each key
      const dbKeys = await storage.getAllActiveApiKeys();
      const dbKeyMap = new Map(dbKeys.map(k => [k.key, k]));

      // Batch-load unique owners
      const userIds = [...new Set(dbKeys.map(k => k.userId).filter(Boolean))] as string[];
      const userMap = new Map<string, { username: string; email: string }>();
      await Promise.all(userIds.map(async uid => {
        const u = await storage.getUser(uid);
        if (u) userMap.set(uid, { username: u.username, email: u.email ?? '' });
      }));

      const TIER_LIMITS: Record<string, number> = { free: 100, data: 500, pro: 2000 };
      const keys = Object.entries(store).map(([key, record]) => {
        const windowExpired = (now - record.requests.windowStart) >= WINDOW_MS;
        const rateLimit = TIER_LIMITS[record.tier] ?? 100;
        const windowRemaining = windowExpired ? rateLimit : Math.max(0, rateLimit - record.requests.windowCount);
        const dbRecord = dbKeyMap.get(key);
        const owner = dbRecord?.userId ? userMap.get(dbRecord.userId) ?? null : null;
        return {
          key,
          tier: record.tier,
          allowed_sports: record.allowedSports ?? null,
          total_requests: record.requests.total,
          by_endpoint: record.requests.byEndpoint,
          by_sport: record.requests.bySport,
          last_seen: record.requests.lastSeen,
          window_remaining: windowRemaining,
          created_at: record.requests.createdAt,
          owner,
        };
      });
      res.json(keys);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch API keys" });
    }
  });

  // POST /api/admin/v1/keys — create a new API key
  app.post("/api/admin/v1/keys", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      const schema = z.object({
        key: z.string().regex(/^[a-zA-Z0-9_]{6,40}$/, "Key must be 6–40 alphanumeric/underscore chars"),
        tier: z.enum(['free', 'data', 'pro']),
        userId: z.string().optional(), // optional: admin can assign to a user
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0].message });
      }
      const { key, tier, userId } = parsed.data;
      if (API_KEY_STORE[key]) {
        return res.status(409).json({ error: "Key already exists" });
      }
      createApiKey(key, tier);
      // Persist to DB (userId may be null for admin test keys)
      try {
        await storage.createApiKeyRecord({ key, tier, userId: userId ?? null });
      } catch (dbErr: any) {
        // If key already exists in DB (e.g. seed key), just update the in-memory store
        console.warn('[Admin] Could not persist API key to DB:', dbErr?.message);
      }
      logAdminAction({ performedBy: req.adminUser.id, actionType: "API_KEY_CREATED", detail: `key=${key} tier=${tier}` });
      res.status(201).json({ key, tier, created: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to create API key" });
    }
  });

  // DELETE /api/admin/v1/keys/:key — revoke a key
  app.delete("/api/admin/v1/keys/:key", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      const key = req.params.key;
      if (!API_KEY_STORE[key]) {
        return res.status(404).json({ error: "Key not found" });
      }
      revokeApiKey(key);
      // Persist revocation to DB
      try {
        await storage.revokeApiKeyRecord(key);
      } catch (dbErr: any) {
        console.warn('[Admin] Could not revoke API key in DB:', dbErr?.message);
      }
      logAdminAction({ performedBy: req.adminUser.id, actionType: "API_KEY_REVOKED", detail: `key=${key}` });
      res.json({ revoked: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to revoke key" });
    }
  });

  // PATCH /api/admin/v1/keys/:key — update tier or reset usage
  app.patch("/api/admin/v1/keys/:key", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      const key = req.params.key;
      if (!API_KEY_STORE[key]) {
        return res.status(404).json({ error: "Key not found" });
      }
      const schema = z.object({
        tier: z.enum(['free', 'data', 'pro']).optional(),
        // null = unrestricted (all sports). Array of slugs = restrict to those sports.
        // When provided, tier is auto-derived from sport count (0 -> free, 1 -> data, 2+ -> pro).
        allowedSports: z.union([z.array(z.string()), z.null()]).optional(),
        resetUsage: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0].message });
      }

      // If admin picked sports, derive tier from sport count.
      let effectiveTier = parsed.data.tier;
      if (parsed.data.allowedSports !== undefined) {
        const sports = parsed.data.allowedSports;
        if (sports === null) {
          // Unrestricted = pro (legacy admin keys)
          effectiveTier = effectiveTier ?? 'pro';
        } else if (sports.length === 0) {
          effectiveTier = 'free';
        } else if (sports.length <= 3) {
          // 1 sport = $19, 2-3 sports = $39 — both use the "data" middleware tier (250 req/hr)
          effectiveTier = 'data';
        } else {
          // 4-7 sports = $59 — "pro" tier (750 req/hr)
          effectiveTier = 'pro';
        }
        updateApiKeyAllowedSports(key, sports);
        try {
          await storage.updateApiKeyAllowedSports(key, sports);
        } catch (dbErr: any) {
          console.warn('[Admin] Could not update API key allowedSports in DB:', dbErr?.message);
        }
      }

      if (effectiveTier) {
        updateApiKeyTier(key, effectiveTier);
        try {
          await storage.upgradeApiKeyTier(key, effectiveTier);
        } catch (dbErr: any) {
          console.warn('[Admin] Could not update API key tier in DB:', dbErr?.message);
        }
      }
      if (parsed.data.resetUsage) {
        resetApiKeyUsage(key);
      }
      logAdminAction({ performedBy: req.adminUser.id, actionType: "API_KEY_UPDATED", detail: `key=${key} tier=${effectiveTier ?? 'unchanged'} sports=${parsed.data.allowedSports === undefined ? 'unchanged' : JSON.stringify(parsed.data.allowedSports)} resetUsage=${!!parsed.data.resetUsage}` });
      res.json({ updated: true, key: API_KEY_STORE[key] });
    } catch (err) {
      res.status(500).json({ error: "Failed to update key" });
    }
  });

  // POST /api/admin/v1/keys/:key/reset-quota — reset rate limit window
  app.post("/api/admin/v1/keys/:key/reset-quota", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      const key = req.params.key;
      if (!API_KEY_STORE[key]) {
        return res.status(404).json({ error: "Key not found" });
      }
      resetApiKeyUsage(key);
      logAdminAction({ performedBy: req.adminUser.id, actionType: "QUOTA_RESET", detail: `key=${key}` });
      res.json({ reset: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to reset quota" });
    }
  });

  // GET /api/admin/v1/health — system health snapshot
  app.get("/api/admin/v1/health", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const [predToday, matchesToday, lastPred, lastSpreadPred] = await Promise.all([
        db.select({ count: sql<number>`count(*)` }).from(predictions).where(gte(predictions.createdAt, today)),
        db.select({ count: sql<number>`count(*)` }).from(matches).where(gte(matches.startTime, today)),
        db.select({ createdAt: predictions.createdAt }).from(predictions).orderBy(desc(predictions.createdAt)).limit(1),
        db.select({ createdAt: spreadPredictions.createdAt }).from(spreadPredictions).orderBy(desc(spreadPredictions.createdAt)).limit(1),
      ]);

      const cacheStats = getCacheStats();
      const errorStats = getErrorStats();
      const activeSports = getActiveSports().map(s => s.slug);

      res.json({
        status: errorStats.last24h > 20 ? "degraded" : "operational",
        timestamp: new Date().toISOString(),
        pipeline: {
          predictions_today: Number(predToday[0]?.count ?? 0),
          matches_today: Number(matchesToday[0]?.count ?? 0),
          last_prediction_at: lastPred[0]?.createdAt ?? null,
          last_spread_prediction_at: lastSpreadPred[0]?.createdAt ?? null,
        },
        cache: {
          hit_rate_pct: cacheStats.hitRate,
          total_hits: cacheStats.totalHits,
          total_misses: cacheStats.totalMisses,
          active_entries: cacheStats.activeEntries,
        },
        errors: {
          last_hour: errorStats.lastHour,
          last_24h: errorStats.last24h,
          by_endpoint: errorStats.byEndpoint,
          recent: getErrorLog().slice(0, 20),
        },
        active_sports: activeSports,
        stale_mode: cacheModule.STALE_MODE,
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch health data" });
    }
  });

  // GET /api/admin/v1/metrics — product usage metrics
  app.get("/api/admin/v1/metrics", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      const store = getApiKeyStore();
      const entries = Object.entries(store);

      const endpointPopularity: Record<string, number> = {};
      const sportPopularity: Record<string, number> = {};
      let totalAll = 0;

      const topKeys = entries
        .map(([key, record]) => ({
          key,
          requests: record.requests.total,
          tier: record.tier,
        }))
        .sort((a, b) => b.requests - a.requests)
        .slice(0, 10);

      for (const [, record] of entries) {
        totalAll += record.requests.total;
        for (const [ep, cnt] of Object.entries(record.requests.byEndpoint)) {
          endpointPopularity[ep] = (endpointPopularity[ep] ?? 0) + cnt;
        }
        for (const [sp, cnt] of Object.entries(record.requests.bySport)) {
          sportPopularity[sp] = (sportPopularity[sp] ?? 0) + cnt;
        }
      }

      const today = new Date().toISOString().slice(0, 10);
      let totalToday = 0;
      for (const [, record] of entries) {
        if (record.requests.dayKey === today) {
          totalToday += record.requests.dayCount;
        }
      }

      const proKeys = entries.filter(([, r]) => r.tier === 'pro').length;
      const freeKeys = entries.filter(([, r]) => r.tier === 'free').length;

      const confidenceDist: Record<string, number> = { HIGH: 0, MEDIUM: 0, LOW: 0 };
      try {
        const confRows = await db
          .select({
            high: sql<number>`count(*) filter (where confidence_pct >= 70)`,
            medium: sql<number>`count(*) filter (where confidence_pct >= 55 and confidence_pct < 70)`,
            low: sql<number>`count(*) filter (where confidence_pct < 55)`,
          })
          .from(predictions);
        if (confRows[0]) {
          confidenceDist.HIGH = Number(confRows[0].high ?? 0);
          confidenceDist.MEDIUM = Number(confRows[0].medium ?? 0);
          confidenceDist.LOW = Number(confRows[0].low ?? 0);
        }
      } catch {
        // Non-fatal: confidence distribution unavailable
      }

      res.json({
        top_keys_by_usage: topKeys,
        endpoint_popularity: endpointPopularity,
        sport_popularity: sportPopularity,
        total_requests_today: totalToday,
        total_requests_alltime: totalAll,
        model_confidence_distribution: confidenceDist,
        revenue_estimate: {
          note: "Revenue tracking not yet connected. Stripe integration required.",
          pro_keys: 0,
          free_keys: 0,
          estimated_mrr: 0,
        },
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch metrics" });
    }
  });

  // POST /api/admin/v1/cache/invalidate — clear cache
  app.post("/api/admin/v1/cache/invalidate", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      const schema = z.object({ sport: z.string().optional() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid body" });

      if (parsed.data.sport) {
        clearSportCache(parsed.data.sport);
        logAdminAction({ performedBy: req.adminUser.id, actionType: "CACHE_INVALIDATED", detail: `sport=${parsed.data.sport}` });
        res.json({ cleared: true, scope: parsed.data.sport });
      } else {
        clearAllCache();
        logAdminAction({ performedBy: req.adminUser.id, actionType: "CACHE_INVALIDATED", detail: "all" });
        res.json({ cleared: true, scope: "all" });
      }
    } catch (err) {
      res.status(500).json({ error: "Failed to invalidate cache" });
    }
  });

  // PATCH /api/admin/v1/sports/:slug — toggle sport active/inactive
  app.patch("/api/admin/v1/sports/:slug", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      const schema = z.object({ active: z.boolean() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Body must include { active: boolean }" });

      const slug = req.params.slug;
      const success = toggleSport(slug, parsed.data.active);
      if (!success) return res.status(404).json({ error: "Sport not found" });

      logAdminAction({ performedBy: req.adminUser.id, actionType: "SPORT_TOGGLED", detail: `slug=${slug} active=${parsed.data.active}` });
      res.json({ slug, active: parsed.data.active, active_sports: getActiveSports().map(s => s.slug) });
    } catch (err) {
      res.status(500).json({ error: "Failed to toggle sport" });
    }
  });

  // GET /api/admin/v1/sports — list all sports with active status
  app.get("/api/admin/v1/sports", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      res.json(getAllSports().map(s => ({ slug: s.slug, name: s.name, active: s.active, id: s.id })));
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch sports" });
    }
  });

  // ─── Ingestion Health ────────────────────────────────────────────────────
  /**
   * GET /api/admin/ingestion-health — last-24h summary of every external data
   * source we record into ingestion_runs. Powers the "Ingestion Health"
   * panel on the admin page so analysts can spot broken feeds at a glance.
   */
  app.get("/api/admin/ingestion-health", isAuthenticated, requireAdmin, async (_req, res) => {
    try {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const rows = await db
        .select({
          source: ingestionRuns.source,
          total: sql<number>`count(*)::int`,
          successCount: sql<number>`count(*) filter (where ${ingestionRuns.status} = 'success')::int`,
          failureCount: sql<number>`count(*) filter (where ${ingestionRuns.status} = 'failure')::int`,
          lastSuccessAt: sql<Date | null>`max(${ingestionRuns.startedAt}) filter (where ${ingestionRuns.status} = 'success')`,
          lastFailureAt: sql<Date | null>`max(${ingestionRuns.startedAt}) filter (where ${ingestionRuns.status} = 'failure')`,
          lastErrorMessage: sql<string | null>`(array_agg(${ingestionRuns.errorMessage} order by ${ingestionRuns.startedAt} desc) filter (where ${ingestionRuns.status} = 'failure'))[1]`,
          avgDurationMs: sql<number | null>`avg(${ingestionRuns.durationMs})::int`,
          totalRowsOut: sql<number | null>`sum(${ingestionRuns.rowsOut})::int`,
        })
        .from(ingestionRuns)
        .where(gte(ingestionRuns.startedAt, since))
        .groupBy(ingestionRuns.source)
        .orderBy(ingestionRuns.source);

      const sources = rows.map(r => {
        const total = Number(r.total ?? 0);
        const successCount = Number(r.successCount ?? 0);
        const successRate = total > 0 ? Math.round((successCount / total) * 1000) / 10 : null;
        return {
          source: r.source,
          total,
          successCount,
          failureCount: Number(r.failureCount ?? 0),
          successRate,
          lastSuccessAt: r.lastSuccessAt ? new Date(r.lastSuccessAt as any).toISOString() : null,
          lastFailureAt: r.lastFailureAt ? new Date(r.lastFailureAt as any).toISOString() : null,
          lastErrorMessage: r.lastErrorMessage ?? null,
          avgDurationMs: r.avgDurationMs == null ? null : Number(r.avgDurationMs),
          totalRowsOut: r.totalRowsOut == null ? null : Number(r.totalRowsOut),
        };
      });

      const summary = {
        totalRuns: sources.reduce((s, r) => s + r.total, 0),
        totalFailures: sources.reduce((s, r) => s + r.failureCount, 0),
        sourcesTracked: sources.length,
        windowHours: 24,
      };

      res.json({ summary, sources, generatedAt: new Date().toISOString() });
    } catch (err) {
      console.error("[admin] /ingestion-health failed:", err);
      res.status(500).json({ error: "Failed to fetch ingestion health" });
    }
  });

  // POST /api/admin/v1/mode/stale — toggle stale mode
  app.post("/api/admin/v1/mode/stale", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      const schema = z.object({ enabled: z.boolean() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Body must include { enabled: boolean }" });

      setStaleMode(parsed.data.enabled);
      logAdminAction({ performedBy: req.adminUser.id, actionType: "STALE_MODE_TOGGLED", detail: `enabled=${parsed.data.enabled}` });

      res.json({ stale_mode: cacheModule.STALE_MODE });
    } catch (err) {
      res.status(500).json({ error: "Failed to toggle stale mode" });
    }
  });
}
