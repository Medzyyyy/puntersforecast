import type { Express } from "express";
import { isAuthenticated } from "./custom-auth";
import { storage } from "./storage";
import { z } from "zod";
import { db } from "./db";
import { messages, matches } from "@shared/schema";
import { eq, isNotNull, desc, sql } from "drizzle-orm";

async function requireAdmin(req: any, res: any, next: any) {
  const userId = req.session?.userId;
  if (!userId) return res.status(401).json({ error: "Authentication required" });
  const user = await storage.getUser(userId);
  if (!user) return res.status(401).json({ error: "User not found" });
  if (!user.isAdmin) return res.status(403).json({ error: "Admin access required" });
  next();
}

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
   * POST /api/admin/run-value-bet-analysis - Manually trigger value bet analysis
   */
  app.post("/api/admin/run-value-bet-analysis", isAuthenticated, requireAdmin, async (_req, res) => {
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
   * PATCH /api/admin/users/:id/toggle-moderator - Toggle moderator role
   */
  app.patch("/api/admin/users/:id/toggle-moderator", isAuthenticated, requireAdmin, async (req: any, res) => {
    try {
      const { id } = req.params;
      const user = await storage.getUser(id);
      if (!user) return res.status(404).json({ error: "User not found" });

      const updatedUser = await storage.updateUser(id, { isModerator: !user.isModerator });

      res.json({
        success: true,
        user: updatedUser,
        message: updatedUser?.isModerator ? "Moderator role granted" : "Moderator role revoked",
      });
    } catch (error) {
      console.error("Error toggling moderator:", error);
      res.status(500).json({ error: "Failed to toggle moderator role" });
    }
  });

  /**
   * GET /api/admin/moderators - List all moderators
   */
  app.get("/api/admin/moderators", isAuthenticated, requireAdmin, async (_req, res) => {
    try {
      const allUsers = await storage.getAllUsers({ limit: 1000, offset: 0 });
      const moderators = allUsers.filter((u: any) => u.isModerator);
      res.json(moderators);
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

      const posts = await storage.getSocialPosts({ limit: 50, sort: "newest" });
      res.json(posts);
    } catch (error) {
      console.error("Error fetching social posts for moderation:", error);
      res.status(500).json({ error: "Failed to fetch social posts" });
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

      const matchesWithChats = await db
        .select({
          id: matches.id,
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          league: matches.league,
          sport: matches.sport,
          matchDate: matches.matchDate,
          status: matches.status,
          roomThreadId: matches.roomThreadId,
          messageCount: sql<number>`(SELECT COUNT(*) FROM ${messages} WHERE thread_id = ${matches.roomThreadId})::int`,
          lastMessageAt: sql<string>`(SELECT MAX(created_at) FROM ${messages} WHERE thread_id = ${matches.roomThreadId})`,
        })
        .from(matches)
        .where(isNotNull(matches.roomThreadId))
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
}
