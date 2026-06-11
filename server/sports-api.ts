import { storage } from "./storage";
import type { InsertMatch, InsertTeam } from "@shared/schema";
import { communityCounter, predictions, matches as matchesTable } from "@shared/schema";
import { notifyMatchEnded } from "./notifications";
import { db } from "./db";
import { eq, and, gt, sql } from "drizzle-orm";

const ESPN_BASE_URL = "https://site.api.espn.com/apis/site/v2/sports";

interface ESPNEvent {
  id: string;
  name: string;
  date: string;
  competitions: Array<{
    id: string;
    competitors: Array<{
      id: string;
      team: {
        id: string;
        displayName: string;
        abbreviation: string;
        logo?: string;
      };
      homeAway: "home" | "away";
      score?: string;
    }>;
    status: {
      type: {
        state: string;
        completed: boolean;
      };
    };
  }>;
}

interface ESPNScoreboardResponse {
  events: ESPNEvent[];
}

export async function fetchNBAScoreboard(date?: string): Promise<ESPNEvent[]> {
  try {
    const url = date
      ? `${ESPN_BASE_URL}/basketball/nba/scoreboard?dates=${date}`
      : `${ESPN_BASE_URL}/basketball/nba/scoreboard`;

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`ESPN API error: ${response.status}`);
    }

    const data: ESPNScoreboardResponse = await response.json();
    return data.events || [];
  } catch (error) {
    console.error("[ESPN API] Error fetching NBA scoreboard:", error);
    return [];
  }
}

export async function fetchEPLScoreboard(date?: string): Promise<ESPNEvent[]> {
  try {
    const url = date
      ? `${ESPN_BASE_URL}/soccer/eng.1/scoreboard?dates=${date}`
      : `${ESPN_BASE_URL}/soccer/eng.1/scoreboard`;

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`ESPN API error: ${response.status}`);
    }

    const data: ESPNScoreboardResponse = await response.json();
    return data.events || [];
  } catch (error) {
    console.error("[ESPN API] Error fetching EPL scoreboard:", error);
    return [];
  }
}

export async function syncNBAMatches(dates?: string[]): Promise<number> {
  console.log(`[SYNC] Syncing NBA matches for ${dates ? dates.join(', ') : "today"}...`);

  // Fetch all dates
  const allEvents: ESPNEvent[] = [];
  if (dates && dates.length > 0) {
    for (const date of dates) {
      const events = await fetchNBAScoreboard(date);
      allEvents.push(...events);
    }
  } else {
    allEvents.push(...await fetchNBAScoreboard());
  }
  
  const events = allEvents;
  let synced = 0;

  for (const event of events) {
    try {
      const competition = event.competitions[0];
      if (!competition) continue;

      const homeCompetitor = competition.competitors.find((c) => c.homeAway === "home");
      const awayCompetitor = competition.competitors.find((c) => c.homeAway === "away");

      if (!homeCompetitor || !awayCompetitor) continue;

      // Skip placeholder fixtures whose opponent is undecided (e.g. unresolved
      // NBA playoff brackets surface as "TBD" from ESPN). Ingesting them
      // creates ghost team rows users see surface as "TBD vs TBD" matches.
      const homeName = homeCompetitor.team.displayName;
      const awayName = awayCompetitor.team.displayName;
      if (
        !homeName || !awayName ||
        homeName.trim().toUpperCase() === 'TBD' ||
        awayName.trim().toUpperCase() === 'TBD'
      ) {
        console.log(`[SYNC] Skipping NBA placeholder fixture ${event.id}: ${awayName} @ ${homeName}`);
        continue;
      }

      let homeTeam = await storage.getTeamByNameAndLeague(homeCompetitor.team.displayName, "NBA");
      if (!homeTeam) {
        const teamData: InsertTeam = {
          name: homeCompetitor.team.displayName,
          shortCode: homeCompetitor.team.abbreviation,
          abbreviation: homeCompetitor.team.abbreviation,
          logo: homeCompetitor.team.logo || "",
          league: "NBA",
          espnTeamId: homeCompetitor.team.id || null,
        };
        await storage.createTeam(teamData);
        homeTeam = await storage.getTeamByNameAndLeague(homeCompetitor.team.displayName, "NBA");
      } else if (!homeTeam.espnTeamId && homeCompetitor.team.id) {
        await storage.updateTeamEspnId(homeTeam.id, homeCompetitor.team.id);
        homeTeam = { ...homeTeam, espnTeamId: homeCompetitor.team.id };
      }

      let awayTeam = await storage.getTeamByNameAndLeague(awayCompetitor.team.displayName, "NBA");
      if (!awayTeam) {
        const teamData: InsertTeam = {
          name: awayCompetitor.team.displayName,
          shortCode: awayCompetitor.team.abbreviation,
          abbreviation: awayCompetitor.team.abbreviation,
          logo: awayCompetitor.team.logo || "",
          league: "NBA",
          espnTeamId: awayCompetitor.team.id || null,
        };
        await storage.createTeam(teamData);
        awayTeam = await storage.getTeamByNameAndLeague(awayCompetitor.team.displayName, "NBA");
      } else if (!awayTeam.espnTeamId && awayCompetitor.team.id) {
        await storage.updateTeamEspnId(awayTeam.id, awayCompetitor.team.id);
        awayTeam = { ...awayTeam, espnTeamId: awayCompetitor.team.id };
      }

      if (!homeTeam || !awayTeam) continue;

      const existingMatch = await storage.getMatchByExternalId(event.id);
      
      const matchStatus = competition.status.type.completed
        ? "FINAL"
        : competition.status.type.state === "in"
        ? "LIVE"
        : "SCHEDULED";

      const matchData: InsertMatch = {
        externalId: event.id,
        sport: "BASKETBALL",
        league: "NBA",
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        startTime: new Date(event.date),
        status: matchStatus,
        scoreHome: homeCompetitor.score ? parseInt(homeCompetitor.score) : 0,
        scoreAway: awayCompetitor.score ? parseInt(awayCompetitor.score) : 0,
      };

      if (existingMatch) {
        await storage.updateMatch(existingMatch.id, matchData);
        
        // Check if FINAL match needs grading (retroactive grading for matches that finished before auto-grade was implemented)
        if (matchStatus === 'FINAL') {
          const existingGrading = await storage.getGradingByMatchId(existingMatch.id);
          if (!existingGrading) {
            const prediction = await storage.getPredictionByMatchId(existingMatch.id);
            if (prediction) {
              console.log(`[SYNC] Found ungraded FINAL match: ${awayCompetitor.team.abbreviation} @ ${homeCompetitor.team.abbreviation} - Triggering auto-grade`);
              await autoGradeMatch(existingMatch.id);
            }
          }
        }
      } else {
        await storage.createMatch(matchData);
      }

      synced++;
    } catch (error) {
      console.error(`[SYNC] Error syncing NBA match ${event.id}:`, error);
    }
  }

  console.log(`[SYNC] Successfully synced ${synced} NBA matches`);

  // Series-end cleanup: NBA playoff series are best-of-7. Once one team reaches
  // 4 wins, the remaining "if-necessary" games (G5/6/7) are no longer played.
  // ESPN drops them from the scoreboard but our additive sync keeps the stale
  // SCHEDULED rows around — they then surface as "phantom" upcoming games with
  // generated predictions. Mark those future games CANCELLED so the hero feed
  // and upcoming list (both filter on status='SCHEDULED') stop showing them.
  try {
    const cancelled = await cancelCompletedNbaSeriesGames();
    if (cancelled > 0) {
      console.log(`[SYNC] Cancelled ${cancelled} phantom NBA games from completed playoff series`);
    }
  } catch (err) {
    console.error('[SYNC] Series-end cleanup failed:', err);
  }

  return synced;
}

/**
 * Detects NBA playoff series that have ended (one team has 4+ head-to-head
 * wins in the last 21 days) and marks any future SCHEDULED games between the
 * same two teams (within the next 14 days) as CANCELLED.
 *
 * Heuristic justification: NBA regular-season teams never play each other 4+
 * times within a 21-day window, so reaching 4 H2H wins in that window is a
 * reliable playoff-series-clinch signal. The 14-day forward window covers all
 * remaining if-necessary games (G5/6/7) without touching unrelated future
 * meetings in the next regular season.
 */
async function cancelCompletedNbaSeriesGames(): Promise<number> {
  const completed = await db.execute(sql`
    WITH recent_h2h AS (
      SELECT
        LEAST(home_team_id, away_team_id) AS team_a,
        GREATEST(home_team_id, away_team_id) AS team_b,
        CASE WHEN score_home > score_away THEN home_team_id ELSE away_team_id END AS winner_id
      FROM matches
      WHERE league = 'NBA'
        AND status = 'FINAL'
        AND start_time >= NOW() - INTERVAL '21 days'
        AND score_home <> score_away
    ),
    series_winners AS (
      SELECT team_a, team_b, winner_id, COUNT(*) AS wins
      FROM recent_h2h
      GROUP BY team_a, team_b, winner_id
      HAVING COUNT(*) >= 4
    )
    SELECT team_a, team_b FROM series_winners
  `);
  const rows = (completed as any).rows ?? completed;
  if (!Array.isArray(rows) || rows.length === 0) return 0;

  let totalCancelled = 0;
  for (const row of rows) {
    const teamA = (row as any).team_a as string;
    const teamB = (row as any).team_b as string;
    const result = await db.execute(sql`
      UPDATE matches
      SET status = 'CANCELLED'
      WHERE league = 'NBA'
        AND status = 'SCHEDULED'
        AND start_time > NOW()
        AND start_time <= NOW() + INTERVAL '14 days'
        AND (
          (home_team_id = ${teamA} AND away_team_id = ${teamB})
          OR (home_team_id = ${teamB} AND away_team_id = ${teamA})
        )
    `);
    totalCancelled += (result as any).rowCount ?? 0;
  }
  return totalCancelled;
}

/**
 * Generic soccer league sync — reuses exact same ESPN scoreboard structure as EPL.
 * @param espnSlug  ESPN path segment, e.g. "soccer/eng.1"
 * @param leagueCode  Internal league code, e.g. "EPL"
 */
export async function syncSoccerLeague(espnSlug: string, leagueCode: string, dates?: string[]): Promise<number> {
  console.log(`[SYNC] Syncing ${leagueCode} matches for ${dates ? dates.join(', ') : "today"}...`);

  const fetchScoreboard = async (date?: string): Promise<ESPNEvent[]> => {
    try {
      const url = date
        ? `${ESPN_BASE_URL}/${espnSlug}/scoreboard?dates=${date}`
        : `${ESPN_BASE_URL}/${espnSlug}/scoreboard`;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`ESPN API error: ${response.status}`);
      const data: ESPNScoreboardResponse = await response.json();
      return data.events || [];
    } catch (error) {
      console.error(`[ESPN API] Error fetching ${leagueCode} scoreboard:`, error);
      return [];
    }
  };

  const allEvents: ESPNEvent[] = [];
  if (dates && dates.length > 0) {
    for (const date of dates) allEvents.push(...await fetchScoreboard(date));
  } else {
    allEvents.push(...await fetchScoreboard());
  }

  let synced = 0;
  for (const event of allEvents) {
    try {
      const competition = event.competitions[0];
      if (!competition) continue;

      const homeCompetitor = competition.competitors.find((c) => c.homeAway === "home");
      const awayCompetitor = competition.competitors.find((c) => c.homeAway === "away");
      if (!homeCompetitor || !awayCompetitor) continue;

      // Use league-scoped lookup to prevent cross-league team reuse.
      // This ensures team.league accurately reflects the competition, preserving premium gating.
      let homeTeam = await storage.getTeamByNameAndLeague(homeCompetitor.team.displayName, leagueCode);
      if (!homeTeam) {
        await storage.createTeam({
          name: homeCompetitor.team.displayName,
          shortCode: homeCompetitor.team.abbreviation,
          abbreviation: homeCompetitor.team.abbreviation,
          logo: homeCompetitor.team.logo || "",
          league: leagueCode,
          espnTeamId: homeCompetitor.team.id || null,
        });
        homeTeam = await storage.getTeamByNameAndLeague(homeCompetitor.team.displayName, leagueCode);
      } else if (!homeTeam.espnTeamId && homeCompetitor.team.id) {
        await storage.updateTeamEspnId(homeTeam.id, homeCompetitor.team.id);
        homeTeam = { ...homeTeam, espnTeamId: homeCompetitor.team.id };
      }

      let awayTeam = await storage.getTeamByNameAndLeague(awayCompetitor.team.displayName, leagueCode);
      if (!awayTeam) {
        await storage.createTeam({
          name: awayCompetitor.team.displayName,
          shortCode: awayCompetitor.team.abbreviation,
          abbreviation: awayCompetitor.team.abbreviation,
          logo: awayCompetitor.team.logo || "",
          league: leagueCode,
          espnTeamId: awayCompetitor.team.id || null,
        });
        awayTeam = await storage.getTeamByNameAndLeague(awayCompetitor.team.displayName, leagueCode);
      } else if (!awayTeam.espnTeamId && awayCompetitor.team.id) {
        await storage.updateTeamEspnId(awayTeam.id, awayCompetitor.team.id);
        awayTeam = { ...awayTeam, espnTeamId: awayCompetitor.team.id };
      }

      if (!homeTeam || !awayTeam) continue;

      const existingMatch = await storage.getMatchByExternalId(event.id);
      const matchStatus = competition.status.type.completed
        ? "FINAL"
        : competition.status.type.state === "in"
        ? "LIVE"
        : "SCHEDULED";

      const matchData: InsertMatch = {
        externalId: event.id,
        apiSportsFixtureId: undefined,
        sport: "SOCCER",
        league: leagueCode,
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        startTime: new Date(event.date),
        status: matchStatus,
        scoreHome: homeCompetitor.score ? parseInt(homeCompetitor.score) : 0,
        scoreAway: awayCompetitor.score ? parseInt(awayCompetitor.score) : 0,
      };

      if (existingMatch) {
        const oldStatus = existingMatch.status;
        const oldScoreHome = existingMatch.scoreHome;
        const oldScoreAway = existingMatch.scoreAway;
        await storage.updateMatch(existingMatch.id, matchData);
        const { broadcastScoreUpdate } = await import('./routes');
        if (oldScoreHome !== matchData.scoreHome || oldScoreAway !== matchData.scoreAway) {
          broadcastScoreUpdate(existingMatch.id);
        }
        // Single grading path — avoids race conditions from the double-trigger
        // pattern (transition check + retroactive check firing simultaneously).
        if (matchStatus === 'FINAL') {
          const existingGrading = await storage.getGradingByMatchId(existingMatch.id);
          if (!existingGrading) {
            const prediction = await storage.getPredictionByMatchId(existingMatch.id);
            if (prediction) {
              console.log(`[SYNC] ${leagueCode} match needs grading: ${awayCompetitor.team.abbreviation} @ ${homeCompetitor.team.abbreviation}`);
              await autoGradeMatch(existingMatch.id);
            }
          }
        }
      } else {
        await storage.createMatch(matchData);
      }
      synced++;
    } catch (error) {
      console.error(`[SYNC] Error syncing ${leagueCode} match ${event.id}:`, error);
    }
  }

  console.log(`[SYNC] Successfully synced ${synced} ${leagueCode} matches`);
  return synced;
}

/**
 * Sync NHL matches from the official NHL API (api-web.nhle.com).
 */
export async function syncNHLMatches(dates?: string[]): Promise<number> {
  console.log(`[SYNC] Syncing NHL matches (official NHL API) for ${dates ? dates.length + ' dates' : 'today'}...`);

  const { fetchNHLGamesForDates, fetchNHLScheduleForDate, mapNHLGameState, NHL_ABBR_TO_NAME, getNHLLogoUrl } = await import('./services/nhl-api');

  let games;
  if (dates && dates.length > 0) {
    games = await fetchNHLGamesForDates(dates);
  } else {
    const today = new Date().toISOString().split('T')[0];
    games = await fetchNHLScheduleForDate(today);
  }

  let synced = 0;
  for (const game of games) {
    try {
      const homeAbbr = game.homeTeam?.abbrev;
      const awayAbbr = game.awayTeam?.abbrev;
      if (!homeAbbr || !awayAbbr) continue;

      const homeFullName = NHL_ABBR_TO_NAME[homeAbbr] ?? homeAbbr;
      const awayFullName = NHL_ABBR_TO_NAME[awayAbbr] ?? awayAbbr;

      // Skip playoff placeholders where the opponent has yet to be determined.
      // The NHL API returns "TBD" abbrev for unresolved bracket slots.
      if (
        homeAbbr.toUpperCase() === 'TBD' || awayAbbr.toUpperCase() === 'TBD' ||
        homeFullName.trim().toUpperCase() === 'TBD' || awayFullName.trim().toUpperCase() === 'TBD'
      ) {
        console.log(`[SYNC] Skipping NHL placeholder fixture ${game.id}: ${awayAbbr} @ ${homeAbbr}`);
        continue;
      }

      // Resolve or create home team
      let homeTeam = await storage.getTeamByNameAndLeague(homeFullName, "NHL");
      if (!homeTeam) {
        await storage.createTeam({
          name: homeFullName,
          shortCode: homeAbbr,
          abbreviation: homeAbbr,
          logo: getNHLLogoUrl(homeAbbr),
          league: "NHL",
          espnTeamId: null,
        });
        homeTeam = await storage.getTeamByNameAndLeague(homeFullName, "NHL");
      }

      // Resolve or create away team
      let awayTeam = await storage.getTeamByNameAndLeague(awayFullName, "NHL");
      if (!awayTeam) {
        await storage.createTeam({
          name: awayFullName,
          shortCode: awayAbbr,
          abbreviation: awayAbbr,
          logo: getNHLLogoUrl(awayAbbr),
          league: "NHL",
          espnTeamId: null,
        });
        awayTeam = await storage.getTeamByNameAndLeague(awayFullName, "NHL");
      }

      if (!homeTeam || !awayTeam) continue;

      const matchStatus = mapNHLGameState(game.gameState);
      const externalId = String(game.id);

      const matchData: InsertMatch = {
        externalId,
        apiSportsFixtureId: undefined,
        sport: "HOCKEY",
        league: "NHL",
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        startTime: new Date(game.startTimeUTC),
        status: matchStatus,
        scoreHome: game.homeTeam?.score ?? 0,
        scoreAway: game.awayTeam?.score ?? 0,
      };

      // Look up by NHL game ID first (the new canonical external ID)
      let existingMatch = await storage.getMatchByExternalId(externalId);

      // ESPN ID → NHL ID reconciliation:
      // Existing records from the old ESPN sync have ESPN-format external IDs.
      // When no record is found by NHL game ID, search for an existing match with
      // the same teams and start date — if found, update its externalId to the
      // new NHL game ID so we never create duplicate rows for the same game.
      if (!existingMatch) {
        const gameDate = new Date(game.startTimeUTC);
        const dayStart = new Date(gameDate);
        dayStart.setUTCHours(0, 0, 0, 0);
        const dayEnd = new Date(dayStart);
        dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

        const candidateMatches = await storage.getMatchesByTeams(
          homeTeam.id,
          awayTeam.id,
          "HOCKEY",
          "NHL"
        );
        // Find a match on the same calendar day that has a non-NHL external ID
        // (NHL game IDs are pure numeric strings of 10 digits; ESPN IDs may be shorter numeric)
        const legacyMatch = candidateMatches.find(m => {
          if (m.externalId === externalId) return false; // already correct
          const mTime = new Date(m.startTime).getTime();
          return mTime >= dayStart.getTime() && mTime < dayEnd.getTime();
        });

        if (legacyMatch) {
          // Migrate the existing record to the new NHL game ID
          console.log(`[SYNC] NHL ID migration: match ${legacyMatch.id} externalId ${legacyMatch.externalId} → ${externalId}`);
          await storage.updateMatch(legacyMatch.id, { externalId });
          existingMatch = { ...legacyMatch, externalId };
        }
      }

      const { broadcastScoreUpdate } = await import('./routes');

      if (existingMatch) {
        const oldStatus = existingMatch.status;
        const oldScoreHome = existingMatch.scoreHome;
        const oldScoreAway = existingMatch.scoreAway;
        await storage.updateMatch(existingMatch.id, matchData);
        if (oldScoreHome !== matchData.scoreHome || oldScoreAway !== matchData.scoreAway) {
          broadcastScoreUpdate(existingMatch.id);
        }
        if (matchStatus === 'FINAL') {
          const existingGrading = await storage.getGradingByMatchId(existingMatch.id);
          if (!existingGrading) {
            const prediction = await storage.getPredictionByMatchId(existingMatch.id);
            if (prediction) {
              console.log(`[SYNC] NHL match needs grading: ${awayFullName} @ ${homeFullName}`);
              await autoGradeMatch(existingMatch.id);
            }
          }
        }
      } else {
        await storage.createMatch(matchData);
      }
      synced++;
    } catch (error) {
      console.error(`[SYNC] Error syncing NHL game ${game.id}:`, error);
    }
  }

  console.log(`[SYNC] Successfully synced ${synced} NHL matches`);
  return synced;
}

/**
 * Sync NRL (National Rugby League) matches from the official NRL draw API.
 * Uses nrl.com/draw/data with round-based querying (current round ± offsets).
 * Sport type: RUGBY_LEAGUE
 */
export async function syncNRLMatches(dates?: string[]): Promise<number> {
  console.log(`[SYNC] Syncing NRL matches via official NRL API...`);

  const {
    fetchNRLFixturesForWindow,
    resolveNRLTeamName,
    NRL_TEAM_ABBREVIATION,
    mapNRLMatchState,
    buildNRLExternalId,
    getNRLLogoUrl,
  } = await import('./services/nrl-api');

  const fixtures = await fetchNRLFixturesForWindow(dates);

  let synced = 0;
  for (const fixture of fixtures) {
    try {
      const homeNickName = fixture.homeTeam.nickName;
      const awayNickName = fixture.awayTeam.nickName;
      const homeCanonicalName = resolveNRLTeamName(homeNickName);
      const awayCanonicalName = resolveNRLTeamName(awayNickName);
      const homeLogo = getNRLLogoUrl(fixture.homeTeam.theme.key);
      const awayLogo = getNRLLogoUrl(fixture.awayTeam.theme.key);

      let homeTeam = await storage.getTeamByNameAndLeague(homeCanonicalName, "NRL");
      if (!homeTeam) {
        const abbr = NRL_TEAM_ABBREVIATION[homeCanonicalName] ?? homeNickName.slice(0, 3).toUpperCase();
        await storage.createTeam({
          name: homeCanonicalName,
          shortCode: abbr,
          abbreviation: abbr,
          logo: homeLogo,
          league: "NRL",
          espnTeamId: null,
        });
        homeTeam = await storage.getTeamByNameAndLeague(homeCanonicalName, "NRL");
      }

      let awayTeam = await storage.getTeamByNameAndLeague(awayCanonicalName, "NRL");
      if (!awayTeam) {
        const abbr = NRL_TEAM_ABBREVIATION[awayCanonicalName] ?? awayNickName.slice(0, 3).toUpperCase();
        await storage.createTeam({
          name: awayCanonicalName,
          shortCode: abbr,
          abbreviation: abbr,
          logo: awayLogo,
          league: "NRL",
          espnTeamId: null,
        });
        awayTeam = await storage.getTeamByNameAndLeague(awayCanonicalName, "NRL");
      }

      if (!homeTeam || !awayTeam) continue;

      const externalId = buildNRLExternalId(fixture.matchCentreUrl);
      let existingMatch = await storage.getMatchByExternalId(externalId);

      // ESPN→NRL externalId reconciliation:
      // Legacy records from the old ESPN sync have ESPN-format external IDs.
      // When no record is found by the new NRL external ID, search for an existing match
      // with the same teams on the same calendar day — if found, migrate its externalId
      // to the new NRL ID so we never create duplicate rows for the same game.
      if (!existingMatch) {
        const kickOff = new Date(fixture.clock.kickOffTimeLong);
        const dayStart = new Date(kickOff);
        dayStart.setUTCHours(0, 0, 0, 0);
        const dayEnd = new Date(dayStart);
        dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

        const candidateMatches = await storage.getMatchesByTeams(
          homeTeam.id,
          awayTeam.id,
          "RUGBY_LEAGUE",
          "NRL"
        );
        const legacyMatch = candidateMatches.find(m => {
          if (m.externalId === externalId) return false;
          const mTime = new Date(m.startTime).getTime();
          return mTime >= dayStart.getTime() && mTime < dayEnd.getTime();
        });

        if (legacyMatch) {
          console.log(`[SYNC] NRL ID migration: match ${legacyMatch.id} externalId ${legacyMatch.externalId} → ${externalId}`);
          await storage.updateMatch(legacyMatch.id, { externalId });
          existingMatch = { ...legacyMatch, externalId };
        }
      }

      const matchStatus = mapNRLMatchState(fixture.matchState);

      const matchData: InsertMatch = {
        externalId,
        sport: "RUGBY_LEAGUE",
        league: "NRL",
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        startTime: new Date(fixture.clock.kickOffTimeLong),
        status: matchStatus,
        scoreHome: fixture.homeTeam.score ?? 0,
        scoreAway: fixture.awayTeam.score ?? 0,
      };

      if (existingMatch) {
        const safeMatchData = { ...matchData };
        // Preserve existing non-zero scores when the API returns 0-0
        if (
          safeMatchData.scoreHome === 0 && safeMatchData.scoreAway === 0 &&
          ((existingMatch.scoreHome ?? 0) > 0 || (existingMatch.scoreAway ?? 0) > 0)
        ) {
          safeMatchData.scoreHome = existingMatch.scoreHome ?? 0;
          safeMatchData.scoreAway = existingMatch.scoreAway ?? 0;
        }
        const oldScoreHome = existingMatch.scoreHome;
        const oldScoreAway = existingMatch.scoreAway;
        const oldStatus = existingMatch.status;
        await storage.updateMatch(existingMatch.id, safeMatchData);
        const { broadcastScoreUpdate } = await import('./routes');
        if (oldScoreHome !== safeMatchData.scoreHome || oldScoreAway !== safeMatchData.scoreAway) {
          broadcastScoreUpdate(existingMatch.id);
        }
        if (oldStatus !== 'FINAL' && matchStatus === 'FINAL') {
          const existingGrading = await storage.getGradingByMatchId(existingMatch.id);
          if (!existingGrading) {
            const prediction = await storage.getPredictionByMatchId(existingMatch.id);
            if (prediction) {
              console.log(`[SYNC] NRL match needs grading: ${awayNickName} @ ${homeNickName}`);
              await autoGradeMatch(existingMatch.id);
            }
          }
        }
      } else {
        await storage.createMatch(matchData);
      }
      synced++;
    } catch (error) {
      console.error(`[SYNC] Error syncing NRL fixture:`, error);
    }
  }

  console.log(`[SYNC] Successfully synced ${synced} NRL matches`);
  return synced;
}

export async function syncEPLMatches(dates?: string[]): Promise<number> {
  console.log(`[SYNC] Syncing EPL matches for ${dates ? dates.join(', ') : "today"}...`);

  // Fetch all dates
  const allEvents: ESPNEvent[] = [];
  if (dates && dates.length > 0) {
    for (const date of dates) {
      const events = await fetchEPLScoreboard(date);
      allEvents.push(...events);
    }
  } else {
    allEvents.push(...await fetchEPLScoreboard());
  }
  
  const events = allEvents;
  let synced = 0;

  for (const event of events) {
    try {
      const competition = event.competitions[0];
      if (!competition) continue;

      const homeCompetitor = competition.competitors.find((c) => c.homeAway === "home");
      const awayCompetitor = competition.competitors.find((c) => c.homeAway === "away");

      if (!homeCompetitor || !awayCompetitor) continue;

      // Skip placeholder fixtures whose opponent is undecided (e.g. cup-tie
      // bracket slots) — same defence as NBA/NHL.
      {
        const h = homeCompetitor.team.displayName;
        const a = awayCompetitor.team.displayName;
        if (!h || !a || h.trim().toUpperCase() === 'TBD' || a.trim().toUpperCase() === 'TBD') {
          console.log(`[SYNC] Skipping EPL placeholder fixture ${event.id}: ${a} @ ${h}`);
          continue;
        }
      }

      // Use league-scoped lookup to keep team rows clean per league.
      let homeTeam = await storage.getTeamByNameAndLeague(homeCompetitor.team.displayName, "EPL");
      if (!homeTeam) {
        const teamData: InsertTeam = {
          name: homeCompetitor.team.displayName,
          shortCode: homeCompetitor.team.abbreviation,
          abbreviation: homeCompetitor.team.abbreviation,
          logo: homeCompetitor.team.logo || "",
          league: "EPL",
          espnTeamId: homeCompetitor.team.id || null,
        };
        await storage.createTeam(teamData);
        homeTeam = await storage.getTeamByNameAndLeague(homeCompetitor.team.displayName, "EPL");
      } else if (!homeTeam.espnTeamId && homeCompetitor.team.id) {
        await storage.updateTeamEspnId(homeTeam.id, homeCompetitor.team.id);
        homeTeam = { ...homeTeam, espnTeamId: homeCompetitor.team.id };
      }

      let awayTeam = await storage.getTeamByNameAndLeague(awayCompetitor.team.displayName, "EPL");
      if (!awayTeam) {
        const teamData: InsertTeam = {
          name: awayCompetitor.team.displayName,
          shortCode: awayCompetitor.team.abbreviation,
          abbreviation: awayCompetitor.team.abbreviation,
          logo: awayCompetitor.team.logo || "",
          league: "EPL",
          espnTeamId: awayCompetitor.team.id || null,
        };
        await storage.createTeam(teamData);
        awayTeam = await storage.getTeamByNameAndLeague(awayCompetitor.team.displayName, "EPL");
      } else if (!awayTeam.espnTeamId && awayCompetitor.team.id) {
        await storage.updateTeamEspnId(awayTeam.id, awayCompetitor.team.id);
        awayTeam = { ...awayTeam, espnTeamId: awayCompetitor.team.id };
      }

      if (!homeTeam || !awayTeam) continue;

      const existingMatch = await storage.getMatchByExternalId(event.id);
      
      const matchStatus = competition.status.type.completed
        ? "FINAL"
        : competition.status.type.state === "in"
        ? "LIVE"
        : "SCHEDULED";

      // ESPN game ID is already in event.id (no need for separate API-Sports lookup)
      // The externalId will be used for play-by-play events via ESPN
      let apiSportsFixtureId: string | undefined = undefined;

      const matchData: InsertMatch = {
        externalId: event.id,
        apiSportsFixtureId,
        sport: "SOCCER",
        league: "EPL",
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        startTime: new Date(event.date),
        status: matchStatus,
        scoreHome: homeCompetitor.score ? parseInt(homeCompetitor.score) : 0,
        scoreAway: awayCompetitor.score ? parseInt(awayCompetitor.score) : 0,
      };

      if (existingMatch) {
        const oldStatus = existingMatch.status;
        const oldScoreHome = existingMatch.scoreHome;
        const oldScoreAway = existingMatch.scoreAway;
        
        await storage.updateMatch(existingMatch.id, matchData);
        
        // Broadcast score update if score changed
        const { broadcastScoreUpdate } = await import('./routes');
        if (oldScoreHome !== matchData.scoreHome || oldScoreAway !== matchData.scoreAway) {
          broadcastScoreUpdate(existingMatch.id);
        }
        
        if (matchStatus === 'FINAL') {
          const existingGrading = await storage.getGradingByMatchId(existingMatch.id);
          if (!existingGrading) {
            const prediction = await storage.getPredictionByMatchId(existingMatch.id);
            if (prediction) {
              console.log(`[SYNC] EPL match needs grading: ${awayCompetitor.team.abbreviation} @ ${homeCompetitor.team.abbreviation}`);
              await autoGradeMatch(existingMatch.id);
            }
          }
        }
      } else {
        await storage.createMatch(matchData);
      }

      synced++;
    } catch (error) {
      console.error(`[SYNC] Error syncing EPL match ${event.id}:`, error);
    }
  }

  console.log(`[SYNC] Successfully synced ${synced} EPL matches`);
  return synced;
}

export async function fetchNFLScoreboard(date?: string): Promise<ESPNEvent[]> {
  try {
    const url = date
      ? `${ESPN_BASE_URL}/football/nfl/scoreboard?dates=${date}`
      : `${ESPN_BASE_URL}/football/nfl/scoreboard`;

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`ESPN API error: ${response.status}`);
    }

    const data: ESPNScoreboardResponse = await response.json();
    return data.events || [];
  } catch (error) {
    console.error("[ESPN API] Error fetching NFL scoreboard:", error);
    return [];
  }
}

export async function syncNFLMatches(dates?: string[]): Promise<number> {
  console.log(`[SYNC] Syncing NFL matches for ${dates ? dates.join(', ') : "today"}...`);

  const allEvents: ESPNEvent[] = [];
  if (dates && dates.length > 0) {
    for (const date of dates) {
      const events = await fetchNFLScoreboard(date);
      allEvents.push(...events);
    }
  } else {
    allEvents.push(...await fetchNFLScoreboard());
  }
  
  const events = allEvents;
  let synced = 0;

  for (const event of events) {
    try {
      const competition = event.competitions[0];
      if (!competition) continue;

      const homeCompetitor = competition.competitors.find((c) => c.homeAway === "home");
      const awayCompetitor = competition.competitors.find((c) => c.homeAway === "away");

      if (!homeCompetitor || !awayCompetitor) continue;

      // Skip TBD placeholder fixtures (e.g. unresolved playoff slots).
      {
        const h = homeCompetitor.team.displayName;
        const a = awayCompetitor.team.displayName;
        if (!h || !a || h.trim().toUpperCase() === 'TBD' || a.trim().toUpperCase() === 'TBD') {
          console.log(`[SYNC] Skipping NFL placeholder fixture ${event.id}: ${a} @ ${h}`);
          continue;
        }
      }

      let homeTeam = await storage.getTeamByNameAndLeague(homeCompetitor.team.displayName, "NFL");
      if (!homeTeam) {
        const teamData: InsertTeam = {
          name: homeCompetitor.team.displayName,
          shortCode: homeCompetitor.team.abbreviation,
          abbreviation: homeCompetitor.team.abbreviation,
          logo: homeCompetitor.team.logo || "",
          league: "NFL",
          espnTeamId: homeCompetitor.team.id || null,
        };
        await storage.createTeam(teamData);
        homeTeam = await storage.getTeamByNameAndLeague(homeCompetitor.team.displayName, "NFL");
      } else if (!homeTeam.espnTeamId && homeCompetitor.team.id) {
        await storage.updateTeamEspnId(homeTeam.id, homeCompetitor.team.id);
        homeTeam = { ...homeTeam, espnTeamId: homeCompetitor.team.id };
      }

      let awayTeam = await storage.getTeamByNameAndLeague(awayCompetitor.team.displayName, "NFL");
      if (!awayTeam) {
        const teamData: InsertTeam = {
          name: awayCompetitor.team.displayName,
          shortCode: awayCompetitor.team.abbreviation,
          abbreviation: awayCompetitor.team.abbreviation,
          logo: awayCompetitor.team.logo || "",
          league: "NFL",
          espnTeamId: awayCompetitor.team.id || null,
        };
        await storage.createTeam(teamData);
        awayTeam = await storage.getTeamByNameAndLeague(awayCompetitor.team.displayName, "NFL");
      } else if (!awayTeam.espnTeamId && awayCompetitor.team.id) {
        await storage.updateTeamEspnId(awayTeam.id, awayCompetitor.team.id);
        awayTeam = { ...awayTeam, espnTeamId: awayCompetitor.team.id };
      }

      if (!homeTeam || !awayTeam) continue;

      const existingMatch = await storage.getMatchByExternalId(event.id);
      
      const matchStatus = competition.status.type.completed
        ? "FINAL"
        : competition.status.type.state === "in"
        ? "LIVE"
        : "SCHEDULED";

      const matchData: InsertMatch = {
        externalId: event.id,
        sport: "FOOTBALL",
        league: "NFL",
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        startTime: new Date(event.date),
        status: matchStatus,
        scoreHome: homeCompetitor.score ? parseInt(homeCompetitor.score) : 0,
        scoreAway: awayCompetitor.score ? parseInt(awayCompetitor.score) : 0,
      };

      if (existingMatch) {
        await storage.updateMatch(existingMatch.id, matchData);
        
        if (matchStatus === 'FINAL') {
          const existingGrading = await storage.getGradingByMatchId(existingMatch.id);
          if (!existingGrading) {
            const prediction = await storage.getPredictionByMatchId(existingMatch.id);
            if (prediction) {
              console.log(`[SYNC] Found ungraded FINAL NFL match: ${awayCompetitor.team.abbreviation} @ ${homeCompetitor.team.abbreviation} - Triggering auto-grade`);
              await autoGradeMatch(existingMatch.id);
            }
          }
        }
      } else {
        await storage.createMatch(matchData);
      }

      synced++;
    } catch (error) {
      console.error(`[SYNC] Error syncing NFL match ${event.id}:`, error);
    }
  }

  console.log(`[SYNC] Successfully synced ${synced} NFL matches`);
  return synced;
}

export async function fetchMLBScoreboard(date?: string): Promise<ESPNEvent[]> {
  try {
    const raw = date || new Date().toISOString().split('T')[0];
    // Accept YYYYMMDD or YYYY-MM-DD; ESPN uses YYYYMMDD
    const yyyymmdd = /^\d{8}$/.test(raw)
      ? raw
      : raw.replace(/-/g, '');
    const url = `${ESPN_BASE_URL}/baseball/mlb/scoreboard?dates=${yyyymmdd}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`ESPN MLB API error: ${response.status}`);
    const data: ESPNScoreboardResponse = await response.json();
    return data.events || [];
  } catch (error) {
    console.error("[ESPN-MLB] Error fetching MLB scoreboard:", error);
    return [];
  }
}

export async function syncMLBMatches(dates?: string[]): Promise<number> {
  console.log(`[SYNC] Syncing MLB matches for ${dates ? dates.join(', ') : "today"}...`);

  const allEvents: ESPNEvent[] = [];
  if (dates && dates.length > 0) {
    for (const date of dates) {
      allEvents.push(...await fetchMLBScoreboard(date));
    }
  } else {
    allEvents.push(...await fetchMLBScoreboard());
  }

  let synced = 0;

  for (const event of allEvents) {
    try {
      const competition = event.competitions?.[0];
      if (!competition) continue;

      const homeCompetitor = competition.competitors.find(c => c.homeAway === 'home');
      const awayCompetitor = competition.competitors.find(c => c.homeAway === 'away');
      if (!homeCompetitor || !awayCompetitor) continue;

      const homeTeamName = homeCompetitor.team.displayName;
      const awayTeamName = awayCompetitor.team.displayName;

      // Skip TBD placeholder fixtures (defensive — applies to all ESPN sources).
      if (!homeTeamName || !awayTeamName ||
          homeTeamName.trim().toUpperCase() === 'TBD' ||
          awayTeamName.trim().toUpperCase() === 'TBD') {
        console.log(`[SYNC] Skipping MLB placeholder fixture ${event.id}: ${awayTeamName} @ ${homeTeamName}`);
        continue;
      }

      let homeTeam = await storage.getTeamByNameAndLeague(homeTeamName, 'MLB');
      if (!homeTeam) {
        await storage.createTeam({
          name: homeTeamName,
          shortCode: homeCompetitor.team.abbreviation || homeTeamName.slice(0, 3).toUpperCase(),
          abbreviation: homeCompetitor.team.abbreviation,
          logo: homeCompetitor.team.logo || '',
          league: 'MLB',
          espnTeamId: homeCompetitor.team.id || null,
        });
        homeTeam = await storage.getTeamByNameAndLeague(homeTeamName, 'MLB');
      } else if (!homeTeam.espnTeamId && homeCompetitor.team.id) {
        await storage.updateTeamEspnId(homeTeam.id, homeCompetitor.team.id);
        homeTeam = { ...homeTeam, espnTeamId: homeCompetitor.team.id };
      }

      let awayTeam = await storage.getTeamByNameAndLeague(awayTeamName, 'MLB');
      if (!awayTeam) {
        await storage.createTeam({
          name: awayTeamName,
          shortCode: awayCompetitor.team.abbreviation || awayTeamName.slice(0, 3).toUpperCase(),
          abbreviation: awayCompetitor.team.abbreviation,
          logo: awayCompetitor.team.logo || '',
          league: 'MLB',
          espnTeamId: awayCompetitor.team.id || null,
        });
        awayTeam = await storage.getTeamByNameAndLeague(awayTeamName, 'MLB');
      } else if (!awayTeam.espnTeamId && awayCompetitor.team.id) {
        await storage.updateTeamEspnId(awayTeam.id, awayCompetitor.team.id);
        awayTeam = { ...awayTeam, espnTeamId: awayCompetitor.team.id };
      }

      if (!homeTeam || !awayTeam) continue;

      const statusState = competition.status?.type?.state;
      const completed = competition.status?.type?.completed;
      const matchStatus = completed ? 'FINAL'
        : statusState === 'in' ? 'LIVE'
        : 'SCHEDULED';

      const matchData: InsertMatch = {
        externalId: event.id,
        sport: 'BASEBALL',
        league: 'MLB',
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        startTime: new Date(event.date),
        status: matchStatus,
        scoreHome: parseInt(homeCompetitor.score || '0') || 0,
        scoreAway: parseInt(awayCompetitor.score || '0') || 0,
      };

      let existingMatch = await storage.getMatchByExternalId(event.id);

      // Dedup: if no match found by ESPN event ID, check for an mlb-* format record
      // for the same teams on the same calendar day (prevents duplicates when both sync
      // sources have run for the same game).
      if (!existingMatch) {
        const gameDate = new Date(event.date);
        const dayStart = new Date(gameDate);
        dayStart.setUTCHours(0, 0, 0, 0);
        const dayEnd = new Date(dayStart);
        dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

        const candidateMatches = await storage.getMatchesByTeams(
          homeTeam.id,
          awayTeam.id,
          "BASEBALL",
          "MLB"
        );
        // Find a same-day mlb- format record (within 30 min of game time)
        const gameTime = gameDate.getTime();
        const legacyMatch = candidateMatches.find(m => {
          if (!m.externalId?.startsWith('mlb-')) return false;
          const mTime = new Date(m.startTime).getTime();
          return Math.abs(mTime - gameTime) < 30 * 60 * 1000;
        });

        if (legacyMatch) {
          // Update the existing mlb- record's status/scores but keep its canonical ID
          console.log(`[SYNC] MLB dedup: ESPN event ${event.id} matched existing ${legacyMatch.externalId}`);
          existingMatch = legacyMatch;
        }
      }

      if (existingMatch) {
        // Never overwrite an existing non-zero score with 0-0 from the scoreboard.
        // ESPN omits scores from the scoreboard for games that finished hours ago;
        // in that case the summary endpoint is the authoritative source (used in live updates).
        const safeMatchData = { ...matchData };
        if (
          safeMatchData.scoreHome === 0 && safeMatchData.scoreAway === 0 &&
          ((existingMatch.scoreHome ?? 0) > 0 || (existingMatch.scoreAway ?? 0) > 0)
        ) {
          safeMatchData.scoreHome = existingMatch.scoreHome ?? 0;
          safeMatchData.scoreAway = existingMatch.scoreAway ?? 0;
        }
        // Preserve canonical mlb-* external ID; only update score/status fields
        let matchUpdate: Partial<typeof safeMatchData> = safeMatchData;
        if (existingMatch.externalId?.startsWith('mlb-')) {
          const { externalId: _omit, ...withoutId } = safeMatchData;
          matchUpdate = withoutId;
        }
        await storage.updateMatch(existingMatch.id, matchUpdate);
        if (matchStatus === 'FINAL') {
          const existingGrading = await storage.getGradingByMatchId(existingMatch.id);
          if (!existingGrading) {
            const prediction = await storage.getPredictionByMatchId(existingMatch.id);
            if (prediction) {
              console.log(`[SYNC] Found ungraded FINAL MLB match: ${awayTeamName} @ ${homeTeamName} - Triggering auto-grade`);
              await autoGradeMatch(existingMatch.id);
            }
          }
        }
      } else {
        await storage.createMatch(matchData);
      }

      synced++;
    } catch (error) {
      console.error(`[SYNC] Error syncing MLB match:`, error);
    }
  }

  console.log(`[SYNC] Successfully synced ${synced} MLB matches`);
  return synced;
}

export async function syncAFLMatches(year?: number): Promise<number> {
  const resolvedYear = year ?? new Date().getFullYear();
  console.log(`[SYNC] Syncing AFL matches for ${resolvedYear} season via AFL official API...`);

  const {
    fetchAFLMatchesForWindow,
    fetchAFLSeasonId,
    fetchAFLRound,
    fetchAFLCurrentRound,
    buildAFLExternalId,
    mapAFLMatchStatus,
    canonicalAFLTeamName,
  } = await import('./services/afl-api');

  // When year != current year, attempt to sync the entire season for that year;
  // otherwise sync a rolling window around the current round.
  let matches;
  if (year && year !== new Date().getFullYear()) {
    const seasonId = await fetchAFLSeasonId(year);
    if (!seasonId) {
      console.warn(`[SYNC] No AFL seasonId for ${year}`);
      return 0;
    }
    const currentRound = await fetchAFLCurrentRound(seasonId);
    if (!currentRound) {
      console.warn(`[SYNC] No AFL current round for season ${seasonId}`);
      return 0;
    }
    // Sync all rounds up to and including the current round
    const allMatches: Awaited<ReturnType<typeof fetchAFLRound>> = [];
    for (let r = 0; r <= currentRound; r++) {
      const rMatches = await fetchAFLRound(seasonId, r);
      allMatches.push(...rMatches.filter(m => m.status !== 'PLACEHOLDER' && m.home?.team?.name && m.away?.team?.name));
    }
    matches = allMatches;
  } else {
    matches = await fetchAFLMatchesForWindow();
  }

  if (!matches.length) {
    console.log('[SYNC] No AFL matches returned from AFL official API.');
    return 0;
  }

  let synced = 0;

  for (const game of matches) {
    try {
      const rawHomeName = game.home.team.name;
      const rawAwayName = game.away.team.name;
      if (!rawHomeName || !rawAwayName) continue;

      // Canonicalize names so AFL API "Geelong Cats" maps to existing "Geelong"
      // team row instead of creating a duplicate.
      const homeTeamName = canonicalAFLTeamName(rawHomeName);
      const awayTeamName = canonicalAFLTeamName(rawAwayName);

      const homeAbbrev = game.home.team.abbreviation ?? homeTeamName.substring(0, 4).toUpperCase();
      const awayAbbrev = game.away.team.abbreviation ?? awayTeamName.substring(0, 4).toUpperCase();

      let homeTeam = await storage.getTeamByNameAndLeague(homeTeamName, 'AFL');
      if (!homeTeam) {
        const teamData: InsertTeam = {
          name: homeTeamName,
          shortCode: homeAbbrev,
          abbreviation: homeAbbrev,
          logo: '',
          league: 'AFL',
        };
        await storage.createTeam(teamData);
        homeTeam = await storage.getTeamByNameAndLeague(homeTeamName, 'AFL');
      }

      let awayTeam = await storage.getTeamByNameAndLeague(awayTeamName, 'AFL');
      if (!awayTeam) {
        const teamData: InsertTeam = {
          name: awayTeamName,
          shortCode: awayAbbrev,
          abbreviation: awayAbbrev,
          logo: '',
          league: 'AFL',
        };
        await storage.createTeam(teamData);
        awayTeam = await storage.getTeamByNameAndLeague(awayTeamName, 'AFL');
      }

      if (!homeTeam || !awayTeam) continue;

      const matchStatus = mapAFLMatchStatus(game.status);
      if (!matchStatus) continue; // Skip PLACEHOLDER

      const startTime = new Date(game.utcStartTime);
      const homeScore = game.home.score?.totalScore ?? 0;
      const awayScore = game.away.score?.totalScore ?? 0;
      const newExternalId = buildAFLExternalId(game.id);

      // ── Squiggle ID reconciliation ────────────────────────────────────────
      // Existing matches were stored with Squiggle-era IDs (afl-{squiggleId}).
      // AFL API IDs are in the 8000 range (2026) vs Squiggle IDs 30000+.
      // Search by teams + date for an existing record with the old ID and
      // migrate it to the new AFL API external ID.
      let existingMatch = await storage.getMatchByExternalId(newExternalId);

      if (!existingMatch) {
        // Look for an existing match with the same teams on the same day
        const allMatches = await storage.getMatches();
        const matchDate = startTime.toISOString().slice(0, 10);
        const candidate = allMatches.find(m =>
          m.league === 'AFL'
          && m.homeTeamId === homeTeam!.id
          && m.awayTeamId === awayTeam!.id
          && m.externalId?.startsWith('afl-')
          && new Date(m.startTime).toISOString().slice(0, 10) === matchDate
        );
        if (candidate) {
          // Migrate: update the externalId from the old Squiggle ID to the AFL API ID
          existingMatch = candidate;
          console.log(`[SYNC] AFL: migrating externalId ${candidate.externalId} → ${newExternalId}`);
        }
      }

      const matchData: InsertMatch = {
        externalId: newExternalId,
        sport: 'AFL',
        league: 'AFL',
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        startTime,
        status: matchStatus,
        scoreHome: homeScore,
        scoreAway: awayScore,
      };

      if (existingMatch) {
        await storage.updateMatch(existingMatch.id, matchData);

        if (matchStatus === 'FINAL') {
          const existingGrading = await storage.getGradingByMatchId(existingMatch.id);
          if (!existingGrading) {
            const prediction = await storage.getPredictionByMatchId(existingMatch.id);
            if (prediction) {
              console.log(`[SYNC] Auto-grading FINAL AFL match: ${awayTeamName} @ ${homeTeamName}`);
              await autoGradeMatch(existingMatch.id);
            }
          }
        }
      } else {
        await storage.createMatch(matchData);
      }

      synced++;
    } catch (error) {
      console.error(`[SYNC] Error syncing AFL game ${game.id}:`, error);
    }
  }

  console.log(`[SYNC] Successfully synced ${synced} AFL matches`);
  return synced;
}

export async function updateLiveScores(): Promise<void> {
  console.log("[SYNC] Updating live scores from ESPN play-by-play...");

  try {
    const { broadcastScoreUpdate } = await import('./routes');
    
    // Get all live matches AND scheduled matches that should be in progress
    const allMatches = await storage.getMatches();
    const now = new Date();
    const fourHoursAgo = new Date(now.getTime() - 4 * 60 * 60 * 1000); // NBA games are ~3 hours, check 4 hours back
    
    const liveMatches = allMatches.filter(m => {
      if (!m.externalId) return false;
      // Include LIVE matches or SCHEDULED matches that started in the last 4 hours
      return m.status === 'LIVE' || (m.status === 'SCHEDULED' && m.startTime <= now && m.startTime >= fourHoursAgo);
    });
    
    console.log(`[SYNC] Found ${liveMatches.length} LIVE/potentially-live matches to update`);
    
    // Update each live match from their respective data sources
    for (const match of liveMatches) {
      try {
        // Skip old-format MLB records (mlb-{gamePk}) which are already FINAL
        if (match.league === "MLB" && match.externalId?.startsWith('mlb-')) continue;

        // Fetch ESPN summary data directly
        let url: string;
        switch (match.league) {
          case "NBA":
            url = `${ESPN_BASE_URL}/basketball/nba/summary?event=${match.externalId}`;
            break;
          case "EPL":
            url = `${ESPN_BASE_URL}/soccer/eng.1/summary?event=${match.externalId}`;
            break;
          case "NFL":
            url = `${ESPN_BASE_URL}/football/nfl/summary?event=${match.externalId}`;
            break;
          case "MLB":
            url = `${ESPN_BASE_URL}/baseball/mlb/summary?event=${match.externalId}`;
            break;
          case "AFL": {
            // AFL live scores: try the official AFL API first, then fall back to
            // Squiggle. The official API only knows match IDs ≤ 20000 (current
            // season schema); legacy Squiggle-era externalIds and any matches
            // the official API rejects/rate-limits get covered by Squiggle.
            try {
              const { fetchAFLMatchScore, mapAFLMatchStatus } = await import('./services/afl-api');
              const { fetchAFLLiveScoreFromSquiggle } = await import('./services/squiggle-api');

              let aflStatus: 'SCHEDULED' | 'LIVE' | 'FINAL' | null = null;
              let aflHomeScore = 0;
              let aflAwayScore = 0;
              let source: 'afl-official' | 'squiggle' = 'afl-official';

              const aflMatch = await fetchAFLMatchScore(match.externalId!);

              if (aflMatch) {
                aflStatus = mapAFLMatchStatus(aflMatch.status);
                if (!aflStatus) continue; // PLACEHOLDER — skip
                aflHomeScore = aflMatch.home.score?.totalScore ?? 0;
                aflAwayScore = aflMatch.away.score?.totalScore ?? 0;
              } else {
                // Squiggle fallback. Look up by team names + start time so we
                // don't depend on the externalId provider.
                const homeTeam = await storage.getTeam(match.homeTeamId);
                const awayTeam = await storage.getTeam(match.awayTeamId);
                if (!homeTeam || !awayTeam) {
                  continue;
                }
                const sq = await fetchAFLLiveScoreFromSquiggle({
                  homeTeamName: homeTeam.name,
                  awayTeamName: awayTeam.name,
                  startTime: match.startTime,
                });
                if (!sq) {
                  // Neither source had this match — leave it alone.
                  continue;
                }
                aflStatus = sq.status;
                aflHomeScore = sq.homeScore;
                aflAwayScore = sq.awayScore;
                source = 'squiggle';
              }

              const oldStatus = match.status;
              const oldScoreHome = match.scoreHome;
              const oldScoreAway = match.scoreAway;

              await storage.updateMatch(match.id, {
                status: aflStatus,
                scoreHome: aflHomeScore,
                scoreAway: aflAwayScore,
              });

              if (oldScoreHome !== aflHomeScore || oldScoreAway !== aflAwayScore || oldStatus !== aflStatus) {
                console.log(`[SYNC] AFL updated (${source}): ${match.id} - ${aflAwayScore}-${aflHomeScore} (${aflStatus}${oldStatus !== aflStatus ? ` was ${oldStatus}` : ''})`);
                broadcastScoreUpdate(match.id);
              }

              if (oldStatus !== 'FINAL' && aflStatus === 'FINAL') {
                console.log(`[SYNC] AFL match completed: ${match.id} - Triggering auto-grade`);
                await autoGradeMatch(match.id);
              }
            } catch (aflErr) {
              console.error(`[SYNC] AFL score fetch error for ${match.id}:`, aflErr);
            }
            continue; // Already handled above
          }
          case "NHL": {
            // NHL uses the official NHL gamecenter boxscore API
            try {
              const { fetchNHLBoxscore, mapNHLGameState } = await import('./services/nhl-api');
              const boxscore = await fetchNHLBoxscore(match.externalId!);
              if (!boxscore) continue;

              const nhlStatus = mapNHLGameState(boxscore.gameState);
              const nhlHomeScore = boxscore.homeTeam.score;
              const nhlAwayScore = boxscore.awayTeam.score;
              const oldStatus = match.status;
              const oldScoreHome = match.scoreHome;
              const oldScoreAway = match.scoreAway;

              await storage.updateMatch(match.id, {
                status: nhlStatus,
                scoreHome: nhlHomeScore,
                scoreAway: nhlAwayScore,
              });

              if (oldScoreHome !== nhlHomeScore || oldScoreAway !== nhlAwayScore || oldStatus !== nhlStatus) {
                console.log(`[SYNC] NHL updated: ${match.id} - ${nhlAwayScore}-${nhlHomeScore} (${nhlStatus}${oldStatus !== nhlStatus ? ` was ${oldStatus}` : ''})`);
                broadcastScoreUpdate(match.id);
              }

              if (oldStatus !== 'FINAL' && nhlStatus === 'FINAL') {
                console.log(`[SYNC] NHL match completed: ${match.id} - Triggering auto-grade`);
                await autoGradeMatch(match.id);
              }
            } catch (nhlErr) {
              console.error(`[SYNC] NHL boxscore error for ${match.id}:`, nhlErr);
            }
            continue; // Already handled above
          }
          case "NRL": {
            // NRL uses the official NRL draw API for live scores
            try {
              const { fetchNRLMatchScore, mapNRLMatchState } = await import('./services/nrl-api');
              const fixture = await fetchNRLMatchScore(match.externalId!);
              if (!fixture) continue;

              const nrlStatus = mapNRLMatchState(fixture.matchState);
              const nrlHomeScore = fixture.homeTeam.score ?? 0;
              const nrlAwayScore = fixture.awayTeam.score ?? 0;
              const oldStatus = match.status;
              const oldScoreHome = match.scoreHome;
              const oldScoreAway = match.scoreAway;

              await storage.updateMatch(match.id, {
                status: nrlStatus,
                scoreHome: nrlHomeScore,
                scoreAway: nrlAwayScore,
              });

              if (oldScoreHome !== nrlHomeScore || oldScoreAway !== nrlAwayScore || oldStatus !== nrlStatus) {
                console.log(`[SYNC] NRL updated: ${match.id} - ${nrlAwayScore}-${nrlHomeScore} (${nrlStatus}${oldStatus !== nrlStatus ? ` was ${oldStatus}` : ''})`);
                broadcastScoreUpdate(match.id);
              }

              if (oldStatus !== 'FINAL' && nrlStatus === 'FINAL') {
                console.log(`[SYNC] NRL match completed: ${match.id} - Triggering auto-grade`);
                await autoGradeMatch(match.id);
              }
            } catch (nrlErr) {
              console.error(`[SYNC] NRL score fetch error for ${match.id}:`, nrlErr);
            }
            continue; // Already handled above
          }
          default:
            continue;
        }
        
        const response = await fetch(url);
        if (!response.ok) continue;
        
        const data: ESPNSummary = await response.json();
        const competition = data.header?.competitions?.[0];
        
        if (!competition) continue;
        
        // Get scores from header (most reliable source)
        const homeCompetitor = competition.competitors?.find(c => c.homeAway === 'home');
        const awayCompetitor = competition.competitors?.find(c => c.homeAway === 'away');
        
        // Check if match is completed or in progress
        const isFinal = competition.status?.type?.completed || false;
        const isInProgress = competition.status?.type?.state === 'in' || false;
        
        const oldStatus = match.status;
        const oldScoreHome = match.scoreHome;
        const oldScoreAway = match.scoreAway;
        
        // Parse scores as integers, fallback to current scores if parsing fails
        const parsedHomeScore = homeCompetitor ? parseInt(homeCompetitor.score) : NaN;
        const parsedAwayScore = awayCompetitor ? parseInt(awayCompetitor.score) : NaN;
        
        const newScoreHome = !isNaN(parsedHomeScore) ? parsedHomeScore : match.scoreHome;
        const newScoreAway = !isNaN(parsedAwayScore) ? parsedAwayScore : match.scoreAway;
        
        // Determine new status: FINAL if completed, LIVE if in progress, otherwise keep current
        let newStatus = match.status;
        if (isFinal) {
          newStatus = "FINAL";
        } else if (isInProgress || (parsedHomeScore > 0 || parsedAwayScore > 0)) {
          // Also mark as LIVE if either team has scored (handles edge cases)
          newStatus = "LIVE";
        }
        
        // Update match scores and status
        await storage.updateMatch(match.id, {
          status: newStatus,
          scoreHome: newScoreHome,
          scoreAway: newScoreAway,
        });
        
        // Broadcast update if score changed OR status changed
        if (oldScoreHome !== newScoreHome || oldScoreAway !== newScoreAway || oldStatus !== newStatus) {
          console.log(`[SYNC] Updated: ${match.id} - ${newScoreAway}-${newScoreHome} (${newStatus}${oldStatus !== newStatus ? ` was ${oldStatus}` : ''})`);
          broadcastScoreUpdate(match.id);
        }
        
        // Auto-grade match if it just became FINAL
        if (oldStatus !== 'FINAL' && isFinal) {
          console.log(`[SYNC] Match completed: ${match.id} - Triggering auto-grade`);
          await autoGradeMatch(match.id);
        }
      } catch (error) {
        console.error(`[SYNC] Error updating live match ${match.id}:`, error);
      }
    }
    
    // Also sync EPL matches (to update status changes)
    await syncEPLMatches();
  } catch (error) {
    console.error("[SYNC] Error updating live scores:", error);
  }
}

interface ESPNPlay {
  id: string;
  text: string;
  period: { number: number };
  clock?: { displayValue: string };
  scoreValue?: number;
  homeScore?: number;
  awayScore?: number;
  wallclock?: string;
  type?: { text: string };
}

interface ESPNSummary {
  plays?: ESPNPlay[];
  scoringPlays?: ESPNPlay[];
  header?: {
    competitions?: Array<{
      status?: {
        type?: {
          state?: string;
          completed?: boolean;
          description?: string;
        };
      };
      competitors?: Array<{
        id: string;
        homeAway: string;
        score: string;
      }>;
    }>;
  };
}

export async function fetchNBAPlayByPlay(eventId: string): Promise<any[]> {
  try {
    const url = `${ESPN_BASE_URL}/basketball/nba/summary?event=${eventId}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      throw new Error(`ESPN API error: ${response.status}`);
    }

    const data: ESPNSummary = await response.json();
    const events: any[] = [];

    if (data.plays && data.plays.length > 0) {
      for (const play of data.plays) {
        const playType = play.type?.text || "";
        const eventTime = play.wallclock ? new Date(play.wallclock) : new Date();
        
        let eventType = "PLAY";
        if (playType.toLowerCase().includes("score") || playType.toLowerCase().includes("made")) {
          eventType = "SCORE";
        } else if (playType.toLowerCase().includes("end")) {
          eventType = "PERIOD_END";
        } else if (playType.toLowerCase().includes("timeout")) {
          eventType = "TIMEOUT";
        } else if (playType.toLowerCase().includes("run")) {
          eventType = "RUN";
        }

        events.push({
          espnId: play.id,
          eventType,
          description: play.text,
          period: play.period?.number,
          clock: play.clock?.displayValue,
          scoreHome: play.homeScore,
          scoreAway: play.awayScore,
          eventTime,
        });
      }
    } else if (data.scoringPlays) {
      for (const play of data.scoringPlays) {
        const eventTime = play.wallclock ? new Date(play.wallclock) : new Date();
        events.push({
          espnId: play.id,
          eventType: "SCORE",
          description: play.text,
          period: play.period?.number,
          clock: play.clock?.displayValue,
          scoreHome: play.homeScore,
          scoreAway: play.awayScore,
          eventTime,
        });
      }
    }

    const status = data.header?.competitions?.[0]?.status;
    if (status?.type?.completed) {
      events.push({
        espnId: `final-${eventId}`,
        eventType: "FINAL",
        description: `FINAL: ${status.type.description || "Game Complete"}`,
        period: 4,
        clock: "0:00",
        eventTime: new Date(),
      });
    }

    return events;
  } catch (error) {
    console.error(`[ESPN API] Error fetching NBA play-by-play for ${eventId}:`, error);
    return [];
  }
}

export async function fetchEPLPlayByPlay(matchId: string): Promise<any[]> {
  try {
    // Get match from database to retrieve ESPN game ID
    const match = await storage.getMatch(matchId);
    
    if (!match) {
      console.warn(`[ESPN-EPL] Match ${matchId} not found`);
      return [];
    }

    if (!match.externalId) {
      console.warn(`[ESPN-EPL] No ESPN external ID for match ${matchId}`);
      return [];
    }

    // Fetch events from ESPN EPL service
    const { getMatchEvents } = await import('./services/espn-epl');
    const espnEvents = await getMatchEvents(match.externalId);
    
    if (!espnEvents || espnEvents.length === 0) {
      console.log(`[ESPN-EPL] No events found for game ${match.externalId}`);
      return [];
    }

    // Transform ESPN events to our format
    const events: any[] = [];
    
    for (const event of espnEvents) {
      const eventTime = new Date();
      let eventType = "PLAY";
      
      // Map ESPN event types
      const typeText = event.type?.toLowerCase() || "";
      if (typeText.includes("goal")) {
        eventType = "GOAL";
      } else if (typeText.includes("card") || typeText.includes("yellow") || typeText.includes("red")) {
        eventType = "CARD";
      } else if (typeText.includes("substitution") || typeText.includes("subst")) {
        eventType = "SUBSTITUTION";
      } else {
        continue; // Skip other event types
      }

      // Build description from ESPN data
      let description = event.detail || event.comments || "";
      if (event.player?.name) {
        description = `${event.player.name} - ${description}`;
      }
      if (event.assist?.name && eventType === "GOAL") {
        description += ` (Assist: ${event.assist.name})`;
      }

      events.push({
        espnId: `espn-${match.externalId}-${event.time.elapsed}-${event.type}-${event.player.id}`,
        eventType,
        description,
        period: event.time.elapsed > 45 ? 2 : 1,
        clock: `${event.time.elapsed}'${event.time.extra ? '+' + event.time.extra : ''}`,
        teamName: event.team.name,
        eventTime,
      });
    }

    // Add FINAL event if match is complete
    if (match.status === "FINAL") {
      events.push({
        espnId: `final-${matchId}`,
        eventType: "FINAL",
        description: `FULL TIME: Match Complete`,
        period: 2,
        clock: "90:00",
        eventTime: new Date(),
      });
    }

    console.log(`[API-SPORTS] Fetched ${events.length} EPL play-by-play events for match ${matchId}`);
    return events;
  } catch (error) {
    console.error(`[API-SPORTS] Error fetching EPL play-by-play for match ${matchId}:`, error);
    return [];
  }
}

// Score-correction reconciliation: when a match's recorded scores no longer
// agree with the cached `officialResult` (most commonly because the feed
// flipped status to FINAL with stale or partial scores and the real numbers
// landed on a later sync), re-derive the winner, fix the match row, and
// regenerate the grading + post-mortem so the engine never serves a result
// that contradicts its own scoreboard.
async function reconcileGradingIfStale(
  matchId: string,
  match: Awaited<ReturnType<typeof storage.getMatch>> & object,
  existingGrading: NonNullable<Awaited<ReturnType<typeof storage.getGradingByMatchId>>>,
): Promise<void> {
  const home = match.scoreHome ?? 0;
  const away = match.scoreAway ?? 0;

  // Skip until real numbers arrive.
  if (home === 0 && away === 0) {
    return;
  }

  let derived: "HOME" | "AWAY" | "DRAW";
  if (home > away) derived = "HOME";
  else if (away > home) derived = "AWAY";
  else derived = "DRAW";

  // Sports that genuinely can't end in a draw — NBA always plays OT, NHL
  // resolves via OT/shootout, MLB plays extra innings until a winner. If
  // the derived result is DRAW for one of these, scores are still partial
  // (e.g. tied at the end of regulation while OT loads), so refuse to
  // reconcile and wait for the next sync. NFL and AFL can legitimately
  // tie, so we let those reconcile to DRAW.
  const noDrawLeagues = ["MLB", "NBA", "NHL"];
  if (noDrawLeagues.includes(match.league) && derived === "DRAW") {
    return;
  }

  if (match.officialResult === derived) {
    return;
  }

  console.log(
    `[RECONCILE] Match ${matchId}: stored officialResult=${match.officialResult ?? "null"} ` +
    `but scores ${home}-${away} → ${derived}. Self-healing grading + post-mortem.`,
  );

  await storage.updateMatch(matchId, { officialResult: derived });

  const prediction = await storage.getPredictionByMatchId(matchId);
  if (!prediction) {
    console.log(`[RECONCILE] No prediction for ${matchId} — match fixed, no grading to update.`);
    return;
  }

  const isMachineCorrect =
    (prediction.machinePick === "HOME" && derived === "HOME") ||
    (prediction.machinePick === "AWAY" && derived === "AWAY") ||
    (prediction.machinePick === "DRAW" && derived === "DRAW");

  const homeTeam = await storage.getTeam(match.homeTeamId);
  const awayTeam = await storage.getTeam(match.awayTeamId);

  type WrongPlayerAttribution = import("./post-mortem-generator").WrongPlayerAttribution;
  let postMortemAnalysis: string | undefined;
  let wrongPlayerAttributions: WrongPlayerAttribution[] | undefined;
  if (homeTeam && awayTeam) {
    try {
      const { generatePostMortemAnalysis } = await import("./post-mortem-generator");
      const result = await generatePostMortemAnalysis({
        match: { ...match, officialResult: derived },
        prediction,
        homeTeam,
        awayTeam,
        actualWinner: derived,
        isMachineCorrect,
      });
      postMortemAnalysis = result.text;
      wrongPlayerAttributions = result.wrongPlayerAttributions.length > 0
        ? result.wrongPlayerAttributions
        : undefined;
    } catch (error) {
      console.error("[RECONCILE] Failed to regenerate post-mortem:", error);
    }
  }

  const updated = await storage.updateGrading(existingGrading.id, {
    isMachineCorrect,
    postMortemAnalysis,
    wrongPlayerAttributions,
    finalizedAt: new Date(),
  });

  if (!updated) {
    console.error(
      `[RECONCILE] updateGrading returned no row for grading ${existingGrading.id} ` +
      `(match ${matchId}). Match.officialResult was already corrected, but the ` +
      `grading row update did not take effect — re-grade may be needed.`,
    );
    return;
  }

  // Re-persist player_attribution learnings against the corrected winner.
  // The helper is idempotent on (matchId, teamId, factorType, pattern), so
  // re-running is safe and won't duplicate existing rows.
  if (wrongPlayerAttributions && homeTeam && awayTeam) {
    for (const finding of wrongPlayerAttributions) {
      const teamIdsForLearning = finding.attributedTeamId
        ? [finding.attributedTeamId]
        : [homeTeam.id, awayTeam.id];
      for (const tid of teamIdsForLearning) {
        try {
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
          console.error(`[RECONCILE] Failed to persist player_attribution learning (team=${tid}):`, err);
        }
      }
    }
  }

  console.log(
    `[RECONCILE] Match ${matchId} healed: officialResult=${derived}, isMachineCorrect=${isMachineCorrect}.`,
  );
}

// Automatic grading function for completed matches
export async function autoGradeMatch(matchId: string): Promise<void> {
  try {
    const match = await storage.getMatch(matchId);
    if (!match) {
      console.log(`[AUTO-GRADE] Match ${matchId} not found`);
      return;
    }

    // Check if already graded — but if the recorded scores now imply a
    // different winner than what's stored on the match (e.g. ESPN flipped
    // home/away mid-sync, or the feed marked status=FINAL with stale scores
    // and the real numbers landed on the next poll), self-heal the grading
    // and post-mortem so they reflect the corrected score.
    const existingGrading = await storage.getGradingByMatchId(matchId);
    if (existingGrading) {
      await reconcileGradingIfStale(matchId, match, existingGrading);
      return;
    }

    // Guard: sports that can't end in a draw (MLB, NBA, AFL, NHL, NRL) should never
    // be graded when both scores are 0 — that means the feed marked the status FINAL
    // before populating the final scores.  We defer and let the next sync retry.
    // NRL uses golden point in extra time so a 0-0 final is essentially impossible;
    // a 0-0 in the DB always means scores haven't been populated yet.
    const noDrawLeagues = ['MLB', 'NBA', 'AFL', 'NFL', 'NHL', 'NRL'];
    if (noDrawLeagues.includes(match.league) && match.scoreHome === 0 && match.scoreAway === 0) {
      console.log(`[AUTO-GRADE] Skipping ${match.league} match ${matchId} — scores not yet populated (0-0). Will retry on next sync.`);
      return;
    }

    // Guard: a real game cannot end before its minimum reasonable duration.
    // ESPN (and other feeds) occasionally toggle status=FINAL mid-game with
    // partial/stale scores — e.g. at the end of a quarter or half.  If we
    // grade in that window, we lock in wrong results that never get re-checked
    // (the existingGrading guard above prevents re-grading once written).
    // Solution: if the match transition to FINAL arrived too soon after kickoff,
    // defer grading and reset status to LIVE so the next sync poll re-evaluates
    // when the real final lands.
    const MIN_GAME_DURATION_MINUTES: Record<string, number> = {
      NBA: 100,        // ~2h regulation incl. halftime + breaks
      NHL: 110,        // 3 periods + intermissions
      MLB: 100,        // typical 9-inning game
      NFL: 150,        // ~3h
      AFL: 100,        // 4 quarters
      NRL: 80,         // 2 halves + halftime
      EPL: 85,         // 90 min + injury, minus a small buffer
    };
    const minDuration = MIN_GAME_DURATION_MINUTES[match.league];
    if (minDuration) {
      const elapsedMinutes = (Date.now() - new Date(match.startTime).getTime()) / 60000;
      if (elapsedMinutes < minDuration) {
        console.log(
          `[AUTO-GRADE] Skipping ${match.league} match ${matchId} — only ${elapsedMinutes.toFixed(0)}min since kickoff (min ${minDuration}). ` +
          `Feed flipped to FINAL prematurely; resetting status to LIVE so next sync re-evaluates.`,
        );
        await storage.updateMatch(matchId, { status: 'LIVE' });
        return;
      }
    }

    // Determine winner from scores
    let officialResult: "HOME" | "AWAY" | "DRAW";
    if (match.scoreHome > match.scoreAway) {
      officialResult = "HOME";
    } else if (match.scoreAway > match.scoreHome) {
      officialResult = "AWAY";
    } else {
      officialResult = "DRAW";
    }

    // Update match with official result
    await storage.updateMatch(matchId, { officialResult });

    // Get teams (needed for both player stats and post-mortem)
    const homeTeam = await storage.getTeam(match.homeTeamId);
    const awayTeam = await storage.getTeam(match.awayTeamId);

    // Fetch and save player statistics for NBA games — runs regardless of whether
    // a prediction exists, so all completed games contribute to player-prop signals.
    if (match.sport?.toLowerCase() === 'basketball' && match.league === 'NBA' && match.externalId) {
      try {
        const { fetchNBAGameSummary, parseESPNPlayerStats } = await import("./services/espn-news");
        console.log(`[AUTO-GRADE] Fetching player stats for NBA game ${match.externalId}`);
        const gameSummary = await fetchNBAGameSummary(match.externalId);
        if (gameSummary?.boxscore) {
          const teamMappings = new Map<string, string>();
          if (homeTeam?.espnTeamId) teamMappings.set(homeTeam.espnTeamId, match.homeTeamId);
          if (awayTeam?.espnTeamId) teamMappings.set(awayTeam.espnTeamId, match.awayTeamId);
          const playerStats = parseESPNPlayerStats(gameSummary.boxscore, matchId, teamMappings);
          if (playerStats.length > 0) {
            await storage.savePlayerGameStats(playerStats);
            console.log(`[AUTO-GRADE] Saved ${playerStats.length} player stats for match ${matchId}`);
          } else {
            console.log(`[AUTO-GRADE] No player stats found for match ${matchId}`);
          }
        }
      } catch (error) {
        console.error(`[AUTO-GRADE] Failed to fetch/save player stats for match ${matchId}:`, error);
      }
    }

    // Fetch and save player statistics for NHL games (skaters + goalies)
    if (match.league === 'NHL' && match.externalId) {
      try {
        const { fetchNHLPlayerStats } = await import('./services/nhl-api');
        console.log(`[AUTO-GRADE] Fetching player stats for NHL game ${match.externalId}`);
        const playerStats = await fetchNHLPlayerStats(
          match.externalId,
          matchId,
          match.homeTeamId,
          match.awayTeamId,
        );
        if (playerStats.length > 0) {
          await storage.savePlayerGameStats(playerStats);
          console.log(`[AUTO-GRADE] Saved ${playerStats.length} player stats for NHL match ${matchId}`);
        } else {
          console.log(`[AUTO-GRADE] No player stats returned for NHL match ${matchId}`);
        }
      } catch (error) {
        console.error(`[AUTO-GRADE] Failed to fetch/save NHL player stats for match ${matchId}:`, error);
      }
    }

    // Fetch and save player statistics for NRL games (tries, assists, tackles, passes)
    if (match.league === 'NRL' && match.externalId) {
      try {
        const { fetchNRLPlayerStats } = await import('./services/nrl-api');
        console.log(`[AUTO-GRADE] Fetching player stats for NRL game ${match.externalId}`);
        const playerStats = await fetchNRLPlayerStats(
          match.externalId,
          matchId,
          match.homeTeamId,
          match.awayTeamId,
          // Fallback for legacy numeric externalIds: look up the fixture by
          // canonical team names + kickoff date so player stats can still be
          // ingested and the externalId migrated to the new format.
          (homeTeam?.name && awayTeam?.name)
            ? {
                startTime: new Date(match.startTime),
                homeTeamName: homeTeam.name,
                awayTeamName: awayTeam.name,
              }
            : undefined,
        );
        if (playerStats.length > 0) {
          await storage.savePlayerGameStats(playerStats);
          console.log(`[AUTO-GRADE] Saved ${playerStats.length} player stats for NRL match ${matchId}`);
        } else {
          console.log(`[AUTO-GRADE] No player stats returned for NRL match ${matchId}`);
        }
      } catch (error) {
        console.error(`[AUTO-GRADE] Failed to fetch/save NRL player stats for match ${matchId}:`, error);
      }
    }

    // Grade prop tip if one exists for this match (must happen after player stats are saved).
    // Stat extraction is per-market so it works for every league the pattern engine supports.
    {
      try {
        const propTip = await storage.getPropTipByMatchId(matchId);
        if (propTip && propTip.result === null) {
          const playerStats = await storage.getPlayerGameStatsByMatch(matchId);
          const lastName = propTip.playerName.split(' ').pop()?.toLowerCase() ?? '';
          const statRow = playerStats.find(s =>
            s.playerName.toLowerCase() === propTip.playerName.toLowerCase() ||
            (lastName.length > 2 && s.playerName.toLowerCase().includes(lastName))
          );
          if (statRow) {
            // Mirrors the per-sport stat mapping in player-prop-patterns.ts.
            // For NHL, hockeyPts = goals + assists. For AFL, "passes" column
            // doubles as disposals. For MLB, "goals"=runs, "shots"=hits per
            // the LEAGUE_STATS mapping documented in player-prop-patterns.ts.
            // hockeyPts is meaningful when EITHER goals or assists is recorded
            // (a player can have 0 goals + 2 assists, etc).
            const hasHockeyData = statRow.goals !== null && statRow.goals !== undefined
              || statRow.assists !== null && statRow.assists !== undefined;
            const hockeyPts = (statRow.goals ?? 0) + (statRow.assists ?? 0);
            const marketMap: Record<string, number | null> = {
              // NBA
              points: statRow.points,
              rebounds: statRow.rebounds,
              assists: statRow.assists,
              threes: statRow.threePointersMade,
              // Soccer / NHL / NRL / AFL / MLB shared scoring
              goals: statRow.goals,
              shots: statRow.shotsOnTarget ?? statRow.shots,
              // AFL touch volume + defensive
              disposals: statRow.disposals ?? statRow.passes,
              tackles: statRow.tackles,
              passes: statRow.passes,
              // NHL primary
              hockeyPts: hasHockeyData ? hockeyPts : null,
            };
            const actualValue = marketMap[propTip.market] ?? null;
            if (actualValue !== null) {
              let result: string;
              if (actualValue > propTip.line) result = propTip.pick === 'OVER' ? 'WIN' : 'LOSS';
              else if (actualValue < propTip.line) result = propTip.pick === 'UNDER' ? 'WIN' : 'LOSS';
              else result = 'PUSH';
              await storage.gradePropTip(matchId, result, actualValue);
              console.log(`[AUTO-GRADE] Prop tip graded: ${propTip.playerName} ${propTip.market} ${propTip.pick} ${propTip.line} → actual ${actualValue} → ${result}`);
            } else {
              console.log(`[AUTO-GRADE] No stat found for market "${propTip.market}" in player row for ${propTip.playerName}`);
            }
          } else {
            console.log(`[AUTO-GRADE] Player "${propTip.playerName}" not found in box score for match ${matchId}`);
          }
        }
      } catch (err) {
        console.error('[AUTO-GRADE] Failed to grade prop tip:', err);
      }
    }

    // Get prediction
    const prediction = await storage.getPredictionByMatchId(matchId);
    if (!prediction) {
      console.log(`[AUTO-GRADE] No prediction found for match ${matchId}`);
      return;
    }

    // Calculate if machine was correct
    const isMachineCorrect = 
      (prediction.machinePick === "HOME" && officialResult === "HOME") ||
      (prediction.machinePick === "AWAY" && officialResult === "AWAY") ||
      (prediction.machinePick === "DRAW" && officialResult === "DRAW");

    // Generate post-mortem for ALL matches (correct AND incorrect) to learn from both successes and failures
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
          actualWinner: officialResult,
          isMachineCorrect, // Pass this to customize analysis type
        });
        postMortemAnalysis = result.text;
        wrongPlayerAttributions = result.wrongPlayerAttributions.length > 0
          ? result.wrongPlayerAttributions
          : undefined;
      } catch (error) {
        console.error("[AUTO-GRADE] Failed to generate post-mortem:", error);
        // Leave undefined → stored as NULL → UI hides the panel cleanly
        // and the nightly backfill script can pick this row up on the next run.
        postMortemAnalysis = undefined;
      }
    }

    // Snapshot crowd consensus at grading time (picks lock when game starts, so this is the final count)
    try {
      const crowdRow = await db
        .select()
        .from(communityCounter)
        .where(eq(communityCounter.matchId, matchId))
        .limit(1);
      if (crowdRow.length > 0) {
        const { agreeCount, disagreeCount } = crowdRow[0];
        const totalPicks = agreeCount + disagreeCount;
        const agreePercent = totalPicks > 0
          ? Math.round((agreeCount / totalPicks) * 100)
          : null;
        await db
          .update(predictions)
          .set({ crowdAgreePercent: agreePercent, crowdTotalPicks: totalPicks })
          .where(eq(predictions.matchId, matchId));
      }
    } catch (err) {
      console.error("[AUTO-GRADE] Failed to snapshot crowd consensus:", err);
    }

    // Create grading record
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
            console.error(`[AUTO-GRADE] Failed to persist player_attribution learning (team=${tid}):`, err);
          }
        }
      }
    }

    // Log prediction outcome for ML metrics tracking
    try {
      const { logRawPrediction, setRawPredictionOutcome } = await import("./services/ml/metrics");
      const yActual = officialResult === "HOME"; // true if home won, false otherwise
      
      // Extract season from match date (e.g., "2024-25")
      const matchDate = new Date(match.startTime);
      const year = matchDate.getFullYear();
      const month = matchDate.getMonth() + 1; // 0-indexed
      const season = month >= 8 ? `${year}-${(year + 1) % 100}` : `${year - 1}-${year % 100}`;
      
      // Log v2.0 (AI self-confidence) — existing ML pipeline
      const rawConfidencePct = prediction.rawConfidencePct ?? prediction.confidencePct;
      const pRaw = rawConfidencePct / 100.0;
      await logRawPrediction(matchId, prediction.modelVersion, season, pRaw, yActual);

      // v3.0-analytics: update existing generation-time row with yActual, or insert if not found
      if (prediction.analyticsWinProb != null) {
        await setRawPredictionOutcome(matchId, "v3.0-analytics", season, prediction.analyticsWinProb, yActual);
        console.log(`[AUTO-GRADE] Resolved v3.0-analytics outcome: analyticsWinProb=${prediction.analyticsWinProb.toFixed(3)}, yActual=${yActual}`);
      }
    } catch (error) {
      console.error("[AUTO-GRADE] Failed to log ML metrics:", error);
    }

    // Update machine stats (streak tracking)
    const machineStats = await storage.getMachineStats();
    if (isMachineCorrect) {
      const newCurrentStreak = machineStats.currentStreak + 1;
      const newBestStreak = Math.max(newCurrentStreak, machineStats.bestStreak);
      await storage.updateMachineStats({
        currentStreak: newCurrentStreak,
        bestStreak: newBestStreak,
        totalCorrect: machineStats.totalCorrect + 1,
        totalGraded: machineStats.totalGraded + 1,
      });
    } else {
      await storage.updateMachineStats({
        currentStreak: 0,
        totalGraded: machineStats.totalGraded + 1,
      });
    }

    // Process user picks and award stars
    const picks = await storage.getPicksByMatch(matchId);
    
    const matchDate = new Date(match.startTime);
    const goldDate = new Date(Date.UTC(
      matchDate.getUTCFullYear(),
      matchDate.getUTCMonth(),
      matchDate.getUTCDate(),
      0, 0, 0, 0
    ));
    const dailyGold = await storage.getDailyGold(goldDate);

    // Import updateUserStars from rank-system
    const { updateUserStars } = await import("./rank-system");

    for (const pick of picks) {
      let userWasCorrect = false;
      
      // Handle direct picks (HOME/AWAY/DRAW for EPL)
      if (pick.choice === "HOME" || pick.choice === "AWAY" || pick.choice === "DRAW") {
        userWasCorrect = pick.choice === officialResult;
      } 
      // Handle AGREE/DISAGREE (traditional system)
      else {
        userWasCorrect = 
          (pick.choice === "AGREE" && isMachineCorrect) ||
          (pick.choice === "DISAGREE" && !isMachineCorrect);
      }

      const usedStreakProtection = pick.usedStreakProtection || false;
      const choice = (pick.choice === "AGREE" || pick.choice === "DISAGREE") ? pick.choice : "AGREE";
      
      await updateUserStars(pick.userId, userWasCorrect, choice as "AGREE" | "DISAGREE", {
        matchId,
        homeTeam: homeTeam?.name || "",
        awayTeam: awayTeam?.name || "",
      }, usedStreakProtection);
    }

    // Send notifications
    await notifyMatchEnded(matchId);

    // Auto-grade spread predictions (AI Lines)
    const { autoGradeSpreadPrediction } = await import("./services/spread-prediction-service");
    await autoGradeSpreadPrediction(matchId);

    console.log(`[AUTO-GRADE] Successfully graded match ${matchId}: ${officialResult} (Machine: ${isMachineCorrect ? "✓" : "✗"})`);
  } catch (error) {
    console.error(`[AUTO-GRADE] Error grading match ${matchId}:`, error);
  }
}
