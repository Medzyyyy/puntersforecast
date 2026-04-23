// SportsbookReview (SBR) odds + market signals service.
//
// SBR aggregates ~15-20 US sportsbooks, plus exposes public-betting consensus %
// and opening-vs-current line movement — signals our other sources don't carry.
//
// Implementation: SBR is a Next.js site that ships its full odds payload inside
// the `<script id="__NEXT_DATA__">` blob on every league page. No auth, no
// Cloudflare gate from this IP. We just GET the page and parse the JSON.
//
// We deliberately do NOT use SBR for player props — those pages 404/500 and
// SBR doesn't expose props in the same scrape-friendly format. Bovada and
// Underdog continue to be the player-prop sources.

const BASE = "https://www.sportsbookreview.com/betting-odds";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const CACHE_TTL_MS = 5 * 60_000;

const LEAGUE_PATHS: Record<string, string> = {
  NBA: "/nba-basketball/",
  NFL: "/nfl-football/",
  MLB: "/mlb-baseball/",
  NHL: "/nhl-hockey/",
  // SBR Soccer is split per-comp; we hit a few of the high-traffic ones.
  EPL: "/soccer/england-premier-league/",
  Soccer: "/soccer/",
  NCAAB: "/ncaa-basketball/",
  NCAAF: "/ncaa-football/",
};

export interface SBRConsensus {
  // Each pct is 0-100. Pick % means % of public tickets on that side.
  homeMoneyLinePct: number | null;
  awayMoneyLinePct: number | null;
  homeSpreadPct: number | null;
  awaySpreadPct: number | null;
  overPct: number | null;
  underPct: number | null;
}

export interface SBRBookOdds {
  bookmaker: string;
  homeMoneyLine: number | null;
  awayMoneyLine: number | null;
  homeSpread: number | null;
  awaySpread: number | null;
  homeSpreadOdds: number | null;
  awaySpreadOdds: number | null;
  total: number | null;
  overOdds: number | null;
  underOdds: number | null;
}

export interface SBRGame {
  gameId: number;
  league: string;
  startDate: string; // ISO
  homeTeamFull: string;
  awayTeamFull: string;
  homeTeamShort: string;
  awayTeamShort: string;
  consensus: SBRConsensus;
  // Per-book opening + current lines (subset of major books reported by SBR).
  books: SBRBookOdds[];
  // Aggregated movement: current consensus line minus opening consensus line.
  // Positive movement on homeSpread means line moved toward the away side.
  movement: {
    spreadMoveHome: number | null; // current home spread - opening home spread
    totalMove: number | null; // current total - opening total
    moneyLineMoveHome: number | null; // current home ML - opening home ML
  };
}

interface CacheEntry {
  fetchedAt: number;
  games: SBRGame[];
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<SBRGame[]>>();

function teamNameKey(name: string): string {
  return (name || "")
    .toLowerCase()
    .replace(/\b(fc|sc|cf|afc|nfc|the|football club|club)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function teamMatches(target: string, sbrFull: string, sbrShort: string): boolean {
  const t = teamNameKey(target);
  const a = teamNameKey(sbrFull);
  const b = teamNameKey(sbrShort);
  if (!t) return false;
  return t === a || t === b || a.includes(t) || t.includes(a) || (b.length >= 2 && (b.includes(t) || t.includes(b)));
}

function median(nums: Array<number | null | undefined>): number | null {
  const xs = nums.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  if (xs.length === 0) return null;
  xs.sort((a, b) => a - b);
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 === 0 ? (xs[mid - 1] + xs[mid]) / 2 : xs[mid];
}

async function fetchLeagueRaw(leaguePath: string): Promise<any | null> {
  try {
    const resp = await fetch(`${BASE}${leaguePath}`, {
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
    if (!resp.ok) {
      console.log(`[SBR] HTTP ${resp.status} for ${leaguePath}`);
      return null;
    }
    const html = await resp.text();
    const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) {
      console.log(`[SBR] no __NEXT_DATA__ in ${leaguePath}`);
      return null;
    }
    return JSON.parse(m[1]);
  } catch (err: any) {
    console.log(`[SBR] fetch failed for ${leaguePath}: ${err?.message ?? err}`);
    return null;
  }
}

function parseGameRows(league: string, gameRows: any[]): SBRGame[] {
  const out: SBRGame[] = [];
  for (const row of gameRows ?? []) {
    const gv = row?.gameView;
    if (!gv?.gameId || !gv?.startDate) continue;

    const homeTeamFull = gv.homeTeam?.fullName || gv.homeTeam?.name || "";
    const awayTeamFull = gv.awayTeam?.fullName || gv.awayTeam?.name || "";
    const homeTeamShort = gv.homeTeam?.shortName || "";
    const awayTeamShort = gv.awayTeam?.shortName || "";
    if (!homeTeamFull || !awayTeamFull) continue;

    const consensus: SBRConsensus = {
      homeMoneyLinePct: numOrNull(gv.consensus?.homeMoneyLinePickPercent),
      awayMoneyLinePct: numOrNull(gv.consensus?.awayMoneyLinePickPercent),
      homeSpreadPct: numOrNull(gv.consensus?.homeSpreadPickPercent),
      awaySpreadPct: numOrNull(gv.consensus?.awaySpreadPickPercent),
      overPct: numOrNull(gv.consensus?.overPickPercent),
      underPct: numOrNull(gv.consensus?.underPickPercent),
    };

    // Each odds view is one bookmaker's snapshot for one of {ML, spread, total}.
    // Bucket per bookmaker so we can return one merged row per book.
    const byBook = new Map<string, SBRBookOdds>();
    const openingByBook = new Map<string, { homeSpread: number | null; total: number | null; homeML: number | null }>();

    for (const ov of row.oddsViews ?? []) {
      const sb = String(ov?.sportsbook ?? "").toLowerCase();
      if (!sb) continue;
      const cur = ov.currentLine || {};
      const open = ov.openingLine || {};

      let book = byBook.get(sb);
      if (!book) {
        book = {
          bookmaker: sb,
          homeMoneyLine: null,
          awayMoneyLine: null,
          homeSpread: null,
          awaySpread: null,
          homeSpreadOdds: null,
          awaySpreadOdds: null,
          total: null,
          overOdds: null,
          underOdds: null,
        };
        byBook.set(sb, book);
      }
      let openSnap = openingByBook.get(sb);
      if (!openSnap) {
        openSnap = { homeSpread: null, total: null, homeML: null };
        openingByBook.set(sb, openSnap);
      }

      const vt = String(ov.viewType ?? "");
      if (/Pointspread/i.test(vt)) {
        book.homeSpread = numOrNull(cur.homeSpread);
        book.awaySpread = numOrNull(cur.awaySpread);
        book.homeSpreadOdds = numOrNull(cur.homeOdds);
        book.awaySpreadOdds = numOrNull(cur.awayOdds);
        if (openSnap.homeSpread == null) openSnap.homeSpread = numOrNull(open.homeSpread);
      } else if (/Total/i.test(vt)) {
        book.total = numOrNull(cur.total);
        book.overOdds = numOrNull(cur.overOdds);
        book.underOdds = numOrNull(cur.underOdds);
        if (openSnap.total == null) openSnap.total = numOrNull(open.total);
      } else if (/MoneyLine|Money/i.test(vt)) {
        book.homeMoneyLine = numOrNull(cur.homeOdds);
        book.awayMoneyLine = numOrNull(cur.awayOdds);
        if (openSnap.homeML == null) openSnap.homeML = numOrNull(open.homeOdds);
      } else {
        // Some viewTypes are generic ("OpeningAndLatestOddsDataView"): infer by
        // which fields the snapshot populated.
        if (cur.homeSpread != null && book.homeSpread == null) {
          book.homeSpread = numOrNull(cur.homeSpread);
          book.awaySpread = numOrNull(cur.awaySpread);
          book.homeSpreadOdds = numOrNull(cur.homeOdds);
          book.awaySpreadOdds = numOrNull(cur.awayOdds);
          if (openSnap.homeSpread == null) openSnap.homeSpread = numOrNull(open.homeSpread);
        }
        if (cur.total != null && book.total == null) {
          book.total = numOrNull(cur.total);
          book.overOdds = numOrNull(cur.overOdds);
          book.underOdds = numOrNull(cur.underOdds);
          if (openSnap.total == null) openSnap.total = numOrNull(open.total);
        }
        if (cur.homeOdds != null && book.homeMoneyLine == null && cur.homeSpread == null && cur.total == null) {
          book.homeMoneyLine = numOrNull(cur.homeOdds);
          book.awayMoneyLine = numOrNull(cur.awayOdds);
          if (openSnap.homeML == null) openSnap.homeML = numOrNull(open.homeOdds);
        }
      }
    }

    // Aggregate movement using consensus (median across books) so a single
    // off-market book doesn't dominate.
    const curHomeSpread = median(Array.from(byBook.values()).map((b) => b.homeSpread));
    const openHomeSpread = median(Array.from(openingByBook.values()).map((b) => b.homeSpread));
    const curTotal = median(Array.from(byBook.values()).map((b) => b.total));
    const openTotal = median(Array.from(openingByBook.values()).map((b) => b.total));
    const curHomeML = median(Array.from(byBook.values()).map((b) => b.homeMoneyLine));
    const openHomeML = median(Array.from(openingByBook.values()).map((b) => b.homeML));

    out.push({
      gameId: gv.gameId,
      league,
      startDate: gv.startDate,
      homeTeamFull,
      awayTeamFull,
      homeTeamShort,
      awayTeamShort,
      consensus,
      books: Array.from(byBook.values()),
      movement: {
        spreadMoveHome: curHomeSpread != null && openHomeSpread != null ? +(curHomeSpread - openHomeSpread).toFixed(2) : null,
        totalMove: curTotal != null && openTotal != null ? +(curTotal - openTotal).toFixed(2) : null,
        moneyLineMoveHome: curHomeML != null && openHomeML != null ? Math.round(curHomeML - openHomeML) : null,
      },
    });
  }
  return out;
}

function numOrNull(v: any): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function fetchLeagueGames(league: string): Promise<SBRGame[]> {
  const path = LEAGUE_PATHS[league];
  if (!path) return [];
  const cached = cache.get(league);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.games;
  const existing = inflight.get(league);
  if (existing) return existing;

  const p = (async () => {
    const j = await fetchLeagueRaw(path);
    let games: SBRGame[] = [];
    try {
      const oddsTables = j?.props?.pageProps?.oddsTables ?? [];
      for (const table of oddsTables) {
        const gameRows = table?.oddsTableModel?.gameRows ?? [];
        games.push(...parseGameRows(league, gameRows));
      }
    } catch (err: any) {
      console.log(`[SBR] parse failed for ${league}: ${err?.message ?? err}`);
    }
    cache.set(league, { fetchedAt: Date.now(), games });
    if (games.length > 0) {
      console.log(`[SBR] ${league}: parsed ${games.length} games`);
    }
    return games;
  })();
  inflight.set(league, p);
  try {
    return await p;
  } finally {
    inflight.delete(league);
  }
}

export async function getSBRSignalsForMatch(
  homeTeamName: string,
  awayTeamName: string,
  league: string,
  startTime: Date,
): Promise<SBRGame | null> {
  // Map our league names to SBR's. Soccer comps without a specific path fall
  // back to the umbrella soccer page.
  const leaguesToTry: string[] = [];
  if (league in LEAGUE_PATHS) leaguesToTry.push(league);
  if (league === "EPL") leaguesToTry.push("Soccer");
  if (!leaguesToTry.length) return null;

  const targetMs = startTime.getTime();
  for (const lg of leaguesToTry) {
    const games = await fetchLeagueGames(lg);
    if (games.length === 0) continue;
    // Prefer the closest startDate to ours among team-name matches (same team
    // can play home/away on different nights).
    const candidates = games.filter(
      (g) =>
        teamMatches(homeTeamName, g.homeTeamFull, g.homeTeamShort) &&
        teamMatches(awayTeamName, g.awayTeamFull, g.awayTeamShort),
    );
    if (candidates.length === 0) continue;
    candidates.sort(
      (a, b) =>
        Math.abs(new Date(a.startDate).getTime() - targetMs) -
        Math.abs(new Date(b.startDate).getTime() - targetMs),
    );
    const best = candidates[0];
    const drift = Math.abs(new Date(best.startDate).getTime() - targetMs) / 60_000;
    // Accept matches within ~24h of the requested start time.
    if (drift <= 24 * 60) return best;
  }
  return null;
}

// American odds → implied probability (with vig still in).
function americanToImpliedProb(odds: number | null | undefined): number | null {
  if (odds == null || !Number.isFinite(odds) || odds === 0) return null;
  return odds > 0 ? 100 / (odds + 100) : -odds / (-odds + 100);
}

// Two-way no-vig: strip the bookmaker margin so home% + away% = 100.
function noVigPair(homeOdds: number | null, awayOdds: number | null): { home: number; away: number } | null {
  const ph = americanToImpliedProb(homeOdds);
  const pa = americanToImpliedProb(awayOdds);
  if (ph == null || pa == null) return null;
  const total = ph + pa;
  if (total <= 0) return null;
  return { home: ph / total, away: pa / total };
}

// Key numbers (margins where games most often land). Crossing one of these
// when the line moves is a much bigger deal than a normal half-point shift.
const KEY_NUMBERS_BY_LEAGUE: Record<string, number[]> = {
  NFL: [3, 7, 10],
  NCAAF: [3, 7, 10],
  NBA: [5, 7, 9],
  NCAAB: [5, 7, 9],
};

function keyNumbersCrossed(league: string, openSpread: number | null, currentSpread: number | null): number[] {
  if (openSpread == null || currentSpread == null) return [];
  const keys = KEY_NUMBERS_BY_LEAGUE[league];
  if (!keys) return [];
  const lo = Math.min(Math.abs(openSpread), Math.abs(currentSpread));
  const hi = Math.max(Math.abs(openSpread), Math.abs(currentSpread));
  return keys.filter((k) => lo < k && k <= hi);
}

// Build a compact prompt block summarizing SBR signals for the verdict prompt.
// Returns "" when nothing useful is available so callers can drop it cleanly.
export function formatSBRSignalsForPrompt(
  signals: SBRGame | null,
  homeTeamName: string,
  awayTeamName: string,
): string {
  if (!signals) return "";
  const lines: string[] = [];
  const c = signals.consensus;
  const hasConsensus =
    c.homeMoneyLinePct != null || c.homeSpreadPct != null || c.overPct != null;
  if (hasConsensus) {
    const fmt = (n: number | null) => (n == null ? "—" : `${n.toFixed(0)}%`);
    lines.push("PUBLIC BETTING CONSENSUS:");
    if (c.homeMoneyLinePct != null || c.awayMoneyLinePct != null) {
      lines.push(`  Moneyline tickets: ${homeTeamName} ${fmt(c.homeMoneyLinePct)} | ${awayTeamName} ${fmt(c.awayMoneyLinePct)}`);
    }
    if (c.homeSpreadPct != null || c.awaySpreadPct != null) {
      lines.push(`  Spread tickets:    ${homeTeamName} ${fmt(c.homeSpreadPct)} | ${awayTeamName} ${fmt(c.awaySpreadPct)}`);
    }
    if (c.overPct != null || c.underPct != null) {
      lines.push(`  Total tickets:     OVER ${fmt(c.overPct)} | UNDER ${fmt(c.underPct)}`);
    }
  }

  const m = signals.movement;
  const hasMove =
    (m.spreadMoveHome != null && Math.abs(m.spreadMoveHome) >= 0.5) ||
    (m.totalMove != null && Math.abs(m.totalMove) >= 0.5) ||
    (m.moneyLineMoveHome != null && Math.abs(m.moneyLineMoveHome) >= 10);
  if (hasMove) {
    lines.push("LINE MOVEMENT (open → current, consensus across books):");
    if (m.spreadMoveHome != null && Math.abs(m.spreadMoveHome) >= 0.5) {
      const dir = m.spreadMoveHome < 0 ? `toward ${homeTeamName}` : `toward ${awayTeamName}`;
      lines.push(`  Spread moved ${Math.abs(m.spreadMoveHome).toFixed(1)} pts ${dir}`);
    }
    if (m.totalMove != null && Math.abs(m.totalMove) >= 0.5) {
      const dir = m.totalMove > 0 ? "UP (toward over)" : "DOWN (toward under)";
      lines.push(`  Total moved ${Math.abs(m.totalMove).toFixed(1)} ${dir}`);
    }
    if (m.moneyLineMoveHome != null && Math.abs(m.moneyLineMoveHome) >= 10) {
      const dir = m.moneyLineMoveHome > 0 ? `away from ${homeTeamName}` : `toward ${homeTeamName}`;
      lines.push(`  Home ML shifted ${Math.abs(m.moneyLineMoveHome)} ${dir}`);
    }
  }

  // Derived "sharp vs public" hint: line moves opposite to the public ticket
  // % is the classic sharp-money tell.
  if (m.spreadMoveHome != null && c.homeSpreadPct != null && Math.abs(m.spreadMoveHome) >= 0.5) {
    const publicOnHome = c.homeSpreadPct > 55;
    const publicOnAway = c.homeSpreadPct < 45;
    const movedTowardHome = m.spreadMoveHome < 0;
    const movedTowardAway = m.spreadMoveHome > 0;
    if ((publicOnHome && movedTowardAway) || (publicOnAway && movedTowardHome)) {
      const sharpSide = movedTowardHome ? homeTeamName : awayTeamName;
      lines.push(`  → SHARP MONEY signal: line moved AGAINST the public — sharps are on ${sharpSide}`);
    } else if ((publicOnHome && movedTowardHome) || (publicOnAway && movedTowardAway)) {
      lines.push(`  → public and sharp money are on the same side`);
    }
  }

  if (signals.books.length > 0) {
    const consensusSpread = median(signals.books.map((b) => b.homeSpread));
    const consensusTotal = median(signals.books.map((b) => b.total));
    if (consensusSpread != null || consensusTotal != null) {
      const parts: string[] = [];
      if (consensusSpread != null) parts.push(`spread ${homeTeamName} ${consensusSpread > 0 ? "+" : ""}${consensusSpread}`);
      if (consensusTotal != null) parts.push(`total ${consensusTotal}`);
      lines.push(`MARKET CONSENSUS (median across ${signals.books.length} books): ${parts.join(", ")}`);
    }

    // No-vig fair win % from consensus moneylines. Gives the verdict a real
    // baseline (market's true expectation) instead of an even-money assumption.
    const consensusHomeML = median(signals.books.map((b) => b.homeMoneyLine));
    const consensusAwayML = median(signals.books.map((b) => b.awayMoneyLine));
    const noVig = noVigPair(consensusHomeML, consensusAwayML);
    if (noVig) {
      lines.push(`MARKET-IMPLIED WIN PROB (no-vig): ${homeTeamName} ${(noVig.home * 100).toFixed(1)}% | ${awayTeamName} ${(noVig.away * 100).toFixed(1)}%`);
    }

    // Soft-line outliers: any book ≥1 pt off the consensus spread is a
    // price-shopping opportunity worth surfacing.
    if (consensusSpread != null) {
      const outliers = signals.books
        .filter((b) => b.homeSpread != null && Math.abs(b.homeSpread - consensusSpread) >= 1.0)
        .map((b) => ({ book: b.bookmaker, spread: b.homeSpread as number, diff: (b.homeSpread as number) - consensusSpread }));
      if (outliers.length > 0) {
        const fmtBook = (o: { book: string; spread: number; diff: number }) => {
          const side = o.diff > 0 ? awayTeamName : homeTeamName;
          return `${o.book} (${homeTeamName} ${o.spread > 0 ? "+" : ""}${o.spread.toFixed(1)} → soft on ${side})`;
        };
        lines.push(`SOFT-LINE OUTLIERS: ${outliers.map(fmtBook).join("; ")}`);
      }
    }
  }

  // Key-number crossing: spread that moved across 3/7/10 (NFL/NCAAF) or 5/7/9
  // (NBA/NCAAB) is a much stronger market signal than a normal half-point shift.
  // Derive opening from current minus the aggregated movement we already have.
  if (signals.movement.spreadMoveHome != null) {
    const currentConsensus = median(signals.books.map((b) => b.homeSpread));
    if (currentConsensus != null) {
      const openConsensus = currentConsensus - signals.movement.spreadMoveHome;
      const crossed = keyNumbersCrossed(signals.league, openConsensus, currentConsensus);
      if (crossed.length > 0) {
        lines.push(`KEY-NUMBER CROSSING: spread crossed ${crossed.join(", ")} (open ${openConsensus.toFixed(1)} → current ${currentConsensus.toFixed(1)}) — significant in ${signals.league}`);
      }
    }
  }

  if (lines.length === 0) return "";
  return `\n=== MARKET SIGNALS (consensus across major books) ===\n${lines.join("\n")}\n`;
}

/**
 * Compute no-vig market-implied home win probability from consensus moneylines
 * across the books. Used by the prediction engine to detect when our model
 * disagrees significantly with the market consensus.
 */
export function getMarketImpliedHomeProb(signals: SBRGame | null): number | null {
  if (!signals || !signals.books.length) return null;
  const homeML = median(signals.books.map((b) => b.homeMoneyLine));
  const awayML = median(signals.books.map((b) => b.awayMoneyLine));
  const np = noVigPair(homeML, awayML);
  return np ? np.home : null;
}
