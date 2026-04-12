/**
 * Historical Player Stats Backfill Service
 * 
 * Fetches and stores player statistics for completed NBA and NRL games to enable
 * enhanced ML training with historical data.
 */

import { db } from "../db";
import { matches, playerGameStats } from "@shared/schema";
import { eq, and, isNotNull, sql } from "drizzle-orm";
import { storage } from "../storage";

/**
 * Backfill player stats for completed NBA matches
 * 
 * @param limit - Maximum number of matches to process
 * @param dryRun - If true, only log what would be done without saving
 * @returns Backfill statistics
 */
export async function backfillPlayerStats(
  limit: number = 50,
  dryRun: boolean = false
): Promise<{
  processed: number;
  successful: number;
  failed: number;
  skipped: number;
}> {
  console.log(`[BACKFILL] Starting player stats backfill (limit: ${limit}, dryRun: ${dryRun})`);
  
  let processed = 0;
  let successful = 0;
  let failed = 0;
  let skipped = 0;
  
  try {
    // Find completed NBA matches that don't have player stats
    const completedMatches = await db
      .select({
        id: matches.id,
        externalId: matches.externalId,
        homeTeamId: matches.homeTeamId,
        awayTeamId: matches.awayTeamId,
        startTime: matches.startTime,
      })
      .from(matches)
      .where(and(
        eq(matches.league, "NBA"),
        eq(matches.status, "FINAL"),
        isNotNull(matches.scoreHome),
        isNotNull(matches.scoreAway),
        isNotNull(matches.externalId)
      ))
      .orderBy(sql`${matches.startTime} DESC`) // Most recent first
      .limit(2000); // Fetch all completed matches (query is fast; backfill limit controls actual work)
    
    console.log(`[BACKFILL] Found ${completedMatches.length} completed NBA matches to check`);
    
    for (const match of completedMatches) {
      if (processed >= limit) {
        console.log(`[BACKFILL] Reached processing limit of ${limit}`);
        break;
      }
      
      // Check which teams already have stats for this match
      const existingStats = await storage.getPlayerGameStatsByMatch(match.id);
      const teamsWithStats = new Set(existingStats.map((s: any) => s.teamId));
      
      // Skip only if BOTH teams already have stats
      const bothTeamsCovered =
        teamsWithStats.has(match.homeTeamId) && teamsWithStats.has(match.awayTeamId);
      
      if (bothTeamsCovered) {
        skipped++;
        continue;
      }
      
      processed++;
      
      try {
        console.log(`[BACKFILL] [${processed}/${limit}] Processing match ${match.id} (${match.externalId})`);
        
        // Import ESPN functions
        const { fetchNBAGameSummary, parseESPNPlayerStats } = await import("./espn-news");
        
        // Fetch game summary with boxscore (externalId is guaranteed non-null by WHERE clause)
        const gameSummary = await fetchNBAGameSummary(match.externalId!);
        
        if (!gameSummary?.boxscore) {
          console.log(`[BACKFILL] No boxscore data for match ${match.id}`);
          failed++;
          continue;
        }
        
        // Get team mappings
        const homeTeam = await storage.getTeam(match.homeTeamId);
        const awayTeam = await storage.getTeam(match.awayTeamId);
        
        if (!homeTeam || !awayTeam) {
          console.log(`[BACKFILL] Teams not found for match ${match.id}`);
          failed++;
          continue;
        }
        
        // Build ESPN team ID → internal team ID mapping
        // Only include teams that DON'T already have stats (avoids duplicate rows)
        const teamMappings = new Map<string, string>();
        if (homeTeam.espnTeamId && !teamsWithStats.has(match.homeTeamId)) {
          teamMappings.set(homeTeam.espnTeamId, match.homeTeamId);
        }
        if (awayTeam.espnTeamId && !teamsWithStats.has(match.awayTeamId)) {
          teamMappings.set(awayTeam.espnTeamId, match.awayTeamId);
        }
        
        if (teamMappings.size === 0) {
          console.log(`[BACKFILL] No ESPN IDs found for missing teams in match ${match.id}`);
          failed++;
          continue;
        }
        
        // Parse player stats (only for teams in teamMappings = teams without stats)
        const playerStats = parseESPNPlayerStats(gameSummary.boxscore, match.id, teamMappings);
        
        if (playerStats.length === 0) {
          console.log(`[BACKFILL] No player stats parsed for match ${match.id}`);
          failed++;
          continue;
        }
        
        // Save stats (unless dry run)
        if (!dryRun) {
          await storage.savePlayerGameStats(playerStats);
          console.log(`[BACKFILL] ✓ Saved ${playerStats.length} player stats for match ${match.id}`);
        } else {
          console.log(`[BACKFILL] [DRY RUN] Would save ${playerStats.length} player stats for match ${match.id}`);
        }
        
        successful++;
        
        // Rate limiting - wait 300ms between requests
        await new Promise(resolve => setTimeout(resolve, 300));
      } catch (error) {
        console.error(`[BACKFILL] Error processing match ${match.id}:`, error);
        failed++;
      }
    }
    
    console.log(`[BACKFILL] ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    console.log(`[BACKFILL] Backfill complete`);
    console.log(`[BACKFILL] - Processed: ${processed}`);
    console.log(`[BACKFILL] - Successful: ${successful}`);
    console.log(`[BACKFILL] - Failed: ${failed}`);
    console.log(`[BACKFILL] - Skipped: ${skipped}`);
    console.log(`[BACKFILL] ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    
    return { processed, successful, failed, skipped };
  } catch (error) {
    console.error('[BACKFILL] Fatal error during backfill:', error);
    throw error;
  }
}

/**
 * Get backfill progress statistics
 * 
 * @returns Statistics about matches with/without player stats
 */
export async function getBackfillProgress(): Promise<{
  totalCompleted: number;
  withPlayerStats: number;
  withoutPlayerStats: number;
  coverage: number;
}> {
  // Count total completed NBA matches
  const [totalResult] = await db
    .select({ count: sql<number>`count(*)` })
    .from(matches)
    .where(and(
      eq(matches.league, "NBA"),
      eq(matches.status, "FINAL"),
      isNotNull(matches.scoreHome),
      isNotNull(matches.scoreAway)
    ));
  
  const totalCompleted = Number(totalResult?.count || 0);
  
  // Count matches where BOTH teams have player stats (fully-covered matches only).
  // A match is "covered" when at least 2 distinct team_id values exist in player_game_stats
  // for that matchId, ensuring neither team's box score was skipped.
  const fullCoverageResult = await db.execute(sql`
    SELECT COUNT(*) AS count
    FROM (
      SELECT pgs.match_id
      FROM player_game_stats pgs
      INNER JOIN matches m ON m.id = pgs.match_id
      WHERE m.league = 'NBA' AND m.status = 'FINAL'
      GROUP BY pgs.match_id
      HAVING COUNT(DISTINCT pgs.team_id) >= 2
    ) AS fully_covered
  `);

  const firstRow = fullCoverageResult.rows[0];
  const rawCount = firstRow && typeof firstRow === 'object' && 'count' in firstRow
    ? firstRow.count
    : null;
  const withPlayerStats = Number(rawCount || 0);
  const withoutPlayerStats = totalCompleted - withPlayerStats;
  const coverage = totalCompleted > 0 ? (withPlayerStats / totalCompleted) * 100 : 0;
  
  return {
    totalCompleted,
    withPlayerStats,
    withoutPlayerStats,
    coverage,
  };
}

/**
 * Backfill player stats for completed NRL matches.
 *
 * Finds completed NRL matches without player stats and fetches
 * per-player data from the NRL match centre API (tries, assists,
 * tackles, passes, points, minutes).
 */
export async function backfillNRLPlayerStats(
  limit: number = 30,
  dryRun: boolean = false,
): Promise<{ processed: number; successful: number; failed: number; skipped: number }> {
  console.log(`[NRL BACKFILL] Starting NRL player stats backfill (limit: ${limit}, dryRun: ${dryRun})`);

  let processed = 0, successful = 0, failed = 0, skipped = 0;

  // Find completed NRL matches with an externalId
  const completedMatches = await db
    .select({
      id: matches.id,
      externalId: matches.externalId,
      homeTeamId: matches.homeTeamId,
      awayTeamId: matches.awayTeamId,
    })
    .from(matches)
    .where(and(
      eq(matches.league, 'NRL'),
      eq(matches.status, 'FINAL'),
      isNotNull(matches.externalId),
    ))
    .orderBy(sql`${matches.startTime} DESC`)
    .limit(500);

  console.log(`[NRL BACKFILL] Found ${completedMatches.length} completed NRL matches to check`);

  const { fetchNRLPlayerStats } = await import('./nrl-api');

  for (const match of completedMatches) {
    if (processed >= limit) break;

    // Skip if both teams already have stats
    const existing = await storage.getPlayerGameStatsByMatch(match.id);
    const covered = new Set(existing.map((s: any) => s.teamId));
    if (covered.has(match.homeTeamId) && covered.has(match.awayTeamId)) {
      skipped++;
      continue;
    }

    processed++;

    try {
      console.log(`[NRL BACKFILL] [${processed}/${limit}] Processing ${match.id} (${match.externalId})`);

      const playerStats = await fetchNRLPlayerStats(
        match.externalId!,
        match.id,
        match.homeTeamId,
        match.awayTeamId,
      );

      if (playerStats.length === 0) {
        console.log(`[NRL BACKFILL] No player stats for ${match.id}`);
        failed++;
        continue;
      }

      // Filter to only teams that don't already have stats
      const filtered = playerStats.filter((r: any) => !covered.has(r.teamId));

      if (filtered.length === 0) {
        console.log(`[NRL BACKFILL] All teams already have stats for ${match.id}`);
        skipped++;
        continue;
      }

      if (!dryRun) {
        await storage.savePlayerGameStats(filtered);
        console.log(`[NRL BACKFILL] Saved ${filtered.length} player stats for ${match.id}`);
      } else {
        console.log(`[NRL BACKFILL] [DRY RUN] Would save ${filtered.length} rows for ${match.id}`);
      }

      successful++;

      // Polite rate limiting between requests
      await new Promise(r => setTimeout(r, 500));
    } catch (error) {
      console.error(`[NRL BACKFILL] Error processing ${match.id}:`, error);
      failed++;
    }
  }

  console.log(`[NRL BACKFILL] Complete — processed: ${processed}, successful: ${successful}, failed: ${failed}, skipped: ${skipped}`);
  return { processed, successful, failed, skipped };
}
