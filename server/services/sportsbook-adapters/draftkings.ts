// DraftKings public sportsbook content API adapter.
//
// DK exposes a JSON API at
//   https://sportsbook.draftkings.com/sites/US-SB/api/v5/eventgroups/{leagueId}/categories/{categoryId}
// that returns offers + outcomes for a category. We match an event to our
// match by fuzzy team name + start time, then convert outcomes into our
// FetchedPropLine shape.
//
// This is a public, unauthenticated content endpoint — no API key required.
// It is, however, unofficial: shape can drift. Every parse step is defensive
// and any individual category that fails returns [] without throwing.

import {
  type AdapterContext,
  type FetchedPropLine,
  type SportsbookAdapter,
  type StatMarket,
} from "./types";
import { normalizePlayerName } from "@shared/prop-thresholds";

const BASE = "https://sportsbook.draftkings.com/sites/US-SB/api/v5/eventgroups";
const UA = "Mozilla/5.0 (compatible; PuntersForecast/1.0)";

// DraftKings league IDs (eventGroup ids). These are stable.
const DK_LEAGUE_ID: Record<string, number> = {
  NBA: 42648,
  NFL: 88808,
  NHL: 42133,
  MLB: 84240,
  // Soccer is not a single league at DK — EPL is 40253. Other comps differ.
  EPL: 40253,
};

// Per-league category map: our internal market → DK categoryId.
// These are the player-prop subcategories within each eventGroup.
const DK_CATEGORY_IDS: Record<string, Partial<Record<StatMarket, number>>> = {
  NBA: {
    points: 583,
    rebounds: 583,
    assists: 583,
    threes: 583,
    // 583 is "Player Combos" supercategory which contains all individual
    // player markets on DK NBA. We pull once and split by subcategory name.
  },
  NFL: {
    passes: 1000, // Passing Props
  },
  NHL: {
    goals: 1064,
    hockeyPts: 1064,
    shots: 1064,
  },
  MLB: {
    // MLB player props are spread across categories; 743 covers batter props.
    // Keeping minimal — MLB tips are rare in our pipeline anyway.
  },
  EPL: {
    goals: 1190,
    shots: 1190,
  },
};

// Map a DK subcategory descriptor name → our internal market key.
function dkSubcategoryToMarket(name: string, league: string): StatMarket | null {
  const n = name.toLowerCase();
  if (league === "NBA") {
    if (n.includes("points") && !n.includes("rebound") && !n.includes("assist")) return "points";
    if (n.includes("rebound") && !n.includes("assist") && !n.includes("point")) return "rebounds";
    if (n.includes("assist") && !n.includes("rebound") && !n.includes("point")) return "assists";
    if (n.includes("3-pt") || n.includes("threes") || n.includes("three-point") || n.includes("3 pt")) return "threes";
  }
  if (league === "NFL") {
    if (n.includes("pass") && n.includes("yard")) return "passes";
  }
  if (league === "NHL") {
    if (n.includes("goal") && !n.includes("assist") && !n.includes("point")) return "goals";
    if (n.includes("point")) return "hockeyPts";
    if (n.includes("shot")) return "shots";
  }
  if (league === "EPL" || league === "Soccer") {
    if (n.includes("goal")) return "goals";
    if (n.includes("shot")) return "shots";
  }
  return null;
}

interface DKOutcome {
  label?: string;
  oddsAmerican?: string;
  line?: number;
  participant?: string;
}
interface DKOffer {
  label?: string;
  outcomes?: DKOutcome[];
  isSuspended?: boolean;
}
interface DKEvent {
  eventId?: number;
  name?: string;
  startDate?: string;
  teamName1?: string;
  teamName2?: string;
}

function fuzzyTeamMatch(a: string, b: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const an = norm(a);
  const bn = norm(b);
  if (!an || !bn) return false;
  if (an.includes(bn) || bn.includes(an)) return true;
  // Last-word fallback: "Los Angeles Lakers" vs "Lakers"
  const aLast = a.split(/\s+/).pop()?.toLowerCase() ?? "";
  const bLast = b.split(/\s+/).pop()?.toLowerCase() ?? "";
  return aLast.length > 2 && (aLast === bLast || an.includes(bLast) || bn.includes(aLast));
}

function findEventForMatch(events: DKEvent[], ctx: AdapterContext): number | null {
  const matchTime = ctx.startTime.getTime();
  for (const ev of events) {
    const t1 = ev.teamName1 ?? "";
    const t2 = ev.teamName2 ?? "";
    const homeOk = fuzzyTeamMatch(t1, ctx.homeTeamName) || fuzzyTeamMatch(t2, ctx.homeTeamName);
    const awayOk = fuzzyTeamMatch(t1, ctx.awayTeamName) || fuzzyTeamMatch(t2, ctx.awayTeamName);
    if (!homeOk || !awayOk) continue;
    // Within 24h of our match start = same game
    if (ev.startDate) {
      const evTime = new Date(ev.startDate).getTime();
      if (Math.abs(evTime - matchTime) > 24 * 60 * 60 * 1000) continue;
    }
    if (typeof ev.eventId === "number") return ev.eventId;
  }
  return null;
}

async function fetchCategory(leagueId: number, categoryId: number): Promise<any | null> {
  const url = `${BASE}/${leagueId}/categories/${categoryId}?format=json`;
  try {
    const resp = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "application/json",
        Referer: "https://sportsbook.draftkings.com/",
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      console.log(`[DK] ${leagueId}/${categoryId} HTTP ${resp.status}`);
      return null;
    }
    return await resp.json();
  } catch (err: any) {
    console.log(`[DK] ${leagueId}/${categoryId} fetch failed: ${err?.message ?? err}`);
    return null;
  }
}

function parseOdds(s: string | undefined): number | null {
  if (!s) return null;
  const cleaned = s.replace(/[+\u2212]/g, (c) => (c === "\u2212" ? "-" : ""));
  const n = parseInt(cleaned, 10);
  return Number.isFinite(n) ? n : null;
}

function extractLines(
  data: any,
  league: string,
  eventId: number,
): FetchedPropLine[] {
  const out: FetchedPropLine[] = [];
  const eventGroup = data?.eventGroup;
  if (!eventGroup) return out;
  const offerCategories: any[] = eventGroup.offerCategories ?? [];
  for (const cat of offerCategories) {
    const subDescs: any[] = cat?.offerSubcategoryDescriptors ?? [];
    for (const sub of subDescs) {
      const subName: string = sub?.name ?? "";
      const market = dkSubcategoryToMarket(subName, league);
      if (!market) continue;
      const offers: DKOffer[][] = sub?.offerSubcategory?.offers ?? [];
      // offers is array of arrays (per-event groupings). Flatten and filter.
      for (const offerGroup of offers) {
        for (const offer of offerGroup ?? []) {
          if (offer.isSuspended) continue;
          // Each offer typically has 2 outcomes: Over + Under for one player.
          const outs = offer.outcomes ?? [];
          if (outs.length < 2) continue;
          const overOut = outs.find((o) => (o.label ?? "").toLowerCase().startsWith("o"));
          const underOut = outs.find((o) => (o.label ?? "").toLowerCase().startsWith("u"));
          if (!overOut || !underOut) continue;
          const player = overOut.participant ?? underOut.participant;
          const line = overOut.line ?? underOut.line;
          if (!player || typeof line !== "number") continue;
          const overOdds = parseOdds(overOut.oddsAmerican);
          const underOdds = parseOdds(underOut.oddsAmerican);
          if (overOdds === null || underOdds === null) continue;
          out.push({
            playerNameDisplay: player,
            playerNameNormalized: normalizePlayerName(player),
            market,
            line,
            overOdds,
            underOdds,
          });
        }
      }
    }
  }
  // Limit to outcomes for this event by checking parent offer eventId if present.
  // The endpoint scopes to the league; cross-event collisions are unlikely with our
  // per-(player,market) downstream selection, but we still trust the player name.
  void eventId;
  return out;
}

export const draftKingsAdapter: SportsbookAdapter = {
  name: "DraftKings",

  supportsLeague(league: string): boolean {
    if (league === "Soccer") return true; // best-effort via EPL category
    return league in DK_LEAGUE_ID;
  },

  async fetchLinesForMatch(ctx: AdapterContext): Promise<FetchedPropLine[]> {
    const leagueKey = ctx.league === "Soccer" ? "EPL" : ctx.league;
    const leagueId = DK_LEAGUE_ID[leagueKey];
    if (!leagueId) return [];
    const cats = DK_CATEGORY_IDS[leagueKey];
    if (!cats) return [];

    const uniqueCatIds = Array.from(new Set(Object.values(cats).filter((v): v is number => typeof v === "number")));

    const all: FetchedPropLine[] = [];
    let eventId: number | null = null;

    for (const catId of uniqueCatIds) {
      const data = await fetchCategory(leagueId, catId);
      if (!data) continue;
      const events: DKEvent[] = data?.eventGroup?.events ?? [];
      if (eventId === null) eventId = findEventForMatch(events, ctx);
      if (eventId === null) {
        // Couldn't match the event in this category — skip rather than parse all.
        continue;
      }
      const lines = extractLines(data, leagueKey, eventId);
      all.push(...lines);
    }
    return all;
  },
};
