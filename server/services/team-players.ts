/**
 * Unified team player profile service.
 * Returns player roster + importance ratings for all supported leagues using
 * their respective live API sources (same approach as NBA uses box scores).
 *
 * NBA  → getTeamPlayerImpacts() from player-impact-calculator (box scores)
 * EPL  → ESPN soccer roster + injury API
 * NFL  → ESPN NFL roster + injury API
 * MLB  → ESPN MLB roster + injury API
 * AFL  → afltables.com season game stats (disposals as importance proxy)
 */

import { EPL_TEAM_ESPN_ID_MAPPING } from './espn-epl';
import { NFL_TEAM_ESPN_ID_MAPPING } from './espn-nfl';
import { ESPN_MLB_TEAM_ID_MAPPING } from './espn-mlb';

export interface PlayerProfileEntry {
  playerName: string;
  tier: 'HIGH' | 'MEDIUM' | 'LOW';
  netRating: number;
  projectedMinutes: number;
  importanceRating: number;
  roleTag: string;
  status: string;
  injuryDescription: string | null;
}

// ── Position → importance helpers ────────────────────────────────────────────

type PosMap = Record<string, [number, string]>;

const NFL_POS: PosMap = {
  QB: [10, 'QUARTERBACK'], RB: [8, 'RUNNING BACK'], FB: [6, 'FULLBACK'],
  WR: [7, 'RECEIVER'], TE: [7, 'TIGHT END'],
  DE: [7, 'PASS RUSHER'], OLB: [7, 'PASS RUSHER'], EDGE: [7, 'PASS RUSHER'],
  CB: [6, 'CORNER'], S: [6, 'SAFETY'], SS: [6, 'SAFETY'], FS: [6, 'SAFETY'],
  DT: [5, 'D-LINE'], NT: [5, 'D-LINE'],
  LB: [5, 'LINEBACKER'], ILB: [5, 'LINEBACKER'], MLB: [5, 'LINEBACKER'],
  C: [4, 'O-LINE'], G: [4, 'O-LINE'], T: [4, 'O-LINE'], OG: [4, 'O-LINE'], OT: [4, 'O-LINE'],
  K: [2, 'SPECIAL TEAMS'], P: [2, 'SPECIAL TEAMS'], LS: [2, 'SPECIAL TEAMS'],
};

const EPL_POS: PosMap = {
  F: [8, 'FORWARD'], ST: [8, 'STRIKER'], CF: [8, 'STRIKER'],
  SS: [8, 'SECOND STRIKER'], FW: [8, 'FORWARD'],
  AM: [8, 'ATTACKING MID'], CAM: [8, 'ATTACKING MID'],
  MF: [6, 'MIDFIELDER'], CM: [6, 'MIDFIELDER'],
  DM: [5, 'DEFENSIVE MID'], CDM: [5, 'DEFENSIVE MID'],
  LM: [6, 'MIDFIELDER'], RM: [6, 'MIDFIELDER'],
  LW: [6, 'WINGER'], RW: [6, 'WINGER'], WF: [6, 'WINGER'], W: [6, 'WINGER'],
  DF: [4, 'DEFENDER'], CB: [4, 'CENTRE-BACK'],
  LB: [4, 'FULLBACK'], RB: [4, 'FULLBACK'],
  LWB: [4, 'WING-BACK'], RWB: [4, 'WING-BACK'],
  GK: [3, 'GOALKEEPER'], G: [3, 'GOALKEEPER'],
};

const MLB_POS: PosMap = {
  SP: [9, 'STARTER'], CP: [5, 'CLOSER'], RP: [3, 'BULLPEN'],
  C: [7, 'CATCHER'], SS: [7, 'INFIELD'],
  '1B': [5, 'INFIELD'], '2B': [5, 'INFIELD'], '3B': [5, 'INFIELD'],
  LF: [6, 'OUTFIELD'], CF: [6, 'OUTFIELD'], RF: [6, 'OUTFIELD'], OF: [6, 'OUTFIELD'],
  DH: [6, 'DESIGNATED HITTER'],
};

function posLookup(map: PosMap, pos: string, fallback: [number, string]): [number, string] {
  return map[pos?.toUpperCase()?.trim() ?? ''] ?? fallback;
}

function toTier(imp: number): 'HIGH' | 'MEDIUM' | 'LOW' {
  if (imp >= 8) return 'HIGH';
  if (imp >= 5) return 'MEDIUM';
  return 'LOW';
}

async function safeFetch(url: string): Promise<any> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    return res.ok ? res.json() : null;
  } catch {
    return null;
  }
}

// ── EPL ──────────────────────────────────────────────────────────────────────

async function getEPLTeamPlayers(teamName: string): Promise<PlayerProfileEntry[]> {
  const espnId = EPL_TEAM_ESPN_ID_MAPPING[teamName];
  if (!espnId) return [];

  const [rosterData, { getTeamInjuries }] = await Promise.all([
    safeFetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/teams/${espnId}/roster`),
    import('./espn-epl'),
  ]);

  const injuredList = await getTeamInjuries(teamName).catch(() => []);
  const injuryMap = new Map(injuredList.map(i => [i.player.toLowerCase(), i]));

  const all: any[] = (rosterData?.athletes ?? []).flatMap((g: any) => g.items ?? [g]).filter(Boolean);
  if (all.length === 0) return [];

  return all
    .filter((p: any) => p?.displayName || p?.fullName)
    .map((p: any) => {
      const name: string = p.displayName ?? p.fullName;
      const pos: string = p.position?.abbreviation ?? p.position?.name ?? '';
      const [imp, role] = posLookup(EPL_POS, pos, [5, pos || 'PLAYER']);
      const injury = injuryMap.get(name.toLowerCase());
      return {
        playerName: name,
        tier: toTier(imp),
        netRating: 0,
        projectedMinutes: 0,
        importanceRating: imp,
        roleTag: role,
        status: injury ? 'OUT' : 'ACTIVE',
        injuryDescription: injury ? (injury.type ?? null) : null,
      };
    })
    .sort((a, b) => b.importanceRating - a.importanceRating);
}

// ── NFL ──────────────────────────────────────────────────────────────────────

async function getNFLTeamPlayers(teamName: string): Promise<PlayerProfileEntry[]> {
  const espnId = NFL_TEAM_ESPN_ID_MAPPING[teamName];
  if (!espnId) return [];

  const [rosterData, injuryData] = await Promise.all([
    safeFetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${espnId}/roster`),
    safeFetch(`https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/teams/${espnId}/injuries`),
  ]);

  const injuryMap = new Map<string, string>();
  for (const item of injuryData?.items ?? []) {
    const name = item.athlete?.displayName?.toLowerCase();
    const desc = item.details?.fantasyStatus?.description ?? item.status?.type?.description ?? 'Injured';
    if (name) injuryMap.set(name, desc);
  }

  let all: any[] = (rosterData?.athletes ?? []).flatMap((g: any) => g.items ?? [g]).filter(Boolean);

  if (all.length === 0) {
    const altData = await safeFetch(
      `https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${espnId}?enable=roster`
    );
    const teamAthletes = altData?.team?.athletes?.items ?? [];
    all = teamAthletes.flatMap((g: any) => g.items ?? []).filter(Boolean);
  }

  if (all.length === 0) return [];

  return all
    .filter((p: any) => p?.displayName || p?.fullName)
    .map((p: any) => {
      const name: string = p.displayName ?? p.fullName;
      const pos: string = p.position?.abbreviation ?? '';
      const [imp, role] = posLookup(NFL_POS, pos, [4, pos || 'PLAYER']);
      const injured = injuryMap.has(name.toLowerCase());
      return {
        playerName: name,
        tier: toTier(imp),
        netRating: 0,
        projectedMinutes: 0,
        importanceRating: imp,
        roleTag: role,
        status: injured ? 'OUT' : 'ACTIVE',
        injuryDescription: injured ? injuryMap.get(name.toLowerCase()) ?? null : null,
      };
    })
    .sort((a, b) => b.importanceRating - a.importanceRating);
}

// ── MLB ──────────────────────────────────────────────────────────────────────

async function getMLBTeamPlayers(teamName: string): Promise<PlayerProfileEntry[]> {
  const espnId = ESPN_MLB_TEAM_ID_MAPPING[teamName];
  if (!espnId) return [];

  const [rosterData, injuryData] = await Promise.all([
    safeFetch(`https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/teams/${espnId}/roster`),
    safeFetch(`https://sports.core.api.espn.com/v2/sports/baseball/leagues/mlb/teams/${espnId}/injuries`),
  ]);

  const injuryMap = new Map<string, string>();
  for (const item of injuryData?.items ?? []) {
    const name = item.athlete?.displayName?.toLowerCase();
    const desc = item.details?.fantasyStatus?.description ?? item.status?.type?.description ?? 'Injured';
    if (name) injuryMap.set(name, desc);
  }

  const all: any[] = (rosterData?.athletes ?? []).flatMap((g: any) => g.items ?? [g]).filter(Boolean);
  if (all.length === 0) return [];

  return all
    .filter((p: any) => p?.displayName || p?.fullName)
    .map((p: any) => {
      const name: string = p.displayName ?? p.fullName;
      const pos: string = p.position?.abbreviation ?? p.position?.name ?? '';
      const [imp, role] = posLookup(MLB_POS, pos, [5, pos || 'PLAYER']);
      const injured = injuryMap.has(name.toLowerCase());
      return {
        playerName: name,
        tier: toTier(imp),
        netRating: 0,
        projectedMinutes: 0,
        importanceRating: imp,
        roleTag: role,
        status: injured ? 'OUT' : 'ACTIVE',
        injuryDescription: injured ? injuryMap.get(name.toLowerCase()) ?? null : null,
      };
    })
    .sort((a, b) => b.importanceRating - a.importanceRating);
}

// ── AFL ──────────────────────────────────────────────────────────────────────

async function getAFLTeamPlayers(teamName: string): Promise<PlayerProfileEntry[]> {
  try {
    const { getAFLTeamPlayerSeasonStats } = await import('./afltables');
    const year = new Date().getFullYear();
    const players = await getAFLTeamPlayerSeasonStats(teamName, year);
    if (!players.length) return [];

    return players.map(p => {
      const disp = p.avgDisposals;
      let imp = 5;
      if (disp >= 28) imp = 9;
      else if (disp >= 22) imp = 7;
      else if (disp >= 16) imp = 5;
      else if (disp >= 10) imp = 3;
      else imp = 2;

      let role = 'PLAYER';
      if (p.avgHitOuts >= 8) role = 'RUCKMAN';
      else if (p.avgGoals >= 2) role = 'FORWARD';
      else if (disp >= 20) role = 'MIDFIELDER';
      else if (disp >= 12) role = 'PLAYER';
      else role = 'DEFENDER';

      return {
        playerName: p.name,
        tier: toTier(imp),
        netRating: 0,
        projectedMinutes: 0,
        importanceRating: imp,
        roleTag: role,
        status: 'ACTIVE',
        injuryDescription: null,
      };
    });
  } catch {
    return [];
  }
}

// ── Soccer position map (shared across EPL / La Liga / Bundesliga / UCL / MLS) ─

const SOCCER_POS: PosMap = {
  F: [8, 'FORWARD'], ST: [8, 'STRIKER'], CF: [8, 'STRIKER'],
  SS: [8, 'SECOND STRIKER'], FW: [8, 'FORWARD'],
  AM: [8, 'ATTACKING MID'], CAM: [8, 'ATTACKING MID'],
  MF: [6, 'MIDFIELDER'], CM: [6, 'MIDFIELDER'],
  DM: [5, 'DEFENSIVE MID'], CDM: [5, 'DEFENSIVE MID'],
  LM: [6, 'MIDFIELDER'], RM: [6, 'MIDFIELDER'],
  LW: [6, 'WINGER'], RW: [6, 'WINGER'], WF: [6, 'WINGER'], W: [6, 'WINGER'],
  DF: [4, 'DEFENDER'], CB: [4, 'CENTRE-BACK'],
  LB: [4, 'FULLBACK'], RB: [4, 'FULLBACK'],
  LWB: [4, 'WING-BACK'], RWB: [4, 'WING-BACK'],
  GK: [3, 'GOALKEEPER'], G: [3, 'GOALKEEPER'],
};

// ESPN soccer league slugs for the premium soccer leagues
const SOCCER_LEAGUE_SLUGS: Record<string, string> = {
  LA_LIGA: 'esp.1',
  BUNDESLIGA: 'ger.1',
  UCL: 'uefa.champions',
  MLS: 'usa.1',
  EPL: 'eng.1',
};

// ── Generic ESPN Soccer (La Liga / Bundesliga / UCL / MLS) ──────────────────

async function getESPNSoccerTeamPlayers(teamName: string, leagueSlug: string): Promise<PlayerProfileEntry[]> {
  // Step 1: find team ESPN ID by searching all teams for this league
  const teamsData = await safeFetch(
    `https://site.api.espn.com/apis/site/v2/sports/soccer/${leagueSlug}/teams`
  );
  const allTeams: Array<{ id: string; displayName: string; name: string; shortDisplayName: string }> =
    (teamsData?.sports?.[0]?.leagues?.[0]?.teams ?? []).map((t: { team: { id: string; displayName: string; name: string; shortDisplayName: string } }) => t.team);

  const nameLower = teamName.toLowerCase();
  const found = allTeams.find(t =>
    t.displayName?.toLowerCase() === nameLower ||
    t.name?.toLowerCase() === nameLower ||
    t.shortDisplayName?.toLowerCase() === nameLower ||
    t.displayName?.toLowerCase().includes(nameLower) ||
    nameLower.includes(t.displayName?.toLowerCase() ?? '')
  );
  if (!found) return [];

  // Step 2: fetch roster for found team
  const rosterData = await safeFetch(
    `https://site.api.espn.com/apis/site/v2/sports/soccer/${leagueSlug}/teams/${found.id}/roster`
  );
  const all: Array<{ displayName?: string; fullName?: string; position?: { abbreviation?: string; name?: string } }> =
    (rosterData?.athletes ?? []).flatMap((g: { items?: unknown[]; displayName?: string }) => g.items ?? [g]).filter(Boolean);
  if (all.length === 0) return [];

  return all
    .filter(p => p?.displayName || p?.fullName)
    .map(p => {
      const name = p.displayName ?? p.fullName ?? '';
      const pos = p.position?.abbreviation ?? p.position?.name ?? '';
      const [imp, role] = posLookup(SOCCER_POS, pos, [5, pos || 'PLAYER']);
      return {
        playerName: name,
        tier: toTier(imp),
        netRating: 0,
        projectedMinutes: 0,
        importanceRating: imp,
        roleTag: role,
        status: 'ACTIVE',
        injuryDescription: null,
      };
    })
    .sort((a, b) => b.importanceRating - a.importanceRating);
}

// ── NHL ───────────────────────────────────────────────────────────────────────

const NHL_POS: PosMap = {
  C: [8, 'CENTER'], LW: [7, 'LEFT WING'], RW: [7, 'RIGHT WING'], W: [7, 'WINGER'],
  D: [6, 'DEFENSEMAN'], LD: [6, 'DEFENSEMAN'], RD: [6, 'DEFENSEMAN'],
  G: [5, 'GOALIE'], GK: [5, 'GOALIE'],
  F: [7, 'FORWARD'],
};

async function getNHLTeamPlayers(teamName: string): Promise<PlayerProfileEntry[]> {
  // Look up NHL team ESPN ID dynamically
  const teamsData = await safeFetch(
    'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/teams'
  );
  const allTeams: Array<{ id: string; displayName: string; name: string; shortDisplayName: string }> =
    (teamsData?.sports?.[0]?.leagues?.[0]?.teams ?? []).map((t: { team: { id: string; displayName: string; name: string; shortDisplayName: string } }) => t.team);

  const nameLower = teamName.toLowerCase();
  const found = allTeams.find(t =>
    t.displayName?.toLowerCase() === nameLower ||
    t.name?.toLowerCase() === nameLower ||
    t.shortDisplayName?.toLowerCase() === nameLower ||
    t.displayName?.toLowerCase().includes(nameLower) ||
    nameLower.includes(t.displayName?.toLowerCase() ?? '')
  );
  if (!found) return [];

  const rosterData = await safeFetch(
    `https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/teams/${found.id}/roster`
  );
  const all: Array<{ displayName?: string; fullName?: string; position?: { abbreviation?: string; name?: string } }> =
    (rosterData?.athletes ?? []).flatMap((g: { items?: unknown[]; displayName?: string }) => g.items ?? [g]).filter(Boolean);
  if (all.length === 0) return [];

  return all
    .filter(p => p?.displayName || p?.fullName)
    .map(p => {
      const name = p.displayName ?? p.fullName ?? '';
      const pos = p.position?.abbreviation ?? p.position?.name ?? '';
      const [imp, role] = posLookup(NHL_POS, pos, [5, pos || 'PLAYER']);
      return {
        playerName: name,
        tier: toTier(imp),
        netRating: 0,
        projectedMinutes: 0,
        importanceRating: imp,
        roleTag: role,
        status: 'ACTIVE',
        injuryDescription: null,
      };
    })
    .sort((a, b) => b.importanceRating - a.importanceRating);
}

// ── Unified entry point ───────────────────────────────────────────────────────

export async function getTeamPlayersForProfile(
  teamName: string,
  league: string
): Promise<{ hasData: boolean; players: PlayerProfileEntry[]; message?: string }> {
  try {
    let players: PlayerProfileEntry[] = [];

    if (league === 'EPL') players = await getEPLTeamPlayers(teamName);
    else if (league === 'NFL') players = await getNFLTeamPlayers(teamName);
    else if (league === 'MLB') players = await getMLBTeamPlayers(teamName);
    else if (league === 'AFL') players = await getAFLTeamPlayers(teamName);
    else if (league === 'NHL') players = await getNHLTeamPlayers(teamName);
    else if (SOCCER_LEAGUE_SLUGS[league]) {
      players = await getESPNSoccerTeamPlayers(teamName, SOCCER_LEAGUE_SLUGS[league]);
    }

    return {
      hasData: players.length > 0,
      players,
      message: players.length === 0 ? `No player data available for ${teamName}` : undefined,
    };
  } catch (err) {
    console.error(`[TEAM-PLAYERS] Error for ${teamName} (${league}):`, err);
    return { hasData: false, players: [], message: 'Player data temporarily unavailable' };
  }
}
