import memoizee from "memoizee";
import { wrapServiceCall } from '../utils/serviceWrapper';

const BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1";
const SUMMARY_BASE_URL = "https://site.web.api.espn.com/apis/site/v2/sports/soccer/eng.1";

// ESPN Team ID mapping for EPL teams
export const EPL_TEAM_ESPN_ID_MAPPING: Record<string, string> = {
  'Arsenal': '359',
  'Aston Villa': '362',
  'Bournemouth': '349',
  'Brentford': '337',
  'Brighton': '365',
  'Burnley': '379',
  'Chelsea': '363',
  'Crystal Palace': '384',
  'Everton': '368',
  'Fulham': '370',
  'Leeds': '357',
  'Leicester': '375',
  'Liverpool': '364',
  'Luton': '389',
  'Man City': '382',
  'Man United': '360',
  'Manchester City': '382',
  'Manchester United': '360',
  'Newcastle': '361',
  'Nottingham Forest': '393',
  'Nottm Forest': '393',
  'Sheffield United': '399',
  'Southampton': '376',
  'Spurs': '367',
  'Tottenham': '367',
  'Tottenham Hotspur': '367',
  'West Ham': '371',
  'West Ham United': '371',
  'Wolves': '380',
  'Wolverhampton Wanderers': '380',
  'AFC Bournemouth': '349',
  'Brighton & Hove Albion': '365',
  'Leeds United': '357',
  'Leicester City': '375',
  'Newcastle United': '361',
  'Sunderland': '455',
};

interface PlayerInfo {
  playerId: string;
  playerName: string;
  position: string;
  jerseyNumber: string;
  nationality?: string;
  age?: number;
}

interface TeamRoster {
  teamId: string;
  teamName: string;
  players: PlayerInfo[];
}

interface MatchEvent {
  time: { elapsed: number; extra: number | null };
  team: { id: number; name: string };
  player: { id: number; name: string };
  assist?: { id: number; name: string };
  type: string;
  detail: string;
  comments: string | null;
}

async function makeApiRequest(endpoint: string): Promise<any> {
  return wrapServiceCall(`[ESPN-EPL] ${endpoint}`, async () => {
    const response = await fetch(endpoint);

    if (!response.ok) {
      console.error(`[ESPN-EPL] HTTP ${response.status} for ${endpoint}`);
      return null;
    }

    return await response.json();
  }, null);
}

async function getTeamRosterUncached(teamName: string): Promise<TeamRoster | null> {
  const espnTeamId = EPL_TEAM_ESPN_ID_MAPPING[teamName];
  
  if (!espnTeamId) {
    console.warn(`[ESPN-EPL] No ESPN team ID mapping for: ${teamName}`);
    return null;
  }

  const data = await makeApiRequest(`${BASE_URL}/teams/${espnTeamId}`);

  if (!data || !data.team) {
    console.warn(`[ESPN-EPL] No team data found for: ${teamName}`);
    return null;
  }

  const team = data.team;
  
  // ESPN returns athletes grouped in team.athletes.items (array of group objects)
  // Each group has items array with actual athlete data
  // For soccer, there are multiple role groups (e.g., Goalkeeper, Defender, Midfielder, Forward)
  let allAthletes: any[] = [];
  
  if (team.athletes?.items && Array.isArray(team.athletes.items)) {
    // Flatten all groups into a single array
    allAthletes = team.athletes.items.flatMap((group: any) => group.items || []);
  } else if (Array.isArray(team.athletes)) {
    // Fallback for older/different API response format
    allAthletes = team.athletes;
  }

  const players: PlayerInfo[] = allAthletes.slice(0, 25).map((athlete: any) => ({
    playerId: athlete.id?.toString() || "",
    playerName: athlete.displayName || athlete.fullName || "Unknown",
    position: athlete.position?.abbreviation || athlete.position?.displayName || "N/A",
    jerseyNumber: athlete.jersey || "N/A",
    nationality: athlete.citizenship || undefined,
    age: athlete.age || undefined,
  }));

  return {
    teamId: espnTeamId,
    teamName: team.displayName || teamName,
    players,
  };
}

export const getTeamRoster = memoizee(getTeamRosterUncached, {
  promise: true,
  maxAge: 24 * 60 * 60 * 1000, // Cache for 24 hours
  preFetch: true,
});

export async function getTeamTopPlayers(teamName: string, limit: number = 5): Promise<string> {
  const roster = await getTeamRoster(teamName);
  
  if (!roster || roster.players.length === 0) {
    return `Roster data unavailable for ${teamName}`;
  }

  const topPlayers = roster.players.slice(0, limit);
  
  // Group by position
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

// Get match events from ESPN (replaces API-Sports play-by-play)
export async function getMatchEvents(espnGameId: string): Promise<MatchEvent[]> {
  const data = await makeApiRequest(`${SUMMARY_BASE_URL}/summary?event=${espnGameId}`);

  if (!data || !data.commentary) {
    console.warn(`[ESPN-EPL] No match data found for game ${espnGameId}`);
    return [];
  }

  // ESPN uses "commentary" for play-by-play events
  const commentary = data.commentary || [];
  
  // Convert ESPN commentary to match event format
  const events: MatchEvent[] = commentary
    .filter((item: any) => item.type && item.team)
    .map((item: any) => ({
      time: { 
        elapsed: item.clock?.displayValue ? parseInt(item.clock.displayValue) : 0,
        extra: null 
      },
      team: { 
        id: item.team?.id || 0, 
        name: item.team?.displayName || "Unknown" 
      },
      player: { 
        id: 0, 
        name: item.athletesInvolved?.[0]?.displayName || "Unknown" 
      },
      assist: item.athletesInvolved?.[1] ? { 
        id: 0, 
        name: item.athletesInvolved[1].displayName 
      } : undefined,
      type: item.type?.text || "Unknown",
      detail: item.text || "",
      comments: item.text || null,
    }));

  return events;
}

// Find ESPN game ID by searching the scoreboard for a specific date
export async function findGameId(
  date: string, // Format: YYYYMMDD
  homeTeamName: string,
  awayTeamName: string
): Promise<string | null> {
  const data = await makeApiRequest(`${BASE_URL}/scoreboard?dates=${date}`);

  if (!data || !data.events || data.events.length === 0) {
    console.warn(`[ESPN-EPL] No games found for ${date}`);
    return null;
  }

  // Get ESPN team IDs for matching
  const homeEspnId = EPL_TEAM_ESPN_ID_MAPPING[homeTeamName];
  const awayEspnId = EPL_TEAM_ESPN_ID_MAPPING[awayTeamName];

  if (!homeEspnId || !awayEspnId) {
    console.warn(`[ESPN-EPL] Missing team ID mapping for ${homeTeamName} or ${awayTeamName}`);
    return null;
  }

  // Find matching game
  for (const event of data.events) {
    const competitors = event.competitions?.[0]?.competitors || [];
    
    const homeTeam = competitors.find((c: any) => c.homeAway === 'home');
    const awayTeam = competitors.find((c: any) => c.homeAway === 'away');

    if (homeTeam?.id === homeEspnId && awayTeam?.id === awayEspnId) {
      console.log(`[ESPN-EPL] Found game ${event.id} for ${homeTeamName} vs ${awayTeamName}`);
      return event.id;
    }
  }

  console.warn(`[ESPN-EPL] No matching game for ${homeTeamName} vs ${awayTeamName} on ${date}`);
  return null;
}

// Get EPL injuries from ESPN
interface EPLInjury {
  player: string;
  status: string;
  type: string;
}

async function getTeamInjuriesUncached(teamName: string): Promise<EPLInjury[]> {
  const espnTeamId = EPL_TEAM_ESPN_ID_MAPPING[teamName];
  
  if (!espnTeamId) {
    console.warn(`[ESPN-EPL] No ESPN team ID for injuries: ${teamName}`);
    return [];
  }

  const data = await makeApiRequest(`https://sports.core.api.espn.com/v2/sports/soccer/leagues/eng.1/teams/${espnTeamId}/injuries`);

  if (!data || !data.items) {
    return [];
  }

  const injuries: EPLInjury[] = data.items.map((item: any) => ({
    player: item.athlete?.displayName || "Unknown",
    status: item.details?.type || "Injured",
    type: item.status || "Unknown",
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
    console.log(`[ESPN-EPL] Found ${combined.length} injuries (${homeInjuries.length} for ${homeTeamName}, ${awayInjuries.length} for ${awayTeamName})`);
  }

  return combined;
}

// ─────────────────────────────────────────────────────────────────────────────
// Player boxscore (used by nightly stats backfill)
// ─────────────────────────────────────────────────────────────────────────────

export interface EPLPlayerStatRow {
  matchId: string;
  teamId: string;
  playerName: string;
  playerApiId: string | null;
  position: string | null;
  isStarter: boolean;
  minutes: string;
  goals: number | null;
  shots: number | null;
  shotsOnTarget: number | null;
  passes: number | null;
  passesCompleted: number | null;
  tackles: number | null;
  interceptions: number | null;
  foulsCommitted: number | null;
  foulsSuffered: number | null;
  yellowCards: number | null;
  redCards: number | null;
  saves: number | null;
}

/**
 * Fetch ESPN soccer summary boxscore and parse per-player stats.
 * `espnEventId` is the ESPN event ID stored in matches.externalId for EPL.
 */
export async function fetchEPLPlayerStats(
  espnEventId: string,
  matchId: string,
  espnHomeTeamId: string | null,
  espnAwayTeamId: string | null,
  internalHomeTeamId: string,
  internalAwayTeamId: string,
): Promise<EPLPlayerStatRow[]> {
  const data = await makeApiRequest(`${SUMMARY_BASE_URL}/summary?event=${espnEventId}`);
  // ESPN soccer summary: per-player stats are under `rosters[].roster[].stats`
  // (an array of `{name, value, displayValue}` objects), NOT under `boxscore.players`.
  const rosters = data?.rosters;
  if (!Array.isArray(rosters) || rosters.length === 0) return [];

  const pickNum = (statsArr: any[], ...names: string[]): number | null => {
    for (const n of names) {
      const s = statsArr.find((x: any) => x?.name === n);
      if (s && s.value !== undefined && s.value !== null) {
        const v = Number(s.value);
        if (Number.isFinite(v)) return v;
      }
    }
    return null;
  };

  const rows: EPLPlayerStatRow[] = [];

  for (const rosterGroup of rosters) {
    const espnTeamId = String(rosterGroup.team?.id ?? "");
    let teamId: string | null = null;
    if (espnHomeTeamId && espnTeamId === espnHomeTeamId) teamId = internalHomeTeamId;
    else if (espnAwayTeamId && espnTeamId === espnAwayTeamId) teamId = internalAwayTeamId;
    else if (rosterGroup.homeAway === "home") teamId = internalHomeTeamId;
    else if (rosterGroup.homeAway === "away") teamId = internalAwayTeamId;
    if (!teamId) continue;

    const players = rosterGroup.roster ?? [];
    for (const p of players) {
      const ath = p.athlete ?? {};
      if (!ath.displayName) continue;
      const statsArr: any[] = Array.isArray(p.stats) ? p.stats : [];
      const appearances = pickNum(statsArr, "appearances");
      const subIn = pickNum(statsArr, "subIns") ?? 0;
      // Skip unused subs (no appearance) so our rolling-window math stays clean.
      if (!appearances && !subIn && !p.starter && !p.subbedIn) continue;

      rows.push({
        matchId,
        teamId,
        playerName: ath.displayName,
        playerApiId: ath.id ? String(ath.id) : null,
        position: p.position?.abbreviation ?? null,
        isStarter: p.starter === true,
        minutes: "", // ESPN soccer summary does not expose per-player minutes
        goals: pickNum(statsArr, "totalGoals", "goals"),
        shots: pickNum(statsArr, "totalShots", "shots"),
        shotsOnTarget: pickNum(statsArr, "shotsOnTarget"),
        passes: pickNum(statsArr, "totalPasses", "passes"),
        passesCompleted: pickNum(statsArr, "accuratePasses"),
        tackles: pickNum(statsArr, "totalTackles", "tackles"),
        interceptions: pickNum(statsArr, "totalInterceptions", "interceptions"),
        foulsCommitted: pickNum(statsArr, "foulsCommitted"),
        foulsSuffered: pickNum(statsArr, "foulsSuffered"),
        yellowCards: pickNum(statsArr, "yellowCards"),
        redCards: pickNum(statsArr, "redCards"),
        saves: pickNum(statsArr, "saves"),
      });
    }
  }

  return rows;
}
