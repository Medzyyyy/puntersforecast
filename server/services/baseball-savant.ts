import memoizee from "memoizee";
import { MLB_TEAM_ID_MAPPING } from "./mlb-stats";

const SAVANT_BASE = "https://baseballsavant.mlb.com";

export interface BaseballSavantStats {
  teamName: string;
  // Pitching (xERA, xwOBA-against, K-BB%)
  pitcherXEra: number;
  pitcherXwOba: number;
  kMinusBBPct: number; // K% - BB%: best single pitcher quality predictor
  // Batting (xwOBA, barrel rate)
  batterXwOba: number;
  barrelPct: number;
  // Computed edge labels
  pitcherSampleSize: number;
  batterSampleSize: number;
}

function parseCSV(csv: string): Record<string, string>[] {
  const lines = csv.trim().split('\n');
  if (lines.length < 2) return [];
  // Parse header (may have quotes around values)
  const header = lines[0].split(',').map(h => h.replace(/^"|"$/g, '').trim());
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const values = line.split(',');
    const row: Record<string, string> = {};
    for (let j = 0; j < header.length; j++) {
      row[header[j]] = (values[j] || '').replace(/^"|"$/g, '').trim();
    }
    rows.push(row);
  }
  return rows;
}

async function fetchSavantCSV(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; sports analytics)',
        'Accept': 'text/csv, text/plain, */*',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

function weightedAvg(rows: Record<string, string>[], valueKey: string, weightKey: string): number {
  let weightedSum = 0;
  let totalWeight = 0;
  for (const row of rows) {
    const val = parseFloat(row[valueKey]);
    const weight = parseFloat(row[weightKey]);
    if (!isNaN(val) && !isNaN(weight) && weight > 0) {
      weightedSum += val * weight;
      totalWeight += weight;
    }
  }
  return totalWeight > 0 ? weightedSum / totalWeight : 0;
}

async function getBaseballSavantStatsUncached(teamName: string): Promise<BaseballSavantStats | null> {
  const teamId = MLB_TEAM_ID_MAPPING[teamName];
  if (!teamId) {
    console.log(`[BASEBALL-SAVANT] No team ID for: ${teamName}`);
    return null;
  }

  // MLB season runs April-October; use current year if after March, else prior year
  const now = new Date();
  const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;

  // Fetch pitcher xERA/xwOBA, batter xwOBA/barrel rate, and pitcher K-BB% in parallel
  const [pitcherCSV, batterCSV, barrelCSV, pitcherKBBCSV] = await Promise.all([
    fetchSavantCSV(`${SAVANT_BASE}/leaderboard/expected_statistics?type=pitcher&year=${year}&team=${teamId}&min_pa=1&csv=true`),
    fetchSavantCSV(`${SAVANT_BASE}/leaderboard/expected_statistics?type=batter&year=${year}&team=${teamId}&min_pa=1&csv=true`),
    fetchSavantCSV(`${SAVANT_BASE}/leaderboard/statcast?type=batter&year=${year}&team=${teamId}&csv=true`),
    fetchSavantCSV(`${SAVANT_BASE}/leaderboard/pitch-arsenal-stats?type=pitcher&pitchType=none&year=${year}&team=${teamId}&min_pitches=1&csv=true`),
  ]);

  if (!pitcherCSV && !batterCSV) {
    console.log(`[BASEBALL-SAVANT] No data returned for ${teamName} (team ${teamId})`);
    return null;
  }

  // Parse pitcher stats — xERA (column "xera") weighted by PA
  // No year filter needed: year is passed in the URL, API returns only that season
  const pitcherRows = pitcherCSV ? parseCSV(pitcherCSV) : [];
  // Filter pitchers with at least 50 PA to exclude extreme outliers
  const qualifiedPitchers = pitcherRows.filter(r => parseFloat(r['pa'] || '0') >= 50);
  const pitcherXEra = qualifiedPitchers.length > 0
    ? weightedAvg(qualifiedPitchers, 'xera', 'pa')
    : 0;
  const pitcherXwOba = qualifiedPitchers.length > 0
    ? weightedAvg(qualifiedPitchers, 'est_woba', 'pa')
    : 0;

  // Parse batter stats — xwOBA (column "est_woba") weighted by PA
  const batterRows = batterCSV ? parseCSV(batterCSV) : [];
  const qualifiedBatters = batterRows.filter(r => parseFloat(r['pa'] || '0') >= 30);
  const batterXwOba = qualifiedBatters.length > 0
    ? weightedAvg(qualifiedBatters, 'est_woba', 'pa')
    : 0;

  // Parse Statcast batter data for barrel rate (brl_percent column)
  const barrelRows = barrelCSV ? parseCSV(barrelCSV) : [];
  const qualifiedBarrelBatters = barrelRows.filter(r => parseFloat(r['attempts'] || '0') >= 30);
  const barrelPct = qualifiedBarrelBatters.length > 0
    ? weightedAvg(qualifiedBarrelBatters, 'brl_percent', 'attempts')
    : 0;

  // Parse K-BB% from pitch arsenal stats (k_percent and bb_percent columns, weighted by pitches)
  // K-BB% = K% - BB% is the single best luck-neutral pitcher quality metric
  let kMinusBBPct = 0;
  if (pitcherKBBCSV) {
    const kbbRows = parseCSV(pitcherKBBCSV).filter(r => parseFloat(r['pitches'] || '0') >= 50);
    if (kbbRows.length > 0) {
      const weightedK = weightedAvg(kbbRows, 'k_percent', 'pitches');
      const weightedBB = weightedAvg(kbbRows, 'bb_percent', 'pitches');
      if (weightedK > 0 || weightedBB > 0) {
        kMinusBBPct = weightedK - weightedBB;
      }
    }
  }
  // Fallback: compute from expected_statistics pitcher data if available
  if (kMinusBBPct === 0 && qualifiedPitchers.length > 0) {
    const weightedK = weightedAvg(qualifiedPitchers, 'k_percent', 'pa');
    const weightedBB = weightedAvg(qualifiedPitchers, 'bb_percent', 'pa');
    if (weightedK > 0 || weightedBB > 0) {
      kMinusBBPct = weightedK - weightedBB;
    }
  }

  console.log(`[BASEBALL-SAVANT] ${teamName}: pitchers=${qualifiedPitchers.length}, batters=${qualifiedBatters.length}, barrelBatters=${qualifiedBarrelBatters.length}, kMinusBBPct=${kMinusBBPct.toFixed(1)}`);

  if (pitcherXEra === 0 && batterXwOba === 0 && barrelPct === 0) {
    return null;
  }

  return {
    teamName,
    pitcherXEra: Math.round(pitcherXEra * 100) / 100,
    pitcherXwOba: Math.round(pitcherXwOba * 1000) / 1000,
    kMinusBBPct: Math.round(kMinusBBPct * 10) / 10,
    batterXwOba: Math.round(batterXwOba * 1000) / 1000,
    barrelPct: Math.round(barrelPct * 10) / 10,
    pitcherSampleSize: qualifiedPitchers.length,
    batterSampleSize: qualifiedBatters.length,
  };
}

export const getBaseballSavantStats = memoizee(getBaseballSavantStatsUncached, {
  maxAge: 24 * 60 * 60 * 1000,
  promise: true,
  normalizer: (args) => args[0],
});
