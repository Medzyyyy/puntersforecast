import { db } from '../../db';
import { matches, predictions, grading, spreadPredictions, teams, teamEloDaily, teamBettingPatterns, propTips } from '@shared/schema';
import { eq, and, inArray, desc, sql, isNull, isNotNull, gte } from 'drizzle-orm';
import { SportConfig } from '../config/sports';
import { getCache, getStaleEntry, setCache, CACHE_TTL, STALE_MODE } from '../utils/cache';
import { calculateEdge, confidenceRating, removeVig } from '../utils/odds';
import { getEloProbability } from '../../services/ml/elo-engine';
import { logApiError } from '../utils/errorLog';
import { getESPNOddsMap, lookupMoneyline, type MoneylineMap } from '../../services/espn-odds';
import { getAFLNRLOddsMap, americanToImpliedProb, americanToDecimal } from '../../services/odds-api';

export const MODEL_VERSION = 'v1.7';

export class DataUnavailableError extends Error {
  constructor(message = 'Data temporarily unavailable') {
    super(message);
    this.name = 'DataUnavailableError';
  }
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function getTodayUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'unknown';
}

function computeMinutesToStart(commenceTime: string): number {
  return Math.floor((new Date(commenceTime).getTime() - Date.now()) / 60000);
}

function computeIsLive(status: string): boolean {
  return status === 'LIVE';
}

function fairOddsDecimal(prob: number): number {
  if (prob <= 0) return 99.999;
  return round3(1 / prob);
}

function kellyFraction(modelProb: number, decimalOdds: number): number {
  if (decimalOdds <= 1) return 0;
  const k = (modelProb * decimalOdds - 1) / (decimalOdds - 1);
  return round3(Math.min(0.25, Math.max(0, k)));
}

function kellyFromSignal(modelProb: number): number {
  const fair = fairOddsDecimal(modelProb);
  if (fair <= 1) return 0;
  const edge = modelProb - 0.5;
  const k = edge / (fair - 1);
  return round3(Math.min(0.25, Math.max(0, k)));
}

function atsLast10(results: string[] | null): string | null {
  if (!results || results.length === 0) return null;
  const last10 = results.slice(-10);
  const wins = last10.filter(r => r === 'W').length;
  const losses = last10.filter(r => r === 'L').length;
  const pushes = last10.filter(r => r === 'P').length;
  return `${wins}-${losses}-${pushes}`;
}

function computeSignalStrength(
  spreadConf: number | null,
  modelProb: number,
  atsWinPct: number | null
): number {
  const sc = spreadConf != null ? Math.min(100, Math.max(0, spreadConf)) : 50;
  const cp = Math.min(100, Math.max(0, modelProb * 100));
  const ats = atsWinPct != null ? Math.min(100, Math.max(0, atsWinPct * 100)) : 50;
  return Math.round(sc * 0.5 + cp * 0.3 + ats * 0.2);
}

interface GameRow {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamId: string;
  awayTeamId: string;
  commenceTime: string;
  status: string;
}

export interface SoccerTeamAdvancedStats {
  npxg_per90: number | null;          // Non-penalty expected goals per 90 (attack quality)
  npxg_against_per90: number | null;  // Opponent npxG per 90 (defensive quality)
  ppda: number | null;                // Passes allowed per defensive action (raw; lower = more intense press)
  pressing_intensity: number | null;  // 0–10 score derived from PPDA (10 = elite press)
  progressive_carries_per90: number | null;
  progressive_passes_per90: number | null;
}

export interface SoccerAdvancedStats {
  home: SoccerTeamAdvancedStats;
  away: SoccerTeamAdvancedStats;
  // Derived signal: significant PPDA mismatch suggests pressing-style mismatch risk
  pressing_mismatch: boolean;         // true when pressing_intensity diff > 2.0
  npxg_net_edge: number | null;       // (home npxG − away npxGA) − (away npxG − home npxGA)
  data_source: 'fbref';
}

export interface ProbabilityResult {
  matchId: string;
  game: string;
  home_team: string;
  away_team: string;
  homeTeamId: string;  // DB team ID — used for transfer context lookup
  awayTeamId: string;  // DB team ID — used for transfer context lookup
  home_team_prob: number;
  away_team_prob: number;
  draw_prob?: number;
  // Core projection intelligence (from pattern + ESPN blend pipeline)
  projected_home_score: number | null;
  projected_away_score: number | null;
  predicted_spread: number | null;      // Negative = home favored (e.g., -5.5)
  predicted_total: number | null;       // Combined projected score (over/under line)
  spread_confidence: number | null;     // 50–100
  key_factors: string[] | null;         // e.g., ["LeBron James out [KEY IMPACT]", "GSW strong defense"]
  model_source: string;
  generated_at: string;
  cached: boolean;
  commence_time: string;
  // Bot-friendly timing fields
  minutes_to_start: number;
  is_live: boolean;
  // Raw model win probabilities (always present, all three sum to 1.0 when draw is applicable)
  raw_home_prob?: number;
  raw_away_prob?: number;
  raw_draw_prob?: number | null;
  // Elo ratings — the single largest driver of the model (0.35–0.45 weight across leagues)
  home_elo: number | null;
  away_elo: number | null;
  elo_gap: number | null;   // home - away (positive = home is stronger by this many Elo points)
  // League-level model track record across the last 300 graded predictions
  league_model_accuracy: {
    win_pct: number;       // fraction of graded picks that were correct (e.g. 0.614 = 61.4%)
    sample_count: number;  // total graded predictions used for this figure
    brier_score: number | null;  // calibration score (lower = better; 0.25 = coin-flip baseline)
  } | null;
  // Soccer-specific advanced stats (EPL only — other competitions deprecated)
  advanced_stats?: SoccerAdvancedStats | null;
}

export interface ValueBetResult {
  matchId: string;
  home_team: string;
  away_team: string;
  game: string;
  selection: string;
  model_probability: number;
  implied_probability: number | null;
  book_odds: number | null;
  edge: number;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  commence_time: string;
  odds_source: 'model_only' | 'external';
  // Bot-friendly stake-sizing fields
  fair_odds_decimal: number;
  kelly_fraction: number | null;   // null when odds_source is 'model_only' (no real line to size against)
  minutes_to_start: number;
  is_live: boolean;
  line_movement?: {
    direction: 'STEAM' | 'DRIFT' | 'STABLE';
    previous_home_odds: number;
    previous_away_odds: number;
    home_move_pct: number;
    away_move_pct: number;
  };
}

export interface ExternalOdds {
  home_team: string;
  away_team: string;
  home_decimal_odds: number;
  away_decimal_odds: number;
}

export interface HistoricalResult {
  game: string;
  date: string;
  season: number;
  our_pick: string;
  result: 'WIN' | 'LOSS';
  final_score: string;
  confidence_pct: number;
  raw_home_prob: number | null;
  raw_away_prob: number | null;
  raw_draw_prob: number | null;
  brier_score_contribution: number | null;
}

export interface StaleResponse<T> {
  data: T[];
  stale: true;
  stale_reason: string;
  stale_at: string;
}

// Window of upcoming games considered "active" for trading signals: today plus
// the next 3 days. Bettors need edge%, Kelly, and market fair odds well before
// tipoff (line shopping is a multi-day activity), so a today-only filter starves
// MatchDetail of signalData for any game more than ~24h out. 4 days covers a
// typical NBA/NFL/MLB upcoming slate without bloating cache size.
const SIGNAL_WINDOW_DAYS = 4;

async function getUpcomingGames(sport: SportConfig): Promise<GameRow[]> {
  const today = getTodayUTC();

  const rows = await db
    .select({
      id: matches.id,
      homeTeamId: matches.homeTeamId,
      awayTeamId: matches.awayTeamId,
      startTime: matches.startTime,
      status: matches.status,
    })
    .from(matches)
    .where(
      and(
        eq(matches.league, sport.id),
        inArray(matches.status, ['SCHEDULED', 'LIVE']),
        sql`(${matches.startTime} AT TIME ZONE 'UTC')::date >= ${today}::date`,
        sql`(${matches.startTime} AT TIME ZONE 'UTC')::date < (${today}::date + (${SIGNAL_WINDOW_DAYS} || ' days')::interval)`
      )
    )
    .orderBy(matches.startTime);

  if (rows.length === 0) return [];

  const teamIds = [...new Set([...rows.map(r => r.homeTeamId), ...rows.map(r => r.awayTeamId)])];
  const teamRows = await db
    .select({ id: teams.id, name: teams.name })
    .from(teams)
    .where(inArray(teams.id, teamIds));

  const teamMap = new Map(teamRows.map(t => [t.id, t.name]));

  return rows.map(r => ({
    matchId: r.id,
    homeTeam: teamMap.get(r.homeTeamId) ?? r.homeTeamId,
    awayTeam: teamMap.get(r.awayTeamId) ?? r.awayTeamId,
    homeTeamId: r.homeTeamId,
    awayTeamId: r.awayTeamId,
    commenceTime: r.startTime instanceof Date ? r.startTime.toISOString() : String(r.startTime),
    status: r.status ?? 'SCHEDULED',
  }));
}

function safeParseJsonArray(raw: string | null | undefined): string[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function probabilitiesViaSpread(
  sport: SportConfig,
  games: GameRow[]
): Promise<ProbabilityResult[]> {
  const matchIds = games.map(g => g.matchId);

  const spreadRows = await db
    .select({
      matchId: spreadPredictions.matchId,
      predictedHomeScore: spreadPredictions.predictedHomeScore,
      predictedAwayScore: spreadPredictions.predictedAwayScore,
      predictedSpread: spreadPredictions.predictedSpread,
      predictedTotal: spreadPredictions.predictedTotal,
      spreadConfidence: spreadPredictions.spreadConfidence,
      keyFactors: spreadPredictions.keyFactors,
      modelVersion: spreadPredictions.modelVersion,
      createdAt: spreadPredictions.createdAt,
    })
    .from(spreadPredictions)
    .where(inArray(spreadPredictions.matchId, matchIds))
    .orderBy(desc(spreadPredictions.createdAt));

  const spreadMap = new Map<string, typeof spreadRows[0]>();
  for (const row of spreadRows) {
    if (!spreadMap.has(row.matchId)) spreadMap.set(row.matchId, row);
  }

  const results: ProbabilityResult[] = [];

  for (const game of games) {
    const spread = spreadMap.get(game.matchId);
    if (!spread || spread.predictedHomeScore == null || spread.predictedAwayScore == null) continue;

    const margin = (spread.predictedHomeScore ?? 0) - (spread.predictedAwayScore ?? 0);
    const homeProb = round3(1 / (1 + Math.exp(-margin / sport.scoreScale)));
    const rowVersion = spread.modelVersion ?? MODEL_VERSION;

    results.push({
      matchId: game.matchId,
      game: `${game.homeTeam} vs ${game.awayTeam}`,
      home_team: game.homeTeam,
      away_team: game.awayTeam,
      homeTeamId: game.homeTeamId,
      awayTeamId: game.awayTeamId,
      home_team_prob: homeProb,
      away_team_prob: round3(1 - homeProb),
      raw_home_prob: homeProb,
      raw_away_prob: round3(1 - homeProb),
      raw_draw_prob: null,
      projected_home_score: spread.predictedHomeScore ?? null,
      projected_away_score: spread.predictedAwayScore ?? null,
      predicted_spread: spread.predictedSpread ?? null,
      predicted_total: spread.predictedTotal ?? null,
      spread_confidence: spread.spreadConfidence ?? null,
      key_factors: safeParseJsonArray(spread.keyFactors),
      model_source: `spread_prediction_v${rowVersion}`,
      generated_at: spread.createdAt instanceof Date
        ? spread.createdAt.toISOString()
        : String(spread.createdAt),
      cached: false,
      commence_time: game.commenceTime,
      minutes_to_start: computeMinutesToStart(game.commenceTime),
      is_live: computeIsLive(game.status),
      home_elo: null,
      away_elo: null,
      elo_gap: null,
      league_model_accuracy: null,
    });
  }

  return results;
}

async function probabilitiesViaConfidence(
  sport: SportConfig,
  games: GameRow[],
  excludeMatchIds?: Set<string>
): Promise<ProbabilityResult[]> {
  const matchIds = excludeMatchIds
    ? games.map(g => g.matchId).filter(id => !excludeMatchIds.has(id))
    : games.map(g => g.matchId);

  if (matchIds.length === 0) return [];

  const predRows = await db
    .select({
      matchId: predictions.matchId,
      machinePick: predictions.machinePick,
      confidencePct: predictions.confidencePct,
      analyticsWinProb: predictions.analyticsWinProb,
      analysisAt: predictions.analysisAt,
    })
    .from(predictions)
    .where(inArray(predictions.matchId, matchIds))
    .orderBy(desc(predictions.analysisAt));

  const predMap = new Map<string, typeof predRows[0]>();
  for (const row of predRows) {
    if (!predMap.has(row.matchId)) predMap.set(row.matchId, row);
  }

  const gameMap = new Map(games.map(g => [g.matchId, g]));
  const results: ProbabilityResult[] = [];

  for (const matchId of matchIds) {
    const pred = predMap.get(matchId);
    const game = gameMap.get(matchId);
    if (!pred || !game || pred.machinePick == null || pred.confidencePct == null) continue;

    let homeProb: number;
    let awayProb: number;

    if (pred.analyticsWinProb != null) {
      // Use the per-match analytics probability (home team win %) — much more
      // accurate than the low-resolution confidence_pct buckets (38/43/50/53…)
      homeProb = round3(pred.analyticsWinProb);
      awayProb = round3(1 - pred.analyticsWinProb);
    } else {
      // Fallback: treat confidence_pct as the probability for the picked direction
      const conf = pred.confidencePct / 100;
      if (pred.machinePick === 'HOME') {
        homeProb = round3(conf);
        awayProb = round3(1 - conf);
      } else if (pred.machinePick === 'AWAY') {
        awayProb = round3(conf);
        homeProb = round3(1 - conf);
      } else {
        continue;
      }
    }

    const entry: ProbabilityResult = {
      matchId: game.matchId,
      game: `${game.homeTeam} vs ${game.awayTeam}`,
      home_team: game.homeTeam,
      away_team: game.awayTeam,
      homeTeamId: game.homeTeamId,
      awayTeamId: game.awayTeamId,
      home_team_prob: homeProb,
      away_team_prob: awayProb,
      raw_home_prob: homeProb,
      raw_away_prob: awayProb,
      raw_draw_prob: null,
      projected_home_score: null,
      projected_away_score: null,
      predicted_spread: null,
      predicted_total: null,
      spread_confidence: null,
      key_factors: null,
      model_source: 'confidence_pct',
      generated_at: pred.analysisAt instanceof Date
        ? pred.analysisAt.toISOString()
        : String(pred.analysisAt ?? new Date()),
      cached: false,
      commence_time: game.commenceTime,
      minutes_to_start: computeMinutesToStart(game.commenceTime),
      is_live: computeIsLive(game.status),
      home_elo: null,
      away_elo: null,
      elo_gap: null,
      league_model_accuracy: null,
    };

    if (sport.drawPossible && homeProb < 0.60 && awayProb < 0.60) {
      const dp = round3(1 - homeProb - awayProb);
      entry.draw_prob = dp;
      entry.raw_draw_prob = dp;
    }

    results.push(entry);
  }

  return results;
}

async function probabilitiesViaElo(
  sport: SportConfig,
  games: GameRow[]
): Promise<ProbabilityResult[]> {
  const allTeamIds = [...new Set([...games.map(g => g.homeTeamId), ...games.map(g => g.awayTeamId)])];

  const eloRows = await db
    .select({ teamId: teamEloDaily.teamId, eloPre: teamEloDaily.eloPre })
    .from(teamEloDaily)
    .where(inArray(teamEloDaily.teamId, allTeamIds))
    .orderBy(desc(teamEloDaily.date))
    .limit(allTeamIds.length * 5);

  const eloMap = new Map<string, number>();
  for (const row of eloRows) {
    if (!eloMap.has(row.teamId)) eloMap.set(row.teamId, row.eloPre);
  }

  const results: ProbabilityResult[] = [];

  for (const game of games) {
    const homeElo = eloMap.get(game.homeTeamId);
    const awayElo = eloMap.get(game.awayTeamId);
    if (homeElo == null || awayElo == null) continue;

    const homeProb = round3(getEloProbability(homeElo, awayElo));

    results.push({
      matchId: game.matchId,
      game: `${game.homeTeam} vs ${game.awayTeam}`,
      home_team: game.homeTeam,
      away_team: game.awayTeam,
      homeTeamId: game.homeTeamId,
      awayTeamId: game.awayTeamId,
      home_team_prob: homeProb,
      away_team_prob: round3(1 - homeProb),
      raw_home_prob: homeProb,
      raw_away_prob: round3(1 - homeProb),
      raw_draw_prob: null,
      projected_home_score: null,
      projected_away_score: null,
      predicted_spread: null,
      predicted_total: null,
      spread_confidence: null,
      key_factors: null,
      model_source: 'elo',
      generated_at: new Date().toISOString(),
      cached: false,
      commence_time: game.commenceTime,
      minutes_to_start: computeMinutesToStart(game.commenceTime),
      is_live: computeIsLive(game.status),
      home_elo: Math.round(homeElo),
      away_elo: Math.round(awayElo),
      elo_gap: Math.round(homeElo - awayElo),
      league_model_accuracy: null,
    });
  }

  return results;
}

async function computeProbabilitiesForGames(
  sport: SportConfig,
  games: GameRow[]
): Promise<ProbabilityResult[]> {
  switch (sport.modelType) {
    case 'spread_prediction': {
      const spreadResults = await probabilitiesViaSpread(sport, games);
      const coveredIds = new Set(spreadResults.map(r => r.matchId));
      const uncoveredGames = games.filter(g => !coveredIds.has(g.matchId));
      if (uncoveredGames.length === 0) return spreadResults;
      const fallbackResults = await probabilitiesViaConfidence(sport, uncoveredGames);
      return [...spreadResults, ...fallbackResults];
    }
    case 'confidence_pct': {
      return probabilitiesViaConfidence(sport, games);
    }
    case 'elo_only': {
      return probabilitiesViaElo(sport, games);
    }
    default: {
      return probabilitiesViaSpread(sport, games);
    }
  }
}

export async function getModelProbabilities(
  sport: SportConfig
): Promise<ProbabilityResult[] | StaleResponse<ProbabilityResult>> {
  const cacheKey = `${sport.id}:probabilities`;

  if (STALE_MODE) {
    const stale = getStaleEntry<ProbabilityResult[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'stale_mode', stale_at: stale.cachedAt };
    }
    return [];
  }

  const cached = getCache<ProbabilityResult[]>(cacheKey);
  if (cached) {
    return cached.data.map(r => ({ ...r, cached: true }));
  }

  let games: GameRow[];
  try {
    games = await getUpcomingGames(sport);
  } catch (err: unknown) {
    logApiError('probabilities', sport.slug, errorMessage(err));
    const stale = getStaleEntry<ProbabilityResult[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'db_error', stale_at: stale.cachedAt };
    }
    throw new DataUnavailableError();
  }

  if (games.length === 0) {
    setCache(cacheKey, [], CACHE_TTL.PROBABILITIES);
    return [];
  }

  let results: ProbabilityResult[];
  try {
    results = await computeProbabilitiesForGames(sport, games);
  } catch (err: unknown) {
    logApiError('probabilities', sport.slug, errorMessage(err));
    const stale = getStaleEntry<ProbabilityResult[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'db_error', stale_at: stale.cachedAt };
    }
    throw new DataUnavailableError();
  }

  // Enrich soccer leagues with FBref advanced squad stats (npxG, PPDA, progressive play, etc.)
  // EPL only — FBref coverage is scoped to match platform sport selection.
  const FBREF_V1_LEAGUES = new Set(['epl']);
  if (FBREF_V1_LEAGUES.has(sport.slug) && results.length > 0) {
    try {
      const { getFBrefMatchStats } = await import('../../services/fbref');
      // Sequential to avoid racing the FBref rate-limit delay; single-flight mutex in the
      // service layer prevents duplicate fetches if two matches share the same league.
      for (const result of results) {
        try {
          const leagueKey = sport.slug.toUpperCase().replace('-', '_');
          const fbref = await getFBrefMatchStats(result.home_team, result.away_team, leagueKey);
          if (fbref.home || fbref.away) {
            const homePress = fbref.home?.pressingIntensity ?? null;
            const awayPress = fbref.away?.pressingIntensity ?? null;
            const pressMismatch = homePress !== null && awayPress !== null
              ? Math.abs(homePress - awayPress) > 2.0
              : false;
            const homeNpxG = fbref.home?.npxGPer90 ?? null;
            const awayNpxG = fbref.away?.npxGPer90 ?? null;
            const homeNpxGA = fbref.home?.npxGAPer90 ?? null;
            const awayNpxGA = fbref.away?.npxGAPer90 ?? null;
            const npxgNetEdge =
              (homeNpxG !== null && awayNpxGA !== null && awayNpxG !== null && homeNpxGA !== null)
                ? Math.round(((homeNpxG - awayNpxGA) - (awayNpxG - homeNpxGA)) * 100) / 100
                : null;
            result.advanced_stats = {
              home: {
                npxg_per90: fbref.home?.npxGPer90 ?? null,
                npxg_against_per90: fbref.home?.npxGAPer90 ?? null,
                ppda: fbref.home?.ppda ?? null,
                pressing_intensity: homePress,
                progressive_carries_per90: fbref.home?.progCarriesPer90 ?? null,
                progressive_passes_per90: fbref.home?.progPassesPer90 ?? null,
              },
              away: {
                npxg_per90: fbref.away?.npxGPer90 ?? null,
                npxg_against_per90: fbref.away?.npxGAPer90 ?? null,
                ppda: fbref.away?.ppda ?? null,
                pressing_intensity: awayPress,
                progressive_carries_per90: fbref.away?.progCarriesPer90 ?? null,
                progressive_passes_per90: fbref.away?.progPassesPer90 ?? null,
              },
              pressing_mismatch: pressMismatch,
              npxg_net_edge: npxgNetEdge,
              data_source: 'fbref',
            };
          }
        } catch {
          // Non-critical: FBref enrichment failure must not break the v1 response
        }
      }
    } catch {
      // Import failure is non-critical
    }
  }

  // ── Elo enrichment ─────────────────────────────────────────────────────────
  // Attach the two teams' current Elo ratings and gap to every result so
  // API consumers can see the underlying strength metric driving the model.
  // Runs after FBref enrichment so a single teamEloDaily query covers all games.
  if (results.length > 0) {
    try {
      const allTeamIds = [...new Set(results.flatMap(r => [r.homeTeamId, r.awayTeamId]))];
      if (allTeamIds.length > 0) {
        const eloRows = await db
          .select({ teamId: teamEloDaily.teamId, eloPre: teamEloDaily.eloPre })
          .from(teamEloDaily)
          .where(inArray(teamEloDaily.teamId, allTeamIds))
          .orderBy(desc(teamEloDaily.date))
          .limit(allTeamIds.length * 5);

        const eloMap = new Map<string, number>();
        for (const row of eloRows) {
          if (!eloMap.has(row.teamId)) eloMap.set(row.teamId, row.eloPre);
        }

        for (const result of results) {
          if (result.home_elo === null) {
            const hElo = eloMap.get(result.homeTeamId) ?? null;
            const aElo = eloMap.get(result.awayTeamId) ?? null;
            result.home_elo = hElo !== null ? Math.round(hElo) : null;
            result.away_elo = aElo !== null ? Math.round(aElo) : null;
            result.elo_gap = hElo !== null && aElo !== null ? Math.round(hElo - aElo) : null;
          }
        }
      }
    } catch {
      // Non-critical — Elo enrichment must not break the v1 response
    }
  }

  // ── League model accuracy ──────────────────────────────────────────────────
  // Compute win% and Brier score over the last 300 graded predictions for this
  // league and attach to every result. Gives API consumers honest accuracy
  // context right in the response without a separate /accuracy API call.
  if (results.length > 0) {
    try {
      const accuracyRows = await db
        .select({
          isMachineCorrect: grading.isMachineCorrect,
          analyticsWinProb: predictions.analyticsWinProb,
        })
        .from(grading)
        .innerJoin(matches, eq(matches.id, grading.matchId))
        .innerJoin(predictions, eq(predictions.matchId, grading.matchId))
        .where(
          and(
            eq(matches.league, sport.id),
            eq(matches.status, 'FINAL'),
          )
        )
        .orderBy(desc(matches.startTime))
        .limit(300);

      if (accuracyRows.length > 0) {
        const winCount = accuracyRows.filter(r => r.isMachineCorrect === true).length;
        const winPct = round3(winCount / accuracyRows.length);

        // Brier score: mean squared error of win probability vs binary outcome
        const brierRows = accuracyRows.filter(r => r.analyticsWinProb != null);
        let brierScore: number | null = null;
        if (brierRows.length > 0) {
          const brierSum = brierRows.reduce((sum, r) => {
            const prob = r.analyticsWinProb!;
            const outcome = r.isMachineCorrect ? 1 : 0;
            return sum + Math.pow(prob - outcome, 2);
          }, 0);
          brierScore = round3(brierSum / brierRows.length);
        }

        const trackRecord = {
          win_pct: winPct,
          sample_count: accuracyRows.length,
          brier_score: brierScore,
        };

        for (const result of results) {
          result.league_model_accuracy = trackRecord;
        }
      }
    } catch {
      // Non-critical — accuracy enrichment must not break the v1 response
    }
  }

  setCache(cacheKey, results, CACHE_TTL.PROBABILITIES);
  return results;
}

export async function getValueBets(
  sport: SportConfig,
  externalOdds?: ExternalOdds[]
): Promise<ValueBetResult[] | StaleResponse<ValueBetResult>> {
  const useExternalOdds = externalOdds && externalOdds.length > 0;
  const cacheKey = `${sport.id}:value-bets`;

  if (STALE_MODE) {
    const stale = getStaleEntry<ValueBetResult[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'stale_mode', stale_at: stale.cachedAt };
    }
    return [];
  }

  if (!useExternalOdds) {
    const cached = getCache<ValueBetResult[]>(cacheKey);
    if (cached) return cached.data;
  }

  let probsResult: ProbabilityResult[] | StaleResponse<ProbabilityResult>;
  try {
    probsResult = await getModelProbabilities(sport);
  } catch (err: unknown) {
    if (err instanceof DataUnavailableError) {
      if (!useExternalOdds) {
        const stale = getStaleEntry<ValueBetResult[]>(cacheKey);
        if (stale) {
          return { data: stale.data, stale: true, stale_reason: 'db_error', stale_at: stale.cachedAt };
        }
      }
      throw err;
    }
    logApiError('value-bets', sport.slug, errorMessage(err));
    if (!useExternalOdds) {
      const stale = getStaleEntry<ValueBetResult[]>(cacheKey);
      if (stale) {
        return { data: stale.data, stale: true, stale_reason: 'db_error', stale_at: stale.cachedAt };
      }
    }
    throw new DataUnavailableError();
  }

  const isStaleProbs = !Array.isArray(probsResult);
  const probs = isStaleProbs ? (probsResult as StaleResponse<ProbabilityResult>).data : probsResult as ProbabilityResult[];
  if (probs.length === 0) {
    if (!useExternalOdds) setCache(cacheKey, [], CACHE_TTL.VALUE_BETS);
    return [];
  }

  const results: ValueBetResult[] = [];

  if (useExternalOdds) {
    const oddsMap = new Map<string, ExternalOdds>();
    for (const o of externalOdds!) {
      oddsMap.set(`${o.home_team}|${o.away_team}`, o);
    }

    for (const prob of probs) {
      const oddsEntry = oddsMap.get(`${prob.home_team}|${prob.away_team}`);
      if (!oddsEntry) continue;

      const rawHomeImplied = 1 / oddsEntry.home_decimal_odds;
      const rawAwayImplied = 1 / oddsEntry.away_decimal_odds;
      const { homeProb: fairHome, awayProb: fairAway } = removeVig(rawHomeImplied, rawAwayImplied);

      const homeEdge = calculateEdge(prob.home_team_prob, fairHome);
      const awayEdge = calculateEdge(prob.away_team_prob, fairAway);

      if (homeEdge > 0) {
        results.push({
          matchId: prob.matchId,
          home_team: prob.home_team,
          away_team: prob.away_team,
          game: prob.game,
          selection: prob.home_team,
          model_probability: prob.home_team_prob,
          implied_probability: round3(fairHome),
          book_odds: oddsEntry.home_decimal_odds,
          edge: homeEdge,
          confidence: confidenceRating(homeEdge),
          commence_time: prob.commence_time,
          odds_source: 'external',
          fair_odds_decimal: fairOddsDecimal(prob.home_team_prob),
          kelly_fraction: kellyFraction(prob.home_team_prob, oddsEntry.home_decimal_odds),
          minutes_to_start: prob.minutes_to_start,
          is_live: prob.is_live,
        });
      }
      if (awayEdge > 0) {
        results.push({
          matchId: prob.matchId,
          home_team: prob.home_team,
          away_team: prob.away_team,
          game: prob.game,
          selection: prob.away_team,
          model_probability: prob.away_team_prob,
          implied_probability: round3(fairAway),
          book_odds: oddsEntry.away_decimal_odds,
          edge: awayEdge,
          confidence: confidenceRating(awayEdge),
          commence_time: prob.commence_time,
          odds_source: 'external',
          fair_odds_decimal: fairOddsDecimal(prob.away_team_prob),
          kelly_fraction: kellyFraction(prob.away_team_prob, oddsEntry.away_decimal_odds),
          minutes_to_start: prob.minutes_to_start,
          is_live: prob.is_live,
        });
      }
    }
  } else {
    // Fetch live market moneyline odds — same source as the signals endpoint.
    // When real book lines are found for a game, we compute accurate edge and
    // Kelly fraction. When the odds API returns nothing for a specific game we
    // still surface the model-edge entry but set kelly_fraction to null: there
    // is no meaningful stake-sizing without a real line to compare against.
    let liveOddsMap: MoneylineMap = new Map();
    try {
      liveOddsMap = sport.id === 'AFL'
        ? await getAFLNRLOddsMap('aussie_rules_afl')
        : sport.id === 'NRL'
          ? await getAFLNRLOddsMap('rugby_league_nrl')
          : await getESPNOddsMap(sport.id);
    } catch {
      // Non-critical — live odds enrichment must not break the value-bets response
    }

    for (const prob of probs) {
      const homeEdge = round3(prob.home_team_prob - 0.5);
      const awayEdge = round3(prob.away_team_prob - 0.5);
      const strongSide = homeEdge > awayEdge ? 'home' : 'away';
      const strongEdge = strongSide === 'home' ? homeEdge : awayEdge;
      if (strongEdge < 0.04) continue;

      const selection = strongSide === 'home' ? prob.home_team : prob.away_team;
      const modelProb = strongSide === 'home' ? prob.home_team_prob : prob.away_team_prob;

      const matchOdds = lookupMoneyline(liveOddsMap, prob.home_team, prob.away_team);
      const moneyline = matchOdds
        ? (strongSide === 'home' ? matchOdds.homeMoneyline : matchOdds.awayMoneyline)
        : null;

      let impliedProb: number | null = null;
      let bookOdds: number | null = null;
      let realEdge: number = strongEdge;
      let kellyFrac: number | null = null;
      let oddsSource: 'external' | 'model_only' = 'model_only';

      if (moneyline !== null && matchOdds) {
        // Remove the bookmaker vig using both sides so the edge is against fair odds
        const counterMoneyline = strongSide === 'home'
          ? matchOdds.awayMoneyline
          : matchOdds.homeMoneyline;
        const rawHome = 1 / americanToDecimal(strongSide === 'home' ? moneyline : counterMoneyline);
        const rawAway = 1 / americanToDecimal(strongSide === 'home' ? counterMoneyline : moneyline);
        const vig = removeVig(rawHome, rawAway);
        const fairProb = strongSide === 'home' ? vig.homeProb : vig.awayProb;
        realEdge = round3(modelProb - fairProb);
        if (realEdge < 0.01) continue;   // no edge once vig is removed
        impliedProb = round3(fairProb);
        bookOdds = round3(americanToDecimal(moneyline));
        kellyFrac = kellyFraction(modelProb, americanToDecimal(moneyline));
        oddsSource = 'external';
      }

      results.push({
        matchId: prob.matchId,
        home_team: prob.home_team,
        away_team: prob.away_team,
        game: prob.game,
        selection,
        model_probability: modelProb,
        implied_probability: impliedProb,
        book_odds: bookOdds,
        edge: realEdge,
        confidence: confidenceRating(realEdge),
        commence_time: prob.commence_time,
        odds_source: oddsSource,
        fair_odds_decimal: fairOddsDecimal(modelProb),
        kelly_fraction: kellyFrac,
        minutes_to_start: prob.minutes_to_start,
        is_live: prob.is_live,
      });
    }
  }

  results.sort((a, b) => b.edge - a.edge);

  if (!useExternalOdds && !isStaleProbs) {
    setCache(cacheKey, results, CACHE_TTL.VALUE_BETS);
  }

  if (isStaleProbs) {
    const staleSource = probsResult as StaleResponse<ProbabilityResult>;
    return { data: results, stale: true, stale_reason: staleSource.stale_reason, stale_at: staleSource.stale_at };
  }

  return results;
}

export async function getHistoricalResults(
  sport: SportConfig,
  limit = 10,
  offset = 0,
  season?: number
): Promise<HistoricalResult[] | StaleResponse<HistoricalResult>> {
  const safeLimit = Math.min(Math.max(1, limit), 500);
  const safeOffset = Math.max(0, offset);
  const cacheKey = `${sport.id}:historical:${safeLimit}:${safeOffset}:${season ?? 'all'}`;

  if (STALE_MODE) {
    const stale = getStaleEntry<HistoricalResult[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'stale_mode', stale_at: stale.cachedAt };
    }
    return [];
  }

  const cached = getCache<HistoricalResult[]>(cacheKey);
  if (cached) return cached.data;

  try {
    // Build WHERE conditions. Season filter: matches in calendar year `season`.
    const whereConditions = [
      eq(matches.league, sport.id),
      eq(matches.status, 'FINAL'),
    ];
    if (season != null) {
      whereConditions.push(
        sql`EXTRACT(YEAR FROM ${matches.startTime} AT TIME ZONE 'UTC') = ${season}`
      );
    }

    const rows = await db
      .select({
        matchId: matches.id,
        homeTeamId: matches.homeTeamId,
        awayTeamId: matches.awayTeamId,
        startTime: matches.startTime,
        scoreHome: matches.scoreHome,
        scoreAway: matches.scoreAway,
        machinePick: predictions.machinePick,
        confidencePct: predictions.confidencePct,
      })
      .from(matches)
      .innerJoin(predictions, eq(predictions.matchId, matches.id))
      .where(and(...whereConditions))
      .orderBy(desc(matches.startTime))
      .limit(safeLimit)
      .offset(safeOffset);

    if (rows.length === 0) {
      setCache(cacheKey, [], CACHE_TTL.HISTORICAL);
      return [];
    }

    // Fetch spread predictions for raw probability derivation.
    // raw_home_prob / raw_away_prob are derived from the logistic formula over
    // the predicted margin (same formula as probabilitiesViaSpread).
    const matchIds = rows.map(r => r.matchId);
    const spreadRows = await db
      .select({
        matchId: spreadPredictions.matchId,
        predictedHomeScore: spreadPredictions.predictedHomeScore,
        predictedAwayScore: spreadPredictions.predictedAwayScore,
        createdAt: spreadPredictions.createdAt,
      })
      .from(spreadPredictions)
      .where(inArray(spreadPredictions.matchId, matchIds))
      .orderBy(desc(spreadPredictions.createdAt));

    const spreadMap = new Map<string, { predictedHomeScore: number | null; predictedAwayScore: number | null }>();
    for (const sr of spreadRows) {
      if (!spreadMap.has(sr.matchId)) spreadMap.set(sr.matchId, sr);
    }

    const teamIds = [...new Set([...rows.map(r => r.homeTeamId), ...rows.map(r => r.awayTeamId)])];
    const teamRows = await db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(inArray(teams.id, teamIds));

    const teamMap = new Map(teamRows.map(t => [t.id, t.name]));

    const results: HistoricalResult[] = rows.map(row => {
      const homeTeam = teamMap.get(row.homeTeamId) ?? row.homeTeamId;
      const awayTeam = teamMap.get(row.awayTeamId) ?? row.awayTeamId;
      const scoreHome = row.scoreHome ?? 0;
      const scoreAway = row.scoreAway ?? 0;
      const pick = row.machinePick ?? '';
      const startTime = row.startTime instanceof Date ? row.startTime : new Date(String(row.startTime));

      // CONSISTENCY GUARANTEE (matches the live-prediction fix):
      // When a projected score exists, the reported pick MUST follow the
      // projected margin — even for legacy historical predictions where
      // `machinePick` was stored independently of the spread. This prevents
      // API customers from seeing rows like "we picked Houston" alongside
      // "raw_home_prob=0.65 for Lakers". Spread is the single source of truth.
      const spread = spreadMap.get(row.matchId);
      const hasSpread = spread?.predictedHomeScore != null && spread?.predictedAwayScore != null;
      const margin = hasSpread ? (spread!.predictedHomeScore! - spread!.predictedAwayScore!) : null;

      let effectivePick: 'HOME' | 'AWAY' | 'DRAW' | '' = '';
      if (hasSpread && margin !== null) {
        if (sport.drawPossible && Math.abs(margin) < 0.5) {
          effectivePick = 'DRAW';
        } else {
          effectivePick = margin > 0 ? 'HOME' : (margin < 0 ? 'AWAY' : (pick as 'HOME' | 'AWAY' | 'DRAW' | ''));
        }
      } else if (pick === 'HOME' || pick === 'AWAY' || pick === 'DRAW') {
        effectivePick = pick;
      }

      let ourPick: string;
      let result: 'WIN' | 'LOSS';

      if (effectivePick === 'HOME') {
        ourPick = homeTeam;
        result = scoreHome > scoreAway ? 'WIN' : 'LOSS';
      } else if (effectivePick === 'AWAY') {
        ourPick = awayTeam;
        result = scoreAway > scoreHome ? 'WIN' : 'LOSS';
      } else if (effectivePick === 'DRAW') {
        ourPick = 'Draw';
        result = scoreHome === scoreAway ? 'WIN' : 'LOSS';
      } else {
        ourPick = pick;
        result = 'LOSS';
      }

      // Derive raw win probabilities from spread predictions (logistic on score margin).
      // For confidence-based sports without spread predictions, fall back to confidence_pct.
      let rawHomeProb: number | null = null;
      let rawAwayProb: number | null = null;
      let rawDrawProb: number | null = null;

      if (hasSpread && margin !== null) {
        rawHomeProb = round3(1 / (1 + Math.exp(-margin / sport.scoreScale)));
        rawAwayProb = round3(1 - rawHomeProb);
        if (sport.drawPossible && rawHomeProb < 0.60 && rawAwayProb < 0.60) {
          rawDrawProb = round3(1 - rawHomeProb - rawAwayProb);
        }
      } else if (row.confidencePct != null && pick !== '') {
        const conf = row.confidencePct / 100;
        if (pick === 'HOME') {
          rawHomeProb = round3(conf);
          rawAwayProb = round3(1 - conf);
        } else if (pick === 'AWAY') {
          rawAwayProb = round3(conf);
          rawHomeProb = round3(1 - conf);
        }
      }

      // Brier score contribution: (prob_assigned_to_outcome - 1)^2
      // Lower is better: 0 = perfect calibration, 1 = maximally wrong.
      let brierContrib: number | null = null;
      if (rawHomeProb !== null && rawAwayProb !== null) {
        const outcomeHomeWin = scoreHome > scoreAway ? 1 : 0;
        const outcomeAwayWin = scoreAway > scoreHome ? 1 : 0;
        const outcomeDraw = scoreHome === scoreAway ? 1 : 0;
        const dp = rawDrawProb ?? 0;
        brierContrib = round3(
          Math.pow(rawHomeProb - outcomeHomeWin, 2) +
          Math.pow(rawAwayProb - outcomeAwayWin, 2) +
          Math.pow(dp - outcomeDraw, 2)
        );
      }

      return {
        game: `${homeTeam} vs ${awayTeam}`,
        date: startTime.toISOString().slice(0, 10),
        season: startTime.getUTCFullYear(),
        our_pick: ourPick,
        result,
        final_score: `${scoreHome}-${scoreAway}`,
        confidence_pct: row.confidencePct ?? 0,
        raw_home_prob: rawHomeProb,
        raw_away_prob: rawAwayProb,
        raw_draw_prob: rawDrawProb,
        brier_score_contribution: brierContrib,
      };
    });

    setCache(cacheKey, results, CACHE_TTL.HISTORICAL);
    return results;
  } catch (err: unknown) {
    logApiError('historical', sport.slug, errorMessage(err));
    const stale = getStaleEntry<HistoricalResult[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'db_error', stale_at: stale.cachedAt };
    }
    throw new DataUnavailableError();
  }
}

// ─── Team Patterns ────────────────────────────────────────────────────────────

interface TeamPatternData {
  ats_record: { wins: number; losses: number; pushes: number; win_pct: number | null };
  last_10_results: string[] | null;
  last_10_scored: number[] | null;
  score_pattern_confidence: number | null;
  avg_score_error: number | null;
  rest_splits: {
    one_day: number | null;
    two_three_day: number | null;
    four_plus: number | null;
  };
  elo_splits: {
    vs_elite: number | null;
    vs_strong: number | null;
    vs_average: number | null;
    vs_weak: number | null;
  };
  injury_splits: {
    full_roster: number | null;
    key_player_out: number | null;
  };
  // AFL-specific enrichment (always present for AFL teams; fields are null when pattern data not yet computed)
  afl_patterns?: {
    player_impact_score: number | null;
    player_impact_raw: number | null;
    quarter_bias: number | null;
    quarter_avg_diffs: (number | null)[] | null;
    dominant_quarter: number | null;
    venue_win_rate: number | null;
    avg_margin_home: number | null;
    avg_margin_away: number | null;
    score_variance_afl: number | null;
    win_rate_home: number | null;
    win_rate_away: number | null;
    avg_margin_win: number | null;
    avg_margin_loss: number | null;
    blowout_rate: number | null;
    high_crowd_avg_score: number | null;
    low_crowd_avg_score: number | null;
    afl_games_tracked: number | null;
  } | null;
  // NRL-specific enrichment (always present for NRL teams; fields null when not yet computed)
  nrl_patterns?: {
    b2b_wins: number | null;
    b2b_losses: number | null;
    b2b_games: number | null;
    b2b_avg_margin: number | null;
    b2b_avg_score: number | null;
    /** true when this team's last game was ≤ 7 days ago (current-fixture short-rest flag) */
    is_current_b2b: boolean | null;
    origin_period: boolean | null;
    /** true when today falls in the Origin window (May–July); live fixture-context flag */
    is_current_origin_window: boolean | null;
    origin_win_rate: number | null;
    origin_games_tracked: number | null;
    derby_record: {
      wins: number;
      losses: number;
      avg_margin: number | null;
      games_tracked: number;
      rival_teams: string[];
    } | null;
    win_rate_home: number | null;
    win_rate_away: number | null;
    avg_margin_win: number | null;
    avg_margin_loss: number | null;
    avg_score_home: number | null;
    avg_score_away: number | null;
    nrl_games_tracked: number | null;
  } | null;
  // NHL-specific enrichment (always present for NHL teams; fields null when not yet computed)
  nhl_patterns?: {
    player_impact_score: number | null;
    player_impact_raw: number | null;
    b2b_wins: number | null;
    b2b_losses: number | null;
    b2b_avg_score: number | null;
    avg_goals_home: number | null;
    avg_goals_away: number | null;
  } | null;
}

export interface PatternResult {
  matchId: string;
  game: string;
  home_team: string;
  away_team: string;
  commence_time: string;
  minutes_to_start: number;
  is_live: boolean;
  home_team_patterns: TeamPatternData | null;
  away_team_patterns: TeamPatternData | null;
  model_source: string;
  generated_at: string;
}

function buildTeamPatternData(row: typeof teamBettingPatterns.$inferSelect): TeamPatternData {
  const totalAts = row.atsWins + row.atsLosses;
  const sd = (row.sportData ?? {}) as Record<string, unknown>;

  // AFL teams always receive an afl_patterns block (fields are null when not yet enriched).
  // This provides a stable API shape regardless of whether afltables enrichment has run.
  const hasAflPatterns = row.league === 'AFL';

  return {
    ats_record: {
      wins: row.atsWins,
      losses: row.atsLosses,
      pushes: row.atsPushes,
      win_pct: totalAts > 0 ? round3(row.atsWins / totalAts) : null,
    },
    last_10_results: row.last10Results ?? null,
    last_10_scored: row.last10Scored ?? null,
    score_pattern_confidence: row.scorePatternConfidence ?? null,
    avg_score_error: row.avgScoreError ?? null,
    rest_splits: {
      one_day: row.avgScore1DayRest ?? null,
      two_three_day: row.avgScore2_3DayRest ?? null,
      four_plus: row.avgScore4PlusRest ?? null,
    },
    elo_splits: {
      vs_elite: row.avgScoreVsElite ?? null,
      vs_strong: row.avgScoreVsStrong ?? null,
      vs_average: row.avgScoreVsAverage ?? null,
      vs_weak: row.avgScoreVsWeak ?? null,
    },
    injury_splits: {
      full_roster: row.avgScoreFullRoster ?? null,
      key_player_out: row.avgScoreKeyOut ?? null,
    },
    ...(hasAflPatterns ? {
      afl_patterns: {
        player_impact_score: sd.playerImpactScore != null ? Number(sd.playerImpactScore) : null,
        player_impact_raw: sd.playerImpactRaw != null ? Number(sd.playerImpactRaw) : null,
        quarter_bias: sd.quarterBias != null ? Number(sd.quarterBias) : null,
        quarter_avg_diffs: Array.isArray(sd.quarterAvgDiffs) ? (sd.quarterAvgDiffs as (number | null)[]) : null,
        dominant_quarter: sd.dominantQuarter != null ? Number(sd.dominantQuarter) : null,
        venue_win_rate: sd.venueWinRate != null ? Number(sd.venueWinRate) : null,
        // avgMarginHome/Away: avg score margin when playing at home/away (positive = net winning margin)
        avg_margin_home: sd.avgMarginHome != null ? Number(sd.avgMarginHome) : (row.avgMarginHome ?? null),
        avg_margin_away: sd.avgMarginAway != null ? Number(sd.avgMarginAway) : (row.avgMarginAway ?? null),
        // score_variance_afl: std dev of AFL points scored; reflects scoring consistency/predictability
        score_variance_afl: sd.scoreVarianceAfl != null ? Number(sd.scoreVarianceAfl) : null,
        win_rate_home: sd.winRateHome != null ? Number(sd.winRateHome) : null,
        win_rate_away: sd.winRateAway != null ? Number(sd.winRateAway) : null,
        avg_margin_win: sd.avgMarginWin != null ? Number(sd.avgMarginWin) : null,
        avg_margin_loss: sd.avgMarginLoss != null ? Number(sd.avgMarginLoss) : null,
        blowout_rate: sd.blowoutRate != null ? Number(sd.blowoutRate) : null,
        high_crowd_avg_score: sd.highCrowdAvgScore != null ? Number(sd.highCrowdAvgScore) : null,
        low_crowd_avg_score: sd.lowCrowdAvgScore != null ? Number(sd.lowCrowdAvgScore) : null,
        afl_games_tracked: sd.aflGamesTracked != null ? Number(sd.aflGamesTracked) : null,
      },
    } : {}),
    // NRL teams always receive a nrl_patterns block; fields are null before first pattern run
    ...(row.league === 'NRL' ? {
      nrl_patterns: {
        b2b_wins: sd.b2bWins != null ? Number(sd.b2bWins) : null,
        b2b_losses: sd.b2bLosses != null ? Number(sd.b2bLosses) : null,
        b2b_games: sd.b2bGames != null ? Number(sd.b2bGames) : null,
        b2b_avg_margin: sd.b2bAvgMargin != null ? Number(sd.b2bAvgMargin) : null,
        b2b_avg_score: sd.b2bAvgScore != null ? Number(sd.b2bAvgScore) : null,
        is_current_b2b: sd.isCurrentB2b != null ? Boolean(sd.isCurrentB2b) : null,
        origin_period: sd.originPeriod != null ? Boolean(sd.originPeriod) : null,
        is_current_origin_window: sd.isCurrentOriginWindow != null ? Boolean(sd.isCurrentOriginWindow) : null,
        origin_win_rate: sd.originWinRate != null ? Number(sd.originWinRate) : null,
        origin_games_tracked: sd.originGamesTracked != null ? Number(sd.originGamesTracked) : null,
        derby_record: sd.derbyRecord != null ? (() => {
          const dr = sd.derbyRecord as Record<string, unknown>;
          return {
            wins: dr.wins != null ? Number(dr.wins) : 0,
            losses: dr.losses != null ? Number(dr.losses) : 0,
            avg_margin: dr.avgMargin != null ? Number(dr.avgMargin) : null,
            games_tracked: dr.gamesTracked != null ? Number(dr.gamesTracked) : 0,
            rival_teams: Array.isArray(dr.rivalTeams) ? (dr.rivalTeams as string[]) : [],
          };
        })() : null,
        win_rate_home: sd.winRateHome != null ? Number(sd.winRateHome) : null,
        win_rate_away: sd.winRateAway != null ? Number(sd.winRateAway) : null,
        avg_margin_win: sd.avgMarginWin != null ? Number(sd.avgMarginWin) : null,
        avg_margin_loss: sd.avgMarginLoss != null ? Number(sd.avgMarginLoss) : null,
        avg_score_home: sd.avgScoreHome != null ? Number(sd.avgScoreHome) : null,
        avg_score_away: sd.avgScoreAway != null ? Number(sd.avgScoreAway) : null,
        nrl_games_tracked: sd.nrlGamesTracked != null ? Number(sd.nrlGamesTracked) : null,
      },
    } : {}),
    // NHL teams always receive a nhl_patterns block; fields are null before first pattern run
    ...(row.league === 'NHL' ? {
      nhl_patterns: {
        player_impact_score: sd.playerImpactScore != null ? Number(sd.playerImpactScore) : null,
        player_impact_raw: sd.playerImpactRaw != null ? Number(sd.playerImpactRaw) : null,
        b2b_wins: sd.b2bWins != null ? Number(sd.b2bWins) : null,
        b2b_losses: sd.b2bLosses != null ? Number(sd.b2bLosses) : null,
        b2b_avg_score: sd.b2bAvgScore != null ? Number(sd.b2bAvgScore) : null,
        avg_goals_home: sd.avgGoalsHome != null ? Number(sd.avgGoalsHome) : null,
        avg_goals_away: sd.avgGoalsAway != null ? Number(sd.avgGoalsAway) : null,
      },
    } : {}),
  };
}

export async function getTeamPatterns(
  sport: SportConfig
): Promise<PatternResult[] | StaleResponse<PatternResult>> {
  const cacheKey = `${sport.id}:patterns`;

  if (STALE_MODE) {
    const stale = getStaleEntry<PatternResult[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'stale_mode', stale_at: stale.cachedAt };
    }
    return [];
  }

  const cached = getCache<PatternResult[]>(cacheKey);
  if (cached) return cached.data.map(r => ({ ...r }));

  let games: GameRow[];
  try {
    games = await getUpcomingGames(sport);
  } catch (err: unknown) {
    logApiError('patterns', sport.slug, errorMessage(err));
    const stale = getStaleEntry<PatternResult[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'db_error', stale_at: stale.cachedAt };
    }
    throw new DataUnavailableError();
  }

  if (games.length === 0) {
    setCache(cacheKey, [], CACHE_TTL.PATTERNS);
    return [];
  }

  const allTeamIds = [...new Set([...games.map(g => g.homeTeamId), ...games.map(g => g.awayTeamId)])];

  let patternRows: (typeof teamBettingPatterns.$inferSelect)[];
  try {
    patternRows = await db
      .select()
      .from(teamBettingPatterns)
      .where(inArray(teamBettingPatterns.teamId, allTeamIds));
  } catch (err: unknown) {
    logApiError('patterns', sport.slug, errorMessage(err));
    const stale = getStaleEntry<PatternResult[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'db_error', stale_at: stale.cachedAt };
    }
    throw new DataUnavailableError();
  }

  const patternMap = new Map<string, typeof teamBettingPatterns.$inferSelect>();
  for (const row of patternRows) {
    patternMap.set(row.teamId, row);
  }

  const now = new Date().toISOString();
  const results: PatternResult[] = games.map(game => {
    const homePattern = patternMap.get(game.homeTeamId);
    const awayPattern = patternMap.get(game.awayTeamId);
    return {
      matchId: game.matchId,
      game: `${game.homeTeam} vs ${game.awayTeam}`,
      home_team: game.homeTeam,
      away_team: game.awayTeam,
      commence_time: game.commenceTime,
      minutes_to_start: computeMinutesToStart(game.commenceTime),
      is_live: computeIsLive(game.status),
      home_team_patterns: homePattern ? buildTeamPatternData(homePattern) : null,
      away_team_patterns: awayPattern ? buildTeamPatternData(awayPattern) : null,
      model_source: 'team_betting_patterns_v1.7',
      generated_at: now,
    };
  });

  setCache(cacheKey, results, CACHE_TTL.PATTERNS);
  return results;
}

// ─── Player Props ──────────────────────────────────────────────────────────────

export interface PlayerPropEntry {
  player_name: string;
  market: string;
  line: number;
  pick: 'OVER' | 'UNDER';
  confidence: number;            // calibrated value shown to users (alias of calibrated_confidence when calibrated, else raw)
  recent_avg: number | null;
  rationale: string | null;
  // ── Enrichment fields (Task #181) — null when underlying data not yet populated.
  bookmaker: string | null;                                // chosen sportsbook (e.g., "draftkings")
  book_odds: number | null;                                // American odds for the pick at the chosen book
  edge: number | null;                                     // signed edge in stat units (projection − chosen book line)
  raw_confidence: number | null;                           // pre-calibration heuristic (57/65/72/78); null for legacy rows
  calibrated_confidence: number | null;                    // calibrated value when a curve was applied (scope='league' or 'global'); null when scope='raw'
  calibration_scope: 'league' | 'global' | 'raw' | null;   // which calibration curve (if any) was applied
}

export interface PlayerPropResult {
  matchId: string;
  game: string;
  home_team: string;
  away_team: string;
  commence_time: string;
  minutes_to_start: number;
  is_live: boolean;
  props: PlayerPropEntry[];
}

export async function getPlayerProps(
  sport: SportConfig
): Promise<PlayerPropResult[] | StaleResponse<PlayerPropResult>> {
  const cacheKey = `${sport.id}:player-props`;

  if (STALE_MODE) {
    const stale = getStaleEntry<PlayerPropResult[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'stale_mode', stale_at: stale.cachedAt };
    }
    return [];
  }

  const cached = getCache<PlayerPropResult[]>(cacheKey);
  if (cached) return cached.data.map(r => ({ ...r }));

  let games: GameRow[];
  try {
    games = await getUpcomingGames(sport);
  } catch (err: unknown) {
    logApiError('player-props', sport.slug, errorMessage(err));
    const stale = getStaleEntry<PlayerPropResult[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'db_error', stale_at: stale.cachedAt };
    }
    throw new DataUnavailableError();
  }

  if (games.length === 0) {
    setCache(cacheKey, [], CACHE_TTL.PLAYER_PROPS);
    return [];
  }

  const matchIds = games.map(g => g.matchId);

  let tipRows: (typeof propTips.$inferSelect)[];
  try {
    tipRows = await db
      .select()
      .from(propTips)
      .where(
        and(
          inArray(propTips.matchId, matchIds),
          isNull(propTips.result),
          gte(propTips.confidence, 55)
        )
      )
      .orderBy(desc(propTips.confidence));
  } catch (err: unknown) {
    logApiError('player-props', sport.slug, errorMessage(err));
    throw new DataUnavailableError();
  }

  const gameMap = new Map(games.map(g => [g.matchId, g]));
  const propsByMatch = new Map<string, PlayerPropEntry[]>();

  for (const tip of tipRows) {
    const existing = propsByMatch.get(tip.matchId) ?? [];
    const scope = (tip.calibrationScope === 'league' || tip.calibrationScope === 'global' || tip.calibrationScope === 'raw')
      ? (tip.calibrationScope as 'league' | 'global' | 'raw')
      : null;
    // calibrated_confidence is the post-calibration value when a curve fired
    // (league-specific or global pooled fallback). When scope='raw' (insufficient
    // samples even for global), we expose null so callers know the headline
    // `confidence` is the unmapped heuristic.
    const calibrated = (scope === 'league' || scope === 'global') ? tip.confidence : null;
    existing.push({
      player_name: tip.playerName,
      market: tip.market,
      line: tip.line,
      pick: tip.pick as 'OVER' | 'UNDER',
      confidence: tip.confidence,
      recent_avg: tip.playerRecentAvg ?? null,
      rationale: tip.rationale ?? null,
      bookmaker: tip.bookmaker ?? null,
      book_odds: tip.odds ?? null,
      edge: tip.edge ?? null,
      raw_confidence: tip.rawConfidence ?? null,
      calibrated_confidence: calibrated,
      calibration_scope: scope,
    });
    propsByMatch.set(tip.matchId, existing);
  }

  const results: PlayerPropResult[] = [];
  for (const [matchId, props] of propsByMatch) {
    const game = gameMap.get(matchId);
    if (!game) continue;
    results.push({
      matchId,
      game: `${game.homeTeam} vs ${game.awayTeam}`,
      home_team: game.homeTeam,
      away_team: game.awayTeam,
      commence_time: game.commenceTime,
      minutes_to_start: computeMinutesToStart(game.commenceTime),
      is_live: computeIsLive(game.status),
      props,
    });
  }

  setCache(cacheKey, results, CACHE_TTL.PLAYER_PROPS);
  return results;
}

// ─── Trading Signals ────────────────────────────────────────────────────────────

export interface TradingSignal {
  signal_id: string;
  game: string;
  home_team: string;
  away_team: string;
  commence_time: string;
  expires_at: string;
  minutes_to_start: number;
  is_live: boolean;
  pick: 'HOME' | 'AWAY' | 'DRAW';
  pick_name: string;
  model_probability: number;
  confidence: number;
  fair_odds_decimal: number;
  edge_pct: number;
  kelly_fraction: number;
  signal_strength: number;
  projected_spread: number | null;
  projected_total: number | null;
  spread_confidence: number | null;
  ats_trend: string | null;
  top_prop: {
    player_name: string;
    market: string;
    line: number;
    pick: 'OVER' | 'UNDER';
    confidence: number;
  } | null;
  key_factors: string[] | null;
  signal_generated_at: string;
  raw_home_prob: number;
  raw_away_prob: number;
  raw_draw_prob: number | null;
  home_moneyline: number | null;
  away_moneyline: number | null;
  // Elo ratings passed through from the probability enrichment layer
  home_elo: number | null;
  away_elo: number | null;
  elo_gap: number | null;
  // Soccer (EPL) only — PPDA pressing mismatch context
  ppda_mismatch_context?: {
    home_ppda: number | null;
    away_ppda: number | null;
    mismatch_detected: boolean;
    note: string;
  } | null;
  // Soccer (EPL) only — Transfermarkt squad value context signal.
  // Only present when threshold conditions are met:
  //   (a) |squad value diff ratio| > 0.40, or
  //   (b) a single player departure valued > €15M within the last 45 days.
  transfer_context?: {
    type: 'transfer_context';
    direction: 'home' | 'away';            // which team holds the transfer edge
    detail: string;                        // human-readable summary of the edge
    squadValueRatioHome: number | null;    // home squad value share [0..1]
    squadValueRatioAway: number | null;    // away squad value share [0..1]
    home_disruption_score: number | null;
    away_disruption_score: number | null;
    high_value_departure: boolean;         // true if > €15M departure within 45 days
  } | null;
}

export async function getTradingSignals(
  sport: SportConfig
): Promise<TradingSignal[] | StaleResponse<TradingSignal>> {
  const cacheKey = `${sport.id}:signals`;

  if (STALE_MODE) {
    const stale = getStaleEntry<TradingSignal[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'stale_mode', stale_at: stale.cachedAt };
    }
    return [];
  }

  const cached = getCache<TradingSignal[]>(cacheKey);
  if (cached) return cached.data;

  let probsResult: ProbabilityResult[] | StaleResponse<ProbabilityResult>;
  let patternsResult: PatternResult[] | StaleResponse<PatternResult>;
  let propsResult: PlayerPropResult[] | StaleResponse<PlayerPropResult>;

  let oddsMap: MoneylineMap = new Map();

  try {
    let oddsMapResult: MoneylineMap;
    [probsResult, patternsResult, propsResult, oddsMapResult] = await Promise.all([
      getModelProbabilities(sport),
      getTeamPatterns(sport),
      getPlayerProps(sport),
      sport.id === 'AFL'
        ? getAFLNRLOddsMap('aussie_rules_afl')
        : sport.id === 'NRL'
          ? getAFLNRLOddsMap('rugby_league_nrl')
          : getESPNOddsMap(sport.id),
    ]);
    oddsMap = oddsMapResult;
  } catch (err: unknown) {
    logApiError('signals', sport.slug, errorMessage(err));
    const stale = getStaleEntry<TradingSignal[]>(cacheKey);
    if (stale) {
      return { data: stale.data, stale: true, stale_reason: 'db_error', stale_at: stale.cachedAt };
    }
    throw new DataUnavailableError();
  }

  const probs = Array.isArray(probsResult) ? probsResult : (probsResult as StaleResponse<ProbabilityResult>).data;
  const patterns = Array.isArray(patternsResult) ? patternsResult : (patternsResult as StaleResponse<PatternResult>).data;
  const props = Array.isArray(propsResult) ? propsResult : (propsResult as StaleResponse<PlayerPropResult>).data;

  const patternMap = new Map(patterns.map(p => [p.matchId, p]));
  const propMap = new Map(props.map(p => [p.matchId, p]));

  const now = new Date().toISOString();
  const signals: TradingSignal[] = [];

  for (const prob of probs) {
    const homeProb = prob.home_team_prob;
    const awayProb = prob.away_team_prob;
    const drawProb = prob.draw_prob ?? 0;

    let pick: 'HOME' | 'AWAY' | 'DRAW';
    let modelProb: number;

    if (homeProb >= awayProb && homeProb >= drawProb) {
      pick = 'HOME';
      modelProb = homeProb;
    } else if (awayProb >= homeProb && awayProb >= drawProb) {
      pick = 'AWAY';
      modelProb = awayProb;
    } else {
      pick = 'DRAW';
      modelProb = drawProb;
    }

    const pickName = pick === 'HOME' ? prob.home_team : pick === 'AWAY' ? prob.away_team : 'Draw';

    // Use real market moneyline when available for accurate edge % and Kelly.
    // Falls back to model-vs-50% baseline when no odds are found.
    const matchOdds = lookupMoneyline(oddsMap, prob.home_team, prob.away_team);
    const pickMoneyline = matchOdds
      ? pick === 'HOME' ? matchOdds.homeMoneyline
        : pick === 'AWAY' ? matchOdds.awayMoneyline
        : null  // DRAW — no moneyline for draws in ESPN odds
      : null;

    let edgePct: number;
    let fairOdds: number;
    let kelly: number;

    if (pickMoneyline !== null) {
      const impliedProb = americanToImpliedProb(pickMoneyline);
      const decimalOdds = americanToDecimal(pickMoneyline);
      edgePct = round3((modelProb - impliedProb) * 100);
      fairOdds = fairOddsDecimal(modelProb);
      kelly = kellyFraction(modelProb, decimalOdds);
    } else {
      edgePct = round3((modelProb - 0.5) * 100);
      fairOdds = fairOddsDecimal(modelProb);
      kelly = kellyFromSignal(modelProb);
    }

    const patternData = patternMap.get(prob.matchId);
    const homePatterns = patternData?.home_team_patterns ?? null;
    const awayPatterns = patternData?.away_team_patterns ?? null;

    const pickPatterns = pick === 'HOME' ? homePatterns : awayPatterns;
    const atsWinPct = pickPatterns?.ats_record?.win_pct ?? null;

    const atsTrend = atsLast10(pickPatterns?.last_10_results ?? null);

    const signalStrength = computeSignalStrength(
      prob.spread_confidence,
      modelProb,
      atsWinPct
    );

    const confidence = prob.spread_confidence ?? Math.round(modelProb * 100);

    const gamePropResult = propMap.get(prob.matchId);
    const topProp = gamePropResult && gamePropResult.props.length > 0
      ? (() => {
          const best = gamePropResult.props.reduce((a, b) => a.confidence >= b.confidence ? a : b);
          return {
            player_name: best.player_name,
            market: best.market,
            line: best.line,
            pick: best.pick,
            confidence: best.confidence,
          };
        })()
      : null;

    // Compute PPDA pressing mismatch context for soccer (EPL) matches
    let ppdaMismatchContext: TradingSignal['ppda_mismatch_context'] = null;
    if (prob.advanced_stats) {
      const adv = prob.advanced_stats;
      const homePpda = adv.home.ppda;
      const awayPpda = adv.away.ppda;
      const homePress = adv.home.pressing_intensity;
      const awayPress = adv.away.pressing_intensity;
      const mismatchDetected = adv.pressing_mismatch;
      let note = '';
      if (mismatchDetected && homePress !== null && awayPress !== null) {
        const harder = homePress > awayPress ? prob.home_team : prob.away_team;
        const softer = homePress > awayPress ? prob.away_team : prob.home_team;
        note = `Pressing style clash: ${harder} (high press) vs ${softer} (low block). High-press teams typically disrupt low-block opponents in transition.`;
      } else if (homePpda !== null && awayPpda !== null) {
        note = `Similar pressing intensity — no tactical mismatch detected (home PPDA ${homePpda.toFixed(1)}, away PPDA ${awayPpda.toFixed(1)}).`;
      }
      ppdaMismatchContext = { home_ppda: homePpda, away_ppda: awayPpda, mismatch_detected: mismatchDetected, note };
    }

    // Compute Transfermarkt transfer context signal for soccer (EPL) matches.
    // Only emitted when threshold conditions are met:
    //   (a) |squad value diff ratio| > 0.40, or
    //   (b) a single player departure valued > €15M within the last 45 days.
    let transferCtx: TradingSignal['transfer_context'] = null;
    if (sport.id === 'EPL') {
      try {
        const { getTeamTransferContext } = await import('../../services/transfermarkt');
        const [homeXfer, awayXfer] = await Promise.all([
          getTeamTransferContext(prob.homeTeamId),
          getTeamTransferContext(prob.awayTeamId),
        ]);
        if (homeXfer || awayXfer) {
          const {
            computeSquadValueDiffRatio,
            isAboveValueThreshold,
            computeTransferSignalDirection,
            isHighValueDeparture,
            getHighValueDepartureCutoff,
          } = await import('../../services/transfer-signal-utils');

          const homeVal = homeXfer?.squadMarketValueEur ?? null;
          const awayVal = awayXfer?.squadMarketValueEur ?? null;

          // Compute squad value shares: each team's proportion of combined squad value
          let squadValueRatioHome: number | null = null;
          let squadValueRatioAway: number | null = null;
          if (homeVal !== null && awayVal !== null) {
            const combined = homeVal + awayVal;
            squadValueRatioHome = combined > 0 ? homeVal / combined : 0.5;
            squadValueRatioAway = combined > 0 ? awayVal / combined : 0.5;
          } else if (homeVal !== null) {
            squadValueRatioHome = 1.0;
            squadValueRatioAway = null;
          } else if (awayVal !== null) {
            squadValueRatioHome = null;
            squadValueRatioAway = 1.0;
          }

          // Threshold metric: (home - away) / max(home, away) via shared utility.
          const squadValueDiffRatio: number | null =
            homeVal !== null && awayVal !== null
              ? computeSquadValueDiffRatio(homeVal, awayVal)
              : null;

          // Check for high-value departure (> €15M) within last 45 days
          const cutoff = getHighValueDepartureCutoff();
          const homeDeps = Array.isArray(homeXfer?.recentDepartures) ? (homeXfer!.recentDepartures as Array<{ transferDate?: string | null; valuationEur?: number | null }>) : [];
          const awayDeps = Array.isArray(awayXfer?.recentDepartures) ? (awayXfer!.recentDepartures as Array<{ transferDate?: string | null; valuationEur?: number | null }>) : [];

          const homeHasHighValueDep = homeDeps.some(d =>
            d.transferDate ? isHighValueDeparture(d.valuationEur ?? 0, d.transferDate, cutoff) : false
          );
          const awayHasHighValueDep = awayDeps.some(d =>
            d.transferDate ? isHighValueDeparture(d.valuationEur ?? 0, d.transferDate, cutoff) : false
          );
          const highValueDeparture = homeHasHighValueDep || awayHasHighValueDep;

          // Apply threshold gate: only emit when |diffRatio| > 0.40 OR high-value departure
          const aboveValueThreshold = isAboveValueThreshold(squadValueDiffRatio);
          if (aboveValueThreshold || highValueDeparture) {
            const direction = computeTransferSignalDirection(
              squadValueDiffRatio,
              homeHasHighValueDep,
              awayHasHighValueDep,
              aboveValueThreshold,
            );

            const edgeTeam = direction === 'home' ? prob.home_team : prob.away_team;
            let detail: string;
            if (aboveValueThreshold && highValueDeparture) {
              const pct = (Math.abs(squadValueDiffRatio ?? 0) * 100).toFixed(0);
              detail = `${edgeTeam} holds squad value edge (${pct}% differential); high-value departure detected in last 45 days`;
            } else if (aboveValueThreshold) {
              const pct = (Math.abs(squadValueDiffRatio ?? 0) * 100).toFixed(0);
              detail = `${edgeTeam} squad value edge: ${pct}% differential`;
            } else {
              const disruptedTeam = direction === 'home' ? prob.away_team : prob.home_team;
              detail = `${disruptedTeam} high-value departure (>€15M) within last 45 days — ${edgeTeam} holds stability edge`;
            }

            transferCtx = {
              type: 'transfer_context',
              direction,
              detail,
              squadValueRatioHome,
              squadValueRatioAway,
              home_disruption_score: homeXfer?.transferDisruptionScore ?? null,
              away_disruption_score: awayXfer?.transferDisruptionScore ?? null,
              high_value_departure: highValueDeparture,
            };
          }
        }
      } catch {
        // Transfer context is optional — do not fail signal generation
      }
    }

    signals.push({
      signal_id: prob.matchId,
      game: prob.game,
      home_team: prob.home_team,
      away_team: prob.away_team,
      commence_time: prob.commence_time,
      expires_at: prob.commence_time,
      minutes_to_start: prob.minutes_to_start,
      is_live: prob.is_live,
      pick,
      pick_name: pickName,
      model_probability: modelProb,
      confidence,
      fair_odds_decimal: fairOdds,
      edge_pct: edgePct,
      kelly_fraction: kelly,
      signal_strength: signalStrength,
      projected_spread: prob.predicted_spread,
      projected_total: prob.predicted_total,
      spread_confidence: prob.spread_confidence,
      ats_trend: atsTrend,
      top_prop: topProp,
      key_factors: prob.key_factors,
      signal_generated_at: now,
      raw_home_prob: prob.home_team_prob,
      raw_away_prob: prob.away_team_prob,
      raw_draw_prob: prob.draw_prob ?? null,
      home_moneyline: matchOdds?.homeMoneyline ?? null,
      away_moneyline: matchOdds?.awayMoneyline ?? null,
      home_elo: prob.home_elo ?? null,
      away_elo: prob.away_elo ?? null,
      elo_gap: prob.elo_gap ?? null,
      ppda_mismatch_context: ppdaMismatchContext,
      transfer_context: transferCtx,
    });
  }

  signals.sort((a, b) => b.signal_strength - a.signal_strength);
  setCache(cacheKey, signals, CACHE_TTL.PROBABILITIES);
  return signals;
}

// ─── Health Stats ──────────────────────────────────────────────────────────────

export async function getSportHealthStats(sport: SportConfig): Promise<{
  predictions_today: number;
  matches_today: number;
  last_prediction_at: string | null;
  last_spread_prediction_at: string | null;
}> {
  if (STALE_MODE) {
    return { predictions_today: 0, matches_today: 0, last_prediction_at: null, last_spread_prediction_at: null };
  }

  const today = getTodayUTC();

  const [todayMatchesResult, todayPredsResult, lastPredResult, lastSpreadResult] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(matches)
      .where(
        and(
          eq(matches.league, sport.id),
          sql`DATE(${matches.startTime} AT TIME ZONE 'UTC') = ${today}::date`
        )
      ),
    db
      .select({ count: sql<number>`count(*)` })
      .from(predictions)
      .innerJoin(matches, eq(matches.id, predictions.matchId))
      .where(
        and(
          eq(matches.league, sport.id),
          sql`DATE(${matches.startTime} AT TIME ZONE 'UTC') = ${today}::date`
        )
      ),
    db
      .select({ analysisAt: predictions.analysisAt })
      .from(predictions)
      .innerJoin(matches, eq(matches.id, predictions.matchId))
      .where(eq(matches.league, sport.id))
      .orderBy(desc(predictions.analysisAt))
      .limit(1),
    db
      .select({ createdAt: spreadPredictions.createdAt })
      .from(spreadPredictions)
      .where(eq(spreadPredictions.league, sport.id))
      .orderBy(desc(spreadPredictions.createdAt))
      .limit(1),
  ]);

  const lastPred = lastPredResult[0];
  const lastSpread = lastSpreadResult[0];

  return {
    predictions_today: Number(todayPredsResult[0]?.count ?? 0),
    matches_today: Number(todayMatchesResult[0]?.count ?? 0),
    last_prediction_at: lastPred?.analysisAt instanceof Date
      ? lastPred.analysisAt.toISOString()
      : lastPred?.analysisAt ? String(lastPred.analysisAt) : null,
    last_spread_prediction_at: lastSpread?.createdAt instanceof Date
      ? lastSpread.createdAt.toISOString()
      : lastSpread?.createdAt ? String(lastSpread.createdAt) : null,
  };
}
