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

  // Find completed NRL matches with an externalId.
  // Pull startTime so legacy numeric externalIds can be reconstructed via the
  // team+date fallback in fetchNRLPlayerStats.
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
      eq(matches.league, 'NRL'),
      eq(matches.status, 'FINAL'),
      isNotNull(matches.externalId),
    ))
    .orderBy(sql`${matches.startTime} DESC`)
    .limit(500);

  console.log(`[NRL BACKFILL] Found ${completedMatches.length} completed NRL matches to check`);

  const { fetchNRLPlayerStats, isNRLSourceBlocked, resetNRLCircuitBreaker } = await import('./nrl-api');

  // Reset any stale circuit-breaker state from a previous run so this run gets
  // at least one fresh probe before potentially tripping the breaker again.
  resetNRLCircuitBreaker();

  for (const match of completedMatches) {
    if (processed >= limit) break;

    // If the circuit breaker is active (NRL_BLOCK_THRESHOLD consecutive
    // source-block signals detected), stop hammering blocked URLs and skip
    // all remaining unprocessed matches cleanly.
    if (isNRLSourceBlocked()) {
      const remaining = completedMatches.length - skipped - processed;
      console.warn(`[NRL BACKFILL] Source blocked — skipping remaining ${remaining} match(es). Will retry on next scheduled run.`);
      skipped += remaining;
      break;
    }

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

      // Look up team names so legacy numeric externalIds can fall back to a
      // team+date fixture lookup inside fetchNRLPlayerStats.
      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);

      const playerStats = await fetchNRLPlayerStats(
        match.externalId!,
        match.id,
        match.homeTeamId,
        match.awayTeamId,
        (homeTeam?.name && awayTeam?.name)
          ? {
              startTime: new Date(match.startTime),
              homeTeamName: homeTeam.name,
              awayTeamName: awayTeam.name,
            }
          : undefined,
      );

      // null = HTML source blocked (circuit breaker just tripped or already
      // active) — count as skipped so the summary is accurate.
      // [] = source accessible but no player stats found — count as failed.
      if (playerStats === null) {
        console.warn(`[NRL BACKFILL] Source blocked for ${match.id} — counted as skipped`);
        skipped++;
        continue;
      }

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

/**
 * Backfill player stats for completed EPL matches via ESPN soccer summary.
 */
export async function backfillEPLPlayerStats(
  limit: number = 30,
  dryRun: boolean = false,
): Promise<{ processed: number; successful: number; failed: number; skipped: number }> {
  console.log(`[EPL BACKFILL] Starting EPL player stats backfill (limit: ${limit}, dryRun: ${dryRun})`);
  let processed = 0, successful = 0, failed = 0, skipped = 0;

  const completedMatches = await db
    .select({
      id: matches.id,
      externalId: matches.externalId,
      homeTeamId: matches.homeTeamId,
      awayTeamId: matches.awayTeamId,
    })
    .from(matches)
    .where(and(
      eq(matches.league, 'EPL'),
      eq(matches.status, 'FINAL'),
      isNotNull(matches.externalId),
    ))
    .orderBy(sql`${matches.startTime} DESC`)
    .limit(500);

  console.log(`[EPL BACKFILL] Found ${completedMatches.length} completed EPL matches`);
  const { fetchEPLPlayerStats } = await import('./espn-epl');

  for (const match of completedMatches) {
    if (processed >= limit) break;
    const existing = await storage.getPlayerGameStatsByMatch(match.id);
    const covered = new Set(existing.map((s: any) => s.teamId));
    if (covered.has(match.homeTeamId) && covered.has(match.awayTeamId)) {
      skipped++;
      continue;
    }
    processed++;

    try {
      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);
      if (!homeTeam || !awayTeam) { failed++; continue; }

      const rows = await fetchEPLPlayerStats(
        match.externalId!,
        match.id,
        homeTeam.espnTeamId ?? null,
        awayTeam.espnTeamId ?? null,
        match.homeTeamId,
        match.awayTeamId,
      );
      const filtered = rows.filter((r: any) => !covered.has(r.teamId));
      if (filtered.length === 0) { failed++; continue; }

      if (!dryRun) {
        await storage.savePlayerGameStats(filtered);
        console.log(`[EPL BACKFILL] Saved ${filtered.length} rows for ${match.id}`);
      }
      successful++;
      await new Promise(r => setTimeout(r, 400));
    } catch (err) {
      console.error(`[EPL BACKFILL] Error on ${match.id}:`, err);
      failed++;
    }
  }
  console.log(`[EPL BACKFILL] Complete — processed=${processed} successful=${successful} failed=${failed} skipped=${skipped}`);
  return { processed, successful, failed, skipped };
}

/**
 * Backfill player stats for completed NFL matches via ESPN summary.
 */
export async function backfillNFLPlayerStats(
  limit: number = 30,
  dryRun: boolean = false,
): Promise<{ processed: number; successful: number; failed: number; skipped: number }> {
  console.log(`[NFL BACKFILL] Starting NFL player stats backfill (limit: ${limit}, dryRun: ${dryRun})`);
  let processed = 0, successful = 0, failed = 0, skipped = 0;

  const completedMatches = await db
    .select({
      id: matches.id,
      externalId: matches.externalId,
      homeTeamId: matches.homeTeamId,
      awayTeamId: matches.awayTeamId,
    })
    .from(matches)
    .where(and(
      eq(matches.league, 'NFL'),
      eq(matches.status, 'FINAL'),
      isNotNull(matches.externalId),
    ))
    .orderBy(sql`${matches.startTime} DESC`)
    .limit(500);

  console.log(`[NFL BACKFILL] Found ${completedMatches.length} completed NFL matches`);
  const { fetchNFLPlayerStats } = await import('./espn-nfl');

  for (const match of completedMatches) {
    if (processed >= limit) break;
    const existing = await storage.getPlayerGameStatsByMatch(match.id);
    const covered = new Set(existing.map((s: any) => s.teamId));
    if (covered.has(match.homeTeamId) && covered.has(match.awayTeamId)) {
      skipped++;
      continue;
    }
    processed++;

    try {
      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);
      if (!homeTeam || !awayTeam) { failed++; continue; }

      const rows = await fetchNFLPlayerStats(
        match.externalId!,
        match.id,
        homeTeam.espnTeamId ?? null,
        awayTeam.espnTeamId ?? null,
        match.homeTeamId,
        match.awayTeamId,
      );
      const filtered = rows.filter((r: any) => !covered.has(r.teamId));
      if (filtered.length === 0) { failed++; continue; }

      if (!dryRun) {
        await storage.savePlayerGameStats(filtered);
        console.log(`[NFL BACKFILL] Saved ${filtered.length} rows for ${match.id}`);
      }
      successful++;
      await new Promise(r => setTimeout(r, 400));
    } catch (err) {
      console.error(`[NFL BACKFILL] Error on ${match.id}:`, err);
      failed++;
    }
  }
  console.log(`[NFL BACKFILL] Complete — processed=${processed} successful=${successful} failed=${failed} skipped=${skipped}`);
  return { processed, successful, failed, skipped };
}

/**
 * Backfill player stats for completed NHL matches via the NHL gamecenter API.
 *
 * Mirrors the NFL/EPL backfills: walks recent FINAL NHL matches that have an
 * externalId, skips any whose pair of teams already have stats, and saves new
 * rows from `fetchNHLPlayerStats` (which now upgrades abbreviated names like
 * "C. McDavid" to full names via the cached current-roster endpoint).
 *
 * ESPN→NHL ID migration: matches synced before the NHL API migration have
 * 9-digit ESPN external IDs. This function detects those IDs and resolves
 * them to 10-digit NHL game IDs via the schedule API before fetching stats.
 */
export async function backfillNHLPlayerStats(
  limit: number = 30,
  dryRun: boolean = false,
): Promise<{ processed: number; successful: number; failed: number; skipped: number }> {
  console.log(`[NHL BACKFILL] Starting NHL player stats backfill (limit: ${limit}, dryRun: ${dryRun})`);
  let processed = 0, successful = 0, failed = 0, skipped = 0, migrated = 0;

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
      eq(matches.league, 'NHL'),
      eq(matches.status, 'FINAL'),
      isNotNull(matches.externalId),
    ))
    .orderBy(sql`${matches.startTime} DESC`)
    .limit(500);

  console.log(`[NHL BACKFILL] Found ${completedMatches.length} completed NHL matches`);
  const { fetchNHLPlayerStats, fetchNHLScheduleForDate } = await import('./nhl-api');

  for (const match of completedMatches) {
    if (processed >= limit) break;
    const existing = await storage.getPlayerGameStatsByMatch(match.id);
    const covered = new Set(existing.map((s: any) => s.teamId));
    if (covered.has(match.homeTeamId) && covered.has(match.awayTeamId)) {
      skipped++;
      continue;
    }
    processed++;

    try {
      let gameId = match.externalId!;

      // ESPN IDs are 9-digit numeric; NHL game IDs are 10-digit numeric.
      // Detect stale ESPN IDs and resolve them to NHL game IDs via schedule lookup.
      if (gameId.length < 10 && /^\d+$/.test(gameId)) {
        const gameDate = new Date(match.startTime).toISOString().split('T')[0];
        const [homeTeam, awayTeam] = await Promise.all([
          storage.getTeam(match.homeTeamId),
          storage.getTeam(match.awayTeamId),
        ]);

        // ESPN uses short-form abbreviations that differ from the official NHL
        // 3-letter codes used by api-web.nhle.com. Normalise before lookup.
        const ESPN_TO_NHL_ABBR: Record<string, string> = {
          TB: 'TBL', NJ: 'NJD', SJ: 'SJS', LA: 'LAK',
          PHX: 'ARI', ARI: 'ARI', UTA: 'UTA',
        };
        const normaliseAbbr = (raw: string) => ESPN_TO_NHL_ABBR[raw] ?? raw;

        const homeAbbr = normaliseAbbr(homeTeam?.abbreviation ?? homeTeam?.shortCode ?? '');
        const awayAbbr = normaliseAbbr(awayTeam?.abbreviation ?? awayTeam?.shortCode ?? '');

        const scheduleGames = await fetchNHLScheduleForDate(gameDate);
        const nhlGame = scheduleGames.find(g =>
          g.homeTeam?.abbrev === homeAbbr && g.awayTeam?.abbrev === awayAbbr
        );

        if (nhlGame) {
          const newId = String(nhlGame.id);
          // Only persist the new external ID if no other row already owns it.
          // If a duplicate exists (ESPN row + re-synced NHL row), skip the
          // updateMatch to avoid a unique-constraint violation and just use
          // the resolved NHL game ID for the stats fetch on this row.
          if (!dryRun) {
            const alreadyExists = await storage.getMatchByExternalId(newId);
            if (!alreadyExists) {
              await storage.updateMatch(match.id, { externalId: newId });
              console.log(`[NHL BACKFILL] ESPN→NHL ID migration: match ${match.id} ${gameId} → ${newId}`);
              migrated++;
            } else {
              console.log(`[NHL BACKFILL] NHL ID ${newId} already owned by another row — using for stats only (match ${match.id})`);
            }
          } else {
            migrated++;
          }
          gameId = newId;
        } else {
          console.warn(`[NHL BACKFILL] Could not resolve ESPN ID ${gameId} for match ${match.id} (${gameDate}: ${homeAbbr} vs ${awayAbbr}) — skipping`);
          skipped++;
          processed--;
          continue;
        }
      }

      const rows = await fetchNHLPlayerStats(
        gameId,
        match.id,
        match.homeTeamId,
        match.awayTeamId,
      );
      const filtered = rows.filter((r: any) => !covered.has(r.teamId));
      if (filtered.length === 0) { failed++; continue; }

      if (!dryRun) {
        await storage.savePlayerGameStats(filtered);
        console.log(`[NHL BACKFILL] Saved ${filtered.length} rows for ${match.id}`);
      }
      successful++;
      await new Promise(r => setTimeout(r, 400));
    } catch (err) {
      console.error(`[NHL BACKFILL] Error on ${match.id}:`, err);
      failed++;
    }
  }
  console.log(`[NHL BACKFILL] Complete — processed=${processed} successful=${successful} failed=${failed} skipped=${skipped} migrated=${migrated}`);
  return { processed, successful, failed, skipped };
}

/**
 * Backfill player stats for completed AFL matches via afltables scraper.
 *
 * AFL teams have no ESPN IDs, so we resolve the game URL using the home team
 * name → afltables slug + match date, then fetch the boxscore HTML.
 */
export async function backfillAFLPlayerStats(
  limit: number = 30,
  dryRun: boolean = false,
): Promise<{ processed: number; successful: number; failed: number; skipped: number }> {
  console.log(`[AFL BACKFILL] Starting AFL player stats backfill (limit: ${limit}, dryRun: ${dryRun})`);
  let processed = 0, successful = 0, failed = 0, skipped = 0;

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
      eq(matches.league, 'AFL'),
      eq(matches.status, 'FINAL'),
    ))
    .orderBy(sql`${matches.startTime} DESC`)
    .limit(300);

  console.log(`[AFL BACKFILL] Found ${completedMatches.length} completed AFL matches`);
  const { findAFLGameLink, getAFLGamePlayerStats } = await import('./afltables');

  for (const match of completedMatches) {
    if (processed >= limit) break;
    const existing = await storage.getPlayerGameStatsByMatch(match.id);
    const covered = new Set(existing.map((s: any) => s.teamId));
    if (covered.has(match.homeTeamId) && covered.has(match.awayTeamId)) {
      skipped++;
      continue;
    }
    processed++;

    try {
      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);
      if (!homeTeam || !awayTeam) { failed++; continue; }

      const dateIso = match.startTime.toISOString();
      const year = match.startTime.getUTCFullYear();
      const gameUrl = await findAFLGameLink(homeTeam.name, awayTeam.name, dateIso, year);
      if (!gameUrl) {
        console.log(`[AFL BACKFILL] No game URL for ${homeTeam.name} v ${awayTeam.name} (${dateIso.slice(0,10)})`);
        failed++;
        continue;
      }

      const game = await getAFLGamePlayerStats(gameUrl);
      if (!game) { failed++; continue; }

      const buildRows = (players: any[], teamId: string) =>
        players
          .filter(
            (p) =>
              p.name &&
              typeof p.name === 'string' &&
              p.name.length > 1 &&
              !/^\d+$/.test(p.name) &&
              /[A-Za-z]/.test(p.name) &&
              !covered.has(teamId),
          )
          .map(p => ({
            matchId: match.id,
            teamId,
            playerName: p.name,
            playerApiId: null,
            position: null,
            isStarter: false,
            minutes: "",
            disposals: p.disposals ?? null,
            kicks: p.kicks ?? null,
            handballs: p.handballs ?? null,
            marks: p.marks ?? null,
            goals: p.goals ?? null,
            behinds: p.behinds ?? null,
            hitOuts: p.hitOuts ?? null,
            tackles: p.tackles ?? null,
          }));

      const rows = [
        ...buildRows(game.homePlayerStats, match.homeTeamId),
        ...buildRows(game.awayPlayerStats, match.awayTeamId),
      ];

      if (rows.length === 0) { failed++; continue; }

      if (!dryRun) {
        await storage.savePlayerGameStats(rows);
        console.log(`[AFL BACKFILL] Saved ${rows.length} rows for ${match.id}`);
      }
      successful++;
      await new Promise(r => setTimeout(r, 1000)); // be polite to afltables.com
    } catch (err) {
      console.error(`[AFL BACKFILL] Error on ${match.id}:`, err);
      failed++;
    }
  }
  console.log(`[AFL BACKFILL] Complete — processed=${processed} successful=${successful} failed=${failed} skipped=${skipped}`);
  return { processed, successful, failed, skipped };
}

/**
 * Backfill player stats for completed MLB matches via MLB Stats API.
 *
 * matches.externalId for MLB is `mlb-{gamePk}`; we strip the prefix to get the
 * integer gamePk used by statsapi.mlb.com.
 */
export async function backfillMLBPlayerStats(
  limit: number = 30,
  dryRun: boolean = false,
): Promise<{ processed: number; successful: number; failed: number; skipped: number }> {
  console.log(`[MLB BACKFILL] Starting MLB player stats backfill (limit: ${limit}, dryRun: ${dryRun})`);
  let processed = 0, successful = 0, failed = 0, skipped = 0;

  const completedMatches = await db
    .select({
      id: matches.id,
      externalId: matches.externalId,
      homeTeamId: matches.homeTeamId,
      awayTeamId: matches.awayTeamId,
    })
    .from(matches)
    .where(and(
      eq(matches.league, 'MLB'),
      eq(matches.status, 'FINAL'),
      isNotNull(matches.externalId),
    ))
    .orderBy(sql`${matches.startTime} DESC`)
    .limit(500);

  console.log(`[MLB BACKFILL] Found ${completedMatches.length} completed MLB matches`);
  const { fetchMLBPlayerStats } = await import('./mlb-stats');

  for (const match of completedMatches) {
    if (processed >= limit) break;
    const existing = await storage.getPlayerGameStatsByMatch(match.id);
    const covered = new Set(existing.map((s: any) => s.teamId));
    if (covered.has(match.homeTeamId) && covered.has(match.awayTeamId)) {
      skipped++;
      continue;
    }
    processed++;

    try {
      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);
      if (!homeTeam || !awayTeam) { failed++; continue; }

      // matches.externalId for MLB has two formats in the wild:
      //   - "mlb-{gamePk}"  → use official MLB Stats API
      //   - "{espnEventId}" → use ESPN summary endpoint
      const raw = String(match.externalId);
      const isStatsApi = raw.startsWith("mlb-");
      const id = raw.replace(/^mlb-/, "");
      if (!/^\d+$/.test(id)) {
        console.warn(`[MLB BACKFILL] Skipping ${match.id}: bad externalId ${raw}`);
        failed++;
        continue;
      }

      const { fetchMLBPlayerStatsViaStatsAPI } = await import('./mlb-stats');
      const rows = isStatsApi
        ? await fetchMLBPlayerStatsViaStatsAPI(
            id,
            match.id,
            match.homeTeamId,
            match.awayTeamId,
          )
        : await fetchMLBPlayerStats(
            id,
            match.id,
            homeTeam.espnTeamId ?? null,
            awayTeam.espnTeamId ?? null,
            match.homeTeamId,
            match.awayTeamId,
          );
      const filtered = rows.filter((r: any) => !covered.has(r.teamId));
      if (filtered.length === 0) { failed++; continue; }

      if (!dryRun) {
        await storage.savePlayerGameStats(filtered);
        console.log(`[MLB BACKFILL] Saved ${filtered.length} rows for ${match.id}`);
      }
      successful++;
      await new Promise(r => setTimeout(r, 400));
    } catch (err) {
      console.error(`[MLB BACKFILL] Error on ${match.id}:`, err);
      failed++;
    }
  }
  console.log(`[MLB BACKFILL] Complete — processed=${processed} successful=${successful} failed=${failed} skipped=${skipped}`);
  return { processed, successful, failed, skipped };
}
