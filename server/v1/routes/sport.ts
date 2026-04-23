import { Router, Request, Response } from 'express';
import { getSportBySlug, getActiveSports, SportConfig } from '../config/sports';
import { apiKeyMiddleware, requireData, requirePro, API_VERSION } from '../middleware/apiKey';
import {
  getModelProbabilities,
  getValueBets,
  getHistoricalResults,
  getSportHealthStats,
  getTeamPatterns,
  getPlayerProps,
  getTradingSignals,
  DataUnavailableError,
  ExternalOdds,
} from '../services/sportsApiService';
import { getProjections, getPlayerSignals } from '../services/playerProjections';
import { logApiError } from '../utils/errorLog';
import { db } from '../../db';
import { teams, matches, playerGameStats, playerImpact } from '@shared/schema';
import { eq, and, inArray, gte, lte, desc, asc, not } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

interface OddsSnapshot {
  home_odds: number;
  away_odds: number;
  recorded_at: number;
}

const lineMovementCache = new Map<string, OddsSnapshot>();

function detectMovement(
  current: { home_decimal_odds: number; away_decimal_odds: number },
  previous: OddsSnapshot,
) {
  const homeMoveRaw = (current.home_decimal_odds - previous.home_odds) / previous.home_odds;
  const awayMoveRaw = (current.away_decimal_odds - previous.away_odds) / previous.away_odds;
  const homePct = Math.round(homeMoveRaw * 1000) / 10;
  const awayPct = Math.round(awayMoveRaw * 1000) / 10;
  const absMax = Math.max(Math.abs(homePct), Math.abs(awayPct));
  const sameDirection =
    (homePct > 0 && awayPct > 0) || (homePct < 0 && awayPct < 0);

  let direction: 'STEAM' | 'DRIFT' | 'STABLE';
  if (sameDirection && absMax > 3) {
    direction = 'STEAM';
  } else if (absMax < 1) {
    direction = 'DRIFT';
  } else {
    direction = 'STABLE';
  }

  return {
    direction,
    previous_home_odds: previous.home_odds,
    previous_away_odds: previous.away_odds,
    home_move_pct: homePct,
    away_move_pct: awayPct,
  };
}

const router = Router();

interface SportRequest extends Request {
  sport?: SportConfig;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'unknown';
}

router.param('sport', (req: SportRequest, res: Response, next, slug: string) => {
  const sport = getSportBySlug(slug);
  if (!sport) {
    res.status(404).json({
      error: `Sport '${slug}' is not available yet`,
      available: getActiveSports().map(s => s.slug),
      code: 'SPORT_NOT_FOUND',
    });
    return;
  }
  req.sport = sport;
  next();
});

router.get('/:sport/status', async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  // Never cache — timestamp must always be fresh
  res.setHeader('Cache-Control', 'no-store');
  try {
    const health = await getSportHealthStats(sport);

    // Next scheduled game for this sport — safe query, returns null on any failure
    let nextGameAt: string | null = null;
    try {
      const nextGame = await db
        .select({ startTime: matches.startTime })
        .from(matches)
        .where(and(eq(matches.league, sport.id), eq(matches.status, 'SCHEDULED'), gte(matches.startTime, new Date())))
        .orderBy(asc(matches.startTime))
        .limit(1);
      nextGameAt = nextGame[0]?.startTime?.toISOString() ?? null;
    } catch {
      nextGameAt = null;
    }

    res.json({
      api: 'PuntersForecast API',
      version: API_VERSION,
      base_url: 'https://www.puntersforecast.com/v1',
      sport: sport.name,
      sport_slug: sport.slug,
      status: 'operational',
      draw_possible: sport.drawPossible,
      auth_required: true,
      auth_note: 'All endpoints require an x-api-key request header. Sign up at https://www.puntersforecast.com/developer to generate a key from your account API Keys page (Free tier 60 req/hr available immediately).',
      pipeline: {
        last_prediction_at: health.last_prediction_at,
        games_today: health.matches_today,
        predictions_today: health.predictions_today,
      },
      next_game_at: nextGameAt,
      free_endpoints: [
        `/v1/${sport.slug}/status`,
        `/v1/${sport.slug}/teams`,
        `/v1/${sport.slug}/players`,
        `/v1/${sport.slug}/schedule`,
        `/v1/${sport.slug}/probabilities`,
        `/v1/${sport.slug}/patterns`,
        `/v1/${sport.slug}/historical`,
      ],
      data_endpoints: [
        `/v1/${sport.slug}/player-stats`,
        `/v1/${sport.slug}/injuries`,
      ],
      pro_endpoints: [
        `/v1/${sport.slug}/value-bets`,
        `/v1/${sport.slug}/player-props`,
        `/v1/${sport.slug}/projections`,
        `/v1/${sport.slug}/player-signals`,
        `/v1/${sport.slug}/signals`,
      ],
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
      data_freshness: {
        predictions: 'hourly',
        scores: 'every 1 minute',
        patterns: 'daily 04:30 UTC',
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err: unknown) {
    logApiError('status', sport.slug, errorMessage(err));
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/:sport/probabilities', apiKeyMiddleware, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const result = await getModelProbabilities(sport);
    res.json(result);
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('probabilities', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/:sport/value-bets', apiKeyMiddleware, requirePro, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const result = await getValueBets(sport);
    res.json(result);
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('value-bets', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.post('/:sport/value-bets', apiKeyMiddleware, requirePro, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const body: unknown = req.body;
    if (!Array.isArray(body)) {
      res.status(400).json({
        error: 'Request body must be an array of external odds objects',
        code: 'INVALID_REQUEST',
        example: [{ home_team: 'Team A', away_team: 'Team B', home_decimal_odds: 1.85, away_decimal_odds: 2.10 }],
      });
      return;
    }
    const externalOdds = body as ExternalOdds[];

    const now = Date.now();
    const resultArr = await getValueBets(sport, externalOdds);
    const resultArray = Array.isArray(resultArr) ? resultArr : resultArr.data;

    // Build team-pair → matchId map from results (exact matching)
    const teamKeyToMatchId = new Map<string, string>();
    for (const bet of resultArray) {
      const teamKey = `${bet.home_team}|${bet.away_team}`;
      if (!teamKeyToMatchId.has(teamKey)) {
        teamKeyToMatchId.set(teamKey, bet.matchId);
      }
    }

    // Cache ALL submitted odds; prefer matchId key when resolvable.
    // Reconcile: first call may store under teamKey (no edge → no matchId);
    // second call may resolve matchId → check both keys and migrate.
    const movementByMatchId = new Map<string, ReturnType<typeof detectMovement>>();
    for (const game of externalOdds) {
      const teamKey = `${game.home_team}|${game.away_team}`;
      const matchId = teamKeyToMatchId.get(teamKey);
      const primaryCacheKey = `${sport.id}|${matchId ?? teamKey}`;
      const fallbackCacheKey = matchId ? `${sport.id}|${teamKey}` : null;

      // Check primary key first; fall back to teamKey (migrates legacy entries)
      const previous =
        lineMovementCache.get(primaryCacheKey) ??
        (fallbackCacheKey ? lineMovementCache.get(fallbackCacheKey) : undefined);

      if (previous) {
        const movement = detectMovement(game, previous);
        if (matchId) movementByMatchId.set(matchId, movement);
      }

      // Always write under primary key; delete stale fallback key if it existed
      lineMovementCache.set(primaryCacheKey, {
        home_odds: game.home_decimal_odds,
        away_odds: game.away_decimal_odds,
        recorded_at: now,
      });
      if (fallbackCacheKey && lineMovementCache.has(fallbackCacheKey)) {
        lineMovementCache.delete(fallbackCacheKey);
      }
    }

    // Attach movement to each bet using matchId (exact, no string-includes)
    for (const bet of resultArray) {
      const movement = movementByMatchId.get(bet.matchId);
      if (movement) {
        bet.line_movement = movement;
      }
    }

    res.json(Array.isArray(resultArr) ? resultArray : { ...resultArr, data: resultArray });
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('value-bets', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/:sport/patterns', apiKeyMiddleware, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const result = await getTeamPatterns(sport);
    res.json(result);
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('patterns', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/:sport/player-props', apiKeyMiddleware, requirePro, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const result = await getPlayerProps(sport);
    res.json(result);
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('player-props', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

// GET /:sport/projections — raw per-player projected stat values, no directional pick (Pro tier).
// Customers (DFS shops, private books) want our number to compare against their own line.
router.get('/:sport/projections', apiKeyMiddleware, requirePro, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    res.setHeader('Cache-Control', 'public, max-age=180');
    const projections = await getProjections(sport);
    res.json({
      sport: sport.slug,
      count: projections.length,
      projections,
      generated_at: new Date().toISOString(),
    });
  } catch (err: unknown) {
    logApiError('projections', sport.slug, errorMessage(err));
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

// GET /:sport/player-signals — flattened per-player pattern signals (Pro tier).
// Lets customers build their own composite scoring from the same raw signals
// our selection engine uses internally (hot/cold/btb/home/away splits, etc).
router.get('/:sport/player-signals', apiKeyMiddleware, requirePro, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    res.setHeader('Cache-Control', 'public, max-age=180');
    const players = await getPlayerSignals(sport);
    res.json({
      sport: sport.slug,
      count: players.length,
      players,
      generated_at: new Date().toISOString(),
    });
  } catch (err: unknown) {
    logApiError('player-signals', sport.slug, errorMessage(err));
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/:sport/historical', apiKeyMiddleware, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const rawLimit = parseInt(String(req.query.limit ?? '10'), 10);
    const rawOffset = parseInt(String(req.query.offset ?? '0'), 10);
    const rawSeason = req.query.season ? parseInt(String(req.query.season), 10) : undefined;
    const limit = isNaN(rawLimit) ? 10 : Math.min(Math.max(1, rawLimit), 500);
    const offset = isNaN(rawOffset) ? 0 : Math.max(0, rawOffset);
    const season = rawSeason != null && !isNaN(rawSeason) && rawSeason >= 2000 && rawSeason <= 2100
      ? rawSeason
      : undefined;
    const result = await getHistoricalResults(sport, limit, offset, season);
    res.json(result);
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('historical', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

router.get('/:sport/signals', apiKeyMiddleware, requirePro, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const result = await getTradingSignals(sport);
    res.json(result);
  } catch (err: unknown) {
    if (!(err instanceof DataUnavailableError)) {
      logApiError('signals', sport.slug, errorMessage(err));
    }
    res.status(503).json({
      error: 'Data temporarily unavailable',
      code: 'DATA_UNAVAILABLE',
      retry_after_seconds: 60,
    });
  }
});

// ── Data API endpoints ────────────────────────────────────────────────────────

/** Format sport-specific player stat fields from the generic row. */
function formatPlayerStatRow(
  stat: typeof playerGameStats.$inferSelect,
  sportId: string,
  teamName: string,
  matchDate: string | null,
) {
  const base = {
    player_name: stat.playerName,
    player_id: stat.playerApiId ?? null,
    team: teamName,
    team_id: stat.teamId,
    match_id: stat.matchId,
    date: matchDate,
    minutes: stat.minutes ?? null,
    is_starter: stat.isStarter,
    position: stat.position ?? null,
  };

  switch (sportId) {
    case 'NBA':
      return {
        ...base,
        points: stat.points ?? null,
        rebounds: stat.rebounds ?? null,
        assists: stat.assists ?? null,
        steals: stat.steals ?? null,
        blocks: stat.blocks ?? null,
        turnovers: stat.turnovers ?? null,
        fouls: stat.fouls ?? null,
        field_goals_made: stat.fieldGoalsMade ?? null,
        field_goals_attempted: stat.fieldGoalsAttempted ?? null,
        three_pointers_made: stat.threePointersMade ?? null,
        three_pointers_attempted: stat.threePointersAttempted ?? null,
        free_throws_made: stat.freeThrowsMade ?? null,
        free_throws_attempted: stat.freeThrowsAttempted ?? null,
        plus_minus: stat.plusMinus ?? null,
      };
    case 'EPL':
      return {
        ...base,
        goals: stat.goals ?? null,
        assists: stat.assists ?? null,
        shots: stat.shots ?? null,
        shots_on_target: stat.shotsOnTarget ?? null,
        passes: stat.passes ?? null,
        passes_completed: stat.passesCompleted ?? null,
        tackles: stat.tackles ?? null,
        interceptions: stat.interceptions ?? null,
        yellow_cards: stat.yellowCards ?? null,
        red_cards: stat.redCards ?? null,
        saves: stat.saves ?? null,
      };
    case 'NHL':
      return {
        ...base,
        goals: stat.goals ?? null,
        assists: stat.assists ?? null,
        shots: stat.shotsOnTarget ?? null,
        saves: stat.saves ?? null,
        plus_minus: stat.plusMinus ?? null,
      };
    case 'AFL':
      return {
        ...base,
        goals: stat.goals ?? null,
        behinds: stat.assists ?? null,
        disposals: stat.passes ?? null,
        kicks: stat.shotsOnTarget ?? null,
        handballs: stat.passesCompleted ?? null,
        marks: stat.rebounds ?? null,
        tackles: stat.tackles ?? null,
        clearances: stat.interceptions ?? null,
      };
    case 'NRL':
      return {
        ...base,
        tries: stat.goals ?? null,
        try_assists: stat.assists ?? null,
        tackles: stat.tackles ?? null,
        passes: stat.passes ?? null,
        points: stat.points ?? null,
        line_breaks: stat.steals ?? null,
        errors: stat.turnovers ?? null,
      };
    case 'NFL':
      return {
        ...base,
        // Scoring
        points: stat.points ?? null,
        touchdowns: stat.goals ?? null,
        // Passing
        passing_yards: stat.passes ?? null,
        completions: stat.passesCompleted ?? null,
        // Rushing + receiving
        rushing_yards: stat.rebounds ?? null,
        receiving_yards: stat.assists ?? null,
        // Defense
        tackles: stat.tackles ?? null,
        sacks: stat.steals ?? null,
        interceptions: stat.interceptions ?? null,
        forced_fumbles: stat.turnovers ?? null,
        plus_minus: stat.plusMinus ?? null,
      };
    case 'MLB':
      return {
        ...base,
        // Batting
        hits: stat.goals ?? null,
        home_runs: stat.rebounds ?? null,
        rbi: stat.assists ?? null,
        at_bats: stat.shots ?? null,
        walks: stat.fouls ?? null,
        // Pitching
        strikeouts: stat.shotsOnTarget ?? null,
        innings_pitched: stat.passes ?? null,
        earned_runs: stat.turnovers ?? null,
        saves: stat.saves ?? null,
        plus_minus: stat.plusMinus ?? null,
      };
    default:
      return {
        ...base,
        points: stat.points ?? null,
        goals: stat.goals ?? null,
        assists: stat.assists ?? null,
        tackles: stat.tackles ?? null,
        passes: stat.passes ?? null,
        plus_minus: stat.plusMinus ?? null,
      };
  }
}

// GET /:sport/teams — team list for the sport (free tier)
router.get('/:sport/teams', apiKeyMiddleware, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const rows = await db
      .select({
        team_id: teams.id,
        external_id: teams.espnTeamId,
        name: teams.name,
        abbreviation: teams.abbreviation,
        short_code: teams.shortCode,
        league: teams.league,
      })
      .from(teams)
      .where(eq(teams.league, sport.id))
      .orderBy(asc(teams.name));

    res.json({
      sport: sport.slug,
      count: rows.length,
      teams: rows,
      generated_at: new Date().toISOString(),
    });
  } catch (err) {
    logApiError('teams', sport.slug, err instanceof Error ? err.message : 'unknown');
    res.status(503).json({ error: 'Data temporarily unavailable', code: 'DATA_UNAVAILABLE', retry_after_seconds: 60 });
  }
});

// GET /:sport/players — roster list for the sport (free tier)
// Returns name, position, and availability status only; no internal scoring metrics.
router.get('/:sport/players', apiKeyMiddleware, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const leagueTeams = await db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(eq(teams.league, sport.id));

    if (leagueTeams.length === 0) {
      return res.json({ sport: sport.slug, count: 0, players: [], generated_at: new Date().toISOString() });
    }

    const leagueTeamIds = leagueTeams.map(t => t.id);
    const teamNameMap = new Map(leagueTeams.map(t => [t.id, t.name]));

    const teamIdParam = req.query.teamId ? String(req.query.teamId) : null;
    if (teamIdParam && !leagueTeamIds.includes(teamIdParam)) {
      return res.status(400).json({ error: 'teamId does not belong to this sport', code: 'INVALID_PARAM' });
    }

    // Select only public fields — no internal rating/impact scores
    const allRows = await db
      .select({
        playerName: playerImpact.playerName,
        teamId: playerImpact.teamId,
        position: playerImpact.position,
        status: playerImpact.status,
        injuryDescription: playerImpact.injuryDescription,
        gameDate: playerImpact.gameDate,
      })
      .from(playerImpact)
      .where(
        and(
          inArray(playerImpact.teamId, leagueTeamIds),
          teamIdParam ? eq(playerImpact.teamId, teamIdParam) : undefined,
        ),
      )
      .orderBy(asc(playerImpact.teamId), asc(playerImpact.playerName), desc(playerImpact.gameDate));

    // Deduplicate: keep most recent record per (playerName, teamId)
    const seen = new Set<string>();
    const players = allRows
      .filter(r => {
        const key = `${r.playerName}::${r.teamId}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map(r => ({
        player_name: r.playerName,
        team: teamNameMap.get(r.teamId) ?? r.teamId,
        team_id: r.teamId,
        position: r.position ?? null,
        status: r.status,
        injury_description: r.injuryDescription ?? null,
        as_of: r.gameDate ? r.gameDate.toISOString().slice(0, 10) : null,
      }));

    res.json({
      sport: sport.slug,
      count: players.length,
      players,
      generated_at: new Date().toISOString(),
    });
  } catch (err) {
    logApiError('players', sport.slug, err instanceof Error ? err.message : 'unknown');
    res.status(503).json({ error: 'Data temporarily unavailable', code: 'DATA_UNAVAILABLE', retry_after_seconds: 60 });
  }
});

// GET /:sport/schedule — upcoming scheduled + recently completed matches (free tier)
// By default returns: completed matches from the last 48h + all upcoming scheduled matches.
// Pass ?date=YYYY-MM-DD to filter to a specific day.
// Pass ?status=SCHEDULED to restrict to upcoming only.
router.get('/:sport/schedule', apiKeyMiddleware, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const rawLimit = parseInt(String(req.query.limit ?? '50'), 10);
    const limit = isNaN(rawLimit) ? 50 : Math.min(Math.max(1, rawLimit), 200);
    const dateParam = req.query.date ? String(req.query.date) : null;
    const statusFilter = req.query.status ? String(req.query.status) : null;

    const homeTeam = alias(teams, 'ht');
    const awayTeam = alias(teams, 'at');

    // Build time window filter
    let timeFilter;
    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      timeFilter = and(
        gte(matches.startTime, new Date(dateParam + 'T00:00:00Z')),
        lte(matches.startTime, new Date(dateParam + 'T23:59:59Z')),
      );
    } else {
      // Default: last 48h of completed + all upcoming
      const cutoff48h = new Date(Date.now() - 48 * 60 * 60 * 1000);
      timeFilter = gte(matches.startTime, cutoff48h);
    }

    // Optionally filter by status
    const statusCondition = statusFilter
      ? eq(matches.status, statusFilter)
      : undefined;

    const rows = await db
      .select({
        match_id: matches.id,
        home_team_id: matches.homeTeamId,
        away_team_id: matches.awayTeamId,
        home_team: homeTeam.name,
        away_team: awayTeam.name,
        start_time: matches.startTime,
        venue: matches.venue,
        status: matches.status,
        score_home: matches.scoreHome,
        score_away: matches.scoreAway,
      })
      .from(matches)
      .innerJoin(homeTeam, eq(matches.homeTeamId, homeTeam.id))
      .innerJoin(awayTeam, eq(matches.awayTeamId, awayTeam.id))
      .where(and(eq(matches.league, sport.id), timeFilter, statusCondition))
      .orderBy(asc(matches.startTime))
      .limit(limit);

    res.json({
      sport: sport.slug,
      count: rows.length,
      schedule: rows.map(r => {
        const isFinal = r.status === 'FINAL' || r.status === 'completed' || r.status === 'STATUS_FINAL';
        return {
          match_id: r.match_id,
          game: `${r.home_team} vs ${r.away_team}`,
          home_team: r.home_team,
          away_team: r.away_team,
          home_team_id: r.home_team_id,
          away_team_id: r.away_team_id,
          start_time: r.start_time?.toISOString() ?? null,
          venue: r.venue ?? null,
          status: r.status,
          final_score: isFinal && r.score_home != null && r.score_away != null
            ? `${r.score_home}-${r.score_away}`
            : null,
          score_home: isFinal ? (r.score_home ?? null) : null,
          score_away: isFinal ? (r.score_away ?? null) : null,
        };
      }),
      generated_at: new Date().toISOString(),
    });
  } catch (err) {
    logApiError('schedule', sport.slug, err instanceof Error ? err.message : 'unknown');
    res.status(503).json({ error: 'Data temporarily unavailable', code: 'DATA_UNAVAILABLE', retry_after_seconds: 60 });
  }
});

// GET /:sport/live-scores — NOT AVAILABLE in data API product (real-time feeds require a separate contract)
router.get('/:sport/live-scores', apiKeyMiddleware, (_req: SportRequest, res: Response) => {
  res.status(404).json({
    error: 'Endpoint not available',
    code: 'ENDPOINT_UNAVAILABLE',
    message: 'Real-time live scores are not part of the data API product. Use the /schedule endpoint for completed match scores.',
  });
});

// GET /:sport/player-stats — per-game boxscores (Data + Pro tier)
router.get('/:sport/player-stats', apiKeyMiddleware, requireData, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const rawLimit = parseInt(String(req.query.limit ?? '50'), 10);
    const limit = isNaN(rawLimit) ? 50 : Math.min(Math.max(1, rawLimit), 200);

    const matchIdParam = req.query.matchId ? String(req.query.matchId) : null;
    const teamIdParam = req.query.teamId ? String(req.query.teamId) : null;
    const dateParam = req.query.date ? String(req.query.date) : null;

    // Resolve teams in this league to prevent cross-league leakage
    const leagueTeams = await db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(eq(teams.league, sport.id));
    const leagueTeamIds = leagueTeams.map(t => t.id);
    const teamNameMap = new Map(leagueTeams.map(t => [t.id, t.name]));

    if (leagueTeamIds.length === 0) {
      return res.json({ sport: sport.slug, count: 0, player_stats: [], generated_at: new Date().toISOString() });
    }

    if (teamIdParam && !leagueTeamIds.includes(teamIdParam)) {
      return res.status(400).json({ error: 'teamId does not belong to this sport', code: 'INVALID_PARAM' });
    }

    const dateStart = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? new Date(dateParam + 'T00:00:00Z') : null;
    const dateEnd = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? new Date(dateParam + 'T23:59:59Z') : null;

    const rows = await db
      .select({ stat: playerGameStats, matchDate: matches.startTime })
      .from(playerGameStats)
      .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
      .where(
        and(
          inArray(playerGameStats.teamId, leagueTeamIds),
          // Only return data from completed matches to enforce strict contract
          inArray(matches.status, ['FINAL', 'completed', 'STATUS_FINAL']),
          teamIdParam ? eq(playerGameStats.teamId, teamIdParam) : undefined,
          matchIdParam ? eq(playerGameStats.matchId, matchIdParam) : undefined,
          dateStart ? gte(matches.startTime, dateStart) : undefined,
          dateEnd ? lte(matches.startTime, dateEnd) : undefined,
        ),
      )
      .orderBy(desc(matches.startTime), asc(playerGameStats.teamId))
      .limit(limit);

    const formatted = rows.map(r => {
      const teamName = teamNameMap.get(r.stat.teamId) ?? r.stat.teamId;
      const matchDate = r.matchDate ? r.matchDate.toISOString().slice(0, 10) : null;
      return formatPlayerStatRow(r.stat, sport.id, teamName, matchDate);
    });

    res.json({
      sport: sport.slug,
      count: formatted.length,
      player_stats: formatted,
      generated_at: new Date().toISOString(),
    });
  } catch (err) {
    logApiError('player-stats', sport.slug, err instanceof Error ? err.message : 'unknown');
    res.status(503).json({ error: 'Data temporarily unavailable', code: 'DATA_UNAVAILABLE', retry_after_seconds: 60 });
  }
});

// GET /:sport/injuries — player availability (Data + Pro tier)
router.get('/:sport/injuries', apiKeyMiddleware, requireData, async (req: SportRequest, res: Response) => {
  const sport = req.sport!;
  try {
    const leagueTeams = await db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(eq(teams.league, sport.id));

    if (leagueTeams.length === 0) {
      return res.json({ sport: sport.slug, count: 0, availability: [], generated_at: new Date().toISOString() });
    }

    const leagueTeamIds = leagueTeams.map(t => t.id);
    const teamNameMap = new Map(leagueTeams.map(t => [t.id, t.name]));

    // By default return ALL players (ACTIVE + injured). Pass ?status=OUT to filter to a specific status.
    const statusFilterParam = req.query.status ? String(req.query.status).toUpperCase() : null;
    const validStatuses = ['ACTIVE', 'OUT', 'QUESTIONABLE', 'DOUBTFUL'];
    const statusCondition =
      statusFilterParam && validStatuses.includes(statusFilterParam)
        ? eq(playerImpact.status, statusFilterParam)
        : undefined;

    // Query all matching rows sorted by most recent first; deduplicate in memory
    // to enforce one record per player+team (most recent game_date wins).
    const allRows = await db
      .select({
        playerName: playerImpact.playerName,
        teamId: playerImpact.teamId,
        position: playerImpact.position,
        status: playerImpact.status,
        injuryDescription: playerImpact.injuryDescription,
        gameDate: playerImpact.gameDate,
        projectedMinutes: playerImpact.projectedMinutes,
      })
      .from(playerImpact)
      .where(
        and(
          inArray(playerImpact.teamId, leagueTeamIds),
          statusCondition,
        ),
      )
      .orderBy(asc(playerImpact.teamId), asc(playerImpact.playerName), desc(playerImpact.gameDate));

    // Deduplicate: keep first occurrence per (playerName, teamId) = most recent date
    const seen = new Set<string>();
    const formatted = allRows
      .filter(r => {
        const key = `${r.playerName}::${r.teamId}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map(r => ({
        player_name: r.playerName,
        team: teamNameMap.get(r.teamId) ?? r.teamId,
        team_id: r.teamId,
        position: r.position ?? null,
        status: r.status,
        injury_description: r.injuryDescription ?? null,
        game_date: r.gameDate ? r.gameDate.toISOString().slice(0, 10) : null,
        projected_minutes: r.projectedMinutes ?? null,
      }));

    res.json({
      sport: sport.slug,
      count: formatted.length,
      availability: formatted,
      note: statusFilterParam
        ? `Filtered to status=${statusFilterParam}. Valid values: ACTIVE, OUT, QUESTIONABLE, DOUBTFUL`
        : 'All players returned (ACTIVE + injured). Pass ?status=OUT to filter by availability status.',
      generated_at: new Date().toISOString(),
    });
  } catch (err) {
    logApiError('injuries', sport.slug, err instanceof Error ? err.message : 'unknown');
    res.status(503).json({ error: 'Data temporarily unavailable', code: 'DATA_UNAVAILABLE', retry_after_seconds: 60 });
  }
});

export default router;
