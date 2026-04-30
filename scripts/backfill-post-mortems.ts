/**
 * Backfill post-mortem analyses for graded matches that have a NULL
 * post_mortem_analysis. By default scans the last 30 days; pass
 * --days N to widen the window and --limit N to cap the number of rows
 * processed in a single run.
 *
 * Idempotent: only touches rows where post_mortem_analysis IS NULL.
 *
 *   npx tsx scripts/backfill-post-mortems.ts
 *   npx tsx scripts/backfill-post-mortems.ts --days 60 --limit 50
 */
import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { db } from "../server/db";
import { storage } from "../server/storage";
import { grading } from "../shared/schema";
import { generatePostMortemAnalysis } from "../server/post-mortem-generator";

interface Args {
  days: number;
  limit: number | null;
  sleepMs: number;
}

function parseArgs(): Args {
  const argv = process.argv.slice(2);
  const get = (flag: string): string | undefined => {
    const idx = argv.indexOf(flag);
    return idx >= 0 ? argv[idx + 1] : undefined;
  };
  const days = Number(get("--days") ?? 30);
  const limitRaw = get("--limit");
  const limit = limitRaw ? Number(limitRaw) : null;
  const sleepMs = Number(get("--sleep") ?? 1500);
  if (!Number.isFinite(days) || days <= 0) {
    throw new Error(`--days must be a positive number, got ${days}`);
  }
  return { days, limit, sleepMs };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = parseArgs();
  const cutoff = new Date(Date.now() - args.days * 24 * 60 * 60 * 1000);

  console.log(
    `[BACKFILL-POSTMORTEM] Scanning grading rows finalized after ${cutoff.toISOString()} ` +
    `with NULL post_mortem_analysis (limit=${args.limit ?? "none"}, sleep=${args.sleepMs}ms).`,
  );

  const rows = await db
    .select({ id: grading.id, matchId: grading.matchId })
    .from(grading)
    .where(and(isNull(grading.postMortemAnalysis), gte(grading.finalizedAt, cutoff)))
    .orderBy(sql`${grading.finalizedAt} DESC`)
    .limit(args.limit ?? 1_000_000);

  console.log(`[BACKFILL-POSTMORTEM] Found ${rows.length} candidate row(s).`);
  if (rows.length === 0) {
    console.log("[BACKFILL-POSTMORTEM] Nothing to do.");
    process.exit(0);
  }

  let filled = 0;
  let skippedNoPrediction = 0;
  let skippedNoTeams = 0;
  let failed = 0;

  for (let i = 0; i < rows.length; i++) {
    const { id, matchId } = rows[i];
    const prefix = `[${i + 1}/${rows.length}] match ${matchId}`;
    try {
      const match = await storage.getMatch(matchId);
      if (!match) {
        console.log(`${prefix}: match not found, skipping.`);
        failed++;
        continue;
      }
      const prediction = await storage.getPredictionByMatchId(matchId);
      if (!prediction) {
        console.log(`${prefix}: no prediction, skipping.`);
        skippedNoPrediction++;
        continue;
      }
      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);
      if (!homeTeam || !awayTeam) {
        console.log(`${prefix}: missing team rows, skipping.`);
        skippedNoTeams++;
        continue;
      }

      const officialResult: "HOME" | "AWAY" | "DRAW" =
        match.scoreHome > match.scoreAway
          ? "HOME"
          : match.scoreAway > match.scoreHome
            ? "AWAY"
            : "DRAW";
      const isMachineCorrect =
        (prediction.machinePick === "HOME" && officialResult === "HOME") ||
        (prediction.machinePick === "AWAY" && officialResult === "AWAY") ||
        (prediction.machinePick === "DRAW" && officialResult === "DRAW");

      const result = await generatePostMortemAnalysis({
        match,
        prediction,
        homeTeam,
        awayTeam,
        actualWinner: officialResult,
        isMachineCorrect,
      });

      if (!result.text || !result.text.trim()) {
        console.log(`${prefix}: generator returned empty text, leaving NULL.`);
        failed++;
      } else {
        const updates: { postMortemAnalysis: string; wrongPlayerAttributions?: typeof result.wrongPlayerAttributions } = {
          postMortemAnalysis: result.text,
        };
        if (result.wrongPlayerAttributions.length > 0) {
          updates.wrongPlayerAttributions = result.wrongPlayerAttributions;
        }
        // Use direct update: storage.updateGrading takes an id, and we already
        // have it. This avoids the upsert path in createGrading, which would
        // skip rows that already have a grading record.
        await db
          .update(grading)
          .set(updates)
          .where(eq(grading.id, id));
        filled++;
        console.log(
          `${prefix}: filled (${result.text.length} chars, ${isMachineCorrect ? "correct" : "wrong"}).`,
        );
      }
    } catch (err) {
      failed++;
      console.error(`${prefix}: ERROR`, err instanceof Error ? err.message : err);
    }

    // Polite sleep between Groq calls so we don't trip rate limits
    if (i < rows.length - 1) {
      await sleep(args.sleepMs);
    }
  }

  console.log(
    `\n[BACKFILL-POSTMORTEM] Done. filled=${filled} ` +
    `skippedNoPrediction=${skippedNoPrediction} skippedNoTeams=${skippedNoTeams} failed=${failed}`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("[BACKFILL-POSTMORTEM] Fatal:", err);
  process.exit(1);
});
