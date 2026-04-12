import { Router, Request, Response } from 'express';
import { getSportBySlug, getActiveSports, SportConfig } from '../config/sports';
import { apiKeyMiddleware, requirePro } from '../middleware/apiKey';
import {
  getModelProbabilities,
  getValueBets,
  getHistoricalResults,
  getSportHealthStats,
  getTeamPatterns,
  getPlayerProps,
  getTradingSignals,
  DataUnavailableError,
  ExternalOdds,
} from '../services/sportsApiService';

import { logApiError } from '../utils/errorLog';

interface OddsSnapshot {
  home_odds: number;
  away_odds: number;
  recorded_at: number;
}

const lineMovementCache = new Map<string, OddsSnapshot>();

function detectMovement(
  current: { home_decimal_odds: number; away_decimal_odds: number },
  previous: OddsSnapshot,
) {
  const homeMoveRaw = (current.home_decimal_odds - previous.home_odds) / previous.home_odds;
  const awayMoveRaw = (current.away_decimal_odds - previous.away_odds) / previous.away_odds;
  const homePct = Math.round(homeMoveRaw * 1000) / 10;
  const awayPct = Math.round(awayMoveRaw * 1000) / 10;
  const absMax = Math.max(Math.abs(homePct), Math.abs(awayPct));
  const sameDirection =
    (homePct > 0 && awayPct > 0) || (homePct < 0 && awayPct < 0);

  let direction: 'STEAM' | 'DRIFT' | 'STABLE';
  if (sameDirection && absMax > 3) {
    direction = 'STEAM';
  } else if (absMax < 1) {
    direction = 'DRIFT';
  } else {
    direction = 'STABLE';
  }

  return {
    direction,
    previous_home_odds: previous.home_odds,
    previous_away_odds: previous.away_odds,
    home_move_pct: homePct,
    away_move_pct: awayPct,
  };
}

const router = Router();

interface SportRequest extends Request {
  sport?: SportConfig;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'unknown';
}

router.param('sport', (req: SportRequest, res: Response, next, slug: string) => {
  const sport = getSportBySlug(slug);
  if (!sport) {
    res.status(404).json({
      error: `Sport '${slug}' is not available yet`,
      available: getActiveSports().map(s => s.slug),
      code: 'SPORT_NOT_FOUND',
    });
    return;
  }
  req.sport = sport;
  next();
});

router.get('/:sport/status', async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const health = await getSportHealthStats(sport);
    res.json({
      api: 'PuntersForecast API',
      version: '1.0.0',
      sport: sport.name,
      sport_slug: sport.slug,
      status: 'operational',
      draw_possible: sport.drawPossible,
      pipeline: {
        last_prediction_at: health.last_prediction_at,
        games_today: health.matches_today,
        predictions_today: health.predictions_today,
      },
      tiers: {
        free: { endpoints: ['/probabilities', '/patterns', '/historical'], requests_per_hour: 20 },
        pro: { endpoints: ['/probabilities', '/patterns', '/historical', '/value-bets', '/player-props', '/signals'], requests_per_hour: 500 },
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err: unknown) {
    logApiError('status', sport.slug, errorMessage(err));
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/:sport/probabilities', apiKeyMiddleware, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const result = await getModelProbabilities(sport);
    res.json(result);
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('probabilities', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/:sport/value-bets', apiKeyMiddleware, requirePro, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const result = await getValueBets(sport);
    res.json(result);
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('value-bets', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.post('/:sport/value-bets', apiKeyMiddleware, requirePro, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const body: unknown = req.body;
    if (!Array.isArray(body)) {
      res.status(400).json({
        error: 'Request body must be an array of external odds objects',
        code: 'INVALID_REQUEST',
        example: [{ home_team: 'Team A', away_team: 'Team B', home_decimal_odds: 1.85, away_decimal_odds: 2.10 }],
      });
      return;
    }
    const externalOdds = body as ExternalOdds[];

    const now = Date.now();
    const resultArr = await getValueBets(sport, externalOdds);
    const resultArray = Array.isArray(resultArr) ? resultArr : resultArr.data;

    // Build team-pair → matchId map from results (exact matching)
    const teamKeyToMatchId = new Map<string, string>();
    for (const bet of resultArray) {
      const teamKey = `${bet.home_team}|${bet.away_team}`;
      if (!teamKeyToMatchId.has(teamKey)) {
        teamKeyToMatchId.set(teamKey, bet.matchId);
      }
    }

    // Cache ALL submitted odds; prefer matchId key when resolvable.
    // Reconcile: first call may store under teamKey (no edge → no matchId);
    // second call may resolve matchId → check both keys and migrate.
    const movementByMatchId = new Map<string, ReturnType<typeof detectMovement>>();
    for (const game of externalOdds) {
      const teamKey = `${game.home_team}|${game.away_team}`;
      const matchId = teamKeyToMatchId.get(teamKey);
      const primaryCacheKey = `${sport.id}|${matchId ?? teamKey}`;
      const fallbackCacheKey = matchId ? `${sport.id}|${teamKey}` : null;

      // Check primary key first; fall back to teamKey (migrates legacy entries)
      const previous =
        lineMovementCache.get(primaryCacheKey) ??
        (fallbackCacheKey ? lineMovementCache.get(fallbackCacheKey) : undefined);

      if (previous) {
        const movement = detectMovement(game, previous);
        if (matchId) movementByMatchId.set(matchId, movement);
      }

      // Always write under primary key; delete stale fallback key if it existed
      lineMovementCache.set(primaryCacheKey, {
        home_odds: game.home_decimal_odds,
        away_odds: game.away_decimal_odds,
        recorded_at: now,
      });
      if (fallbackCacheKey && lineMovementCache.has(fallbackCacheKey)) {
        lineMovementCache.delete(fallbackCacheKey);
      }
    }

    // Attach movement to each bet using matchId (exact, no string-includes)
    for (const bet of resultArray) {
      const movement = movementByMatchId.get(bet.matchId);
      if (movement) {
        bet.line_movement = movement;
      }
    }

    res.json(Array.isArray(resultArr) ? resultArray : { ...resultArr, data: resultArray });
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('value-bets', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/:sport/patterns', apiKeyMiddleware, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const result = await getTeamPatterns(sport);
    res.json(result);
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('patterns', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/:sport/player-props', apiKeyMiddleware, requirePro, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const result = await getPlayerProps(sport);
    res.json(result);
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('player-props', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/:sport/historical', apiKeyMiddleware, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const rawLimit = parseInt(String(req.query.limit ?? '10'), 10);
    const rawOffset = parseInt(String(req.query.offset ?? '0'), 10);
    const rawSeason = req.query.season ? parseInt(String(req.query.season), 10) : undefined;
    const limit = isNaN(rawLimit) ? 10 : Math.min(Math.max(1, rawLimit), 500);
    const offset = isNaN(rawOffset) ? 0 : Math.max(0, rawOffset);
    const season = rawSeason != null && !isNaN(rawSeason) && rawSeason >= 2000 && rawSeason <= 2100
      ? rawSeason
      : undefined;
    const result = await getHistoricalResults(sport, limit, offset, season);
    res.json(result);
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('historical', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/:sport/signals', apiKeyMiddleware, requirePro, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const result = await getTradingSignals(sport);
    res.json(result);
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('signals', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

export default router;
