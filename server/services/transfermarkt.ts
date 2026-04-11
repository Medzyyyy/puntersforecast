/**
 * Transfermarkt Transfer Context Service
 *
 * Fetches pre-scraped transfer market data from the public
 * dcaribou/transfermarkt-datasets GitHub CDN (weekly-updated CSV.gz files).
 *
 * Platform scope: This platform supports exactly 7 sports:
 *   AFL, NRL, NHL, NBA, NFL, EPL, MLB
 * EPL is the only soccer league in this platform. The SOCCER_LEAGUE_COMPETITION_MAP
 * below maps every supported soccer league to its Transfermarkt competition ID.
 * To extend to additional soccer leagues in the future, add them there.
 *
 * Refresh cadence:    Weekly Monday cron (refreshTransfermarktContext)
 * In-memory cache:    24-hour TTL for parsed CSV data
 *
 * Transfer JSON contract: TmTransfer fields are { name, valuationEur, feeEur,
 *   transferDate, counterpartClub } — transferDate is the canonical date field
 *   (ISO YYYY-MM-DD) stored in recentSignings/recentDepartures JSONB columns.
 *
 * Produces per-team transfer context persisted to soccer_transfer_context table:
 *   - squadMarketValueEur  — total current squad value (EUR)
 *   - topPlayerValueEur    — most valuable player's value (EUR)
 *   - recentSignings       — incoming transfers in last 90 days (TmTransfer[])
 *   - recentDepartures     — outgoing transfers in last 90 days (TmTransfer[])
 *   - netSpend90DaysEur    — net transfer spend in last 90 days
 *   - transferDisruptionScore — departed value (last 45 days) / squad value
 */

import zlib from 'zlib';
import { db } from '../db';
import { teams, soccerTransferContext, teamPerformanceMemory } from '@shared/schema';
import { and, desc, eq, inArray, like } from 'drizzle-orm';
import type { TmTransfer } from '@shared/schema';

// ── Constants ──────────────────────────────────────────────────────────────────

// R2 public bucket: the GitHub raw path returns 404 (files are not committed
// to git — they are served via the project's own R2 CDN instead).
const CDN_BASE = 'https://pub-e682421888d945d684bcae8890b0ec20.r2.dev/data';

const CDN_URLS = {
  clubs:            `${CDN_BASE}/clubs.csv.gz`,
  players:          `${CDN_BASE}/players.csv.gz`,
  playerValuations: `${CDN_BASE}/player_valuations.csv.gz`,
  transfers:        `${CDN_BASE}/transfers.csv.gz`,
} as const;

// Maps every supported soccer league in this 7-sport platform to its
// Transfermarkt domestic competition ID.  EPL is the only soccer league
// in the current 7-sport scope (AFL, NRL, NHL, NBA, NFL, EPL, MLB).
// Add entries here when/if additional soccer leagues are introduced.
const SOCCER_LEAGUE_COMPETITION_MAP: Record<string, string> = {
  EPL: 'GB1',
} as const;
const EPL_COMPETITION_ID = SOCCER_LEAGUE_COMPETITION_MAP['EPL'];
function currentTransfermarktSeason(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1; // 1-based
  // Football season transitions in July (new season starts ~August).
  // Season label format: "YYYY-YYYY+1"
  const seasonStart = month >= 7 ? year : year - 1;
  return `${seasonStart}-${seasonStart + 1}`;
}
// Note: Do NOT cache CURRENT_SEASON at module load. Always call
// currentTransfermarktSeason() at execution time so long-lived processes
// compute the correct season after a July transition.
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const FETCH_TIMEOUT_MS = 45_000;
const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
const FORTY_FIVE_DAYS_MS = 45 * 24 * 60 * 60 * 1000;

// ── In-memory cache ────────────────────────────────────────────────────────────

interface TmPlayerValuation {
  playerId: string;
  marketValueEur: number | null;
  date: string; // ISO date "YYYY-MM-DD"
}

interface ParsedDatasets {
  clubs: TmClub[];
  players: TmPlayer[];
  playerValuations: Map<string, number>; // playerId -> latest market value
  transfers: TmRawTransfer[];
  fetchedAt: number;
}

let cachedDatasets: ParsedDatasets | null = null;

interface TmClub {
  clubId: string;
  name: string;
  competitionId: string;
}

interface TmPlayer {
  playerId: string;
  name: string;
  currentClubId: string;
  marketValueEur: number | null;
}

interface TmRawTransfer {
  playerId: string;
  playerName: string;
  transferDate: string;          // ISO date string "YYYY-MM-DD"
  fromClubId: string;
  toClubId: string;
  fromClubName: string;
  toClubName: string;
  transferFeeEur: number | null; // null = unknown / free / loan
  marketValueEur: number | null;
}

// ── CSV parsing utilities ──────────────────────────────────────────────────────

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let inQuotes = false;
  let current = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

function parseCSV(text: string): Record<string, string>[] {
  const lines = text.split('\n');
  if (lines.length < 2) return [];
  const headers = parseCSVLine(lines[0]);
  const records: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const values = parseCSVLine(line);
    const record: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      record[headers[j].trim()] = (values[j] ?? '').trim();
    }
    records.push(record);
  }
  return records;
}

function parseEur(raw: string | undefined): number | null {
  if (!raw || raw === '' || raw === 'NA' || raw.toLowerCase() === 'nan') return null;
  const n = parseFloat(raw);
  return isFinite(n) && n > 0 ? n : null;
}

function parseDate(raw: string | undefined): string | null {
  if (!raw || raw.length < 8) return null;
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

// ── HTTP + decompression ───────────────────────────────────────────────────────

async function fetchGzippedCSV(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'User-Agent': 'PuntersForecastBot/1.0 (transfermarkt-datasets)' },
    });
    if (!res.ok) {
      console.warn(`[TRANSFERMARKT] HTTP ${res.status} for ${url}`);
      return null;
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    const text = zlib.gunzipSync(buffer).toString('utf-8');
    return text;
  } catch (err) {
    console.warn(`[TRANSFERMARKT] Fetch/decompress error for ${url}:`, err instanceof Error ? err.message : String(err));
    return null;
  }
}

// ── Dataset loading ────────────────────────────────────────────────────────────

async function loadDatasets(): Promise<ParsedDatasets | null> {
  if (cachedDatasets && Date.now() - cachedDatasets.fetchedAt < CACHE_TTL_MS) {
    return cachedDatasets;
  }

  console.log('[TRANSFERMARKT] Loading datasets from CDN...');

  const [clubsText, playersText, playerValuationsText, transfersText] = await Promise.all([
    fetchGzippedCSV(CDN_URLS.clubs),
    fetchGzippedCSV(CDN_URLS.players),
    fetchGzippedCSV(CDN_URLS.playerValuations),
    fetchGzippedCSV(CDN_URLS.transfers),
  ]);

  if (!clubsText || !playersText || !transfersText) {
    console.warn('[TRANSFERMARKT] Core datasets unavailable (clubs/players/transfers) — aborting load');
    return null;
  }

  console.log('[TRANSFERMARKT] Parsing clubs...');
  const clubRows = parseCSV(clubsText);
  const clubs: TmClub[] = clubRows
    .filter(r => r.domestic_competition_id === EPL_COMPETITION_ID)
    .map(r => ({
      clubId: r.club_id,
      name: r.name || r.pretty_name || r.club_id,
      competitionId: r.domestic_competition_id,
    }));
  console.log(`[TRANSFERMARKT] ${clubs.length} EPL clubs found`);

  const eplClubIds = new Set(clubs.map(c => c.clubId));

  console.log('[TRANSFERMARKT] Parsing players...');
  const playerRows = parseCSV(playersText);
  const players: TmPlayer[] = playerRows
    .filter(r => eplClubIds.has(r.current_club_id))
    .map(r => ({
      playerId: r.player_id,
      name: r.name || `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim(),
      currentClubId: r.current_club_id,
      marketValueEur: parseEur(r.market_value_in_eur),
    }));
  console.log(`[TRANSFERMARKT] ${players.length} EPL-squad players parsed`);

  // Parse player_valuations.csv.gz — use most recent record per player to
  // override the potentially stale market_value_in_eur in players.csv.
  // Fall back gracefully if the file was unavailable.
  const playerValuations = new Map<string, number>();
  if (playerValuationsText) {
    console.log('[TRANSFERMARKT] Parsing player valuations...');
    const valRows = parseCSV(playerValuationsText);
    // player_valuations has columns: player_id, date, market_value_in_eur, ...
    // Sort chronologically ascending so later rows overwrite earlier ones.
    const sorted = valRows
      .filter(r => r.player_id && r.market_value_in_eur)
      .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
    for (const row of sorted) {
      const val = parseEur(row.market_value_in_eur);
      if (val !== null) playerValuations.set(row.player_id, val);
    }
    // Override players array values with the more current valuation data
    for (const player of players) {
      const latest = playerValuations.get(player.playerId);
      if (latest !== undefined) player.marketValueEur = latest;
    }
    console.log(`[TRANSFERMARKT] ${playerValuations.size} player valuations loaded`);
  } else {
    console.warn('[TRANSFERMARKT] player_valuations.csv.gz unavailable — using players.csv values');
  }

  console.log('[TRANSFERMARKT] Parsing transfers...');
  const transferRows = parseCSV(transfersText);
  const cutoff90 = new Date(Date.now() - NINETY_DAYS_MS).toISOString().slice(0, 10);
  const transfers: TmRawTransfer[] = transferRows
    .filter(r => {
      const isRelevant = eplClubIds.has(r.from_club_id) || eplClubIds.has(r.to_club_id);
      if (!isRelevant) return false;
      const transferDate = r.transfer_date;
      return transferDate >= cutoff90;
    })
    .map(r => ({
      playerId: r.player_id,
      playerName: r.player_name || '',
      transferDate: parseDate(r.transfer_date) ?? '',
      fromClubId: r.from_club_id,
      toClubId: r.to_club_id,
      fromClubName: r.from_club_name || '',
      toClubName: r.to_club_name || '',
      transferFeeEur: parseEur(r.transfer_fee),
      marketValueEur: parseEur(r.market_value_in_eur),
    }));
  console.log(`[TRANSFERMARKT] ${transfers.length} recent EPL transfers parsed`);

  cachedDatasets = { clubs, players, playerValuations, transfers, fetchedAt: Date.now() };
  return cachedDatasets;
}

// ── Team name fuzzy matching ───────────────────────────────────────────────────

// NOTE: Do NOT strip 'city' or 'united' — they disambiguate Manchester clubs.
// Only strip truly redundant suffixes (fc, afc, sc, cf, etc.).
function normaliseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+(fc|afc|cf|sc|utd|town|albion|wanderers|rovers|county|athletic)\s*$/i, '')
    .replace(/[^a-z0-9\s]/g, '')
    .trim();
}

// Explicit canonical alias map — applied BEFORE any fuzzy matching to
// guarantee deterministic resolution for known divergences.
// Keys: normalised DB team name → value: partial Transfermarkt club name fragment.
const EXPLICIT_ALIASES: Record<string, string> = {
  'tottenham hotspur':      'tottenham',
  'tottenham':              'tottenham',
  'spurs':                  'tottenham',
  'wolverhampton wanderers':'wolverhampton',
  'wolves':                 'wolverhampton',
  'manchester united':      'manchester united',
  'man united':             'manchester united',
  'manchester city':        'manchester city',
  'man city':               'manchester city',
  'newcastle united':       'newcastle',
  'west ham united':        'west ham',
  'brighton hove albion':   'brighton',
  'brighton':               'brighton',
  'nottingham forest':      'nottm forest',
  'afc bournemouth':        'bournemouth',
  'bournemouth':            'bournemouth',
  'luton town':             'luton',
  'sheffield united':       'sheffield united',
  'brentford':              'brentford',
  'fulham':                 'fulham',
  'crystal palace':         'crystal palace',
  'burnley':                'burnley',
  'everton':                'everton',
  'arsenal':                'arsenal',
  'chelsea':                'chelsea',
  'liverpool':              'liverpool',
  'leicester city':         'leicester',
  'leicester':              'leicester',
  'ipswich town':           'ipswich',
  'ipswich':                'ipswich',
  'southampton':            'southampton',
  'aston villa':            'aston villa',
  'sunderland':             'sunderland',
  'middlesbrough':          'middlesbrough',
};

/**
 * Match a DB team name to a Transfermarkt club entry.
 *
 * Resolution priority:
 *   1. EXPLICIT_ALIASES — deterministic override (guards against collision
 *      between e.g. Manchester City vs Manchester United)
 *   2. Exact normalised match on the normalised name (no city/united stripping)
 *   3. Substring containment match (either direction)
 */
export function matchTmClub(
  dbTeamName: string,
  tmClubs: TmClub[]
): TmClub | null {
  const needle = normaliseName(dbTeamName);

  // 1. Explicit alias map — check first for guaranteed disambiguation
  const aliasFragment = EXPLICIT_ALIASES[needle];
  if (aliasFragment) {
    const aliasMatch = tmClubs.find(c => normaliseName(c.name).includes(aliasFragment));
    if (aliasMatch) return aliasMatch;
  }

  // 2. Exact normalised match
  const exactMatch = tmClubs.find(c => normaliseName(c.name) === needle);
  if (exactMatch) return exactMatch;

  // 3. Substring containment (either direction) — last resort
  const containsMatch = tmClubs.find(c => {
    const hay = normaliseName(c.name);
    return hay.includes(needle) || needle.includes(hay);
  });
  if (containsMatch) return containsMatch;

  return null;
}

/**
 * Resolve a Transfermarkt club ID from a DB team name.
 * Named contract for external use — delegates to matchTmClub after loading
 * the current cached datasets. Returns null if data is unavailable or
 * the team cannot be matched.
 *
 * Satisfies the resolveClubId(teamName, league) contract.
 */
export async function resolveClubId(
  teamName: string,
  league: string,
): Promise<string | null> {
  if (league !== 'EPL') return null;
  try {
    const datasets = await loadDatasets();
    if (!datasets) return null;
    const club = matchTmClub(teamName, datasets.clubs);
    return club?.clubId ?? null;
  } catch {
    return null;
  }
}

// ── Per-team context calculation ───────────────────────────────────────────────

interface TransferContextResult {
  transfermarktClubId: string;
  squadMarketValueEur: number | null;
  topPlayerValueEur: number | null;
  recentSignings: TmTransfer[];
  recentDepartures: TmTransfer[];
  netSpend90DaysEur: number | null;
  transferDisruptionScore: number | null;
}

function computeTeamContext(
  clubId: string,
  players: TmPlayer[],
  transfers: TmRawTransfer[],
): TransferContextResult {
  const now = Date.now();
  const cutoff45 = new Date(now - FORTY_FIVE_DAYS_MS).toISOString().slice(0, 10);
  const cutoff90 = new Date(now - NINETY_DAYS_MS).toISOString().slice(0, 10);

  // Squad stats
  const squadPlayers = players.filter(p => p.currentClubId === clubId);
  const squadValues = squadPlayers.map(p => p.marketValueEur ?? 0);
  const squadMarketValueEur = squadValues.length > 0
    ? squadValues.reduce((s, v) => s + v, 0)
    : null;
  const topPlayerValueEur = squadValues.length > 0
    ? Math.max(...squadValues)
    : null;

  // Incoming transfers (to this club) in last 90 days
  const incomingRaw = transfers.filter(t => t.toClubId === clubId && t.transferDate >= cutoff90);
  const recentSignings: TmTransfer[] = incomingRaw.map(t => ({
    name: t.playerName,
    valuationEur: t.marketValueEur,
    feeEur: t.transferFeeEur,
    transferDate: t.transferDate,
    counterpartClub: t.fromClubName || null,
  }));

  // Outgoing transfers (from this club) in last 90 days
  const outgoingRaw = transfers.filter(t => t.fromClubId === clubId && t.transferDate >= cutoff90);
  const recentDepartures: TmTransfer[] = outgoingRaw.map(t => ({
    name: t.playerName,
    valuationEur: t.marketValueEur,
    feeEur: t.transferFeeEur,
    transferDate: t.transferDate,
    counterpartClub: t.toClubName || null,
  }));

  // Net spend (last 90 days): fees paid in minus fees received out
  const feesPaid     = incomingRaw.reduce((s, t) => s + (t.transferFeeEur ?? 0), 0);
  const feesReceived = outgoingRaw.reduce((s, t) => s + (t.transferFeeEur ?? 0), 0);
  const netSpend90DaysEur = feesPaid !== 0 || feesReceived !== 0 ? feesPaid - feesReceived : null;

  // Disruption score: sum of departed player valuations in last 45 days / squad total value
  const recentDeps45 = transfers.filter(t => t.fromClubId === clubId && t.transferDate >= cutoff45);
  const departedValuation = recentDeps45.reduce((s, t) => s + (t.marketValueEur ?? 0), 0);
  // Cap at 0.3 — beyond 30% squad value departed within 45 days is already extreme disruption.
  const transferDisruptionScore = squadMarketValueEur && squadMarketValueEur > 0
    ? Math.min(0.3, departedValuation / squadMarketValueEur)
    : null;

  return {
    transfermarktClubId: clubId,
    squadMarketValueEur: squadMarketValueEur && squadMarketValueEur > 0 ? squadMarketValueEur : null,
    topPlayerValueEur: topPlayerValueEur && topPlayerValueEur > 0 ? topPlayerValueEur : null,
    recentSignings,
    recentDepartures,
    netSpend90DaysEur,
    transferDisruptionScore,
  };
}

// ── Public API ─────────────────────────────────────────────────────────────────

/**
 * Returns true if transfer context data is available for this league.
 */
export function hasTransferData(league: string): boolean {
  return league === 'EPL';
}

/**
 * Returns the current transfer context for a single team from the DB.
 * Returns null if no data is available.
 */
export async function getTeamTransferContext(
  teamId: string,
): Promise<typeof soccerTransferContext.$inferSelect | null> {
  try {
    const season = currentTransfermarktSeason();
    const rows = await db
      .select()
      .from(soccerTransferContext)
      .where(
        and(
          eq(soccerTransferContext.teamId, teamId),
          eq(soccerTransferContext.season, season),
        )
      )
      .orderBy(desc(soccerTransferContext.refreshedAt))
      .limit(1);
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Fetch, parse, and persist Transfermarkt transfer context for all teams in
 * every league covered by SOCCER_LEAGUE_COMPETITION_MAP.
 *
 * In the current 7-sport platform scope (AFL, NRL, NHL, NBA, NFL, EPL, MLB),
 * that map contains EPL only. If additional soccer leagues are added to the
 * platform in the future, add them to SOCCER_LEAGUE_COMPETITION_MAP and this
 * function will automatically process their teams on the next cron run.
 *
 * Called by the weekly Monday cron job. The 24h in-memory cache prevents
 * redundant network fetches within a 24-hour window.
 */
export async function refreshTransfermarktContext(): Promise<void> {
  const datasets = await loadDatasets();
  if (!datasets) {
    console.error('[TRANSFERMARKT] Dataset load failed — skipping refresh. Check CDN connectivity.');
    return;
  }

  const { clubs, players, transfers } = datasets;

  // Health assertion: verify datasets are non-trivially populated before proceeding.
  if (clubs.length === 0) {
    console.error(`[TRANSFERMARKT] HEALTH FAIL: clubs dataset empty — aborting refresh`);
    return;
  }
  const eplClubs = clubs.filter(c => c.competitionId === EPL_COMPETITION_ID);
  if (eplClubs.length < 15) {
    console.error(`[TRANSFERMARKT] HEALTH FAIL: only ${eplClubs.length} EPL clubs found (expected ≥15) — aborting refresh`);
    return;
  }
  console.log(`[TRANSFERMARKT] Health check OK: ${clubs.length} clubs total, ${eplClubs.length} EPL clubs, ${players.length} players, ${transfers.length} transfers`);

  const supportedLeagues = Object.keys(SOCCER_LEAGUE_COMPETITION_MAP);

  // Load all teams that belong to a Transfermarkt-supported league.
  // SOCCER_LEAGUE_COMPETITION_MAP is the single source of truth for which leagues
  // are covered; currently EPL only per the 7-sport platform scope.
  const soccerTeams = await db
    .select({ id: teams.id, name: teams.name, league: teams.league })
    .from(teams)
    .where(
      supportedLeagues.length === 1
        ? eq(teams.league, supportedLeagues[0])
        : inArray(teams.league, supportedLeagues)
    );

  console.log(`[TRANSFERMARKT] Processing ${soccerTeams.length} teams across [${supportedLeagues.join(', ')}]...`);
  let upserted = 0;
  let unmatched = 0;
  // Track which teams were successfully upserted so pattern recompute is scoped
  // to exactly those teams rather than all soccer teams.
  const upsertedTeams: Array<{ id: number; league: string }> = [];

  for (const team of soccerTeams) {
    const tmClub = matchTmClub(team.name, clubs);
    if (!tmClub) {
      console.warn(`[TRANSFERMARKT] No Transfermarkt match for "${team.name}"`);
      unmatched++;
      continue;
    }

    const ctx = computeTeamContext(tmClub.clubId, players, transfers);

    try {
      await db
        .insert(soccerTransferContext)
        .values({
          teamId: team.id,
          league: 'EPL',
          season: currentTransfermarktSeason(),
          transfermarktClubId: ctx.transfermarktClubId,
          squadMarketValueEur: ctx.squadMarketValueEur,
          topPlayerValueEur: ctx.topPlayerValueEur,
          recentSignings: ctx.recentSignings,
          recentDepartures: ctx.recentDepartures,
          netSpend90DaysEur: ctx.netSpend90DaysEur,
          transferDisruptionScore: ctx.transferDisruptionScore,
        })
        .onConflictDoUpdate({
          target: [soccerTransferContext.teamId, soccerTransferContext.season],
          set: {
            transfermarktClubId: ctx.transfermarktClubId,
            squadMarketValueEur: ctx.squadMarketValueEur,
            topPlayerValueEur: ctx.topPlayerValueEur,
            recentSignings: ctx.recentSignings,
            recentDepartures: ctx.recentDepartures,
            netSpend90DaysEur: ctx.netSpend90DaysEur,
            transferDisruptionScore: ctx.transferDisruptionScore,
            refreshedAt: new Date(),
          },
        });

      // Seed transfer memories for this team using the canonical storage API.
      // Purge ALWAYS happens (unconditionally) so stale Transfermarkt memories
      // are removed even when no new signals qualify this refresh cycle.
      // Only Transfermarkt-tagged memories are affected; FBref memories are safe.
      const { seedTransferMemories } = await import('./team-memory-extraction');
      const memories = seedTransferMemories(team.id, ctx);

      // Idempotent purge: delete prior Transfermarkt-sourced memories for this team
      // regardless of whether new memories will be inserted.  This ensures stale
      // window-based memories (departure within 30/45/60/90 days) don't persist
      // beyond their qualifying window once they no longer qualify.
      try {
        await db
          .delete(teamPerformanceMemory)
          .where(
            and(
              eq(teamPerformanceMemory.teamId, team.id),
              eq(teamPerformanceMemory.league, 'EPL'),
              eq(teamPerformanceMemory.isBackfilled, true),
              like(teamPerformanceMemory.context, 'Transfermarkt%'),
            )
          );
      } catch {
        // Purge is best-effort; do not abort upsert on failure
      }

      if (memories.length > 0) {
        const { storage } = await import('../storage');
        const now = new Date();
        for (const mem of memories) {
          try {
            await storage.createTeamPerformanceMemory({
              teamId: mem.teamId,
              matchId: null,
              league: 'EPL',
              memoryType: mem.memoryType,
              category: mem.category,
              insight: mem.insight,
              context: mem.context,
              lastSeenAt: now,
              isBackfilled: true,
            });
          } catch {
            // Insertion best-effort; log silently
          }
        }
      }

      upserted++;
      upsertedTeams.push({ id: team.id, league: team.league ?? 'EPL' });
    } catch (err) {
      console.error(`[TRANSFERMARKT] DB upsert failed for ${team.name}:`, err instanceof Error ? err.message : String(err));
    }
  }

  const total = soccerTeams.length;
  const matchRate = total > 0 ? ((upserted / total) * 100).toFixed(1) : '0.0';
  if (unmatched > 0) {
    console.warn(`[TRANSFERMARKT] ${unmatched} team(s) unmatched — match rate ${matchRate}% (${upserted}/${total}). ` +
      `Unmatched teams may indicate Transfermarkt dataset changes; update EXPLICIT_ALIASES if needed.`);
  }
  console.log(`[TRANSFERMARKT] Refresh complete — ${upserted} upserted, ${unmatched} unmatched (match rate ${matchRate}%)`);

  // Immediately recompute team_betting_patterns.sportData for exactly the teams
  // that were successfully upserted so the newly persisted transfer context is
  // reflected in sportData without waiting until the next daily pattern cron.
  // Done inside this function (not in cron wrapper) so the update is guaranteed
  // regardless of how the refresh is triggered.
  if (upsertedTeams.length > 0) {
    console.log(`[TRANSFERMARKT] Recomputing team patterns for ${upsertedTeams.length} upserted teams...`);
    const { computeTeamPatterns } = await import('./team-pattern-calculator');
    for (const t of upsertedTeams) {
      try {
        await computeTeamPatterns(t.id, t.league);
      } catch (patternErr) {
        console.warn(`[TRANSFERMARKT] Pattern recompute failed for team ${t.id}:`,
          patternErr instanceof Error ? patternErr.message : String(patternErr));
      }
    }
    console.log(`[TRANSFERMARKT] Pattern recompute complete for ${upsertedTeams.length} teams`);
  }
}
