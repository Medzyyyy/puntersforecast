import { storage } from "./storage";
import type { InsertMatch, InsertTeam } from "@shared/schema";
import { communityCounter, predictions } from "@shared/schema";
import { notifyMatchEnded } from "./notifications";
import { db } from "./db";
import { eq } from "drizzle-orm";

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
  return synced;
}

/**
 * Generic soccer league sync — reuses exact same ESPN scoreboard structure as EPL.
 * @param espnSlug  ESPN path segment, e.g. "soccer/esp.1"
 * @param leagueCode  Internal league code, e.g. "LA_LIGA"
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

      // Use league-scoped lookup to prevent EPL teams being reused for UCL/other leagues.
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
 * Canonical NRL team name map.
 * Maps any ESPN displayName variant → the single stored canonical name.
 * Prevents duplicate team rows when ESPN changes casing or drops a city prefix.
 */
const NRL_TEAM_NAME_CANONICAL: Record<string, string> = {
  // Brisbane Broncos — ESPN short form: "Broncos"
  'Brisbane Broncos': 'Brisbane Broncos',
  'Broncos': 'Brisbane Broncos',
  // Canberra Raiders — ESPN short form: "Raiders"
  'Canberra Raiders': 'Canberra Raiders',
  'Raiders': 'Canberra Raiders',
  // Canterbury Bulldogs — ESPN uses full or short form
  'Canterbury-Bankstown Bulldogs': 'Canterbury-Bankstown Bulldogs',
  'Canterbury Bulldogs': 'Canterbury-Bankstown Bulldogs',
  'Bulldogs': 'Canterbury-Bankstown Bulldogs',
  // Cronulla Sharks — ESPN short form: "Sharks"
  'Cronulla-Sutherland Sharks': 'Cronulla-Sutherland Sharks',
  'Cronulla Sharks': 'Cronulla-Sutherland Sharks',
  'Sharks': 'Cronulla-Sutherland Sharks',
  // Gold Coast Titans — ESPN short form: "Titans"
  'Gold Coast Titans': 'Gold Coast Titans',
  'Titans': 'Gold Coast Titans',
  // Manly Sea Eagles — ESPN short form: "Sea Eagles"
  'Manly Warringah Sea Eagles': 'Manly Warringah Sea Eagles',
  'Manly Sea Eagles': 'Manly Warringah Sea Eagles',
  'Sea Eagles': 'Manly Warringah Sea Eagles',
  // Melbourne Storm — ESPN short form: "Storm"
  'Melbourne Storm': 'Melbourne Storm',
  'Storm': 'Melbourne Storm',
  // New Zealand Warriors — ESPN short forms
  'New Zealand Warriors': 'New Zealand Warriors',
  'Warriors': 'New Zealand Warriors',
  'NZ Warriors': 'New Zealand Warriors',
  // Newcastle Knights — ESPN short form: "Knights"
  'Newcastle Knights': 'Newcastle Knights',
  'Knights': 'Newcastle Knights',
  // North Queensland Cowboys — ESPN short form: "Cowboys"
  'North Queensland Cowboys': 'North Queensland Cowboys',
  'Cowboys': 'North Queensland Cowboys',
  'NQ Cowboys': 'North Queensland Cowboys',
  // Parramatta Eels — ESPN short form: "Eels"
  'Parramatta Eels': 'Parramatta Eels',
  'Eels': 'Parramatta Eels',
  // Penrith Panthers — ESPN short form: "Panthers"
  'Penrith Panthers': 'Penrith Panthers',
  'Panthers': 'Penrith Panthers',
  // South Sydney Rabbitohs — sometimes shortened
  'South Sydney Rabbitohs': 'South Sydney Rabbitohs',
  'Rabbitohs': 'South Sydney Rabbitohs',
  // St. George Illawarra Dragons — both hyphenations exist
  'St. George Illawarra Dragons': 'St. George Illawarra Dragons',
  'St George Illawarra Dragons': 'St. George Illawarra Dragons',
  'Dragons': 'St. George Illawarra Dragons',
  // Sydney Roosters — ESPN short form: "Roosters"
  'Sydney Roosters': 'Sydney Roosters',
  'Roosters': 'Sydney Roosters',
  // Wests Tigers — ESPN short form: "Tigers"
  'Wests Tigers': 'Wests Tigers',
  'Tigers': 'Wests Tigers',
  // Dolphins (2023 expansion)
  'Dolphins': 'Dolphins',
  'Redcliffe Dolphins': 'Dolphins',
};

function normalizeNRLTeamName(displayName: string): string {
  return NRL_TEAM_NAME_CANONICAL[displayName] ?? displayName;
}

/**
 * Sync NRL (National Rugby League) matches from ESPN scoreboard.
 * ESPN rugby-league uses numeric league ID "3" (not the slug "nrl").
 * Supports optional ?dates=YYYYMMDD to filter by specific dates.
 * Sport type: RUGBY_LEAGUE
 */
export async function syncNRLMatches(dates?: string[]): Promise<number> {
  console.log(`[SYNC] Syncing NRL matches for ${dates ? dates.join(', ') : "today"}...`);

  const fetchScoreboard = async (date?: string): Promise<ESPNEvent[]> => {
    try {
      const url = date
        ? `${ESPN_BASE_URL}/rugby-league/3/scoreboard?dates=${date}`
        : `${ESPN_BASE_URL}/rugby-league/3/scoreboard`;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`ESPN API error: ${response.status}`);
      const data: ESPNScoreboardResponse = await response.json();
      return data.events || [];
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.warn(`[ESPN API] NRL scoreboard unavailable: ${msg}`);
      return [];
    }
  };

  const allEvents: ESPNEvent[] = [];
  if (dates && dates.length > 0) {
    for (const date of dates) {
      allEvents.push(...await fetchScoreboard(date));
    }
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

      const homeCanonicalName = normalizeNRLTeamName(homeCompetitor.team.displayName);
      const awayCanonicalName = normalizeNRLTeamName(awayCompetitor.team.displayName);

      let homeTeam = await storage.getTeamByNameAndLeague(homeCanonicalName, "NRL");
      if (!homeTeam) {
        await storage.createTeam({
          name: homeCanonicalName,
          shortCode: homeCompetitor.team.abbreviation,
          abbreviation: homeCompetitor.team.abbreviation,
          logo: homeCompetitor.team.logo || "",
          league: "NRL",
          espnTeamId: homeCompetitor.team.id || null,
        });
        homeTeam = await storage.getTeamByNameAndLeague(homeCanonicalName, "NRL");
      } else if (!homeTeam.espnTeamId && homeCompetitor.team.id) {
        await storage.updateTeamEspnId(homeTeam.id, homeCompetitor.team.id);
        homeTeam = { ...homeTeam, espnTeamId: homeCompetitor.team.id };
      }

      let awayTeam = await storage.getTeamByNameAndLeague(awayCanonicalName, "NRL");
      if (!awayTeam) {
        await storage.createTeam({
          name: awayCanonicalName,
          shortCode: awayCompetitor.team.abbreviation,
          abbreviation: awayCompetitor.team.abbreviation,
          logo: awayCompetitor.team.logo || "",
          league: "NRL",
          espnTeamId: awayCompetitor.team.id || null,
        });
        awayTeam = await storage.getTeamByNameAndLeague(awayCanonicalName, "NRL");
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
        sport: "RUGBY_LEAGUE",
        league: "NRL",
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        startTime: new Date(event.date),
        status: matchStatus,
        scoreHome: homeCompetitor.score ? parseInt(homeCompetitor.score) : 0,
        scoreAway: awayCompetitor.score ? parseInt(awayCompetitor.score) : 0,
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
        await storage.updateMatch(existingMatch.id, safeMatchData);
        const { broadcastScoreUpdate } = await import('./routes');
        if (oldScoreHome !== safeMatchData.scoreHome || oldScoreAway !== safeMatchData.scoreAway) {
          broadcastScoreUpdate(existingMatch.id);
        }
        if (matchStatus === 'FINAL') {
          const existingGrading = await storage.getGradingByMatchId(existingMatch.id);
          if (!existingGrading) {
            const prediction = await storage.getPredictionByMatchId(existingMatch.id);
            if (prediction) {
              console.log(`[SYNC] NRL match needs grading: ${awayCompetitor.team.abbreviation} @ ${homeCompetitor.team.abbreviation}`);
              await autoGradeMatch(existingMatch.id);
            }
          }
        }
      } else {
        await storage.createMatch(matchData);
      }
      synced++;
    } catch (error) {
      console.error(`[SYNC] Error syncing NRL match ${event.id}:`, error);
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

      // Use league-scoped lookup so EPL teams don't collide with UCL teams sharing the same name.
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

      const existingMatch = await storage.getMatchByExternalId(event.id);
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
        await storage.updateMatch(existingMatch.id, safeMatchData);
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
  console.log(`[SYNC] Syncing AFL matches for ${resolvedYear} season...`);

  const { getAFLGames, getAFLTeams } = await import('./services/squiggle-api');

  const [games, teams] = await Promise.all([
    getAFLGames(resolvedYear),
    getAFLTeams(),
  ]);

  if (!games.length) {
    console.log('[SYNC] No AFL games found for current year.');
    return 0;
  }

  const teamMap = new Map(teams.map(t => [t.id, t]));
  let synced = 0;

  for (const game of games) {
    try {
      const squiggleHome = teamMap.get(game.hteamid);
      const squiggleAway = teamMap.get(game.ateamid);
      const homeTeamName = game.hteam;
      const awayTeamName = game.ateam;
      // Skip games with no team names (e.g. unscheduled finals with TBD opponents)
      if (!homeTeamName || !awayTeamName) continue;
      const homeAbbrev = squiggleHome?.abbrev ?? homeTeamName.substring(0, 3).toUpperCase();
      const awayAbbrev = squiggleAway?.abbrev ?? awayTeamName.substring(0, 3).toUpperCase();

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

      const externalId = `afl-${game.id}`;
      const existingMatch = await storage.getMatchByExternalId(externalId);

      const matchStatus: 'SCHEDULED' | 'LIVE' | 'FINAL' =
        game.complete === 100 ? 'FINAL'
        : game.complete > 0   ? 'LIVE'
        : 'SCHEDULED';

      // Parse the game date — Squiggle uses "YYYY-MM-DD HH:MM:SS" with an offset tz field
      const startTime = new Date(game.unixtime * 1000);

      const matchData: InsertMatch = {
        externalId,
        sport: 'AFL',
        league: 'AFL',
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        startTime,
        status: matchStatus,
        scoreHome: game.hscore ?? 0,
        scoreAway: game.ascore ?? 0,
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
    
    // AFL uses the Squiggle API — sync once if any live AFL matches exist
    const hasLiveAFL = liveMatches.some(m => m.league === "AFL");
    if (hasLiveAFL) {
      await syncAFLMatches();
    }

    // Update each live match from ESPN play-by-play
    for (const match of liveMatches) {
      try {
        // Skip AFL — handled above; skip old-format MLB records (mlb-{gamePk}) which are already FINAL
        if (match.league === "AFL") continue;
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
          case "NRL":
            // NRL uses numeric league ID "3" (not the slug "nrl")
            url = `${ESPN_BASE_URL}/rugby-league/3/summary?event=${match.externalId}`;
            break;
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

// Automatic grading function for completed matches
export async function autoGradeMatch(matchId: string): Promise<void> {
  try {
    const match = await storage.getMatch(matchId);
    if (!match) {
      console.log(`[AUTO-GRADE] Match ${matchId} not found`);
      return;
    }

    // Check if already graded
    const existingGrading = await storage.getGradingByMatchId(matchId);
    if (existingGrading) {
      console.log(`[AUTO-GRADE] Match ${matchId} already graded`);
      return;
    }

    // Guard: sports that can't end in a draw (MLB, NBA, AFL, NHL) should never
    // be graded when both scores are 0 — that means ESPN marked the status FINAL
    // before populating the final scores.  We defer and let the next sync retry.
    const noDrawLeagues = ['MLB', 'NBA', 'AFL', 'NFL', 'NHL'];
    if (noDrawLeagues.includes(match.league) && match.scoreHome === 0 && match.scoreAway === 0) {
      console.log(`[AUTO-GRADE] Skipping ${match.league} match ${matchId} — scores not yet populated (0-0). Will retry on next sync.`);
      return;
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

    // Grade prop tip if one exists for this NBA game (must happen after player stats are saved)
    if (match.sport?.toLowerCase() === 'basketball' && match.league === 'NBA') {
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
            const marketMap: Record<string, number | null> = {
              points: statRow.points,
              rebounds: statRow.rebounds,
              assists: statRow.assists,
              threes: statRow.threePointersMade,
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
    if (homeTeam && awayTeam) {
      try {
        const { generatePostMortemAnalysis } = await import("./post-mortem-generator");
        postMortemAnalysis = await generatePostMortemAnalysis({
          match,
          prediction,
          homeTeam,
          awayTeam,
          actualWinner: officialResult,
          isMachineCorrect, // Pass this to customize analysis type
        });
      } catch (error) {
        console.error("[AUTO-GRADE] Failed to generate post-mortem:", error);
        postMortemAnalysis = "The Machine's analysis system encountered an error while processing this result.";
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
      finalizedAt: new Date(),
    });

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
