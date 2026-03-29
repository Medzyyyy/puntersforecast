import memoizee from "memoizee";

const NBA_BASE = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";
const NFL_BASE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";

const NBA_TEAM_ESPN_ID: Record<string, string> = {
  'Atlanta Hawks': '1',
  'Boston Celtics': '2',
  'Brooklyn Nets': '17',
  'Charlotte Hornets': '30',
  'Chicago Bulls': '4',
  'Cleveland Cavaliers': '5',
  'Dallas Mavericks': '6',
  'Denver Nuggets': '7',
  'Detroit Pistons': '8',
  'Golden State Warriors': '9',
  'Houston Rockets': '10',
  'Indiana Pacers': '11',
  'LA Clippers': '12',
  'LA Lakers': '13',
  'Memphis Grizzlies': '29',
  'Miami Heat': '14',
  'Milwaukee Bucks': '15',
  'Minnesota Timberwolves': '16',
  'New Orleans Pelicans': '3',
  'New York Knicks': '18',
  'Oklahoma City Thunder': '25',
  'Orlando Magic': '19',
  'Philadelphia 76ers': '20',
  'Phoenix Suns': '21',
  'Portland Trail Blazers': '22',
  'Sacramento Kings': '23',
  'San Antonio Spurs': '24',
  'Toronto Raptors': '28',
  'Utah Jazz': '26',
  'Washington Wizards': '27',
};

const NFL_TEAM_ESPN_ID: Record<string, string> = {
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

export interface NBAAdvancedStats {
  teamName: string;
  ppg: number;
  tsPercent: number;
  astTovRatio: number;
  stealsPerGame: number;
  blocksPerGame: number;
  fgPct: number;
  threePct: number;
  ftPct: number;
  reboundsPerGame: number;
}

export interface NFLAdvancedStats {
  teamName: string;
  ppg: number;
  yardsPerGame: number;
  thirdDownConvPct: number;
  turnoverDifferential: number;
  yardsPerPassAttempt: number;
  rushingYardsPerGame: number;
  sacks: number;
  redzoneScoringPct: number;
}

async function fetchESPNStats(url: string): Promise<any> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function getStatValue(categories: any[], statName: string): number | null {
  for (const cat of categories) {
    for (const s of (cat.stats || [])) {
      if (s.name === statName && s.value !== undefined && s.value !== null) {
        return typeof s.value === 'number' ? s.value : parseFloat(s.value);
      }
    }
  }
  return null;
}

async function getNBAAdvancedStatsUncached(teamName: string): Promise<NBAAdvancedStats | null> {
  const espnId = NBA_TEAM_ESPN_ID[teamName];
  if (!espnId) {
    console.log(`[ESPN-ADVANCED] No ESPN ID for NBA team: ${teamName}`);
    return null;
  }
  const data = await fetchESPNStats(`${NBA_BASE}/teams/${espnId}/statistics`);
  if (!data?.results?.stats?.categories) return null;
  const cats = data.results.stats.categories;
  return {
    teamName,
    ppg: getStatValue(cats, 'avgPoints') ?? 0,
    tsPercent: (getStatValue(cats, 'shootingEfficiency') ?? 0) * 100,
    astTovRatio: getStatValue(cats, 'assistTurnoverRatio') ?? 0,
    stealsPerGame: getStatValue(cats, 'avgSteals') ?? 0,
    blocksPerGame: getStatValue(cats, 'avgBlocks') ?? 0,
    fgPct: getStatValue(cats, 'fieldGoalPct') ?? 0,
    threePct: getStatValue(cats, 'threePointPct') ?? 0,
    ftPct: getStatValue(cats, 'freeThrowPct') ?? 0,
    reboundsPerGame: getStatValue(cats, 'avgRebounds') ?? 0,
  };
}

async function getNFLAdvancedStatsUncached(teamName: string): Promise<NFLAdvancedStats | null> {
  const espnId = NFL_TEAM_ESPN_ID[teamName];
  if (!espnId) {
    console.log(`[ESPN-ADVANCED] No ESPN ID for NFL team: ${teamName}`);
    return null;
  }
  const data = await fetchESPNStats(`${NFL_BASE}/teams/${espnId}/statistics`);
  if (!data?.results?.stats?.categories) return null;
  const cats = data.results.stats.categories;
  return {
    teamName,
    ppg: getStatValue(cats, 'totalPointsPerGame') ?? 0,
    yardsPerGame: getStatValue(cats, 'yardsPerGame') ?? 0,
    thirdDownConvPct: getStatValue(cats, 'thirdDownConvPct') ?? 0,
    turnoverDifferential: getStatValue(cats, 'turnOverDifferential') ?? 0,
    yardsPerPassAttempt: getStatValue(cats, 'yardsPerPassAttempt') ?? 0,
    rushingYardsPerGame: getStatValue(cats, 'rushingYardsPerGame') ?? 0,
    sacks: getStatValue(cats, 'sacks') ?? 0,
    redzoneScoringPct: getStatValue(cats, 'redzoneScoringPct') ?? 0,
  };
}

export const getNBAAdvancedStats = memoizee(getNBAAdvancedStatsUncached, {
  maxAge: 12 * 60 * 60 * 1000,
  promise: true,
  normalizer: (args) => args[0],
});

export const getNFLAdvancedStats = memoizee(getNFLAdvancedStatsUncached, {
  maxAge: 12 * 60 * 60 * 1000,
  promise: true,
  normalizer: (args) => args[0],
});
