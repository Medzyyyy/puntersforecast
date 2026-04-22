// Bovada adapter — primary US sportsbook source. Real player names + real
// two-sided American odds for NBA/NFL/NHL/MLB/Soccer player props.
// Public endpoint, no auth required, no Cloudflare gate (so far).
//
// Two-step flow:
//   1. List endpoint per sport → array of events with `link` paths
//      e.g. https://www.bovada.lv/services/sports/event/coupon/events/A/description/basketball/nba
//   2. Per-event endpoint → full markets including player prop displayGroups
//      e.g. https://www.bovada.lv/services/sports/event/coupon/events/A/description{event.link}
//
// We cache the league list for 5 min and per-event markets for 5 min so a
// single tip-generation pass triggers ~1 list call + 1 call per match.

import { normalizePlayerName } from "@shared/prop-thresholds";
import {
  type AdapterContext,
  type FetchedPropLine,
  type SportsbookAdapter,
  type StatMarket,
} from "./types";

const BASE = "https://www.bovada.lv/services/sports/event/coupon/events/A/description";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const CACHE_TTL_MS = 5 * 60_000;

interface BovadaEvent {
  id: string;
  description: string;
  link: string;
  startTime: number;
  competitors?: Array<{ name: string; home: boolean }>;
  displayGroups?: Array<{
    description: string;
    markets: Array<{
      description: string;
      descriptionKey?: string;
      period?: { description?: string; main?: boolean };
      outcomes: Array<{
        description: string;
        type?: string; // "O" / "U" / "H" / "A"
        price?: { handicap?: string; american?: string };
      }>;
    }>;
  }>;
}

const LEAGUE_PATHS: Record<string, string> = {
  NBA: "/basketball/nba",
  NFL: "/football/nfl",
  NHL: "/hockey/nhl",
  MLB: "/baseball/mlb",
  // Soccer is a meta-league in our DB; Bovada has many leagues under /soccer.
  // We'll fetch the umbrella endpoint, which returns events across leagues.
  Soccer: "/soccer",
};

interface ListCacheEntry {
  fetchedAt: number;
  events: Array<{ id: string; description: string; link: string; startTime: number; competitors?: Array<{ name: string; home: boolean }> }>;
}
interface EventCacheEntry {
  fetchedAt: number;
  event: BovadaEvent | null;
}

const listCache = new Map<string, ListCacheEntry>();
const eventCache = new Map<string, EventCacheEntry>();

async function bovadaFetch(path: string): Promise<any | null> {
  try {
    const resp = await fetch(`${BASE}${path}`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) {
      if (resp.status !== 404) {
        console.log(`[Bovada] HTTP ${resp.status} for ${path}`);
      }
      return null;
    }
    return await resp.json();
  } catch (err: any) {
    console.log(`[Bovada] fetch failed for ${path}: ${err?.message ?? err}`);
    return null;
  }
}

async function getLeagueList(league: string): Promise<ListCacheEntry["events"]> {
  const path = LEAGUE_PATHS[league];
  if (!path) return [];

  const cached = listCache.get(league);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.events;

  const j = await bovadaFetch(path);
  const events: ListCacheEntry["events"] = [];
  if (Array.isArray(j)) {
    for (const block of j) {
      for (const e of block?.events ?? []) {
        if (e?.id && e?.link && e?.startTime) {
          events.push({
            id: e.id,
            description: e.description ?? "",
            link: e.link,
            startTime: e.startTime,
            competitors: e.competitors,
          });
        }
      }
    }
  }
  listCache.set(league, { fetchedAt: Date.now(), events });
  return events;
}

async function getEventMarkets(eventLink: string): Promise<BovadaEvent | null> {
  const cached = eventCache.get(eventLink);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.event;

  const j = await bovadaFetch(eventLink);
  let event: BovadaEvent | null = null;
  if (Array.isArray(j) && j[0]?.events?.[0]) {
    event = j[0].events[0];
  }
  eventCache.set(eventLink, { fetchedAt: Date.now(), event });
  return event;
}

// Normalize team name for fuzzy matching against Bovada's competitor names.
function teamNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(fc|sc|cf|afc|nfc|sa|inc|the)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function eventMatchesTeams(
  ev: { description: string; competitors?: Array<{ name: string; home: boolean }> },
  home: string,
  away: string,
): boolean {
  const homeKey = teamNameKey(home);
  const awayKey = teamNameKey(away);
  if (ev.competitors && ev.competitors.length >= 2) {
    const evNames = ev.competitors.map((c) => teamNameKey(c.name));
    return evNames.some((n) => n.includes(homeKey) || homeKey.includes(n))
        && evNames.some((n) => n.includes(awayKey) || awayKey.includes(n));
  }
  const desc = teamNameKey(ev.description);
  return desc.includes(homeKey) && desc.includes(awayKey);
}

// Bovada market description → our internal market.
// Returns null if we don't track this market type.
function bovadaMarketToInternal(
  description: string,
  league: string,
): { market: StatMarket; player: string } | null {
  // Player prop markets follow the pattern:
  //   "Total Points - Alperen Sengun (HOU)"
  //   "Total Rebounds - Amen Thompson (HOU)"
  //   "Total Assists - Cade Cunningham (DET)"
  //   "Total 3-Point Field Goals Made - Stephen Curry (GSW)"
  //   "Total Passing Yards - Patrick Mahomes (KC)"
  //   "Total Shots on Goal - Auston Matthews (TOR)"
  //   "Total Goals - Erling Haaland (MCI)"
  const m = description.match(/^(.+?)\s+-\s+(.+?)\s*\([A-Z]{2,4}\)\s*$/);
  if (!m) return null;
  const statPart = m[1].trim();
  const player = m[2].trim();

  // Strip "Total " prefix
  const stat = statPart.replace(/^Total\s+/i, "").toLowerCase();

  let market: StatMarket | null = null;
  if (league === "NBA" || league === "WNBA") {
    if (stat === "points") market = "points";
    else if (stat === "rebounds") market = "rebounds";
    else if (stat === "assists") market = "assists";
    else if (/3-?point|three-?point|threes/.test(stat)) market = "threes";
  } else if (league === "NFL") {
    if (/passing yards/.test(stat)) market = "passes";
  } else if (league === "NHL") {
    if (/shots on goal|shots/.test(stat)) market = "shots";
    else if (stat === "goals") market = "goals";
    else if (/points \(g\+a\)|points/.test(stat)) market = "hockeyPts";
  } else if (league === "Soccer") {
    if (stat === "goals") market = "goals";
    else if (/shots on (target|goal)|shots/.test(stat)) market = "shots";
  } else if (league === "MLB") {
    // StatType comments map MLB runs → 'goals' and contact stats → 'shots'.
    // Bovada lists MLB markets like:
    //   "Total Bases - Aaron Judge (NYY)"
    //   "Total Hits - Mookie Betts (LAD)"
    //   "Total Runs Scored - Juan Soto (NYY)"
    //   "Total Strikeouts - Gerrit Cole (NYY)"  (pitcher; we treat as 'tackles' = defensive proxy)
    // Note: "Total " prefix is already stripped above, so match the bare stat names.
    if (/^runs scored|runs batted in|^rbi/i.test(stat)) market = "goals";
    else if (/^bases$|^hits$|^total bases/i.test(stat)) market = "shots";
    else if (/^strikeouts|^pitching outs/i.test(stat)) market = "tackles";
  }

  if (!market) return null;
  return { market, player };
}

function parseAmerican(s: string | undefined): number | null {
  if (!s) return null;
  // Bovada returns "+145", "-110", or "EVEN"
  if (s === "EVEN") return 100;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export const bovadaAdapter: SportsbookAdapter = {
  name: "Bovada",
  supportsLeague(league: string): boolean {
    return league in LEAGUE_PATHS;
  },
  async fetchLinesForMatch(ctx: AdapterContext): Promise<FetchedPropLine[]> {
    const events = await getLeagueList(ctx.league);
    if (events.length === 0) return [];

    const match = events.find((e) => eventMatchesTeams(e, ctx.homeTeamName, ctx.awayTeamName));
    if (!match) {
      console.log(
        `[Bovada] no event matched ${ctx.homeTeamName} vs ${ctx.awayTeamName} (${ctx.league}) ` +
        `among ${events.length} listed events`,
      );
      return [];
    }

    const event = await getEventMarkets(match.link);
    if (!event) return [];

    const out: FetchedPropLine[] = [];
    // Bucket per (player, market) — there can be alt lines; we keep the one
    // closest to American odds of -110 (the "main" line).
    const bestByKey = new Map<string, { line: FetchedPropLine; juiceDist: number }>();

    for (const group of event.displayGroups ?? []) {
      for (const mkt of group.markets ?? []) {
        // Skip 1H/Q1/etc. — only main game line
        if (mkt.period && mkt.period.main === false) continue;

        const parsed = bovadaMarketToInternal(mkt.description, ctx.league);
        if (!parsed) continue;

        const overOutcome = mkt.outcomes.find((o) => o.type === "O" || /^over$/i.test(o.description));
        const underOutcome = mkt.outcomes.find((o) => o.type === "U" || /^under$/i.test(o.description));
        if (!overOutcome || !underOutcome) continue;

        const lineStr = overOutcome.price?.handicap ?? underOutcome.price?.handicap;
        const line = lineStr ? Number(lineStr) : NaN;
        const overOdds = parseAmerican(overOutcome.price?.american);
        const underOdds = parseAmerican(underOutcome.price?.american);
        if (!Number.isFinite(line) || overOdds == null || underOdds == null) continue;

        const fetched: FetchedPropLine = {
          playerNameDisplay: parsed.player,
          playerNameNormalized: normalizePlayerName(parsed.player),
          market: parsed.market,
          line,
          overOdds,
          underOdds,
        };
        // Pick the line whose juice is closest to balanced (main line).
        const juiceDist = Math.abs(overOdds + underOdds);
        const key = `${fetched.playerNameNormalized}::${fetched.market}`;
        const existing = bestByKey.get(key);
        if (!existing || juiceDist < existing.juiceDist) {
          bestByKey.set(key, { line: fetched, juiceDist });
        }
      }
    }

    bestByKey.forEach((v) => out.push(v.line));
    if (out.length > 0) {
      console.log(`[Bovada] returned ${out.length} prop lines for ${ctx.homeTeamName} vs ${ctx.awayTeamName}`);
    }
    return out;
  },
};
