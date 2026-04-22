import { Router, Request, Response, NextFunction } from 'express';
import { getActiveSports } from './config/sports';
import { API_KEY_STORE, API_VERSION, apiKeyMiddleware, requirePro } from './middleware/apiKey';
import { getTradingSignals, TradingSignal } from './services/sportsApiService';
import { getDataCoverage } from './services/dataCoverage';
import sportRouter from './routes/sport';
import { db } from '../db';
import { grading, predictions, matches, teams, propTips } from '@shared/schema';
import { eq, desc, and, isNotNull, ne, gte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

const router = Router();

// CORS — allow any origin to call the public API from a browser.
// The x-api-key header is required for paid endpoints; including it in
// Access-Control-Allow-Headers ensures preflight requests succeed.
router.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-api-key');
  next();
});

// Handle OPTIONS preflight for all v1 routes
router.options('*', (_req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-api-key');
  res.sendStatus(204);
});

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
  // Never cache — timestamp and pipeline health must always be fresh
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    api: 'PuntersForecast API',
    version: API_VERSION,
    status: 'operational',
    base_url: 'https://www.puntersforecast.com/v1',
    auth_required: true,
    auth_note: 'All endpoints require an x-api-key request header. Sign up at https://www.puntersforecast.com/developer to generate a key from your account API Keys page (Free tier 60 req/hr available immediately).',
    active_sports: getActiveSports().map(s => {
      const freeEndpoints = [
        `/v1/${s.slug}/status`,
        `/v1/${s.slug}/teams`,
        `/v1/${s.slug}/players`,
        `/v1/${s.slug}/schedule`,
        `/v1/${s.slug}/probabilities`,
        `/v1/${s.slug}/patterns`,
        `/v1/${s.slug}/historical`,
      ];
      const dataEndpoints = [
        `/v1/${s.slug}/player-stats`,
        `/v1/${s.slug}/injuries`,
      ];
      const proEndpoints = [
        `/v1/${s.slug}/value-bets`,
        `/v1/${s.slug}/player-props`,
        `/v1/${s.slug}/projections`,
        `/v1/${s.slug}/player-signals`,
        `/v1/${s.slug}/signals`,
      ];
      return {
        slug: s.slug,
        name: s.name,
        free_endpoints: freeEndpoints,
        data_endpoints: [...freeEndpoints, ...dataEndpoints],
        pro_endpoints: [...freeEndpoints, ...dataEndpoints, ...proEndpoints],
        // Backward-compatible combined list
        endpoints: [...freeEndpoints, ...dataEndpoints, ...proEndpoints],
      };
    }),
    cross_sport_endpoints: [
      { path: '/v1/status', tier: 'public' },
      { path: '/v1/data-coverage', tier: 'public' },
      { path: '/v1/accuracy', tier: 'free' },
      { path: '/v1/track-record', tier: 'pro' },
      { path: '/v1/signals/today', tier: 'pro' },
    ],
    data_coverage_url: 'https://www.puntersforecast.com/v1/data-coverage',
    data_coverage_note: 'Per-sport availability of rosters, injuries, player-stats, and player-props. Some endpoints return empty arrays for sports where the underlying data has not yet been backfilled — see data-coverage for current status.',
    tiers: {
      free: {
        requests_per_hour: 60,
        endpoints: ['status', 'teams', 'players', 'schedule', 'probabilities', 'patterns', 'historical', 'accuracy'],
      },
      data: {
        requests_per_hour: 250,
        endpoints: ['status', 'teams', 'players', 'schedule', 'player-stats', 'injuries', 'probabilities', 'patterns', 'historical', 'accuracy'],
      },
      pro: {
        requests_per_hour: 750,
        endpoints: ['status', 'teams', 'players', 'schedule', 'player-stats', 'injuries', 'probabilities', 'patterns', 'historical', 'accuracy', 'track-record', 'value-bets', 'player-props', 'projections', 'player-signals', 'signals'],
      },
    },
    docs_url: 'https://www.puntersforecast.com/developer',
    data_freshness: {
      predictions: 'hourly',
      scores: 'every 1 minute',
      patterns: 'daily 04:30 UTC',
    },
    timestamp: new Date().toISOString(),
  });
});

// GET /data-coverage — public, no auth. Lets the website + customers see
// per-sport data availability so they don't get confused by empty endpoints.
router.get('/data-coverage', async (_req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'public, max-age=300'); // 5 min cache
    const coverage = await getDataCoverage();
    res.json(coverage);
  } catch (err) {
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/admin/usage', (req: Request, res: Response) => {
  const adminKey = req.headers['x-admin-key'];
  const expectedKey = process.env.V1_ADMIN_KEY;

  if (!adminKey || !expectedKey || adminKey !== expectedKey) {
    res.status(403).json({ error: 'Forbidden', code: 'ADMIN_FORBIDDEN' });
    return;
  }

  // NOTE: Keep these in sync with RATE_LIMITS in server/v1/middleware/apiKey.ts
  const RATE_LIMITS: Record<string, number> = { free: 60, data: 250, pro: 750 };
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

// GET /accuracy — aggregate model accuracy across all sports (free tier)
// Returns overall win rate, Brier score, last-7-days rate, best streak, and per-league breakdown.
router.get('/accuracy', apiKeyMiddleware, async (_req: Request, res: Response) => {
  try {
    const rows = await db
      .select({
        league: matches.league,
        isMachineCorrect: grading.isMachineCorrect,
        confidencePct: predictions.confidencePct,
        finalizedAt: grading.finalizedAt,
      })
      .from(grading)
      .innerJoin(predictions, eq(grading.matchId, predictions.matchId))
      .innerJoin(matches, eq(grading.matchId, matches.id))
      .orderBy(desc(grading.finalizedAt));

    if (rows.length === 0) {
      return res.json({
        total_graded: 0,
        total_correct: 0,
        overall_win_rate_pct: null,
        avg_confidence_pct: null,
        brier_score: null,
        last_7_days_win_rate_pct: null,
        best_winning_streak: 0,
        by_league: [],
        by_market: [],
        generated_at: new Date().toISOString(),
      });
    }

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    // Overall + Brier + last-7-days + best-streak
    let totalCorrect = 0;
    let totalConfidence = 0;
    let brierSum = 0;
    let last7Total = 0;
    let last7Correct = 0;
    let bestStreak = 0;
    let currentStreak = 0;

    // Rows are already ordered desc(finalizedAt); iterate in reverse for chronological streak
    const chronological = [...rows].reverse();
    for (const r of chronological) {
      const p = (r.confidencePct ?? 50) / 100;
      const outcome = r.isMachineCorrect ? 1 : 0;
      brierSum += Math.pow(p - outcome, 2);
      if (r.isMachineCorrect) {
        currentStreak++;
        if (currentStreak > bestStreak) bestStreak = currentStreak;
      } else {
        currentStreak = 0;
      }
    }

    for (const r of rows) {
      if (r.isMachineCorrect) totalCorrect++;
      totalConfidence += r.confidencePct ?? 0;
      if (r.finalizedAt && r.finalizedAt >= sevenDaysAgo) {
        last7Total++;
        if (r.isMachineCorrect) last7Correct++;
      }
    }

    const overallWinRate = Math.round((totalCorrect / rows.length) * 1000) / 10;
    const avgConfidence = Math.round((totalConfidence / rows.length) * 10) / 10;
    const brierScore = Math.round((brierSum / rows.length) * 10000) / 10000;
    const last7Rate = last7Total > 0
      ? Math.round((last7Correct / last7Total) * 1000) / 10
      : null;

    // Per-league breakdown
    const leagueMap = new Map<string, { total: number; correct: number; totalConf: number; brierSum: number }>();
    for (const r of rows) {
      const key = r.league;
      const entry = leagueMap.get(key) ?? { total: 0, correct: 0, totalConf: 0, brierSum: 0 };
      entry.total++;
      if (r.isMachineCorrect) entry.correct++;
      entry.totalConf += r.confidencePct ?? 0;
      const p = (r.confidencePct ?? 50) / 100;
      const o = r.isMachineCorrect ? 1 : 0;
      entry.brierSum += Math.pow(p - o, 2);
      leagueMap.set(key, entry);
    }

    const byLeague = Array.from(leagueMap.entries())
      .map(([league, stats]) => ({
        league,
        graded: stats.total,
        correct: stats.correct,
        win_rate_pct: Math.round((stats.correct / stats.total) * 1000) / 10,
        avg_confidence_pct: Math.round((stats.totalConf / stats.total) * 10) / 10,
        brier_score: Math.round((stats.brierSum / stats.total) * 10000) / 10000,
      }))
      .sort((a, b) => b.graded - a.graded);

    // ── Per-market prop-tip breakdown (Task #181) ──────────────────────────
    // Uses the prop_tips table — independent of the moneyline `predictions`
    // table the rest of this endpoint aggregates. Both per-league and per-market
    // breakdowns coexist so customers can target the slice they care about.
    let byMarket: Array<{
      league: string;
      market: string;
      graded: number;
      wins: number;
      win_rate_pct: number;
      sample_size_warning?: boolean;
    }> = [];
    try {
      // Aggregate in SQL (GROUP BY league, market) so this scales as the
      // prop_tips table grows — this is a Free-tier headline endpoint.
      const aggRows = await db
        .select({
          league: matches.league,
          market: propTips.market,
          graded: sql<number>`COUNT(*)::int`,
          wins: sql<number>`SUM(CASE WHEN ${propTips.result} = 'WIN' THEN 1 ELSE 0 END)::int`,
        })
        .from(propTips)
        .innerJoin(matches, eq(propTips.matchId, matches.id))
        .where(and(isNotNull(propTips.result), ne(propTips.result, 'PUSH')))
        .groupBy(matches.league, propTips.market);

      byMarket = aggRows
        .map(e => {
          const graded = Number(e.graded ?? 0);
          const wins = Number(e.wins ?? 0);
          const winRate = graded > 0 ? Math.round((wins / graded) * 1000) / 10 : 0;
          const out: typeof byMarket[number] = {
            league: e.league,
            market: e.market,
            graded,
            wins,
            win_rate_pct: winRate,
          };
          if (graded < 30) out.sample_size_warning = true;
          return out;
        })
        .sort((a, b) => b.graded - a.graded);
    } catch {
      // Prop-tip slice is best-effort; never fail the headline endpoint over it.
      byMarket = [];
    }

    res.json({
      total_graded: rows.length,
      total_correct: totalCorrect,
      overall_win_rate_pct: overallWinRate,
      avg_confidence_pct: avgConfidence,
      brier_score: brierScore,
      last_7_days_win_rate_pct: last7Rate,
      last_7_days_graded: last7Total,
      best_winning_streak: bestStreak,
      by_league: byLeague,
      by_market: byMarket,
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

// GET /track-record — paginated prediction history with results (Pro tier)
// Includes both graded predictions (WIN/LOSS) and ungraded upcoming predictions (PENDING).
router.get('/track-record', apiKeyMiddleware, requirePro, async (req: Request, res: Response) => {
  try {
    const rawLimit = parseInt(String(req.query.limit ?? '50'), 10);
    const rawOffset = parseInt(String(req.query.offset ?? '0'), 10);
    const limit = isNaN(rawLimit) ? 50 : Math.min(Math.max(1, rawLimit), 200);
    const offset = isNaN(rawOffset) ? 0 : Math.max(0, rawOffset);
    const leagueFilter = req.query.league ? String(req.query.league) : null;

    const homeTeam = alias(teams, 'ht');
    const awayTeam = alias(teams, 'at');

    // LEFT JOIN grading so ungraded predictions appear with result=PENDING.
    // LEFT JOIN propTips so each row carries the prop tip enrichment when one
    // exists for the match (Task #181). Predictions without a prop tip simply
    // surface null prop_tip — backwards compatible.
    const rows = await db
      .select({
        match_id: matches.id,
        league: matches.league,
        home_team: homeTeam.name,
        away_team: awayTeam.name,
        start_time: matches.startTime,
        status: matches.status,
        machine_pick: predictions.machinePick,
        confidence_pct: predictions.confidencePct,
        analytics_win_prob: predictions.analyticsWinProb,
        model_version: predictions.modelVersion,
        is_correct: grading.isMachineCorrect,
        finalized_at: grading.finalizedAt,
        score_home: matches.scoreHome,
        score_away: matches.scoreAway,
        prop_player_name: propTips.playerName,
        prop_market: propTips.market,
        prop_line: propTips.line,
        prop_pick: propTips.pick,
        prop_confidence: propTips.confidence,
        prop_raw_confidence: propTips.rawConfidence,
        prop_calibration_scope: propTips.calibrationScope,
        prop_bookmaker: propTips.bookmaker,
        prop_book_odds: propTips.odds,
        prop_edge: propTips.edge,
        prop_result: propTips.result,
      })
      .from(predictions)
      .leftJoin(grading, eq(predictions.matchId, grading.matchId))
      .leftJoin(propTips, eq(predictions.matchId, propTips.matchId))
      .innerJoin(matches, eq(predictions.matchId, matches.id))
      .innerJoin(homeTeam, eq(matches.homeTeamId, homeTeam.id))
      .innerJoin(awayTeam, eq(matches.awayTeamId, awayTeam.id))
      .where(leagueFilter ? eq(matches.league, leagueFilter) : undefined)
      .orderBy(desc(matches.startTime))
      .limit(limit)
      .offset(offset);

    const formatted = rows.map(r => {
      const isGraded = r.is_correct !== null && r.is_correct !== undefined;
      const isFinal = r.status === 'FINAL' || r.status === 'completed' || r.status === 'STATUS_FINAL';
      const propScope = (r.prop_calibration_scope === 'league' || r.prop_calibration_scope === 'global' || r.prop_calibration_scope === 'raw')
        ? (r.prop_calibration_scope as 'league' | 'global' | 'raw')
        : null;
      const propTip = r.prop_player_name
        ? {
            player_name: r.prop_player_name,
            market: r.prop_market,
            line: r.prop_line,
            pick: r.prop_pick,
            bookmaker: r.prop_bookmaker ?? null,
            book_odds: r.prop_book_odds ?? null,
            edge: r.prop_edge ?? null,
            // Calibrated value at the time of pick (the value users saw / we
            // graded against). Populated when a curve fired (league-specific
            // or global pooled fallback); null when scope='raw' so callers can
            // tell the headline confidence wasn't actually calibrated.
            calibrated_confidence_at_time_of_pick: (propScope === 'league' || propScope === 'global') ? r.prop_confidence : null,
            raw_confidence_at_time_of_pick: r.prop_raw_confidence ?? null,
            calibration_scope: propScope,
            confidence_at_time_of_pick: r.prop_confidence,
            result: r.prop_result ?? 'PENDING',
          }
        : null;
      return {
        match_id: r.match_id,
        league: r.league,
        game: `${r.home_team} vs ${r.away_team}`,
        home_team: r.home_team,
        away_team: r.away_team,
        date: r.start_time ? r.start_time.toISOString().slice(0, 10) : null,
        start_time: r.start_time ? r.start_time.toISOString() : null,
        match_status: r.status,
        our_pick: r.machine_pick,
        result: isGraded ? (r.is_correct ? 'WIN' : 'LOSS') : 'PENDING',
        is_machine_correct: isGraded ? r.is_correct : null,
        confidence_pct: r.confidence_pct,
        analytics_win_prob: r.analytics_win_prob ?? null,
        model_version: r.model_version,
        final_score: isFinal && r.score_home != null && r.score_away != null
          ? `${r.score_home}-${r.score_away}`
          : null,
        finalized_at: r.finalized_at ? r.finalized_at.toISOString() : null,
        prop_tip: propTip,
      };
    });

    res.json({
      count: formatted.length,
      offset,
      limit,
      track_record: formatted,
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
