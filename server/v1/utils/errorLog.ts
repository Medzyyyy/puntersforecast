interface ErrorEntry {
  endpoint: string;
  sport: string;
  error: string;
  at: string;
}

const errorLog: ErrorEntry[] = [];
const MAX_LOG_SIZE = 100;

export function logApiError(endpoint: string, sport: string, error: string): void {
  errorLog.push({ endpoint, sport, error, at: new Date().toISOString() });
  if (errorLog.length > MAX_LOG_SIZE) {
    errorLog.shift();
  }
}

export function getErrorLog(): ErrorEntry[] {
  return [...errorLog].reverse();
}

export function getErrorStats(): {
  lastHour: number;
  last24h: number;
  byEndpoint: Record<string, number>;
} {
  const now = Date.now();
  const oneHour = now - 60 * 60 * 1000;
  const oneDay = now - 24 * 60 * 60 * 1000;

  const byEndpoint: Record<string, number> = {};
  let lastHour = 0;
  let last24h = 0;

  for (const entry of errorLog) {
    const ts = new Date(entry.at).getTime();
    if (ts > oneHour) lastHour++;
    if (ts > oneDay) {
      last24h++;
      byEndpoint[entry.endpoint] = (byEndpoint[entry.endpoint] ?? 0) + 1;
    }
  }

  return { lastHour, last24h, byEndpoint };
}
