import { db } from "../db";
import { spreadPredictions, scorePredictions, matches, teams, playerImpact, teamScoreBias, scoreProjectionMetricsDaily, staffMatchIntel, teamBettingPatterns, teamEloDaily, type SpreadPrediction } from "@shared/schema";
import { eq, desc, isNull, sql, or, and, ilike, inArray } from "drizzle-orm";
import { getPatternOUPick } from "./team-pattern-calculator";
import { fetchMatchWeather, getStoredWeather, applyWeatherToProjection, getVenueParkFactor } from "./weather-service";
import { calculateTeamMetrics } from "./ml/player-stats-aggregator";
import { getNBARecentMatches } from "./espn-team-stats";
import { getESPNInjuries, type InjuryReport } from "./espn-injuries";
import { getOddsForMatch } from "./odds-api";

const MODEL_VERSION = "1.7"; // +ESPN full-season recency-weighted blend for NBA (65% ESPN / 35% DB)

// ============================================================================
// LEAGUE DEFENSE CACHE
// Pre-computes each team's average points allowed per game for opponent quality adj
// ============================================================================

interface LeagueDefenseMap { [teamId: string]: number }
const leagueDefenseCache: Record<string, { data: LeagueDefenseMap; leagueAvg: number; ts: number }> = {};
const DEFENSE_CACHE_TTL = 3600_000; // 1 hour

async function getLeagueTeamDefenses(league: string): Promise<{ map: LeagueDefenseMap; leagueAvg: number }> {
  const now = Date.now();
  if (leagueDefenseCache[league] && now - leagueDefenseCache[league].ts < DEFENSE_CACHE_TTL) {
    return { map: leagueDefenseCache[league].data, leagueAvg: leagueDefenseCache[league].leagueAvg };
  }
  try {
    const rows = await db.execute(sql`
      SELECT team_id,
             AVG(pts_allowed)::float AS avg_allowed,
             COUNT(*)::int           AS games
      FROM (
        SELECT home_team_id AS team_id, score_away::float AS pts_allowed
          FROM matches
         WHERE status = 'FINAL' AND league = ${league}
           AND score_home IS NOT NULL AND score_away IS NOT NULL
        UNION ALL
        SELECT away_team_id AS team_id, score_home::float AS pts_allowed
          FROM matches
         WHERE status = 'FINAL' AND league = ${league}
           AND score_home IS NOT NULL AND score_away IS NOT NULL
      ) t
      GROUP BY team_id
      HAVING COUNT(*) >= 3
    `);
    const defMap: LeagueDefenseMap = {};
    let total = 0; let count = 0;
    for (const row of rows.rows as any[]) {
      const avg = parseFloat(row.avg_allowed);
      defMap[row.team_id] = avg;
      total += avg; count++;
    }
    const leagueAvg = count > 0 ? total / count : LEAGUE_DEFAULTS[league]?.avgScore ?? 112;
    leagueDefenseCache[league] = { data: defMap, leagueAvg, ts: now };
    return { map: defMap, leagueAvg };
  } catch {
    return { map: {}, leagueAvg: LEAGUE_DEFAULTS[league]?.avgScore ?? 112 };
  }
}

// ============================================================================
// INTERFACES
// ============================================================================

export interface TeamBPM {
  offensiveRating: number;  // Average points scored per game
  defensiveRating: number;  // Average points allowed per game
  netRating: number;        // Offensive - Defensive (box plus/minus)
  gamesPlayed: number;
}

export interface InjuryImpact {
  playerName: string;
  tier: "HIGH" | "MEDIUM" | "LOW";
  netDelta: number;         // Player's net impact per 100
  minutes: number;          // Projected/average minutes
  roleTag?: string;
  status: string;           // OUT, DOUBTFUL, QUESTIONABLE
}

// Type for enriched injury report that matches frontend expectations
export interface EnrichedInjuryReport {
  playerName: string;
  status: string;
  description: string;
  teamName: string;
  returnDate?: string;
  tier?: "HIGH" | "MEDIUM" | "LOW";
  netDelta?: number;
}

// ============================================================================
// TEAM BPM CALCULATION
// ============================================================================

/**
 * Calculate team Box Plus/Minus (net rating) from match history
 * Returns offensive rating, defensive rating, and net rating
 */
export async function calculateTeamBPM(
  teamId: string,
  league: string,
  lastNGames: number = 10
): Promise<TeamBPM> {
  try {
    // Get completed matches with valid scores, ordered by game time (not creation time)
    const completedMatches = await db
      .select({
        homeTeamId: matches.homeTeamId,
        awayTeamId: matches.awayTeamId,
        scoreHome: matches.scoreHome,
        scoreAway: matches.scoreAway,
      })
      .from(matches)
      .where(
        and(
          eq(matches.status, "FINAL"),
          eq(matches.league, league),
          sql`${matches.scoreHome} IS NOT NULL AND ${matches.scoreAway} IS NOT NULL`,
          or(
            eq(matches.homeTeamId, teamId),
            eq(matches.awayTeamId, teamId)
          )
        )
      )
      .orderBy(desc(matches.startTime))
      .limit(lastNGames);

    if (completedMatches.length === 0) {
      return {
        offensiveRating: 0,
        defensiveRating: 0,
        netRating: 0,
        gamesPlayed: 0,
      };
    }

    let totalScored = 0;
    let totalAllowed = 0;

    for (const match of completedMatches) {
      const isHome = match.homeTeamId === teamId;
      totalScored += isHome ? (match.scoreHome || 0) : (match.scoreAway || 0);
      totalAllowed += isHome ? (match.scoreAway || 0) : (match.scoreHome || 0);
    }

    const offensiveRating = totalScored / completedMatches.length;
    const defensiveRating = totalAllowed / completedMatches.length;
    const netRating = offensiveRating - defensiveRating;

    return {
      offensiveRating: Math.round(offensiveRating * 10) / 10,
      defensiveRating: Math.round(defensiveRating * 10) / 10,
      netRating: Math.round(netRating * 10) / 10,
      gamesPlayed: completedMatches.length,
    };
  } catch (error) {
    console.error(`[BPM] Error calculating team BPM for ${teamId}:`, error);
    return {
      offensiveRating: 0,
      defensiveRating: 0,
      netRating: 0,
      gamesPlayed: 0,
    };
  }
}

// ============================================================================
// INJURY IMPACT ANALYSIS
// ============================================================================

/**
 * Analyze injury impact for a list of injured players
 * Looks up each player in playerImpact table and assigns HIGH/MEDIUM/LOW tier
 */
export async function analyzeInjuryImpact(
  injuries: { player: string; team: string; status: string }[],
  teamId: string
): Promise<InjuryImpact[]> {
  const impactAnalysis: InjuryImpact[] = [];

  for (const injury of injuries) {
    try {
      // Look up player in playerImpact table by name and team
      const playerData = await db
        .select()
        .from(playerImpact)
        .where(
          and(
            ilike(playerImpact.playerName, `%${injury.player}%`),
            eq(playerImpact.teamId, teamId)
          )
        )
        .orderBy(desc(playerImpact.gameDate))
        .limit(1);

      if (playerData.length > 0) {
        const player = playerData[0];
        const netDelta = player.impactNetPer100 || 0;
        const minutes = player.projectedMinutes || player.avgMinutesL5 || 0;
        const roleTag = player.roleTag;

        // Determine tier based on impact and minutes
        let tier: "HIGH" | "MEDIUM" | "LOW";
        const absNetDelta = Math.abs(netDelta);

        if (absNetDelta >= 1.5 && minutes >= 28) {
          tier = "HIGH";
        } else if (absNetDelta >= 0.75 && minutes >= 18) {
          tier = "MEDIUM";
        } else {
          tier = "LOW";
        }

        // Starter role bumps up one tier
        if (roleTag && (roleTag.toLowerCase().includes('primary') || roleTag.toLowerCase().includes('starter'))) {
          if (tier === "LOW") tier = "MEDIUM";
          else if (tier === "MEDIUM") tier = "HIGH";
        }

        impactAnalysis.push({
          playerName: injury.player,
          tier,
          netDelta,
          minutes,
          roleTag: roleTag || undefined,
          status: injury.status,
        });
      } else {
        // Player not found - default to LOW impact
        impactAnalysis.push({
          playerName: injury.player,
          tier: "LOW",
          netDelta: 0,
          minutes: 0,
          status: injury.status,
        });
      }
    } catch (error) {
      // On error, add with LOW impact
      impactAnalysis.push({
        playerName: injury.player,
        tier: "LOW",
        netDelta: 0,
        minutes: 0,
        status: injury.status,
      });
    }
  }

  return impactAnalysis;
}

/**
 * Calculate confidence reduction based on injury impacts
 * HIGH = -6, MEDIUM = -3, LOW = -1, floor at 40
 */
function calculateInjuryConfidenceReduction(
  homeInjuries: InjuryImpact[],
  awayInjuries: InjuryImpact[]
): number {
  let reduction = 0;
  
  for (const impact of [...homeInjuries, ...awayInjuries]) {
    // Only count OUT and DOUBTFUL for confidence reduction
    if (impact.status === 'Out' || impact.status === 'Doubtful') {
      if (impact.tier === "HIGH") reduction += 6;
      else if (impact.tier === "MEDIUM") reduction += 3;
      else reduction += 1;
    }
  }
  
  return reduction;
}

// Sport-specific total team minutes per game
const LEAGUE_TEAM_MINUTES: Record<string, number> = {
  NBA: 240,   // 48 min * 5 players
  NFL: 60,    // 60 min game
  EPL: 90,    // 90 min game
  MLB: 27,    // 9 innings * 3 outs (simplified)
};

// Max total injury penalty per team to prevent excessive multi-player stacking
const LEAGUE_INJURY_CAPS: Record<string, number> = {
  NBA: 15,   // pts
  EPL: 2.0,  // goals
  NFL: 14,   // pts
  MLB: 3,    // runs
};

/**
 * Calculate score adjustment based on injury impacts.
 * Per-player cap at 6 pts; team-level aggregate cap prevents 5-player stacking.
 */
function calculateInjuryScoreAdjustment(injuries: InjuryImpact[], league: string = 'NBA'): number {
  let adjustment = 0;
  const teamMinutes = LEAGUE_TEAM_MINUTES[league] || 240;
  
  for (const impact of injuries) {
    if (impact.status === 'Out' || impact.status === 'Doubtful') {
      const playerAdjustment = Math.min(Math.max(impact.netDelta * (impact.minutes / teamMinutes), -6), 6);
      adjustment += playerAdjustment;
    }
  }

  // Apply team-level aggregate cap (prevents excessive penalties for multi-player absences)
  const cap = LEAGUE_INJURY_CAPS[league] ?? 15;
  if (adjustment > cap) {
    console.log(`[INJURY-CAP] ${league} aggregate cap applied: ${adjustment.toFixed(1)} → +${cap}`);
    adjustment = cap;
  } else if (adjustment < -cap) {
    console.log(`[INJURY-CAP] ${league} aggregate cap applied: ${adjustment.toFixed(1)} → -${cap}`);
    adjustment = -cap;
  }

  return adjustment;
}

// ============================================================================
// LEAGUE-LEVEL BASELINE BIAS CORRECTION
// Computes systematic league-wide prediction error from all graded history.
// NBA was averaging -22 pts per game (under-predicting by 22 pts total).
// This correction applies a dampened league-wide lift before per-team corrections.
// ============================================================================

const leagueBiasCache: Record<string, { totalBias: number; n: number; ts: number }> = {};
const LEAGUE_BIAS_CACHE_TTL = 3_600_000; // 1 hour

async function getLeagueBiasCorrection(league: string): Promise<{ totalBias: number; sampleSize: number }> {
  const now = Date.now();
  if (leagueBiasCache[league] && now - leagueBiasCache[league].ts < LEAGUE_BIAS_CACHE_TTL) {
    return { totalBias: leagueBiasCache[league].totalBias, sampleSize: leagueBiasCache[league].n };
  }

  try {
    // Exclude predictions where the predicted scale was clearly wrong
    // (e.g. early NHL predictions that used NBA-level score defaults).
    // A prediction is excluded when predicted_total > 5x the actual total,
    // which catches cross-sport default fallbacks without filtering valid outlier games.
    const result = await db.execute(sql`
      SELECT
        AVG(
          (predicted_total - (actual_home_score + actual_away_score))
        )::float AS avg_total_bias,
        COUNT(*)::int AS n
      FROM spread_predictions
      WHERE spread_result IS NOT NULL
        AND actual_home_score IS NOT NULL
        AND actual_away_score IS NOT NULL
        AND league = ${league}
        AND (actual_home_score + actual_away_score) > 0
        AND predicted_total <= (actual_home_score + actual_away_score) * 5
    `);

    const row = (result.rows as any[])[0];
    const n = parseInt(row?.n ?? '0');
    if (n < 5) return { totalBias: 0, sampleSize: 0 };

    const bias = parseFloat(row.avg_total_bias) || 0;
    leagueBiasCache[league] = { totalBias: bias, n, ts: now };
    console.log(`[LEAGUE-BIAS] ${league}: avg total bias=${bias.toFixed(2)} (n=${n}) — positive=over-predict, negative=under-predict`);
    return { totalBias: bias, sampleSize: n };
  } catch {
    return { totalBias: 0, sampleSize: 0 };
  }
}

const LEAGUE_DEFAULTS: Record<string, { avgScore: number; minGames: number }> = {
  NBA: { avgScore: 112, minGames: 3 },
  EPL: { avgScore: 1.5,  minGames: 3 },
  NFL: { avgScore: 23,   minGames: 2 },
  MLB: { avgScore: 4.5,  minGames: 3 },
  AFL: { avgScore: 85,   minGames: 3 },
  NHL: { avgScore: 3.0,  minGames: 3 }, // NHL teams average ~3 goals per game
  NRL: { avgScore: 22,   minGames: 3 }, // NRL teams average ~22 points per game
};

// Minimum projected score per team (floor applied after all bias corrections)
const LEAGUE_MIN_SCORE: Record<string, number> = {
  NBA: 70,
  EPL: 0.3,
  NFL: 7,
  MLB: 1,
  AFL: 40,
  NHL: 0.5,  // minimum half a goal per team
  NRL: 6,
};

const HOME_COURT_ADVANTAGE: Record<string, number> = {
  NBA: 2.5,
  EPL: 0.3,
  NFL: 2.5,
  MLB: 0.3,
  AFL: 4.0, // used as fallback; real value comes from getAFLSpreadHomeAdvantage()
  NHL: 0.2, // small home ice advantage in goals
  NRL: 3.0, // typical home ground advantage in rugby league
};

// ── AFL Venue-Aware Home Advantage (mirrors prediction-engine.ts logic) ──────
const AFL_SPREAD_VENUE_MAP: Array<{ keywords: string[]; pts: number }> = [
  { keywords: ['optus stadium', 'domain stadium', 'subiaco', 'west australian', 'perth stadium'], pts: 8 },
  { keywords: ['mcg', 'melbourne cricket ground'], pts: 6 },
  { keywords: ['marvel stadium', 'docklands', 'etihad stadium', 'colonial stadium'], pts: 4 },
  { keywords: ['adelaide oval'], pts: 5 },
  { keywords: ['gabba', 'brisbane cricket ground', 'the gabba'], pts: 5 },
  { keywords: ['scg', 'sydney cricket ground'], pts: 5 },
  { keywords: ['utas stadium', 'york park', 'university of tasmania'], pts: 5 },
  { keywords: ['cazalys stadium', 'cairns'], pts: 0 },
  { keywords: ['tio stadium', 'marrara', 'darwin'], pts: 0 },
  { keywords: ['jiangwan', 'china', 'shanghai'], pts: 0 },
  { keywords: ['heritage bank stadium', 'people first stadium', 'carrara', 'gold coast stadium'], pts: 5 },
  { keywords: ['blundstone arena', 'bellerive'], pts: 5 },
  { keywords: ['mars stadium', 'ballarat'], pts: 4 },
  { keywords: ['manuka oval', 'canberra'], pts: 4 },
  { keywords: ['traeger park', 'alice springs'], pts: 0 },
  { keywords: ['norwood oval', 'richmond oval', 'princes park'], pts: 3 },
];

function getAFLSpreadHomeAdvantage(venue?: string | null): number {
  if (!venue) return 4;
  const v = venue.toLowerCase();
  for (const entry of AFL_SPREAD_VENUE_MAP) {
    if (entry.keywords.some(kw => v.includes(kw))) return entry.pts;
  }
  return 4;
}

/**
 * Calculate team's average score from completed matches in our database.
 * Supports home/away splits and opponent-strength-adjusted scoring.
 * 
 * @param venue 'home' | 'away' | 'all' - filter by venue (default 'all')
 */
async function getTeamAverageScore(
  teamId: string,
  league: string,
  lastNGames: number = 10,
  venue: 'home' | 'away' | 'all' = 'all'
): Promise<{ avgScored: number; avgAllowed: number; gamesFound: number; form: string[]; qualityAdjustedScored: number }> {
  const defaults = LEAGUE_DEFAULTS[league] || LEAGUE_DEFAULTS.NBA;
  const fallback = { avgScored: defaults.avgScore, avgAllowed: defaults.avgScore, gamesFound: 0, form: [], qualityAdjustedScored: defaults.avgScore };
  
  try {
    // Build venue-specific filter
    const venueFilter =
      venue === 'home' ? eq(matches.homeTeamId, teamId) :
      venue === 'away' ? eq(matches.awayTeamId, teamId) :
      or(eq(matches.homeTeamId, teamId), eq(matches.awayTeamId, teamId));

    const completedMatches = await db
      .select({
        homeTeamId: matches.homeTeamId,
        awayTeamId: matches.awayTeamId,
        scoreHome: matches.scoreHome,
        scoreAway: matches.scoreAway,
      })
      .from(matches)
      .where(
        and(
          eq(matches.status, "FINAL"),
          eq(matches.league, league),
          sql`${matches.scoreHome} IS NOT NULL AND ${matches.scoreAway} IS NOT NULL`,
          venueFilter
        )
      )
      .orderBy(desc(matches.startTime))
      .limit(lastNGames);

    if (completedMatches.length === 0) {
      return fallback;
    }

    // Fetch league defense map for opponent quality weighting
    const { map: defMap, leagueAvg } = await getLeagueTeamDefenses(league);

    let totalScored = 0;
    let totalAllowed = 0;
    let totalQualityWeight = 0;
    let totalQualityScored = 0;
    const form: string[] = [];

    for (const match of completedMatches) {
      const isHome = match.homeTeamId === teamId;
      const scored = isHome ? (match.scoreHome ?? 0) : (match.scoreAway ?? 0);
      const allowed = isHome ? (match.scoreAway ?? 0) : (match.scoreHome ?? 0);
      const opponentId = isHome ? match.awayTeamId : match.homeTeamId;

      totalScored += scored;
      totalAllowed += allowed;
      form.push(scored > allowed ? 'W' : scored < allowed ? 'L' : 'D');

      // Opponent quality adjustment: scale scored by (leagueAvg / opponentAvgAllowed)
      // Good opponent (low avg allowed) → up-weight; weak opponent → down-weight
      // Cap at ±20% to avoid extreme outliers
      const oppDef = defMap[opponentId] ?? leagueAvg;
      const qualityFactor = oppDef > 0 ? Math.max(0.80, Math.min(1.20, leagueAvg / oppDef)) : 1.0;
      totalQualityScored += scored * qualityFactor;
      totalQualityWeight += 1;
    }

    const n = completedMatches.length;
    const avgScored = totalScored / n;
    const avgAllowed = totalAllowed / n;
    const qualityAdjustedScored = totalQualityWeight > 0 ? totalQualityScored / totalQualityWeight : avgScored;

    console.log(`[TEAM-AVG${venue !== 'all' ? `-${venue.toUpperCase()}` : ''}] ${teamId}: ${n} games, avg ${avgScored.toFixed(1)}, quality-adj ${qualityAdjustedScored.toFixed(1)}, allowed ${avgAllowed.toFixed(1)}`);
    
    return {
      avgScored,
      avgAllowed,
      gamesFound: n,
      form: form.slice(0, 5),
      qualityAdjustedScored,
    };
  } catch (error) {
    console.error(`[TEAM-AVG] Error for team ${teamId}:`, error);
    return fallback;
  }
}

/**
 * Calculate NBA pace index for a team: average combined score per game (last 15 games).
 * Higher pace → more possessions → more points scored total.
 */
async function getTeamPaceIndex(teamId: string): Promise<number> {
  try {
    const games = await db
      .select({ scoreHome: matches.scoreHome, scoreAway: matches.scoreAway })
      .from(matches)
      .where(
        and(
          eq(matches.status, "FINAL"),
          eq(matches.league, "NBA"),
          sql`${matches.scoreHome} IS NOT NULL AND ${matches.scoreAway} IS NOT NULL`,
          or(eq(matches.homeTeamId, teamId), eq(matches.awayTeamId, teamId))
        )
      )
      .orderBy(desc(matches.startTime))
      .limit(15);

    if (games.length === 0) return 224; // NBA default combined score
    const avgCombined = games.reduce((s, g) => s + (g.scoreHome ?? 0) + (g.scoreAway ?? 0), 0) / games.length;
    return avgCombined;
  } catch {
    return 224;
  }
}

// ── Pattern profile helpers ────────────────────────────────────────────────────

function eloTierLocal(elo: number): "elite" | "strong" | "average" | "weak" {
  if (elo >= 1650) return "elite";
  if (elo >= 1500) return "strong";
  if (elo >= 1350) return "average";
  return "weak";
}

function restDayBucketLocal(days: number): "1day" | "2_3day" | "4plus" {
  if (days < 2) return "1day";
  if (days < 4) return "2_3day";
  return "4plus";
}

type TeamBettingPatternRow = typeof teamBettingPatterns.$inferSelect;

interface PatternProfileResult {
  home: TeamBettingPatternRow;
  away: TeamBettingPatternRow;
  homeRestDays: number | null;
  awayRestDays: number | null;
  homeElo: number | null;
  awayElo: number | null;
}

/**
 * Fetch pre-computed team betting pattern profiles, rest-day context, and ELO ratings
 * for both teams in a single parallel batch.
 * Returns null if either team lacks a pattern row (triggers fallback to real-time averages).
 */
async function getPatternProfiles(
  homeTeamId: string,
  awayTeamId: string,
  league: string,
): Promise<PatternProfileResult | null> {
  try {
    const [patternRows, homeLastMatch, awayLastMatch, homeEloRow, awayEloRow] = await Promise.all([
      db.select().from(teamBettingPatterns)
        .where(and(
          inArray(teamBettingPatterns.teamId, [homeTeamId, awayTeamId]),
          eq(teamBettingPatterns.league, league),
        )),
      db.select({ startTime: matches.startTime })
        .from(matches)
        .where(and(
          or(eq(matches.homeTeamId, homeTeamId), eq(matches.awayTeamId, homeTeamId)),
          eq(matches.status, 'FINAL'),
          eq(matches.league, league),
        ))
        .orderBy(desc(matches.startTime))
        .limit(1),
      db.select({ startTime: matches.startTime })
        .from(matches)
        .where(and(
          or(eq(matches.homeTeamId, awayTeamId), eq(matches.awayTeamId, awayTeamId)),
          eq(matches.status, 'FINAL'),
          eq(matches.league, league),
        ))
        .orderBy(desc(matches.startTime))
        .limit(1),
      db.select({ eloPost: teamEloDaily.eloPost })
        .from(teamEloDaily)
        .where(eq(teamEloDaily.teamId, homeTeamId))
        .orderBy(desc(teamEloDaily.date))
        .limit(1),
      db.select({ eloPost: teamEloDaily.eloPost })
        .from(teamEloDaily)
        .where(eq(teamEloDaily.teamId, awayTeamId))
        .orderBy(desc(teamEloDaily.date))
        .limit(1),
    ]);

    const homePat = patternRows.find(r => r.teamId === homeTeamId);
    const awayPat = patternRows.find(r => r.teamId === awayTeamId);
    if (!homePat || !awayPat) return null;

    const now = Date.now();
    const homeRestDays = homeLastMatch[0]
      ? (now - new Date(homeLastMatch[0].startTime).getTime()) / 86_400_000
      : null;
    const awayRestDays = awayLastMatch[0]
      ? (now - new Date(awayLastMatch[0].startTime).getTime()) / 86_400_000
      : null;

    return {
      home: homePat,
      away: awayPat,
      homeRestDays,
      awayRestDays,
      homeElo: homeEloRow[0]?.eloPost ?? null,
      awayElo: awayEloRow[0]?.eloPost ?? null,
    };
  } catch (err) {
    console.error('[PATTERN-PROFILE] Error fetching pattern profiles:', err);
    return null;
  }
}

/**
 * Calculate per-team systematic bias corrections from historical spread prediction errors.
 *
 * Uses SIGNED errors (predicted - actual):
 * - scoreBias  = avg (predictedScore - actualScore) for this team across all their games
 *                positive = we over-predict their score; negative = we under-predict
 * - spreadBias = avg (predictedHomeMargin - actualHomeMargin) from each team's perspective
 *
 * Caps raised from ±5 to ±15 to allow meaningful correction of the detected biases.
 * Threshold lowered to 3 samples to make corrections available earlier in the season.
 * Confidence is weighted by sample size.
 *
 * @param venue 'home' | 'away' | 'all' — use venue-specific bias when known
 */
async function getTeamBiasCorrection(
  teamId: string,
  league: string,
  venue: 'home' | 'away' | 'all' = 'all'
): Promise<{ scoreBias: number; spreadBias: number; totalBias: number; sampleSize: number; confidenceWeight: number }> {
  const empty = { scoreBias: 0, spreadBias: 0, totalBias: 0, sampleSize: 0, confidenceWeight: 0 };
  try {
    // First try the pre-computed cache table (updated nightly)
    const cached = await db
      .select()
      .from(teamScoreBias)
      .where(and(eq(teamScoreBias.teamId, teamId), eq(teamScoreBias.league, league)))
      .limit(1);

    if (cached.length > 0 && cached[0].sampleCount >= 3) {
      const row = cached[0];
      // Use venue-split bias when available
      let scoreBias = row.avgTotalBias / 2; // per-team share of total bias
      if (venue === 'home' && row.avgHomeBias !== null) {
        scoreBias = row.avgHomeBias;
      } else if (venue === 'away' && row.avgAwayBias !== null) {
        scoreBias = row.avgAwayBias;
      }
      // Confidence weight: 0.5 at 3 samples, scaling up to 1.0 at 20+ samples
      const confidenceWeight = Math.min(1.0, 0.5 + ((row.sampleCount - 3) / 17) * 0.5);
      console.log(`[BIAS-CORRECTION] Team ${teamId} (${league}/${venue}): cached n=${row.sampleCount}, scoreBias=${scoreBias.toFixed(2)}, spreadBias=${row.avgSpreadBias.toFixed(2)}, weight=${confidenceWeight.toFixed(2)}`);
      return {
        scoreBias: Math.max(-15, Math.min(15, scoreBias)),
        spreadBias: Math.max(-12, Math.min(12, row.avgSpreadBias)),
        totalBias: Math.max(-15, Math.min(15, row.avgTotalBias)),
        sampleSize: row.sampleCount,
        confidenceWeight,
      };
    }

    // Fall back to raw SQL query (used until nightly job populates the cache)
    // Venue filter: for home-specific, only look at games where team was at home
    const venueClause = venue === 'home'
      ? sql`AND m.home_team_id = ${teamId}`
      : venue === 'away'
      ? sql`AND m.away_team_id = ${teamId}`
      : sql``;

    const result = await db.execute(sql`
      WITH recent AS (
        SELECT sp.*,
               m.home_team_id,
               m.away_team_id
          FROM spread_predictions sp
          JOIN matches m ON sp.match_id = m.id
         WHERE sp.spread_result IS NOT NULL
           AND sp.actual_home_score IS NOT NULL
           AND sp.actual_away_score IS NOT NULL
           AND sp.league = ${league}
           AND (m.home_team_id = ${teamId} OR m.away_team_id = ${teamId})
           AND (sp.actual_home_score + sp.actual_away_score) > 0
           AND sp.predicted_total <= (sp.actual_home_score + sp.actual_away_score) * 5
           ${venueClause}
         ORDER BY sp.created_at DESC
         LIMIT 30
      )
      SELECT
        AVG(
          CASE
            WHEN home_team_id = ${teamId} THEN predicted_home_score - actual_home_score
            ELSE predicted_away_score - actual_away_score
          END
        )::float AS avg_score_bias,
        AVG(
          (predicted_home_score + predicted_away_score) -
          (actual_home_score   + actual_away_score)
        )::float AS avg_total_bias,
        AVG(
          CASE
            WHEN home_team_id = ${teamId} THEN
              (predicted_home_score - predicted_away_score) -
              (actual_home_score   - actual_away_score)
            ELSE
              (predicted_away_score - predicted_home_score) -
              (actual_away_score   - actual_home_score)
          END
        )::float AS avg_spread_bias,
        COUNT(*)::int AS n
      FROM recent
    `);

    const row = (result.rows as any[])[0];
    if (!row || parseInt(row.n) < 3) return empty;

    const n = parseInt(row.n);
    const scoreBias = parseFloat(row.avg_score_bias) || 0;
    const totalBias = parseFloat(row.avg_total_bias) || 0;
    const spreadBias = parseFloat(row.avg_spread_bias) || 0;
    const confidenceWeight = Math.min(1.0, 0.5 + ((n - 3) / 17) * 0.5);

    console.log(`[BIAS-CORRECTION] Team ${teamId} (${league}/${venue}): n=${n}, scoreBias=${scoreBias.toFixed(2)}, totalBias=${totalBias.toFixed(2)}, weight=${confidenceWeight.toFixed(2)}`);

    return {
      scoreBias: Math.max(-15, Math.min(15, scoreBias)),
      spreadBias: Math.max(-12, Math.min(12, spreadBias)),
      totalBias: Math.max(-15, Math.min(15, totalBias)),
      sampleSize: n,
      confidenceWeight,
    };
  } catch (err) {
    console.error(`[BIAS-CORRECTION] Error for ${teamId}:`, err);
    return empty;
  }
}

interface SpreadAnalysis {
  homeScore: number;
  awayScore: number;
  spread: number;
  total: number;
  spreadConfidence: number;
  totalConfidence: number;
  homeTeamForm: string;
  awayTeamForm: string;
  keyFactors: string[];
  injuries: { player: string; team: string; status: string }[];
  injuryImpacts: InjuryImpact[];  // Enhanced injury data with tiers
  h2hSummary: string;
  analysis: string;
  homeBPM?: TeamBPM;  // Team box plus/minus
  awayBPM?: TeamBPM;
}

// ============================================================================
// ESPN SCORING STATS — uses ESPN schedule full season game log with recency weights
// Recency buckets: last 5 games ×2.5, games 6-15 ×1.5, older ×1.0
// ============================================================================
async function getESPNScoringStats(
  teamName: string,
  venue: 'home' | 'away' | 'all',
  count: number = 30
): Promise<{ avgScored: number; avgAllowed: number; recencyScored: number; recencyAllowed: number; gamesFound: number }> {
  const empty = { avgScored: 0, avgAllowed: 0, recencyScored: 0, recencyAllowed: 0, gamesFound: 0 };
  try {
    const games = await getNBARecentMatches(teamName, count);
    if (!games.length) return empty;

    const teamNameLower = teamName.toLowerCase();
    const filtered = games.filter(g => {
      const isHome = g.homeTeam.toLowerCase().includes(teamNameLower) ||
                     teamNameLower.includes(g.homeTeam.toLowerCase().split(' ').slice(-1)[0]);
      return venue === 'all' ? true : venue === 'home' ? isHome : !isHome;
    });

    if (filtered.length === 0) return empty;

    let totalScored = 0, totalAllowed = 0;
    let wScored = 0, wAllowed = 0, totalW = 0;

    filtered.forEach((g, i) => {
      const isHome = g.homeTeam.toLowerCase().includes(teamNameLower) ||
                     teamNameLower.includes(g.homeTeam.toLowerCase().split(' ').slice(-1)[0]);
      const scored = isHome ? g.homeScore : g.awayScore;
      const allowed = isHome ? g.awayScore : g.homeScore;

      totalScored += scored;
      totalAllowed += allowed;

      // Recency weights: first entries are most recent (array is pre-sorted desc by date)
      const w = i < 5 ? 2.5 : i < 15 ? 1.5 : 1.0;
      wScored += scored * w;
      wAllowed += allowed * w;
      totalW += w;
    });

    const n = filtered.length;
    return {
      avgScored: totalScored / n,
      avgAllowed: totalAllowed / n,
      recencyScored: totalW > 0 ? wScored / totalW : totalScored / n,
      recencyAllowed: totalW > 0 ? wAllowed / totalW : totalAllowed / n,
      gamesFound: n,
    };
  } catch {
    return empty;
  }
}

/**
 * Derive venue-aware NFL home advantage from match venue string, with team-name fallback.
 * Dome: +2.0 pts, cold-weather outdoor: +3.5 pts, generic outdoor: +2.5 pts.
 */
function getNFLHomeAdvantage(homeTeamName: string, matchVenue?: string | null): number {
  const DOME_KEYWORDS = [
    'allegiant', "at&t stadium", 'caesars superdome', 'lucas oil', 'mercedes-benz',
    'sofi stadium', 'state farm', 'ford field', 'u.s. bank', 'us bank', 'nrg stadium',
  ];
  const COLD_KEYWORDS = [
    'lambeau', 'highmark', 'arrowhead', 'huntington bank field', 'firstenergy',
    'soldier field', 'gillette', 'metlife', 'acrisure', 'm&t bank',
  ];
  const DOME_TEAMS = ['Raiders', 'Cowboys', 'Saints', 'Colts', 'Falcons', 'Rams', 'Cardinals', 'Lions', 'Vikings', 'Texans', 'Chargers'];
  const COLD_TEAMS = ['Packers', 'Bills', 'Chiefs', 'Browns', 'Bears', 'Patriots', 'Giants', 'Jets', 'Steelers', 'Ravens'];

  if (matchVenue) {
    const v = matchVenue.toLowerCase();
    if (DOME_KEYWORDS.some(kw => v.includes(kw))) return 2.0;
    if (COLD_KEYWORDS.some(kw => v.includes(kw))) return 3.5;
    return 2.5; // venue known but not in lists — generic outdoor
  }
  // Fallback: derive from team name
  if (DOME_TEAMS.some(t => homeTeamName.includes(t))) return 2.0;
  if (COLD_TEAMS.some(t => homeTeamName.includes(t))) return 3.5;
  return 2.5;
}

export async function calculateProjectedScores(
  homeTeamId: string,
  awayTeamId: string,
  homeTeamName: string,
  awayTeamName: string,
  league: string,
  matchVenue?: string | null
): Promise<SpreadAnalysis | null> {
  try {
    const leagueDefaults = LEAGUE_DEFAULTS[league] || LEAGUE_DEFAULTS.NBA;
    // Use venue-aware home advantage where available; otherwise fall back to flat constants
    const homeAdvantage = league === 'NFL'
      ? getNFLHomeAdvantage(homeTeamName, matchVenue)
      : league === 'AFL'
        ? getAFLSpreadHomeAdvantage(matchVenue)
        : (HOME_COURT_ADVANTAGE[league] || 2.5);
    const keyFactors: string[] = [];

    console.log(`[SPREAD-PREDICT] Calculating for ${awayTeamName} @ ${homeTeamName} (${league})`);

    let usePatterns = false;
    let homePatternInjuryApplied = false;
    let awayPatternInjuryApplied = false;

    // --- Venue-split stats, pattern profiles, and (NBA) injury data — all parallel ---
    const [homeHomeStats, awayAwayStats, homeAllStats, awayAllStats, patternProfiles, rawInjuryData] = await Promise.all([
      getTeamAverageScore(homeTeamId, league, 12, 'home'),
      getTeamAverageScore(awayTeamId, league, 12, 'away'),
      getTeamAverageScore(homeTeamId, league, 10, 'all'),
      getTeamAverageScore(awayTeamId, league, 10, 'all'),
      getPatternProfiles(homeTeamId, awayTeamId, league),
      league === 'NBA'
        ? getESPNInjuries(homeTeamName ?? '', awayTeamName ?? '').catch(() => [] as InjuryReport[])
        : Promise.resolve([] as InjuryReport[]),
    ]);

    // For NBA: pre-analyze injury impacts so the pattern block can use key-out context
    // before rest-ratio and ESPN blend are applied.
    let prefetchedHomeImpacts: InjuryImpact[] = [];
    let prefetchedAwayImpacts: InjuryImpact[] = [];
    if (league === 'NBA' && rawInjuryData.length > 0) {
      const homeInj = rawInjuryData
        .filter(i => i.teamName === homeTeamName)
        .map(i => ({ player: i.playerName, team: i.teamName ?? '', status: i.status }));
      const awayInj = rawInjuryData
        .filter(i => i.teamName === awayTeamName)
        .map(i => ({ player: i.playerName, team: i.teamName ?? '', status: i.status }));
      [prefetchedHomeImpacts, prefetchedAwayImpacts] = await Promise.all([
        analyzeInjuryImpact(homeInj, homeTeamId),
        analyzeInjuryImpact(awayInj, awayTeamId),
      ]);
    }

    // Prefer venue-specific stats; fall back when sample is small
    const homeStats = homeHomeStats.gamesFound >= 4 ? homeHomeStats : homeAllStats;
    const awayStats = awayAwayStats.gamesFound >= 4 ? awayAwayStats : awayAllStats;

    const homeUsingVenue = homeHomeStats.gamesFound >= 4;
    const awayUsingVenue = awayAwayStats.gamesFound >= 4;

    // Use form from our database
    const homeTeamForm = homeStats.form.join("-") || "N/A";
    const awayTeamForm = awayStats.form.join("-") || "N/A";

    // Calculate data quality based on actual games found
    const totalGamesFound = homeStats.gamesFound + awayStats.gamesFound;
    const dataQuality = Math.min(totalGamesFound * 5, 100); // 0-100 based on data
    
    console.log(`[SPREAD-PREDICT] ${homeTeamName}: ${homeStats.gamesFound} games${homeUsingVenue ? ' (HOME-only)' : ''}, avg ${homeStats.avgScored.toFixed(1)}, quality-adj ${homeStats.qualityAdjustedScored.toFixed(1)}, allows ${homeStats.avgAllowed.toFixed(1)}`);
    console.log(`[SPREAD-PREDICT] ${awayTeamName}: ${awayStats.gamesFound} games${awayUsingVenue ? ' (AWAY-only)' : ''}, avg ${awayStats.avgScored.toFixed(1)}, quality-adj ${awayStats.qualityAdjustedScored.toFixed(1)}, allows ${awayStats.avgAllowed.toFixed(1)}`);

    // Generate form-based key factors from our data
    const homeWins = homeStats.form.filter(r => r === 'W').length;
    const awayWins = awayStats.form.filter(r => r === 'W').length;
    
    if (homeWins >= 4) keyFactors.push(`${homeTeamName} on hot streak (${homeWins}-${homeStats.form.length - homeWins} last ${homeStats.form.length})`);
    if (awayWins >= 4) keyFactors.push(`${awayTeamName} on hot streak (${awayWins}-${awayStats.form.length - awayWins} last ${awayStats.form.length})`);
    if (homeWins <= 1 && homeStats.form.length >= 3) keyFactors.push(`${homeTeamName} struggling (${homeWins}-${homeStats.form.length - homeWins} last ${homeStats.form.length})`);
    if (awayWins <= 1 && awayStats.form.length >= 3) keyFactors.push(`${awayTeamName} struggling (${awayWins}-${awayStats.form.length - awayWins} last ${awayStats.form.length})`);

    // Add scoring trend factors
    if (homeStats.avgScored > leagueDefaults.avgScore * 1.08) {
      keyFactors.push(`${homeTeamName} high-scoring (${homeStats.avgScored.toFixed(1)} PPG)`);
    }
    if (awayStats.avgScored > leagueDefaults.avgScore * 1.08) {
      keyFactors.push(`${awayTeamName} high-scoring (${awayStats.avgScored.toFixed(1)} PPG)`);
    }
    if (homeStats.avgAllowed < leagueDefaults.avgScore * 0.92) {
      keyFactors.push(`${homeTeamName} strong defense (${homeStats.avgAllowed.toFixed(1)} allowed)`);
    }
    if (awayStats.avgAllowed < leagueDefaults.avgScore * 0.92) {
      keyFactors.push(`${awayTeamName} strong defense (${awayStats.avgAllowed.toFixed(1)} allowed)`);
    }

    // ── PATTERN-BASED SCORE INJECTION ────────────────────────────────────────────
    // Replace the real-time quality-adjusted averages with pre-computed team pattern
    // profiles (nightly). Uses: venue-specific avg → ELO-tier split (if populated)
    // → rest-day ratio adjustment. Falls back to real-time path if patterns absent.
    //
    // Injury key-out override: if a HIGH/MEDIUM player is out AND avgScoreKeyOut is
    // populated, avgScoreKeyOut replaces the venue-avg BASE BEFORE rest-ratio and
    // ESPN blend are applied. This bakes injury context into the pattern baseline
    // rather than adding a post-formula delta that would be wrong under 65/35 blend.
    if (patternProfiles) {
      const { home: homePat, away: awayPat, homeRestDays, awayRestDays, homeElo, awayElo } = patternProfiles;
      const defaults = LEAGUE_DEFAULTS[league] || LEAGUE_DEFAULTS.NBA;

      /**
       * Build the scoring baseline for one team:
       * 1. Start with venueBase (venue avg, or avgScoreKeyOut if injury override is active)
       * 2. If opponent ELO-tier split is available — and injury override is NOT active — use it instead
       *    (ELO tier is skipped when injury is active so injury context is not overwritten)
       * 3. Apply rest-day ratio against rawVenueAvg (the unmodified venue avg), capped ±7%
       *
       * @param venueBase       Starting point: avgScoredHome/Away, or avgScoreKeyOut
       * @param rawVenueAvg     Unmodified venue avg — used only as the rest-ratio denominator
       * @param skipEloTier     When true (injury active), ELO-tier override is bypassed so key-out
       *                        context is guaranteed to survive into the final score
       */
      const buildPatternScore = (
        pat: TeamBettingPatternRow,
        venueBase: number | null,
        rawVenueAvg: number | null,
        restDays: number | null,
        oppElo: number | null,
        skipEloTier: boolean,
      ): number => {
        const fallbackScore = venueBase ?? rawVenueAvg ?? pat.avgScoredHome ?? pat.avgScoredAway ?? defaults.avgScore;

        // ELO-tier score replaces venueBase unless injury override is holding that spot
        let base = fallbackScore;
        if (!skipEloTier && oppElo !== null) {
          const tier = eloTierLocal(oppElo);
          const tierVal =
            tier === 'elite' ? pat.avgScoreVsElite :
            tier === 'strong' ? pat.avgScoreVsStrong :
            tier === 'average' ? pat.avgScoreVsAverage :
            pat.avgScoreVsWeak;
          if (tierVal !== null) base = tierVal;
        }

        // Rest-day ratio: always computed against the raw (full-roster) venue avg
        // so the denominator is stable regardless of whether key-out is active.
        const restDenom = rawVenueAvg ?? venueBase;
        if (restDays !== null && restDenom !== null && restDenom > 0) {
          const bucket = restDayBucketLocal(restDays);
          const restAvg =
            bucket === '1day' ? pat.avgScore1DayRest :
            bucket === '2_3day' ? pat.avgScore2_3DayRest :
            pat.avgScore4PlusRest;
          if (restAvg !== null) {
            const ratio = Math.max(0.93, Math.min(1.07, restAvg / restDenom));
            base *= ratio;
          }
        }

        return base;
      };

      // Determine whether injury key-out override should replace venue avg.
      // Injury key-out takes priority over ELO-tier splits because key-out captures
      // this specific game's personnel situation rather than historical ELO averages.
      const hasHighHomeInjury = prefetchedHomeImpacts.some(i =>
        (i.status === 'Out' || i.status === 'Doubtful') && (i.tier === 'HIGH' || i.tier === 'MEDIUM')
      );
      const hasHighAwayInjury = prefetchedAwayImpacts.some(i =>
        (i.status === 'Out' || i.status === 'Doubtful') && (i.tier === 'HIGH' || i.tier === 'MEDIUM')
      );

      const homeKeyOutActive = hasHighHomeInjury && homePat.avgScoreKeyOut !== null;
      const awayKeyOutActive = hasHighAwayInjury && awayPat.avgScoreKeyOut !== null;

      const homeRawVenueAvg = homePat.avgScoredHome;
      const awayRawVenueAvg = awayPat.avgScoredAway;

      // When key-out is active: avgScoreKeyOut becomes venueBase; ELO tier is skipped
      const homeVenueBase = homeKeyOutActive ? homePat.avgScoreKeyOut : homeRawVenueAvg;
      const awayVenueBase = awayKeyOutActive ? awayPat.avgScoreKeyOut : awayRawVenueAvg;

      if (homeKeyOutActive) {
        homePatternInjuryApplied = true;
        console.log(`[SPREAD-PREDICT] ${homeTeamName} key-out override: avgScoreKeyOut=${homePat.avgScoreKeyOut!.toFixed(1)} → pattern base (was ${homeRawVenueAvg?.toFixed(1) ?? '?'}), ELO tier skipped`);
      }
      if (awayKeyOutActive) {
        awayPatternInjuryApplied = true;
        console.log(`[SPREAD-PREDICT] ${awayTeamName} key-out override: avgScoreKeyOut=${awayPat.avgScoreKeyOut!.toFixed(1)} → pattern base (was ${awayRawVenueAvg?.toFixed(1) ?? '?'}), ELO tier skipped`);
      }

      const homePatScore = buildPatternScore(homePat, homeVenueBase, homeRawVenueAvg, homeRestDays, awayElo, homeKeyOutActive);
      const awayPatScore = buildPatternScore(awayPat, awayVenueBase, awayRawVenueAvg, awayRestDays, homeElo, awayKeyOutActive);

      const homePatAllowed = homePat.avgAllowedHome ?? defaults.avgScore;
      const awayPatAllowed = awayPat.avgAllowedAway ?? defaults.avgScore;

      if (homePatScore > 0 && awayPatScore > 0) {
        usePatterns = true;

        // Override the scoring baseline that feeds the formula and ESPN blend
        homeStats.qualityAdjustedScored = homePatScore;
        homeStats.avgAllowed = homePatAllowed;
        awayStats.qualityAdjustedScored = awayPatScore;
        awayStats.avgAllowed = awayPatAllowed;

        const homeRestLabel = homeRestDays !== null ? `${homeRestDays.toFixed(1)}d rest` : 'rest=?';
        const awayRestLabel = awayRestDays !== null ? `${awayRestDays.toFixed(1)}d rest` : 'rest=?';
        const homeOppTier = awayElo !== null ? eloTierLocal(awayElo) : '?';
        const awayOppTier = homeElo !== null ? eloTierLocal(homeElo) : '?';
        const homeInjLabel = homePatternInjuryApplied ? '+keyOut' : '';
        const awayInjLabel = awayPatternInjuryApplied ? '+keyOut' : '';
        console.log(`[SPREAD-PREDICT] ${homeTeamName} → PATTERN${homeInjLabel}: base=${homePatScore.toFixed(1)}, allowed=${homePatAllowed.toFixed(1)}, opp_tier=${homeOppTier}, ${homeRestLabel}`);
        console.log(`[SPREAD-PREDICT] ${awayTeamName} → PATTERN${awayInjLabel}: base=${awayPatScore.toFixed(1)}, allowed=${awayPatAllowed.toFixed(1)}, opp_tier=${awayOppTier}, ${awayRestLabel}`);
      } else {
        console.log(`[SPREAD-PREDICT] ${homeTeamName} → FALLBACK: pattern base=0, opp_tier=?, rest=? (real-time avg=${homeStats.qualityAdjustedScored.toFixed(1)})`);
        console.log(`[SPREAD-PREDICT] ${awayTeamName} → FALLBACK: pattern base=0, opp_tier=?, rest=? (real-time avg=${awayStats.qualityAdjustedScored.toFixed(1)})`);
      }
    } else {
      console.log(`[SPREAD-PREDICT] ${homeTeamName} → FALLBACK: no pattern row, opp_tier=?, rest=? (real-time avg=${homeStats.qualityAdjustedScored.toFixed(1)})`);
      console.log(`[SPREAD-PREDICT] ${awayTeamName} → FALLBACK: no pattern row, opp_tier=?, rest=? (real-time avg=${awayStats.qualityAdjustedScored.toFixed(1)})`);
    }

    // ── NBA: blend ESPN full-season game log (recency-weighted) ─────────────────
    // ESPN has the complete season history; our DB only has games we've synced.
    // Blend: 65% ESPN recency-weighted + 35% DB quality-adjusted → more accurate
    // and more differentiated scores than either source alone.
    // When using patterns: ESPN blends with pattern base (65% ESPN / 35% pattern).
    if (league === 'NBA') {
      try {
        const homeVenue = homeUsingVenue ? 'home' : 'all';
        const awayVenue = awayUsingVenue ? 'away' : 'all';
        const [homeESPN, awayESPN] = await Promise.all([
          getESPNScoringStats(homeTeamName, homeVenue, 30),
          getESPNScoringStats(awayTeamName, awayVenue, 30),
        ]);

        if (homeESPN.gamesFound >= 6 && awayESPN.gamesFound >= 6) {
          const ESPN_WEIGHT = 0.65;
          const DB_WEIGHT = 0.35;
          homeStats.qualityAdjustedScored = ESPN_WEIGHT * homeESPN.recencyScored + DB_WEIGHT * homeStats.qualityAdjustedScored;
          homeStats.avgAllowed = ESPN_WEIGHT * homeESPN.recencyAllowed + DB_WEIGHT * homeStats.avgAllowed;
          homeStats.avgScored = ESPN_WEIGHT * homeESPN.avgScored + DB_WEIGHT * homeStats.avgScored;
          awayStats.qualityAdjustedScored = ESPN_WEIGHT * awayESPN.recencyScored + DB_WEIGHT * awayStats.qualityAdjustedScored;
          awayStats.avgAllowed = ESPN_WEIGHT * awayESPN.recencyAllowed + DB_WEIGHT * awayStats.avgAllowed;
          awayStats.avgScored = ESPN_WEIGHT * awayESPN.avgScored + DB_WEIGHT * awayStats.avgScored;
          console.log(`[SPREAD-PREDICT] NBA ESPN blend: home ${homeESPN.gamesFound}g recency=${homeESPN.recencyScored.toFixed(1)}, away ${awayESPN.gamesFound}g recency=${awayESPN.recencyScored.toFixed(1)}`);
        } else {
          console.log(`[SPREAD-PREDICT] NBA ESPN blend skipped (insufficient data: home=${homeESPN.gamesFound}g, away=${awayESPN.gamesFound}g)`);
        }
      } catch { /* non-fatal — fall back to DB-only */ }
    }

    // Calculate projected scores using opponent-quality-adjusted averages
    // Home: (quality-adjusted home scoring + opponent defensive avg) / 2 + home advantage
    // Away: (quality-adjusted away scoring + opponent defensive avg) / 2
    let homeScore = ((homeStats.qualityAdjustedScored + awayStats.avgAllowed) / 2) + homeAdvantage;
    let awayScore = ((awayStats.qualityAdjustedScored + homeStats.avgAllowed) / 2);

    // ── STEP 1: Apply injury adjustments BEFORE pace scaling ──────────────────
    // Injury-adjusted base scores are then scaled by pace, so the pace multiplier
    // acts on the injury-reduced total rather than amplifying the deduction.
    const injuries: { player: string; team: string; status: string }[] = [];
    let injuryImpacts: InjuryImpact[] = [];
    let homeBPM: TeamBPM | undefined;
    let awayBPM: TeamBPM | undefined;

    if (league === "NBA") {
      try {
        // Reuse pre-fetched injury data (already fetched in the initial parallel batch)
        for (const inj of rawInjuryData) {
          injuries.push({ player: inj.playerName, team: inj.teamName ?? '', status: inj.status });
        }

        // Reuse pre-analyzed impacts (already computed before the pattern block)
        const homeImpacts = prefetchedHomeImpacts;
        const awayImpacts = prefetchedAwayImpacts;
        injuryImpacts = [...homeImpacts, ...awayImpacts];

        const homeScoreAdj = calculateInjuryScoreAdjustment(homeImpacts, league);
        const awayScoreAdj = calculateInjuryScoreAdjustment(awayImpacts, league);

        // Add high/medium impact injuries to key factors WITH explicit point adjustment
        const teamMinutes = LEAGUE_TEAM_MINUTES[league] || 240;
        for (const impact of injuryImpacts) {
          if ((impact.status === 'Out' || impact.status === 'Doubtful') &&
              (impact.tier === 'HIGH' || impact.tier === 'MEDIUM')) {
            const tierLabel = impact.tier === 'HIGH' ? 'KEY' : 'NOTABLE';
            const perPlayerAdj = Math.abs(
              Math.min(Math.max(impact.netDelta * (impact.minutes / teamMinutes), -6), 6)
            );
            const adjStr = perPlayerAdj >= 0.4 ? ` → est. -${perPlayerAdj.toFixed(1)} pts applied` : '';
            keyFactors.push(`${impact.playerName} out [${tierLabel} IMPACT${adjStr}]`);
          }
        }

        // Apply ESPN deduction only when pattern injury override was NOT used.
        // If homePatternInjuryApplied is true, avgScoreKeyOut is already the pattern
        // base (set before ESPN blend), so adding a second deduction would double-count.
        if (!homePatternInjuryApplied) homeScore -= homeScoreAdj;
        if (!awayPatternInjuryApplied) awayScore -= awayScoreAdj;

        console.log(`[SPREAD-PREDICT] Injury adjustments (pre-pace): Home ${homePatternInjuryApplied ? 'key-out baked in pattern' : `${homeScoreAdj > 0 ? '-' : '+'}${Math.abs(homeScoreAdj).toFixed(1)}`}, Away ${awayPatternInjuryApplied ? 'key-out baked in pattern' : `${awayScoreAdj > 0 ? '-' : '+'}${Math.abs(awayScoreAdj).toFixed(1)}`}`);
      } catch { /* non-fatal — injuries are optional enhancement */ }
    }

    // ── STEP 2: NBA pace adjustment (applied to injury-adjusted scores) ────────
    let paceMetadata: { homePace: number; awayPace: number; blendedPace: number; paceAdjPct: number } | null = null;
    if (league === 'NBA') {
      try {
        const [homePace, awayPace] = await Promise.all([
          getTeamPaceIndex(homeTeamId),
          getTeamPaceIndex(awayTeamId),
        ]);
        const NBA_LEAGUE_PACE_AVG = 224; // typical NBA combined score
        const blendedPace = (homePace + awayPace) / 2;
        const paceAdj = Math.max(0.94, Math.min(1.06, blendedPace / NBA_LEAGUE_PACE_AVG));
        homeScore *= paceAdj;
        awayScore *= paceAdj;
        const paceAdjPct = (paceAdj - 1) * 100;
        paceMetadata = { homePace, awayPace, blendedPace, paceAdjPct };
        console.log(`[SPREAD-PREDICT] NBA pace adj: ${paceAdjPct.toFixed(1)}% (home pace ${homePace.toFixed(0)}, away pace ${awayPace.toFixed(0)})`);
      } catch { /* non-fatal */ }
    }

    // Round to nearest 0.5 (intermediate — before bias corrections)
    homeScore = Math.round(homeScore * 2) / 2;
    awayScore = Math.round(awayScore * 2) / 2;

    const spread = awayScore - homeScore;
    const total = homeScore + awayScore;

    // Confidence based on data quality
    const minGames = leagueDefaults.minGames;
    const hasEnoughData = homeStats.gamesFound >= minGames && awayStats.gamesFound >= minGames;
    const baseConfidence = hasEnoughData ? 60 : 50;
    const dataBonus = Math.min(dataQuality * 0.2, 20);
    const spreadConfidence = Math.round(baseConfidence + dataBonus);
    const totalConfidence = Math.round(baseConfidence + dataBonus - 5);

    // Calculate team BPM data
    try {
      [homeBPM, awayBPM] = await Promise.all([
        calculateTeamBPM(homeTeamId, league),
        calculateTeamBPM(awayTeamId, league),
      ]);
      
      if (homeBPM.gamesPlayed > 0 && awayBPM.gamesPlayed > 0) {
        console.log(`[SPREAD-PREDICT] BPM: ${homeTeamName} ${homeBPM.netRating > 0 ? '+' : ''}${homeBPM.netRating}, ${awayTeamName} ${awayBPM.netRating > 0 ? '+' : ''}${awayBPM.netRating}`);
      }
    } catch (err) {
      // BPM is optional enhancement
    }

    // Build H2H summary from our own database
    let h2hSummary = "No recent H2H data";
    try {
      const h2hMatches = await db
        .select({
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          scoreHome: matches.scoreHome,
          scoreAway: matches.scoreAway,
        })
        .from(matches)
        .where(
          and(
            eq(matches.status, "FINAL"),
            eq(matches.league, league),
            or(
              and(eq(matches.homeTeamId, homeTeamId), eq(matches.awayTeamId, awayTeamId)),
              and(eq(matches.homeTeamId, awayTeamId), eq(matches.awayTeamId, homeTeamId))
            )
          )
        )
        .orderBy(desc(matches.startTime))
        .limit(5);

      if (h2hMatches.length > 0) {
        let homeTeamWins = 0;
        let awayTeamWins = 0;
        
        for (const match of h2hMatches) {
          const homeTeamIsHome = match.homeTeamId === homeTeamId;
          const homeTeamScore = homeTeamIsHome ? match.scoreHome : match.scoreAway;
          const awayTeamScore = homeTeamIsHome ? match.scoreAway : match.scoreHome;
          
          if (homeTeamScore > awayTeamScore) homeTeamWins++;
          else if (awayTeamScore > homeTeamScore) awayTeamWins++;
        }
        
        h2hSummary = `Last ${h2hMatches.length}: ${homeTeamName.split(' ').pop()} ${homeTeamWins}-${awayTeamWins}`;
        if (homeTeamWins > awayTeamWins) keyFactors.push(`${homeTeamName} leads H2H ${homeTeamWins}-${awayTeamWins}`);
        if (awayTeamWins > homeTeamWins) keyFactors.push(`${awayTeamName} leads H2H ${awayTeamWins}-${homeTeamWins}`);
      }
    } catch (err) {
      // H2H is optional enhancement
    }

    // --- League-level baseline bias correction ---
    // Corrects systematic league-wide under/over prediction using our full graded history.
    // Applied BEFORE per-team corrections so per-team corrections handle the residual.
    // Damping factor 0.65 prevents overcorrection while meaningfully shifting predictions.
    // Cap: correction per team cannot exceed 40% of the raw projected score to prevent
    // stale bias data (e.g. early wrong-scale predictions) from flipping signs.
    try {
      const leagueBias = await getLeagueBiasCorrection(league);
      if (leagueBias.sampleSize >= 5) {
        // leagueBias.totalBias is avg(predicted - actual): negative = under-predicting
        const rawLeagueCorrection = leagueBias.totalBias * 0.65; // dampen at 65%
        // Cap the correction so it can't move each team's score by more than 40%
        const maxCorrectionPerTeam = ((homeScore + awayScore) / 2) * 0.4;
        const leagueCorrection = Math.max(-maxCorrectionPerTeam * 2, Math.min(maxCorrectionPerTeam * 2, rawLeagueCorrection));
        homeScore -= leagueCorrection / 2;
        awayScore -= leagueCorrection / 2;
        console.log(`[LEAGUE-BIAS] ${league} correction: ${(-leagueCorrection).toFixed(2)} pts total (${(-leagueCorrection / 2).toFixed(2)} per team) — raw bias=${leagueBias.totalBias.toFixed(2)}, capped=${leagueCorrection !== rawLeagueCorrection}, n=${leagueBias.sampleSize}`);
      }
    } catch { /* non-fatal */ }

    // --- Per-team residual bias correction ---
    // After league-level correction, apply per-team corrections for residual team-specific errors.
    // Uses venue-split bias (home/away) for more accurate corrections.
    // Correction factor 0.55, weighted by confidence (sample size).
    try {
      const [homeBias, awayBias] = await Promise.all([
        getTeamBiasCorrection(homeTeamId, league, 'home'),
        getTeamBiasCorrection(awayTeamId, league, 'away'),
      ]);

      if (homeBias.sampleSize >= 3) {
        // scoreBias > 0 = we over-predict home team's score → reduce
        const homeCorrection = homeBias.scoreBias * 0.55 * homeBias.confidenceWeight;
        homeScore -= homeCorrection;
        console.log(`[BIAS-CORRECTION] Home ${homeTeamName}: scoreBias=${homeBias.scoreBias.toFixed(2)}, correction=${(-homeCorrection).toFixed(2)}, n=${homeBias.sampleSize}`);
      }
      if (awayBias.sampleSize >= 3) {
        const awayCorrection = awayBias.scoreBias * 0.55 * awayBias.confidenceWeight;
        awayScore -= awayCorrection;
        console.log(`[BIAS-CORRECTION] Away ${awayTeamName}: scoreBias=${awayBias.scoreBias.toFixed(2)}, correction=${(-awayCorrection).toFixed(2)}, n=${awayBias.sampleSize}`);
      }

      // Spread bias (directional margin correction) — applied at 40% weight
      if (homeBias.sampleSize >= 3 || awayBias.sampleSize >= 3) {
        const homeSpreadAdj = homeBias.sampleSize >= 3 ? homeBias.spreadBias * 0.4 * homeBias.confidenceWeight : 0;
        const awaySpreadAdj = awayBias.sampleSize >= 3 ? awayBias.spreadBias * 0.4 * awayBias.confidenceWeight : 0;
        homeScore -= homeSpreadAdj / 2;
        awayScore += homeSpreadAdj / 2;
        homeScore += awaySpreadAdj / 2;
        awayScore -= awaySpreadAdj / 2;
      }
    } catch { /* non-fatal — proceed without bias correction */ }

    // Apply per-league minimum score floor — prevents stale bias data from producing
    // negative or physically impossible projected scores (e.g. negative NHL goals).
    const minScore = LEAGUE_MIN_SCORE[league] ?? 0;
    homeScore = Math.max(homeScore, minScore);
    awayScore = Math.max(awayScore, minScore);

    // Recalculate spread and total after injury + bias adjustments
    // Round to nearest 0.5
    homeScore = Math.round(homeScore * 2) / 2;
    awayScore = Math.round(awayScore * 2) / 2;

    // Ensure a winner always exists — ties are not possible in NBA/NFL/MLB/EPL playoffs
    if (homeScore === awayScore) {
      homeScore += 1; // give home team the minimum winning margin (home advantage tiebreaker)
    }

    const finalSpread = awayScore - homeScore;
    const finalTotal = homeScore + awayScore;

    // Apply injury confidence reduction
    const homeImpacts = injuryImpacts.filter(i => 
      injuries.find(inj => inj.player === i.playerName && inj.team === homeTeamName)
    );
    const awayImpacts = injuryImpacts.filter(i => 
      injuries.find(inj => inj.player === i.playerName && inj.team === awayTeamName)
    );
    const injuryConfReduction = calculateInjuryConfidenceReduction(homeImpacts, awayImpacts);
    
    const finalSpreadConfidence = Math.min(Math.max(spreadConfidence - injuryConfReduction, 40), 85);
    const finalTotalConfidence = Math.min(Math.max(totalConfidence - injuryConfReduction, 40), 80);

    // Generate analysis text with real data
    // finalSpread = awayScore - homeScore, so > 0 means away team is projected to score more (away is favourite)
    const spreadFavorite = finalSpread > 0 ? awayTeamName : homeTeamName;
    const spreadUnderdog = finalSpread > 0 ? homeTeamName : awayTeamName;
    const spreadAmount = Math.abs(finalSpread).toFixed(1);
    
    let analysis = "";
    if (hasEnoughData) {
      analysis = `${spreadFavorite} (${finalSpread > 0 ? awayStats.avgScored.toFixed(1) : homeStats.avgScored.toFixed(1)} PPG) favored by ${spreadAmount} over ${spreadUnderdog} (${finalSpread > 0 ? homeStats.avgScored.toFixed(1) : awayStats.avgScored.toFixed(1)} PPG). `;
      analysis += `Projected total: ${finalTotal.toFixed(1)} based on ${homeStats.gamesFound + awayStats.gamesFound} games of data. `;
    } else {
      analysis = `Limited data available (${totalGamesFound} games). ${spreadFavorite} projected favorite by ${spreadAmount}. `;
    }
    
    if (keyFactors.length > 0) {
      analysis += keyFactors.slice(0, 2).join("; ") + ".";
    }
    
    // Add injury impact info to analysis if high impact
    const highImpactInjuries = injuryImpacts.filter(i => i.tier === 'HIGH' && (i.status === 'Out' || i.status === 'Doubtful'));
    if (highImpactInjuries.length > 0) {
      analysis += ` Key injuries: ${highImpactInjuries.map(i => i.playerName).join(', ')}.`;
    }

    // Persist pace metadata into analysis text (NBA only)
    if (paceMetadata) {
      const paceSign = paceMetadata.paceAdjPct >= 0 ? '+' : '';
      analysis += ` [Pace: H=${paceMetadata.homePace.toFixed(0)} A=${paceMetadata.awayPace.toFixed(0)} blended=${paceMetadata.blendedPace.toFixed(0)}, adj=${paceSign}${paceMetadata.paceAdjPct.toFixed(1)}%]`;
    }

    console.log(`[SPREAD-PREDICT] RESULT: ${awayTeamName} ${awayScore} @ ${homeTeamName} ${homeScore} [scoring_path=${usePatterns ? 'pattern' : 'fallback'}]`);
    console.log(`[SPREAD-PREDICT] Spread: ${finalSpread > 0 ? '+' : ''}${finalSpread.toFixed(1)}, Total: ${finalTotal.toFixed(1)}, Confidence: ${finalSpreadConfidence}%`);
    if (injuryImpacts.length > 0) {
      console.log(`[SPREAD-PREDICT] Injury impacts analyzed: ${injuryImpacts.length} (${highImpactInjuries.length} HIGH)`);
    }

    return {
      homeScore,
      awayScore,
      spread: finalSpread,
      total: finalTotal,
      spreadConfidence: finalSpreadConfidence,
      totalConfidence: finalTotalConfidence,
      homeTeamForm,
      awayTeamForm,
      keyFactors,
      injuries,
      injuryImpacts,
      h2hSummary,
      analysis,
      homeBPM,
      awayBPM,
    };
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error calculating scores:`, error);
    return null;
  }
}

export async function createSpreadPrediction(
  matchId: string,
  league: string,
  homeTeamId: string,
  awayTeamId: string,
  homeTeamName: string,
  awayTeamName: string
): Promise<SpreadPrediction | null> {
  try {
    const existing = await db
      .select()
      .from(spreadPredictions)
      .where(eq(spreadPredictions.matchId, matchId))
      .limit(1);

    if (existing.length > 0) {
      console.log(`[SPREAD-PREDICT] Prediction already exists for match ${matchId}`);
      return existing[0];
    }

    const scores = await calculateProjectedScores(homeTeamId, awayTeamId, homeTeamName, awayTeamName, league);
    if (!scores) {
      return null;
    }

    // Serialize injury data with impact tiers
    const injuriesWithImpact = scores.injuries.map(inj => {
      const impact = scores.injuryImpacts.find(i => i.playerName === inj.player);
      return {
        ...inj,
        tier: impact?.tier || 'LOW',
        netDelta: impact?.netDelta || 0,
        minutes: impact?.minutes || 0,
      };
    });

    // Fetch market odds to get the total line for proper O/U grading
    let marketTotalLine: number | null = null;
    let marketSpreadLine: number | null = null;
    let aiTotalPick: string | null = null;
    
    try {
      const oddsApiSport = league === 'NBA' ? 'basketball_nba' : league === 'EPL' ? 'soccer_epl' : null;
      if (oddsApiSport) {
        const odds = await getOddsForMatch(oddsApiSport, homeTeamName, awayTeamName);
        if (odds && odds.bookmakers.length > 0) {
          const bookmaker = odds.bookmakers[0];
          const totalsMarket = bookmaker.markets.find(m => m.key === 'totals');
          if (totalsMarket && totalsMarket.outcomes.length >= 2) {
            const overOutcome = totalsMarket.outcomes.find(o => o.name === 'Over');
            if (overOutcome && overOutcome.point !== undefined) {
              marketTotalLine = overOutcome.point;
            }
          }
          const spreadsMarket = bookmaker.markets.find(m => m.key === 'spreads');
          if (spreadsMarket) {
            const homeOutcome = spreadsMarket.outcomes.find(o => o.name === homeTeamName);
            if (homeOutcome && homeOutcome.point !== undefined) {
              marketSpreadLine = homeOutcome.point;
            }
          }
        }
      }
    } catch (oddsError) {
      console.log(`[SPREAD-PREDICT] Could not fetch market odds for O/U comparison:`, oddsError);
    }

    // Fallback: use staff-entered market lines if odds API didn't provide them
    if (marketTotalLine == null || marketSpreadLine == null) {
      try {
        const [intel] = await db
          .select({ lineTotal: staffMatchIntel.lineTotal, lineSpread: staffMatchIntel.lineSpread })
          .from(staffMatchIntel)
          .where(eq(staffMatchIntel.matchId, matchId))
          .limit(1);
        if (intel) {
          if (marketTotalLine == null && intel.lineTotal != null) {
            marketTotalLine = intel.lineTotal;
            console.log(`[SPREAD-PREDICT] Using staff-entered total line: ${marketTotalLine}`);
          }
          if (marketSpreadLine == null && intel.lineSpread != null) {
            marketSpreadLine = intel.lineSpread;
            console.log(`[SPREAD-PREDICT] Using staff-entered spread line: ${marketSpreadLine}`);
          }
        }
      } catch (staffErr) {
        console.log(`[SPREAD-PREDICT] Could not fetch staff intel for market lines:`, staffErr);
      }
    }

    // Fallback #2: SBR consensus median across books (acts as the "open" baseline for CLV)
    if (marketSpreadLine == null || marketTotalLine == null) {
      try {
        const matchRow = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
        if (matchRow[0]) {
          const homeRow = await db.select({ name: teams.name }).from(teams).where(eq(teams.id, matchRow[0].homeTeamId)).limit(1);
          const awayRow = await db.select({ name: teams.name }).from(teams).where(eq(teams.id, matchRow[0].awayTeamId)).limit(1);
          if (homeRow[0] && awayRow[0]) {
            const { getSBRSignalsForMatch } = await import("./sbr");
            const sig = await getSBRSignalsForMatch(homeRow[0].name, awayRow[0].name, league, matchRow[0].startTime);
            if (sig && sig.books.length) {
              const med = (xs: Array<number | null | undefined>) => {
                const ys = xs.filter((n): n is number => typeof n === "number" && Number.isFinite(n)).sort((a,b)=>a-b);
                if (!ys.length) return null;
                const m = Math.floor(ys.length / 2);
                return ys.length % 2 ? ys[m] : (ys[m-1] + ys[m]) / 2;
              };
              const sbrSpread = med(sig.books.map(b => b.homeSpread));
              const sbrTotal = med(sig.books.map(b => b.total));
              if (marketSpreadLine == null && sbrSpread != null) {
                marketSpreadLine = sbrSpread;
                console.log(`[SPREAD-PREDICT] Using SBR consensus spread line: ${marketSpreadLine}`);
              }
              if (marketTotalLine == null && sbrTotal != null) {
                marketTotalLine = sbrTotal;
                console.log(`[SPREAD-PREDICT] Using SBR consensus total line: ${marketTotalLine}`);
              }
            }
          }
        }
      } catch (sbrErr) {
        console.log(`[SPREAD-PREDICT] SBR baseline fallback failed:`, sbrErr instanceof Error ? sbrErr.message : sbrErr);
      }
    }

    // Determine AI's O/U pick using pattern confidence (primary method)
    // Pattern confidence >= 51% → OVER (trust our projection), < 51% → UNDER
    // Falls back to market line comparison only when no pattern data exists
    try {
      const patternOU = await getPatternOUPick(homeTeamId, awayTeamId);
      if (patternOU.pick !== null) {
        aiTotalPick = patternOU.pick;
        console.log(`[SPREAD-PREDICT] Pattern O/U: ${aiTotalPick} (combined confidence: ${patternOU.confidence}%)`);
      } else if (marketTotalLine != null) {
        // Fallback to market line if no pattern data yet
        aiTotalPick = scores.total > marketTotalLine ? 'OVER' : scores.total < marketTotalLine ? 'UNDER' : null;
        console.log(`[SPREAD-PREDICT] Market line fallback O/U: ${aiTotalPick} (projected: ${scores.total}, line: ${marketTotalLine})`);
      }
    } catch (patternErr) {
      console.log(`[SPREAD-PREDICT] Pattern O/U lookup failed, using market line:`, patternErr);
      if (marketTotalLine != null) {
        aiTotalPick = scores.total > marketTotalLine ? 'OVER' : scores.total < marketTotalLine ? 'UNDER' : null;
      }
    }

    // Apply weather adjustment to projected scores and spread for outdoor sports
    let weatherAdjustedTotal = scores.total;
    let weatherAdjustedHome = scores.homeScore;
    let weatherAdjustedAway = scores.awayScore;
    let weatherAdjustedSpread = scores.spread;
    if (league !== "NBA") {
      try {
        const [weather, parkFactor] = await Promise.all([
          getStoredWeather(matchId).then(w => w ?? fetchMatchWeather(matchId)),
          getVenueParkFactor(matchId),
        ]);
        if (weather && !weather.isDome) {
          weatherAdjustedTotal = applyWeatherToProjection(scores.total, weather, league, parkFactor);
          // Scale individual scores and spread proportionally so home/away sum matches adjusted total
          if (scores.total > 0 && weatherAdjustedTotal !== scores.total) {
            const ratio = weatherAdjustedTotal / scores.total;
            weatherAdjustedHome = Math.round(scores.homeScore * ratio * 2) / 2;
            weatherAdjustedAway = Math.round(scores.awayScore * ratio * 2) / 2;
            // Spread = home - away, scales with the same ratio
            weatherAdjustedSpread = Math.round(scores.spread * ratio * 2) / 2;
          }
        }
      } catch (weatherErr) {
        console.log(`[SPREAD-PREDICT] Weather lookup failed, using unadjusted scores:`, weatherErr);
      }
    }

    const [prediction] = await db
      .insert(spreadPredictions)
      .values({
        matchId,
        league,
        predictedHomeScore: weatherAdjustedHome,
        predictedAwayScore: weatherAdjustedAway,
        predictedSpread: weatherAdjustedSpread,
        predictedTotal: weatherAdjustedTotal,
        spreadConfidence: scores.spreadConfidence,
        totalConfidence: scores.totalConfidence,
        marketTotalLine,
        marketSpreadLine,
        aiTotalPick,
        analysis: scores.analysis,
        homeTeamForm: scores.homeTeamForm,
        awayTeamForm: scores.awayTeamForm,
        keyFactors: JSON.stringify(scores.keyFactors),
        injuries: JSON.stringify(injuriesWithImpact),
        h2hSummary: scores.h2hSummary,
        modelVersion: MODEL_VERSION,
      })
      .onConflictDoUpdate({
        target: spreadPredictions.matchId,
        set: {
          predictedHomeScore: weatherAdjustedHome,
          predictedAwayScore: weatherAdjustedAway,
          predictedSpread: weatherAdjustedSpread,
          predictedTotal: weatherAdjustedTotal,
          spreadConfidence: scores.spreadConfidence,
          totalConfidence: scores.totalConfidence,
          marketTotalLine,
          marketSpreadLine,
          aiTotalPick,
          analysis: scores.analysis,
          homeTeamForm: scores.homeTeamForm,
          awayTeamForm: scores.awayTeamForm,
          keyFactors: JSON.stringify(scores.keyFactors),
          injuries: JSON.stringify(injuriesWithImpact),
          h2hSummary: scores.h2hSummary,
          modelVersion: MODEL_VERSION,
        },
      })
      .returning();

    // Mirror the projected scores into score_predictions so the Track Record
    // "Score Predictions" tab is populated. Same idempotency contract as the
    // spread_predictions write above (one row per match, updated on re-run).
    // Failure here must NOT block returning the spread prediction.
    try {
      const matchRow = await db
        .select({ homeTeamId: matches.homeTeamId, awayTeamId: matches.awayTeamId })
        .from(matches)
        .where(eq(matches.id, matchId))
        .limit(1);
      const homeTeamId = matchRow[0]?.homeTeamId ?? null;
      const awayTeamId = matchRow[0]?.awayTeamId ?? null;

      const predictedTotal = weatherAdjustedHome + weatherAdjustedAway;
      await db
        .insert(scorePredictions)
        .values({
          matchId,
          league,
          homeTeamId,
          awayTeamId,
          predictedHomeScore: weatherAdjustedHome,
          predictedAwayScore: weatherAdjustedAway,
          predictedTotal,
          contextTags: {
            spreadConfidence: scores.spreadConfidence,
            totalConfidence: scores.totalConfidence,
            modelVersion: MODEL_VERSION,
            source: 'spread-prediction-service',
          },
        })
        .onConflictDoUpdate({
          target: scorePredictions.matchId,
          set: {
            league,
            homeTeamId,
            awayTeamId,
            predictedHomeScore: weatherAdjustedHome,
            predictedAwayScore: weatherAdjustedAway,
            predictedTotal,
            contextTags: {
              spreadConfidence: scores.spreadConfidence,
              totalConfidence: scores.totalConfidence,
              modelVersion: MODEL_VERSION,
              source: 'spread-prediction-service',
            },
          },
        });
    } catch (scoreErr) {
      console.error(`[SCORE-PREDICT] Failed to mirror score prediction for ${matchId}:`, scoreErr);
    }

    console.log(`[SPREAD-PREDICT] Created prediction for ${matchId}: Spread ${scores.spread}, Total ${scores.total}${marketTotalLine ? `, Market O/U: ${marketTotalLine}, AI Pick: ${aiTotalPick}` : ''}`);
    return prediction;
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error creating prediction:`, error);
    return null;
  }
}

export async function getSpreadPredictions(league?: string): Promise<SpreadPrediction[]> {
  try {
    const query = league
      ? db.select().from(spreadPredictions).where(eq(spreadPredictions.league, league))
      : db.select().from(spreadPredictions);

    return await query.orderBy(desc(spreadPredictions.createdAt));
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error fetching predictions:`, error);
    return [];
  }
}

// Get spread prediction by matchId
export async function getSpreadPredictionByMatchId(matchId: string): Promise<SpreadPrediction | null> {
  try {
    const result = await db
      .select()
      .from(spreadPredictions)
      .where(eq(spreadPredictions.matchId, matchId))
      .limit(1);

    return result.length > 0 ? result[0] : null;
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error fetching prediction for match ${matchId}:`, error);
    return null;
  }
}

export async function getPendingSpreadPredictions(): Promise<any[]> {
  try {
    const homeTeams = db.$with('home_teams').as(
      db.select({ id: teams.id, name: teams.name }).from(teams)
    );
    const awayTeams = db.$with('away_teams').as(
      db.select({ id: teams.id, name: teams.name }).from(teams)
    );

    const predictions = await db
      .with(homeTeams, awayTeams)
      .select({
        id: spreadPredictions.id,
        matchId: spreadPredictions.matchId,
        league: spreadPredictions.league,
        predictedHomeScore: spreadPredictions.predictedHomeScore,
        predictedAwayScore: spreadPredictions.predictedAwayScore,
        predictedSpread: spreadPredictions.predictedSpread,
        predictedTotal: spreadPredictions.predictedTotal,
        spreadConfidence: spreadPredictions.spreadConfidence,
        totalConfidence: spreadPredictions.totalConfidence,
        spreadResult: spreadPredictions.spreadResult,
        totalResult: spreadPredictions.totalResult,
        analysis: spreadPredictions.analysis,
        homeTeamForm: spreadPredictions.homeTeamForm,
        awayTeamForm: spreadPredictions.awayTeamForm,
        keyFactors: spreadPredictions.keyFactors,
        injuries: spreadPredictions.injuries,
        h2hSummary: spreadPredictions.h2hSummary,
        createdAt: spreadPredictions.createdAt,
        homeTeamName: homeTeams.name,
        awayTeamName: awayTeams.name,
        matchStartTime: matches.startTime,
        matchStatus: matches.status,
        actualHomeScore: matches.scoreHome,
        actualAwayScore: matches.scoreAway,
      })
      .from(spreadPredictions)
      .innerJoin(matches, eq(spreadPredictions.matchId, matches.id))
      .innerJoin(homeTeams, eq(matches.homeTeamId, homeTeams.id))
      .innerJoin(awayTeams, eq(matches.awayTeamId, awayTeams.id))
      .where(isNull(spreadPredictions.spreadResult))
      .orderBy(desc(spreadPredictions.createdAt));

    return predictions;
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error fetching pending predictions:`, error);
    return [];
  }
}

export async function getGradedSpreadPredictions(limit: number = 20): Promise<any[]> {
  try {
    const homeTeams = db.$with('home_teams').as(
      db.select({ id: teams.id, name: teams.name }).from(teams)
    );
    const awayTeams = db.$with('away_teams').as(
      db.select({ id: teams.id, name: teams.name }).from(teams)
    );

    const predictions = await db
      .with(homeTeams, awayTeams)
      .select({
        id: spreadPredictions.id,
        matchId: spreadPredictions.matchId,
        league: spreadPredictions.league,
        predictedHomeScore: spreadPredictions.predictedHomeScore,
        predictedAwayScore: spreadPredictions.predictedAwayScore,
        predictedSpread: spreadPredictions.predictedSpread,
        predictedTotal: spreadPredictions.predictedTotal,
        spreadConfidence: spreadPredictions.spreadConfidence,
        totalConfidence: spreadPredictions.totalConfidence,
        spreadResult: spreadPredictions.spreadResult,
        totalResult: spreadPredictions.totalResult,
        spreadError: spreadPredictions.spreadError,
        totalError: spreadPredictions.totalError,
        actualHomeScore: spreadPredictions.actualHomeScore,
        actualAwayScore: spreadPredictions.actualAwayScore,
        analysis: spreadPredictions.analysis,
        homeTeamForm: spreadPredictions.homeTeamForm,
        awayTeamForm: spreadPredictions.awayTeamForm,
        keyFactors: spreadPredictions.keyFactors,
        injuries: spreadPredictions.injuries,
        h2hSummary: spreadPredictions.h2hSummary,
        createdAt: spreadPredictions.createdAt,
        gradedAt: spreadPredictions.gradedAt,
        homeTeamName: homeTeams.name,
        awayTeamName: awayTeams.name,
        matchStartTime: matches.startTime,
      })
      .from(spreadPredictions)
      .innerJoin(matches, eq(spreadPredictions.matchId, matches.id))
      .innerJoin(homeTeams, eq(matches.homeTeamId, homeTeams.id))
      .innerJoin(awayTeams, eq(matches.awayTeamId, awayTeams.id))
      .where(sql`${spreadPredictions.spreadResult} IS NOT NULL`)
      .orderBy(desc(spreadPredictions.gradedAt))
      .limit(limit);

    return predictions;
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error fetching graded predictions:`, error);
    return [];
  }
}

export async function gradeSpreadPrediction(
  predictionId: string,
  spreadResult: "WON" | "LOST" | "PUSH",
  totalResult: "OVER_WON" | "UNDER_WON" | "PUSH",
  actualHomeScore?: number,
  actualAwayScore?: number
): Promise<SpreadPrediction | null> {
  try {
    const [existing] = await db
      .select()
      .from(spreadPredictions)
      .where(eq(spreadPredictions.id, predictionId))
      .limit(1);

    if (!existing) {
      console.log(`[SPREAD-PREDICT] Prediction ${predictionId} not found`);
      return null;
    }

    let spreadError: number | undefined;
    let totalError: number | undefined;

    if (actualHomeScore !== undefined && actualAwayScore !== undefined) {
      const actualMargin = actualHomeScore - actualAwayScore;
      const predictedMargin = existing.predictedHomeScore - existing.predictedAwayScore;
      spreadError = Math.abs(predictedMargin - actualMargin);

      const actualTotal = actualHomeScore + actualAwayScore;
      totalError = Math.abs(existing.predictedTotal - actualTotal);
    }

    const [updated] = await db
      .update(spreadPredictions)
      .set({
        spreadResult,
        totalResult,
        actualHomeScore,
        actualAwayScore,
        spreadError,
        totalError,
        gradedAt: new Date(),
      })
      .where(eq(spreadPredictions.id, predictionId))
      .returning();

    console.log(`[SPREAD-PREDICT] Graded prediction ${predictionId}: Spread=${spreadResult}, Total=${totalResult}`);

    if (spreadError !== undefined) {
      console.log(`[SPREAD-PREDICT] Error tracking: SpreadError=${spreadError.toFixed(1)}, TotalError=${totalError?.toFixed(1)}`);
    }

    return updated;
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error grading prediction:`, error);
    return null;
  }
}

export async function getSpreadPredictionStats(): Promise<{
  totalPredictions: number;
  gradedPredictions: number;
  spreadWins: number;
  spreadLosses: number;
  totalWins: number;
  totalLosses: number;
  avgSpreadError: number | null;
  avgTotalError: number | null;
}> {
  try {
    const all = await db.select().from(spreadPredictions);

    const graded = all.filter((p) => p.spreadResult !== null);
    const spreadWins = graded.filter((p) => p.spreadResult === "WON").length;
    const spreadLosses = graded.filter((p) => p.spreadResult === "LOST").length;
    // Only count totals where AI made an actual OVER/UNDER pick against the market line
    // Grading only sets: OVER_WON (actual went over), UNDER_WON (actual went under), or PUSH
    // Win = AI pick matches the actual result direction
    // Loss = AI pick is opposite to the actual result direction
    const gradedWithTotalPick = graded.filter((p) => p.aiTotalPick !== null && p.totalResult !== null && p.totalResult !== 'PUSH');
    const totalWins = gradedWithTotalPick.filter((p) => {
      // AI picked OVER and actual went over (OVER_WON) = WIN
      // AI picked UNDER and actual went under (UNDER_WON) = WIN
      return (p.aiTotalPick === 'OVER' && p.totalResult === 'OVER_WON') ||
             (p.aiTotalPick === 'UNDER' && p.totalResult === 'UNDER_WON');
    }).length;
    const totalLosses = gradedWithTotalPick.filter((p) => {
      // AI picked OVER but actual went under (UNDER_WON) = LOSS
      // AI picked UNDER but actual went over (OVER_WON) = LOSS
      return (p.aiTotalPick === 'OVER' && p.totalResult === 'UNDER_WON') ||
             (p.aiTotalPick === 'UNDER' && p.totalResult === 'OVER_WON');
    }).length;

    const spreadErrors = graded.filter((p) => p.spreadError !== null).map((p) => p.spreadError as number);
    const totalErrors = graded.filter((p) => p.totalError !== null).map((p) => p.totalError as number);

    const avgSpreadError = spreadErrors.length > 0
      ? spreadErrors.reduce((a, b) => a + b, 0) / spreadErrors.length
      : null;
    const avgTotalError = totalErrors.length > 0
      ? totalErrors.reduce((a, b) => a + b, 0) / totalErrors.length
      : null;

    return {
      totalPredictions: all.length,
      gradedPredictions: graded.length,
      spreadWins,
      spreadLosses,
      totalWins,
      totalLosses,
      avgSpreadError,
      avgTotalError,
    };
  } catch (error) {
    console.error(`[SPREAD-PREDICT] Error fetching stats:`, error);
    return {
      totalPredictions: 0,
      gradedPredictions: 0,
      spreadWins: 0,
      spreadLosses: 0,
      totalWins: 0,
      totalLosses: 0,
      avgSpreadError: null,
      avgTotalError: null,
    };
  }
}

// ============================================================================
// INJURY ENRICHMENT FOR API RESPONSES
// ============================================================================

/**
 * Enrich InjuryReport objects with tier and impact data from playerImpact table
 * This is used by API routes to add tier/netDelta to leagueInjuries before sending to frontend
 */
export async function enrichInjuriesWithTiers(
  injuries: Array<{ playerName: string; status: string; description: string; teamName: string; returnDate?: string }>,
  homeTeamId?: string,
  awayTeamId?: string
): Promise<EnrichedInjuryReport[]> {
  if (!injuries || injuries.length === 0) {
    return [];
  }
  
  // Build team name to ID map for lookups
  const teamIds = [homeTeamId, awayTeamId].filter(Boolean) as string[];
  let teamNameToId: Record<string, string> = {};
  
  if (teamIds.length > 0) {
    const teamRecords = await db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(inArray(teams.id, teamIds));
    
    for (const team of teamRecords) {
      teamNameToId[team.name.toLowerCase()] = team.id;
    }
  }
  
  const enriched: EnrichedInjuryReport[] = [];
  
  for (const injury of injuries) {
    try {
      // Guard against missing teamName
      const teamNameLower = injury.teamName?.toLowerCase?.() || '';
      const injuryTeamId = teamNameLower ? teamNameToId[teamNameLower] : undefined;
      
      // Build query conditions - filter by player name and optionally by team
      const conditions = [ilike(playerImpact.playerName, `%${injury.playerName}%`)];
      if (injuryTeamId) {
        conditions.push(eq(playerImpact.teamId, injuryTeamId));
      }
      
      // Try to find player in playerImpact table with team filter
      const playerData = await db
        .select()
        .from(playerImpact)
        .where(and(...conditions))
        .orderBy(desc(playerImpact.gameDate))
        .limit(1);
      
      if (playerData.length > 0) {
        const player = playerData[0];
        const netDelta = player.impactNetPer100 || 0;
        const minutes = player.projectedMinutes || player.avgMinutesL5 || 0;
        const roleTag = player.roleTag;
        
        // Determine tier based on impact and minutes
        let tier: "HIGH" | "MEDIUM" | "LOW";
        const absNetDelta = Math.abs(netDelta);
        
        if (absNetDelta >= 1.5 && minutes >= 28) {
          tier = "HIGH";
        } else if (absNetDelta >= 0.75 && minutes >= 18) {
          tier = "MEDIUM";
        } else {
          tier = "LOW";
        }
        
        // Starter role bumps up one tier
        if (roleTag && (roleTag.toLowerCase().includes('primary') || roleTag.toLowerCase().includes('starter'))) {
          if (tier === "LOW") tier = "MEDIUM";
          else if (tier === "MEDIUM") tier = "HIGH";
        }
        
        enriched.push({
          ...injury,
          tier,
          netDelta,
        });
      } else {
        // Player not found in impact table - default to LOW
        enriched.push({
          ...injury,
          tier: "LOW",
          netDelta: 0,
        });
      }
    } catch (error) {
      // On error, preserve original injury without tier data
      enriched.push({
        ...injury,
        tier: "LOW",
        netDelta: 0,
      });
    }
  }
  
  // Sort by tier (HIGH first, then MEDIUM, then LOW)
  const tierOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  enriched.sort((a, b) => {
    const tierA = a.tier ? tierOrder[a.tier] : 2;
    const tierB = b.tier ? tierOrder[b.tier] : 2;
    return tierA - tierB;
  });
  
  return enriched;
}

// ============================================================================
// AUTO-GRADE SPREAD PREDICTIONS
// ============================================================================

/**
 * Auto-grade spread predictions when a match completes
 * Calculates if the spread covered and if the total went over/under
 * For totals: compares actual total vs market line, grades based on AI's pick
 */
export async function autoGradeSpreadPrediction(matchId: string): Promise<void> {
  try {
    // Get the spread prediction for this match
    const prediction = await db.query.spreadPredictions.findFirst({
      where: eq(spreadPredictions.matchId, matchId),
    });

    if (!prediction) {
      console.log(`[SPREAD-GRADE] No spread prediction found for match ${matchId}`);
      return;
    }

    // Skip if already graded
    if (prediction.spreadResult !== null) {
      console.log(`[SPREAD-GRADE] Spread prediction for match ${matchId} already graded`);
      return;
    }

    // Get the match with final scores
    const match = await db.query.matches.findFirst({
      where: eq(matches.id, matchId),
    });

    if (!match || match.status !== 'FINAL') {
      console.log(`[SPREAD-GRADE] Match ${matchId} not found or not FINAL`);
      return;
    }

    const homeScore = match.scoreHome || 0;
    const awayScore = match.scoreAway || 0;
    const actualTotal = homeScore + awayScore;

    // Calculate spread result
    // predictedSpread is stored as awayScore - homeScore perspective
    // Positive spread = away team favored, negative = home team favored
    // To check if home team covered: (awayScore - homeScore) < spread means home covered
    // actualSpread expressed as awayScore - homeScore
    // marketSpreadLine stored as home team spread (negative = home favoured), same convention
    const actualSpread = awayScore - homeScore;

    // Resolve market spread line: stored on prediction or fallback to staff intel
    let resolvedMarketSpreadLine: number | null = prediction.marketSpreadLine ?? null;
    if (resolvedMarketSpreadLine == null) {
      try {
        const [intel] = await db
          .select({ lineSpread: staffMatchIntel.lineSpread })
          .from(staffMatchIntel)
          .where(eq(staffMatchIntel.matchId, matchId))
          .limit(1);
        if (intel && intel.lineSpread != null) {
          resolvedMarketSpreadLine = intel.lineSpread;
          console.log(`[SPREAD-GRADE] Using staff-entered spread line: ${resolvedMarketSpreadLine}`);
        }
      } catch (staffErr) {
        console.log(`[SPREAD-GRADE] Could not fetch staff spread intel:`, staffErr);
      }
    }

    let spreadResult: 'WON' | 'LOST' | 'PUSH';
    if (resolvedMarketSpreadLine != null) {
      // Market-referenced grading:
      // AI pick: predictedSpread (away-home) vs market spread line (home perspective, same axis)
      // predictedSpread < marketSpreadLine → AI predicts home covers → HOME pick
      // predictedSpread > marketSpreadLine → AI predicts away covers → AWAY pick
      const aiSpreadPick = prediction.predictedSpread < resolvedMarketSpreadLine ? 'HOME'
        : prediction.predictedSpread > resolvedMarketSpreadLine ? 'AWAY' : null;
      // Actual outcome vs market line
      const homeCovered = actualSpread < resolvedMarketSpreadLine;
      const awayCovered = actualSpread > resolvedMarketSpreadLine;
      const push = actualSpread === resolvedMarketSpreadLine;
      if (push) {
        spreadResult = 'PUSH';
      } else if (aiSpreadPick == null) {
        // AI was exactly on market line — no pick, grade as push
        spreadResult = 'PUSH';
      } else if ((aiSpreadPick === 'HOME' && homeCovered) || (aiSpreadPick === 'AWAY' && awayCovered)) {
        spreadResult = 'WON';
      } else {
        spreadResult = 'LOST';
      }
      // Persist market spread line for audit if it came from staff intel
      if (prediction.marketSpreadLine == null && resolvedMarketSpreadLine != null) {
        await db.update(spreadPredictions)
          .set({ marketSpreadLine: resolvedMarketSpreadLine })
          .where(eq(spreadPredictions.id, prediction.id));
      }
      console.log(`[SPREAD-GRADE] Spread: Market=${resolvedMarketSpreadLine}, AI pred=${prediction.predictedSpread}, actual=${actualSpread}, pick=${aiSpreadPick}, result=${spreadResult}`);
    } else {
      // No market line — fall back to model-vs-actual direction (legacy)
      if (actualSpread < prediction.predictedSpread) {
        spreadResult = 'WON';
      } else if (actualSpread === prediction.predictedSpread) {
        spreadResult = 'PUSH';
      } else {
        spreadResult = 'LOST';
      }
      console.log(`[SPREAD-GRADE] Spread (no market line): actual=${actualSpread}, pred=${prediction.predictedSpread}, result=${spreadResult}`);
    }

    // Calculate total result - PROPER grading against market line
    let totalResult: 'OVER_WON' | 'OVER_LOST' | 'UNDER_WON' | 'UNDER_LOST' | 'PUSH' | null = null;
    
    if (prediction.marketTotalLine != null && prediction.aiTotalPick == null) {
      // AI total exactly matched the market line at prediction time — no pick → push
      totalResult = 'PUSH';
      console.log(`[SPREAD-GRADE] Totals: Market=${prediction.marketTotalLine}, AI pick was null (exactly on line), PUSH`);
    } else if (prediction.marketTotalLine != null && prediction.aiTotalPick != null) {
      // We have market data - grade properly against the market line
      const marketLine = prediction.marketTotalLine;
      const aiPick = prediction.aiTotalPick; // 'OVER' or 'UNDER'
      
      if (actualTotal > marketLine) {
        // Game went OVER the market line
        totalResult = aiPick === 'OVER' ? 'OVER_WON' : 'UNDER_LOST';
      } else if (actualTotal < marketLine) {
        // Game went UNDER the market line
        totalResult = aiPick === 'UNDER' ? 'UNDER_WON' : 'OVER_LOST';
      } else {
        // Exactly on the line - push
        totalResult = 'PUSH';
      }
      
      console.log(`[SPREAD-GRADE] Totals: Market=${marketLine}, Actual=${actualTotal}, AI Pick=${aiPick}, Result=${totalResult}`);
    } else {
      // No market data stored on the prediction — check if staff entered lines
      let staffTotalLine: number | null = null;
      let staffAiTotalPick: string | null = null;
      try {
        const [intel] = await db
          .select({ lineTotal: staffMatchIntel.lineTotal })
          .from(staffMatchIntel)
          .where(eq(staffMatchIntel.matchId, matchId))
          .limit(1);
        if (intel && intel.lineTotal != null) {
          staffTotalLine = intel.lineTotal;
          if (prediction.predictedTotal > staffTotalLine) {
            staffAiTotalPick = 'OVER';
          } else if (prediction.predictedTotal < staffTotalLine) {
            staffAiTotalPick = 'UNDER';
          }
          console.log(`[SPREAD-GRADE] Using staff-entered total line: ${staffTotalLine}, implied pick: ${staffAiTotalPick}`);
        }
      } catch (staffErr) {
        console.log(`[SPREAD-GRADE] Could not fetch staff intel:`, staffErr);
      }

      if (staffTotalLine != null && staffAiTotalPick) {
        if (actualTotal > staffTotalLine) {
          totalResult = staffAiTotalPick === 'OVER' ? 'OVER_WON' : 'UNDER_LOST';
        } else if (actualTotal < staffTotalLine) {
          totalResult = staffAiTotalPick === 'UNDER' ? 'UNDER_WON' : 'OVER_LOST';
        } else {
          totalResult = 'PUSH';
        }
        console.log(`[SPREAD-GRADE] Totals (staff line): Market=${staffTotalLine}, Actual=${actualTotal}, AI Pick=${staffAiTotalPick}, Result=${totalResult}`);
        // Persist market line onto the prediction record for future reference
        await db.update(spreadPredictions)
          .set({ marketTotalLine: staffTotalLine, aiTotalPick: staffAiTotalPick })
          .where(eq(spreadPredictions.id, prediction.id));
      } else {
        // No market data at all - just record direction without win/loss (legacy behavior)
        if (actualTotal > prediction.predictedTotal) {
          totalResult = 'OVER_WON';
        } else if (actualTotal < prediction.predictedTotal) {
          totalResult = 'UNDER_WON';
        } else {
          totalResult = 'PUSH';
        }
        console.log(`[SPREAD-GRADE] Totals (no market line): Actual=${actualTotal}, Pred=${prediction.predictedTotal}, Direction=${totalResult}`);
      }
    }

    // Calculate errors for ML learning
    const spreadError = Math.abs(actualSpread - prediction.predictedSpread);
    const totalError = Math.abs(actualTotal - prediction.predictedTotal);

    // Update the spread prediction with results and actual scores
    await db
      .update(spreadPredictions)
      .set({
        spreadResult,
        totalResult,
        actualHomeScore: homeScore,
        actualAwayScore: awayScore,
        spreadError,
        totalError,
        gradedAt: new Date(),
      })
      .where(eq(spreadPredictions.id, prediction.id));

    console.log(`[SPREAD-GRADE] Auto-graded spread prediction for match ${matchId}: Spread=${spreadResult}, Total=${totalResult} (Actual: ${awayScore}-${homeScore}, Pred: ${prediction.predictedAwayScore.toFixed(0)}-${prediction.predictedHomeScore.toFixed(0)})`);
  } catch (error) {
    console.error(`[SPREAD-GRADE] Error auto-grading spread prediction for match ${matchId}:`, error);
  }
}

// ============================================================================
// NIGHTLY BIAS COMPUTATION — called by cron at ~2 AM UTC
// ============================================================================

/**
 * Compute per-team score bias from the last 60 days of graded spread_predictions
 * and upsert the results into team_score_bias for fast lookup.
 * Requires ≥5 samples per team to store a row.
 */
export async function computeTeamScoreBias(): Promise<void> {
  console.log("[BIAS-COMPUTE] Starting nightly team score bias computation...");
  try {
    // Compute per-team bias from last 60 days — home appearances and away appearances separately
    // so we capture directional (home vs away) MAE and signed bias.
    const result = await db.execute(sql`
      WITH home_stats AS (
        SELECT
          m.home_team_id                                       AS team_id,
          sp.league,
          'home'                                               AS venue,
          COUNT(*)::int                                        AS n,
          AVG(ABS(sp.predicted_home_score - sp.actual_home_score))::float  AS mae_score,
          AVG(sp.predicted_home_score - sp.actual_home_score)::float        AS avg_score_bias,
          AVG(
            (sp.predicted_home_score + sp.predicted_away_score) -
            (sp.actual_home_score   + sp.actual_away_score)
          )::float                                             AS avg_total_bias,
          AVG(
            (sp.predicted_home_score - sp.predicted_away_score) -
            (sp.actual_home_score   - sp.actual_away_score)
          )::float                                             AS avg_spread_bias
        FROM spread_predictions sp
        JOIN matches m ON sp.match_id = m.id
        WHERE sp.spread_result IS NOT NULL
          AND sp.actual_home_score IS NOT NULL
          AND sp.actual_away_score IS NOT NULL
          AND sp.created_at >= NOW() - INTERVAL '60 days'
          AND (sp.actual_home_score + sp.actual_away_score) > 0
          AND sp.predicted_total <= (sp.actual_home_score + sp.actual_away_score) * 5
        GROUP BY m.home_team_id, sp.league
        HAVING COUNT(*) >= 3
      ),
      away_stats AS (
        SELECT
          m.away_team_id                                       AS team_id,
          sp.league,
          'away'                                               AS venue,
          COUNT(*)::int                                        AS n,
          AVG(ABS(sp.predicted_away_score - sp.actual_away_score))::float  AS mae_score,
          AVG(sp.predicted_away_score - sp.actual_away_score)::float        AS avg_score_bias,
          AVG(
            (sp.predicted_home_score + sp.predicted_away_score) -
            (sp.actual_home_score   + sp.actual_away_score)
          )::float                                             AS avg_total_bias,
          AVG(
            (sp.predicted_away_score - sp.predicted_home_score) -
            (sp.actual_away_score   - sp.actual_home_score)
          )::float                                             AS avg_spread_bias
        FROM spread_predictions sp
        JOIN matches m ON sp.match_id = m.id
        WHERE sp.spread_result IS NOT NULL
          AND sp.actual_home_score IS NOT NULL
          AND sp.actual_away_score IS NOT NULL
          AND sp.created_at >= NOW() - INTERVAL '60 days'
          AND (sp.actual_home_score + sp.actual_away_score) > 0
          AND sp.predicted_total <= (sp.actual_home_score + sp.actual_away_score) * 5
        GROUP BY m.away_team_id, sp.league
        HAVING COUNT(*) >= 3
      ),
      combined AS (
        SELECT
          team_id, league,
          SUM(n)::int                                   AS total_n,
          -- Total bias: pool home + away weighted by sample count
          (SUM(avg_total_bias * n) / NULLIF(SUM(n), 0))::float  AS avg_total_bias,
          (SUM(avg_spread_bias * n) / NULLIF(SUM(n), 0))::float AS avg_spread_bias,
          MAX(CASE WHEN venue = 'home' THEN mae_score  END)::float AS mae_home,
          MAX(CASE WHEN venue = 'away' THEN mae_score  END)::float AS mae_away,
          MAX(CASE WHEN venue = 'home' THEN avg_score_bias END)::float AS avg_home_bias,
          MAX(CASE WHEN venue = 'away' THEN avg_score_bias END)::float AS avg_away_bias
        FROM (
          SELECT team_id, league, venue, n, avg_total_bias, avg_spread_bias, mae_score, avg_score_bias FROM home_stats
          UNION ALL
          SELECT team_id, league, venue, n, avg_total_bias, avg_spread_bias, mae_score, avg_score_bias FROM away_stats
        ) all_stats
        GROUP BY team_id, league
        HAVING SUM(n) >= 5
      )
      SELECT * FROM combined
    `);

    const rows = result.rows as any[];
    let upsertCount = 0;

    for (const row of rows) {
      const n = parseInt(row.total_n);
      const avgTotalBias = parseFloat(row.avg_total_bias) || 0;
      const avgSpreadBias = parseFloat(row.avg_spread_bias) || 0;
      const maeHome = row.mae_home !== null ? parseFloat(row.mae_home) : null;
      const maeAway = row.mae_away !== null ? parseFloat(row.mae_away) : null;
      const avgHomeBias = row.avg_home_bias !== null ? parseFloat(row.avg_home_bias) : null;
      const avgAwayBias = row.avg_away_bias !== null ? parseFloat(row.avg_away_bias) : null;

      const values = {
        teamId: row.team_id,
        league: row.league,
        avgTotalBias: Math.max(-10, Math.min(10, avgTotalBias)),
        avgSpreadBias: Math.max(-10, Math.min(10, avgSpreadBias)),
        maeHome,
        maeAway,
        avgHomeBias: avgHomeBias !== null ? Math.max(-10, Math.min(10, avgHomeBias)) : null,
        avgAwayBias: avgAwayBias !== null ? Math.max(-10, Math.min(10, avgAwayBias)) : null,
        sampleCount: n,
        lastUpdated: new Date(),
      };

      await db
        .insert(teamScoreBias)
        .values(values)
        .onConflictDoUpdate({
          target: [teamScoreBias.teamId, teamScoreBias.league],
          set: values,
        });
      upsertCount++;
    }

    console.log(`[BIAS-COMPUTE] Done. Upserted bias for ${upsertCount} team/league pairs.`);
  } catch (err) {
    console.error("[BIAS-COMPUTE] Error computing team score bias:", err);
    throw err;
  }
}

/**
 * Compute per-league daily MAE metrics for a given date (defaults to yesterday)
 * and upsert into score_projection_metrics_daily.
 */
export async function populateDailyScoreProjectionMetrics(dateKey?: string): Promise<void> {
  const key = dateKey ?? (() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toISOString().split("T")[0];
  })();

  console.log(`[SCORE-METRICS] Computing daily score projection metrics for ${key}...`);

  try {
    const result = await db.execute(sql`
      SELECT
        sp.league,
        COUNT(*)::int                              AS n,
        AVG(ABS(sp.actual_home_score - sp.predicted_home_score))::float AS mae_home,
        AVG(ABS(sp.actual_away_score - sp.predicted_away_score))::float AS mae_away,
        AVG(ABS(sp.spread_error))::float           AS mae_spread,
        AVG(ABS(sp.total_error))::float            AS mae_total,
        AVG(
          (sp.predicted_home_score + sp.predicted_away_score) -
          (sp.actual_home_score   + sp.actual_away_score)
        )::float                                   AS avg_total_bias
      FROM spread_predictions sp
      JOIN matches m ON sp.match_id = m.id
      WHERE sp.spread_result IS NOT NULL
        AND sp.actual_home_score IS NOT NULL
        AND sp.actual_away_score IS NOT NULL
        AND DATE(m.start_time AT TIME ZONE 'UTC') = ${key}::date
      GROUP BY sp.league
    `);

    const rows = result.rows as any[];
    if (rows.length === 0) {
      console.log(`[SCORE-METRICS] No graded predictions found for ${key}, skipping.`);
      return;
    }

    for (const row of rows) {
      await db
        .insert(scoreProjectionMetricsDaily)
        .values({
          league: row.league,
          dateKey: key,
          maeHome: row.mae_home !== null ? parseFloat(row.mae_home) : null,
          maeAway: row.mae_away !== null ? parseFloat(row.mae_away) : null,
          maeSpread: row.mae_spread !== null ? parseFloat(row.mae_spread) : null,
          maeTotal: row.mae_total !== null ? parseFloat(row.mae_total) : null,
          avgTotalBias: row.avg_total_bias !== null ? parseFloat(row.avg_total_bias) : null,
          sampleCount: parseInt(row.n),
          createdAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [scoreProjectionMetricsDaily.league, scoreProjectionMetricsDaily.dateKey],
          set: {
            maeHome: row.mae_home !== null ? parseFloat(row.mae_home) : null,
            maeAway: row.mae_away !== null ? parseFloat(row.mae_away) : null,
            maeSpread: row.mae_spread !== null ? parseFloat(row.mae_spread) : null,
            maeTotal: row.mae_total !== null ? parseFloat(row.mae_total) : null,
            avgTotalBias: row.avg_total_bias !== null ? parseFloat(row.avg_total_bias) : null,
            sampleCount: parseInt(row.n),
          },
        });
    }

    console.log(`[SCORE-METRICS] Done. Stored metrics for ${rows.length} leagues on ${key}.`);
  } catch (err) {
    console.error("[SCORE-METRICS] Error computing daily metrics:", err);
    throw err;
  }
}
