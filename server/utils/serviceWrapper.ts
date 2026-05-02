/**
 * Service call error normalization + ingestion observability utility.
 *
 * Two responsibilities:
 * 1. Wrap external API service calls so errors are logged server-side and
 *    callers receive only a safe fallback value (null / []).
 * 2. Optionally record each ingestion attempt to the `ingestion_runs` table
 *    so the admin panel can show "what fed the model in the last 24h and how
 *    often did each source fail?".
 *
 * Usage:
 *   // No telemetry — same as before:
 *   const result = await wrapServiceCall("[ESPN]", () => fetchNBAGame(matchId), null);
 *
 *   // With ingestion tracking:
 *   const odds = await wrapServiceCall(
 *     "[ODDS-API]",
 *     () => getOdds(gameId),
 *     [],
 *     { recordRun: { source: "odds-api:moneyline", league: "NBA" } },
 *   );
 *
 *   // Direct ingestion record (from cron jobs that don't fit the wrapper shape):
 *   await recordIngestionRun({
 *     source: "nightly-backfill:NHL",
 *     league: "NHL",
 *     status: "success",
 *     rowsOut: result.successful,
 *     durationMs: Date.now() - start,
 *   });
 */
import { db } from "../db";
import { ingestionRuns, type InsertIngestionRun } from "@shared/schema";

export interface RecordRunParams {
  source: string;
  league?: string;
  status?: "success" | "failure";
  rowsIn?: number | null;
  rowsOut?: number | null;
  durationMs?: number | null;
  error?: unknown;
  startedAt?: Date;
}

/**
 * Fire-and-forget insert into ingestion_runs.
 * Never throws — a logging hiccup must never break the actual ingestion path.
 */
export async function recordIngestionRun(params: RecordRunParams): Promise<void> {
  try {
    const errorMessage = params.error
      ? (params.error instanceof Error ? params.error.message : String(params.error)).slice(0, 500)
      : null;
    const status = params.status ?? (params.error ? "failure" : "success");
    const startedAt = params.startedAt ?? new Date();
    const finishedAt = new Date();
    const durationMs = params.durationMs ?? (finishedAt.getTime() - startedAt.getTime());

    const row: InsertIngestionRun = {
      source: params.source,
      league: params.league ?? null,
      status,
      rowsIn: params.rowsIn ?? null,
      rowsOut: params.rowsOut ?? null,
      durationMs,
      errorMessage,
      startedAt,
      finishedAt,
    };
    await db.insert(ingestionRuns).values(row);
  } catch (err) {
    // Swallow — telemetry must never break the actual ingestion pipeline.
    console.error("[ingestion-runs] Failed to record run:", err);
  }
}

export interface WrapServiceCallOpts {
  /**
   * If provided, every call (success or failure) is recorded into ingestion_runs.
   * Use sparingly — only for ingestion sources you actually want to monitor in
   * the admin panel (high-frequency low-value calls would just be noise).
   */
  recordRun?: { source: string; league?: string };
}

export async function wrapServiceCall<T>(
  tag: string,
  fn: () => Promise<T>,
  fallback: T,
  opts?: WrapServiceCallOpts,
): Promise<T> {
  const startedAt = new Date();
  try {
    const result = await fn();
    if (opts?.recordRun) {
      // Best-effort row count: arrays count their length; everything else is null.
      const rowsOut = Array.isArray(result) ? result.length : (result == null ? 0 : null);
      void recordIngestionRun({
        source: opts.recordRun.source,
        league: opts.recordRun.league,
        status: "success",
        rowsOut,
        startedAt,
      });
    }
    return result;
  } catch (error) {
    console.error(`${tag} Service call failed:`, error);
    if (opts?.recordRun) {
      void recordIngestionRun({
        source: opts.recordRun.source,
        league: opts.recordRun.league,
        status: "failure",
        error,
        startedAt,
      });
    }
    return fallback;
  }
}
