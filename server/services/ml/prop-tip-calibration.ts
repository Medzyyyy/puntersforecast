/**
 * Prop tip confidence calibration.
 *
 * Mirrors the score-prediction calibration pattern (server/services/ml/calibration.ts):
 *   - Read graded prop_tips per league for a recent rolling window
 *   - Train an isotonic PAV mapping from raw confidence (0..1) → empirical hit rate (0..1)
 *   - Persist breakpoints into the shared calibration_isotonic table under a
 *     dedicated modelVersion key (PROP_TIP_MODEL_VERSION below) so it lives
 *     alongside but separate from the score-prediction curves
 *   - Apply the per-league curve at prop tip generation time, falling back
 *     directly to the raw heuristic value when the league has not yet hit
 *     PROP_TIP_MIN_SAMPLES_PER_LEAGUE graded tips
 *
 * Push (PUSH) results are excluded from training: a push is neither a win
 * nor a loss, so including it would bias the curve toward whichever side
 * we arbitrarily mapped it to. WIN=1, LOSS=0.
 *
 * SELECTION-LOGIC EPOCH:
 *   PROP_TIP_MODEL_VERSION is the calibration's tie to the prop-selection
 *   logic that produced the labels. Whenever the prop selection engine
 *   changes in a way that would materially alter the meaning of the raw
 *   confidence buckets (different edge thresholds, a new bucketing function,
 *   a new market, etc.), bump this string (e.g. "prop_tip_v1" → "prop_tip_v2").
 *   That bump:
 *     1) prevents `applyPropTipCalibration` from loading any pre-bump rows
 *        out of `calibration_isotonic` (lookup is keyed on modelVersion),
 *     2) lets the next nightly trainer pool only post-bump graded tips
 *        once we add a created_at >= bump_date filter (deferred — see
 *        follow-up task #186 / proposeFollowUpTasks output).
 *   This is a deliberate, code-enforced epoch — not a runtime config — so
 *   that a stale calibration cannot silently outlive the logic it was
 *   trained against.
 */

import { db } from "../../db";
import { calibrationIsotonic, propTips, matches } from "@shared/schema";
import { and, eq, isNull, sql, gte } from "drizzle-orm";
import { trainIsotonicPAV } from "./calibration";

export const PROP_TIP_MODEL_VERSION = "prop_tip_v1";
export const PROP_TIP_TRAINING_WINDOW_DAYS = 120;
// Season label tracks the training window so on-disk rows are self-describing.
export const PROP_TIP_SEASON = `rolling_${PROP_TIP_TRAINING_WINDOW_DAYS}d`;
export const PROP_TIP_MIN_SAMPLES_PER_LEAGUE = 50;

interface MappingPoint { x: number; y: number }

interface CachedCurve {
  mapping: MappingPoint[];
  trainedAt: number;
}

const CACHE_TTL_MS = 30 * 60_000; // 30 minutes

// In-memory cache: `${league}` → curve, plus `__global` → curve
const cache = new Map<string, CachedCurve>();

export function clearPropTipCalibrationCache(): void {
  cache.clear();
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0.5;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

function applyMapping(mapping: MappingPoint[], pIn: number): number {
  for (const m of mapping) {
    if (pIn <= m.x) return clamp01(m.y);
  }
  return clamp01(mapping[mapping.length - 1].y);
}

async function loadGradedTips(league?: string): Promise<Array<{ confidence: number; result: string | null }>> {
  const cutoff = new Date(Date.now() - PROP_TIP_TRAINING_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  // CRITICAL: train on the *raw* heuristic confidence, never on the calibrated
  // value we wrote back. Otherwise each nightly retrain would feed yesterday's
  // calibrated curve into today's training set and the curve would drift toward
  // the identity function within a few days. For tips emitted before this task
  // shipped, raw_confidence is NULL — we treat those legacy rows as raw because
  // confidence == raw_confidence by construction at that point in history.
  const confidenceExpr = sql<number>`COALESCE(${propTips.rawConfidence}, ${propTips.confidence})`;
  const baseConditions = [
    sql`${propTips.result} IS NOT NULL`,
    sql`${propTips.result} IN ('WIN', 'LOSS')`,
    gte(propTips.createdAt, cutoff),
  ];
  if (league) {
    return db
      .select({ confidence: confidenceExpr, result: propTips.result })
      .from(propTips)
      .innerJoin(matches, eq(propTips.matchId, matches.id))
      .where(and(eq(matches.league, league), ...baseConditions));
  }
  return db
    .select({ confidence: confidenceExpr, result: propTips.result })
    .from(propTips)
    .where(and(...baseConditions));
}

async function deleteCurve(league: string | null): Promise<void> {
  if (league === null) {
    await db
      .delete(calibrationIsotonic)
      .where(and(
        eq(calibrationIsotonic.modelVersion, PROP_TIP_MODEL_VERSION),
        eq(calibrationIsotonic.season, PROP_TIP_SEASON),
        isNull(calibrationIsotonic.league),
      ));
  } else {
    await db
      .delete(calibrationIsotonic)
      .where(and(
        eq(calibrationIsotonic.modelVersion, PROP_TIP_MODEL_VERSION),
        eq(calibrationIsotonic.season, PROP_TIP_SEASON),
        eq(calibrationIsotonic.league, league),
      ));
  }
}

async function trainOne(league: string | null, minSamples: number): Promise<{
  league: string;
  trained: boolean;
  samples: number;
  breakpoints: number;
  mappingPreview: MappingPoint[];
}> {
  const scope = league ?? "__global";
  const rows = await loadGradedTips(league ?? undefined);

  if (rows.length < minSamples) {
    // CRITICAL: when sample count drops below threshold (e.g. window rolls
    // forward and old graded tips age out, or PUSHes recently dominated),
    // we MUST delete any pre-existing curve. Otherwise the apply path would
    // happily keep using a curve trained months ago on a different sample
    // mix, and the UI would still claim "CAL · LEAGUE" with no support.
    await deleteCurve(league);
    return { league: scope, trained: false, samples: rows.length, breakpoints: 0, mappingPreview: [] };
  }

  const xs = rows.map((r) => clamp01(r.confidence / 100));
  const ys = rows.map((r) => (r.result === "WIN" ? 1 : 0));
  const iso = trainIsotonicPAV(xs, ys);

  await deleteCurve(league);
  if (iso.mapping.length > 0) {
    await db.insert(calibrationIsotonic).values(
      iso.mapping.map((m) => ({
        modelVersion: PROP_TIP_MODEL_VERSION,
        season: PROP_TIP_SEASON,
        league,
        pIn: m.x,
        pOut: m.y,
      })),
    );
  }

  return {
    league: scope,
    trained: true,
    samples: rows.length,
    breakpoints: iso.mapping.length,
    mappingPreview: iso.mapping,
  };
}

/**
 * Nightly entry point. Trains the global curve plus a per-league curve for
 * each requested league. Logs one JSON line per league for ops visibility.
 */
export async function trainPropTipCalibration(leagues: string[]): Promise<void> {
  const started = new Date().toISOString();

  // NOTE: per task spec we deliberately do NOT train a pooled cross-league
  // "global" fallback curve. Calibration is segmented by league; if a league
  // has fewer than PROP_TIP_MIN_SAMPLES_PER_LEAGUE graded tips we want the
  // apply path to return raw confidence + the EARLY DAYS indicator, not a
  // global curve trained mostly on whatever sport currently dominates the
  // graded pool (e.g. NBA in season). Mixing leagues would silently
  // mis-calibrate the long tail.
  // We still proactively delete any leftover global rows from earlier
  // implementations so the apply path can never accidentally pick one up.
  await deleteCurve(null);

  for (const league of leagues) {
    const r = await trainOne(league, PROP_TIP_MIN_SAMPLES_PER_LEAGUE);
    console.log(`[PROP-CALIB] ${JSON.stringify({
      scope: r.league,
      trainedAt: started,
      samples: r.samples,
      breakpoints: r.breakpoints,
      trained: r.trained,
      mapping: r.mappingPreview,
    })}`);
  }

  // Clear AFTER training so concurrent applyPropTipCalibration calls during
  // a long retrain don't repopulate the cache with the previous day's curves
  // (which would then live for up to CACHE_TTL_MS past the retrain).
  clearPropTipCalibrationCache();
}

async function loadCurve(league: string | null): Promise<MappingPoint[]> {
  const key = league ?? "__global";
  const hit = cache.get(key);
  if (hit && Date.now() - hit.trainedAt < CACHE_TTL_MS) return hit.mapping;

  const rows = league
    ? await db
        .select({ pIn: calibrationIsotonic.pIn, pOut: calibrationIsotonic.pOut })
        .from(calibrationIsotonic)
        .where(and(
          eq(calibrationIsotonic.modelVersion, PROP_TIP_MODEL_VERSION),
          eq(calibrationIsotonic.season, PROP_TIP_SEASON),
          eq(calibrationIsotonic.league, league),
        ))
        .orderBy(calibrationIsotonic.pIn)
    : await db
        .select({ pIn: calibrationIsotonic.pIn, pOut: calibrationIsotonic.pOut })
        .from(calibrationIsotonic)
        .where(and(
          eq(calibrationIsotonic.modelVersion, PROP_TIP_MODEL_VERSION),
          eq(calibrationIsotonic.season, PROP_TIP_SEASON),
          isNull(calibrationIsotonic.league),
        ))
        .orderBy(calibrationIsotonic.pIn);

  const mapping = rows.map((r) => ({ x: r.pIn, y: r.pOut }));
  cache.set(key, { mapping, trainedAt: Date.now() });
  return mapping;
}

/**
 * Apply calibration to a raw prop-tip confidence (0..100 integer).
 * Returns the calibrated confidence (0..100 integer) plus the scope used.
 *
 * Scope semantics (per task #180 spec):
 *   - "league": a league-specific PAV curve was applied
 *   - "raw":    this league has fewer than PROP_TIP_MIN_SAMPLES_PER_LEAGUE
 *               graded tips on record, so we deliberately do NOT calibrate
 *               and return the raw heuristic value unchanged. The UI shows
 *               an "EARLY DAYS · UNCALIBRATED" badge in this case.
 *
 * We intentionally do not pool a cross-league fallback curve — see comment
 * in trainPropTipCalibration for the reasoning.
 */
export async function applyPropTipCalibration(
  league: string,
  rawConfidence: number,
): Promise<{ calibrated: number; scope: "league" | "raw" }> {
  const leagueCurve = await loadCurve(league);
  if (leagueCurve.length > 0) {
    const pIn = clamp01(rawConfidence / 100);
    const pOut = applyMapping(leagueCurve, pIn);
    return { calibrated: Math.round(pOut * 100), scope: "league" };
  }
  return { calibrated: rawConfidence, scope: "raw" };
}
