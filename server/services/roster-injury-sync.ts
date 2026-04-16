/**
 * Nightly Roster & Injury Sync
 *
 * Strategy:
 *  - Rosters are derived from player_game_stats (every player who appeared in the
 *    last 30 days is treated as an active roster member). This reuses the
 *    boxscore ingestion already running for NBA/NHL/NRL and avoids needing
 *    a separate roster API per sport.
 *  - Injuries come from ESPN's public injury endpoint and update player_impact
 *    rows in-place (status + injuryDescription). Players reported OUT/QUESTIONABLE
 *    are flipped from ACTIVE to the reported status.
 *  - On each run, players who appear in the injury report but not yet in
 *    player_impact are inserted on the fly so the /injuries endpoint is correct.
 */

import { db } from "../db";
import { teams, playerImpact, playerGameStats, matches } from "@shared/schema";
import { eq, and, sql, inArray, gte } from "drizzle-orm";
import { getInjuriesForTeam, type InjuryReport } from "./espn-injuries";

const ROSTER_LOOKBACK_DAYS = 30;

// Map our sport ID → ESPN sport key used by getInjuriesForTeam
const SPORT_TO_ESPN: Record<string, string> = {
  NBA: "NBA",
  NFL: "NFL",
  NHL: "NHL",
  MLB: "MLB",
  EPL: "EPL",
  // NRL / AFL — no ESPN support, will be skipped by getInjuriesForTeam
};

// Normalize ESPN injury status strings → our enum
function normalizeInjuryStatus(raw: string): "OUT" | "QUESTIONABLE" | "DOUBTFUL" | "ACTIVE" {
  const s = raw.toUpperCase();
  if (s.includes("OUT")) return "OUT";
  if (s.includes("DOUBT")) return "DOUBTFUL";
  if (s.includes("QUESTION") || s.includes("DAY")) return "QUESTIONABLE";
  return "ACTIVE";
}

interface SyncResult {
  sport: string;
  rosters_upserted: number;
  injuries_applied: number;
  errors: string[];
}

/**
 * Refresh rosters for a sport by treating every player seen in the last
 * ROSTER_LOOKBACK_DAYS as an active roster member.
 *
 * Idempotent — uses ON CONFLICT (team_id, player_name) to upsert and bumps
 * updatedAt so the data-coverage endpoint can show freshness.
 */
export async function syncRostersFromGameStats(sportId: string): Promise<{ upserted: number }> {
  const cutoff = new Date(Date.now() - ROSTER_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

  // Distinct (player_name, team_id, position) per recent game stat row, scoped to this league.
  // We filter by `matches.start_time` (actual game date) — not `player_game_stats.created_at`
  // (ingestion time) — so historical backfills don't accidentally mark long-retired players active.
  const recentPlayers = await db
    .selectDistinct({
      playerName: playerGameStats.playerName,
      teamId: playerGameStats.teamId,
      position: playerGameStats.position,
      playerApiId: playerGameStats.playerApiId,
    })
    .from(playerGameStats)
    .innerJoin(teams, eq(playerGameStats.teamId, teams.id))
    .innerJoin(matches, eq(matches.id, playerGameStats.matchId))
    .where(and(eq(teams.league, sportId), gte(matches.startTime, cutoff)));

  if (recentPlayers.length === 0) {
    return { upserted: 0 };
  }

  // Dedupe by (teamId, playerName) — selectDistinct still returns multiple rows
  // when position or playerApiId differ across appearances, which would break
  // ON CONFLICT (it can't update the same row twice in one statement).
  const seen = new Map<string, typeof recentPlayers[0]>();
  for (const p of recentPlayers) {
    const key = `${p.teamId}|${p.playerName}`;
    if (!seen.has(key)) seen.set(key, p);
  }
  const uniquePlayers = Array.from(seen.values());

  let upserted = 0;
  const now = new Date();

  // Bulk in chunks to keep the SQL size reasonable
  const CHUNK = 100;
  for (let i = 0; i < uniquePlayers.length; i += CHUNK) {
    const chunk = uniquePlayers.slice(i, i + CHUNK);
    try {
      const inserted = await db
        .insert(playerImpact)
        .values(
          chunk.map((p) => ({
            teamId: p.teamId,
            playerName: p.playerName,
            position: p.position ?? null,
            playerApiId: p.playerApiId ?? null,
            gameDate: now,
            status: "ACTIVE" as const,
            projectedMinutes: 0,
          })),
        )
        .onConflictDoUpdate({
          target: [playerImpact.teamId, playerImpact.playerName],
          // On re-sync: only bump updatedAt + position; preserve existing injury status
          // (the injury sync that runs after will overwrite when relevant)
          set: {
            position: sql`EXCLUDED.position`,
            playerApiId: sql`EXCLUDED.player_api_id`,
            updatedAt: now,
          },
        })
        .returning({ id: playerImpact.id });
      upserted += inserted.length;
    } catch (err) {
      console.warn(`[ROSTER-SYNC] ${sportId} chunk failed:`, err instanceof Error ? err.message : String(err));
    }
  }

  return { upserted };
}

/**
 * Refresh injury statuses for a sport via ESPN's public injury endpoint.
 *
 * For each team in the sport, fetch the injury report and update player_impact
 * rows. Players reported as injured but not yet on the roster get inserted.
 * Players whose injury has cleared (no longer in the report) are reset to ACTIVE.
 */
export async function syncInjuriesForSport(sportId: string): Promise<{ applied: number; errors: string[] }> {
  const espnKey = SPORT_TO_ESPN[sportId];
  if (!espnKey) {
    return { applied: 0, errors: [`No ESPN injury source for ${sportId}`] };
  }

  const errors: string[] = [];

  // Get every team in this league with a known abbreviation (needed for ESPN call)
  const sportTeams = await db
    .select({
      id: teams.id,
      name: teams.name,
      abbreviation: teams.abbreviation,
    })
    .from(teams)
    .where(eq(teams.league, sportId));

  // Aggregate all reported (teamId, playerName) pairs so we can reset cleared
  // injuries back to ACTIVE without false-positives across same-named players
  // on different teams.
  const allInjuredKeys = new Set<string>();
  const keyOf = (teamId: string, playerName: string) => `${teamId}|${playerName}`;
  let applied = 0;
  const now = new Date();

  for (const team of sportTeams) {
    if (!team.abbreviation) continue;

    let reports: InjuryReport[] = [];
    try {
      reports = await getInjuriesForTeam(team.abbreviation, team.name, espnKey);
    } catch (err) {
      errors.push(`[${sportId}] ${team.name}: ${err instanceof Error ? err.message : "fetch failed"}`);
      continue;
    }

    for (const report of reports) {
      const status = normalizeInjuryStatus(report.status);
      allInjuredKeys.add(keyOf(team.id, report.playerName));

      try {
        await db
          .insert(playerImpact)
          .values({
            teamId: team.id,
            playerName: report.playerName,
            gameDate: now,
            status,
            injuryDescription: report.description ?? null,
            projectedMinutes: 0,
          })
          .onConflictDoUpdate({
            target: [playerImpact.teamId, playerImpact.playerName],
            set: {
              status,
              injuryDescription: report.description ?? null,
              updatedAt: now,
            },
          });
        applied++;
      } catch (err) {
        errors.push(`[${sportId}] upsert ${report.playerName}: ${err instanceof Error ? err.message : "unknown"}`);
      }
    }
  }

  // Reset cleared injuries: anyone in this league marked non-ACTIVE who is no
  // longer in any team's injury report → ACTIVE.
  if (sportTeams.length > 0) {
    const teamIds = sportTeams.map((t) => t.id);
    const previouslyInjured = await db
      .select({ id: playerImpact.id, teamId: playerImpact.teamId, playerName: playerImpact.playerName })
      .from(playerImpact)
      .where(and(inArray(playerImpact.teamId, teamIds), sql`${playerImpact.status} <> 'ACTIVE'`));

    const cleared = previouslyInjured.filter((p) => !allInjuredKeys.has(keyOf(p.teamId, p.playerName)));
    if (cleared.length > 0) {
      await db
        .update(playerImpact)
        .set({ status: "ACTIVE", injuryDescription: null, updatedAt: now })
        .where(inArray(playerImpact.id, cleared.map((c) => c.id)));
    }
  }

  return { applied, errors };
}

/**
 * Run roster + injury sync for every sport ID provided.
 */
export async function syncRostersAndInjuriesForSports(sportIds: string[]): Promise<SyncResult[]> {
  const results: SyncResult[] = [];

  for (const sportId of sportIds) {
    console.log(`[NIGHTLY-SYNC] ${sportId}: starting roster + injury sync`);
    const errors: string[] = [];
    let rostersUpserted = 0;
    let injuriesApplied = 0;

    try {
      const r = await syncRostersFromGameStats(sportId);
      rostersUpserted = r.upserted;
      console.log(`[NIGHTLY-SYNC] ${sportId}: rosters upserted = ${r.upserted}`);
    } catch (err) {
      errors.push(`roster: ${err instanceof Error ? err.message : "unknown"}`);
    }

    try {
      const r = await syncInjuriesForSport(sportId);
      injuriesApplied = r.applied;
      errors.push(...r.errors);
      console.log(`[NIGHTLY-SYNC] ${sportId}: injuries applied = ${r.applied} (errors: ${r.errors.length})`);
    } catch (err) {
      errors.push(`injuries: ${err instanceof Error ? err.message : "unknown"}`);
    }

    results.push({
      sport: sportId,
      rosters_upserted: rostersUpserted,
      injuries_applied: injuriesApplied,
      errors,
    });
  }

  return results;
}
