/**
 * Team Pattern Calculator
 *
 * Computes and stores per-team betting + score patterns from actual post-game results.
 * No market lines are used — all validation is against real outcomes.
 *
 * Over/Under rule:
 *   combined pattern confidence >= 51% → OVER
 *   combined pattern confidence < 51%  → UNDER
 */

import { db } from "../db";
import {
  teams,
  matches,
  spreadPredictions,
  teamBettingPatterns,
  teamEloDaily,
  playerGameStats,
} from "@shared/schema";
import {
  eq,
  sql,
  and,
  or,
  isNotNull,
  inArray,
} from "drizzle-orm";
import { fetchNHLBoxscoreRaw } from "./nhl-api";
import { getNBATeamFourFactors } from "./nba-cdn-api";

// Accuracy thresholds per league — "validated" if projected score is within this margin
const ACCURACY_THRESHOLD: Record<string, number> = {
  NBA: 15,        // ±15 pts on a ~110pt projection
  MLB: 1.5,       // ±1.5 runs
  EPL: 1,         // ±1 goal
  NFL: 10,        // ±10 pts
  AFL: 15,        // ±15 pts
  NHL: 2,         // ±2 goals
  LA_LIGA: 1,     // ±1 goal (same as EPL)
  BUNDESLIGA: 1,  // ±1 goal
  UCL: 1,         // ±1 goal
  MLS: 1,         // ±1 goal
};

// MLB park factors (run scoring multiplier vs league average = 1.0)
// Source: Baseball Reference multi-year averages
const MLB_PARK_FACTORS: Record<string, number> = {
  "Coors Field": 1.30,
  "Great American Ball Park": 1.15,
  "Minute Maid Park": 1.10,
  "Chase Field": 1.08,
  "Fenway Park": 1.06,
  "Globe Life Field": 1.04,
  "Wrigley Field": 1.03,
  "Kauffman Stadium": 0.97,
  "PNC Park": 0.96,
  "Petco Park": 0.94,
  "Oracle Park": 0.93,
  "Dodger Stadium": 0.92,
  "T-Mobile Park": 0.91,
};

// NFL dome stadiums (weather has no effect)
const NFL_DOME_TEAMS: Set<string> = new Set([
  "Las Vegas Raiders", "Indianapolis Colts", "Atlanta Falcons",
  "New Orleans Saints", "Arizona Cardinals", "Detroit Lions",
  "Minnesota Vikings", "Los Angeles Rams", "Los Angeles Chargers",
  "Dallas Cowboys", "Houston Texans",
]);

// ── Internal query helpers ────────────────────────────────────────────────────

interface MatchRow {
  matchId: string;
  league: string;
  startTime: Date;
  wasHome: boolean;
  teamScore: number;
  oppScore: number;
  oppId: string;
  scoreHome: number;
  scoreAway: number;
}

async function getCompletedMatchRows(teamId: string): Promise<MatchRow[]> {
  const rows = await db.execute(sql`
    SELECT
      m.id            AS "matchId",
      m.league,
      m.start_time    AS "startTime",
      (m.home_team_id = ${teamId}) AS "wasHome",
      CASE WHEN m.home_team_id = ${teamId} THEN m.score_home ELSE m.score_away END AS "teamScore",
      CASE WHEN m.home_team_id = ${teamId} THEN m.score_away ELSE m.score_home END AS "oppScore",
      CASE WHEN m.home_team_id = ${teamId} THEN m.away_team_id ELSE m.home_team_id END AS "oppId",
      m.score_home    AS "scoreHome",
      m.score_away    AS "scoreAway"
    FROM matches m
    WHERE (m.home_team_id = ${teamId} OR m.away_team_id = ${teamId})
      AND m.status = 'FINAL'
      AND m.score_home IS NOT NULL
      AND m.score_away IS NOT NULL
    ORDER BY m.start_time ASC
  `);
  return rows.rows as MatchRow[];
}

interface SpreadRow {
  matchId: string;
  wasHome: boolean;
  predictedTeamScore: number | null;
  actualTeamScore: number | null;
  spreadResult: string | null;
  injuriesJson: string | null;
}

async function getSpreadRows(teamId: string): Promise<SpreadRow[]> {
  const rows = await db.execute(sql`
    SELECT
      sp.match_id       AS "matchId",
      (m.home_team_id = ${teamId}) AS "wasHome",
      CASE WHEN m.home_team_id = ${teamId}
        THEN sp.predicted_home_score
        ELSE sp.predicted_away_score END AS "predictedTeamScore",
      CASE WHEN m.home_team_id = ${teamId}
        THEN sp.actual_home_score
        ELSE sp.actual_away_score END AS "actualTeamScore",
      sp.spread_result  AS "spreadResult",
      sp.injuries       AS "injuriesJson"
    FROM spread_predictions sp
    JOIN matches m ON m.id = sp.match_id
    WHERE (m.home_team_id = ${teamId} OR m.away_team_id = ${teamId})
      AND sp.spread_result IS NOT NULL
      AND sp.actual_home_score IS NOT NULL
  `);
  return rows.rows as SpreadRow[];
}

async function getOpponentElos(matchRows: MatchRow[]): Promise<Map<string, number>> {
  if (matchRows.length === 0) return new Map();

  const eloMap = new Map<string, number>();

  for (const row of matchRows) {
    const dateStr = new Date(row.startTime).toISOString().split("T")[0];
    const result = await db.execute(sql`
      SELECT elo_post FROM team_elo_daily
      WHERE team_id = ${row.oppId} AND date <= ${dateStr}
      ORDER BY date DESC LIMIT 1
    `);
    if (result.rows.length > 0) {
      eloMap.set(row.matchId, (result.rows[0] as any).elo_post as number);
    }
  }
  return eloMap;
}

function eloTier(elo: number): "elite" | "strong" | "average" | "weak" {
  if (elo >= 1650) return "elite";
  if (elo >= 1500) return "strong";
  if (elo >= 1350) return "average";
  return "weak";
}

function restDayBucket(daysBetween: number): "1day" | "2_3day" | "4plus" {
  if (daysBetween < 2) return "1day";
  if (daysBetween < 4) return "2_3day";
  return "4plus";
}

function avg(nums: number[]): number | null {
  if (nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function stddev(nums: number[]): number | null {
  if (nums.length < 2) return null;
  const mean = avg(nums)!;
  const variance = nums.reduce((s, v) => s + (v - mean) ** 2, 0) / nums.length;
  return Math.sqrt(variance);
}

function r1(n: number | null): number | null {
  return n === null ? null : Math.round(n * 10) / 10;
}

// ── Core computation ──────────────────────────────────────────────────────────

export async function computeTeamPatterns(teamId: string, league: string): Promise<void> {
  const threshold = ACCURACY_THRESHOLD[league] ?? 12;

  const [matchRows, spreadRows] = await Promise.all([
    getCompletedMatchRows(teamId),
    getSpreadRows(teamId),
  ]);

  if (matchRows.length === 0) return;

  const oppElos = await getOpponentElos(matchRows);

  // ── ATS record ─────────────────────────────────────────────────────────────
  let atsWins = 0, atsLosses = 0, atsPushes = 0;
  let atsHomeWins = 0, atsHomeLosses = 0;
  let atsAwayWins = 0, atsAwayLosses = 0;

  for (const row of spreadRows) {
    const result = row.spreadResult;
    const isWin = result === "WON";
    const isLoss = result === "LOST";
    const isPush = result === "PUSH";

    if (isWin) { atsWins++; row.wasHome ? atsHomeWins++ : atsAwayWins++; }
    else if (isLoss) { atsLosses++; row.wasHome ? atsHomeLosses++ : atsAwayLosses++; }
    else if (isPush) atsPushes++;
  }

  // ── Score pattern accuracy ─────────────────────────────────────────────────
  let scorePredictionsTotal = 0;
  let scoreValidatedCount = 0;
  let totalError = 0;

  for (const row of spreadRows) {
    if (row.predictedTeamScore == null || row.actualTeamScore == null) continue;
    const error = Math.abs(row.predictedTeamScore - row.actualTeamScore);
    scorePredictionsTotal++;
    totalError += error;
    if (error <= threshold) scoreValidatedCount++;
  }

  const avgScoreError = scorePredictionsTotal > 0
    ? r1(totalError / scorePredictionsTotal)
    : null;
  const scorePatternConfidence = scorePredictionsTotal > 0
    ? Math.round((scoreValidatedCount / scorePredictionsTotal) * 100)
    : null;

  // ── Home/Away scoring splits ────────────────────────────────────────────────
  const homeScored: number[] = [];
  const homeAllowed: number[] = [];
  const awayScored: number[] = [];
  const awayAllowed: number[] = [];
  const allScored: number[] = [];

  for (const row of matchRows) {
    allScored.push(row.teamScore);
    if (row.wasHome) {
      homeScored.push(row.teamScore);
      homeAllowed.push(row.oppScore);
    } else {
      awayScored.push(row.teamScore);
      awayAllowed.push(row.oppScore);
    }
  }

  const avgScoredHome = r1(avg(homeScored));
  const avgScoredAway = r1(avg(awayScored));
  const avgAllowedHome = r1(avg(homeAllowed));
  const avgAllowedAway = r1(avg(awayAllowed));

  const avgMarginHome = homeScored.length > 0
    ? r1(avg(homeScored.map((s, i) => s - homeAllowed[i])))
    : null;
  const avgMarginAway = awayScored.length > 0
    ? r1(avg(awayScored.map((s, i) => s - awayAllowed[i])))
    : null;

  const scoreStdDev = r1(stddev(allScored));

  // ── Rest-day splits ────────────────────────────────────────────────────────
  const restBuckets: Record<string, number[]> = {
    "1day": [], "2_3day": [], "4plus": [],
  };

  for (let i = 1; i < matchRows.length; i++) {
    const prev = matchRows[i - 1];
    const curr = matchRows[i];
    const daysBetween =
      (new Date(curr.startTime).getTime() - new Date(prev.startTime).getTime()) / 86_400_000;
    const bucket = restDayBucket(daysBetween);
    restBuckets[bucket].push(curr.teamScore);
  }

  const avgScore1DayRest = r1(avg(restBuckets["1day"]));
  const avgScore2_3DayRest = r1(avg(restBuckets["2_3day"]));
  const avgScore4PlusRest = r1(avg(restBuckets["4plus"]));

  // ── Opponent strength tier scoring ─────────────────────────────────────────
  const tierScores: Record<string, number[]> = {
    elite: [], strong: [], average: [], weak: [],
  };

  for (const row of matchRows) {
    const oppElo = oppElos.get(row.matchId);
    if (oppElo != null) {
      const tier = eloTier(oppElo);
      tierScores[tier].push(row.teamScore);
    }
  }

  const avgScoreVsElite = r1(avg(tierScores.elite));
  const avgScoreVsStrong = r1(avg(tierScores.strong));
  const avgScoreVsAverage = r1(avg(tierScores.average));
  const avgScoreVsWeak = r1(avg(tierScores.weak));

  // ── Recent scoring trend (last 10) ─────────────────────────────────────────
  const last10 = matchRows.slice(-10);
  const last10Scored = last10.map(r => r.teamScore);
  const last10Allowed = last10.map(r => r.oppScore);
  const last10Results = last10.map(r =>
    r.teamScore > r.oppScore ? "W" : r.teamScore < r.oppScore ? "L" : "D"
  );

  const last5 = matchRows.slice(-5);
  const last5AvgScored = r1(avg(last5.map(r => r.teamScore)));

  // ── Injury impact on scoring ───────────────────────────────────────────────
  const fullRosterScores: number[] = [];
  const keyOutScores: number[] = [];
  let keyPlayerAbsenceGames = 0;

  for (const row of spreadRows) {
    if (row.actualTeamScore == null) continue;
    try {
      const injuries: Array<{ tier?: string; player?: string }> =
        row.injuriesJson ? JSON.parse(row.injuriesJson) : [];
      const hasKeyAbsence = injuries.some(
        inj => inj.tier === "HIGH" || inj.tier === "MEDIUM"
      );
      if (hasKeyAbsence) {
        keyOutScores.push(row.actualTeamScore);
        keyPlayerAbsenceGames++;
      } else {
        fullRosterScores.push(row.actualTeamScore);
      }
    } catch {
      fullRosterScores.push(row.actualTeamScore);
    }
  }

  const avgScoreFullRoster = r1(avg(fullRosterScores));
  const avgScoreKeyOut = r1(avg(keyOutScores));

  // ── Weather patterns (all outdoor leagues) ─────────────────────────────────
  let weatherPatterns: Record<string, unknown> = {};
  if (league !== "NBA") {
    try {
      const wRows = await db.execute(sql`
        SELECT
          m.weather_precip_mm  AS "precipMm",
          m.weather_wind_kph   AS "windKph",
          m.weather_conditions AS "conditions",
          m.is_dome_game       AS "isDome",
          CASE WHEN m.home_team_id = ${teamId} THEN m.score_home ELSE m.score_away END AS "teamScore"
        FROM matches m
        WHERE (m.home_team_id = ${teamId} OR m.away_team_id = ${teamId})
          AND m.status = 'FINAL'
          AND m.weather_conditions IS NOT NULL
          AND m.is_dome_game IS NOT TRUE
      `);

      const wData = wRows.rows as Array<{
        precipMm: number | null;
        windKph: number | null;
        conditions: string | null;
        isDome: boolean | null;
        teamScore: number;
      }>;

      const rainScores: number[] = [];
      const clearScores: number[] = [];
      const windScores: number[] = [];

      for (const w of wData) {
        const score = w.teamScore;
        if (w.precipMm != null && w.precipMm > 5) rainScores.push(score);
        if (w.windKph != null && w.windKph > 25) windScores.push(score);
        if (w.conditions === "clear") clearScores.push(score);
      }

      const avgRain = r1(avg(rainScores));
      const avgClear = r1(avg(clearScores));
      const avgWind = r1(avg(windScores));
      const weatherResilience =
        avgRain != null && avgClear != null && avgClear > 0
          ? r1(avgRain / avgClear)
          : null;

      if (wData.length >= 3) {
        weatherPatterns = {
          avgScoreRain: avgRain,
          avgScoreClear: avgClear,
          avgScoreWind: avgWind,
          weatherResilience,
          weatherGamesTracked: wData.length,
        };
      }
    } catch (wErr) {
      console.warn(`[TEAM-PATTERNS] Weather pattern query failed for ${teamId}:`, wErr);
    }
  }

  // ── Sport-specific extras ──────────────────────────────────────────────────
  let sportData: Record<string, unknown> = {};

  if (league === "NBA") {
    // B2B record (games where rest was ≤ 1 day)
    let b2bWins = 0, b2bLosses = 0;
    const b2bScores: number[] = [];
    for (let i = 1; i < matchRows.length; i++) {
      const daysBetween =
        (new Date(matchRows[i].startTime).getTime() - new Date(matchRows[i - 1].startTime).getTime()) / 86_400_000;
      if (daysBetween < 2) {
        const row = matchRows[i];
        b2bScores.push(row.teamScore);
        if (row.teamScore > row.oppScore) b2bWins++;
        else if (row.teamScore < row.oppScore) b2bLosses++;
      }
    }

    // Pace from player_game_stats (FGA + 0.44*FTA + TOV approximation)
    const paceRows = await db.execute(sql`
      SELECT
        ROUND(AVG(
          COALESCE(pgs_home.team_fga, 0) * 2 + COALESCE(pgs_home.team_fta, 0) * 0.44
        )::numeric, 1) AS pace
      FROM (
        SELECT
          m.id,
          SUM(pgs.field_goals_attempted) AS team_fga,
          SUM(pgs.free_throws_attempted) AS team_fta
        FROM player_game_stats pgs
        JOIN matches m ON m.id = pgs.match_id
        WHERE pgs.team_id = ${teamId}
        GROUP BY m.id
      ) pgs_home
    `);
    const paceRow = paceRows.rows[0] as { pace: string | null } | undefined;
    const pace = paceRow?.pace != null ? parseFloat(paceRow.pace) : null;

    // NBA CDN rolling Four Factors (last 7 official-game boxscores)
    const teamNameResult = await db.select({ name: teams.name }).from(teams)
      .where(eq(teams.id, teamId)).limit(1);
    const teamNameForCDN = teamNameResult[0]?.name ?? "";
    let cdnFactors: Awaited<ReturnType<typeof getNBATeamFourFactors>> = null;
    try {
      cdnFactors = await getNBATeamFourFactors(teamNameForCDN, 7);
    } catch {
      // CDN data optional — do not fail the pattern calculation
    }

    sportData = {
      b2bWins,
      b2bLosses,
      b2bAvgScore: r1(avg(b2bScores)),
      pace,
      // Official NBA CDN rolling Four Factors (last 7 games)
      ...(cdnFactors ? {
        cdnGamesAnalyzed      : cdnFactors.gamesAnalyzed,
        cdnEfgPct             : cdnFactors.efgPct,
        cdnTovPct             : cdnFactors.tovPct,
        cdnOrbPct             : cdnFactors.orbPct,
        cdnFtr                : cdnFactors.ftr,
        cdnTsPct              : cdnFactors.tsPct,
        cdnThreePPct          : cdnFactors.threePPct,
        cdnAstTovRatio        : cdnFactors.astTovRatio,
        cdnPaintPtsPct        : cdnFactors.paintPtsPct,
        cdnFastBreakPtsPct    : cdnFactors.fastBreakPtsPct,
        cdnSecondChancePtsPct : cdnFactors.secondChancePtsPct,
        cdnAvgPointsFor       : cdnFactors.avgPointsFor,
        cdnAvgPointsAgainst   : cdnFactors.avgPointsAgainst,
        cdnAvgNetRating       : cdnFactors.avgNetRating,
      } : {}),
    };
  } else if (league === "EPL") {
    let cleanSheetsHome = 0, cleanSheetsAway = 0;
    let bttsCount = 0, over2Count = 0;
    const totalGames = matchRows.length;

    for (const row of matchRows) {
      const didNotAllow = row.oppScore === 0;
      const bothScored = row.teamScore > 0 && row.oppScore > 0;
      const totalGoals = row.teamScore + row.oppScore;

      if (didNotAllow) { row.wasHome ? cleanSheetsHome++ : cleanSheetsAway++; }
      if (bothScored) bttsCount++;
      if (totalGoals > 2) over2Count++;
    }

    // Fetch FBref advanced stats for this EPL team
    let fbrefNpxGPer90: number | null = null;
    let fbrefNpxGAPer90: number | null = null;
    let fbrefPpda: number | null = null;
    let fbrefPressingIntensity: number | null = null;
    let fbrefPressureSuccessRate: number | null = null;
    let fbrefShotsOnTargetPct: number | null = null;
    let fbrefGoalsVsXg: number | null = null;
    try {
      const teamResult = await db.select({ name: teams.name }).from(teams).where(eq(teams.id, teamId)).limit(1);
      const teamName = teamResult[0]?.name ?? "";
      const { getFBrefTeamStats } = await import('./fbref');
      const fbref = await getFBrefTeamStats(teamName, 'EPL');
      if (fbref) {
        fbrefNpxGPer90 = fbref.npxGPer90;
        fbrefNpxGAPer90 = fbref.npxGAPer90;
        fbrefPpda = fbref.ppda;
        fbrefPressingIntensity = fbref.pressingIntensity;
        fbrefPressureSuccessRate = fbref.pressureSuccessRate;
        fbrefShotsOnTargetPct = fbref.shotsOnTargetPct;
        fbrefGoalsVsXg = fbref.goalsVsXg;
      }
    } catch {
      // FBref data optional — do not fail the whole pattern calculation
    }

    // Fetch Transfermarkt transfer context for this EPL team
    let squadMarketValueEur: number | null = null;
    let topPlayerValueEur: number | null = null;
    let transferDisruptionScore: number | null = null;
    let netSpendEur: number | null = null;
    let recentSigningsCount: number | null = null;
    let recentDeparturesCount: number | null = null;
    try {
      const { getTeamTransferContext } = await import('./transfermarkt');
      const xfer = await getTeamTransferContext(teamId);
      if (xfer) {
        squadMarketValueEur = xfer.squadMarketValueEur ?? null;
        topPlayerValueEur = xfer.topPlayerValueEur ?? null;
        transferDisruptionScore = xfer.transferDisruptionScore ?? null;
        netSpendEur = xfer.netSpend90DaysEur ?? null;
        recentSigningsCount = Array.isArray(xfer.recentSignings) ? (xfer.recentSignings as unknown[]).length : null;
        recentDeparturesCount = Array.isArray(xfer.recentDepartures) ? (xfer.recentDepartures as unknown[]).length : null;
      }
    } catch {
      // Transfer data optional — do not fail pattern calculation
    }

    sportData = {
      cleanSheetsHome,
      cleanSheetsAway,
      bttsRate: totalGames > 0 ? Math.round((bttsCount / totalGames) * 100) : null,
      over2GoalsRate: totalGames > 0 ? Math.round((over2Count / totalGames) * 100) : null,
      fbrefNpxGPer90,
      fbrefNpxGAPer90,
      fbrefPpda,
      fbrefPressingIntensity,
      fbrefPressureSuccessRate,
      fbrefShotsOnTargetPct,
      fbrefGoalsVsXg,
      squadMarketValueEur,
      topPlayerValueEur,
      transferDisruptionScore,
      netSpendEur,
      recentSigningsCount,
      recentDeparturesCount,
      ...weatherPatterns,
    };
  } else if (league === "MLB") {
    const parkFactor = 1.0; // Default; would be overridden with venue lookup once venue stored
    sportData = {
      runsPerGameHome: r1(avg(homeScored)),
      runsPerGameAway: r1(avg(awayScored)),
      parkFactor,
      ...weatherPatterns,
    };
  } else if (league === "NFL") {
    const teamResult = await db
      .select({ name: teams.name })
      .from(teams)
      .where(eq(teams.id, teamId))
      .limit(1);
    const teamName = teamResult[0]?.name ?? "";
    sportData = {
      ptsForHome: r1(avg(homeScored)),
      ptsForAway: r1(avg(awayScored)),
      isDomeTeam: NFL_DOME_TEAMS.has(teamName),
      ...weatherPatterns,
    };
  } else if (league === "AFL") {
    // Base metrics derived from DB match rows (same approach as NBA/NFL)
    const winRateHome = homeScored.length > 0
      ? Math.round(matchRows.filter(r => r.wasHome && r.teamScore > r.oppScore).length / homeScored.length * 100)
      : null;
    const winRateAway = awayScored.length > 0
      ? Math.round(matchRows.filter(r => !r.wasHome && r.teamScore > r.oppScore).length / awayScored.length * 100)
      : null;
    const winMargins = matchRows.filter(r => r.teamScore > r.oppScore).map(r => r.teamScore - r.oppScore);
    const lossMargins = matchRows.filter(r => r.teamScore < r.oppScore).map(r => r.oppScore - r.teamScore);
    const blowoutWins = winMargins.filter(m => m >= 30).length;
    const blowoutRate = winMargins.length > 0 ? Math.round(blowoutWins / winMargins.length * 100) : null;

    // AFL-specific enrichment from afltables (player stats, quarter data, venue/crowd patterns)
    let aflTablesData: Record<string, unknown> = {};

    try {
      const teamResult = await db.select({ name: teams.name }).from(teams).where(eq(teams.id, teamId)).limit(1);
      const teamName = teamResult[0]?.name ?? "";
      const currentYear = new Date().getFullYear();

      const {
        getTeamSlug,
        getAFLTeamGames: aflGetGames,
        getAFLTeamPlayerSeasonStats,
        getAFLGamePlayerStats,
      } = await import('./afltables');

      const slug = getTeamSlug(teamName);
      if (slug && teamName) {
        // ── 1. Season game list: venue win rate + crowd correlation ────────────
        const games = await aflGetGames(slug, currentYear);
        const completedGames = games.filter(g => g.result !== null);

        if (completedGames.length >= 3) {
          const homeGamesAfl = completedGames.filter(g => g.isHome);
          const homeWinsAfl = homeGamesAfl.filter(g => g.result === 'W').length;
          aflTablesData.venueWinRate = homeGamesAfl.length > 0
            ? Math.round(homeWinsAfl / homeGamesAfl.length * 100)
            : null;
          aflTablesData.aflGamesTracked = completedGames.length;

          // Crowd split: high-crowd vs low-crowd scoring average
          const crowdGames = completedGames.filter(g => g.crowd !== null && g.crowd! > 0);
          if (crowdGames.length >= 4) {
            const avgCrowdVal = crowdGames.reduce((s, g) => s + g.crowd!, 0) / crowdGames.length;
            const hiScores = crowdGames.filter(g => g.crowd! > avgCrowdVal).map(g => g.ourFinalScore ?? 0);
            const loScores = crowdGames.filter(g => g.crowd! <= avgCrowdVal).map(g => g.ourFinalScore ?? 0);
            if (hiScores.length > 0) {
              aflTablesData.highCrowdAvgScore = Math.round(hiScores.reduce((a, b) => a + b, 0) / hiScores.length);
            }
            if (loScores.length > 0) {
              aflTablesData.lowCrowdAvgScore = Math.round(loScores.reduce((a, b) => a + b, 0) / loScores.length);
            }
          }
        }

        // ── 2. Player impact score (top-5 contributors, normalised 0–100) ─────
        // Formula: disposals×0.3 + goals×2.5 + marks×0.4 + tackles×0.5
        // This matches the afltables player season averages already computed.
        const playerStats = await getAFLTeamPlayerSeasonStats(teamName, currentYear, 8);
        if (playerStats.length >= 3) {
          const rawScores = playerStats.map(
            p => p.avgDisposals * 0.3 + p.avgGoals * 2.5 + p.avgMarks * 0.4 + p.avgTackles * 0.5
          );
          const top5Raw = [...rawScores].sort((a, b) => b - a).slice(0, 5);
          const rawImpact = top5Raw.reduce((s, v) => s + v, 0) / top5Raw.length;

          // Normalise against AFL realistic range:
          //   Low  ~10 pt (avg disposals~22, goals~0.5, marks~3, tackles~3)
          //   High ~28 pt (elite: disposals~35, goals~4, marks~9, tackles~9)
          const AFL_IMPACT_MIN = 10.0;
          const AFL_IMPACT_MAX = 28.0;
          aflTablesData.playerImpactScore = Math.round(
            Math.max(0, Math.min(100, (rawImpact - AFL_IMPACT_MIN) / (AFL_IMPACT_MAX - AFL_IMPACT_MIN) * 100))
          );
          aflTablesData.playerImpactRaw = parseFloat(rawImpact.toFixed(2));
        }

        // ── 3. Quarter bias from recent game stats pages (last 4 games) ────────
        // quarterBias: Q4-avg-diff minus Q1-avg-diff (positive = Q4 "closer", negative = Q1 "starter")
        const gamesWithUrl = completedGames.filter(g => g.gameUrl !== null).slice(-4);
        if (gamesWithUrl.length >= 2) {
          const qDiffs: [number[], number[], number[], number[]] = [[], [], [], []];

          for (const game of gamesWithUrl) {
            try {
              const stats = await getAFLGamePlayerStats(game.gameUrl!);
              if (!stats) continue;
              for (let q = 0; q < 4; q++) {
                const ourQ = game.isHome ? (stats.quarters.home[q] ?? 0) : (stats.quarters.away[q] ?? 0);
                const oppQ = game.isHome ? (stats.quarters.away[q] ?? 0) : (stats.quarters.home[q] ?? 0);
                if (ourQ > 0 || oppQ > 0) {
                  qDiffs[q].push(ourQ - oppQ);
                }
              }
            } catch {
              // Skip individual game fetch failures — non-fatal
            }
          }

          const qAvgs = qDiffs.map(diffs =>
            diffs.length > 0
              ? parseFloat((diffs.reduce((a, b) => a + b, 0) / diffs.length).toFixed(1))
              : null
          );

          const validAvgs = qAvgs.filter((v): v is number => v !== null);
          if (validAvgs.length >= 2) {
            const q1 = qAvgs[0] ?? 0;
            const q4 = qAvgs[3] ?? 0;
            aflTablesData.quarterBias = parseFloat((q4 - q1).toFixed(1));
            aflTablesData.quarterAvgDiffs = qAvgs;
            const maxDiff = Math.max(...validAvgs);
            aflTablesData.dominantQuarter = qAvgs.findIndex(v => v === maxDiff) + 1;
            aflTablesData.quarterDataGames = gamesWithUrl.length;
          }
        }
      }
    } catch (aflErr) {
      console.warn(`[TEAM-PATTERNS] AFL afltables enrichment skipped for ${teamId}:`, aflErr);
    }

    // AFL score variance: std dev of points scored across ALL games (home + away).
    // Captures how consistently/unpredictably a team scores — used by analytics engine
    // alongside sigma calibration. Distinct from the league-level sigma (38 pts).
    const allScoredAfl = [...homeScored, ...awayScored];
    const scoreVarianceAfl = r1(stddev(allScoredAfl));

    sportData = {
      avgScoreHome: r1(avg(homeScored)),
      avgScoreAway: r1(avg(awayScored)),
      avgAllowedHome: r1(avg(homeAllowed)),
      avgAllowedAway: r1(avg(awayAllowed)),
      // avgMarginHome/Away: avg margin IN HOME/AWAY games (positive = winning by that margin)
      avgMarginHome,
      avgMarginAway,
      homeGames: homeScored.length,
      awayGames: awayScored.length,
      winRateHome,
      winRateAway,
      // avgMarginWin/Loss: avg margin across ALL wins/losses regardless of venue
      avgMarginWin: r1(avg(winMargins)),
      avgMarginLoss: r1(avg(lossMargins)),
      blowoutRate,
      // scoreVarianceAfl: std dev of points scored (all games). Reflects scoring consistency.
      scoreVarianceAfl,
      ...aflTablesData,
      ...weatherPatterns,
    };
  } else if (league === "NRL") {
    // ── NRL: B2B detection (games within 7 days) ──────────────────────────────
    let b2bWins = 0, b2bLosses = 0;
    const b2bScores: number[] = [];
    const b2bMargins: number[] = [];
    for (let i = 1; i < matchRows.length; i++) {
      const daysBetween =
        (new Date(matchRows[i].startTime).getTime() - new Date(matchRows[i - 1].startTime).getTime()) / 86_400_000;
      if (daysBetween <= 7) {
        const row = matchRows[i];
        b2bScores.push(row.teamScore);
        const margin = row.teamScore - row.oppScore;
        b2bMargins.push(margin);
        if (row.teamScore > row.oppScore) b2bWins++;
        else if (row.teamScore < row.oppScore) b2bLosses++;
      }
    }

    // ── NRL: State of Origin period (May–July) ────────────────────────────────
    // Matches played May-July are flagged — representative call-ups disrupt NRL squads
    const originMatches = matchRows.filter(r => {
      const month = new Date(r.startTime).getMonth() + 1; // 1-12
      return month >= 5 && month <= 7;
    });
    const originWins = originMatches.filter(r => r.teamScore > r.oppScore).length;
    const originGames = originMatches.length;
    const originWinRate = originGames >= 3
      ? Math.round(originWins / originGames * 100)
      : null;
    // isCurrentOriginWindow: true if today's date falls in the Origin window (May–July).
    // This is the live fixture-context flag used by the analytics engine to apply an
    // in-season disruption penalty. Named explicitly so consumers know it is a NOW flag.
    const isCurrentOriginWindow = new Date().getMonth() + 1 >= 5 && new Date().getMonth() + 1 <= 7;
    // Keep originPeriod as alias so existing API consumers are not broken
    const originPeriod = isCurrentOriginWindow;

    // ── NRL: Derby (rivalry) detection ────────────────────────────────────────
    // 5 canonical NRL derbies by opponent pair (symmetric — either team can be home)
    const NRL_DERBIES: Array<[string, string]> = [
      ['Melbourne Storm',                   'Brisbane Broncos'],
      ['Sydney Roosters',                    'South Sydney Rabbitohs'],
      ['Penrith Panthers',                   'Parramatta Eels'],
      ['Canterbury-Bankstown Bulldogs',     'South Sydney Rabbitohs'],
      ['North Queensland Cowboys',          'Brisbane Broncos'],
    ];

    // Get this team's name to check which derbies apply
    let teamNameNrl = "";
    try {
      const nameRow = await db.select({ name: teams.name }).from(teams).where(eq(teams.id, teamId)).limit(1);
      teamNameNrl = nameRow[0]?.name ?? "";
    } catch { /* non-fatal */ }

    // Opponent names for derby games this team is involved in
    const rivalTeamNames = NRL_DERBIES
      .filter(([a, b]) => a === teamNameNrl || b === teamNameNrl)
      .map(([a, b]) => a === teamNameNrl ? b : a);

    let derbyWins = 0, derbyLosses = 0;
    const derbyMargins: number[] = [];
    if (rivalTeamNames.length > 0) {
      // Find matches against rivals using the opponents table join via match rows
      const rivalRows = await db.execute(sql`
        SELECT
          CASE WHEN m.home_team_id = ${teamId} THEN m.score_home ELSE m.score_away END AS "teamScore",
          CASE WHEN m.home_team_id = ${teamId} THEN m.score_away ELSE m.score_home END AS "oppScore"
        FROM matches m
        JOIN teams opp ON opp.id = CASE WHEN m.home_team_id = ${teamId} THEN m.away_team_id ELSE m.home_team_id END
        WHERE (m.home_team_id = ${teamId} OR m.away_team_id = ${teamId})
          AND m.status = 'FINAL'
          AND opp.name = ANY(${sql.raw(`ARRAY[${rivalTeamNames.map(n => `'${n.replace(/'/g, "''")}'`).join(",")}]::text[]`)})
          AND (m.score_home > 0 OR m.score_away > 0)
      `);
      for (const r of rivalRows.rows as Array<{ teamScore: number; oppScore: number }>) {
        if (r.teamScore > r.oppScore) derbyWins++;
        else if (r.teamScore < r.oppScore) derbyLosses++;
        derbyMargins.push(r.teamScore - r.oppScore);
      }
    }

    // ── NRL: Home/away win rates and margin splits ────────────────────────────
    const nrlWinRateHome = homeScored.length > 0
      ? Math.round(matchRows.filter(r => r.wasHome && r.teamScore > r.oppScore).length / homeScored.length * 100)
      : null;
    const nrlWinRateAway = awayScored.length > 0
      ? Math.round(matchRows.filter(r => !r.wasHome && r.teamScore > r.oppScore).length / awayScored.length * 100)
      : null;
    const nrlWinMargins = matchRows.filter(r => r.teamScore > r.oppScore).map(r => r.teamScore - r.oppScore);
    const nrlLossMargins = matchRows.filter(r => r.teamScore < r.oppScore).map(r => r.oppScore - r.teamScore);

    // ── NRL: Current short-rest flag ──────────────────────────────────────────
    // If the team's most recent FINAL game was within 7 days of now, the team is
    // on short rest for their next fixture. This is the current-game context flag
    // consumed by the analytics engine — distinct from the historical b2bGames aggregate.
    const mostRecentGameDate = matchRows.length > 0
      ? new Date(matchRows[matchRows.length - 1].startTime)
      : null;
    const daysSinceLastGame = mostRecentGameDate
      ? (Date.now() - mostRecentGameDate.getTime()) / 86_400_000
      : null;
    const isCurrentB2b = daysSinceLastGame !== null && daysSinceLastGame <= 7;

    sportData = {
      // Back-to-back record (games within 7 days of previous game)
      b2bWins,
      b2bLosses,
      b2bGames: b2bWins + b2bLosses,
      b2bAvgMargin: r1(avg(b2bMargins)),
      b2bAvgScore: r1(avg(b2bScores)),
      // isCurrentB2b: true if this team's last game was ≤ 7 days ago (short-rest flag for current fixture)
      isCurrentB2b,
      // State of Origin disruption flag (May-July round matches)
      originPeriod,               // backward-compat alias
      isCurrentOriginWindow,      // explicit current-window flag consumed by analytics engine
      originWinRate,              // win rate during Origin-period games
      originGamesTracked: originGames,
      // Derby (rivalry) record
      derbyRecord: {
        wins: derbyWins,
        losses: derbyLosses,
        avgMargin: r1(avg(derbyMargins)),
        gamesTracked: derbyWins + derbyLosses,
        rivalTeams: rivalTeamNames,
      },
      // Home/away splits
      winRateHome: nrlWinRateHome,
      winRateAway: nrlWinRateAway,
      avgMarginWin: r1(avg(nrlWinMargins)),
      avgMarginLoss: r1(avg(nrlLossMargins)),
      avgScoreHome: r1(avg(homeScored)),
      avgScoreAway: r1(avg(awayScored)),
      avgAllowedHome: r1(avg(homeAllowed)),
      avgAllowedAway: r1(avg(awayAllowed)),
      nrlGamesTracked: matchRows.length,
    };
  } else if (league === "NHL") {
    let b2bWins = 0, b2bLosses = 0;
    const b2bScores: number[] = [];
    for (let i = 1; i < matchRows.length; i++) {
      const daysBetween =
        (new Date(matchRows[i].startTime).getTime() - new Date(matchRows[i - 1].startTime).getTime()) / 86_400_000;
      if (daysBetween < 2) {
        const row = matchRows[i];
        b2bScores.push(row.teamScore);
        if (row.teamScore > row.oppScore) b2bWins++;
        else if (row.teamScore < row.oppScore) b2bLosses++;
      }
    }

    // ── NHL: Player impact scoring (last 10 completed games) ──────────────────
    // Weighted contribution: goals×3 + assists×1.5 + plusMinus×1.0 for top-6 skaters.
    // Normalised to 0–100 (raw score / theoretical max of ~30 pts per game × 0.1).
    let nhlPlayerImpactScore: number | null = null;
    let nhlPlayerImpactRaw: number | null = null;
    try {
      // Pull the last 10 FINAL games for this team from the DB (need externalId + home/away)
      const last10Games = await db.execute(sql`
        SELECT
          m.external_id AS "externalId",
          CASE WHEN m.home_team_id = ${teamId} THEN 'home' ELSE 'away' END AS "side",
          CASE WHEN m.home_team_id = ${teamId} THEN t_away.name ELSE t_home.name END AS "opponentName"
        FROM matches m
        JOIN teams t_home ON t_home.id = m.home_team_id
        JOIN teams t_away ON t_away.id = m.away_team_id
        WHERE (m.home_team_id = ${teamId} OR m.away_team_id = ${teamId})
          AND m.status = 'FINAL'
          AND m.league = 'NHL'
          AND m.external_id IS NOT NULL
        ORDER BY m.start_time DESC
        LIMIT 10
      `);

      if (last10Games.rows.length >= 3) {
        let totalImpact = 0;
        let gamesWithData = 0;

        for (const row of last10Games.rows as Array<{ externalId: string; side: string }>) {
          try {
            const data = await fetchNHLBoxscoreRaw(row.externalId);
            if (!data?.playerByGameStats) continue;

            const teamSection = row.side === 'home'
              ? data.playerByGameStats.homeTeam
              : data.playerByGameStats.awayTeam;
            if (!teamSection) continue;

            // Collect skater stats (forwards + defense; exclude goalies)
            const skaters: Array<{ goals: number; assists: number; plusMinus: number }> = [];
            for (const player of [...(teamSection.forwards ?? []), ...(teamSection.defense ?? [])]) {
              skaters.push({
                goals: typeof player.goals === 'number' ? player.goals : 0,
                assists: typeof player.assists === 'number' ? player.assists : 0,
                plusMinus: typeof player.plusMinus === 'number' ? player.plusMinus : 0,
              });
            }

            if (skaters.length === 0) continue;

            // Score each skater: goals×3 + assists×1.5 + plusMinus×1.0
            const scored = skaters
              .map(s => s.goals * 3 + s.assists * 1.5 + s.plusMinus * 1.0)
              .sort((a, b) => b - a);

            // Top-6 contribution (or all if fewer)
            const top6 = scored.slice(0, 6);
            const gameImpact = top6.reduce((s, v) => s + v, 0);
            totalImpact += gameImpact;
            gamesWithData++;
          } catch {
            // Non-fatal: skip individual game fetch failure
          }
        }

        if (gamesWithData >= 3) {
          const avgImpact = totalImpact / gamesWithData;
          nhlPlayerImpactRaw = r1(avgImpact);
          // Theoretical max: 6 skaters × (3goals×3 + 3assists×1.5 + 6plusMinus×1) = 6×(9+4.5+6) ≈ 117
          // Practical top tier is ~20-30; normalise to 0-100 with divisor 30
          nhlPlayerImpactScore = Math.max(0, Math.min(100, Math.round(avgImpact / 30 * 100)));
        }
      }
    } catch (nhlImpactErr) {
      console.warn(`[TEAM-PATTERNS] NHL player impact fetch failed for ${teamId} (non-fatal):`, nhlImpactErr);
    }

    sportData = {
      b2bWins,
      b2bLosses,
      b2bAvgScore: r1(avg(b2bScores)),
      avgGoalsHome: r1(avg(homeScored)),
      avgGoalsAway: r1(avg(awayScored)),
      avgAllowedHome: r1(avg(homeAllowed)),
      avgAllowedAway: r1(avg(awayAllowed)),
      playerImpactScore: nhlPlayerImpactScore,
      playerImpactRaw: nhlPlayerImpactRaw,
    };
  }

  // ── Upsert into team_betting_patterns ──────────────────────────────────────
  // Delete existing row then insert fresh (simpler than ON CONFLICT with arrays)
  await db.execute(sql`DELETE FROM team_betting_patterns WHERE team_id = ${teamId}`);

  await db.execute(sql`
    INSERT INTO team_betting_patterns (
      team_id, league, computed_at,
      ats_wins, ats_losses, ats_pushes,
      ats_home_wins, ats_home_losses, ats_away_wins, ats_away_losses,
      score_predictions_total, score_validated_count,
      score_pattern_confidence, avg_score_error,
      avg_scored_home, avg_scored_away,
      avg_allowed_home, avg_allowed_away,
      avg_margin_home, avg_margin_away,
      score_std_dev,
      avg_score_1day_rest, avg_score_2_3day_rest, avg_score_4plus_rest,
      avg_score_vs_elite, avg_score_vs_strong, avg_score_vs_average, avg_score_vs_weak,
      last10_scored, last10_allowed, last10_results, last5_avg_scored,
      avg_score_full_roster, avg_score_key_out, key_player_absence_games,
      sport_data
    ) VALUES (
      ${teamId}, ${league}, NOW(),
      ${atsWins}, ${atsLosses}, ${atsPushes},
      ${atsHomeWins}, ${atsHomeLosses}, ${atsAwayWins}, ${atsAwayLosses},
      ${scorePredictionsTotal}, ${scoreValidatedCount},
      ${scorePatternConfidence}, ${avgScoreError},
      ${avgScoredHome}, ${avgScoredAway},
      ${avgAllowedHome}, ${avgAllowedAway},
      ${avgMarginHome}, ${avgMarginAway},
      ${scoreStdDev},
      ${avgScore1DayRest}, ${avgScore2_3DayRest}, ${avgScore4PlusRest},
      ${avgScoreVsElite}, ${avgScoreVsStrong}, ${avgScoreVsAverage}, ${avgScoreVsWeak},
      ${last10Scored.length > 0
        ? sql`${sql.raw(`ARRAY[${last10Scored.join(",")}]::real[]`)}`
        : sql`ARRAY[]::real[]`},
      ${last10Allowed.length > 0
        ? sql`${sql.raw(`ARRAY[${last10Allowed.join(",")}]::real[]`)}`
        : sql`ARRAY[]::real[]`},
      ${last10Results.length > 0
        ? sql`${sql.raw(`ARRAY[${last10Results.map(r => `'${r}'`).join(",")}]::varchar[]`)}`
        : sql`ARRAY[]::varchar[]`},
      ${last5AvgScored},
      ${avgScoreFullRoster}, ${avgScoreKeyOut}, ${keyPlayerAbsenceGames},
      ${JSON.stringify(sportData)}::jsonb
    )
  `);
}

// ── Run for all active teams ──────────────────────────────────────────────────

export async function computeAllTeamPatterns(): Promise<void> {
  console.log("[TEAM-PATTERNS] Starting daily pattern computation for all teams...");

  const allTeams = await db
    .select({ id: teams.id, name: teams.name, league: teams.league })
    .from(teams);

  let processed = 0;
  let failed = 0;

  for (const team of allTeams) {
    if (!team.league) continue;
    try {
      await computeTeamPatterns(team.id, team.league);
      processed++;
    } catch (err) {
      console.error(`[TEAM-PATTERNS] Failed for ${team.name} (${team.league}):`, err);
      failed++;
    }
  }

  console.log(`[TEAM-PATTERNS] Complete: ${processed} teams processed, ${failed} failed.`);
}

// ── Pattern confidence lookup for O/U prediction ────────────────────────────

/**
 * Returns pattern confidence (0-100) for a given team, or null if no data.
 * Used by the spread prediction service to determine OVER/UNDER picks.
 */
export async function getTeamPatternConfidence(teamId: string): Promise<number | null> {
  const result = await db.execute(sql`
    SELECT score_pattern_confidence
    FROM team_betting_patterns
    WHERE team_id = ${teamId}
    LIMIT 1
  `);
  if (result.rows.length === 0) return null;
  const val = (result.rows[0] as any).score_pattern_confidence;
  return val != null ? parseFloat(val) : null;
}

/**
 * Returns combined O/U pick for a matchup based on pattern confidence.
 * >= 51% → OVER, < 51% → UNDER, null if insufficient data.
 */
export async function getPatternOUPick(
  homeTeamId: string,
  awayTeamId: string
): Promise<{ pick: "OVER" | "UNDER" | null; confidence: number | null }> {
  const [homeConf, awayConf] = await Promise.all([
    getTeamPatternConfidence(homeTeamId),
    getTeamPatternConfidence(awayTeamId),
  ]);

  if (homeConf === null && awayConf === null) {
    return { pick: null, confidence: null };
  }

  const values = [homeConf, awayConf].filter((v): v is number => v !== null);
  const combined = values.reduce((a, b) => a + b, 0) / values.length;
  const rounded = Math.round(combined);

  return {
    pick: rounded >= 51 ? "OVER" : "UNDER",
    confidence: rounded,
  };
}

/**
 * Fetch the latest stored pattern row for a team (by team name lookup).
 */
export async function getTeamBettingPatternsByName(
  teamName: string,
  league?: string
): Promise<Record<string, unknown> | null> {
  const result = league
    ? await db.execute(sql`
        SELECT tbp.*
        FROM team_betting_patterns tbp
        JOIN teams t ON t.id = tbp.team_id
        WHERE t.name ILIKE ${teamName}
          AND t.league = ${league}
        LIMIT 1
      `)
    : await db.execute(sql`
        SELECT tbp.*
        FROM team_betting_patterns tbp
        JOIN teams t ON t.id = tbp.team_id
        WHERE t.name ILIKE ${teamName}
        LIMIT 1
      `);
  if (result.rows.length === 0) return null;
  // Raw SQL returns snake_case column names; convert to camelCase so callers
  // (and the JSON API response) match the rest of the codebase / UI.
  const row = result.rows[0] as Record<string, unknown>;
  const camel: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const ck = k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
    camel[ck] = v;
  }
  return camel;
}
