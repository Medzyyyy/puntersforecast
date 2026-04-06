import type { Express } from "express";
import { db } from "./db";
import { storage } from "./storage";
import {
  playerImpact,
  playerImpactJobs,
  playerImpactAudit,
  matches,
  teams,
  users,
  staffPlayerStats,
} from "@shared/schema";
import { eq, and, desc, sql, inArray } from "drizzle-orm";

async function requireAnalystOrMod(req: any, res: any, next: any) {
  const userId = req.session?.userId;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const user = await storage.getUser(userId);
  if (!user) return res.status(401).json({ error: "User not found" });
  if (!user.isSuperAdmin && !user.isAdmin && !user.isModerator && !user.isAnalyst) {
    return res.status(403).json({ error: "Access denied" });
  }
  req.staffUser = user;
  next();
}

export function registerPlayerImpactRoutes(app: Express) {
  // ── Jobs list ──────────────────────────────────────────────────────────────
  app.get("/api/mod/player-impact-jobs", requireAnalystOrMod, async (req: any, res: any) => {
    try {
      const status = (req.query.status as string) || "PENDING";
      const matchId = req.query.matchId as string | undefined;
      const page = Math.max(1, parseInt((req.query.page as string) || "1", 10));
      const limit = 40;
      const offset = (page - 1) * limit;

      const baseWhere = and(
        eq(playerImpactJobs.status, status),
        matchId ? eq(playerImpactJobs.matchId, matchId) : undefined
      );

      const jobs = await db
        .select({
          id: playerImpactJobs.id,
          matchId: playerImpactJobs.matchId,
          teamId: playerImpactJobs.teamId,
          league: playerImpactJobs.league,
          status: playerImpactJobs.status,
          createdAt: playerImpactJobs.createdAt,
          completedAt: playerImpactJobs.completedAt,
          completedBy: playerImpactJobs.completedBy,
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          scoreHome: matches.scoreHome,
          scoreAway: matches.scoreAway,
          startTime: matches.startTime,
          matchStatus: matches.status,
          teamName: teams.name,
          teamShortCode: teams.shortCode,
          homeTeamName: sql<string>`ht.name`,
          awayTeamName: sql<string>`at.name`,
          completedByUsername: sql<string | null>`cu.username`,
        })
        .from(playerImpactJobs)
        .innerJoin(matches, eq(playerImpactJobs.matchId, matches.id))
        .innerJoin(teams, eq(playerImpactJobs.teamId, teams.id))
        .innerJoin(sql`teams ht`, sql`ht.id = ${matches.homeTeamId}`)
        .innerJoin(sql`teams at`, sql`at.id = ${matches.awayTeamId}`)
        .leftJoin(sql`users cu`, sql`cu.id = ${playerImpactJobs.completedBy}`)
        .where(baseWhere)
        .orderBy(desc(matches.startTime), desc(playerImpactJobs.createdAt))
        .limit(limit)
        .offset(offset);

      const [{ total }] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(playerImpactJobs)
        .where(baseWhere);

      res.json({ jobs, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
    } catch (err) {
      console.error("[player-impact-routes] GET /jobs error:", err);
      res.status(500).json({ error: "Failed to fetch jobs" });
    }
  });

  // ── Pending count (for dashboard badge) ────────────────────────────────────
  app.get("/api/mod/player-impact-jobs/pending-count", requireAnalystOrMod, async (req: any, res: any) => {
    try {
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(playerImpactJobs)
        .where(eq(playerImpactJobs.status, "PENDING"));
      res.json({ pendingCount: count });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch pending count" });
    }
  });

  // ── Job detail ─────────────────────────────────────────────────────────────
  app.get("/api/mod/player-impact-jobs/:id", requireAnalystOrMod, async (req: any, res: any) => {
    try {
      const { id } = req.params;

      const [job] = await db
        .select({
          id: playerImpactJobs.id,
          matchId: playerImpactJobs.matchId,
          teamId: playerImpactJobs.teamId,
          league: playerImpactJobs.league,
          status: playerImpactJobs.status,
          createdAt: playerImpactJobs.createdAt,
          completedAt: playerImpactJobs.completedAt,
          completedBy: playerImpactJobs.completedBy,
          scoreHome: matches.scoreHome,
          scoreAway: matches.scoreAway,
          startTime: matches.startTime,
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          homeTeamName: sql<string>`ht.name`,
          homeTeamShort: sql<string>`ht.short_code`,
          awayTeamName: sql<string>`at.name`,
          awayTeamShort: sql<string>`at.short_code`,
          teamName: teams.name,
          teamShortCode: teams.shortCode,
        })
        .from(playerImpactJobs)
        .innerJoin(matches, eq(playerImpactJobs.matchId, matches.id))
        .innerJoin(teams, eq(playerImpactJobs.teamId, teams.id))
        .innerJoin(sql`teams ht`, sql`ht.id = ${matches.homeTeamId}`)
        .innerJoin(sql`teams at`, sql`at.id = ${matches.awayTeamId}`)
        .where(eq(playerImpactJobs.id, id));

      if (!job) return res.status(404).json({ error: "Job not found" });

      // Roster for this team
      const roster = await db
        .select()
        .from(playerImpact)
        .where(eq(playerImpact.teamId, job.teamId))
        .orderBy(playerImpact.playerName);

      // Audit trail for this job
      const audit = await db
        .select({
          id: playerImpactAudit.id,
          action: playerImpactAudit.action,
          performedAt: playerImpactAudit.performedAt,
          summary: playerImpactAudit.summary,
          performedByUsername: users.username,
        })
        .from(playerImpactAudit)
        .innerJoin(users, eq(playerImpactAudit.performedBy, users.id))
        .where(eq(playerImpactAudit.jobId, id))
        .orderBy(desc(playerImpactAudit.performedAt));

      // Who completed this job
      let completedByUsername: string | null = null;
      if (job.completedBy) {
        const [u] = await db.select({ username: users.username }).from(users).where(eq(users.id, job.completedBy));
        completedByUsername = u?.username ?? null;
      }

      res.json({ job: { ...job, completedByUsername }, roster, audit });
    } catch (err) {
      console.error("[player-impact-routes] GET /jobs/:id error:", err);
      res.status(500).json({ error: "Failed to fetch job detail" });
    }
  });

  // ── Complete a job ─────────────────────────────────────────────────────────
  app.post("/api/mod/player-impact-jobs/:id/complete", requireAnalystOrMod, async (req: any, res: any) => {
    try {
      const { id } = req.params;
      const user = req.staffUser;

      const [job] = await db.select().from(playerImpactJobs).where(eq(playerImpactJobs.id, id));
      if (!job) return res.status(404).json({ error: "Job not found" });
      if (job.status === "COMPLETED") return res.status(400).json({ error: "Job already completed" });

      await db.update(playerImpactJobs)
        .set({ status: "COMPLETED", completedBy: user.id, completedAt: new Date() })
        .where(eq(playerImpactJobs.id, id));

      await db.insert(playerImpactAudit).values({
        jobId: id,
        action: "JOB_COMPLETED",
        performedBy: user.id,
        summary: `Job marked complete`,
      });

      res.json({ success: true });
    } catch (err) {
      console.error("[player-impact-routes] POST /jobs/:id/complete error:", err);
      res.status(500).json({ error: "Failed to complete job" });
    }
  });

  // ── Roster for a team ──────────────────────────────────────────────────────
  app.get("/api/mod/player-impact", requireAnalystOrMod, async (req: any, res: any) => {
    try {
      const { teamId } = req.query;
      if (!teamId) return res.status(400).json({ error: "teamId required" });

      const roster = await db
        .select()
        .from(playerImpact)
        .where(eq(playerImpact.teamId, teamId as string))
        .orderBy(playerImpact.playerName);

      res.json({ roster });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch roster" });
    }
  });

  // ── Add player ─────────────────────────────────────────────────────────────
  app.post("/api/mod/player-impact", requireAnalystOrMod, async (req: any, res: any) => {
    try {
      const user = req.staffUser;
      const {
        teamId, playerName, position, status, injuryDescription,
        rating, projectedMinutes, jobId,
      } = req.body;

      if (!teamId || !playerName) {
        return res.status(400).json({ error: "teamId and playerName are required" });
      }

      // Guard: if a jobId is supplied, ensure the job is still PENDING
      if (jobId) {
        const [job] = await db.select({ status: playerImpactJobs.status }).from(playerImpactJobs).where(eq(playerImpactJobs.id, jobId));
        if (job?.status === "COMPLETED") return res.status(400).json({ error: "Job is already completed — roster is locked" });
      }

      // Check for existing player
      const [existing] = await db
        .select({ id: playerImpact.id })
        .from(playerImpact)
        .where(and(eq(playerImpact.teamId, teamId), eq(playerImpact.playerName, playerName)));

      if (existing) {
        return res.status(409).json({ error: "Player already exists for this team" });
      }

      const [inserted] = await db.insert(playerImpact).values({
        teamId,
        playerName: playerName.trim(),
        position: position ?? null,
        status: status ?? "ACTIVE",
        injuryDescription: injuryDescription ?? null,
        rating: rating != null ? parseFloat(rating) : null,
        projectedMinutes: projectedMinutes != null ? parseFloat(projectedMinutes) : 0,
        gameDate: new Date(),
        updatedAt: new Date(),
      }).returning();

      await db.insert(playerImpactAudit).values({
        jobId: jobId ?? null,
        playerImpactId: inserted.id,
        action: "PLAYER_ADDED",
        performedBy: user.id,
        summary: `Added ${playerName}${position ? ` (${position})` : ""} — Status: ${status ?? "ACTIVE"}`,
      });

      res.json({ player: inserted });
    } catch (err: any) {
      if (err?.code === "23505") {
        return res.status(409).json({ error: "Player already exists for this team" });
      }
      console.error("[player-impact-routes] POST /player-impact error:", err);
      res.status(500).json({ error: "Failed to add player" });
    }
  });

  // ── Update player ──────────────────────────────────────────────────────────
  app.put("/api/mod/player-impact/:id", requireAnalystOrMod, async (req: any, res: any) => {
    try {
      const user = req.staffUser;
      const { id } = req.params;
      const { position, status, injuryDescription, rating, projectedMinutes, jobId } = req.body;

      const [existing] = await db.select().from(playerImpact).where(eq(playerImpact.id, id));
      if (!existing) return res.status(404).json({ error: "Player not found" });

      // Guard: if a jobId is supplied, ensure the job is still PENDING
      if (jobId) {
        const [job] = await db.select({ status: playerImpactJobs.status }).from(playerImpactJobs).where(eq(playerImpactJobs.id, jobId));
        if (job?.status === "COMPLETED") return res.status(400).json({ error: "Job is already completed — roster is locked" });
      }

      const updates: Record<string, any> = { updatedAt: new Date() };
      if (position !== undefined) updates.position = position;
      if (status !== undefined) updates.status = status;
      if (injuryDescription !== undefined) updates.injuryDescription = injuryDescription;
      if (rating !== undefined) updates.rating = rating != null ? parseFloat(rating) : null;
      if (projectedMinutes !== undefined) updates.projectedMinutes = parseFloat(projectedMinutes);

      const [updated] = await db.update(playerImpact).set(updates).where(eq(playerImpact.id, id)).returning();

      const changes: string[] = [];
      if (status !== undefined && status !== existing.status) changes.push(`Status: ${existing.status} → ${status}`);
      if (rating !== undefined) changes.push(`Rating: ${rating}`);
      if (projectedMinutes !== undefined) changes.push(`Minutes: ${projectedMinutes}`);
      if (injuryDescription !== undefined && injuryDescription !== existing.injuryDescription) changes.push(`Injury: ${injuryDescription || "cleared"}`);

      await db.insert(playerImpactAudit).values({
        jobId: jobId ?? null,
        playerImpactId: id,
        action: "PLAYER_UPDATED",
        performedBy: user.id,
        summary: `Updated ${existing.playerName} — ${changes.join(", ") || "no changes"}`,
      });

      res.json({ player: updated });
    } catch (err) {
      console.error("[player-impact-routes] PUT /player-impact/:id error:", err);
      res.status(500).json({ error: "Failed to update player" });
    }
  });

  // ── Delete player ──────────────────────────────────────────────────────────
  app.delete("/api/mod/player-impact/:id", requireAnalystOrMod, async (req: any, res: any) => {
    try {
      const user = req.staffUser;
      const { id } = req.params;
      const { jobId } = req.body;

      const [existing] = await db.select().from(playerImpact).where(eq(playerImpact.id, id));
      if (!existing) return res.status(404).json({ error: "Player not found" });

      // Guard: if a jobId is supplied, ensure the job is still PENDING
      if (jobId) {
        const [job] = await db.select({ status: playerImpactJobs.status }).from(playerImpactJobs).where(eq(playerImpactJobs.id, jobId));
        if (job?.status === "COMPLETED") return res.status(400).json({ error: "Job is already completed — roster is locked" });
      }

      // Null out references in audit first to avoid FK violations
      await db.update(playerImpactAudit)
        .set({ playerImpactId: null })
        .where(eq(playerImpactAudit.playerImpactId, id));

      await db.delete(playerImpact).where(eq(playerImpact.id, id));

      await db.insert(playerImpactAudit).values({
        jobId: jobId ?? null,
        playerImpactId: null,
        action: "PLAYER_REMOVED",
        performedBy: user.id,
        summary: `Removed ${existing.playerName} from roster`,
      });

      res.json({ success: true });
    } catch (err) {
      console.error("[player-impact-routes] DELETE /player-impact/:id error:", err);
      res.status(500).json({ error: "Failed to delete player" });
    }
  });

  // ── Global audit log ───────────────────────────────────────────────────────
  app.get("/api/mod/player-impact-audit", requireAnalystOrMod, async (req: any, res: any) => {
    try {
      const page = Math.max(1, parseInt((req.query.page as string) || "1", 10));
      const limit = 50;
      const offset = (page - 1) * limit;

      const entries = await db
        .select({
          id: playerImpactAudit.id,
          action: playerImpactAudit.action,
          performedAt: playerImpactAudit.performedAt,
          summary: playerImpactAudit.summary,
          jobId: playerImpactAudit.jobId,
          playerImpactId: playerImpactAudit.playerImpactId,
          performedByUsername: users.username,
        })
        .from(playerImpactAudit)
        .innerJoin(users, eq(playerImpactAudit.performedBy, users.id))
        .orderBy(desc(playerImpactAudit.performedAt))
        .limit(limit)
        .offset(offset);

      const [{ total }] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(playerImpactAudit);

      res.json({ entries, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
    } catch (err) {
      console.error("[player-impact-routes] GET /audit error:", err);
      res.status(500).json({ error: "Failed to fetch audit log" });
    }
  });

  // ── Bulk reset team roster to Active ──────────────────────────────────────
  app.post("/api/mod/player-impact-bulk-reset", requireAnalystOrMod, async (req: any, res: any) => {
    try {
      const { teamId, jobId } = req.body;
      if (!teamId) return res.status(400).json({ error: "teamId required" });

      const updated = await db
        .update(playerImpact)
        .set({ status: "ACTIVE", injuryDescription: null, updatedAt: new Date() })
        .where(
          and(
            eq(playerImpact.teamId, teamId),
            sql`${playerImpact.status} != 'ACTIVE'`
          )
        )
        .returning({ id: playerImpact.id, playerName: playerImpact.playerName });

      if (jobId && updated.length > 0) {
        await db.insert(playerImpactAudit).values({
          jobId,
          action: "PLAYER_UPDATED",
          performedBy: req.staffUser.id,
          summary: `Bulk reset ${updated.length} player(s) to Active`,
        });
      }

      res.json({ success: true, resetCount: updated.length });
    } catch (err) {
      console.error("[player-impact-routes] POST /bulk-reset error:", err);
      res.status(500).json({ error: "Failed to reset roster" });
    }
  });

  // ── Staff stats summary (read-only, mod+) ──────────────────────────────────
  // Lets moderators see how many analyst stat entries exist for a match
  // so they can gauge data quality while reviewing a player impact job.
  app.get("/api/mod/match-staff-stats/:matchId", requireAnalystOrMod, async (req: any, res: any) => {
    try {
      const { matchId } = req.params;

      const entries = await db
        .select({
          teamName: staffPlayerStats.teamName,
          count: sql<number>`count(*)::int`,
        })
        .from(staffPlayerStats)
        .where(eq(staffPlayerStats.matchId, matchId))
        .groupBy(staffPlayerStats.teamName);

      const total = entries.reduce((sum, e) => sum + e.count, 0);

      res.json({ total, byTeam: entries });
    } catch (err) {
      console.error("[player-impact-routes] GET /match-staff-stats error:", err);
      res.status(500).json({ error: "Failed to fetch staff stats summary" });
    }
  });
}
