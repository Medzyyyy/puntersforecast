import type { Express, Request } from "express";
import { createServer, type Server } from "http";
import Stripe from "stripe";
import v1Router from './v1/index';
import path from "path";
import fs from "fs";
import { createHash, randomBytes } from "crypto";
import { WebSocketServer, WebSocket } from "ws";
import rateLimit from "express-rate-limit";
import session from "express-session";
import connectPg from "connect-pg-simple";
import { parse as parseCookies } from "cookie";
import { unsign as unsignCookie } from "cookie-signature";
import { storage, dedupeFixtures, type SportChampionRow } from "./storage";
import { db } from "./db";
import { pool } from "./db";
import customAuthRouter, { isAuthenticated, requireEmailVerified } from "./custom-auth";
import { updateUserStars, checkAllAchievements } from "./rank-system";
import { calculateRank } from "@shared/ranks";
import { seedDatabase } from "./seed-data";
import { initializeCronJobs, getETDateKey, dailyGoldSelection } from "./cron-jobs";
import { registerPlayerImpactRoutes } from "./player-impact-routes";
import { notifyFollowerActivity, notifyMatchStart, notifyMatchEnded } from "./notifications";
import { generatePrediction } from "./prediction-engine";
import { sendPasswordChangedEmail } from "./email-service";
import { applyCalibratedProb } from "./services/ml/calibration";
import { computeSeason } from "./services/ml/metrics";
import { insertPickSchema, insertMessageSchema, predictions, users, picks, matches, grading, teamPerformanceMemory, modelMetricsDaily, calibrationIsotonic, modelCoeffs, teamEloDaily, teams, pointsLedger, socialPosts, insertModeratorTipSchema, playerImpact, spreadPredictions, valueBets, playerGameStats, modelPredictionsRaw, systemSettings, siteVisits, teamBettingPatterns, playerPropPredictions, scorePredictions } from "@shared/schema";
import { eq, sql, desc, asc, and, or, inArray, lte, gte, gt, isNull } from "drizzle-orm";
import { isProfaneUsername } from "./profanity-filter";
import { canAccessPremiumLeagues, isPremiumLeague, userHasPaidApiKey } from "./utils/premium";
import { PREMIUM_LEAGUES } from "./config/premium-leagues";
import emojiRegexLib from "emoji-regex";
import { registerAdminRoutes, logAdminAction } from "./admin-routes";
import { loadKeysFromDatabase, API_KEY_STORE, createApiKey as createApiKeyInStore, updateApiKeyTier as updateApiKeyTierInStore, updateApiKeyAllowedSports as updateApiKeyAllowedSportsInStore } from "./v1/middleware/apiKey";
import { getTradingSignals } from './v1/services/sportsApiService';
import { getSportById } from './v1/config/sports';

import { sanitizeUser } from "./utils/sanitize";
import { z } from "zod";
import { calculateTeamBPM, enrichInjuriesWithTiers } from "./services/spread-prediction-service";
import { getESPNInjuries } from "./services/espn-injuries";
import { getEPLInjuries } from "./services/espn-epl";
import { getNFLInjuries } from "./services/espn-nfl";
import { getMLBInjuries } from "./services/espn-mlb";
import { getActiveWeights, getSeasonFromDate } from "./services/ml/weight-manager";
import { getTeamBettingPatternsByName, computeTeamPatterns } from "./services/team-pattern-calculator";
// Premium system removed - focusing on community building instead of monetization

const ALLOWED_LEAGUES = new Set(['NBA', 'EPL', 'NFL', 'MLB', 'AFL', 'NHL', 'NRL']);

// Helper to compute live factor weights for a match
// Uses learned weights from ML training pipeline when available
async function getFactorWeightsForMatch(matchDate: Date, league = 'NBA'): Promise<{
  elo: number;
  teamStats: number;
  injuries: number;
  h2hRestHome: number;
  isLive: boolean; // Indicates if weights are from ML training vs defaults
}> {
  try {
    const season = getSeasonFromDate(matchDate);
    const weights = await getActiveWeights(season, league);
    
    // Check if we have trained weights (non-default values indicate training)
    const hasTrainedWeights = weights.elo !== 0.40 || weights.teamStats !== 0.25 || weights.injuries !== 0.20;
    
    // Compute percentages from learned weights
    const eloWeight = Math.round((weights.elo || 0.40) * 100);
    const teamStatsWeight = Math.round((weights.teamStats || 0.25) * 100);
    const injuriesWeight = Math.round((weights.injuries || 0.20) * 100);
    const h2hRestHomeWeight = Math.max(0, 100 - eloWeight - teamStatsWeight - injuriesWeight);
    
    return {
      elo: eloWeight,
      teamStats: teamStatsWeight,
      injuries: injuriesWeight,
      h2hRestHome: h2hRestHomeWeight,
      isLive: hasTrainedWeights,
    };
  } catch (error) {
    // Return base weights on error
    return { elo: 40, teamStats: 25, injuries: 20, h2hRestHome: 15, isLive: false };
  }
}

let wss: WebSocketServer;
let sessionMiddleware: ReturnType<typeof session>;
let sessionStore: InstanceType<ReturnType<typeof connectPg>>;

// Export live online count for admin endpoints
export function getOnlineCount(): number {
  if (!wss) return 0;
  let count = 0;
  wss.clients.forEach((c) => { if (c.readyState === WebSocket.OPEN) count++; });
  return count;
}

// Broadcast current online count to all open clients
function broadcastOnlineCount() {
  if (!wss) return;
  const count = getOnlineCount();
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ type: "online_count", data: { count } }));
    }
  });
}

// Track which clients are in which match chat rooms
// Map<matchId, Set<WebSocket>>
const chatRooms = new Map<string, Set<WebSocket>>();

type ArcadeWebSocket = WebSocket & { userId?: string; currentMatchId?: string; arcadeRoomCode?: string };
// Map<userId, WebSocket> — for targeted arcade invites (userId bound from server-side session on connect)
const userSockets = new Map<string, ArcadeWebSocket>();

// Helper to get user count for a match chat
function getChatUserCount(matchId: string): number {
  return chatRooms.get(matchId)?.size || 0;
}

// Helper to broadcast user count to all clients in a room
function broadcastUserCount(matchId: string) {
  const count = getChatUserCount(matchId);
  const room = chatRooms.get(matchId);
  
  if (room) {
    room.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({
          type: "user_count",
          data: { matchId, count },
        }));
      }
    });
  }
}

// Helper to check if text contains emojis
function containsEmoji(text: string): boolean {
  const emojiRegex = emojiRegexLib();
  return emojiRegex.test(text);
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Serve the OG image via an API route so it always bypasses the SPA fallback
  app.get('/api/og-image.png', (_req, res) => {
    const candidates = [
      path.resolve(process.cwd(), 'dist/public', 'og-image.png'),
      path.resolve(process.cwd(), 'client/public', 'og-image.png'),
    ];
    const found = candidates.find(p => fs.existsSync(p));
    if (found) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(found);
    } else {
      res.status(404).end();
    }
  });

  // ── Visitor cookie helper ──────────────────────────────────────────────────
  // Parse a single named cookie from the raw Cookie header without cookie-parser
  function getVisitorCookie(req: any): string | undefined {
    const raw = req.headers.cookie as string | undefined;
    if (!raw) return undefined;
    const match = raw.split(';').map((c: string) => c.trim()).find((c: string) => c.startsWith('_vid='));
    return match ? match.slice(5) : undefined;
  }

  // Mount v1 API router — must be before the general /api rate limiter
  app.use('/v1', v1Router);

  // ── Rate limiting ──────────────────────────────────────────────────────────
  // Strict limit for auth endpoints (brute-force protection)
  const authRateLimit = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many requests, please try again later" },
    skip: (req) => req.method === "OPTIONS",
  });

  // General limit for all API routes (scraping protection)
  const generalRateLimit = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many requests, please try again later" },
    skip: (req) => req.method === "OPTIONS",
  });

  // Apply general rate limit to all API routes
  app.use("/api", generalRateLimit);

  // Auth endpoints additionally receive a stricter per-IP limit (both limiters apply;
  // the auth limiter enforces 10/15min independently of the general 120/min cap)
  app.use("/api/auth/login", authRateLimit);
  app.use("/api/auth/signup", authRateLimit);
  app.use("/api/auth/forgot-password", authRateLimit);
  app.use("/api/auth/reset-password", authRateLimit);

  // Set up session middleware for custom auth
  const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 7 days
  const pgStore = connectPg(session);
  sessionStore = new pgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: false,
    ttl: sessionTtl,
    tableName: "sessions",
  });
  
  const isProduction = process.env.NODE_ENV === "production";
  
  app.set("trust proxy", 1);
  sessionMiddleware = session({
    secret: process.env.SESSION_SECRET!,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      maxAge: sessionTtl,
    },
  });
  app.use(sessionMiddleware);

  // ── Visitor tracking middleware ────────────────────────────────────────────
  // Runs AFTER session middleware so req.session.userId is available.
  // Admins, moderators, and super-admins are excluded so staff browsing
  // doesn't inflate the visitor counts.
  const _privilegedCache = new Map<string, { v: boolean; t: number }>();
  const _PRIV_TTL = 10 * 60 * 1000; // 10 min
  app.use(async (req: any, res, next) => {
    if (req.method !== 'GET') return next();
    const skip = req.path.startsWith('/api/') || req.path.startsWith('/assets/') || req.path.match(/\.(js|css|png|svg|ico|woff|mp3|json|txt|map)$/);
    if (skip) return next();
    try {
      // Skip private / internal IPs (health checks, Replit dev proxy, etc.)
      const rawIp = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim()
        || (req.headers['x-real-ip'] as string | undefined)
        || req.socket?.remoteAddress
        || req.ip
        || '';
      const isPrivate = !rawIp || rawIp === '127.0.0.1' || rawIp === '::1'
        || rawIp.startsWith('10.') || rawIp.startsWith('172.') || rawIp.startsWith('192.168.');
      if (isPrivate) return next();

      // Skip admin / moderator / super-admin visits — they inflate the counts.
      // The DB lookup only happens on first visit per userId (then cached for 10 min).
      const sessionUserId: string | undefined = req.session?.userId;
      if (sessionUserId) {
        const now = Date.now();
        const cached = _privilegedCache.get(sessionUserId);
        let isPrivileged: boolean;
        if (cached && now - cached.t < _PRIV_TTL) {
          isPrivileged = cached.v;
        } else {
          const [u] = await db
            .select({ isAdmin: users.isAdmin, isModerator: users.isModerator, isSuperAdmin: users.isSuperAdmin })
            .from(users)
            .where(eq(users.id, sessionUserId))
            .limit(1);
          isPrivileged = !!(u?.isAdmin || u?.isModerator || u?.isSuperAdmin);
          _privilegedCache.set(sessionUserId, { v: isPrivileged, t: now });
        }
        if (isPrivileged) return next();
      }

      const today = new Date().toISOString().slice(0, 10);
      const isSecure = process.env.NODE_ENV === 'production';
      const domain = isSecure ? '; Domain=.puntersforecast.com' : '';

      // Determine stable visitor token:
      // - Authenticated non-privileged users: use userId so returning visits are always
      //   identified correctly even if the browser clears cookies (incognito, clear history,
      //   new device). This is the most reliable identifier for the ~50 registered members.
      // - Anonymous guests: fall back to _vid cookie (generate one if absent).
      let vid: string;
      if (sessionUserId) {
        // Stable per-user token — survives cookie loss
        vid = `auth:${sessionUserId}`;
        // Still plant a _vid cookie for unauthenticated sessions on the same browser
        if (!getVisitorCookie(req)) {
          const anonVid = randomBytes(16).toString('hex');
          const expires = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toUTCString();
          const existing = res.getHeader('Set-Cookie');
          const guestCookie = `_vid=${anonVid}; Path=/; Expires=${expires}; SameSite=Lax; HttpOnly${domain}${isSecure ? '; Secure' : ''}`;
          res.setHeader('Set-Cookie', existing
            ? (Array.isArray(existing) ? [...existing, guestCookie] : [existing as string, guestCookie])
            : guestCookie);
        }
      } else {
        // Anonymous guest — use _vid cookie; plant one if absent
        const existingVid = getVisitorCookie(req);
        if (existingVid) {
          vid = existingVid;
        } else {
          vid = randomBytes(16).toString('hex');
          // SameSite=Lax so the cookie IS sent on top-level navigations from external links
          // Domain=.puntersforecast.com ensures the cookie is shared across www and non-www
          const expires = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toUTCString();
          const existing = res.getHeader('Set-Cookie');
          const newCookie = `_vid=${vid}; Path=/; Expires=${expires}; SameSite=Lax; HttpOnly${domain}${isSecure ? '; Secure' : ''}`;
          res.setHeader('Set-Cookie', existing
            ? (Array.isArray(existing) ? [...existing, newCookie] : [existing as string, newCookie])
            : newCookie);
          res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
          res.setHeader('Pragma', 'no-cache');
        }
      }

      // Hash the stable token so country backfill always matches
      const hash = createHash('sha256').update(vid).digest('hex');

      // Device detection from User-Agent
      const ua = (req.headers['user-agent'] || '').toLowerCase();
      const device: string = /tablet|ipad/.test(ua) ? 'tablet' : /mobile|android|iphone|ipod|blackberry|windows phone/.test(ua) ? 'mobile' : 'desktop';

      // Referrer classification
      const ref = (req.headers['referer'] || req.headers['referrer'] || '') as string;
      let referrer: string = 'direct';
      if (ref) {
        if (/google\.|bing\.|yahoo\.|duckduck/i.test(ref)) referrer = 'google';
        else if (/twitter\.com|x\.com|facebook\.com|instagram\.com|tiktok\.com|reddit\.com|t\.co/i.test(ref)) referrer = 'social';
        else referrer = 'other';
      }

      // Top-level path (first segment, max 100 chars)
      const pathSegment = ('/' + (req.path.split('/')[1] || '')).slice(0, 100);

      // Country: Cloudflare header first, then async server-side geo lookup
      const cfCountry = req.headers['cf-ipcountry'] as string | undefined;
      const country: string | null = (cfCountry && cfCountry !== 'XX' && /^[A-Z]{2}$/.test(cfCountry)) ? cfCountry : null;
      const clientIp = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim()
        || (req.headers['x-real-ip'] as string | undefined)
        || req.socket?.remoteAddress
        || req.ip
        || '';
      if (process.env.NODE_ENV === 'production') {
        const xff = req.headers['x-forwarded-for'] ?? 'none';
        const xri = req.headers['x-real-ip'] ?? 'none';
        const xci = req.headers['x-client-ip'] ?? 'none';
        const xrci = req.headers['x-replit-client-ip'] ?? 'none';
        console.log(`[VISIT] vid=${vid.slice(0, 8)} cf-ipcountry=${cfCountry ?? 'none'} country=${country ?? 'null'} ip=${clientIp.slice(0, 20)} xff=${String(xff).slice(0,30)} xri=${xri} xci=${xci} xrci=${xrci} device=${device} path=${pathSegment}`);
      }

      // Upsert: one row per visitor per day; backfill any NULL columns on revisit
      db.insert(siteVisits)
        .values({ date: today, visitorHash: hash, country, device, referrer, path: pathSegment })
        .onConflictDoUpdate({
          target: [siteVisits.date, siteVisits.visitorHash],
          set: {
            device: sql`COALESCE(site_visits.device, EXCLUDED.device)`,
            referrer: sql`COALESCE(site_visits.referrer, EXCLUDED.referrer)`,
            path: sql`COALESCE(site_visits.path, EXCLUDED.path)`,
            country: sql`COALESCE(site_visits.country, EXCLUDED.country)`,
          },
        })
        .catch(() => {});

      // If Cloudflare header was missing, do a server-side geo lookup (non-blocking)
      if (!country) {
        const isPrivateIp = !clientIp || clientIp === '127.0.0.1' || clientIp === '::1' || clientIp.startsWith('10.') || clientIp.startsWith('172.') || clientIp.startsWith('192.168.');
        if (!isPrivateIp) {
          fetch(`http://ip-api.com/json/${clientIp}?fields=countryCode,status`, { signal: AbortSignal.timeout(6000) })
            .then(r => r.json())
            .then((geo: any) => {
              const code: string | undefined = geo?.countryCode;
              if (process.env.NODE_ENV === 'production') {
                console.log(`[GEO] vid=${vid!.slice(0, 8)} ip=${clientIp.slice(0, 15)} code=${code ?? 'none'} status=${geo?.status}`);
              }
              if (code && /^[A-Z]{2}$/.test(code)) {
                db.update(siteVisits)
                  .set({ country: code })
                  .where(sql`date = ${today} AND visitor_hash = ${hash} AND (country IS NULL OR country = '')`)
                  .catch(() => {});
              }
            })
            .catch((err: any) => {
              if (process.env.NODE_ENV === 'production') {
                console.log(`[GEO] vid=${vid!.slice(0, 8)} lookup failed: ${err?.message ?? 'unknown'}`);
              }
            });
        } else if (process.env.NODE_ENV === 'production') {
          console.log(`[GEO] vid=${vid.slice(0, 8)} skipped - private/missing ip: "${clientIp}"`);
        }
      }
    } catch (_) {}
    next();
  });

  // ── Visitor country reporting (client-side geo → server update) ────────────
  app.post('/api/visitor/country', async (req: any, res) => {
    try {
      const { country } = req.body;
      if (!country || typeof country !== 'string' || !/^[A-Z]{2}$/.test(country)) {
        return res.status(400).json({ error: 'Invalid country code' });
      }
      const today = new Date().toISOString().slice(0, 10);

      // Compute the same hash used by the tracking middleware:
      // authenticated users use their userId, guests use their _vid cookie.
      const sessionUserId: string | undefined = req.session?.userId;
      let vid: string;
      if (sessionUserId) {
        vid = `auth:${sessionUserId}`;
      } else {
        const cookieVid = getVisitorCookie(req);
        const rawIp = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() || req.ip || 'unknown';
        vid = cookieVid ?? rawIp;
      }
      const hash = createHash('sha256').update(vid).digest('hex');

      await db.update(siteVisits).set({ country }).where(
        sql`date = ${today} AND visitor_hash = ${hash} AND (country IS NULL OR country = '')`
      );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed' });
    }
  });

  // Mount custom auth routes
  app.use('/api/auth', customAuthRouter);
  
  // Mount admin routes
  registerAdminRoutes(app);

  // Mount player impact workflow routes
  registerPlayerImpactRoutes(app);

  // ===== POWER-UPS API ENDPOINTS =====

  /**
   * Helper function to get current week start date (Monday at midnight ET)
   */
  function getCurrentWeekStart(): Date {
    const now = new Date();
    
    // Get current date in ET timezone
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short'
    });
    
    const parts = formatter.formatToParts(now);
    const year = parseInt(parts.find(p => p.type === 'year')!.value);
    const month = parseInt(parts.find(p => p.type === 'month')!.value) - 1;
    const day = parseInt(parts.find(p => p.type === 'day')!.value);
    const weekday = parts.find(p => p.type === 'weekday')!.value;
    
    // Map weekday to Monday = 0 (ISO week starts on Monday)
    const weekdayMap: { [key: string]: number } = {
      'Mon': 0, 'Tue': 1, 'Wed': 2, 'Thu': 3, 'Fri': 4, 'Sat': 5, 'Sun': 6
    };
    const daysSinceMonday = weekdayMap[weekday];
    
    // Create date for this Monday at midnight ET
    const weekStart = new Date(Date.UTC(year, month, day - daysSinceMonday, 0, 0, 0, 0));
    return weekStart;
  }


  // Database initialization endpoint - visit this once after deployment to set up production database
  app.get('/api/admin/init-database', async (req, res) => {
    try {
      // Check if already initialized by checking if users table exists
      const result = await pool.query(`
        SELECT EXISTS (
          SELECT FROM information_schema.tables 
          WHERE table_schema = 'public' 
          AND table_name = 'users'
        );
      `);
      
      const tablesExist = result.rows[0].exists;
      
      if (tablesExist) {
        return res.json({ 
          message: 'Database already initialized',
          status: 'already_setup'
        });
      }

      // Run seed-data to initialize all tables and seed data
      await seedDatabase();
      
      // Initialize daily gold lottery
      await dailyGoldSelection();

      res.json({ 
        message: 'Production database initialized successfully! All tables created and seeded.',
        status: 'initialized'
      });
    } catch (error: any) {
      console.error('[DB-INIT] Error initializing database:', error);
      res.status(500).json({ 
        message: 'Failed to initialize database',
      });
    }
  });

  // Helper function to get community stats.
  // Returns stats for everyone (pre-pick and post-pick) once at least 10 picks
  // exist, so the crowd split is visible before AND after making a pick.
  async function getCommunityStatsWithAuth(matchId: string) {
    const counter = await storage.getCommunityCounter(matchId);
    if (!counter) {
      return null;
    }

    const totalCount = counter.agreeCount + counter.disagreeCount;

    // Surface stats as long as at least one vote exists — the bar is post-pick only
    // so there is no risk of anchoring users before they decide
    if (totalCount < 1) {
      return null;
    }

    const agreePercent = Math.round((counter.agreeCount / totalCount) * 100);
    const disagreePercent = Math.round((counter.disagreeCount / totalCount) * 100);

    return {
      agreeCount: counter.agreeCount,
      disagreeCount: counter.disagreeCount,
      totalCount,
      agreePercent,
      disagreePercent,
    };
  }

  // Fetch prediction for a specific match (used by "MAKE YOUR PICK" deep link from MatchDetail)
  app.get('/api/predictions/by-match/:matchId', async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    try {
      const matchId = req.params.matchId;
      if (!matchId) {
        return res.status(400).json({ message: "Invalid match ID" });
      }

      const userId = req.session?.userId;
      const todayUTC = getETDateKey();

      const match = await storage.getMatch(matchId);

      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      if (match.status !== 'SCHEDULED') {
        return res.json({ endOfDay: true, message: "This match is no longer accepting picks." });
      }

      // Gate premium leagues for non-privileged users
      if (isPremiumLeague(match.league)) {
        const byMatchUser = userId ? await storage.getUser(userId) : null;
        if (!canAccessPremiumLeagues(byMatchUser)) {
          return res.status(403).json({ message: 'Premium subscription required to view this prediction.' });
        }
      }

      // Parallelise all independent DB calls after we have the match
      const [prediction, homeTeam, awayTeam, userPick, dailyGold, user, factorWeights, confSettingRows, communityStats] = await Promise.all([
        storage.getPredictionByMatchId(match.id),
        storage.getTeam(match.homeTeamId),
        storage.getTeam(match.awayTeamId),
        userId ? storage.getUserPickForMatch(userId, match.id) : Promise.resolve(null),
        userId ? storage.getDailyGold(todayUTC) : Promise.resolve(null),
        userId ? storage.getUser(userId) : Promise.resolve(null),
        getFactorWeightsForMatch(match.startTime, match.league),
        db.select().from(systemSettings).where(eq(systemSettings.key, 'confidence_public')).limit(1),
        getCommunityStatsWithAuth(match.id),
      ]);

      if (!prediction) {
        return res.status(404).json({ message: "No prediction available for this match" });
      }

      let isGold = false;
      if (userId && dailyGold && dailyGold.winnerId === userId && dailyGold.claimedMatchId === match.id) {
        isGold = true;
      }

      const confidencePublicSetting = confSettingRows.length > 0 ? (confSettingRows[0].value as boolean) : false;
      const showConfidenceData = !!(user?.isSuperAdmin) || confidencePublicSetting;

      let confidenceV3Pct: number | null = null;
      if (showConfidenceData && prediction.analyticsWinProb != null) {
        const season = computeSeason(new Date(match.startTime));
        const calibResult = await applyCalibratedProb('v3.0-analytics', season, prediction.analyticsWinProb);
        confidenceV3Pct = Math.round(calibResult.prob * 100);
      }

      res.json({
        match: {
          id: match.id,
          sport: match.sport,
          league: match.league,
          homeTeam: homeTeam?.name || "",
          awayTeam: awayTeam?.name || "",
          startTime: match.startTime,
          status: match.status,
        },
        prediction: {
          machinePick: prediction.machinePick,
          confidencePct: prediction.confidencePct,
          rawConfidencePct: prediction.rawConfidencePct,
          ...(showConfidenceData ? {
            analyticsWinProb: prediction.analyticsWinProb ?? null,
            confidenceV3Pct,
          } : {}),
          rationaleBullets: prediction.rationaleBullets as string[],
          fullAnalysis: prediction.fullAnalysis,
          factorWeights,
          oddsLoggedAt: prediction.oddsLoggedAt ?? prediction.analysisAt ?? null,
        },
        isGold,
        userPick: userPick ? {
          choice: userPick.choice,
          usedSecondChance: userPick.usedSecondChance || false,
        } : undefined,
        communityStats,
      });
    } catch (error) {
      console.error("Error fetching prediction by match:", error);
      res.status(500).json({ message: "Failed to fetch prediction" });
    }
  });

  // Returns all of today's predictions for which the authenticated user has made a pick
  // Used by the post-pick review screen on the home page
  app.get('/api/predictions/today-picks', async (req: any, res) => {
    const userId = req.session?.userId;
    if (!userId) {
      return res.status(401).json({ message: "Authentication required" });
    }
    try {
      const now = new Date();
      // Reuse the same active-match window used by the random prediction endpoint
      const rawMatchesWithPredictions = await storage.getActiveMatchesForHero(now);

      // Gate premium leagues
      const todayPicksUser = await storage.getUser(userId);
      const todayPicksCanPremium = canAccessPremiumLeagues(todayPicksUser);
      const matchesWithPredictions = todayPicksCanPremium
        ? rawMatchesWithPredictions
        : rawMatchesWithPredictions.filter(m => !isPremiumLeague(m.league));

      if (matchesWithPredictions.length === 0) {
        return res.json({ picks: [] });
      }

      const matchIds = matchesWithPredictions.map(m => m.id);
      const userPicksMap = await storage.getUserPicksForMatches(userId, matchIds);
      const pickedMatches = matchesWithPredictions.filter(m => userPicksMap.has(m.id));

      if (pickedMatches.length === 0) {
        return res.json({ picks: [] });
      }

      // Batch-fetch all unique teams needed
      const teamIdSet = new Set<string>();
      pickedMatches.forEach(m => { teamIdSet.add(m.homeTeamId); teamIdSet.add(m.awayTeamId); });
      const teamsById = new Map<string, { name: string }>();
      await Promise.all([...teamIdSet].map(async (teamId) => {
        const team = await storage.getTeam(teamId);
        if (team) teamsById.set(teamId, { name: team.name });
      }));

      // Build each pick row in parallel
      const pickRows = await Promise.all(pickedMatches.map(async (match) => {
        const [prediction, communityStats] = await Promise.all([
          storage.getPredictionByMatchId(match.id),
          getCommunityStatsWithAuth(match.id),
        ]);
        const userPick = userPicksMap.get(match.id);
        return {
          match: {
            id: match.id,
            league: match.league,
            sport: match.sport,
            homeTeam: teamsById.get(match.homeTeamId)?.name || '',
            awayTeam: teamsById.get(match.awayTeamId)?.name || '',
            startTime: match.startTime,
          },
          machinePick: prediction?.machinePick ?? null,
          userPickChoice: userPick?.choice ?? null,
          communityStats,
        };
      }));

      // Sort by start time ascending
      pickRows.sort((a, b) => new Date(a.match.startTime).getTime() - new Date(b.match.startTime).getTime());

      res.json({ picks: pickRows });
    } catch (error) {
      console.error("Error fetching today picks:", error);
      res.status(500).json({ message: "Failed to fetch today's picks" });
    }
  });

  // Returns leagues that currently have upcoming predictions visible to this user
  app.get('/api/predictions/active-leagues', async (req: any, res) => {
    try {
      const activeLeaguesUserId = req.session?.userId;
      const activeLeaguesUser = activeLeaguesUserId ? await storage.getUser(activeLeaguesUserId) : null;
      const activeLeaguesCanPremium = canAccessPremiumLeagues(activeLeaguesUser);

      // Per-sport display windows — must match getActiveMatchesForHero exactly
      // so badge counts only reflect matches that will actually appear as cards
      const AL_DISPLAY_HOURS: Record<string, number> = {
        NFL: 48,
        NRL: 48,
        AFL: 48,
      };
      const AL_DEFAULT_HOURS = 12; // NBA, MLB, EPL, NHL

      const { isNotNull: isNotNullAL } = await import('drizzle-orm');
      const now = new Date();
      const nowMs = now.getTime();
      // Outer bound is the largest window (48h); per-sport filtering happens in JS below
      const windowEnd = new Date(nowMs + 48 * 60 * 60 * 1000);
      const { getTableColumns } = await import('drizzle-orm');
      const allActive = await db
        .select(getTableColumns(matches))
        .from(matches)
        .innerJoin(predictions, eq(predictions.matchId, matches.id))
        .where(
          and(
            eq(matches.status, 'SCHEDULED'),
            gte(matches.startTime, now),
            lte(matches.startTime, windowEnd),
            isNotNullAL(predictions.machinePick)
          )
        )
        .orderBy(asc(matches.startTime));

      const visible = (activeLeaguesCanPremium
        ? allActive
        : allActive.filter(m => !isPremiumLeague(m.league))
      ).filter(m => {
        if (!ALLOWED_LEAGUES.has(m.league)) return false;
        const windowHours = AL_DISPLAY_HOURS[m.league] ?? AL_DEFAULT_HOURS;
        const startMs = new Date(m.startTime).getTime();
        return startMs - nowMs <= windowHours * 60 * 60 * 1000;
      });

      // Build per-league counts so the frontend can show match count badges
      const countMap: Record<string, number> = {};
      for (const m of visible) {
        countMap[m.league] = (countMap[m.league] ?? 0) + 1;
      }
      const leagues = Object.entries(countMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([code, count]) => ({ code, count }));
      return res.json({ leagues });
    } catch (error) {
      console.error("Error fetching active leagues:", error);
      res.status(500).json({ message: "Failed to fetch active leagues" });
    }
  });

  // Public slate endpoint: returns today's full set of upcoming matches with machine picks.
  // Used by the home page slate grid. Includes user pick + community split when authed.
  app.get('/api/predictions/slate', async (req: any, res) => {
    try {
      const slateUserId = req.session?.userId;
      const slateUser = slateUserId ? await storage.getUser(slateUserId) : null;
      const slateCanPremium = canAccessPremiumLeagues(slateUser);
      const leagueParam = (req.query.league as string)?.toUpperCase();
      const league = leagueParam && leagueParam !== 'ALL' ? leagueParam : undefined;

      const now = new Date();
      const rawMatches = await storage.getActiveMatchesForHero(now, league);
      const matchesVisible = (slateCanPremium
        ? rawMatches
        : rawMatches.filter(m => !isPremiumLeague(m.league)))
        .filter(m => ALLOWED_LEAGUES.has(m.league));

      if (matchesVisible.length === 0) {
        return res.json({ matches: [] });
      }

      const teamIdSet = new Set<string>();
      matchesVisible.forEach(m => { teamIdSet.add(m.homeTeamId); teamIdSet.add(m.awayTeamId); });
      const teamsById = new Map<string, { name: string }>();
      await Promise.all([...teamIdSet].map(async (teamId) => {
        const team = await storage.getTeam(teamId);
        if (team) teamsById.set(teamId, { name: team.name });
      }));

      const matchIds = matchesVisible.map(m => m.id);
      const userPicksMap = slateUserId
        ? await storage.getUserPicksForMatches(slateUserId, matchIds)
        : new Map();

      const slateRows = await Promise.all(matchesVisible.map(async (match) => {
        const [prediction, communityStats] = await Promise.all([
          storage.getPredictionByMatchId(match.id),
          getCommunityStatsWithAuth(match.id),
        ]);
        const userPick = userPicksMap.get(match.id);
        // Edge above coin-flip baseline (mirrors ml_metrics.avgEdgePct definition).
        // For DRAW picks (3-way markets) baseline is 33%, otherwise 50%.
        const edgePct = prediction?.confidencePct != null
          ? prediction.confidencePct - (prediction.machinePick === 'DRAW' ? 33 : 50)
          : null;
        return {
          id: match.id,
          league: match.league,
          sport: match.sport,
          homeTeam: teamsById.get(match.homeTeamId)?.name || '',
          awayTeam: teamsById.get(match.awayTeamId)?.name || '',
          startTime: match.startTime,
          machinePick: prediction?.machinePick ?? null,
          confidencePct: prediction?.confidencePct ?? null,
          edgePct,
          userPickChoice: userPick?.choice ?? null,
          communityStats,
        };
      }));

      slateRows.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
      res.json({ matches: slateRows });
    } catch (error) {
      console.error("Error fetching slate:", error);
      res.status(500).json({ message: "Failed to fetch slate" });
    }
  });

  // Analytics-specific active leagues: broader set (teams with ELO/pattern data)
  app.get('/api/analytics/active-leagues', async (req: any, res) => {
    try {
      const analyticsLeaguesUserId = req.session?.userId;
      const analyticsLeaguesUser = analyticsLeaguesUserId ? await storage.getUser(analyticsLeaguesUserId) : null;
      const canPremiumAnalytics = canAccessPremiumLeagues(analyticsLeaguesUser);

      // Get all leagues that have at least one team in the teams table.
      // We intentionally do NOT require team_elo_daily rows here — new leagues
      // are seeded with initial ELO rows that may not yet have match history,
      // and using EXISTS against team_elo_daily caused those leagues to vanish
      // from the analytics filter until their first completed match was graded.
      const { pool } = await import('./db');
      const result = await pool.query<{ league: string; team_count: string }>(
        `SELECT league, COUNT(id) AS team_count
         FROM teams
         GROUP BY league
         ORDER BY league`
      );

      const leagues = result.rows
        .filter(r => ALLOWED_LEAGUES.has(r.league))
        .filter(r => canPremiumAnalytics || !PREMIUM_LEAGUES.includes(r.league))
        .map(r => ({ code: r.league, count: Number(r.team_count) }));

      return res.json({ leagues });
    } catch (error) {
      console.error("Error fetching analytics active leagues:", error);
      res.status(500).json({ message: "Failed to fetch analytics active leagues" });
    }
  });

  // Public endpoint for random predictions (no auth required)
  // The :offset parameter is just for cache-busting on the frontend
  app.get('/api/predictions/random/:offset?', async (req: any, res) => {
    // Disable HTTP caching for predictions - they change frequently
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    
    try {
      // Get user ID from custom auth session
      const userId = req.session?.userId;
      
      // Get sport filter from query parameter (NBA, EPL, or BOTH)
      const leagueFilter = (req.query.league as string)?.toUpperCase() || 'BOTH';
      
      // Get today's date in ET timezone for gold lottery
      const now = new Date();
      const todayUTC = getETDateKey();

      // Single optimised query: SCHEDULED matches in the 12h window that already have a prediction.
      // This replaces (a) a full-table getMatches() scan and (b) an N+1 getPredictionByMatchId loop.
      const rawMatchesWithPredictions = await storage.getActiveMatchesForHero(
        now,
        leagueFilter !== 'BOTH' ? leagueFilter : undefined,
      );

      // Gate premium leagues: only allow privileged users to see them
      const sessionUser = userId ? await storage.getUser(userId) : null;
      const userCanAccessPremium = canAccessPremiumLeagues(sessionUser);
      const matchesWithPredictions = (userCanAccessPremium
        ? rawMatchesWithPredictions
        : rawMatchesWithPredictions.filter(m => !isPremiumLeague(m.league)))
        .filter(m => ALLOWED_LEAGUES.has(m.league));

      if (matchesWithPredictions.length === 0) {
        return res.json({ endOfDay: true });
      }

      // For logged-in users: batch-fetch all picks in one query, then filter in memory.
      // This replaces N individual getUserPickForMatch calls with a single IN-clause query.
      let availableMatches = matchesWithPredictions;
      let userPicksMap: Map<string, typeof picks.$inferSelect> | null = null;
      if (userId) {
        const matchIds = matchesWithPredictions.map(m => m.id);
        userPicksMap = await storage.getUserPicksForMatches(userId, matchIds);
        availableMatches = matchesWithPredictions.filter(m => !userPicksMap!.has(m.id));
        
        if (availableMatches.length === 0) {
          return res.json({
            endOfDay: true,
            message: "That's all for today! Check back tomorrow for more predictions.",
          });
        }
      }

      // Get random match from available matches (all have predictions guaranteed)
      const randomMatch = availableMatches[Math.floor(Math.random() * availableMatches.length)];

      // Re-use the already-fetched picks map — no extra DB call needed
      const userPick = userId && userPicksMap ? (userPicksMap.get(randomMatch.id) ?? null) : null;

      // Parallelise all independent reads after we have randomMatch
      const [prediction, homeTeam, awayTeam, dailyGold, user, factorWeights, confSettingRows, communityStats] = await Promise.all([
        storage.getPredictionByMatchId(randomMatch.id),
        storage.getTeam(randomMatch.homeTeamId),
        storage.getTeam(randomMatch.awayTeamId),
        userId ? storage.getDailyGold(todayUTC) : Promise.resolve(null),
        userId ? storage.getUser(userId) : Promise.resolve(null),
        getFactorWeightsForMatch(randomMatch.startTime, randomMatch.league),
        db.select().from(systemSettings).where(eq(systemSettings.key, 'confidence_public')).limit(1),
        getCommunityStatsWithAuth(randomMatch.id),
      ]);

      if (!prediction) {
        return res.status(500).json({ message: "Internal error: prediction not found" });
      }

      // Check if user is today's gold lottery winner
      let isGold = false;
      if (userId && dailyGold && dailyGold.winnerId === userId) {
        if (!dailyGold.claimed) {
          isGold = true;
          console.log(`[GOLD] User ${userId} claiming gold for match ${randomMatch.id}`);
          // Fire-and-forget — don't hold the response waiting for this write
          storage.updateDailyGold(todayUTC, {
            claimed: true,
            claimedAt: new Date(),
            claimedMatchId: randomMatch.id,
          }).catch(e => console.error('[GOLD] Failed to mark gold claimed:', e));
        } else if (dailyGold.claimedMatchId === randomMatch.id) {
          isGold = true;
          console.log(`[GOLD] User ${userId} viewing gold match ${randomMatch.id} - isGold=true`);
        } else {
          console.log(`[GOLD] User ${userId} NOT gold - claimedMatchId: ${dailyGold.claimedMatchId}, currentMatch: ${randomMatch.id}`);
        }
      }

      const confidencePublicSetting = confSettingRows.length > 0 ? (confSettingRows[0].value as boolean) : false;
      const showConfidenceData = !!(user?.isSuperAdmin) || confidencePublicSetting;

      // Compute calibrated v3.0-analytics confidence (server-side isotonic regression) — gated
      let confidenceV3Pct: number | null = null;
      if (showConfidenceData && prediction.analyticsWinProb != null) {
        const season = computeSeason(new Date(randomMatch.startTime));
        const calibResult = await applyCalibratedProb('v3.0-analytics', season, prediction.analyticsWinProb);
        confidenceV3Pct = Math.round(calibResult.prob * 100);
      }
      
      res.json({
        match: {
          id: randomMatch.id,
          sport: randomMatch.sport,
          league: randomMatch.league,
          homeTeam: homeTeam?.name || "",
          awayTeam: awayTeam?.name || "",
          startTime: randomMatch.startTime,
          status: randomMatch.status,
        },
        prediction: {
          machinePick: prediction.machinePick,
          confidencePct: prediction.confidencePct,
          rawConfidencePct: prediction.rawConfidencePct,
          ...(showConfidenceData ? {
            analyticsWinProb: prediction.analyticsWinProb ?? null,
            confidenceV3Pct,
          } : {}),
          rationaleBullets: prediction.rationaleBullets as string[],
          fullAnalysis: prediction.fullAnalysis,
          factorWeights,
          oddsLoggedAt: prediction.oddsLoggedAt ?? prediction.analysisAt ?? null,
        },
        isGold,
        userPick: userPick ? { 
          choice: userPick.choice,
          usedSecondChance: userPick.usedSecondChance || false,
        } : undefined,
        communityStats,
      });
    } catch (error) {
      console.error("Error fetching random prediction:", error);
      res.status(500).json({ message: "Failed to fetch prediction" });
    }
  });

  app.get('/api/predictions/spotlight', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;

      // Check premium access for this user
      const spotlightUser = userId ? await storage.getUser(userId) : null;
      const spotlightCanPremium = canAccessPremiumLeagues(spotlightUser);
      
      // Only show SCHEDULED matches that haven't started yet (same logic as random endpoint)
      const currentTime = Date.now();
      const matches = await storage.getMatches();
      const scheduledMatch = matches.find(m => {
        if (m.status !== "SCHEDULED") return false;
        const matchTime = new Date(m.startTime).getTime();
        if (currentTime > matchTime) return false;
        // Skip premium leagues for non-privileged users
        if (!spotlightCanPremium && isPremiumLeague(m.league)) return false;
        return true;
      });
      
      if (!scheduledMatch) {
        return res.status(404).json({ message: "No predictions available" });
      }

      const prediction = await storage.getPredictionByMatchId(scheduledMatch.id);
      if (!prediction) {
        return res.status(404).json({ message: "No prediction found" });
      }

      const homeTeam = await storage.getTeam(scheduledMatch.homeTeamId);
      const awayTeam = await storage.getTeam(scheduledMatch.awayTeamId);
      
      const userPick = await storage.getUserPickForMatch(userId, scheduledMatch.id);
      
      const goldDate = getETDateKey();
      let isGold = false;
      if (userId) {
        const dailyGold = await storage.getDailyGold(goldDate);
        if (dailyGold && dailyGold.winnerId === userId) {
          if (!dailyGold.claimed) {
            isGold = true;
            console.log(`[GOLD] User ${userId} claiming gold via deep-link for match ${scheduledMatch.id}`);
            await storage.updateDailyGold(goldDate, {
              claimed: true,
              claimedAt: new Date(),
              claimedMatchId: scheduledMatch.id,
            });
          } else if (dailyGold.claimedMatchId === scheduledMatch.id) {
            isGold = true;
            console.log(`[GOLD] User ${userId} viewing gold match ${scheduledMatch.id} via deep-link - isGold=true`);
          } else {
            console.log(`[GOLD] User ${userId} NOT gold via deep-link - claimedMatchId: ${dailyGold.claimedMatchId}, currentMatch: ${scheduledMatch.id}`);
          }
        }
      }

      // Fetch community stats — public once n≥10 picks exist
      const communityStats = await getCommunityStatsWithAuth(scheduledMatch.id);

      // Analysis is now available to everyone - focusing on community building
      const user = await storage.getUser(userId);
      
      // Always show full analysis (community-first approach)
      const showFullAnalysis = true;
      
      res.json({
        match: {
          id: scheduledMatch.id,
          sport: scheduledMatch.sport,
          league: scheduledMatch.league,
          homeTeam: homeTeam?.name || "",
          awayTeam: awayTeam?.name || "",
          startTime: scheduledMatch.startTime,
          status: scheduledMatch.status,
        },
        prediction: {
          machinePick: prediction.machinePick,
          confidencePct: prediction.confidencePct,
          rawConfidencePct: prediction.rawConfidencePct,
          rationaleBullets: prediction.rationaleBullets as string[],
          fullAnalysis: showFullAnalysis ? prediction.fullAnalysis : null,
          oddsLoggedAt: prediction.oddsLoggedAt ?? prediction.analysisAt ?? null,
        },
        isGold,
        userPick: userPick ? { 
          choice: userPick.choice,
          usedSecondChance: userPick.usedSecondChance || false,
        } : undefined,
        communityStats,
      });
    } catch (error) {
      console.error("Error fetching spotlight:", error);
      res.status(500).json({ message: "Failed to fetch prediction" });
    }
  });

  // Unlocked predictions — full analysis for matches the user has already picked
  app.get('/api/predictions/unlocked', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.json({ predictions: [] });
      }

      // Get all picks for this user
      const userPicks = await db
        .select({
          matchId: picks.matchId,
          choice: picks.choice,
          createdAt: picks.createdAt,
        })
        .from(picks)
        .where(eq(picks.userId, userId))
        .orderBy(desc(picks.createdAt));

      if (userPicks.length === 0) {
        return res.json({ predictions: [] });
      }

      const matchIds = userPicks.map(p => p.matchId);

      // Build a map of pick by matchId for fast lookup
      const pickByMatch = new Map(userPicks.map(p => [p.matchId, p]));

      // Fetch matches, predictions, grading, spread predictions in parallel
      const [matchRows, predictionRows, gradingRows, spreadRows] = await Promise.all([
        db.select().from(matches).where(inArray(matches.id, matchIds)),
        db.select().from(predictions).where(inArray(predictions.matchId, matchIds)),
        db.select().from(grading).where(inArray(grading.matchId, matchIds)),
        db.select().from(spreadPredictions).where(inArray(spreadPredictions.matchId, matchIds)),
      ]);

      // Gate premium leagues: only privileged users see premium league predictions
      const unlockedUser = await storage.getUser(userId);
      const unlockedCanPremium = canAccessPremiumLeagues(unlockedUser);

      const matchMap = new Map(matchRows.map(m => [m.id, m]));
      const predMap = new Map(predictionRows.map(p => [p.matchId, p]));
      const gradeMap = new Map(gradingRows.map(g => [g.matchId, g]));
      const spreadMap = new Map(spreadRows.map(s => [s.matchId, s]));

      // Fetch all teams in one batch
      const teamIds = Array.from(new Set(matchRows.flatMap(m => [m.homeTeamId, m.awayTeamId])));
      const teamRows = await db.select().from(teams).where(inArray(teams.id, teamIds));
      const teamMap = new Map(teamRows.map(t => [t.id, t]));

      const ACTIVE_STATUSES = new Set(['LIVE', 'SCHEDULED', 'UPCOMING', 'PRE', 'IN_PROGRESS']);
      const cutoff48h = new Date(Date.now() - 48 * 60 * 60 * 1000);

      const results = matchIds
        .filter(mid => {
          if (!matchMap.has(mid) || !predMap.has(mid)) return false;
          const m = matchMap.get(mid)!;
          if (!ACTIVE_STATUSES.has(m.status)) return false;
          // Don't show stuck LIVE/SCHEDULED matches older than 48h
          if (new Date(m.startTime) < cutoff48h) return false;
          // Filter premium leagues for non-privileged users
          if (!unlockedCanPremium && isPremiumLeague(m.league)) return false;
          return true;
        })
        .map(mid => {
          const match = matchMap.get(mid)!;
          const pred = predMap.get(mid)!;
          const grade = gradeMap.get(mid);
          const spread = spreadMap.get(mid);
          const pick = pickByMatch.get(mid)!;

          const homeTeam = teamMap.get(match.homeTeamId);
          const awayTeam = teamMap.get(match.awayTeamId);

          let wasCorrect: boolean | null = null;
          if (grade && grade.isMachineCorrect !== null) {
            const userAgreed = pick.choice === "AGREE";
            wasCorrect = (userAgreed && grade.isMachineCorrect) || (!userAgreed && !grade.isMachineCorrect);
          }

          return {
            matchId: mid,
            match: {
              homeTeam: homeTeam?.name || "",
              awayTeam: awayTeam?.name || "",
              league: match.league,
              startTime: match.startTime,
              status: match.status,
              scoreHome: match.scoreHome ?? null,
              scoreAway: match.scoreAway ?? null,
            },
            prediction: {
              machinePick: pred.machinePick,
              confidencePct: pred.confidencePct,
              rationaleBullets: pred.rationaleBullets as string[],
              fullAnalysis: pred.fullAnalysis || null,
              projectedHomeScore: spread?.predictedHomeScore ?? null,
              projectedAwayScore: spread?.predictedAwayScore ?? null,
              oddsLoggedAt: pred.oddsLoggedAt ?? pred.analysisAt ?? null,
            },
            userPick: {
              choice: pick.choice,
              wasCorrect,
            },
          };
        })
        // Sort: LIVE first, then SCHEDULED/UPCOMING, then FINAL/COMPLETED — startTime DESC within each group
        .sort((a, b) => {
          const statusPriority = (status: string) => {
            if (status === 'LIVE') return 0;
            if (status === 'SCHEDULED' || status === 'UPCOMING' || status === 'PRE') return 1;
            return 2; // FINAL, COMPLETED, etc.
          };
          const pa = statusPriority(a.match.status);
          const pb = statusPriority(b.match.status);
          if (pa !== pb) return pa - pb;
          return new Date(b.match.startTime).getTime() - new Date(a.match.startTime).getTime();
        });

      res.json({ predictions: results });
    } catch (error) {
      console.error("Error fetching unlocked predictions:", error);
      res.status(500).json({ message: "Failed to fetch predictions" });
    }
  });

  // Export feed for Reddit promotion - no auth required (public endpoint)
  app.get('/api/predictions/export-feed', async (req: any, res) => {
    try {
      const allData = await storage.getAllPredictionsForExport();
      const exportUser = req.session?.userId ? await storage.getUser(req.session.userId) : null;
      const canPremium = canAccessPremiumLeagues(exportUser);
      const filtered = canPremium
        ? allData
        : allData.filter((item: { match?: { league?: string } } | null) => !isPremiumLeague(item?.match?.league ?? ''));
      res.json(filtered);
    } catch (error) {
      console.error("Error fetching export feed:", error);
      res.status(500).json({ message: "Failed to fetch export feed" });
    }
  });

  app.get('/api/picks/:matchId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { matchId } = req.params;

      const pick = await storage.getUserPickForMatch(userId, matchId);
      
      if (!pick) {
        return res.json(null);
      }

      res.json({ pick: pick.choice });
    } catch (error) {
      console.error("Error fetching user pick:", error);
      res.status(500).json({ message: "Failed to fetch pick" });
    }
  });

  // Helper: return the current date in ET as "YYYY-MM-DD", with an optional day offset
  function getETDateString(offsetDays = 0): string {
    const ET_OFFSET_MS = -5 * 60 * 60 * 1000; // ET = UTC-5 (simplified)
    const now = new Date(Date.now() + ET_OFFSET_MS + offsetDays * 86400000);
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = String(now.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  app.post('/api/picks', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      
      // Validate request body - return 400 for validation errors
      const parseResult = insertPickSchema.safeParse(req.body);
      if (!parseResult.success) {
        return res.status(400).json({ message: "Invalid request data" });
      }
      const validated = parseResult.data;

      // Validate match status and time - only allow picks on SCHEDULED matches before start time
      const match = await storage.getMatch(validated.matchId);
      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }
      if (match.status !== "SCHEDULED") {
        return res.status(400).json({ message: "Cannot pick on matches that have started or finished" });
      }
      
      // Additional time-based check - reject picks after match start time (even if status hasn't updated)
      const currentTime = Date.now();
      const matchStartTime = new Date(match.startTime).getTime();
      if (currentTime > matchStartTime) {
        return res.status(400).json({ message: "Match has already started" });
      }

      const existingPick = await storage.getUserPickForMatch(userId, validated.matchId);
      if (existingPick) {
        // Pick already exists — all pick changes must go through PATCH /api/picks/:matchId
        // which enforces the re-vote window. Reject here unconditionally to prevent bypass.
        return res.status(403).json({ message: "You have already made a pick for this match. Use the re-vote option when a lineup change opens the window." });
      }

      // Fetch user for username generation
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // Create the pick (no power-ups — flat, fair scoring)
      const { db } = await import("./db");
      const { picks, communityCounter } = await import("@shared/schema");
      const { eq: eqPick, sql: sqlPick } = await import("drizzle-orm");
      await db.insert(picks).values({
        matchId: validated.matchId,
        userId,
        choice: validated.choice,
        usedStreakProtection: false,
        usedSecondChance: false,
        usedInsightPeek: false,
        usedConsensusPeek: false,
        usedSafetyNet: false,
      });

      // Increment community counter for this pick
      const agreeInc = validated.choice === "AGREE" ? 1 : 0;
      const disagreeInc = validated.choice === "DISAGREE" ? 1 : 0;
      const [existingCounter] = await db.select().from(communityCounter).where(eqPick(communityCounter.matchId, validated.matchId));
      if (existingCounter) {
        await db.update(communityCounter).set({
          agreeCount:    sqlPick`${communityCounter.agreeCount} + ${agreeInc}`,
          disagreeCount: sqlPick`${communityCounter.disagreeCount} + ${disagreeInc}`,
        }).where(eqPick(communityCounter.matchId, validated.matchId));
      } else {
        try {
          await db.insert(communityCounter).values({ matchId: validated.matchId, agreeCount: agreeInc, disagreeCount: disagreeInc });
        } catch (e: any) {
          if (e.code === '23505') {
            await db.update(communityCounter).set({
              agreeCount:    sqlPick`${communityCounter.agreeCount} + ${agreeInc}`,
              disagreeCount: sqlPick`${communityCounter.disagreeCount} + ${disagreeInc}`,
            }).where(eqPick(communityCounter.matchId, validated.matchId));
          } else throw e;
        }
      }

      // Generate username if needed
      if (!user.username) {
        const randomUsername = `punter${Math.random().toString(36).substring(2, 8)}`;
        await storage.updateUser(userId, { username: randomUsername });
      }

      const achievements = await storage.getUserAchievements(userId);
      const hasFirstPick = achievements.some(a => a.achievementId === "first_pick");
      if (!hasFirstPick) {
        await storage.createUserAchievement({
          userId,
          achievementId: "first_pick",
          progress: 1,
        });
      }

      // Clear session power-up activation after successful pick
      if (req.session.activePowerUps && req.session.activePowerUps[validated.matchId]) {
        delete req.session.activePowerUps[validated.matchId];
      }

      // Update Duolingo-style activity streak (consecutive days with a pick)
      try {
        const todayET = getETDateString();
        const yesterdayET = getETDateString(-1);
        const freshUser = await storage.getUser(userId);
        if (freshUser && freshUser.lastPickDate !== todayET) {
          const newStreak = freshUser.lastPickDate === yesterdayET
            ? (freshUser.activityStreak || 0) + 1
            : 1;
          const newBest = Math.max(freshUser.bestActivityStreak || 0, newStreak);
          await storage.updateUser(userId, {
            activityStreak: newStreak,
            bestActivityStreak: newBest,
            lastPickDate: todayET,
          });
        }
      } catch (streakErr) {
        console.error('[PICKS] Activity streak update failed:', streakErr);
      }

      const updatedCommunity = await getCommunityStatsWithAuth(validated.matchId);
      res.json({ success: true, community: updatedCommunity });

      setImmediate(async () => {
        try {
          const match = await storage.getMatch(validated.matchId);
          if (match) {
            const homeTeam = await storage.getTeam(match.homeTeamId);
            const awayTeam = await storage.getTeam(match.awayTeamId);
            
            await notifyFollowerActivity(userId, "pick", {
              homeTeam: homeTeam?.name || "",
              awayTeam: awayTeam?.name || "",
              result: validated.choice,
            });
          }
          
          // Track referral prediction progress with atomic completion
          const referral = await storage.getReferralByReferredUserId(userId);
          if (referral && referral.status === 'pending') {
            // Increment prediction count
            const newPredictionCount = (referral.predictionCount || 0) + 1;
            await storage.updateReferral(referral.id, {
              predictionCount: newPredictionCount,
            });
            
            // Check if referral requirements are met (5+ predictions AND 7+ days since signup)
            const referredUser = await storage.getUser(userId);
            if (referredUser && referredUser.createdAt) {
              const accountAge = Date.now() - new Date(referredUser.createdAt).getTime();
              const minAgeDays = 7;
              const isOldEnough = accountAge >= minAgeDays * 24 * 60 * 60 * 1000;
              const hasFivePredictions = newPredictionCount >= 5;
              
              if (hasFivePredictions && isOldEnough) {
                // Atomic completion: Use storage method that prevents race conditions
                const completionResult = await storage.tryCompleteReferral(referral.id, referral.referrerId);
                if (completionResult.completed) {
                  console.log(`[REFERRAL] Completed referral: referrer earned 1 star for referring ${referredUser.username}`);
                } else if (completionResult.reason === 'monthly_limit') {
                  console.log(`[REFERRAL] Rejected referral: referrer monthly limit reached`);
                } else if (completionResult.reason === 'already_completed') {
                  console.log(`[REFERRAL] Referral already processed, skipping duplicate completion`);
                }
              }
            }
          }
        } catch (error) {
          console.error("Error in post-pick processing:", error);
        }
      });
    } catch (error) {
      console.error("Error creating pick:", error);
      
      // Handle validation errors
      if (error instanceof Error) {
        if (error.message.includes("limit")) {
          return res.status(400).json({ message: "Pick limit reached for this match" });
        }
        if (error.message.includes("not found")) {
          return res.status(404).json({ message: "Match or user not found" });
        }
      }
      
      // All other errors are server failures
      res.status(500).json({ message: "Failed to create pick" });
    }
  });

  // Guest vote endpoint — no auth required, increments community counter only (no stars)
  app.post('/api/picks/guest', async (req: any, res) => {
    try {
      const { matchId, choice } = req.body;
      if (!matchId || !['AGREE', 'DISAGREE'].includes(choice)) {
        return res.status(400).json({ message: 'Invalid request' });
      }
      const match = await storage.getMatch(matchId);
      if (!match) return res.status(404).json({ message: 'Match not found' });
      if (match.status !== 'SCHEDULED') {
        return res.status(400).json({ message: 'Match has already started' });
      }
      if (Date.now() > new Date(match.startTime).getTime()) {
        return res.status(400).json({ message: 'Match has already started' });
      }

      const { db } = await import('./db');
      const { communityCounter } = await import('@shared/schema');
      const { eq, sql } = await import('drizzle-orm');

      const agreeInc = choice === 'AGREE' ? 1 : 0;
      const disagreeInc = choice === 'DISAGREE' ? 1 : 0;

      const [existing] = await db.select().from(communityCounter).where(eq(communityCounter.matchId, matchId));
      if (existing) {
        await db.update(communityCounter).set({
          agreeCount: sql`${communityCounter.agreeCount} + ${agreeInc}`,
          disagreeCount: sql`${communityCounter.disagreeCount} + ${disagreeInc}`,
        }).where(eq(communityCounter.matchId, matchId));
      } else {
        try {
          await db.insert(communityCounter).values({ matchId, agreeCount: agreeInc, disagreeCount: disagreeInc });
        } catch (e: any) {
          if (e.code === '23505') {
            await db.update(communityCounter).set({
              agreeCount: sql`${communityCounter.agreeCount} + ${agreeInc}`,
              disagreeCount: sql`${communityCounter.disagreeCount} + ${disagreeInc}`,
            }).where(eq(communityCounter.matchId, matchId));
          } else throw e;
        }
      }

      const [updated] = await db.select().from(communityCounter).where(eq(communityCounter.matchId, matchId));
      const total = (updated?.agreeCount ?? 0) + (updated?.disagreeCount ?? 0);
      res.json({
        success: true,
        community: {
          agreeCount: updated?.agreeCount ?? 0,
          disagreeCount: updated?.disagreeCount ?? 0,
          totalCount: total,
          agreePercent: total > 0 ? Math.round(((updated?.agreeCount ?? 0) / total) * 100) : 50,
          disagreePercent: total > 0 ? Math.round(((updated?.disagreeCount ?? 0) / total) * 100) : 50,
        },
      });
    } catch (error) {
      console.error('Error recording guest vote:', error);
      res.status(500).json({ message: 'Failed to record vote' });
    }
  });

  // DELETE pick endpoint - allows removing pick before game starts
  app.delete('/api/picks/:matchId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { matchId } = req.params;

      // Get the user's pick
      const existingPick = await storage.getUserPickForMatch(userId, matchId);
      if (!existingPick) {
        return res.status(404).json({ message: "No pick found for this match" });
      }

      // Verify match hasn't started yet
      const match = await storage.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }
      
      const currentTime = Date.now();
      const matchStartTime = new Date(match.startTime).getTime();
      if (currentTime > matchStartTime) {
        return res.status(400).json({ message: "Cannot remove pick after match has started" });
      }

      // Block deletion if match is still scheduled — pick locking prevents delete+repost
      // as a way to bypass the PATCH re-vote window. Picks are permanent once made;
      // changes must go through PATCH /api/picks/:matchId during an open re-vote window.
      if (match.status === 'SCHEDULED') {
        return res.status(403).json({ message: "Picks cannot be removed for scheduled matches. To change your pick, wait for a re-vote window opened by a lineup change." });
      }

      // Delete the pick
      const { db } = await import("./db");
      const { picks } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");

      await db.delete(picks).where(eq(picks.id, existingPick.id));

      res.json({ success: true, message: "Pick removed successfully." });
    } catch (error) {
      console.error("Error deleting pick:", error);
      res.status(500).json({ message: "Failed to delete pick" });
    }
  });

  // Re-vote endpoint: allows users to update their pick during an open re-vote window
  app.patch('/api/picks/:matchId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { matchId } = req.params;
      const rawChoice = req.body?.choice;

      // Normalize and validate — internal system always uses uppercase
      const choice = typeof rawChoice === 'string' ? rawChoice.toUpperCase() : '';
      if (choice !== 'AGREE' && choice !== 'DISAGREE') {
        return res.status(400).json({ message: "Choice must be 'AGREE' or 'DISAGREE'" });
      }

      const match = await storage.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      // Only allow re-voting on matches that haven't started yet
      if (match.status !== 'SCHEDULED') {
        return res.status(403).json({ message: "Re-voting is only allowed on scheduled matches" });
      }

      // Verify a re-vote window is open
      if (!match.pickChangeAllowedUntil) {
        return res.status(403).json({ message: "No re-vote window is currently open for this match" });
      }
      if (new Date() > new Date(match.pickChangeAllowedUntil)) {
        return res.status(403).json({ message: "The re-vote window has closed for this match" });
      }

      // Verify user has an existing pick
      const existingPick = await storage.getUserPickForMatch(userId, matchId);
      if (!existingPick) {
        return res.status(404).json({ message: "You do not have an existing pick for this match" });
      }

      const oldChoice = existingPick.choice;

      // Update the pick choice
      const updatedPick = await storage.updatePickChoice(matchId, userId, choice);

      // Update community counters if choice actually changed
      if (oldChoice !== choice) {
        const counter = await storage.getCommunityCounter(matchId);
        if (counter) {
          const agreeAdj = (choice === 'AGREE' ? 1 : 0) - (oldChoice === 'AGREE' ? 1 : 0);
          const disagreeAdj = (choice === 'DISAGREE' ? 1 : 0) - (oldChoice === 'DISAGREE' ? 1 : 0);
          await storage.updateCommunityCounter(matchId, {
            agreeCount: Math.max(0, (counter.agreeCount ?? 0) + agreeAdj),
            disagreeCount: Math.max(0, (counter.disagreeCount ?? 0) + disagreeAdj),
          });
        }
      }

      res.json(updatedPick);
    } catch (error) {
      console.error("Error updating pick:", error);
      res.status(500).json({ message: "Failed to update pick" });
    }
  });

  app.get('/api/community/:matchId', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const { matchId } = req.params;

      if (userId) {
        const userPick = await storage.getUserPickForMatch(userId, matchId);
        if (!userPick) {
          return res.status(403).json({ message: "Must make a pick to view community stats" });
        }
      }

      const counter = await storage.getCommunityCounter(matchId);
      res.json(counter || { agreeCount: 0, disagreeCount: 0 });
    } catch (error) {
      console.error("Error fetching community stats:", error);
      res.status(500).json({ message: "Failed to fetch community stats" });
    }
  });

  app.get('/api/completed/live', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      
      // 1. Fetch live/completed matches from the last 60 days across all sports.
      // Using a date window instead of a hard row limit prevents faster-moving
      // sports (NBA, MLB) from pushing slower-schedule sports (AFL, EPL) off
      // the list entirely.
      const cutoff = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
      const liveCompletedRaw = await db.select()
        .from(matches)
        .where(and(
          inArray(matches.status, ["LIVE", "PROVISIONAL", "FINAL"]),
          gte(matches.startTime, cutoff),
          inArray(matches.league, [...ALLOWED_LEAGUES])
        ))
        .orderBy(desc(matches.startTime))
        .limit(500);
      // Collapse double-ingested fixtures (same league/teams/kickoff) so the
      // Results feed never shows the 0-0 zombie row next to the scored one.
      const liveCompletedMatches = dedupeFixtures(liveCompletedRaw);
      
      if (liveCompletedMatches.length === 0) {
        return res.json([]);
      }
      
      // 2. Batch fetch all related data in parallel (6 queries total instead of 6N)
      const matchIds = liveCompletedMatches.map(m => m.id);
      const teamIds = Array.from(new Set([
        ...liveCompletedMatches.map(m => m.homeTeamId),
        ...liveCompletedMatches.map(m => m.awayTeamId)
      ]));
      
      const [allTeams, allPredictions, allGradings, userPicks, teamAccuracyRows] = await Promise.all([
        db.select().from(teams).where(inArray(teams.id, teamIds)),
        db.select().from(predictions).where(inArray(predictions.matchId, matchIds)),
        db.select().from(grading).where(inArray(grading.matchId, matchIds)),
        userId 
          ? db.select().from(picks).where(and(eq(picks.userId, userId), inArray(picks.matchId, matchIds)))
          : Promise.resolve([]),
        (() => {
          const teamIdsSql = sql.join(teamIds.map(id => sql`${id}`), sql`, `);
          return db.execute(sql`
            SELECT sub.team_id, COUNT(*)::int AS total,
                   COUNT(CASE WHEN sub.is_machine_correct = true THEN 1 END)::int AS correct
            FROM (
              SELECT
                CASE WHEN p.machine_pick = 'HOME' THEN m.home_team_id ELSE m.away_team_id END AS team_id,
                g.is_machine_correct
              FROM predictions p
              JOIN matches m ON p.match_id = m.id
              JOIN grading g ON g.match_id = m.id
              WHERE g.is_machine_correct IS NOT NULL
                AND (
                  (p.machine_pick = 'HOME' AND m.home_team_id IN (${teamIdsSql})) OR
                  (p.machine_pick = 'AWAY' AND m.away_team_id IN (${teamIdsSql}))
                )
            ) sub
            WHERE sub.team_id IS NOT NULL
            GROUP BY sub.team_id
          `);
        })()
      ]);

      // 3. Create Maps for O(1) lookups
      const teamsMap = new Map(allTeams.map(t => [t.id, t]));
      const predictionsMap = new Map(allPredictions.map(p => [p.matchId, p]));
      const gradingsMap = new Map(allGradings.map(g => [g.matchId, g]));
      const userPicksMap = new Map(userPicks.map(p => [p.matchId, p]));
      const teamAccuracyMap = new Map(
        (teamAccuracyRows.rows as { team_id: string; total: number; correct: number }[])
          .map(r => [r.team_id, { total: r.total, correct: r.correct, pct: r.total > 0 ? Math.round((r.correct / r.total) * 100) : 0 }])
      );
      
      // 4. Build response — only include matches that have a prediction
      //    (matches without predictions have nothing to grade and should not be shown)
      const completedMatches = liveCompletedMatches.filter(match => predictionsMap.has(match.id)).map(match => {
        const homeTeam = teamsMap.get(match.homeTeamId);
        const awayTeam = teamsMap.get(match.awayTeamId);
        const prediction = predictionsMap.get(match.id);
        const userPick = userPicksMap.get(match.id);
        const gradingResult = gradingsMap.get(match.id);

        let isMachineCorrect: boolean | undefined;
        let isUserCorrect: boolean | undefined;

        if (gradingResult) {
          isMachineCorrect = gradingResult.isMachineCorrect;
          
          if (userPick) {
            isUserCorrect = 
              (userPick.choice === "AGREE" && gradingResult.isMachineCorrect) ||
              (userPick.choice === "DISAGREE" && !gradingResult.isMachineCorrect);
          }
        }

        const machinePick = prediction?.machinePick || "";
        const pickedTeamId = machinePick === "HOME" ? match.homeTeamId : machinePick === "AWAY" ? match.awayTeamId : null;
        const machinePickAccuracy = pickedTeamId ? teamAccuracyMap.get(pickedTeamId) ?? null : null;

        return {
          id: match.id,
          homeTeam: homeTeam?.name || "",
          awayTeam: awayTeam?.name || "",
          league: match.league,
          startTime: match.startTime,
          status: match.status,
          scoreHome: match.scoreHome,
          scoreAway: match.scoreAway,
          clock: match.clock,
          machinePick,
          userChoice: userPick?.choice,
          isGold: false,
          isMachineCorrect,
          isUserCorrect,
          machinePickAccuracy,
        };
      });

      res.json(completedMatches);
    } catch (error) {
      console.error("Error fetching completed matches:", error);
      res.status(500).json({ message: "Failed to fetch completed matches" });
    }
  });

  app.get('/api/completed/:matchId/recap', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const { matchId } = req.params;

      const match = await storage.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      const [homeTeam, awayTeam, prediction, grading, propTip] = await Promise.all([
        storage.getTeam(match.homeTeamId),
        storage.getTeam(match.awayTeamId),
        storage.getPredictionByMatchId(match.id),
        storage.getGradingByMatchId(match.id),
        storage.getPropTipByMatchId(match.id),
      ]);
      const userPick = userId ? await storage.getUserPickForMatch(userId, match.id) : null;

      // Look up the model's raw projected value for this prop tip's player+market.
      // Needed so the client can compute Over/Under/Pass against ANY book line the
      // user pastes in — not just the line the model originally picked at.
      let propTipPredictedValue: number | null = null;
      if (propTip) {
        const [pppRow] = await db
          .select({ predictedValue: playerPropPredictions.predictedValue })
          .from(playerPropPredictions)
          .where(and(
            eq(playerPropPredictions.matchId, match.id),
            eq(playerPropPredictions.playerName, propTip.playerName),
            eq(playerPropPredictions.propType, propTip.market),
          ))
          .orderBy(desc(playerPropPredictions.createdAt))
          .limit(1);
        propTipPredictedValue = pppRow?.predictedValue ?? null;
      }

      // ── AFL afltables enrichment (FINAL matches only) ─────────────────────
      let aflTableStats: {
        quarters: { home: (number | null)[]; away: (number | null)[] };
        homeTopPerformers: Array<{ name: string; disposals: number; goals: number; tackles: number }>;
        awayTopPerformers: Array<{ name: string; disposals: number; goals: number; tackles: number }>;
      } | null = null;

      if (match.league === 'AFL' && match.status === 'FINAL') {
        try {
          const { getAFLMatchStats, getTopPerformers } = await import('./services/afltables');
          const homeTeamName = homeTeam?.name ?? '';
          const awayTeamName = awayTeam?.name ?? '';
          const year = new Date(match.startTime).getFullYear();
          const stats = await getAFLMatchStats(homeTeamName, awayTeamName, match.startTime.toString(), year);
          if (stats) {
            aflTableStats = {
              quarters: stats.quarters,
              homeTopPerformers: getTopPerformers(stats.homePlayerStats, 3).map(p => ({
                name: p.name,
                disposals: p.disposals,
                goals: p.goals,
                tackles: p.tackles,
              })),
              awayTopPerformers: getTopPerformers(stats.awayPlayerStats, 3).map(p => ({
                name: p.name,
                disposals: p.disposals,
                goals: p.goals,
                tackles: p.tackles,
              })),
            };
          }
        } catch (aflErr) {
          console.error('[RECAP] AFL afltables enrichment failed:', aflErr);
        }
      }

      const matchDate = new Date(match.startTime);
      const goldDate = getETDateKey(matchDate);
      const dailyGold = await storage.getDailyGold(goldDate);
      const isGold = userId && dailyGold?.winnerId === userId && dailyGold?.claimedMatchId === match.id;

      let userResult;
      if (userId && userPick && grading) {
        const userWasCorrect = 
          (userPick.choice === "AGREE" && grading.isMachineCorrect) ||
          (userPick.choice === "DISAGREE" && !grading.isMachineCorrect);

        const user = await storage.getUser(userId);
        
        // Flat scoring: correct = +1★, wrong = 0★ for all choices
        const starsDelta = userWasCorrect ? 1 : 0;
        
        userResult = {
          choice: userPick.choice,
          wasCorrect: userWasCorrect,
          starsDelta,
          newStreak: user?.currentStreak || 0,
          streakProgress: `${user?.currentStreak || 0}/3`,
        };
      }

      // Team backing stats — how many times has the machine backed the picked team, and how often was it correct?
      let teamBackingStats = null;
      if (prediction && (prediction.machinePick === 'HOME' || prediction.machinePick === 'AWAY')) {
        const targetTeamId = prediction.machinePick === 'HOME' ? match.homeTeamId : match.awayTeamId;
        const pickedTeamName = prediction.machinePick === 'HOME' ? (homeTeam?.name || '') : (awayTeam?.name || '');
        try {
          const result = await db.execute(sql`
            SELECT
              COUNT(*)::int AS total,
              SUM(CASE WHEN g.is_machine_correct THEN 1 ELSE 0 END)::int AS correct
            FROM predictions p
            JOIN matches m ON p.match_id = m.id
            JOIN grading g ON p.match_id = g.match_id
            WHERE (p.machine_pick = 'HOME' AND m.home_team_id = ${targetTeamId})
               OR (p.machine_pick = 'AWAY' AND m.away_team_id = ${targetTeamId})
          `);
          const row = result.rows[0] as { total: number; correct: number };
          if (row && row.total > 0) {
            teamBackingStats = {
              teamName: pickedTeamName,
              total: Number(row.total),
              correct: Number(row.correct),
              pct: Math.round((Number(row.correct) / Number(row.total)) * 100),
            };
          }
        } catch (_) {}
      }

      res.json({
        match: {
          id: match.id,
          homeTeam: homeTeam?.name || "",
          awayTeam: awayTeam?.name || "",
          league: match.league,
          sport: match.sport,
          startTime: match.startTime,
          status: match.status,
          scoreHome: match.scoreHome,
          scoreAway: match.scoreAway,
          officialResult: match.officialResult || "",
        },
        prediction: prediction ? {
          machinePick: prediction.machinePick,
          confidencePct: prediction.confidencePct,
          rationaleBullets: prediction.rationaleBullets as string[],
          fullAnalysis: prediction.fullAnalysis,
          sources: prediction.sources as any[],
          analysisAt: prediction.analysisAt,
          modelVersion: prediction.modelVersion,
          contentHash: prediction.contentHash,
        } : null,
        grading: grading ? {
          isMachineCorrect: grading.isMachineCorrect,
          postMortemAnalysis: grading.postMortemAnalysis,
        } : null,
        propTip: propTip ? {
          playerName: propTip.playerName,
          market: propTip.market,
          line: propTip.line,
          pick: propTip.pick,
          odds: propTip.odds ?? null,
          confidence: propTip.confidence ?? null,
          rawConfidence: propTip.rawConfidence ?? null,
          calibrationScope: propTip.calibrationScope ?? null,
          rationale: propTip.rationale ?? null,
          playerRecentAvg: propTip.playerRecentAvg ?? null,
          predictedValue: propTipPredictedValue,
          result: propTip.result ?? null,
          actualValue: propTip.actualValue ?? null,
        } : null,
        userResult,
        isGold,
        teamBackingStats,
        aflTableStats,
      });
    } catch (error) {
      console.error("Error fetching recap:", error);
      res.status(500).json({ message: "Failed to fetch recap" });
    }
  });

  // Get current week info
  app.get('/api/leaderboards/week-info', async (req: any, res) => {
    try {
      const { start, end } = storage.getCurrentWeekBoundaries();
      res.json({
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        weekNumber: Math.ceil((end.getTime() - new Date(end.getFullYear(), 0, 1).getTime()) / (7 * 24 * 60 * 60 * 1000)),
      });
    } catch (error) {
      console.error("Error fetching week info:", error);
      res.status(500).json({ message: "Failed to fetch week info" });
    }
  });

  // Monthly competitions - Get current month's leaderboard
  app.get('/api/competitions/monthly/current', async (req: any, res) => {
    try {
      const { start, end } = storage.getCurrentMonthBoundaries();
      
      const leaderboard = await db
        .select({
          userId: pointsLedger.userId,
          username: users.username,
          rank: users.rank,
          stars: sql<number>`SUM(${pointsLedger.delta})`.as("stars"),
          currentWeeklyChampion: users.currentWeeklyChampion,
          currentMonthlyChampion: users.currentMonthlyChampion,
        })
        .from(pointsLedger)
        .innerJoin(users, eq(pointsLedger.userId, users.id))
        .where(and(gte(pointsLedger.createdAt, start), lte(pointsLedger.createdAt, end)))
        .groupBy(pointsLedger.userId, users.username, users.rank, users.currentWeeklyChampion, users.currentMonthlyChampion)
        .orderBy(desc(sql`SUM(${pointsLedger.delta})`))
        .limit(100);

      const leaderboardWithExtras = await Promise.all(
        leaderboard.map(async (entry, index) => {
          const user = await storage.getUser(entry.userId);
          
          // Always recalculate rank from lifetime stars to ensure consistency
          const correctRank = user ? calculateRank(user.stars) : entry.rank;
          
          return {
            position: index + 1,
            userId: entry.userId,
            username: entry.username,
            rank: correctRank,
            stars: entry.stars || 0,
            currentWeeklyChampion: user?.currentWeeklyChampion || false,
            currentMonthlyChampion: user?.currentMonthlyChampion || false,
          };
        })
      );

      const now = new Date();
      const daysRemaining = Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

      res.json({
        leaderboard: leaderboardWithExtras,
        metadata: {
          startDate: start.toISOString(),
          endDate: end.toISOString(),
          daysRemaining: Math.max(0, daysRemaining),
        },
      });
    } catch (error) {
      console.error("Error fetching monthly leaderboard:", error);
      res.status(500).json({ message: "Failed to fetch monthly leaderboard" });
    }
  });

  // Monthly competitions - Get past monthly winners
  app.get('/api/competitions/monthly/history', async (req: any, res) => {
    try {
      const winners = await storage.getAllMonthlyWinners();
      
      const winnersWithExtras = await Promise.all(
        winners.map(async (winner) => {
          const user = await storage.getUser(winner.userId);
          
          // Always recalculate rank from lifetime stars to ensure consistency
          const correctRank = user ? calculateRank(user.stars) : winner.rank;
          
          return {
            ...winner,
            rank: correctRank,
          };
        })
      );
      
      res.json(winnersWithExtras);
    } catch (error) {
      console.error("Error fetching monthly winners history:", error);
      res.status(500).json({ message: "Failed to fetch monthly winners history" });
    }
  });

  // Public endpoint to fetch all weekly winners for Victory Log
  app.get('/api/victory-log', async (req: any, res) => {
    try {
      const winners = await storage.getAllWeeklyWinners();
      
      const winnersWithPremium = await Promise.all(
        winners.map(async (winner) => {
          const user = await storage.getUser(winner.userId);
          
          // Always recalculate rank from lifetime stars to ensure consistency
          const correctRank = user ? calculateRank(user.stars) : winner.rank;
          
          return {
            ...winner,
            rank: correctRank,
          };
        })
      );
      
      res.json(winnersWithPremium);
    } catch (error) {
      console.error("Error fetching weekly winners:", error);
      res.status(500).json({ message: "Failed to fetch weekly winners" });
    }
  });

  // Prize Claims - Submit a claim to receive cash prize
  app.post('/api/prize-claims', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.user?.id || req.session?.userId;
      if (!userId) return res.status(401).json({ message: "Unauthorized" });

      const { competitionType, competitionId, prizeAmount, paymentMethod, paymentHandle } = req.body;

      if (!competitionType || !competitionId || !prizeAmount || !paymentMethod || !paymentHandle) {
        return res.status(400).json({ message: "Missing required fields" });
      }
      if (!['weekly', 'monthly'].includes(competitionType)) {
        return res.status(400).json({ message: "Invalid competition type" });
      }
      if (!['paypal'].includes(paymentMethod)) {
        return res.status(400).json({ message: "Invalid payment method. Only PayPal is supported." });
      }

      const existing = await storage.getPrizeClaimByCompetitionId(competitionId);
      if (existing) {
        return res.status(409).json({ message: "A claim has already been submitted for this prize" });
      }

      const claim = await storage.createPrizeClaim({
        userId,
        competitionType,
        competitionId,
        prizeAmount,
        paymentMethod,
        paymentHandle: paymentHandle.trim(),
        status: 'pending',
      });

      res.json(claim);
    } catch (error) {
      console.error("Error creating prize claim:", error);
      res.status(500).json({ message: "Failed to submit prize claim" });
    }
  });

  // Prize Claims - Get current user's claims
  app.get('/api/user/prize-claims', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.user?.id || req.session?.userId;
      if (!userId) return res.status(401).json({ message: "Unauthorized" });
      const claims = await storage.getPrizeClaimsByUserId(userId);
      res.json(claims);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch prize claims" });
    }
  });

  // Prize Claims - Check if a specific competition has been claimed
  app.get('/api/prize-claims/by-competition/:competitionId', isAuthenticated, async (req: any, res) => {
    try {
      const claim = await storage.getPrizeClaimByCompetitionId(req.params.competitionId);
      res.json(claim || null);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch claim" });
    }
  });

  // Admin - Get all prize claims
  app.get('/api/admin/prize-claims', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.user?.id || req.session?.userId;
      const user = userId ? await storage.getUser(userId) : null;
      if (!user?.isAdmin) return res.status(403).json({ message: "Forbidden" });
      const claims = await storage.getAllPrizeClaims();
      res.json(claims);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch prize claims" });
    }
  });

  // Admin - Update prize claim status
  app.patch('/api/admin/prize-claims/:id', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.user?.id || req.session?.userId;
      const user = userId ? await storage.getUser(userId) : null;
      if (!user?.isAdmin) return res.status(403).json({ message: "Forbidden" });

      const { status, adminNote } = req.body;
      if (!status || !['paid', 'rejected', 'pending'].includes(status)) {
        return res.status(400).json({ message: "Invalid status" });
      }

      const updated = await storage.updatePrizeClaimStatus(req.params.id, status, adminNote);
      res.json(updated);
    } catch (error) {
      res.status(500).json({ message: "Failed to update prize claim" });
    }
  });

  /**
   * GET /api/user/rank-multiplier
   * Get user's current frozen multiplier for weekly/monthly competitions
   * Returns the multiplier boost applied to star earnings
   */
  app.get('/api/user/rank-multiplier', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      // Rank multipliers removed — all users earn stars equally
      res.json({
        weeklyMultiplier: 1.0,
        monthlyMultiplier: 1.0,
        effectiveMultiplier: 1.0,
        boostActive: false,
      });
    } catch (error) {
      console.error('Error fetching rank multiplier:', error);
      res.status(500).json({ message: 'Failed to fetch rank multiplier' });
    }
  });

  /**
   * GET /api/user/weekly-activity
   * Get user's daily activity for the current week (Monday-Sunday)
   * Returns which days the user made predictions and bonus stars earned
   */
  app.get('/api/user/weekly-activity', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }

      // Get current week boundaries (Monday 00:00 to Sunday 23:59 in ET)
      const now = new Date();
      const etOffset = -5; // ET is UTC-5 (simplified, ignoring DST)
      const etNow = new Date(now.getTime() + (etOffset * 60 * 60 * 1000));
      
      // Find this Monday
      const dayOfWeek = etNow.getUTCDay(); // 0 = Sunday, 1 = Monday, etc.
      const daysFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      
      const mondayStart = new Date(etNow);
      mondayStart.setUTCDate(etNow.getUTCDate() - daysFromMonday);
      mondayStart.setUTCHours(0, 0, 0, 0);
      
      const sundayEnd = new Date(mondayStart);
      sundayEnd.setUTCDate(mondayStart.getUTCDate() + 6);
      sundayEnd.setUTCHours(23, 59, 59, 999);

      // Convert back to UTC for database query
      const mondayStartUTC = new Date(mondayStart.getTime() - (etOffset * 60 * 60 * 1000));
      const sundayEndUTC = new Date(sundayEnd.getTime() - (etOffset * 60 * 60 * 1000));

      // Query picks made this week
      const weeklyPicks = await db
        .select({
          createdAt: picks.createdAt,
        })
        .from(picks)
        .where(
          and(
            eq(picks.userId, userId),
            gte(picks.createdAt, mondayStartUTC),
            lte(picks.createdAt, sundayEndUTC)
          )
        );

      // Group picks by day of week (Monday = 0, Sunday = 6)
      const daysWithActivity: Set<number> = new Set();
      weeklyPicks.forEach(pick => {
        if (pick.createdAt) {
          const pickDate = new Date(pick.createdAt);
          const pickET = new Date(pickDate.getTime() + (etOffset * 60 * 60 * 1000));
          const dayOfWeek = pickET.getUTCDay();
          // Convert Sunday (0) to 6, Monday (1) to 0, etc.
          const dayIndex = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
          daysWithActivity.add(dayIndex);
        }
      });

      // Build array of daily activity (Mon-Sun)
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const today = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      
      const dailyActivity = days.map((name, index) => ({
        day: name,
        dayIndex: index,
        isActive: daysWithActivity.has(index),
        isToday: index === today,
        isFuture: index > today,
      }));

      // Total active days this week
      const totalActiveDays = daysWithActivity.size;
      const bonusStarsEarned = totalActiveDays; // 1 star per active day

      // Fetch the real persistent activity streak from the user record
      const actUser = await storage.getUser(userId);
      const activityStreak = actUser?.activityStreak ?? 0;
      const bestActivityStreak = actUser?.bestActivityStreak ?? 0;

      res.json({
        weekStart: mondayStart.toISOString(),
        weekEnd: sundayEnd.toISOString(),
        dailyActivity,
        activityStreak,
        bestActivityStreak,
        totalActiveDays,
        bonusStarsEarned,
        maxPossibleStars: 7,
      });
    } catch (error) {
      console.error('Error fetching weekly activity:', error);
      return res.status(500).json({ error: 'Failed to fetch weekly activity' });
    }
  });

  app.get('/api/leaderboards/my-position', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Not authenticated" });
      }

      const { period = "weekly", board = "stars" } = req.query;
      
      // Get user details first
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // Use the dedicated storage method to get exact position
      const positionData = await storage.getUserLeaderboardPosition(userId, period as string, board as string);
      
      // If storage method failed completely, return error
      if (!positionData) {
        return res.status(500).json({ message: "Failed to calculate position" });
      }

      // Always recalculate rank from lifetime stars to ensure consistency
      const correctRank = calculateRank(user.stars);
      
      res.json({
        position: positionData.position,
        userId: user.id,
        username: user.username || user.email,
        rank: correctRank,
        stars: positionData.stars,
        gapToFirst: positionData.gapToFirst,
        topUserStars: positionData.topUserStars,
        totalUsers: positionData.totalUsers,
        currentWeeklyChampion: user.currentWeeklyChampion,
        currentMonthlyChampion: user.currentMonthlyChampion,
      });
    } catch (error) {
      console.error("Error fetching user leaderboard position:", error);
      res.status(500).json({ message: "Failed to fetch position" });
    }
  });

  let sportChampionsCache: { data: SportChampionRow[]; expiresAt: number } | null = null;
  app.get('/api/leaderboards/sport-champions', async (req: any, res) => {
    try {
      const now = Date.now();
      if (sportChampionsCache && now < sportChampionsCache.expiresAt) {
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.json(sportChampionsCache.data);
      }
      const champions = await storage.getSportChampions();
      sportChampionsCache = { data: champions, expiresAt: now + 5 * 60 * 1000 };
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(champions);
    } catch (error) {
      console.error("Error fetching sport champions:", error);
      res.status(500).json({ message: "Failed to fetch sport champions" });
    }
  });

  app.get('/api/leaderboards', async (req: any, res) => {
    try {
      const { period = "all", board = "stars", league } = req.query;
      const leaderboard = await storage.getLeaderboard(period as string, board as string, league as string | undefined);
      
      // Cache achievements lookup once for all users
      const allAchievements = await storage.getAllAchievements();
      
      const leaderboardWithExtras = await Promise.all(
        leaderboard.map(async (entry, index) => {
          const userAchievements = await storage.getUserAchievements(entry.userId);
          const user = await storage.getUser(entry.userId);
          
          const achievements = userAchievements
            .map(ua => {
              const achievement = allAchievements.find(a => a.id === ua.achievementId);
              return achievement?.title || "";
            })
            .filter(title => title !== "");
          
          // Always recalculate rank from lifetime stars to ensure consistency
          // This prevents stale rank data from showing incorrect values
          const correctRank = user ? calculateRank(user.stars) : entry.rank;
          
          return {
            ...entry,
            rank: correctRank,
            position: index + 1,
            achievements,
            currentWeeklyChampion: user?.currentWeeklyChampion || false,
            currentMonthlyChampion: user?.currentMonthlyChampion || false,
          };
        })
      );
      
      res.json(leaderboardWithExtras);
    } catch (error) {
      console.error("Error fetching leaderboards:", error);
      res.status(500).json({ message: "Failed to fetch leaderboards" });
    }
  });

  // Active users endpoint - users who made picks in the last N days
  app.get('/api/leaderboards/active', async (req: any, res) => {
    try {
      const { days = 7 } = req.query;
      const parsedDays = parseInt(days as string, 10);
      const validDays = isNaN(parsedDays) || parsedDays < 1 || parsedDays > 30 ? 7 : parsedDays;
      const activeUsers = await storage.getActiveUsers(validDays);
      
      const allAchievements = await storage.getAllAchievements();
      
      const activeUsersWithExtras = await Promise.all(
        activeUsers.map(async (entry, index) => {
          const userAchievements = await storage.getUserAchievements(entry.userId);
          
          const achievements = userAchievements
            .map(ua => {
              const achievement = allAchievements.find(a => a.id === ua.achievementId);
              return achievement?.title || "";
            })
            .filter(title => title !== "");
          
          const { email, subscriptionStatus, ...safeEntry } = entry;
          return {
            ...safeEntry,
            position: index + 1,
            achievements,
          };
        })
      );
      
      res.json(activeUsersWithExtras);
    } catch (error) {
      console.error("Error fetching active users:", error);
      res.status(500).json({ message: "Failed to fetch active users" });
    }
  });

  // ==========================================
  // REFERRAL SYSTEM ENDPOINTS
  // ==========================================
  
  // Get my referral code and stats
  app.get('/api/referrals/me', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      const user = await storage.getUser(userId);
      
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Generate referral code if user doesn't have one (backfill)
      let referralCode = user.referralCode;
      if (!referralCode) {
        let attempts = 0;
        do {
          referralCode = storage.generateReferralCode();
          const existing = await storage.getUserByReferralCode(referralCode);
          if (!existing) break;
          attempts++;
        } while (attempts < 10);
        
        if (attempts < 10) {
          await storage.updateUser(userId, { referralCode });
        }
      }
      
      const stats = await storage.getReferralStats(userId);
      
      res.json({
        referralCode,
        stats,
        shareUrl: `https://www.puntersforecast.com/signup?ref=${referralCode}`,
      });
    } catch (error) {
      console.error("Error fetching referral info:", error);
      res.status(500).json({ message: "Failed to fetch referral info" });
    }
  });
  
  // Validate a referral code (public endpoint for signup form)
  app.get('/api/referrals/validate/:code', async (req: any, res) => {
    try {
      const { code } = req.params;
      
      if (!code || code.length < 4 || code.length > 10) {
        return res.json({ valid: false });
      }
      
      const referrer = await storage.getUserByReferralCode(code.toUpperCase());
      
      if (!referrer) {
        return res.json({ valid: false });
      }
      
      // Check if referrer account is old enough
      const referrerAge = referrer.createdAt ? Date.now() - new Date(referrer.createdAt).getTime() : 0;
      const minAgeDays = 14;
      const isOldEnough = referrerAge >= minAgeDays * 24 * 60 * 60 * 1000;
      
      res.json({
        valid: true,
        referrerUsername: referrer.username,
        warning: !isOldEnough ? "This referrer's account is relatively new" : undefined,
      });
    } catch (error) {
      console.error("Error validating referral code:", error);
      res.status(500).json({ message: "Failed to validate code" });
    }
  });
  
  // Get my referrals (people I referred)
  app.get('/api/referrals/my-referrals', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      const referrals = await storage.getReferralsByReferrerId(userId);
      
      // Get referred user info for display
      const referralsWithUsers = await Promise.all(
        referrals.map(async (ref) => {
          const user = await storage.getUser(ref.referredUserId);
          return {
            id: ref.id,
            username: user?.username || 'Unknown',
            status: ref.status,
            predictionCount: ref.predictionCount,
            createdAt: ref.createdAt,
            completedAt: ref.completedAt,
            bonusAwarded: ref.referrerBonusAwarded,
          };
        })
      );
      
      res.json(referralsWithUsers);
    } catch (error) {
      console.error("Error fetching my referrals:", error);
      res.status(500).json({ message: "Failed to fetch referrals" });
    }
  });

  // Admin endpoint to export weekly winners for prize distribution
  // TODO: Replace with proper role-based authorization system
  app.get('/api/admin/weekly-winners', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      
      // Simple admin check - only allow specific admin user ID
      // Admin user ID from environment variable or default (set ADMIN_USER_ID in secrets)
      const adminUserId = process.env.ADMIN_USER_ID || '12326046'; // Default to current user for testing
      
      if (userId !== adminUserId) {
        return res.status(403).json({ 
          message: "Forbidden: Admin access required" 
        });
      }

      const { start, end } = storage.getCurrentWeekBoundaries();
      const leaderboard = await storage.getLeaderboard("weekly", "stars");
      
      if (!leaderboard || leaderboard.length === 0) {
        return res.json({
          weekStart: start.toISOString(),
          weekEnd: end.toISOString(),
          winners: [],
        });
      }

      // Get top 10 winners with full details
      const winners = await Promise.all(
        leaderboard.slice(0, 10).map(async (entry, index) => {
          const user = await storage.getUser(entry.userId);
          const userAchievements = await storage.getUserAchievements(entry.userId);
          const allAchievements = await storage.getAllAchievements();
          
          const achievements = userAchievements
            .map(ua => {
              const achievement = allAchievements.find(a => a.id === ua.achievementId);
              return achievement?.title || "";
            })
            .filter(title => title !== "");

          return {
            position: index + 1,
            userId: entry.userId,
            username: entry.username || "Unknown",
            stars: entry.stars || 0,
            rank: entry.rank,
            emailVerified: user?.emailVerified || false,
            achievements,
          };
        })
      );

      res.json({
        weekStart: start.toISOString(),
        weekEnd: end.toISOString(),
        exportedAt: new Date().toISOString(),
        winners,
      });
    } catch (error) {
      console.error("Error exporting weekly winners:", error);
      res.status(500).json({ message: "Failed to export weekly winners" });
    }
  });
  app.get('/api/users/search', isAuthenticated, async (req: any, res) => {
    try {
      const { q } = req.query;
      if (!q || typeof q !== "string") {
        return res.json([]);
      }

      const users = await storage.searchUsers(q);
      const results = users.map(user => ({
        id: user.id,
        username: user.username || user.email || "Unknown",
        rank: user.rank,
        stars: user.stars,
        achievements: [],
      }));

      res.json(results);
    } catch (error) {
      console.error("Error searching users:", error);
      res.status(500).json({ message: "Failed to search users" });
    }
  });

  app.patch('/api/user/preferences', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { emailNotifications, notifyRankUp, notifyAchievement, notifyMatchStart, notifyFollowerPick, twoFactorEnabled } = req.body;
      
      const updates: any = {};
      if (typeof emailNotifications === 'boolean') updates.emailNotifications = emailNotifications;
      if (typeof notifyRankUp === 'boolean') updates.notifyRankUp = notifyRankUp;
      if (typeof notifyAchievement === 'boolean') updates.notifyAchievement = notifyAchievement;
      if (typeof notifyMatchStart === 'boolean') updates.notifyMatchStart = notifyMatchStart;
      if (typeof notifyFollowerPick === 'boolean') updates.notifyFollowerPick = notifyFollowerPick;
      if (typeof twoFactorEnabled === 'boolean') updates.twoFactorEnabled = twoFactorEnabled;

      await storage.updateUser(userId, updates);
      res.json({ success: true });
    } catch (error) {
      console.error("Error updating preferences:", error);
      res.status(500).json({ message: "Failed to update preferences" });
    }
  });

  app.post('/api/user/change-password', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { currentPassword, newPassword } = req.body;
      
      if (!currentPassword || !newPassword) {
        return res.status(400).json({ message: "Current and new password are required" });
      }

      if (newPassword.length < 6) {
        return res.status(400).json({ message: "New password must be at least 6 characters" });
      }

      const user = await storage.getUser(userId);
      if (!user || !user.password) {
        return res.status(400).json({ message: "Cannot change password for this account" });
      }

      const bcrypt = await import('bcrypt');
      const validPassword = await bcrypt.compare(currentPassword, user.password);
      if (!validPassword) {
        return res.status(400).json({ message: "Current password is incorrect" });
      }

      const hashedPassword = await bcrypt.hash(newPassword, 10);
      await storage.updateUser(userId, { password: hashedPassword });

      // Send security notification (non-blocking)
      sendPasswordChangedEmail(user.email!, user.username || 'User').catch(err =>
        console.error('[ROUTES] Password changed notification failed:', err)
      );
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error changing password:", error);
      res.status(500).json({ message: "Failed to change password" });
    }
  });

  app.get('/api/user/export-data', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const data = await storage.exportUserData(userId);
      // Strip sensitive fields from user before sending to client
      const safeData = data.user ? { ...data, user: sanitizeUser(data.user) } : data;
      res.json(safeData);
    } catch (error) {
      console.error("Error exporting user data:", error);
      res.status(500).json({ message: "Failed to export data" });
    }
  });

  app.delete('/api/user/account', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      await storage.deleteUserAccount(userId);
      
      req.session.destroy((err: any) => {
        if (err) {
          console.error("Error destroying session after account deletion:", err);
        }
        res.clearCookie("connect.sid");
        res.json({ success: true, message: "Account deleted successfully" });
      });
    } catch (error) {
      console.error("Error deleting account:", error);
      res.status(500).json({ message: "Failed to delete account" });
    }
  });

  app.get('/api/users/:userId/summary', async (req: any, res) => {
    // Disable HTTP caching for user data
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    
    try {
      const currentUserId = req.session?.userId || null;
      const { userId } = req.params;

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const achievements = await storage.getUserAchievements(userId);
      const allAchievements = await storage.getAllAchievements();
      const achievementDetails = achievements
        .map((ua) => {
          const achievement = allAchievements.find(a => a.id === ua.achievementId);
          return achievement ? {
            id: achievement.id,
            title: achievement.title,
            tier: achievement.tier,
            unlockedAt: ua.unlockedAt,
            isSecret: achievement.isSecret,
          } : null;
        })
        .filter(ach => {
          // Filter out null values and secret achievements unless user is viewing own profile
          if (!ach) return false;
          // Only show secret achievements on user's own profile
          if (ach.isSecret && currentUserId !== userId) {
            return false;
          }
          return true;
        });

      const isFollowing = currentUserId ? await storage.isFollowing(currentUserId, userId) : false;
      const stats = await storage.getUserStats(userId);
      
      // Only show recent picks to authenticated users
      // Pass currentUserId as viewerId to filter picks based on what viewer can see
      const recentPicks = currentUserId ? await storage.getUserRecentPicks(userId, 10, currentUserId) : [];

      const isMutualFollow = currentUserId && currentUserId !== userId 
        ? await storage.isFollowing(userId, currentUserId) 
        : false;

      const followers = await storage.getFollowers(userId);
      const following = await storage.getFollowing(userId);
      const weeklyWinCount = await storage.getUserWeeklyWinCount(userId);

      // Always recalculate rank from lifetime stars to ensure consistency
      const correctRank = calculateRank(user.stars);

      // Per-league streak calculation
      const allGradedPicksWithLeague = await db
        .select({
          league: matches.league,
          isMachineCorrect: grading.isMachineCorrect,
          userChoice: picks.choice,
          finalizedAt: grading.finalizedAt,
        })
        .from(picks)
        .innerJoin(matches, eq(picks.matchId, matches.id))
        .innerJoin(grading, eq(picks.matchId, grading.matchId))
        .where(eq(picks.userId, userId))
        .orderBy(desc(grading.finalizedAt));

      const picksByLeague: Record<string, { wasCorrect: boolean }[]> = {};
      for (const pick of allGradedPicksWithLeague) {
        const league = pick.league;
        if (!picksByLeague[league]) picksByLeague[league] = [];
        const userAgreed = pick.userChoice === 'AGREE';
        const wasCorrect = (userAgreed && pick.isMachineCorrect) || (!userAgreed && !pick.isMachineCorrect);
        picksByLeague[league].push({ wasCorrect });
      }

      const streaksByLeague = Object.entries(picksByLeague).map(([league, leaguePicks]) => {
        // Current win streak (consecutive correct from newest)
        let currentStreak = 0;
        for (const pick of leaguePicks) {
          if (pick.wasCorrect) currentStreak++;
          else break;
        }
        // Best win streak (all-time)
        let bestStreak = 0;
        let running = 0;
        for (const pick of [...leaguePicks].reverse()) {
          if (pick.wasCorrect) { running++; if (running > bestStreak) bestStreak = running; }
          else running = 0;
        }
        return { league, currentStreak, bestStreak };
      }).filter(s => s.bestStreak > 0 || s.currentStreak > 0)
        .sort((a, b) => a.league.localeCompare(b.league));
      
      res.json({
        user: {
          id: user.id,
          username: user.username || user.email || "Unknown",
          rank: correctRank,
          stars: user.stars,
          currentStreak: user.currentStreak,
          bestStreak: user.bestStreak,
          activityStreak: user.activityStreak ?? 0,
          bestActivityStreak: user.bestActivityStreak ?? 0,
          weeklyWinCount,
          currentWeeklyChampion: user.currentWeeklyChampion,
          currentMonthlyChampion: user.currentMonthlyChampion,
        },
        stats,
        achievements: achievementDetails.filter(a => a !== null),
        recentPicks,
        isFollowing,
        canMessage: isFollowing && isMutualFollow,
        followersCount: followers.length,
        followingCount: following.length,
        following,
        streaksByLeague,
      });
    } catch (error) {
      console.error("Error fetching user summary:", error);
      res.status(500).json({ message: "Failed to fetch user summary" });
    }
  });

  app.post('/api/follow/:userId', isAuthenticated, async (req: any, res) => {
    try {
      const followerId = req.session.userId;
      const { userId } = req.params;

      await storage.createFollow({
        followerId,
        followeeId: userId,
      });

      res.json({ success: true });
    } catch (error) {
      console.error("Error creating follow:", error);
      res.status(500).json({ message: "Failed to follow user" });
    }
  });

  app.delete('/api/follow/:userId', isAuthenticated, async (req: any, res) => {
    try {
      const followerId = req.session.userId;
      const { userId } = req.params;

      await storage.deleteFollow(followerId, userId);

      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting follow:", error);
      res.status(500).json({ message: "Failed to unfollow user" });
    }
  });

  app.get('/api/users/:userId/followers', async (req: any, res) => {
    try {
      const { userId } = req.params;
      
      const followers = await storage.getFollowers(userId);
      const followerDetails = await Promise.all(
        followers.map(async (follow) => {
          const user = await storage.getUser(follow.followerId);
          if (!user) return null;
          
          const legacyMap: Record<string, string> = {
            ROOKIE: "Rookie", APPRENTICE: "Challenger", CHALLENGER: "Elite",
            MASTER: "Master", SLAYER: "Legend", ORACLE: "Oracle",
          };
          const normalizedRank = legacyMap[user.rank] || user.rank || "Rookie";
          
          return {
            id: user.id,
            username: user.username || user.email || "Unknown",
            rank: normalizedRank,
            stars: user.stars || 0,
          };
        })
      );

      res.json(followerDetails.filter(user => user !== null));
    } catch (error) {
      console.error("Error fetching followers:", error);
      res.status(500).json({ message: "Failed to fetch followers" });
    }
  });

  app.delete('/api/users/:userId/remove-follower/:followerId', isAuthenticated, async (req: any, res) => {
    try {
      const currentUserId = req.session.userId;
      const { userId, followerId } = req.params;

      if (currentUserId !== userId) {
        return res.status(403).json({ message: "Can only remove followers from your own profile" });
      }

      await storage.deleteFollow(followerId, currentUserId);

      res.json({ success: true });
    } catch (error) {
      console.error("Error removing follower:", error);
      res.status(500).json({ message: "Failed to remove follower" });
    }
  });

  app.get('/api/users/:userId/following', async (req: any, res) => {
    try {
      const { userId } = req.params;
      
      const following = await storage.getFollowing(userId);
      const followingDetails = await Promise.all(
        following.map(async (follow) => {
          const user = await storage.getUser(follow.followeeId);
          if (!user) return null;
          
          const legacyMap: Record<string, string> = {
            ROOKIE: "Rookie", APPRENTICE: "Challenger", CHALLENGER: "Elite",
            MASTER: "Master", SLAYER: "Legend", ORACLE: "Oracle",
          };
          const normalizedRank = legacyMap[user.rank] || user.rank || "Rookie";
          
          return {
            id: user.id,
            username: user.username || user.email || "Unknown",
            rank: normalizedRank,
            stars: user.stars || 0,
          };
        })
      );

      res.json(followingDetails.filter(user => user !== null));
    } catch (error) {
      console.error("Error fetching following:", error);
      res.status(500).json({ message: "Failed to fetch following" });
    }
  });

  app.get('/api/machine/stats', async (_req, res) => {
    try {
      const stats = await storage.getMachineStats();
      res.json({
        currentStreak: stats.currentStreak,
        bestStreak: stats.bestStreak,
        totalCorrect: stats.totalCorrect,
        totalGraded: stats.totalGraded,
      });
    } catch (error) {
      console.error("Error fetching machine stats:", error);
      res.status(500).json({ message: "Failed to fetch machine stats" });
    }
  });

  app.get('/api/machine/stats/by-sport', async (req: any, res) => {
    try {
      const machineStatsUser = req.session?.userId ? await storage.getUser(req.session.userId) : null;
      const machineStatsCanPremium = canAccessPremiumLeagues(machineStatsUser);

      const rows = await db
        .select({
          league: matches.league,
          isMachineCorrect: grading.isMachineCorrect,
          finalizedAt: grading.finalizedAt,
        })
        .from(grading)
        .innerJoin(matches, eq(grading.matchId, matches.id))
        .orderBy(desc(grading.finalizedAt));

      const byLeague: Record<string, { correct: boolean; }[]> = {};
      for (const row of rows) {
        // Skip leagues no longer active on the platform
        if (!ALLOWED_LEAGUES.has(row.league)) continue;
        // Skip premium leagues for non-privileged users
        if (!machineStatsCanPremium && isPremiumLeague(row.league)) continue;
        if (!byLeague[row.league]) byLeague[row.league] = [];
        byLeague[row.league].push({ correct: row.isMachineCorrect });
      }

      const result = Object.entries(byLeague).map(([league, results]) => {
        const totalGraded = results.length;
        const totalCorrect = results.filter(r => r.correct).length;

        let currentStreak = 0;
        for (const r of results) {
          if (r.correct) currentStreak++;
          else break;
        }

        let bestStreak = 0;
        let running = 0;
        for (const r of results) {
          if (r.correct) {
            running++;
            if (running > bestStreak) bestStreak = running;
          } else {
            running = 0;
          }
        }

        return { league, currentStreak, bestStreak, totalCorrect, totalGraded };
      });

      result.sort((a, b) => a.league.localeCompare(b.league));

      res.json({ bySport: result });
    } catch (error) {
      console.error("Error fetching per-sport machine stats:", error);
      res.status(500).json({ message: "Failed to fetch per-sport machine stats" });
    }
  });

  // Month-by-month accuracy per sport — shows whether the model is improving
  app.get('/api/machine/evolution/by-sport', async (_req, res) => {
    try {
      const KEY = 'evolution_by_sport';
      const cached = mlGet<object>(KEY);
      if (cached) return res.json(cached);

      const rows = await db.execute(sql`
        SELECT
          TO_CHAR(g.finalized_at, 'YYYY-MM')  AS month,
          TO_CHAR(g.finalized_at, 'Mon YYYY') AS month_label,
          m.league,
          COUNT(*)::int                        AS total_graded,
          SUM(CASE WHEN g.is_machine_correct THEN 1 ELSE 0 END)::int AS total_correct
        FROM grading g
        JOIN matches m ON m.id = g.match_id
        WHERE m.league = ANY(ARRAY['NBA','EPL','NFL','MLB','AFL','NHL','NRL'])
          AND g.finalized_at IS NOT NULL
        GROUP BY
          TO_CHAR(g.finalized_at, 'YYYY-MM'),
          TO_CHAR(g.finalized_at, 'Mon YYYY'),
          m.league
        ORDER BY TO_CHAR(g.finalized_at, 'YYYY-MM') ASC
      `);

      const sports: Record<string, { month: string; monthLabel: string; totalGraded: number; totalCorrect: number; accuracyPct: number }[]> = {};
      for (const r of rows.rows as any[]) {
        const league = String(r.league);
        if (!sports[league]) sports[league] = [];
        const graded  = Number(r.total_graded);
        const correct = Number(r.total_correct);
        sports[league].push({
          month:        String(r.month),
          monthLabel:   String(r.month_label),
          totalGraded:  graded,
          totalCorrect: correct,
          accuracyPct:  graded > 0 ? Math.round((correct / graded) * 1000) / 10 : 0,
        });
      }

      const result = { sports };
      mlSet(KEY, result);
      res.json(result);
    } catch (error) {
      console.error("Error fetching per-sport evolution:", error);
      res.status(500).json({ message: "Failed to fetch per-sport evolution" });
    }
  });

  // Per-team machine record (how often the Machine is right when picking each team)
  app.get('/api/machine/stats/by-team', async (_req, res) => {
    try {
      const rows = await db.execute(sql`
        SELECT
          t.name                                                    AS team_name,
          COUNT(*)::int                                             AS total_picked,
          COUNT(CASE WHEN g.is_machine_correct = true THEN 1 END)::int AS correct_picked
        FROM predictions p
        JOIN matches m  ON p.match_id = m.id
        JOIN grading  g ON g.match_id = m.id
        JOIN teams    t ON (
          (p.machine_pick = 'HOME' AND t.id = m.home_team_id) OR
          (p.machine_pick = 'AWAY' AND t.id = m.away_team_id)
        )
        WHERE p.machine_pick IN ('HOME', 'AWAY')
          AND g.is_machine_correct IS NOT NULL
        GROUP BY t.name
        ORDER BY t.name
      `);

      const byTeam: Record<string, { correct: number; total: number }> = {};
      for (const r of rows.rows as any[]) {
        byTeam[String(r.team_name)] = {
          correct: Number(r.correct_picked),
          total:   Number(r.total_picked),
        };
      }

      res.json({ byTeam });
    } catch (error) {
      console.error("Error fetching per-team machine stats:", error);
      res.status(500).json({ message: "Failed to fetch per-team machine stats" });
    }
  });

  // Month-by-month accuracy trend + home-team baseline — powers /machine page
  app.get('/api/machine/evolution', async (_req, res) => {
    try {
      const KEY = 'evolution';
      const cached = mlGet<object>(KEY);
      if (cached) return res.json(cached);

      const monthlyRows = await db.execute(sql`
        SELECT
          TO_CHAR(g.finalized_at, 'YYYY-MM')   AS month,
          TO_CHAR(g.finalized_at, 'Mon YYYY')  AS month_label,
          COUNT(*)::int                          AS total_graded,
          SUM(CASE WHEN g.is_machine_correct THEN 1 ELSE 0 END)::int AS total_correct
        FROM grading g
        JOIN matches m ON m.id = g.match_id
        WHERE m.league = ANY(ARRAY['NBA','EPL','NFL','MLB','AFL','NHL','NRL'])
          AND g.finalized_at IS NOT NULL
        GROUP BY TO_CHAR(g.finalized_at, 'YYYY-MM'), TO_CHAR(g.finalized_at, 'Mon YYYY')
        ORDER BY TO_CHAR(g.finalized_at, 'YYYY-MM') ASC
      `);

      const homeBaseRow = await db.execute(sql`
        SELECT
          COUNT(*)::int AS total,
          SUM(CASE WHEN m.score_home > m.score_away THEN 1 ELSE 0 END)::int AS home_wins
        FROM matches m
        WHERE m.status = 'FINAL'
          AND m.score_home IS NOT NULL
          AND m.score_away IS NOT NULL
          AND m.score_home != m.score_away
          AND m.league = ANY(ARRAY['NBA','EPL','NFL','MLB','AFL','NHL','NRL'])
      `);

      const hRow = homeBaseRow.rows[0] as any;
      const hTotal = Number(hRow?.total) || 0;
      const hWins  = Number(hRow?.home_wins) || 0;
      const homeBaselinePct: number | null = hTotal > 0
        ? Math.round((hWins / hTotal) * 1000) / 10
        : null;

      const monthly = (monthlyRows.rows as any[]).map(r => ({
        month:        String(r.month),
        monthLabel:   String(r.month_label),
        totalGraded:  Number(r.total_graded),
        totalCorrect: Number(r.total_correct),
        accuracyPct:  Number(r.total_graded) > 0
          ? Math.round((Number(r.total_correct) / Number(r.total_graded)) * 1000) / 10
          : 0,
      }));

      const result = {
        monthly,
        baselines: { coinFlip: 50.0, homeTeam: homeBaselinePct },
      };
      mlSet(KEY, result);
      res.json(result);
    } catch (error) {
      console.error("Error fetching machine evolution:", error);
      res.status(500).json({ message: "Failed to fetch machine evolution" });
    }
  });

  // ── MACHINE LAB — 4 new endpoints (Task #253) ───────────────────────────
  // 5-min in-memory cache — keeps expensive aggregations off the hot path
  const _mlCache = new Map<string, { data: unknown; exp: number }>();
  const mlGet = <T>(k: string): T | null => {
    const e = _mlCache.get(k);
    if (!e || Date.now() > e.exp) return null;
    return e.data as T;
  };
  const mlSet = (k: string, d: unknown) =>
    _mlCache.set(k, { data: d, exp: Date.now() + 5 * 60 * 1000 });

  // Coin-flip vs home-team-always vs machine accuracy (all sports combined + per sport)
  app.get('/api/machine/baselines', async (_req, res) => {
    try {
      const KEY = 'baselines';
      const cached = mlGet<object>(KEY);
      if (cached) return res.json(cached);

      const [mRow, hRow] = await Promise.all([
        db.execute(sql`
          SELECT
            COUNT(*)::int                                                AS total_graded,
            SUM(CASE WHEN g.is_machine_correct THEN 1 ELSE 0 END)::int AS total_correct
          FROM grading g
          JOIN matches m ON m.id = g.match_id
          WHERE m.league = ANY(ARRAY['NBA','EPL','NFL','MLB','AFL','NHL','NRL'])
            AND g.finalized_at IS NOT NULL
            AND g.is_machine_correct IS NOT NULL
        `),
        db.execute(sql`
          SELECT
            COUNT(*)::int AS total,
            SUM(CASE WHEN m.score_home > m.score_away THEN 1 ELSE 0 END)::int AS home_wins
          FROM matches m
          WHERE m.status = 'FINAL'
            AND m.score_home IS NOT NULL
            AND m.score_away IS NOT NULL
            AND m.league = ANY(ARRAY['NBA','EPL','NFL','MLB','AFL','NHL','NRL'])
        `),
      ]);

      const mr = mRow.rows[0] as any;
      const hr = hRow.rows[0] as any;
      const machineGraded  = Number(mr?.total_graded)  || 0;
      const machineCorrect = Number(mr?.total_correct)  || 0;
      const homeTotal      = Number(hr?.total)          || 0;
      const homeWins       = Number(hr?.home_wins)      || 0;
      const machinePct     = machineGraded  > 0 ? Math.round((machineCorrect / machineGraded)  * 1000) / 10 : 0;
      const homeTeamWin    = homeTotal      > 0 ? Math.round((homeWins       / homeTotal)       * 1000) / 10 : 50.0;

      const result = {
        coinFlip: 50.0,
        homeTeamWin,
        homeTeamGraded: homeTotal,
        machinePct,
        machineGraded,
        machineCorrect,
        machineAdvantage: Math.round((machinePct - homeTeamWin) * 10) / 10,
      };
      mlSet(KEY, result);
      res.json(result);
    } catch (err) {
      console.error("Error fetching machine baselines:", err);
      res.status(500).json({ message: "Failed to fetch machine baselines" });
    }
  });

  // Rolling accuracy windows — last 30 / 100 / 500 graded predictions (all sports)
  app.get('/api/machine/rolling', async (_req, res) => {
    try {
      const KEY = 'rolling';
      const cached = mlGet<object>(KEY);
      if (cached) return res.json(cached);

      const row = await db.execute(sql`
        WITH ranked AS (
          SELECT
            g.is_machine_correct,
            ROW_NUMBER() OVER (ORDER BY g.finalized_at DESC) AS rn
          FROM grading g
          JOIN matches m ON m.id = g.match_id
          WHERE m.league = ANY(ARRAY['NBA','EPL','NFL','MLB','AFL','NHL','NRL'])
            AND g.finalized_at IS NOT NULL
            AND g.is_machine_correct IS NOT NULL
        )
        SELECT
          SUM(CASE WHEN rn <= 30  AND is_machine_correct THEN 1 ELSE 0 END)::int AS c30,
          SUM(CASE WHEN rn <= 30                          THEN 1 ELSE 0 END)::int AS n30,
          SUM(CASE WHEN rn <= 100 AND is_machine_correct THEN 1 ELSE 0 END)::int AS c100,
          SUM(CASE WHEN rn <= 100                         THEN 1 ELSE 0 END)::int AS n100,
          SUM(CASE WHEN rn <= 500 AND is_machine_correct THEN 1 ELSE 0 END)::int AS c500,
          SUM(CASE WHEN rn <= 500                         THEN 1 ELSE 0 END)::int AS n500
        FROM ranked
      `);

      const r = row.rows[0] as any;
      const win = (c: number, n: number) => ({
        n, correct: c, pct: n > 0 ? Math.round((c / n) * 1000) / 10 : 0,
      });
      const result = {
        last30:  win(Number(r?.c30  || 0), Number(r?.n30  || 0)),
        last100: win(Number(r?.c100 || 0), Number(r?.n100 || 0)),
        last500: win(Number(r?.c500 || 0), Number(r?.n500 || 0)),
      };
      mlSet(KEY, result);
      res.json(result);
    } catch (err) {
      console.error("Error fetching machine rolling:", err);
      res.status(500).json({ message: "Failed to fetch rolling accuracy" });
    }
  });

  // Current learned coefficients per sport — reads latest model_coeffs row per league
  app.get('/api/machine/coefficients', async (_req, res) => {
    try {
      const KEY = 'coefficients';
      const cached = mlGet<unknown[]>(KEY);
      if (cached) return res.json(cached);

      const rows = await db.execute(sql`
        SELECT DISTINCT ON (league)
          league, model_version, season, trained_on, coef, updated_at
        FROM model_coeffs
        ORDER BY league, updated_at DESC
      `);

      const result = (rows.rows as any[]).map(row => {
        // coef JSONB is shaped: { intercept: number, coefficients: { elo, h2h, ... } }
        const coef = (row.coef ?? {}) as Record<string, any>;
        const inner: Record<string, number> =
          typeof coef.coefficients === 'object' && coef.coefficients !== null
            ? coef.coefficients
            : coef; // fallback: flat structure

        const factors = Object.entries(inner)
          .filter(([name, v]) => typeof v === 'number' && v > 0 && name !== 'intercept')
          .map(([name, weight]) => ({ name, weight, pct: Math.round(weight * 1000) / 10 }))
          .sort((a, b) => b.weight - a.weight);
        return {
          league:    String(row.league),
          trainedOn: Number(row.trained_on),
          updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
          factors,
        };
      });

      mlSet(KEY, result);
      res.json(result);
    } catch (err) {
      console.error("Error fetching machine coefficients:", err);
      res.status(500).json({ message: "Failed to fetch coefficients" });
    }
  });

  // Monthly Brier score trend — reads model_metrics_daily, grouped by month
  app.get('/api/machine/brier-trend', async (_req, res) => {
    try {
      const KEY = 'brier_trend';
      const cached = mlGet<unknown[]>(KEY);
      if (cached) return res.json(cached);

      const rows = await db.execute(sql`
        SELECT
          LEFT(metric_date, 7)  AS month,
          AVG(brier)::real      AS avg_brier,
          AVG(logloss)::real    AS avg_logloss,
          SUM(n)::int           AS total_n
        FROM model_metrics_daily
        GROUP BY LEFT(metric_date, 7)
        ORDER BY LEFT(metric_date, 7) ASC
      `);

      const result = (rows.rows as any[]).map(r => ({
        month:      String(r.month),
        avgBrier:   Math.round(Number(r.avg_brier)   * 10000) / 10000,
        avgLogloss: Math.round(Number(r.avg_logloss) * 10000) / 10000,
        n:          Number(r.total_n),
      }));

      mlSet(KEY, result);
      res.json(result);
    } catch (err) {
      console.error("Error fetching machine brier trend:", err);
      res.status(500).json({ message: "Failed to fetch brier trend" });
    }
  });

  // Public accuracy dashboard - shows Machine's prediction accuracy by league
  app.get('/api/accuracy', async (_req, res) => {
    try {
      // ── byLeague: read from pre-aggregated league_stats (nightly cron at 01:00 UTC).
      // Falls back to a live join when the table is empty (first run before cron fires).
      const storedStats = await storage.getLeagueStats();
      let byLeagueRows: Array<{
        league: string;
        totalGraded: number;
        totalCorrect: number;
        accuracy: number;
        lastUpdated: string | null;
      }>;

      if (storedStats.length > 0) {
        byLeagueRows = storedStats
          .filter(s => ALLOWED_LEAGUES.has(s.league))
          .map(s => ({
            league: s.league,
            totalGraded: s.totalPredictions,
            totalCorrect: s.totalCorrect,
            accuracy: s.accuracyPct,
            lastUpdated: s.lastUpdated ?? null,
          }));
      } else {
        // Fallback: live join query (used until cron populates the table)
        const liveStats = await db
          .select({
            league: matches.league,
            totalGraded: sql<number>`COUNT(*)::int`,
            machineCorrect: sql<number>`SUM(CASE WHEN ${grading.isMachineCorrect} THEN 1 ELSE 0 END)::int`,
          })
          .from(grading)
          .innerJoin(matches, eq(grading.matchId, matches.id))
          .groupBy(matches.league);

        byLeagueRows = liveStats
          .filter(l => ALLOWED_LEAGUES.has(l.league))
          .map(l => ({
            league: l.league,
            totalGraded: l.totalGraded,
            totalCorrect: l.machineCorrect,
            accuracy: l.totalGraded > 0 ? Math.round((l.machineCorrect / l.totalGraded) * 1000) / 10 : 0,
            lastUpdated: null,
          }));
      }

      // Per-league calibration scope — check calibration_isotonic for league-specific curves
      const now = new Date();
      const nowYear = now.getFullYear();
      const nowMonth = now.getMonth() + 1;
      const currentSeason = nowMonth >= 8
        ? `${nowYear}-${(nowYear + 1) % 100}`
        : `${nowYear - 1}-${nowYear % 100}`;

      const leagueCalibRows = await db
        .select({ league: calibrationIsotonic.league })
        .from(calibrationIsotonic)
        .where(
          and(
            eq(calibrationIsotonic.modelVersion, 'v2.0'),
            eq(calibrationIsotonic.season, currentSeason),
            sql`${calibrationIsotonic.league} IS NOT NULL`
          )
        )
        .groupBy(calibrationIsotonic.league);
      const leaguesWithSpecificCurve = new Set(leagueCalibRows.map(r => r.league as string));

      const sampleRows = await db
        .select({
          league: matches.league,
          n: sql<number>`count(*)::int`,
        })
        .from(modelPredictionsRaw)
        .innerJoin(matches, eq(modelPredictionsRaw.matchId, matches.id))
        .where(
          and(
            eq(modelPredictionsRaw.modelVersion, 'v2.0'),
            eq(modelPredictionsRaw.season, currentSeason),
            sql`${modelPredictionsRaw.yActual} IS NOT NULL`
          )
        )
        .groupBy(matches.league);
      const samplesByLeague = new Map(sampleRows.map(r => [r.league, r.n]));

      const byLeagueWithCalib = byLeagueRows.map(l => ({
        ...l,
        calibrationScope: leaguesWithSpecificCurve.has(l.league) ? 'league' : 'global',
        calibrationSamples: samplesByLeague.get(l.league) ?? 0,
      }));

      // Overall totals derived from whichever source was used for byLeague
      const totalGraded = byLeagueRows.reduce((sum, l) => sum + l.totalGraded, 0);
      const totalCorrect = byLeagueRows.reduce((sum, l) => sum + l.totalCorrect, 0);

      // Get spread prediction stats - properly count wins/losses for totals
      const spreadStats = await db
        .select({
          league: spreadPredictions.league,
          totalGraded: sql<number>`COUNT(*)::int`,
          spreadWins: sql<number>`SUM(CASE WHEN ${spreadPredictions.spreadResult} = 'WON' THEN 1 ELSE 0 END)::int`,
          spreadLosses: sql<number>`SUM(CASE WHEN ${spreadPredictions.spreadResult} = 'LOST' THEN 1 ELSE 0 END)::int`,
          // Only count totals with market data (ai_total_pick IS NOT NULL) for accurate W-L
          totalWins: sql<number>`SUM(CASE WHEN ${spreadPredictions.aiTotalPick} IS NOT NULL AND ${spreadPredictions.totalResult} LIKE '%WON' THEN 1 ELSE 0 END)::int`,
          totalLosses: sql<number>`SUM(CASE WHEN ${spreadPredictions.aiTotalPick} IS NOT NULL AND ${spreadPredictions.totalResult} LIKE '%LOST' THEN 1 ELSE 0 END)::int`,
          // For predictions without market data, track avg error instead
          avgTotalError: sql<number>`AVG(${spreadPredictions.totalError})`,
          avgSpreadError: sql<number>`AVG(${spreadPredictions.spreadError})`,
        })
        .from(spreadPredictions)
        .where(sql`${spreadPredictions.spreadResult} IS NOT NULL`)
        .groupBy(spreadPredictions.league);

      // Get recent performance (last 7 days)
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      
      const recentStats = await db
        .select({
          totalGraded: sql<number>`COUNT(*)::int`,
          machineCorrect: sql<number>`SUM(CASE WHEN ${grading.isMachineCorrect} THEN 1 ELSE 0 END)::int`,
        })
        .from(grading)
        .innerJoin(matches, eq(grading.matchId, matches.id))
        .where(gte(matches.startTime, sevenDaysAgo));

      const recent = recentStats[0] || { totalGraded: 0, machineCorrect: 0 };

      // Get current streak
      const machineStats = await storage.getMachineStats();

      // CLV summary (overall + recent 7 days). Read-only — graceful null fallback.
      let clvOverall: { graded: number; beatClosePct: number; meanClv: number } | null = null;
      let clvRecent7Days: { graded: number; beatClosePct: number; meanClv: number } | null = null;
      try {
        const { getClvSummary } = await import('./services/clv-tracker');
        const overall = await getClvSummary();
        if (overall && overall.graded > 0) {
          clvOverall = {
            graded: overall.graded,
            beatClosePct: Math.round(overall.positiveRate * 1000) / 10,
            meanClv: Math.round(overall.meanClv * 100) / 100,
          };
        }
        const recent = await getClvSummary(undefined, sevenDaysAgo);
        if (recent && recent.graded > 0) {
          clvRecent7Days = {
            graded: recent.graded,
            beatClosePct: Math.round(recent.positiveRate * 1000) / 10,
            meanClv: Math.round(recent.meanClv * 100) / 100,
          };
        }
      } catch (clvErr) {
        console.warn('[ACCURACY] CLV summary unavailable:', clvErr);
      }

      // Get calibration data (Brier score + accuracy by confidence bucket)
      const calibrationData = await db
        .select({
          confidence: predictions.confidencePct,
          isCorrect: grading.isMachineCorrect,
        })
        .from(predictions)
        .innerJoin(grading, eq(predictions.matchId, grading.matchId))
        .where(sql`${predictions.confidencePct} IS NOT NULL`);

      // Calculate Brier score: average of (confidence - outcome)^2
      let brierSum = 0;
      const buckets: Record<string, { total: number; correct: number }> = {
        '50-59': { total: 0, correct: 0 },
        '60-69': { total: 0, correct: 0 },
        '70-79': { total: 0, correct: 0 },
        '80+': { total: 0, correct: 0 },
      };

      calibrationData.forEach(p => {
        const conf = (p.confidence ?? 50) / 100;
        const outcome = p.isCorrect ? 1 : 0;
        brierSum += Math.pow(conf - outcome, 2);

        const confPct = p.confidence ?? 50;
        if (confPct >= 80) {
          buckets['80+'].total++;
          if (p.isCorrect) buckets['80+'].correct++;
        } else if (confPct >= 70) {
          buckets['70-79'].total++;
          if (p.isCorrect) buckets['70-79'].correct++;
        } else if (confPct >= 60) {
          buckets['60-69'].total++;
          if (p.isCorrect) buckets['60-69'].correct++;
        } else {
          buckets['50-59'].total++;
          if (p.isCorrect) buckets['50-59'].correct++;
        }
      });

      const brierScore = calibrationData.length > 0 ? brierSum / calibrationData.length : null;

      res.json({
        overall: {
          totalGraded,
          totalCorrect,
          accuracy: totalGraded > 0 ? Math.round((totalCorrect / totalGraded) * 1000) / 10 : 0,
        },
        byLeague: byLeagueWithCalib,
        spreadPredictions: {
          total: spreadStats.reduce((sum, s) => sum + s.totalGraded, 0),
          spreadWins: spreadStats.reduce((sum, s) => sum + s.spreadWins, 0),
          spreadLosses: spreadStats.reduce((sum, s) => sum + s.spreadLosses, 0),
          totalWins: spreadStats.reduce((sum, s) => sum + s.totalWins, 0),
          totalLosses: spreadStats.reduce((sum, s) => sum + s.totalLosses, 0),
          avgSpreadError: spreadStats.length > 0 ? spreadStats.reduce((sum, s) => sum + (s.avgSpreadError || 0), 0) / spreadStats.length : null,
          avgTotalError: spreadStats.length > 0 ? spreadStats.reduce((sum, s) => sum + (s.avgTotalError || 0), 0) / spreadStats.length : null,
        },
        recent7Days: {
          totalGraded: recent.totalGraded,
          totalCorrect: recent.machineCorrect,
          accuracy: recent.totalGraded > 0 ? Math.round((recent.machineCorrect / recent.totalGraded) * 1000) / 10 : 0,
        },
        currentStreak: machineStats.currentStreak,
        bestStreak: machineStats.bestStreak,
        calibration: {
          brierScore: brierScore !== null ? Math.round(brierScore * 1000) / 1000 : null,
          buckets: Object.entries(buckets).map(([range, data]) => ({
            range,
            total: data.total,
            correct: data.correct,
            accuracy: data.total > 0 ? Math.round((data.correct / data.total) * 1000) / 10 : 0,
          })),
        },
        clv: {
          overall: clvOverall,
          recent7Days: clvRecent7Days,
        },
      });
    } catch (error) {
      console.error("Error fetching accuracy stats:", error);
      res.status(500).json({ message: "Failed to fetch accuracy stats" });
    }
  });

  // Detailed prediction accuracy report for admin ML monitoring
  app.get('/api/admin/prediction-accuracy-report', async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.user?.id || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const adminUser = await storage.getUser(userId);
      if (!adminUser?.isAdmin) {
        return res.status(403).json({ message: "Admin access required" });
      }

      // --- 0. League accuracy snapshot from league_stats (pre-aggregated by nightly cron) ---
      // Falls back to empty array if table has not yet been populated.
      const leagueAccuracySnapshot = await storage.getLeagueStats();

      // --- 1. Per-league MAE for spread and total ---
      const leagueMAE = await db.execute(sql`
        SELECT
          sp.league,
          COUNT(*)::int                              AS n,
          AVG(ABS(sp.spread_error))::float           AS mae_spread,
          AVG(ABS(sp.total_error))::float            AS mae_total,
          AVG(
            (sp.predicted_home_score + sp.predicted_away_score) -
            (sp.actual_home_score   + sp.actual_away_score)
          )::float                                   AS avg_total_bias,
          STDDEV(sp.spread_error)::float             AS stddev_spread,
          STDDEV(sp.total_error)::float              AS stddev_total
        FROM spread_predictions sp
        WHERE sp.spread_result IS NOT NULL
          AND sp.actual_home_score IS NOT NULL
        GROUP BY sp.league
        ORDER BY sp.league
      `);

      // --- 2. Per-team over/under bias (both home + away appearances, top 10 by absolute bias) ---
      const teamBias = await db.execute(sql`
        WITH team_appearances AS (
          SELECT
            m.home_team_id AS team_id,
            t_h.name       AS team_name,
            sp.league,
            (sp.predicted_home_score + sp.predicted_away_score) -
            (sp.actual_home_score   + sp.actual_away_score)          AS total_bias,
            (sp.predicted_home_score - sp.predicted_away_score) -
            (sp.actual_home_score   - sp.actual_away_score)          AS spread_from_this_perspective
          FROM spread_predictions sp
          JOIN matches m ON sp.match_id = m.id
          JOIN teams t_h ON t_h.id = m.home_team_id
          WHERE sp.spread_result IS NOT NULL AND sp.actual_home_score IS NOT NULL

          UNION ALL

          SELECT
            m.away_team_id AS team_id,
            t_a.name       AS team_name,
            sp.league,
            (sp.predicted_home_score + sp.predicted_away_score) -
            (sp.actual_home_score   + sp.actual_away_score)          AS total_bias,
            (sp.predicted_away_score - sp.predicted_home_score) -
            (sp.actual_away_score   - sp.actual_home_score)          AS spread_from_this_perspective
          FROM spread_predictions sp
          JOIN matches m ON sp.match_id = m.id
          JOIN teams t_a ON t_a.id = m.away_team_id
          WHERE sp.spread_result IS NOT NULL AND sp.actual_home_score IS NOT NULL
        )
        SELECT
          team_id,
          team_name,
          league,
          COUNT(*)::int          AS n,
          AVG(total_bias)::float AS avg_total_bias,
          AVG(spread_from_this_perspective)::float AS avg_spread_bias
        FROM team_appearances
        GROUP BY team_id, team_name, league
        HAVING COUNT(*) >= 3
        ORDER BY ABS(AVG(total_bias)) DESC
        LIMIT 10
      `);

      // --- 3. Confidence calibration (10% bins on machine win probability) ---
      // Uses predictions.confidence_pct joined to grading.is_machine_correct
      const calibration = await db.execute(sql`
        SELECT
          CASE
            WHEN p.confidence_pct BETWEEN 50 AND 59 THEN '50-59%'
            WHEN p.confidence_pct BETWEEN 60 AND 69 THEN '60-69%'
            WHEN p.confidence_pct BETWEEN 70 AND 79 THEN '70-79%'
            WHEN p.confidence_pct BETWEEN 80 AND 89 THEN '80-89%'
            WHEN p.confidence_pct >= 90              THEN '90%+'
            ELSE 'other'
          END AS confidence_bucket,
          COUNT(*)::int                                               AS n,
          SUM(CASE WHEN g.is_machine_correct THEN 1 ELSE 0 END)::int AS wins,
          AVG(CASE WHEN g.is_machine_correct THEN 1.0 ELSE 0.0 END)::float AS win_rate
        FROM predictions p
        JOIN grading g ON g.match_id = p.match_id
        WHERE p.confidence_pct IS NOT NULL
        GROUP BY confidence_bucket
        ORDER BY MIN(p.confidence_pct)
      `);

      // --- 4. O/U performance breakdown ---
      const ouStats = await db.execute(sql`
        SELECT
          COUNT(*)::int AS total,
          SUM(CASE WHEN sp.total_result LIKE '%WON%' THEN 1 ELSE 0 END)::int AS ou_wins,
          AVG(ABS(sp.total_error))::float AS mae_total,
          SUM(CASE WHEN ABS(sp.total_error) < 5  THEN 1 ELSE 0 END)::int AS within_5,
          SUM(CASE WHEN ABS(sp.total_error) < 10 THEN 1 ELSE 0 END)::int AS within_10
        FROM spread_predictions sp
        WHERE sp.total_result IS NOT NULL
          AND sp.ai_total_pick IS NOT NULL
          AND sp.actual_home_score IS NOT NULL
      `);

      res.json({
        leagueAccuracy: leagueAccuracySnapshot.map(s => ({
          league: s.league,
          date: s.date,
          totalPredictions: s.totalPredictions,
          totalCorrect: s.totalCorrect,
          accuracyPct: s.accuracyPct,
          avgConfidence: s.avgConfidence,
          avgEdgePct: s.avgEdgePct,
          brierScore: s.brierScore,
          sampleSizeNote: s.sampleSizeNote,
          lastUpdated: s.lastUpdated,
        })),
        leagueMAE: (leagueMAE.rows as any[]).map(r => ({
          league: r.league,
          n: parseInt(r.n),
          maeSpread: r.mae_spread !== null ? parseFloat(r.mae_spread).toFixed(2) : null,
          maeTotal: r.mae_total !== null ? parseFloat(r.mae_total).toFixed(2) : null,
          avgTotalBias: r.avg_total_bias !== null ? parseFloat(r.avg_total_bias).toFixed(2) : null,
          stddevSpread: r.stddev_spread !== null ? parseFloat(r.stddev_spread).toFixed(2) : null,
          stddevTotal: r.stddev_total !== null ? parseFloat(r.stddev_total).toFixed(2) : null,
        })),
        teamBias: (teamBias.rows as any[]).map(r => ({
          teamId: r.team_id,
          teamName: r.team_name,
          league: r.league,
          n: parseInt(r.n),
          avgTotalBias: r.avg_total_bias !== null ? parseFloat(r.avg_total_bias).toFixed(2) : null,
          avgSpreadBias: r.avg_spread_bias !== null ? parseFloat(r.avg_spread_bias).toFixed(2) : null,
        })),
        confidenceCalibration: (calibration.rows as any[])
          .filter(r => r.confidence_bucket !== 'other')
          .map(r => ({
            confidenceBucket: r.confidence_bucket,
            n: parseInt(r.n),
            wins: parseInt(r.wins),
            winRate: r.win_rate !== null ? Math.round(parseFloat(r.win_rate) * 1000) / 10 : 0,
          })),
        ouPerformance: ouStats.rows[0] ? {
          total: parseInt((ouStats.rows[0] as any).total),
          wins: parseInt((ouStats.rows[0] as any).ou_wins),
          winRate: parseInt((ouStats.rows[0] as any).total) > 0
            ? Math.round((parseInt((ouStats.rows[0] as any).ou_wins) / parseInt((ouStats.rows[0] as any).total)) * 1000) / 10
            : 0,
          maeTotal: (ouStats.rows[0] as any).mae_total !== null
            ? parseFloat((ouStats.rows[0] as any).mae_total).toFixed(2) : null,
          within5: parseInt((ouStats.rows[0] as any).within_5),
          within10: parseInt((ouStats.rows[0] as any).within_10),
        } : null,
      });
    } catch (error) {
      console.error("Error generating accuracy report:", error);
      res.status(500).json({ message: "Failed to generate accuracy report" });
    }
  });

  // Manual trigger: compute score projection bias + daily metrics now (admin only)
  app.post('/api/admin/trigger-nightly-sync', async (req: any, res) => {
    try {
      const { nightlyDataSync } = await import('./cron-jobs');
      console.log('[ADMIN] Manual nightly sync triggered via /api/admin/trigger-nightly-sync');
      nightlyDataSync()
        .then(() => console.log('[ADMIN] Manual nightly sync completed'))
        .catch((e) => console.error('[ADMIN] Manual nightly sync failed:', e));
      res.json({ success: true, message: 'Nightly sync started in background; watch workflow logs.' });
    } catch (error) {
      console.error('Error triggering nightly sync:', error);
      res.status(500).json({ message: 'Failed to trigger nightly sync' });
    }
  });

  app.post('/api/admin/trigger-score-projection-metrics', async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.user?.id || req.session?.userId;
      if (!userId) return res.status(401).json({ message: "Unauthorized" });
      const adminUser = await storage.getUser(userId);
      if (!adminUser?.isAdmin) return res.status(403).json({ message: "Admin access required" });

      const { computeTeamScoreBias, populateDailyScoreProjectionMetrics } = await import('./services/spread-prediction-service');
      await computeTeamScoreBias();
      await populateDailyScoreProjectionMetrics();
      res.json({ success: true, message: "Score projection bias and metrics recomputed" });
    } catch (error) {
      console.error("Error triggering score projection metrics:", error);
      res.status(500).json({ message: "Failed to trigger metrics computation" });
    }
  });

  // Score projection accuracy metrics — 14-day trend + top-bias teams from stored tables
  app.get('/api/admin/score-projection-metrics', async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.user?.id || req.session?.userId;
      if (!userId) return res.status(401).json({ message: "Unauthorized" });
      const adminUser = await storage.getUser(userId);
      if (!adminUser?.isAdmin) return res.status(403).json({ message: "Admin access required" });

      // 14-day trend per league from score_projection_metrics_daily
      const { scoreProjectionMetricsDaily, teamScoreBias, teams: teamsTable } = await import("@shared/schema");
      const { gte, desc: descOp } = await import("drizzle-orm");

      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - 14);
      const cutoffKey = cutoff.toISOString().split("T")[0];

      const trend = await db
        .select()
        .from(scoreProjectionMetricsDaily)
        .where(gte(scoreProjectionMetricsDaily.dateKey, cutoffKey))
        .orderBy(scoreProjectionMetricsDaily.league, descOp(scoreProjectionMetricsDaily.dateKey));

      // Top 5 highest-bias teams per league — computed from last 7 days of graded predictions
      // This gives "this week's" uncorrected bias rather than the 60-day rolling cache.
      const topBias = await db.execute(sql`
        WITH weekly_appearances AS (
          SELECT
            m.home_team_id                                                         AS team_id,
            t_h.name                                                               AS team_name,
            sp.league,
            ABS(sp.predicted_home_score - sp.actual_home_score)                    AS home_abs_err,
            sp.predicted_home_score - sp.actual_home_score                         AS home_bias,
            (sp.predicted_home_score + sp.predicted_away_score) -
            (sp.actual_home_score   + sp.actual_away_score)                        AS total_bias
          FROM spread_predictions sp
          JOIN matches m ON sp.match_id = m.id
          JOIN teams t_h ON t_h.id = m.home_team_id
          WHERE sp.spread_result IS NOT NULL
            AND sp.actual_home_score IS NOT NULL
            AND sp.created_at >= NOW() - INTERVAL '7 days'

          UNION ALL

          SELECT
            m.away_team_id                                                         AS team_id,
            t_a.name                                                               AS team_name,
            sp.league,
            ABS(sp.predicted_away_score - sp.actual_away_score)                    AS home_abs_err,
            sp.predicted_away_score - sp.actual_away_score                         AS home_bias,
            (sp.predicted_home_score + sp.predicted_away_score) -
            (sp.actual_home_score   + sp.actual_away_score)                        AS total_bias
          FROM spread_predictions sp
          JOIN matches m ON sp.match_id = m.id
          JOIN teams t_a ON t_a.id = m.away_team_id
          WHERE sp.spread_result IS NOT NULL
            AND sp.actual_home_score IS NOT NULL
            AND sp.created_at >= NOW() - INTERVAL '7 days'
        ),
        aggregated AS (
          SELECT
            team_id, team_name, league,
            COUNT(*)::int           AS n,
            AVG(total_bias)::float  AS avg_total_bias,
            AVG(home_bias)::float   AS avg_directional_bias,
            AVG(home_abs_err)::float AS mae,
            ROW_NUMBER() OVER (PARTITION BY league ORDER BY ABS(AVG(total_bias)) DESC) AS rn
          FROM weekly_appearances
          GROUP BY team_id, team_name, league
          HAVING COUNT(*) >= 1
        )
        SELECT * FROM aggregated WHERE rn <= 5
      `);

      // Also get the 60-day cached bias per team from team_score_bias for enrichment
      const topBiasTop5 = (topBias.rows as any[])
        .map(r => ({
          teamId: r.team_id,
          teamName: r.team_name,
          league: r.league,
          avgTotalBias: parseFloat(r.avg_total_bias).toFixed(2),
          avgDirectionalBias: parseFloat(r.avg_directional_bias).toFixed(2),
          mae: parseFloat(r.mae).toFixed(2),
          sampleCount: parseInt(r.n),
          windowDays: 7,
        }));

      // Fetch real cache freshness timestamp from team_score_bias
      const cacheTs = await db.execute(sql`SELECT MAX(last_updated) AS ts FROM team_score_bias`);
      const cacheLastUpdated = (cacheTs.rows[0] as any)?.ts ?? null;

      res.json({
        trend: trend.map(r => ({
          league: r.league,
          dateKey: r.dateKey,
          maeHome: r.maeHome !== null ? Math.round(r.maeHome * 100) / 100 : null,
          maeAway: r.maeAway !== null ? Math.round(r.maeAway * 100) / 100 : null,
          maeSpread: r.maeSpread !== null ? Math.round(r.maeSpread * 100) / 100 : null,
          maeTotal: r.maeTotal !== null ? Math.round(r.maeTotal * 100) / 100 : null,
          avgTotalBias: r.avgTotalBias !== null ? Math.round(r.avgTotalBias * 100) / 100 : null,
          sampleCount: r.sampleCount,
        })),
        topBiasTeams: topBiasTop5,
        cacheLastUpdated,
      });
    } catch (error) {
      console.error("Error fetching score projection metrics:", error);
      res.status(500).json({ message: "Failed to fetch score projection metrics" });
    }
  });

  app.get('/api/analytics', async (req: any, res) => {
    try {
      // Determine premium access for this request
      const analyticsUserId = req.session?.userId;
      const analyticsUser = analyticsUserId ? await storage.getUser(analyticsUserId) : null;
      const analyticsCanAccessPremium = canAccessPremiumLeagues(analyticsUser);

      // Get optional league filter from query params
      const leagueFilter = req.query.league as string | undefined;
      
      // Get all graded matches with full details for analytics
      const allGradedWithDetails = await db
        .select({
          matchId: matches.id,
          league: matches.league,
          startTime: matches.startTime,
          isMachineCorrect: grading.isMachineCorrect,
          machinePick: predictions.machinePick,
          confidencePct: predictions.confidencePct,
        })
        .from(grading)
        .innerJoin(matches, eq(grading.matchId, matches.id))
        .innerJoin(predictions, eq(predictions.matchId, matches.id));
      
      // Filter by active leagues first, then premium access, then by league if specified
      const allowedFiltered = allGradedWithDetails.filter(m => ALLOWED_LEAGUES.has(m.league));
      const accessFilteredGraded = analyticsCanAccessPremium
        ? allowedFiltered
        : allowedFiltered.filter(m => !isPremiumLeague(m.league));

      const filteredForDaily = leagueFilter && leagueFilter !== 'ALL'
        ? accessFilteredGraded.filter(m => m.league === leagueFilter)
        : accessFilteredGraded;
      
      // Daily performance breakdown (filtered by league)
      const dailyBreakdown: Record<string, { wins: number; total: number; units: number }> = {};
      filteredForDaily.forEach(match => {
        const dateKey = match.startTime.toISOString().substring(0, 10); // YYYY-MM-DD
        if (!dailyBreakdown[dateKey]) {
          dailyBreakdown[dateKey] = { wins: 0, total: 0, units: 0 };
        }
        dailyBreakdown[dateKey].total++;
        if (match.isMachineCorrect) {
          dailyBreakdown[dateKey].wins++;
          dailyBreakdown[dateKey].units += 1.0;
        } else {
          dailyBreakdown[dateKey].units -= 1.1;
        }
      });
      
      const dailyData = Object.entries(dailyBreakdown)
        .map(([date, data]) => ({
          date,
          wins: data.wins,
          losses: data.total - data.wins,
          winRate: ((data.wins / data.total) * 100).toFixed(1),
          units: data.units.toFixed(2),
          roi: ((data.units / data.total) * 100).toFixed(1),
        }))
        .sort((a, b) => b.date.localeCompare(a.date));
      
      // Helper function: Calculate recency decay weight
      const calculateRecencyWeight = (lastValidatedAt: Date | null): number => {
        if (!lastValidatedAt) return 0.4; // Never validated = low weight
        const daysSinceValidation = (Date.now() - new Date(lastValidatedAt).getTime()) / (1000 * 60 * 60 * 24);
        
        if (daysSinceValidation <= 7) return 1.0;   // Last week = full weight
        if (daysSinceValidation <= 30) return 0.85; // Last month = high weight
        if (daysSinceValidation <= 60) return 0.6;  // Last 2 months = medium weight
        return 0.3; // Older = low weight (stale patterns)
      };

      // Helper function: Calculate opponent strength multiplier
      const calculateOpponentMultiplier = (avgOpponentStrength: number): number => {
        // avgOpponentStrength is 0-1 scale (0 = weakest, 1 = strongest)
        // Validations against strong teams worth more
        if (avgOpponentStrength >= 0.75) return 2.0;   // Top 25% teams = 2x weight
        if (avgOpponentStrength >= 0.5) return 1.5;    // Mid-tier teams = 1.5x weight
        if (avgOpponentStrength >= 0.25) return 1.0;   // Lower mid-tier = 1x weight
        return 0.5; // Bottom teams = 0.5x weight
      };

      // Helper function: Calculate sample size confidence multiplier
      const calculateSampleSizeMultiplier = (totalTests: number): number => {
        if (totalTests >= 15) return 1.2;  // High confidence (15+ tests) = bonus
        if (totalTests >= 10) return 1.0;  // Good confidence
        if (totalTests >= 5) return 0.8;   // Acceptable confidence
        return 0.5; // Low confidence (<5 tests) = penalty
      };

      // TEAM POWER RANKINGS - ELO-BASED SYSTEM (SIMPLIFIED)
      // Get all teams — include premium leagues only for privileged users
      const baseLeagues = ['NBA', 'EPL', 'NFL', 'MLB', 'AFL', 'NHL', 'NRL'];
      const leaguesToQuery = analyticsCanAccessPremium
        ? [...baseLeagues, ...PREMIUM_LEAGUES]
        : baseLeagues;
      const allTeams = await db.query.teams.findMany({
        where: (teams, { inArray }) => inArray(teams.league, leaguesToQuery),
      });
      
      // Get all Elo ratings for all teams (latest)
      const allEloRatings = await db.query.teamEloDaily.findMany({
        orderBy: (teamEloDaily, { desc }) => [desc(teamEloDaily.date)],
      });
      
      // Get all graded matches for W-L records
      const allGradedMatches = await db.query.matches.findMany({
        where: (matches, { eq }) => eq(matches.status, 'FINAL'),
        columns: {
          id: true,
          homeTeamId: true,
          awayTeamId: true,
          scoreHome: true,
          scoreAway: true,
        },
      });
      
      // Build team rankings
      const teamRankings = allTeams.map((team) => {
        // Get latest Elo for this team
        const teamElos = allEloRatings.filter(e => e.teamId === team.id);
        const latestElo = teamElos.length > 0 ? teamElos[0] : null;
        const currentElo = latestElo ? latestElo.eloPost : 1500;
        
        // Compare latest vs previous entry to get the last recorded Elo change.
        // Using a fixed 7-day window fails when teams haven't played recently (the
        // latest entry is itself older than 7 days, so both "current" and "old"
        // land on the same record giving 0). Comparing to the second-most-recent
        // entry always gives a meaningful delta for any team with ≥2 entries.
        const prevElo = teamElos.length > 1 ? teamElos[1] : null;
        const eloChange = prevElo ? Math.round(currentElo - prevElo.eloPost) : 0;
        
        // Calculate W-L record
        let wins = 0;
        let losses = 0;
        allGradedMatches
          .filter(match => match.homeTeamId === team.id || match.awayTeamId === team.id)
          .forEach(match => {
            const isHome = match.homeTeamId === team.id;
            const won = isHome 
              ? match.scoreHome > match.scoreAway
              : match.scoreAway > match.scoreHome;
            
            if (won) wins++;
            else losses++;
          });
        
        return {
          teamName: team.name,
          league: team.league,
          eloRating: Math.round(currentElo),
          eloChange: eloChange,
          wins: wins,
          losses: losses,
          record: `${wins}-${losses}`,
        };
      });
      
      // Sort by Elo rating (highest to lowest)
      teamRankings.sort((a, b) => b.eloRating - a.eloRating);
      
      // Identify biggest movers (top riser and biggest faller)
      const biggestMoverUp = teamRankings.reduce((max, team) => 
        team.eloChange > max.eloChange ? team : max
      , teamRankings[0]);
      
      const biggestMoverDown = teamRankings.reduce((min, team) => 
        team.eloChange < min.eloChange ? team : min
      , teamRankings[0]);
      
      res.json({
        teamRankings,
        dailyPerformance: dailyData,
        biggestMovers: {
          up: biggestMoverUp,
          down: biggestMoverDown,
        },
      });
    } catch (error) {
      console.error("Error fetching analytics:", error);
      res.status(500).json({ message: "Failed to fetch analytics" });
    }
  });

  // Team-specific analytics endpoint
  app.get('/api/analytics/team/:league/:teamName', async (req: any, res) => {
    try {
      const leagueParam = decodeURIComponent(req.params.league);
      const teamName = decodeURIComponent(req.params.teamName);
      
      // Get team info scoped to league to prevent cross-league collisions
      const team = await storage.getTeamByNameAndLeague(teamName, leagueParam);
      if (!team) {
        return res.status(404).json({ message: 'Team not found' });
      }

      // Premium-only: team profiles require an active subscription regardless of league
      {
        const teamAnalyticsUser = req.session?.userId ? await storage.getUser(req.session.userId) : null;
        if (!canAccessPremiumLeagues(teamAnalyticsUser)) {
          return res.status(403).json({ message: 'Premium subscription required to view this team.' });
        }
      }
      
      // Get all team memories with validation stats (league-scoped to prevent cross-league collisions)
      const memories = await storage.getTeamMemoriesByName(teamName, leagueParam);
      
      // Get validation events for the team (league-scoped)
      const validationEvents = await storage.getTeamValidationEvents(teamName, leagueParam);
      
      // Get recent graded matches (league-scoped)
      const recentMatches = await storage.getTeamGradedMatches(teamName, 10, leagueParam);
      
      // Calculate weighted score breakdown
      const totalValidations = memories.reduce((sum, m) => sum + m.timesValidated, 0);
      const totalInvalidations = memories.reduce((sum, m) => sum + m.timesInvalidated, 0);
      const rawNetStrength = totalValidations - totalInvalidations;
      
      // Calculate weighted NET score with recency decay
      const now = new Date();
      const validationWeights = validationEvents
        .filter(event => event.validatedAt !== null)
        .map(event => {
          const daysSinceValidation = (now.getTime() - event.validatedAt!.getTime()) / (1000 * 60 * 60 * 24);
          const recencyWeight = Math.exp(-daysSinceValidation / 30); // Exponential decay
          const opponentMultiplier = event.opponentStrengthScore 
            ? 0.5 + (event.opponentStrengthScore * 1.5) // 0.5x to 2.0x
            : 1.0;
          const weight = recencyWeight * opponentMultiplier * (event.wasValidated ? 1 : -1);
          
          return {
            matchId: event.matchId,
            date: event.validatedAt!,
            wasValidated: event.wasValidated,
            recencyWeight: recencyWeight.toFixed(3),
            opponentMultiplier: opponentMultiplier.toFixed(2),
            finalWeight: weight.toFixed(3),
          };
        });
      
      const weightedNetStrength = validationWeights.reduce((sum, w) => sum + parseFloat(w.finalWeight), 0);
      
      // Calculate average confidence and sample size
      const avgConfidence = memories.length > 0
        ? memories.reduce((sum, m) => sum + (m.confidenceScore || 0), 0) / memories.length
        : 0;
      
      const totalSampleSize = memories.reduce((sum, m) => sum + m.timesValidated + m.timesInvalidated, 0);
      
      res.json({
        team: {
          id: team.id,
          name: team.name,
          league: team.league,
        },
        scoringBreakdown: {
          rawNetStrength,
          weightedNetStrength: weightedNetStrength.toFixed(1),
          avgConfidence: (avgConfidence * 100).toFixed(0),
          totalSampleSize,
          validationCount: validationEvents.length,
        },
        memories: memories.map(m => ({
          id: m.id,
          type: m.memoryType,
          insight: m.insight,
          timesValidated: m.timesValidated,
          timesInvalidated: m.timesInvalidated,
          confidenceScore: ((m.confidenceScore || 0) * 100).toFixed(0),
          avgOpponentStrength: m.avgOpponentStrength?.toFixed(2) || 'N/A',
          lastValidatedAt: m.lastValidatedAt?.toISOString() || null,
          lastSeenAt: m.lastSeenAt.toISOString(),
        })),
        validationHistory: validationWeights.slice(0, 50), // Last 50 validations
        recentMatches: recentMatches.map(m => ({
          matchId: m.match.id,
          date: m.match.startTime.toISOString().split('T')[0],
          opponent: m.match.homeTeamId === team.id ? m.awayTeam : m.homeTeam,
          wasHome: m.match.homeTeamId === team.id,
          score: `${m.match.scoreHome}-${m.match.scoreAway}`,
          machineResult: m.grading.isMachineCorrect ? 'CORRECT' : 'WRONG',
          machinePick: m.prediction?.machinePick || 'N/A',
        })),
      });
    } catch (error) {
      console.error("Error fetching team analytics:", error);
      res.status(500).json({ message: "Failed to fetch team analytics" });
    }
  });

  // ========== PUBLIC TRACK RECORD (results audit log) ==========

  app.get('/api/results', async (req, res) => {
    try {
      const league   = typeof req.query.league === 'string' && req.query.league !== 'ALL' ? req.query.league : null;
      const result   = typeof req.query.result === 'string' ? req.query.result : 'all'; // all|correct|incorrect|pending
      const status   = typeof req.query.status === 'string' ? req.query.status : 'all'; // all|upcoming|live|completed
      const page     = Math.max(1, parseInt(req.query.page as string) || 1);
      const limit    = 50;
      const offset   = (page - 1) * limit;

      const leagueParam = league;
      const resultParam = result;

      // Build result filter clause
      let resultClause = '';
      if (resultParam === 'correct')   resultClause = 'AND g.is_machine_correct = true';
      if (resultParam === 'incorrect') resultClause = 'AND g.is_machine_correct = false';
      if (resultParam === 'pending')   resultClause = 'AND g.is_machine_correct IS NULL';

      // Build status filter clause
      // Guard: a match is only ever "live" if start_time <= NOW() — the ESPN feed can
      // incorrectly mark future matches as LIVE, so we enforce the time boundary here.
      let statusClause = '';
      if (status === 'upcoming')  statusClause = "AND (m.status IN ('SCHEDULED','UPCOMING','PRE') OR (m.status IN ('LIVE','IN_PROGRESS','PROVISIONAL') AND m.start_time > NOW()))";
      if (status === 'live')      statusClause = "AND m.status IN ('LIVE','IN_PROGRESS','PROVISIONAL') AND m.start_time <= NOW()";
      if (status === 'completed')  statusClause = "AND m.status IN ('FINAL','COMPLETED')";

      const leagueClause = leagueParam ? `AND m.league = $1` : '';

      const queryParams: (string | number)[] = leagueParam ? [leagueParam, limit, offset] : [limit, offset];
      const limitIdx  = leagueParam ? '$2' : '$1';
      const offsetIdx = leagueParam ? '$3' : '$2';

      const dataQuery = `
        SELECT
          p.id            AS prediction_id,
          p.machine_pick,
          p.confidence_pct,
          p.analytics_win_prob,
          p.odds_logged_at,
          p.analysis_at,
          m.id            AS match_id,
          m.start_time,
          m.league,
          CASE
            WHEN m.start_time > NOW() AND m.status IN ('LIVE','IN_PROGRESS','PROVISIONAL')
            THEN 'SCHEDULED'
            ELSE m.status
          END             AS match_status,
          m.score_home,
          m.score_away,
          ht.name         AS home_team_name,
          awt.name        AS away_team_name,
          g.is_machine_correct,
          ol.home_moneyline,
          ol.away_moneyline,
          ol.draw_odds
        FROM predictions p
        JOIN matches m   ON p.match_id = m.id
        JOIN teams ht    ON m.home_team_id = ht.id
        JOIN teams awt   ON m.away_team_id = awt.id
        LEFT JOIN grading g ON g.match_id = m.id
        LEFT JOIN LATERAL (
          SELECT home_moneyline, away_moneyline, draw_odds
          FROM odds_log
          WHERE match_id = m.id
          ORDER BY fetched_at DESC
          LIMIT 1
        ) ol ON true
        WHERE 1=1 ${leagueClause} ${resultClause} ${statusClause}
        ORDER BY m.start_time DESC
        LIMIT ${limitIdx} OFFSET ${offsetIdx}
      `;

      const countParams: (string | number)[] = leagueParam ? [leagueParam] : [];
      const countQuery = `
        SELECT COUNT(*)::int AS total
        FROM predictions p
        JOIN matches m ON p.match_id = m.id
        LEFT JOIN grading g ON g.match_id = m.id
        WHERE 1=1 ${leagueClause} ${resultClause} ${statusClause}
      `;

      const [dataResult, countResult] = await Promise.all([
        pool.query(dataQuery, queryParams),
        pool.query(countQuery, countParams),
      ]);

      const totalRecords = countResult.rows[0]?.total ?? 0;
      const totalPages   = Math.ceil(totalRecords / limit);

      res.json({
        data: dataResult.rows,
        pagination: { page, limit, total: totalRecords, totalPages },
      });
    } catch (err: unknown) {
      console.error('Error fetching results audit log:', err instanceof Error ? err.message : err);
      res.status(500).json({ message: 'Failed to fetch results' });
    }
  });

  // Monthly Brier score trend (for charting calibration improvement)
  app.get('/api/brier-trend', async (_req, res) => {
    try {
      const { rows } = await pool.query<{ month: string; total: number; brier_score: number }>(`
        SELECT
          to_char(date_trunc('month', m.start_time), 'YYYY-MM') AS month,
          COUNT(*)::int AS total,
          ROUND(
            AVG(POWER(p.confidence_pct / 100.0 -
              CASE WHEN g.is_machine_correct THEN 1.0 ELSE 0.0 END, 2)
            )::numeric, 4
          )::float AS brier_score
        FROM predictions p
        JOIN matches m ON p.match_id = m.id
        JOIN grading  g ON g.match_id = m.id
        GROUP BY date_trunc('month', m.start_time)
        ORDER BY date_trunc('month', m.start_time) ASC
      `);
      res.json(rows);
    } catch (err: unknown) {
      console.error('Error fetching Brier trend:', err instanceof Error ? err.message : err);
      res.status(500).json({ message: 'Failed to fetch Brier trend' });
    }
  });

  // ========== AI FORECAST HISTORY ==========

  // Get AI's daily forecast prediction history with stats
  app.get('/api/ai-forecast-history', async (req, res) => {
    try {
      const { db } = await import('./db');
      const { predictions, grading, matches, teams } = await import('@shared/schema');
      const { desc, eq, isNotNull, sql } = await import('drizzle-orm');
      
      // Get recent predictions with grading results
      const recentPredictions = await db
        .select({
          predictionId: predictions.id,
          matchId: predictions.matchId,
          machinePick: predictions.machinePick,
          confidencePct: predictions.confidencePct,
          matchStartTime: matches.startTime,
          matchStatus: matches.status,
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          scoreHome: matches.scoreHome,
          scoreAway: matches.scoreAway,
          league: matches.league,
          isMachineCorrect: grading.isMachineCorrect,
        })
        .from(predictions)
        .innerJoin(matches, eq(predictions.matchId, matches.id))
        .leftJoin(grading, eq(predictions.matchId, grading.matchId))
        .orderBy(desc(matches.startTime))
        .limit(50);
      
      // Get team names
      const predictionsWithTeams = await Promise.all(
        recentPredictions.map(async (pred) => {
          const homeTeam = await storage.getTeam(pred.homeTeamId);
          const awayTeam = await storage.getTeam(pred.awayTeamId);
          return {
            ...pred,
            homeTeamName: homeTeam?.name || 'Unknown',
            awayTeamName: awayTeam?.name || 'Unknown',
          };
        })
      );
      
      // Calculate stats
      const graded = predictionsWithTeams.filter(p => p.isMachineCorrect !== null);
      const wins = graded.filter(p => p.isMachineCorrect === true).length;
      const losses = graded.filter(p => p.isMachineCorrect === false).length;
      const winRate = graded.length > 0 ? (wins / graded.length) * 100 : 0;
      
      // Get machine stats for streak info
      const machineStats = await storage.getMachineStats();
      
      res.json({
        predictions: predictionsWithTeams,
        stats: {
          totalPredictions: predictionsWithTeams.length,
          gradedPredictions: graded.length,
          wins,
          losses,
          winRate,
          currentStreak: machineStats.currentStreak,
          bestStreak: machineStats.bestStreak,
        },
      });
    } catch (error) {
      console.error("Error fetching AI forecast history:", error);
      res.status(500).json({ message: "Failed to fetch AI forecast history" });
    }
  });

  // ========== MY PICKS (USER PICK HISTORY) ==========

  // Get current user's pick history with stats
  app.get('/api/my-picks', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      
      // Get user's picks with full details
      const picks = await storage.getUserRecentPicks(userId, 50, userId);
      
      // Calculate stats
      let agreeWins = 0, agreeLosses = 0;
      let disagreeWins = 0, disagreeLosses = 0;
      let totalStars = 0;
      
      const gradedPicks = picks.filter((p: any) => p.wasCorrect !== null);
      
      for (const pick of gradedPicks) {
        const stars = pick.starsDelta || 0;
        totalStars += stars;
        
        if (pick.pickChoice === 'AGREE') {
          if (pick.wasCorrect) agreeWins++;
          else agreeLosses++;
        } else {
          if (pick.wasCorrect) disagreeWins++;
          else disagreeLosses++;
        }
      }
      
      const totalPicks = gradedPicks.length;
      const correctPicks = agreeWins + disagreeWins;
      const winRate = totalPicks > 0 ? (correctPicks / totalPicks) * 100 : 0;
      
      res.json({
        picks: picks.map((p: any) => ({
          pickId: p.pickId,
          pickChoice: p.pickChoice,
          pickCreatedAt: p.pickCreatedAt,
          matchId: p.matchId,
          homeTeamName: p.homeTeamName,
          awayTeamName: p.awayTeamName,
          machinePick: p.machinePick,
          wasCorrect: p.wasCorrect,
          starsDelta: p.starsDelta || 0,
          isGold: p.isGold,
          matchStatus: p.matchStatus,
        })),
        stats: {
          totalPicks,
          correctPicks,
          winRate,
          agreeWins,
          agreeLosses,
          disagreeWins,
          disagreeLosses,
          totalStars,
        },
      });
    } catch (error) {
      console.error("Error fetching user picks:", error);
      res.status(500).json({ message: "Failed to fetch picks" });
    }
  });

  // ========== SPREAD PREDICTIONS (AI LINES) ==========

  // Get all spread predictions with stats
  app.get('/api/spread-predictions', async (req, res) => {
    try {
      const { getPendingSpreadPredictions, getGradedSpreadPredictions, getSpreadPredictionStats } = await import('./services/spread-prediction-service');
      
      const [pending, graded, stats] = await Promise.all([
        getPendingSpreadPredictions(),
        getGradedSpreadPredictions(25),
        getSpreadPredictionStats(),
      ]);
      
      res.json({ pending, graded, stats });
    } catch (error) {
      console.error("Error fetching spread predictions:", error);
      res.status(500).json({ message: "Failed to fetch spread predictions" });
    }
  });

  // Get spread prediction for a specific match
  app.get('/api/spread-predictions/match/:matchId', async (req, res) => {
    try {
      const { matchId } = req.params;
      const { getSpreadPredictionByMatchId } = await import('./services/spread-prediction-service');
      
      const prediction = await getSpreadPredictionByMatchId(matchId);
      
      if (!prediction) {
        return res.status(404).json({ message: "No spread prediction found for this match" });
      }
      
      res.json(prediction);
    } catch (error) {
      console.error("Error fetching spread prediction by matchId:", error);
      res.status(500).json({ message: "Failed to fetch spread prediction" });
    }
  });

  // Get full spread predictions history (for modal)
  app.get('/api/spread-predictions/history', async (req, res) => {
    try {
      const { getGradedSpreadPredictions, getSpreadPredictionStats } = await import('./services/spread-prediction-service');
      
      const [graded, stats] = await Promise.all([
        getGradedSpreadPredictions(500),
        getSpreadPredictionStats(),
      ]);
      
      res.json({ graded, stats });
    } catch (error) {
      console.error("Error fetching spread predictions history:", error);
      res.status(500).json({ message: "Failed to fetch spread predictions history" });
    }
  });

  // Generate spread prediction for a match (moderator only)
  app.post('/api/spread-predictions/generate/:matchId', async (req: any, res) => {
    try {
      if (!req.isAuthenticated() || !req.user) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const user = await storage.getUser(req.user.id);
      if (!user?.isModerator && !user?.isAdmin) {
        return res.status(403).json({ message: "Moderator access required" });
      }
      
      const { matchId } = req.params;
      const match = await storage.getMatch(matchId);
      
      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }
      
      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);
      
      if (!homeTeam || !awayTeam) {
        return res.status(404).json({ message: "Teams not found" });
      }
      
      const { createSpreadPrediction } = await import('./services/spread-prediction-service');
      const prediction = await createSpreadPrediction(
        matchId,
        match.league,
        match.homeTeamId,
        match.awayTeamId,
        homeTeam.name,
        awayTeam.name
      );
      
      if (!prediction) {
        return res.status(400).json({ message: "Failed to generate prediction (only NBA supported currently)" });
      }
      
      res.json(prediction);
    } catch (error) {
      console.error("Error generating spread prediction:", error);
      res.status(500).json({ message: "Failed to generate spread prediction" });
    }
  });

  // Batch generate spread predictions for all NBA matches (admin only)
  app.post('/api/spread-predictions/generate-all', async (req: any, res) => {
    try {
      if (!req.isAuthenticated() || !req.user) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const user = await storage.getUser(req.user.id);
      if (!user?.isAdmin) {
        return res.status(403).json({ message: "Admin access required" });
      }
      
      const { createSpreadPrediction } = await import('./services/spread-prediction-service');
      
      // Get matches from all supported leagues without spread predictions
      const allMatches = await db.select({
        id: matches.id,
        league: matches.league,
        homeTeamId: matches.homeTeamId,
        awayTeamId: matches.awayTeamId,
      }).from(matches).where(
        or(
          eq(matches.league, 'NBA'),
          eq(matches.league, 'EPL'),
          eq(matches.league, 'NFL'),
          eq(matches.league, 'MLB')
        )
      );
      
      const { spreadPredictions } = await import('@shared/schema');
      const existingPredictions = await db.select({ matchId: spreadPredictions.matchId }).from(spreadPredictions);
      const existingMatchIds = new Set(existingPredictions.map(p => p.matchId));
      
      const matchesToProcess = allMatches.filter(m => !existingMatchIds.has(m.id));
      let created = 0;
      let failed = 0;
      
      for (const match of matchesToProcess.slice(0, 50)) {
        const homeTeam = await storage.getTeam(match.homeTeamId);
        const awayTeam = await storage.getTeam(match.awayTeamId);
        
        if (homeTeam && awayTeam) {
          const prediction = await createSpreadPrediction(
            match.id,
            match.league,
            match.homeTeamId,
            match.awayTeamId,
            homeTeam.name,
            awayTeam.name
          );
          if (prediction) created++;
          else failed++;
        }
      }
      
      res.json({ 
        message: `Generated ${created} spread predictions`, 
        created, 
        failed,
        remaining: matchesToProcess.length - 50 
      });
    } catch (error) {
      console.error("Error batch generating spread predictions:", error);
      res.status(500).json({ message: "Failed to generate spread predictions" });
    }
  });

  // Grade a spread prediction (moderator only)
  app.patch('/api/spread-predictions/:id/grade', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const user = await storage.getUser(userId);
      if (!user?.isModerator && !user?.isAdmin) {
        return res.status(403).json({ message: "Moderator access required" });
      }
      
      const { id } = req.params;
      const { spreadResult, totalResult, actualHomeScore, actualAwayScore } = req.body;
      
      if (!spreadResult || !totalResult) {
        return res.status(400).json({ message: "spreadResult and totalResult are required" });
      }
      
      const { gradeSpreadPrediction } = await import('./services/spread-prediction-service');
      const prediction = await gradeSpreadPrediction(
        id,
        spreadResult,
        totalResult,
        actualHomeScore,
        actualAwayScore
      );
      
      if (!prediction) {
        return res.status(404).json({ message: "Prediction not found" });
      }
      
      res.json(prediction);
    } catch (error) {
      console.error("Error grading spread prediction:", error);
      res.status(500).json({ message: "Failed to grade spread prediction" });
    }
  });

  // Auto-grade all ungraded spread predictions for FINAL matches (moderator only)
  app.post('/api/spread-predictions/auto-grade-all', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const user = await storage.getUser(userId);
      if (!user?.isModerator && !user?.isAdmin) {
        return res.status(403).json({ message: "Moderator access required" });
      }
      
      const { autoGradeSpreadPrediction } = await import('./services/spread-prediction-service');
      
      // Get all ungraded spread predictions for FINAL matches
      const allSpreadPreds = await db
        .select({
          id: spreadPredictions.id,
          matchId: spreadPredictions.matchId,
          spreadResult: spreadPredictions.spreadResult,
        })
        .from(spreadPredictions)
        .innerJoin(matches, eq(spreadPredictions.matchId, matches.id))
        .where(
          and(
            eq(matches.status, 'FINAL'),
            isNull(spreadPredictions.spreadResult)
          )
        );
      
      console.log(`[ADMIN] Found ${allSpreadPreds.length} ungraded spread predictions for FINAL matches`);
      
      let gradedCount = 0;
      let errorCount = 0;
      
      for (const pred of allSpreadPreds) {
        try {
          await autoGradeSpreadPrediction(pred.matchId);
          gradedCount++;
          console.log(`[ADMIN] Auto-graded spread prediction for match ${pred.matchId}`);
        } catch (error) {
          errorCount++;
          console.error(`[ADMIN] Error auto-grading spread prediction for match ${pred.matchId}:`, error);
        }
      }
      
      res.json({ 
        success: true, 
        gradedCount,
        errorCount,
        total: allSpreadPreds.length
      });
    } catch (error) {
      console.error("Error auto-grading spread predictions:", error);
      res.status(500).json({ message: "Failed to auto-grade spread predictions" });
    }
  });

  // Batch validate all team memories against historical graded matches (premium only)
  app.post('/api/analytics/batch-validate', async (req: any, res) => {
    try {
      console.log('[BATCH VALIDATE] Starting batch validation of team memories...');
      
      // Get all team memories
      const allMemories = await db.select().from(teamPerformanceMemory);
      console.log(`[BATCH VALIDATE] Found ${allMemories.length} total memories`);
      
      // Get all graded matches with details
      const gradedMatches = await db
        .select({
          matchId: matches.id,
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          isMachineCorrect: grading.isMachineCorrect,
          machinePick: predictions.machinePick,
        })
        .from(grading)
        .innerJoin(matches, eq(grading.matchId, matches.id))
        .innerJoin(predictions, eq(predictions.matchId, matches.id));
      
      console.log(`[BATCH VALIDATE] Found ${gradedMatches.length} graded matches`);
      
      let validatedCount = 0;
      let skippedCount = 0;
      
      // Collect all updates to batch them
      const updates: Array<{ id: string; validated: number; invalidated: number }> = [];
      
      // Validate each memory against relevant matches
      for (const memory of allMemories) {
        // Find matches involving this team
        const relevantMatches = gradedMatches.filter(m => 
          m.homeTeamId === memory.teamId || m.awayTeamId === memory.teamId
        );
        
        if (relevantMatches.length === 0) {
          skippedCount++;
          continue;
        }
        
        let memoryValidations = 0;
        let memoryInvalidations = 0;
        
        for (const match of relevantMatches) {
          // Convert machinePick to lowercase for case-insensitive comparison
          const pickLower = match.machinePick?.toLowerCase();
          
          // Skip matches where Machine didn't pick home or away (e.g., draws, null picks)
          if (pickLower !== 'home' && pickLower !== 'away') {
            continue; // Don't count these as validations or invalidations
          }
          
          const teamIsHome = match.homeTeamId === memory.teamId;
          const machinePickedThisTeam = (teamIsHome && pickLower === 'home') || 
                                         (!teamIsHome && pickLower === 'away');
          
          // Validation logic:
          // - Strength + Machine picked team + Machine correct = VALIDATE
          // - Weakness + Machine picked against team + Machine correct = VALIDATE
          // - Otherwise = INVALIDATE
          if (memory.memoryType === 'strength') {
            if (machinePickedThisTeam && match.isMachineCorrect) {
              memoryValidations++;
            } else if (!machinePickedThisTeam && !match.isMachineCorrect) {
              memoryValidations++; // Strength helped even when Machine picked against
            } else {
              memoryInvalidations++;
            }
          } else { // weakness
            if (!machinePickedThisTeam && match.isMachineCorrect) {
              memoryValidations++; // Weakness was correctly identified
            } else if (machinePickedThisTeam && !match.isMachineCorrect) {
              memoryValidations++; // Machine wrongly trusted despite weakness
            } else {
              memoryInvalidations++;
            }
          }
        }
        
        // Collect update for batch processing
        if (memoryValidations > 0 || memoryInvalidations > 0) {
          updates.push({
            id: memory.id,
            validated: memoryValidations,
            invalidated: memoryInvalidations,
          });
          validatedCount++;
        }
      }
      
      // Batch update all memories using optimized SQL with CASE statements for better performance
      console.log(`[BATCH VALIDATE] Applying ${updates.length} updates with bulk SQL...`);
      
      if (updates.length > 0) {
        // Import Bayesian reliability calculator
        const { calculateBayesianReliability } = await import('./services/ml/bayesian-reliability');
        
        // Update each memory individually to calculate and store Bayesian reliability
        for (const update of updates) {
          const memory = allMemories.find(m => m.id === update.id);
          if (!memory) continue;
          
          const newValidated = memory.timesValidated + update.validated;
          const newInvalidated = memory.timesInvalidated + update.invalidated;
          const bayesianReliability = calculateBayesianReliability(newValidated, newInvalidated);
          
          await db
            .update(teamPerformanceMemory)
            .set({
              timesValidated: newValidated,
              timesInvalidated: newInvalidated,
              bayesianReliability,
              lastValidatedAt: new Date(),
            })
            .where(eq(teamPerformanceMemory.id, update.id));
        }
      }
      
      console.log(`[BATCH VALIDATE] Complete! Validated: ${validatedCount}, Skipped: ${skippedCount}`);
      
      res.json({
        success: true,
        memoriesProcessed: allMemories.length,
        memoriesValidated: validatedCount,
        memoriesSkipped: skippedCount,
        matchesAnalyzed: gradedMatches.length,
      });
    } catch (error) {
      console.error('[BATCH VALIDATE] Error:', error);
      console.error('[BATCH VALIDATE] Error stack:', error instanceof Error ? error.stack : 'No stack trace');
      res.status(500).json({ message: "Batch validation failed" });
    }
  });

  // ML Metrics Trends - Get Brier Score and Log Loss over time (Phase 4)
  app.get('/api/ml/metrics-trends', async (req, res) => {
    try {
      const { days, league } = req.query;
      const dayLimit = days ? parseInt(days as string) : 30;
      
      // If league filter is specified, calculate metrics on-the-fly
      if (league && league !== 'ALL') {
        // Get graded predictions for this league with their outcomes
        const gradedData = await db
          .select({
            confidencePct: predictions.confidencePct,
            isMachineCorrect: grading.isMachineCorrect,
            finalizedAt: grading.finalizedAt,
          })
          .from(predictions)
          .innerJoin(matches, eq(predictions.matchId, matches.id))
          .innerJoin(grading, eq(predictions.matchId, grading.matchId))
          .where(eq(matches.league, league as string))
          .orderBy(grading.finalizedAt);
        
        if (gradedData.length === 0) {
          return res.json([]);
        }
        
        // Group by date and calculate metrics per day
        const metricsMap = new Map<string, { brier: number[], logLoss: number[] }>();
        
        gradedData.forEach(row => {
          if (row.finalizedAt && row.isMachineCorrect !== null) {
            const date = new Date(row.finalizedAt).toISOString().split('T')[0];
            if (!metricsMap.has(date)) {
              metricsMap.set(date, { brier: [], logLoss: [] });
            }
            
            const p = (row.confidencePct || 50) / 100;
            const outcome = row.isMachineCorrect ? 1 : 0;
            
            // Brier score: (p - outcome)^2
            const brierScore = Math.pow(p - outcome, 2);
            
            // Log loss: -[outcome*log(p) + (1-outcome)*log(1-p)]
            const pClamped = Math.max(0.001, Math.min(0.999, p));
            const logLoss = -1 * (outcome * Math.log(pClamped) + (1 - outcome) * Math.log(1 - pClamped));
            
            metricsMap.get(date)!.brier.push(brierScore);
            metricsMap.get(date)!.logLoss.push(logLoss);
          }
        });
        
        // Convert to array and calculate averages
        const results = Array.from(metricsMap.entries())
          .map(([date, metrics]) => ({
            date,
            season: '2024-25',
            brierScore: metrics.brier.reduce((a, b) => a + b, 0) / metrics.brier.length,
            logLoss: metrics.logLoss.reduce((a, b) => a + b, 0) / metrics.logLoss.length,
            sampleSize: metrics.brier.length,
          }))
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(-dayLimit);
        
        return res.json(results);
      }
      
      // No league filter - use pre-computed daily metrics
      const metricsData = await db
        .select()
        .from(modelMetricsDaily)
        .orderBy(sql`${modelMetricsDaily.metricDate} DESC`)
        .limit(dayLimit);
      
      // Reverse to show oldest to newest for charts
      const sortedMetrics = metricsData.reverse();
      
      // Return array directly (frontend expects MetricsTrend[])
      res.json(sortedMetrics.map(m => ({
        date: m.metricDate,
        season: m.season,
        brierScore: m.brier,
        logLoss: m.logloss,
        sampleSize: m.n,
      })));
    } catch (error) {
      console.error("Error fetching ML metrics trends:", error);
      res.status(500).json({ message: "Failed to fetch metrics trends" });
    }
  });

  // Calibration Data - Get data for calibration curve (Phase 4)
  app.get('/api/ml/calibration-curve', async (req, res) => {
    try {
      const { season, league } = req.query;
      
      // If league filter is specified, calculate calibration on-the-fly
      if (league && league !== 'ALL') {
        // Get graded predictions for this league
        const gradedData = await db
          .select({
            confidencePct: predictions.confidencePct,
            isMachineCorrect: grading.isMachineCorrect,
          })
          .from(predictions)
          .innerJoin(matches, eq(predictions.matchId, matches.id))
          .innerJoin(grading, eq(predictions.matchId, grading.matchId))
          .where(eq(matches.league, league as string));
        
        if (gradedData.length < 10) {
          return res.json([]);
        }
        
        // Group predictions into confidence buckets and calculate actual win rate
        const buckets: { [key: number]: { count: number; wins: number } } = {};
        const bucketSize = 0.1; // 10% buckets
        
        gradedData.forEach(row => {
          const p = (row.confidencePct || 50) / 100;
          const bucketKey = Math.floor(p / bucketSize) * bucketSize;
          if (!buckets[bucketKey]) {
            buckets[bucketKey] = { count: 0, wins: 0 };
          }
          buckets[bucketKey].count++;
          if (row.isMachineCorrect) {
            buckets[bucketKey].wins++;
          }
        });
        
        // Convert to calibration points
        const calibrationPoints = Object.entries(buckets)
          .filter(([_, data]) => data.count >= 5) // Require minimum samples per bucket
          .map(([bucket, data]) => ({
            predicted: parseFloat(bucket) + bucketSize / 2, // Center of bucket
            calibrated: data.wins / data.count,
            pIn: parseFloat(bucket) + bucketSize / 2,
            pOut: data.wins / data.count,
          }))
          .sort((a, b) => a.pIn - b.pIn);
        
        return res.json(calibrationPoints);
      }
      
      // No league filter - use pre-computed isotonic mappings
      const calibrationData = season
        ? await db
            .select()
            .from(calibrationIsotonic)
            .where(eq(calibrationIsotonic.season, season as string))
            .orderBy(calibrationIsotonic.pIn)
        : await db
            .select()
            .from(calibrationIsotonic)
            .orderBy(calibrationIsotonic.pIn);
      
      if (calibrationData.length === 0) {
        return res.json([]);
      }
      
      // Return array directly (frontend expects CalibrationPoint[] with predicted/calibrated keys)
      res.json(calibrationData.map(row => ({
        predicted: row.pIn,
        calibrated: row.pOut,
        pIn: row.pIn,    // Keep for compatibility
        pOut: row.pOut,  // Keep for compatibility
      })));
    } catch (error) {
      console.error("Error fetching calibration curve data:", error);
      res.status(500).json({ message: "Failed to fetch calibration data" });
    }
  });

  // Weight Evolution - Get how learned weights change over time (Phase 4)
  app.get('/api/ml/weight-evolution', async (req, res) => {
    try {
      // Get all model coefficients ordered by season
      const weightsData = await db
        .select()
        .from(modelCoeffs)
        .orderBy(modelCoeffs.updatedAt);
      
      // Return array directly (frontend expects WeightEvolution[])
      res.json(weightsData.map(w => {
        const coef = w.coef as any;
        // Extract normalized weights from coefficients object
        const normalizedWeights = coef.normalizedWeights || coef;
        
        return {
          season: w.season,
          elo: normalizedWeights.elo || 0,
          teamStats: normalizedWeights.teamStats || 0,
          injuries: normalizedWeights.injuries || 0,
          h2h: normalizedWeights.h2h || 0,
          rest: normalizedWeights.rest || 0,
          home: normalizedWeights.home || 0,
        };
      }));
    } catch (error) {
      console.error("Error fetching weight evolution:", error);
      res.status(500).json({ message: "Failed to fetch weight evolution" });
    }
  });

  // Elo Trends - Get Elo rating trends for top teams (Phase 4)
  app.get('/api/ml/elo-trends', async (req, res) => {
    try {
      const { league, days, teamIds } = req.query;
      const dayLimit = days ? parseInt(days as string) : 90;
      
      // Calculate date range
      const endDate = new Date();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - dayLimit);
      
      const startDateStr = startDate.toISOString().split('T')[0];
      const endDateStr = endDate.toISOString().split('T')[0];
      
      // Build query
      const eloData = await db
        .select({
          teamId: teamEloDaily.teamId,
          teamName: teams.name,
          league: teams.league,
          date: teamEloDaily.date,
          eloPost: teamEloDaily.eloPost,
        })
        .from(teamEloDaily)
        .innerJoin(teams, eq(teamEloDaily.teamId, teams.id))
        .where(sql`${teamEloDaily.date} >= ${startDateStr} AND ${teamEloDaily.date} <= ${endDateStr}`)
        .orderBy(teamEloDaily.date);
      
      // Filter by league if specified
      let filteredData = eloData;
      if (league) {
        filteredData = eloData.filter(e => e.league === league);
      }
      
      // Filter by team IDs if specified
      if (teamIds) {
        const teamIdArray = (teamIds as string).split(',');
        filteredData = filteredData.filter(e => teamIdArray.includes(e.teamId));
      }
      
      // Group by team NAME (frontend expects Record<teamName, EloDataPoint[]>)
      const teamMap: Record<string, Array<{date: string, eloRating: number}>> = {};
      filteredData.forEach(row => {
        if (!teamMap[row.teamName]) {
          teamMap[row.teamName] = [];
        }
        teamMap[row.teamName].push({
          date: row.date,
          eloRating: row.eloPost,
        });
      });
      
      // Return object directly (frontend expects Record<string, EloDataPoint[]>)
      res.json(teamMap);
    } catch (error) {
      console.error("Error fetching Elo trends:", error);
      res.status(500).json({ message: "Failed to fetch Elo trends" });
    }
  });

  // Team Elo Data - Get individual team Elo rating, rank, and trend (premium only)
  app.get('/api/analytics/team/:league/:teamName/elo', async (req: any, res) => {
    try {
      const leagueParam = decodeURIComponent(req.params.league);
      const teamName = decodeURIComponent(req.params.teamName);
      
      // Find the team scoped to league to prevent cross-league collisions
      const team = await db
        .select()
        .from(teams)
        .where(and(eq(teams.name, teamName), eq(teams.league, leagueParam)))
        .limit(1);
      
      if (team.length === 0) {
        return res.status(404).json({ message: "Team not found" });
      }
      
      const teamData = team[0];

      // Gate premium leagues
      {
        const eloUser = req.session?.userId ? await storage.getUser(req.session.userId) : null;
        if (!canAccessPremiumLeagues(eloUser)) {
          return res.status(403).json({ message: 'Premium subscription required to view this team.' });
        }
      }
      
      // Get the most recent Elo rating for this team
      const latestElo = await db
        .select()
        .from(teamEloDaily)
        .where(eq(teamEloDaily.teamId, teamData.id))
        .orderBy(sql`${teamEloDaily.date} DESC`)
        .limit(1);
      
      if (latestElo.length === 0) {
        return res.json({
          hasData: false,
          message: "No Elo data available for this team yet",
        });
      }
      
      const currentElo = latestElo[0];
      
      // Get all latest Elo ratings for the same league to calculate rank
      const allTeamsLatestElo = await db
        .select({
          teamId: teamEloDaily.teamId,
          teamName: teams.name,
          eloRating: teamEloDaily.eloPost,
          date: teamEloDaily.date,
        })
        .from(teamEloDaily)
        .innerJoin(teams, eq(teamEloDaily.teamId, teams.id))
        .where(
          sql`${teams.league} = ${teamData.league} AND ${teamEloDaily.date} = (
            SELECT MAX(date) FROM team_elo_daily WHERE team_id = ${teamEloDaily.teamId}
          )`
        )
        .orderBy(sql`${teamEloDaily.eloPost} DESC`);
      
      // Find rank — compare as strings to avoid type mismatch
      const rankIndex = allTeamsLatestElo.findIndex(t => String(t.teamId) === String(teamData.id));
      const rank = rankIndex >= 0 ? rankIndex + 1 : null;
      
      // Get the previous Elo entry (second-most-recent) for trend calculation.
      // Comparing latest vs previous entry is more reliable than a fixed 7-day
      // window because for many teams the latest entry is itself older than 7
      // days, causing a 7-day comparison to land on the same record (giving 0).
      const prevEloEntry = await db
        .select()
        .from(teamEloDaily)
        .where(
          sql`${teamEloDaily.teamId} = ${teamData.id} AND ${teamEloDaily.date} < ${currentElo.date}`
        )
        .orderBy(sql`${teamEloDaily.date} DESC`)
        .limit(1);
      
      const eloChange = prevEloEntry.length > 0 
        ? currentElo.eloPost - prevEloEntry[0].eloPost 
        : 0;
      
      // Determine trend
      let trend = 'stable';
      if (eloChange > 5) trend = 'rising';
      else if (eloChange < -5) trend = 'falling';
      
      res.json({
        hasData: true,
        teamId: teamData.id,
        teamName: teamData.name,
        league: teamData.league,
        currentElo: Math.round(currentElo.eloPost),
        rank,
        totalTeams: allTeamsLatestElo.length,
        eloChange7d: Math.round(eloChange),
        trend,
        lastUpdated: currentElo.date,
      });
    } catch (error) {
      console.error("Error fetching team Elo data:", error);
      res.status(500).json({ message: "Failed to fetch team Elo data" });
    }
  });

  // Team Box Plus/Minus (BPM) - Net rating from match history
  app.get('/api/analytics/team/:league/:teamName/bpm', async (req: any, res) => {
    try {
      const leagueParam = decodeURIComponent(req.params.league);
      const teamName = decodeURIComponent(req.params.teamName);
      
      // Find the team scoped to league to prevent cross-league collisions
      const team = await db
        .select()
        .from(teams)
        .where(and(eq(teams.name, teamName), eq(teams.league, leagueParam)))
        .limit(1);
      
      if (team.length === 0) {
        return res.status(404).json({ message: "Team not found" });
      }
      
      const teamData = team[0];

      // Gate premium leagues
      {
        const bpmUser = req.session?.userId ? await storage.getUser(req.session.userId) : null;
        if (!canAccessPremiumLeagues(bpmUser)) {
          return res.status(403).json({ message: 'Premium subscription required to view this team.' });
        }
      }
      
      // Calculate BPM using the spread prediction service
      const bpm = await calculateTeamBPM(teamData.id, teamData.league);
      
      if (bpm.gamesPlayed === 0) {
        return res.json({
          hasData: false,
          message: "No completed games found for this team",
        });
      }
      
      res.json({
        hasData: true,
        teamId: teamData.id,
        teamName: teamData.name,
        league: teamData.league,
        offensiveRating: bpm.offensiveRating,
        defensiveRating: bpm.defensiveRating,
        netRating: bpm.netRating,
        gamesPlayed: bpm.gamesPlayed,
      });
    } catch (error) {
      console.error("Error fetching team BPM data:", error);
      res.status(500).json({ message: "Failed to fetch team BPM data" });
    }
  });

  // Team Player Impact - Get individual player impact data for a team
  app.get('/api/analytics/team/:league/:teamName/players', async (req: any, res) => {
    try {
      const leagueParam = decodeURIComponent(req.params.league);
      const teamName = decodeURIComponent(req.params.teamName);
      
      // Find the team scoped to league to prevent cross-league collisions
      const team = await db
        .select()
        .from(teams)
        .where(and(eq(teams.name, teamName), eq(teams.league, leagueParam)))
        .limit(1);
      
      if (team.length === 0) {
        return res.status(404).json({ message: "Team not found" });
      }
      
      const teamData = team[0];

      // Gate premium leagues
      {
        const playersUser = req.session?.userId ? await storage.getUser(req.session.userId) : null;
        if (!canAccessPremiumLeagues(playersUser)) {
          return res.status(403).json({ message: 'Premium subscription required to view this team.' });
        }
      }

      // For NBA and NRL teams: compute player impact dynamically from box score
      // data (player_game_stats table) using the sport-appropriate formula.
      // NBA  → Estimated Box Plus/Minus (eBPM) per 36 min
      // NRL  → Estimated Try Contribution (eTC) per 80 min
      if (teamData.league === 'NBA' || teamData.league === 'NRL') {
        const isNRL = teamData.league === 'NRL';
        const { getTeamPlayerImpacts } = await import('./services/ml/player-impact-calculator');
        // NRL data collection is ongoing — allow 1 game minimum so players appear as soon as any match is scraped
        const minGames = isNRL ? 1 : undefined;
        const metrics = await getTeamPlayerImpacts(teamData.id, undefined, teamData.league, minGames);

        if (metrics.length === 0) {
          // NRL fallback: serve moderator-entered player_impact rows if available
          if (isNRL) {
            const nrlPosMap: Record<string, [number, string]> = {
              'Halfback': [9, 'HALFBACK'], 'Half': [9, 'HALFBACK'],
              'Five-eighth': [8, 'FIVE-EIGHTH'], 'Hooker': [8, 'HOOKER'],
              'Fullback': [7, 'FULLBACK'],
              'Winger': [6, 'WINGER'], 'Centre': [6, 'CENTRE'],
              'Second-row': [6, 'SECOND-ROW'], 'Lock': [6, 'LOCK'],
              'Prop': [5, 'PROP'],
            };
            const fallbackRows = await db
              .select()
              .from(playerImpact)
              .where(eq(playerImpact.teamId, teamData.id))
              .orderBy(desc(playerImpact.rating), desc(playerImpact.gameDate))
              .limit(25);

            if (fallbackRows.length > 0) {
              const fallbackPlayers = fallbackRows.map(p => {
                const pos = p.position ?? '';
                const [imp, role] = nrlPosMap[pos] ?? [5, pos || 'PLAYER'];
                const rawRating = p.rating ?? imp;
                const importanceRating = Math.min(10, Math.max(1, Math.round(rawRating)));
                const tier: 'HIGH' | 'MEDIUM' | 'LOW' = importanceRating >= 8 ? 'HIGH' : importanceRating >= 5 ? 'MEDIUM' : 'LOW';
                return {
                  playerName: p.playerName,
                  tier,
                  netRating: 0,
                  estimatedBPM: 0,
                  projectedMinutes: 0,
                  importanceRating,
                  roleTag: role,
                  status: p.status ?? 'ACTIVE',
                  injuryDescription: p.injuryDescription ?? null,
                  gameDate: null,
                };
              });
              return res.json({
                hasData: true,
                teamId: teamData.id,
                teamName: teamData.name,
                league: teamData.league,
                players: fallbackPlayers,
              });
            }

            return res.json({
              hasData: false,
              teamId: teamData.id,
              teamName: teamData.name,
              league: teamData.league,
              players: [],
              message: "Collecting NRL player data — check back after the next match",
            });
          }

          return res.json({
            hasData: false,
            teamId: teamData.id,
            teamName: teamData.name,
            league: teamData.league,
            players: [],
            message: "No box score data available yet for this team",
          });
        }

        const enrichedPlayers = metrics.map(m => {
          const minutes = m.avgMinutes;
          const eScore = m.estimatedBPM; // eBPM for NBA, eTC for NRL

          let tier: 'HIGH' | 'MEDIUM' | 'LOW' = 'LOW';

          if (isNRL) {
            // NRL: full-game players average 60-80 min; interchange 20-59 min; reserve <20 min
            if (minutes >= 55 || eScore >= 3) tier = 'HIGH';
            else if (minutes >= 20 || eScore >= 0) tier = 'MEDIUM';
          } else {
            // NBA thresholds
            if (minutes >= 28 || eScore >= 3) tier = 'HIGH';
            else if (minutes >= 18 || eScore >= 0) tier = 'MEDIUM';
          }

          // Role tag
          let roleTag: string;
          if (isNRL) {
            // NRL: STARTER 60+ min, INTERCHANGE 20-59 min, RESERVE <20 min
            if (m.impactTier === 'star' || minutes >= 60) roleTag = 'STARTER';
            else if (minutes >= 20) roleTag = 'INTERCHANGE';
            else roleTag = 'RESERVE';
          } else {
            const nbaRoleTagMap: Record<string, string> = {
              star: 'STAR',
              starter: 'STARTER',
              rotation: 'ROTATION',
              bench: 'BENCH',
            };
            roleTag = nbaRoleTagMap[m.impactTier] || 'UNKNOWN';
          }

          // Importance rating 1-10
          // NRL: full game = 80 min (÷80 gives ~0.75 base × 6 = ~4.5, plus eTC bonus)
          // NBA: half = 40 min (÷40 gives ~0.7 base × 6 = ~4.2, plus eBPM bonus)
          const minutesDivisor = isNRL ? 80 : 40;
          const importanceRating = Math.min(10, Math.max(1,
            Math.round(
              (minutes / minutesDivisor) * 6.0 +
              Math.max(eScore * 0.35, 0)
            )
          ));

          return {
            playerName: m.playerName,
            tier,
            netRating: parseFloat(eScore.toFixed(1)),
            estimatedBPM: parseFloat(eScore.toFixed(2)),
            projectedMinutes: parseFloat(minutes.toFixed(1)),
            importanceRating,
            roleTag,
            status: 'ACTIVE',
            injuryDescription: null,
            gameDate: null,
          };
        });

        // Sort: importanceRating DESC primary, then tier as tiebreaker
        const tierOrder: Record<string, number> = { 'HIGH': 0, 'MEDIUM': 1, 'LOW': 2 };
        enrichedPlayers.sort((a, b) => {
          if (b.importanceRating !== a.importanceRating) {
            return b.importanceRating - a.importanceRating;
          }
          return tierOrder[a.tier] - tierOrder[b.tier];
        });

        return res.json({
          hasData: true,
          teamId: teamData.id,
          teamName: teamData.name,
          league: teamData.league,
          players: enrichedPlayers.slice(0, isNRL ? 19 : 15),
        });
      }

      // Non-NBA leagues: use live API sources via unified team-players service
      // (EPL → ESPN soccer roster + injuries, NFL → ESPN NFL roster + injuries,
      //  MLB → ESPN MLB roster + injuries, AFL → afltables season game stats)
      const { getTeamPlayersForProfile } = await import('./services/team-players');
      const liveResult = await getTeamPlayersForProfile(teamData.name, teamData.league);

      res.json({
        hasData: liveResult.hasData,
        teamId: teamData.id,
        teamName: teamData.name,
        league: teamData.league,
        players: liveResult.players,
        message: liveResult.message,
      });
    } catch (error) {
      console.error("Error fetching team player impact data:", error);
      res.status(500).json({ message: "Failed to fetch player impact data" });
    }
  });

  // Player Prop Patterns - per-player statistical tendencies for NBA teams
  app.get('/api/analytics/team/:league/:teamName/player-patterns', async (req: any, res) => {
    try {
      const leagueParam = decodeURIComponent(req.params.league);
      const teamName = decodeURIComponent(req.params.teamName);

      // Find the team scoped to league to prevent cross-league collisions
      const team = await db
        .select()
        .from(teams)
        .where(and(eq(teams.name, teamName), eq(teams.league, leagueParam)))
        .limit(1);

      if (team.length === 0) {
        return res.status(404).json({ message: "Team not found" });
      }

      const teamData = team[0];

      // Gate premium leagues
      {
        const ppUser = req.session?.userId ? await storage.getUser(req.session.userId) : null;
        if (!canAccessPremiumLeagues(ppUser)) {
          return res.status(403).json({ message: 'Premium subscription required to view this team.' });
        }
      }

      const league = teamData.league ?? '';

      // Supported leagues for player pattern analysis (all 7 sports)
      const isNBA = league === 'NBA';
      const isHockey = league === 'NHL';
      const isSoccer = league === 'EPL';
      const isNFL = league === 'NFL';
      const isMLB = league === 'MLB';
      const isAFL = league === 'AFL';
      const isNRL = league === 'NRL';

      const sportType: 'nba' | 'hockey' | 'soccer' | 'nfl' | 'mlb' | 'afl' | 'nrl' | 'unsupported' =
        isNBA ? 'nba' :
        isHockey ? 'hockey' :
        isSoccer ? 'soccer' :
        isNFL ? 'nfl' :
        isMLB ? 'mlb' :
        isAFL ? 'afl' :
        isNRL ? 'nrl' :
        'unsupported';

      if (sportType === 'unsupported') {
        return res.json({
          hasData: false,
          league,
          message: "Player pattern analytics not available for this sport",
          players: [],
          sportType,
        });
      }

      // Rolling 12-month window covers any full season
      const now = new Date();
      const seasonCutoff = new Date(now);
      seasonCutoff.setMonth(seasonCutoff.getMonth() - 12);

      // Fetch player game stats for this team joined with match info
      const rawStats = await db
        .select({
          playerName: playerGameStats.playerName,
          position: playerGameStats.position,
          // NBA stats
          points: playerGameStats.points,
          rebounds: playerGameStats.rebounds,
          assists: playerGameStats.assists,
          steals: playerGameStats.steals,
          blocks: playerGameStats.blocks,
          turnovers: playerGameStats.turnovers,
          fieldGoalsMade: playerGameStats.fieldGoalsMade,
          fieldGoalsAttempted: playerGameStats.fieldGoalsAttempted,
          plusMinus: playerGameStats.plusMinus,
          // Hockey / Soccer stats
          goals: playerGameStats.goals,
          shots: playerGameStats.shots,
          shotsOnTarget: playerGameStats.shotsOnTarget,
          saves: playerGameStats.saves,
          tackles: playerGameStats.tackles,
          // NFL stats
          passingYards: playerGameStats.passingYards,
          passingTouchdowns: playerGameStats.passingTouchdowns,
          passAttempts: playerGameStats.passAttempts,
          passCompletions: playerGameStats.passCompletions,
          interceptionsThrown: playerGameStats.interceptionsThrown,
          rushingYards: playerGameStats.rushingYards,
          rushingTouchdowns: playerGameStats.rushingTouchdowns,
          rushingAttempts: playerGameStats.rushingAttempts,
          receivingYards: playerGameStats.receivingYards,
          receivingTouchdowns: playerGameStats.receivingTouchdowns,
          receptions: playerGameStats.receptions,
          targets: playerGameStats.targets,
          // MLB stats
          atBats: playerGameStats.atBats,
          hits: playerGameStats.hits,
          runs: playerGameStats.runs,
          rbi: playerGameStats.rbi,
          homeRuns: playerGameStats.homeRuns,
          walks: playerGameStats.walks,
          strikeoutsBatter: playerGameStats.strikeoutsBatter,
          inningsPitched: playerGameStats.inningsPitched,
          earnedRuns: playerGameStats.earnedRuns,
          strikeoutsPitcher: playerGameStats.strikeoutsPitcher,
          walksPitcher: playerGameStats.walksPitcher,
          hitsAllowed: playerGameStats.hitsAllowed,
          // AFL stats
          disposals: playerGameStats.disposals,
          kicks: playerGameStats.kicks,
          handballs: playerGameStats.handballs,
          marks: playerGameStats.marks,
          behinds: playerGameStats.behinds,
          hitOuts: playerGameStats.hitOuts,
          // Universal
          minutes: playerGameStats.minutes,
          isStarter: playerGameStats.isStarter,
          matchId: playerGameStats.matchId,
          startTime: matches.startTime,
          isHome: sql<boolean>`(${matches.homeTeamId} = ${teamData.id})`,
        })
        .from(playerGameStats)
        .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
        .where(and(
          eq(playerGameStats.teamId, teamData.id),
          inArray(matches.status, ['FINAL', 'completed']),
          gte(matches.startTime, seasonCutoff)
        ))
        .orderBy(desc(matches.startTime));

      if (rawStats.length === 0) {
        return res.json({
          hasData: false,
          league,
          message: "No box score data available yet for this team",
          players: [],
          sportType,
        });
      }

      // Define a typed row shape for callbacks to avoid implicit any in reduce/filter/map
      type StatRow = {
        playerName: string;
        position: string | null;
        points: number | null;
        rebounds: number | null;
        assists: number | null;
        steals: number | null;
        blocks: number | null;
        turnovers: number | null;
        fieldGoalsMade: number | null;
        fieldGoalsAttempted: number | null;
        plusMinus: number | null;
        goals: number | null;
        shots: number | null;
        shotsOnTarget: number | null;
        saves: number | null;
        tackles: number | null;
        passingYards: number | null;
        passingTouchdowns: number | null;
        passAttempts: number | null;
        passCompletions: number | null;
        interceptionsThrown: number | null;
        rushingYards: number | null;
        rushingTouchdowns: number | null;
        rushingAttempts: number | null;
        receivingYards: number | null;
        receivingTouchdowns: number | null;
        receptions: number | null;
        targets: number | null;
        atBats: number | null;
        hits: number | null;
        runs: number | null;
        rbi: number | null;
        homeRuns: number | null;
        walks: number | null;
        strikeoutsBatter: number | null;
        inningsPitched: string | null;
        earnedRuns: number | null;
        strikeoutsPitcher: number | null;
        walksPitcher: number | null;
        hitsAllowed: number | null;
        disposals: number | null;
        kicks: number | null;
        handballs: number | null;
        marks: number | null;
        behinds: number | null;
        hitOuts: number | null;
        minutes: string | null;
        isStarter: boolean;
        matchId: string;
        startTime: Date;
        isHome: boolean;
      };

      // Group stats by player
      const playerMap = new Map<string, StatRow[]>();
      for (const row of rawStats) {
        const existing = playerMap.get(row.playerName) ?? [];
        existing.push(row as StatRow);
        playerMap.set(row.playerName, existing);
      }

      // Parse minutes string (e.g. "32:15" or "90") into numeric value
      function parseMinutes(m: string | null | undefined): number {
        if (!m) return 0;
        const parts = String(m).split(':');
        return parseInt(parts[0], 10) || 0;
      }

      // Calculate standard deviation
      function calcStdDev(values: number[]): number {
        if (values.length === 0) return 0;
        const mean = values.reduce((a, b) => a + b, 0) / values.length;
        const variance = values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / values.length;
        return Math.sqrt(variance);
      }

      // Build a sorted list of all distinct match dates for B2B detection
      const teamMatchDates = Array.from(new Set(rawStats.map(r => r.startTime.getTime())))
        .sort((a, b) => a - b)
        .map(t => new Date(t));

      function isBackToBack(date: Date): boolean {
        const idx = teamMatchDates.findIndex(
          d => Math.abs(d.getTime() - date.getTime()) < 1000 * 60 * 60
        );
        if (idx <= 0) return false;
        const prevDate = teamMatchDates[idx - 1];
        const diffDays = (date.getTime() - prevDate.getTime()) / (1000 * 60 * 60 * 24);
        return diffDays <= 1.5; // next-day game = B2B
      }

      const playerPatterns: Record<string, unknown>[] = [];

      for (const [playerName, games] of playerMap.entries()) {
        if (games.length < 3) continue;

        const avgMinAll = games.reduce((sum, g) => sum + parseMinutes(g.minutes), 0) / games.length;
        const hasStarterRecord = games.some(g => g.isStarter);

        // Minimum qualification: starters or meaningful minutes (NBA: 10 min, hockey/soccer: 5 min)
        const minThreshold = isNBA ? 10 : 5;
        if (!hasStarterRecord && avgMinAll < minThreshold) continue;

        const last10 = games.slice(0, 10);
        const last5 = games.slice(0, 5);

        const homeGames = games.filter(g => g.isHome);
        const awayGames = games.filter(g => !g.isHome);
        const b2bGames = games.filter(g => isBackToBack(g.startTime));
        const restedGames = games.filter(g => !isBackToBack(g.startTime));

        // ── NBA pattern ─────────────────────────────────────────────────────
        if (isNBA) {
          const seasonAvgPts = games.reduce((s, g) => s + (g.points ?? 0), 0) / games.length;
          const seasonAvgReb = games.reduce((s, g) => s + (g.rebounds ?? 0), 0) / games.length;
          const seasonAvgAst = games.reduce((s, g) => s + (g.assists ?? 0), 0) / games.length;
          const seasonAvgMin = games.reduce((s, g) => s + parseMinutes(g.minutes), 0) / games.length;

          const last10AvgPts = last10.reduce((s, g) => s + (g.points ?? 0), 0) / last10.length;
          const last10AvgReb = last10.reduce((s, g) => s + (g.rebounds ?? 0), 0) / last10.length;
          const last10AvgAst = last10.reduce((s, g) => s + (g.assists ?? 0), 0) / last10.length;
          const last10AvgMin = last10.reduce((s, g) => s + parseMinutes(g.minutes), 0) / last10.length;

          const last5AvgPts = last5.reduce((s, g) => s + (g.points ?? 0), 0) / last5.length;
          const trendDelta = last5AvgPts - seasonAvgPts;

          const homeAvgPts = homeGames.length > 0 ? homeGames.reduce((s, g) => s + (g.points ?? 0), 0) / homeGames.length : null;
          const awayAvgPts = awayGames.length > 0 ? awayGames.reduce((s, g) => s + (g.points ?? 0), 0) / awayGames.length : null;
          const b2bAvgPts = b2bGames.length > 0 ? b2bGames.reduce((s, g) => s + (g.points ?? 0), 0) / b2bGames.length : null;
          const restedAvgPts = restedGames.length > 0 ? restedGames.reduce((s, g) => s + (g.points ?? 0), 0) / restedGames.length : null;

          const last10Points = last10.map(g => g.points ?? 0);
          const stdDevPts = calcStdDev(last10Points);
          const consistencyScore = Math.max(0, Math.min(100, Math.round(100 - (stdDevPts / Math.max(last10AvgPts, 1)) * 50)));

          playerPatterns.push({
            sportType: 'nba',
            playerName,
            gamesAnalyzed: games.length,
            isStarter: hasStarterRecord,
            seasonAvg: {
              points: parseFloat(seasonAvgPts.toFixed(1)),
              rebounds: parseFloat(seasonAvgReb.toFixed(1)),
              assists: parseFloat(seasonAvgAst.toFixed(1)),
              minutes: parseFloat(seasonAvgMin.toFixed(1)),
            },
            last10Avg: {
              points: parseFloat(last10AvgPts.toFixed(1)),
              rebounds: parseFloat(last10AvgReb.toFixed(1)),
              assists: parseFloat(last10AvgAst.toFixed(1)),
              minutes: parseFloat(last10AvgMin.toFixed(1)),
            },
            last5AvgPts: parseFloat(last5AvgPts.toFixed(1)),
            trendDelta: parseFloat(trendDelta.toFixed(1)),
            trendLabel: trendDelta >= 3 ? 'HOT' : trendDelta <= -3 ? 'COLD' : 'NEUTRAL',
            homeAvgPts: homeAvgPts !== null ? parseFloat(homeAvgPts.toFixed(1)) : null,
            awayAvgPts: awayAvgPts !== null ? parseFloat(awayAvgPts.toFixed(1)) : null,
            b2bAvgPts: b2bAvgPts !== null ? parseFloat(b2bAvgPts.toFixed(1)) : null,
            restedAvgPts: restedAvgPts !== null ? parseFloat(restedAvgPts.toFixed(1)) : null,
            b2bGamesCount: b2bGames.length,
            homeGamesCount: homeGames.length,
            awayGamesCount: awayGames.length,
            consistencyScore,
            stdDevPts: parseFloat(stdDevPts.toFixed(1)),
          });
        }

        // ── NHL pattern ─────────────────────────────────────────────────────
        // NHL: goals, assists (points), shots, plusMinus as contribution metric,
        //      saves for goalies (position === 'G' or high saves count)
        if (isHockey) {
          const position = games[0]?.position ?? '';
          const isGoalie = position === 'G' || position === 'GK' ||
            games.some(g => (g.saves ?? 0) >= 5); // heuristic: ≥5 saves = goalie

          // Primary scoring: for skaters = goals+assists (points), for goalies = saves
          const seasonAvgGoals = games.reduce((s, g) => s + (g.goals ?? 0), 0) / games.length;
          const seasonAvgAssists = games.reduce((s, g) => s + (g.assists ?? 0), 0) / games.length;
          const seasonAvgPoints = seasonAvgGoals + seasonAvgAssists; // hockey "points"
          const seasonAvgShots = games.reduce((s, g) => s + (g.shots ?? 0), 0) / games.length;
          const seasonAvgSaves = games.reduce((s, g) => s + (g.saves ?? 0), 0) / games.length;
          const seasonAvgPlusMinus = games.reduce((s, g) => s + (g.plusMinus ?? 0), 0) / games.length;
          const seasonAvgMin = games.reduce((s, g) => s + parseMinutes(g.minutes), 0) / games.length;

          const last10AvgGoals = last10.reduce((s, g) => s + (g.goals ?? 0), 0) / last10.length;
          const last10AvgAssists = last10.reduce((s, g) => s + (g.assists ?? 0), 0) / last10.length;
          const last10AvgPoints = last10AvgGoals + last10AvgAssists;
          const last10AvgShots = last10.reduce((s, g) => s + (g.shots ?? 0), 0) / last10.length;
          const last10AvgSaves = last10.reduce((s, g) => s + (g.saves ?? 0), 0) / last10.length;
          const last10AvgPlusMinus = last10.reduce((s, g) => s + (g.plusMinus ?? 0), 0) / last10.length;
          const last10AvgMin = last10.reduce((s, g) => s + parseMinutes(g.minutes), 0) / last10.length;

          const last5AvgPoints = last5.reduce((s, g) => s + (g.goals ?? 0) + (g.assists ?? 0), 0) / last5.length;
          const trendDelta = parseFloat((last5AvgPoints - seasonAvgPoints).toFixed(2));

          // B2B performance: goals+assists on B2B vs rested (fatigue effect in hockey)
          const b2bAvgPts = b2bGames.length > 0
            ? b2bGames.reduce((s, g) => s + (g.goals ?? 0) + (g.assists ?? 0), 0) / b2bGames.length : null;
          const restedAvgPts = restedGames.length > 0
            ? restedGames.reduce((s, g) => s + (g.goals ?? 0) + (g.assists ?? 0), 0) / restedGames.length : null;

          // Home vs away points
          const homeAvgPts = homeGames.length > 0
            ? homeGames.reduce((s, g) => s + (g.goals ?? 0) + (g.assists ?? 0), 0) / homeGames.length : null;
          const awayAvgPts = awayGames.length > 0
            ? awayGames.reduce((s, g) => s + (g.goals ?? 0) + (g.assists ?? 0), 0) / awayGames.length : null;

          // Shot conversion: goals / shots (shooting %)
          const totalGoals = games.reduce((s, g) => s + (g.goals ?? 0), 0);
          const totalShots = games.reduce((s, g) => s + (g.shots ?? 0), 0);
          const shootingPct = totalShots > 0 ? parseFloat(((totalGoals / totalShots) * 100).toFixed(1)) : null;

          // Save percentage proxy for goalies (saves / (saves + goals against))
          // We use team match data: saves vs (goals against = opponent score)
          // Simple proxy: saves / (saves + 1) gives a floor; real SV% needs opponent goals data
          // Use per-game: avg_saves / (avg_saves + avg_goals_against_proxy)
          // For now, compute: savePct = saves / (saves + (goals conceded per game))
          // We can't derive this cleanly without opponent score here, but we can show saves/game
          const avgSavesPerGame = seasonAvgSaves;

          // Consistency: based on primary scoring (points for skaters, saves for goalies)
          const primaryMetric = isGoalie
            ? last10.map(g => g.saves ?? 0)
            : last10.map(g => (g.goals ?? 0) + (g.assists ?? 0));
          const primaryAvg = primaryMetric.reduce((a, b) => a + b, 0) / Math.max(primaryMetric.length, 1);
          const stdDevPrimary = calcStdDev(primaryMetric);
          const consistencyScore = Math.max(0, Math.min(100,
            Math.round(100 - (stdDevPrimary / Math.max(primaryAvg, 0.5)) * 40)));

          playerPatterns.push({
            sportType: 'hockey',
            playerName,
            position,
            isGoalie,
            gamesAnalyzed: games.length,
            isStarter: hasStarterRecord,
            // Season averages
            seasonAvgGoals: parseFloat(seasonAvgGoals.toFixed(2)),
            seasonAvgAssists: parseFloat(seasonAvgAssists.toFixed(2)),
            seasonAvgPoints: parseFloat(seasonAvgPoints.toFixed(2)),
            seasonAvgShots: parseFloat(seasonAvgShots.toFixed(1)),
            seasonAvgSaves: parseFloat(seasonAvgSaves.toFixed(1)),
            seasonAvgPlusMinus: parseFloat(seasonAvgPlusMinus.toFixed(2)),
            seasonAvgMin: parseFloat(seasonAvgMin.toFixed(1)),
            // Last 10 averages
            last10AvgGoals: parseFloat(last10AvgGoals.toFixed(2)),
            last10AvgAssists: parseFloat(last10AvgAssists.toFixed(2)),
            last10AvgPoints: parseFloat(last10AvgPoints.toFixed(2)),
            last10AvgShots: parseFloat(last10AvgShots.toFixed(1)),
            last10AvgSaves: parseFloat(last10AvgSaves.toFixed(1)),
            last10AvgPlusMinus: parseFloat(last10AvgPlusMinus.toFixed(2)),
            last10AvgMin: parseFloat(last10AvgMin.toFixed(1)),
            // Trend
            last5AvgPoints: parseFloat(last5AvgPoints.toFixed(2)),
            trendDelta: parseFloat(trendDelta.toFixed(2)),
            trendLabel: trendDelta >= 0.4 ? 'HOT' : trendDelta <= -0.4 ? 'COLD' : 'NEUTRAL',
            // Splits
            homeAvgPts: homeAvgPts !== null ? parseFloat(homeAvgPts.toFixed(2)) : null,
            awayAvgPts: awayAvgPts !== null ? parseFloat(awayAvgPts.toFixed(2)) : null,
            b2bAvgPts: b2bAvgPts !== null ? parseFloat(b2bAvgPts.toFixed(2)) : null,
            restedAvgPts: restedAvgPts !== null ? parseFloat(restedAvgPts.toFixed(2)) : null,
            b2bGamesCount: b2bGames.length,
            homeGamesCount: homeGames.length,
            awayGamesCount: awayGames.length,
            // NHL-specific
            shootingPct,
            avgSavesPerGame: parseFloat(avgSavesPerGame.toFixed(1)),
            consistencyScore,
          });
        }

        // ── Soccer pattern ──────────────────────────────────────────────────
        // Soccer: goals, assists, shots, shotsOnTarget for outfield players,
        //         saves, cleanSheet proxy for goalkeepers
        if (isSoccer) {
          const position = games[0]?.position ?? '';
          const isGoalkeeper = position === 'GK' || position === 'G' ||
            games.some(g => (g.saves ?? 0) >= 2); // heuristic

          const seasonAvgGoals = games.reduce((s, g) => s + (g.goals ?? 0), 0) / games.length;
          const seasonAvgAssists = games.reduce((s, g) => s + (g.assists ?? 0), 0) / games.length;
          const seasonAvgShots = games.reduce((s, g) => s + (g.shots ?? 0), 0) / games.length;
          const seasonAvgShotsOnTarget = games.reduce((s, g) => s + (g.shotsOnTarget ?? 0), 0) / games.length;
          const seasonAvgSaves = games.reduce((s, g) => s + (g.saves ?? 0), 0) / games.length;
          const seasonAvgMin = games.reduce((s, g) => s + parseMinutes(g.minutes), 0) / games.length;

          const last10AvgGoals = last10.reduce((s, g) => s + (g.goals ?? 0), 0) / last10.length;
          const last10AvgAssists = last10.reduce((s, g) => s + (g.assists ?? 0), 0) / last10.length;
          const last10AvgShots = last10.reduce((s, g) => s + (g.shots ?? 0), 0) / last10.length;
          const last10AvgShotsOnTarget = last10.reduce((s, g) => s + (g.shotsOnTarget ?? 0), 0) / last10.length;
          const last10AvgSaves = last10.reduce((s, g) => s + (g.saves ?? 0), 0) / last10.length;
          const last10AvgMin = last10.reduce((s, g) => s + parseMinutes(g.minutes), 0) / last10.length;

          // Goal contributions (G+A) as the primary scoring metric for outfield players
          const last5AvgContrib = last5.reduce((s, g) => s + (g.goals ?? 0) + (g.assists ?? 0), 0) / last5.length;
          const seasonAvgContrib = seasonAvgGoals + seasonAvgAssists;
          const trendDelta = parseFloat((last5AvgContrib - seasonAvgContrib).toFixed(2));

          // Shot accuracy: shots on target / total shots
          const totalShots = games.reduce((s, g) => s + (g.shots ?? 0), 0);
          const totalShotsOnTarget = games.reduce((s, g) => s + (g.shotsOnTarget ?? 0), 0);
          const shotAccuracy = totalShots > 0 ? parseFloat(((totalShotsOnTarget / totalShots) * 100).toFixed(1)) : null;

          // Conversion rate: goals / shots on target
          const totalGoals = games.reduce((s, g) => s + (g.goals ?? 0), 0);
          const conversionRate = totalShotsOnTarget > 0 ? parseFloat(((totalGoals / totalShotsOnTarget) * 100).toFixed(1)) : null;

          // Home vs away contribution splits
          const homeAvgContrib = homeGames.length > 0
            ? homeGames.reduce((s, g) => s + (g.goals ?? 0) + (g.assists ?? 0), 0) / homeGames.length : null;
          const awayAvgContrib = awayGames.length > 0
            ? awayGames.reduce((s, g) => s + (g.goals ?? 0) + (g.assists ?? 0), 0) / awayGames.length : null;

          // Consistency based on shots for outfield, saves for keepers
          const primaryMetric = isGoalkeeper
            ? last10.map(g => g.saves ?? 0)
            : last10.map(g => g.shots ?? 0);
          const primaryAvg = primaryMetric.reduce((a, b) => a + b, 0) / Math.max(primaryMetric.length, 1);
          const stdDevPrimary = calcStdDev(primaryMetric);
          const consistencyScore = Math.max(0, Math.min(100,
            Math.round(100 - (stdDevPrimary / Math.max(primaryAvg, 0.5)) * 45)));

          playerPatterns.push({
            sportType: 'soccer',
            playerName,
            position,
            isGoalkeeper,
            gamesAnalyzed: games.length,
            isStarter: hasStarterRecord,
            // Season averages
            seasonAvgGoals: parseFloat(seasonAvgGoals.toFixed(2)),
            seasonAvgAssists: parseFloat(seasonAvgAssists.toFixed(2)),
            seasonAvgContrib: parseFloat(seasonAvgContrib.toFixed(2)),
            seasonAvgShots: parseFloat(seasonAvgShots.toFixed(1)),
            seasonAvgShotsOnTarget: parseFloat(seasonAvgShotsOnTarget.toFixed(1)),
            seasonAvgSaves: parseFloat(seasonAvgSaves.toFixed(1)),
            seasonAvgMin: parseFloat(seasonAvgMin.toFixed(1)),
            // Last 10 averages
            last10AvgGoals: parseFloat(last10AvgGoals.toFixed(2)),
            last10AvgAssists: parseFloat(last10AvgAssists.toFixed(2)),
            last10AvgShots: parseFloat(last10AvgShots.toFixed(1)),
            last10AvgShotsOnTarget: parseFloat(last10AvgShotsOnTarget.toFixed(1)),
            last10AvgSaves: parseFloat(last10AvgSaves.toFixed(1)),
            last10AvgMin: parseFloat(last10AvgMin.toFixed(1)),
            // Trend
            last5AvgContrib: parseFloat(last5AvgContrib.toFixed(2)),
            trendDelta,
            trendLabel: trendDelta >= 0.3 ? 'HOT' : trendDelta <= -0.3 ? 'COLD' : 'NEUTRAL',
            // Splits
            homeAvgContrib: homeAvgContrib !== null ? parseFloat(homeAvgContrib.toFixed(2)) : null,
            awayAvgContrib: awayAvgContrib !== null ? parseFloat(awayAvgContrib.toFixed(2)) : null,
            homeGamesCount: homeGames.length,
            awayGamesCount: awayGames.length,
            // Soccer-specific
            shotAccuracy,
            conversionRate,
            consistencyScore,
          });
        }

        // ── NFL pattern ─────────────────────────────────────────────────────
        if (isNFL) {
          const position = (games[0]?.position ?? '').toUpperCase();
          const sumF = (sel: (g: StatRow) => number | null, arr: StatRow[]) =>
            arr.reduce((s, g) => s + (sel(g) ?? 0), 0);
          const avgF = (sel: (g: StatRow) => number | null, arr: StatRow[]) =>
            arr.length > 0 ? sumF(sel, arr) / arr.length : 0;

          const seasonPassYds = avgF(g => g.passingYards, games);
          const seasonPassTds = avgF(g => g.passingTouchdowns, games);
          const seasonRushYds = avgF(g => g.rushingYards, games);
          const seasonRushTds = avgF(g => g.rushingTouchdowns, games);
          const seasonRecYds = avgF(g => g.receivingYards, games);
          const seasonRecTds = avgF(g => g.receivingTouchdowns, games);
          const seasonReceptions = avgF(g => g.receptions, games);
          const seasonTargets = avgF(g => g.targets, games);

          const last10PassYds = avgF(g => g.passingYards, last10);
          const last10PassTds = avgF(g => g.passingTouchdowns, last10);
          const last10RushYds = avgF(g => g.rushingYards, last10);
          const last10RushTds = avgF(g => g.rushingTouchdowns, last10);
          const last10RecYds = avgF(g => g.receivingYards, last10);
          const last10RecTds = avgF(g => g.receivingTouchdowns, last10);
          const last10Receptions = avgF(g => g.receptions, last10);
          const last10Targets = avgF(g => g.targets, last10);

          // Determine primary metric by position (or by which stat is dominant)
          const isQB = position === 'QB' || seasonPassYds > Math.max(seasonRushYds, seasonRecYds);
          const isRB = !isQB && (position === 'RB' || position === 'FB' || seasonRushYds >= seasonRecYds);
          const primaryYdsKey: 'pass' | 'rush' | 'rec' = isQB ? 'pass' : isRB ? 'rush' : 'rec';
          const primaryGetter = primaryYdsKey === 'pass' ? (g: StatRow) => g.passingYards
            : primaryYdsKey === 'rush' ? (g: StatRow) => g.rushingYards
            : (g: StatRow) => g.receivingYards;

          const seasonPrimary = avgF(primaryGetter, games);
          const last5Primary = avgF(primaryGetter, last5);
          const trendDelta = parseFloat((last5Primary - seasonPrimary).toFixed(1));

          // Splits home/away on primary yards
          const homeAvgYds = homeGames.length > 0 ? avgF(primaryGetter, homeGames) : null;
          const awayAvgYds = awayGames.length > 0 ? avgF(primaryGetter, awayGames) : null;

          // Completion% / catch%
          const totalCompletions = sumF(g => g.passCompletions, games);
          const totalAttempts = sumF(g => g.passAttempts, games);
          const completionPct = totalAttempts > 0
            ? parseFloat(((totalCompletions / totalAttempts) * 100).toFixed(1)) : null;
          const totalReceptions = sumF(g => g.receptions, games);
          const totalTargets = sumF(g => g.targets, games);
          const catchPct = totalTargets > 0
            ? parseFloat(((totalReceptions / totalTargets) * 100).toFixed(1)) : null;
          const totalRushAtts = sumF(g => g.rushingAttempts, games);
          const totalRushYds = sumF(g => g.rushingYards, games);
          const yardsPerCarry = totalRushAtts > 0
            ? parseFloat((totalRushYds / totalRushAtts).toFixed(2)) : null;

          // Trend threshold scales with the metric magnitude
          const trendThreshold = Math.max(8, seasonPrimary * 0.12);

          const primaryArr = last10.map(g => primaryGetter(g) ?? 0);
          const stdDevPrimary = calcStdDev(primaryArr);
          const primaryMean = primaryArr.reduce((a, b) => a + b, 0) / Math.max(primaryArr.length, 1);
          const consistencyScore = Math.max(0, Math.min(100,
            Math.round(100 - (stdDevPrimary / Math.max(primaryMean, 1)) * 45)));

          playerPatterns.push({
            sportType: 'nfl',
            playerName,
            position: position || null,
            primaryRole: primaryYdsKey,
            gamesAnalyzed: games.length,
            isStarter: hasStarterRecord,
            seasonAvg: {
              passingYards: parseFloat(seasonPassYds.toFixed(1)),
              passingTouchdowns: parseFloat(seasonPassTds.toFixed(2)),
              rushingYards: parseFloat(seasonRushYds.toFixed(1)),
              rushingTouchdowns: parseFloat(seasonRushTds.toFixed(2)),
              receivingYards: parseFloat(seasonRecYds.toFixed(1)),
              receivingTouchdowns: parseFloat(seasonRecTds.toFixed(2)),
              receptions: parseFloat(seasonReceptions.toFixed(1)),
              targets: parseFloat(seasonTargets.toFixed(1)),
            },
            last10Avg: {
              passingYards: parseFloat(last10PassYds.toFixed(1)),
              passingTouchdowns: parseFloat(last10PassTds.toFixed(2)),
              rushingYards: parseFloat(last10RushYds.toFixed(1)),
              rushingTouchdowns: parseFloat(last10RushTds.toFixed(2)),
              receivingYards: parseFloat(last10RecYds.toFixed(1)),
              receivingTouchdowns: parseFloat(last10RecTds.toFixed(2)),
              receptions: parseFloat(last10Receptions.toFixed(1)),
              targets: parseFloat(last10Targets.toFixed(1)),
            },
            trendDelta,
            trendLabel: trendDelta >= trendThreshold ? 'HOT' : trendDelta <= -trendThreshold ? 'COLD' : 'NEUTRAL',
            homeAvgYds: homeAvgYds !== null ? parseFloat(homeAvgYds.toFixed(1)) : null,
            awayAvgYds: awayAvgYds !== null ? parseFloat(awayAvgYds.toFixed(1)) : null,
            homeGamesCount: homeGames.length,
            awayGamesCount: awayGames.length,
            completionPct,
            catchPct,
            yardsPerCarry,
            seasonPrimaryYds: parseFloat(seasonPrimary.toFixed(1)),
            consistencyScore,
          });
        }

        // ── MLB pattern ─────────────────────────────────────────────────────
        if (isMLB) {
          const position = (games[0]?.position ?? '').toUpperCase();
          const parseIp = (ip: string | null | undefined): number => {
            if (!ip) return 0;
            // Format like "6.2" means 6 innings 2 outs => 6 + 2/3
            const [whole, frac] = String(ip).split('.');
            return (parseInt(whole, 10) || 0) + ((parseInt(frac || '0', 10) || 0) / 3);
          };

          const totalIp = games.reduce((s, g) => s + parseIp(g.inningsPitched), 0);
          const isPitcher = position === 'P' || position === 'SP' || position === 'RP' ||
            totalIp >= games.length * 0.3; // pitched in ≥30% of appearances

          const sumF = (sel: (g: StatRow) => number | null, arr: StatRow[]) =>
            arr.reduce((s, g) => s + (sel(g) ?? 0), 0);
          const avgF = (sel: (g: StatRow) => number | null, arr: StatRow[]) =>
            arr.length > 0 ? sumF(sel, arr) / arr.length : 0;

          if (isPitcher) {
            const seasonIp = totalIp / games.length;
            const seasonEr = avgF(g => g.earnedRuns, games);
            const seasonK = avgF(g => g.strikeoutsPitcher, games);
            const seasonBb = avgF(g => g.walksPitcher, games);
            const seasonHA = avgF(g => g.hitsAllowed, games);

            const last10Ip = last10.reduce((s, g) => s + parseIp(g.inningsPitched), 0) / last10.length;
            const last10Er = avgF(g => g.earnedRuns, last10);
            const last10K = avgF(g => g.strikeoutsPitcher, last10);

            const totalEr = sumF(g => g.earnedRuns, games);
            const era = totalIp > 0 ? parseFloat(((totalEr / totalIp) * 9).toFixed(2)) : null;
            const totalBbAll = sumF(g => g.walksPitcher, games);
            const totalHaAll = sumF(g => g.hitsAllowed, games);
            const whip = totalIp > 0 ? parseFloat(((totalBbAll + totalHaAll) / totalIp).toFixed(2)) : null;

            const last5Ip = last5.reduce((s, g) => s + parseIp(g.inningsPitched), 0) / last5.length;
            const last5K = avgF(g => g.strikeoutsPitcher, last5);
            // For pitchers HOT = more Ks than season avg
            const trendDelta = parseFloat((last5K - seasonK).toFixed(2));

            const arr = last10.map(g => g.strikeoutsPitcher ?? 0);
            const mean = arr.reduce((a, b) => a + b, 0) / Math.max(arr.length, 1);
            const stdDev = calcStdDev(arr);
            const consistencyScore = Math.max(0, Math.min(100,
              Math.round(100 - (stdDev / Math.max(mean, 0.5)) * 40)));

            playerPatterns.push({
              sportType: 'mlb',
              playerName,
              position: position || null,
              isPitcher: true,
              gamesAnalyzed: games.length,
              isStarter: hasStarterRecord,
              seasonAvg: {
                inningsPitched: parseFloat(seasonIp.toFixed(2)),
                earnedRuns: parseFloat(seasonEr.toFixed(2)),
                strikeouts: parseFloat(seasonK.toFixed(2)),
                walks: parseFloat(seasonBb.toFixed(2)),
                hitsAllowed: parseFloat(seasonHA.toFixed(2)),
              },
              last10Avg: {
                inningsPitched: parseFloat(last10Ip.toFixed(2)),
                earnedRuns: parseFloat(last10Er.toFixed(2)),
                strikeouts: parseFloat(last10K.toFixed(2)),
              },
              era,
              whip,
              trendDelta,
              trendLabel: trendDelta >= 1 ? 'HOT' : trendDelta <= -1 ? 'COLD' : 'NEUTRAL',
              consistencyScore,
            });
          } else {
            // Batter
            const seasonHits = avgF(g => g.hits, games);
            const seasonAB = avgF(g => g.atBats, games);
            const seasonHr = avgF(g => g.homeRuns, games);
            const seasonRbi = avgF(g => g.rbi, games);
            const seasonRuns = avgF(g => g.runs, games);
            const seasonBb = avgF(g => g.walks, games);
            const seasonK = avgF(g => g.strikeoutsBatter, games);

            const last10Hits = avgF(g => g.hits, last10);
            const last10Hr = avgF(g => g.homeRuns, last10);
            const last10Rbi = avgF(g => g.rbi, last10);

            const totalHits = sumF(g => g.hits, games);
            const totalAB = sumF(g => g.atBats, games);
            const battingAvg = totalAB > 0 ? parseFloat((totalHits / totalAB).toFixed(3)) : null;

            const last5Hits = avgF(g => g.hits, last5);
            const trendDelta = parseFloat((last5Hits - seasonHits).toFixed(2));

            const homeAvgHits = homeGames.length > 0 ? avgF(g => g.hits, homeGames) : null;
            const awayAvgHits = awayGames.length > 0 ? avgF(g => g.hits, awayGames) : null;

            const arr = last10.map(g => g.hits ?? 0);
            const mean = arr.reduce((a, b) => a + b, 0) / Math.max(arr.length, 1);
            const stdDev = calcStdDev(arr);
            const consistencyScore = Math.max(0, Math.min(100,
              Math.round(100 - (stdDev / Math.max(mean, 0.5)) * 40)));

            playerPatterns.push({
              sportType: 'mlb',
              playerName,
              position: position || null,
              isPitcher: false,
              gamesAnalyzed: games.length,
              isStarter: hasStarterRecord,
              seasonAvg: {
                hits: parseFloat(seasonHits.toFixed(2)),
                atBats: parseFloat(seasonAB.toFixed(2)),
                homeRuns: parseFloat(seasonHr.toFixed(2)),
                rbi: parseFloat(seasonRbi.toFixed(2)),
                runs: parseFloat(seasonRuns.toFixed(2)),
                walks: parseFloat(seasonBb.toFixed(2)),
                strikeouts: parseFloat(seasonK.toFixed(2)),
              },
              last10Avg: {
                hits: parseFloat(last10Hits.toFixed(2)),
                homeRuns: parseFloat(last10Hr.toFixed(2)),
                rbi: parseFloat(last10Rbi.toFixed(2)),
              },
              battingAvg,
              trendDelta,
              trendLabel: trendDelta >= 0.4 ? 'HOT' : trendDelta <= -0.4 ? 'COLD' : 'NEUTRAL',
              homeAvgHits: homeAvgHits !== null ? parseFloat(homeAvgHits.toFixed(2)) : null,
              awayAvgHits: awayAvgHits !== null ? parseFloat(awayAvgHits.toFixed(2)) : null,
              homeGamesCount: homeGames.length,
              awayGamesCount: awayGames.length,
              consistencyScore,
            });
          }
        }

        // ── AFL pattern ─────────────────────────────────────────────────────
        if (isAFL) {
          const position = (games[0]?.position ?? '');
          const sumF = (sel: (g: StatRow) => number | null, arr: StatRow[]) =>
            arr.reduce((s, g) => s + (sel(g) ?? 0), 0);
          const avgF = (sel: (g: StatRow) => number | null, arr: StatRow[]) =>
            arr.length > 0 ? sumF(sel, arr) / arr.length : 0;

          const seasonDisp = avgF(g => g.disposals, games);
          const seasonKicks = avgF(g => g.kicks, games);
          const seasonHandballs = avgF(g => g.handballs, games);
          const seasonMarks = avgF(g => g.marks, games);
          const seasonGoals = avgF(g => g.goals, games);
          const seasonBehinds = avgF(g => g.behinds, games);
          const seasonTackles = avgF(g => g.tackles, games);

          const last10Disp = avgF(g => g.disposals, last10);
          const last10Kicks = avgF(g => g.kicks, last10);
          const last10Handballs = avgF(g => g.handballs, last10);
          const last10Marks = avgF(g => g.marks, last10);
          const last10Goals = avgF(g => g.goals, last10);
          const last10Tackles = avgF(g => g.tackles, last10);

          const last5Disp = avgF(g => g.disposals, last5);
          const trendDelta = parseFloat((last5Disp - seasonDisp).toFixed(1));

          const homeAvgDisp = homeGames.length > 0 ? avgF(g => g.disposals, homeGames) : null;
          const awayAvgDisp = awayGames.length > 0 ? avgF(g => g.disposals, awayGames) : null;

          const arr = last10.map(g => g.disposals ?? 0);
          const mean = arr.reduce((a, b) => a + b, 0) / Math.max(arr.length, 1);
          const stdDev = calcStdDev(arr);
          const consistencyScore = Math.max(0, Math.min(100,
            Math.round(100 - (stdDev / Math.max(mean, 1)) * 45)));

          playerPatterns.push({
            sportType: 'afl',
            playerName,
            position: position || null,
            gamesAnalyzed: games.length,
            isStarter: hasStarterRecord,
            seasonAvg: {
              disposals: parseFloat(seasonDisp.toFixed(1)),
              kicks: parseFloat(seasonKicks.toFixed(1)),
              handballs: parseFloat(seasonHandballs.toFixed(1)),
              marks: parseFloat(seasonMarks.toFixed(1)),
              goals: parseFloat(seasonGoals.toFixed(2)),
              behinds: parseFloat(seasonBehinds.toFixed(2)),
              tackles: parseFloat(seasonTackles.toFixed(1)),
            },
            last10Avg: {
              disposals: parseFloat(last10Disp.toFixed(1)),
              kicks: parseFloat(last10Kicks.toFixed(1)),
              handballs: parseFloat(last10Handballs.toFixed(1)),
              marks: parseFloat(last10Marks.toFixed(1)),
              goals: parseFloat(last10Goals.toFixed(2)),
              tackles: parseFloat(last10Tackles.toFixed(1)),
            },
            trendDelta,
            trendLabel: trendDelta >= 2 ? 'HOT' : trendDelta <= -2 ? 'COLD' : 'NEUTRAL',
            homeAvgDisp: homeAvgDisp !== null ? parseFloat(homeAvgDisp.toFixed(1)) : null,
            awayAvgDisp: awayAvgDisp !== null ? parseFloat(awayAvgDisp.toFixed(1)) : null,
            homeGamesCount: homeGames.length,
            awayGamesCount: awayGames.length,
            consistencyScore,
          });
        }

        // ── NRL pattern ─────────────────────────────────────────────────────
        if (isNRL) {
          const position = (games[0]?.position ?? '');
          const sumF = (sel: (g: StatRow) => number | null, arr: StatRow[]) =>
            arr.reduce((s, g) => s + (sel(g) ?? 0), 0);
          const avgF = (sel: (g: StatRow) => number | null, arr: StatRow[]) =>
            arr.length > 0 ? sumF(sel, arr) / arr.length : 0;

          const seasonPts = avgF(g => g.points, games);
          const seasonTackles = avgF(g => g.tackles, games);
          const seasonRuns = avgF(g => g.runs, games);
          const seasonGoals = avgF(g => g.goals, games);
          const seasonAssists = avgF(g => g.assists, games);

          const last10Pts = avgF(g => g.points, last10);
          const last10Tackles = avgF(g => g.tackles, last10);
          const last10Runs = avgF(g => g.runs, last10);
          const last10Goals = avgF(g => g.goals, last10);

          // NRL: try ≈ 4 pts, goal ≈ 2 pts; rough tries proxy = (points - 2*goals) / 4
          const seasonTriesProxy = Math.max(0, (seasonPts - 2 * seasonGoals) / 4);

          const last5Pts = avgF(g => g.points, last5);
          const trendDelta = parseFloat((last5Pts - seasonPts).toFixed(2));

          const homeAvgPts = homeGames.length > 0 ? avgF(g => g.points, homeGames) : null;
          const awayAvgPts = awayGames.length > 0 ? avgF(g => g.points, awayGames) : null;

          const arr = last10.map(g => g.points ?? 0);
          const mean = arr.reduce((a, b) => a + b, 0) / Math.max(arr.length, 1);
          const stdDev = calcStdDev(arr);
          const consistencyScore = Math.max(0, Math.min(100,
            Math.round(100 - (stdDev / Math.max(mean, 1)) * 40)));

          playerPatterns.push({
            sportType: 'nrl',
            playerName,
            position: position || null,
            gamesAnalyzed: games.length,
            isStarter: hasStarterRecord,
            seasonAvg: {
              points: parseFloat(seasonPts.toFixed(2)),
              tackles: parseFloat(seasonTackles.toFixed(1)),
              runs: parseFloat(seasonRuns.toFixed(1)),
              goals: parseFloat(seasonGoals.toFixed(2)),
              assists: parseFloat(seasonAssists.toFixed(2)),
              triesProxy: parseFloat(seasonTriesProxy.toFixed(2)),
            },
            last10Avg: {
              points: parseFloat(last10Pts.toFixed(2)),
              tackles: parseFloat(last10Tackles.toFixed(1)),
              runs: parseFloat(last10Runs.toFixed(1)),
              goals: parseFloat(last10Goals.toFixed(2)),
            },
            trendDelta,
            trendLabel: trendDelta >= 1.5 ? 'HOT' : trendDelta <= -1.5 ? 'COLD' : 'NEUTRAL',
            homeAvgPts: homeAvgPts !== null ? parseFloat(homeAvgPts.toFixed(2)) : null,
            awayAvgPts: awayAvgPts !== null ? parseFloat(awayAvgPts.toFixed(2)) : null,
            homeGamesCount: homeGames.length,
            awayGamesCount: awayGames.length,
            consistencyScore,
          });
        }
      }

      // Sort: starters first, then by primary scoring metric desc
      playerPatterns.sort((a, b) => {
        if (a.isStarter !== b.isStarter) return (a.isStarter ? -1 : 1);
        const primaryFor = (p: Record<string, unknown>): number => {
          if (isNBA) return (p.seasonAvg as {points:number})?.points ?? 0;
          if (isHockey) return (p.seasonAvgPoints as number ?? 0);
          if (isSoccer) return (p.seasonAvgContrib as number ?? 0);
          if (isNFL) return (p.seasonPrimaryYds as number ?? 0);
          if (isMLB) return p.isPitcher
            ? ((p.seasonAvg as {strikeouts?:number})?.strikeouts ?? 0)
            : ((p.seasonAvg as {hits?:number})?.hits ?? 0);
          if (isAFL) return (p.seasonAvg as {disposals?:number})?.disposals ?? 0;
          if (isNRL) return (p.seasonAvg as {points?:number})?.points ?? 0;
          return 0;
        };
        return primaryFor(b) - primaryFor(a);
      });

      // Cap to top 12 players for predictable UI density
      const topPlayers = playerPatterns.slice(0, 12);

      res.json({
        hasData: topPlayers.length > 0,
        teamId: teamData.id,
        teamName: teamData.name,
        league,
        sportType,
        players: topPlayers,
        message: topPlayers.length === 0 ? "No player pattern data available for this team" : undefined,
      });
    } catch (error) {
      console.error("Error fetching player patterns:", error);
      res.status(500).json({ message: "Failed to fetch player patterns" });
    }
  });

  // Team betting & score patterns — computed from actual post-game results
  app.get('/api/analytics/team/:league/:teamName/betting-patterns', async (req: any, res) => {
    try {
      const leagueParam = decodeURIComponent(req.params.league);
      const teamName = decodeURIComponent(req.params.teamName);

      // Find the team scoped to league to prevent cross-league collisions
      const team = await db
        .select()
        .from(teams)
        .where(and(eq(teams.name, teamName), eq(teams.league, leagueParam)))
        .limit(1);

      if (team.length === 0) {
        return res.status(404).json({ hasData: false, message: "Team not found" });
      }

      const teamData = team[0];

      // Gate premium leagues
      {
        const bpUser = req.session?.userId ? await storage.getUser(req.session.userId) : null;
        if (!canAccessPremiumLeagues(bpUser)) {
          return res.status(403).json({ message: 'Premium subscription required to view this team.' });
        }
      }

      // Fetch cached patterns; compute on-demand if missing (league-scoped to prevent cross-league collisions)
      let pattern = await getTeamBettingPatternsByName(teamName, teamData.league ?? undefined);

      if (!pattern) {
        try {
          await computeTeamPatterns(teamData.id, teamData.league ?? "");
          pattern = await getTeamBettingPatternsByName(teamName, teamData.league ?? undefined);
        } catch (computeErr) {
          console.error("[BETTING-PATTERNS] On-demand compute failed:", computeErr);
        }
      }

      if (!pattern) {
        return res.json({
          hasData: false,
          teamId: teamData.id,
          teamName: teamData.name,
          league: teamData.league,
          message: "Not enough match data to compute patterns yet.",
        });
      }

      return res.json({
        hasData: true,
        teamId: teamData.id,
        teamName: teamData.name,
        league: teamData.league,
        ...pattern,
      });
    } catch (error) {
      console.error("[BETTING-PATTERNS] Error fetching patterns:", error);
      res.status(500).json({ message: "Failed to fetch betting patterns" });
    }
  });

  // Live Injury Report - aggregated injuries for upcoming games across all leagues
  app.get('/api/analytics/injuries', async (req: any, res) => {
    try {
      const leagueFilter = (req.query.league as string | undefined)?.toUpperCase();
      const injuriesUser = req.session?.userId ? await storage.getUser(req.session.userId) : null;
      const injuriesCanPremium = canAccessPremiumLeagues(injuriesUser);

      // Get upcoming matches within the next 48 hours
      const now = new Date();
      const windowEnd = new Date(now.getTime() + 48 * 60 * 60 * 1000);
      
      const scheduledMatches = await db
        .select({
          id: matches.id,
          league: matches.league,
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          startTime: matches.startTime,
        })
        .from(matches)
        .where(and(
          gte(matches.startTime, now),
          lte(matches.startTime, windowEnd),
        ))
        .orderBy(asc(matches.startTime))
        .limit(30);
      
      // Collect all team IDs and fetch in one query
      const allTeamIds = [...new Set(scheduledMatches.flatMap(m => [m.homeTeamId, m.awayTeamId]))];
      const teamsList = allTeamIds.length > 0
        ? await db.select().from(teams).where(inArray(teams.id, allTeamIds))
        : [];
      const teamMap = new Map(teamsList.map(t => [t.id, t]));
      
      // Filter by league if requested, also strip premium leagues for non-privileged users
      const filtered = scheduledMatches
        .filter(m => injuriesCanPremium || !isPremiumLeague(m.league))
        .filter(m => !leagueFilter || leagueFilter === 'ALL' || m.league === leagueFilter);
      
      // Group by league
      const byLeague = new Map<string, typeof filtered>();
      for (const match of filtered) {
        if (!byLeague.has(match.league)) byLeague.set(match.league, []);
        byLeague.get(match.league)!.push(match);
      }
      
      // Helper: look up player importance from playerImpact table
      async function getPlayerImportance(playerName: string, teamId: string): Promise<{ importanceRating: number; tier: string } | null> {
        try {
          const rows = await db
            .select()
            .from(playerImpact)
            .where(and(
              sql`lower(${playerImpact.playerName}) like ${`%${playerName.toLowerCase()}%`}`,
              eq(playerImpact.teamId, teamId)
            ))
            .orderBy(desc(playerImpact.gameDate))
            .limit(1);
          if (rows.length === 0) return null;
          const p = rows[0];
          const netDelta = p.impactNetPer100 || 0;
          const minutes = p.projectedMinutes || 0;
          const importanceRating = Math.min(10, Math.max(1,
            Math.round((minutes / 40) * 7.5 + Math.max(netDelta * 0.25, 0))
          ));
          let tier = 'LOW';
          if (netDelta > 5 || minutes >= 30) tier = 'HIGH';
          else if (netDelta > 2 || minutes >= 20) tier = 'MEDIUM';
          return { importanceRating, tier };
        } catch { return null; }
      }
      
      const results = [];
      
      for (const [league, leagueMatches] of byLeague.entries()) {
        const games = [];
        
        for (const match of leagueMatches) {
          const homeTeam = teamMap.get(match.homeTeamId);
          const awayTeam = teamMap.get(match.awayTeamId);
          if (!homeTeam || !awayTeam) continue;
          
          let rawInjuries: Array<{ playerName: string; teamName: string; status: string; description: string }> = [];
          
          try {
            if (league === 'NBA') {
              const data = await getESPNInjuries(homeTeam.name, awayTeam.name);
              rawInjuries = data.map((i: any) => ({
                playerName: i.playerName,
                teamName: i.teamName || homeTeam.name,
                status: i.status,
                description: i.description || '',
              }));
            } else if (league === 'EPL') {
              const data = await getEPLInjuries(homeTeam.name, awayTeam.name);
              rawInjuries = data.map((i: any) => ({
                playerName: i.player,
                teamName: i.team,
                status: i.status,
                description: i.type || '',
              }));
            } else if (league === 'NFL') {
              const data = await getNFLInjuries(homeTeam.name, awayTeam.name);
              rawInjuries = data.map((i: any) => ({
                playerName: i.playerName,
                teamName: i.teamName,
                status: i.status,
                description: i.description || '',
              }));
            } else if (league === 'MLB') {
              const data = await getMLBInjuries(homeTeam.name, awayTeam.name);
              rawInjuries = data.map((i: any) => ({
                playerName: i.playerName,
                teamName: i.teamName,
                status: i.status,
                description: i.description || '',
              }));
            }
          } catch {
            // injuries optional - continue
          }
          
          // Enrich with importance ratings
          const enriched = await Promise.all(
            rawInjuries.map(async (inj) => {
              const teamId = inj.teamName === homeTeam.name ? homeTeam.id : awayTeam.id;
              const importance = await getPlayerImportance(inj.playerName, teamId);
              return {
                ...inj,
                importanceRating: importance?.importanceRating ?? null,
                tier: importance?.tier ?? 'UNKNOWN',
              };
            })
          );
          
          // Sort: OUT first, then by importanceRating descending
          enriched.sort((a, b) => {
            const statusOrder = (s: string) => s === 'Out' ? 0 : s === 'Doubtful' ? 1 : s === 'Questionable' ? 2 : 3;
            if (statusOrder(a.status) !== statusOrder(b.status)) return statusOrder(a.status) - statusOrder(b.status);
            return (b.importanceRating ?? 0) - (a.importanceRating ?? 0);
          });
          
          games.push({
            matchId: match.id,
            homeTeam: homeTeam.name,
            awayTeam: awayTeam.name,
            startTime: match.startTime,
            injuries: enriched,
          });
        }
        
        results.push({ league, games });
      }
      
      // Sort leagues in standard order
      const leagueOrder = ['NBA', 'NFL', 'EPL', 'MLB', 'AFL'];
      results.sort((a, b) => {
        const ai = leagueOrder.indexOf(a.league);
        const bi = leagueOrder.indexOf(b.league);
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      });
      
      res.json({ leagues: results, fetchedAt: new Date().toISOString() });
    } catch (error) {
      console.error("Error fetching injury report:", error);
      res.status(500).json({ message: "Failed to fetch injury report" });
    }
  });

  // Head-to-Head comparison between two teams (by name)
  app.get('/api/analytics/h2h', async (req: any, res) => {
    try {
      const { teamA: teamAName, teamB: teamBName } = req.query as { teamA?: string; teamB?: string };
      if (!teamAName || !teamBName) {
        return res.status(400).json({ message: 'teamA and teamB query params required' });
      }

      // Resolve team IDs
      const [teamARow] = await db.select().from(teams).where(eq(teams.name, teamAName)).limit(1);
      const [teamBRow] = await db.select().from(teams).where(eq(teams.name, teamBName)).limit(1);
      if (!teamARow || !teamBRow) {
        return res.status(404).json({ message: 'One or both teams not found' });
      }

      // Block access to premium league team H2H for non-privileged users
      const h2hUser = req.session?.userId ? await storage.getUser(req.session.userId) : null;
      const h2hCanPremium = canAccessPremiumLeagues(h2hUser);
      if (!h2hCanPremium && (isPremiumLeague(teamARow.league) || isPremiumLeague(teamBRow.league))) {
        return res.status(403).json({ message: 'Premium subscription required' });
      }

      const teamAId = teamARow.id;
      const teamBId = teamBRow.id;

      // Fetch completed head-to-head matches between the two teams (any direction)
      const h2hMatches = await db
        .select({
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          scoreHome: matches.scoreHome,
          scoreAway: matches.scoreAway,
          startTime: matches.startTime,
          league: matches.league,
        })
        .from(matches)
        .where(
          sql`((${matches.homeTeamId} = ${teamAId} AND ${matches.awayTeamId} = ${teamBId})
            OR (${matches.homeTeamId} = ${teamBId} AND ${matches.awayTeamId} = ${teamAId}))
            AND ${matches.status} IN ('FINAL', 'COMPLETED')
            AND ${matches.scoreHome} IS NOT NULL`
        )
        .orderBy(sql`${matches.startTime} DESC`)
        .limit(10);

      let teamAWins = 0;
      let teamBWins = 0;
      let draws = 0;
      const recentMatches = h2hMatches.map(m => {
        const aIsHome = m.homeTeamId === teamAId;
        const aScore = aIsHome ? (m.scoreHome ?? 0) : (m.scoreAway ?? 0);
        const bScore = aIsHome ? (m.scoreAway ?? 0) : (m.scoreHome ?? 0);
        let winner: 'A' | 'B' | 'DRAW';
        if (aScore > bScore) { winner = 'A'; teamAWins++; }
        else if (bScore > aScore) { winner = 'B'; teamBWins++; }
        else { winner = 'DRAW'; draws++; }
        return {
          date: m.startTime,
          teamAScore: aScore,
          teamBScore: bScore,
          winner,
          league: m.league,
        };
      });

      return res.json({
        teamAName,
        teamBName,
        teamAWins,
        teamBWins,
        draws,
        total: h2hMatches.length,
        recentMatches,
      });
    } catch (error) {
      console.error('[ANALYTICS H2H] Error:', error);
      res.status(500).json({ message: 'Failed to fetch H2H data' });
    }
  });

  // Crowd vs Machine case study analytics
  app.get('/api/analytics/crowd-vs-machine', async (req: any, res) => {
    try {
      const cvsUser = req.session?.userId ? await storage.getUser(req.session.userId) : null;
      const cvsCanPremium = canAccessPremiumLeagues(cvsUser);

      const rows = await db.execute(sql`
        SELECT
          p.crowd_agree_percent,
          p.crowd_total_picks,
          g.is_machine_correct,
          m.league
        FROM predictions p
        JOIN grading g ON g.match_id = p.match_id
        JOIN matches m ON m.id = p.match_id
        WHERE p.crowd_agree_percent IS NOT NULL
          AND p.crowd_total_picks >= 5
      `);

      if (!rows.rows || rows.rows.length === 0) {
        return res.json({
          hasData: false,
          totalMatches: 0,
          aligned: null,
          diverged: null,
          mixed: null,
          byLeague: [],
        });
      }

      type Row = { crowd_agree_percent: number; crowd_total_picks: number; is_machine_correct: boolean; league: string };
      const allData = rows.rows as Row[];
      // Strip premium league rows for non-privileged users
      const data = cvsCanPremium ? allData : allData.filter(r => !isPremiumLeague(r.league));

      // Crowd alignment with Machine:
      // AGREE % >= 60 → crowd aligns with Machine
      // AGREE % <= 40 → crowd diverges from Machine
      // 41-59 → mixed
      const computeGroup = (subset: Row[]) => {
        if (subset.length === 0) return null;
        const correct = subset.filter(r => r.is_machine_correct).length;
        const avgCrowd = Math.round(subset.reduce((s, r) => s + r.crowd_agree_percent, 0) / subset.length);
        return {
          total: subset.length,
          machineCorrect: correct,
          machineAccuracy: Math.round((correct / subset.length) * 100),
          avgCrowdAgree: avgCrowd,
        };
      };

      const aligned  = data.filter(r => r.crowd_agree_percent >= 60);
      const diverged = data.filter(r => r.crowd_agree_percent <= 40);
      const mixed    = data.filter(r => r.crowd_agree_percent > 40 && r.crowd_agree_percent < 60);

      // Per-league breakdown
      const leagues = [...new Set(data.map(r => r.league))];
      const byLeague = leagues.map(league => {
        const ld = data.filter(r => r.league === league);
        return {
          league,
          total: ld.length,
          aligned: computeGroup(ld.filter(r => r.crowd_agree_percent >= 60)),
          diverged: computeGroup(ld.filter(r => r.crowd_agree_percent <= 40)),
        };
      }).filter(l => l.total > 0);

      res.json({
        hasData: true,
        totalMatches: data.length,
        aligned:  computeGroup(aligned),
        diverged: computeGroup(diverged),
        mixed:    computeGroup(mixed),
        byLeague,
      });
    } catch (error) {
      console.error("Error fetching crowd-vs-machine analytics:", error);
      res.status(500).json({ message: "Failed to fetch crowd vs machine data" });
    }
  });

  // Per-league model accuracy (lifetime + recent 30-day window).
  // Powers the "Model NBA: 62% over 653 graded" badge that sits next to
  // every prediction's confidence pill — the change that visibly reframes
  // the product as a data centre instead of a tipster service.
  // Cached for 5 minutes (data only changes when matches finalize).
  const leagueAccuracyCache: Record<string, { ts: number; data: any }> = {};
  const CALIBRATION_TTL_MS = 5 * 60 * 1000;
  app.get('/api/analytics/league-accuracy', async (req: any, res) => {
    try {
      const u = req.session?.userId ? await storage.getUser(req.session.userId) : null;
      const canPremium = canAccessPremiumLeagues(u);
      const cacheKey = canPremium ? "premium" : "free";
      const cached = leagueAccuracyCache[cacheKey];
      if (cached && Date.now() - cached.ts < CALIBRATION_TTL_MS) {
        return res.json(cached.data);
      }
      const rows = await db.execute(sql`
        SELECT
          m.league,
          COUNT(*)::int                                      AS total,
          SUM(CASE WHEN g.is_machine_correct THEN 1 ELSE 0 END)::int AS hits,
          SUM(CASE WHEN g.finalized_at >= NOW() - INTERVAL '30 days' THEN 1 ELSE 0 END)::int AS recent_total,
          SUM(CASE WHEN g.finalized_at >= NOW() - INTERVAL '30 days' AND g.is_machine_correct THEN 1 ELSE 0 END)::int AS recent_hits
        FROM grading g
        JOIN matches m ON m.id = g.match_id
        GROUP BY m.league
      `);
      const byLeague: Record<string, {
        total: number; hits: number; pct: number;
        recentTotal: number; recentHits: number; recentPct: number | null;
      }> = {};
      for (const r of rows.rows as any[]) {
        const league = String(r.league);
        // Match the access policy used by /api/analytics: only ALLOWED leagues,
        // and gate premium leagues behind premium access.
        if (!ALLOWED_LEAGUES.has(league)) continue;
        if (!canPremium && isPremiumLeague(league)) continue;
        const total = Number(r.total) || 0;
        const hits = Number(r.hits) || 0;
        const recentTotal = Number(r.recent_total) || 0;
        const recentHits = Number(r.recent_hits) || 0;
        byLeague[league] = {
          total,
          hits,
          pct: total > 0 ? Math.round((hits / total) * 1000) / 10 : 0,
          recentTotal,
          recentHits,
          recentPct: recentTotal > 0 ? Math.round((recentHits / recentTotal) * 1000) / 10 : null,
        };
      }
      const payload = { byLeague };
      leagueAccuracyCache[cacheKey] = { ts: Date.now(), data: payload };
      res.json(payload);
    } catch (error) {
      console.error("Error fetching league accuracy:", error);
      res.status(500).json({ message: "Failed to fetch league accuracy" });
    }
  });

  // Calibration data per league: reliability bins, brier score, log loss,
  // sample size. Powers the public /calibration page — the "killer artifact"
  // that proves the platform is a data company. We deliberately surface
  // miscalibration (e.g. "we said 75% but only hit 58%") instead of hiding it.
  // Premium-league calibration data is gated to premium accounts to match
  // the access policy used by /api/analytics. Cached for 5 minutes.
  const calibrationCache: Record<string, { ts: number; data: any }> = {};
  app.get('/api/analytics/calibration', async (req: any, res) => {
    try {
      const u = req.session?.userId ? await storage.getUser(req.session.userId) : null;
      const canPremium = canAccessPremiumLeagues(u);
      const cacheKey = canPremium ? "premium" : "free";
      const cached = calibrationCache[cacheKey];
      if (cached && Date.now() - cached.ts < CALIBRATION_TTL_MS) {
        return res.json(cached.data);
      }
      const rows = await db.execute(sql`
        SELECT
          m.league,
          p.confidence_pct,
          g.is_machine_correct
        FROM predictions p
        JOIN grading g ON g.match_id = p.match_id
        JOIN matches m ON m.id = p.match_id
        WHERE p.confidence_pct IS NOT NULL
      `);
      type Row = { league: string; confidence_pct: number; is_machine_correct: boolean };
      // Group by league, then bin confidence into bands from 35-85.
      // Confidence below 35 is clamped into the lowest band; confidence
      // at/above 85 is clamped into the highest band, so every prediction
      // contributes to a well-defined bin (no phantom catch-all).
      const BIN_EDGES = [35, 45, 50, 55, 60, 65, 70, 75, 80, 85];
      const byLeague: Record<string, {
        sampleSize: number;
        hits: number;
        accuracy: number;
        brier: number | null;
        bins: Array<{ band: string; midpoint: number; sampleSize: number; predicted: number; actual: number }>;
      }> = {};
      const grouped: Record<string, Row[]> = {};
      for (const raw of rows.rows as any[]) {
        const r: Row = {
          league: String(raw.league),
          confidence_pct: Number(raw.confidence_pct),
          is_machine_correct: Boolean(raw.is_machine_correct),
        };
        if (!Number.isFinite(r.confidence_pct)) continue;
        // Match the access policy used by /api/analytics: only ALLOWED
        // leagues, and gate premium leagues behind premium access.
        if (!ALLOWED_LEAGUES.has(r.league)) continue;
        if (!canPremium && isPremiumLeague(r.league)) continue;
        (grouped[r.league] ||= []).push(r);
      }
      for (const [league, list] of Object.entries(grouped)) {
        const bins: Record<string, { sum: number; hits: number; n: number; midpoint: number }> = {};
        let brierSum = 0;
        let hitTotal = 0;
        for (const r of list) {
          const conf = Math.max(0, Math.min(100, r.confidence_pct));
          // Locate the bin: clamp values below the lowest edge into the
          // first band and values at/above the highest edge into the last
          // band, so every prediction lands somewhere clean.
          let bandLow = BIN_EDGES[0];
          let bandHigh = BIN_EDGES[1];
          for (let i = 0; i < BIN_EDGES.length - 1; i++) {
            if (conf >= BIN_EDGES[i] && conf < BIN_EDGES[i + 1]) {
              bandLow = BIN_EDGES[i];
              bandHigh = BIN_EDGES[i + 1];
              break;
            }
          }
          if (conf >= BIN_EDGES[BIN_EDGES.length - 1]) {
            bandLow = BIN_EDGES[BIN_EDGES.length - 2];
            bandHigh = BIN_EDGES[BIN_EDGES.length - 1];
          }
          const key = `${bandLow}-${bandHigh}`;
          if (!bins[key]) bins[key] = { sum: 0, hits: 0, n: 0, midpoint: (bandLow + bandHigh) / 2 };
          bins[key].sum += conf;
          bins[key].hits += r.is_machine_correct ? 1 : 0;
          bins[key].n += 1;
          // Brier score: (predicted_prob - actual_outcome)^2
          const p = conf / 100;
          const y = r.is_machine_correct ? 1 : 0;
          brierSum += (p - y) * (p - y);
          if (r.is_machine_correct) hitTotal += 1;
        }
        const sampleSize = list.length;
        const orderedBins = Object.entries(bins)
          .map(([band, v]) => ({
            band,
            midpoint: v.midpoint,
            sampleSize: v.n,
            predicted: Math.round((v.sum / v.n) * 10) / 10,
            actual: Math.round((v.hits / v.n) * 1000) / 10,
          }))
          .sort((a, b) => a.midpoint - b.midpoint);
        byLeague[league] = {
          sampleSize,
          hits: hitTotal,
          accuracy: sampleSize > 0 ? Math.round((hitTotal / sampleSize) * 1000) / 10 : 0,
          brier: sampleSize > 0 ? Math.round((brierSum / sampleSize) * 10000) / 10000 : null,
          bins: orderedBins,
        };
      }
      const payload = {
        byLeague,
        notes: {
          baseline: "A coin flip on a 2-way market scores ~50% accuracy and ~0.25 Brier.",
          interpretation: "Lower Brier is better. Perfect calibration means the actual win rate in each band matches the predicted midpoint.",
          minSample: "Bins with fewer than 10 samples should be treated as noisy.",
        },
      };
      calibrationCache[cacheKey] = { ts: Date.now(), data: payload };
      res.json(payload);
    } catch (error) {
      console.error("Error fetching calibration data:", error);
      res.status(500).json({ message: "Failed to fetch calibration data" });
    }
  });

  // Monte Carlo Uncertainty - Get overall model uncertainty (Phase 5)
  app.get('/api/ml/uncertainty/:season', async (req, res) => {
    try {
      const { season } = req.params;
      const { estimateUncertainty, getUncertaintyCategory } = await import('./services/ml/monte-carlo');
      
      const modelVersion = "v2.0";
      const uncertainty = await estimateUncertainty(modelVersion, season);
      
      if (!uncertainty) {
        return res.json({
          hasData: false,
          message: "Insufficient historical data for uncertainty estimation",
        });
      }
      
      res.json({
        hasData: true,
        season,
        ...uncertainty,
        category: getUncertaintyCategory(uncertainty.riskScore),
      });
    } catch (error) {
      console.error("Error fetching uncertainty estimate:", error);
      res.status(500).json({ message: "Failed to fetch uncertainty estimate" });
    }
  });

  app.get('/api/achievements', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const allAchievements = await storage.getAllAchievements();
      const userAchievements = await storage.getUserAchievements(userId);

      const achievements = allAchievements
        .map(ach => {
          const userAch = userAchievements.find(ua => ua.achievementId === ach.id);
          return {
            ...ach,
            unlocked: !!userAch,
            progress: userAch?.progress || 0,
            unlockedAt: userAch?.unlockedAt,
          };
        })
        .filter(ach => {
          // Only show secret achievements if the user has unlocked them
          if (ach.isSecret) {
            return ach.unlocked;
          }
          return true;
        });

      res.json(achievements);
    } catch (error) {
      console.error("Error fetching achievements:", error);
      res.status(500).json({ message: "Failed to fetch achievements" });
    }
  });

  app.get('/api/match-chats', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const activeChats = await storage.getUserActiveMatchChats(userId);
      res.json(activeChats);
    } catch (error) {
      console.error("Error fetching match chats:", error);
      res.status(500).json({ message: "Failed to fetch match chats" });
    }
  });

  app.get('/api/notifications', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const notifications = await storage.getUserNotifications(userId);

      res.json(notifications.map(n => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        isRead: n.isRead,
        createdAt: n.createdAt,
      })));
    } catch (error) {
      console.error("Error fetching notifications:", error);
      res.status(500).json({ message: "Failed to fetch notifications" });
    }
  });

  app.post('/api/notifications', isAuthenticated, async (req: any, res) => {
    try {
      const { userId, type, title, message, isRead } = req.body;
      
      if (!userId || !type || !title || !message) {
        return res.status(400).json({ message: "Missing required fields" });
      }

      const notification = await storage.createNotification({
        userId,
        type,
        title,
        message,
        isRead: isRead || false,
      });

      res.json(notification);
    } catch (error) {
      console.error("Error creating notification:", error);
      res.status(500).json({ message: "Failed to create notification" });
    }
  });

  // Get active user count for a match chat
  app.get('/api/matches/:matchId/user-count', async (req: any, res) => {
    try {
      const { matchId } = req.params;
      const count = getChatUserCount(matchId);
      res.json({ count });
    } catch (error) {
      console.error("Error fetching user count:", error);
      res.status(500).json({ message: "Failed to fetch user count" });
    }
  });

  app.get('/api/matches/:matchId/chat', async (req: any, res) => {
    try {
      const { matchId } = req.params;
      const match = await storage.getMatch(matchId);
      
      if (!match || !match.roomThreadId) {
        return res.json([]);
      }

      const messages = await storage.getThreadMessages(match.roomThreadId);

      // Gather unique user IDs and fetch weekly win counts in bulk
      const uniqueUserIds = Array.from(new Set(messages.map(msg => msg.userId).filter((id): id is string => !!id)));
      const weeklyWinCountsMap: Record<string, number> = {};
      await Promise.all(
        uniqueUserIds.map(async (userId) => {
          const count = await storage.getUserWeeklyWinCount(userId);
          weeklyWinCountsMap[userId] = count;
        })
      );

      const messagesWithUsers = await Promise.all(
        messages.map(async (msg) => {
          if (msg.kind === "SYSTEM") {
            return {
              id: msg.id,
              kind: msg.kind,
              text: msg.text,
              createdAt: msg.createdAt,
            };
          }

          const user = msg.userId ? await storage.getUser(msg.userId) : null;
          const weeklyWinCount = msg.userId ? (weeklyWinCountsMap[msg.userId] || 0) : 0;
          const legacyMap: Record<string, string> = {
            ROOKIE: "Rookie", APPRENTICE: "Challenger", CHALLENGER: "Elite",
            MASTER: "Master", SLAYER: "Legend", ORACLE: "Oracle",
          };
          const normalizedRank = user?.rank ? (legacyMap[user.rank] || user.rank) : "Rookie";
          
          return {
            id: msg.id,
            userId: msg.userId,
            username: user?.username || user?.email || "Unknown",
            rank: normalizedRank,
            weeklyWinCount,
            kind: msg.kind,
            text: msg.text,
            isGuest: msg.isGuest || false,
            guestUsername: msg.guestUsername,
            postAsRole: msg.postAsRole || null,
            createdAt: msg.createdAt,
          };
        })
      );

      res.json(messagesWithUsers);
    } catch (error) {
      console.error("Error fetching chat messages:", error);
      res.status(500).json({ message: "Failed to fetch messages" });
    }
  });

  app.post('/api/matches/:matchId/chat', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const { matchId } = req.params;
      const { text, isGuest, guestUsername, postAsRole: rawPostAsRole } = req.body;

      // Validate message text
      if (!text || typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ message: "Message text is required" });
      }

      const trimmedText = text.trim();
      if (trimmedText.length > 500) {
        return res.status(400).json({ message: "Message text must be less than 500 characters" });
      }

      const match = await storage.getMatch(matchId);
      if (!match || !match.roomThreadId) {
        return res.status(404).json({ message: "Match not found" });
      }

      // Handle guest messages
      if (isGuest && !userId) {
        // Guest message - validate username
        if (!guestUsername || typeof guestUsername !== 'string' || !guestUsername.trim()) {
          return res.status(400).json({ message: "Guest username is required" });
        }

        const trimmedUsername = guestUsername.trim();
        
        // Server-side validation (matching client-side rules)
        if (trimmedUsername.length < 2) {
          return res.status(400).json({ message: "Username must be at least 2 characters" });
        }
        
        if (trimmedUsername.length > 20) {
          return res.status(400).json({ message: "Username must be less than 20 characters" });
        }
        
        // Check for emojis
        if (containsEmoji(trimmedUsername)) {
          return res.status(400).json({ message: "Username cannot contain emojis" });
        }
        
        if (!/^[a-zA-Z0-9_-]+$/.test(trimmedUsername)) {
          return res.status(400).json({ message: "Username can only contain letters, numbers, dashes, and underscores" });
        }
        
        // Check for profanity
        if (isProfaneUsername(trimmedUsername)) {
          return res.status(400).json({ message: "Username contains inappropriate language" });
        }

        const message = await storage.createMessage({
          threadId: match.roomThreadId,
          userId: null,
          kind: "USER",
          text: trimmedText,
          isGuest: true,
          guestUsername: trimmedUsername,
        });

        if (wss) {
          wss.clients.forEach((client) => {
            if (client.readyState === WebSocket.OPEN) {
              client.send(JSON.stringify({
                type: "chat",
                data: { matchId, messageId: message.id },
              }));
            }
          });
        }

        return res.json(message);
      }

      // Handle authenticated user messages (requires pick)
      if (!userId) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userPick = await storage.getUserPickForMatch(userId, matchId);
      if (!userPick) {
        return res.status(403).json({ message: "Must make a pick to post messages" });
      }

      // Validate postAsRole against actual user permissions
      let validatedChatPostAsRole: string | undefined = undefined;
      const chatUser = await storage.getUser(userId);
      if (chatUser) {
        if (rawPostAsRole === "admin" && chatUser.isAdmin) {
          validatedChatPostAsRole = "admin";
        } else if (rawPostAsRole === "moderator" && chatUser.isModerator) {
          validatedChatPostAsRole = "moderator";
        }
      }

      // Authenticated users cannot spoof guest messages
      const message = await storage.createMessage({
        threadId: match.roomThreadId,
        userId,
        kind: "USER",
        text: trimmedText,
        isGuest: false,
        guestUsername: null,
        postAsRole: validatedChatPostAsRole,
      });

      if (wss) {
        wss.clients.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
              type: "chat",
              data: { matchId, messageId: message.id },
            }));
          }
        });
      }

      res.json(message);
    } catch (error) {
      console.error("Error posting message:", error);
      res.status(500).json({ message: "Failed to post message" });
    }
  });

  app.get('/api/matches/:matchId/play-by-play', async (req, res) => {
    try {
      const { matchId } = req.params;
      const events = await storage.getPlayByPlayEvents(matchId);
      res.json(events);
    } catch (error) {
      console.error("Error fetching play-by-play:", error);
      res.status(500).json({ message: "Failed to fetch play-by-play events" });
    }
  });

  // Get all matches (with optional status filter)
  app.get('/api/matches', async (req: any, res) => {
    try {
      const { status } = req.query;
      const userId = req.session?.userId;

      // Single LEFT JOIN query: matches + both teams + prediction + grading (replaces N+1 loop)
      const rows = await storage.getMatchesEnriched(status as string | undefined);

      // Batch-fetch all user picks in one query (replaces per-match getUserPickForMatch calls)
      let userPicksMap: Map<string, { choice: string; createdAt: Date | null }> | null = null;
      if (userId && rows.length > 0) {
        const matchIds = rows.map(r => r.id);
        userPicksMap = await storage.getUserPicksForMatches(userId, matchIds);
      }

      const matchesWithData = rows.map(row => {
        const userPick = userPicksMap?.get(row.id) ?? null;
        return {
          ...row,
          homeTeam: row.homeTeamName != null ? {
            id: row.homeTeamId,
            name: row.homeTeamName,
            abbreviation: row.homeTeamAbbreviation,
            logo: row.homeTeamLogo,
          } : null,
          awayTeam: row.awayTeamName != null ? {
            id: row.awayTeamId,
            name: row.awayTeamName,
            abbreviation: row.awayTeamAbbreviation,
            logo: row.awayTeamLogo,
          } : null,
          homeTeamName: row.homeTeamName || row.homeTeamAbbreviation || row.homeTeamId,
          awayTeamName: row.awayTeamName || row.awayTeamAbbreviation || row.awayTeamId,
          homeTeamAbbr: row.homeTeamAbbreviation || row.homeTeamId,
          awayTeamAbbr: row.awayTeamAbbreviation || row.awayTeamId,
          prediction: row.predMachinePick != null ? {
            machinePick: row.predMachinePick,
            confidencePct: row.predConfidencePct,
            fullAnalysis: row.predFullAnalysis,
            rationaleBullets: row.predRationaleBullets,
            sources: row.predSources,
            leagueInjuries: [], // Not needed in list view — enriched in matchup detail only
          } : null,
          userPick: userPick ? {
            choice: userPick.choice,
            createdAt: userPick.createdAt,
          } : null,
          grading: row.gradIsMachineCorrect !== null ? {
            isMachineCorrect: row.gradIsMachineCorrect,
          } : null,
        };
      });

      // Must be 'private' (not 'public') — the response includes user-specific
      // userPick data, so a public/shared cache (CDN) could serve user A's picks
      // to user B. private = browser-only cache, which is per-user and safe.
      res.setHeader('Cache-Control', 'private, max-age=30, stale-while-revalidate=60');
      res.json(matchesWithData);
    } catch (error) {
      console.error("Error fetching matches:", error);
      res.status(500).json({ message: "Failed to fetch matches" });
    }
  });

  // ===== MATCH OVERVIEW ENDPOINT (for matchup detail page) =====
  app.get('/api/matches/:matchId/overview', async (req: Request, res) => {
    try {
      const { matchId } = req.params;

      const match = await storage.getMatch(matchId);
      if (!match) return res.status(404).json({ message: 'Match not found' });

      const [homeTeam, awayTeam] = await Promise.all([
        storage.getTeam(match.homeTeamId),
        storage.getTeam(match.awayTeamId),
      ]);

      const homeTeamName = homeTeam?.name || '';
      const awayTeamName = awayTeam?.name || '';
      const league = match.league;

      const overviewUserId: string | null = (req as any).session?.userId ?? null;

      // ── Prediction + spread + prop tip + user pick + factor weights ──
      const [prediction, spreadRow, propTip, overviewUserPick, overviewFactorWeights] = await Promise.all([
        storage.getPredictionByMatchId(matchId),
        db.select().from(spreadPredictions).where(eq(spreadPredictions.matchId, matchId)).limit(1),
        storage.getPropTipByMatchId(matchId),
        overviewUserId ? storage.getUserPickForMatch(overviewUserId, matchId) : Promise.resolve(null),
        getFactorWeightsForMatch(match.startTime, match.league),
      ]);
      const spread = spreadRow[0] ?? null;

      // Look up the model's raw projected value for this prop tip's player+market
      // so the client can compute Over/Under/Pass against any book line the user enters.
      let premiumPropTipPredictedValue: number | null = null;
      if (propTip) {
        const [pppRow] = await db
          .select({ predictedValue: playerPropPredictions.predictedValue })
          .from(playerPropPredictions)
          .where(and(
            eq(playerPropPredictions.matchId, matchId),
            eq(playerPropPredictions.playerName, propTip.playerName),
            eq(playerPropPredictions.propType, propTip.market),
          ))
          .orderBy(desc(playerPropPredictions.createdAt))
          .limit(1);
        premiumPropTipPredictedValue = pppRow?.predictedValue ?? null;
      }

      // ── ELO ratings ──
      async function getTeamElo(teamId: string): Promise<number | null> {
        const rows = await db
          .select({ eloPost: teamEloDaily.eloPost })
          .from(teamEloDaily)
          .where(eq(teamEloDaily.teamId, teamId))
          .orderBy(sql`${teamEloDaily.date} DESC`)
          .limit(1);
        return rows[0]?.eloPost ?? null;
      }

      // ── Machine accuracy per team (grading table) ──
      interface AccuracyRow { correct: string; total: string; }
      async function getMachineAccuracy(teamId: string): Promise<{ correct: number; total: number; pct: number } | null> {
        try {
          const result = await pool.query<AccuracyRow>(
            `SELECT
               COUNT(*) FILTER (WHERE g.is_machine_correct = true) AS correct,
               COUNT(*) AS total
             FROM grading g
             JOIN matches m ON m.id = g.match_id
             WHERE m.home_team_id = $1 OR m.away_team_id = $1`,
            [teamId]
          );
          const row = result.rows[0];
          const total = Number(row?.total ?? 0);
          if (total < 3) return null;
          const correct = Number(row.correct);
          return { correct, total, pct: Math.round((correct / total) * 100) };
        } catch (err) {
          console.warn(`[OVERVIEW] getMachineAccuracy failed for team ${teamId}:`, err);
          return null;
        }
      }

      const [homeElo, awayElo, homeMachineAccuracy, awayMachineAccuracy, homePatternRows, awayPatternRows] = await Promise.all([
        getTeamElo(match.homeTeamId),
        getTeamElo(match.awayTeamId),
        getMachineAccuracy(match.homeTeamId),
        getMachineAccuracy(match.awayTeamId),
        db.select({
          avgScoredHome: teamBettingPatterns.avgScoredHome,
          avgScoredAway: teamBettingPatterns.avgScoredAway,
          scorePatternConfidence: teamBettingPatterns.scorePatternConfidence,
          avgScoreError: teamBettingPatterns.avgScoreError,
        }).from(teamBettingPatterns)
          .where(and(eq(teamBettingPatterns.teamId, match.homeTeamId), eq(teamBettingPatterns.league, match.league)))
          .limit(1),
        db.select({
          avgScoredHome: teamBettingPatterns.avgScoredHome,
          avgScoredAway: teamBettingPatterns.avgScoredAway,
          scorePatternConfidence: teamBettingPatterns.scorePatternConfidence,
          avgScoreError: teamBettingPatterns.avgScoreError,
        }).from(teamBettingPatterns)
          .where(and(eq(teamBettingPatterns.teamId, match.awayTeamId), eq(teamBettingPatterns.league, match.league)))
          .limit(1),
      ]);
      const homePat = homePatternRows[0] ?? null;
      const awayPat = awayPatternRows[0] ?? null;

      // ── Global Elo range for the league (for scaled bar display) ──
      let eloMin: number | null = null;
      let eloMax: number | null = null;
      try {
        interface EloRangeRow { elo_min: string | null; elo_max: string | null; }
        const eloRangeResult = await pool.query<EloRangeRow>(
          `SELECT MIN(latest_elo) AS elo_min, MAX(latest_elo) AS elo_max
           FROM (
             SELECT DISTINCT ON (ted.team_id) ted.elo_post AS latest_elo
             FROM team_elo_daily ted
             JOIN teams t ON t.id = ted.team_id
             WHERE t.league = $1
             ORDER BY ted.team_id, ted.date DESC
           ) sub`,
          [league]
        );
        const row = eloRangeResult.rows[0];
        if (row?.elo_min != null) eloMin = Math.round(Number(row.elo_min));
        if (row?.elo_max != null) eloMax = Math.round(Number(row.elo_max));
      } catch (e) {
        console.error('[OVERVIEW] Elo range query failed:', e);
      }

      // ── Recent form (last 5) — unchanged semantics for wins/losses/winPct ──
      async function getRecentFormFromDB(teamId: string): Promise<{ form: string[]; wins: number; losses: number }> {
        const recent = await db
          .select({
            homeTeamId: matches.homeTeamId,
            awayTeamId: matches.awayTeamId,
            scoreHome: matches.scoreHome,
            scoreAway: matches.scoreAway,
          })
          .from(matches)
          .where(
            sql`(${matches.homeTeamId} = ${teamId} OR ${matches.awayTeamId} = ${teamId})
              AND ${matches.status} IN ('FINAL', 'COMPLETED')
              AND ${matches.scoreHome} IS NOT NULL AND ${matches.scoreAway} IS NOT NULL`
          )
          .orderBy(sql`${matches.startTime} DESC`)
          .limit(5);

        const form: string[] = [];
        let wins = 0, losses = 0, draws = 0;
        for (const r of recent) {
          const isHome = r.homeTeamId === teamId;
          const myScore = isHome ? (r.scoreHome ?? 0) : (r.scoreAway ?? 0);
          const oppScore = isHome ? (r.scoreAway ?? 0) : (r.scoreHome ?? 0);
          if (myScore > oppScore) { form.push('W'); wins++; }
          else if (myScore < oppScore) { form.push('L'); losses++; }
          else { form.push('D'); draws++; }
        }
        return { form, wins, losses };
      }

      // ── Season stats for EPL/MLB: ppg, oppPpg, home/away splits, streak form ──
      // Limit 200 covers a full MLB season (162 games) plus buffer; no season boundary needed.
      async function getTeamSeasonStatsFromDB(teamId: string): Promise<{
        ppg: number | null;
        oppPpg: number | null;
        homeWins: number;
        homeLosses: number;
        awayWins: number;
        awayLosses: number;
        streakForm: string[];
      }> {
        const allMatches = await db
          .select({
            homeTeamId: matches.homeTeamId,
            awayTeamId: matches.awayTeamId,
            scoreHome: matches.scoreHome,
            scoreAway: matches.scoreAway,
          })
          .from(matches)
          .where(
            sql`(${matches.homeTeamId} = ${teamId} OR ${matches.awayTeamId} = ${teamId})
              AND ${matches.status} IN ('FINAL', 'COMPLETED')
              AND ${matches.scoreHome} IS NOT NULL AND ${matches.scoreAway} IS NOT NULL`
          )
          .orderBy(sql`${matches.startTime} DESC`)
          .limit(200);

        if (allMatches.length === 0) return { ppg: null, oppPpg: null, homeWins: 0, homeLosses: 0, awayWins: 0, awayLosses: 0, streakForm: [] };

        let totalFor = 0, totalAgainst = 0;
        let homeWins = 0, homeLosses = 0, awayWins = 0, awayLosses = 0;
        const streakForm: string[] = [];

        for (const r of allMatches) {
          const isHome = r.homeTeamId === teamId;
          const myScore = isHome ? (r.scoreHome ?? 0) : (r.scoreAway ?? 0);
          const oppScore = isHome ? (r.scoreAway ?? 0) : (r.scoreHome ?? 0);
          totalFor += myScore;
          totalAgainst += oppScore;
          if (myScore > oppScore) {
            if (isHome) homeWins++; else awayWins++;
            streakForm.push('W');
          } else if (myScore < oppScore) {
            if (isHome) homeLosses++; else awayLosses++;
            streakForm.push('L');
          } else {
            streakForm.push('D');
          }
        }

        const gp = allMatches.length;
        return {
          ppg: Math.round((totalFor / gp) * 10) / 10,
          oppPpg: Math.round((totalAgainst / gp) * 10) / 10,
          homeWins,
          homeLosses,
          awayWins,
          awayLosses,
          streakForm,
        };
      }

      // ── Streak helper ──
      function computeStreak(form: string[]): { type: string; count: number } | null {
        if (!form.length) return null;
        const type = form[0];
        let count = 0;
        for (const r of form) {
          if (r === type) count++;
          else break;
        }
        return { type, count };
      }

      let homeForm: string[] = [];
      let awayForm: string[] = [];
      let homeWins = 0, homeLosses = 0, awayWins = 0, awayLosses = 0;
      let homePpg: number | null = null, homeOppPpg: number | null = null;
      let awayPpg: number | null = null, awayOppPpg: number | null = null;
      let homeTeamHomeWins = 0, homeTeamHomeLosses = 0, homeTeamAwayWins = 0, homeTeamAwayLosses = 0;
      let awayTeamHomeWins = 0, awayTeamHomeLosses = 0, awayTeamAwayWins = 0, awayTeamAwayLosses = 0;
      // Streak form may differ from display form (ESPN returns up to 10; DB returns up to 200 season games)
      let homeStreakForm: string[] = [];
      let awayStreakForm: string[] = [];

      if (league === 'NBA') {
        const { getNBATeamInfo } = await import('./services/espn-team-stats');
        const [hi, ai] = await Promise.all([getNBATeamInfo(homeTeamName), getNBATeamInfo(awayTeamName)]);
        homeForm = (hi?.recentForm ?? []).slice(0, 5);
        awayForm = (ai?.recentForm ?? []).slice(0, 5);
        homeStreakForm = hi?.recentForm ?? [];
        awayStreakForm = ai?.recentForm ?? [];
        homeWins = hi?.wins ?? 0; homeLosses = hi?.losses ?? 0;
        awayWins = ai?.wins ?? 0; awayLosses = ai?.losses ?? 0;
        homePpg = hi?.ppg ?? null; homeOppPpg = hi?.oppPpg ?? null;
        awayPpg = ai?.ppg ?? null; awayOppPpg = ai?.oppPpg ?? null;
        homeTeamHomeWins = hi?.homeWins ?? 0; homeTeamHomeLosses = hi?.homeLosses ?? 0;
        homeTeamAwayWins = hi?.awayWins ?? 0; homeTeamAwayLosses = hi?.awayLosses ?? 0;
        awayTeamHomeWins = ai?.homeWins ?? 0; awayTeamHomeLosses = ai?.homeLosses ?? 0;
        awayTeamAwayWins = ai?.awayWins ?? 0; awayTeamAwayLosses = ai?.awayLosses ?? 0;
      } else if (league === 'NFL') {
        const { getNFLTeamStats } = await import('./services/espn-team-stats');
        const [hs, as_] = await Promise.all([getNFLTeamStats(homeTeamName), getNFLTeamStats(awayTeamName)]);
        homeForm = (hs?.recentForm ?? []).slice(0, 5);
        awayForm = (as_?.recentForm ?? []).slice(0, 5);
        homeStreakForm = hs?.recentForm ?? [];
        awayStreakForm = as_?.recentForm ?? [];
        homeWins = hs?.wins ?? 0; homeLosses = hs?.losses ?? 0;
        awayWins = as_?.wins ?? 0; awayLosses = as_?.losses ?? 0;
        homePpg = hs?.ppg ?? null; homeOppPpg = hs?.oppPpg ?? null;
        awayPpg = as_?.ppg ?? null; awayOppPpg = as_?.oppPpg ?? null;
        homeTeamHomeWins = hs?.homeWins ?? 0; homeTeamHomeLosses = hs?.homeLosses ?? 0;
        homeTeamAwayWins = hs?.awayWins ?? 0; homeTeamAwayLosses = hs?.awayLosses ?? 0;
        awayTeamHomeWins = as_?.homeWins ?? 0; awayTeamHomeLosses = as_?.homeLosses ?? 0;
        awayTeamAwayWins = as_?.awayWins ?? 0; awayTeamAwayLosses = as_?.awayLosses ?? 0;
      } else {
        const [hf, af, hs, as_] = await Promise.all([
          getRecentFormFromDB(match.homeTeamId),
          getRecentFormFromDB(match.awayTeamId),
          getTeamSeasonStatsFromDB(match.homeTeamId),
          getTeamSeasonStatsFromDB(match.awayTeamId),
        ]);
        homeForm = hf.form;
        awayForm = af.form;
        // Use full-season totals for WIN RECORD (not just the last-5 window)
        homeWins = hs.homeWins + hs.awayWins;
        homeLosses = hs.homeLosses + hs.awayLosses;
        awayWins = as_.homeWins + as_.awayWins;
        awayLosses = as_.homeLosses + as_.awayLosses;
        // Use season-long form for streak (not just the 5-game window)
        homeStreakForm = hs.streakForm;
        awayStreakForm = as_.streakForm;
        homePpg = hs.ppg; homeOppPpg = hs.oppPpg;
        awayPpg = as_.ppg; awayOppPpg = as_.oppPpg;
        homeTeamHomeWins = hs.homeWins; homeTeamHomeLosses = hs.homeLosses;
        homeTeamAwayWins = hs.awayWins; homeTeamAwayLosses = hs.awayLosses;
        awayTeamHomeWins = as_.homeWins; awayTeamHomeLosses = as_.homeLosses;
        awayTeamAwayWins = as_.awayWins; awayTeamAwayLosses = as_.awayLosses;
      }

      // Compute streaks from dedicated streak form arrays (not sliced display form)
      const homeStreak = computeStreak(homeStreakForm);
      const awayStreak = computeStreak(awayStreakForm);

      // ── Head-to-head ──
      interface H2HResult {
        homeWins: number;
        awayWins: number;
        draws: number;
        matches: Array<{ date: Date | string; homeTeam: string; awayTeam: string; homeScore: number; awayScore: number; winner: string }>;
      }
      let h2h: H2HResult | null = null;
      try {
        if (league === 'EPL') {
          const { getEPLMultiSeasonHeadToHead } = await import('./football-json-service');
          const eplH2H = await getEPLMultiSeasonHeadToHead(homeTeamName, awayTeamName, 8);
          h2h = {
            homeWins: eplH2H.team1Wins,
            awayWins: eplH2H.team2Wins,
            draws: eplH2H.draws,
            matches: eplH2H.matches.map(m => ({
              date: m.date,
              homeTeam: m.homeTeam,
              awayTeam: m.awayTeam,
              homeScore: m.homeScore,
              awayScore: m.awayScore,
              winner: m.homeScore > m.awayScore ? m.homeTeam : m.awayScore > m.homeScore ? m.awayTeam : 'DRAW',
            })),
          };
        } else {
          // Build H2H from DB matches — only select valid schema columns
          const dbH2H = await db
            .select({
              homeTeamId: matches.homeTeamId,
              awayTeamId: matches.awayTeamId,
              scoreHome: matches.scoreHome,
              scoreAway: matches.scoreAway,
              startTime: matches.startTime,
            })
            .from(matches)
            .where(
              sql`((${matches.homeTeamId} = ${match.homeTeamId} AND ${matches.awayTeamId} = ${match.awayTeamId})
                OR (${matches.homeTeamId} = ${match.awayTeamId} AND ${matches.awayTeamId} = ${match.homeTeamId}))
                AND ${matches.status} IN ('FINAL', 'COMPLETED')
                AND ${matches.scoreHome} IS NOT NULL`
            )
            .orderBy(sql`${matches.startTime} DESC`)
            .limit(5);

          if (dbH2H.length > 0) {
            let hW = 0, aW = 0, dW = 0;
            const h2hMatches = dbH2H.map(r => {
              const homeIsHome = r.homeTeamId === match.homeTeamId;
              const h = homeIsHome ? (r.scoreHome ?? 0) : (r.scoreAway ?? 0);
              const a = homeIsHome ? (r.scoreAway ?? 0) : (r.scoreHome ?? 0);
              let winner: string;
              if (h > a) { winner = homeTeamName; hW++; }
              else if (a > h) { winner = awayTeamName; aW++; }
              else { winner = 'DRAW'; dW++; }
              return {
                date: r.startTime,
                homeTeam: homeTeamName,
                awayTeam: awayTeamName,
                homeScore: h,
                awayScore: a,
                winner,
              };
            });
            h2h = { homeWins: hW, awayWins: aW, draws: dW, matches: h2hMatches };
          }
        }
      } catch (h2hErr) {
        console.error(`[OVERVIEW] H2H lookup failed for match ${matchId} (${league}):`, h2hErr);
      }

      // ── Injuries ──
      interface NormalizedInjury {
        playerName: string;
        status: string;
        description: string;
        teamName: string;
        tier?: 'HIGH' | 'MEDIUM' | 'LOW';
        returnDate?: string;
      }
      const injuriesRaw = ((prediction?.leagueInjuries ?? []) as Array<Record<string, unknown>>);
      const normalizedInjuries: NormalizedInjury[] = injuriesRaw.map(i => ({
        playerName: (i.playerName ?? i.player ?? '') as string,
        status: (i.status ?? '') as string,
        description: (i.description ?? '') as string,
        teamName: (i.teamName ?? i.team ?? '') as string,
        tier: i.tier as 'HIGH' | 'MEDIUM' | 'LOW' | undefined,
        returnDate: i.returnDate as string | undefined,
      }));

      const matchesTeam = (injTeamName: string, checkTeam: string): boolean => {
        const inj = injTeamName.toLowerCase().trim();
        const chk = checkTeam.toLowerCase().trim();
        if (!inj) return false;
        // 1. Exact match
        if (inj === chk) return true;
        // 2. One fully contains the other
        if (chk.includes(inj) || inj.includes(chk)) return true;
        // 3. Team nickname (last word) match — e.g. "Lakers", "Clippers", "Warriors"
        const injNickname = inj.split(' ').at(-1) ?? '';
        const chkNickname = chk.split(' ').at(-1) ?? '';
        if (injNickname.length > 3 && chkNickname.length > 3 && injNickname === chkNickname) return true;
        // 4. Any significant word (> 3 chars) from the full team name appears in injury teamName
        const chkWords = chk.split(' ').filter(w => w.length > 3);
        return chkWords.some(w => inj.includes(w));
      };

      let homeInjuries = normalizedInjuries.filter(i => matchesTeam(i.teamName, homeTeamName));
      let awayInjuries = normalizedInjuries.filter(i => matchesTeam(i.teamName, awayTeamName));

      // ── MLB enrichment (probable pitchers via ESPN, team record via ESPN, Baseball Savant) ──
      interface MLBEnrichmentPitcherStats {
        era: number | null;
        whip: number | null;
        wins: number | null;
        losses: number | null;
        strikeouts: number | null;
        inningsPitched: number | null;
      }
      interface MLBEnrichmentPitcher {
        id: string;
        name: string;
        stats: MLBEnrichmentPitcherStats | null;
      }
      interface MLBTeamStatsEnrichment {
        wins: number;
        losses: number;
        homeWins: number;
        homeLosses: number;
        roadWins: number;
        roadLosses: number;
        avgRunsFor: number;
        avgRunsAgainst: number;
        winPercent: number;
      }
      interface MLBSavantEnrichment {
        teamName: string;
        pitcherXEra: number;
        pitcherXwOba: number;
        batterXwOba: number;
        barrelPct: number;
        pitcherSampleSize: number;
        batterSampleSize: number;
      }
      interface MLBEnrichmentData {
        probablePitchers: {
          home: MLBEnrichmentPitcher | null;
          away: MLBEnrichmentPitcher | null;
        } | null;
        teamStats: {
          home: MLBTeamStatsEnrichment | null;
          away: MLBTeamStatsEnrichment | null;
        };
        savant: {
          home: MLBSavantEnrichment | null;
          away: MLBSavantEnrichment | null;
        };
      }

      let mlbEnrichment: MLBEnrichmentData | null = null;
      if (league === 'MLB') {
        try {
          const {
            getMLBProbablePitchers,
            getMLBPitcherSeasonStats,
            getMLBTeamSeasonStats,
          } = await import('./services/espn-mlb');
          const { getBaseballSavantStats } = await import('./services/baseball-savant');

          // ESPN event ID is the externalId for games synced via ESPN (new format)
          // Old records use 'mlb-{gamePk}' format — probables not available for those
          const espnEventId = match.externalId && !match.externalId.startsWith('mlb-')
            ? match.externalId
            : null;

          // getBaseballSavantStats is memoized (24h TTL) so this reuses the
          // prediction-engine's cached result rather than making a new fetch.
          const [pitchers, homeTeamStats, awayTeamStats, homeSavant, awaySavant, mlbInjuryList] = await Promise.all([
            espnEventId ? getMLBProbablePitchers(espnEventId) : Promise.resolve(null),
            getMLBTeamSeasonStats(homeTeamName),
            getMLBTeamSeasonStats(awayTeamName),
            getBaseballSavantStats(homeTeamName),
            getBaseballSavantStats(awayTeamName),
            getMLBInjuries(homeTeamName, awayTeamName),
          ]);

          // Merge ESPN injuries (dedupe by playerName)
          const existingHomeNames = new Set(homeInjuries.map(i => i.playerName.toLowerCase()));
          const existingAwayNames = new Set(awayInjuries.map(i => i.playerName.toLowerCase()));
          for (const inj of mlbInjuryList) {
            const norm: NormalizedInjury = {
              playerName: inj.playerName,
              status: inj.status,
              description: inj.description,
              teamName: inj.teamName ?? '',
            };
            if (matchesTeam(norm.teamName, homeTeamName) && !existingHomeNames.has(norm.playerName.toLowerCase())) {
              homeInjuries = [...homeInjuries, norm];
              existingHomeNames.add(norm.playerName.toLowerCase());
            } else if (matchesTeam(norm.teamName, awayTeamName) && !existingAwayNames.has(norm.playerName.toLowerCase())) {
              awayInjuries = [...awayInjuries, norm];
              existingAwayNames.add(norm.playerName.toLowerCase());
            }
          }

          let homePitcherStats: MLBEnrichmentPitcherStats | null = null;
          let awayPitcherStats: MLBEnrichmentPitcherStats | null = null;
          if (pitchers?.home?.id || pitchers?.away?.id) {
            const [hps, aps] = await Promise.all([
              pitchers?.home?.id ? getMLBPitcherSeasonStats(pitchers.home.id) : Promise.resolve(null),
              pitchers?.away?.id ? getMLBPitcherSeasonStats(pitchers.away.id) : Promise.resolve(null),
            ]);
            homePitcherStats = hps;
            awayPitcherStats = aps;
          }

          mlbEnrichment = {
            probablePitchers: pitchers ? {
              home: pitchers.home ? {
                id: pitchers.home.id,
                name: pitchers.home.fullName,
                stats: homePitcherStats,
              } : null,
              away: pitchers.away ? {
                id: pitchers.away.id,
                name: pitchers.away.fullName,
                stats: awayPitcherStats,
              } : null,
            } : null,
            teamStats: {
              home: homeTeamStats,
              away: awayTeamStats,
            },
            savant: {
              home: homeSavant,
              away: awaySavant,
            },
          };
        } catch (mlbErr) {
          console.error('[OVERVIEW] MLB enrichment failed:', mlbErr);
        }
      }

      // ── AFL enrichment (Squiggle standings, H2H, consensus tips) ──
      interface AFLStandingEnrichment {
        rank: number;
        wins: number;
        losses: number;
        draws: number;
        played: number;
        pts: number;
        percentage: number;
        goalsFor: number;
        goalsAgainst: number;
      }
      interface AFLEnrichmentData {
        homeStanding: AFLStandingEnrichment | null;
        awayStanding: AFLStandingEnrichment | null;
        round: number | null;
        roundName: string | null;
        venue: string | null;
        consensusHomeConfidence: number | null;
        consensusTipTeam: string | null;
        predictedHomeMargin: number | null;
        tips: Array<{ source: string; tip: string; confidence: number; margin: number | null }>;
        h2h: {
          homeWins: number;
          awayWins: number;
          draws: number;
          homeAvgScore: number;
          awayAvgScore: number;
          gamesConsidered: number;
        } | null;
      }

      let aflEnrichment: AFLEnrichmentData | null = null;
      if (league === 'AFL') {
        try {
          const {
            getAFLStandings,
            getAFLGames,
            getAFLGameTips,
            getAFLH2H,
            findStanding,
          } = await import('./services/squiggle-api');

          const currentYear = new Date().getFullYear();

          // Find the specific Squiggle game to get round/venue
          const allGames = await getAFLGames(currentYear);
          const squiggleGame = allGames.find(g => match.externalId === `afl-${g.id}`);

          const round = squiggleGame?.round ?? null;
          const roundName = squiggleGame?.roundname ?? null;
          const venue = squiggleGame?.venue ?? null;

          const [standings, h2hData] = await Promise.all([
            getAFLStandings(currentYear),
            getAFLH2H(homeTeamName, awayTeamName, 3),
          ]);

          const homeStanding = findStanding(standings, homeTeamName);
          const awayStanding = findStanding(standings, awayTeamName);

          const tipData = round !== null
            ? await getAFLGameTips(currentYear, round, homeTeamName, awayTeamName)
            : null;

          const toStanding = (s: typeof homeStanding): AFLStandingEnrichment | null => {
            if (!s) return null;
            return {
              rank: s.rank,
              wins: s.wins,
              losses: s.losses,
              draws: s.draws,
              played: s.played,
              pts: s.pts,
              percentage: Math.round(s.percentage * 10) / 10,
              goalsFor: s.goals_for,
              goalsAgainst: s.goals_against,
            };
          };

          aflEnrichment = {
            homeStanding: toStanding(homeStanding),
            awayStanding: toStanding(awayStanding),
            round,
            roundName,
            venue,
            consensusHomeConfidence: tipData?.consensusHomeConfidence ?? null,
            consensusTipTeam: tipData?.consensusTipTeam ?? null,
            predictedHomeMargin: tipData?.predictedHomeMargin ?? null,
            tips: tipData?.tips ?? [],
            h2h: h2hData ? {
              homeWins: h2hData.team1Wins,
              awayWins: h2hData.team2Wins,
              draws: h2hData.draws,
              homeAvgScore: h2hData.team1AvgScore,
              awayAvgScore: h2hData.team2AvgScore,
              gamesConsidered: h2hData.recentGames.length,
            } : null,
          };
        } catch (aflErr) {
          console.error('[OVERVIEW] AFL enrichment failed:', aflErr);
        }
      }

      // ── NBA enrichment (live ESPN standings, season splits, H2H, recent form) ──
      interface NBAStandingEnrichment {
        conference: 'East' | 'West';
        conferenceRank: number;
        wins: number;
        losses: number;
        winPct: number;
        gamesBehind: number;
        ppg: number;
        oppPpg: number;
        differential: number;
        streak: string;
        last10: string;
        homeRecord: string;
        awayRecord: string;
      }
      interface NBARecentGame {
        date: string;
        opponent: string;
        venue: 'home' | 'away';
        teamScore: number;
        oppScore: number;
        result: 'W' | 'L';
      }
      interface NBAH2HEnrichment {
        homeWins: number;
        awayWins: number;
        totalMeetings: number;
        homeAvgScore: number | null;
        awayAvgScore: number | null;
        lastMeeting: {
          date: string;
          homeTeam: string;
          awayTeam: string;
          homeScore: number;
          awayScore: number;
          season: number;
        } | null;
      }
      interface NBAEnrichmentData {
        homeStanding: NBAStandingEnrichment | null;
        awayStanding: NBAStandingEnrichment | null;
        h2h: NBAH2HEnrichment | null;
        homeRecentForm: NBARecentGame[];
        awayRecentForm: NBARecentGame[];
      }

      let nbaEnrichment: NBAEnrichmentData | null = null;
      if (league === 'NBA') {
        try {
          const { getNBATeamSeasonStats, getNBAH2H } = await import('./services/nba-stats');
          const { getNBARecentMatches } = await import('./services/espn-team-stats');

          const [homeStats, awayStats, h2hData, homeRecent, awayRecent] = await Promise.all([
            getNBATeamSeasonStats(homeTeamName).catch(() => null),
            getNBATeamSeasonStats(awayTeamName).catch(() => null),
            getNBAH2H(homeTeamName, awayTeamName, 3, new Date(match.startTime).getFullYear()).catch(() => null),
            getNBARecentMatches(homeTeamName, 5).catch(() => []),
            getNBARecentMatches(awayTeamName, 5).catch(() => []),
          ]);

          // Robust home/away detection mirrors prediction-engine: try full name, then mascot, then token overlap.
          // Returns null when classification is fully inconclusive so the caller can drop the row.
          const teamPlaysHome = (m: { homeTeam: string; awayTeam: string }, teamName: string): boolean | null => {
            const home = m.homeTeam.toLowerCase();
            const away = m.awayTeam.toLowerCase();
            const full = teamName.toLowerCase();
            if (home === full) return true;
            if (away === full) return false;
            if (home.includes(full) && !away.includes(full)) return true;
            if (away.includes(full) && !home.includes(full)) return false;
            const tokens = teamName.toLowerCase().split(/\s+/).filter(t => t.length >= 4);
            const mascot = tokens[tokens.length - 1] ?? '';
            if (mascot && home.includes(mascot) && !away.includes(mascot)) return true;
            if (mascot && away.includes(mascot) && !home.includes(mascot)) return false;
            const homeMatches = tokens.filter(t => home.includes(t)).length;
            const awayMatches = tokens.filter(t => away.includes(t)).length;
            if (homeMatches === 0 && awayMatches === 0) return null;
            if (homeMatches === awayMatches) return null;
            return homeMatches > awayMatches;
          };

          const toRecentGame = (m: { homeTeam: string; awayTeam: string; homeScore: number; awayScore: number; date: string }, teamName: string): NBARecentGame | null => {
            const isHome = teamPlaysHome(m, teamName);
            if (isHome === null) return null;
            const teamScore = isHome ? m.homeScore : m.awayScore;
            const oppScore = isHome ? m.awayScore : m.homeScore;
            return {
              date: m.date,
              opponent: isHome ? m.awayTeam : m.homeTeam,
              venue: isHome ? 'home' : 'away',
              teamScore,
              oppScore,
              result: teamScore >= oppScore ? 'W' : 'L',
            };
          };

          const toStanding = (s: typeof homeStats): NBAStandingEnrichment | null => {
            if (!s) return null;
            return {
              conference: s.conference,
              conferenceRank: s.conferenceRank,
              wins: s.wins,
              losses: s.losses,
              winPct: s.winPct,
              gamesBehind: s.gamesBehind,
              ppg: s.ppg,
              oppPpg: s.oppPpg,
              differential: s.differential,
              streak: s.streak,
              last10: s.last10,
              homeRecord: s.homeRecord,
              awayRecord: s.awayRecord,
            };
          };

          let h2h: NBAH2HEnrichment | null = null;
          if (h2hData && h2hData.totalMeetings > 0) {
            const homeWins = h2hData.team1 === homeTeamName ? h2hData.team1Wins : h2hData.team2Wins;
            const awayWins = h2hData.team1 === homeTeamName ? h2hData.team2Wins : h2hData.team1Wins;
            const homeAvg = h2hData.team1 === homeTeamName ? h2hData.team1AvgScore : h2hData.team2AvgScore;
            const awayAvg = h2hData.team1 === homeTeamName ? h2hData.team2AvgScore : h2hData.team1AvgScore;
            const lastMeeting = h2hData.recentMeetings[0] ?? null;
            h2h = {
              homeWins,
              awayWins,
              totalMeetings: h2hData.totalMeetings,
              homeAvgScore: homeAvg,
              awayAvgScore: awayAvg,
              lastMeeting: lastMeeting ? {
                date: lastMeeting.date,
                homeTeam: lastMeeting.homeTeam,
                awayTeam: lastMeeting.awayTeam,
                homeScore: lastMeeting.homeScore,
                awayScore: lastMeeting.awayScore,
                season: lastMeeting.season,
              } : null,
            };
          }

          const dropNulls = <T,>(xs: Array<T | null>): T[] => xs.filter((x): x is T => x !== null);
          nbaEnrichment = {
            homeStanding: toStanding(homeStats),
            awayStanding: toStanding(awayStats),
            h2h,
            homeRecentForm: dropNulls(homeRecent.map(m => toRecentGame(m, homeTeamName))),
            awayRecentForm: dropNulls(awayRecent.map(m => toRecentGame(m, awayTeamName))),
          };
        } catch (nbaErr) {
          console.error('[OVERVIEW] NBA enrichment failed:', nbaErr);
        }
      }

      // ── Community consensus ──
      const community = await getCommunityStatsWithAuth(matchId);

      // ── "The Edge" statement ──
      const eloDelta = (homeElo ?? 1500) - (awayElo ?? 1500);
      const homeFormWins = homeForm.filter(f => f === 'W').length;
      const awayFormWins = awayForm.filter(f => f === 'W').length;

      let edgeParts: string[] = [];
      const strongerTeam = eloDelta > 0 ? homeTeamName : eloDelta < 0 ? awayTeamName : null;
      const absEloDelta = Math.abs(Math.round(eloDelta));
      if (strongerTeam && absEloDelta >= 20) {
        edgeParts.push(`${strongerTeam} hold a +${absEloDelta} ELO rating advantage`);
      }
      if (homeForm.length >= 3 && awayForm.length >= 3) {
        if (homeFormWins > awayFormWins + 1) {
          edgeParts.push(`${homeTeamName} are in better recent form (${homeFormWins}/${homeForm.length} last games)`);
        } else if (awayFormWins > homeFormWins + 1) {
          edgeParts.push(`${awayTeamName} are in better recent form (${awayFormWins}/${awayForm.length} last games)`);
        }
      }
      const edge = edgeParts.length > 0 ? edgeParts.join('; ') : 'Closely matched teams — could go either way';

      // ── Structured edge breakdown ──
      const edgePartsStructured: Array<{ type: string; label: string; description: string; side: 'home' | 'away' | 'neutral' }> = [];

      // Helper: short team label (last word)
      const shortHome = homeTeamName.split(' ').pop() ?? homeTeamName;
      const shortAway = awayTeamName.split(' ').pop() ?? awayTeamName;

      if (strongerTeam && absEloDelta >= 20) {
        const weakerElo = eloDelta > 0 ? awayElo : homeElo;
        const strongerElo = eloDelta > 0 ? homeElo : awayElo;
        const weakerTeam = eloDelta > 0 ? awayTeamName : homeTeamName;
        edgePartsStructured.push({
          type: 'elo', label: 'ELO RATING',
          description: `${strongerTeam} ${strongerElo} vs ${weakerTeam} ${weakerElo} (+${absEloDelta})`,
          side: eloDelta > 0 ? 'home' : 'away',
        });
      }
      if (homeForm.length >= 3 && awayForm.length >= 3) {
        const n = Math.min(homeForm.length, awayForm.length, 5);
        if (homeFormWins > awayFormWins + 1) {
          const homeL = homeForm.length - homeFormWins;
          const awayL = awayForm.length - awayFormWins;
          const streakNote = homeStreak?.type === 'W' && homeStreak.count >= 3 ? ` · ${shortHome} W${homeStreak.count} streak` : '';
          edgePartsStructured.push({
            type: 'form', label: `FORM (LAST ${n})`,
            description: `${shortHome} ${homeFormWins}-${homeL} · ${shortAway} ${awayFormWins}-${awayL}${streakNote}`,
            side: 'home',
          });
        } else if (awayFormWins > homeFormWins + 1) {
          const homeL = homeForm.length - homeFormWins;
          const awayL = awayForm.length - awayFormWins;
          const streakNote = awayStreak?.type === 'W' && awayStreak.count >= 3 ? ` · ${shortAway} W${awayStreak.count} streak` : '';
          edgePartsStructured.push({
            type: 'form', label: `FORM (LAST ${n})`,
            description: `${shortAway} ${awayFormWins}-${awayL} · ${shortHome} ${homeFormWins}-${homeL}${streakNote}`,
            side: 'away',
          });
        }
      }
      if (h2h && h2h.matches && h2h.matches.length >= 3) {
        const h2hTotal = h2h.homeWins + h2h.awayWins + (h2h.draws ?? 0);
        if (h2hTotal >= 3 && h2h.homeWins / h2hTotal >= 0.6) {
          const drawNote = h2h.draws > 0 ? ` · ${h2h.draws}D` : '';
          edgePartsStructured.push({
            type: 'h2h', label: `H2H (LAST ${h2hTotal})`,
            description: `${shortHome} ${h2h.homeWins}W · ${shortAway} ${h2h.awayWins}W${drawNote}`,
            side: 'home',
          });
        } else if (h2hTotal >= 3 && h2h.awayWins / h2hTotal >= 0.6) {
          const drawNote = h2h.draws > 0 ? ` · ${h2h.draws}D` : '';
          edgePartsStructured.push({
            type: 'h2h', label: `H2H (LAST ${h2hTotal})`,
            description: `${shortAway} ${h2h.awayWins}W · ${shortHome} ${h2h.homeWins}W${drawNote}`,
            side: 'away',
          });
        }
      }

      // ── Key players from player_impact ──
      const [homePlayerRows, awayPlayerRows] = await Promise.all([
        db.select().from(playerImpact).where(eq(playerImpact.teamId, match.homeTeamId)).orderBy(desc(playerImpact.rating), desc(playerImpact.gameDate)).limit(12),
        db.select().from(playerImpact).where(eq(playerImpact.teamId, match.awayTeamId)).orderBy(desc(playerImpact.rating), desc(playerImpact.gameDate)).limit(12),
      ]);
      const dedupByName = <T extends { playerName: string }>(rows: T[]): T[] => {
        const seen = new Set<string>();
        return rows.filter(r => { const k = r.playerName.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
      };
      const homePlayers = dedupByName(homePlayerRows);
      const awayPlayers = dedupByName(awayPlayerRows);

      // Key absences — factual: name, position, rating, status
      for (const p of homePlayers.filter(p => (p.rating ?? 0) >= 7 && (p.status === 'OUT' || p.status === 'DOUBTFUL')).slice(0, 1)) {
        const posNote = p.position ? ` ${p.position}` : '';
        const ratingNote = p.rating != null ? ` ★${p.rating.toFixed(1)}` : '';
        edgePartsStructured.push({
          type: 'absence', label: 'KEY ABSENCE',
          description: `${p.playerName}${posNote}${ratingNote} — ${p.status} (${shortHome})`,
          side: 'away',
        });
      }
      for (const p of awayPlayers.filter(p => (p.rating ?? 0) >= 7 && (p.status === 'OUT' || p.status === 'DOUBTFUL')).slice(0, 1)) {
        const posNote = p.position ? ` ${p.position}` : '';
        const ratingNote = p.rating != null ? ` ★${p.rating.toFixed(1)}` : '';
        edgePartsStructured.push({
          type: 'absence', label: 'KEY ABSENCE',
          description: `${p.playerName}${posNote}${ratingNote} — ${p.status} (${shortAway})`,
          side: 'home',
        });
      }

      // Neutral fallback — show raw numbers, not a vague sentence
      if (edgePartsStructured.length === 0) {
        const n = Math.min(homeForm.length, awayForm.length, 5);
        const eloPart = `${shortHome} ${homeElo} vs ${shortAway} ${awayElo}`;
        const formPart = n > 0 ? ` · ${shortHome} ${homeFormWins}-${homeForm.length - homeFormWins} ${shortAway} ${awayFormWins}-${awayForm.length - awayFormWins} L${n}` : '';
        edgePartsStructured.push({ type: 'neutral', label: 'STATS', description: `${eloPart}${formPart}`, side: 'neutral' });
      }

      const keyPlayersData = {
        home: homePlayers.slice(0, 5).map(p => ({ playerName: p.playerName, position: p.position ?? null, rating: p.rating ?? null, status: p.status })),
        away: awayPlayers.slice(0, 5).map(p => ({ playerName: p.playerName, position: p.position ?? null, rating: p.rating ?? null, status: p.status })),
      };

      // Server-side confidence gating for match overview: only expose to super admin or when public
      const overviewCallerUserId = (req as any).session?.userId;
      const overviewCallerUser = overviewCallerUserId ? await storage.getUser(overviewCallerUserId) : null;
      const overviewConfSettingRows = await db.select().from(systemSettings).where(eq(systemSettings.key, 'confidence_public')).limit(1);
      const overviewConfidencePublic = overviewConfSettingRows.length > 0 ? (overviewConfSettingRows[0].value as boolean) : false;
      const overviewShowConfidence = !!(overviewCallerUser?.isSuperAdmin) || overviewConfidencePublic;

      // Compute calibrated v3.0-analytics confidence for MatchDetail display (gated)
      let overviewConfidenceV3Pct: number | null = null;
      if (overviewShowConfidence && prediction?.analyticsWinProb != null) {
        const calResult = await applyCalibratedProb('v3.0-analytics', computeSeason(new Date(match.startTime)), prediction.analyticsWinProb);
        overviewConfidenceV3Pct = Math.round(calResult.prob * 100);
      }

      res.json({
        match: {
          id: match.id,
          homeTeam: homeTeamName,
          awayTeam: awayTeamName,
          homeTeamId: match.homeTeamId,
          awayTeamId: match.awayTeamId,
          league: match.league,
          sport: match.sport,
          startTime: match.startTime,
          status: match.status,
          scoreHome: match.scoreHome ?? null,
          scoreAway: match.scoreAway ?? null,
          pickChangeAllowedUntil: match.pickChangeAllowedUntil ?? null,
        },
        prediction: prediction ? {
          machinePick: prediction.machinePick,
          confidencePct: prediction.confidencePct,
          // Gated fields — only returned for super admin or when confidence_public=true
          ...(overviewShowConfidence ? {
            analyticsWinProb: prediction.analyticsWinProb ?? null,
            confidenceV3Pct: overviewConfidenceV3Pct,
          } : {}),
          rationaleBullets: prediction.rationaleBullets as string[],
          fullAnalysis: prediction.fullAnalysis ?? null,
          projectedHomeScore: spread?.predictedHomeScore ?? null,
          projectedAwayScore: spread?.predictedAwayScore ?? null,
          historicalSampleSize: prediction.historicalSampleSize ?? null,
          factorWeights: overviewFactorWeights,
        } : null,
        comparison: {
          home: {
            eloRating: homeElo ? Math.round(homeElo) : null,
            recentForm: homeForm.slice(0, 5),
            wins: homeWins,
            losses: homeLosses,
            winPct: homeWins + homeLosses > 0 ? homeWins / (homeWins + homeLosses) : null,
            ppg: homePpg,
            oppPpg: homeOppPpg,
            homeWins: homeTeamHomeWins,
            homeLosses: homeTeamHomeLosses,
            awayWins: homeTeamAwayWins,
            awayLosses: homeTeamAwayLosses,
            streak: homeStreak,
            machineAccuracy: homeMachineAccuracy,
            patternAvgHome: homePat?.avgScoredHome ?? null,
            patternAvgAway: homePat?.avgScoredAway ?? null,
            patternConfidence: homePat?.scorePatternConfidence ?? null,
            patternError: homePat?.avgScoreError ?? null,
          },
          away: {
            eloRating: awayElo ? Math.round(awayElo) : null,
            recentForm: awayForm.slice(0, 5),
            wins: awayWins,
            losses: awayLosses,
            winPct: awayWins + awayLosses > 0 ? awayWins / (awayWins + awayLosses) : null,
            ppg: awayPpg,
            oppPpg: awayOppPpg,
            homeWins: awayTeamHomeWins,
            homeLosses: awayTeamHomeLosses,
            awayWins: awayTeamAwayWins,
            awayLosses: awayTeamAwayLosses,
            streak: awayStreak,
            machineAccuracy: awayMachineAccuracy,
            patternAvgHome: awayPat?.avgScoredHome ?? null,
            patternAvgAway: awayPat?.avgScoredAway ?? null,
            patternConfidence: awayPat?.scorePatternConfidence ?? null,
            patternError: awayPat?.avgScoreError ?? null,
          },
          eloDelta: Math.round(eloDelta),
          eloMin,
          eloMax,
        },
        headToHead: h2h,
        injuries: {
          home: homeInjuries,
          away: awayInjuries,
        },
        community,
        userPick: overviewUserPick ? { choice: overviewUserPick.choice } : null,
        edge,
        edgeParts: edgePartsStructured,
        keyPlayers: keyPlayersData,
        mlbEnrichment,
        aflEnrichment,
        nbaEnrichment,
        propTip: (() => {
          if (!propTip) return null;
          // Don't surface a prop tip for an injured player
          const injuredNames = new Set(
            [...homeInjuries, ...awayInjuries].map(i => i.playerName.toLowerCase().trim())
          );
          if (injuredNames.size > 0 && injuredNames.has(propTip.playerName.toLowerCase().trim())) {
            console.log(`[PROP-TIP] Suppressing prop tip for injured player: ${propTip.playerName}`);
            return null;
          }
          return {
            playerName: propTip.playerName,
            market: propTip.market,
            line: propTip.line,
            pick: propTip.pick,
            odds: propTip.odds,
            confidence: propTip.confidence,
            rawConfidence: propTip.rawConfidence ?? null,
            calibrationScope: propTip.calibrationScope ?? null,
            rationale: propTip.rationale,
            playerRecentAvg: propTip.playerRecentAvg ?? null,
            predictedValue: premiumPropTipPredictedValue,
            result: propTip.result ?? null,
            actualValue: propTip.actualValue ?? null,
          };
        })(),
      });
    } catch (error: any) {
      console.error('Error fetching match overview:', error);
      res.status(500).json({ message: 'Failed to fetch match overview' });
    }
  });

  // ── Betting signal (edge %, Kelly, signal strength) — premium/admin/mod only ──
  app.get('/api/matches/:matchId/signal', async (req: any, res) => {
    try {
      const { matchId } = req.params;
      const sessionUserId = req.session?.userId;
      if (!sessionUserId) return res.status(403).json({ message: 'Forbidden' });

      const [u] = await db
        .select({
          isAdmin: users.isAdmin,
          isModerator: users.isModerator,
          isSuperAdmin: users.isSuperAdmin,
          subscriptionStatus: users.subscriptionStatus,
        })
        .from(users)
        .where(eq(users.id, sessionUserId))
        .limit(1);

      if (!u) return res.status(403).json({ message: 'Forbidden' });

      const isPremiumUser = u.subscriptionStatus === 'active' || u.subscriptionStatus === 'trialing';
      if (!u.isAdmin && !u.isModerator && !u.isSuperAdmin && !isPremiumUser) {
        return res.status(403).json({ message: 'Forbidden' });
      }

      const match = await storage.getMatch(matchId);
      if (!match) return res.status(404).json({ message: 'Match not found' });

      const sport = getSportById(match.league);
      if (!sport) return res.json(null);

      const [homeTeam, awayTeam] = await Promise.all([
        storage.getTeam(match.homeTeamId),
        storage.getTeam(match.awayTeamId),
      ]);
      const homeTeamName = homeTeam?.name ?? '';
      const awayTeamName = awayTeam?.name ?? '';

      const signalsResult = await getTradingSignals(sport);
      const signals = Array.isArray(signalsResult) ? signalsResult : signalsResult.data;

      // Primary: exact matchId lookup (signal_id is always set to the DB match ID)
      let signal = signals.find(s => s.signal_id === matchId);

      // Fallback: fuzzy team-name matching (handles cases where signal was generated
      // before the match was in the DB, or IDs diverged)
      if (!signal && homeTeamName && awayTeamName) {
        const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
        const hNorm = norm(homeTeamName);
        const aNorm = norm(awayTeamName);
        signal = signals.find(s => {
          const sh = norm(s.home_team);
          const sa = norm(s.away_team);
          return (sh.includes(hNorm) || hNorm.includes(sh)) &&
                 (sa.includes(aNorm) || aNorm.includes(sa));
        });
      }

      if (!signal) return res.json(null);

      // Resolve odds freshness timestamp — per-prediction audit trail is primary, DB lookup secondary.
      // prediction.oddsLoggedAt is the timestamp recorded at generation time and gives exact audit fidelity.
      let oddsFetchedAt: number | null = null;
      const predForSignal = await storage.getPredictionByMatchId(matchId);
      if (predForSignal?.oddsLoggedAt) {
        // Primary: stored at prediction generation time — most accurate for audit
        oddsFetchedAt = new Date(predForSignal.oddsLoggedAt).getTime();
      } else {
        // Secondary: fresh DB odds_log lookup (live view), narrowed by league + matchId
        const dbOddsEntry = await storage.getLatestOddsLog(homeTeamName, awayTeamName, { league: match.league, matchId });
        if (dbOddsEntry) {
          oddsFetchedAt = dbOddsEntry.fetchedAt.getTime();
        } else if (predForSignal?.analysisAt) {
          // Tertiary: prediction generation time as proxy
          oddsFetchedAt = new Date(predForSignal.analysisAt).getTime();
        }
      }

      return res.json({
        pick: signal.pick,
        pick_name: signal.pick_name,
        edge_pct: signal.edge_pct,
        kelly_fraction: signal.kelly_fraction,
        signal_strength: signal.signal_strength,
        ats_trend: signal.ats_trend,
        model_probability: signal.model_probability,
        fair_odds_decimal: signal.fair_odds_decimal,
        raw_home_prob: signal.raw_home_prob,
        raw_away_prob: signal.raw_away_prob,
        home_moneyline: signal.home_moneyline ?? null,
        away_moneyline: signal.away_moneyline ?? null,
        odds_at: oddsFetchedAt,
      });
    } catch (err) {
      console.error('[SIGNAL]', err);
      return res.status(500).json({ message: 'Internal server error' });
    }
  });

  // All-sports consolidated signals — premium/admin/mod only
  app.get('/api/signals/all', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(403).json({ message: 'Forbidden' });
      const user = await storage.getUser(userId);
      if (!user) return res.status(403).json({ message: 'Forbidden' });
      const isPrivileged =
        user.role === 'admin' || user.role === 'moderator' || user.role === 'superadmin' ||
        user.subscriptionStatus === 'active' || user.subscriptionStatus === 'trialing';
      if (!isPrivileged) return res.status(403).json({ message: 'Forbidden' });

      const { getActiveSports } = await import('./v1/config/sports');
      const sports = getActiveSports();

      const results = await Promise.allSettled(
        sports.map(sport => getTradingSignals(sport))
      );

      const allSignals: any[] = [];
      results.forEach((result, i) => {
        if (result.status === 'fulfilled') {
          const raw = result.value;
          const signals = Array.isArray(raw) ? raw : (raw as any).data ?? [];
          for (const s of signals) {
            allSignals.push({ ...s, league: sports[i].id });
          }
        }
      });

      allSignals.sort((a, b) => (b.signal_strength ?? 0) - (a.signal_strength ?? 0));
      return res.json({ signals: allSignals });
    } catch (err) {
      console.error('[SIGNALS/ALL]', err);
      return res.status(500).json({ message: 'Internal server error' });
    }
  });

  app.get('/api/matches/next-scheduled', async (req, res) => {
    try {
      const match = await storage.getNextScheduledMatch();
      if (!match) {
        return res.json(null);
      }
      res.json(match);
    } catch (error) {
      console.error("Error fetching next scheduled match:", error);
      res.status(500).json({ message: "Failed to fetch next scheduled match" });
    }
  });

  app.get('/api/matches/:matchId', async (req, res) => {
    // Disable HTTP caching for live match data
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    
    try {
      const { matchId } = req.params;
      const match = await storage.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);

      res.json({
        ...match,
        homeTeamAbbr: homeTeam?.abbreviation || homeTeam?.id || "",
        awayTeamAbbr: awayTeam?.abbreviation || awayTeam?.id || "",
        homeTeamName: homeTeam?.name || "",
        awayTeamName: awayTeam?.name || "",
      });
    } catch (error) {
      console.error("Error fetching match:", error);
      res.status(500).json({ message: "Failed to fetch match" });
    }
  });

  // Player prop signals for a match (NBA + EPL when player box score data exists)
  app.get('/api/matches/:matchId/player-props', async (req: any, res) => {
    try {
      const { matchId } = req.params;
      const match = await storage.getMatch(matchId);
      if (!match) return res.status(404).json({ message: 'Match not found' });

      // Premium-only: player prop signals require an active subscription
      const propSignalsUser = req.session?.userId ? await storage.getUser(req.session.userId) : null;
      if (!canAccessPremiumLeagues(propSignalsUser)) {
        return res.status(403).json({ message: 'Premium subscription required to view player prop signals.' });
      }

      const { getPlayerPropSignals, SUPPORTED_PROP_LEAGUES } = await import('./services/ml/player-prop-patterns');

      if (!SUPPORTED_PROP_LEAGUES.has(match.league)) {
        return res.json({
          league: match.league,
          hasData: false,
          message: 'Player prop signals are not yet available for this sport',
          activeSignals: [],
          homePatterns: [],
          awayPatterns: [],
        });
      }

      const { getESPNInjuries } = await import('./services/espn-injuries');
      const startTime = match.startTime ? new Date(match.startTime) : new Date();
      const homeTeamName = (await storage.getTeam(match.homeTeamId))?.name || '';
      const awayTeamName = (await storage.getTeam(match.awayTeamId))?.name || '';

      // Build a set of players confirmed out or doubtful so they are excluded from signals.
      // ESPN injury feeds are fetched for NBA; EPL uses the same endpoint gracefully.
      const outPlayerNames = new Set<string>();
      try {
        const injuryReports = await getESPNInjuries(homeTeamName, awayTeamName);
        for (const report of injuryReports) {
          const s = report.status.toLowerCase();
          if (s.includes('out') || s.includes('doubtful')) {
            outPlayerNames.add(report.playerName.toLowerCase().trim());
          }
        }
      } catch { /* non-fatal — injuries are optional */ }

      const signals = await getPlayerPropSignals(
        match.homeTeamId,
        match.awayTeamId,
        homeTeamName,
        awayTeamName,
        startTime,
        outPlayerNames,
        match.league,
      );

      return res.json({
        league: match.league,
        hasData: signals.activeSignals.length > 0,
        activeSignals: signals.activeSignals.slice(0, 8),
        homePatterns: signals.homePatterns.patterns.slice(0, 6),
        awayPatterns: signals.awayPatterns.patterns.slice(0, 6),
      });
    } catch (error) {
      console.error('Error fetching player prop signals:', error);
      res.status(500).json({ message: 'Failed to fetch player prop signals' });
    }
  });

  app.get('/api/matches/:matchId/player-stats', async (req, res) => {
    try {
      const { matchId } = req.params;
      const match = await storage.getMatch(matchId);
      
      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      // Only return stats for completed matches (ESPN uses "FINAL", we use "completed" after grading)
      const validStatuses = ['completed', 'FINAL'];
      if (!validStatuses.includes(match.status)) {
        const homeTeamEmpty = await storage.getTeam(match.homeTeamId);
        const awayTeamEmpty = await storage.getTeam(match.awayTeamId);
        return res.json({
          match: {
            id: match.id,
            homeTeamName: homeTeamEmpty?.name || '',
            awayTeamName: awayTeamEmpty?.name || '',
            sport: match.sport,
            league: match.league,
          },
          homePlayerStats: [],
          awayPlayerStats: [],
        });
      }

      const playerStats = await storage.getPlayerGameStatsByMatch(matchId);
      
      // Separate stats by team
      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);
      
      const homePlayerStats = playerStats.filter(s => s.teamId === match.homeTeamId);
      const awayPlayerStats = playerStats.filter(s => s.teamId === match.awayTeamId);

      res.json({
        match: {
          id: match.id,
          homeTeamName: homeTeam?.name || '',
          awayTeamName: awayTeam?.name || '',
          sport: match.sport,
          league: match.league,
        },
        homePlayerStats,
        awayPlayerStats,
      });
    } catch (error) {
      console.error("Error fetching player stats:", error);
      res.status(500).json({ message: "Failed to fetch player stats" });
    }
  });

  app.patch('/api/notifications/:id/read', isAuthenticated, async (req: any, res) => {
    try {
      const { id } = req.params;
      await storage.markNotificationAsRead(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Error marking notification as read:", error);
      res.status(500).json({ message: "Failed to mark notification as read" });
    }
  });

  app.post('/api/notifications/mark-all-read', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      await storage.markAllNotificationsAsRead(userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error marking all notifications as read:", error);
      res.status(500).json({ message: "Failed to mark all notifications as read" });
    }
  });

  app.get('/api/notifications/unread-count', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const count = await storage.getUnreadNotificationCount(userId);
      res.json({ count });
    } catch (error) {
      console.error("Error fetching unread count:", error);
      res.status(500).json({ message: "Failed to fetch unread count" });
    }
  });

  app.get('/api/messages/unread-count', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const dmThreads = await storage.getUserDMThreads(userId);
      // Check if any thread has unread messages:
      // - lastMessage exists, was NOT sent by the current user, and is newer than lastViewedAt
      const hasUnread = dmThreads.some(thread => {
        if (!thread.lastMessage) return false;
        if (thread.lastMessage.userId === userId) return false; // You sent it — not unread
        if (!thread.lastViewedAt) return true; // Never viewed = unread
        return new Date(thread.lastMessage.createdAt) > new Date(thread.lastViewedAt);
      });
      res.json({ count: hasUnread ? 1 : 0 });
    } catch (error) {
      console.error("Error checking unread messages:", error);
      res.status(500).json({ message: "Failed to check unread messages" });
    }
  });

  app.get('/api/dm-threads', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;

      const dmThreads = await storage.getUserDMThreads(userId);
      res.json(dmThreads);
    } catch (error) {
      console.error("Error fetching DM threads:", error);
      res.status(500).json({ message: "Failed to fetch DM threads" });
    }
  });

  app.post('/api/dm-threads', isAuthenticated, async (req: any, res) => {
    try {
      console.log('[DM] Session data:', { 
        sessionId: req.sessionID,
        hasSession: !!req.session,
        userId: req.session?.userId,
        allSessionData: req.session 
      });
      
      const userId = req.session.userId;

      const { participantIds } = req.body;
      
      if (!participantIds || !Array.isArray(participantIds) || participantIds.length === 0) {
        return res.status(400).json({ message: "participantIds is required and must be a non-empty array" });
      }

      const allParticipantIds = Array.from(new Set([userId, ...participantIds]));
      
      for (const targetId of participantIds) {
        const isFollowing = await storage.isFollowing(userId, targetId);
        if (!isFollowing) {
          return res.status(403).json({ message: "Can only DM users you follow" });
        }
      }

      const thread = await storage.findOrCreateDMThread(allParticipantIds);
      const participants = await storage.getThreadParticipants(thread.id);
      
      res.json({ ...thread, participants });
    } catch (error) {
      console.error("Error creating DM thread:", error);
      res.status(500).json({ message: "Failed to create DM thread" });
    }
  });

  app.post('/api/dm-threads/:threadId/mark-viewed', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { threadId } = req.params;

      await storage.markThreadAsViewed(threadId, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error marking thread as viewed:", error);
      res.status(500).json({ message: "Failed to mark thread as viewed" });
    }
  });

  app.post('/api/dm-threads/:threadId/participants', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { threadId } = req.params;
      const { participantIds } = req.body;

      if (!participantIds || !Array.isArray(participantIds) || participantIds.length === 0) {
        return res.status(400).json({ message: "participantIds is required and must be a non-empty array" });
      }

      const existingThread = await storage.getThread(threadId);
      if (!existingThread) {
        return res.status(404).json({ message: "Thread not found" });
      }

      const existingParticipants = await storage.getThreadParticipants(threadId);
      const isParticipant = existingParticipants.some(p => p.userId === userId);
      
      if (!isParticipant) {
        return res.status(403).json({ message: "Must be a participant to add others" });
      }

      for (const newUserId of participantIds) {
        const isFollowing = await storage.isFollowing(userId, newUserId);
        if (!isFollowing) {
          return res.status(403).json({ message: `Cannot add user ${newUserId}: you must be following them` });
        }
      }

      const newParticipantIds = participantIds.filter(
        id => !existingParticipants.some(p => p.userId === id)
      );

      if (newParticipantIds.length === 0) {
        return res.status(400).json({ message: "All users are already participants" });
      }

      if (existingThread.isDM && existingParticipants.length === 2) {
        const allParticipantIds = [
          ...existingParticipants.map(p => p.userId),
          ...newParticipantIds
        ];

        const newThread = await storage.createThread({ isDM: false });
        
        for (const participantId of allParticipantIds) {
          await storage.addThreadParticipant({
            threadId: newThread.id,
            userId: participantId,
          });
        }

        const newParticipants = await storage.getThreadParticipants(newThread.id);
        return res.json({ 
          newThread: true,
          thread: newThread,
          participants: newParticipants 
        });
      }

      for (const newUserId of newParticipantIds) {
        await storage.addThreadParticipant({
          threadId,
          userId: newUserId,
        });
      }

      const updatedParticipants = await storage.getThreadParticipants(threadId);
      res.json({ 
        newThread: false,
        participants: updatedParticipants 
      });
    } catch (error) {
      console.error("Error adding participants:", error);
      res.status(500).json({ message: "Failed to add participants" });
    }
  });

  app.get('/api/dm-threads/:threadId/messages', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { threadId } = req.params;
      
      const participants = await storage.getThreadParticipants(threadId);
      const isParticipant = participants.some(p => p.userId === userId);
      
      if (!isParticipant) {
        return res.status(403).json({ message: "Must be a participant to view messages" });
      }

      const messages = await storage.getThreadMessages(threadId);
      res.json(messages);
    } catch (error) {
      console.error("Error fetching messages:", error);
      res.status(500).json({ message: "Failed to fetch messages" });
    }
  });

  app.post('/api/dm-threads/:threadId/messages', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { threadId } = req.params;
      const { text } = req.body;

      if (!text || typeof text !== 'string' || text.trim().length === 0) {
        return res.status(400).json({ message: "Message text is required" });
      }

      const participants = await storage.getThreadParticipants(threadId);
      const isParticipant = participants.some(p => p.userId === userId);
      
      if (!isParticipant) {
        return res.status(403).json({ message: "Must be a participant to send messages" });
      }

      const message = await storage.createMessage({
        threadId,
        userId,
        kind: "USER",
        text: text.trim(),
      });

      if (wss) {
        wss.clients.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
              type: "dm",
              data: { threadId, messageId: message.id },
            }));
          }
        });
      }

      res.json(message);
    } catch (error) {
      console.error("Error sending message:", error);
      res.status(500).json({ message: "Failed to send message" });
    }
  });

  app.post('/api/admin/grade-match/:matchId', isAuthenticated, async (req: any, res) => {
    try {
      const { matchId } = req.params;
      const { officialResult } = req.body;

      const match = await storage.updateMatch(matchId, {
        status: "FINAL",
        officialResult,
      });

      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      const prediction = await storage.getPredictionByMatchId(matchId);
      if (!prediction) {
        return res.status(404).json({ message: "Prediction not found" });
      }

      const isMachineCorrect = 
        (prediction.machinePick === "HOME" && officialResult === "HOME") ||
        (prediction.machinePick === "AWAY" && officialResult === "AWAY") ||
        (prediction.machinePick === "DRAW" && officialResult === "DRAW");

      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);

      let postMortemAnalysis: string | undefined;
      type WrongPlayerAttribution = import("./post-mortem-generator").WrongPlayerAttribution;
      let wrongPlayerAttributions: WrongPlayerAttribution[] | undefined;
      if (homeTeam && awayTeam) {
        try {
          const { generatePostMortemAnalysis } = await import("./post-mortem-generator");
          const result = await generatePostMortemAnalysis({
            match,
            prediction,
            homeTeam,
            awayTeam,
            actualWinner: officialResult as "HOME" | "AWAY" | "DRAW",
            isMachineCorrect,
          });
          postMortemAnalysis = result.text;
          wrongPlayerAttributions = result.wrongPlayerAttributions.length > 0
            ? result.wrongPlayerAttributions
            : undefined;
        } catch (error) {
          console.error("[POST-MORTEM] Failed to generate analysis:", error);
          // Leave undefined → stored as NULL → UI hides the panel cleanly
          // and the backfill script can pick this row up on the next run.
          postMortemAnalysis = undefined;
        }
      }

      await storage.createGrading({
        matchId,
        isMachineCorrect,
        postMortemAnalysis,
        wrongPlayerAttributions,
        finalizedAt: new Date(),
      });

      // Persist player_attribution learning rows so future predictions for these
      // teams are reminded that pre-match named someone who didn't play. When
      // we cannot resolve the offending name to a single side, write ONE row
      // per side so both teams in this match get the reminder. Null teamId
      // is never persisted for this factor type.
      if (wrongPlayerAttributions && homeTeam && awayTeam) {
        for (const finding of wrongPlayerAttributions) {
          const teamIdsForLearning = finding.attributedTeamId
            ? [finding.attributedTeamId]
            : [homeTeam.id, awayTeam.id];
          for (const tid of teamIdsForLearning) {
            try {
              // Idempotent insert: re-grading the same match never creates
              // duplicate "player_attribution" rows for the same finding.
              await storage.createAnalyticsLearningIfNew({
                matchId,
                teamId: tid,
                league: match.league,
                factorType: "player_attribution",
                adjustment: 0,
                confidence: 1.0,
                pattern: `Pre-match named "${finding.playerName}" but the player did not appear in the box score for ${homeTeam.name} vs ${awayTeam.name}. Stick to the live roster + injury list when describing who plays.`,
              });
            } catch (err) {
              console.error(`[POST-MORTEM] Failed to persist player_attribution learning (team=${tid}):`, err);
            }
          }
        }
      }

      // Log prediction outcome for ML metrics tracking
      try {
        const { logRawPrediction } = await import("./services/ml/metrics");
        // Use raw confidence (pre-calibration) for ML training, fall back to calibrated if unavailable
        const rawConfidencePct = prediction.rawConfidencePct ?? prediction.confidencePct;
        const pRaw = rawConfidencePct / 100.0; // Convert percentage to probability
        const yActual = officialResult === "HOME"; // true if home won, false otherwise
        
        // Extract season from match date (e.g., "2024-25")
        const matchDate = new Date(match.startTime);
        const year = matchDate.getFullYear();
        const month = matchDate.getMonth() + 1; // 0-indexed
        const season = month >= 8 ? `${year}-${(year + 1) % 100}` : `${year - 1}-${year % 100}`;
        
        await logRawPrediction(
          matchId,
          prediction.modelVersion,
          season,
          pRaw,
          yActual
        );
      } catch (error) {
        console.error("[MANUAL GRADE] Failed to log ML metrics:", error);
      }

      const picks = await storage.getPicksByMatch(matchId);
      
      const matchDate = new Date(match.startTime);
      const goldDate = getETDateKey(matchDate);
      const dailyGold = await storage.getDailyGold(goldDate);

      for (const pick of picks) {
        const userWasCorrect = 
          (pick.choice === "AGREE" && isMachineCorrect) ||
          (pick.choice === "DISAGREE" && !isMachineCorrect);

        // Flat scoring: correct = +1★, wrong = 0★ for both AGREE and DISAGREE
        const usedStreakProtection = pick.usedStreakProtection || false;
        
        await updateUserStars(pick.userId, userWasCorrect, pick.choice as "AGREE" | "DISAGREE", {
          matchId,
          homeTeam: homeTeam?.name || "",
          awayTeam: awayTeam?.name || "",
        }, usedStreakProtection);
        
        // Check all achievements after updating user stars
        await checkAllAchievements(pick.userId);
      }

      await notifyMatchEnded(matchId);

      res.json({ success: true });
    } catch (error) {
      console.error("Error grading match:", error);
      res.status(500).json({ message: "Failed to grade match" });
    }
  });

  app.post('/api/admin/seed', async (req, res) => {
    try {
      await seedDatabase();
      res.json({ success: true });
    } catch (error) {
      console.error("Error seeding database:", error);
      res.status(500).json({ message: "Failed to seed database" });
    }
  });

  // Seed venue geocoding data for weather integration
  app.post('/api/admin/seed-venues', isAuthenticated, async (req: any, res) => {
    try {
      if (req.user?.role !== "admin") {
        return res.status(403).json({ message: "Admin access required" });
      }
      const { seedVenues } = await import('./seed-venues');
      await seedVenues();
      res.json({ success: true, message: "Venue geocoding data seeded." });
    } catch (error) {
      console.error("[ADMIN] Venue seed failed:", error);
      res.status(500).json({ message: "Failed to seed venues" });
    }
  });

  // Trigger weather backfill for historical matches
  app.post('/api/admin/backfill-weather', isAuthenticated, async (req: any, res) => {
    try {
      if (req.user?.role !== "admin") {
        return res.status(403).json({ message: "Admin access required" });
      }
      const { backfillHistoricalWeather } = await import('./services/weather-service');
      // Fire-and-forget; returns immediately
      backfillHistoricalWeather().catch(err =>
        console.error("[ADMIN] Weather backfill error:", err)
      );
      res.json({ success: true, message: "Weather backfill started in background." });
    } catch (error) {
      console.error("[ADMIN] Weather backfill failed:", error);
      res.status(500).json({ message: "Failed to start weather backfill" });
    }
  });

  // Recalculate Elo ratings from season start
  app.post('/api/admin/recalculate-elo', isAuthenticated, async (req: any, res) => {
    try {
      console.log('[ELO-RECALC] Starting Elo recalculation from season start...');
      
      const { updateEloRatings, saveEloSnapshot, formatDate, getSeasonFromDate } = await import('./services/ml/elo-engine');
      
      // Season start date: October 10, 2025
      const seasonStartDate = new Date('2025-10-10T00:00:00Z');
      console.log(`[ELO-RECALC] Season start date: ${seasonStartDate.toISOString()}`);
      
      // Get all teams
      const allTeams = await db.select().from(teams);
      console.log(`[ELO-RECALC] Found ${allTeams.length} teams`);
      
      // Get all FINAL matches from season start in chronological order
      const finalMatches = await db
        .select()
        .from(matches)
        .where(and(
          eq(matches.status, 'FINAL'),
          sql`${matches.startTime} >= ${seasonStartDate.toISOString()}`
        ))
        .orderBy(matches.startTime);
      
      console.log(`[ELO-RECALC] Found ${finalMatches.length} FINAL matches to process`);
      
      if (finalMatches.length === 0) {
        return res.json({
          success: true,
          message: 'No matches to process',
          teamsProcessed: 0,
          matchesProcessed: 0,
        });
      }
      
      // Initialize all teams at 1500 Elo
      const teamEloMap = new Map<string, number>();
      const teamGamesPlayed = new Map<string, number>();
      
      allTeams.forEach(team => {
        teamEloMap.set(team.id, 1500);
        teamGamesPlayed.set(team.id, 0);
      });
      
      console.log('[ELO-RECALC] All teams initialized at 1500 Elo');
      
      // Group matches by date for daily snapshots
      const matchesByDate = new Map<string, typeof finalMatches>();
      
      finalMatches.forEach(match => {
        const dateKey = formatDate(new Date(match.startTime));
        if (!matchesByDate.has(dateKey)) {
          matchesByDate.set(dateKey, []);
        }
        matchesByDate.get(dateKey)!.push(match);
      });
      
      const dates = Array.from(matchesByDate.keys()).sort();
      console.log(`[ELO-RECALC] Processing ${dates.length} days of matches`);
      
      let matchesProcessed = 0;
      
      // Process matches day by day
      for (const dateKey of dates) {
        const dayMatches = matchesByDate.get(dateKey)!;
        
        // Store pre-game Elo ratings for this day
        const dayPreElo = new Map<string, number>();
        teamEloMap.forEach((elo, teamId) => {
          dayPreElo.set(teamId, elo);
        });
        
        // Process all matches on this day
        for (const match of dayMatches) {
          if (!match.officialResult) {
            console.log(`[ELO-RECALC] Skipping match ${match.id} - no official result`);
            continue;
          }
          
          const homeElo = teamEloMap.get(match.homeTeamId) || 1500;
          const awayElo = teamEloMap.get(match.awayTeamId) || 1500;
          
          // Determine winner/loser and whether it's a draw
          const isDraw = match.officialResult === 'DRAW';
          let newHomeElo: number;
          let newAwayElo: number;
          
          if (isDraw) {
            // For draws, use the updateEloRatings with isDraw=true
            // The function expects winner/loser format, but for draws it doesn't matter
            [newHomeElo, newAwayElo] = updateEloRatings(
              homeElo,
              awayElo,
              true, // isWinnerHome (doesn't matter for draws)
              match.league,
              true // isDraw
            );
          } else {
            const homeWon = match.officialResult === 'HOME';
            const winnerElo = homeWon ? homeElo : awayElo;
            const loserElo = homeWon ? awayElo : homeElo;
            
            const [newWinnerElo, newLoserElo] = updateEloRatings(
              winnerElo,
              loserElo,
              homeWon,
              match.league,
              false
            );
            
            // Assign back to home/away based on who won
            newHomeElo = homeWon ? newWinnerElo : newLoserElo;
            newAwayElo = homeWon ? newLoserElo : newWinnerElo;
          }
          
          // Update Elo map
          teamEloMap.set(match.homeTeamId, newHomeElo);
          teamEloMap.set(match.awayTeamId, newAwayElo);
          
          // Update games played
          teamGamesPlayed.set(match.homeTeamId, (teamGamesPlayed.get(match.homeTeamId) || 0) + 1);
          teamGamesPlayed.set(match.awayTeamId, (teamGamesPlayed.get(match.awayTeamId) || 0) + 1);
          
          matchesProcessed++;
        }
        
        // Save daily snapshots for all teams that played on this day
        const teamsPlayedToday = new Set<string>();
        dayMatches.forEach(match => {
          teamsPlayedToday.add(match.homeTeamId);
          teamsPlayedToday.add(match.awayTeamId);
        });
        
        const season = getSeasonFromDate(new Date(dateKey));
        
        for (const teamId of Array.from(teamsPlayedToday)) {
          const eloPre = dayPreElo.get(teamId) || 1500;
          const eloPost = teamEloMap.get(teamId) || 1500;
          const gamesPlayed = teamGamesPlayed.get(teamId) || 0;
          
          await saveEloSnapshot(teamId, dateKey, season, eloPre, eloPost, gamesPlayed);
        }
        
        console.log(`[ELO-RECALC] Processed ${dateKey}: ${dayMatches.length} matches`);
      }
      
      console.log(`[ELO-RECALC] Recalculation complete!`);
      console.log(`[ELO-RECALC] Processed ${matchesProcessed} matches`);
      console.log(`[ELO-RECALC] Updated Elo for ${allTeams.length} teams`);
      
      // Log top 5 teams by Elo
      const sortedTeams = Array.from(teamEloMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);
      
      console.log('[ELO-RECALC] Top 5 teams by Elo:');
      for (const [teamId, elo] of sortedTeams) {
        const team = allTeams.find(t => t.id === teamId);
        console.log(`  ${team?.name}: ${elo.toFixed(1)}`);
      }
      
      res.json({
        success: true,
        message: 'Elo ratings recalculated successfully',
        teamsProcessed: allTeams.length,
        matchesProcessed,
        daysProcessed: dates.length,
      });
    } catch (error: any) {
      console.error('[ELO-RECALC] Error recalculating Elo:', error);
      res.status(500).json({ 
        message: 'Failed to recalculate Elo ratings',
      });
    }
  });

  app.post('/api/admin/backfill-achievements', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      
      // Admin authorization check
      const adminUserId = process.env.ADMIN_USER_ID || '12326046';
      if (userId !== adminUserId) {
        return res.status(403).json({ 
          message: "Forbidden: Admin access required" 
        });
      }
      
      console.log('[ADMIN] Starting achievement backfill for all users...');
      
      // Get all users directly from database
      const { db } = await import("./db");
      const { users } = await import("@shared/schema");
      const allUsers = await db.select().from(users);
      
      let processedCount = 0;
      let errorCount = 0;

      for (const user of allUsers) {
        try {
          await checkAllAchievements(user.id);
          processedCount++;
          console.log(`[ADMIN] Processed achievements for user ${user.id} (${processedCount}/${allUsers.length})`);
        } catch (error) {
          errorCount++;
          console.error(`[ADMIN] Error processing achievements for user ${user.id}:`, error);
        }
      }

      console.log(`[ADMIN] Achievement backfill complete. Processed: ${processedCount}, Errors: ${errorCount}`);
      res.json({ 
        success: true, 
        totalUsers: allUsers.length,
        processed: processedCount,
        errors: errorCount
      });
    } catch (error) {
      console.error("Error backfilling achievements:", error);
      res.status(500).json({ message: "Failed to backfill achievements" });
    }
  });

  app.post('/api/admin/backfill-referral-codes', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      
      const adminUserId = process.env.ADMIN_USER_ID || '12326046';
      if (userId !== adminUserId) {
        return res.status(403).json({ 
          message: "Forbidden: Admin access required" 
        });
      }
      
      console.log('[ADMIN] Starting referral code backfill for all users...');
      
      // Use storage method which handles uniqueness properly with collision retry
      const processedCount = await storage.backfillReferralCodes();

      console.log(`[ADMIN] Referral code backfill complete. Processed: ${processedCount}`);
      res.json({ 
        success: true, 
        processed: processedCount,
      });
    } catch (error) {
      console.error("Error backfilling referral codes:", error);
      res.status(500).json({ message: "Failed to backfill referral codes" });
    }
  });

  app.get('/api/admin/referral-monitoring', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      
      const adminUserId = process.env.ADMIN_USER_ID || '12326046';
      if (userId !== adminUserId) {
        return res.status(403).json({ 
          message: "Forbidden: Admin access required" 
        });
      }
      
      const { db } = await import("./db");
      const { referrals, referralFlags, users } = await import("@shared/schema");
      const { eq, desc, sql, and, gte } = await import("drizzle-orm");
      
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      
      const allReferrals = await db.select({
        id: referrals.id,
        referrerId: referrals.referrerId,
        referredUserId: referrals.referredUserId,
        status: referrals.status,
        createdAt: referrals.createdAt,
        completedAt: referrals.completedAt,
        signupIp: referrals.ipAddress,
        referrerUsername: users.username,
      })
        .from(referrals)
        .leftJoin(users, eq(referrals.referrerId, users.id))
        .where(gte(referrals.createdAt, thirtyDaysAgo))
        .orderBy(desc(referrals.createdAt))
        .limit(100);
      
      const allFlags = await db.select({
        id: referralFlags.id,
        userId: referralFlags.userId,
        flagType: referralFlags.flagType,
        details: referralFlags.details,
        createdAt: referralFlags.createdAt,
        isResolved: referralFlags.isResolved,
      })
        .from(referralFlags)
        .orderBy(desc(referralFlags.createdAt))
        .limit(50);
      
      const topReferrers = await db.select({
        referrerId: referrals.referrerId,
        username: users.username,
        totalReferrals: sql<number>`count(*)::int`,
        completedReferrals: sql<number>`sum(case when ${referrals.status} = 'completed' then 1 else 0 end)::int`,
        pendingReferrals: sql<number>`sum(case when ${referrals.status} = 'pending' then 1 else 0 end)::int`,
        rejectedReferrals: sql<number>`sum(case when ${referrals.status} = 'rejected' then 1 else 0 end)::int`,
      })
        .from(referrals)
        .leftJoin(users, eq(referrals.referrerId, users.id))
        .where(gte(referrals.createdAt, thirtyDaysAgo))
        .groupBy(referrals.referrerId, users.username)
        .orderBy(desc(sql`count(*)`))
        .limit(20);
      
      const ipPatterns = await db.select({
        signupIp: referrals.ipAddress,
        count: sql<number>`count(*)::int`,
      })
        .from(referrals)
        .where(and(gte(referrals.createdAt, thirtyDaysAgo), sql`${referrals.ipAddress} is not null`))
        .groupBy(referrals.ipAddress)
        .having(sql`count(*) > 3`)
        .orderBy(desc(sql`count(*)`))
        .limit(20);
      
      const summary = {
        totalReferrals30d: allReferrals.length,
        completedReferrals: allReferrals.filter(r => r.status === 'completed').length,
        pendingReferrals: allReferrals.filter(r => r.status === 'pending').length,
        rejectedReferrals: allReferrals.filter(r => r.status === 'rejected').length,
        unresolvedFlags: allFlags.filter(f => !f.isResolved).length,
        suspiciousIPs: ipPatterns.length,
      };
      
      res.json({
        summary,
        recentReferrals: allReferrals,
        topReferrers,
        flags: allFlags,
        suspiciousIPs: ipPatterns,
      });
    } catch (error) {
      console.error("Error fetching referral monitoring data:", error);
      res.status(500).json({ message: "Failed to fetch referral monitoring data" });
    }
  });

  app.post('/api/admin/grade-ungraded', isAuthenticated, async (req: any, res) => {
    try {
      const { autoGradeMatch } = await import('./sports-api');
      
      // Find all FINAL matches without grading
      const allMatches = await storage.getMatches();
      const finalMatches = allMatches.filter(m => m.status === 'FINAL');
      
      const ungradedMatches = [];
      for (const match of finalMatches) {
        const existingGrading = await storage.getGradingByMatchId(match.id);
        if (!existingGrading) {
          ungradedMatches.push(match);
        }
      }
      
      console.log(`[ADMIN] Found ${ungradedMatches.length} ungraded FINAL matches`);
      
      // Grade each ungraded match
      for (const match of ungradedMatches) {
        console.log(`[ADMIN] Grading match ${match.id}`);
        await autoGradeMatch(match.id);
      }
      
      res.json({ 
        success: true, 
        gradedCount: ungradedMatches.length,
        matches: ungradedMatches.map(m => m.id)
      });
    } catch (error) {
      console.error("Error grading ungraded matches:", error);
      res.status(500).json({ message: "Failed to grade matches" });
    }
  });

  app.post('/api/admin/cleanup-stale-matches', isAuthenticated, async (req: any, res) => {
    try {
      const adminId = req.user?.claims?.sub || req.user?.id || req.session?.userId;
      const adminUser = await storage.getUser(adminId);
      if (!adminUser?.isAdmin) return res.status(403).json({ message: "Admin only" });

      // 4-hour cutoff: any LIVE/SCHEDULED match older than 4h should be done by now
      const cutoff = new Date(Date.now() - 4 * 60 * 60 * 1000);
      const allMatches = await storage.getMatches();
      const staleMatches = allMatches.filter(m =>
        (m.status === 'LIVE' || m.status === 'SCHEDULED') &&
        new Date(m.startTime) < cutoff
      );

      let graded = 0;
      const { autoGradeMatch } = await import('./sports-api');
      for (const match of staleMatches) {
        await storage.updateMatch(match.id, { status: 'FINAL' });
        console.log(`[ADMIN] Force-resolved stale match ${match.id} (${match.startTime}) → FINAL`);
        // Trigger grading for any match that has a prediction but no grading yet
        try {
          const prediction = await storage.getPredictionByMatchId(match.id);
          const existingGrading = await storage.getGradingByMatchId(match.id);
          if (prediction && !existingGrading) {
            await autoGradeMatch(match.id);
            graded++;
          }
        } catch (_) { /* grading failures are non-fatal */ }
      }

      res.json({ success: true, cleaned: staleMatches.length, graded, matchIds: staleMatches.map(m => m.id) });
    } catch (error) {
      console.error("Error cleaning stale matches:", error);
      res.status(500).json({ message: "Failed to clean stale matches" });
    }
  });

  // EPL xG cache status and warm-up
  app.get('/api/admin/xg-cache-status', isAuthenticated, async (req: any, res) => {
    try {
      const adminId = req.user?.claims?.sub || req.user?.id || req.session?.userId;
      const adminUser = await storage.getUser(adminId);
      if (!adminUser?.isAdmin) return res.status(403).json({ message: "Admin only" });

      const { getXGCacheStatus } = await import('./services/understat');
      res.json({ success: true, cache: getXGCacheStatus() });
    } catch (error) {
      console.error("Error fetching xG cache status:", error);
      res.status(500).json({ message: "Failed to get xG cache status" });
    }
  });

  app.post('/api/admin/warmup-xg-cache', isAuthenticated, async (req: any, res) => {
    try {
      const adminId = req.user?.claims?.sub || req.user?.id || req.session?.userId;
      const adminUser = await storage.getUser(adminId);
      if (!adminUser?.isAdmin && !adminUser?.isAnalyst) return res.status(403).json({ message: "Staff access required" });

      const { getTeamXGForm } = await import('./services/understat');
      const EPL_TEAMS = [
        'Arsenal', 'Aston Villa', 'Bournemouth', 'Brentford', 'Brighton',
        'Chelsea', 'Crystal Palace', 'Everton', 'Fulham', 'Ipswich',
        'Leicester', 'Liverpool', 'Manchester City', 'Manchester United',
        'Newcastle United', 'Nottingham Forest', 'Southampton', 'Tottenham Hotspur',
        'West Ham United', 'Wolverhampton Wanderers',
      ];

      res.json({ success: true, message: `Warming up xG cache for ${EPL_TEAMS.length} EPL teams in background...` });

      // Warm cache in background (staggered to avoid hammering Understat)
      (async () => {
        for (const team of EPL_TEAMS) {
          await getTeamXGForm(team, 6);
          await new Promise(r => setTimeout(r, 1500)); // 1.5s delay between requests
        }
        console.log(`[ADMIN] xG cache warm-up complete for ${EPL_TEAMS.length} teams`);
      })();
    } catch (error) {
      console.error("Error warming xG cache:", error);
      res.status(500).json({ message: "Failed to warm xG cache" });
    }
  });

  app.post('/api/admin/generate-prediction/:matchId', isAuthenticated, async (req: any, res) => {
    try {
      const { matchId } = req.params;

      const existingPrediction = await storage.getPredictionByMatchId(matchId);
      if (existingPrediction) {
        return res.status(400).json({ message: "Prediction already exists for this match" });
      }

      const prediction = await generatePrediction(matchId);
      await storage.createPrediction(prediction);

      // Log v3.0-analytics pRaw at generation time
      if (prediction.analyticsWinProb != null) {
        try {
          const { logRawPrediction } = await import("./services/ml/metrics");
          const matchForLog = await storage.getMatch(matchId);
          const mseason = computeSeason(matchForLog?.startTime ? new Date(matchForLog.startTime) : new Date());
          await logRawPrediction(matchId, 'v3.0-analytics', mseason, prediction.analyticsWinProb, null);
        } catch (mlErr) { console.warn('[ADMIN GEN] Failed to log v3 pRaw:', mlErr); }
      }

      await storage.updateCommunityCounter(matchId, {
        agreeCount: 0,
        disagreeCount: 0,
      });

      const match = await storage.getMatch(matchId);
      if (match && !match.roomThreadId) {
        const thread = await storage.createThread({ isDM: false });
        await storage.updateMatch(matchId, { roomThreadId: thread.id });
      }

      res.json({ 
        success: true, 
        prediction: {
          machinePick: prediction.machinePick,
          confidencePct: prediction.confidencePct,
          rationaleBullets: prediction.rationaleBullets,
        }
      });
    } catch (error) {
      console.error("Error generating prediction:", error);
      res.status(500).json({ message: "Failed to generate prediction" });
    }
  });

  // Admin: refresh only the fullAnalysis + rationaleBullets for an existing prediction
  app.post('/api/admin/refresh-analysis/:matchId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub;
      const adminUser = await storage.getUser(userId);
      if (!adminUser?.isAdmin) return res.status(403).json({ message: 'Admin access required' });

      const { matchId } = req.params;
      const existing = await storage.getPredictionByMatchId(matchId);
      if (!existing) return res.status(404).json({ message: 'No prediction found for this match' });

      console.log(`[ADMIN] Refreshing analysis for match ${matchId}…`);
      const fresh = await generatePrediction(matchId);

      await pool.query(
        `UPDATE predictions
         SET full_analysis     = $1,
             rationale_bullets = $2,
             analysis_at       = NOW()
         WHERE match_id = $3`,
        [fresh.fullAnalysis ?? null, JSON.stringify(fresh.rationaleBullets ?? []), matchId]
      );

      res.json({ success: true, message: 'Analysis refreshed', analysisAt: new Date().toISOString() });
    } catch (error) {
      console.error('[ADMIN] Error refreshing analysis:', error);
      res.status(500).json({ message: 'Failed to refresh analysis' });
    }
  });

  app.post('/api/admin/sync-afl', isAuthenticated, async (req: any, res) => {
    try {
      const user = await storage.getUser((req as any).session?.userId);
      if (!user?.isSuperAdmin && !user?.isAdmin && !user?.isAnalyst) return res.status(403).json({ message: 'Staff access required' });

      console.log('[ADMIN] Manually triggering AFL sync...');
      const { syncAFLMatches } = await import('./sports-api');
      const synced = await syncAFLMatches();
      res.json({ success: true, synced, message: `AFL sync complete. ${synced} matches synced.` });
    } catch (error) {
      console.error('[ADMIN] AFL sync error:', error);
      res.status(500).json({ message: 'AFL sync failed' });
    }
  });

  app.post('/api/admin/generate-predictions', async (req: any, res) => {
    try {
      console.log("[ADMIN] Manually triggering prediction generation...");
      
      const { hourlyPredictionGeneration } = await import('./cron-jobs');
      
      // Run the hourly prediction generation asynchronously
      hourlyPredictionGeneration().catch(err => {
        console.error("[ADMIN] Error in async prediction generation:", err);
      });
      
      res.json({ 
        success: true, 
        message: "Prediction generation started. Check logs for progress." 
      });
    } catch (error) {
      console.error("[ADMIN] Error triggering prediction generation:", error);
      res.status(500).json({ message: "Failed to trigger prediction generation" });
    }
  });

  // Bulk generate spread predictions for all upcoming matches within prediction windows
  app.post('/api/admin/generate-spread-predictions', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.user?.id || req.session?.userId;
      const user = userId ? await storage.getUser(userId) : null;
      if (!user?.isAdmin && !user?.isSuperAdmin && !user?.isModerator) {
        return res.status(403).json({ message: "Admin or moderator access required" });
      }
      console.log("[ADMIN] Bulk generating spread predictions for upcoming matches...");
      const { createSpreadPrediction } = await import('./services/spread-prediction-service');
      
      const allMatches = await storage.getMatches();
      const now = new Date();
      const hoursAhead = { AFL: 168, NFL: 72, NRL: 72, NBA: 36, EPL: 16, MLB: 16 };
      
      const upcoming = allMatches.filter(m => {
        if (m.status === 'FINAL' || m.status === 'COMPLETED' || m.status === 'FT') return false;
        const matchTime = new Date(m.startTime);
        if (matchTime <= now) return false;
        const hrs = hoursAhead[m.league as keyof typeof hoursAhead] ?? 16;
        return (matchTime.getTime() - now.getTime()) <= hrs * 3600000;
      });
      
      console.log(`[ADMIN] Found ${upcoming.length} matches to generate spread predictions for`);
      
      const results: any[] = [];
      for (const match of upcoming) {
        const homeTeam = await storage.getTeam(match.homeTeamId);
        const awayTeam = await storage.getTeam(match.awayTeamId);
        if (!homeTeam || !awayTeam) continue;
        
        const pred = await createSpreadPrediction(
          match.id, match.league, match.homeTeamId, match.awayTeamId,
          homeTeam.name, awayTeam.name
        );
        results.push({ matchId: match.id, league: match.league, success: !!pred });
      }
      
      const success = results.filter(r => r.success).length;
      res.json({ success: true, generated: success, total: upcoming.length, results });
    } catch (error) {
      console.error("[ADMIN] Error generating spread predictions:", error);
      res.status(500).json({ message: "Failed to generate spread predictions" });
    }
  });

  app.post('/api/admin/regenerate-tomorrow', isAuthenticated, async (req: any, res) => {
    try {
      console.log("[ADMIN] Starting regeneration of tomorrow's predictions...");
      
      // Get Melbourne timezone date for tomorrow
      const now = new Date();
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      
      // Get all matches for tomorrow
      const allMatches = await storage.getMatches();
      const tomorrowMatches = allMatches.filter(m => {
        const matchDate = new Date(m.startTime);
        const matchMelbourneDate = new Intl.DateTimeFormat('en-AU', {
          timeZone: 'Australia/Melbourne',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(matchDate);
        
        const tomorrowMelbourneDate = new Intl.DateTimeFormat('en-AU', {
          timeZone: 'Australia/Melbourne',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(tomorrow);
        
        return matchMelbourneDate === tomorrowMelbourneDate && m.status === 'SCHEDULED';
      });
      
      console.log(`[ADMIN] Found ${tomorrowMatches.length} scheduled matches for tomorrow`);
      
      if (tomorrowMatches.length === 0) {
        return res.json({ success: true, message: "No matches scheduled for tomorrow", regeneratedCount: 0 });
      }
      
      // Delete existing predictions and regenerate
      const results = [];
      for (const match of tomorrowMatches) {
        try {
          // Delete existing prediction if it exists
          const existingPrediction = await storage.getPredictionByMatchId(match.id);
          if (existingPrediction) {
            await storage.deletePrediction(match.id);
            console.log(`[ADMIN] Deleted existing prediction for match ${match.id}`);
          }
          
          // Regenerate prediction
          const prediction = await generatePrediction(match.id);
          await storage.createPrediction(prediction);

          // Log v3.0-analytics pRaw at generation time
          if (prediction.analyticsWinProb != null) {
            try {
              const { logRawPrediction } = await import("./services/ml/metrics");
              await logRawPrediction(match.id, 'v3.0-analytics', computeSeason(new Date(match.startTime)), prediction.analyticsWinProb, null);
            } catch (mlErr) { console.warn('[ADMIN REGEN] Failed to log v3 pRaw:', mlErr); }
          }
          
          // Reset community counter
          await storage.updateCommunityCounter(match.id, {
            agreeCount: 0,
            disagreeCount: 0,
          });
          
          const homeTeam = await storage.getTeam(match.homeTeamId);
          const awayTeam = await storage.getTeam(match.awayTeamId);
          
          results.push({
            matchId: match.id,
            match: `${homeTeam?.name} vs ${awayTeam?.name}`,
            pick: prediction.machinePick,
            confidence: prediction.confidencePct,
            success: true
          });
          
          console.log(`[ADMIN] ✓ Regenerated: ${homeTeam?.name} vs ${awayTeam?.name} - ${prediction.machinePick} (${prediction.confidencePct}%)`);
        } catch (error: any) {
          const homeTeam = await storage.getTeam(match.homeTeamId);
          const awayTeam = await storage.getTeam(match.awayTeamId);
          console.error(`[ADMIN] ✗ Failed to regenerate ${homeTeam?.name} vs ${awayTeam?.name}:`, error.message);
          results.push({
            matchId: match.id,
            match: `${homeTeam?.name} vs ${awayTeam?.name}`,
            success: false,
          });
        }
      }
      
      const successCount = results.filter(r => r.success).length;
      console.log(`[ADMIN] Regeneration complete: ${successCount}/${tomorrowMatches.length} successful`);
      
      res.json({ 
        success: true, 
        regeneratedCount: successCount,
        totalMatches: tomorrowMatches.length,
        results
      });
    } catch (error: any) {
      console.error("[ADMIN] Error regenerating tomorrow's predictions:", error);
      res.status(500).json({ message: "Failed to regenerate predictions" });
    }
  });

  // Backfill team memories from completed games this season
  app.post('/api/admin/backfill-memories', async (req: any, res) => {
    try {
      const { league, limitPerTeam } = req.body;
      
      if (!league || !['NBA', 'EPL', 'NFL', 'MLB', 'AFL'].includes(league)) {
        return res.status(400).json({ message: "Invalid league. Must be 'NBA', 'EPL', 'NFL', 'MLB', or 'AFL'" });
      }
      
      const limit = limitPerTeam || 5;
      
      console.log(`[ADMIN] Starting memory backfill for ${league} (${limit} games per team)`);
      
      const { backfillTeamMemories } = await import('./services/memory-backfill');
      
      // Run backfill asynchronously
      backfillTeamMemories(league, limit)
        .then(count => {
          console.log(`[ADMIN] Memory backfill complete: ${count} total memories created`);
        })
        .catch(err => {
          console.error(`[ADMIN] Error in memory backfill:`, err);
        });
      
      res.json({ 
        success: true, 
        message: `Memory backfill started for ${league}. Check logs for progress.`,
        league,
        limitPerTeam: limit
      });
    } catch (error: any) {
      console.error("[ADMIN] Error triggering memory backfill:", error);
      res.status(500).json({ message: "Failed to trigger memory backfill" });
    }
  });

  // Backfill player stats for completed NBA games (Phase 4 ML Enhancement)
  app.post('/api/admin/backfill-player-stats', isAuthenticated, async (req: any, res) => {
    try {
      // Admin authorization check
      const userId = req.user?.claims?.sub || req.session?.userId;
      const adminUserId = process.env.ADMIN_USER_ID || '12326046';
      if (userId !== adminUserId) {
        return res.status(403).json({
          success: false,
          message: "Unauthorized: Admin access required"
        });
      }
      
      const { limit, dryRun } = req.body;
      
      const maxLimit = limit || 50;
      const isDryRun = dryRun === true;
      
      console.log(`[ADMIN] Starting player stats backfill (limit: ${maxLimit}, dryRun: ${isDryRun})`);
      
      const { backfillPlayerStats } = await import('./services/player-stats-backfill');
      
      // Run backfill asynchronously
      backfillPlayerStats(maxLimit, isDryRun)
        .then(result => {
          console.log(`[ADMIN] Player stats backfill complete:`, result);
        })
        .catch(err => {
          console.error(`[ADMIN] Error in player stats backfill:`, err);
        });
      
      res.json({ 
        success: true, 
        message: `Player stats backfill started. Processing up to ${maxLimit} matches. Check logs for progress.`,
        limit: maxLimit,
        dryRun: isDryRun
      });
    } catch (error: any) {
      console.error("[ADMIN] Error triggering player stats backfill:", error);
      res.status(500).json({ message: "Failed to trigger player stats backfill" });
    }
  });

  // Get player stats backfill progress
  app.get('/api/admin/player-stats-progress', isAuthenticated, async (req: any, res) => {
    try {
      // Admin authorization check
      const userId = req.user?.claims?.sub || req.session?.userId;
      const adminUserId = process.env.ADMIN_USER_ID || '12326046';
      if (userId !== adminUserId) {
        return res.status(403).json({
          success: false,
          message: "Unauthorized: Admin access required"
        });
      }
      
      const { getBackfillProgress } = await import('./services/player-stats-backfill');
      const progress = await getBackfillProgress();
      
      res.json(progress);
    } catch (error: any) {
      console.error("[ADMIN] Error getting backfill progress:", error);
      res.status(500).json({ message: "Failed to get backfill progress" });
    }
  });

  // Admin endpoint to backfill NRL player stats from the NRL match centre API
  app.post('/api/admin/nrl-player-stats-backfill', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      const adminUserId = process.env.ADMIN_USER_ID || '12326046';
      if (userId !== adminUserId) {
        return res.status(403).json({ success: false, message: "Unauthorized: Admin access required" });
      }

      const { limit = 30, dryRun = false } = req.body ?? {};
      const { backfillNRLPlayerStats } = await import('./services/player-stats-backfill');

      backfillNRLPlayerStats(Number(limit), Boolean(dryRun))
        .then(result => console.log('[ADMIN] NRL player stats backfill complete:', result))
        .catch(err => console.error('[ADMIN] NRL player stats backfill error:', err));

      res.json({
        success: true,
        message: `NRL player stats backfill started. Processing up to ${limit} matches. Check logs for progress.`,
        limit: Number(limit),
        dryRun: Boolean(dryRun),
      });
    } catch (error: any) {
      console.error('[ADMIN] Error triggering NRL player stats backfill:', error);
      res.status(500).json({ message: 'Failed to trigger NRL player stats backfill' });
    }
  });

  // Admin endpoint to sync upcoming matches for the next 2 weeks
  app.post('/api/admin/sync-upcoming', async (req: any, res) => {
    try {
      console.log("[ADMIN] Syncing upcoming matches for next 2 weeks...");
      
      const { syncEPLMatches, syncNBAMatches, syncNFLMatches } = await import('./sports-api');
      
      // Generate dates: past 7 days + next 14 days to catch any recent missed games
      const dates: string[] = [];
      for (let i = -7; i <= 14; i++) {
        const date = new Date();
        date.setDate(date.getDate() + i);
        const dateStr = date.toISOString().split('T')[0].replace(/-/g, '');
        dates.push(dateStr);
      }
      
      console.log(`[ADMIN] Syncing dates: ${dates.join(', ')}`);
      
      const results = {
        epl: 0,
        nba: 0,
        nfl: 0
      };
      
      // Sync each league
      results.epl = await syncEPLMatches(dates);
      results.nba = await syncNBAMatches(dates);
      results.nfl = await syncNFLMatches(dates);
      
      console.log(`[ADMIN] Sync complete - EPL: ${results.epl}, NBA: ${results.nba}, NFL: ${results.nfl}`);
      
      res.json({
        success: true,
        message: "Synced upcoming matches for 2 weeks",
        matches: results,
        dateRange: `${dates[0]} to ${dates[dates.length - 1]}`
      });
    } catch (error: any) {
      console.error("[ADMIN] Error syncing upcoming matches:", error);
      res.status(500).json({ message: "Failed to sync upcoming matches" });
    }
  });

  // Admin endpoint to backfill NBA data for a full date range
  app.post('/api/admin/sync-nba-backfill', async (req: any, res) => {
    try {
      const { syncNBAMatches } = await import('./sports-api');
      const { daysBack = 45, daysAhead = 14 } = req.body || {};
      
      const dates: string[] = [];
      for (let i = -daysBack; i <= daysAhead; i++) {
        const date = new Date();
        date.setDate(date.getDate() + i);
        dates.push(date.toISOString().split('T')[0].replace(/-/g, ''));
      }
      
      console.log(`[ADMIN] NBA backfill: syncing ${dates.length} dates from ${dates[0]} to ${dates[dates.length - 1]}`);
      
      // Process in batches of 7 to avoid rate limiting
      let totalSynced = 0;
      for (let i = 0; i < dates.length; i += 7) {
        const batch = dates.slice(i, i + 7);
        const synced = await syncNBAMatches(batch);
        totalSynced += synced;
        if (i + 7 < dates.length) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }
      
      console.log(`[ADMIN] NBA backfill complete: ${totalSynced} matches synced`);
      res.json({ success: true, matchesSynced: totalSynced, datesProcessed: dates.length });
    } catch (error: any) {
      console.error("[ADMIN] NBA backfill error:", error);
      res.status(500).json({ message: "NBA backfill failed" });
    }
  });

  // Staff endpoint to force generate predictions for all scheduled matches (no time-window restriction)
  app.post('/api/admin/generate-all-predictions', isAuthenticated, async (req: any, res) => {
    try {
      const callerUser = await storage.getUser((req as any).session?.userId);
      if (!callerUser?.isAdmin && !callerUser?.isAnalyst) return res.status(403).json({ message: 'Staff access required' });

      console.log("[ADMIN] Force generating predictions for all scheduled matches...");

      // Sync match data for today + next 7 days so recently-scheduled games are included
      const now = new Date();
      const datesToSync: string[] = [];
      for (let i = -1; i <= 7; i++) {
        const d = new Date(now);
        d.setDate(d.getDate() + i);
        datesToSync.push(d.toISOString().split('T')[0].replace(/-/g, ''));
      }
      console.log(`[ADMIN] Syncing match data for ${datesToSync.length}-day window...`);
      try {
        const { syncNBAMatches, syncEPLMatches, syncNFLMatches, syncMLBMatches } = await import('./sports-api');
        await syncNBAMatches(datesToSync);
        await syncEPLMatches(datesToSync);
        await syncNFLMatches(datesToSync);
        await syncMLBMatches(datesToSync);
        console.log("[ADMIN] Match sync complete");
      } catch (syncErr: any) {
        console.warn("[ADMIN] Match sync encountered errors (continuing):", syncErr.message);
      }

      // Apply same window as the hourly cron: 36h for NBA/MLB/NHL/EPL, 72h for NFL/NRL, 168h for AFL
      const currentTime = now.getTime();
      const DEFAULT_WINDOW_MS = 36 * 60 * 60 * 1000;  // 36h for NBA/MLB/NHL/EPL — full next-day slate
      const NFL_WINDOW_MS = 72 * 60 * 60 * 1000;
      const AFL_WINDOW_MS = 168 * 60 * 60 * 1000;

      const allMatches = await storage.getMatches();
      const matchesInWindow = allMatches.filter(m => {
        if (m.status !== 'SCHEDULED') return false;
        const matchTime = new Date(m.startTime).getTime();
        const timeUntilMatch = matchTime - currentTime;
        const windowMs = m.league === 'AFL'
          ? AFL_WINDOW_MS
          : (m.league === 'NFL' || m.league === 'NRL')
            ? NFL_WINDOW_MS
            : DEFAULT_WINDOW_MS;
        return matchTime >= currentTime && timeUntilMatch <= windowMs;
      });

      console.log(`[ADMIN] Found ${matchesInWindow.length} matches within prediction window (AFL: 168h, NFL/NRL: 72h, others: 36h)`);

      // Filter matches that don't have predictions yet
      const matchesNeedingPredictions = [];
      for (const match of matchesInWindow) {
        const existingPrediction = await storage.getPredictionByMatchId(match.id);
        if (!existingPrediction) {
          matchesNeedingPredictions.push(match);
        }
      }

      console.log(`[ADMIN] ${matchesNeedingPredictions.length} matches need predictions`);

      if (matchesNeedingPredictions.length === 0) {
        return res.json({
          success: true,
          message: matchesInWindow.length === 0
            ? "No games scheduled within the next 36h (NFL/NRL: 72h, AFL: 168h)"
            : "All upcoming games already have predictions",
          count: 0,
          inWindow: matchesInWindow.length
        });
      }

      // Generate predictions asynchronously
      (async () => {
        let generated = 0;
        for (const match of matchesNeedingPredictions) {
          try {
            const homeTeam = await storage.getTeam(match.homeTeamId);
            const awayTeam = await storage.getTeam(match.awayTeamId);
            console.log(`[ADMIN] Generating prediction for ${match.league}: ${homeTeam?.name} vs ${awayTeam?.name}`);

            const prediction = await generatePrediction(match.id);
            await storage.createPrediction(prediction);

            // Log v3.0-analytics pRaw at generation time
            if (prediction.analyticsWinProb != null) {
              try {
                const { logRawPrediction } = await import("./services/ml/metrics");
                await logRawPrediction(match.id, 'v3.0-analytics', computeSeason(new Date(match.startTime)), prediction.analyticsWinProb, null);
              } catch (mlErr) { console.warn('[ADMIN FORCE] Failed to log v3 pRaw:', mlErr); }
            }

            generated++;
            console.log(`[ADMIN] ✓ Generated: ${homeTeam?.name} vs ${awayTeam?.name} - ${prediction.machinePick}`);
          } catch (err: any) {
            console.error(`[ADMIN] ✗ Failed to generate prediction for match ${match.id}:`, err.message);
          }
        }
        console.log(`[ADMIN] Prediction generation complete: ${generated}/${matchesNeedingPredictions.length}`);
      })();

      res.json({
        success: true,
        message: `Generating ${matchesNeedingPredictions.length} prediction${matchesNeedingPredictions.length === 1 ? '' : 's'} for games in the next 36h (NFL/NRL: 72h, AFL: 168h). Runs in background.`,
        count: matchesNeedingPredictions.length,
        inWindow: matchesInWindow.length
      });
    } catch (error: any) {
      console.error("[ADMIN] Error generating predictions:", error);
      res.status(500).json({ message: "Failed to generate predictions" });
    }
  });

  // Admin endpoint to sync historical EPL data from football.json
  app.post('/api/admin/sync-historical-epl', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const user = await storage.getUser(userId);
      
      if (!user?.isAdmin) {
        return res.status(403).json({ message: "Admin access required" });
      }
      
      const { seasons } = req.body; // Optional: specific seasons to sync
      
      const { syncAllSeasons, syncSeason } = await import('./football-json-service');
      
      if (seasons && Array.isArray(seasons) && seasons.length > 0) {
        // Sync specific seasons
        console.log(`[ADMIN] Syncing historical EPL data for seasons: ${seasons.join(', ')}`);
        
        const results = [];
        for (const season of seasons) {
          const result = await syncSeason(season);
          results.push({ season, ...result });
        }
        
        const totalInserted = results.reduce((sum, r) => sum + r.inserted, 0);
        const totalSkipped = results.reduce((sum, r) => sum + r.skipped, 0);
        
        res.json({
          success: true,
          message: `Synced ${seasons.length} seasons`,
          totalInserted,
          totalSkipped,
          details: results
        });
      } else {
        // Sync all available seasons (runs asynchronously)
        console.log("[ADMIN] Starting full historical EPL sync...");
        
        // Run sync asynchronously
        syncAllSeasons().then(result => {
          console.log(`[ADMIN] Full historical sync complete: ${result.totalInserted} inserted, ${result.totalSkipped} skipped`);
        }).catch(err => {
          console.error("[ADMIN] Error in historical sync:", err);
        });
        
        res.json({
          success: true,
          message: "Started syncing all historical EPL seasons. Check logs for progress."
        });
      }
    } catch (error: any) {
      console.error("[ADMIN] Error syncing historical data:", error);
      res.status(500).json({ message: "Failed to sync historical data" });
    }
  });

  // Admin endpoint to check historical data status
  app.get('/api/admin/historical-stats', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const user = await storage.getUser(userId);
      
      if (!user?.isAdmin) {
        return res.status(403).json({ message: "Admin access required" });
      }
      
      const count = await storage.getHistoricalMatchCount();
      
      res.json({
        totalHistoricalMatches: count,
        source: "openfootball/football.json",
        leagues: ["EPL"],
        seasonsAvailable: [
          "2024-25", "2023-24", "2022-23", "2021-22", "2020-21",
          "2019-20", "2018-19", "2017-18", "2016-17", "2015-16",
          "2014-15", "2013-14", "2012-13", "2011-12", "2010-11"
        ]
      });
    } catch (error: any) {
      console.error("[ADMIN] Error fetching historical stats:", error);
      res.status(500).json({ message: "Failed to fetch stats" });
    }
  });

  // Public endpoint to get head-to-head history between two teams
  app.get('/api/head-to-head', async (req, res) => {
    try {
      const { team1, team2, limit } = req.query;
      
      if (!team1 || !team2) {
        return res.status(400).json({ message: "team1 and team2 are required" });
      }
      
      const { getHeadToHead } = await import('./football-json-service');
      const result = await getHeadToHead(
        team1 as string, 
        team2 as string, 
        limit ? parseInt(limit as string) : 10
      );
      
      res.json(result);
    } catch (error: any) {
      console.error("Error fetching head-to-head:", error);
      res.status(500).json({ message: "Failed to fetch head-to-head" });
    }
  });

  // ===== SOCIAL POSTS API ENDPOINTS =====

  const createPostSchema = z.object({
    content: z.string().min(1, "Content cannot be empty").max(2000, "Content must be 2000 characters or less"),
    parentId: z.string().optional().nullable(),
    isAnonymous: z.boolean().optional().default(false),
    postAsRole: z.enum(["admin", "moderator"]).optional().nullable(),
  });

  const voteSchema = z.object({
    voteType: z.enum(['up', 'down']),
  });

  app.post('/api/socials/posts', async (req: any, res) => {
    try {
      const validation = createPostSchema.safeParse(req.body);
      
      if (!validation.success) {
        return res.status(400).json({ 
          error: "Validation failed", 
          details: validation.error.errors 
        });
      }

      const { content, parentId, isAnonymous, postAsRole } = validation.data;
      
      // Check if replying to a deleted post
      if (parentId) {
        const [parentPost] = await db
          .select()
          .from(socialPosts)
          .where(eq(socialPosts.id, parentId))
          .limit(1);

        if (!parentPost) {
          return res.status(404).json({ error: "Parent post not found" });
        }

        if (parentPost.deletedAt !== null) {
          return res.status(403).json({ error: "Cannot reply to deleted posts" });
        }
      }
      
      let authorId: string | null = null;
      let username = "Anonymous";
      let validatedPostAsRole: string | null = null;

      if (req.session?.userId) {
        const user = await storage.getUser(req.session.userId);
        if (user) {
          authorId = user.id;
          username = isAnonymous ? "Anonymous" : (user.username || "Anonymous");

          // Validate postAsRole against actual user permissions (strict: must hold the exact role)
          if (postAsRole === "admin" && user.isAdmin) {
            validatedPostAsRole = "admin";
          } else if (postAsRole === "moderator" && user.isModerator) {
            validatedPostAsRole = "moderator";
          }
        }
      }

      const post = await storage.createSocialPost({
        authorId,
        username,
        content,
        parentId: parentId || null,
        isAnonymous,
        postAsRole: validatedPostAsRole,
      });

      res.status(201).json(post);
    } catch (error: any) {
      console.error("Error creating social post:", error);
      res.status(500).json({ error: "Failed to create post" });
    }
  });

  app.get('/api/socials/posts', async (req: any, res) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 50, 100);
      const offset = parseInt(req.query.offset as string) || 0;
      const parentId = req.query.parentId as string | undefined;
      
      // Extract and validate sort parameter
      const sortParam = req.query.sort as string | undefined;
      const validSortOptions = ['newest', 'oldest', 'most_liked'];
      const sort = sortParam && validSortOptions.includes(sortParam) 
        ? (sortParam as 'newest' | 'oldest' | 'most_liked')
        : 'newest';

      const posts = await storage.getSocialPosts({ 
        limit, 
        offset, 
        parentId: parentId || null,
        sort
      });

      const userId = req.session?.userId || null;
      const sessionId = req.sessionID || null;

      const postsWithVotes = await Promise.all(
        posts.map(async (post) => {
          const userVote = await storage.getUserVote(post.id, userId, sessionId);
          
          // Get author rank if post has an authorId - recalculate from stars for consistency
          let authorRank = null;
          if (post.authorId) {
            const author = await storage.getUser(post.authorId);
            authorRank = author ? calculateRank(author.stars) : null;
          }
          
          // Get reply count
          const replies = await storage.getSocialPostReplies(post.id);
          const replyCount = replies.length;
          
          return {
            ...post,
            userVote,
            authorRank,
            replyCount,
          };
        })
      );

      res.json(postsWithVotes);
    } catch (error: any) {
      console.error("Error fetching social posts:", error);
      res.status(500).json({ error: "Failed to fetch posts" });
    }
  });

  app.post('/api/socials/posts/:id/vote', async (req: any, res) => {
    try {
      const postId = req.params.id;
      
      const validation = voteSchema.safeParse(req.body);
      
      if (!validation.success) {
        return res.status(400).json({ 
          error: "Validation failed", 
          details: validation.error.errors 
        });
      }

      const { voteType } = validation.data;

      const userId = req.session?.userId || null;
      const sessionId = req.sessionID || null;

      // Check if post exists and is not deleted
      const [post] = await db
        .select()
        .from(socialPosts)
        .where(eq(socialPosts.id, postId))
        .limit(1);

      if (!post) {
        return res.status(404).json({ error: "Post not found" });
      }

      if (post.deletedAt !== null) {
        return res.status(403).json({ error: "Cannot vote on deleted posts" });
      }

      await storage.voteSocialPost({
        postId,
        userId,
        sessionId,
        voteType,
      });

      const [updatedPost] = await db
        .select()
        .from(socialPosts)
        .where(eq(socialPosts.id, postId))
        .limit(1);

      if (!updatedPost) {
        return res.status(404).json({ error: "Post not found" });
      }

      const userVote = await storage.getUserVote(postId, userId, sessionId);

      res.json({
        ...updatedPost,
        userVote,
      });
    } catch (error: any) {
      console.error("Error voting on post:", error);
      res.status(500).json({ error: "Failed to vote on post" });
    }
  });

  app.get('/api/socials/posts/:id/replies', async (req: any, res) => {
    try {
      const postId = req.params.id;

      const replies = await storage.getSocialPostReplies(postId);

      const userId = req.session?.userId || null;
      const sessionId = req.sessionID || null;

      const repliesWithVotes = await Promise.all(
        replies.map(async (reply) => {
          const userVote = await storage.getUserVote(reply.id, userId, sessionId);
          
          // Get author rank if reply has an authorId - recalculate from stars for consistency
          let authorRank = null;
          if (reply.authorId) {
            const author = await storage.getUser(reply.authorId);
            authorRank = author ? calculateRank(author.stars) : null;
          }
          
          return {
            ...reply,
            userVote,
            authorRank,
          };
        })
      );

      res.json(repliesWithVotes);
    } catch (error: any) {
      console.error("Error fetching replies:", error);
      res.status(500).json({ error: "Failed to fetch replies" });
    }
  });

  // Match Comments - get comments for a specific match
  app.get('/api/matches/:matchId/comments', async (req: any, res) => {
    try {
      const { matchId } = req.params;
      const limit = Math.min(parseInt(req.query.limit as string) || 50, 100);
      const offset = parseInt(req.query.offset as string) || 0;

      const match = await storage.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ error: "Match not found" });
      }

      const comments = await storage.getMatchComments(matchId, { limit, offset });
      
      const userId = req.session?.userId || null;
      const sessionId = req.sessionID || null;

      const commentsWithVotes = await Promise.all(
        comments.map(async (comment) => {
          const userVote = await storage.getUserVote(comment.id, userId, sessionId);
          
          let authorRank = null;
          if (comment.authorId) {
            const author = await storage.getUser(comment.authorId);
            authorRank = author ? calculateRank(author.stars) : null;
          }
          
          const replies = await storage.getSocialPostReplies(comment.id);
          const replyCount = replies.length;
          
          return {
            ...comment,
            userVote,
            authorRank,
            replyCount,
          };
        })
      );

      res.json(commentsWithVotes);
    } catch (error: any) {
      console.error("Error fetching match comments:", error);
      res.status(500).json({ error: "Failed to fetch comments" });
    }
  });

  // Match Comments - create a comment for a specific match
  app.post('/api/matches/:matchId/comments', async (req: any, res) => {
    try {
      const { matchId } = req.params;
      
      const match = await storage.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ error: "Match not found" });
      }

      const createCommentSchema = z.object({
        content: z.string().min(1, "Content cannot be empty").max(500, "Content must be 500 characters or less"),
        isAnonymous: z.boolean().optional().default(false),
      });

      const validation = createCommentSchema.safeParse(req.body);
      if (!validation.success) {
        return res.status(400).json({ 
          error: "Validation failed", 
          details: validation.error.errors 
        });
      }

      const { content, isAnonymous } = validation.data;
      const userId = req.session?.userId || null;
      
      let username = "Anonymous";
      if (userId) {
        const user = await storage.getUser(userId);
        if (user) {
          username = isAnonymous ? "Anonymous" : (user.username || "Anonymous");
        }
      }

      const comment = await storage.createSocialPost({
        authorId: userId,
        username,
        content,
        parentId: null,
        matchId,
        isAnonymous,
      });

      let authorRank = null;
      if (comment.authorId) {
        const author = await storage.getUser(comment.authorId);
        authorRank = author ? calculateRank(author.stars) : null;
      }

      res.status(201).json({
        ...comment,
        userVote: null,
        authorRank,
        replyCount: 0,
      });
    } catch (error: any) {
      console.error("Error creating match comment:", error);
      res.status(500).json({ error: "Failed to create comment" });
    }
  });

  app.delete('/api/socials/posts/:id', async (req: any, res) => {
    try {
      const postId = req.params.id;
      const userId = req.session?.userId;

      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const user = await storage.getUser(userId);
      if (!user || (!user.isAdmin && !user.isModerator)) {
        return res.status(403).json({ error: "Admin or moderator access required" });
      }

      const deleteReasonSchema = z.object({
        reason: z.string().optional(),
      });

      const validation = deleteReasonSchema.safeParse(req.body);
      const reason = validation.success ? validation.data.reason : undefined;

      await storage.deleteSocialPost(postId, userId, reason);
      logAdminAction({ performedBy: userId, actionType: "DELETE_SOCIAL_POST", detail: `postId=${postId}${reason ? ` reason=${reason}` : ""}` });

      res.json({ success: true, message: "Post deleted successfully" });
    } catch (error: any) {
      console.error("Error deleting post:", error);
      res.status(500).json({ error: "Failed to delete post" });
    }
  });

  // Pick Lab - Reaction-based prediction tracker
  app.get('/api/pick-lab', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const user = await storage.getUser(userId);
      
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // Get all user picks with grading info (one pick per match)
      const allUserPicks = await db
        .select({
          pickId: picks.id,
          pickChoice: picks.choice,
          pickCreatedAt: picks.createdAt,
          matchId: matches.id,
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          sport: matches.sport,
          league: matches.league,
          matchStatus: matches.status,
          matchStartTime: matches.startTime,
          scoreHome: matches.scoreHome,
          scoreAway: matches.scoreAway,
          machinePick: predictions.machinePick,
          confidencePct: predictions.confidencePct,
          isMachineCorrect: grading.isMachineCorrect,
          finalizedAt: grading.finalizedAt,
        })
        .from(picks)
        .innerJoin(matches, eq(picks.matchId, matches.id))
        .leftJoin(predictions, eq(picks.matchId, predictions.matchId))
        .leftJoin(grading, eq(picks.matchId, grading.matchId))
        .where(eq(picks.userId, userId))
        .orderBy(desc(picks.createdAt));
      
      // Get value bets for these matches (for spread/over-under format display)
      // Only get ONE bet per match to avoid duplicates
      const userMatchIds = allUserPicks.map(p => p.matchId);
      const valueBetsData = userMatchIds.length > 0 ? await db
        .select({
          matchId: valueBets.matchId,
          betType: valueBets.betType,
          selection: valueBets.selection,
          line: valueBets.line,
          odds: valueBets.odds,
          confidence: valueBets.confidence,
        })
        .from(valueBets)
        .where(inArray(valueBets.matchId, userMatchIds))
        : [];
      
      // Create a map with ONE value bet per match (prefer spread over moneyline)
      const valueBetMap = new Map<string, typeof valueBetsData[0]>();
      for (const vb of valueBetsData) {
        const existing = valueBetMap.get(vb.matchId);
        if (!existing || 
            (vb.betType === 'spread' && existing.betType !== 'spread') ||
            (vb.betType === 'total' && existing.betType === 'moneyline')) {
          valueBetMap.set(vb.matchId, vb);
        }
      }

      // Batch fetch team data
      const teamIdSet = new Set<string>();
      allUserPicks.forEach(p => {
        teamIdSet.add(p.homeTeamId);
        teamIdSet.add(p.awayTeamId);
      });
      const teamIds = Array.from(teamIdSet);
      
      const teamsData = teamIds.length > 0 
        ? await db.select().from(teams).where(inArray(teams.id, teamIds))
        : [];
      const teamMap = new Map(teamsData.map(t => [t.id, t]));

      // Get community reaction counts for pending picks
      const pendingMatchIds = allUserPicks
        .filter(p => p.isMachineCorrect === null)
        .map(p => p.matchId);
      
      const communityCounts: Record<string, { agree: number; disagree: number }> = {};
      if (pendingMatchIds.length > 0) {
        const allPicksForMatches = await db
          .select({
            matchId: picks.matchId,
            choice: picks.choice,
          })
          .from(picks)
          .where(inArray(picks.matchId, pendingMatchIds));
        
        for (const p of allPicksForMatches) {
          if (!communityCounts[p.matchId]) {
            communityCounts[p.matchId] = { agree: 0, disagree: 0 };
          }
          if (p.choice === 'AGREE') {
            communityCounts[p.matchId].agree++;
          } else {
            communityCounts[p.matchId].disagree++;
          }
        }
      }

      // Separate pending and graded picks
      const pendingPicks: any[] = [];
      const gradedPicks: any[] = [];

      for (const pick of allUserPicks) {
        const homeTeam = teamMap.get(pick.homeTeamId);
        const awayTeam = teamMap.get(pick.awayTeamId);
        const valueBet = valueBetMap.get(pick.matchId);
        
        // Format the pick display - use value bet format when available, else prediction
        let formattedPick = pick.machinePick || '';
        let betType = 'winner';
        let line: number | null = null;
        let odds: number | null = null;
        let confidence = pick.confidencePct || 60;
        
        if (valueBet) {
          betType = valueBet.betType;
          line = valueBet.line;
          odds = valueBet.odds;
          confidence = Math.round(valueBet.confidence);
          
          const selection = (valueBet.selection || '').toLowerCase();
          if (valueBet.betType === 'spread') {
            const isHome = selection.startsWith('home');
            const teamName = isHome ? homeTeam?.name : awayTeam?.name;
            const spreadSign = valueBet.line && valueBet.line > 0 ? '+' : '';
            formattedPick = `${teamName || 'Team'} ${spreadSign}${valueBet.line}`;
          } else if (valueBet.betType === 'total') {
            const direction = selection.includes('over') ? 'Over' : 'Under';
            formattedPick = `${direction} ${valueBet.line}`;
          } else if (valueBet.betType === 'moneyline') {
            const isHome = selection === 'home';
            const teamName = isHome ? homeTeam?.name : awayTeam?.name;
            formattedPick = `${teamName || 'Team'} ML`;
          }
        }
        
        const pickData = {
          id: pick.pickId,
          matchId: pick.matchId,
          choice: pick.pickChoice,
          sport: pick.sport,
          league: pick.league,
          matchup: `${awayTeam?.name || 'TBD'} @ ${homeTeam?.name || 'TBD'}`,
          homeTeam: homeTeam?.name || 'TBD',
          awayTeam: awayTeam?.name || 'TBD',
          startTime: pick.matchStartTime,
          pick: formattedPick, // Using formatted spread/over-under when available
          betType,
          line,
          odds,
          confidence,
          status: pick.matchStatus,
          scoreHome: pick.scoreHome,
          scoreAway: pick.scoreAway,
          createdAt: pick.pickCreatedAt,
        };

        if (pick.isMachineCorrect === null) {
          const community = communityCounts[pick.matchId] || { agree: 0, disagree: 0 };
          const totalReactions = community.agree + community.disagree;
          pendingPicks.push({
            ...pickData,
            communityAgree: community.agree,
            communityDisagree: community.disagree,
            communityAgreePercent: totalReactions > 0 ? ((community.agree / totalReactions) * 100).toFixed(1) : '0',
          });
        } else {
          // Calculate if user was correct
          const userAgreed = pick.pickChoice === "AGREE";
          const machineWasCorrect = pick.isMachineCorrect;
          const userWasCorrect = (userAgreed && machineWasCorrect) || (!userAgreed && !machineWasCorrect);
          
          gradedPicks.push({
            ...pickData,
            isMachineCorrect: machineWasCorrect,
            userWasCorrect,
            gradedAt: pick.finalizedAt,
          });
        }
      }

      // Calculate stats
      const totalGraded = gradedPicks.length;
      const totalPending = pendingPicks.length;
      const correctPicks = gradedPicks.filter(p => p.userWasCorrect).length;
      const userAccuracy = totalGraded > 0 ? ((correctPicks / totalGraded) * 100) : 0;
      
      // Wins vs Machine (user correct when machine was wrong = successful DISAGREE)
      const winsVsMachine = gradedPicks.filter(p => 
        p.userWasCorrect && !p.isMachineCorrect
      ).length;

      // Streak calculation - iterate newest first and break when streak type changes
      let currentStreak = 0;
      let streakType: 'correct' | 'incorrect' | null = null;
      
      for (const pick of gradedPicks) {
        const outcome = pick.userWasCorrect ? 'correct' : 'incorrect';
        
        if (streakType === null) {
          streakType = outcome;
          currentStreak = 1;
        } else if (streakType === outcome) {
          currentStreak++;
        } else {
          break;
        }
      }

      // AI performance comparison (60% baseline mentioned by user)
      const aiCorrect = gradedPicks.filter(p => p.isMachineCorrect).length;
      const aiAccuracy = totalGraded > 0 ? ((aiCorrect / totalGraded) * 100) : 60; // Default to 60% baseline

      // Sport breakdown
      const sportStats: Record<string, { total: number; correct: number }> = {};
      for (const pick of gradedPicks) {
        const sport = pick.sport || 'OTHER';
        if (!sportStats[sport]) {
          sportStats[sport] = { total: 0, correct: 0 };
        }
        sportStats[sport].total++;
        if (pick.userWasCorrect) sportStats[sport].correct++;
      }

      res.json({
        user: {
          id: user.id,
          username: user.username || user.email || 'User',
          rank: calculateRank(user.stars),
          stars: user.stars,
        },
        stats: {
          totalReactions: totalGraded + totalPending,
          graded: totalGraded,
          pending: totalPending,
          correct: correctPicks,
          incorrect: totalGraded - correctPicks,
          accuracy: userAccuracy.toFixed(1),
          winsVsMachine,
          currentStreak,
          streakType,
          bestStreak: user.bestStreak,
        },
        comparison: {
          userAccuracy: userAccuracy.toFixed(1),
          aiAccuracy: aiAccuracy.toFixed(1),
          userAhead: userAccuracy > aiAccuracy,
          difference: Math.abs(userAccuracy - aiAccuracy).toFixed(1),
        },
        sportBreakdown: Object.entries(sportStats).map(([sport, data]) => ({
          sport,
          total: data.total,
          correct: data.correct,
          accuracy: ((data.correct / data.total) * 100).toFixed(1),
        })),
        pendingReactions: pendingPicks.slice(0, 20),
        recentResults: gradedPicks.slice(0, 30),
      });
    } catch (error) {
      console.error("Error fetching pick lab data:", error);
      res.status(500).json({ message: "Failed to fetch pick lab data" });
    }
  });

  // Pick Lab Leaderboard
  app.get('/api/pick-lab/leaderboard', async (_req, res) => {
    try {
      // Get all graded picks grouped by user
      const userPickStats = await db
        .select({
          userId: picks.userId,
          pickChoice: picks.choice,
          isMachineCorrect: grading.isMachineCorrect,
        })
        .from(picks)
        .innerJoin(grading, eq(picks.matchId, grading.matchId));

      // Group by user and calculate stats
      const userStats: Record<string, { total: number; correct: number; winsVsMachine: number }> = {};
      
      for (const pick of userPickStats) {
        if (!userStats[pick.userId]) {
          userStats[pick.userId] = { total: 0, correct: 0, winsVsMachine: 0 };
        }
        
        const userAgreed = pick.pickChoice === "AGREE";
        const machineWasCorrect = pick.isMachineCorrect;
        const userWasCorrect = (userAgreed && machineWasCorrect) || (!userAgreed && !machineWasCorrect);
        
        userStats[pick.userId].total++;
        if (userWasCorrect) userStats[pick.userId].correct++;
        if (userWasCorrect && !machineWasCorrect) userStats[pick.userId].winsVsMachine++;
      }

      // Filter users with minimum 10 picks and get user details
      const qualifiedUserIds = Object.entries(userStats)
        .filter(([_, stats]) => stats.total >= 10)
        .map(([userId]) => userId);

      if (qualifiedUserIds.length === 0) {
        return res.json([]);
      }

      const usersData = await db
        .select()
        .from(users)
        .where(inArray(users.id, qualifiedUserIds));

      const leaderboard = usersData
        .map(user => {
          const stats = userStats[user.id];
          return {
            userId: user.id,
            username: user.username || 'Anonymous',
            rank: calculateRank(user.stars),
            totalPicks: stats.total,
            correctPicks: stats.correct,
            winRate: ((stats.correct / stats.total) * 100).toFixed(1),
            winsVsMachine: stats.winsVsMachine,
          };
        })
        .sort((a, b) => parseFloat(b.winRate) - parseFloat(a.winRate))
        .slice(0, 50)
        .map((entry, index) => ({ ...entry, position: index + 1 }));

      res.json(leaderboard);
    } catch (error) {
      console.error("Error fetching pick lab leaderboard:", error);
      res.status(500).json({ message: "Failed to fetch leaderboard" });
    }
  });

  // Pick Lab Available Predictions - predictions with spread/over-under format when available
  app.get('/api/pick-lab/available', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      
      // Get upcoming scheduled matches with predictions that user hasn't picked yet
      const now = new Date();
      
      // First, get all user's existing picks on scheduled matches
      const userPicks = await db
        .select({ matchId: picks.matchId })
        .from(picks)
        .where(eq(picks.userId, userId));
      
      const pickedMatchIds = new Set(userPicks.map(p => p.matchId));
      
      // Get upcoming predictions with match details (primary source - one per match)
      const upcomingPredictions = await db
        .select({
          matchId: predictions.matchId,
          machinePick: predictions.machinePick,
          confidencePct: predictions.confidencePct,
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          sport: matches.sport,
          league: matches.league,
          startTime: matches.startTime,
          status: matches.status,
        })
        .from(predictions)
        .innerJoin(matches, eq(predictions.matchId, matches.id))
        .where(
          and(
            eq(matches.status, 'SCHEDULED'),
            gt(matches.startTime, now)
          )
        )
        .orderBy(asc(matches.startTime))
        .limit(20);
      
      // Filter out matches user already picked
      const availablePredictions = upcomingPredictions.filter(
        p => !pickedMatchIds.has(p.matchId)
      );
      
      if (availablePredictions.length === 0) {
        return res.json([]);
      }
      
      // Get value bets for these matches (for spread/over-under format display)
      // Only get ONE bet per match (prefer spread, then moneyline)
      const matchIds = availablePredictions.map(p => p.matchId);
      const valueBetsData = await db
        .select({
          matchId: valueBets.matchId,
          betType: valueBets.betType,
          selection: valueBets.selection,
          line: valueBets.line,
          odds: valueBets.odds,
          confidence: valueBets.confidence,
        })
        .from(valueBets)
        .where(
          and(
            inArray(valueBets.matchId, matchIds),
            isNull(valueBets.outcome)
          )
        );
      
      // Create a map with ONE value bet per match (prefer spread over moneyline)
      const valueBetMap = new Map<string, typeof valueBetsData[0]>();
      for (const vb of valueBetsData) {
        const existing = valueBetMap.get(vb.matchId);
        // Prefer spread > total > moneyline
        if (!existing || 
            (vb.betType === 'spread' && existing.betType !== 'spread') ||
            (vb.betType === 'total' && existing.betType === 'moneyline')) {
          valueBetMap.set(vb.matchId, vb);
        }
      }
      
      // Get team data
      const teamIdSet = new Set<string>();
      availablePredictions.forEach(p => {
        teamIdSet.add(p.homeTeamId);
        teamIdSet.add(p.awayTeamId);
      });
      const teamIds = Array.from(teamIdSet);
      
      const teamsData = await db.select().from(teams).where(inArray(teams.id, teamIds));
      const teamMap = new Map(teamsData.map(t => [t.id, t]));
      
      // Get community counts for these matches
      const communityPicks = await db
        .select({
          matchId: picks.matchId,
          choice: picks.choice,
        })
        .from(picks)
        .where(inArray(picks.matchId, matchIds));
      
      const communityCounts: Record<string, { agree: number; disagree: number }> = {};
      for (const p of communityPicks) {
        if (!communityCounts[p.matchId]) {
          communityCounts[p.matchId] = { agree: 0, disagree: 0 };
        }
        if (p.choice === 'AGREE') {
          communityCounts[p.matchId].agree++;
        } else {
          communityCounts[p.matchId].disagree++;
        }
      }
      
      // Format picks: use value bet format when available, fall back to prediction
      const result = availablePredictions.map(pred => {
        const homeTeam = teamMap.get(pred.homeTeamId);
        const awayTeam = teamMap.get(pred.awayTeamId);
        const community = communityCounts[pred.matchId] || { agree: 0, disagree: 0 };
        const valueBet = valueBetMap.get(pred.matchId);
        
        // Format the pick display - use value bet if available, else prediction
        let formattedPick = pred.machinePick || '';
        let betType = 'winner';
        let line: number | null = null;
        let odds: number | null = null;
        let confidence = pred.confidencePct || 60;
        
        if (valueBet) {
          betType = valueBet.betType;
          line = valueBet.line;
          odds = valueBet.odds;
          confidence = Math.round(valueBet.confidence);
          
          const selection = (valueBet.selection || '').toLowerCase();
          if (valueBet.betType === 'spread') {
            const isHome = selection.startsWith('home');
            const teamName = isHome ? homeTeam?.name : awayTeam?.name;
            const spreadSign = valueBet.line && valueBet.line > 0 ? '+' : '';
            formattedPick = `${teamName || 'Team'} ${spreadSign}${valueBet.line}`;
          } else if (valueBet.betType === 'total') {
            const direction = selection.includes('over') ? 'Over' : 'Under';
            formattedPick = `${direction} ${valueBet.line}`;
          } else if (valueBet.betType === 'moneyline') {
            const isHome = selection === 'home';
            const teamName = isHome ? homeTeam?.name : awayTeam?.name;
            formattedPick = `${teamName || 'Team'} ML`;
          }
        }
        
        // Format confidence level
        const confidenceLevel = confidence >= 80 ? 'high' : confidence >= 65 ? 'medium' : 'low';
        
        return {
          id: pred.matchId, // Use matchId as ID since picks are per-match
          matchId: pred.matchId,
          matchup: `${awayTeam?.name || 'TBD'} @ ${homeTeam?.name || 'TBD'}`,
          league: pred.league,
          sport: pred.sport,
          pick: formattedPick,
          betType,
          line,
          odds,
          confidence,
          confidenceLevel,
          startTime: pred.startTime,
          communityAgree: community.agree,
          communityDisagree: community.disagree,
        };
      });
      
      res.json(result);
    } catch (error) {
      console.error("Error fetching available predictions:", error);
      res.status(500).json({ message: "Failed to fetch available predictions" });
    }
  });

  // ===== ARCADE ROUTES =====

  // Helper to broadcast to all WS clients watching a specific arcade room
  function broadcastArcadeRoom(roomCode: string, payload: object) {
    wss?.clients.forEach((clientRaw) => {
      const client = clientRaw as ArcadeWebSocket;
      if (client.readyState === WebSocket.OPEN && client.arcadeRoomCode === roomCode) {
        client.send(JSON.stringify(payload));
      }
    });
  }

  // Generate a unique 6-char room code
  function generateRoomCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    return code;
  }

  // GET /api/arcade/leaderboard?tab=alltime|today&mode=classic|timed
  app.get('/api/arcade/leaderboard', async (req: any, res) => {
    try {
      const tab = (req.query.tab === 'today' ? 'today' : 'alltime') as 'alltime' | 'today';
      const mode = (req.query.mode === 'timed' ? 'timed' : 'classic') as 'classic' | 'timed';
      const entries = await storage.getArcadeLeaderboard(tab, mode);
      res.json(entries);
    } catch (error) {
      console.error('Arcade leaderboard error:', error);
      res.status(500).json({ error: 'Failed to fetch leaderboard' });
    }
  });

  // GET /api/arcade/me — personal best (requires auth)?mode=classic|timed
  app.get('/api/arcade/me', async (req: any, res) => {
    const userId: string | undefined = req.session?.userId;
    if (!userId) return res.status(401).json({ error: 'Login required' });
    try {
      const mode = (req.query.mode === 'timed' ? 'timed' : 'classic') as 'classic' | 'timed';
      const best = await storage.getArcadePersonalBest(userId, mode);
      res.json({ best });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch personal best' });
    }
  });

  // POST /api/arcade/score — submit solo score (requires auth)
  app.post('/api/arcade/score', async (req: any, res) => {
    const userId: string | undefined = req.session?.userId;
    if (!userId) return res.status(401).json({ error: 'Login required' });
    try {
      const { score, mode } = req.body as { score: unknown; mode: unknown };
      if (typeof score !== 'number' || score < 0 || score > 9999) return res.status(400).json({ error: 'Invalid score' });
      const validModes = ['classic', 'timed', 'solo', 'room'];
      const safeMode = validModes.includes(mode as string) ? (mode as string) : 'classic';
      await storage.submitArcadeScore({ userId, score, mode: safeMode });
      const modeForBest = safeMode === 'timed' ? 'timed' : 'classic';
      const best = await storage.getArcadePersonalBest(userId, modeForBest);
      res.json({ ok: true, best });
    } catch (error) {
      console.error('Submit arcade score error:', error);
      res.status(500).json({ error: 'Failed to submit score' });
    }
  });

  // POST /api/arcade/room — create room (requires auth)
  app.post('/api/arcade/room', async (req: any, res) => {
    const userId: string | undefined = req.session?.userId;
    if (!userId) return res.status(401).json({ error: 'Login required' });
    try {
      const { maxPlayers: rawMaxPlayers, gameMode: rawGameMode } = req.body as { maxPlayers?: unknown; gameMode?: unknown };
      const maxPlayers = typeof rawMaxPlayers === 'number'
        ? Math.min(6, Math.max(2, Math.round(rawMaxPlayers)))
        : 6;
      const gameMode = rawGameMode === 'timed' ? 'timed' : 'classic';
      let roomCode = generateRoomCode();
      for (let i = 0; i < 5; i++) {
        const existing = await storage.getArcadeRoom(roomCode);
        if (!existing) break;
        roomCode = generateRoomCode();
      }
      const room = await storage.createArcadeRoom({ creatorId: userId, roomCode, maxPlayers: maxPlayers ?? 6, gameMode });
      await storage.joinArcadeRoom(room.id, userId);
      res.json(room);
    } catch (error) {
      console.error('Create arcade room error:', error);
      res.status(500).json({ error: 'Failed to create room' });
    }
  });

  // GET /api/arcade/room/:code — get room info + players (with status per player)
  app.get('/api/arcade/room/:code', async (req: any, res) => {
    try {
      const room = await storage.getArcadeRoom(req.params.code as string);
      if (!room) return res.status(404).json({ error: 'Room not found' });
      const entries = await storage.getArcadeRoomEntries(room.id);
      // If room has expired, treat as complete so members can see results
      const isExpired = new Date(room.expires_at) < new Date();
      const effectiveStatus = isExpired ? 'complete' : room.status;
      // Enrich entries with explicit player status
      const enrichedEntries = entries.map(e => ({
        ...e,
        playerStatus: e.score != null ? 'done' : effectiveStatus === 'playing' ? 'playing' : 'joined',
      }));
      res.json({ ...room, status: effectiveStatus, entries: enrichedEntries });
    } catch (error) {
      console.error('Get arcade room error:', error);
      res.status(500).json({ error: 'Failed to get room' });
    }
  });

  // POST /api/arcade/room/:code/join — join room (requires auth)
  app.post('/api/arcade/room/:code/join', async (req: any, res) => {
    const userId: string | undefined = req.session?.userId;
    if (!userId) return res.status(401).json({ error: 'Login required' });
    try {
      const room = await storage.getArcadeRoom(req.params.code as string);
      if (!room) return res.status(404).json({ error: 'Room not found' });
      if (new Date(room.expires_at) < new Date()) return res.status(410).json({ error: 'Room has expired' });
      if (room.status === 'complete') return res.status(400).json({ error: 'Room is complete' });
      const entries = await storage.getArcadeRoomEntries(room.id);
      const isAlreadyMember = entries.some((e) => e.user_id === userId);
      // Prevent new players from joining a room that is already playing
      if (!isAlreadyMember && room.status === 'playing') {
        return res.status(409).json({ error: 'Game already in progress' });
      }
      if (!isAlreadyMember && entries.length >= room.max_players) {
        return res.status(400).json({ error: 'Room is full' });
      }
      await storage.joinArcadeRoom(room.id, userId);
      const updatedEntries = await storage.getArcadeRoomEntries(room.id);
      broadcastArcadeRoom(room.room_code, { type: 'arcade_room_update', room: { ...room, entries: updatedEntries } });
      res.json({ ...room, entries: updatedEntries });
    } catch (error) {
      console.error('Join arcade room error:', error);
      res.status(500).json({ error: 'Failed to join room' });
    }
  });

  // POST /api/arcade/room/:code/start — start room (creator only, ≥2 players)
  app.post('/api/arcade/room/:code/start', async (req: any, res) => {
    const userId: string | undefined = req.session?.userId;
    if (!userId) return res.status(401).json({ error: 'Login required' });
    try {
      const room = await storage.getArcadeRoom(req.params.code as string);
      if (!room) return res.status(404).json({ error: 'Room not found' });
      if (room.creator_id !== userId) return res.status(403).json({ error: 'Only creator can start' });
      const entries = await storage.getArcadeRoomEntries(room.id);
      if (entries.length < 2) return res.status(400).json({ error: 'Need at least 2 players to start' });
      await storage.startArcadeRoom(room.id);
      broadcastArcadeRoom(room.room_code, { type: 'arcade_room_start', roomCode: room.room_code, gameMode: room.game_mode ?? 'classic' });
      res.json({ ok: true });
    } catch (error) {
      console.error('Start arcade room error:', error);
      res.status(500).json({ error: 'Failed to start room' });
    }
  });

  // POST /api/arcade/room/:code/rematch — creator resets room so all players can play again
  app.post('/api/arcade/room/:code/rematch', async (req: any, res) => {
    const userId: string | undefined = req.session?.userId;
    if (!userId) return res.status(401).json({ error: 'Login required' });
    try {
      const room = await storage.getArcadeRoom(req.params.code as string);
      if (!room) return res.status(404).json({ error: 'Room not found' });
      if (room.creator_id !== userId) return res.status(403).json({ error: 'Only creator can rematch' });

      await storage.resetArcadeRoom(room.id);

      const updatedRoom = await storage.getArcadeRoomById(room.id);
      const updatedEntries = await storage.getArcadeRoomEntries(room.id);

      // Notify all room members to return to the lobby
      broadcastArcadeRoom(room.room_code, {
        type: 'arcade_rematch',
        roomCode: room.room_code,
        room: { ...updatedRoom, entries: updatedEntries },
      });

      res.json({ ok: true, room: { ...updatedRoom, entries: updatedEntries } });
    } catch (error) {
      console.error('Rematch error:', error);
      res.status(500).json({ error: 'Failed to reset room' });
    }
  });

  // POST /api/arcade/room/:code/score — submit room score (must be room member)
  app.post('/api/arcade/room/:code/score', async (req: any, res) => {
    const userId: string | undefined = req.session?.userId;
    if (!userId) return res.status(401).json({ error: 'Login required' });
    try {
      const room = await storage.getArcadeRoom(req.params.code as string);
      if (!room) return res.status(404).json({ error: 'Room not found' });
      // Authorization: verify caller is a room member
      const entries = await storage.getArcadeRoomEntries(room.id);
      const isMember = entries.some((e) => e.user_id === userId);
      if (!isMember) return res.status(403).json({ error: 'Not a member of this room' });
      const { score } = req.body as { score: unknown };
      if (typeof score !== 'number' || score < 0) return res.status(400).json({ error: 'Invalid score' });
      const roomScoreMode = room.game_mode === 'timed' ? 'room-timed' : 'room-classic';
      await storage.submitArcadeScore({ userId, score, mode: roomScoreMode, roomId: room.id });
      const updatedEntries = await storage.getArcadeRoomEntries(room.id);
      const updatedRoom = await storage.getArcadeRoomById(room.id);
      broadcastArcadeRoom(room.room_code, { type: 'arcade_room_update', room: { ...updatedRoom, entries: updatedEntries } });
      res.json({ ok: true });
    } catch (error) {
      console.error('Submit room score error:', error);
      res.status(500).json({ error: 'Failed to submit score' });
    }
  });

  // POST /api/arcade/room/:code/invite — send WS invite to a specific user
  // Authorization: caller must be the room creator or an existing member
  app.post('/api/arcade/room/:code/invite', async (req: any, res) => {
    const userId: string | undefined = req.session?.userId;
    if (!userId) return res.status(401).json({ error: 'Login required' });
    try {
      const room = await storage.getArcadeRoom(req.params.code as string);
      if (!room) return res.status(404).json({ error: 'Room not found' });

      // Authorization: only members (including creator) may send invites
      const entries = await storage.getArcadeRoomEntries(room.id);
      const isMember = room.creator_id === userId || entries.some(e => e.user_id === userId);
      if (!isMember) return res.status(403).json({ error: 'Only room members can send invites' });

      const { targetUserId } = req.body as { targetUserId: string };
      if (!targetUserId) return res.status(400).json({ error: 'targetUserId required' });
      const inviter = await storage.getUser(userId);
      const inviterName = inviter?.username ?? 'Someone';

      // Send real-time WS invite if the target is currently connected
      const targetWs = userSockets.get(targetUserId);
      if (targetWs && targetWs.readyState === WebSocket.OPEN) {
        targetWs.send(JSON.stringify({
          type: 'arcade_invite',
          roomCode: room.room_code,
          inviterName,
        }));
      }

      // Always persist a notification so the user sees it even if they were offline
      await storage.createNotification({
        userId: targetUserId,
        type: 'arcade_invite',
        title: 'Arcade Invite',
        message: `${inviterName} invited you to join a Hoop Shot room. Code: ${room.room_code}`,
        relatedUserId: userId,
      });

      res.json({ ok: true, delivered: !!(targetWs && targetWs.readyState === WebSocket.OPEN) });
    } catch (error) {
      console.error('Arcade invite error:', error);
      res.status(500).json({ error: 'Failed to send invite' });
    }
  });

  // GET /api/arcade/invites — list rooms the logged-in user has been invited to
  app.get('/api/arcade/invites', async (req: any, res) => {
    const userId: string | undefined = req.session?.userId;
    if (!userId) return res.json([]);
    try {
      const notifs = await storage.getUserNotifications(userId);
      const inviteNotifs = notifs.filter(n => n.type === 'arcade_invite');

      // Parse room codes from notification messages (format: "...Code: XXXXXX")
      const seen = new Set<string>();
      const rooms: {
        room_code: string; status: string; host: string;
        player_count: number; max_players: number; inviter?: string;
      }[] = [];

      for (const notif of inviteNotifs) {
        const codeMatch = notif.message.match(/Code:\s*([A-Z0-9]{4,8})/i);
        if (!codeMatch) continue;
        const code = codeMatch[1].toUpperCase();
        if (seen.has(code)) continue;
        seen.add(code);

        try {
          const room = await storage.getArcadeRoom(code);
          if (!room) continue;
          const now = new Date();
          if (new Date(room.expires_at) < now) continue;
          if (room.status === 'complete') continue;
          const entries = await storage.getArcadeRoomEntries(room.id);
          const creator = await storage.getUser(room.creator_id);
          const inviterUser = notif.relatedUserId ? await storage.getUser(notif.relatedUserId) : null;
          rooms.push({
            room_code: room.room_code,
            status: room.status,
            host: creator?.username ?? 'Unknown',
            player_count: entries.length,
            max_players: room.max_players,
            inviter: inviterUser?.username,
          });
        } catch { /* skip bad room */ }
      }

      res.json(rooms);
    } catch (error) {
      console.error('Arcade invites error:', error);
      res.json([]);
    }
  });

  // GET /api/arcade/room/:code/preview — room metadata preview before joining
  app.get('/api/arcade/room/:code/preview', async (_req, res) => {
    try {
      const room = await storage.getArcadeRoom(_req.params.code);
      if (!room) return res.status(404).json({ error: 'Room not found' });
      const now = new Date();
      if (new Date(room.expires_at) < now) return res.status(410).json({ error: 'Room expired' });
      const entries = await storage.getArcadeRoomEntries(room.id);
      const creator = await storage.getUser(room.creator_id);
      res.json({
        room_code: room.room_code,
        status: room.status,
        host: creator?.username ?? 'Unknown',
        player_count: entries.length,
        max_players: room.max_players,
      });
    } catch (error) {
      console.error('Arcade room preview error:', error);
      res.status(500).json({ error: 'Server error' });
    }
  });

  const httpServer = createServer(app);

  wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (wsRaw: WebSocket, req: import('http').IncomingMessage) => {
    const ws = wsRaw as ArcadeWebSocket;
    // Authenticate from session cookie directly — avoids calling Express middleware with a fake response
    const cookieHeader = req.headers.cookie ?? "";
    const cookies = parseCookies(cookieHeader);
    const rawSid = cookies["connect.sid"];
    if (rawSid && sessionStore) {
      const stripped = rawSid.startsWith("s:") ? rawSid.slice(2) : rawSid;
      const sid = unsignCookie(stripped, process.env.SESSION_SECRET ?? "");
      if (sid) {
        sessionStore.get(sid, (err: Error | null, sess: session.SessionData | null | undefined) => {
          if (!err && sess) {
            const userId = (sess as unknown as Record<string, unknown>).userId as string | undefined;
            if (userId) {
              ws.userId = userId;
              userSockets.set(userId, ws);
            }
          }
        });
      }
    }
    console.log('WebSocket client connected');
    // Broadcast updated online count to all clients (including the new one)
    setTimeout(() => broadcastOnlineCount(), 50);

    ws.on('message', (data) => {
      try {
        const message = JSON.parse(data.toString());

        // Handle 'identify' message — rebind userId after login (SPA auth flow)
        if (message.type === 'identify') {
          // Re-read session from store to get current userId
          const cookieHeader2 = req.headers.cookie ?? "";
          const cookies2 = parseCookies(cookieHeader2);
          const rawSid2 = cookies2["connect.sid"];
          if (rawSid2 && sessionStore) {
            const stripped2 = rawSid2.startsWith("s:") ? rawSid2.slice(2) : rawSid2;
            const sid2 = unsignCookie(stripped2, process.env.SESSION_SECRET ?? "");
            if (sid2) {
              sessionStore.get(sid2, (err: Error | null, sess: session.SessionData | null | undefined) => {
                if (!err && sess) {
                  const userId2 = (sess as unknown as Record<string, unknown>).userId as string | undefined;
                  if (userId2) {
                    // Remove old entry if userId changed
                    if (ws.userId && ws.userId !== userId2) userSockets.delete(ws.userId);
                    ws.userId = userId2;
                    userSockets.set(userId2, ws);
                  }
                }
              });
            }
          }
        }

        // Handle join arcade room (for real-time room updates)
        if (message.type === 'join_arcade_room' && message.roomCode) {
          ws.arcadeRoomCode = message.roomCode;
        }

        // Handle leave arcade room
        if (message.type === 'leave_arcade_room') {
          ws.arcadeRoomCode = undefined;
        }

        // Handle ball position broadcast — fan out to other room members only
        if (message.type === 'arcade_ball_update' && ws.arcadeRoomCode && ws.userId) {
          const payload = JSON.stringify({
            type: 'arcade_ball_update',
            userId: ws.userId,
            x: message.x,
            y: message.y,
            rotation: message.rotation,
            active: message.active,
            score: message.score,
          });
          wss.clients.forEach(client => {
            const c = client as ArcadeWebSocket;
            if (c !== ws && c.readyState === WebSocket.OPEN && c.arcadeRoomCode === ws.arcadeRoomCode) {
              c.send(payload);
            }
          });
        }

        // Handle join chat room
        if (message.type === 'join_chat' && message.matchId) {
          const matchId = message.matchId;
          
          // Leave previous room if any
          if (ws.currentMatchId) {
            const prevRoom = chatRooms.get(ws.currentMatchId);
            if (prevRoom) {
              prevRoom.delete(ws);
              broadcastUserCount(ws.currentMatchId);
              if (prevRoom.size === 0) {
                chatRooms.delete(ws.currentMatchId);
              }
            }
          }
          
          // Join new room
          if (!chatRooms.has(matchId)) {
            chatRooms.set(matchId, new Set());
          }
          chatRooms.get(matchId)!.add(ws);
          ws.currentMatchId = matchId;
          
          // Broadcast updated count
          broadcastUserCount(matchId);
          console.log(`WebSocket client joined chat ${matchId} (${getChatUserCount(matchId)} users)`);
        }
        
        // Handle leave chat room
        if (message.type === 'leave_chat' && message.matchId) {
          const matchId = message.matchId;
          const room = chatRooms.get(matchId);
          if (room) {
            room.delete(ws);
            broadcastUserCount(matchId);
            if (room.size === 0) {
              chatRooms.delete(matchId);
            }
          }
          if (ws.currentMatchId === matchId) {
            ws.currentMatchId = undefined;
          }
          console.log(`WebSocket client left chat ${matchId}`);
        }
      } catch (error) {
        console.error('WebSocket message error:', error);
      }
    });

    ws.on('close', () => {
      // Clean up when client disconnects
      if (ws.currentMatchId) {
        const room = chatRooms.get(ws.currentMatchId);
        if (room) {
          room.delete(ws);
          broadcastUserCount(ws.currentMatchId);
          if (room.size === 0) {
            chatRooms.delete(ws.currentMatchId);
          }
        }
      }
      if (ws.userId) {
        // Only delete if this socket is still the registered one (guard against reconnect races)
        if (userSockets.get(ws.userId) === ws) userSockets.delete(ws.userId);
      }
      console.log('WebSocket client disconnected');
      // Broadcast updated online count after disconnect
      setTimeout(() => broadcastOnlineCount(), 50);
    });
  });

  // ==== Online Count & App Install Tracking Routes ====

  // GET /api/admin/stats/online — admin or moderator only
  app.get('/api/admin/stats/online', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });
      const user = await storage.getUser(userId);
      if (!user || (!user.isAdmin && !user.isModerator)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      res.json({ count: getOnlineCount() });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch online count' });
    }
  });

  // POST /api/stats/app-install — no auth required, records install type
  app.post('/api/stats/app-install', async (req: any, res) => {
    try {
      const { type } = req.body;
      if (!type || !['pwa', 'android'].includes(type)) {
        return res.status(400).json({ error: 'Invalid install type' });
      }
      await storage.recordAppInstall(type);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: 'Failed to record install' });
    }
  });

  // GET /api/admin/stats/activity — admin or moderator only, returns new-user counts
  app.get('/api/admin/stats/activity', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });
      const user = await storage.getUser(userId);
      if (!user || (!user.isAdmin && !user.isModerator)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const stats = await storage.getAdminStats();
      res.json({
        totalUsers: stats.totalUsers,
        newUsersToday: stats.newUsersToday,
        newUsersThisWeek: stats.newUsersThisWeek,
        newUsersThisMonth: stats.newUsersThisMonth,
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch activity stats' });
    }
  });

  // GET /api/admin/stats/installs — admin or moderator only
  app.get('/api/admin/stats/installs', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });
      const user = await storage.getUser(userId);
      if (!user || (!user.isAdmin && !user.isModerator)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const stats = await storage.getAppInstallStats();
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch install stats' });
    }
  });

  // GET /api/admin/recent-signups?period=today|week|month — admin or moderator only
  app.get('/api/admin/recent-signups', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });
      const user = await storage.getUser(userId);
      if (!user || (!user.isAdmin && !user.isModerator)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const period = (req.query.period as string) || 'today';
      const now = new Date();
      let cutoff: Date;
      if (period === 'week') {
        cutoff = new Date(now);
        cutoff.setUTCDate(cutoff.getUTCDate() - 7);
        cutoff.setUTCHours(0, 0, 0, 0);
      } else if (period === 'month') {
        cutoff = new Date(now);
        cutoff.setUTCDate(cutoff.getUTCDate() - 30);
        cutoff.setUTCHours(0, 0, 0, 0);
      } else {
        cutoff = new Date(now);
        cutoff.setUTCHours(0, 0, 0, 0);
      }
      const rows = await db
        .select({
          id: users.id,
          username: users.username,
          email: users.email,
          subscriptionStatus: users.subscriptionStatus,
          subscriptionTier: users.subscriptionTier,
          country: users.country,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(gte(users.createdAt, cutoff))
        .orderBy(desc(users.createdAt))
        .limit(200);
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch recent signups' });
    }
  });

  // GET /api/admin/debug/headers — super admin only, diagnose CF headers
  app.get('/api/admin/debug/headers', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });
      const user = await storage.getUser(userId);
      if (!user?.isAdmin) return res.status(403).json({ error: 'Access denied' });
      const relevant = {
        'cf-ipcountry': req.headers['cf-ipcountry'],
        'cf-connecting-ip': req.headers['cf-connecting-ip'],
        'x-forwarded-for': req.headers['x-forwarded-for'],
        'x-real-ip': req.headers['x-real-ip'],
        'x-forwarded-proto': req.headers['x-forwarded-proto'],
        'req.ip': req.ip,
      };
      res.json(relevant);
    } catch { res.status(500).json({ error: 'Failed' }); }
  });

  // GET /api/admin/stats/visitors — admin or moderator only
  app.get('/api/admin/stats/visitors', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });
      const user = await storage.getUser(userId);
      if (!user || (!user.isAdmin && !user.isModerator)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const nDaysAgo = (n: number) => {
        const d = new Date(now);
        d.setDate(d.getDate() - n);
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      };
      const [todayRow] = await db.select({ count: sql<number>`COUNT(*)` }).from(siteVisits).where(eq(siteVisits.date, todayStr));
      const [weekRow] = await db.select({ count: sql<number>`COUNT(DISTINCT visitor_hash)` }).from(siteVisits).where(gte(siteVisits.date, nDaysAgo(7)));
      const [monthRow] = await db.select({ count: sql<number>`COUNT(DISTINCT visitor_hash)` }).from(siteVisits).where(gte(siteVisits.date, nDaysAgo(30)));
      const [yearRow] = await db.select({ count: sql<number>`COUNT(DISTINCT visitor_hash)` }).from(siteVisits).where(gte(siteVisits.date, nDaysAgo(365)));
      const [allTimeRow] = await db.select({ count: sql<number>`COUNT(DISTINCT visitor_hash)` }).from(siteVisits);
      // Country breakdown — last 30 days, top 20 countries
      const countryRows = await db
        .select({ country: siteVisits.country, count: sql<number>`COUNT(DISTINCT visitor_hash)` })
        .from(siteVisits)
        .where(and(gte(siteVisits.date, nDaysAgo(30)), sql`country IS NOT NULL AND country != ''`))
        .groupBy(siteVisits.country)
        .orderBy(desc(sql<number>`COUNT(DISTINCT visitor_hash)`))
        .limit(20);

      // Device breakdown — last 30 days
      const deviceRows = await db
        .select({ device: siteVisits.device, count: sql<number>`COUNT(DISTINCT visitor_hash)` })
        .from(siteVisits)
        .where(and(gte(siteVisits.date, nDaysAgo(30)), sql`device IS NOT NULL`))
        .groupBy(siteVisits.device)
        .orderBy(desc(sql<number>`COUNT(DISTINCT visitor_hash)`));

      // Referrer (traffic source) breakdown — last 30 days
      const referrerRows = await db
        .select({ referrer: siteVisits.referrer, count: sql<number>`COUNT(DISTINCT visitor_hash)` })
        .from(siteVisits)
        .where(and(gte(siteVisits.date, nDaysAgo(30)), sql`referrer IS NOT NULL`))
        .groupBy(siteVisits.referrer)
        .orderBy(desc(sql<number>`COUNT(DISTINCT visitor_hash)`));

      // Top pages — last 30 days, top 15 routes
      const pageRows = await db
        .select({ path: siteVisits.path, count: sql<number>`COUNT(DISTINCT visitor_hash)` })
        .from(siteVisits)
        .where(and(gte(siteVisits.date, nDaysAgo(30)), sql`path IS NOT NULL AND path != ''`))
        .groupBy(siteVisits.path)
        .orderBy(desc(sql<number>`COUNT(DISTINCT visitor_hash)`))
        .limit(15);

      // Returning vs new — last 30 days
      // A visitor is "returning" if their hash appears on more than one date in the last 30 days
      const returningRow = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(
          db.select({ visitorHash: siteVisits.visitorHash })
            .from(siteVisits)
            .where(gte(siteVisits.date, nDaysAgo(30)))
            .groupBy(siteVisits.visitorHash)
            .having(sql`COUNT(DISTINCT date) > 1`)
            .as('ret')
        );
      const [totalMonth30] = await db
        .select({ count: sql<number>`COUNT(DISTINCT visitor_hash)` })
        .from(siteVisits)
        .where(gte(siteVisits.date, nDaysAgo(30)));
      const returningCount = Number(returningRow[0]?.count ?? 0);
      const totalMonth30Count = Number(totalMonth30?.count ?? 0);

      // Daily breakdown — last 30 days, one count per date
      const dailyRows = await db
        .select({ date: siteVisits.date, count: sql<number>`COUNT(DISTINCT visitor_hash)` })
        .from(siteVisits)
        .where(gte(siteVisits.date, nDaysAgo(30)))
        .groupBy(siteVisits.date)
        .orderBy(siteVisits.date);

      // Specific-date breakdown (optional ?date=YYYY-MM-DD)
      const specificDate = typeof req.query?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date : null;
      let dayDetail: { count: number; countries: {country:string;count:number}[]; devices: {device:string;count:number}[] } | null = null;
      if (specificDate) {
        const [dayRow] = await db.select({ count: sql<number>`COUNT(DISTINCT visitor_hash)` }).from(siteVisits).where(eq(siteVisits.date, specificDate));
        const dayCountries = await db
          .select({ country: siteVisits.country, count: sql<number>`COUNT(DISTINCT visitor_hash)` })
          .from(siteVisits).where(and(eq(siteVisits.date, specificDate), sql`country IS NOT NULL AND country != ''`))
          .groupBy(siteVisits.country).orderBy(desc(sql<number>`COUNT(DISTINCT visitor_hash)`)).limit(20);
        const dayDevices = await db
          .select({ device: siteVisits.device, count: sql<number>`COUNT(DISTINCT visitor_hash)` })
          .from(siteVisits).where(and(eq(siteVisits.date, specificDate), sql`device IS NOT NULL`))
          .groupBy(siteVisits.device).orderBy(desc(sql<number>`COUNT(DISTINCT visitor_hash)`));
        dayDetail = {
          count: Number(dayRow?.count ?? 0),
          countries: dayCountries.map(r => ({ country: r.country ?? 'Unknown', count: Number(r.count) })),
          devices: dayDevices.map(r => ({ device: r.device ?? 'unknown', count: Number(r.count) })),
        };
      }

      res.json({
        today: Number(todayRow?.count ?? 0),
        week: Number(weekRow?.count ?? 0),
        month: Number(monthRow?.count ?? 0),
        year: Number(yearRow?.count ?? 0),
        allTime: Number(allTimeRow?.count ?? 0),
        countries: countryRows.map(r => ({ country: r.country ?? 'Unknown', count: Number(r.count) })),
        devices: deviceRows.map(r => ({ device: r.device ?? 'unknown', count: Number(r.count) })),
        referrers: referrerRows.map(r => ({ referrer: r.referrer ?? 'direct', count: Number(r.count) })),
        pages: pageRows.map(r => ({ path: r.path ?? '/', count: Number(r.count) })),
        returning: returningCount,
        newVisitors: totalMonth30Count - returningCount,
        daily: dailyRows.map(r => ({ date: r.date, count: Number(r.count) })),
        ...(dayDetail ? { dayDetail } : {}),
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch visitor stats' });
    }
  });

  // ==== Confidence Training Routes (super admin only + public status) ====

  // GET /api/system/confidence-public — public endpoint to check if confidence display is enabled
  app.get('/api/system/confidence-public', async (req: any, res) => {
    try {
      const rows = await db.select().from(systemSettings).where(eq(systemSettings.key, 'confidence_public')).limit(1);
      const isPublic = rows.length > 0 ? (rows[0].value as boolean) : false;
      res.json({ confidencePublic: isPublic });
    } catch (error) {
      res.json({ confidencePublic: false });
    }
  });

  // GET /api/admin/confidence-training/stats — super admin only: training data stats
  app.get('/api/admin/confidence-training/stats', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });
      const user = await storage.getUser(userId);
      if (!user?.isSuperAdmin) return res.status(403).json({ error: 'Super admin access required' });

      // Count graded samples in v3.0-analytics model (yActual IS NOT NULL = fully resolved)
      const sampleRows = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(modelPredictionsRaw)
        .where(
          and(
            eq(modelPredictionsRaw.modelVersion, 'v3.0-analytics'),
            sql`${modelPredictionsRaw.yActual} IS NOT NULL`
          )
        );
      const sampleCount = Number(sampleRows[0]?.count ?? 0);

      // Check if calibration curve is trained
      const calibRows = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(calibrationIsotonic)
        .where(eq(calibrationIsotonic.modelVersion, 'v3.0-analytics'));
      const calibrationPoints = Number(calibRows[0]?.count ?? 0);
      const isTrained = calibrationPoints > 0;

      // Compute simple accuracy: among GRADED samples, what % did pRaw > 0.5 match yActual?
      let accuracy: number | null = null;
      if (sampleCount > 0) {
        const accRows = await db
          .select({
            correct: sql<number>`SUM(CASE WHEN (p_raw > 0.5 AND y_actual = true) OR (p_raw < 0.5 AND y_actual = false) THEN 1 ELSE 0 END)`,
            total: sql<number>`COUNT(*)`,
          })
          .from(modelPredictionsRaw)
          .where(
            and(
              eq(modelPredictionsRaw.modelVersion, 'v3.0-analytics'),
              sql`${modelPredictionsRaw.yActual} IS NOT NULL`
            )
          );
        if (accRows[0] && Number(accRows[0].total) > 0) {
          accuracy = Math.round((Number(accRows[0].correct) / Number(accRows[0].total)) * 1000) / 10;
        }
      }

      // Brier score (graded samples only)
      let brierScore: number | null = null;
      if (sampleCount > 0) {
        const brierRows = await db
          .select({ brier: sql<number>`AVG(POWER(p_raw - CASE WHEN y_actual = true THEN 1.0 ELSE 0.0 END, 2))` })
          .from(modelPredictionsRaw)
          .where(
            and(
              eq(modelPredictionsRaw.modelVersion, 'v3.0-analytics'),
              sql`${modelPredictionsRaw.yActual} IS NOT NULL`
            )
          );
        if (brierRows[0]?.brier != null) {
          brierScore = Math.round(Number(brierRows[0].brier) * 1000) / 1000;
        }
      }

      // Win-rate-by-bucket: group graded v3.0-analytics samples by pRaw bucket
      const bucketRows = await db.execute(sql`
        SELECT
          CASE
            WHEN p_raw >= 0.8 THEN '80-100%'
            WHEN p_raw >= 0.7 THEN '70-79%'
            WHEN p_raw >= 0.6 THEN '60-69%'
            WHEN p_raw >= 0.5 THEN '50-59%'
            ELSE '<50%'
          END AS bucket,
          COUNT(*) AS total,
          SUM(CASE WHEN y_actual = true THEN 1 ELSE 0 END) AS wins
        FROM model_predictions_raw
        WHERE model_version = 'v3.0-analytics' AND y_actual IS NOT NULL
        GROUP BY bucket
        ORDER BY bucket DESC
      `);
      const winRateByBucket = (bucketRows.rows as Array<{ bucket: string; total: string; wins: string }>).map(r => ({
        bucket: r.bucket,
        total: parseInt(r.total),
        wins: parseInt(r.wins),
        winRate: parseInt(r.total) > 0 ? Math.round((parseInt(r.wins) / parseInt(r.total)) * 1000) / 10 : 0,
      }));

      // Last retrain date: most recent calibration_isotonic entry for v3.0-analytics
      const lastRetrainRows = await db
        .select({ lastRetrain: sql<string | null>`MAX(created_at)` })
        .from(calibrationIsotonic)
        .where(eq(calibrationIsotonic.modelVersion, 'v3.0-analytics'));
      const lastRetrainDate = lastRetrainRows[0]?.lastRetrain ?? null;

      // Get settings
      const settingRows = await db.select().from(systemSettings).where(eq(systemSettings.key, 'confidence_public')).limit(1);
      const confidencePublic = settingRows.length > 0 ? (settingRows[0].value as boolean) : false;

      res.json({
        sampleCount,
        isTrained,
        calibrationPoints,
        accuracy,
        brierScore,
        minSamplesNeeded: 30,
        confidencePublic,
        winRateByBucket,
        lastRetrainDate,
      });
    } catch (error: any) {
      console.error('Error fetching confidence training stats:', error);
      res.status(500).json({ error: 'Failed to fetch stats' });
    }
  });

  // PATCH /api/admin/confidence-training/settings — super admin only: toggle confidencePublic
  app.patch('/api/admin/confidence-training/settings', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });
      const user = await storage.getUser(userId);
      if (!user?.isSuperAdmin) return res.status(403).json({ error: 'Super admin access required' });

      const { confidencePublic } = req.body;
      if (typeof confidencePublic !== 'boolean') {
        return res.status(400).json({ error: 'confidencePublic must be a boolean' });
      }

      await db
        .insert(systemSettings)
        .values({ key: 'confidence_public', value: confidencePublic })
        .onConflictDoUpdate({ target: systemSettings.key, set: { value: confidencePublic, updatedAt: new Date() } });

      res.json({ success: true, confidencePublic });
    } catch (error: any) {
      console.error('Error updating confidence settings:', error);
      res.status(500).json({ error: 'Failed to update settings' });
    }
  });

  // POST /api/admin/confidence-training/retrain — super admin only: manually trigger retrain
  app.post('/api/admin/confidence-training/retrain', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });
      const user = await storage.getUser(userId);
      if (!user?.isSuperAdmin) return res.status(403).json({ error: 'Super admin access required' });

      const { trainAndSaveIsotonic } = await import('./services/ml/calibration');
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth() + 1;
      const season = month >= 8 ? `${year}-${(year + 1) % 100}` : `${year - 1}-${year % 100}`;
      const trained = await trainAndSaveIsotonic('v3.0-analytics', season, 30);

      res.json({ success: true, trained, season });
    } catch (error: any) {
      console.error('Error retraining confidence model:', error);
      res.status(500).json({ error: 'Failed to retrain' });
    }
  });

  // GET /api/admin/backtest-history — admin only: returns recent weekly backtest run rows
  app.get('/api/admin/backtest-history', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });
      const adminUser = await storage.getUser(userId);
      if (!adminUser?.isAdmin) return res.status(403).json({ message: 'Admin access required' });

      const limit = Math.min(parseInt(req.query.limit as string) || 12, 52);
      const history = await storage.getBacktestHistory(limit);
      res.json(history);
    } catch (err: unknown) {
      console.error('Error fetching backtest history:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Failed to fetch backtest history' });
    }
  });

  // ==== Community Board Routes ====
  app.get('/api/community-board', async (req: any, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const offset = parseInt(req.query.offset as string) || 0;
      const posts = await storage.getCommunityPosts({ limit, offset, excludeResolved: true });
      // Enrich with author username
      const enriched = await Promise.all(posts.map(async (post) => {
        let authorUsername: string | null = null;
        if (post.authorId && !post.isAnonymous) {
          const author = await storage.getUser(post.authorId);
          authorUsername = author?.username ?? null;
        }
        return { ...post, authorUsername };
      }));
      res.json(enriched);
    } catch (error: any) {
      console.error('Error fetching community board posts:', error);
      res.status(500).json({ error: 'Failed to fetch posts' });
    }
  });

  app.post('/api/community-board', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      const { content, isAnonymous, postAsRole, category } = req.body;
      if (!content || typeof content !== 'string' || content.trim().length < 10) {
        return res.status(400).json({ error: 'Content must be at least 10 characters' });
      }
      if (content.trim().length > 1000) {
        return res.status(400).json({ error: 'Content must be 1000 characters or less' });
      }

      const validCategories = ['bug', 'feature', 'question', 'other', 'general'];
      const validatedCategory = validCategories.includes(category) ? category : 'general';

      let validatedRole: string | null = null;
      if (postAsRole && userId) {
        const user = await storage.getUser(userId);
        if (postAsRole === 'admin' && user?.isAdmin) {
          validatedRole = 'admin';
        } else if (postAsRole === 'moderator' && user?.isModerator) {
          validatedRole = 'moderator';
        }
      }

      const post = await storage.createCommunityPost({
        authorId: userId || null,
        content: content.trim(),
        isAnonymous: !!isAnonymous,
        postAsRole: validatedRole,
        category: validatedCategory,
      });
      res.status(201).json(post);
    } catch (error: any) {
      console.error('Error creating community board post:', error);
      res.status(500).json({ error: 'Failed to create post' });
    }
  });

  app.patch('/api/community-board/:postId/status', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });
      const user = await storage.getUser(userId);
      if (!user?.isAdmin && !user?.isModerator) {
        return res.status(403).json({ error: 'Admin or moderator access required' });
      }
      const { status } = req.body;
      const validStatuses = ['open', 'in_progress', 'resolved'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: 'Invalid status' });
      }
      const post = await storage.updateCommunityPostStatus(req.params.postId, status, userId);
      res.json(post);
    } catch (error: any) {
      console.error('Error updating community post status:', error);
      res.status(500).json({ error: 'Failed to update status' });
    }
  });

  app.delete('/api/community-board/:postId', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      const user = await storage.getUser(userId);
      if (!user?.isAdmin && !user?.isModerator) {
        return res.status(403).json({ error: 'Admin or moderator access required' });
      }
      await storage.deleteCommunityPost(req.params.postId);
      res.json({ success: true });
    } catch (error: any) {
      console.error('Error deleting community board post:', error);
      res.status(500).json({ error: 'Failed to delete post' });
    }
  });

  // Alias routes: /api/community-posts mirrors /api/community-board
  app.get('/api/community-posts', async (req: any, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const offset = parseInt(req.query.offset as string) || 0;
      const posts = await storage.getCommunityPosts({ limit, offset, excludeResolved: true });
      const enriched = await Promise.all(posts.map(async (post) => {
        let authorUsername: string | null = null;
        if (post.authorId && !post.isAnonymous) {
          const author = await storage.getUser(post.authorId);
          authorUsername = author?.username ?? null;
        }
        return { ...post, authorUsername };
      }));
      res.json(enriched);
    } catch (error: any) {
      console.error('Error fetching community posts:', error);
      res.status(500).json({ error: 'Failed to fetch posts' });
    }
  });

  app.post('/api/community-posts', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      const { content, isAnonymous, postAsRole } = req.body;
      if (!content || typeof content !== 'string' || content.trim().length < 10) {
        return res.status(400).json({ error: 'Content must be at least 10 characters' });
      }
      if (content.trim().length > 1000) {
        return res.status(400).json({ error: 'Content must be 1000 characters or less' });
      }
      let validatedRole: string | null = null;
      if (postAsRole && userId) {
        const user = await storage.getUser(userId);
        if (postAsRole === 'admin' && user?.isAdmin) validatedRole = 'admin';
        else if (postAsRole === 'moderator' && user?.isModerator) validatedRole = 'moderator';
      }
      const post = await storage.createCommunityPost({
        authorId: userId || null,
        content: content.trim(),
        isAnonymous: !!isAnonymous,
        postAsRole: validatedRole,
      });
      res.status(201).json(post);
    } catch (error: any) {
      console.error('Error creating community post:', error);
      res.status(500).json({ error: 'Failed to create post' });
    }
  });

  app.delete('/api/community-posts/:postId', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      const user = await storage.getUser(userId);
      if (!user?.isAdmin && !user?.isModerator) {
        return res.status(403).json({ error: 'Admin or moderator access required' });
      }
      await storage.deleteCommunityPost(req.params.postId);
      res.json({ success: true });
    } catch (error: any) {
      console.error('Error deleting community post:', error);
      res.status(500).json({ error: 'Failed to delete post' });
    }
  });

  // ── Developer API Self-Serve Endpoints ────────────────────────────────────

  function generateDeveloperKey(): string {
    return 'pf_' + randomBytes(20).toString('hex');
  }

  // GET /api/developer/my-key — return the calling user's key record + live usage stats
  app.get('/api/developer/my-key', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });

      const keyRecord = await storage.getApiKeyByUserId(userId);
      if (!keyRecord) {
        return res.json({ hasKey: false });
      }

      const userRecord = await storage.getUser(userId);
      const hasStripeSubscription = !!userRecord?.stripeCustomerId;

      const liveRecord = API_KEY_STORE[keyRecord.key];
      const TIER_LIMITS: Record<string, number> = { free: 100, data: 500, pro: 2000 };
      const RATE_LIMIT = TIER_LIMITS[keyRecord.tier] ?? 100;
      const WINDOW_MS_LOCAL = 60 * 60 * 1000;

      let windowCount = 0;
      let dayCount = 0;
      let windowStart = Date.now();

      if (liveRecord) {
        const now = Date.now();
        const windowElapsed = now - liveRecord.requests.windowStart;
        windowCount = windowElapsed >= WINDOW_MS_LOCAL ? 0 : liveRecord.requests.windowCount;
        windowStart = liveRecord.requests.windowStart;

        const today = new Date().toISOString().slice(0, 10);
        dayCount = liveRecord.requests.dayKey === today ? liveRecord.requests.dayCount : 0;
      }

      const trialEndsAt = keyRecord.trialEndsAt;
      const isInTrial = !!trialEndsAt && trialEndsAt.getTime() > Date.now();
      const trialDaysRemaining = isInTrial && trialEndsAt
        ? Math.max(0, Math.ceil((trialEndsAt.getTime() - Date.now()) / 86_400_000))
        : 0;

      res.json({
        hasKey: true,
        key: keyRecord.key,
        tier: keyRecord.tier,
        createdAt: keyRecord.createdAt,
        rateLimit: RATE_LIMIT,
        requestsThisHour: windowCount,
        requestsToday: dayCount,
        windowResetAt: new Date(windowStart + WINDOW_MS_LOCAL).toISOString(),
        hasStripeSubscription,
        trialEndsAt: trialEndsAt ? trialEndsAt.toISOString() : null,
        isInTrial,
        trialDaysRemaining,
      });
    } catch (err) {
      console.error('[Developer] Error fetching key:', err);
      res.status(500).json({ error: 'Failed to fetch API key' });
    }
  });

  // POST /api/developer/request-free-key — create a free key for the user
  app.post('/api/developer/request-free-key', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });

      const existing = await storage.getApiKeyByUserId(userId);
      if (existing) {
        return res.status(409).json({ error: 'You already have an API key' });
      }

      const key = generateDeveloperKey();
      const keyRecord = await storage.createApiKeyRecord({ userId, key, tier: 'free' });

      createApiKeyInStore(key, 'free');

      res.status(201).json({
        key: keyRecord.key,
        tier: keyRecord.tier,
        createdAt: keyRecord.createdAt,
      });
    } catch (err) {
      console.error('[Developer] Error creating key:', err);
      res.status(500).json({ error: 'Failed to create API key' });
    }
  });

  // POST /api/developer/checkout — create a Stripe Checkout session for Data or Pro upgrade
  // Body (new): { tier: 'data' | 'pro' }
  // Body (legacy): { sports: string[] } — 1–7 valid sport slugs, computes price by count
  app.post('/api/developer/checkout', isAuthenticated, requireEmailVerified, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });

      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: 'User not found' });

      const keyRecord = await storage.getApiKeyByUserId(userId);
      if (!keyRecord) return res.status(400).json({ error: 'You need a free API key first' });
      if (keyRecord.tier === 'pro') return res.status(400).json({ error: 'Already on Pro tier' });

      if (!process.env.STRIPE_SECRET_KEY) {
        return res.status(503).json({ error: 'Payment system not configured' });
      }

      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2025-10-29.clover' });
      const origin = req.headers.origin || `${req.protocol}://${req.get('host')}`;

      let customerId = user.stripeCustomerId;
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: user.email,
          metadata: { userId },
        });
        customerId = customer.id;
        await storage.updateUser(userId, { stripeCustomerId: customerId });
      }

      // Sport-count-based pricing
      // price_1TMhACFTkjcuVDFkxHa6ndPP  →  1 sport   · $19/mo
      // price_1TMhAFFTkjcuVDFkj8PcGrg7  →  2–3 sports · $39/mo
      // price_1TMhAHFTkjcuVDFkLjcS5h9W  →  all 7      · $59/mo
      const PRICE_IDS: Record<string, string> = {
        '1':   'price_1TMhACFTkjcuVDFkxHa6ndPP',
        '2-3': 'price_1TMhAFFTkjcuVDFkj8PcGrg7',
        'all': 'price_1TMhAHFTkjcuVDFkLjcS5h9W',
      };

      const VALID_SLUGS = ['nba', 'epl', 'nfl', 'afl', 'mlb', 'nhl', 'nrl'];
      const rawSports: string[] = Array.isArray(req.body?.sports) ? req.body.sports : [];

      // Legacy tier-only shorthand: tier:'data' → 1 sport stub, tier:'pro' → all sports
      const tierParam = req.body?.tier as string | undefined;
      let selectedSports: string[] = [...new Set(rawSports.filter((s: string) => VALID_SLUGS.includes(s)))];
      if (selectedSports.length === 0 && tierParam === 'pro') selectedSports = VALID_SLUGS;
      if (selectedSports.length === 0) {
        return res.status(400).json({ error: 'Provide at least one sport slug in the sports[] array' });
      }

      const count = selectedSports.length;
      const priceKey = count === 1 ? '1' : count <= 3 ? '2-3' : 'all';
      const priceId = PRICE_IDS[priceKey];
      const sportLabel = selectedSports.map((s: string) => s.toUpperCase()).join(', ');

      // 14-day free trial: granted only the first time THIS API key is subscribed. We
      // intentionally ignore user.stripeSubscriptionId because it can refer to non-API
      // (e.g. Pro Punter consumer) subscriptions, which would unfairly deny the trial.
      const isFirstTimeSubscriber = !keyRecord.stripeSubscriptionId;
      const TRIAL_DAYS = 14;

      const session = await stripe.checkout.sessions.create({
        customer: customerId,
        mode: 'subscription',
        line_items: [{ price: priceId, quantity: 1 }],
        // Tier is derived from sport count: 1=data($19), 2-3=data($39), 4-7=pro($59)
        // We pass it explicitly so the webhook does not have to re-derive from price id.
        metadata: {
          userId,
          apiKey: keyRecord.key,
          allowedSports: selectedSports.join(','),
          newTier: count >= 4 ? 'pro' : 'data',
          planLabel: count === 1 ? '1 Sport' : count <= 3 ? `${count} Sports` : 'All 7 Sports',
          priceLabel: count === 1 ? '$19/mo' : count <= 3 ? '$39/mo' : '$59/mo',
        },
        subscription_data: isFirstTimeSubscriber
          ? {
              trial_period_days: TRIAL_DAYS,
              // Tell Stripe to cancel automatically if the trial ends without a valid
              // payment method on file rather than producing a draft invoice.
              trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
            }
          : undefined,
        // Required when using trial_period_days so Stripe still collects the card up front.
        payment_method_collection: 'always',
        success_url: `${origin}/my-api?upgraded=1${isFirstTimeSubscriber ? '&trial=1' : ''}`,
        cancel_url: `${origin}/developer#pricing`,
      });

      res.json({ url: session.url });
    } catch (err: unknown) {
      console.error('[Developer] Stripe checkout error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Failed to create checkout session' });
    }
  });

  // POST /api/developer/billing-portal — open Stripe Customer Portal for plan management / cancellation
  app.post('/api/developer/billing-portal', isAuthenticated, async (req: any, res) => {
    try {
      if (!process.env.STRIPE_SECRET_KEY) {
        return res.status(503).json({ error: 'Billing not configured' });
      }
      const Stripe = (await import('stripe')).default;
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2025-10-29.clover' as any });

      const userId = req.user?.id || req.user?.claims?.sub;
      if (!userId) return res.status(401).json({ error: 'Not authenticated' });

      const user = await storage.getUser(userId);
      if (!user?.stripeCustomerId) {
        return res.status(400).json({
          error: 'This API key was granted by an admin and is not billed through Stripe — there is nothing to manage or cancel.',
        });
      }

      const origin = req.headers.origin || `${req.protocol}://${req.get('host')}`;
      const portalSession = await stripe.billingPortal.sessions.create({
        customer: user.stripeCustomerId,
        return_url: `${origin}/my-api`,
      });

      res.json({ url: portalSession.url });
    } catch (err: any) {
      console.error('[Developer] Stripe billing portal error:', err);
      res.status(500).json({ error: 'Failed to open billing portal' });
    }
  });

  // ── End Developer API Endpoints ────────────────────────────────────────────
  // NOTE: POST /api/webhooks/stripe-developer is registered in index.ts BEFORE express.json()
  // so that the raw body is preserved for Stripe signature verification. The same webhook
  // handler now also processes consumer Pro Researcher subscription events — they're
  // distinguished by `metadata.kind === 'consumer'` on the checkout session.

  // ── Consumer Pro Researcher Subscription ($9.99/month) ─────────────────────
  // (Price ID is declared at module scope below so the webhook handler — which lives
  // outside this function — can also use it for safe consumer/developer routing.)

  // POST /api/subscribe/checkout — create a Stripe Checkout session for Pro Researcher.
  // Redirects the user to Stripe's hosted checkout page. On success, Stripe redirects
  // back to /subscribe/success and the webhook flips the user's subscriptionStatus to active.
  app.post('/api/subscribe/checkout', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Authentication required' });

      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: 'User not found' });

      if (!process.env.STRIPE_SECRET_KEY) {
        return res.status(503).json({ error: 'Payment system not configured' });
      }

      // Already premium? Don't let them double-subscribe — point them at the billing portal.
      if (user.subscriptionStatus === 'active' || user.subscriptionStatus === 'trialing') {
        return res.status(400).json({
          error: 'You already have an active subscription. Use Manage Subscription to update or cancel.',
        });
      }

      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2025-10-29.clover' });
      const origin = req.headers.origin || `${req.protocol}://${req.get('host')}`;

      let customerId = user.stripeCustomerId;
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: user.email,
          metadata: { userId },
        });
        customerId = customer.id;
        await storage.updateStripeCustomerId(userId, customerId);
      }

      // Plan selection: 'monthly' (default) or 'annual'. Body is optional for
      // backward compatibility with the existing button-only Subscribe page.
      const planRaw = String((req.body?.plan ?? 'monthly')).toLowerCase();
      const isAnnual = planRaw === 'annual' || planRaw === 'yearly';
      const priceId = isAnnual ? PRO_RESEARCHER_ANNUAL_PRICE_ID : PRO_RESEARCHER_PRICE_ID;
      const priceLabel = isAnnual ? '$79/yr' : '$9.99/mo';

      // Optional intro discount: { promo: 'intro' } applies the 50%-off-first-payment
      // coupon. We use an explicit allow-list (not raw coupon ids from the client)
      // so the client cannot inject arbitrary discounts.
      const promoRaw = String((req.body?.promo ?? '')).toLowerCase();
      const discounts = promoRaw === 'intro'
        ? [{ coupon: PRO_RESEARCHER_INTRO_COUPON_ID }]
        : undefined;

      const session = await stripe.checkout.sessions.create({
        customer: customerId,
        mode: 'subscription',
        line_items: [{ price: priceId, quantity: 1 }],
        // `kind: 'consumer'` is what the webhook uses to route this through the
        // consumer (users table) flow rather than the developer (apiKeys table) flow.
        metadata: {
          userId,
          kind: 'consumer',
          tier: 'pro_researcher',
          cadence: isAnnual ? 'annual' : 'monthly',
          priceLabel,
          planLabel: 'Pro Researcher',
        },
        payment_method_collection: 'always',
        // Allow users to type any active Stripe promotion code at checkout
        // (in addition to the server-attached intro discount above).
        // Mutually exclusive with `discounts`, so only set it when no discount
        // is being attached server-side.
        ...(discounts ? { discounts } : { allow_promotion_codes: true }),
        success_url: `${origin}/subscribe/success`,
        cancel_url: `${origin}/subscribe`,
      });

      res.json({ url: session.url });
    } catch (err: unknown) {
      console.error('[Subscribe] Stripe checkout error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Failed to create checkout session' });
    }
  });

  // POST /api/subscribe/billing-portal — open Stripe Customer Portal so the user can
  // update card, view invoices, or cancel their Pro Researcher subscription.
  app.post('/api/subscribe/billing-portal', isAuthenticated, async (req: any, res) => {
    try {
      if (!process.env.STRIPE_SECRET_KEY) {
        return res.status(503).json({ error: 'Billing not configured' });
      }

      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: 'Not authenticated' });

      const user = await storage.getUser(userId);
      if (!user?.stripeCustomerId) {
        return res.status(400).json({
          error: 'No active subscription to manage.',
        });
      }

      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2025-10-29.clover' as any });
      const origin = req.headers.origin || `${req.protocol}://${req.get('host')}`;

      const portalSession = await stripe.billingPortal.sessions.create({
        customer: user.stripeCustomerId,
        return_url: `${origin}/subscribe`,
      });

      res.json({ url: portalSession.url });
    } catch (err: any) {
      console.error('[Subscribe] Billing portal error:', err);
      res.status(500).json({ error: 'Failed to open billing portal' });
    }
  });

  // ── End Consumer Subscription Endpoints ────────────────────────────────────

  // ── Prediction Ledger — tamper-proof public audit trail ────────────────────

  // GET /api/prop-ledger — paginated player prop predictions
  // Public. No auth required. Shows all predictions including losses.
  app.get('/api/prop-ledger', async (req: any, res) => {
    try {
      const page     = Math.max(1, parseInt(String(req.query.page ?? 1)));
      const limit    = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? 50))));
      const offset   = (page - 1) * limit;
      const player   = String(req.query.player ?? "").trim().toLowerCase();
      const propType = String(req.query.prop_type ?? "all").trim().toLowerCase();
      const dateFrom = String(req.query.date_from ?? "").trim();
      const dateTo   = String(req.query.date_to ?? "").trim();
      const correct  = req.query.correct; // "true" | "false" | undefined

      const leagueProp = String(req.query.league ?? "all").trim().toUpperCase();
      const conditions: any[] = [];
      if (leagueProp && leagueProp !== "ALL") {
        conditions.push(eq(playerPropPredictions.league, leagueProp));
      }
      if (player) {
        conditions.push(sql`LOWER(${playerPropPredictions.playerName}) LIKE ${'%' + player + '%'}`);
      }
      if (propType && propType !== "all") {
        conditions.push(eq(playerPropPredictions.propType, propType));
      }
      if (dateFrom) {
        conditions.push(gte(playerPropPredictions.createdAt, new Date(dateFrom)));
      }
      if (dateTo) {
        conditions.push(lte(playerPropPredictions.createdAt, new Date(dateTo + 'T23:59:59Z')));
      }
      if (correct === "true") {
        conditions.push(eq(playerPropPredictions.wasCorrect, true));
      } else if (correct === "false") {
        conditions.push(eq(playerPropPredictions.wasCorrect, false));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const [{ total }] = await db
        .select({ total: sql<number>`COUNT(*)::int` })
        .from(playerPropPredictions)
        .where(whereClause);

      const rows = await db
        .select({
          id: playerPropPredictions.id,
          playerName: playerPropPredictions.playerName,
          matchId: playerPropPredictions.matchId,
          propType: playerPropPredictions.propType,
          contextTags: playerPropPredictions.contextTags,
          predictedValue: playerPropPredictions.predictedValue,
          confidence: playerPropPredictions.confidence,
          sampleSizeAtPrediction: playerPropPredictions.sampleSizeAtPrediction,
          actualValue: playerPropPredictions.actualValue,
          errorMargin: playerPropPredictions.errorMargin,
          wasCorrect: playerPropPredictions.wasCorrect,
          createdAt: playerPropPredictions.createdAt,
          gradedAt: playerPropPredictions.gradedAt,
          // Join match details
          matchStartTime: matches.startTime,
          homeTeamName: sql<string>`ht.name`,
          awayTeamName: sql<string>`at.name`,
        })
        .from(playerPropPredictions)
        .leftJoin(matches, eq(matches.id, playerPropPredictions.matchId))
        .leftJoin(sql`teams AS ht`, sql`ht.id = ${matches.homeTeamId}`)
        .leftJoin(sql`teams AS at`, sql`at.id = ${matches.awayTeamId}`)
        .where(whereClause)
        .orderBy(desc(playerPropPredictions.createdAt))
        .limit(limit)
        .offset(offset);

      res.json({
        data: rows,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      });
    } catch (err: unknown) {
      console.error('[prop-ledger]', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Failed to fetch prop ledger' });
    }
  });

  // GET /api/score-ledger — paginated score predictions
  app.get('/api/score-ledger', async (req: any, res) => {
    try {
      const page    = Math.max(1, parseInt(String(req.query.page ?? 1)));
      const limit   = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? 50))));
      const offset  = (page - 1) * limit;
      const dateFrom = String(req.query.date_from ?? "").trim();
      const dateTo   = String(req.query.date_to ?? "").trim();

      const leagueScore = String(req.query.league ?? "all").trim().toUpperCase();
      const conditions: any[] = [];
      if (leagueScore && leagueScore !== "ALL") {
        conditions.push(eq(scorePredictions.league, leagueScore));
      }
      if (dateFrom) {
        conditions.push(gte(scorePredictions.createdAt, new Date(dateFrom)));
      }
      if (dateTo) {
        conditions.push(lte(scorePredictions.createdAt, new Date(dateTo + 'T23:59:59Z')));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const [{ total }] = await db
        .select({ total: sql<number>`COUNT(*)::int` })
        .from(scorePredictions)
        .where(whereClause);

      const rows = await db
        .select({
          id: scorePredictions.id,
          matchId: scorePredictions.matchId,
          league: scorePredictions.league,
          predictedHomeScore: scorePredictions.predictedHomeScore,
          predictedAwayScore: scorePredictions.predictedAwayScore,
          predictedTotal: scorePredictions.predictedTotal,
          contextTags: scorePredictions.contextTags,
          actualHomeScore: scorePredictions.actualHomeScore,
          actualAwayScore: scorePredictions.actualAwayScore,
          actualTotal: scorePredictions.actualTotal,
          homeError: scorePredictions.homeError,
          awayError: scorePredictions.awayError,
          totalError: scorePredictions.totalError,
          createdAt: scorePredictions.createdAt,
          gradedAt: scorePredictions.gradedAt,
          matchStartTime: matches.startTime,
          homeTeamName: sql<string>`ht.name`,
          awayTeamName: sql<string>`at.name`,
        })
        .from(scorePredictions)
        .leftJoin(matches, eq(matches.id, scorePredictions.matchId))
        .leftJoin(sql`teams AS ht`, sql`ht.id = ${matches.homeTeamId}`)
        .leftJoin(sql`teams AS at`, sql`at.id = ${matches.awayTeamId}`)
        .where(whereClause)
        .orderBy(desc(scorePredictions.createdAt))
        .limit(limit)
        .offset(offset);

      res.json({
        data: rows,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      });
    } catch (err: unknown) {
      console.error('[score-ledger]', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Failed to fetch score ledger' });
    }
  });

  // GET /api/prop-mae — MAE by player + prop_type, min 5 graded samples
  app.get('/api/prop-mae', async (_req: any, res) => {
    try {
      const rows = await db.execute(sql`
        SELECT
          player_name,
          prop_type,
          COUNT(*)::int AS sample_size,
          ROUND(AVG(ABS(error_margin))::numeric, 2)::float AS mae,
          ROUND(AVG(error_margin)::numeric, 2)::float AS bias,
          SUM(CASE WHEN was_correct THEN 1 ELSE 0 END)::int AS correct_count,
          COUNT(CASE WHEN graded_at IS NOT NULL THEN 1 END)::int AS graded_count,
          MAX(graded_at) AS last_graded
        FROM player_prop_predictions
        WHERE graded_at IS NOT NULL
          AND league = 'NBA'
        GROUP BY player_name, prop_type
        HAVING COUNT(*) >= 5
        ORDER BY mae ASC, sample_size DESC
      `);
      res.json(rows.rows);
    } catch (err: unknown) {
      console.error('[prop-mae]', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Failed to fetch prop MAE' });
    }
  });

  // GET /api/score-mae — MAE by league
  app.get('/api/score-mae', async (_req: any, res) => {
    try {
      const rows = await db.execute(sql`
        SELECT
          league,
          COUNT(*)::int AS sample_size,
          ROUND(AVG(ABS(total_error))::numeric, 2)::float AS total_mae,
          ROUND(AVG(ABS(home_error))::numeric, 2)::float AS home_mae,
          ROUND(AVG(ABS(away_error))::numeric, 2)::float AS away_mae,
          ROUND(AVG(total_error)::numeric, 2)::float AS total_bias,
          MAX(graded_at) AS last_graded
        FROM score_predictions
        WHERE graded_at IS NOT NULL
        GROUP BY league
        ORDER BY league
      `);
      res.json(rows.rows);
    } catch (err: unknown) {
      console.error('[score-mae]', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Failed to fetch score MAE' });
    }
  });

  initializeCronJobs();

  // Load all active API keys from the database into the in-memory rate-limit store
  loadKeysFromDatabase(storage).catch(err => console.error('[Startup] Failed to load API keys:', err));

  // NBA training run on startup: only if no learned weights exist for the current season.
  // This is idempotent — if weights are already saved, the run is skipped immediately.
  // Runs in background and does not block the server from serving requests.
  setTimeout(async () => {
    try {
      const { trainModelForSeason } = await import('./services/ml/trainer');
      const { getSeasonFromDate, getActiveWeights } = await import('./services/ml/weight-manager');
      const currentSeason = getSeasonFromDate(new Date());
      const existingWeights = await getActiveWeights(currentSeason, 'NBA');
      // getActiveWeights returns default weights when none are saved; detect this by checking
      // for a key that only appears in learned weight snapshots (hotPlayerNetEdge, atsRate, etc.)
      const hasLearnedWeights = 'atsRate' in existingWeights && existingWeights.atsRate !== undefined;
      if (hasLearnedWeights) {
        console.log('[ML-INIT] Learned weights already exist for NBA', currentSeason, '— skipping startup training');
        return;
      }
      console.log('[ML-INIT] No learned weights found for NBA', currentSeason, '— triggering training run');
      const success = await trainModelForSeason('NBA', currentSeason);
      console.log(`[ML-INIT] NBA training run ${success ? 'completed successfully' : 'skipped (insufficient data)'}`);
    } catch (err) {
      console.error('[ML-INIT] NBA training run failed (non-fatal):', err);
    }
  }, 5000); // 5s delay to let the server fully start before training begins

  return httpServer;
}

// Stripe Price ID for the Pro Researcher consumer plan ($9.99/month recurring).
// Created in Stripe dashboard under product prod_URH3bZCLROFpFN. Declared at module
// scope so both the /api/subscribe/checkout route and the webhook handler can
// reference it — the webhook uses it as the authoritative discriminator between
// consumer and developer subscription events (a user may have both, and they both
// write to users.stripeSubscriptionId, so the price-id gate is what keeps the two
// flows from clobbering each other's premium state).
export const PRO_RESEARCHER_PRICE_ID = 'price_1TSOVZFTkjcuVDFkVhj92NaO';
// Annual Pro Researcher: $79/yr (≈ $6.58/mo, 34% off the monthly cadence).
// Created on the same Stripe product as the monthly price, so cancellation /
// portal flows are identical. Webhook routing now gates on whether the event's
// price id is in PRO_RESEARCHER_PRICE_IDS.
export const PRO_RESEARCHER_ANNUAL_PRICE_ID = 'price_1TT3LhFTkjcuVDFkBpNVVJgb';
export const PRO_RESEARCHER_PRICE_IDS = new Set<string>([
  PRO_RESEARCHER_PRICE_ID,
  PRO_RESEARCHER_ANNUAL_PRICE_ID,
]);
// First-payment 50% off coupon (one-time discount, applied to either monthly or annual).
// Attached to checkout when the client posts { promo: 'intro' }.
export const PRO_RESEARCHER_INTRO_COUPON_ID = 'YXqIDXl2';

// Exported Stripe developer webhook handler — called from index.ts which registers it
// with express.raw() BEFORE global express.json() so the raw body is preserved.
// Despite the name, this handler now routes BOTH consumer and developer subscription
// events. Routing rules:
//   • checkout.session.completed → metadata.kind === 'consumer' picks the consumer branch
//   • customer.subscription.updated/deleted → subscription.items[0].price.id ∈
//     PRO_RESEARCHER_PRICE_IDS (monthly OR annual) picks the consumer branch;
//     everything else falls through to the developer (api-key-based) branch.
export async function handleStripeDeveloperWebhook(req: any, res: any): Promise<void> {
  try {
    if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET) {
      res.status(503).json({ error: 'Webhook not configured' });
      return;
    }

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2025-10-29.clover' });

    const sig = req.headers['stripe-signature'];
    const rawBody = req.body; // express.raw() gives Buffer as req.body
    let event: any;
    try {
      event = stripe.webhooks.constructEvent(rawBody, sig, process.env.STRIPE_WEBHOOK_SECRET);
    } catch (err: any) {
      console.error('[Stripe Webhook] Signature verification failed:', err.message);
      res.status(400).json({ error: 'Webhook signature verification failed' });
      return;
    }

    // Helper: locate the API key bound to a Stripe subscription.
    async function findKeyBySubscription(subId: string) {
      const allKeys = await storage.getAllActiveApiKeys();
      return allKeys.find(k => k.stripeSubscriptionId === subId);
    }

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      const userId = session.metadata?.userId;
      const apiKey = session.metadata?.apiKey;
      const kind = session.metadata?.kind;
      const subscriptionId = session.subscription;
      const allowedSportsRaw: string | undefined = session.metadata?.allowedSports;
      const allowedSports: string[] | null = allowedSportsRaw
        ? allowedSportsRaw.split(',').map((s: string) => s.trim()).filter(Boolean)
        : null;

      // ── Consumer Pro Researcher subscription ─────────────────────────────
      // metadata.kind === 'consumer' is set by /api/subscribe/checkout. We update
      // the users row (subscriptionStatus / subscriptionTier / stripeSubscriptionId)
      // so isPremium flips to true on the next request.
      if (userId && kind === 'consumer') {
        try {
          const existingUser = await storage.getUser(userId);
          // Idempotency: if already on the same subscription with active status, skip.
          const alreadyProcessed = existingUser?.stripeSubscriptionId === subscriptionId
            && existingUser?.subscriptionStatus === 'active';

          if (alreadyProcessed) {
            console.log(`[Stripe Webhook] consumer checkout.session.completed already processed for user ${userId} — skipping`);
          } else {
            await storage.updateUserSubscription(userId, {
              subscriptionStatus: 'active',
              subscriptionTier: session.metadata?.tier || 'pro_researcher',
              subscriptionExpiresAt: null,
            });
            if (subscriptionId) {
              await storage.updateStripeSubscriptionId(userId, subscriptionId);
            }
            console.log(`[Stripe Webhook] Consumer subscription activated for user ${userId} (sub ${subscriptionId})`);
          }
        } catch (consumerErr) {
          console.error('[Stripe Webhook] Consumer subscription activation failed:', consumerErr);
        }
        // Consumer flow handled — fall through to res.json({ received: true }) below
        // by letting the rest of this branch (developer flow) be skipped.
      } else if (userId && apiKey) {
        // Idempotency: if this key is already on the target tier and bound to this same
        // subscription, the webhook is being retried — no-op so we don't re-send emails.
        const existingKey = await storage.getApiKeyByKey(apiKey);
        const newTierRaw = session.metadata?.newTier;
        const upgradedTier: 'data' | 'pro' = (newTierRaw === 'data' || newTierRaw === 'pro') ? newTierRaw : 'pro';
        const alreadyProcessed = existingKey?.stripeSubscriptionId === subscriptionId
          && existingKey?.tier === upgradedTier;

        if (alreadyProcessed) {
          console.log(`[Stripe Webhook] checkout.session.completed already processed for key ${apiKey} — skipping`);
        } else {
          await storage.upgradeApiKeyTier(apiKey, upgradedTier, subscriptionId);
          updateApiKeyTierInStore(apiKey, upgradedTier);

          // Store the per-sport restriction on the API key (null = all sports allowed)
          await storage.updateApiKeyAllowedSports(apiKey, allowedSports);
          updateApiKeyAllowedSportsInStore(apiKey, allowedSports);

          if (subscriptionId) {
            await storage.updateUser(userId, { stripeSubscriptionId: subscriptionId });

            // Pull the freshly created subscription so we can capture the trial_end timestamp.
            try {
              const sub: any = await stripe.subscriptions.retrieve(subscriptionId);
              const trialEndUnix: number | null = sub?.trial_end ?? null;
              if (trialEndUnix) {
                const trialEndsAt = new Date(trialEndUnix * 1000);
                await storage.updateApiKeyTrialEndsAt(apiKey, trialEndsAt);

                try {
                  const userRecord = await storage.getUser(userId);
                  if (userRecord?.email) {
                    const { sendApiTrialStartedEmail } = await import('./email-service');
                    await sendApiTrialStartedEmail(userRecord.email, userRecord.username || 'there', {
                      tier: upgradedTier,
                      planLabel: session.metadata?.planLabel || (upgradedTier === 'pro' ? 'Pro' : 'Data'),
                      priceLabel: session.metadata?.priceLabel || '',
                      trialEndsAt,
                    });
                  }
                } catch (emailErr) {
                  console.error('[Stripe Webhook] Trial-started email failed (non-fatal):', emailErr);
                }
              }
            } catch (subErr) {
              console.error('[Stripe Webhook] Could not retrieve subscription for trial info:', subErr);
            }
          }

          const sportsLabel = allowedSports ? allowedSports.join(', ') : 'all';
          console.log(`[Stripe Webhook] Upgraded key ${apiKey} to ${upgradedTier} for user ${userId} — sports: ${sportsLabel}`);
        }
      }
    }

    if (event.type === 'customer.subscription.updated') {
      const sub: any = event.data.object;
      const subscriptionId: string = sub.id;
      const status: string = sub.status;
      const trialEndUnix: number | null = sub.trial_end ?? null;
      const customerId: string | undefined = sub.customer;

      // ── Consumer Pro Researcher: gate by price ID (NOT by user.stripeSubscriptionId).
      // The price-id check is the only safe discriminator because both consumer and
      // developer flows write to users.stripeSubscriptionId, so a developer-sub event
      // could otherwise trip this branch and clobber consumer premium state.
      const subPriceId: string | undefined = sub.items?.data?.[0]?.price?.id;
      const isConsumerSub = !!subPriceId && PRO_RESEARCHER_PRICE_IDS.has(subPriceId);

      if (isConsumerSub && customerId) {
        try {
          const consumerUser = await storage.getUserByStripeCustomerId(customerId);
          if (consumerUser) {
            // Map Stripe subscription status onto our internal status.
            // active / trialing → premium. past_due → still premium (Stripe is retrying).
            // unpaid / canceled / incomplete_expired → downgrade to free.
            const dunningTerminal = status === 'unpaid' || status === 'canceled' || status === 'incomplete_expired';
            const newStatus = dunningTerminal ? 'free'
              : status === 'trialing' ? 'trialing'
              : (status === 'active' || status === 'past_due') ? 'active'
              : consumerUser.subscriptionStatus;

            if (newStatus !== consumerUser.subscriptionStatus) {
              await storage.updateUserSubscription(consumerUser.id, {
                subscriptionStatus: newStatus,
                subscriptionTier: dunningTerminal ? null : (consumerUser.subscriptionTier || 'pro_researcher'),
                subscriptionExpiresAt: null,
              });
              // On terminal transition, also clear the stored subscription id so
              // subsequent customer.subscription.deleted (which guards on status !== 'free')
              // doesn't end up as a permanent stale pointer.
              if (dunningTerminal && consumerUser.stripeSubscriptionId === subscriptionId) {
                await storage.updateStripeSubscriptionId(consumerUser.id, null);
              }
              console.log(`[Stripe Webhook] Consumer sub ${subscriptionId} → ${newStatus} (was ${consumerUser.subscriptionStatus})`);
            }
          }
        } catch (consumerErr) {
          console.error('[Stripe Webhook] Consumer subscription.updated handling failed:', consumerErr);
        }
      }

      const matchingKey = await findKeyBySubscription(subscriptionId);
      if (matchingKey) {
        const nowSec = Math.floor(Date.now() / 1000);
        const trialJustConverted = matchingKey.trialEndsAt
          && status === 'active'
          && (!trialEndUnix || trialEndUnix <= nowSec);

        // ── Trial converted to paid ─────────────────────────────
        if (trialJustConverted) {
          await storage.updateApiKeyTrialEndsAt(matchingKey.key, null);
          console.log(`[Stripe Webhook] Trial converted for key ${matchingKey.key}`);

          // Send conversion email — only fires when trialEndsAt was previously set, so
          // the natural state-check makes this idempotent on Stripe retries.
          if (matchingKey.userId) {
            try {
              const userRecord = await storage.getUser(matchingKey.userId);
              if (userRecord?.email) {
                const sportCount = matchingKey.allowedSports?.length ?? 7;
                const planLabel = sportCount === 1 ? '1 Sport' : sportCount <= 3 ? `${sportCount} Sports` : 'All 7 Sports';
                const priceLabel = sportCount === 1 ? '$19/mo' : sportCount <= 3 ? '$39/mo' : '$59/mo';
                const { sendApiTrialEndedEmail } = await import('./email-service');
                await sendApiTrialEndedEmail(userRecord.email, userRecord.username || 'there', {
                  converted: true,
                  planLabel,
                  priceLabel,
                });
              }
            } catch (emailErr) {
              console.error('[Stripe Webhook] Trial-converted email failed (non-fatal):', emailErr);
            }
          }
        }

        // ── Trial extended/changed by Stripe (rare, e.g. via dashboard) ─
        if (trialEndUnix && status === 'trialing') {
          const newEnd = new Date(trialEndUnix * 1000);
          if (!matchingKey.trialEndsAt || matchingKey.trialEndsAt.getTime() !== newEnd.getTime()) {
            await storage.updateApiKeyTrialEndsAt(matchingKey.key, newEnd);
          }
        }

        // ── Payment failure / dunning: downgrade once unpaid is reached ─
        // Stripe retries automatically through `past_due`; we only revoke when retries
        // are exhausted (`unpaid`) or Stripe gives up (`canceled` / `incomplete_expired`).
        const dunningTerminal = status === 'unpaid' || status === 'canceled' || status === 'incomplete_expired';
        if (dunningTerminal && matchingKey.tier !== 'free') {
          await storage.upgradeApiKeyTier(matchingKey.key, 'free');
          updateApiKeyTierInStore(matchingKey.key, 'free');
          await storage.updateApiKeyAllowedSports(matchingKey.key, null);
          updateApiKeyAllowedSportsInStore(matchingKey.key, null);
          await storage.updateApiKeyTrialEndsAt(matchingKey.key, null);
          console.log(`[Stripe Webhook] Subscription ${status} — downgraded key ${matchingKey.key} to free`);
        }
      }
    }

    if (event.type === 'customer.subscription.deleted') {
      const sub: any = event.data.object;
      const subscriptionId: string = sub.id;
      const customerId: string | undefined = sub.customer;

      // ── Consumer Pro Researcher: cancellation → downgrade to free ───────
      // Same price-id gate as subscription.updated above — never trust
      // user.stripeSubscriptionId alone, since the developer flow writes there too.
      const subPriceId: string | undefined = sub.items?.data?.[0]?.price?.id;
      const isConsumerSub = !!subPriceId && PRO_RESEARCHER_PRICE_IDS.has(subPriceId);

      if (isConsumerSub && customerId) {
        try {
          const consumerUser = await storage.getUserByStripeCustomerId(customerId);
          if (consumerUser && consumerUser.subscriptionStatus !== 'free') {
            await storage.updateUserSubscription(consumerUser.id, {
              subscriptionStatus: 'free',
              subscriptionTier: null,
              subscriptionExpiresAt: null,
            });
            // Only clear the stored subscription id if it still points at THIS sub —
            // if the user has since signed up for a different (e.g. developer) sub,
            // that one's id may already be stored and we mustn't wipe it.
            if (consumerUser.stripeSubscriptionId === subscriptionId) {
              await storage.updateStripeSubscriptionId(consumerUser.id, null);
            }
            console.log(`[Stripe Webhook] Consumer subscription cancelled — downgraded user ${consumerUser.id} to free`);
          }
        } catch (consumerErr) {
          console.error('[Stripe Webhook] Consumer subscription.deleted handling failed:', consumerErr);
        }
      }

      const matchingKey = await findKeyBySubscription(subscriptionId);
      if (matchingKey && matchingKey.tier !== 'free') {
        // Was the user mid-trial when this fired? Drives the email copy.
        const wasInTrial = !!matchingKey.trialEndsAt && matchingKey.trialEndsAt.getTime() > Date.now();

        await storage.upgradeApiKeyTier(matchingKey.key, 'free');
        updateApiKeyTierInStore(matchingKey.key, 'free');
        await storage.updateApiKeyAllowedSports(matchingKey.key, null);
        updateApiKeyAllowedSportsInStore(matchingKey.key, null);
        await storage.updateApiKeyTrialEndsAt(matchingKey.key, null);
        console.log(`[Stripe Webhook] Subscription cancelled — downgraded key ${matchingKey.key} to free`);

        if (matchingKey.userId && wasInTrial) {
          // Only send the "trial ended, $0 charged" email if the cancellation actually
          // happened mid-trial. Cancellations after the paid period don't get this email
          // because the wording would be inaccurate ("card was not charged").
          try {
            const userRecord = await storage.getUser(matchingKey.userId);
            if (userRecord?.email) {
              const { sendApiTrialEndedEmail } = await import('./email-service');
              await sendApiTrialEndedEmail(userRecord.email, userRecord.username || 'there', {
                converted: false,
                planLabel: 'Free',
                priceLabel: '$0',
              });
            }
          } catch (emailErr) {
            console.error('[Stripe Webhook] Trial-ended email failed (non-fatal):', emailErr);
          }
        }
      }
    }

    res.json({ received: true });
  } catch (err) {
    console.error('[Stripe Webhook] Error processing webhook:', err);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
}

// Export function to broadcast score updates via WebSocket
export function broadcastScoreUpdate(matchId: string) {
  if (wss) {
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({
          type: "score_update",
          data: { matchId },
        }));
      }
    });
  }
}
