import memoizee from "memoizee";
import { wrapServiceCall } from '../utils/serviceWrapper';

const BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const CORE_API_URL = "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl";

export const NFL_TEAM_ESPN_ID_MAPPING: Record<string, string> = {
  'Arizona Cardinals': '22',
  'Atlanta Falcons': '1',
  'Baltimore Ravens': '33',
  'Buffalo Bills': '2',
  'Carolina Panthers': '29',
  'Chicago Bears': '3',
  'Cincinnati Bengals': '4',
  'Cleveland Browns': '5',
  'Dallas Cowboys': '6',
  'Denver Broncos': '7',
  'Detroit Lions': '8',
  'Green Bay Packers': '9',
  'Houston Texans': '34',
  'Indianapolis Colts': '11',
  'Jacksonville Jaguars': '30',
  'Kansas City Chiefs': '12',
  'Las Vegas Raiders': '13',
  'Los Angeles Chargers': '24',
  'Los Angeles Rams': '14',
  'Miami Dolphins': '15',
  'Minnesota Vikings': '16',
  'New England Patriots': '17',
  'New Orleans Saints': '18',
  'New York Giants': '19',
  'New York Jets': '20',
  'Philadelphia Eagles': '21',
  'Pittsburgh Steelers': '23',
  'San Francisco 49ers': '25',
  'Seattle Seahawks': '26',
  'Tampa Bay Buccaneers': '27',
  'Tennessee Titans': '10',
  'Washington Commanders': '28',
};

export const NFL_TEAM_ABBR_MAP: Record<string, string> = {
  'Arizona Cardinals': 'ARI',
  'Atlanta Falcons': 'ATL',
  'Baltimore Ravens': 'BAL',
  'Buffalo Bills': 'BUF',
  'Carolina Panthers': 'CAR',
  'Chicago Bears': 'CHI',
  'Cincinnati Bengals': 'CIN',
  'Cleveland Browns': 'CLE',
  'Dallas Cowboys': 'DAL',
  'Denver Broncos': 'DEN',
  'Detroit Lions': 'DET',
  'Green Bay Packers': 'GB',
  'Houston Texans': 'HOU',
  'Indianapolis Colts': 'IND',
  'Jacksonville Jaguars': 'JAX',
  'Kansas City Chiefs': 'KC',
  'Las Vegas Raiders': 'LV',
  'Los Angeles Chargers': 'LAC',
  'Los Angeles Rams': 'LAR',
  'Miami Dolphins': 'MIA',
  'Minnesota Vikings': 'MIN',
  'New England Patriots': 'NE',
  'New Orleans Saints': 'NO',
  'New York Giants': 'NYG',
  'New York Jets': 'NYJ',
  'Philadelphia Eagles': 'PHI',
  'Pittsburgh Steelers': 'PIT',
  'San Francisco 49ers': 'SF',
  'Seattle Seahawks': 'SEA',
  'Tampa Bay Buccaneers': 'TB',
  'Tennessee Titans': 'TEN',
  'Washington Commanders': 'WSH',
};

interface PlayerInfo {
  playerId: string;
  playerName: string;
  position: string;
  jerseyNumber: string;
  age?: number;
}

interface TeamRoster {
  teamId: string;
  teamName: string;
  players: PlayerInfo[];
}

export interface NFLInjuryReport {
  playerName: string;
  status: string;
  description: string;
  date?: string;
  teamName?: string;
}

async function makeApiRequest(endpoint: string): Promise<any> {
  return wrapServiceCall(`[ESPN-NFL] ${endpoint}`, async () => {
    const response = await fetch(endpoint);

    if (!response.ok) {
      console.error(`[ESPN-NFL] HTTP ${response.status} for ${endpoint}`);
      return null;
    }

    return await response.json();
  }, null);
}

async function getTeamRosterUncached(teamName: string): Promise<TeamRoster | null> {
  const espnTeamId = NFL_TEAM_ESPN_ID_MAPPING[teamName];
  
  if (!espnTeamId) {
    console.warn(`[ESPN-NFL] No ESPN team ID mapping for: ${teamName}`);
    return null;
  }

  const data = await makeApiRequest(`${BASE_URL}/teams/${espnTeamId}`);

  if (!data || !data.team) {
    console.warn(`[ESPN-NFL] No team data found for: ${teamName}`);
    return null;
  }

  const team = data.team;
  let allAthletes: any[] = [];
  
  if (team.athletes?.items && Array.isArray(team.athletes.items)) {
    allAthletes = team.athletes.items.flatMap((group: any) => group.items || []);
  } else if (Array.isArray(team.athletes)) {
    allAthletes = team.athletes;
  }

  const players: PlayerInfo[] = allAthletes.slice(0, 20).map((athlete: any) => ({
    playerId: athlete.id?.toString() || "",
    playerName: athlete.displayName || athlete.fullName || "Unknown",
    position: athlete.position?.abbreviation || athlete.position?.displayName || "N/A",
    jerseyNumber: athlete.jersey || "N/A",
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
  maxAge: 24 * 60 * 60 * 1000,
  preFetch: true,
});

const injuryCache = new Map<string, { data: NFLInjuryReport[]; timestamp: number }>();
const CACHE_TTL = 1000 * 60 * 60;

export async function getNFLInjuries(homeTeam: string, awayTeam: string): Promise<NFLInjuryReport[]> {
  const homeId = NFL_TEAM_ESPN_ID_MAPPING[homeTeam];
  const awayId = NFL_TEAM_ESPN_ID_MAPPING[awayTeam];
  
  if (!homeId || !awayId) {
    console.warn(`[ESPN-NFL] Could not find team IDs for ${homeTeam} or ${awayTeam}`);
    return [];
  }
  
  const cacheKey = `${homeId}-${awayId}`;
  const cached = injuryCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }
  
  return wrapServiceCall('[ESPN-NFL] getNFLInjuries', async () => {
    const injuries: NFLInjuryReport[] = [];

    for (const [teamName, teamId] of [[homeTeam, homeId], [awayTeam, awayId]]) {
      const response = await fetch(`${CORE_API_URL}/teams/${teamId}/injuries`);
      if (response.ok) {
        const data = await response.json();
        if (data.items && Array.isArray(data.items)) {
          for (const item of data.items) {
            const injuryData = await fetch(item.$ref).then(r => r.json()).catch(() => null);
            if (injuryData && injuryData.athlete) {
              const athleteData = await fetch(injuryData.athlete.$ref).then(r => r.json()).catch(() => null);
              injuries.push({
                playerName: athleteData?.displayName || 'Unknown',
                status: injuryData.status || 'Unknown',
                description: injuryData.longComment || injuryData.shortComment || 'Injury details unavailable',
                date: injuryData.date,
                teamName: teamName as string,
              });
            }
          }
        }
      }
    }

    injuryCache.set(cacheKey, { data: injuries, timestamp: Date.now() });
    return injuries;
  }, []);
}

export async function getTeamTopPlayers(teamName: string, limit: number = 5): Promise<string> {
  const roster = await getTeamRoster(teamName);
  
  if (!roster || roster.players.length === 0) {
    return `Roster data unavailable for ${teamName}`;
  }

  const topPlayers = roster.players.slice(0, limit);
  
  return topPlayers
    .map(p => {
      const parts = [`${p.playerName}`];
      if (p.position && p.position !== "N/A") {
        parts.push(`(${p.position})`);
      }
      return parts.join(" ");
    })
    .join(", ");
}

// ─────────────────────────────────────────────────────────────────────────────
// Player boxscore (used by nightly stats backfill)
// ─────────────────────────────────────────────────────────────────────────────

const NFL_SUMMARY_BASE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";

export interface NFLPlayerStatRow {
  matchId: string;
  teamId: string;
  playerName: string;
  playerApiId: string | null;
  position: string | null;
  isStarter: boolean;
  minutes: string;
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
  // Defensive stats — populated from the ESPN boxscore "defensive" stat group
  // for the SAME endpoint already in use; no new data source.
  tackles: number | null;
  interceptions: number | null;
  sacks: number | null;
}

/**
 * Fetch ESPN NFL summary and parse per-player passing/rushing/receiving stats.
 * `espnEventId` is the ESPN event ID stored in matches.externalId.
 */
export async function fetchNFLPlayerStats(
  espnEventId: string,
  matchId: string,
  espnHomeTeamId: string | null,
  espnAwayTeamId: string | null,
  internalHomeTeamId: string,
  internalAwayTeamId: string,
): Promise<NFLPlayerStatRow[]> {
  let data: any = null;
  try {
    const res = await fetch(`${NFL_SUMMARY_BASE}/summary?event=${espnEventId}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    data = await res.json();
  } catch {
    return [];
  }
  const teamGroups = data?.boxscore?.players;
  if (!Array.isArray(teamGroups) || teamGroups.length === 0) return [];

  // playerName -> partial row
  const byPlayer = new Map<string, NFLPlayerStatRow>();
  const num = (idx: number, stats: string[]): number | null => {
    if (idx < 0) return null;
    const v = stats[idx];
    if (v === undefined || v === null || v === "-" || v === "") return null;
    const n = parseInt(String(v).split(/[\/\-]/)[0], 10);
    return Number.isFinite(n) ? n : null;
  };

  for (const teamGroup of teamGroups) {
    const espnTeamId = String(teamGroup.team?.id ?? "");
    let teamId: string | null = null;
    if (espnHomeTeamId && espnTeamId === espnHomeTeamId) teamId = internalHomeTeamId;
    else if (espnAwayTeamId && espnTeamId === espnAwayTeamId) teamId = internalAwayTeamId;
    if (!teamId) continue;

    const statGroups = teamGroup.statistics ?? [];
    for (const grp of statGroups) {
      const groupName: string = String(grp.name ?? "").toLowerCase();
      const keys: string[] = Array.isArray(grp.keys) ? grp.keys : [];
      const labels: string[] = Array.isArray(grp.labels) ? grp.labels : [];
      const athletes = grp.athletes ?? [];

      const idxOf = (...names: string[]): number => {
        for (const n of names) {
          const ki = keys.indexOf(n);
          if (ki >= 0) return ki;
          const li = labels.indexOf(n);
          if (li >= 0) return li;
        }
        return -1;
      };

      // ESPN keys per group:
      //   passing:   completions/passingAttempts (C/ATT), passingYards (YDS), passingTouchdowns (TD), interceptions (INT)
      //   rushing:   rushingAttempts (CAR), rushingYards (YDS), rushingTouchdowns (TD)
      //   receiving: receptions (REC), receivingTargets (TGTS), receivingYards (YDS), receivingTouchdowns (TD)
      const compAttIdx = idxOf("completions/passingAttempts", "C/ATT");
      const passYdsIdx = idxOf("passingYards", "YDS");
      const passTDIdx = idxOf("passingTouchdowns", "TD");
      const intIdx = idxOf("interceptions", "INT");
      const rushAttIdx = idxOf("rushingAttempts", "CAR");
      const rushYdsIdx = idxOf("rushingYards", "YDS");
      const rushTDIdx = idxOf("rushingTouchdowns", "TD");
      const recIdx = idxOf("receptions", "REC");
      const tgtsIdx = idxOf("receivingTargets", "TGTS");
      const recYdsIdx = idxOf("receivingYards", "YDS");
      const recTDIdx = idxOf("receivingTouchdowns", "TD");
      // Defensive group: ESPN exposes total tackles ("totalTackles" / "TOT"),
      // defensive interceptions ("defensiveInterceptions" / "INT"), and sacks
      // ("sacks" / "SACK") in the same "defensive" stat group.
      const totTackleIdx = idxOf("totalTackles", "TOT");
      const defIntIdx = idxOf("defensiveInterceptions", "INT");
      const sacksIdx = idxOf("sacks", "SACK");

      for (const a of athletes) {
        const ath = a.athlete ?? {};
        if (!ath.displayName) continue;
        const stats: string[] = Array.isArray(a.stats) ? a.stats : [];
        const key = `${teamId}|${ath.displayName}`;
        let row = byPlayer.get(key);
        if (!row) {
          row = {
            matchId,
            teamId,
            playerName: ath.displayName,
            playerApiId: ath.id ? String(ath.id) : null,
            position: ath.position?.abbreviation ?? null,
            isStarter: a.starter === true,
            minutes: "",
            passingYards: null,
            passingTouchdowns: null,
            passAttempts: null,
            passCompletions: null,
            interceptionsThrown: null,
            rushingYards: null,
            rushingTouchdowns: null,
            rushingAttempts: null,
            receivingYards: null,
            receivingTouchdowns: null,
            receptions: null,
            targets: null,
            tackles: null,
            interceptions: null,
            sacks: null,
          };
          byPlayer.set(key, row);
        }

        if (groupName.includes("pass")) {
          // C/ATT is "X/Y" — split to get both halves
          if (compAttIdx >= 0) {
            const v = stats[compAttIdx] ?? "";
            const m = String(v).match(/^(\d+)\/(\d+)/);
            if (m) {
              row.passCompletions = parseInt(m[1], 10);
              row.passAttempts = parseInt(m[2], 10);
            }
          }
          row.passingYards = num(passYdsIdx, stats);
          row.passingTouchdowns = num(passTDIdx, stats);
          row.interceptionsThrown = num(intIdx, stats);
        } else if (groupName.includes("rush")) {
          row.rushingAttempts = num(rushAttIdx, stats);
          row.rushingYards = num(rushYdsIdx, stats);
          row.rushingTouchdowns = num(rushTDIdx, stats);
        } else if (groupName.includes("receiv")) {
          row.receptions = num(recIdx, stats);
          row.targets = num(tgtsIdx, stats);
          row.receivingYards = num(recYdsIdx, stats);
          row.receivingTouchdowns = num(recTDIdx, stats);
        } else if (groupName.includes("defensiv") || groupName.includes("defense")) {
          // Defenders show up here. We map total tackles → tackles, defensive
          // INTs → interceptions (NOT interceptionsThrown which is the QB
          // stat), and sacks → sacks. ESPN sometimes returns sacks as a
          // decimal (e.g. "1.5" for a half-sack); we round to the nearest int
          // because the schema column is integer (acceptable approximation
          // when aggregated across multiple games).
          if (totTackleIdx >= 0) row.tackles = num(totTackleIdx, stats);
          if (defIntIdx >= 0) row.interceptions = num(defIntIdx, stats);
          if (sacksIdx >= 0) {
            const v = stats[sacksIdx];
            if (v !== undefined && v !== null && v !== "-" && v !== "") {
              const f = parseFloat(String(v));
              if (Number.isFinite(f)) row.sacks = Math.round(f);
            }
          }
        }
      }
    }
  }

  return Array.from(byPlayer.values());
}
