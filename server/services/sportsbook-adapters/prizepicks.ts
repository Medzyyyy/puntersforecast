// PrizePicks public projections adapter.
//
// PrizePicks publishes their entire projections feed at
//   https://api.prizepicks.com/projections
// — completely unauthenticated, ~20K projections per call covering NBA, NFL,
// NHL, MLB, AFL, Soccer, MMA, golf, esports, etc. Their projections ARE the
// fixed lines (their product is "pick OVER or UNDER"), and they track
// sportsbook consensus very tightly.
//
// We cache one feed in memory and serve every match from it. This means a
// single ~10s request every 10 minutes covers every match across every sport.
//
// PrizePicks doesn't publish per-side American odds — their payout is a fixed
// parlay multiplier — so we record -119/-119 (≈ standard market juice on a
// 0.5 line) for both sides. The selection engine only uses `line` for the
// abstain rule; the odds field is just for display in the prop tip card.

import {
  type AdapterContext,
  type FetchedPropLine,
  type SportsbookAdapter,
  type StatMarket,
} from "./types";
import { normalizePlayerName } from "@shared/prop-thresholds";

const FEED_URL = "https://api.prizepicks.com/projections?per_page=10000&single_stat=true";
const CACHE_TTL_MS = 10 * 60 * 1000; // refresh feed at most every 10 minutes
const STANDARD_JUICE_AMERICAN = -119; // placeholder per-side odds

interface CachedFeed {
  fetchedAt: number;
  // Pre-indexed by `${leagueName}::${normalizedPlayer}::${market}` → line
  byKey: Map<string, FetchedPropLine>;
  // Per-event rough start time so we can sanity-check matches; keyed by
  // `${leagueName}::${normalizedHome}::${normalizedAway}` (using PP's
  // canonical team names that pair with each game).
  eventTimes: Map<string, number>;
  // Track which leagues we saw projections for, for diagnostic logs.
  leaguesPresent: Set<string>;
}

let cache: CachedFeed | null = null;
let inflight: Promise<CachedFeed> | null = null;

// PrizePicks league `name` (lowercased) → our internal league.
// We accept any prefix match so e.g. "NFLSZN" still maps to NFL.
function ppLeagueToInternal(ppLeagueName: string): string | null {
  const n = ppLeagueName.toLowerCase();
  if (n.startsWith("nba")) return "NBA"; // includes NBA1H, NBA2H, etc — we filter those out by stat type
  if (n.startsWith("nfl")) return "NFL";
  if (n.startsWith("nhl")) return "NHL";
  if (n === "mlb") return "MLB";
  if (n === "afl") return "AFL";
  if (n === "nrl") return "NRL";
  if (n === "soccer") return "Soccer";
  if (n === "wnbaszn" || n === "wnba") return "WNBA";
  return null;
}

// PrizePicks stat type name → our internal market. Returns null if we don't
// model this stat (in which case we skip the projection).
function ppStatToMarket(statName: string, league: string): StatMarket | null {
  const n = statName.toLowerCase().trim();
  // Exclude per-quarter/half/in-game variants — we only want full-game lines
  // because our pattern engine projects full-game stats.
  if (/1st|2nd|3rd|4th|first|second|third|fourth|half|quarter|inning|leg|map|set|game [0-9]/.test(n)) return null;
  if (/per game/.test(n)) return null; // these are season averages, not lines

  if (league === "NBA" || league === "WNBA") {
    if (n === "points") return "points";
    if (n === "rebounds") return "rebounds";
    if (n === "assists") return "assists";
    if (n === "3-pt made" || n === "3pm" || n === "3 pt made" || n === "three pointers made") return "threes";
  }
  if (league === "NFL") {
    if (n === "pass yards" || n === "passing yards" || n === "pass yds") return "passes";
  }
  if (league === "NHL") {
    if (n === "goals") return "goals";
    if (n === "shots on goal" || n === "shots") return "shots";
    if (n === "goal + assist" || n === "points") return "hockeyPts";
  }
  if (league === "MLB") {
    // we don't currently model MLB stats — leave as null
  }
  if (league === "AFL") {
    if (n === "disposals") return "disposals";
    if (n === "tackles") return "tackles";
    if (n === "goals") return "goals";
  }
  if (league === "NRL") {
    if (n === "tackles") return "tackles";
    if (n === "tries" || n === "try scorer") return "goals"; // closest analog
  }
  if (league === "Soccer") {
    if (n === "goals") return "goals";
    if (n === "shots" || n === "shots on target") return "shots";
  }
  return null;
}

function fuzzyTeamMatch(a: string, b: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const an = norm(a), bn = norm(b);
  if (!an || !bn) return false;
  if (an === bn) return true;
  if (an.includes(bn) || bn.includes(an)) return true;
  // Last-word ("Lakers") match
  const aLast = a.split(/\s+/).pop()?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
  const bLast = b.split(/\s+/).pop()?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
  return aLast.length > 2 && (aLast === bLast || an.endsWith(bLast) || bn.endsWith(aLast));
}

function feedKey(league: string, playerNormalized: string, market: string): string {
  return `${league}::${playerNormalized}::${market}`;
}

async function fetchFeed(): Promise<CachedFeed> {
  const t0 = Date.now();
  const resp = await fetch(FEED_URL, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; PuntersForecast/1.0)",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) throw new Error(`PrizePicks HTTP ${resp.status}`);
  const j: any = await resp.json();

  const includedById = new Map<string, any>(); // `${type}::${id}` → record
  for (const inc of j.included ?? []) {
    if (inc?.type && inc?.id != null) includedById.set(`${inc.type}::${inc.id}`, inc);
  }

  const byKey = new Map<string, FetchedPropLine>();
  const eventTimes = new Map<string, number>();
  const leaguesPresent = new Set<string>();

  for (const proj of j.data ?? []) {
    const attr = proj?.attributes;
    const rels = proj?.relationships;
    if (!attr || !rels) continue;

    const playerId = rels.new_player?.data?.id;
    const leagueId = rels.league?.data?.id;
    if (!playerId || !leagueId) continue;

    const playerRec = includedById.get(`new_player::${playerId}`);
    const leagueRec = includedById.get(`league::${leagueId}`);
    if (!playerRec || !leagueRec) continue;

    const ppLeagueName: string = leagueRec.attributes?.name ?? "";
    const internalLeague = ppLeagueToInternal(ppLeagueName);
    if (!internalLeague) continue;
    leaguesPresent.add(internalLeague);

    const statName: string = attr.stat_type ?? "";
    const market = ppStatToMarket(statName, internalLeague);
    if (!market) continue;

    const line = Number(attr.line_score);
    if (!Number.isFinite(line)) continue;

    const playerName: string = playerRec.attributes?.name ?? "";
    if (!playerName) continue;

    const normalized = normalizePlayerName(playerName);
    const key = feedKey(internalLeague, normalized, market);

    // Prefer the latest projection if duplicates exist
    const existing = byKey.get(key);
    if (existing) {
      // Last write wins; PP feed is roughly chronological by board_time
      byKey.set(key, { ...existing, line });
    } else {
      byKey.set(key, {
        playerNameDisplay: playerName,
        playerNameNormalized: normalized,
        market,
        line,
        overOdds: STANDARD_JUICE_AMERICAN,
        underOdds: STANDARD_JUICE_AMERICAN,
      });
    }

    // Capture rough event start times for diagnostics (not required for matching)
    const startTime = attr.start_time ? Date.parse(attr.start_time) : NaN;
    if (Number.isFinite(startTime)) {
      eventTimes.set(`${internalLeague}::${playerRec.attributes?.team ?? ""}`, startTime);
    }
  }

  console.log(
    `[PrizePicks] fetched ${(j.data ?? []).length} projections in ${Date.now() - t0}ms — ` +
    `${byKey.size} usable lines across leagues: ${Array.from(leaguesPresent).join(", ") || "none"}`,
  );

  return { fetchedAt: Date.now(), byKey, eventTimes, leaguesPresent };
}

// Circuit breaker — when PrizePicks is Cloudflare-blocking us (currently the
// case from Replit datacenter IPs), suppress retries for 1 hour so we don't
// burn time on every tip-generation pass.
const CIRCUIT_OPEN_MS = 60 * 60_000;
let circuitOpenUntil = 0;

async function getCachedFeed(): Promise<CachedFeed> {
  const fresh = cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS;
  if (fresh) return cache!;
  if (Date.now() < circuitOpenUntil) {
    throw new Error("circuit open (recent block)");
  }
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      cache = await fetchFeed();
      return cache;
    } catch (err: any) {
      // Open the circuit on auth/throttle errors so we stop hammering.
      const msg = String(err?.message ?? err);
      if (/HTTP (401|403|429|503)/.test(msg)) {
        circuitOpenUntil = Date.now() + CIRCUIT_OPEN_MS;
        console.log(`[PrizePicks] circuit opened for 1h after ${msg}`);
      }
      throw err;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export const prizePicksAdapter: SportsbookAdapter = {
  name: "PrizePicks",

  supportsLeague(league: string): boolean {
    return ["NBA", "NFL", "NHL", "MLB", "AFL", "NRL", "Soccer", "WNBA"].includes(league);
  },

  async fetchLinesForMatch(ctx: AdapterContext): Promise<FetchedPropLine[]> {
    let feed: CachedFeed;
    try {
      feed = await getCachedFeed();
    } catch (err: any) {
      console.log(`[PrizePicks] feed fetch failed: ${err?.message ?? err}`);
      return [];
    }

    if (!feed.leaguesPresent.has(ctx.league)) {
      // No coverage for this league at the moment (offseason / between games)
      return [];
    }

    // PP doesn't tell us which match a projection belongs to in the public feed.
    // We return every projection for the league; the orchestrator filters down
    // to the candidate (player, market) pairs the engine actually wants.
    const out: FetchedPropLine[] = [];
    feed.byKey.forEach((line, k) => {
      if (k.startsWith(`${ctx.league}::`)) out.push(line);
    });
    // We can't strictly tie a player to this specific match without rosters, so
    // we trust the orchestrator's candidate-key filtering (player names from
    // our engine ARE players in this match).
    void ctx;
    return out;
  },
};
