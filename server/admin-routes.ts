import type { Express } from "express";
import { isAuthenticated } from "./custom-auth";
import { requireAdmin } from "./middleware/premium";
import { storage } from "./storage";
import { z } from "zod";

export function registerAdminRoutes(app: Express) {
  
  /**
   * GET /api/admin/users - List all users with pagination and search
   */
  app.get("/api/admin/users", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const search = req.query.search as string | undefined;
      const page = parseInt(req.query.page as string) || 1;
      const limit = parseInt(req.query.limit as string) || 50;
      const offset = (page - 1) * limit;
      
      const users = await storage.getAllUsers({ search, limit, offset });
      const total = await storage.getUserCount(search);
      
      res.json({
        users,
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
        ...user,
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
      
      const updatedUser = await storage.getUser(id);
      
      res.json({
        success: true,
        user: updatedUser,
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
      
      const updatedUser = await storage.getUser(id);
      
      res.json({
        success: true,
        user: updatedUser,
        message: "Premium revoked",
      });
    } catch (error) {
      console.error("Error revoking premium:", error);
      res.status(500).json({ error: "Failed to revoke premium" });
    }
  });
  
  /**
   * POST /api/admin/users/:id/ban - Ban a user
   */
  app.post("/api/admin/users/:id/ban", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      
      const schema = z.object({
        reason: z.string().min(1, "Ban reason is required"),
      });
      
      const validated = schema.parse(req.body);
      
      await storage.banUser(id, validated.reason);
      
      const updatedUser = await storage.getUser(id);
      
      res.json({
        success: true,
        user: updatedUser,
        message: "User banned",
      });
    } catch (error) {
      console.error("Error banning user:", error);
      res.status(500).json({ error: "Failed to ban user" });
    }
  });
  
  /**
   * POST /api/admin/users/:id/unban - Unban a user
   */
  app.post("/api/admin/users/:id/unban", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      
      await storage.unbanUser(id);
      
      const updatedUser = await storage.getUser(id);
      
      res.json({
        success: true,
        user: updatedUser,
        message: "User unbanned",
      });
    } catch (error) {
      console.error("Error unbanning user:", error);
      res.status(500).json({ error: "Failed to unban user" });
    }
  });
  
  /**
   * DELETE /api/admin/users/:id - Delete a user account (GDPR compliance)
   */
  app.delete("/api/admin/users/:id", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      
      // This should delete user and cascade all related data
      await storage.deleteUser(id);
      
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
  app.post("/api/admin/validate-ml", isAuthenticated, requireAdmin, async (req, res) => {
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
   * POST /api/admin/recalculate-ranks - Trigger rank migration
   * Recalculates all user ranks based on their totalCareerStars
   */
  app.post("/api/admin/recalculate-ranks", isAuthenticated, requireAdmin, async (req, res) => {
    try {
      const { recalculateAllRanks } = await import("./scripts/recalculate-ranks");
      
      console.log("[ADMIN] Triggering rank migration...");
      const result = await recalculateAllRanks();
      
      res.json({
        success: true,
        updated: result.updated,
        unchanged: result.unchanged,
        total: result.total,
        message: `Rank migration completed. Updated ${result.updated} users, ${result.unchanged} unchanged.`,
      });
    } catch (error) {
      console.error("Error running rank migration:", error);
      res.status(500).json({ error: "Failed to run rank migration" });
    }
  });
}
