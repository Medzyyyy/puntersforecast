/**
 * Staff Data Management Routes
 * Accessible by: superadmin, admin, analyst (NOT moderator)
 *
 * Routes:
 *  GET  /api/staff/upcoming-matches        — list upcoming matches (48h window, filterable by sport)
 *  GET  /api/staff/intel/:matchId          — get intel entry for a match (or null)
 *  POST /api/staff/intel                   — create or update intel entry
 *  GET  /api/staff/completed-matches       — list recently completed matches needing player stats
 *  GET  /api/staff/player-stats/:matchId   — get player stats entries for a match
 *  POST /api/staff/player-stats            — upsert a player stat entry
 *  DELETE /api/staff/player-stats/:id      — delete a player stat entry
 *  GET  /api/staff/audit-log               — paginated staff audit log
 *  GET  /api/staff/sourcing-guide          — return sourcing guide text content
 */

import type { Express } from "express";
import { db } from "./db";
import { storage } from "./storage";
import {
  matches,
  teams,
  staffMatchIntel,
  staffPlayerStats,
  staffAuditLog,
  playerImpact,
  playerImpactJobs,
} from "@shared/schema";
import { eq, and, gte, lte, desc, or, sql } from "drizzle-orm";
import { z } from "zod";
import { isAuthenticated } from "./custom-auth";

const TIER_RATINGS: Record<string, number> = { KEY: 9, STARTER: 7, ROTATION: 5, BENCH: 2 };
const INJURY_STATUS_MAP: Record<string, string> = { Active: "ACTIVE", Questionable: "QUESTIONABLE", Doubtful: "DOUBTFUL", Out: "OUT" };

function isoNow() {
  return new Date();
}

async function requireStaff(req: any, res: any, next: any) {
  const userId = req.session?.userId;
  if (!userId) return res.status(401).json({ error: "Authentication required" });
  const user = await storage.getUser(userId);
  if (!user) return res.status(401).json({ error: "User not found" });
  if (!user.isSuperAdmin && !user.isAdmin && !user.isAnalyst) {
    return res.status(403).json({ error: "Staff access required" });
  }
  req.staffUser = user;
  next();
}

// Allows staff AND moderators — used for lightweight read-only endpoints like pending-count
async function requireStaffOrMod(req: any, res: any, next: any) {
  const userId = req.session?.userId;
  if (!userId) return res.status(401).json({ error: "Authentication required" });
  const user = await storage.getUser(userId);
  if (!user) return res.status(401).json({ error: "User not found" });
  if (!user.isSuperAdmin && !user.isAdmin && !user.isAnalyst && !user.isModerator) {
    return res.status(403).json({ error: "Staff or moderator access required" });
  }
  req.staffUser = user;
  next();
}

function logStaffAction(opts: {
  performedBy: string;
  actionType: string;
  targetId?: string;
  detail?: string;
}) {
  db.insert(staffAuditLog)
    .values({
      performedBy: opts.performedBy,
      actionType: opts.actionType,
      targetId: opts.targetId ?? null,
      detail: opts.detail ?? null,
    })
    .catch((e) => console.error("[STAFF AUDIT]", e.message));
}

const SOURCING_GUIDE = `NBA
Injury reports are mandatory and published by law by 5pm local time the day before every game. Always use the official source first.
- Primary — Official NBA injury report: https://official.nba.com/nba-injury-report-2025-26-season
- Backup — ESPN: https://www.espn.com/nba/injuries
- Minutes per game: https://www.basketball-reference.com — search the player, look at current season stats, MPG column
- If you can't find a player: Mark as Active, leave injury notes blank, enter their season average MPG from Basketball Reference
Status definitions: Out | Doubtful | Questionable | Active (Probable / not mentioned)

---

EPL
EPL clubs don't have a mandated injury reporting system so you need two sources cross-referenced.
- Primary — Official Premier League: https://www.premierleague.com/en/latest-player-injuries
- Backup — BBC Sport or Sky Sports: search "[team name] injury news" on the day
- Most detailed tracker: https://www.premierinjuries.com/injury-table.php
- Minutes per game: https://fbref.com — search the player, look at playing time tab
Status definitions: Out | Doubtful | Questionable | Active (no mention or confirmed available)
If you can't find a player: Mark Active, leave blank

---

NFL
NFL teams are legally required to publish injury reports Wednesday, Thursday, and Friday of game week. Friday's report is the most important.
- Primary — Official NFL: https://www.nfl.com/injuries
- Backup — ESPN: https://www.espn.com/nfl/injuries
- Snaps not minutes: https://www.pro-football-reference.com — search the player, look at snap count percentage
Status definitions (official NFL): Out | Doubtful (<25% chance) | Questionable (~50/50) | Active (Probable / not on report)

---

MLB
MLB uses an Injured List system rather than game-by-game status. Check both the IL and the day-of lineup.
- Primary — Official MLB: https://www.mlb.com/injury-report
- Backup — ESPN: https://www.espn.com/mlb/injuries
- Most detailed: https://www.fangraphs.com/roster-resource/injury-report
- Plate appearances / innings pitched: https://www.baseball-reference.com
Status definitions: Out (10-day / 60-day IL) | Doubtful (day-to-day, unlikely) | Questionable (day-to-day, no confirmation) | Active

---

AFL
AFL clubs publish team selections Thursday or Friday before weekend games.
- Primary — Official AFL: https://www.afl.com.au/matches/injury-list
- Most detailed tracker: https://www.footywire.com/afl/footy/injury_list
- Backup — SEN: https://www.sen.com.au — search the team name
- TOG% × 120 minutes = approximate time on ground
Status definitions: Out (omitted from 23 / confirmed injured) | Doubtful (emergency / fitness test) | Questionable (carrying knock but training) | Active (named in 23 / no mention)
If you can't find a player: Mark Active, leave blank

---

Universal rule
If a player is not mentioned anywhere and you cannot find any information about them — mark them Active with no injury notes. The model already handles missing data gracefully. A blank entry is always better than a guess.`;

export function registerStaffRoutes(app: Express) {
  /**
   * GET /api/staff/upcoming-matches
   * Returns upcoming matches within 72h, optionally filtered by sport.
   */
  app.get("/api/staff/upcoming-matches", isAuthenticated, requireStaff, async (req: any, res) => {
    try {
      const sport = (req.query.sport as string | undefined)?.toUpperCase();
      const now = new Date();
      const windowEnd = new Date(now.getTime() + 72 * 60 * 60 * 1000);

      const rows = await db
        .select({
          id: matches.id,
          sport: matches.sport,
          league: matches.league,
          startTime: matches.startTime,
          status: matches.status,
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          homeTeamName: sql<string>`ht.name`,
          awayTeamName: sql<string>`at.name`,
          hasIntel: sql<boolean>`(
            SELECT COUNT(*) > 0 FROM staff_match_intel smi WHERE smi.match_id = ${matches.id}
          )`,
        })
        .from(matches)
        .leftJoin(sql`teams ht`, sql`ht.id = ${matches.homeTeamId}`)
        .leftJoin(sql`teams at`, sql`at.id = ${matches.awayTeamId}`)
        .where(
          and(
            gte(matches.startTime, now),
            lte(matches.startTime, windowEnd),
            sport ? eq(matches.league, sport) : undefined
          )
        )
        .orderBy(matches.startTime)
        .limit(100);

      res.json({ matches: rows });
    } catch (error) {
      console.error("[STAFF] Error fetching upcoming matches:", error);
      res.status(500).json({ error: "Failed to fetch upcoming matches" });
    }
  });

  /**
   * GET /api/staff/intel/:matchId
   * Returns intel entry for a match, or null if not yet created.
   */
  app.get("/api/staff/intel/:matchId", isAuthenticated, requireStaff, async (req: any, res) => {
    try {
      const { matchId } = req.params;
      const [intel] = await db
        .select()
        .from(staffMatchIntel)
        .where(eq(staffMatchIntel.matchId, matchId))
        .limit(1);

      res.json({ intel: intel ?? null });
    } catch (error) {
      console.error("[STAFF] Error fetching intel:", error);
      res.status(500).json({ error: "Failed to fetch intel" });
    }
  });

  /**
   * POST /api/staff/intel
   * Create or update intel entry for a match.
   */
  const injuryEntrySchema = z.object({
    playerName: z.string(),
    status: z.enum(["Active", "Questionable", "Doubtful", "Out"]),
    injuryNote: z.string().optional(),
    minutesPerGame: z.number().nullable().optional(),
    tier: z.enum(["KEY", "STARTER", "ROTATION", "BENCH"]).nullable().optional(),
  });

  const intelSchema = z.object({
    matchId: z.string(),
    sport: z.enum(["NBA", "EPL", "NFL", "MLB", "AFL"]),
    homeInjuries: z.array(injuryEntrySchema).default([]),
    awayInjuries: z.array(injuryEntrySchema).default([]),
    homeLineup: z.array(z.string()).default([]),
    awayLineup: z.array(z.string()).default([]),
    notes: z.string().optional(),
    lineSpread: z.number().nullable().optional(),
    lineTotal: z.number().nullable().optional(),
    status: z.enum(["draft", "submitted"]).default("draft"),
  });

  app.post("/api/staff/intel", isAuthenticated, requireStaff, async (req: any, res) => {
    try {
      const body = intelSchema.parse(req.body);
      const userId = req.staffUser.id;

      // Check if existing entry
      const [existing] = await db
        .select({ id: staffMatchIntel.id })
        .from(staffMatchIntel)
        .where(eq(staffMatchIntel.matchId, body.matchId))
        .limit(1);

      let result;
      if (existing) {
        const [updated] = await db
          .update(staffMatchIntel)
          .set({
            submittedBy: userId,
            homeInjuries: JSON.parse(JSON.stringify(body.homeInjuries)),
            awayInjuries: JSON.parse(JSON.stringify(body.awayInjuries)),
            homeLineup: JSON.parse(JSON.stringify(body.homeLineup)),
            awayLineup: JSON.parse(JSON.stringify(body.awayLineup)),
            notes: body.notes,
            lineSpread: body.lineSpread ?? null,
            lineTotal: body.lineTotal ?? null,
            status: body.status,
            updatedAt: new Date(),
          })
          .where(eq(staffMatchIntel.id, existing.id))
          .returning();
        result = updated;
        logStaffAction({ performedBy: userId, actionType: "UPDATE_INTEL", targetId: body.matchId, detail: `status=${body.status}` });
      } else {
        const [created] = await db
          .insert(staffMatchIntel)
          .values({
            matchId: body.matchId,
            sport: body.sport,
            submittedBy: userId,
            homeInjuries: JSON.parse(JSON.stringify(body.homeInjuries)),
            awayInjuries: JSON.parse(JSON.stringify(body.awayInjuries)),
            homeLineup: JSON.parse(JSON.stringify(body.homeLineup)),
            awayLineup: JSON.parse(JSON.stringify(body.awayLineup)),
            notes: body.notes,
            lineSpread: body.lineSpread ?? null,
            lineTotal: body.lineTotal ?? null,
            status: body.status,
          })
          .returning();
        result = created;
        logStaffAction({ performedBy: userId, actionType: "SUBMIT_INTEL", targetId: body.matchId, detail: `sport=${body.sport}` });
      }

      // Upsert player_impact records from injury data (sync roster health)
      try {
        const [matchData] = await db
          .select({ homeTeamId: matches.homeTeamId, awayTeamId: matches.awayTeamId, startTime: matches.startTime })
          .from(matches)
          .where(eq(matches.id, body.matchId))
          .limit(1);

        if (matchData) {
          type InjuryEntry = z.infer<typeof injuryEntrySchema>;
          const upsertPlayers = async (teamId: string, injuries: InjuryEntry[]) => {
            for (const inj of injuries) {
              if (!inj.playerName.trim()) continue;
              const piStatus = INJURY_STATUS_MAP[inj.status] ?? "ACTIVE";
              const rating = inj.tier ? (TIER_RATINGS[inj.tier] ?? null) : null;
              await db.insert(playerImpact).values({
                teamId,
                playerName: inj.playerName.trim(),
                status: piStatus,
                injuryDescription: inj.injuryNote ?? null,
                projectedMinutes: inj.minutesPerGame ?? 0,
                ...(rating !== null ? { rating } : {}),
                gameDate: matchData.startTime,
                matchId: body.matchId,
                updatedAt: new Date(),
              }).onConflictDoUpdate({
                target: [playerImpact.teamId, playerImpact.playerName],
                set: {
                  status: piStatus,
                  injuryDescription: inj.injuryNote ?? null,
                  ...(inj.minutesPerGame !== undefined ? { projectedMinutes: inj.minutesPerGame ?? 0 } : {}),
                  ...(rating !== null ? { rating } : {}),
                  gameDate: matchData.startTime,
                  matchId: body.matchId,
                  updatedAt: new Date(),
                },
              });
            }
          };
          await Promise.all([
            upsertPlayers(matchData.homeTeamId, body.homeInjuries),
            upsertPlayers(matchData.awayTeamId, body.awayInjuries),
          ]);
        }
      } catch (syncErr) {
        console.error("[STAFF] Non-fatal: player_impact sync failed:", syncErr);
      }

      res.json({ intel: result });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation error", details: error.errors });
      }
      console.error("[STAFF] Error saving intel:", error);
      res.status(500).json({ error: "Failed to save intel" });
    }
  });

  /**
   * GET /api/staff/completed-matches
   * Returns recently completed matches (last 7 days) for player stats entry.
   * NBA is excluded (fully automated).
   */
  app.get("/api/staff/completed-matches", isAuthenticated, requireStaff, async (req: any, res) => {
    try {
      const sport = (req.query.sport as string | undefined)?.toUpperCase();
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

      const rows = await db
        .select({
          id: matches.id,
          sport: matches.sport,
          league: matches.league,
          startTime: matches.startTime,
          status: matches.status,
          scoreHome: matches.scoreHome,
          scoreAway: matches.scoreAway,
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          homeTeamName: sql<string>`ht.name`,
          awayTeamName: sql<string>`at.name`,
          playerStatsCount: sql<number>`(
            SELECT COUNT(*) FROM staff_player_stats sps WHERE sps.match_id = ${matches.id}
          )`,
          playerImpactPending: sql<number>`(
            SELECT COUNT(*) FROM player_impact_jobs pij WHERE pij.match_id = ${matches.id} AND pij.status = 'PENDING'
          )`,
          playerImpactCompleted: sql<number>`(
            SELECT COUNT(*) FROM player_impact_jobs pij WHERE pij.match_id = ${matches.id} AND pij.status = 'COMPLETED'
          )`,
        })
        .from(matches)
        .leftJoin(sql`teams ht`, sql`ht.id = ${matches.homeTeamId}`)
        .leftJoin(sql`teams at`, sql`at.id = ${matches.awayTeamId}`)
        .where(
          and(
            eq(matches.status, "FINISHED"),
            gte(matches.startTime, sevenDaysAgo),
            // Exclude NBA (fully automated)
            sql`${matches.league} != 'NBA'`,
            sport ? eq(matches.league, sport) : undefined
          )
        )
        .orderBy(desc(matches.startTime))
        .limit(100);

      res.json({ matches: rows });
    } catch (error) {
      console.error("[STAFF] Error fetching completed matches:", error);
      res.status(500).json({ error: "Failed to fetch completed matches" });
    }
  });

  /**
   * GET /api/staff/player-stats/:matchId
   * Returns all player stat entries for a match.
   */
  app.get("/api/staff/player-stats/:matchId", isAuthenticated, requireStaff, async (req: any, res) => {
    try {
      const { matchId } = req.params;
      const rows = await db
        .select()
        .from(staffPlayerStats)
        .where(eq(staffPlayerStats.matchId, matchId))
        .orderBy(staffPlayerStats.teamName, staffPlayerStats.playerName);

      res.json({ playerStats: rows });
    } catch (error) {
      console.error("[STAFF] Error fetching player stats:", error);
      res.status(500).json({ error: "Failed to fetch player stats" });
    }
  });

  /**
   * POST /api/staff/player-stats
   * Upsert a player stat entry (insert or update by matchId+playerName+teamName).
   */
  const playerStatsSchema = z.object({
    matchId: z.string(),
    sport: z.enum(["EPL", "NFL", "MLB", "AFL"]),
    playerName: z.string().min(1),
    teamName: z.string().min(1),
    stats: z.record(z.any()),
  });

  app.post("/api/staff/player-stats", isAuthenticated, requireStaff, async (req: any, res) => {
    try {
      const body = playerStatsSchema.parse(req.body);
      const userId = req.staffUser.id;

      const [existing] = await db
        .select({ id: staffPlayerStats.id })
        .from(staffPlayerStats)
        .where(
          and(
            eq(staffPlayerStats.matchId, body.matchId),
            eq(staffPlayerStats.playerName, body.playerName),
            eq(staffPlayerStats.teamName, body.teamName)
          )
        )
        .limit(1);

      let result;
      if (existing) {
        const [updated] = await db
          .update(staffPlayerStats)
          .set({ stats: JSON.parse(JSON.stringify(body.stats)), submittedBy: userId })
          .where(eq(staffPlayerStats.id, existing.id))
          .returning();
        result = updated;
        logStaffAction({ performedBy: userId, actionType: "UPDATE_PLAYER_STATS", targetId: body.matchId, detail: `${body.playerName} (${body.sport})` });
      } else {
        const [created] = await db
          .insert(staffPlayerStats)
          .values({
            matchId: body.matchId,
            sport: body.sport,
            playerName: body.playerName,
            teamName: body.teamName,
            submittedBy: userId,
            stats: JSON.parse(JSON.stringify(body.stats)),
          })
          .returning();
        result = created;
        logStaffAction({ performedBy: userId, actionType: "SUBMIT_PLAYER_STATS", targetId: body.matchId, detail: `${body.playerName} (${body.sport})` });
      }

      res.json({ playerStats: result });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation error", details: error.errors });
      }
      console.error("[STAFF] Error saving player stats:", error);
      res.status(500).json({ error: "Failed to save player stats" });
    }
  });

  /**
   * DELETE /api/staff/player-stats/:id
   * Delete a player stat entry.
   */
  app.delete("/api/staff/player-stats/:id", isAuthenticated, requireStaff, async (req: any, res) => {
    try {
      const { id } = req.params;
      const userId = req.staffUser.id;

      const [deleted] = await db
        .delete(staffPlayerStats)
        .where(eq(staffPlayerStats.id, id))
        .returning();

      if (!deleted) return res.status(404).json({ error: "Entry not found" });

      logStaffAction({ performedBy: userId, actionType: "DELETE_PLAYER_STATS", targetId: id, detail: `${deleted.playerName}` });
      res.json({ success: true });
    } catch (error) {
      console.error("[STAFF] Error deleting player stats:", error);
      res.status(500).json({ error: "Failed to delete player stats" });
    }
  });

  /**
   * GET /api/staff/audit-log
   * Paginated staff audit log (admin-only view of all, analyst sees own).
   */
  app.get("/api/staff/audit-log", isAuthenticated, requireStaff, async (req: any, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const limit = 50;
      const offset = (page - 1) * limit;
      const userId = req.staffUser.id;
      const isAdminUser = req.staffUser.isAdmin;

      const whereClause = isAdminUser ? undefined : eq(staffAuditLog.performedBy, userId);

      const [entries, countResult] = await Promise.all([
        db
          .select({
            id: staffAuditLog.id,
            performedBy: staffAuditLog.performedBy,
            performerUsername: sql<string>`u.username`,
            actionType: staffAuditLog.actionType,
            targetId: staffAuditLog.targetId,
            detail: staffAuditLog.detail,
            createdAt: staffAuditLog.createdAt,
          })
          .from(staffAuditLog)
          .leftJoin(sql`users u`, sql`u.id = ${staffAuditLog.performedBy}`)
          .where(whereClause)
          .orderBy(desc(staffAuditLog.createdAt))
          .limit(limit)
          .offset(offset),
        db
          .select({ count: sql<number>`count(*)` })
          .from(staffAuditLog)
          .where(whereClause),
      ]);

      const total = Number(countResult[0]?.count ?? 0);

      res.json({
        entries,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      });
    } catch (error) {
      console.error("[STAFF] Error fetching audit log:", error);
      res.status(500).json({ error: "Failed to fetch audit log" });
    }
  });

  /**
   * GET /api/staff/sourcing-guide
   * Returns the sourcing guide content as text.
   */
  app.get("/api/staff/sourcing-guide", isAuthenticated, requireStaff, (_req, res) => {
    res.json({ guide: SOURCING_GUIDE });
  });

  /**
   * GET /api/staff/pending-count
   * Returns the count of staff_match_intel rows with status='pending' for
   * upcoming matches (next 7 days). Accessible by staff AND moderators.
   */
  app.get("/api/staff/pending-count", isAuthenticated, requireStaffOrMod, async (_req, res) => {
    try {
      const now = new Date();
      const windowEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // 7-day window

      const [{ count }] = await db
        .select({ count: sql<number>`count(*)` })
        .from(staffMatchIntel)
        .innerJoin(matches, eq(staffMatchIntel.matchId, matches.id))
        .where(
          and(
            eq(staffMatchIntel.status, "pending"),
            gte(matches.startTime, now),
            lte(matches.startTime, windowEnd)
          )
        );

      res.json({ pendingCount: Number(count ?? 0) });
    } catch (error) {
      console.error("[STAFF] Error fetching pending count:", error);
      res.status(500).json({ error: "Failed to fetch pending count" });
    }
  });

  /**
   * GET /api/staff/team-players/:teamId
   * Returns the player roster for a team from the player_impact table.
   * Used by the player name combobox in the Completed Games stats form
   * to enforce consistent player naming.
   */
  app.get("/api/staff/team-players/:teamId", isAuthenticated, requireStaff, async (req: any, res) => {
    try {
      const { teamId } = req.params;
      const players = await db
        .select({
          id: playerImpact.id,
          playerName: playerImpact.playerName,
          position: playerImpact.position,
          status: playerImpact.status,
          injuryDescription: playerImpact.injuryDescription,
          projectedMinutes: playerImpact.projectedMinutes,
          rating: playerImpact.rating,
          matchId: playerImpact.matchId,
        })
        .from(playerImpact)
        .where(eq(playerImpact.teamId, teamId))
        .orderBy(playerImpact.playerName);
      res.json({ players });
    } catch (error) {
      console.error("[STAFF] Error fetching team players:", error);
      res.status(500).json({ error: "Failed to fetch team players" });
    }
  });

  /**
   * GET /api/staff/todo-summary
   * Returns counts for analyst dashboard: upcoming matches needing intel,
   * and completed matches with pending player_impact jobs.
   */
  app.get("/api/staff/todo-summary", isAuthenticated, requireStaff, async (_req, res) => {
    try {
      const now = new Date();
      const windowEnd = new Date(now.getTime() + 72 * 60 * 60 * 1000);
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

      const [{ upcomingNeedingIntel }] = await db
        .select({ upcomingNeedingIntel: sql<number>`count(*)::int` })
        .from(matches)
        .where(
          and(
            gte(matches.startTime, now),
            lte(matches.startTime, windowEnd),
            sql`${matches.league} != 'NBA'`,
            sql`NOT EXISTS (SELECT 1 FROM staff_match_intel smi WHERE smi.match_id = ${matches.id})`
          )
        );

      const [{ completedNeedingRoster }] = await db
        .select({ completedNeedingRoster: sql<number>`count(distinct ${playerImpactJobs.matchId})::int` })
        .from(playerImpactJobs)
        .innerJoin(matches, eq(playerImpactJobs.matchId, matches.id))
        .where(
          and(
            eq(playerImpactJobs.status, "PENDING"),
            gte(matches.startTime, sevenDaysAgo),
            eq(matches.status, "FINISHED")
          )
        );

      res.json({ upcomingNeedingIntel, completedNeedingRoster });
    } catch (error) {
      console.error("[STAFF] Error fetching todo summary:", error);
      res.status(500).json({ error: "Failed to fetch todo summary" });
    }
  });
}
