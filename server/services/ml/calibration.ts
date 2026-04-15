/**
 * Isotonic Calibration using Pool Adjacent Violators (PAV) Algorithm
 * 
 * Ensures that predicted probabilities are well-calibrated:
 * - If model says 70%, it should actually win ~70% of the time
 * - Corrects for systematic over/under-confidence
 * 
 * This is a post-processing step applied to raw model probabilities.
 * Supports both a global curve (across all leagues) and per-league curves
 * (trained separately once a league accumulates ≥200 graded predictions).
 */

import { db } from "../../db";
import { calibrationIsotonic, modelPredictionsRaw, matches } from "@shared/schema";
import { eq, and, isNull, sql } from "drizzle-orm";

interface Pair {
  x: number;  // Input probability
  y: number;  // Actual outcome (0 or 1)
  w: number;  // Weight
}

interface Block {
  sumW: number;
  sumY: number;
  minX: number;
  maxX: number;
}

interface CalibrationMapping {
  x: number;  // Breakpoint (right edge of block)
  y: number;  // Calibrated value for this block
}

/**
 * Train isotonic regression using Pool Adjacent Violators algorithm
 */
export function trainIsotonicPAV(
  p: number[],
  y: number[],
  w?: number[]
): {
  mapping: CalibrationMapping[];
  apply: (pIn: number) => number;
} {
  const n = p.length;
  if (n === 0) {
    return {
      mapping: [],
      apply: (pIn: number) => clamp01(pIn)
    };
  }

  const data: Pair[] = [];
  for (let i = 0; i < n; i++) {
    data.push({
      x: p[i],
      y: y[i],
      w: w?.[i] ?? 1
    });
  }

  data.sort((a, b) => a.x - b.x);

  let blocks: Block[] = [];
  for (const d of data) {
    blocks.push({
      sumW: d.w,
      sumY: d.y * d.w,
      minX: d.x,
      maxX: d.x
    });

    while (
      blocks.length >= 2 &&
      blocks[blocks.length - 2].sumY / blocks[blocks.length - 2].sumW >
        blocks[blocks.length - 1].sumY / blocks[blocks.length - 1].sumW
    ) {
      const b = blocks.pop()!;
      const a = blocks.pop()!;
      blocks.push({
        sumW: a.sumW + b.sumW,
        sumY: a.sumY + b.sumY,
        minX: a.minX,
        maxX: b.maxX
      });
    }
  }

  const mapping: CalibrationMapping[] = blocks.map(b => ({
    x: b.maxX,
    y: b.sumY / Math.max(1e-9, b.sumW)
  }));

  return {
    mapping,
    apply: (pIn: number) => {
      for (const m of mapping) {
        if (pIn <= m.x) return clamp01(m.y);
      }
      return clamp01(mapping[mapping.length - 1].y);
    }
  };
}

/**
 * Count graded samples for a model/season, optionally filtered to a specific league.
 * Used to determine if a league qualifies for per-league calibration (≥200 samples).
 */
export async function countGradedSamples(
  modelVersion: string,
  season: string,
  league?: string
): Promise<number> {
  if (league) {
    const rows = await db
      .select({ n: sql<string>`count(*)` })
      .from(modelPredictionsRaw)
      .innerJoin(matches, eq(modelPredictionsRaw.matchId, matches.id))
      .where(
        and(
          eq(modelPredictionsRaw.modelVersion, modelVersion),
          eq(modelPredictionsRaw.season, season),
          eq(matches.league, league),
          sql`${modelPredictionsRaw.yActual} IS NOT NULL`
        )
      );
    return parseInt(rows[0]?.n ?? '0');
  }

  const rows = await db
    .select({ n: sql<string>`count(*)` })
    .from(modelPredictionsRaw)
    .where(
      and(
        eq(modelPredictionsRaw.modelVersion, modelVersion),
        eq(modelPredictionsRaw.season, season),
        sql`${modelPredictionsRaw.yActual} IS NOT NULL`
      )
    );
  return parseInt(rows[0]?.n ?? '0');
}

/**
 * Train and save isotonic calibration to database.
 *
 * When `league` is provided, trains a league-specific curve (stored with that league tag).
 * When omitted, trains the global curve (stored with NULL league).
 *
 * @param modelVersion - Model version identifier
 * @param season - Season identifier (e.g., "2024-25")
 * @param minSamples - Minimum samples required (default: 200)
 * @param league - Optional league tag for per-league curves
 */
export async function trainAndSaveIsotonic(
  modelVersion: string,
  season: string,
  minSamples: number = 200,
  league?: string
): Promise<boolean> {
  let rows: Array<{ pRaw: number; yActual: boolean | null }>;

  if (league) {
    // Per-league: join with matches to filter by league
    rows = await db
      .select({
        pRaw: modelPredictionsRaw.pRaw,
        yActual: modelPredictionsRaw.yActual,
      })
      .from(modelPredictionsRaw)
      .innerJoin(matches, eq(modelPredictionsRaw.matchId, matches.id))
      .where(
        and(
          eq(modelPredictionsRaw.modelVersion, modelVersion),
          eq(modelPredictionsRaw.season, season),
          eq(matches.league, league),
          sql`${modelPredictionsRaw.yActual} IS NOT NULL`
        )
      );
  } else {
    // Global: all leagues combined
    rows = await db
      .select({
        pRaw: modelPredictionsRaw.pRaw,
        yActual: modelPredictionsRaw.yActual,
      })
      .from(modelPredictionsRaw)
      .where(
        and(
          eq(modelPredictionsRaw.modelVersion, modelVersion),
          eq(modelPredictionsRaw.season, season),
          sql`${modelPredictionsRaw.yActual} IS NOT NULL`
        )
      );
  }

  const scope = league ?? 'global';

  if (rows.length < minSamples) {
    console.log(`[CALIBRATION] Insufficient data for ${scope}: ${rows.length} samples (need ${minSamples})`);
    return false;
  }

  const p = rows.map(r => r.pRaw);
  const y = rows.map(r => (r.yActual! ? 1 : 0));

  const iso = trainIsotonicPAV(p, y);

  // Delete old rows for this model/season/league combination only
  if (league) {
    await db
      .delete(calibrationIsotonic)
      .where(
        and(
          eq(calibrationIsotonic.modelVersion, modelVersion),
          eq(calibrationIsotonic.season, season),
          eq(calibrationIsotonic.league, league)
        )
      );
  } else {
    await db
      .delete(calibrationIsotonic)
      .where(
        and(
          eq(calibrationIsotonic.modelVersion, modelVersion),
          eq(calibrationIsotonic.season, season),
          isNull(calibrationIsotonic.league)
        )
      );
  }

  if (iso.mapping.length > 0) {
    await db.insert(calibrationIsotonic).values(
      iso.mapping.map(m => ({
        modelVersion,
        season,
        league: league ?? null,
        pIn: m.x,
        pOut: m.y,
      }))
    );
  }

  console.log(`[CALIBRATION] Trained ${scope} isotonic regression: ${rows.length} samples, ${iso.mapping.length} breakpoints`);
  return true;
}

/**
 * Apply calibration to a raw probability.
 *
 * When `league` is provided, checks for a league-specific PAV curve first.
 * Falls back to the global curve (league IS NULL) if no league-specific curve exists.
 *
 * @param modelVersion - Model version identifier
 * @param season - Season identifier
 * @param pRaw - Raw probability (0-1)
 * @param league - Optional league tag for per-league lookup
 * @returns Calibrated probability and which scope was used
 */
let calibrationCache: Record<string, CalibrationMapping[]> = {};

export async function applyCalibratedProb(
  modelVersion: string,
  season: string,
  pRaw: number,
  league?: string
): Promise<{ prob: number; scope: 'global' | 'league' }> {
  // Try league-specific curve first
  if (league) {
    const leagueCacheKey = `${modelVersion}:${season}:${league}`;

    if (!calibrationCache[leagueCacheKey]) {
      const leagueRows = await db
        .select({
          pIn: calibrationIsotonic.pIn,
          pOut: calibrationIsotonic.pOut,
        })
        .from(calibrationIsotonic)
        .where(
          and(
            eq(calibrationIsotonic.modelVersion, modelVersion),
            eq(calibrationIsotonic.season, season),
            eq(calibrationIsotonic.league, league)
          )
        )
        .orderBy(calibrationIsotonic.pIn);

      calibrationCache[leagueCacheKey] = leagueRows.map(r => ({ x: r.pIn, y: r.pOut }));
    }

    const leagueMapping = calibrationCache[leagueCacheKey];
    if (leagueMapping.length > 0) {
      return { prob: applyMapping(leagueMapping, pRaw), scope: 'league' };
    }
  }

  // Fall back to global curve
  const globalCacheKey = `${modelVersion}:${season}:global`;

  if (!calibrationCache[globalCacheKey]) {
    const globalRows = await db
      .select({
        pIn: calibrationIsotonic.pIn,
        pOut: calibrationIsotonic.pOut,
      })
      .from(calibrationIsotonic)
      .where(
        and(
          eq(calibrationIsotonic.modelVersion, modelVersion),
          eq(calibrationIsotonic.season, season),
          isNull(calibrationIsotonic.league)
        )
      )
      .orderBy(calibrationIsotonic.pIn);

    calibrationCache[globalCacheKey] = globalRows.map(r => ({ x: r.pIn, y: r.pOut }));
  }

  const globalMapping = calibrationCache[globalCacheKey];

  if (!globalMapping || globalMapping.length === 0) {
    return { prob: clamp01(pRaw), scope: 'global' };
  }

  return { prob: applyMapping(globalMapping, pRaw), scope: 'global' };
}

function applyMapping(mapping: CalibrationMapping[], pRaw: number): number {
  for (const m of mapping) {
    if (pRaw <= m.x) return clamp01(m.y);
  }
  return clamp01(mapping[mapping.length - 1].y);
}

/**
 * Clear calibration cache (call after retraining)
 */
export function clearCalibrationCache() {
  calibrationCache = {};
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
