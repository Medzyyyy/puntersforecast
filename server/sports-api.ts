import { storage } from "./storage";
import type { InsertMatch, InsertTeam } from "@shared/schema";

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

export async function syncNBAMatches(date?: string): Promise<number> {
  console.log(`[SYNC] Syncing NBA matches for ${date || "today"}...`);

  const events = await fetchNBAScoreboard(date);
  let synced = 0;

  for (const event of events) {
    try {
      const competition = event.competitions[0];
      if (!competition) continue;

      const homeCompetitor = competition.competitors.find((c) => c.homeAway === "home");
      const awayCompetitor = competition.competitors.find((c) => c.homeAway === "away");

      if (!homeCompetitor || !awayCompetitor) continue;

      let homeTeam = await storage.getTeamByName(homeCompetitor.team.displayName);
      if (!homeTeam) {
        const teamData: InsertTeam = {
          name: homeCompetitor.team.displayName,
          shortCode: homeCompetitor.team.abbreviation,
          abbreviation: homeCompetitor.team.abbreviation,
          logo: homeCompetitor.team.logo || "",
          league: "NBA",
        };
        await storage.createTeam(teamData);
        homeTeam = await storage.getTeamByName(homeCompetitor.team.displayName);
      }

      let awayTeam = await storage.getTeamByName(awayCompetitor.team.displayName);
      if (!awayTeam) {
        const teamData: InsertTeam = {
          name: awayCompetitor.team.displayName,
          shortCode: awayCompetitor.team.abbreviation,
          abbreviation: awayCompetitor.team.abbreviation,
          logo: awayCompetitor.team.logo || "",
          league: "NBA",
        };
        await storage.createTeam(teamData);
        awayTeam = await storage.getTeamByName(awayCompetitor.team.displayName);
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

export async function syncEPLMatches(date?: string): Promise<number> {
  console.log(`[SYNC] Syncing EPL matches for ${date || "today"}...`);

  const events = await fetchEPLScoreboard(date);
  let synced = 0;

  for (const event of events) {
    try {
      const competition = event.competitions[0];
      if (!competition) continue;

      const homeCompetitor = competition.competitors.find((c) => c.homeAway === "home");
      const awayCompetitor = competition.competitors.find((c) => c.homeAway === "away");

      if (!homeCompetitor || !awayCompetitor) continue;

      let homeTeam = await storage.getTeamByName(homeCompetitor.team.displayName);
      if (!homeTeam) {
        const teamData: InsertTeam = {
          name: homeCompetitor.team.displayName,
          shortCode: homeCompetitor.team.abbreviation,
          abbreviation: homeCompetitor.team.abbreviation,
          logo: homeCompetitor.team.logo || "",
          league: "EPL",
        };
        await storage.createTeam(teamData);
        homeTeam = await storage.getTeamByName(homeCompetitor.team.displayName);
      }

      let awayTeam = await storage.getTeamByName(awayCompetitor.team.displayName);
      if (!awayTeam) {
        const teamData: InsertTeam = {
          name: awayCompetitor.team.displayName,
          shortCode: awayCompetitor.team.abbreviation,
          abbreviation: awayCompetitor.team.abbreviation,
          logo: awayCompetitor.team.logo || "",
          league: "EPL",
        };
        await storage.createTeam(teamData);
        awayTeam = await storage.getTeamByName(awayCompetitor.team.displayName);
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
        await storage.updateMatch(existingMatch.id, matchData);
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

export async function updateLiveScores(): Promise<void> {
  console.log("[SYNC] Updating live scores...");

  try {
    await Promise.all([
      syncNBAMatches(),
      syncEPLMatches(),
    ]);
  } catch (error) {
    console.error("[SYNC] Error updating live scores:", error);
  }
}
