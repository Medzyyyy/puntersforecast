import { db } from "../db";
import { spreadPredictions, matches, teams } from "@shared/schema";
import { and, eq, gte, isNull, isNotNull, lte, sql } from "drizzle-orm";
import { getSBRSignalsForMatch } from "./sbr";

function median(nums: Array<number | null | undefined>): number | null {
  const xs = nums.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  if (xs.length === 0) return null;
  xs.sort((a, b) => a - b);
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

// In-process mutex to prevent overlapping cron runs from double-capturing.
let captureInFlight = false;

export async function captureClosingLines(): Promise<{ checked: number; captured: number }> {
  if (captureInFlight) return { checked: 0, captured: 0 };
  captureInFlight = true;
  try {
  const now = new Date();
  // Target T-3 → T-8 from tip. Cron runs every 5 min, so this band is hit once.
  const windowStart = new Date(now.getTime() + 3 * 60 * 1000);
  const windowEnd = new Date(now.getTime() + 8 * 60 * 1000);

  const candidates = await db
    .select({
      predId: spreadPredictions.id,
      matchId: spreadPredictions.matchId,
      league: spreadPredictions.league,
      predictedSpread: spreadPredictions.predictedSpread,
      marketSpreadLine: spreadPredictions.marketSpreadLine,
      startTime: matches.startTime,
      homeTeamId: matches.homeTeamId,
      awayTeamId: matches.awayTeamId,
    })
    .from(spreadPredictions)
    .innerJoin(matches, eq(matches.id, spreadPredictions.matchId))
    .where(
      and(
        isNull(spreadPredictions.closingMarketSpread),
        isNotNull(spreadPredictions.marketSpreadLine),
        gte(matches.startTime, windowStart),
        lte(matches.startTime, windowEnd),
      ),
    );

  let captured = 0;
  for (const c of candidates) {
    try {
      const homeTeamRow = await db
        .select({ name: teams.name })
        .from(teams)
        .where(eq(teams.id, c.homeTeamId))
        .limit(1);
      const awayTeamRow = await db
        .select({ name: teams.name })
        .from(teams)
        .where(eq(teams.id, c.awayTeamId))
        .limit(1);
      if (!homeTeamRow[0] || !awayTeamRow[0]) continue;

      const sig = await getSBRSignalsForMatch(
        homeTeamRow[0].name,
        awayTeamRow[0].name,
        c.league,
        c.startTime,
      );
      if (!sig) continue;

      const closingHomeSpread = median(sig.books.map((b) => b.homeSpread));
      if (closingHomeSpread == null || c.marketSpreadLine == null) continue;

      const pickedHome = c.predictedSpread < c.marketSpreadLine;
      const clv = pickedHome
        ? c.marketSpreadLine - closingHomeSpread
        : closingHomeSpread - c.marketSpreadLine;

      // Atomic guard: only update if closingMarketSpread is still NULL.
      const updated = await db
        .update(spreadPredictions)
        .set({
          closingMarketSpread: closingHomeSpread,
          clvSpread: clv,
          closingCapturedAt: new Date(),
        })
        .where(and(
          eq(spreadPredictions.id, c.predId),
          isNull(spreadPredictions.closingMarketSpread),
        ))
        .returning({ id: spreadPredictions.id });

      if (updated.length === 0) continue; // another writer beat us

      captured++;
      console.log(
        `[CLV] ${homeTeamRow[0].name} vs ${awayTeamRow[0].name}: opened ${c.marketSpreadLine}, closed ${closingHomeSpread}, picked ${pickedHome ? "HOME" : "AWAY"}, CLV ${clv >= 0 ? "+" : ""}${clv.toFixed(2)}`,
      );
    } catch (err) {
      console.error(`[CLV] capture failed for pred ${c.predId}:`, err instanceof Error ? err.message : err);
    }
  }

  return { checked: candidates.length, captured };
  } finally {
    captureInFlight = false;
  }
}

export async function getClvSummary(
  league?: string,
  since?: Date,
): Promise<{
  graded: number;
  positiveCount: number;
  positiveRate: number;
  meanClv: number;
} | null> {
  // Aggregate in SQL to avoid materializing every clv_spread row in app memory —
  // /api/accuracy is a hot path that calls this function multiple times per request.
  // Restrict to GRADED predictions only — beat-close % is reported in the same
  // track-record context as machine accuracy, so it must reflect plays that
  // actually closed and were graded (not still-open future games whose
  // captureClosingLines cron happened to fire early).
  // The optional time window is anchored on `matches.startTime` so that the
  // 7-day BEAT CLOSE window aligns exactly with the 7-day accuracy window
  // computed in /api/accuracy (which also filters by matches.startTime).
  const where = and(
    isNotNull(spreadPredictions.clvSpread),
    isNotNull(spreadPredictions.spreadResult),
    league ? eq(spreadPredictions.league, league) : undefined,
    since ? gte(matches.startTime, since) : undefined,
  );
  const [agg] = await db
    .select({
      graded: sql<number>`COUNT(*)::int`,
      positiveCount: sql<number>`COUNT(*) FILTER (WHERE ${spreadPredictions.clvSpread} > 0)::int`,
      meanClv: sql<number>`AVG(${spreadPredictions.clvSpread})::float`,
    })
    .from(spreadPredictions)
    .innerJoin(matches, eq(spreadPredictions.matchId, matches.id))
    .where(where);
  if (!agg || !agg.graded || agg.graded === 0) return null;
  return {
    graded: agg.graded,
    positiveCount: agg.positiveCount,
    positiveRate: agg.positiveCount / agg.graded,
    meanClv: agg.meanClv ?? 0,
  };
}
