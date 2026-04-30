/**
 * One-shot cleanup: scrub vague-placeholder phrases from cached prediction
 * analyses already sitting in the predictions table.
 *
 * Why this exists: the upstream prompt + validator fix lands on the
 * generation path. Predictions written before the fix sit in the database
 * with phrases like "their lead scorer is averaging 12.6 rebounds" and are
 * re-served verbatim until the next regeneration. This script applies the
 * new placeholder detector to each cached row and rewrites full_analysis in
 * place — no LLM calls, no cost, immediate effect.
 *
 * Idempotent: re-running over already-clean rows produces no writes.
 *
 * Run: npx tsx server/scripts/cleanup-cached-placeholders.ts
 */

import { db } from "../db";
import { predictions } from "@shared/schema";
import { eq, or, ilike } from "drizzle-orm";
import {
  detectVaguePlayerPlaceholders,
  stripViolations,
} from "../services/player-name-validator";

async function main() {
  const candidates = await db
    .select({ id: predictions.id, fullAnalysis: predictions.fullAnalysis })
    .from(predictions)
    .where(
      or(
        ilike(predictions.fullAnalysis, "%lead scorer%"),
        ilike(predictions.fullAnalysis, "%leading scorer%"),
        ilike(predictions.fullAnalysis, "%key starter%"),
        ilike(predictions.fullAnalysis, "%key player%"),
        ilike(predictions.fullAnalysis, "%their star%"),
        ilike(predictions.fullAnalysis, "%their ace%"),
        ilike(predictions.fullAnalysis, "%top scorer%"),
        ilike(predictions.fullAnalysis, "%best player%"),
      ),
    );

  console.log(`[cleanup] scanning ${candidates.length} candidate prediction row(s)…`);

  let changed = 0;
  let unchanged = 0;
  for (const row of candidates) {
    const original = row.fullAnalysis ?? "";
    if (!original) {
      unchanged++;
      continue;
    }
    const violations = detectVaguePlayerPlaceholders(original);
    if (violations.length === 0) {
      unchanged++;
      continue;
    }
    const cleaned = stripViolations(original, violations);
    if (cleaned === original) {
      unchanged++;
      continue;
    }
    await db
      .update(predictions)
      .set({ fullAnalysis: cleaned })
      .where(eq(predictions.id, row.id));
    changed++;
    const phrases = violations.map((v) => `"${v.playerName}"`).join(", ");
    console.log(`[cleanup] id=${row.id} stripped ${violations.length} placeholder(s): ${phrases}`);
  }

  console.log(`[cleanup] done — updated=${changed} unchanged=${unchanged} total-scanned=${candidates.length}`);
  process.exit(0);
}

main().catch((err) => {
  console.error("[cleanup] failed:", err);
  process.exit(1);
});
