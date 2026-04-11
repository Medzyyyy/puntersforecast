import { Router, Request, Response, NextFunction } from 'express';
import { getActiveSports } from './config/sports';
import { API_KEY_STORE, API_VERSION } from './middleware/apiKey';
import sportRouter from './routes/sport';

const router = Router();

router.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-API-Version', API_VERSION);
  const resetEpoch = Math.ceil(Date.now() / 3600000) * 3600;
  res.setHeader('X-RateLimit-Limit', 20);
  res.setHeader('X-RateLimit-Remaining', 20);
  res.setHeader('X-RateLimit-Reset', resetEpoch);
  next();
});

router.get('/status', (_req: Request, res: Response) => {
  res.json({
    api: 'PuntersForecast API',
    version: API_VERSION,
    status: 'operational',
    active_sports: getActiveSports().map(s => ({
      slug: s.slug,
      name: s.name,
      endpoints: [
        `/v1/${s.slug}/probabilities`,
        `/v1/${s.slug}/value-bets`,
        `/v1/${s.slug}/historical`,
      ],
    })),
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

  const RATE_LIMITS: Record<string, number> = { free: 20, pro: 500 };
  const WINDOW_MS = 60 * 60 * 1000;

  const keys = Object.entries(API_KEY_STORE).map(([key, record]) => {
    const now = Date.now();
    const windowElapsed = now - record.requests.windowStart;
    const limit = RATE_LIMITS[record.tier] ?? 20;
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

router.use('/', sportRouter);

export default router;
