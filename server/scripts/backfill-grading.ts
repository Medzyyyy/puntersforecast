/**
 * One-off backfill: fix grading rows + spread_predictions corrupted by the
 * "premature FINAL" bug (ESPN feed flipping completed=true mid-game with
 * stale partial scores).
 *
 * For every match where:
 *   - grading.is_machine_correct disagrees with the result implied by the
 *     current matches.score_home/away + predictions.machine_pick, OR
 *   - spread_predictions.actual_home_score/away differs from the matches
 *     table values
 * we treat the matches table as the source of truth and fix the dependent
 * rows.
 *
 * SAFE re-runs: idempotent. Will not re-grade already-correct rows.
 *
 * What it intentionally does NOT do:
 *   - Re-process player game stats (would dupe rows).
 *   - Re-generate post-mortem analyses (costs money + would overwrite).
 *   - Re-award user picks / stars (already paid out; reversal would harm UX).
 *   - Re-broadcast notifications.
 * It only fixes the grading.is_machine_correct flag, the spread_predictions
 * actual scores + spread/total result, and recomputes machine_stats counters
 * from the canonical grading rows.
 */
import { db } from "../db";
import { sql, eq } from "drizzle-orm";
import { matches, predictions, grading, spreadPredictions, machineStats } from "../../shared/schema";
import { autoGradeSpreadPrediction } from "../services/spread-prediction-service";

interface MlMismatch {
  matchId: string;
  league: string;
  homeTeam: string;
  awayTeam: string;
  scoreHome: number;
  scoreAway: number;
  machinePick: string;
  storedIsCorrect: boolean;
  shouldBeCorrect: boolean;
}

async function findMlMismatches(): Promise<MlMismatch[]> {
  const result = await db.execute(sql`
    SELECT
      m.id AS "matchId",
      m.league,
      ht.name AS "homeTeam",
      awt.name AS "awayTeam",
      m.score_home AS "scoreHome",
      m.score_away AS "scoreAway",
      p.machine_pick AS "machinePick",
      g.is_machine_correct AS "storedIsCorrect",
      CASE
        WHEN p.machine_pick = 'HOME' AND m.score_home > m.score_away THEN true
        WHEN p.machine_pick = 'AWAY' AND m.score_away > m.score_home THEN true
        WHEN p.machine_pick = 'DRAW' AND m.score_home = m.score_away THEN true
        ELSE false
      END AS "shouldBeCorrect"
    FROM matches m
    JOIN teams ht ON m.home_team_id = ht.id
    JOIN teams awt ON m.away_team_id = awt.id
    JOIN predictions p ON p.match_id = m.id
    JOIN grading g ON g.match_id = m.id
    WHERE m.status = 'FINAL'
      AND g.is_machine_correct IS NOT NULL
      AND g.is_machine_correct != (
        CASE
          WHEN p.machine_pick = 'HOME' AND m.score_home > m.score_away THEN true
          WHEN p.machine_pick = 'AWAY' AND m.score_away > m.score_home THEN true
          WHEN p.machine_pick = 'DRAW' AND m.score_home = m.score_away THEN true
          ELSE false
        END
      )
    ORDER BY m.start_time DESC
  `);
  return result.rows as unknown as MlMismatch[];
}

interface OfficialResultMismatch {
  matchId: string;
  league: string;
  scoreHome: number;
  scoreAway: number;
  storedResult: string | null;
  shouldBeResult: "HOME" | "AWAY" | "DRAW";
}

async function findOfficialResultMismatches(): Promise<OfficialResultMismatch[]> {
  const result = await db.execute(sql`
    SELECT
      m.id AS "matchId",
      m.league,
      m.score_home AS "scoreHome",
      m.score_away AS "scoreAway",
      m.official_result AS "storedResult",
      CASE
        WHEN m.score_home > m.score_away THEN 'HOME'
        WHEN m.score_away > m.score_home THEN 'AWAY'
        ELSE 'DRAW'
      END AS "shouldBeResult"
    FROM matches m
    WHERE m.status = 'FINAL'
      AND m.score_home IS NOT NULL
      AND m.score_away IS NOT NULL
      AND (
        m.official_result IS NULL
        OR m.official_result != (
          CASE
            WHEN m.score_home > m.score_away THEN 'HOME'
            WHEN m.score_away > m.score_home THEN 'AWAY'
            ELSE 'DRAW'
          END
        )
      )
    ORDER BY m.start_time DESC
  `);
  return result.rows as unknown as OfficialResultMismatch[];
}

async function fixOfficialResults(rows: OfficialResultMismatch[]) {
  if (rows.length === 0) return;
  console.log(`\n[BACKFILL-OFFICIAL] Fixing ${rows.length} matches.officialResult rows...`);
  for (const row of rows) {
    console.log(
      `[BACKFILL-OFFICIAL] ${row.matchId} ${row.league} ${row.scoreHome}-${row.scoreAway} ` +
      `${row.storedResult ?? "NULL"} → ${row.shouldBeResult}`,
    );
    await db
      .update(matches)
      .set({ officialResult: row.shouldBeResult })
      .where(eq(matches.id, row.matchId));
  }
}

async function findSpreadStaleMatches(): Promise<string[]> {
  const result = await db.execute(sql`
    SELECT m.id AS "matchId"
    FROM matches m
    JOIN spread_predictions sp ON sp.match_id = m.id
    WHERE m.status = 'FINAL'
      AND (
        (sp.actual_home_score IS NOT NULL AND sp.actual_home_score != m.score_home)
        OR (sp.actual_away_score IS NOT NULL AND sp.actual_away_score != m.score_away)
      )
    ORDER BY m.start_time DESC
  `);
  return result.rows.map((r: any) => r.matchId);
}

async function fixMlGrading(rows: MlMismatch[]) {
  console.log(`\n[BACKFILL-ML] Fixing ${rows.length} grading rows...`);
  for (const row of rows) {
    const direction = row.storedIsCorrect ? "true → false" : "false → true";
    console.log(
      `[BACKFILL-ML] ${row.matchId} ${row.league} ${row.homeTeam} ${row.scoreHome}-${row.scoreAway} ${row.awayTeam} ` +
      `pick=${row.machinePick} flip ${direction}`,
    );
    await db
      .update(grading)
      .set({ isMachineCorrect: row.shouldBeCorrect })
      .where(eq(grading.matchId, row.matchId));

    // Also keep matches.officialResult consistent
    let officialResult: "HOME" | "AWAY" | "DRAW";
    if (row.scoreHome > row.scoreAway) officialResult = "HOME";
    else if (row.scoreAway > row.scoreHome) officialResult = "AWAY";
    else officialResult = "DRAW";
    await db.update(matches).set({ officialResult }).where(eq(matches.id, row.matchId));
  }
}

async function fixSpreadPredictions(matchIds: string[]) {
  console.log(`\n[BACKFILL-SPREAD] Re-grading ${matchIds.length} spread predictions...`);
  for (const matchId of matchIds) {
    // Reset spread_result so autoGradeSpreadPrediction will regrade
    await db
      .update(spreadPredictions)
      .set({ spreadResult: null, totalResult: null })
      .where(eq(spreadPredictions.matchId, matchId));
    try {
      await autoGradeSpreadPrediction(matchId);
    } catch (err) {
      console.error(`[BACKFILL-SPREAD] Failed for ${matchId}:`, err);
    }
  }
}

async function recomputeMachineStats() {
  const [counts] = await db.execute(sql`
    SELECT
      COUNT(*) FILTER (WHERE is_machine_correct = true)::int AS "totalCorrect",
      COUNT(*)::int AS "totalGraded"
    FROM grading
    WHERE is_machine_correct IS NOT NULL
  `).then(r => r.rows as unknown as { totalCorrect: number; totalGraded: number }[]);

  console.log(`\n[BACKFILL-STATS] Recomputed: totalCorrect=${counts.totalCorrect} totalGraded=${counts.totalGraded}`);

  await db
    .update(machineStats)
    .set({
      totalCorrect: counts.totalCorrect,
      totalGraded: counts.totalGraded,
      updatedAt: new Date(),
    })
    .where(eq(machineStats.id, "singleton"));
}

async function main() {
  console.log("[BACKFILL] Auditing grading...");
  const mlMismatches = await findMlMismatches();
  console.log(`[BACKFILL] Found ${mlMismatches.length} ML grading mismatches`);

  const officialMismatches = await findOfficialResultMismatches();
  console.log(`[BACKFILL] Found ${officialMismatches.length} matches.officialResult mismatches`);

  const spreadStale = await findSpreadStaleMatches();
  console.log(`[BACKFILL] Found ${spreadStale.length} spread predictions with stale actual scores`);

  if (mlMismatches.length === 0 && officialMismatches.length === 0 && spreadStale.length === 0) {
    console.log("[BACKFILL] Nothing to fix. Exiting.");
    return;
  }

  await fixMlGrading(mlMismatches);
  await fixOfficialResults(officialMismatches);
  await fixSpreadPredictions(spreadStale);
  await recomputeMachineStats();

  console.log("\n[BACKFILL] Verifying fix...");
  const remainingMl = await findMlMismatches();
  const remainingOfficial = await findOfficialResultMismatches();
  const remainingSpread = await findSpreadStaleMatches();
  console.log(`[BACKFILL] Remaining ML mismatches: ${remainingMl.length}`);
  console.log(`[BACKFILL] Remaining officialResult mismatches: ${remainingOfficial.length}`);
  console.log(`[BACKFILL] Remaining stale spreads: ${remainingSpread.length}`);

  console.log(
    "\n[BACKFILL] NOTE: machineStats.currentStreak / bestStreak are NOT recomputed. " +
    "They reflect chronological grading history and would require replaying every match in order; " +
    "after a flip they may be slightly off. Re-deriving them is left out by design.",
  );

  console.log("\n[BACKFILL] Done.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[BACKFILL] FATAL:", err);
    process.exit(1);
  });
