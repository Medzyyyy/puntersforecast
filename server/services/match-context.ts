/**
 * Match-context detection — every non-season-stage signal that should change
 * how the engine prices a game.
 *
 * This complements server/services/season-context.ts (which only knows
 * playoff-vs-regular-vs-preseason). Where season-context answers "WHAT KIND
 * of game is this", match-context answers "WHAT'S DIFFERENT about THIS
 * SPECIFIC instance":
 *
 *   - Rest / back-to-back / fixture congestion
 *   - Travel distance for the away team
 *   - Weather (cold, wind, precipitation) for outdoor sports
 *   - MLB starting-pitcher days rest
 *   - NBA Play-In Tournament (mid-April)
 *   - NBA Cup / In-Season Tournament (Nov-Dec)
 *   - All-Star break return (first 1-2 games back)
 *   - Soccer international break return
 *   - Trade-deadline disruption window
 *
 * Output: a MatchContext with composed multipliers (multiplicative with
 * SeasonContext) and a single LLM-ready text block listing the relevant
 * signals so the verdict can reference them.
 */

import { db } from "../db";
import { matches, venueLocations, type Match } from "@shared/schema";
import { and, desc, eq, lt, or } from "drizzle-orm";

export interface MatchContextSignal {
  kind:
    | "rest"
    | "travel"
    | "weather"
    | "mlb_pitcher"
    | "nba_play_in"
    | "nba_cup"
    | "all_star_return"
    | "international_break"
    | "trade_deadline";
  severity: "low" | "medium" | "high";
  team?: "home" | "away" | "both";
  description: string;       // human-readable, goes into LLM block
}

export interface MatchContext {
  signals: MatchContextSignal[];
  /** Multiplier on margin sigma. >1 widens, <1 tightens. */
  sigmaMultiplier: number;
  /** Multiplier on projected total points. */
  paceMultiplier: number;
  /** Additive home-team-favoring point shift (negative favors away). */
  homeAdvBonus: number;
  /** LLM-prompt block listing all detected signals; "" if none. */
  llmContext: string;
  /** Detection notes for log lines. */
  detectionNote: string;
}

const NEUTRAL_MATCH_CONTEXT: MatchContext = {
  signals: [],
  sigmaMultiplier: 1.0,
  paceMultiplier: 1.0,
  homeAdvBonus: 0,
  llmContext: "",
  detectionNote: "no signals detected",
};

// ---------------------------------------------------------------------------
// 1) REST / BACK-TO-BACK detection from prior matches in our DB
// ---------------------------------------------------------------------------

interface RestInfo {
  daysSinceLastGame: number | null;
  isB2B: boolean;
  gamesInLast7Days: number;
}

async function getRestInfo(teamId: string, matchStart: Date): Promise<RestInfo> {
  const sevenDaysBefore = new Date(matchStart.getTime() - 7 * 24 * 60 * 60 * 1000);
  const priorGames = await db
    .select({ startTime: matches.startTime })
    .from(matches)
    .where(
      and(
        or(eq(matches.homeTeamId, teamId), eq(matches.awayTeamId, teamId)),
        lt(matches.startTime, matchStart),
      ),
    )
    .orderBy(desc(matches.startTime))
    .limit(8);

  if (priorGames.length === 0) {
    return { daysSinceLastGame: null, isB2B: false, gamesInLast7Days: 0 };
  }

  const lastGame = priorGames[0].startTime;
  const days = Math.floor((matchStart.getTime() - lastGame.getTime()) / (1000 * 60 * 60 * 24));
  const isB2B = days <= 1;
  const gamesInLast7Days = priorGames.filter(g => g.startTime >= sevenDaysBefore).length;
  return { daysSinceLastGame: days, isB2B, gamesInLast7Days };
}

function buildRestSignals(
  league: string,
  homeRest: RestInfo,
  awayRest: RestInfo,
  homeName: string,
  awayName: string,
): MatchContextSignal[] {
  const signals: MatchContextSignal[] = [];

  // Sport-aware "normal" rest by league (median rest in regular schedule).
  const NORMAL_REST: Record<string, number> = {
    NBA: 2, NHL: 2, MLB: 1, NFL: 7,
    EPL: 4, LA_LIGA: 4, BUNDESLIGA: 4, SERIE_A: 4, LIGUE_1: 4, MLS: 4, UCL: 4,
    AFL: 7, NRL: 6,
  };
  const normal = NORMAL_REST[league] ?? 3;

  for (const [team, rest, name] of [
    ["home", homeRest, homeName] as const,
    ["away", awayRest, awayName] as const,
  ]) {
    if (rest.daysSinceLastGame === null) continue;
    const d = rest.daysSinceLastGame;

    if (rest.isB2B && (league === "NBA" || league === "NHL")) {
      signals.push({
        kind: "rest",
        severity: "high",
        team,
        description: `${name} playing on the second night of a back-to-back (played ${d === 0 ? "earlier today" : "yesterday"}). ${league} teams on B2B historically drop 3-4% in win rate and play notably slower.`,
      });
    } else if (d === 2 && league === "NBA") {
      signals.push({
        kind: "rest",
        severity: "low",
        team,
        description: `${name} on 1 day off between games (2 days since last game) — neutral-to-slight fatigue.`,
      });
    } else if (league === "NFL" && d <= 4) {
      signals.push({
        kind: "rest",
        severity: d === 3 ? "high" : "medium",
        team,
        description: `${name} on ${d} days rest (Thursday/short-week game). Historical short-week teams underperform vs rested opponents by ~1.5 pts.`,
      });
    } else if (["EPL", "LA_LIGA", "BUNDESLIGA", "SERIE_A", "LIGUE_1", "MLS", "UCL"].includes(league) && d <= 2) {
      signals.push({
        kind: "rest",
        severity: d <= 1 ? "high" : "medium",
        team,
        description: `${name} on ${d} day${d === 1 ? "" : "s"} rest (fixture congestion — likely UCL midweek or cup-tie turnaround). Expect rotation; starters may be rested.`,
      });
    } else if (d >= normal + 4 && league !== "NFL") {
      signals.push({
        kind: "rest",
        severity: "low",
        team,
        description: `${name} on ${d} days rest (unusually long layoff for ${league}). Watch for early-game rust; small chance of timing issues.`,
      });
    }

    // Schedule density: too many games packed in
    if (rest.gamesInLast7Days >= 4 && (league === "NBA" || league === "NHL")) {
      signals.push({
        kind: "rest",
        severity: "medium",
        team,
        description: `${name} has played ${rest.gamesInLast7Days} games in the last 7 days (heavy schedule density).`,
      });
    }
  }

  return signals;
}

// ---------------------------------------------------------------------------
// 2) TRAVEL distance for the away team (haversine)
// ---------------------------------------------------------------------------

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

async function buildTravelSignal(
  match: Match,
  awayTeamId: string,
  awayName: string,
): Promise<MatchContextSignal | null> {
  if (!match.venue) return null;

  // Find the away team's prior game venue
  const priorGame = await db
    .select({ venue: matches.venue, startTime: matches.startTime })
    .from(matches)
    .where(
      and(
        or(eq(matches.homeTeamId, awayTeamId), eq(matches.awayTeamId, awayTeamId)),
        lt(matches.startTime, match.startTime),
      ),
    )
    .orderBy(desc(matches.startTime))
    .limit(1);

  if (priorGame.length === 0 || !priorGame[0].venue) return null;
  if (priorGame[0].venue === match.venue) return null;

  const [thisVenue] = await db
    .select()
    .from(venueLocations)
    .where(and(eq(venueLocations.venueName, match.venue), eq(venueLocations.league, match.league)))
    .limit(1);
  const [priorVenue] = await db
    .select()
    .from(venueLocations)
    .where(and(eq(venueLocations.venueName, priorGame[0].venue), eq(venueLocations.league, match.league)))
    .limit(1);

  if (!thisVenue || !priorVenue) return null;

  const km = haversineKm(thisVenue.latitude, thisVenue.longitude, priorVenue.latitude, priorVenue.longitude);

  if (km < 800) return null; // within ~500 miles, ignore

  const severity: "low" | "medium" | "high" = km > 3500 ? "high" : km > 2000 ? "medium" : "low";
  const note = km > 3500
    ? "cross-country or international flight + likely time-zone change."
    : km > 2000
      ? "significant cross-region travel."
      : "moderate road-trip travel.";

  return {
    kind: "travel",
    severity,
    team: "away",
    description: `${awayName} traveled ~${Math.round(km)} km from their last venue (${priorVenue.venueName}) to this game (${thisVenue.venueName}) — ${note}`,
  };
}

// ---------------------------------------------------------------------------
// 3) WEATHER — surface what's already on the match record
// ---------------------------------------------------------------------------

function buildWeatherSignal(match: Match): MatchContextSignal | null {
  // Only outdoor sports care about weather; dome games are weather-neutral.
  const outdoor = ["NFL", "MLB", "EPL", "LA_LIGA", "BUNDESLIGA", "SERIE_A", "LIGUE_1", "MLS", "AFL", "NRL", "UCL"];
  if (!outdoor.includes(match.league)) return null;
  if (match.isDomeGame === true) return null;

  const parts: string[] = [];
  let severity: "low" | "medium" | "high" = "low";

  if (match.weatherTempC != null) {
    if (match.weatherTempC <= 0) {
      parts.push(`freezing (${match.weatherTempC.toFixed(0)}°C)`);
      severity = "high";
    } else if (match.weatherTempC <= 5) {
      parts.push(`cold (${match.weatherTempC.toFixed(0)}°C)`);
      severity = severity === "low" ? "medium" : severity;
    } else if (match.weatherTempC >= 32) {
      parts.push(`hot (${match.weatherTempC.toFixed(0)}°C)`);
      severity = severity === "low" ? "medium" : severity;
    }
  }
  if (match.weatherWindKph != null && match.weatherWindKph >= 25) {
    parts.push(`windy (${match.weatherWindKph.toFixed(0)} km/h)`);
    severity = "high";
  }
  if (match.weatherPrecipMm != null && match.weatherPrecipMm >= 2) {
    parts.push(`wet (${match.weatherPrecipMm.toFixed(1)} mm precipitation)`);
    severity = severity === "low" ? "medium" : severity;
  }
  if (match.weatherConditions === "snow") {
    parts.push("snow");
    severity = "high";
  }

  if (parts.length === 0) return null;

  const sportNote =
    match.league === "NFL" ? "Cold/wind suppresses passing efficiency and field-goal accuracy; favors run-heavy game scripts and lower totals."
    : match.league === "MLB" ? "Cold air carries the ball less; wind direction (in/out) swings home-run rates significantly."
    : ["AFL", "NRL"].includes(match.league) ? "Wet weather slows ball movement and reduces scoring."
    : "Wet/windy soccer favors physical, low-scoring matches and underdogs who park the bus.";

  return {
    kind: "weather",
    severity,
    team: "both",
    description: `Weather: ${parts.join(", ")}. ${sportNote}`,
  };
}

// ---------------------------------------------------------------------------
// 4) MLB STARTING PITCHER days rest from ESPN summary
// ---------------------------------------------------------------------------

async function buildMlbPitcherSignals(match: Match): Promise<MatchContextSignal[]> {
  if (match.league !== "MLB" || !match.externalId) return [];

  try {
    const res = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/summary?event=${match.externalId}`,
      { headers: { "User-Agent": "Mozilla/5.0" } },
    );
    if (!res.ok) return [];
    const json: any = await res.json();

    // ESPN MLB structure: header.competitions[0].competitors[].probables[]
    // Each probable has playerId, displayName === "probableStartingPitcher"
    type Probable = {
      playerId: number;
      pitcherName: string;
      teamSide: "home" | "away";
    };
    const probables: Probable[] = [];
    const competitors: any[] = json?.header?.competitions?.[0]?.competitors ?? [];
    for (const comp of competitors) {
      const teamSide: "home" | "away" = comp?.homeAway === "home" ? "home" : "away";
      for (const p of comp?.probables ?? []) {
        const isStarter =
          p?.name === "probableStartingPitcher" ||
          /starting pitcher/i.test(p?.displayName ?? "") ||
          p?.abbreviation === "SP";
        if (!isStarter) continue;
        const playerId = p?.playerId ?? p?.athlete?.id;
        const pitcherName = p?.athlete?.displayName ?? p?.athlete?.fullName ?? `${comp?.team?.abbreviation ?? ""} starter`;
        if (typeof playerId === "number") {
          probables.push({ playerId, pitcherName, teamSide });
        }
      }
    }

    if (probables.length === 0) {
      console.log(`[MATCH CTX] MLB pitcher: no probables found for event=${match.externalId}`);
      return [];
    }

    const signals: MatchContextSignal[] = [];
    const gameDate = new Date(match.startTime);

    // For each probable, fetch their gamelog to find last appearance
    await Promise.all(
      probables.map(async ({ playerId, pitcherName, teamSide }) => {
        try {
          const glRes = await fetch(
            `https://site.web.api.espn.com/apis/common/v3/sports/baseball/mlb/athletes/${playerId}/gamelog`,
            { headers: { "User-Agent": "Mozilla/5.0" } },
          );
          if (!glRes.ok) return;
          const gl: any = await glRes.json();
          // gamelog structure: events keyed by event id, each with date
          const events = gl?.events ?? {};
          let lastStart: Date | null = null;
          for (const ev of Object.values(events) as any[]) {
            const evDate = ev?.gameDate ? new Date(ev.gameDate) : null;
            if (!evDate || isNaN(+evDate)) continue;
            if (evDate >= gameDate) continue;
            if (!lastStart || evDate > lastStart) lastStart = evDate;
          }
          if (!lastStart) return;
          const daysRest = Math.floor(
            (gameDate.getTime() - lastStart.getTime()) / (1000 * 60 * 60 * 24),
          );

          // Normal MLB starter rest = 4-5 days. Short rest = ≤3 days.
          if (daysRest <= 3) {
            signals.push({
              kind: "mlb_pitcher",
              severity: daysRest <= 2 ? "high" : "medium",
              team: teamSide,
              description: `${pitcherName} starting on ${daysRest} days rest (normal MLB rotation = 4-5 days). Short-rest starters historically allow ~0.4-0.6 more runs and pitch fewer innings.`,
            });
          } else if (daysRest >= 8) {
            signals.push({
              kind: "mlb_pitcher",
              severity: "low",
              team: teamSide,
              description: `${pitcherName} on extended rest (${daysRest} days since last start). May indicate skipped turn or roster manipulation; small command-rust risk early.`,
            });
          }
        } catch {
          /* ignore individual pitcher fetch failures */
        }
      }),
    );

    return signals;
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// 5) DATE-BASED special periods (Play-In, NBA Cup, All-Star, intl break, trade deadline)
// ---------------------------------------------------------------------------

function buildDatePeriodSignals(match: Match): MatchContextSignal[] {
  const d = new Date(match.startTime);
  const month = d.getUTCMonth(); // 0=Jan
  const day = d.getUTCDate();
  const league = match.league;
  const out: MatchContextSignal[] = [];

  // NBA Play-In Tournament: typically April 14-19
  if (league === "NBA" && month === 3 && day >= 14 && day <= 19) {
    out.push({
      kind: "nba_play_in",
      severity: "high",
      team: "both",
      description: `NBA Play-In Tournament — single-elimination game for the 7-10 seeds. Higher stakes than regular season; rotations tighten; treat closer to a playoff game than a regular game.`,
    });
  }

  // NBA Cup / In-Season Tournament: group play in Nov, knockouts early Dec
  if (league === "NBA" && (month === 10 || (month === 11 && day <= 17))) {
    // Tuesday/Friday group-play games — we can't easily identify those without
    // the ESPN notes, so flag possible IST games as a soft signal.
    const dow = d.getUTCDay();
    if (dow === 2 || dow === 5) {
      out.push({
        kind: "nba_cup",
        severity: "low",
        team: "both",
        description: `Possible NBA Cup (In-Season Tournament) group-play game. IST games carry slightly higher intent than regular November games — coaches play starters more minutes.`,
      });
    }
  }

  // All-Star break return: first 2-3 days after the break per league
  // NBA All-Star: mid-Feb (~Feb 19-22 typical resumption)
  if (league === "NBA" && month === 1 && day >= 19 && day <= 23) {
    out.push({
      kind: "all_star_return",
      severity: "medium",
      team: "both",
      description: `First games returning from the NBA All-Star break. Historically: lower defensive intensity, higher variance in the first 1-2 games back, then normal.`,
    });
  }
  // NHL All-Star: late Jan / early Feb
  if (league === "NHL" && ((month === 1 && day >= 4 && day <= 8))) {
    out.push({
      kind: "all_star_return",
      severity: "medium",
      team: "both",
      description: `First games returning from the NHL All-Star break. Expect higher variance and rust in opening period.`,
    });
  }
  // MLB All-Star: mid-July (~July 18-21 typical resumption)
  if (league === "MLB" && month === 6 && day >= 18 && day <= 22) {
    out.push({
      kind: "all_star_return",
      severity: "low",
      team: "both",
      description: `First games returning from the MLB All-Star break. Pitchers often on short rotations; bullpens reset.`,
    });
  }

  // International break return — soccer (FIFA windows: early Sept, mid-Oct, mid-Nov, late Mar, early June)
  if (["EPL", "LA_LIGA", "BUNDESLIGA", "SERIE_A", "LIGUE_1"].includes(league)) {
    const fifaWindows = [
      { month: 8, dayMin: 8, dayMax: 16 },   // Sept
      { month: 9, dayMin: 15, dayMax: 22 },  // Oct
      { month: 10, dayMin: 18, dayMax: 25 }, // Nov
      { month: 2, dayMin: 25, dayMax: 31 },  // Mar
    ];
    if (fifaWindows.some(w => month === w.month && day >= w.dayMin && day <= w.dayMax)) {
      out.push({
        kind: "international_break",
        severity: "medium",
        team: "both",
        description: `Match immediately after a FIFA international window. Star players returning from intl duty (some on Friday for a Saturday game) — expect rotation, fatigue from travel, and increased injury risk.`,
      });
    }
  }

  // Trade deadlines — within 7 days of the deadline, lineup chemistry is unsettled.
  // Year-aware: deadlines vary slightly each year. Use known historical/scheduled dates,
  // fall back to a typical-window heuristic if year not in table.
  const TRADE_DEADLINE_DATES: Record<string, Record<number, [number, number]>> = {
    // [month (0-indexed), day]
    NBA: {
      2024: [1, 8],   // Feb 8, 2024
      2025: [1, 6],   // Feb 6, 2025
      2026: [1, 5],   // Feb 5, 2026
      2027: [1, 4],   // Feb 4, 2027 (typical 1st Thu of Feb after All-Star)
    },
    NHL: {
      2024: [2, 8],   // Mar 8, 2024
      2025: [2, 7],   // Mar 7, 2025
      2026: [2, 6],   // Mar 6, 2026
      2027: [2, 5],
    },
    MLB: {
      2024: [6, 30],  // Jul 30, 2024
      2025: [6, 31],  // Jul 31, 2025
      2026: [6, 31],  // Jul 31, 2026
      2027: [6, 30],
    },
    NFL: {
      2024: [10, 5],  // Nov 5, 2024
      2025: [10, 4],  // Nov 4, 2025
      2026: [10, 3],  // Nov 3, 2026
      2027: [10, 2],
    },
  };
  // Fallback typical window per league
  const TRADE_DEADLINE_FALLBACK: Record<string, [number, number]> = {
    NBA: [1, 7],
    NHL: [2, 7],
    MLB: [6, 31],
    NFL: [10, 4],
  };
  const yr = d.getUTCFullYear();
  const dlExact = TRADE_DEADLINE_DATES[league]?.[yr];
  const dlFallback = TRADE_DEADLINE_FALLBACK[league];
  const dl = dlExact ?? dlFallback;
  if (dl) {
    const [dlMonth, dlDay] = dl;
    const dlDate = new Date(Date.UTC(yr, dlMonth, dlDay));
    const diffDays = Math.abs((d.getTime() - dlDate.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays <= 7) {
      const which = dlExact ? "exact" : "approximate";
      out.push({
        kind: "trade_deadline",
        severity: "medium",
        team: "both",
        description: `Within 7 days of the ${league} trade deadline (${which} for ${yr}). New acquisitions need integration time; teams that sold key players have unsettled rotations. Confidence should be slightly dampened until lineups stabilize.`,
      });
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// AGGREGATION — combine signals into multipliers + LLM block
// ---------------------------------------------------------------------------

function aggregate(signals: MatchContextSignal[]): MatchContext {
  if (signals.length === 0) return NEUTRAL_MATCH_CONTEXT;

  let sigmaMultiplier = 1.0;
  let paceMultiplier = 1.0;
  let homeAdvBonus = 0;

  for (const s of signals) {
    const w = s.severity === "high" ? 1.0 : s.severity === "medium" ? 0.6 : 0.3;
    switch (s.kind) {
      case "rest":
        // Fatigued team → slower pace, slightly more variance, opponent gets edge
        paceMultiplier *= 1 - 0.03 * w;
        sigmaMultiplier *= 1 + 0.05 * w;
        if (s.team === "home") homeAdvBonus -= 1.0 * w;
        else if (s.team === "away") homeAdvBonus += 1.0 * w;
        break;
      case "travel":
        // Long travel hurts the away team
        homeAdvBonus += 0.8 * w;
        sigmaMultiplier *= 1 + 0.03 * w;
        break;
      case "weather":
        // Bad weather lowers totals + raises variance
        paceMultiplier *= 1 - 0.05 * w;
        sigmaMultiplier *= 1 + 0.08 * w;
        break;
      case "mlb_pitcher":
        // Short-rest pitcher → more runs against them
        paceMultiplier *= 1 + 0.05 * w;
        sigmaMultiplier *= 1 + 0.05 * w;
        if (s.team === "home") homeAdvBonus -= 0.5 * w;
        else if (s.team === "away") homeAdvBonus += 0.5 * w;
        break;
      case "nba_play_in":
        // Treat closer to playoffs
        paceMultiplier *= 0.97;
        sigmaMultiplier *= 0.92;
        break;
      case "nba_cup":
        // Slight intent boost
        sigmaMultiplier *= 0.97;
        break;
      case "all_star_return":
      case "international_break":
        // More variance, slightly lower defensive intensity = slightly higher pace
        sigmaMultiplier *= 1 + 0.06 * w;
        if (s.kind === "all_star_return") paceMultiplier *= 1.02;
        break;
      case "trade_deadline":
        // Just widen variance — lineup uncertainty
        sigmaMultiplier *= 1 + 0.05 * w;
        break;
    }
  }

  // Clamp to keep adjustments sane (no signal storm)
  sigmaMultiplier = Math.max(0.7, Math.min(1.5, sigmaMultiplier));
  paceMultiplier = Math.max(0.85, Math.min(1.15, paceMultiplier));
  homeAdvBonus = Math.max(-3, Math.min(3, homeAdvBonus));

  const lines = signals.map(s => {
    const tag =
      s.kind === "rest" ? "REST" :
      s.kind === "travel" ? "TRAVEL" :
      s.kind === "weather" ? "WEATHER" :
      s.kind === "mlb_pitcher" ? "PITCHER" :
      s.kind === "nba_play_in" ? "PLAY-IN" :
      s.kind === "nba_cup" ? "NBA CUP" :
      s.kind === "all_star_return" ? "ALL-STAR RETURN" :
      s.kind === "international_break" ? "INTL BREAK" :
      s.kind === "trade_deadline" ? "TRADE DEADLINE" : s.kind;
    return `- [${tag}] ${s.description}`;
  });

  const llmContext =
    `MATCH-SPECIFIC CONTEXT (THE MACHINE has flagged these situational factors for this exact game):\n` +
    lines.join("\n") +
    `\n\nReference these factors in your verdict where relevant — they affect how confident any analytical edge actually is.`;

  return {
    signals,
    sigmaMultiplier,
    paceMultiplier,
    homeAdvBonus,
    llmContext,
    detectionNote: signals.map(s => `${s.kind}/${s.severity}`).join(", "),
  };
}

// ---------------------------------------------------------------------------
// PUBLIC ENTRY POINT
// ---------------------------------------------------------------------------

/**
 * Detect all match-context signals for a single match. Cheap and idempotent
 * — safe to call once per generatePrediction invocation. Failures in any
 * detector degrade to "no signal" rather than throwing.
 */
export async function detectMatchContext(
  match: Match,
  homeTeamName: string,
  awayTeamName: string,
): Promise<MatchContext> {
  const all: MatchContextSignal[] = [];

  // Rest (parallel for both teams)
  try {
    const [homeRest, awayRest] = await Promise.all([
      getRestInfo(match.homeTeamId, match.startTime),
      getRestInfo(match.awayTeamId, match.startTime),
    ]);
    all.push(...buildRestSignals(match.league, homeRest, awayRest, homeTeamName, awayTeamName));
  } catch (e) {
    console.warn(`[MATCH CTX] rest detection failed: ${(e as Error).message}`);
  }

  // Travel (away team only)
  try {
    const travel = await buildTravelSignal(match, match.awayTeamId, awayTeamName);
    if (travel) all.push(travel);
  } catch (e) {
    console.warn(`[MATCH CTX] travel detection failed: ${(e as Error).message}`);
  }

  // Weather (sync — already on match record)
  try {
    const weather = buildWeatherSignal(match);
    if (weather) all.push(weather);
  } catch (e) {
    console.warn(`[MATCH CTX] weather detection failed: ${(e as Error).message}`);
  }

  // MLB pitcher
  try {
    const pitcher = await buildMlbPitcherSignals(match);
    all.push(...pitcher);
  } catch (e) {
    console.warn(`[MATCH CTX] mlb pitcher detection failed: ${(e as Error).message}`);
  }

  // Date-based special periods (sync)
  try {
    all.push(...buildDatePeriodSignals(match));
  } catch (e) {
    console.warn(`[MATCH CTX] date period detection failed: ${(e as Error).message}`);
  }

  return aggregate(all);
}
