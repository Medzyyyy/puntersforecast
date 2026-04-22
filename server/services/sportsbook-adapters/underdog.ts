// Underdog Fantasy adapter — fixed-line over/under product (same shape as
// PrizePicks). Single global feed across all sports, no auth required.
// Used as our cross-sport fallback (covers AFL, NRL when in-season, etc.)
// and as a sanity check against Bovada lines for US sports.
//
// Underdog's product is fixed-line: both sides are typically priced near -110
// (sometimes -114/-108 etc.) so we record the actual American prices when
// present.

import { normalizePlayerName } from "@shared/prop-thresholds";
import {
  type AdapterContext,
  type FetchedPropLine,
  type SportsbookAdapter,
  type StatMarket,
} from "./types";

const FEED_URL = "https://api.underdogfantasy.com/beta/v3/over_under_lines";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const CACHE_TTL_MS = 10 * 60_000;

interface UnderdogLine extends FetchedPropLine {
  // Lowercased team identifiers (name + abbreviation) so the orchestrator
  // can confirm this player actually belongs to one of the two teams in
  // the match before consuming the line. Empty array = unknown team →
  // we skip rather than risk mis-attributing a duplicate-name player.
  teamTokens: string[];
}

interface CachedFeed {
  fetchedAt: number;
  // `${league}::${normalizedPlayer}::${market}` → array of lines (multiple
  // entries possible when two leagues share a player name; team-token
  // matching downstream disambiguates).
  byKey: Map<string, UnderdogLine[]>;
}

let cache: CachedFeed | null = null;
let inflight: Promise<CachedFeed> | null = null;

// Underdog sport_id → our internal league name
function mapSport(sportId: string): string | null {
  switch (sportId) {
    case "NBA": return "NBA";
    case "WNBA": return "WNBA";
    case "NFL": return "NFL";
    case "NHL": return "NHL";
    case "MLB": return "MLB";
    case "AFL": return "AFL";
    case "NRL": return "NRL";
    case "FIFA":        // Underdog labels every soccer league as FIFA
    case "SOCCER":
    case "EPL":
    case "UEFA":
      return "Soccer";
    default: return null;
  }
}

// Underdog `appearance_stat.stat` → our internal market.
function udStatToMarket(stat: string, league: string): StatMarket | null {
  const s = (stat || "").toLowerCase();
  if (s === "points" && (league === "NBA" || league === "WNBA")) return "points";
  if (s === "rebounds") return "rebounds";
  if (s === "assists" && (league === "NBA" || league === "WNBA")) return "assists";
  if (/three[_ ]?point|threes|3pt|3_point/.test(s)) return "threes";
  if (s === "passing_yards" || s === "passing_yds") return "passes";
  if (league === "NHL") {
    if (/shots_on_goal|shots/.test(s)) return "shots";
    if (s === "goals") return "goals";
    if (s === "points") return "hockeyPts";
  }
  if (league === "Soccer") {
    if (s === "goals") return "goals";
    if (/shots_on_target|shots/.test(s)) return "shots";
  }
  if (league === "AFL") {
    if (s === "disposals") return "disposals";
    if (s === "tackles") return "tackles";
    if (s === "goals") return "goals";
  }
  if (league === "NRL") {
    if (s === "tackles") return "tackles";
    if (s === "passes") return "passes";
  }
  return null;
}

function feedKey(league: string, playerNormalized: string, market: string): string {
  return `${league}::${playerNormalized}::${market}`;
}

async function fetchFeed(): Promise<CachedFeed> {
  const t0 = Date.now();
  const resp = await fetch(FEED_URL, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!resp.ok) throw new Error(`Underdog HTTP ${resp.status}`);
  const j: any = await resp.json();

  const playersById = new Map<string, any>();
  for (const p of j.players ?? []) playersById.set(p.id, p);

  const appearancesById = new Map<string, any>();
  for (const a of j.appearances ?? []) appearancesById.set(a.id, a);

  // Build a team lookup so we can stamp every line with the player's team
  // tokens. The orchestrator uses these to confirm the player actually
  // belongs to one of the two teams in the match before consuming the line.
  const teamsById = new Map<string, { name: string; abbr: string }>();
  for (const t of j.teams ?? []) {
    teamsById.set(t.id, {
      name: String(t.name ?? "").toLowerCase(),
      abbr: String(t.abbr ?? t.abbreviation ?? "").toLowerCase(),
    });
  }

  const byKey = new Map<string, UnderdogLine[]>();
  const leagues = new Set<string>();

  for (const ouLine of j.over_under_lines ?? []) {
    const ou = ouLine?.over_under;
    const apId = ou?.appearance_stat?.appearance_id;
    const stat = ou?.appearance_stat?.stat;
    const lineVal = Number(ouLine?.stat_value);
    if (!apId || !stat || !Number.isFinite(lineVal)) continue;

    const ap = appearancesById.get(apId);
    if (!ap || ap.type !== "Player" || !ap.player_id) continue;

    const pl = playersById.get(ap.player_id);
    if (!pl) continue;

    const league = mapSport(pl.sport_id);
    if (!league) continue;
    leagues.add(league);

    const market = udStatToMarket(stat, league);
    if (!market) continue;

    const fullName = `${pl.first_name ?? ""} ${pl.last_name ?? ""}`.trim();
    if (!fullName) continue;
    const normalized = normalizePlayerName(fullName);

    // Pull both-sides odds. Underdog options have `american_price` on some
    // surfaces; the v3 endpoint exposes them as decimal_price strings.
    let overOdds: number | null = null;
    let underOdds: number | null = null;
    for (const opt of ouLine.options ?? []) {
      const choice = String(opt.choice_display_name_shorter ?? opt.choice ?? "").toLowerCase();
      const americanRaw = opt.american_price ?? opt.american ?? null;
      const decimalRaw = opt.decimal_price ? Number(opt.decimal_price) : null;
      let american: number | null = null;
      if (americanRaw != null && Number.isFinite(Number(americanRaw))) {
        american = Number(americanRaw);
      } else if (decimalRaw && decimalRaw > 1) {
        american = decimalRaw >= 2
          ? Math.round((decimalRaw - 1) * 100)
          : Math.round(-100 / (decimalRaw - 1));
      }
      if (american == null) continue;
      // "+" suffix → over; "-" suffix → under
      if (choice.endsWith("+") || choice.startsWith("over") || choice.startsWith("more")) {
        overOdds = american;
      } else if (choice.endsWith("-") || choice.startsWith("under") || choice.startsWith("less")) {
        underOdds = american;
      }
    }
    // No fabricated fallback. If we don't have real two-sided American
    // prices, drop the line — abstaining is preferable to inventing odds.
    if (overOdds == null || underOdds == null) continue;

    const teamTokens: string[] = [];
    const team = pl.team_id ? teamsById.get(pl.team_id) : null;
    if (team) {
      if (team.name) teamTokens.push(team.name);
      if (team.abbr) teamTokens.push(team.abbr);
    }
    // No team binding available → skip rather than risk mis-attributing
    // a duplicate-name player to the wrong match.
    if (teamTokens.length === 0) continue;

    const fetched: UnderdogLine = {
      playerNameDisplay: fullName,
      playerNameNormalized: normalized,
      market,
      line: lineVal,
      overOdds,
      underOdds,
      teamTokens,
    };
    const k = feedKey(league, normalized, market);
    const existing = byKey.get(k);
    if (existing) existing.push(fetched);
    else byKey.set(k, [fetched]);
  }

  console.log(
    `[Underdog] fetched ${(j.over_under_lines ?? []).length} OU lines in ${Date.now() - t0}ms — ` +
    `${byKey.size} usable across leagues: ${Array.from(leagues).join(", ") || "none"}`,
  );
  return { fetchedAt: Date.now(), byKey };
}

async function getFeed(): Promise<CachedFeed> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      cache = await fetchFeed();
      return cache;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export const underdogAdapter: SportsbookAdapter = {
  name: "Underdog",
  supportsLeague(_league: string): boolean {
    // We let the per-line league filter inside fetchFeed do the gating.
    return true;
  },
  async fetchLinesForMatch(ctx: AdapterContext): Promise<FetchedPropLine[]> {
    let feed: CachedFeed;
    try {
      feed = await getFeed();
    } catch (err: any) {
      console.log(`[Underdog] feed fetch failed: ${err?.message ?? err}`);
      return [];
    }
    // Build the lowercased token set for this match's two teams. We accept
    // a line only if its player's team tokens overlap with one of these.
    const matchTeamTokens = new Set<string>();
    for (const name of [ctx.homeTeamName, ctx.awayTeamName]) {
      if (!name) continue;
      const lower = name.toLowerCase();
      matchTeamTokens.add(lower);
      // Also index the last word (e.g., "Lakers" out of "Los Angeles Lakers")
      // so we tolerate Underdog's `name` field being just the mascot.
      const parts = lower.split(/\s+/);
      if (parts.length > 1) matchTeamTokens.add(parts[parts.length - 1]);
    }
    const out: FetchedPropLine[] = [];
    feed.byKey.forEach((lines, k) => {
      if (!k.startsWith(`${ctx.league}::`)) return;
      for (const line of lines) {
        const matches = line.teamTokens.some((tok) => matchTeamTokens.has(tok));
        if (matches) out.push(line);
      }
    });
    return out;
  },
};
