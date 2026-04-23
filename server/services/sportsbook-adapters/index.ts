// Sportsbook adapter orchestrator.
//
// Given a match + the candidate (player, market) pairs the prop selection
// engine wants lines for, this fans out to every adapter that supports the
// league, merges results, and returns:
//   - byKey: Map<playerNorm:market, BookOffer[]> — every book's line for that
//     prop. The selection engine decides the side (OVER/UNDER) first and then
//     picks the bookmaker offering the shortest odds on that chosen side.
//   - all: every fetched line (for persistence into player_prop_lines).

import { storage } from "../../storage";
import { type Match } from "@shared/schema";
import {
  type AdapterContext,
  type FetchedPropLine,
  type SportsbookAdapter,
  type StatMarket,
} from "./types";
import { bovadaAdapter } from "./bovada";
import { underdogAdapter } from "./underdog";

// Adapter strategy after testing every free unauthenticated source from this
// IP range:
//   - DraftKings/FanDuel/BetMGM/Caesars/Sportsbet AU: all Cloudflare-gated
//     from datacenter IP ranges. Not reachable without a residential proxy
//     or paid odds aggregator (e.g. The Odds API). Approved fallback set:
//   - Pinnacle guest API: works but only exposes spread/total/moneyline,
//     no player props.
//   - Bovada (PRIMARY): full US sportsbook with real two-sided American odds
//     for player props across NBA/NFL/NHL/MLB/Soccer.
//   - Underdog Fantasy (SECONDARY): fixed-line fantasy O/U product covering
//     NBA/NFL/NHL/MLB plus AFL/NRL when in-season. Used as a fallback for
//     props Bovada doesn't list and as our only source for AFL/NRL.
//   - PrizePicks intentionally NOT registered: their public feed exposes
//     a single line per projection without true two-sided American odds,
//     so wiring it in would force us to fabricate side prices. The abstain
//     rule is preferred over fabricated odds.
const ADAPTERS: SportsbookAdapter[] = [
  bovadaAdapter,
  underdogAdapter,
];

export interface BookOffer {
  bookmaker: string;
  line: number;
  overOdds: number;
  underOdds: number;
}

export interface CandidateKey {
  playerNameNormalized: string;
  market: StatMarket;
}

export interface FetchResult {
  byKey: Map<string, BookOffer[]>;
  all: FetchedPropLine[];
  bookmakers: string[]; // adapters that returned at least one line
  skippedBookmakers: string[]; // adapters skipped by throttle/window gate
}

// Match enriched with team display names so adapters can look up events by
// team name against external APIs.
export type MatchWithTeams = Match & { homeTeamName: string; awayTeamName: string };

function keyOf(playerNormalized: string, market: string): string {
  return `${playerNormalized}::${market}`;
}

// Filter an adapter's output to just the candidate (player, market) pairs we
// care about. Avoids stuffing the DB with thousands of unrelated lines.
function filterCandidates(
  lines: FetchedPropLine[],
  candidates: CandidateKey[],
): FetchedPropLine[] {
  if (candidates.length === 0) return lines;
  const wanted = new Set(candidates.map((c) => keyOf(c.playerNameNormalized, c.market)));
  return lines.filter((l) => wanted.has(keyOf(l.playerNameNormalized, l.market)));
}

// Loosened from the original T-90/T-15 windows (task #179): the narrow gates
// caused users to see stale or empty props for hours leading up to a match.
// New cadence: any time from T-360 (6h before tipoff) down to T-0 is "in
// window". Per-book daily cap raised so the cron / on-demand refreshes can
// actually run. This still throttles: each book is hit at most ~12x per match
// per day (so roughly every 30 min during the active window), nowhere near
// rate-limiting bookmaker endpoints.
const FETCH_WINDOW_START_MIN_BEFORE = 360;  // T-6h
const FETCH_WINDOW_END_MIN_BEFORE = 0;      // tipoff
const MAX_FETCHES_PER_MATCH_PER_BOOK_PER_DAY = 12;

interface WindowStatus {
  inWindow: boolean;
  windowLabel: "PREGAME" | null;
  minutesUntilStart: number;
}

function classifyWindow(startTime: Date, now: Date = new Date()): WindowStatus {
  const minutesUntilStart = (startTime.getTime() - now.getTime()) / 60_000;
  if (
    minutesUntilStart >= FETCH_WINDOW_END_MIN_BEFORE &&
    minutesUntilStart <= FETCH_WINDOW_START_MIN_BEFORE
  ) {
    return { inWindow: true, windowLabel: "PREGAME", minutesUntilStart };
  }
  return { inWindow: false, windowLabel: null, minutesUntilStart };
}

// Count fetch passes for a given match+bookmaker today (UTC) using the
// durable `prop_line_fetch_runs` audit log. We can't rely on
// `player_prop_lines.fetched_at` because that table is delete-then-insert
// per (match,bookmaker) on each refresh, which would erase fetch history.
async function countFetchesToday(
  matchId: string,
  bookmaker: string,
): Promise<number> {
  return storage.countPropLineFetchRunsToday(matchId, bookmaker);
}

export async function fetchLinesForMatch(
  match: MatchWithTeams,
  candidates: CandidateKey[],
  options: { force?: boolean } = {},
): Promise<FetchResult> {
  const startTime = match.startTime instanceof Date ? match.startTime : new Date(match.startTime);
  const ctx: AdapterContext = {
    matchId: match.id,
    league: match.league ?? "",
    homeTeamName: match.homeTeamName,
    awayTeamName: match.awayTeamName,
    startTime,
  };

  const supporting = ADAPTERS.filter((a) => a.supportsLeague(ctx.league));
  if (supporting.length === 0) {
    return { byKey: new Map(), all: [], bookmakers: [], skippedBookmakers: [] };
  }

  // Window gate: outside the T-360→T-0 PREGAME window we still serve cached
  // data already in the DB (callers may rely on previously-fetched lines), but
  // we don't make any new HTTP calls. options.force bypasses this for ad-hoc
  // / dev runs.
  const window = classifyWindow(startTime);
  const allowFetch = options.force || window.inWindow;

  const skipped: string[] = [];

  const perAdapterRaw = await Promise.all(
    supporting.map(async (a) => {
      if (!allowFetch) {
        skipped.push(a.name);
        return { name: a.name, lines: [] as FetchedPropLine[], usedNetwork: false };
      }
      const fetchesToday = await countFetchesToday(match.id, a.name).catch(() => 0);
      if (fetchesToday >= MAX_FETCHES_PER_MATCH_PER_BOOK_PER_DAY && !options.force) {
        console.log(
          `[SportsbookAdapter:${a.name}] daily fetch cap reached for match ${match.id} ` +
          `(${fetchesToday}/${MAX_FETCHES_PER_MATCH_PER_BOOK_PER_DAY}) — skipping`,
        );
        skipped.push(a.name);
        return { name: a.name, lines: [] as FetchedPropLine[], usedNetwork: false };
      }
      // Record the fetch attempt durably *before* honoring the result so that
      // both success, zero-line, and thrown-error outcomes count toward the
      // per-day cap. This prevents an adapter that perpetually errors from
      // bypassing throttling.
      let filtered: FetchedPropLine[] = [];
      let attemptErr: unknown = null;
      try {
        const lines = await a.fetchLinesForMatch(ctx);
        filtered = filterCandidates(lines, candidates);
      } catch (err) {
        attemptErr = err;
      }
      try {
        await storage.recordPropLineFetchRun(
          match.id,
          a.name,
          filtered.length,
          window.windowLabel ?? (options.force ? "manual" : null) ?? undefined,
        );
      } catch (recErr) {
        const msg = recErr instanceof Error ? recErr.message : String(recErr);
        console.log(`[SportsbookAdapter:${a.name}] failed to record fetch run: ${msg}`);
      }
      if (attemptErr) {
        const msg = attemptErr instanceof Error ? attemptErr.message : String(attemptErr);
        console.log(`[SportsbookAdapter:${a.name}] error: ${msg}`);
        return { name: a.name, lines: [] as FetchedPropLine[], usedNetwork: false };
      }
      return { name: a.name, lines: filtered, usedNetwork: true };
    }),
  );

  if (window.inWindow) {
    console.log(
      `[SportsbookAdapter] match ${match.id} in ${window.windowLabel} fetch window ` +
      `(${window.minutesUntilStart.toFixed(0)}min to start)`,
    );
  } else if (!options.force) {
    console.log(
      `[SportsbookAdapter] match ${match.id} outside fetch windows ` +
      `(${window.minutesUntilStart.toFixed(0)}min to start) — using cached lines only`,
    );
  }

  // Persist all fetched lines for audit / API enrichment downstream.
  const allInserts = perAdapterRaw.flatMap(({ name, lines }) =>
    lines.map((l) => ({
      matchId: match.id,
      playerNameDisplay: l.playerNameDisplay,
      playerNameNormalized: l.playerNameNormalized,
      market: l.market,
      bookmaker: name,
      line: l.line,
      overOdds: l.overOdds,
      underOdds: l.underOdds,
    })),
  );
  if (allInserts.length > 0) {
    try {
      await storage.upsertPlayerPropLines(allInserts);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`[SportsbookAdapter] upsert failed: ${msg}`);
    }
  }

  // If no fresh fetches happened (outside-window or all books capped), fall
  // back to the most recent cached lines persisted for this match.
  let livePerBook: Array<{ name: string; lines: FetchedPropLine[] }> = perAdapterRaw;
  const anyLive = perAdapterRaw.some((r) => r.lines.length > 0);
  if (!anyLive) {
    const cached = await storage.getPlayerPropLines(match.id, 24 * 60); // last 24h
    if (cached.length > 0) {
      const byBook = new Map<string, FetchedPropLine[]>();
      for (const r of cached) {
        const list = byBook.get(r.bookmaker) ?? [];
        list.push({
          playerNameDisplay: r.playerNameDisplay,
          playerNameNormalized: r.playerNameNormalized,
          market: r.market as StatMarket,
          line: r.line,
          overOdds: r.overOdds,
          underOdds: r.underOdds,
        });
        byBook.set(r.bookmaker, list);
      }
      livePerBook = Array.from(byBook.entries()).map(([name, lines]) => ({
        name,
        lines: filterCandidates(lines, candidates),
      }));
    }
  }

  // Build per-(player,market) → BookOffer[] map. The engine will decide the
  // side first and then pick the book with the best price on that side.
  const byKey = new Map<string, BookOffer[]>();
  for (const { name, lines } of livePerBook) {
    for (const l of lines) {
      const k = keyOf(l.playerNameNormalized, l.market);
      const offers = byKey.get(k) ?? [];
      offers.push({ bookmaker: name, line: l.line, overOdds: l.overOdds, underOdds: l.underOdds });
      byKey.set(k, offers);
    }
  }

  return {
    byKey,
    all: livePerBook.flatMap((r) => r.lines),
    bookmakers: livePerBook.filter((r) => r.lines.length > 0).map((r) => r.name),
    skippedBookmakers: skipped,
  };
}

// Higher = more attractive for the bettor on the given side.
// e.g. -110 → 0.91, -105 → 0.95, +120 → 120.
export function americanScore(odds: number): number {
  if (odds > 0) return odds;
  return 100 / Math.abs(odds);
}

// Side-aware book picker: among offers for a single (player, market), pick
// the bookmaker whose price on the chosen side is most attractive. Ties
// (same odds) are broken by line: for OVER prefer the *lower* line, for
// UNDER prefer the *higher* line. Final tiebreak is bookmaker name (stable).
export function pickBookForSide(
  offers: BookOffer[],
  side: "OVER" | "UNDER",
): BookOffer {
  if (offers.length === 0) {
    throw new Error("pickBookForSide called with empty offers");
  }
  const sorted = [...offers].sort((a, b) => {
    const oddsA = side === "OVER" ? a.overOdds : a.underOdds;
    const oddsB = side === "OVER" ? b.overOdds : b.underOdds;
    const scoreDiff = americanScore(oddsB) - americanScore(oddsA);
    if (scoreDiff !== 0) return scoreDiff;
    // Line tiebreak — punter-friendly direction
    const lineDiff = side === "OVER" ? a.line - b.line : b.line - a.line;
    if (lineDiff !== 0) return lineDiff;
    return a.bookmaker.localeCompare(b.bookmaker);
  });
  return sorted[0];
}

// Median line across books — used by the engine to compute the side-agnostic
// "consensus" edge before it knows which book it'll pick.
export function consensusLine(offers: BookOffer[]): number {
  const sorted = [...offers].map((o) => o.line).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export { keyOf };
