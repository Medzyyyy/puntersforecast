import { Request, Response, NextFunction } from 'express';

export interface KeyRecord {
  tier: 'free' | 'data' | 'pro';
  allowedSports: string[] | null; // null = unrestricted (all sports); array = specific slugs
  requests: {
    total: number;
    byEndpoint: Record<string, number>;
    bySport: Record<string, number>;
    windowStart: number;
    windowCount: number;
    lastSeen: string;
    createdAt: string;
    dayKey: string;
    dayCount: number;
  };
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeEmptyKeyRecord(tier: 'free' | 'data' | 'pro', createdAt?: string, allowedSports?: string[] | null): KeyRecord {
  return {
    tier,
    allowedSports: allowedSports ?? null,
    requests: {
      total: 0,
      byEndpoint: {},
      bySport: {},
      windowStart: Date.now(),
      windowCount: 0,
      lastSeen: '',
      createdAt: createdAt ?? new Date().toISOString(),
      dayKey: todayKey(),
      dayCount: 0,
    },
  };
}

// Keys are loaded from the database (issued per-account from the API Keys page).
// No shared/demo keys — every caller must sign up and generate their own.
export const API_KEY_STORE: Record<string, KeyRecord> = {};

// Rate limits per tier (requests per hour).
// NOTE: A local copy of these numbers also lives in server/v1/index.ts
// inside the /admin/usage handler. If you change these, update that too.
const RATE_LIMITS: Record<'free' | 'data' | 'pro', number> = {
  free: 100,
  data: 500,
  pro: 2000,
};

const WINDOW_MS = 60 * 60 * 1000;

export const API_VERSION = '1.0.0';
export const MODEL_VERSION = 'v1.7';

export function createApiKey(key: string, tier: 'free' | 'data' | 'pro', allowedSports?: string[] | null): void {
  API_KEY_STORE[key] = makeEmptyKeyRecord(tier, undefined, allowedSports ?? null);
}

export function revokeApiKey(key: string): void {
  delete API_KEY_STORE[key];
}

export function updateApiKeyTier(key: string, tier: 'free' | 'data' | 'pro'): void {
  if (API_KEY_STORE[key]) {
    API_KEY_STORE[key].tier = tier;
  }
}

export function updateApiKeyAllowedSports(key: string, sports: string[] | null): void {
  if (API_KEY_STORE[key]) {
    API_KEY_STORE[key].allowedSports = sports;
  }
}

export function resetApiKeyUsage(key: string): void {
  if (API_KEY_STORE[key]) {
    API_KEY_STORE[key].requests.windowStart = Date.now();
    API_KEY_STORE[key].requests.windowCount = 0;
  }
}

export function getApiKeyStore(): Record<string, KeyRecord> {
  return API_KEY_STORE;
}

export async function loadKeysFromDatabase(storage: import('../../storage').IStorage): Promise<void> {
  try {
    const activeKeys = await storage.getAllActiveApiKeys();
    for (const keyRecord of activeKeys) {
      const allowedSports = keyRecord.allowedSports ?? null;
      const tier = (keyRecord.tier === 'data' ? 'data' : keyRecord.tier === 'pro' ? 'pro' : 'free') as 'free' | 'data' | 'pro';
      if (!API_KEY_STORE[keyRecord.key]) {
        API_KEY_STORE[keyRecord.key] = makeEmptyKeyRecord(
          tier,
          keyRecord.createdAt?.toISOString(),
          allowedSports,
        );
      } else {
        API_KEY_STORE[keyRecord.key].tier = tier;
        API_KEY_STORE[keyRecord.key].allowedSports = allowedSports;
      }
    }
    console.log(`[API Keys] Loaded ${activeKeys.length} keys from database into memory store`);
  } catch (err) {
    console.error('[API Keys] Failed to load keys from database:', err);
  }
}

declare global {
  namespace Express {
    interface Request {
      apiKey?: string;
      apiTier?: 'free' | 'data' | 'pro';
      sport?: import('../config/sports').SportConfig;
    }
  }
}

function nextHourEpochSeconds(): number {
  return Math.ceil(Date.now() / 3600000) * 3600;
}

function getRateLimitRemaining(record: KeyRecord): { remaining: number; resetEpoch: number } {
  const now = Date.now();
  const windowElapsed = now - record.requests.windowStart;
  const limit = RATE_LIMITS[record.tier];

  const resetEpoch = nextHourEpochSeconds();

  if (windowElapsed >= WINDOW_MS) {
    return { remaining: limit, resetEpoch };
  }

  const remaining = Math.max(0, limit - record.requests.windowCount);
  return { remaining, resetEpoch };
}

function trackUsage(record: KeyRecord, endpoint: string, sport: string): void {
  const now = Date.now();
  const windowElapsed = now - record.requests.windowStart;
  const today = todayKey();

  if (windowElapsed >= WINDOW_MS) {
    record.requests.windowStart = now;
    record.requests.windowCount = 0;
  }

  if (record.requests.dayKey !== today) {
    record.requests.dayKey = today;
    record.requests.dayCount = 0;
  }

  record.requests.total++;
  record.requests.windowCount++;
  record.requests.dayCount++;
  record.requests.lastSeen = new Date().toISOString();
  record.requests.byEndpoint[endpoint] = (record.requests.byEndpoint[endpoint] ?? 0) + 1;
  record.requests.bySport[sport] = (record.requests.bySport[sport] ?? 0) + 1;
}

export function apiKeyMiddleware(req: Request, res: Response, next: NextFunction): void {
  const key = req.headers['x-api-key'] as string | undefined;

  res.setHeader('X-API-Version', API_VERSION);

  if (!key) {
    res.status(401).json({
      error: 'API key required',
      code: 'MISSING_KEY',
      hint: 'Pass your key as the x-api-key request header.',
      get_key: 'Sign up at https://www.puntersforecast.com/developer and generate a key from your account API Keys page. The Free tier (60 req/hr) is available immediately on sign-up.',
      sign_up: 'https://www.puntersforecast.com/developer',
    });
    return;
  }

  const record = API_KEY_STORE[key];
  if (!record) {
    res.status(403).json({
      error: 'Invalid API key',
      code: 'INVALID_KEY',
    });
    return;
  }

  const now = Date.now();
  const windowElapsed = now - record.requests.windowStart;
  const limit = RATE_LIMITS[record.tier];

  if (windowElapsed >= WINDOW_MS) {
    record.requests.windowStart = now;
    record.requests.windowCount = 0;
  }

  const { remaining, resetEpoch } = getRateLimitRemaining(record);
  res.setHeader('X-RateLimit-Limit', limit);
  res.setHeader('X-RateLimit-Reset', resetEpoch);

  if (record.requests.windowCount >= limit) {
    const retryAfterMs = (record.requests.windowStart + WINDOW_MS) - now;
    const retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
    res.setHeader('X-RateLimit-Remaining', 0);
    res.status(429).json({
      error: 'Rate limit exceeded',
      retry_after_seconds: retryAfterSeconds,
      code: 'RATE_LIMITED',
    });
    return;
  }

  res.setHeader('X-RateLimit-Remaining', remaining - 1);

  req.apiKey = key;
  req.apiTier = record.tier;

  const endpoint = req.path.split('/').filter(Boolean).slice(1).join('/') || 'unknown';
  const sportSlug = req.params['sport'] ?? 'unknown';
  trackUsage(record, endpoint, sportSlug);

  next();
}

export function requireData(req: Request, res: Response, next: NextFunction): void {
  if (req.apiTier !== 'data' && req.apiTier !== 'pro') {
    res.status(403).json({
      error: 'This endpoint requires a Data or Pro subscription',
      upgrade: 'https://www.puntersforecast.com/developer',
      code: 'FORBIDDEN_TIER',
    });
    return;
  }

  const record = req.apiKey ? API_KEY_STORE[req.apiKey] : undefined;
  if (record?.allowedSports !== null && record?.allowedSports !== undefined) {
    const sportSlug = req.params['sport'];
    if (sportSlug && !record.allowedSports.includes(sportSlug)) {
      res.status(403).json({
        error: `Sport "${sportSlug}" is not included in your plan`,
        included_sports: record.allowedSports,
        upgrade: 'https://www.puntersforecast.com/developer#pricing',
        code: 'SPORT_NOT_IN_PLAN',
      });
      return;
    }
  }

  next();
}

export function requirePro(req: Request, res: Response, next: NextFunction): void {
  if (req.apiTier !== 'pro') {
    res.status(403).json({
      error: 'This endpoint requires a Pro subscription',
      upgrade: 'https://www.puntersforecast.com/developer',
      code: 'FORBIDDEN_TIER',
    });
    return;
  }

  // If the key has sport restrictions, verify this sport is included
  const record = req.apiKey ? API_KEY_STORE[req.apiKey] : undefined;
  if (record?.allowedSports !== null && record?.allowedSports !== undefined) {
    const sportSlug = req.params['sport'];
    if (sportSlug && !record.allowedSports.includes(sportSlug)) {
      res.status(403).json({
        error: `Sport "${sportSlug}" is not included in your plan`,
        included_sports: record.allowedSports,
        upgrade: 'https://www.puntersforecast.com/developer#pricing',
        code: 'SPORT_NOT_IN_PLAN',
      });
      return;
    }
  }

  next();
}
