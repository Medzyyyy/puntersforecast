import express, { type Request, Response, NextFunction } from "express";
import helmet from "helmet";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { storage } from "./storage";
import { seedDatabase, seedAchievements, awardEarlyAdopterAchievements } from "./seed-data";
import { db, pool } from "./db";
import { users } from "@shared/schema";
import { eq, and } from "drizzle-orm";

const app = express();

// Canonical domain redirect — must run before all other middleware.
// Both punter-win-MedwinTomales.replit.app and www.puntersforecast.com serve the same app,
// but cookies are domain-scoped, so visitors who switch between domains get a fresh _vid
// cookie each time and are always counted as new. Force everything to the custom domain.
if (process.env.NODE_ENV === 'production') {
  app.use((req: Request, res: Response, next: NextFunction) => {
    const host = (req.headers.host ?? '').toLowerCase();
    // Redirect both the replit.app domain and bare apex domain to www so the
    // _vid visitor cookie is always set on a single canonical hostname.
    if (host.includes('replit.app') || host === 'puntersforecast.com') {
      return res.redirect(301, `https://www.puntersforecast.com${req.originalUrl}`);
    }
    next();
  });
}

// CORS for the public v1 API — must run BEFORE helmet so our headers
// aren't overridden by Cross-Origin-Resource-Policy: same-origin.
app.use('/v1', (req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-api-key');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Security headers — apply before any other middleware so all responses are covered
app.use(helmet({
  // Allow inline scripts used by Vite/React in development; CSP tuning deferred.
  contentSecurityPolicy: false,
  // Disable global CORP so the /v1 middleware can set cross-origin for API routes.
  // HTML pages still benefit from COOP/COEP; just not CORP on API responses.
  crossOriginResourcePolicy: false,
}));

// Re-apply cross-origin CORP for /v1 routes after helmet (helmet runs first, then this).
app.use('/v1', (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
});

// Prevent DB connection drops and other transient errors from crashing the process
process.on('unhandledRejection', (reason: any) => {
  const msg = reason?.message ?? String(reason);
  console.error('[PROCESS] Unhandled rejection (non-fatal):', msg);
});

process.on('uncaughtException', (error: Error) => {
  const msg = error?.message ?? String(error);
  const isDbDrop = (
    msg.includes('terminating connection') ||
    msg.includes('Connection terminated') ||
    msg.includes('ECONNRESET') ||
    msg.includes('connection timeout') ||
    msg.includes('WebSocket was closed')
  );
  if (isDbDrop) {
    console.error('[PROCESS] DB connection dropped — recovering:', msg);
    return; // keep running
  }
  // For genuinely unexpected errors still log but keep serving
  console.error('[PROCESS] Uncaught exception (non-fatal):', msg);
});

// Allow Capacitor Android/iOS WebView origins so the native app can call the API
const CAPACITOR_ORIGINS = [
  "capacitor://localhost",
  "http://localhost",
  "https://localhost",
  "ionic://localhost",
];

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && CAPACITOR_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Allow-Credentials", "true");
  }
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

// Stripe webhook must receive raw body for signature verification.
// Register this route BEFORE express.json() so the body is not parsed.
app.post('/api/webhooks/stripe-developer', express.raw({ type: 'application/json' }), async (req: Request, res: Response) => {
  // Forward to the registered handler — dynamically imported to avoid circular deps.
  const { handleStripeDeveloperWebhook } = await import('./routes');
  return handleStripeDeveloperWebhook(req, res);
});

app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        // Redact sensitive fields before logging
        let safeResponse = capturedJsonResponse;
        if (safeResponse && typeof safeResponse === 'object' && 'key' in safeResponse) {
          safeResponse = { ...safeResponse, key: '[REDACTED]' };
        }
        logLine += ` :: ${JSON.stringify(safeResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  // Schema migration: ensure odds_log table and predictions.odds_logged_at column exist
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS odds_log (
        id serial PRIMARY KEY,
        match_id varchar,
        league varchar(20) NOT NULL,
        home_team varchar(120) NOT NULL,
        away_team varchar(120) NOT NULL,
        home_moneyline integer,
        away_moneyline integer,
        draw_odds integer,
        home_implied_pct real,
        away_implied_pct real,
        bookmaker varchar(60),
        fetched_at timestamp DEFAULT now() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_odds_log_league_fetched ON odds_log (league, fetched_at);
      CREATE INDEX IF NOT EXISTS idx_odds_log_teams ON odds_log (home_team, away_team);
      ALTER TABLE predictions ADD COLUMN IF NOT EXISTS odds_logged_at timestamp;
      ALTER TABLE predictions ADD COLUMN IF NOT EXISTS feature_vector jsonb;
    `);
    console.log("[STARTUP] odds_log migration complete");
  } catch (error) {
    console.error("[STARTUP] odds_log migration error:", error);
  }

  // Schema migration: ensure backtest_runs table exists
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS backtest_runs (
        id serial PRIMARY KEY,
        run_at timestamp DEFAULT now() NOT NULL,
        model_version varchar(20) NOT NULL,
        league varchar(20) NOT NULL,
        total_matches integer NOT NULL,
        correct integer NOT NULL,
        accuracy_pct real NOT NULL,
        avg_brier_score real NOT NULL,
        notes text
      );
      CREATE INDEX IF NOT EXISTS idx_backtest_runs_league_run ON backtest_runs (league, run_at);
    `);
    console.log("[STARTUP] backtest_runs migration complete");
  } catch (error) {
    console.error("[STARTUP] backtest_runs migration error:", error);
  }

  // Schema migration: ensure league_stats table exists
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS league_stats (
        id serial PRIMARY KEY,
        league varchar(20) NOT NULL,
        date varchar(10) NOT NULL,
        total_predictions integer NOT NULL,
        total_correct integer NOT NULL,
        accuracy_pct real NOT NULL,
        avg_confidence real,
        avg_edge_pct real,
        brier_score real,
        sample_size_note varchar(120),
        last_updated timestamp DEFAULT now() NOT NULL,
        CONSTRAINT uniq_league_stats_date UNIQUE (league, date)
      );
      CREATE INDEX IF NOT EXISTS idx_league_stats_league_date ON league_stats (league, date);
    `);
    console.log("[STARTUP] league_stats migration complete");
  } catch (error) {
    console.error("[STARTUP] league_stats migration error:", error);
  }

  // Schema migration: per-league calibration columns
  try {
    await pool.query(`
      ALTER TABLE calibration_isotonic ADD COLUMN IF NOT EXISTS league varchar;
      ALTER TABLE predictions ADD COLUMN IF NOT EXISTS calibration_scope varchar;
    `);
    console.log("[STARTUP] per-league calibration migration complete");
  } catch (error) {
    console.error("[STARTUP] per-league calibration migration error:", error);
  }

  // Schema migration: prop_tips raw_confidence + calibration_scope (Task #180)
  try {
    await pool.query(`
      ALTER TABLE prop_tips ADD COLUMN IF NOT EXISTS raw_confidence integer;
      ALTER TABLE prop_tips ADD COLUMN IF NOT EXISTS calibration_scope varchar;
    `);
    console.log("[STARTUP] prop_tips calibration columns migration complete");
  } catch (error) {
    console.error("[STARTUP] prop_tips calibration columns migration error:", error);
  }

  // Schema migration: spread_predictions CLV columns
  try {
    await pool.query(`
      ALTER TABLE spread_predictions ADD COLUMN IF NOT EXISTS closing_market_spread real;
      ALTER TABLE spread_predictions ADD COLUMN IF NOT EXISTS clv_spread real;
      ALTER TABLE spread_predictions ADD COLUMN IF NOT EXISTS closing_captured_at timestamp;
    `);
    console.log("[STARTUP] spread_predictions CLV columns migration complete");
  } catch (error) {
    console.error("[STARTUP] spread_predictions CLV columns migration error:", error);
  }

  // Schema migration: player_prop_predictions + score_predictions tables
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS player_prop_predictions (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        player_id varchar,
        player_name varchar(120) NOT NULL,
        match_id varchar NOT NULL REFERENCES matches(id),
        league varchar(20) NOT NULL DEFAULT 'NBA',
        prop_type varchar(30) NOT NULL,
        context_tags jsonb,
        predicted_value real NOT NULL,
        confidence varchar(10) NOT NULL,
        sample_size_at_prediction integer NOT NULL DEFAULT 0,
        actual_value real,
        error_margin real,
        was_correct boolean,
        created_at timestamp DEFAULT now() NOT NULL,
        graded_at timestamp
      );
      CREATE INDEX IF NOT EXISTS idx_ppp_match ON player_prop_predictions (match_id);
      CREATE INDEX IF NOT EXISTS idx_ppp_player_prop ON player_prop_predictions (player_name, prop_type);
      CREATE INDEX IF NOT EXISTS idx_ppp_league_graded ON player_prop_predictions (league, graded_at);
      CREATE INDEX IF NOT EXISTS idx_ppp_created ON player_prop_predictions (created_at);

      CREATE TABLE IF NOT EXISTS score_predictions (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        match_id varchar NOT NULL REFERENCES matches(id),
        league varchar(20) NOT NULL DEFAULT 'NBA',
        home_team_id varchar,
        away_team_id varchar,
        predicted_home_score real NOT NULL,
        predicted_away_score real NOT NULL,
        predicted_total real NOT NULL,
        context_tags jsonb,
        actual_home_score integer,
        actual_away_score integer,
        actual_total integer,
        home_error real,
        away_error real,
        total_error real,
        created_at timestamp DEFAULT now() NOT NULL,
        graded_at timestamp,
        CONSTRAINT uniq_score_prediction_match UNIQUE (match_id)
      );
      CREATE INDEX IF NOT EXISTS idx_sp_match ON score_predictions (match_id);
      CREATE INDEX IF NOT EXISTS idx_sp_league_graded ON score_predictions (league, graded_at);
      CREATE INDEX IF NOT EXISTS idx_sp_created ON score_predictions (created_at);
    `);
    console.log("[STARTUP] player_prop_predictions + score_predictions migration complete");
  } catch (error) {
    console.error("[STARTUP] player_prop_predictions + score_predictions migration error:", error);
  }

  // Schema migration: align model_coeffs_history to task spec columns (Task #253)
  // Original implementation used: model_version, season, coef, snapshot_at
  // Spec requires:                league, trained_at, trained_on, coefficients
  // This migration is idempotent — safe to run on every startup.
  try {
    await pool.query(`
      DO $$
      BEGIN
        -- Create table if it doesn't exist (fresh environment guard)
        -- id is VARCHAR (UUID) to match shared/schema.ts modelCoeffsHistory definition
        CREATE TABLE IF NOT EXISTS model_coeffs_history (
          id           VARCHAR     PRIMARY KEY DEFAULT gen_random_uuid(),
          league       TEXT        NOT NULL,
          trained_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
          trained_on   INT         NOT NULL,
          coefficients JSONB       NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_coeffs_history_league
          ON model_coeffs_history (league, trained_at DESC);

        -- Rename coef → coefficients if old column still exists
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name='model_coeffs_history' AND column_name='coef'
        ) THEN
          ALTER TABLE model_coeffs_history RENAME COLUMN coef TO coefficients;
        END IF;

        -- Rename snapshot_at → trained_at if old column still exists
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name='model_coeffs_history' AND column_name='snapshot_at'
        ) THEN
          ALTER TABLE model_coeffs_history RENAME COLUMN snapshot_at TO trained_at;
          ALTER TABLE model_coeffs_history ALTER COLUMN trained_at SET NOT NULL;
          ALTER TABLE model_coeffs_history ALTER COLUMN trained_at SET DEFAULT now();
        END IF;

        -- Drop model_version if it exists (not in spec)
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name='model_coeffs_history' AND column_name='model_version'
        ) THEN
          ALTER TABLE model_coeffs_history DROP COLUMN model_version;
        END IF;

        -- Drop season if it exists (not in spec)
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name='model_coeffs_history' AND column_name='season'
        ) THEN
          ALTER TABLE model_coeffs_history DROP COLUMN season;
        END IF;

        -- Recreate the index with the new column name if needed
        DROP INDEX IF EXISTS idx_coeffs_history_league;
        CREATE INDEX IF NOT EXISTS idx_coeffs_history_league
          ON model_coeffs_history (league, trained_at DESC);
      END $$;
    `);
    console.log("[STARTUP] model_coeffs_history schema migration complete");
  } catch (error) {
    console.error("[STARTUP] model_coeffs_history schema migration error:", error);
  }

  // Auto-seed/update achievements
  try {
    await seedAchievements();
  } catch (error) {
    console.error("[STARTUP] Error seeding achievements:", error);
  }


  // Award early adopter achievements retroactively
  try {
    await awardEarlyAdopterAchievements();
  } catch (error) {
    console.error("[STARTUP] Error awarding early adopter achievements:", error);
  }

  // One-time migration: promote existing admins to super admin if none exist yet
  try {
    const [existingSuperAdmin] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.isSuperAdmin, true))
      .limit(1);

    if (!existingSuperAdmin) {
      // Promote all current admins to super admin (runs exactly once)
      const result = await db
        .update(users)
        .set({ isSuperAdmin: true })
        .where(eq(users.isAdmin, true))
        .returning({ id: users.id });

      // Also promote by env var if set
      const superAdminId = process.env.SUPER_ADMIN_USER_ID;
      if (superAdminId) {
        await db
          .update(users)
          .set({ isAdmin: true, isSuperAdmin: true })
          .where(eq(users.id, superAdminId));
      }

      if (result.length > 0) {
        console.log(`[STARTUP] One-time migration: promoted ${result.length} admin(s) to super admin`);
      }
    }
  } catch (error) {
    console.error("[STARTUP] Error during super admin migration:", error);
  }

  // Clean up mock data in production
  if (process.env.NODE_ENV === "production") {
    try {
      const result = await storage.deleteMockPredictionsAndMatches();
      if (result.predictionsDeleted > 0 || result.matchesDeleted > 0) {
        console.log(`[CLEANUP] Removed ${result.predictionsDeleted} mock predictions and ${result.matchesDeleted} mock matches from production`);
      }
    } catch (error) {
      console.error("[CLEANUP] Error removing mock data:", error);
    }
  }

  // Force-resolve stale LIVE/SCHEDULED matches on every startup.
  // Any match that started more than 4 hours ago can't still be live — mark it FINAL.
  // This fixes matches that got stuck as LIVE when the ESPN sync missed them.
  try {
    const cutoff = new Date(Date.now() - 4 * 60 * 60 * 1000);
    const allMatches = await storage.getMatches();
    const stale = allMatches.filter(m =>
      (m.status === 'LIVE' || m.status === 'SCHEDULED') &&
      new Date(m.startTime) < cutoff
    );
    if (stale.length > 0) {
      const { autoGradeMatch } = await import('./sports-api');
      let graded = 0;
      for (const match of stale) {
        await storage.updateMatch(match.id, { status: 'FINAL' });
        try {
          const prediction = await storage.getPredictionByMatchId(match.id);
          const existingGrading = await storage.getGradingByMatchId(match.id);
          if (prediction && !existingGrading) {
            await autoGradeMatch(match.id);
            graded++;
          }
        } catch (_) { /* grading failures are non-fatal */ }
      }
      console.log(`[STARTUP] Force-resolved ${stale.length} stale match(es) → FINAL${graded > 0 ? `, graded ${graded}` : ''}`);
    }
  } catch (error) {
    console.error("[STARTUP] Error resolving stale matches:", error);
  }

  const server = await registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";
    console.error(`[EXPRESS] Error ${status}:`, err.message ?? err);
    res.status(status).json({ message });
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true,
  }, () => {
    log(`serving on port ${port}`);
  });

  // CLV capture: every 5 min, snapshot SBR closing line for matches starting in next ~15 min
  setInterval(async () => {
    try {
      const { captureClosingLines } = await import("./services/clv-tracker");
      const result = await captureClosingLines();
      if (result.captured > 0) {
        console.log(`[CLV] cycle complete: ${result.captured}/${result.checked} closing lines captured`);
      }
    } catch (err) {
      console.error("[CLV] cycle failed:", err instanceof Error ? err.message : err);
    }
  }, 5 * 60 * 1000);

  // Populate missing espnTeamId values using static mappings, then run player stats backfill
  setTimeout(async () => {
    try {
      // Step 1: Populate missing ESPN team IDs from static mappings
      const { NBA_TEAM_ESPN_ID_MAPPING } = await import('./services/espn-nba');
      const { NFL_TEAM_ESPN_ID_MAPPING } = await import('./services/espn-nfl');
      const { EPL_TEAM_ESPN_ID_MAPPING } = await import('./services/espn-epl');

      const allMappings: Record<string, string> = {
        ...NBA_TEAM_ESPN_ID_MAPPING,
        ...NFL_TEAM_ESPN_ID_MAPPING,
        ...EPL_TEAM_ESPN_ID_MAPPING,
      };

      const allTeams = await storage.getAllTeams();
      let espnIdUpdates = 0;
      for (const team of allTeams) {
        if (!team.espnTeamId) {
          const espnId = allMappings[team.name];
          if (espnId) {
            await storage.updateTeamEspnId(team.id, espnId);
            espnIdUpdates++;
          }
        }
      }
      if (espnIdUpdates > 0) {
        log(`[STARTUP] Populated ${espnIdUpdates} missing ESPN team IDs from static mappings`);
      }

      // Step 2: Auto-run NBA player stats backfill if coverage is low
      const { getBackfillProgress, backfillPlayerStats, backfillNRLPlayerStats } = await import('./services/player-stats-backfill');
      const progress = await getBackfillProgress();
      log(`[BACKFILL] Player stats coverage: ${progress.withPlayerStats}/${progress.totalCompleted} (${progress.coverage.toFixed(1)}%)`);
      if (progress.coverage < 99) {
        // Process enough matches to cover all completed NBA games in one pass.
        // We use 2000 as an upper bound (well above any realistic season game count of ~1230).
        const BACKFILL_LIMIT = 2000;
        log(`[BACKFILL] Coverage below 99% — starting background backfill (up to ${BACKFILL_LIMIT} matches)`);
        backfillPlayerStats(BACKFILL_LIMIT, false).then(result => {
          log(`[BACKFILL] Auto-backfill complete: ${result.successful} added, ${result.skipped} skipped, ${result.failed} failed`);
        }).catch(err => {
          const message = err instanceof Error ? err.message : String(err);
          log(`[BACKFILL] Auto-backfill error: ${message}`);
        });
      }

      // Step 3: Auto-run NRL player stats backfill on every startup.
      // Skips matches already covered, so it's safe to run unconditionally.
      // Limit 200 covers a full NRL regular season in one pass.
      log(`[NRL BACKFILL] Starting automatic NRL player stats backfill on deployment...`);
      backfillNRLPlayerStats(200, false).then(result => {
        log(`[NRL BACKFILL] Auto-backfill complete: ${result.successful} added, ${result.skipped} skipped, ${result.failed} failed`);
      }).catch(err => {
        const message = err instanceof Error ? err.message : String(err);
        log(`[NRL BACKFILL] Auto-backfill error: ${message}`);
      });

      // Step 4: Auto-run NHL + MLB player stats backfill on every startup.
      // Same idempotent pattern as NRL — skips matches already covered.
      // The verifiedPlayerPool for NHL/MLB depends on these rows, so missing
      // backfills here are the root cause of "wrong-team player" hallucinations
      // in NHL prompts. 200 covers a full NHL/MLB regular season in one pass.
      const { backfillNHLPlayerStats, backfillMLBPlayerStats } = await import('./services/player-stats-backfill');
      const { recordIngestionRun } = await import('./utils/serviceWrapper');
      log(`[NHL BACKFILL] Starting automatic NHL player stats backfill on deployment...`);
      const nhlStart = Date.now();
      backfillNHLPlayerStats(200, false).then(result => {
        log(`[NHL BACKFILL] Auto-backfill complete: ${result.successful} added, ${result.skipped} skipped, ${result.failed} failed`);
        return recordIngestionRun({
          source: "startup-backfill:NHL",
          league: "NHL",
          status: "success",
          rowsOut: result.successful,
          durationMs: Date.now() - nhlStart,
        });
      }).catch(err => {
        const message = err instanceof Error ? err.message : String(err);
        log(`[NHL BACKFILL] Auto-backfill error: ${message}`);
        return recordIngestionRun({
          source: "startup-backfill:NHL",
          league: "NHL",
          status: "failure",
          error: err,
          durationMs: Date.now() - nhlStart,
        });
      });
      log(`[MLB BACKFILL] Starting automatic MLB player stats backfill on deployment...`);
      const mlbStart = Date.now();
      backfillMLBPlayerStats(200, false).then(result => {
        log(`[MLB BACKFILL] Auto-backfill complete: ${result.successful} added, ${result.skipped} skipped, ${result.failed} failed`);
        return recordIngestionRun({
          source: "startup-backfill:MLB",
          league: "MLB",
          status: "success",
          rowsOut: result.successful,
          durationMs: Date.now() - mlbStart,
        });
      }).catch(err => {
        const message = err instanceof Error ? err.message : String(err);
        log(`[MLB BACKFILL] Auto-backfill error: ${message}`);
        return recordIngestionRun({
          source: "startup-backfill:MLB",
          league: "MLB",
          status: "failure",
          error: err,
          durationMs: Date.now() - mlbStart,
        });
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log(`[BACKFILL] Startup check failed: ${message}`);
    }
  }, 5000); // 5s delay so server is fully ready first
})();
