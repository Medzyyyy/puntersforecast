import { Router, Request, Response, NextFunction } from 'express';
import { getActiveSports } from './config/sports';
import { API_KEY_STORE, API_VERSION, apiKeyMiddleware, requirePro } from './middleware/apiKey';
import { getTradingSignals, TradingSignal } from './services/sportsApiService';
import sportRouter from './routes/sport';

const router = Router();

router.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-API-Version', API_VERSION);
  const resetEpoch = Math.ceil(Date.now() / 3600000) * 3600;
  // Default headers for routes that don't pass through apiKeyMiddleware.
  // apiKeyMiddleware overwrites these with the caller's real usage figures.
  res.setHeader('X-RateLimit-Limit', 60);   // free-tier minimum
  res.setHeader('X-RateLimit-Remaining', 60);
  res.setHeader('X-RateLimit-Reset', resetEpoch);
  next();
});

router.get('/status', (_req: Request, res: Response) => {
  res.json({
    api: 'PuntersForecast API',
    version: API_VERSION,
    status: 'operational',
    active_sports: getActiveSports().map(s => {
      const dataEndpoints = [
        `/v1/${s.slug}/teams`,
        `/v1/${s.slug}/schedule`,
        `/v1/${s.slug}/live-scores`,
        `/v1/${s.slug}/player-stats`,
        `/v1/${s.slug}/injuries`,
      ];
      const signalEndpoints = [
        `/v1/${s.slug}/probabilities`,
        `/v1/${s.slug}/patterns`,
        `/v1/${s.slug}/historical`,
        `/v1/${s.slug}/value-bets`,
        `/v1/${s.slug}/player-props`,
        `/v1/${s.slug}/signals`,
      ];
      return {
        slug: s.slug,
        name: s.name,
        data_endpoints: dataEndpoints,
        signal_endpoints: signalEndpoints,
        // Backward-compatible combined list
        endpoints: [...dataEndpoints, ...signalEndpoints],
      };
    }),
    cross_sport_endpoints: ['/v1/signals/today'],
    tiers: {
      free: {
        requests_per_hour: 60,
        endpoints: ['teams', 'schedule', 'live-scores', 'player-stats', 'probabilities', 'patterns', 'historical'],
      },
      pro: {
        requests_per_hour: 750,
        endpoints: ['teams', 'schedule', 'live-scores', 'player-stats', 'injuries', 'probabilities', 'patterns', 'historical', 'value-bets', 'player-props', 'signals'],
      },
    },
    docs_url: 'https://puntersforecast.com/developer',
    data_freshness: {
      predictions: 'hourly',
      scores: 'every 1 minute',
      patterns: 'daily 04:30 UTC',
    },
    timestamp: new Date().toISOString(),
  });
});

router.get('/admin/usage', (req: Request, res: Response) => {
  const adminKey = req.headers['x-admin-key'];
  const expectedKey = process.env.V1_ADMIN_KEY;

  if (!adminKey || !expectedKey || adminKey !== expectedKey) {
    res.status(403).json({ error: 'Forbidden', code: 'ADMIN_FORBIDDEN' });
    return;
  }

  // NOTE: Keep these in sync with RATE_LIMITS in server/v1/middleware/apiKey.ts
  const RATE_LIMITS: Record<string, number> = { free: 60, pro: 750 };
  const WINDOW_MS = 60 * 60 * 1000;

  const keys = Object.entries(API_KEY_STORE).map(([key, record]) => {
    const now = Date.now();
    const windowElapsed = now - record.requests.windowStart;
    const limit = RATE_LIMITS[record.tier] ?? 60;
    const windowCount = windowElapsed >= WINDOW_MS ? 0 : record.requests.windowCount;
    const remaining = Math.max(0, limit - windowCount);

    return {
      key,
      tier: record.tier,
      total_requests: record.requests.total,
      last_seen: record.requests.lastSeen ?? null,
      by_endpoint: record.requests.byEndpoint,
      by_sport: record.requests.bySport,
      current_window_remaining: remaining,
    };
  });

  res.json({ keys });
});

// Cross-sport today endpoint — Pro tier only, returns top 20 signals across all active sports sorted by edge
router.get('/signals/today', apiKeyMiddleware, requirePro, async (_req: Request, res: Response) => {
  const sports = getActiveSports();
  try {
    const results = await Promise.allSettled(sports.map(sport => getTradingSignals(sport)));

    const merged: (TradingSignal & { sport: string })[] = [];
    for (let i = 0; i < sports.length; i++) {
      const outcome = results[i];
      if (outcome.status === 'rejected') continue;
      const payload = outcome.value;
      // StaleResponse wraps signals in .data; plain arrays are returned directly
      const signals: TradingSignal[] = Array.isArray(payload)
        ? payload
        : (payload as { data: TradingSignal[] }).data ?? [];
      for (const sig of signals) {
        merged.push({ ...sig, sport: sports[i].slug });
      }
    }

    merged.sort((a, b) => (b.edge_pct ?? 0) - (a.edge_pct ?? 0));
    const top20 = merged.slice(0, 20);

    const successCount = results.filter(r => r.status === 'fulfilled').length;
    const failedCount = results.length - successCount;

    // If every sport failed, surface as a service error rather than silently returning empty
    if (successCount === 0) {
      res.status(503).json({
        error: 'Data temporarily unavailable — all sport feeds failed',
        code: 'DATA_UNAVAILABLE',
        retry_after_seconds: 60,
      });
      return;
    }

    res.json({
      sport: 'cross-sport',
      count: top20.length,
      signals: top20,
      ...(failedCount > 0 ? { partial_failure: true, failed_sport_count: failedCount } : {}),
      generated_at: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.use('/', sportRouter);

export default router;
