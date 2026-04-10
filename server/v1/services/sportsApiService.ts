import { db } from '../../db';
import { matches, predictions, spreadPredictions, teams } from '@shared/schema';
import { eq, and, inArray, desc, sql } from 'drizzle-orm';
import { SportConfig } from '../config/sports';
import { getCache, setCache, getCachedAt, STALE_MODE, CACHE_TTL } from '../utils/cache';
import { calculateEdge, confidenceRating, removeVig } from '../utils/odds';
import { getEloProbability } from '../../services/ml/elo-engine';
import { logApiError } from '../utils/errorLog';

export const MODEL_VERSION = 'v1.7';

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function getTodayUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

interface GameRow {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamId: string;
  awayTeamId: string;
  commenceTime: string;
}

interface ProbabilityResult {
  matchId: string;
  game: string;
  home_team: string;
  away_team: string;
  home_team_prob: number;
  away_team_prob: number;
  draw_prob?: number;
  model_source: string;
  generated_at: string;
  cached: boolean;
  commence_time: string;
}

interface ValueBetResult {
  game: string;
  selection: string;
  model_probability: number;
  implied_probability: number | null;
  book_odds: number | null;
  edge: number;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  commence_time: string;
  odds_source: 'external' | 'model_only';
}

interface HistoricalResult {
  game: string;
  date: string;
  our_pick: string;
  result: 'WIN' | 'LOSS';
  final_score: string;
  confidence_pct: number;
}

export interface ExternalOdds {
  homeTeam: string;
  awayTeam: string;
  homeDecimalOdds: number;
  awayDecimalOdds: number;
}

async function getTodaysGames(sport: SportConfig): Promise<GameRow[]> {
  const today = getTodayUTC();

  const rows = await db
    .select({
      id: matches.id,
      homeTeamId: matches.homeTeamId,
      awayTeamId: matches.awayTeamId,
      startTime: matches.startTime,
    })
    .from(matches)
    .where(
      and(
        eq(matches.league, sport.id),
        inArray(matches.status, ['SCHEDULED', 'LIVE']),
        sql`DATE(${matches.startTime} AT TIME ZONE 'UTC') = ${today}::date`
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
  }));
}

export async function getModelProbabilities(sport: SportConfig): Promise<
  ProbabilityResult[] | { data: ProbabilityResult[]; stale: true; stale_reason: string; stale_at: string }
> {
  const cacheKey = `${sport.id}:probabilities`;

  if (STALE_MODE) {
    const cached = getCache<ProbabilityResult[]>(cacheKey);
    if (cached) {
      return { data: cached.data, stale: true, stale_reason: 'stale_mode', stale_at: getCachedAt(cacheKey) ?? new Date().toISOString() };
    }
    return { data: [], stale: true, stale_reason: 'stale_mode', stale_at: new Date().toISOString() };
  }

  const cached = getCache<ProbabilityResult[]>(cacheKey);
  if (cached) {
    return cached.data.map(r => ({ ...r, cached: true }));
  }

  let games: GameRow[];
  try {
    games = await getTodaysGames(sport);
  } catch (err: any) {
    logApiError('probabilities', sport.slug, err?.message ?? 'db_error');
    const staleCache = getCache<ProbabilityResult[]>(cacheKey);
    if (staleCache) {
      return { data: staleCache.data, stale: true, stale_reason: 'db_error', stale_at: getCachedAt(cacheKey) ?? new Date().toISOString() };
    }
    throw err;
  }

  if (games.length === 0) {
    setCache(cacheKey, [], CACHE_TTL.PROBABILITIES);
    return [];
  }

  const matchIds = games.map(g => g.matchId);
  const results: ProbabilityResult[] = [];

  try {
    if (sport.modelType === 'spread_prediction') {
      const spreadRows = await db
        .select({
          matchId: spreadPredictions.matchId,
          predictedHomeScore: spreadPredictions.predictedHomeScore,
          predictedAwayScore: spreadPredictions.predictedAwayScore,
          createdAt: spreadPredictions.createdAt,
        })
        .from(spreadPredictions)
        .where(inArray(spreadPredictions.matchId, matchIds));

      const spreadMap = new Map(spreadRows.map(r => [r.matchId, r]));

      for (const game of games) {
        const spread = spreadMap.get(game.matchId);
        if (!spread || spread.predictedHomeScore == null || spread.predictedAwayScore == null) {
          continue;
        }

        const margin = (spread.predictedHomeScore ?? 0) - (spread.predictedAwayScore ?? 0);
        const homeProb = round3(1 / (1 + Math.exp(-margin / sport.scoreScale)));
        const awayProb = round3(1 - homeProb);

        const entry: ProbabilityResult = {
          matchId: game.matchId,
          game: `${game.homeTeam} vs ${game.awayTeam}`,
          home_team: game.homeTeam,
          away_team: game.awayTeam,
          home_team_prob: homeProb,
          away_team_prob: awayProb,
          model_source: `spread_prediction_${MODEL_VERSION}`,
          generated_at: spread.createdAt instanceof Date
            ? spread.createdAt.toISOString()
            : String(spread.createdAt),
          cached: false,
          commence_time: game.commenceTime,
        };

        results.push(entry);
      }
    } else if (sport.modelType === 'confidence_pct') {
      const predRows = await db
        .select({
          matchId: predictions.matchId,
          machinePick: predictions.machinePick,
          confidencePct: predictions.confidencePct,
          analysisAt: predictions.analysisAt,
        })
        .from(predictions)
        .where(inArray(predictions.matchId, matchIds));

      const predMap = new Map(predRows.map(r => [r.matchId, r]));

      for (const game of games) {
        const pred = predMap.get(game.matchId);
        if (!pred || pred.machinePick == null || pred.confidencePct == null) {
          continue;
        }

        const conf = pred.confidencePct / 100;
        let homeProb: number;
        let awayProb: number;
        let drawProb: number | undefined;

        if (pred.machinePick === 'HOME') {
          homeProb = round3(conf);
          awayProb = round3(1 - conf);
        } else if (pred.machinePick === 'AWAY') {
          awayProb = round3(conf);
          homeProb = round3(1 - conf);
        } else {
          continue;
        }

        if (sport.drawPossible && homeProb < 0.60 && awayProb < 0.60) {
          drawProb = round3(1 - homeProb - awayProb);
        }

        const entry: ProbabilityResult = {
          matchId: game.matchId,
          game: `${game.homeTeam} vs ${game.awayTeam}`,
          home_team: game.homeTeam,
          away_team: game.awayTeam,
          home_team_prob: homeProb,
          away_team_prob: awayProb,
          model_source: 'confidence_pct',
          generated_at: pred.analysisAt instanceof Date
            ? pred.analysisAt.toISOString()
            : String(pred.analysisAt ?? new Date()),
          cached: false,
          commence_time: game.commenceTime,
        };

        if (drawProb !== undefined) {
          entry.draw_prob = drawProb;
        }

        results.push(entry);
      }
    } else if (sport.modelType === 'elo_only') {
      for (const game of games) {
        try {
          const homeProb = round3(getEloProbability(1500, 1500));
          const awayProb = round3(1 - homeProb);
          results.push({
            matchId: game.matchId,
            game: `${game.homeTeam} vs ${game.awayTeam}`,
            home_team: game.homeTeam,
            away_team: game.awayTeam,
            home_team_prob: homeProb,
            away_team_prob: awayProb,
            model_source: 'elo',
            generated_at: new Date().toISOString(),
            cached: false,
            commence_time: game.commenceTime,
          });
        } catch {
          continue;
        }
      }
    }
  } catch (err: any) {
    logApiError('probabilities', sport.slug, err?.message ?? 'query_error');
    const staleCache = getCache<ProbabilityResult[]>(cacheKey);
    if (staleCache) {
      return { data: staleCache.data, stale: true, stale_reason: 'db_error', stale_at: getCachedAt(cacheKey) ?? new Date().toISOString() };
    }
    throw err;
  }

  setCache(cacheKey, results, CACHE_TTL.PROBABILITIES);
  return results;
}

export async function getValueBets(
  sport: SportConfig,
  externalOdds?: ExternalOdds[]
): Promise<
  ValueBetResult[] | { data: ValueBetResult[]; stale: true; stale_reason: string; stale_at: string }
> {
  const cacheKey = `${sport.id}:value-bets`;

  if (STALE_MODE) {
    const cached = getCache<ValueBetResult[]>(cacheKey);
    if (cached) {
      return { data: cached.data, stale: true, stale_reason: 'stale_mode', stale_at: getCachedAt(cacheKey) ?? new Date().toISOString() };
    }
    return { data: [], stale: true, stale_reason: 'stale_mode', stale_at: new Date().toISOString() };
  }

  const cached = getCache<ValueBetResult[]>(cacheKey);
  if (cached && !externalOdds) {
    return cached.data;
  }

  let probsResult: ProbabilityResult[] | { data: ProbabilityResult[]; stale: true; stale_reason: string; stale_at: string };
  try {
    probsResult = await getModelProbabilities(sport);
  } catch (err: any) {
    logApiError('value-bets', sport.slug, err?.message ?? 'db_error');
    const staleCache = getCache<ValueBetResult[]>(cacheKey);
    if (staleCache) {
      return { data: staleCache.data, stale: true, stale_reason: 'db_error', stale_at: getCachedAt(cacheKey) ?? new Date().toISOString() };
    }
    throw err;
  }

  const probs = Array.isArray(probsResult) ? probsResult : probsResult.data;

  if (probs.length === 0) {
    setCache(cacheKey, [], CACHE_TTL.VALUE_BETS);
    return [];
  }

  const results: ValueBetResult[] = [];

  if (externalOdds && externalOdds.length > 0) {
    const oddsMap = new Map<string, ExternalOdds>();
    for (const o of externalOdds) {
      oddsMap.set(`${o.homeTeam}|${o.awayTeam}`, o);
    }

    for (const prob of probs) {
      const key = `${prob.home_team}|${prob.away_team}`;
      const odds = oddsMap.get(key);
      if (!odds) continue;

      const homeImplied = 1 / odds.homeDecimalOdds;
      const awayImplied = 1 / odds.awayDecimalOdds;
      const { homeProb: fairHome, awayProb: fairAway } = removeVig(homeImplied, awayImplied);

      const homeEdge = calculateEdge(prob.home_team_prob, fairHome);
      const awayEdge = calculateEdge(prob.away_team_prob, fairAway);

      if (homeEdge > 0) {
        results.push({
          game: prob.game,
          selection: prob.home_team,
          model_probability: prob.home_team_prob,
          implied_probability: round3(fairHome),
          book_odds: odds.homeDecimalOdds,
          edge: homeEdge,
          confidence: confidenceRating(homeEdge),
          commence_time: prob.commence_time,
          odds_source: 'external',
        });
      }
      if (awayEdge > 0) {
        results.push({
          game: prob.game,
          selection: prob.away_team,
          model_probability: prob.away_team_prob,
          implied_probability: round3(fairAway),
          book_odds: odds.awayDecimalOdds,
          edge: awayEdge,
          confidence: confidenceRating(awayEdge),
          commence_time: prob.commence_time,
          odds_source: 'external',
        });
      }
    }
  } else {
    for (const prob of probs) {
      const homeEdgeProxy = prob.home_team_prob - 0.5;
      const awayEdgeProxy = prob.away_team_prob - 0.5;

      if (homeEdgeProxy > awayEdgeProxy && homeEdgeProxy >= 0.04) {
        results.push({
          game: prob.game,
          selection: prob.home_team,
          model_probability: prob.home_team_prob,
          implied_probability: null,
          book_odds: null,
          edge: round3(homeEdgeProxy),
          confidence: confidenceRating(homeEdgeProxy),
          commence_time: prob.commence_time,
          odds_source: 'model_only',
        });
      } else if (awayEdgeProxy > homeEdgeProxy && awayEdgeProxy >= 0.04) {
        results.push({
          game: prob.game,
          selection: prob.away_team,
          model_probability: prob.away_team_prob,
          implied_probability: null,
          book_odds: null,
          edge: round3(awayEdgeProxy),
          confidence: confidenceRating(awayEdgeProxy),
          commence_time: prob.commence_time,
          odds_source: 'model_only',
        });
      }
    }
  }

  results.sort((a, b) => b.edge - a.edge);

  if (!externalOdds) {
    setCache(cacheKey, results, CACHE_TTL.VALUE_BETS);
  }

  return results;
}

export async function getHistoricalResults(
  sport: SportConfig,
  limit = 10
): Promise<
  HistoricalResult[] | { data: HistoricalResult[]; stale: true; stale_reason: string; stale_at: string }
> {
  const safeLimit = Math.min(Math.max(1, limit), 50);
  const cacheKey = `${sport.id}:historical:${safeLimit}`;

  if (STALE_MODE) {
    const cached = getCache<HistoricalResult[]>(cacheKey);
    if (cached) {
      return { data: cached.data, stale: true, stale_reason: 'stale_mode', stale_at: getCachedAt(cacheKey) ?? new Date().toISOString() };
    }
    return { data: [], stale: true, stale_reason: 'stale_mode', stale_at: new Date().toISOString() };
  }

  const cached = getCache<HistoricalResult[]>(cacheKey);
  if (cached) return cached.data;

  try {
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
      .where(
        and(
          eq(matches.league, sport.id),
          eq(matches.status, 'FINAL')
        )
      )
      .orderBy(desc(matches.startTime))
      .limit(safeLimit);

    if (rows.length === 0) {
      setCache(cacheKey, [], CACHE_TTL.HISTORICAL);
      return [];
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

      let ourPick: string;
      let result: 'WIN' | 'LOSS';

      if (pick === 'HOME') {
        ourPick = homeTeam;
        result = scoreHome > scoreAway ? 'WIN' : 'LOSS';
      } else if (pick === 'AWAY') {
        ourPick = awayTeam;
        result = scoreAway > scoreHome ? 'WIN' : 'LOSS';
      } else if (pick === 'DRAW') {
        ourPick = 'Draw';
        result = scoreHome === scoreAway ? 'WIN' : 'LOSS';
      } else {
        ourPick = pick;
        result = 'LOSS';
      }

      const startTime = row.startTime instanceof Date ? row.startTime : new Date(String(row.startTime));
      const date = startTime.toISOString().slice(0, 10);

      return {
        game: `${homeTeam} vs ${awayTeam}`,
        date,
        our_pick: ourPick,
        result,
        final_score: `${scoreHome}-${scoreAway}`,
        confidence_pct: row.confidencePct ?? 0,
      };
    });

    setCache(cacheKey, results, CACHE_TTL.HISTORICAL);
    return results;
  } catch (err: any) {
    logApiError('historical', sport.slug, err?.message ?? 'db_error');
    const staleCache = getCache<HistoricalResult[]>(cacheKey);
    if (staleCache) {
      return { data: staleCache.data, stale: true, stale_reason: 'db_error', stale_at: getCachedAt(cacheKey) ?? new Date().toISOString() };
    }
    throw err;
  }
}

export async function getSportHealthStats(sport: SportConfig): Promise<{
  predictions_today: number;
  matches_today: number;
  last_prediction_at: string | null;
  last_spread_prediction_at: string | null;
}> {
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
