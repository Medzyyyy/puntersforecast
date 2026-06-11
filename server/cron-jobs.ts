import cron from "node-cron";
import { storage } from "./storage";
import { db } from "./db";
import { pool } from "./db";
import { users, messages, matches, playerImpactJobs, teams, playerPropPredictions, scorePredictions, playerGameStats, spreadPredictions } from "@shared/schema";
import { eq, and, gte, lte, sql, isNull } from "drizzle-orm";
import { notifyMatchStart, notifyLineupChange, notifyPremiumOddsReady } from "./notifications";
import { getInjuriesForTeam } from "./services/espn-injuries";
import type { InjuryReport } from "./services/espn-injuries";
import { syncNBAMatches, syncEPLMatches, syncNFLMatches, syncMLBMatches, syncAFLMatches, syncNHLMatches, syncNRLMatches, updateLiveScores, fetchNBAPlayByPlay, fetchEPLPlayByPlay } from "./sports-api";
import { batchGeneratePredictions } from "./prediction-engine";
import type { InsertMatch, InsertPrediction, InsertDailyGold } from "@shared/schema";
import { computeDailyMetrics } from "./services/ml/metrics";
import { trainAndSaveIsotonic, countGradedSamples, clearCalibrationCache } from "./services/ml/calibration";
import { trainPropTipCalibration } from "./services/ml/prop-tip-calibration";
import { trainAllModels } from "./services/ml/trainer";
import { LEAGUE_ML_CONFIG } from "./services/ml/weight-manager";
import { computeAllTeamPatterns, computeTeamPatterns } from "./services/team-pattern-calculator";
import { fetchUpcomingMatchWeather, backfillHistoricalWeather } from "./services/weather-service";
import { getESPNOddsMap, lookupMoneyline } from "./services/espn-odds";
import { getAFLNRLOddsMap } from "./services/odds-api";
import { syncRostersAndInjuriesForSports } from "./services/roster-injury-sync";
import { generatePropProjectionsForSports } from "./services/prop-projector";
import { generatePropTipForMatch } from "./services/prop-selection-engine";
import {
  backfillPlayerStats,
  backfillNRLPlayerStats,
  backfillEPLPlayerStats,
  backfillNFLPlayerStats,
  backfillAFLPlayerStats,
  backfillMLBPlayerStats,
  backfillNHLPlayerStats,
} from "./services/player-stats-backfill";

// Module-level timestamp: tracks last time AFL team patterns were recomputed via
// sync-event trigger. Used to avoid redundant runs within the same hour.
let lastAFLPatternRun = 0;

// Helper function to get today's date in ET timezone for gold lottery
// Returns a normalized UTC date key based on ET's calendar date
export function getETDateKey(referenceDate?: Date): Date {
  const now = referenceDate || new Date();
  
  // Get date components in ET timezone (America/New_York)
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  
  const parts = formatter.formatToParts(now);
  const year = parseInt(parts.find(p => p.type === 'year')!.value);
  const month = parseInt(parts.find(p => p.type === 'month')!.value) - 1; // JS months are 0-indexed
  const day = parseInt(parts.find(p => p.type === 'day')!.value);
  
  // Return normalized UTC date using ET's calendar date
  return new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
}

function generateMockPrediction(matchId: string): InsertPrediction {
  const confidencePct = Math.floor(Math.random() * 30) + 55;
  const machinePick = Math.random() > 0.5 ? "HOME" : "AWAY";

  return {
    matchId,
    machinePick,
    confidencePct,
    analysisAt: new Date(),
    modelVersion: "v1.0-mock",
    rationaleBullets: [
      "Historical data suggests favorable outcome",
      "Recent form indicates strong momentum",
      "Head-to-head record supports this prediction",
      "Statistical analysis shows competitive advantage",
    ],
    sources: [
      { 
        title: "ESPN Game Preview", 
        url: "https://espn.com", 
        kind: "preview", 
        capturedAt: new Date().toISOString() 
      },
      { 
        title: "Sports Statistics", 
        url: "https://stats.com", 
        kind: "stats", 
        capturedAt: new Date().toISOString() 
      },
    ],
    contentHash: `mock-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
  };
}

export async function hourlyPredictionGeneration() {
  console.log("[CRON] Running hourly prediction generation");

  try {
    // Sync matches for past 7 days through +6 days (14 days total)
    // The 7-day lookback catches any LIVE matches that didn't transition to FINAL
    const now = new Date();
    const datesToSync: string[] = [];
    for (let i = -7; i <= 6; i++) {
      const d = new Date(now);
      d.setDate(d.getDate() + i);
      datesToSync.push(d.toISOString().split('T')[0].replace(/-/g, ''));
    }

    console.log("[CRON] Syncing match data from APIs for 8-day range...");
    await syncNBAMatches(datesToSync);
    await syncEPLMatches(datesToSync);
    await syncNFLMatches(datesToSync);
    await syncMLBMatches(datesToSync);
    // AFL sync fetches the entire current season from Squiggle (date params not needed)
    const aflFinalsBefore = (await db
      .select({ id: matches.id })
      .from(matches)
      .where(and(eq(matches.league, 'AFL'), eq(matches.status, 'FINAL'))))
      .length;
    await syncAFLMatches();
    // Sync-event trigger: if any AFL matches became FINAL during this sync cycle
    // and patterns haven't been recomputed in the last 6 hours, recompute now.
    const aflFinalsAfter = (await db
      .select({ id: matches.id })
      .from(matches)
      .where(and(eq(matches.league, 'AFL'), eq(matches.status, 'FINAL'))))
      .length;
    const AFL_PATTERN_COOLDOWN_MS = 6 * 60 * 60 * 1000;
    if (aflFinalsAfter > aflFinalsBefore && Date.now() - lastAFLPatternRun > AFL_PATTERN_COOLDOWN_MS) {
      console.log(`[CRON] AFL sync: ${aflFinalsAfter - aflFinalsBefore} new FINAL matches detected → triggering AFL pattern recompute`);
      refreshAFLTeamPatterns().then(() => { lastAFLPatternRun = Date.now(); }).catch(err => {
        console.error('[CRON] Post-sync AFL pattern refresh failed (non-fatal):', err);
      });
    }
    // Premium leagues
    await syncNHLMatches(datesToSync);
    await syncNRLMatches(datesToSync);

    // Find scheduled games within prediction window
    // Different windows per sport: NFL/AFL get extended windows (weekly schedule), NRL gets 72h, others get 36h
    const currentTime = now.getTime();
    const DEFAULT_WINDOW_HOURS = 36;  // 36h for MLB/NHL/EPL — covers full next-day slate so tomorrow's games are never empty
    const NBA_WINDOW_HOURS = 36;  // NBA can have rest days; generate 36h ahead so tomorrow's games are always ready
    const NFL_WINDOW_HOURS = 72;  // NFL games are sparse (Thu/Sun/Mon only)
    const AFL_WINDOW_HOURS = 168; // AFL rounds span Thu-Sun, next round always ~7 days away
    const NRL_WINDOW_HOURS = 72;  // NRL rounds span Thu-Sun
    
    const defaultWindowMs = DEFAULT_WINDOW_HOURS * 60 * 60 * 1000;
    const nbaWindowMs = NBA_WINDOW_HOURS * 60 * 60 * 1000;
    const nflWindowMs = NFL_WINDOW_HOURS * 60 * 60 * 1000;
    const aflWindowMs = AFL_WINDOW_HOURS * 60 * 60 * 1000;
    const nrlWindowMs = NRL_WINDOW_HOURS * 60 * 60 * 1000;

    const ACTIVE_LEAGUES = new Set(['NBA', 'EPL', 'NFL', 'MLB', 'AFL', 'NHL', 'NRL']);

    const scheduledMatches = await storage.getMatches();
    const matchesNeedingPredictions = scheduledMatches.filter(
      (match) => {
        if (match.status !== "SCHEDULED") return false;
        // Only predict matches for active leagues
        if (!ACTIVE_LEAGUES.has(match.league)) return false;
        const matchTime = new Date(match.startTime).getTime();
        const timeUntilMatch = matchTime - currentTime;
        
        // Use sport-appropriate prediction windows
        let windowMs = defaultWindowMs;
        if (match.league === 'NBA') windowMs = nbaWindowMs;
        if (match.league === 'NFL') windowMs = nflWindowMs;
        if (match.league === 'AFL') windowMs = aflWindowMs;
        if (match.league === 'NRL') windowMs = nrlWindowMs;
        
        // Only predict matches that:
        // 1. Haven't started yet (matchTime >= currentTime)
        // 2. Are within the prediction window for that sport
        return matchTime >= currentTime && timeUntilMatch <= windowMs;
      }
    );

    console.log(`[CRON] Found ${matchesNeedingPredictions.length} scheduled matches within prediction windows (AFL: ${AFL_WINDOW_HOURS}h, NFL/NRL: ${NFL_WINDOW_HOURS}h, NBA: ${NBA_WINDOW_HOURS}h, others: ${DEFAULT_WINDOW_HOURS}h)`);

    const matchIdsNeedingPredictions = [];
    
    for (const match of matchesNeedingPredictions) {
      const existingPrediction = await storage.getPredictionByMatchId(match.id);
      if (!existingPrediction) {
        matchIdsNeedingPredictions.push(match.id);
      }
    }
    
    // Log matches outside window (for visibility)
    const allScheduled = scheduledMatches.filter(m => m.status === "SCHEDULED");
    const outsideWindow = allScheduled.filter(match => {
      const matchTime = new Date(match.startTime).getTime();
      const timeUntilMatch = matchTime - currentTime;
      const windowMs = match.league === 'AFL' ? aflWindowMs : (match.league === 'NFL' || match.league === 'NRL' ? nflWindowMs : match.league === 'NBA' ? nbaWindowMs : defaultWindowMs);
      return matchTime >= currentTime && timeUntilMatch > windowMs;
    });
    
    if (outsideWindow.length > 0) {
      console.log(`[CRON] ⏳ ${outsideWindow.length} matches beyond their prediction windows`);
    }

    if (matchIdsNeedingPredictions.length > 0) {
      console.log(`[CRON] Generating AI predictions for ${matchIdsNeedingPredictions.length} matches using Groq...`);
      await batchGeneratePredictions(matchIdsNeedingPredictions);
    }

    console.log("[CRON] Hourly prediction generation complete");
  } catch (error) {
    console.error("[CRON] Error in hourly prediction generation:", error);
  }
}

/**
 * Safety net: guarantees every SCHEDULED match in an active league has a
 * prediction at least 12 hours before tip-off.
 *
 * Why: the hourly generator should have already populated this within its
 * 36h+ window, but if a cron cycle ever misfires, deploys restart, or the
 * AI provider stalls, games can otherwise slip into tip-off with no pick.
 * This runs every 5 min and immediately backfills anything missing inside
 * the 12h window. Logs LOUDLY when it has to act so we can audit lag.
 *
 * Idempotent: only generates when no prediction row exists for the match.
 */
let ensure12hLockUntil = 0;
async function ensurePredictionsWithin12h() {
  // In-process lock to prevent overlapping batches. Each match has a
  // ~3-min budget in batchGeneratePredictions; with the worst-case
  // backlog of ~10 matches we need a generous lease so a slow batch
  // doesn't get clobbered by the next 5-minute cron tick (which would
  // start a parallel batch from the front of the same queue and starve
  // matches at the back — exactly how the OKC Thunder game was being
  // skipped while MLB games hung up front).
  if (Date.now() < ensure12hLockUntil) {
    console.log(`[CRON] ensurePredictionsWithin12h: previous batch still running (lease ${Math.round((ensure12hLockUntil - Date.now()) / 1000)}s remaining) — skipping this tick`);
    return;
  }
  ensure12hLockUntil = Date.now() + 35 * 60 * 1000; // 35 min lease
  try {
    const ACTIVE_LEAGUES = new Set(['NBA', 'EPL', 'NFL', 'MLB', 'AFL', 'NHL', 'NRL']);
    const TARGET_LEAD_MS = 12 * 60 * 60 * 1000;
    const URGENT_LEAD_MS = 6 * 60 * 60 * 1000;
    const now = Date.now();

    const allMatches = await storage.getMatches();
    const due = allMatches.filter(m => {
      if (m.status !== 'SCHEDULED') return false;
      if (!ACTIVE_LEAGUES.has(m.league)) return false;
      const t = new Date(m.startTime).getTime() - now;
      return t > 0 && t <= TARGET_LEAD_MS;
    });

    if (due.length === 0) return;

    const missing: { id: string; league: string; hoursUntil: number }[] = [];
    for (const m of due) {
      const existing = await storage.getPredictionByMatchId(m.id);
      if (!existing) {
        missing.push({
          id: m.id,
          league: m.league,
          hoursUntil: (new Date(m.startTime).getTime() - now) / 3600000,
        });
      }
    }

    if (missing.length === 0) return;

    // Process in tip-off order — most-imminent matches first so a slow
    // game later in the queue can never starve an earlier kickoff.
    missing.sort((a, b) => a.hoursUntil - b.hoursUntil);

    const urgent = missing.filter(x => x.hoursUntil * 3600000 <= URGENT_LEAD_MS);
    const tag = urgent.length > 0 ? '🚨 URGENT' : '⚠️ BACKFILL';
    console.warn(
      `[CRON] ${tag} predictions-within-12h: ${missing.length} match(es) missing predictions ` +
      `(${urgent.length} within 6h). Processing in tip-off order: ` +
      missing.map(x => `${x.league}@${x.hoursUntil.toFixed(1)}h`).join(', ')
    );

    await batchGeneratePredictions(missing.map(x => x.id));
    console.log(`[CRON] ✅ predictions-within-12h: batch complete (${missing.length} match(es) attempted)`);
  } catch (error) {
    console.error('[CRON] Error in ensurePredictionsWithin12h:', error);
  } finally {
    ensure12hLockUntil = 0;
  }
}

/**
 * Refreshes stale predictions for games that are approaching tip-off.
 *
 * Why: Predictions are generated up to 36h ahead.  If a key player gets
 * injured (or ruled out via a late injury report) after the prediction was
 * made — OR if the prompt logic itself has been improved (e.g. a new
 * verified-player-pool was added for that league) — users would see
 * outdated analysis.  This job clears and regenerates the prediction once
 * the game is within 48h, but ONLY when no user picks have been submitted
 * yet — changing the machine's pick after users have already locked in an
 * AGREE/DISAGREE would be unfair.
 *
 * Rules:
 *  - Target: SCHEDULED matches starting within 48 h
 *  - Eligible: prediction was generated > 6 h ago AND community counter shows 0 picks
 *  - Action: delete old prediction → regenerate (picks up latest ESPN injury
 *    data and the latest prompt-template logic)
 */
async function refreshStalePredictions() {
  try {
    const now = Date.now();
    const REFRESH_WINDOW_MS = 48 * 60 * 60 * 1000;  // look at games within 48h
    const STALE_AFTER_MS   =  6 * 60 * 60 * 1000;  // prediction is "stale" after 6h

    const allMatches = await storage.getMatches();
    const candidates = allMatches.filter(m => {
      if (m.status !== 'SCHEDULED') return false;
      const timeUntil = new Date(m.startTime).getTime() - now;
      return timeUntil > 0 && timeUntil <= REFRESH_WINDOW_MS;
    });

    if (candidates.length === 0) return;

    const toRefresh: string[] = [];

    for (const match of candidates) {
      const prediction = await storage.getPredictionByMatchId(match.id);
      if (!prediction) continue; // no prediction yet — hourly generation will handle it

      const ageMs = now - new Date(prediction.createdAt).getTime();
      if (ageMs < STALE_AFTER_MS) continue; // prediction is fresh enough

      const counter = await storage.getCommunityCounter(match.id);
      const totalPicks = (counter?.agreeCount ?? 0) + (counter?.disagreeCount ?? 0);
      if (totalPicks > 0) continue; // picks already made — do not change the prediction

      toRefresh.push(match.id);
    }

    if (toRefresh.length === 0) return;

    console.log(`[CRON] Refreshing ${toRefresh.length} stale prediction(s) before tip-off...`);

    for (const matchId of toRefresh) {
      await storage.deletePrediction(matchId);
    }

    await batchGeneratePredictions(toRefresh);

    console.log(`[CRON] Prediction refresh complete for ${toRefresh.length} match(es)`);
  } catch (error) {
    console.error("[CRON] Error in refreshStalePredictions:", error);
  }
}

export async function dailyGoldSelection() {
  console.log("[CRON] Running daily gold lottery at 00:00 ET");

  try {
    const today = getETDateKey();
    const existingGold = await storage.getDailyGold(today);
    if (existingGold) {
      console.log("[CRON] Gold lottery already completed for today");
      return;
    }

    // Count total registered users
    const allUsers = await db.select({ id: users.id }).from(users);
    const userCount = allUsers.length;

    console.log(`[CRON] Total registered users: ${userCount}`);

    if (userCount < 100) {
      console.log("[CRON] Not enough users (need 100+). No gold lottery today.");
      return;
    }

    // Pick a random user
    const randomIndex = Math.floor(Math.random() * userCount);
    const winner = allUsers[randomIndex];

    const goldData: InsertDailyGold = {
      goldDate: today,
      winnerId: winner.id,
      claimed: false,
    };

    await storage.createDailyGold(goldData);
    console.log(`[CRON] 🎯 User ${winner.id} won today's gold lottery! (3 stars available on first prediction)`);
  } catch (error) {
    console.error("[CRON] Error in daily gold lottery:", error);
  }
}

async function goldAutoReveal() {
  console.log("[CRON] Gold auto-reveal at 18:00 UTC (now handled during selection)");
}

async function checkMatchStarts() {
  console.log("[CRON] Checking for matches starting soon");

  try {
    const now = new Date();
    const in15Minutes = new Date(now.getTime() + 15 * 60 * 1000);
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000); // Check games that started up to 1 hour ago

    const matches = await storage.getMatches();
    
    // Find matches starting in the next 15 minutes OR that started in the last hour but are still SCHEDULED
    const matchesNeedingUpdate = matches.filter(
      (match) =>
        match.status === "SCHEDULED" && (
          // Starting in the next 15 minutes
          (match.startTime >= now && match.startTime <= in15Minutes) ||
          // OR already started (within last hour) but still marked SCHEDULED (missed window)
          (match.startTime >= oneHourAgo && match.startTime < now)
        )
    );

    for (const match of matchesNeedingUpdate) {
      const alreadyStarted = match.startTime < now;
      await storage.updateMatch(match.id, { status: "LIVE" });
      
      // Only send notifications for matches that haven't started yet
      if (!alreadyStarted) {
        await notifyMatchStart(match.id);
        console.log(`[CRON] Match ${match.id} starting soon, sent notifications`);
      } else {
        console.log(`[CRON] Match ${match.id} already started (missed detection window), marked LIVE without notifications`);
      }
    }

    if (matchesNeedingUpdate.length === 0) {
      console.log("[CRON] No matches need status updates");
    }
  } catch (error) {
    console.error("[CRON] Error checking match starts:", error);
  }
}

async function updatePlayByPlay() {
  console.log("[CRON] Updating play-by-play events for live matches");

  try {
    const matches = await storage.getMatches();
    const liveMatches = matches.filter(match => match.status === "LIVE" && match.externalId);

    for (const match of liveMatches) {
      try {
        let events = [];
        
        if (match.league === "NBA") {
          events = await fetchNBAPlayByPlay(match.externalId!);
        } else if (match.league === "EPL") {
          events = await fetchEPLPlayByPlay(match.id); // Pass match ID to look up API-Sports fixture ID
        }

        const existingEvents = await storage.getPlayByPlayEvents(match.id);
        let insertedCount = 0;

        for (const event of events) {
          const isDuplicate = event.espnId 
            ? existingEvents.some(e => e.espnId === event.espnId)
            : existingEvents.some(e => e.description === event.description && e.clock === event.clock);

          if (!isDuplicate) {
            await storage.createPlayByPlayEvent({
              matchId: match.id,
              ...event,
            });
            insertedCount++;
          }
        }

        if (insertedCount > 0) {
          console.log(`[CRON] Inserted ${insertedCount} new play-by-play events for match ${match.id} (${events.length} total fetched)`);
        }
      } catch (error) {
        console.error(`[CRON] Error updating play-by-play for match ${match.id}:`, error);
      }
    }
  } catch (error) {
    console.error("[CRON] Error in play-by-play update:", error);
  }
}

// ESPN summary URL per league (used for score backfill of FINAL 0-0 matches)
// NHL and NRL are handled separately via their respective official APIs
const ESPN_SUMMARY_URL_MAP: Record<string, string> = {
  NBA: 'basketball/nba',
  MLB: 'baseball/mlb',
  NFL: 'football/nfl',
  EPL: 'soccer/eng.1',
};
const ESPN_SUMMARY_BASE = 'https://site.api.espn.com/apis/site/v2/sports';

async function backfillMissingScores(finalMatches: Awaited<ReturnType<typeof storage.getMatches>>): Promise<number> {
  // Attempt backfill for FINAL 0-0 matches within a sport-specific window.
  // MLB has many games per day so we use a longer 30-day window to recover
  // scores that were missed during server restarts or API outages.
  // All other sports use a 7-day window (up from the original 3 days).
  const cutoff7d  = Date.now() - 7  * 24 * 60 * 60 * 1000;
  const cutoff30d = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const zeroScoreMatches = finalMatches.filter(
    m => (m.scoreHome ?? 0) === 0 && (m.scoreAway ?? 0) === 0
      && m.externalId
      && (m.league in ESPN_SUMMARY_URL_MAP || m.league === 'NHL' || m.league === 'NRL' || m.league === 'AFL')
      && new Date(m.startTime).getTime() >= (m.league === 'MLB' ? cutoff30d : cutoff7d)
  );

  let backfilled = 0;
  for (const match of zeroScoreMatches) {
    try {
      // NHL uses official NHL gamecenter boxscore API
      if (match.league === 'NHL') {
        const { fetchNHLBoxscore } = await import('./services/nhl-api');
        const boxscore = await fetchNHLBoxscore(match.externalId!);
        if (!boxscore) continue;
        const homeScore = boxscore.homeTeam.score;
        const awayScore = boxscore.awayTeam.score;
        if (homeScore === 0 && awayScore === 0) continue;
        await storage.updateMatch(match.id, { scoreHome: homeScore, scoreAway: awayScore });
        backfilled++;
        continue;
      }

      // NRL uses the official NRL draw API
      if (match.league === 'NRL') {
        const { fetchNRLMatchScore } = await import('./services/nrl-api');
        const fixture = await fetchNRLMatchScore(match.externalId!);
        if (!fixture) continue;
        const homeScore = fixture.homeTeam.score ?? 0;
        const awayScore = fixture.awayTeam.score ?? 0;
        if (homeScore === 0 && awayScore === 0) continue;
        await storage.updateMatch(match.id, { scoreHome: homeScore, scoreAway: awayScore });
        backfilled++;
        continue;
      }

      // AFL uses the official AFL API
      if (match.league === 'AFL') {
        const { fetchAFLMatchScore } = await import('./services/afl-api');
        const aflMatch = await fetchAFLMatchScore(match.externalId!);
        if (!aflMatch) continue;
        const homeScore = aflMatch.home.score?.totalScore ?? 0;
        const awayScore = aflMatch.away.score?.totalScore ?? 0;
        if (homeScore === 0 && awayScore === 0) continue;
        await storage.updateMatch(match.id, { scoreHome: homeScore, scoreAway: awayScore });
        backfilled++;
        continue;
      }

      // All other leagues use ESPN summary endpoint
      const slug = ESPN_SUMMARY_URL_MAP[match.league];
      if (!slug) continue;
      // Strip any sport prefix (e.g. "mlb-824939" → "824939") to get the bare ESPN event ID
      const eventId = match.externalId!.replace(/^[a-z]+-/, '');
      const url = `${ESPN_SUMMARY_BASE}/${slug}/summary?event=${eventId}`;
      const resp = await fetch(url);
      if (!resp.ok) continue;
      const data = await resp.json() as any;
      const competition = data.header?.competitions?.[0];
      if (!competition) continue;
      const home = competition.competitors?.find((c: any) => c.homeAway === 'home');
      const away = competition.competitors?.find((c: any) => c.homeAway === 'away');
      const homeScore = parseInt(home?.score ?? '0') || 0;
      const awayScore = parseInt(away?.score ?? '0') || 0;
      // Soccer (EPL) 0-0 is a valid result — allow it through.
      // For other sports (NBA/MLB/NFL) 0-0 always means data not yet available.
      const isSoccer = match.league === 'EPL';
      if (!isSoccer && homeScore === 0 && awayScore === 0) continue;
      await storage.updateMatch(match.id, {
        scoreHome: homeScore,
        scoreAway: awayScore,
      });
      backfilled++;
    } catch {
      // silently skip if summary fetch fails
    }
  }
  if (backfilled > 0) {
    console.log(`[CRON] Backfilled scores for ${backfilled} FINAL 0-0 matches`);
  }
  return backfilled;
}

async function gradeUngradedMatches() {
  console.log("[CRON] Checking for ungraded FINAL matches");

  try {
    const { autoGradeMatch } = await import('./sports-api');
    
    // Find all FINAL matches
    const allMatches = await storage.getMatches();
    const finalMatches = allMatches.filter(m => m.status === 'FINAL');

    // First: backfill scores for FINAL matches stuck at 0-0
    await backfillMissingScores(finalMatches);
    
    let gradedCount = 0;
    
    for (const match of finalMatches) {
      const existingGrading = await storage.getGradingByMatchId(match.id);
      if (!existingGrading) {
        const prediction = await storage.getPredictionByMatchId(match.id);
        if (!prediction) {
          continue;
        }
        console.log(`[CRON] Found ungraded FINAL match: ${match.id} - Triggering auto-grade`);
        await autoGradeMatch(match.id);
        gradedCount++;
      }
    }
    
    if (gradedCount > 0) {
      console.log(`[CRON] Graded ${gradedCount} previously ungraded FINAL matches`);
    } else {
      console.log("[CRON] No ungraded FINAL matches found");
    }

    // Create player impact jobs for FINAL non-NBA matches (idempotent)
    const NON_NBA_LEAGUES = ['EPL', 'AFL', 'NFL', 'MLB'];
    const nonNbaFinal = finalMatches.filter(m => NON_NBA_LEAGUES.includes(m.league));
    let jobsCreated = 0;
    for (const match of nonNbaFinal) {
      for (const teamId of [match.homeTeamId, match.awayTeamId]) {
        try {
          const result = await db.insert(playerImpactJobs).values({
            matchId: match.id,
            teamId,
            league: match.league,
            status: 'PENDING',
          }).onConflictDoNothing().returning({ id: playerImpactJobs.id });
          if (result.length > 0) jobsCreated++;
        } catch (jobErr) {
          console.error(`[CRON] Failed to create player-impact job for match ${match.id} team ${teamId}:`, jobErr);
        }
      }
    }
    if (jobsCreated > 0) {
      console.log(`[CRON] Created ${jobsCreated} new player-impact job(s) for FINAL non-NBA matches`);
    }
  } catch (error) {
    console.error("[CRON] Error grading ungraded matches:", error);
  }
}

// Tolerance per prop type (|error| <= threshold → was_correct = true)
const PROP_TOLERANCE: Record<string, number> = {
  points: 4.0,
  rebounds: 2.5,
  assists: 2.0,
  threes: 1.5,
};
const DEFAULT_PROP_TOLERANCE = 3.0;

/**
 * Grades all ungraded player_prop_predictions and score_predictions for FINAL NBA matches.
 * Uses already-stored player_game_stats and match.scoreHome/scoreAway — no new API calls.
 * Runs every 10 minutes. Fully mechanical: no human involvement, no cherry-picking.
 */
async function gradeNBAPropAndScorePredictions() {
  try {
    // ── Player prop predictions ─────────────────────────────────────────
    const ungradedProps = await db
      .select()
      .from(playerPropPredictions)
      .where(and(
        isNull(playerPropPredictions.gradedAt),
        eq(playerPropPredictions.league, "NBA"),
      ));

    let propGraded = 0;
    for (const pred of ungradedProps) {
      // Only grade if the match is FINAL
      const [match] = await db
        .select({ status: matches.status })
        .from(matches)
        .where(eq(matches.id, pred.matchId))
        .limit(1);

      if (!match || match.status !== "FINAL") continue;

      // Look up the actual stat from player_game_stats
      const [statRow] = await db
        .select()
        .from(playerGameStats)
        .where(and(
          eq(playerGameStats.matchId, pred.matchId),
          eq(playerGameStats.playerName, pred.playerName),
        ))
        .limit(1);

      if (!statRow) continue; // Stats not yet saved — retry next run

      // Map prop_type to the actual stat column
      let actualValue: number | null = null;
      if (pred.propType === "points")   actualValue = statRow.points ?? null;
      if (pred.propType === "rebounds") actualValue = statRow.rebounds ?? null;
      if (pred.propType === "assists")  actualValue = statRow.assists ?? null;
      if (pred.propType === "threes")   actualValue = statRow.threePointersMade ?? null;
      if (pred.propType === "steals")   actualValue = statRow.steals ?? null;
      if (pred.propType === "blocks")   actualValue = statRow.blocks ?? null;

      if (actualValue === null) continue; // Stat not available for this prop type

      const errorMargin = actualValue - pred.predictedValue;
      const tolerance = PROP_TOLERANCE[pred.propType] ?? DEFAULT_PROP_TOLERANCE;
      const wasCorrect = Math.abs(errorMargin) <= tolerance;

      await db
        .update(playerPropPredictions)
        .set({
          actualValue,
          errorMargin,
          wasCorrect,
          gradedAt: new Date(),
        })
        .where(eq(playerPropPredictions.id, pred.id));

      propGraded++;
    }

    // ── Score predictions ───────────────────────────────────────────────
    const ungradedScores = await db
      .select()
      .from(scorePredictions)
      .where(and(
        isNull(scorePredictions.gradedAt),
        eq(scorePredictions.league, "NBA"),
      ));

    let scoreGraded = 0;
    for (const pred of ungradedScores) {
      const [match] = await db
        .select({
          status: matches.status,
          scoreHome: matches.scoreHome,
          scoreAway: matches.scoreAway,
        })
        .from(matches)
        .where(eq(matches.id, pred.matchId))
        .limit(1);

      if (!match || match.status !== "FINAL") continue;
      if (match.scoreHome == null || match.scoreAway == null) continue;

      const actualHomeScore = match.scoreHome;
      const actualAwayScore = match.scoreAway;
      const actualTotal = actualHomeScore + actualAwayScore;

      await db
        .update(scorePredictions)
        .set({
          actualHomeScore,
          actualAwayScore,
          actualTotal,
          homeError: actualHomeScore - pred.predictedHomeScore,
          awayError: actualAwayScore - pred.predictedAwayScore,
          totalError: actualTotal - pred.predictedTotal,
          gradedAt: new Date(),
        })
        .where(eq(scorePredictions.id, pred.id));

      scoreGraded++;
    }

    if (propGraded > 0 || scoreGraded > 0) {
      console.log(`[CRON] Prop+score grading: ${propGraded} props graded, ${scoreGraded} score predictions graded`);
    }
  } catch (err: unknown) {
    console.error("[CRON] gradeNBAPropAndScorePredictions error:", err instanceof Error ? err.message : err);
  }
}

async function matchChatCleanup() {
  console.log("[CRON] Running match chat cleanup (1 hour after game ends)");

  try {
    // Find all FINAL matches
    const allMatches = await storage.getMatches();
    const finalMatches = allMatches.filter(m => m.status === 'FINAL');
    
    let totalDeleted = 0;
    let totalCleared = 0;
    
    for (const match of finalMatches) {
      // Check if game ended more than 1 hour ago
      const now = new Date();
      const matchEndTime = new Date(match.startTime);
      // Assume game duration: NBA = 3 hours, EPL = 2 hours
      const gameDuration = match.league === 'NBA' ? 3 : 2;
      matchEndTime.setHours(matchEndTime.getHours() + gameDuration);
      
      const oneHourAfterEnd = new Date(matchEndTime);
      oneHourAfterEnd.setHours(oneHourAfterEnd.getHours() + 1);
      
      if (now >= oneHourAfterEnd && match.roomThreadId) {
        // Delete messages for this specific match thread
        const result = await db.delete(messages)
          .where(eq(messages.threadId, match.roomThreadId))
          .returning();
        
        if (result.length > 0) {
          console.log(`[CRON] Deleted ${result.length} messages for match ${match.id} (ended ${oneHourAfterEnd.toISOString()})`);
          totalDeleted += result.length;
        }
        
        // Clear thread reference from match
        await db.update(matches)
          .set({ roomThreadId: null })
          .where(eq(matches.id, match.id));
        totalCleared++;
      }
    }
    
    if (totalDeleted > 0) {
      console.log(`[CRON] Total: Deleted ${totalDeleted} messages from ${totalCleared} match threads`);
    }
  } catch (error) {
    console.error("[CRON] Error in match chat cleanup:", error);
  }
}

async function captureWeeklyWinner() {
  try {
    console.log("[CRON] Capturing weekly winner...");
    
    const { start, end } = storage.getCurrentWeekBoundaries();
    
    // Check if we already have a winner for this week
    const existingWinner = await storage.getWeeklyWinnerByWeek(end);
    if (existingWinner) {
      console.log("[CRON] Weekly winner already captured for this week");
      return;
    }
    
    // Get weekly leaderboard (top player by stars)
    const leaderboard = await storage.getLeaderboard("weekly", "stars");
    
    if (!leaderboard || leaderboard.length === 0) {
      console.log("[CRON] No players on weekly leaderboard - skipping winner capture");
      return;
    }
    
    const winner = leaderboard[0];
    
    // Clear previous weekly champion badge (set all to false)
    await db.update(users).set({ currentWeeklyChampion: false });
    
    // Set new weekly champion badge
    await db.update(users)
      .set({ currentWeeklyChampion: true })
      .where(eq(users.id, winner.userId));
    
    // Store the winner permanently
    await storage.createWeeklyWinner({
      weekStartDate: start,
      weekEndDate: end,
      userId: winner.userId,
      username: winner.username,
      stars: winner.stars || 0,
      rank: winner.rank,
      prizeAmount: null, // No cash prize - trophy badge only
    });

    // Notify the winner with an in-app notification
    try {
      await storage.createNotification({
        userId: winner.userId,
        type: 'weekly_champion',
        title: 'Weekly Champion!',
        message: `Congratulations ${winner.username}! You are this week's PuntersForecast champion with ${winner.stars} stars. Your trophy badge has been awarded!`,
        isRead: false,
      });
      console.log(`[CRON] Winner notification sent to ${winner.username}`);
    } catch (notifError) {
      console.error("[CRON] Failed to send winner notification:", notifError);
    }
    
    console.log(`[CRON] Weekly winner captured: ${winner.username} with ${winner.stars} stars (Trophy badge awarded)`);
  } catch (error) {
    console.error("[CRON] Error capturing weekly winner:", error);
  }
}

async function captureMonthlyWinner() {
  try {
    console.log("[CRON] Checking if this is the last day of the month...");
    
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    
    const parts = formatter.formatToParts(now);
    const currentYear = parseInt(parts.find(p => p.type === 'year')!.value);
    const currentMonth = parseInt(parts.find(p => p.type === 'month')!.value) - 1;
    const currentDay = parseInt(parts.find(p => p.type === 'day')!.value);
    
    const lastDayOfMonth = new Date(Date.UTC(currentYear, currentMonth + 1, 0)).getUTCDate();
    
    if (currentDay !== lastDayOfMonth) {
      console.log(`[CRON] Not the last day of month (${currentDay}/${lastDayOfMonth}), skipping monthly winner capture`);
      return;
    }
    
    console.log("[CRON] Last day of month confirmed, capturing monthly winner...");
    
    const { start, end } = storage.getCurrentMonthBoundaries();
    
    // Check if we already have a winner for this month
    const existingWinner = await storage.getMonthlyWinnerByMonth(end);
    if (existingWinner) {
      console.log("[CRON] Monthly winner already captured for this month");
      return;
    }
    
    // Get monthly leaderboard by aggregating stars from pointsLedger
    const { pointsLedger, users } = await import("@shared/schema");
    const { sql, gte, lte, and, desc, eq } = await import("drizzle-orm");
    
    const leaderboard = await db
      .select({
        userId: pointsLedger.userId,
        username: users.username,
        rank: users.rank,
        stars: sql<number>`SUM(${pointsLedger.delta})`.as("stars"),
      })
      .from(pointsLedger)
      .innerJoin(users, eq(pointsLedger.userId, users.id))
      .where(and(gte(pointsLedger.createdAt, start), lte(pointsLedger.createdAt, end)))
      .groupBy(pointsLedger.userId, users.username, users.rank)
      .orderBy(desc(sql`SUM(${pointsLedger.delta})`))
      .limit(1);
    
    if (!leaderboard || leaderboard.length === 0) {
      console.log("[CRON] No players on monthly leaderboard - skipping winner capture");
      return;
    }
    
    const winner = leaderboard[0];
    
    // Clear previous monthly champion badge (set all to false)
    await db.update(users).set({ currentMonthlyChampion: false });
    
    // Set new monthly champion badge
    await db.update(users)
      .set({ currentMonthlyChampion: true })
      .where(eq(users.id, winner.userId));
    
    // Store the winner permanently
    await storage.createMonthlyWinner({
      monthStartDate: start,
      monthEndDate: end,
      userId: winner.userId,
      username: winner.username || "Unknown",
      stars: winner.stars || 0,
      rank: winner.rank,
      prizeAmount: null, // No cash prize - crown badge only
    });

    // Notify the winner with an in-app notification
    try {
      await storage.createNotification({
        userId: winner.userId,
        type: 'monthly_champion',
        title: 'Monthly Champion!',
        message: `Congratulations ${winner.username || "Champion"}! You are this month's PuntersForecast champion with ${winner.stars} stars. Your crown badge has been awarded!`,
        isRead: false,
      });
      console.log(`[CRON] Monthly winner notification sent to ${winner.username}`);
    } catch (notifError) {
      console.error("[CRON] Failed to send monthly winner notification:", notifError);
    }
    
    console.log(`[CRON] Monthly winner captured: ${winner.username} with ${winner.stars} stars (Crown badge awarded)`);
  } catch (error) {
    console.error("[CRON] Error capturing monthly winner:", error);
  }
}

async function runScoreProjectionBiasAndMetrics() {
  console.log("[CRON] Running nightly score projection bias computation and daily metrics");
  try {
    const { computeTeamScoreBias, populateDailyScoreProjectionMetrics } = await import('./services/spread-prediction-service');
    await computeTeamScoreBias();
    await populateDailyScoreProjectionMetrics();
    console.log("[CRON] Score projection bias and metrics complete");
  } catch (error) {
    console.error("[CRON] Error in score projection bias/metrics job:", error);
  }
}

async function runMLMetricsAndCalibration() {
  console.log("[CRON] Running ML metrics computation and calibration training");
  
  try {
    // Compute daily metrics for yesterday (when all games should be graded)
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const dateISO = yesterday.toISOString().split('T')[0]; // YYYY-MM-DD
    
    // Extract season from date
    const year = yesterday.getFullYear();
    const month = yesterday.getMonth() + 1;
    const season = month >= 8 ? `${year}-${(year + 1) % 100}` : `${year - 1}-${year % 100}`;
    
    const modelVersion = "v2.0"; // Current model version
    
    // Compute and store daily metrics (Brier Score, Log Loss)
    await computeDailyMetrics(modelVersion, season, dateISO);

    // Calibration pools predictions from all leagues, so use the smallest
    // per-league minCalibrationSamples as the combined threshold. This lets
    // calibration activate as soon as the cross-league pool is meaningful
    // for every sport — not just NBA. Defaults to 80 if config is missing.
    const minCalibSamples = Math.min(
      ...Object.values(LEAGUE_ML_CONFIG).map(c => c.minCalibrationSamples)
    );
    
    const trained = await trainAndSaveIsotonic(modelVersion, season, minCalibSamples);
    if (trained) {
      console.log(`[CRON] Successfully trained global calibration model for ${season}`);
    } else {
      console.log(`[CRON] Insufficient data for v2.0 global calibration training (need ${minCalibSamples}+ samples)`);
    }

    // Train v3.0-analytics (ELO-derived) isotonic calibration — lower threshold since it's newer
    const trainedAnalytics = await trainAndSaveIsotonic("v3.0-analytics", season, 30);
    if (trainedAnalytics) {
      console.log(`[CRON] Successfully trained v3.0-analytics calibration model for ${season}`);
    } else {
      console.log(`[CRON] Insufficient data for v3.0-analytics calibration (need 30+ samples)`);
    }

    // Per-league calibration: train a league-specific PAV curve for any league
    // that has accumulated ≥200 graded predictions. Fall back to global curve otherwise.
    const PER_LEAGUE_MIN_SAMPLES = 200;
    const leagueCalibResults: string[] = [];
    for (const lg of STATS_LEAGUES) {
      const sampleCount = await countGradedSamples(modelVersion, season, lg);
      if (sampleCount >= PER_LEAGUE_MIN_SAMPLES) {
        const lgTrained = await trainAndSaveIsotonic(modelVersion, season, PER_LEAGUE_MIN_SAMPLES, lg);
        if (lgTrained) {
          leagueCalibResults.push(`${lg}: league-specific (${sampleCount} samples)`);
        } else {
          leagueCalibResults.push(`${lg}: failed (${sampleCount} samples)`);
        }
      } else {
        leagueCalibResults.push(`${lg}: global fallback (${sampleCount}/${PER_LEAGUE_MIN_SAMPLES} samples)`);
      }
    }
    console.log(`[CRON] Per-league calibration: ${leagueCalibResults.join(' | ')}`);

    // Clear the in-memory cache so next prediction picks up freshly trained curves
    clearCalibrationCache();
    
    console.log(`[CRON] ML metrics and calibration complete for ${dateISO}`);
  } catch (error) {
    console.error("[CRON] Error in ML metrics computation:", error);
  }
}

async function runModelTraining() {
  console.log("[CRON] ═══════════════════════════════════════════════");
  console.log("[CRON] Running daily model weight training");
  console.log("[CRON] ═══════════════════════════════════════════════");
  
  try {
    await trainAllModels();
  } catch (error) {
    console.error("[CRON] Error in model training:", error);
  }
}

/**
 * INTRA-DAY LEARNING CYCLE
 * ────────────────────────────────────────────────────────────────────
 * Runs the full pattern-recognition + self-improvement pipeline a
 * SECOND time each day so the model adapts twice as fast.
 *
 * The original loop runs overnight (02:00→05:00 UTC). It learns from
 * yesterday's results and powers today's morning predictions.
 *
 * This intra-day cycle runs at 14:00 UTC (≈10am ET / 4pm CET / midnight
 * AEDT) — AFTER the previous evening's NBA / NHL / MLB / EPL / AFL
 * results are graded — so the patterns extracted from those results
 * influence predictions generated for the upcoming evening's slate
 * (instead of waiting another 12+ hours).
 *
 * Pipeline (sequential, fail-safe — each step is independently caught):
 *   1. Score-bias recompute  → updates per-team directional offsets
 *   2. Calibration retrain   → refits isotonic curves on fresh samples
 *   3. Team pattern recompute→ refreshes ATS / hot-player / injury edges
 *   4. Model weight training → re-fits logistic regression coefficients
 */
async function runIntradayLearningCycle() {
  console.log("[CRON] ═══════════════════════════════════════════════");
  console.log("[CRON] INTRA-DAY LEARNING CYCLE — pattern recognition");
  console.log("[CRON] ═══════════════════════════════════════════════");
  const t0 = Date.now();

  try {
    await runScoreProjectionBiasAndMetrics();
  } catch (err) {
    console.error("[CRON] Intra-day: score-bias step failed:", err);
  }

  try {
    await runMLMetricsAndCalibration();
  } catch (err) {
    console.error("[CRON] Intra-day: calibration step failed:", err);
  }

  try {
    console.log("[CRON] Intra-day: recomputing team betting patterns...");
    await computeAllTeamPatterns();
  } catch (err) {
    console.error("[CRON] Intra-day: team-pattern step failed:", err);
  }

  try {
    await trainAllModels();
  } catch (err) {
    console.error("[CRON] Intra-day: trainer step failed:", err);
  }

  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`[CRON] Intra-day learning cycle complete in ${elapsed}s`);
}

async function runDailyEloUpdate() {
  console.log("[CRON] Running daily Elo rating updates");
  
  try {
    const { 
      getCurrentElo, 
      updateEloRatings, 
      saveEloSnapshot,
      getSeasonFromDate,
      formatDate
    } = await import("./services/ml/elo-engine");
    
    // Get all completed matches from the previous day
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = formatDate(yesterday);
    
    const allMatches = await storage.getMatches();
    const completedMatches = allMatches.filter(match => {
      const matchDateStr = formatDate(new Date(match.startTime));
      return matchDateStr === yesterdayStr && match.status === "FINAL";
    });
    
    console.log(`[CRON] Found ${completedMatches.length} completed matches from ${yesterdayStr}`);
    
    // Group matches by team to process in order and track games played
    const teamGamesCount: Record<string, number> = {};
    
    for (const match of completedMatches) {
      try {
        // Get current Elo ratings for both teams
        const homeElo = await getCurrentElo(match.homeTeamId, yesterdayStr);
        const awayElo = await getCurrentElo(match.awayTeamId, yesterdayStr);
        
        console.log(`[CRON] Processing match: ${match.homeTeamId} (${homeElo}) vs ${match.awayTeamId} (${awayElo})`);
        
        // Determine winner
        const isDraw = match.scoreHome === match.scoreAway;
        const homeWon = match.scoreHome! > match.scoreAway!;
        
        // Update Elo ratings
        // Pass winner first, loser second, and indicate if winner was home team
        let newHomeElo: number, newAwayElo: number;
        
        if (isDraw) {
          [newHomeElo, newAwayElo] = updateEloRatings(
            homeElo,
            awayElo,
            true, // Home team position
            match.league,
            true // Is draw
          );
        } else if (homeWon) {
          [newHomeElo, newAwayElo] = updateEloRatings(
            homeElo, // Winner Elo
            awayElo, // Loser Elo
            true, // Winner is home team
            match.league,
            false // Not a draw
          );
        } else {
          // Away won
          [newAwayElo, newHomeElo] = updateEloRatings(
            awayElo, // Winner Elo
            homeElo, // Loser Elo
            false, // Winner is NOT home team (away team)
            match.league,
            false // Not a draw
          );
        }
        
        // Track games played
        teamGamesCount[match.homeTeamId] = (teamGamesCount[match.homeTeamId] || 0) + 1;
        teamGamesCount[match.awayTeamId] = (teamGamesCount[match.awayTeamId] || 0) + 1;
        
        const season = getSeasonFromDate(new Date(match.startTime));
        
        // Save snapshots for both teams (always save updated ratings)
        await saveEloSnapshot(
          match.homeTeamId,
          yesterdayStr,
          season,
          homeElo, // Pre-game Elo
          newHomeElo, // Post-game Elo (always updated)
          teamGamesCount[match.homeTeamId]
        );
        
        await saveEloSnapshot(
          match.awayTeamId,
          yesterdayStr,
          season,
          awayElo, // Pre-game Elo
          newAwayElo, // Post-game Elo (always updated)
          teamGamesCount[match.awayTeamId]
        );
        
        console.log(`[CRON] ✅ Updated Elo: ${match.homeTeamId} ${homeElo}→${newHomeElo}, ${match.awayTeamId} ${awayElo}→${newAwayElo}`);
      } catch (error) {
        console.error(`[CRON] Error updating Elo for match ${match.id}:`, error);
      }
    }
    
    console.log("[CRON] ✅ Daily Elo updates completed");
  } catch (error) {
    console.error("[CRON] Error in Elo update job:", error);
  }
}


/**
 * Nightly freeze job - compute and snapshot rank-based multipliers
 * Phase 1 (<25 users): Step function (1.0x/1.15x/1.30x)
 * Phase 2 (25+ users): Percentile-based linear decay (1.0x-1.5x)
 * Runs at 00:05 ET every night
 */
export async function nightlyMultiplierFreeze() {
  console.log("[CRON] Starting nightly multiplier freeze at 00:05 ET");
  
  try {
    const { calculateRankMultiplier } = await import("./rank-system");
    const { userPeriodMultipliers, picks } = await import("@shared/schema");
    const { sql, desc, and, gte } = await import("drizzle-orm");
    
    // Get current ET date
    const now = new Date();
    const etDate = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));
    etDate.setHours(0, 0, 0, 0);
    
    // Minimum picks required to qualify for multipliers
    const MIN_WEEKLY_PICKS = 5;
    const MIN_MONTHLY_PICKS = 15;
    
    // Calculate week start (Sunday at midnight ET)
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
    
    const weekdayMap: { [key: string]: number } = {
      'Sun': 0, 'Mon': 1, 'Tue': 2, 'Wed': 3, 'Thu': 4, 'Fri': 5, 'Sat': 6
    };
    const daysSinceSunday = weekdayMap[weekday];
    
    const weekStart = new Date(Date.UTC(year, month, day - daysSinceSunday, 0, 0, 0, 0));
    
    const monthStart = new Date(etDate.getFullYear(), etDate.getMonth(), 1);
    monthStart.setHours(0, 0, 0, 0);
    
    // Fetch all users with their pick counts for weekly/monthly periods
    console.log("[CRON] Computing weekly multipliers with pick count gating...");
    const weeklyData = await db
      .select({
        userId: users.id,
        stars: users.stars,
        pickCount: sql<number>`(SELECT COUNT(*) FROM picks WHERE picks.user_id = users.id AND picks.created_at >= ${weekStart})`,
      })
      .from(users)
      .orderBy(desc(users.stars))
      .execute();
    
    // Phase 2: Count qualified users for percentile calculation
    const weeklyQualified = weeklyData.filter(u => u.pickCount >= MIN_WEEKLY_PICKS);
    const totalWeeklyUsers = weeklyQualified.length;
    
    console.log(`[CRON] Weekly: ${totalWeeklyUsers} qualified users (${totalWeeklyUsers >= 25 ? 'Phase 2: Percentile' : 'Phase 1: Step'} system)`);
    
    let weeklyRank = 1;
    for (const user of weeklyData) {
      // Only assign multiplier if user meets minimum pick threshold
      if (user.pickCount >= MIN_WEEKLY_PICKS) {
        const multiplier = calculateRankMultiplier(weeklyRank, totalWeeklyUsers, "weekly");
        
        await db
          .insert(userPeriodMultipliers)
          .values({
            userId: user.userId,
            period: "weekly",
            effectiveDate: etDate,
            multiplier,
            rank: weeklyRank,
            picksCount: user.pickCount,
          })
          .onConflictDoUpdate({
            target: [userPeriodMultipliers.userId, userPeriodMultipliers.period, userPeriodMultipliers.effectiveDate],
            set: { multiplier, rank: weeklyRank, picksCount: user.pickCount },
          });
        
        weeklyRank++;
      }
    }
    
    console.log("[CRON] Computing monthly multipliers with pick count gating...");
    const monthlyData = await db
      .select({
        userId: users.id,
        stars: users.stars,
        pickCount: sql<number>`(SELECT COUNT(*) FROM picks WHERE picks.user_id = users.id AND picks.created_at >= ${monthStart})`,
      })
      .from(users)
      .orderBy(desc(users.stars))
      .execute();
    
    // Phase 2: Count qualified users for percentile calculation
    const monthlyQualified = monthlyData.filter(u => u.pickCount >= MIN_MONTHLY_PICKS);
    const totalMonthlyUsers = monthlyQualified.length;
    
    console.log(`[CRON] Monthly: ${totalMonthlyUsers} qualified users (${totalMonthlyUsers >= 25 ? 'Phase 2: Percentile' : 'Phase 1: Step'} system)`);
    
    let monthlyRank = 1;
    for (const user of monthlyData) {
      // Only assign multiplier if user meets minimum pick threshold
      if (user.pickCount >= MIN_MONTHLY_PICKS) {
        const multiplier = calculateRankMultiplier(monthlyRank, totalMonthlyUsers, "monthly");
        
        await db
          .insert(userPeriodMultipliers)
          .values({
            userId: user.userId,
            period: "monthly",
            effectiveDate: etDate,
            multiplier,
            rank: monthlyRank,
            picksCount: user.pickCount,
          })
          .onConflictDoUpdate({
            target: [userPeriodMultipliers.userId, userPeriodMultipliers.period, userPeriodMultipliers.effectiveDate],
            set: { multiplier, rank: monthlyRank, picksCount: user.pickCount },
          });
        
        monthlyRank++;
      }
    }
    
    console.log(`[CRON] ✅ Multipliers frozen: ${weeklyRank - 1} weekly, ${monthlyRank - 1} monthly qualifiers`);
  } catch (error) {
    console.error("[CRON] Error in nightly multiplier freeze:", error);
  }
}

/**
 * Recompute team_betting_patterns for AFL teams only.
 * Runs weekly on Thursday mornings before the round starts (AEST Thursday evenings).
 * Much faster than computeAllTeamPatterns since it only processes ~18 AFL teams.
 */
async function refreshAFLTeamPatterns() {
  console.log("[CRON] Refreshing AFL team betting patterns...");
  lastAFLPatternRun = Date.now();
  try {
    const aflTeams = await db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(eq(teams.league, 'AFL'));

    let processed = 0;
    let failed = 0;
    for (const team of aflTeams) {
      try {
        await computeTeamPatterns(team.id, 'AFL');
        processed++;
      } catch (err) {
        console.error(`[CRON] AFL pattern refresh failed for ${team.name}:`, err);
        failed++;
      }
    }
    console.log(`[CRON] AFL pattern refresh complete: ${processed} teams processed, ${failed} failed`);
  } catch (err) {
    console.error("[CRON] AFL pattern refresh failed:", err);
  }
}

/**
 * Checks for significant lineup changes on upcoming matches that already have picks.
 * When a key player is newly ruled OUT/DOUBTFUL, the prediction is force-regenerated
 * and a re-vote window is opened so pickers can update their choice.
 *
 * Sports covered: NBA, NFL, NHL, MLB, EPL (ESPN injury data available).
 * AFL/NRL excluded — no ESPN injury feed for those sports.
 */
async function checkLineupChanges() {
  // Filter by match.league (stored as 'NBA', 'NFL', 'NHL', 'MLB', 'EPL').
  // match.sport stores generic values ('BASKETBALL', 'FOOTBALL', etc.) which don't match
  // the keys expected by getInjuriesForTeam / SPORT_ESPN_PATH.
  const LINEUP_CHANGE_LEAGUES = new Set(['NBA', 'NFL', 'NHL', 'MLB', 'EPL']);
  const PREDICTION_WINDOW_HOURS = 168; // check all upcoming matches within 7 days (matches within the pick window)
  const REVOTE_BUFFER_HOURS = 1; // re-vote window closes 1h before game start

  try {
    const now = Date.now();
    const windowEnd = now + PREDICTION_WINDOW_HOURS * 60 * 60 * 1000;

    const allMatches = await storage.getMatches();
    const candidates = allMatches.filter(m => {
      if (m.status !== 'SCHEDULED') return false;
      if (!LINEUP_CHANGE_LEAGUES.has(m.league)) return false;
      const gameMs = new Date(m.startTime).getTime();
      return gameMs > now && gameMs <= windowEnd;
    });

    if (candidates.length === 0) return;

    let totalChanged = 0;

    for (const match of candidates) {
      try {
        const homeTeam = await storage.getTeam(match.homeTeamId);
        const awayTeam = await storage.getTeam(match.awayTeamId);
        if (!homeTeam || !awayTeam) continue;

        // Fetch current injuries for both teams
        const [homeInj, awayInj] = await Promise.all([
          getInjuriesForTeam(homeTeam.shortCode, homeTeam.name, match.league),
          getInjuriesForTeam(awayTeam.shortCode, awayTeam.name, match.league),
        ]);

        // No prior snapshot — capture baseline silently (including empty) and skip this cycle.
        // Always writing (even when injury list is empty) ensures the first real OUT/DOUBTFUL
        // event on the next cycle is detected as a change and not another silent baseline capture.
        if (!match.lineupSnapshot) {
          await storage.updateMatchLineupSnapshot(match.id, JSON.stringify({ home: homeInj, away: awayInj, capturedAt: new Date().toISOString() }));
          continue;
        }

        // Parse previous snapshot before doing anything else
        let prevHome: InjuryReport[] = [];
        let prevAway: InjuryReport[] = [];
        try {
          const snap = JSON.parse(match.lineupSnapshot) as { home: InjuryReport[]; away: InjuryReport[] };
          prevHome = snap.home ?? [];
          prevAway = snap.away ?? [];
        } catch { /* corrupt snapshot — treat as empty and let diff proceed */ }

        // Helper to persist the current injuries as the new snapshot baseline
        const persistSnapshot = () => storage.updateMatchLineupSnapshot(
          match.id,
          JSON.stringify({ home: homeInj, away: awayInj, capturedAt: new Date().toISOString() })
        );

        // Baseline: all out/doubtful names from the previous snapshot
        const prevOutNames = new Set([...prevHome, ...prevAway]
          .filter(p => /out|doubtful/i.test(p.status))
          .map(p => p.playerName.toLowerCase()));

        // Detect all newly absent players (OUT or DOUBTFUL not seen in prior snapshot)
        const allNewlyAbsent = [...homeInj, ...awayInj].filter(p =>
          /out|doubtful/i.test(p.status) && !prevOutNames.has(p.playerName.toLowerCase())
        );

        // Only act on matches that already have picks (notification fanout would be empty otherwise).
        // Use authoritative picks table count — community counter can drift and is not reliable
        // as a gate for deciding whether re-vote events should fire.
        const matchPicks = await storage.getPicksByMatch(match.id);
        if (matchPicks.length === 0) {
          // No picks yet — always advance snapshot so pre-pick injury changes are never
          // surfaced as "newly absent" once users start picking.
          await persistSnapshot();
          continue;
        }
        // Still fetch counter so we can save/restore counts around prediction refresh
        const counter = await storage.getCommunityCounter(match.id);

        if (allNewlyAbsent.length === 0) {
          // No new absence — advance snapshot baseline so known absences don't re-trigger
          await persistSnapshot();
          continue;
        }

        // Significance gating using player_impact data (rotation-starter threshold).
        // A player is significant if: projectedMinutes >= 15, rating >= 6, or impactNetPer100 > 2.
        // When no player_impact record exists for a newly-Out player (unknown player),
        // we treat them as significant to avoid missing real changes.
        // Only 1 newly Doubtful player with no impact record is the sole case logged without trigger.
        const withTeam = allNewlyAbsent.map(p => ({
          injury: p,
          team: homeInj.some(h => h.playerName === p.playerName) ? homeTeam : awayTeam,
        }));

        const significanceResults = await Promise.all(withTeam.map(async ({ injury, team }) => {
          const record = await storage.getPlayerImpactRecord(team.id, injury.playerName);
          if (!record) {
            // Unknown player: treat confirmed Out as significant; Doubtful alone as inconclusive
            return /\bout\b/i.test(injury.status) ? 'significant' : 'unknown';
          }
          const minutes = record.projectedMinutes ?? record.avgMinutesL5 ?? 0;
          const isRotationStarter = minutes >= 15
            || (record.rating ?? 0) >= 6.0
            || (record.impactNetPer100 ?? 0) > 2.0;
          return isRotationStarter ? 'significant' : 'bench';
        }));

        const significantPlayers = allNewlyAbsent.filter((_, i) => significanceResults[i] !== 'bench');
        const benchPlayers = allNewlyAbsent.filter((_, i) => significanceResults[i] === 'bench');

        // A change is trigger-worthy if at least one rotation-starter is newly absent,
        // OR two+ inconclusive (unknown) players together suggest rotation-level impact
        const significantCount = significanceResults.filter(r => r === 'significant').length;
        const unknownCount = significanceResults.filter(r => r === 'unknown').length;
        const triggerWorthy = significantCount > 0 || unknownCount >= 2;

        if (benchPlayers.length > 0) {
          console.log(`[LINEUP-CHANGE] ${homeTeam.name} vs ${awayTeam.name}: ${benchPlayers.length} bench-level absence(s) — no trigger: ${benchPlayers.map(p => p.playerName).join(', ')}`);
        }

        if (!triggerWorthy) {
          if (significantPlayers.length > 0) {
            console.log(`[LINEUP-CHANGE] ${homeTeam.name} vs ${awayTeam.name}: ${significantPlayers.length} inconclusive absence(s) — awaiting confirmation: ${significantPlayers.map(p => p.playerName).join(', ')}`);
          }
          // Advance snapshot so bench/inconclusive players don't re-trigger on future cycles
          await persistSnapshot();
          continue;
        }

        const newlyOut = significantPlayers;

        // Open re-vote window: game start − REVOTE_BUFFER_HOURS
        const gameStart = new Date(match.startTime);
        const revoteUntil = new Date(gameStart.getTime() - REVOTE_BUFFER_HOURS * 60 * 60 * 1000);

        // If re-vote window would already be in the past, skip
        if (revoteUntil <= new Date()) continue;

        // Force-regenerate prediction to reflect new lineup.
        // Note: we do NOT skip matches that already have a pickChangeAllowedUntil value.
        // If a second significant lineup change occurs before kickoff, pickers need a
        // fresh prediction and another notification so they can make an informed decision.
        // Strategy: backup current prediction + counters, delete, generate, verify success.
        // If generation fails (batchGeneratePredictions swallows errors internally),
        // we restore the old prediction so the match is never left predictionless.
        // Only open the re-vote window and notify users when refresh is confirmed successful.
        const oldPrediction = await storage.getPredictionByMatchId(match.id);
        const savedAgree = counter?.agreeCount ?? 0;
        const savedDisagree = counter?.disagreeCount ?? 0;

        await storage.deletePrediction(match.id);
        await batchGeneratePredictions([match.id]);

        const refreshedPrediction = await storage.getPredictionByMatchId(match.id);
        if (!refreshedPrediction) {
          // Generation failed — restore old prediction and skip notification/window
          if (oldPrediction) {
            try {
              await storage.createPrediction(oldPrediction);
            } catch { /* ignore restore conflict; prediction may have been recreated concurrently */ }
          }
          console.error(`[LINEUP-CHANGE] ${homeTeam.name} vs ${awayTeam.name}: prediction regeneration failed — re-vote window NOT opened`);
          // Do NOT call persistSnapshot() — keep old snapshot so next cycle retries the same diff
          continue;
        }

        // Prediction refresh confirmed — advance snapshot to current state.
        // From this point on, these absent players are "known" and won't re-trigger.
        await persistSnapshot();

        // Restore community vote counts (batchGeneratePredictions resets them to 0)
        if (savedAgree > 0 || savedDisagree > 0) {
          await storage.updateCommunityCounter(match.id, {
            agreeCount: savedAgree,
            disagreeCount: savedDisagree,
          });
        }

        // Open the window
        await storage.openPickChangeWindow(match.id, revoteUntil);

        // Notify all pickers
        const changedPlayers = newlyOut.map(p => ({ name: p.playerName, team: p.teamName ?? '', newStatus: p.status }));
        await notifyLineupChange(match.id, changedPlayers, revoteUntil);

        console.log(`[LINEUP-CHANGE] ${homeTeam.name} vs ${awayTeam.name}: ${newlyOut.length} new absence(s) — prediction refreshed, re-vote window open until ${revoteUntil.toISOString()}`);
        totalChanged++;
      } catch (matchErr) {
        console.error(`[LINEUP-CHANGE] Error processing match ${match.id}:`, matchErr);
      }
    }

    if (totalChanged > 0) {
      console.log(`[LINEUP-CHANGE] Processed ${candidates.length} matches — ${totalChanged} lineup change event(s) triggered`);
    }
  } catch (error) {
    console.error("[LINEUP-CHANGE] Error in checkLineupChanges:", error);
  }
}

// League-specific look-ahead windows for odds-ready checks (mirrors prediction-window constants)
const ODDS_NOTIFY_WINDOWS_MS: Record<string, number> = {
  NBA: 36 * 60 * 60 * 1000,   // 36h — matches prediction-generation window
  NFL: 72 * 60 * 60 * 1000,   // 72h
  NRL: 72 * 60 * 60 * 1000,   // 72h
  AFL: 168 * 60 * 60 * 1000,  // 168h (7 days) — AFL odds posted well ahead
  DEFAULT: 16 * 60 * 60 * 1000, // 16h for NHL, MLB, EPL
};

function oddsNotifyWindowMs(league: string): number {
  return ODDS_NOTIFY_WINDOWS_MS[league] ?? ODDS_NOTIFY_WINDOWS_MS.DEFAULT;
}

async function checkAndNotifyOddsReady() {
  try {
    const ODDS_LEAGUES = new Set(['NBA', 'NHL', 'MLB', 'EPL', 'AFL', 'NRL']);
    const now = Date.now();

    const allMatches = await storage.getMatches();
    const candidates = allMatches.filter(m => {
      if (m.status !== 'SCHEDULED') return false;
      if (!ODDS_LEAGUES.has(m.league)) return false;
      if (m.oddsReadyNotifiedAt) return false;
      const matchTime = new Date(m.startTime).getTime();
      const windowMs = oddsNotifyWindowMs(m.league);
      return matchTime >= now && matchTime - now <= windowMs;
    });

    if (candidates.length === 0) return;

    // Build odds maps per league (each is cached 4h so this is cheap)
    const oddsMapCache = new Map<string, Awaited<ReturnType<typeof getESPNOddsMap>>>();
    async function getOddsMapForLeague(league: string) {
      if (oddsMapCache.has(league)) return oddsMapCache.get(league)!;
      let map: Awaited<ReturnType<typeof getESPNOddsMap>>;
      if (league === 'AFL') {
        map = await getAFLNRLOddsMap('aussie_rules_afl');
      } else if (league === 'NRL') {
        map = await getAFLNRLOddsMap('rugby_league_nrl');
      } else {
        map = await getESPNOddsMap(league);
      }
      oddsMapCache.set(league, map);
      return map;
    }

    let totalNotified = 0;
    // Bucket newly-notified matches per sport so we can send one digest email
    // per sport per premium user at the end of the cycle (instead of one email
    // per match, which is spammy across 7 sports).
    const matchesBySport = new Map<string, { matchId: string; homeTeam: string; awayTeam: string }[]>();
    let premiumUsersForCycle: { id: string; email: string; username: string }[] | null = null;

    for (const match of candidates) {
      try {
        const homeTeam = await storage.getTeam(match.homeTeamId);
        const awayTeam = await storage.getTeam(match.awayTeamId);
        if (!homeTeam || !awayTeam) continue;

        const oddsMap = await getOddsMapForLeague(match.league);
        const moneyline = lookupMoneyline(oddsMap, homeTeam.name, awayTeam.name);

        if (moneyline) {
          // In-app per-match notifications fan out here. Email is intentionally
          // skipped — we batch a per-sport digest after the loop.
          const result = await notifyPremiumOddsReady(match.id);
          await storage.markMatchOddsNotified(match.id);
          totalNotified++;

          if (result) {
            // Capture premium user list once per cycle (it's identical across calls).
            if (!premiumUsersForCycle) premiumUsersForCycle = result.premiumUsers;
            const bucket = matchesBySport.get(match.league) ?? [];
            bucket.push({ matchId: match.id, homeTeam: result.homeTeamName, awayTeam: result.awayTeamName });
            matchesBySport.set(match.league, bucket);
          }
          console.log(`[ODDS-NOTIFY] Notified for ${homeTeam.name} vs ${awayTeam.name} (${match.league})`);
        }
      } catch (matchErr) {
        console.error(`[ODDS-NOTIFY] Error processing match ${match.id} — match stays eligible for retry:`, matchErr);
      }
    }

    // Send one digest email per (premium user, sport) for matches that went live this cycle.
    if (premiumUsersForCycle && matchesBySport.size > 0) {
      const { sendOddsReadySportDigestEmail } = await import('./email-service');
      let emailsSent = 0;
      for (const user of premiumUsersForCycle) {
        for (const [sport, sportMatches] of matchesBySport) {
          try {
            await sendOddsReadySportDigestEmail(
              user.email,
              user.username ?? 'Forecaster',
              sport,
              sportMatches
            );
            emailsSent++;
          } catch (emailErr) {
            console.error(`[ODDS-NOTIFY] Failed to send ${sport} digest to user ${user.id}:`, emailErr);
          }
        }
      }
      console.log(`[ODDS-NOTIFY] Cycle digest complete — ${emailsSent} email(s) sent across ${matchesBySport.size} sport(s) to ${premiumUsersForCycle.length} premium user(s)`);
    }

    if (totalNotified > 0) {
      console.log(`[ODDS-NOTIFY] Cycle complete — odds-ready notifications sent for ${totalNotified} match(es)`);
    }
  } catch (error) {
    console.error('[ODDS-NOTIFY] Error in checkAndNotifyOddsReady:', error);
  }
}

// Model version used for weight lookup in backtesting — must stay in sync with
// MODEL_VERSION in server/services/ml/weight-manager.ts.
const BACKTEST_MODEL_VERSION = "v2.0";

// ── Weekly Backtesting ────────────────────────────────────────────────────────
// Runs every Sunday at 06:00 UTC. Queries all graded predictions that have a
// stored feature vector, re-applies the current model weights (logistic
// regression), and writes one accuracy + Brier-score summary row per league
// to the backtest_runs table. Results are accessible via GET /api/admin/backtest-history.
async function runWeeklyBacktest() {
  try {
    console.log("[BACKTEST] Starting weekly backtest run...");

    // Fetch all graded predictions that have a stored named feature vector
    const { rows } = await pool.query<{
      match_id: string;
      feature_vector: Record<string, number>;
      machine_pick: string;
      is_machine_correct: boolean;
      league: string;
    }>(`
      SELECT p.match_id,
             p.feature_vector,
             p.machine_pick,
             g.is_machine_correct,
             m.league
      FROM predictions p
      JOIN grading g ON g.match_id = p.match_id
      JOIN matches m ON m.id = p.match_id
      WHERE p.feature_vector IS NOT NULL
        AND g.is_machine_correct IS NOT NULL
        AND p.machine_pick IN ('HOME', 'AWAY')
        AND m.score_home != m.score_away
    `);

    if (rows.length === 0) {
      console.log("[BACKTEST] No graded HOME/AWAY predictions with feature vectors found — skipping");
      return;
    }

    // Import the canonical scoring function from the ML module.
    // predictFromNamedVector replicates the exact weight-application step of
    // predictWithModel() using a pre-computed normalized named feature vector.
    const { predictFromNamedVector } = await import("./services/ml/logistic-regression");

    // Group predictions by league
    const byLeague = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = byLeague.get(row.league) ?? [];
      list.push(row);
      byLeague.set(row.league, list);
    }

    const runAt = new Date();
    let totalLeaguesProcessed = 0;

    for (const [league, preds] of byLeague) {
      try {
        // Fetch raw ModelWeights (intercept + per-feature coefficients) for this league.
        // model_coeffs.coef stores the full ModelWeights JSON object used by predictWithModel().
        const weightsResult = await pool.query<{ coef: unknown }>(
          `SELECT coef
           FROM model_coeffs
           WHERE model_version = $1 AND league = $2
           ORDER BY updated_at DESC
           LIMIT 1`,
          [BACKTEST_MODEL_VERSION, league]
        );

        // Build ModelWeights — fall back to zero intercept + empty coefficients so
        // predictFromNamedVector() produces a valid (0.5) score for untrained leagues.
        const rawCoef = weightsResult.rows[0]?.coef as
          | { intercept?: number; coefficients?: Record<string, number> }
          | undefined;
        const modelWeights = {
          intercept: rawCoef?.intercept ?? 0,
          coefficients: (rawCoef?.coefficients ?? {}) as Record<string, number>,
        };

        let correct = 0;
        let brierSum = 0;
        let validCount = 0;

        for (const pred of preds) {
          const namedVec = pred.feature_vector;
          if (!namedVec || typeof namedVec !== "object") continue;

          // Use the canonical project scoring path (same formula as predictWithModel).
          // predictFromNamedVector converts the stored named vector to an ordered number[]
          // and applies [intercept, ...coefficients] exactly as production does.
          const prob = predictFromNamedVector(
            namedVec as Record<string, number>,
            modelWeights
          ); // P(home wins)

          // Derive whether home actually won from machine_pick + isMachineCorrect.
          // DRAW picks are excluded by the SQL filter above, so only HOME/AWAY reach here:
          //   HOME + correct  → home won  (homeWon = true)
          //   HOME + wrong    → away won  (homeWon = false)
          //   AWAY + correct  → away won  (homeWon = false)
          //   AWAY + wrong    → home won  (homeWon = true)
          const homeWon =
            pred.machine_pick === "HOME"
              ? pred.is_machine_correct
              : !pred.is_machine_correct;

          const predicted = prob > 0.5; // model re-pick: true = home
          if (predicted === homeWon) correct++;

          const truthValue = homeWon ? 1.0 : 0.0;
          brierSum += Math.pow(prob - truthValue, 2);
          validCount++;
        }

        if (validCount === 0) continue;

        const accuracyPct = (correct / validCount) * 100;
        const avgBrierScore = brierSum / validCount;

        await storage.createBacktestRun({
          runAt,
          modelVersion: BACKTEST_MODEL_VERSION,
          league,
          totalMatches: validCount,
          correct,
          accuracyPct,
          avgBrierScore,
          notes: `Weekly backtest run — ${validCount} HOME/AWAY graded matches with feature vectors`,
        });

        console.log(
          `[BACKTEST] ${league}: ${correct}/${validCount} (${accuracyPct.toFixed(1)}%) — Brier: ${avgBrierScore.toFixed(4)}`
        );
        totalLeaguesProcessed++;
      } catch (leagueErr: unknown) {
        console.error(
          `[BACKTEST] Error processing league ${league}:`,
          leagueErr instanceof Error ? leagueErr.message : leagueErr
        );
      }
    }

    console.log(`[BACKTEST] Weekly backtest complete — processed ${totalLeaguesProcessed} league(s)`);
  } catch (err: unknown) {
    console.error("[BACKTEST] Weekly backtest failed:", err instanceof Error ? err.message : err);
  }
}

// ── League Stats Daily Cron ───────────────────────────────────────────────────
// Runs nightly at 01:00 UTC — after match grading but before ML retraining.
// For each active league, computes a full accuracy snapshot and upserts one
// row into league_stats. /api/accuracy reads from this table as primary source.
// Keep in sync with ALLOWED_LEAGUES in server/routes.ts — all seven active leagues
// must appear here so every league gets a daily row even if grading data is sparse.
const STATS_LEAGUES = ['NBA', 'EPL', 'NFL', 'MLB', 'AFL', 'NHL', 'NRL'] as const;

async function computeLeagueStats() {
  try {
    const dateISO = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    console.log(`[STATS] Computing league stats for ${dateISO}...`);

    // 1. Global Brier score from model_metrics_daily (most recent row).
    //    model_metrics_daily stores global model calibration — no league column.
    //    We apply the same value to all leagues as it represents the overall model quality.
    const brierResult = await pool.query<{ brier: string }>(
      `SELECT brier::text FROM model_metrics_daily ORDER BY metric_date DESC LIMIT 1`
    );
    const globalBrierScore = brierResult.rows[0]?.brier != null
      ? Math.round(parseFloat(brierResult.rows[0].brier) * 10000) / 10000
      : null;

    // 2. Per-league grading stats (total + accuracy + avg confidence).
    const gradingResult = await pool.query<{
      league: string;
      total_predictions: string;
      total_correct: string;
      avg_confidence: string | null;
    }>(
      `SELECT
         m.league,
         COUNT(*)::text                          AS total_predictions,
         SUM(CASE WHEN g.is_machine_correct THEN 1 ELSE 0 END)::text AS total_correct,
         AVG(p.confidence_pct)::text             AS avg_confidence
       FROM grading g
       INNER JOIN matches m ON m.id = g.match_id
       LEFT JOIN predictions p ON p.match_id = g.match_id
       WHERE m.league = ANY($1)
       GROUP BY m.league`,
      [STATS_LEAGUES as unknown as string[]]
    );

    // 3. Per-league avg edge from spread_predictions.spread_confidence.
    //    Edge = (spread_confidence - 50): how far above 50/50 the model's spread pick is.
    const edgeResult = await pool.query<{ league: string; avg_edge: string }>(
      `SELECT
         sp.league,
         AVG(sp.spread_confidence - 50)::text AS avg_edge
       FROM spread_predictions sp
       WHERE sp.league = ANY($1)
       GROUP BY sp.league`,
      [STATS_LEAGUES as unknown as string[]]
    );
    const edgeByLeague = new Map<string, number>(
      edgeResult.rows.map(r => [r.league, Math.round(parseFloat(r.avg_edge) * 10) / 10])
    );

    // 4. Build lookup from grading query rows keyed by league.
    const gradingByLeague = new Map(gradingResult.rows.map(r => [r.league, r]));

    // 5. Iterate ALL configured leagues so every active league gets a row,
    //    even if it has zero graded predictions (no data yet = row with zeros).
    let inserted = 0;
    for (const league of STATS_LEAGUES) {
      const row = gradingByLeague.get(league);
      const total = row ? parseInt(row.total_predictions, 10) : 0;
      const correct = row ? parseInt(row.total_correct, 10) : 0;
      const avgConf = row?.avg_confidence != null ? parseFloat(row.avg_confidence) : null;
      const accuracyPct = total > 0 ? Math.round((correct / total) * 1000) / 10 : 0;
      const avgEdgePct = edgeByLeague.get(league) ?? null;

      await storage.upsertLeagueStat({
        league,
        date: dateISO,
        totalPredictions: total,
        totalCorrect: correct,
        accuracyPct,
        avgConfidence: avgConf != null ? Math.round(avgConf * 10) / 10 : null,
        avgEdgePct,
        brierScore: globalBrierScore,
        sampleSizeNote: total > 0
          ? `${total} graded predictions through ${dateISO}`
          : `No graded data for ${league} as of ${dateISO}`,
      });
      inserted++;
    }

    console.log(`[STATS] League stats computed for ${inserted} league(s) on ${dateISO}`);
  } catch (err: unknown) {
    console.error("[STATS] computeLeagueStats failed:", err instanceof Error ? err.message : err);
  }
}

/**
 * Nightly Data Sync — Phase 1 (NBA / NHL / NRL)
 *
 * Runs sequentially each night to keep the data API populated:
 *   1) Player-stats backfill — pulls boxscores for recently-finished games
 *   2) Roster sync — derives active rosters from the freshly-backfilled stats
 *   3) Injury sync — overlays ESPN injury reports onto player_impact
 *   4) Prop projections — generates rolling-avg-based projections for upcoming games
 *
 * Each step is wrapped in try/catch so a partial failure does not block the others.
 * Public so it can be triggered manually from an admin endpoint or test harness.
 */
export async function nightlyDataSync(): Promise<void> {
  const sports = ["NBA", "NHL", "NRL", "EPL", "NFL", "AFL", "MLB"];
  console.log(`[NIGHTLY-DATA-SYNC] Starting nightly data sync for ${sports.join(", ")}`);
  const startedAt = Date.now();

  // 1) Stats backfill.
  //    - backfillPlayerStats() is currently NBA-only (the underlying SQL filters on league='NBA').
  //    - NRL has its own dedicated backfill function.
  //    - NHL stats arrive via the live match-sync ingestion path when boxscores finalize, so
  //      no separate nightly NHL backfill is required for now.
  try {
    console.log("[NIGHTLY-DATA-SYNC] Step 1/4: NBA player-stats backfill (50 most recent games)");
    await backfillPlayerStats(50);
  } catch (err) {
    console.error("[NIGHTLY-DATA-SYNC] NBA stats backfill failed:", err);
  }
  try {
    console.log("[NIGHTLY-DATA-SYNC] Step 1/4b: NRL player-stats backfill (last 30 days)");
    await backfillNRLPlayerStats(30);
  } catch (err) {
    console.error("[NIGHTLY-DATA-SYNC] NRL stats backfill failed:", err);
  }
  try {
    console.log("[NIGHTLY-DATA-SYNC] Step 1/4c: EPL player-stats backfill (30 most recent games)");
    await backfillEPLPlayerStats(30);
  } catch (err) {
    console.error("[NIGHTLY-DATA-SYNC] EPL stats backfill failed:", err);
  }
  try {
    console.log("[NIGHTLY-DATA-SYNC] Step 1/4d: NFL player-stats backfill (30 most recent games)");
    await backfillNFLPlayerStats(30);
  } catch (err) {
    console.error("[NIGHTLY-DATA-SYNC] NFL stats backfill failed:", err);
  }
  try {
    console.log("[NIGHTLY-DATA-SYNC] Step 1/4e: AFL player-stats backfill (30 most recent games)");
    await backfillAFLPlayerStats(30);
  } catch (err) {
    console.error("[NIGHTLY-DATA-SYNC] AFL stats backfill failed:", err);
  }
  {
    const start = Date.now();
    try {
      console.log("[NIGHTLY-DATA-SYNC] Step 1/4f: MLB player-stats backfill (30 most recent games)");
      const result = await backfillMLBPlayerStats(30);
      const { recordIngestionRun } = await import("./utils/serviceWrapper");
      await recordIngestionRun({
        source: "nightly-backfill:MLB",
        league: "MLB",
        status: "success",
        rowsOut: (result as any)?.successful ?? null,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      console.error("[NIGHTLY-DATA-SYNC] MLB stats backfill failed:", err);
      const { recordIngestionRun } = await import("./utils/serviceWrapper");
      await recordIngestionRun({
        source: "nightly-backfill:MLB",
        league: "MLB",
        status: "failure",
        error: err,
        durationMs: Date.now() - start,
      });
    }
  }
  {
    const start = Date.now();
    try {
      console.log("[NIGHTLY-DATA-SYNC] Step 1/4g: NHL player-stats backfill (30 most recent games)");
      const result = await backfillNHLPlayerStats(30);
      const { recordIngestionRun } = await import("./utils/serviceWrapper");
      await recordIngestionRun({
        source: "nightly-backfill:NHL",
        league: "NHL",
        status: "success",
        rowsOut: (result as any)?.successful ?? null,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      console.error("[NIGHTLY-DATA-SYNC] NHL stats backfill failed:", err);
      const { recordIngestionRun } = await import("./utils/serviceWrapper");
      await recordIngestionRun({
        source: "nightly-backfill:NHL",
        league: "NHL",
        status: "failure",
        error: err,
        durationMs: Date.now() - start,
      });
    }
  }

  // 2 + 3) Rosters and injuries
  try {
    console.log("[NIGHTLY-DATA-SYNC] Step 2-3/4: rosters + injuries");
    const results = await syncRostersAndInjuriesForSports(sports);
    for (const r of results) {
      console.log(
        `[NIGHTLY-DATA-SYNC]   ${r.sport}: rosters=${r.rosters_upserted}, injuries=${r.injuries_applied}, errors=${r.errors.length}`,
      );
    }
  } catch (err) {
    console.error("[NIGHTLY-DATA-SYNC] Roster/injury sync failed:", err);
  }

  // 4) Prop projections for upcoming games
  try {
    console.log("[NIGHTLY-DATA-SYNC] Step 4/4: prop projections");
    const results = await generatePropProjectionsForSports(sports);
    for (const r of results) {
      console.log(
        `[NIGHTLY-DATA-SYNC]   ${r.league}: ${r.rows_inserted} props across ${r.matches_processed} matches`,
      );
    }
  } catch (err) {
    console.error("[NIGHTLY-DATA-SYNC] Prop projections failed:", err);
  }

  const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
  console.log(`[NIGHTLY-DATA-SYNC] Completed in ${elapsedSec}s`);
}

// Daily sweep: notify users 3 days and 1 day before their 14-day API trial converts to paid.
// We send each reminder at most once per trial (tracked via trialReminder*SentAt columns).
export async function processApiTrialReminders(): Promise<void> {
  try {
    const now = Date.now();
    // Window slightly larger than 24h on each side so a missed run still catches keys.
    const targets: Array<{ which: '3day' | '1day'; min: number; max: number }> = [
      { which: '3day', min: now + 2.5 * 86_400_000, max: now + 3.5 * 86_400_000 },
      { which: '1day', min: now + 0.5 * 86_400_000, max: now + 1.5 * 86_400_000 },
    ];

    const { sendApiTrialEndingEmail } = await import('./email-service');

    for (const t of targets) {
      const candidates = await storage.getApiKeysWithTrialEndingBetween(t.min, t.max);
      for (const k of candidates) {
        // Skip if we have already sent this particular reminder for this trial.
        if (t.which === '3day' && k.trialReminder3DaySentAt) continue;
        if (t.which === '1day' && k.trialReminder1DaySentAt) continue;
        if (!k.userId || !k.trialEndsAt) continue;

        const userRecord = await storage.getUser(k.userId);
        if (!userRecord?.email) continue;

        const sportCount = (k.allowedSports?.length ?? 7);
        const planLabel = sportCount === 1 ? '1 Sport' : sportCount <= 3 ? `${sportCount} Sports` : 'All 7 Sports';
        const priceLabel = sportCount === 1 ? '$19/mo' : sportCount <= 3 ? '$39/mo' : '$59/mo';

        await sendApiTrialEndingEmail(userRecord.email, userRecord.username || 'there', {
          daysRemaining: t.which === '3day' ? 3 : 1,
          planLabel,
          priceLabel,
          trialEndsAt: k.trialEndsAt,
        });
        await storage.markApiKeyTrialReminderSent(k.key, t.which);
        console.log(`[CRON] Sent API trial ${t.which} reminder for key ${k.key.slice(0, 12)}...`);
      }
    }
  } catch (err) {
    console.error('[CRON] processApiTrialReminders failed:', err);
  }
}

// Dedicated cron: scan all SCHEDULED matches across the 7 supported leagues
// and trigger prop-tip generation for any match in the T-90 (80-100min out)
// or T-15 (10-20min out) window. The orchestrator gates fetches itself, so
// matches outside the window are no-ops; matches inside the window get one
// adapter pass per book per cycle (capped at 2/day in the orchestrator).
const PROP_LEAGUES_FOR_LINE_FETCH = ["NBA", "NFL", "NHL", "MLB", "AFL", "NRL", "Soccer"] as const;
async function runWindowedPropTipGeneration() {
  try {
    const now = new Date();
    const lower = new Date(now.getTime() + 10 * 60 * 1000);
    const upper = new Date(now.getTime() + 100 * 60 * 1000);
    const upcoming = await db
      .select({
        id: matches.id,
        league: matches.league,
        status: matches.status,
        startTime: matches.startTime,
        homeTeamId: matches.homeTeamId,
        awayTeamId: matches.awayTeamId,
      })
      .from(matches)
      .where(and(
        eq(matches.status, "SCHEDULED"),
        gte(matches.startTime, lower),
        lte(matches.startTime, upper),
      ));
    if (upcoming.length === 0) return;
    const targets = upcoming.filter((m) => {
      const minutesUntil = (new Date(m.startTime).getTime() - now.getTime()) / 60_000;
      const inT90 = minutesUntil >= 80 && minutesUntil <= 100;
      const inT15 = minutesUntil >= 10 && minutesUntil <= 20;
      return PROP_LEAGUES_FOR_LINE_FETCH.includes(m.league as typeof PROP_LEAGUES_FOR_LINE_FETCH[number]) && (inT90 || inT15);
    });
    if (targets.length === 0) return;
    console.log(`[CRON:PropLineFetch] ${targets.length} matches in fetch window`);
    for (const t of targets) {
      try {
        const [home, away] = await Promise.all([
          storage.getTeam(t.homeTeamId),
          storage.getTeam(t.awayTeamId),
        ]);
        if (!home || !away) {
          console.log(`[CRON:PropLineFetch] match ${t.id} missing team data — skipping`);
          continue;
        }
        await generatePropTipForMatch(t.id, home.name, away.name);
      } catch (err: any) {
        console.error(`[CRON:PropLineFetch] match ${t.id} failed: ${err?.message ?? err}`);
      }
    }
  } catch (err: any) {
    console.error(`[CRON:PropLineFetch] sweep failed: ${err?.message ?? err}`);
  }
}

export function initializeCronJobs() {
  console.log("[CRON] Initializing cron jobs...");

  // Daily at 09:00 UTC — sweep API trials expiring in ~3 days and ~1 day, send reminders.
  cron.schedule("0 9 * * *", processApiTrialReminders, { timezone: "UTC" });
  console.log("[CRON] Scheduled: API trial reminder sweep daily at 09:00 UTC");


  cron.schedule("0 * * * *", hourlyPredictionGeneration, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Hourly prediction generation (every hour)");

  // Safety net: every 5 min, backfill any SCHEDULED match in an active league
  // that is starting within 12h and still has no prediction. Guarantees the
  // 12h-before-tipoff SLA even if the hourly cycle misfires.
  cron.schedule("*/5 * * * *", ensurePredictionsWithin12h, { timezone: "UTC" });
  console.log("[CRON] Scheduled: 12h-prediction safety-net backfill every 5 minutes");

  // Run 30 minutes after the hour so it catches injury news published after the
  // top-of-hour prediction generation pass.
  cron.schedule("30 * * * *", refreshStalePredictions, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Stale prediction refresh every hour at :30 (14h window, 0-pick guard)");

  cron.schedule("*/30 * * * *", checkLineupChanges, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Lineup change detection every 30 minutes");

  cron.schedule("15,45 * * * *", checkAndNotifyOddsReady, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Odds-ready notification check every 30 minutes (:15 and :45)");

  cron.schedule("0 0 * * *", dailyGoldSelection, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Daily gold selection at 00:00 ET");

  cron.schedule("0 18 * * *", goldAutoReveal, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Gold auto-reveal at 18:00 UTC");

  cron.schedule("*/15 * * * *", checkMatchStarts, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Match start notifications every 15 minutes");

  cron.schedule("*/1 * * * *", updateLiveScores, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Live score updates every 1 minute (ESPN)");

  cron.schedule("*/2 * * * *", updatePlayByPlay, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Play-by-play updates every 2 minutes");

  cron.schedule("*/5 * * * *", gradeUngradedMatches, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Ungraded match check every 5 minutes");

  cron.schedule("*/10 * * * *", gradeNBAPropAndScorePredictions, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: NBA prop + score prediction grading every 10 minutes");

  // Wipe sportsbook prop lines older than 30 days. They reference past matches
  // and are useful for backtesting/audit but bloat the table indefinitely if
  // we never prune.
  cron.schedule("30 4 * * *", async () => {
    try {
      const deleted = await storage.cleanupOldPlayerPropLines(30);
      console.log(`[CRON] Cleaned up ${deleted} expired player_prop_lines rows`);
      const deletedRuns = await storage.cleanupOldPropLineFetchRuns(7);
      console.log(`[CRON] Cleaned up ${deletedRuns} expired prop_line_fetch_runs rows`);
    } catch (err: any) {
      console.error(`[CRON] cleanupOldPlayerPropLines failed: ${err?.message ?? err}`);
    }
  }, { timezone: "UTC" });
  console.log("[CRON] Scheduled: Player prop lines cleanup at 04:30 UTC daily");

  // Dedicated T-90 / T-15 line-fetch + prop-tip generation pass.
  // Runs every 5 minutes so any match within a fetch window is picked up
  // promptly. The orchestrator's per-match daily cap (2 fetches/book/day)
  // ensures this cron stays well under the throttle even at 5-min cadence.
  // Tip creation is idempotent — generatePropTipForMatch short-circuits if
  // a tip already exists, so we can safely re-invoke each cycle.
  cron.schedule("*/5 * * * *", runWindowedPropTipGeneration, { timezone: "UTC" });
  console.log("[CRON] Scheduled: Windowed prop-tip line fetch every 5 minutes (T-90 + T-15)");

  cron.schedule("*/15 * * * *", matchChatCleanup, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Match chat cleanup every 15 minutes (1h after game ends)");

  cron.schedule("59 23 * * 0", captureWeeklyWinner, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Weekly winner capture every Sunday at 11:59 PM ET");

  cron.schedule("59 23 28-31 * *", captureMonthlyWinner, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Monthly winner capture on last day of month at 11:59 PM ET");

  cron.schedule("0 2 * * *", runScoreProjectionBiasAndMetrics, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Score projection bias and metrics daily at 2:00 AM UTC");

  cron.schedule("0 3 * * *", runMLMetricsAndCalibration, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: ML metrics and calibration daily at 3:00 AM UTC");

  cron.schedule("15 3 * * *", async () => {
    try {
      console.log("[CRON] Running nightly prop tip confidence calibration");
      await trainPropTipCalibration([...STATS_LEAGUES]);
    } catch (err) {
      console.error("[CRON] Prop tip calibration failed:", err);
    }
  }, { timezone: "UTC" });
  console.log("[CRON] Scheduled: Prop tip confidence calibration daily at 3:15 AM UTC");

  cron.schedule("0 4 * * *", runDailyEloUpdate, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Elo rating updates daily at 4:00 AM UTC");

  cron.schedule("30 4 * * *", async () => {
    try {
      console.log("[CRON] Running daily team pattern computation...");
      await computeAllTeamPatterns();
    } catch (err) {
      console.error("[CRON] Team pattern computation failed:", err);
    }
  }, { timezone: "UTC" });
  console.log("[CRON] Scheduled: Team betting patterns daily at 4:30 AM UTC");

  // AFL-specific pattern refresh: Thursday 09:00 UTC = before AFL rounds start (Thu evenings AEST)
  // Also runs Saturday 09:00 UTC to capture data from early-round games before Saturday fixtures.
  // Recomputes only AFL teams (~18) so it's much faster than the full daily run.
  cron.schedule("0 9 * * 4,6", refreshAFLTeamPatterns, { timezone: "UTC" });
  console.log("[CRON] Scheduled: AFL team pattern refresh Thursday + Saturday 09:00 UTC");

  cron.schedule("0 6 * * *", async () => {
    try {
      console.log("[CRON] Running daily weather fetch for upcoming outdoor matches...");
      await fetchUpcomingMatchWeather();
    } catch (err) {
      console.error("[CRON] Weather fetch failed:", err);
    }
  }, { timezone: "UTC" });
  console.log("[CRON] Scheduled: Weather fetch for outdoor matches daily at 6:00 AM UTC");

  cron.schedule("0 5 * * *", runModelTraining, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Model weight training daily at 5:00 AM UTC");

  // Intra-day learning cycle — runs the full pattern-recognition + retraining
  // pipeline a second time each day so the model adapts twice as fast.
  // 14:00 UTC = after the previous evening's US/EU/AU games are graded but
  // before the upcoming evening's prediction generation window.
  cron.schedule("0 14 * * *", runIntradayLearningCycle, {
    timezone: "UTC",
  });
  console.log("[CRON] Scheduled: Intra-day learning cycle daily at 14:00 UTC");

  cron.schedule("5 0 * * *", nightlyMultiplierFreeze, {
    timezone: "America/New_York",
  });
  console.log("[CRON] Scheduled: Phase 1/2 multiplier freeze daily at 00:05 ET");

  // FBref advanced squad stats refresh: EPL
  // Runs daily at 07:00 UTC (before prediction generation) to keep the 6h cache warm.
  // The refresh is incremental — if the in-memory cache is still valid (<6h) it returns early.
  // Also acts as a daily recovery probe when Cloudflare WAF is blocking: a successful fetch
  // clears the block flag. The DB-overwrite guard inside refreshFBrefCache() ensures existing
  // rows are preserved when the block is still active (empty stats are never persisted).
  cron.schedule("0 7 * * *", async () => {
    try {
      const { refreshFBrefCache, isFBrefCloudflareBlocked } = await import("./services/fbref");

      // Always attempt the refresh — this also acts as a daily recovery probe.
      // If the Cloudflare block was active, a successful fetch will clear the flag.
      // refreshFBrefCache() has its own DB-overwrite guard (skips persist when stats are empty).
      if (isFBrefCloudflareBlocked()) {
        console.warn(
          "[CRON] FBref Cloudflare WAF block was active — attempting daily recovery probe..."
        );
      } else {
        console.log("[CRON] Refreshing FBref league stats cache...");
      }

      await refreshFBrefCache();

      // Post-refresh: report outcome.
      if (isFBrefCloudflareBlocked()) {
        console.warn(
          "[CRON] FBref Cloudflare WAF block still active after probe — " +
          "DB rows were NOT overwritten. Understat xG fallback remains active for EPL."
        );
      } else {
        console.log("[CRON] FBref cache refresh complete");
      }
    } catch (err) {
      console.error("[CRON] FBref cache refresh failed:", err);
    }
  }, { timezone: "UTC" });
  console.log("[CRON] Scheduled: FBref advanced stats cache refresh daily at 07:00 UTC");

  // Transfermarkt transfer context refresh: EPL
  // Runs weekly on Monday at 06:00 UTC (before FBref refresh and prediction generation).
  // Fetches pre-scraped CSV datasets from dcaribou/transfermarkt-datasets CDN and
  // persists per-team transfer context (squad values, recent transfers) to the DB.
  cron.schedule("0 1 * * *", computeLeagueStats, { timezone: "UTC" });
  console.log("[CRON] Scheduled: League stats snapshot daily at 01:00 UTC");

  // Nightly Data Sync — keeps the public data API populated for NBA/NHL/NRL.
  // Runs at 00:00 UTC: stats backfill → rosters → injuries → prop projections.
  cron.schedule("0 0 * * *", async () => {
    try {
      await nightlyDataSync();
    } catch (err) {
      console.error("[CRON] Nightly data sync failed:", err);
    }
  }, { timezone: "UTC" });
  console.log("[CRON] Scheduled: Nightly data sync (rosters/injuries/stats/props) daily at 00:00 UTC");

  cron.schedule("0 6 * * 0", runWeeklyBacktest, { timezone: "UTC" });
  console.log("[CRON] Scheduled: Weekly backtest run every Sunday at 06:00 UTC");

  cron.schedule("0 6 * * 1", async () => {
    try {
      console.log("[CRON] Refreshing Transfermarkt transfer context...");
      const { refreshTransfermarktContext } = await import("./services/transfermarkt");
      // refreshTransfermarktContext() handles both data upsert and immediate
      // team_betting_patterns.sportData recompute for affected teams.
      await refreshTransfermarktContext();
      console.log("[CRON] Transfermarkt transfer context refresh complete (including pattern recompute)");
    } catch (err) {
      console.error("[CRON] Transfermarkt transfer context refresh failed:", err);
    }
  }, { timezone: "UTC" });
  console.log("[CRON] Scheduled: Transfermarkt transfer context refresh weekly Monday 06:00 UTC");

  console.log("[CRON] All cron jobs initialized successfully");

  // Run a full sync + prediction generation at startup so all sports (including AFL)
  // have fresh matches and predictions without waiting for the first hourly cron tick.
  //
  // CRITICAL: Delay this by 90 seconds so the HTTP server has time to fully warm up
  // and start serving traffic BEFORE the heavy sync/AI calls block the event loop.
  // Without this delay, post-deploy requests time out at the gateway (504s) because
  // the event loop is busy generating dozens of predictions sequentially.
  setTimeout(async () => {
    try {
      console.log("[CRON] Startup: running initial sync and prediction generation (deferred 90s)...");
      await hourlyPredictionGeneration();
      await refreshStalePredictions();
      console.log("[CRON] Startup: initial sync complete");
    } catch (err) {
      console.error("[CRON] Startup sync failed:", err);
    }
  }, 90_000);

  // Startup training catch-up: if model weights are stale (>24h since last
  // training run), trigger a full training pass immediately so the model is
  // current without waiting for the next 05:00 UTC cron window.
  // This fires at T+3min so it runs after the initial sync (T+90s) settles.
  setTimeout(async () => {
    try {
      const { rows } = await pool.query<{ max_updated: Date | null }>(
        `SELECT MAX(updated_at) AS max_updated FROM model_coeffs`
      );
      const lastTrained = rows[0]?.max_updated;
      const staleThresholdMs = 24 * 60 * 60 * 1000; // 24 hours
      if (!lastTrained || (Date.now() - new Date(lastTrained).getTime()) > staleThresholdMs) {
        console.log(
          `[CRON] Startup: model weights are stale (last trained: ${lastTrained?.toISOString() ?? 'never'}). ` +
          `Triggering catch-up training...`
        );
        await runModelTraining();
      } else {
        console.log(
          `[CRON] Startup: model weights are fresh (last trained ${lastTrained.toISOString()}), skipping catch-up`
        );
      }
    } catch (err) {
      console.error('[CRON] Startup: training catch-up check failed:', err);
    }
  }, 180_000); // 3 minutes after startup

  // Run remaining startup bootstraps after an even longer delay so they don't
  // pile on top of the initial sync.
  setTimeout(async () => {
    // Bootstrap score_predictions from spread_predictions if it's empty.
    // Handles the case where spread predictions existed before the score_predictions
    // writer was added to spread-prediction-service.ts — without this, the Track
    // Record "Score Predictions" tab would stay empty forever in production.
    try {
      await backfillScorePredictionsFromSpread();
    } catch (err) {
      console.error("[CRON] Startup score_predictions backfill failed:", err);
    }

    // Auto-seed player_impact / injuries / prop projections if player_impact is
    // empty. This makes the Track Record "Player Props" tab populate on its own
    // after a fresh deploy, without anyone needing to call the admin endpoint.
    //
    // IMPORTANT: We deliberately SKIP the slow/fragile player-stats backfill
    // step from nightlyDataSync — it can take 20+ min of ESPN calls and has
    // hung in the past, which prevented the actual roster sync from ever
    // running. Production already has 37k+ player_game_stats rows from regular
    // ingestion, so the roster sync builds player_impact from those directly
    // (DB-only, no external calls — completes in seconds).
    //
    // The full nightly sync still runs at 00:00 UTC for stats backfills.
    (async () => {
      try {
        const { rows } = await pool.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM player_impact`
        );
        const impactCount = Number(rows[0]?.cnt ?? 0);
        if (impactCount === 0) {
          console.log("[CRON] Startup: player_impact is empty, seeding rosters from existing player_game_stats...");
          const sports = ['NBA', 'NHL', 'NRL', 'EPL', 'NFL', 'AFL', 'MLB'];

          // Step A: Build player_impact from existing player_game_stats (fast,
          // DB-only). This alone is enough to unblock the prop projector.
          const rosterResults = await syncRostersAndInjuriesForSports(sports);
          for (const r of rosterResults) {
            console.log(`[CRON] Startup seed: ${r.sport} → rosters=${r.rosters_upserted}, injuries=${r.injuries_applied}`);
          }

          // Step B: Generate prop projections for upcoming matches now that
          // player_impact is populated. Wrapped so a prop failure doesn't
          // leave the page broken — the next nightly cron will retry.
          try {
            console.log("[CRON] Startup seed: generating prop projections...");
            const propResults = await generatePropProjectionsForSports(sports);
            for (const r of propResults) {
              console.log(`[CRON] Startup seed: ${r.league} → matches=${r.matches_processed}, prop rows inserted=${r.rows_inserted}`);
            }
          } catch (err) {
            console.error("[CRON] Startup seed: prop projection generation failed:", err);
          }

          console.log("[CRON] Startup seed: complete");
        } else {
          console.log(`[CRON] Startup: player_impact has ${impactCount} rows, skipping initial seed`);
        }
      } catch (err) {
        console.error("[CRON] Startup player_impact seed failed:", err);
      }
    })();

    // Bootstrap ELO for any sport that has completed matches but no ELO rows.
    // This handles first-boot and post-deploy scenarios where ELO wasn't seeded yet.
    try {
      const { buildEloFromMatches } = await import("./services/ml/elo-engine");
      const { pool } = await import("./db");

      const SPORTS = ['NBA', 'EPL', 'NFL', 'MLB', 'AFL', 'NHL', 'NRL'];
      for (const sport of SPORTS) {
        const { rows } = await pool.query<{ cnt: string }>(
          `SELECT COUNT(ted.id) AS cnt
           FROM team_elo_daily ted
           JOIN teams t ON t.id = ted.team_id
           WHERE t.league = $1`,
          [sport]
        );
        const eloCount = Number(rows[0]?.cnt ?? 0);
        if (eloCount === 0) {
          console.log(`[CRON] Startup: no ELO rows found for ${sport}, bootstrapping...`);
          const built = await buildEloFromMatches(sport);
          console.log(`[CRON] Startup: bootstrapped ${built} ELO rows for ${sport}`);
        }
      }
    } catch (err) {
      console.error("[CRON] Startup ELO bootstrap failed:", err);
    }
  }, 5000);
}

/**
 * Backfill score_predictions from spread_predictions for any match that has a
 * spread prediction but no matching score_predictions row. This makes the
 * Track Record "Score Predictions" tab populate immediately in production
 * (instead of having to wait for new spread predictions to flow through).
 *
 * Idempotent: uses ON CONFLICT (match_id) DO NOTHING. Safe to call repeatedly.
 */
export async function backfillScorePredictionsFromSpread(): Promise<{ inserted: number }> {
  try {
    const result = await pool.query<{ inserted: string }>(
      `WITH ins AS (
         INSERT INTO score_predictions (
           match_id, league, home_team_id, away_team_id,
           predicted_home_score, predicted_away_score, predicted_total,
           context_tags, created_at
         )
         SELECT
           sp.match_id,
           sp.league,
           m.home_team_id,
           m.away_team_id,
           sp.predicted_home_score,
           sp.predicted_away_score,
           sp.predicted_home_score + sp.predicted_away_score,
           jsonb_build_object(
             'spreadConfidence', sp.spread_confidence,
             'totalConfidence', sp.total_confidence,
             'modelVersion', sp.model_version,
             'source', 'backfill-from-spread'
           ),
           sp.created_at
         FROM spread_predictions sp
         JOIN matches m ON m.id = sp.match_id
         WHERE NOT EXISTS (
           SELECT 1 FROM score_predictions sc WHERE sc.match_id = sp.match_id
         )
         ON CONFLICT (match_id) DO NOTHING
         RETURNING id
       )
       SELECT COUNT(*)::text AS inserted FROM ins`
    );
    const inserted = Number(result.rows[0]?.inserted ?? 0);
    if (inserted > 0) {
      console.log(`[BACKFILL] score_predictions: inserted ${inserted} row(s) from existing spread_predictions`);
    } else {
      console.log(`[BACKFILL] score_predictions: nothing to backfill (all spread predictions already mirrored)`);
    }
    return { inserted };
  } catch (err) {
    console.error('[BACKFILL] score_predictions backfill failed:', err);
    return { inserted: 0 };
  }
}
