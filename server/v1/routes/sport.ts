import { Router, Request, Response } from 'express';
import { getSportBySlug, getActiveSports, SportConfig } from '../config/sports';
import { apiKeyMiddleware, requirePro } from '../middleware/apiKey';
import {
  getModelProbabilities,
  getValueBets,
  getHistoricalResults,
  getSportHealthStats,
  DataUnavailableError,
  ExternalOdds,
} from '../services/sportsApiService';
import { logApiError } from '../utils/errorLog';

const router = Router();

interface SportRequest extends Request {
  sport?: SportConfig;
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
        free: { endpoints: ['/historical', '/probabilities'], requests_per_hour: 20 },
        pro: { endpoints: ['/historical', '/probabilities', '/value-bets'], requests_per_hour: 500 },
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    logApiError('status', sport.slug, err?.message ?? 'unknown');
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
  } catch (err: any) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('probabilities', sport.slug, err?.message ?? 'unknown');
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
    let externalOdds: ExternalOdds[] | undefined;
    if (req.body && Array.isArray(req.body)) {
      externalOdds = req.body as ExternalOdds[];
    }
    const result = await getValueBets(sport, externalOdds);
    res.json(result);
  } catch (err: any) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('value-bets', sport.slug, err?.message ?? 'unknown');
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
    const limit = isNaN(rawLimit) ? 10 : Math.min(Math.max(1, rawLimit), 50);
    const result = await getHistoricalResults(sport, limit);
    res.json(result);
  } catch (err: any) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('historical', sport.slug, err?.message ?? 'unknown');
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

export default router;
