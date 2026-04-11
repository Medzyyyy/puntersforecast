/**
 * Soccer Analytics Service — ESPN-based xG proxy + possession + pressing intensity
 *
 * Covers leagues not supported by Understat: primarily MLS and UCL.
 * For EPL, La Liga, and Bundesliga the Understat service is the preferred source.
 *
 * xG proxy methodology:
 *   xG_proxy = shotsOnTarget × league_avg_conversion_rate
 *   Conversion rates are calibrated from multi-season averages:
 *     MLS:  29%  (~3.45 SoT per goal)
 *     UCL:  30%  (~3.33 SoT per goal)
 *
 * Pressing intensity proxy (shots conceded per game adjusted):
 *   pressing_score = 10 − ((shotsOnTargetAgainst / 5) × 10), clamped 0–10
 *   Higher = better out-of-possession work (fewer shots conceded)
 */

import memoizee from "memoizee";

const ESPN_SOCCER_BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";

const LEAGUE_SLUG: Record<string, string> = {
  MLS: "usa.1",
  UCL: "uefa.champions",
  EPL: "eng.1",
  LA_LIGA: "spa.1",
  BUNDESLIGA: "ger.1",
};

const XG_CONVERSION_RATE: Record<string, number> = {
  MLS: 0.29,
  UCL: 0.30,
  EPL: 0.32,
  LA_LIGA: 0.31,
  BUNDESLIGA: 0.32,
};

const MLS_TEAM_ESPN_ID: Record<string, string> = {
  'Colorado Rapids': '254',
  'Real Salt Lake': '11408',
  'New England Revolution': '228',
  'New York City FC': '18905',
  'New York Red Bulls': '399',
  'Atlanta United': '18684',
  'Chicago Fire': '256',
  'Columbus Crew': '252',
  'D.C. United': '251',
  'FC Cincinnati': '28635',
  'Inter Miami CF': '35023',
  'CF Montréal': '340',
  'CF Montreal': '340',
  'Nashville SC': '35011',
  'Philadelphia Union': '18074',
  'Toronto FC': '9998',
  'Charlotte FC': '38029',
  'St. Louis City SC': '38284',
  'San Jose Earthquakes': '255',
  'LA Galaxy': '253',
  'LAFC': '16920',
  'Los Angeles FC': '16920',
  'Seattle Sounders': '9726',
  'Seattle Sounders FC': '9726',
  'Portland Timbers': '10504',
  'Vancouver Whitecaps': '9550',
  'Vancouver Whitecaps FC': '9550',
  'Minnesota United': '17503',
  'Minnesota United FC': '17503',
  'FC Dallas': '6806',
  'Houston Dynamo': '6849',
  'Houston Dynamo FC': '6849',
  'Sporting Kansas City': '257',
  'Austin FC': '36141',
  'Orlando City': '18093',
  'Orlando City SC': '18093',
  'San Diego FC': '38317',
};

export interface SoccerTeamStats {
  teamName: string;
  league: string;
  goalsPerGame: number;
  goalsAgainstPerGame: number;
  shotsOnTargetPerGame: number;
  shotsOnTargetAgainstPerGame: number;
  possessionPct: number;
  xGProxy: number;
  xGAProxy: number;
  pressingScore: number;
  gamesPlayed: number;
}

async function fetchJSON(url: string): Promise<any> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

function getStatValue(categories: any[], statName: string): number | null {
  for (const cat of categories) {
    for (const s of (cat.stats || [])) {
      if (
        (s.name === statName || s.abbreviation === statName) &&
        s.value !== undefined && s.value !== null
      ) {
        return typeof s.value === 'number' ? s.value : parseFloat(s.value);
      }
    }
  }
  return null;
}

/** Cache: league slug → array of {id, displayName, shortDisplayName, abbreviation} */
const leagueTeamListCache = new Map<string, { teams: Array<{id: string; displayName: string; shortDisplayName?: string; abbreviation?: string}>; fetchedAt: number }>();
const TEAM_LIST_CACHE_TTL = 12 * 60 * 60 * 1000; // 12h

async function resolveTeamId(teamName: string, slug: string): Promise<string | null> {
  const cached = leagueTeamListCache.get(slug);
  const now = Date.now();
  let teams: Array<{id: string; displayName: string; shortDisplayName?: string; abbreviation?: string}>;
  if (cached && now - cached.fetchedAt < TEAM_LIST_CACHE_TTL) {
    teams = cached.teams;
  } else {
    const data = await fetchJSON(`${ESPN_SOCCER_BASE}/${slug}/teams?limit=100`);
    if (!data?.sports?.[0]?.leagues?.[0]?.teams) return null;
    teams = (data.sports[0].leagues[0].teams as any[]).map((t: any) => ({
      id: t.team?.id ? String(t.team.id) : '',
      displayName: t.team?.displayName ?? '',
      shortDisplayName: t.team?.shortDisplayName,
      abbreviation: t.team?.abbreviation,
    })).filter(t => t.id);
    leagueTeamListCache.set(slug, { teams, fetchedAt: now });
  }
  const needle = teamName.toLowerCase();
  const exact = teams.find(t =>
    t.displayName.toLowerCase() === needle ||
    (t.shortDisplayName?.toLowerCase() === needle) ||
    (t.abbreviation?.toLowerCase() === needle)
  );
  if (exact) return exact.id;
  // Partial match as fallback
  const partial = teams.find(t =>
    t.displayName.toLowerCase().includes(needle) ||
    needle.includes(t.displayName.toLowerCase())
  );
  return partial?.id ?? null;
}

async function getSoccerTeamStatsUncached(teamName: string, league: string): Promise<SoccerTeamStats | null> {
  const slug = LEAGUE_SLUG[league];
  if (!slug) return null;

  let espnId: string | null = null;

  if (league === 'MLS') {
    espnId = MLS_TEAM_ESPN_ID[teamName] ?? null;
  }

  // For non-MLS leagues, resolve team ID dynamically from ESPN team list
  if (!espnId) {
    espnId = await resolveTeamId(teamName, slug);
  }

  if (!espnId) return null;

  const data = await fetchJSON(`${ESPN_SOCCER_BASE}/${slug}/teams/${espnId}/statistics`);
  if (!data?.results?.stats?.categories) return null;

  const cats = data.results.stats.categories;
  const conversionRate = XG_CONVERSION_RATE[league] ?? 0.30;

  const gamesPlayed = getStatValue(cats, 'gamesPlayed') ?? 1;
  const goalsFor = getStatValue(cats, 'goalsFor') ?? getStatValue(cats, 'totalGoals') ?? 0;
  const goalsAgainst = getStatValue(cats, 'goalsAgainst') ?? 0;
  const shots = getStatValue(cats, 'shots') ?? getStatValue(cats, 'totalShots') ?? 0;
  const shotsOnTarget = getStatValue(cats, 'shotsOnTarget') ?? getStatValue(cats, 'onTarget') ?? 0;
  const shotsAgainst = getStatValue(cats, 'shotsAgainst') ?? getStatValue(cats, 'totalShotsAgainst') ?? 0;
  const shotsOnTargetAgainst = getStatValue(cats, 'shotsOnTargetAgainst') ?? getStatValue(cats, 'onTargetAgainst') ?? 0;
  const possession = getStatValue(cats, 'possessionPct') ?? getStatValue(cats, 'possession') ?? 50;

  const gp = Math.max(gamesPlayed, 1);
  const sotPerGame = shots > 0 ? shotsOnTarget / gp : 0;
  const sotAgainstPerGame = shotsAgainst > 0 ? shotsOnTargetAgainst / gp : 0;
  const totalShotsAgainstPerGame = shotsAgainst > 0 ? shotsAgainst / gp : 0;

  const xGProxy = Math.round(sotPerGame * conversionRate * 100) / 100;
  const xGAProxy = Math.round(sotAgainstPerGame * conversionRate * 100) / 100;

  // Pressing intensity: composite of two defensive metrics
  //   1. Volume component: SoT against/game (lower = fewer quality chances conceded; /5 normalizer)
  //   2. Defensive recovery: forced shot quality ratio (SoT/totalShots against; lower = opponent hit fewer on target per chance = better out-of-possession recovery)
  //      A team forcing many off-target shots (low SoT/total ratio against) presses and recovers well.
  const volComponent = Math.max(0, 10 - (sotAgainstPerGame / 5) * 10);   // 0 SoT/g = 10, 5 SoT/g = 0
  const recoveryRatio = totalShotsAgainstPerGame > 0
    ? shotsOnTargetAgainst / shotsAgainst   // 0–1; lower = better recovery
    : 0.4; // default neutral if no data
  const recoveryComponent = Math.max(0, 10 - recoveryRatio * 10);          // ratio=0 → 10, ratio=1 → 0

  // Composite: 60% volume (SoT conceded) + 40% recovery (forced off-target rate)
  const pressingScore = Math.max(0, Math.min(10, volComponent * 0.6 + recoveryComponent * 0.4));

  return {
    teamName,
    league,
    goalsPerGame: Math.round((goalsFor / gp) * 100) / 100,
    goalsAgainstPerGame: Math.round((goalsAgainst / gp) * 100) / 100,
    shotsOnTargetPerGame: Math.round(sotPerGame * 10) / 10,
    shotsOnTargetAgainstPerGame: Math.round(sotAgainstPerGame * 10) / 10,
    possessionPct: Math.round(possession * 10) / 10,
    xGProxy,
    xGAProxy,
    pressingScore: Math.round(pressingScore * 10) / 10,
    gamesPlayed: gp,
  };
}

export const getSoccerTeamStats = memoizee(getSoccerTeamStatsUncached, {
  promise: true,
  maxAge: 6 * 60 * 60 * 1000,
  normalizer: (args) => `${args[0]}::${args[1]}`,
});

/**
 * Format MLS/UCL soccer analytics for the AI prediction prompt.
 */
export function formatSoccerAnalyticsForPrompt(
  homeStats: SoccerTeamStats | null,
  awayStats: SoccerTeamStats | null,
  homeTeamName: string,
  awayTeamName: string,
): string {
  if (!homeStats && !awayStats) return '';

  const fmt = (n: number, digits = 2) => n.toFixed(digits);

  const pressingLabel = (score: number) => {
    if (score >= 7) return 'HIGH PRESS';
    if (score >= 5) return 'MID INTENSITY';
    return 'LOW BLOCK / DEEP DEFENCE';
  };

  let section = `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚽ xG PROXY + POSSESSION ANALYTICS (ESPN Shot Data)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
xG proxy = shots on target × league-average conversion rate.
Pressing intensity = defensive work rate (higher = more aggressive out-of-possession).
`;

  if (homeStats) {
    section += `
${homeTeamName} (HOME):
  Shots on Target/Game: ${fmt(homeStats.shotsOnTargetPerGame, 1)} | xG proxy/game: ${fmt(homeStats.xGProxy)}
  SoT Against/Game: ${fmt(homeStats.shotsOnTargetAgainstPerGame, 1)} | xGA proxy/game: ${fmt(homeStats.xGAProxy)}
  Possession: ${fmt(homeStats.possessionPct, 1)}% | Pressing Score: ${fmt(homeStats.pressingScore, 1)}/10 (${pressingLabel(homeStats.pressingScore)})
  Season: ${fmt(homeStats.goalsPerGame)} scored / ${fmt(homeStats.goalsAgainstPerGame)} conceded per game`;
  }

  if (awayStats) {
    section += `

${awayTeamName} (AWAY):
  Shots on Target/Game: ${fmt(awayStats.shotsOnTargetPerGame, 1)} | xG proxy/game: ${fmt(awayStats.xGProxy)}
  SoT Against/Game: ${fmt(awayStats.shotsOnTargetAgainstPerGame, 1)} | xGA proxy/game: ${fmt(awayStats.xGAProxy)}
  Possession: ${fmt(awayStats.possessionPct, 1)}% | Pressing Score: ${fmt(awayStats.pressingScore, 1)}/10 (${pressingLabel(awayStats.pressingScore)})
  Season: ${fmt(awayStats.goalsPerGame)} scored / ${fmt(awayStats.goalsAgainstPerGame)} conceded per game`;
  }

  if (homeStats && awayStats) {
    const possEdge = homeStats.possessionPct - awayStats.possessionPct;
    const xgEdge = homeStats.xGProxy - awayStats.xGAProxy;
    const awayXgEdge = awayStats.xGProxy - homeStats.xGAProxy;
    section += `

xG MATCHUP EDGE:
  ${homeTeamName} xG (${fmt(homeStats.xGProxy)}) vs ${awayTeamName} xGA (${fmt(awayStats.xGAProxy)}) → Net: ${xgEdge >= 0 ? '+' : ''}${fmt(xgEdge)} ${xgEdge > 0.15 ? `(${homeTeamName} ATTACKING EDGE)` : xgEdge < -0.15 ? `(${awayTeamName} DEFENSIVE EDGE)` : '(EVEN)'}
  ${awayTeamName} xG (${fmt(awayStats.xGProxy)}) vs ${homeTeamName} xGA (${fmt(homeStats.xGAProxy)}) → Net: ${awayXgEdge >= 0 ? '+' : ''}${fmt(awayXgEdge)} ${awayXgEdge > 0.15 ? `(${awayTeamName} ATTACKING EDGE)` : awayXgEdge < -0.15 ? `(${homeTeamName} DEFENSIVE EDGE)` : '(EVEN)'}
  Possession edge: ${Math.abs(possEdge) < 3 ? 'Even' : possEdge > 0 ? `${homeTeamName} dominates ball (+${fmt(possEdge, 1)}%)` : `${awayTeamName} dominates ball (+${fmt(-possEdge, 1)}%)`}`;
  }

  section += `\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`;
  return section;
}
