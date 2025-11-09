/**
 * DEPRECATED: This file is no longer used.
 * We now use ESPN Hidden API for EPL rosters, play-by-play, and data.
 * See server/services/espn-epl.ts for the replacement.
 * This file is kept for reference only.
 */

import memoizee from "memoizee";

const API_KEY = process.env.API_SPORTS_BASKETBALL_KEY; // Same key works for football
const BASE_URL = "https://v3.football.api-sports.io";

if (!API_KEY) {
  console.warn("[API-SPORTS-FOOTBALL] WARNING: API_SPORTS_BASKETBALL_KEY not set");
}

// Team name mapping for API-Sports Football compatibility
const TEAM_NAME_MAPPING: Record<string, string> = {
  'Man City': 'Manchester City',
  'Man United': 'Manchester United',
  'Newcastle': 'Newcastle United',
  'Wolves': 'Wolverhampton Wanderers',
  'Brighton': 'Brighton & Hove Albion',
  'West Ham': 'West Ham United',
  'Nottm Forest': 'Nottingham Forest',
  'Nottingham Forest': 'Nottingham',
  // Add more as needed
};

function normalizeTeamName(teamName: string): string {
  return TEAM_NAME_MAPPING[teamName] || teamName;
}

interface PlayerInfo {
  playerId: string;
  playerName: string;
  position: string;
  jerseyNumber: string;
  nationality: string;
  age: number;
}

interface TeamRoster {
  teamId: string;
  teamName: string;
  players: PlayerInfo[];
}

async function makeApiRequest(endpoint: string, params: Record<string, string> = {}) {
  if (!API_KEY) {
    console.warn(`[API-SPORTS-FOOTBALL] Skipping ${endpoint} - no API key`);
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
      console.error(`[API-SPORTS-FOOTBALL] HTTP ${response.status} for ${endpoint}`);
      return null;
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error(`[API-SPORTS-FOOTBALL] Error fetching ${endpoint}:`, error);
    return null;
  }
}

async function getTeamIdByName(teamName: string, league: string = "39"): Promise<string | null> {
  const normalizedName = normalizeTeamName(teamName);
  // Use current year for EPL season (e.g., 2024-2025 season uses "2025")
  const currentSeason = new Date().getFullYear().toString();
  
  // Fetch all teams for the league/season (search parameter doesn't work well)
  const data = await makeApiRequest("/teams", {
    league, // 39 = Premier League
    season: currentSeason,
  });

  if (!data || !data.response || data.response.length === 0) {
    console.warn(`[API-SPORTS-FOOTBALL] No teams found for league ${league} season ${currentSeason}`);
    return null;
  }

  // Find team by name matching (case-insensitive, partial match)
  const team = data.response.find((item: any) => {
    const apiTeamName = item.team.name.toLowerCase();
    const searchName = normalizedName.toLowerCase();
    return apiTeamName.includes(searchName) || searchName.includes(apiTeamName);
  });

  if (!team) {
    console.warn(`[API-SPORTS-FOOTBALL] No team found for: ${teamName} (normalized: ${normalizedName})`);
    return null;
  }

  console.log(`[API-SPORTS-FOOTBALL] Found team: ${team.team.name} (ID: ${team.team.id})`);
  return team.team.id.toString();
}

async function getTeamRosterUncached(teamName: string, league: string = "39"): Promise<TeamRoster | null> {
  const teamId = await getTeamIdByName(teamName, league);
  
  if (!teamId) {
    return null;
  }

  const data = await makeApiRequest("/players/squads", {
    team: teamId,
  });

  if (!data || !data.response || data.response.length === 0) {
    console.warn(`[API-SPORTS-FOOTBALL] No roster found for team: ${teamName}`);
    return null;
  }

  const squadData = data.response[0];
  const players: PlayerInfo[] = squadData.players.slice(0, 15).map((playerData: any) => ({
    playerId: playerData.id?.toString() || "",
    playerName: playerData.name || "Unknown",
    position: playerData.position || "N/A",
    jerseyNumber: playerData.number?.toString() || "N/A",
    nationality: playerData.nationality || "Unknown",
    age: playerData.age || 0,
  }));

  return {
    teamId,
    teamName,
    players,
  };
}

export const getTeamRoster = memoizee(getTeamRosterUncached, {
  promise: true,
  maxAge: 24 * 60 * 60 * 1000, // Cache for 24 hours
  preFetch: true,
});

export async function getTeamTopPlayers(teamName: string, league: string = "39", limit: number = 5): Promise<string> {
  const roster = await getTeamRoster(teamName, league);
  
  if (!roster || roster.players.length === 0) {
    return `Roster data unavailable for ${teamName}`;
  }

  const topPlayers = roster.players.slice(0, limit);
  
  // Group by position
  const positionGroups: Record<string, PlayerInfo[]> = {};
  topPlayers.forEach(p => {
    const pos = p.position || "Unknown";
    if (!positionGroups[pos]) positionGroups[pos] = [];
    positionGroups[pos].push(p);
  });

  // Format as readable list with positions
  const formatted = topPlayers
    .map(p => {
      const parts = [p.position, p.playerName];
      if (p.jerseyNumber && p.jerseyNumber !== "N/A") {
        parts.push(`(#${p.jerseyNumber})`);
      }
      return `- ${parts.join(": ")}`;
    })
    .join("\n");

  return formatted;
}

// Fetch live match events (goals, cards, substitutions) for a specific fixture
interface MatchEvent {
  time: { elapsed: number; extra: number | null };
  team: { id: number; name: string };
  player: { id: number; name: string };
  assist?: { id: number; name: string };
  type: string; // "Goal", "Card", "subst"
  detail: string; // "Normal Goal", "Yellow Card", "Substitution 1", etc.
  comments: string | null;
}

interface FixtureResponse {
  fixture: {
    id: number;
    status: { long: string; short: string; elapsed: number | null };
  };
  goals: { home: number | null; away: number | null };
  score: {
    fulltime: { home: number | null; away: number | null };
    halftime: { home: number | null; away: number | null };
  };
  events: MatchEvent[];
}

// Find API-Sports fixture ID by date and team names
export async function findFixtureId(
  date: string, // Format: YYYY-MM-DD
  homeTeamName: string,
  awayTeamName: string
): Promise<string | null> {
  if (!API_KEY) {
    console.warn('[API-SPORTS-FOOTBALL] Cannot search fixtures - no API key');
    return null;
  }

  const url = new URL('/fixtures', BASE_URL);
  url.searchParams.append('league', '39'); // EPL league ID
  url.searchParams.append('season', new Date(date).getFullYear().toString());
  url.searchParams.append('date', date);

  try {
    const response = await fetch(url.toString(), {
      headers: {
        "x-apisports-key": API_KEY,
      },
    });

    if (!response.ok) {
      console.error(`[API-SPORTS-FOOTBALL] HTTP ${response.status} searching fixtures for ${date}`);
      return null;
    }

    const data = await response.json();
    
    if (!data.response || data.response.length === 0) {
      console.warn(`[API-SPORTS-FOOTBALL] No fixtures found for ${date}`);
      return null;
    }

    // Normalize team names for matching
    const normalizedHome = normalizeTeamName(homeTeamName).toLowerCase();
    const normalizedAway = normalizeTeamName(awayTeamName).toLowerCase();

    // Find matching fixture
    for (const fixture of data.response) {
      const apiHome = fixture.teams?.home?.name?.toLowerCase() || '';
      const apiAway = fixture.teams?.away?.name?.toLowerCase() || '';

      // Check if team names match (exact or contains)
      const homeMatch = apiHome.includes(normalizedHome) || normalizedHome.includes(apiHome);
      const awayMatch = apiAway.includes(normalizedAway) || normalizedAway.includes(apiAway);

      if (homeMatch && awayMatch) {
        console.log(`[API-SPORTS-FOOTBALL] Found fixture ${fixture.fixture.id} for ${homeTeamName} vs ${awayTeamName}`);
        return fixture.fixture.id.toString();
      }
    }

    console.warn(`[API-SPORTS-FOOTBALL] No matching fixture for ${homeTeamName} vs ${awayTeamName} on ${date}`);
    return null;
  } catch (error) {
    console.error(`[API-SPORTS-FOOTBALL] Error searching fixtures:`, error);
    return null;
  }
}

export async function getFixtureEvents(fixtureId: string): Promise<MatchEvent[]> {
  if (!API_KEY) {
    console.warn('[API-SPORTS-FOOTBALL] Cannot fetch fixture events - no API key');
    return [];
  }

  const url = new URL('/fixtures', BASE_URL);
  url.searchParams.append('id', fixtureId);

  try {
    const response = await fetch(url.toString(), {
      headers: {
        "x-apisports-key": API_KEY,
      },
    });

    if (!response.ok) {
      console.error(`[API-SPORTS-FOOTBALL] HTTP ${response.status} for fixture ${fixtureId}`);
      return [];
    }

    const data = await response.json();
    
    if (!data.response || data.response.length === 0) {
      console.warn(`[API-SPORTS-FOOTBALL] No fixture data for ${fixtureId}`);
      return [];
    }

    const fixtureData: FixtureResponse = data.response[0];
    return fixtureData.events || [];
  } catch (error) {
    console.error(`[API-SPORTS-FOOTBALL] Error fetching fixture events for ${fixtureId}:`, error);
    return [];
  }
}

// Fetch EPL team injuries from API-Sports
interface EPLInjury {
  player: string;
  status: string; // e.g., "fitness", "Achilles tendon problems"
  type: string; // e.g., "Missing Fixture", "Doubtful"
}

async function getTeamInjuriesUncached(teamName: string): Promise<EPLInjury[]> {
  const teamId = await getTeamIdByName(teamName, "39");
  
  if (!teamId) {
    return [];
  }

  const data = await makeApiRequest("/injuries", {
    team: teamId,
  });

  if (!data || !data.response || data.response.length === 0) {
    return [];
  }

  const injuries: EPLInjury[] = data.response.map((item: any) => ({
    player: item.player.name || "Unknown",
    status: item.player.reason || "Injured",
    type: item.player.type || "Unknown",
  }));

  return injuries;
}

export const getTeamInjuries = memoizee(getTeamInjuriesUncached, {
  promise: true,
  maxAge: 60 * 60 * 1000, // Cache for 1 hour
  preFetch: true,
});

export async function getEPLInjuries(homeTeamName: string, awayTeamName: string): Promise<Array<{ team: string; player: string; status: string; type: string }>> {
  const [homeInjuries, awayInjuries] = await Promise.all([
    getTeamInjuries(homeTeamName),
    getTeamInjuries(awayTeamName),
  ]);

  const combined = [
    ...homeInjuries.map(inj => ({ team: homeTeamName, ...inj })),
    ...awayInjuries.map(inj => ({ team: awayTeamName, ...inj })),
  ];

  if (combined.length > 0) {
    console.log(`[API-SPORTS-FOOTBALL] Found ${combined.length} injuries (${homeInjuries.length} for ${homeTeamName}, ${awayInjuries.length} for ${awayTeamName})`);
  }

  return combined;
}
