// Sportsbook adapter orchestrator.
//
// Given a match + the candidate (player, market) pairs the prop selection
// engine wants lines for, this fans out to every adapter that supports the
// league, merges results, and returns:
//   - bestByPlayerMarket: Map<playerNorm:market, BestLine> — picked by shortest
//     odds on the side we'd take (line-shopping). Used by the selection engine.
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
import { prizePicksAdapter } from "./prizepicks";

// Adapter strategy after testing every free unauthenticated source from this
// IP range:
//   - DraftKings/FanDuel/BetMGM/Caesars/Sportsbet AU: all Cloudflare-gated.
//   - Pinnacle guest API: works but only exposes spread/total/moneyline,
//     no player props.
//   - Bovada (PRIMARY): full US sportsbook with real two-sided American odds
//     for player props across NBA/NFL/NHL/MLB/Soccer.
//   - Underdog Fantasy (SECONDARY): fixed-line fantasy O/U product covering
//     NBA/NFL/NHL/MLB plus AFL/NRL when in-season. Used as a fallback for
//     props Bovada doesn't list and as our only source for AFL/NRL.
//   - PrizePicks (TERTIARY): currently 403'd from this IP but kept registered
//     in case the gate lifts; it returns [] silently when blocked.
const ADAPTERS: SportsbookAdapter[] = [
  bovadaAdapter,
  underdogAdapter,
  prizePicksAdapter,
];

export interface BestLine {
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
  bestByKey: Map<string, BestLine>;
  all: FetchedPropLine[];
  bookmakers: string[]; // adapters that returned at least one line
}

function keyOf(playerNormalized: string, market: string): string {
  return `${playerNormalized}::${market}`;
}

// Pick the bookmaker that offers the most attractive line for the punter
// among the adapters that returned a line for this (player, market). We
// don't yet know which side (over/under) the engine will recommend, so we
// score by "max of (americanShortest over, americanShortest under)" — the
// best available price on either side. The selection engine re-applies
// edge logic on top.
function pickBest(per: FetchedPropLine[], byBook: Record<string, FetchedPropLine>): BestLine {
  let best: FetchedPropLine = per[0];
  let bestScore = Math.max(americanScore(per[0].overOdds), americanScore(per[0].underOdds));
  for (const l of per) {
    const score = Math.max(americanScore(l.overOdds), americanScore(l.underOdds));
    if (score > bestScore) {
      best = l;
      bestScore = score;
    }
  }
  // Resolve which book this came from
  let book = "Unknown";
  for (const [bm, line] of Object.entries(byBook)) {
    if (line === best) book = bm;
  }
  return { bookmaker: book, line: best.line, overOdds: best.overOdds, underOdds: best.underOdds };
}

// Higher = more attractive for the bettor (closer to 0 from the negative side,
// or more positive on the plus side).
function americanScore(odds: number): number {
  if (odds > 0) return odds; // +150 better than +120
  return 100 / Math.abs(odds); // -110 → 0.91, -105 → 0.95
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

export async function fetchLinesForMatch(
  match: Match,
  candidates: CandidateKey[],
): Promise<FetchResult> {
  const ctx: AdapterContext = {
    matchId: match.id,
    league: match.league ?? "",
    homeTeamName: (match as any).homeTeamName ?? (match as any).homeTeam ?? "",
    awayTeamName: (match as any).awayTeamName ?? (match as any).awayTeam ?? "",
    startTime: match.startTime instanceof Date ? match.startTime : new Date(match.startTime as any),
  };

  const supporting = ADAPTERS.filter((a) => a.supportsLeague(ctx.league));
  if (supporting.length === 0) {
    return { bestByKey: new Map(), all: [], bookmakers: [] };
  }

  const perAdapterRaw = await Promise.all(
    supporting.map(async (a) => {
      try {
        const lines = await a.fetchLinesForMatch(ctx);
        return { name: a.name, lines: filterCandidates(lines, candidates) };
      } catch (err: any) {
        console.log(`[SportsbookAdapter:${a.name}] error: ${err?.message ?? err}`);
        return { name: a.name, lines: [] as FetchedPropLine[] };
      }
    }),
  );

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
    } catch (err: any) {
      console.log(`[SportsbookAdapter] upsert failed: ${err?.message ?? err}`);
    }
  }

  // Build per-(player,market) → adapter → line map
  const grouped = new Map<string, Record<string, FetchedPropLine>>();
  for (const { name, lines } of perAdapterRaw) {
    for (const l of lines) {
      const k = keyOf(l.playerNameNormalized, l.market);
      const slot = grouped.get(k) ?? {};
      slot[name] = l;
      grouped.set(k, slot);
    }
  }

  const bestByKey = new Map<string, BestLine>();
  grouped.forEach((byBook, k) => {
    const arr: FetchedPropLine[] = Object.values(byBook);
    bestByKey.set(k, pickBest(arr, byBook));
  });

  return {
    bestByKey,
    all: perAdapterRaw.flatMap((r) => r.lines),
    bookmakers: perAdapterRaw.filter((r) => r.lines.length > 0).map((r) => r.name),
  };
}

export { keyOf };
