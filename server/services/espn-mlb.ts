import memoizee from "memoizee";
import { wrapServiceCall } from '../utils/serviceWrapper';

const BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb";

export const ESPN_MLB_TEAM_ID_MAPPING: Record<string, string> = {
  'Arizona Diamondbacks': '29',
  'Athletics': '11',
  'Oakland Athletics': '11',
  'Sacramento Athletics': '11',
  'Atlanta Braves': '15',
  'Baltimore Orioles': '1',
  'Boston Red Sox': '2',
  'Chicago Cubs': '16',
  'Chicago White Sox': '4',
  'Cincinnati Reds': '17',
  'Cleveland Guardians': '5',
  'Cleveland Indians': '5',
  'Colorado Rockies': '27',
  'Detroit Tigers': '6',
  'Houston Astros': '18',
  'Kansas City Royals': '7',
  'Los Angeles Angels': '3',
  'Los Angeles Dodgers': '19',
  'Miami Marlins': '28',
  'Milwaukee Brewers': '8',
  'Minnesota Twins': '9',
  'New York Mets': '21',
  'New York Yankees': '10',
  'Philadelphia Phillies': '22',
  'Pittsburgh Pirates': '23',
  'San Diego Padres': '25',
  'San Francisco Giants': '26',
  'Seattle Mariners': '12',
  'St. Louis Cardinals': '24',
  'Tampa Bay Rays': '30',
  'Texas Rangers': '13',
  'Toronto Blue Jays': '14',
  'Washington Nationals': '20',
};

export const ESPN_MLB_TEAM_ABBR_MAP: Record<string, string> = {
  'Arizona Diamondbacks': 'ARI',
  'Athletics': 'ATH',
  'Oakland Athletics': 'ATH',
  'Atlanta Braves': 'ATL',
  'Baltimore Orioles': 'BAL',
  'Boston Red Sox': 'BOS',
  'Chicago Cubs': 'CHC',
  'Chicago White Sox': 'CHW',
  'Cincinnati Reds': 'CIN',
  'Cleveland Guardians': 'CLE',
  'Colorado Rockies': 'COL',
  'Detroit Tigers': 'DET',
  'Houston Astros': 'HOU',
  'Kansas City Royals': 'KC',
  'Los Angeles Angels': 'LAA',
  'Los Angeles Dodgers': 'LAD',
  'Miami Marlins': 'MIA',
  'Milwaukee Brewers': 'MIL',
  'Minnesota Twins': 'MIN',
  'New York Mets': 'NYM',
  'New York Yankees': 'NYY',
  'Philadelphia Phillies': 'PHI',
  'Pittsburgh Pirates': 'PIT',
  'San Diego Padres': 'SD',
  'San Francisco Giants': 'SF',
  'Seattle Mariners': 'SEA',
  'St. Louis Cardinals': 'STL',
  'Tampa Bay Rays': 'TB',
  'Texas Rangers': 'TEX',
  'Toronto Blue Jays': 'TOR',
  'Washington Nationals': 'WSH',
};

export interface MLBInjuryReport {
  playerName: string;
  status: string;
  description: string;
  teamName?: string;
  date?: string;
}

export interface MLBProbablePitcher {
  id: string;
  fullName: string;
  displayName: string;
}

export interface MLBPitcherSeasonStats {
  era: number | null;
  whip: number | null;
  wins: number | null;
  losses: number | null;
  strikeouts: number | null;
  inningsPitched: number | null;
}

export interface MLBTeamSeasonStats {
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

async function fetchJSON(url: string): Promise<any> {
  return wrapServiceCall(`[ESPN-MLB] ${url}`, async () => {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return res.json();
  }, null);
}

async function getTeamSeasonStatsUncached(teamName: string): Promise<MLBTeamSeasonStats | null> {
  const espnId = ESPN_MLB_TEAM_ID_MAPPING[teamName];
  if (!espnId) return null;

  const data = await fetchJSON(`${BASE_URL}/teams/${espnId}`);
  if (!data?.team?.record?.items) return null;

  const overall = data.team.record.items.find((i: any) => i.type === 'total');
  if (!overall?.stats) return null;

  const stat = (name: string) => {
    const s = overall.stats.find((s: any) => s.name === name);
    return s ? Number(s.value) : 0;
  };

  return {
    wins: stat('wins'),
    losses: stat('losses'),
    homeWins: stat('homeWins'),
    homeLosses: stat('homeLosses'),
    roadWins: stat('roadWins'),
    roadLosses: stat('roadLosses'),
    avgRunsFor: stat('avgPointsFor'),
    avgRunsAgainst: stat('avgPointsAgainst'),
    winPercent: stat('winPercent'),
  };
}

export const getMLBTeamSeasonStats = memoizee(getTeamSeasonStatsUncached, {
  promise: true,
  maxAge: 60 * 60 * 1000,
  preFetch: true,
});

async function getInjuriesFromGameSummary(espnEventId: string): Promise<MLBInjuryReport[]> {
  const data = await fetchJSON(`${BASE_URL}/summary?event=${espnEventId}`);
  if (!data?.injuries) return [];

  const injuries: MLBInjuryReport[] = [];
  for (const teamGroup of data.injuries) {
    const teamName = teamGroup.team?.displayName || '';
    for (const inj of teamGroup.injuries || []) {
      injuries.push({
        playerName: inj.athlete?.displayName || inj.athlete?.fullName || 'Unknown',
        status: inj.status || 'Injured',
        description: inj.details?.detail || inj.details?.type || '',
        teamName,
      });
    }
  }
  return injuries;
}

async function findESPNEventId(homeTeamName: string, awayTeamName: string, dateStr: string): Promise<string | null> {
  const homeId = ESPN_MLB_TEAM_ID_MAPPING[homeTeamName];
  const awayId = ESPN_MLB_TEAM_ID_MAPPING[awayTeamName];

  const yyyymmdd = /^\d{8}$/.test(dateStr) ? dateStr : dateStr.replace(/-/g, '');
  const data = await fetchJSON(`${BASE_URL}/scoreboard?dates=${yyyymmdd}`);
  if (!data?.events) return null;

  for (const event of data.events) {
    const competitors = event.competitions?.[0]?.competitors || [];
    const home = competitors.find((c: any) => c.homeAway === 'home');
    const away = competitors.find((c: any) => c.homeAway === 'away');
    if (
      (homeId && home?.team?.id === homeId) ||
      (home?.team?.displayName === homeTeamName)
    ) {
      if (
        (awayId && away?.team?.id === awayId) ||
        (away?.team?.displayName === awayTeamName)
      ) {
        return event.id;
      }
    }
  }
  return null;
}

export async function getMLBInjuries(homeTeam: string, awayTeam: string, dateStr?: string): Promise<MLBInjuryReport[]> {
  return wrapServiceCall('[ESPN-MLB] getMLBInjuries', async () => {
    const date = dateStr || new Date().toISOString().slice(0, 10);
    const eventId = await findESPNEventId(homeTeam, awayTeam, date);
    if (!eventId) return [];
    return getInjuriesFromGameSummary(eventId);
  }, []);
}

async function getProbablePitchersUncached(espnEventId: string): Promise<{ home: MLBProbablePitcher | null; away: MLBProbablePitcher | null }> {
  const data = await fetchJSON(`${BASE_URL}/summary?event=${espnEventId}`);
  const competitors = data?.header?.competitions?.[0]?.competitors || [];

  const extract = (ha: string): MLBProbablePitcher | null => {
    const comp = competitors.find((c: any) => c.homeAway === ha);
    const prob = comp?.probables?.[0];
    if (!prob?.athlete) return null;
    return {
      id: String(prob.athlete.id),
      fullName: prob.athlete.fullName || prob.athlete.displayName || 'Unknown',
      displayName: prob.athlete.displayName || prob.athlete.fullName || 'Unknown',
    };
  };

  return { home: extract('home'), away: extract('away') };
}

export const getMLBProbablePitchers = memoizee(getProbablePitchersUncached, {
  promise: true,
  maxAge: 3 * 60 * 60 * 1000,
  preFetch: true,
});

async function getPitcherStatsUncached(athleteId: string): Promise<MLBPitcherSeasonStats | null> {
  const data = await fetchJSON(`https://site.web.api.espn.com/apis/common/v3/sports/baseball/mlb/athletes/${athleteId}/stats`);
  if (!data) return null;

  const cats = data.categories || data.splits?.categories || [];
  const find = (cat: string, stat: string): number | null => {
    const c = cats.find((c: any) => c.abbreviation === cat || c.name === cat);
    if (!c?.stats) return null;
    const labels = data.labels || data.splits?.labels || [];
    const idx = labels.indexOf(stat);
    return idx >= 0 ? Number(c.stats[idx]) : null;
  };

  const pitching = cats.find((c: any) =>
    c.type === 'pitching' || c.abbreviation?.toLowerCase() === 'p' || c.name?.toLowerCase()?.includes('pitch')
  );

  const getStatByName = (statName: string): number | null => {
    if (!pitching?.stats) return null;
    const labels = data.labels || pitching.labels || [];
    const idx = labels.findIndex((l: string) => l === statName || l?.toLowerCase() === statName.toLowerCase());
    return idx >= 0 ? Number(pitching.stats[idx]) : null;
  };

  return {
    era: getStatByName('ERA') ?? find('ERA', 'ERA'),
    whip: getStatByName('WHIP') ?? find('WHIP', 'WHIP'),
    wins: getStatByName('W') ?? find('W', 'W'),
    losses: getStatByName('L') ?? find('L', 'L'),
    strikeouts: getStatByName('SO') ?? find('SO', 'SO'),
    inningsPitched: getStatByName('IP') ?? find('IP', 'IP'),
  };
}

export const getMLBPitcherSeasonStats = memoizee(getPitcherStatsUncached, {
  promise: true,
  maxAge: 6 * 60 * 60 * 1000,
  preFetch: true,
});

async function getTeamRosterUncached(teamName: string): Promise<string[]> {
  const espnId = ESPN_MLB_TEAM_ID_MAPPING[teamName];
  if (!espnId) return [];

  const data = await fetchJSON(`${BASE_URL}/teams/${espnId}/roster`);
  if (!data?.athletes) return [];

  const all: any[] = Array.isArray(data.athletes)
    ? data.athletes.flatMap((g: any) => g.items || g)
    : [];

  return all
    .filter((a: any) => a?.displayName || a?.fullName)
    .slice(0, 20)
    .map((a: any) => {
      const pos = a.position?.abbreviation || a.position?.name || '';
      const name = a.displayName || a.fullName;
      return pos ? `${name} (${pos})` : name;
    });
}

export const getMLBRoster = memoizee(getTeamRosterUncached, {
  promise: true,
  maxAge: 24 * 60 * 60 * 1000,
  preFetch: true,
});

export async function getMLBTopPlayers(teamName: string, limit = 5): Promise<string> {
  const players = await getMLBRoster(teamName);
  if (!players.length) return `Roster data unavailable for ${teamName}`;
  return players.slice(0, limit).join(', ');
}

export const getTeamTopPlayers = getMLBTopPlayers;
export const MLB_TEAM_ABBR_MAP = ESPN_MLB_TEAM_ABBR_MAP;

/**
 * Enriched pitcher info: probable pitcher + their season stats combined.
 */
export interface MLBPitcherMatchupInfo {
  pitcher: MLBProbablePitcher | null;
  stats: MLBPitcherSeasonStats | null;
}

export interface MLBGamePitchers {
  home: MLBPitcherMatchupInfo;
  away: MLBPitcherMatchupInfo;
}

/**
 * Convenience function: find the ESPN event ID for a game, then fetch both
 * probable pitchers plus their season stats in parallel.
 * Returns null pitchers/stats gracefully if ESPN data is unavailable.
 */
export async function getMLBGamePitchers(
  homeTeamName: string,
  awayTeamName: string,
  matchDate: Date,
): Promise<MLBGamePitchers> {
  const empty: MLBGamePitchers = {
    home: { pitcher: null, stats: null },
    away: { pitcher: null, stats: null },
  };
  try {
    const dateStr = matchDate.toISOString().slice(0, 10);
    const eventId = await findESPNEventId(homeTeamName, awayTeamName, dateStr);
    if (!eventId) return empty;

    const pitchers = await getMLBProbablePitchers(eventId);

    const [homeStats, awayStats] = await Promise.all([
      pitchers.home ? getMLBPitcherSeasonStats(pitchers.home.id) : Promise.resolve(null),
      pitchers.away ? getMLBPitcherSeasonStats(pitchers.away.id) : Promise.resolve(null),
    ]);

    return {
      home: { pitcher: pitchers.home, stats: homeStats },
      away: { pitcher: pitchers.away, stats: awayStats },
    };
  } catch {
    return empty;
  }
}
