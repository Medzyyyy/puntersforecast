interface CacheEntry<T> {
  data: T;
  cachedAt: number;
  expiresAt: number;
}

const store = new Map<string, CacheEntry<any>>();

let cacheHits = 0;
let cacheMisses = 0;

export function getCache<T>(key: string): { data: T; stale: false } | null {
  const entry = store.get(key);
  if (!entry) {
    cacheMisses++;
    return null;
  }
  if (Date.now() > entry.expiresAt) {
    cacheMisses++;
    return null;
  }
  cacheHits++;
  return { data: entry.data as T, stale: false };
}

export function getStaleEntry<T>(key: string): { data: T; cachedAt: string } | null {
  const entry = store.get(key);
  if (!entry) return null;
  return {
    data: entry.data as T,
    cachedAt: new Date(entry.cachedAt).toISOString(),
  };
}

export function setCache<T>(key: string, data: T, ttlSeconds: number): void {
  const now = Date.now();
  store.set(key, {
    data,
    cachedAt: now,
    expiresAt: now + ttlSeconds * 1000,
  });
}

export function clearCache(key: string): void {
  store.delete(key);
}

export function clearAllCache(): void {
  store.clear();
}

export function clearSportCache(sportId: string): void {
  for (const key of store.keys()) {
    if (key.startsWith(`${sportId}:`)) {
      store.delete(key);
    }
  }
}

export function getCacheAge(key: string): number | null {
  const entry = store.get(key);
  if (!entry) return null;
  return Math.floor((Date.now() - entry.cachedAt) / 1000);
}

export function getCachedAt(key: string): string | null {
  const entry = store.get(key);
  if (!entry) return null;
  return new Date(entry.cachedAt).toISOString();
}

export function getCacheStats(): { hitRate: number; totalHits: number; totalMisses: number; activeEntries: number } {
  const now = Date.now();
  let active = 0;
  for (const entry of store.values()) {
    if (now <= entry.expiresAt) active++;
  }
  const total = cacheHits + cacheMisses;
  return {
    hitRate: total === 0 ? 0 : Math.round((cacheHits / total) * 100),
    totalHits: cacheHits,
    totalMisses: cacheMisses,
    activeEntries: active,
  };
}

export let STALE_MODE = false;

export function setStaleMode(enabled: boolean): void {
  STALE_MODE = enabled;
}

export const CACHE_TTL = {
  PROBABILITIES: 15 * 60,
  VALUE_BETS: 15 * 60,
  HISTORICAL: 60 * 60,
  ODDS_API: 4 * 60 * 60,
  PATTERNS: 15 * 60,
  PLAYER_PROPS: 10 * 60,
} as const;
