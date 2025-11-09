/**
 * DEPRECATED: This file is no longer used.
 * We now use ESPN Hidden API for NBA rosters and data.
 * See server/services/espn-nba.ts for the replacement.
 * This file is kept for reference only.
 */

import memoizee from "memoizee";

const API_KEY = process.env.API_SPORTS_BASKETBALL_KEY;
const BASE_URL = "https://v1.basketball.api-sports.io";

if (!API_KEY) {
  console.warn("[API-SPORTS-BASKETBALL] WARNING: API_SPORTS_BASKETBALL_KEY not set");
}

// Team name mapping for API-Sports Basketball compatibility
// Our DB uses shorter names, but the API requires full team names
const TEAM_NAME_MAPPING: Record<string, string> = {
  'LA Clippers': 'Los Angeles Clippers',
  'LA Lakers': 'Los Angeles Lakers',
  // Add more mappings as needed
};

function normalizeTeamName(teamName: string): string {
  return TEAM_NAME_MAPPING[teamName] || teamName;
}

interface PlayerStats {
  playerId: string;
  playerName: string;
  position: string;
  jerseyNumber: string;
  points: number;
  rebounds: number;
  assists: number;
  fieldGoalPct: number;
  gamesPlayed: number;
}

interface TeamRoster {
  teamId: string;
  teamName: string;
  players: PlayerStats[];
}

async function makeApiRequest(endpoint: string, params: Record<string, string> = {}) {
  if (!API_KEY) {
    console.warn(`[API-SPORTS-BASKETBALL] Skipping ${endpoint} - no API key`);
    return null;
  }

  const url = new URL(endpoint, BASE_URL);
  Object.entries(params).forEach(([key, value]) => {
    url.searchParams.append(key, value);
  });

  try {
    const response = await fetch(url.toString(), {
      headers: {
        "x-apisports-key": API_KEY,
      },
    });

    if (!response.ok) {
      console.error(`[API-SPORTS-BASKETBALL] HTTP ${response.status} for ${endpoint}`);
      return null;
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error(`[API-SPORTS-BASKETBALL] Error fetching ${endpoint}:`, error);
    return null;
  }
}

async function getTeamIdByName(teamName: string, league: string = "12"): Promise<string | null> {
  const normalizedName = normalizeTeamName(teamName);
  const data = await makeApiRequest("/teams", {
    league,
    season: "2024-2025",
    search: normalizedName,
  });

  if (!data || !data.response || data.response.length === 0) {
    console.warn(`[API-SPORTS-BASKETBALL] No team found for: ${teamName} (normalized: ${normalizedName})`);
    return null;
  }

  return data.response[0].id.toString();
}

async function getTeamRosterUncached(teamName: string, league: string = "12"): Promise<TeamRoster | null> {
  const teamId = await getTeamIdByName(teamName, league);
  
  if (!teamId) {
    return null;
  }

  const data = await makeApiRequest("/players", {
    team: teamId,
    season: "2024-2025",
  });

  if (!data || !data.response || data.response.length === 0) {
    console.warn(`[API-SPORTS-BASKETBALL] No roster found for team: ${teamName}`);
    return null;
  }

  const players: PlayerStats[] = data.response.slice(0, 10).map((playerData: any) => ({
    playerId: playerData.id?.toString() || "",
    playerName: playerData.name || "Unknown",
    position: playerData.position || "N/A",
    jerseyNumber: playerData.number || "N/A",
    points: 0,
    rebounds: 0,
    assists: 0,
    fieldGoalPct: 0,
    gamesPlayed: 0,
  }));

  return {
    teamId,
    teamName,
    players,
  };
}

async function getPlayerStatsUncached(playerId: string, season: string = "2024-2025"): Promise<PlayerStats | null> {
  // Note: API-Sports Basketball API doesn't currently provide detailed player statistics
  // This function is kept for future enhancement when stats become available
  return null;
}

export const getTeamRoster = memoizee(getTeamRosterUncached, {
  promise: true,
  maxAge: 24 * 60 * 60 * 1000,
  preFetch: true,
});

export const getPlayerStats = memoizee(getPlayerStatsUncached, {
  promise: true,
  maxAge: 6 * 60 * 60 * 1000,
  preFetch: true,
});

export async function getTeamTopPlayers(teamName: string, league: string = "12", limit: number = 5): Promise<string> {
  const roster = await getTeamRoster(teamName, league);
  
  if (!roster || roster.players.length === 0) {
    return `Roster data unavailable for ${teamName}`;
  }

  // API-Sports Basketball doesn't provide player statistics yet
  // Return current roster with positions only
  const topPlayers = roster.players.slice(0, limit);
  
  return topPlayers
    .map(p => {
      const parts = [`${p.playerName}`];
      if (p.position && p.position !== "N/A") {
        parts.push(`(${p.position})`);
      }
      if (p.jerseyNumber && p.jerseyNumber !== "N/A") {
        parts.push(`#${p.jerseyNumber}`);
      }
      return parts.join(" ");
    })
    .join(", ");
}
