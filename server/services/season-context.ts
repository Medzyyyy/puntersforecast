/**
 * Season-context detection.
 *
 * The prediction engine historically treated every game the same — a Game 7
 * NBA Finals matchup got the same calibration sigma, projected pace, and LLM
 * framing as a January regular-season game. That's wrong: playoff games are
 * tighter (lower variance, lower pace, slightly stronger home advantage),
 * preseason games are virtually meaningless (starters play limited minutes),
 * and soccer cup competitions vs league fixtures behave very differently.
 *
 * This module fetches per-match season context from ESPN's summary endpoint
 * (or sport-specific equivalents) and returns:
 *   - the detected stage (preseason/regular/play_in/playoffs/...),
 *   - multipliers to apply to calibration sigma + projected pace,
 *   - an optional series-context block (round, game number, current series
 *     score) for series-based playoffs,
 *   - a human-readable LLM context block to inject into the analysis prompt.
 *
 * The result is memoized per-match for 1 hour — season type / series state
 * doesn't change mid-game.
 */

import memoizee from "memoizee";
import type { Match } from "@shared/schema";

export type SeasonStage =
  | "preseason"
  | "regular"
  | "play_in"
  | "playoffs"
  | "final"
  | "cup"
  | "international"
  | "unknown";

export interface SeriesContext {
  round?: string;        // e.g. "Eastern Conference First Round"
  gameNumber?: number;   // e.g. 4
  totalGames?: number;   // e.g. 7
  seriesScore?: string;  // e.g. "Lakers lead 2-1"
}

export interface SeasonContext {
  stage: SeasonStage;
  isPlayoff: boolean;
  isPreseason: boolean;
  series?: SeriesContext;
  /** Multiplier applied to the league's margin sigma in calibration. */
  sigmaMultiplier: number;
  /** Multiplier applied to projected total points (pace adjustment). */
  paceMultiplier: number;
  /** Extra home-court / home-field advantage in points. */
  homeAdvBonus: number;
  /** Human-readable context block to inject into the LLM prompt. */
  llmContext: string;
  /** Detection notes for logs. */
  detectionNote: string;
}

// ESPN season type codes used across NBA/NFL/MLB/NHL.
const ESPN_SEASONTYPE = {
  PRESEASON: 1,
  REGULAR: 2,
  POSTSEASON: 3,
  OFFSEASON: 4,
} as const;

// Per-league ESPN URL prefix for the /summary endpoint.
const ESPN_SUMMARY_BASE: Record<string, string> = {
  NBA: "https://site.api.espn.com/apis/site/v2/sports/basketball/nba",
  NFL: "https://site.api.espn.com/apis/site/v2/sports/football/nfl",
  MLB: "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb",
  NHL: "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl",
  EPL: "https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1",
  LA_LIGA: "https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1",
  BUNDESLIGA: "https://site.api.espn.com/apis/site/v2/sports/soccer/ger.1",
  MLS: "https://site.api.espn.com/apis/site/v2/sports/soccer/usa.1",
  UCL: "https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.champions",
};

const NEUTRAL_CONTEXT: SeasonContext = {
  stage: "unknown",
  isPlayoff: false,
  isPreseason: false,
  sigmaMultiplier: 1.0,
  paceMultiplier: 1.0,
  homeAdvBonus: 0,
  llmContext: "",
  detectionNote: "no detection performed",
};

async function fetchEspnSummary(league: string, eventId: string): Promise<any | null> {
  const base = ESPN_SUMMARY_BASE[league];
  if (!base) return null;
  try {
    const res = await fetch(`${base}/summary?event=${eventId}`, {
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * Parse ESPN's series block. For NBA/NHL playoffs ESPN returns
 * header.competitions[0].series as an ARRAY (one entry of type "playoff" plus
 * a regular-season head-to-head entry). The playoff entry has:
 *   - description: round name, e.g. "West 1st Round"
 *   - summary: human-readable series state, e.g. "LAL lead series 3-1"
 *   - totalCompetitions: best-of length (typically 7)
 *   - competitors[].wins / ties: used to derive the current game number
 */
function parseSeriesFromEspn(summary: any): SeriesContext | undefined {
  const comp = summary?.header?.competitions?.[0] ?? summary?.competitions?.[0];
  if (!comp) return undefined;

  let round: string | undefined;
  let gameNumber: number | undefined;
  let totalGames: number | undefined;
  let seriesScore: string | undefined;

  const seriesArr: any[] = Array.isArray(comp.series) ? comp.series : (comp.series ? [comp.series] : []);
  // Prefer the playoff series entry; fall back to the first.
  const playoff = seriesArr.find(s => s?.type === "playoff") ?? seriesArr[0];

  // ESPN reports the current event's competition state as pre/in/post.
  // For post-final events, wins+ties already INCLUDES this game's result, so
  // gameNumber = wins+ties (no +1). For pre/in-progress, +1 is correct.
  const compState: string | undefined = comp?.status?.type?.state;
  const isFinal = compState === "post";

  if (playoff) {
    if (typeof playoff.description === "string") round = playoff.description;
    if (typeof playoff.summary === "string") seriesScore = playoff.summary;
    if (typeof playoff.totalCompetitions === "number") totalGames = playoff.totalCompetitions;

    if (Array.isArray(playoff.competitors)) {
      const gamesCounted = playoff.competitors.reduce(
        (acc: number, c: any) => acc + (c?.wins ?? 0) + (c?.ties ?? 0),
        0,
      );
      const candidate = isFinal ? gamesCounted : gamesCounted + 1;
      if (candidate >= 1 && (!totalGames || candidate <= totalGames)) {
        gameNumber = candidate;
      }
    }
  }

  // Fall back to parsing notes if series fields didn't populate.
  if (!round || !gameNumber) {
    const notes: any[] = comp.notes ?? [];
    const noteHeadlines = notes.map(n => (typeof n === "string" ? n : n?.headline ?? "")).filter(Boolean);
    for (const h of noteHeadlines) {
      const gameMatch = h.match(/Game\s+(\d+)\s*(?:of\s*(\d+))?/i);
      if (gameMatch && !gameNumber) {
        gameNumber = parseInt(gameMatch[1], 10);
        if (gameMatch[2] && !totalGames) totalGames = parseInt(gameMatch[2], 10);
      }
      const roundMatch = h.match(/(First Round|Conference (?:Semi)?finals?|Conference Finals|Eastern Conference \w+|Western Conference \w+|Stanley Cup Finals|NBA Finals|World Series|Super Bowl|Wild Card|Divisional|Round of \d+|Quarterfinals|Semifinals|Final)/i);
      if (roundMatch && !round) round = roundMatch[1];
    }
  }

  if (!round && !gameNumber && !seriesScore) return undefined;
  return { round, gameNumber, totalGames, seriesScore };
}

/**
 * Detect season type for NBA/NFL/MLB/NHL via ESPN's summary endpoint.
 * Returns null if the call failed or the response had no usable info.
 */
async function detectViaEspnSummary(match: Match): Promise<SeasonContext | null> {
  if (!match.externalId) return null;
  const summary = await fetchEspnSummary(match.league, match.externalId);
  if (!summary) return null;

  const seasonType = summary?.header?.season?.type ?? summary?.season?.type;
  const series = parseSeriesFromEspn(summary);

  if (seasonType === ESPN_SEASONTYPE.PRESEASON) {
    return {
      ...NEUTRAL_CONTEXT,
      stage: "preseason",
      isPreseason: true,
      sigmaMultiplier: 1.4,   // huge variance — lineups change quarter to quarter
      paceMultiplier: 0.95,
      homeAdvBonus: -1.0,     // home advantage muted in exhibitions
      llmContext: `SEASON CONTEXT: PRESEASON / EXHIBITION GAME. Starters play limited minutes; rotations are experimental; results carry minimal predictive weight. Treat all stats with heavy skepticism.`,
      detectionNote: `ESPN seasontype=1 (preseason)`,
    };
  }

  if (seasonType === ESPN_SEASONTYPE.POSTSEASON) {
    return buildPlayoffContext(match.league, series, "ESPN seasontype=3 (postseason)");
  }

  if (seasonType === ESPN_SEASONTYPE.REGULAR) {
    return {
      ...NEUTRAL_CONTEXT,
      stage: "regular",
      detectionNote: `ESPN seasontype=2 (regular)`,
    };
  }

  return null;
}

/** Build the playoff context block with sport-specific tuning. */
function buildPlayoffContext(
  league: string,
  series: SeriesContext | undefined,
  detectionNote: string,
): SeasonContext {
  // Sport-specific playoff adjustments derived from historical postseason
  // data vs regular-season baselines.
  const TUNING: Record<string, { sigma: number; pace: number; homeBonus: number; flavor: string }> = {
    NBA: {
      sigma: 0.85,
      pace: 0.94,    // playoff pace ~6% slower; ~6 fewer pts/team
      homeBonus: 0.5,
      flavor: "Rotations tighten to 7-8 players; stars play 38+ mpg; defenses key on primary scorers; fewer transition points; refs let more contact go.",
    },
    NFL: {
      sigma: 0.92,
      pace: 0.96,
      homeBonus: 1.0,
      flavor: "Conservative play-calling, less garbage time, special teams + turnovers swing more games; weather matters more (cold-weather venues).",
    },
    MLB: {
      sigma: 0.85,
      pace: 0.92,    // ~1 fewer run per team
      homeBonus: 0.3,
      flavor: "Bullpens shorten to 4-5 trusted arms; managers aggressively pull starters; aces start on short rest; small-ball + defense > regular-season slugfests.",
    },
    NHL: {
      sigma: 0.85,
      pace: 0.93,
      homeBonus: 0.5,
      flavor: "Goaltenders dominate; shot-blocking up; physical play up; PP/PK efficiency swings games; star players take more shifts in OT.",
    },
  };

  const tune = TUNING[league] ?? { sigma: 0.9, pace: 0.95, homeBonus: 0.5, flavor: "Higher stakes, tighter rotations, lower scoring." };

  const seriesLines: string[] = [];
  if (series?.round) seriesLines.push(`Round: ${series.round}`);
  if (series?.gameNumber) seriesLines.push(`Game ${series.gameNumber}${series.totalGames ? ` of ${series.totalGames}` : ""} in series`);
  if (series?.seriesScore) seriesLines.push(`Series: ${series.seriesScore}`);

  const llmContext =
    `SEASON CONTEXT: ${league} PLAYOFFS — high-stakes postseason game.\n` +
    (seriesLines.length ? seriesLines.map(l => `- ${l}`).join("\n") + "\n" : "") +
    `- Pace runs ~${Math.round((1 - tune.pace) * 100)}% slower than regular season; expect lower totals.\n` +
    `- Margin variance is tighter than regular season (more games decided by single digits).\n` +
    `- Home-court advantage typically slightly stronger in postseason.\n` +
    `- ${tune.flavor}`;

  return {
    stage: "playoffs",
    isPlayoff: true,
    isPreseason: false,
    series,
    sigmaMultiplier: tune.sigma,
    paceMultiplier: tune.pace,
    homeAdvBonus: tune.homeBonus,
    llmContext,
    detectionNote,
  };
}

/** AFL stage detection via Squiggle (already used elsewhere). */
async function detectAFLContext(match: Match): Promise<SeasonContext | null> {
  if (!match.externalId) return null;
  try {
    const res = await fetch(`https://api.squiggle.com.au/?q=games;game=${match.externalId}`, {
      headers: { "User-Agent": "PuntersForecast/1.0 (contact@puntersforecast)" },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const game = data?.games?.[0];
    if (!game) return null;
    if (game.is_grand_final) {
      return {
        stage: "final",
        isPlayoff: true,
        isPreseason: false,
        series: { round: "Grand Final" },
        sigmaMultiplier: 0.8,
        paceMultiplier: 0.95,
        homeAdvBonus: 0,    // played at neutral MCG
        llmContext: `SEASON CONTEXT: AFL GRAND FINAL — neutral venue (MCG), 100k crowd, season-defining game. Tight defense, lower scoring, immense pressure on key forwards.`,
        detectionNote: `Squiggle is_grand_final=true`,
      };
    }
    if (game.is_final) {
      return buildPlayoffContext("AFL", { round: game.round_name ?? "Finals" }, `Squiggle is_final=true`);
    }
    return { ...NEUTRAL_CONTEXT, stage: "regular", detectionNote: `Squiggle is_final=false` };
  } catch {
    return null;
  }
}

/** Date-heuristic fallback for leagues without a clean stage API. */
function detectViaDateHeuristic(match: Match): SeasonContext {
  const month = new Date(match.startTime).getUTCMonth(); // 0=Jan
  const league = match.league;

  // NRL finals: Sept-Oct
  if (league === "NRL" && (month === 8 || month === 9)) {
    return buildPlayoffContext("NRL", undefined, `date-heuristic: NRL Sept-Oct = finals`);
  }

  // MLS Cup Playoffs: late October through early December.
  if (league === "MLS" && (month === 9 || month === 10 || month === 11)) {
    return buildPlayoffContext("MLS", undefined, `date-heuristic: MLS Oct-Dec = MLS Cup Playoffs`);
  }

  // UCL: group stage Sept-Dec, knockout rounds Feb-June. Knockout games are
  // higher-stakes / lower-scoring on average; we treat them as cup-stage.
  if (league === "UCL" && (month >= 1 && month <= 5)) {
    return {
      ...NEUTRAL_CONTEXT,
      stage: "cup",
      isPlayoff: true,
      sigmaMultiplier: 0.92,
      paceMultiplier: 0.95,
      homeAdvBonus: 0.1,
      llmContext: `SEASON CONTEXT: UEFA CHAMPIONS LEAGUE KNOCKOUT STAGE — two-legged tie or single elimination. Lower scoring on average than league play; managers favor cautious tactics; away goals and aggregate matter.`,
      detectionNote: `date-heuristic: UCL Feb-June = knockout stage`,
    };
  }

  // Other soccer leagues — no postseason (relegation/promotion instead).
  if (["EPL", "LA_LIGA", "BUNDESLIGA", "SERIE_A", "LIGUE_1", "UCL"].includes(league)) {
    return { ...NEUTRAL_CONTEXT, stage: "regular", detectionNote: "soccer league: no postseason concept" };
  }

  return { ...NEUTRAL_CONTEXT, detectionNote: "date heuristic neutral" };
}

async function detectSeasonContextUncached(match: Match): Promise<SeasonContext> {
  try {
    if (["NBA", "NFL", "MLB", "NHL"].includes(match.league)) {
      const espn = await detectViaEspnSummary(match);
      if (espn) return espn;
    }
    if (match.league === "AFL") {
      const afl = await detectAFLContext(match);
      if (afl) return afl;
    }
    if (["EPL", "LA_LIGA", "BUNDESLIGA", "MLS", "UCL"].includes(match.league)) {
      // Soccer: no clean stage API on the same surface as ESPN's seasontype.
      // UCL knockout vs group could be detected but defaults are sensible.
      return detectViaDateHeuristic(match);
    }
    return detectViaDateHeuristic(match);
  } catch (err) {
    return { ...NEUTRAL_CONTEXT, detectionNote: `detection error: ${(err as Error).message}` };
  }
}

/**
 * Memoize for 1 hour per (match.id + externalId + league). The externalId
 * is included in the key so a match that was first seen WITHOUT one (returning
 * a neutral context) doesn't get pinned to that neutral result for an hour
 * once the externalId is later populated by the ingest pipeline.
 */
const detectSeasonContextMemoized = memoizee(detectSeasonContextUncached, {
  promise: true,
  maxAge: 60 * 60 * 1000,
  normalizer: (args: any) => `${args[0].id}|${args[0].externalId ?? "no-ext"}|${args[0].league}`,
});

/**
 * Skip cache entirely when the match has no externalId — there's no point
 * memoizing a neutral fallback that exists only because we couldn't query.
 */
export async function detectSeasonContext(match: Match): Promise<SeasonContext> {
  if (!match.externalId && !["NRL", "MLS", "UCL"].includes(match.league)) {
    return { ...NEUTRAL_CONTEXT, detectionNote: "skipped: no externalId" };
  }
  return detectSeasonContextMemoized(match);
}
