import { wrapServiceCall } from '../utils/serviceWrapper';
import { db } from '../db';
import { oddsLog } from '@shared/schema';
import { and, desc, eq, gte } from 'drizzle-orm';

export interface MatchMoneyline {
  homeMoneyline: number;
  awayMoneyline: number;
  provider: string;
}

export type MoneylineMap = Map<string, MatchMoneyline>;

const ESPN_SCOREBOARD_URLS: Record<string, string> = {
  NBA: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard',
  NFL: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard',
  MLB: 'https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard',
  NHL: 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard',
  EPL: 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard',
};

const CACHE_TTL_MS = 30 * 60 * 1000;

interface CacheEntry {
  data: MoneylineMap;
  expiresAt: number;
  fetchedAt: number;
}

const oddsCache = new Map<string, CacheEntry>();

/** Returns the wall-clock time (ms) when the odds for this sport were last fetched, or null if never. */
export function getESPNOddsFetchedAt(sportId: string): number | null {
  const entry = oddsCache.get(sportId);
  return entry ? entry.fetchedAt : null;
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function makeTeamPairKey(home: string, away: string): string {
  return `${normalizeName(home)}|||${normalizeName(away)}`;
}

function nameMatches(stored: string, lookup: string): boolean {
  const s = normalizeName(stored);
  const l = normalizeName(lookup);
  return s === l || s.includes(l) || l.includes(s);
}

/** Convert American moneyline to implied win probability (0–100). */
function americanToImpliedPct(american: number): number {
  if (american > 0) return (100 / (american + 100)) * 100;
  return (Math.abs(american) / (Math.abs(american) + 100)) * 100;
}

export function lookupMoneyline(map: MoneylineMap, homeTeam: string, awayTeam: string): MatchMoneyline | null {
  const exactKey = makeTeamPairKey(homeTeam, awayTeam);
  if (map.has(exactKey)) return map.get(exactKey)!;

  for (const [k, v] of map.entries()) {
    const [h, a] = k.split('|||');
    if (nameMatches(h, homeTeam) && nameMatches(a, awayTeam)) return v;
  }
  return null;
}

/** How far back to look in odds_log when filling gaps in the live ESPN scrape. */
const ODDS_LOG_FALLBACK_HOURS = 24;

/**
 * Merge recent odds_log rows into the moneyline map for any team-pairs not
 * already present from the live scrape. Mutates `map` in place. Returns the
 * number of entries added. Live data always wins — we only fill gaps.
 */
async function fillMoneylineMapFromOddsLog(
  map: MoneylineMap,
  sportId: string
): Promise<number> {
  const cutoff = new Date(Date.now() - ODDS_LOG_FALLBACK_HOURS * 60 * 60 * 1000);

  const rows = await db
    .select({
      homeTeam: oddsLog.homeTeam,
      awayTeam: oddsLog.awayTeam,
      homeMoneyline: oddsLog.homeMoneyline,
      awayMoneyline: oddsLog.awayMoneyline,
      bookmaker: oddsLog.bookmaker,
    })
    .from(oddsLog)
    .where(and(
      eq(oddsLog.league, sportId),
      gte(oddsLog.fetchedAt, cutoff),
    ))
    .orderBy(desc(oddsLog.fetchedAt));

  let filled = 0;
  // Rows are ordered newest-first, so the first hit per team-pair is the
  // freshest. Skip pairs already in the map (live wins) or seen earlier in this
  // loop (avoid being shadowed by an older row for the same matchup).
  const seenKeys = new Set<string>();
  for (const row of rows) {
    if (row.homeMoneyline == null || row.awayMoneyline == null) continue;
    const key = makeTeamPairKey(row.homeTeam, row.awayTeam);
    if (map.has(key) || seenKeys.has(key)) continue;
    seenKeys.add(key);
    map.set(key, {
      homeMoneyline: row.homeMoneyline,
      awayMoneyline: row.awayMoneyline,
      provider: `${row.bookmaker ?? 'cached'} (cached)`,
    });
    filled++;
  }
  return filled;
}

export async function getESPNOddsMap(sportId: string): Promise<MoneylineMap> {
  const url = ESPN_SCOREBOARD_URLS[sportId];
  if (!url) return new Map();

  const now = Date.now();
  const cached = oddsCache.get(sportId);
  if (cached && cached.expiresAt > now) return cached.data;

  return wrapServiceCall(`[ESPN-ODDS] ${sportId}`, async () => {
    const resp = await fetch(url);
    if (!resp.ok) {
      console.warn(`[ESPN-ODDS] HTTP ${resp.status} for ${sportId}`);
      return new Map<string, MatchMoneyline>();
    }

    const data: any = await resp.json();
    const map = new Map<string, MatchMoneyline>();

    // Collect display names separately so odds_log gets human-readable team names (not slugged keys)
    const displayNameEntries: Array<{ homeTeam: string; awayTeam: string; homeML: number; awayML: number; provider: string }> = [];

    for (const event of data.events ?? []) {
      const comp = event.competitions?.[0];
      const odds = comp?.odds?.[0];
      if (!odds?.moneyline) continue;

      const competitors: any[] = comp?.competitors ?? [];
      const homeComp = competitors.find((c: any) => c.homeAway === 'home');
      const awayComp = competitors.find((c: any) => c.homeAway === 'away');
      if (!homeComp || !awayComp) continue;

      const homeTeam: string = homeComp.team?.displayName ?? '';
      const awayTeam: string = awayComp.team?.displayName ?? '';
      if (!homeTeam || !awayTeam) continue;

      const homeML = parseInt(odds.moneyline.home?.close?.odds ?? '0', 10);
      const awayML = parseInt(odds.moneyline.away?.close?.odds ?? '0', 10);
      if (!homeML || !awayML) continue;

      map.set(makeTeamPairKey(homeTeam, awayTeam), {
        homeMoneyline: homeML,
        awayMoneyline: awayML,
        provider: odds.provider?.displayName ?? 'ESPN',
      });

      displayNameEntries.push({ homeTeam, awayTeam, homeML, awayML, provider: odds.provider?.displayName ?? 'ESPN' });
    }

    // Fallback: ESPN's scoreboard often only returns moneylines for games starting
    // within the next ~24h. For matches 1–4 days out, the live scrape returns
    // nothing for them — but we already have fresh moneylines in odds_log from
    // earlier scrapes. Fill any gaps here so MatchDetail's Betting Signal section
    // (edge%, Kelly, market fair odds) keeps working for the full 4-day signal
    // window. Live ESPN data always wins; we only fill keys that aren't present.
    const liveCount = map.size;
    const filled = await fillMoneylineMapFromOddsLog(map, sportId);

    const fetchedAt = Date.now();
    oddsCache.set(sportId, { data: map, expiresAt: fetchedAt + CACHE_TTL_MS, fetchedAt });
    console.log(`[ESPN-ODDS] Cached ${map.size} moneylines for ${sportId} (${liveCount} live + ${filled} from odds_log)`);

    // Fire-and-forget: log each moneyline to odds_log — use display names (not normalized key slugs)
    if (displayNameEntries.length > 0) {
      const rows = displayNameEntries.map(e => {
        const homeImplied = americanToImpliedPct(e.homeML);
        const awayImplied = americanToImpliedPct(e.awayML);
        return {
          league: sportId,
          homeTeam: e.homeTeam,
          awayTeam: e.awayTeam,
          homeMoneyline: e.homeML,
          awayMoneyline: e.awayML,
          homeImpliedPct: parseFloat(homeImplied.toFixed(2)),
          awayImpliedPct: parseFloat(awayImplied.toFixed(2)),
          bookmaker: e.provider,
        };
      });
      db.insert(oddsLog).values(rows).catch(err =>
        console.warn('[ESPN-ODDS] odds_log insert failed:', err?.message)
      );
    }

    return map;
  }, new Map<string, MatchMoneyline>());
}
