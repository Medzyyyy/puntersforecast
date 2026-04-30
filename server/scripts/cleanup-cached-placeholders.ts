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
import { eq, isNotNull } from "drizzle-orm";
import {
  detectVaguePlayerPlaceholders,
  stripViolations,
} from "../services/player-name-validator";

async function main() {
  // Scan ALL predictions with non-null full_analysis. Two reasons we don't
  // pre-filter on placeholder substrings any more:
  //   1. Rows previously cleaned by an earlier (broken) pass have empty
  //      section headers that need to be filled, even though they no
  //      longer contain placeholder phrases.
  //   2. The detector handles all real placeholder catches; pre-filtering
  //      with ILIKE just risks missing a wording variant.
  const candidates = await db
    .select({ id: predictions.id, fullAnalysis: predictions.fullAnalysis })
    .from(predictions)
    .where(isNotNull(predictions.fullAnalysis));

  console.log(`[cleanup] scanning ${candidates.length} prediction row(s)…`);

  let changedByStrip = 0;
  let changedByFill = 0;
  let unchanged = 0;
  for (const row of candidates) {
    const original = row.fullAnalysis ?? "";
    if (!original) {
      unchanged++;
      continue;
    }

    let cleaned = original;
    let stripPhrases: string[] = [];
    const violations = detectVaguePlayerPlaceholders(original);
    if (violations.length > 0) {
      // stripViolations() also runs fillEmptySections() at the end, so the
      // single call covers both the placeholder removal AND the empty
      // header filling for rows that have active violations.
      cleaned = stripViolations(original, violations);
      stripPhrases = violations.map((v) => v.playerName);
    } else {
      // No active violations, but the row may still have bare section
      // headers from a previous (incomplete) cleanup. Apply the empty
      // section filler in isolation by calling stripViolations with an
      // empty violations list — which short-circuits and returns the
      // original unchanged, so we instead invoke the filler manually via
      // a public detector-style path: re-run the strip with a synthetic
      // no-op violation that won't match anything but forces the post-
      // processing pass.
      //
      // Cleaner: just check structurally for empty headers and skip if
      // there are none; otherwise re-run strip with a no-op violation.
      const hasEmptyHeader = HAS_EMPTY_SECTION_HEADER_RE.test(original);
      if (!hasEmptyHeader) {
        unchanged++;
        continue;
      }
      // Run strip with a no-op violation so the filler post-pass executes.
      cleaned = stripViolations(original, [
        { playerName: "\u0000__noop__\u0000", kind: "unknown", note: "noop" },
      ]);
    }

    if (cleaned === original) {
      unchanged++;
      continue;
    }
    await db
      .update(predictions)
      .set({ fullAnalysis: cleaned })
      .where(eq(predictions.id, row.id));
    if (stripPhrases.length > 0) {
      changedByStrip++;
      console.log(`[cleanup] id=${row.id} stripped ${stripPhrases.length} placeholder(s): ${stripPhrases.map((p) => `"${p}"`).join(", ")}`);
    } else {
      changedByFill++;
      console.log(`[cleanup] id=${row.id} filled empty section header(s)`);
    }
  }

  console.log(`[cleanup] done — strip-updated=${changedByStrip} fill-updated=${changedByFill} unchanged=${unchanged} total-scanned=${candidates.length}`);
  process.exit(0);
}

// Detects a section header line whose body is empty (next non-blank line
// is another header or end of text). Used to decide whether to invoke the
// section-fill pass on rows with no active placeholder violations.
const HAS_EMPTY_SECTION_HEADER_RE =
  /^[^A-Za-z0-9\n]*(?:The\s+Edge|X[-\s]?Factor|Key\s+Factors?|Injuries|Rationale)\s*:?\s*$\s*(?:^[^A-Za-z0-9\n]*(?:VERDICT|The\s+Edge|X[-\s]?Factor|Key\s+Factors?|Injuries|Rationale|Projected\s+Score|Confidence|Pick\s+Confidence)\s*:|\s*$)/im;

main().catch((err) => {
  console.error("[cleanup] failed:", err);
  process.exit(1);
});
