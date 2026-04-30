/**
 * Regenerate predictions whose analysis was reduced to the post-strip stock
 * filler text. Those rows display dangling apology text in the UI ("could
 * not be verified against the live roster") instead of real analysis.
 *
 * The cleanup script could only strip / fill — it can't synthesize new
 * content. To recover real team-level analysis (pace, ratings, recent
 * form) we have to call the LLM again. The new prompt forbids placeholder
 * phrases and the new validator catches them, so the regenerated text
 * will be substantive AND clean.
 *
 * Scope: SCHEDULED matches with start_time in the future, since those are
 * the ones the user actually sees in the active feed. Past-match
 * predictions don't get re-rendered in the live UI, so we skip them.
 *
 * Run: npx tsx server/scripts/regenerate-stripped-predictions.ts
 */

import { db } from "../db";
import { predictions, matches } from "@shared/schema";
import { and, eq, gte, ilike, sql } from "drizzle-orm";
import { storage } from "../storage";
import { generatePrediction } from "../prediction-engine";

async function main() {
  const limitArg = process.argv.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? Math.max(1, parseInt(limitArg.split("=")[1], 10) || 0) : 9999;

  const stale = await db
    .select({
      predictionId: predictions.id,
      matchId: predictions.matchId,
      homeTeamId: matches.homeTeamId,
      awayTeamId: matches.awayTeamId,
      startTime: matches.startTime,
    })
    .from(predictions)
    .innerJoin(matches, eq(matches.id, predictions.matchId))
    .where(
      and(
        ilike(predictions.fullAnalysis, "%could not be verified against the live roster%"),
        eq(matches.status, "SCHEDULED"),
        gte(matches.startTime, sql`NOW()`),
      ),
    )
    .limit(limit);

  console.log(`[regen] found ${stale.length} stripped upcoming prediction(s) to regenerate (limit=${limit})`);

  let success = 0;
  let failed = 0;
  for (const row of stale) {
    const home = await storage.getTeam(row.homeTeamId);
    const away = await storage.getTeam(row.awayTeamId);
    const label = `${home?.name ?? row.homeTeamId} vs ${away?.name ?? row.awayTeamId}`;
    try {
      await storage.deletePrediction(row.matchId);
      const fresh = await generatePrediction(row.matchId);
      await storage.createPrediction(fresh);
      await storage.updateCommunityCounter(row.matchId, {
        agreeCount: 0,
        disagreeCount: 0,
      });
      console.log(`[regen] OK   ${label} -> ${fresh.machinePick} (${fresh.confidencePct}%)`);
      success++;
      // Small delay to be polite to the LLM provider.
      await new Promise((r) => setTimeout(r, 1000));
    } catch (err: any) {
      console.error(`[regen] FAIL ${label}: ${err?.message ?? err}`);
      failed++;
    }
  }

  console.log(`[regen] done — success=${success} failed=${failed} total=${stale.length}`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("[regen] fatal:", err);
  process.exit(1);
});
