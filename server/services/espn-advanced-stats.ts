import memoizee from "memoizee";

const NBA_BASE = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";
const NFL_BASE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const NHL_BASE = "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl";

export const NBA_TEAM_ESPN_ID: Record<string, string> = {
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
  'Los Angeles Clippers': '12',
  'LA Lakers': '13',
  'Los Angeles Lakers': '13',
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

export const NFL_TEAM_ESPN_ID: Record<string, string> = {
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
  tsPercent: number;
  ortg: number;
  drtg: number;
  netRtg: number;
  pace: number;
  ppg: number;
  oppPpg: number;
  astTovRatio: number;
}

export interface NFLAdvancedStats {
  teamName: string;
  ppg: number;
  yardsPerPlay: number;
  thirdDownConvPct: number;
  turnoverDifferential: number;
  yardsPerPassAttempt: number;
  rushingYardsPerGame: number;
  sacks: number;
  redzoneScoringPct: number;
}

export const NHL_TEAM_ESPN_ID: Record<string, string> = {
  'Boston Bruins': '1',
  'Buffalo Sabres': '2',
  'Calgary Flames': '3',
  'Chicago Blackhawks': '4',
  'Detroit Red Wings': '5',
  'Edmonton Oilers': '6',
  'Carolina Hurricanes': '7',
  'Los Angeles Kings': '8',
  'Dallas Stars': '9',
  'Montreal Canadiens': '10',
  'New Jersey Devils': '11',
  'New York Islanders': '12',
  'New York Rangers': '13',
  'Ottawa Senators': '14',
  'Philadelphia Flyers': '15',
  'Pittsburgh Penguins': '16',
  'Colorado Avalanche': '17',
  'San Jose Sharks': '18',
  'St. Louis Blues': '19',
  'Tampa Bay Lightning': '20',
  'Toronto Maple Leafs': '21',
  'Vancouver Canucks': '22',
  'Washington Capitals': '23',
  'Anaheim Ducks': '25',
  'Florida Panthers': '26',
  'Nashville Predators': '27',
  'Winnipeg Jets': '28',
  'Columbus Blue Jackets': '29',
  'Minnesota Wild': '30',
  'Vegas Golden Knights': '37',
  'Seattle Kraken': '124292',
  'Utah Mammoth': '129764',
  'Utah Hockey Club': '129764',
};

export interface NHLAdvancedStats {
  teamName: string;
  goalsPerGame: number;
  goalsAgainstPerGame: number;
  powerPlayPct: number;
  penaltyKillPct: number;
  shotsPerGame: number;
  savePercent: number;
  wins: number;
  losses: number;
  otLosses: number;
  points: number;
}

async function fetchJSON(url: string): Promise<any> {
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
  if (!espnId) return null;

  const [statsData, scheduleData] = await Promise.all([
    fetchJSON(`${NBA_BASE}/teams/${espnId}/statistics`),
    fetchJSON(`${NBA_BASE}/teams/${espnId}/schedule`),
  ]);

  if (!statsData?.results?.stats?.categories) return null;
  const cats = statsData.results.stats.categories;

  // Raw totals for ORTG/Pace computation
  const points = getStatValue(cats, 'points') ?? 0;
  const fga = getStatValue(cats, 'fieldGoalsAttempted') ?? 0;
  const oreb = getStatValue(cats, 'offensiveRebounds') ?? 0;
  const tov = getStatValue(cats, 'turnovers') ?? 0;
  const fta = getStatValue(cats, 'freeThrowsAttempted') ?? 0;
  const gp = getStatValue(cats, 'gamesPlayed') ?? 1;

  const ppg = gp > 0 ? points / gp : 0;
  // Possessions per game approximation (Oliver formula, one team only)
  const possPerGame = gp > 0 ? (fga - oreb + tov + 0.44 * fta) / gp : 0;
  // Offensive Rating (points per 100 possessions)
  const ortg = possPerGame > 0 ? (ppg / possPerGame) * 100 : 0;
  // Pace = estimated possessions per 48 minutes
  // NBA game is 48 minutes. possPerGame is already team possessions per game.
  // League average ~100 possessions/game total, ~50/team. Normalise to 48-min scale.
  // Pace ≈ possPerGame × (48 / 48) — possPerGame is already per-game, so pace = possPerGame.
  // Clamp to realistic NBA range (85–110).
  const pace = Math.min(Math.max(Math.round(possPerGame * 10) / 10, 85), 110);

  // TS% = points / (2 × (FGA + 0.44 × FTA))
  const tsPercent = (fga + 0.44 * fta) > 0 ? (points / (2 * (fga + 0.44 * fta))) * 100 : 0;

  // AST/TOV from season stats
  const astTovRatio = getStatValue(cats, 'assistTurnoverRatio') ?? 0;

  // Compute opponent PPG from schedule
  let oppPpg = 0;
  if (scheduleData?.events) {
    const completed = (scheduleData.events as any[]).filter(
      (e: any) => e.competitions?.[0]?.status?.type?.completed
    );
    let oppTotal = 0;
    let count = 0;
    for (const e of completed) {
      const c = e.competitions?.[0];
      const opp = c?.competitors?.find((t: any) => t.id !== espnId);
      if (opp) {
        const score = typeof opp.score === 'object' ? opp.score?.value : parseInt(opp.score);
        if (score > 0) { oppTotal += score; count++; }
      }
    }
    if (count > 0) oppPpg = oppTotal / count;
  }

  // Defensive Rating (opponent points per 100 of our possessions)
  const drtg = possPerGame > 0 && oppPpg > 0 ? (oppPpg / possPerGame) * 100 : 0;
  const netRtg = drtg > 0 ? ortg - drtg : 0;

  return {
    teamName,
    tsPercent: Math.round(tsPercent * 10) / 10,
    ortg: Math.round(ortg * 10) / 10,
    drtg: Math.round(drtg * 10) / 10,
    netRtg: Math.round(netRtg * 10) / 10,
    pace: Math.round(pace * 10) / 10,
    ppg: Math.round(ppg * 10) / 10,
    oppPpg: Math.round(oppPpg * 10) / 10,
    astTovRatio: Math.round(astTovRatio * 100) / 100,
  };
}

async function getNFLAdvancedStatsUncached(teamName: string): Promise<NFLAdvancedStats | null> {
  const espnId = NFL_TEAM_ESPN_ID[teamName];
  if (!espnId) return null;

  const data = await fetchJSON(`${NFL_BASE}/teams/${espnId}/statistics`);
  if (!data?.results?.stats?.categories) return null;
  const cats = data.results.stats.categories;

  // yards per play = totalYards / totalOffensivePlays (from rushing category which has both)
  const totalYards = getStatValue(cats, 'totalYards') ?? 0;
  const totalPlays = getStatValue(cats, 'totalOffensivePlays') ?? 1;
  const yardsPerPlay = totalPlays > 0 ? totalYards / totalPlays : 0;

  return {
    teamName,
    ppg: getStatValue(cats, 'totalPointsPerGame') ?? 0,
    yardsPerPlay: Math.round(yardsPerPlay * 100) / 100,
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

async function getNHLAdvancedStatsUncached(teamName: string): Promise<NHLAdvancedStats | null> {
  const espnId = NHL_TEAM_ESPN_ID[teamName];
  if (!espnId) return null;

  const data = await fetchJSON(`${NHL_BASE}/teams/${espnId}/statistics`);
  if (!data?.results?.stats?.categories) return null;
  const cats = data.results.stats.categories;

  const goalsPerGame = getStatValue(cats, 'goalsPerGame') ?? getStatValue(cats, 'avgGoals') ?? 0;
  const goalsAgainstPerGame = getStatValue(cats, 'goalsAgainstPerGame') ?? getStatValue(cats, 'avgGoalsAgainst') ?? 0;
  const powerPlayPct = getStatValue(cats, 'powerPlayPct') ?? getStatValue(cats, 'powerPlayPercentage') ?? 0;
  const penaltyKillPct = getStatValue(cats, 'penaltyKillPct') ?? getStatValue(cats, 'penaltyKillPercentage') ?? 0;
  const shotsPerGame = getStatValue(cats, 'shotsPerGame') ?? getStatValue(cats, 'avgShots') ?? 0;
  const savePercent = getStatValue(cats, 'savePct') ?? getStatValue(cats, 'savePercentage') ?? 0;
  const wins = getStatValue(cats, 'wins') ?? 0;
  const losses = getStatValue(cats, 'losses') ?? 0;
  const otLosses = getStatValue(cats, 'otLosses') ?? getStatValue(cats, 'overtimeLosses') ?? 0;
  const points = getStatValue(cats, 'points') ?? (wins * 2 + otLosses);

  if (goalsPerGame === 0 && powerPlayPct === 0 && shotsPerGame === 0) return null;

  return {
    teamName,
    goalsPerGame: Math.round(goalsPerGame * 100) / 100,
    goalsAgainstPerGame: Math.round(goalsAgainstPerGame * 100) / 100,
    powerPlayPct: Math.round(powerPlayPct * 10) / 10,
    penaltyKillPct: Math.round(penaltyKillPct * 10) / 10,
    shotsPerGame: Math.round(shotsPerGame * 10) / 10,
    savePercent: Math.round(savePercent * 1000) / 10,
    wins: Math.round(wins),
    losses: Math.round(losses),
    otLosses: Math.round(otLosses),
    points: Math.round(points),
  };
}

export const getNHLAdvancedStats = memoizee(getNHLAdvancedStatsUncached, {
  maxAge: 12 * 60 * 60 * 1000,
  promise: true,
  normalizer: (args) => args[0],
});
