/**
 * ESPN-based replacement for BallDontLie NBA/NFL data.
 * Computes W-L records, PF/PA, recent form, and H2H from ESPN schedule endpoints.
 */
import memoizee from "memoizee";
import { NBA_TEAM_ESPN_ID, NFL_TEAM_ESPN_ID } from "./espn-advanced-stats";

// Re-export the type so prediction-engine can use it unchanged
export interface NFLTeamStats {
  teamId: number;
  teamName: string;
  conference: string;
  division: string;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  pointsAgainst: number;
  pointDifferential: number;
  winPct: number;
  ppg: number;
  oppPpg: number;
  homeWins: number;
  homeLosses: number;
  awayWins: number;
  awayLosses: number;
  recentForm: string[];
}

export interface NBATeamInfo {
  teamName: string;
  wins: number;
  losses: number;
  winPct: number;
  ppg: number;
  oppPpg: number;
  homeWins: number;
  homeLosses: number;
  awayWins: number;
  awayLosses: number;
  recentForm: string[];
  conference: string;
}

export interface H2HRecord {
  homeWins: number;
  awayWins: number;
  ties: number;
  gamesFound: number;
}

interface ScheduleResult {
  events: any[];
  recordSummary: string | null; // e.g. "60-16" or "8-9" — authoritative ESPN season record
}

async function fetchSchedule(sport: string, league: string, espnId: string): Promise<ScheduleResult | null> {
  try {
    const url = `https://site.api.espn.com/apis/site/v2/sports/${sport}/${league}/teams/${espnId}/schedule`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    return {
      events: data?.events ?? [],
      recordSummary: data?.team?.recordSummary ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Fetch authoritative W/L/T records for all teams in a league from the ESPN standings endpoint.
 * Returns a Map of ESPN team ID → { wins, losses, ties }.
 * This is the primary source for win-loss records; schedule events are used only for
 * per-game stats (PF/PA, home/away split, recent form).
 */
async function fetchStandingsRecords(sport: string, league: string): Promise<Map<string, { wins: number; losses: number; ties: number }>> {
  const result = new Map<string, { wins: number; losses: number; ties: number }>();
  try {
    // The site.web.api.espn.com endpoint returns structured standings with wins/losses stats.
    // site.api.espn.com/standings only returns a fullViewLink stub for this path.
    const url = `https://site.web.api.espn.com/apis/v2/sports/${sport}/${league}/standings?seasontype=2`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return result;
    const data: any = await res.json();
    const groups: any[] = data?.children ?? [data];
    for (const group of groups) {
      const entries: any[] = group?.standings?.entries ?? [];
      for (const entry of entries) {
        const teamId: string = entry?.team?.id;
        if (!teamId) continue;
        let wins = 0, losses = 0, ties = 0;
        for (const stat of (entry?.stats ?? [])) {
          if (stat.name === 'wins') wins = Number(stat.value ?? 0);
          else if (stat.name === 'losses') losses = Number(stat.value ?? 0);
          else if (stat.name === 'ties') ties = Number(stat.value ?? 0);
        }
        result.set(teamId, { wins, losses, ties });
      }
    }
  } catch {
    // Fall through — callers use schedule recordSummary as fallback
  }
  return result;
}

// Cache standings for 30 minutes (changes slowly; lighter than per-team schedule calls)
const fetchNBAStandingsRecords = memoizee(
  () => fetchStandingsRecords('basketball', 'nba'),
  { maxAge: 30 * 60 * 1000, promise: true }
);
const fetchNFLStandingsRecords = memoizee(
  () => fetchStandingsRecords('football', 'nfl'),
  { maxAge: 30 * 60 * 1000, promise: true }
);

/**
 * Parse an ESPN recordSummary string ("60-16" or "8-9-0") into wins/losses/ties.
 * Used as a fallback when the standings endpoint is unavailable.
 */
function parseRecordSummary(summary: string | null): { wins: number; losses: number; ties: number } | null {
  if (!summary) return null;
  const parts = summary.split('-').map(Number);
  if (parts.length < 2 || parts.some(isNaN)) return null;
  return { wins: parts[0], losses: parts[1], ties: parts[2] ?? 0 };
}

function getScore(competitor: any): number {
  if (!competitor) return 0;
  const s = competitor.score;
  if (typeof s === 'object' && s !== null) return s.value ?? 0;
  return parseInt(s) || 0;
}

// ============= NBA =============

async function getNBATeamInfoUncached(teamName: string): Promise<NBATeamInfo | null> {
  // Direct lookup first; fall back to "Los Angeles X" → "LA X" normalisation
  const espnId = NBA_TEAM_ESPN_ID[teamName]
    ?? NBA_TEAM_ESPN_ID[teamName.replace(/^Los Angeles\b/, 'LA')];
  if (!espnId) return null;

  // Fetch schedule (for per-game PF/PA, home/away split, recent form) and standings
  // (for authoritative W/L) in parallel to minimise latency.
  const [scheduleResult, standingsMap] = await Promise.all([
    fetchSchedule('basketball', 'nba', espnId),
    fetchNBAStandingsRecords(),
  ]);
  if (!scheduleResult) return null;

  const { events, recordSummary } = scheduleResult;

  // Primary W/L source: ESPN standings endpoint (updated by ESPN directly).
  // Secondary: schedule endpoint's recordSummary field.
  // Tertiary: count wins/losses from completed schedule events.
  const standingsRecord = standingsMap.get(espnId) ?? parseRecordSummary(recordSummary);
  const officialRecord = standingsRecord;

  const completed = events.filter((e: any) => e.competitions?.[0]?.status?.type?.completed);

  let pf = 0, pa = 0, scoredGames = 0;
  let homeWins = 0, homeLosses = 0, awayWins = 0, awayLosses = 0;
  const recentForm: string[] = [];

  const sortedCompleted = [...completed].sort((a: any, b: any) => {
    const da = a.competitions?.[0]?.date || '';
    const db = b.competitions?.[0]?.date || '';
    return new Date(db).getTime() - new Date(da).getTime();
  });

  for (const e of sortedCompleted) {
    const c = e.competitions?.[0];
    const me = c?.competitors?.find((t: any) => t.id === espnId);
    const opp = c?.competitors?.find((t: any) => t.id !== espnId);
    if (!me || !opp) continue;
    const myScore = getScore(me);
    const oppScore = getScore(opp);
    if (myScore === 0) continue;

    // Track PF/PA from the same games that produced the score (numerator/denominator consistent)
    scoredGames++;
    pf += myScore;
    pa += oppScore;

    const isHome = me.homeAway === 'home';
    if (myScore > oppScore) {
      // Home/away split and recent form come from schedule events
      if (isHome) homeWins++; else awayWins++;
      if (recentForm.length < 10) recentForm.push('W');
    } else {
      if (isHome) homeLosses++; else awayLosses++;
      if (recentForm.length < 10) recentForm.push('L');
    }
  }

  // W/L: use ESPN's authoritative recordSummary; fall back to schedule event counts
  const wins = officialRecord?.wins ?? (homeWins + awayWins);
  const losses = officialRecord?.losses ?? (homeLosses + awayLosses);
  const recordGP = wins + losses;

  // PPG uses the same game set that produced PF/PA (consistent numerator/denominator)
  const ppg = scoredGames > 0 ? pf / scoredGames : 0;
  const oppPpg = scoredGames > 0 ? pa / scoredGames : 0;

  return {
    teamName,
    wins,
    losses,
    winPct: recordGP > 0 ? wins / recordGP : 0,
    ppg: Math.round(ppg * 10) / 10,
    oppPpg: Math.round(oppPpg * 10) / 10,
    homeWins,
    homeLosses,
    awayWins,
    awayLosses,
    recentForm,
    conference: '',
  };
}

async function getNBARecentResultsUncached(teamName: string, count: number): Promise<string[]> {
  const info = await getNBATeamInfoUncached(teamName);
  return (info?.recentForm ?? []).slice(0, count);
}

// ============= NFL =============

const NFL_CONFERENCE: Record<string, string> = {
  'Arizona Cardinals': 'NFC', 'Atlanta Falcons': 'NFC', 'Baltimore Ravens': 'AFC',
  'Buffalo Bills': 'AFC', 'Carolina Panthers': 'NFC', 'Chicago Bears': 'NFC',
  'Cincinnati Bengals': 'AFC', 'Cleveland Browns': 'AFC', 'Dallas Cowboys': 'NFC',
  'Denver Broncos': 'AFC', 'Detroit Lions': 'NFC', 'Green Bay Packers': 'NFC',
  'Houston Texans': 'AFC', 'Indianapolis Colts': 'AFC', 'Jacksonville Jaguars': 'AFC',
  'Kansas City Chiefs': 'AFC', 'Las Vegas Raiders': 'AFC', 'Los Angeles Chargers': 'AFC',
  'Los Angeles Rams': 'NFC', 'Miami Dolphins': 'AFC', 'Minnesota Vikings': 'NFC',
  'New England Patriots': 'AFC', 'New Orleans Saints': 'NFC', 'New York Giants': 'NFC',
  'New York Jets': 'AFC', 'Philadelphia Eagles': 'NFC', 'Pittsburgh Steelers': 'AFC',
  'San Francisco 49ers': 'NFC', 'Seattle Seahawks': 'NFC', 'Tampa Bay Buccaneers': 'NFC',
  'Tennessee Titans': 'AFC', 'Washington Commanders': 'NFC',
};

const NFL_DIVISION: Record<string, string> = {
  'Arizona Cardinals': 'NFC West', 'Atlanta Falcons': 'NFC South', 'Baltimore Ravens': 'AFC North',
  'Buffalo Bills': 'AFC East', 'Carolina Panthers': 'NFC South', 'Chicago Bears': 'NFC North',
  'Cincinnati Bengals': 'AFC North', 'Cleveland Browns': 'AFC North', 'Dallas Cowboys': 'NFC East',
  'Denver Broncos': 'AFC West', 'Detroit Lions': 'NFC North', 'Green Bay Packers': 'NFC North',
  'Houston Texans': 'AFC South', 'Indianapolis Colts': 'AFC South', 'Jacksonville Jaguars': 'AFC South',
  'Kansas City Chiefs': 'AFC West', 'Las Vegas Raiders': 'AFC West', 'Los Angeles Chargers': 'AFC West',
  'Los Angeles Rams': 'NFC West', 'Miami Dolphins': 'AFC East', 'Minnesota Vikings': 'NFC North',
  'New England Patriots': 'AFC East', 'New Orleans Saints': 'NFC South', 'New York Giants': 'NFC East',
  'New York Jets': 'AFC East', 'Philadelphia Eagles': 'NFC East', 'Pittsburgh Steelers': 'AFC North',
  'San Francisco 49ers': 'NFC West', 'Seattle Seahawks': 'NFC West', 'Tampa Bay Buccaneers': 'NFC South',
  'Tennessee Titans': 'AFC South', 'Washington Commanders': 'NFC East',
};

async function getNFLTeamStatsUncached(teamName: string): Promise<NFLTeamStats | null> {
  const espnId = NFL_TEAM_ESPN_ID[teamName];
  if (!espnId) return null;

  // Fetch schedule (for per-game PF/PA, home/away split, recent form) and standings
  // (for authoritative W/L/T) in parallel to minimise latency.
  const [scheduleResult, standingsMap] = await Promise.all([
    fetchSchedule('football', 'nfl', espnId),
    fetchNFLStandingsRecords(),
  ]);
  if (!scheduleResult) return null;

  const { events, recordSummary } = scheduleResult;

  // Primary W/L/T source: ESPN standings endpoint.
  // Secondary: schedule endpoint's recordSummary field.
  const officialRecord = standingsMap.get(espnId) ?? parseRecordSummary(recordSummary);

  const completed = events.filter((e: any) => e.competitions?.[0]?.status?.type?.completed);

  let pf = 0, pa = 0, scoredGames = 0;
  let homeWins = 0, homeLosses = 0, awayWins = 0, awayLosses = 0;
  const recentForm: string[] = [];

  const sorted = [...completed].sort((a: any, b: any) => {
    const da = a.competitions?.[0]?.date || '';
    const db = b.competitions?.[0]?.date || '';
    return new Date(db).getTime() - new Date(da).getTime();
  });

  for (const e of sorted) {
    const c = e.competitions?.[0];
    const me = c?.competitors?.find((t: any) => t.id === espnId);
    const opp = c?.competitors?.find((t: any) => t.id !== espnId);
    if (!me || !opp) continue;
    const myScore = getScore(me);
    const oppScore = getScore(opp);
    if (myScore === 0 && oppScore === 0) continue;

    // Track PF/PA from the same games (consistent numerator/denominator for PPG)
    scoredGames++;
    const isHome = me.homeAway === 'home';
    pf += myScore;
    pa += oppScore;
    if (myScore > oppScore) {
      // Overall W/L/T comes from recordSummary; only track home/away split + form here
      if (isHome) homeWins++; else awayWins++;
      if (recentForm.length < 10) recentForm.push('W');
    } else if (myScore < oppScore) {
      if (isHome) homeLosses++; else awayLosses++;
      if (recentForm.length < 10) recentForm.push('L');
    } else {
      if (recentForm.length < 10) recentForm.push('T');
    }
  }

  // W/L/T: use ESPN's authoritative recordSummary; fall back to schedule event counts
  const wins = officialRecord?.wins ?? (homeWins + awayWins);
  const losses = officialRecord?.losses ?? (homeLosses + awayLosses);
  const ties = officialRecord?.ties ?? 0;
  const recordGP = wins + losses + ties;

  // PPG uses the same game set that produced PF/PA (consistent numerator/denominator)
  const ppg = scoredGames > 0 ? Math.round((pf / scoredGames) * 10) / 10 : 0;
  const oppPpg = scoredGames > 0 ? Math.round((pa / scoredGames) * 10) / 10 : 0;

  return {
    teamId: parseInt(espnId),
    teamName,
    conference: NFL_CONFERENCE[teamName] ?? 'Unknown',
    division: NFL_DIVISION[teamName] ?? 'Unknown',
    wins,
    losses,
    ties,
    pointsFor: pf,
    pointsAgainst: pa,
    pointDifferential: pf - pa,
    winPct: recordGP > 0 ? wins / recordGP : 0,
    ppg,
    oppPpg,
    homeWins,
    homeLosses,
    awayWins,
    awayLosses,
    recentForm,
  };
}

async function getNFLRecentResultsUncached(teamName: string, count: number): Promise<string[]> {
  const info = await getNFLTeamStatsUncached(teamName);
  return (info?.recentForm ?? []).slice(0, count);
}

async function getNFLH2HUncached(homeTeam: string, awayTeam: string): Promise<H2HRecord> {
  const homeId = NFL_TEAM_ESPN_ID[homeTeam];
  const awayId = NFL_TEAM_ESPN_ID[awayTeam];
  if (!homeId || !awayId) return { homeWins: 0, awayWins: 0, ties: 0, gamesFound: 0 };

  // Use home team's schedule to find games against away team
  const scheduleResult = await fetchSchedule('football', 'nfl', homeId);
  if (!scheduleResult) return { homeWins: 0, awayWins: 0, ties: 0, gamesFound: 0 };

  const h2hGames = scheduleResult.events.filter((e: any) => {
    const c = e.competitions?.[0];
    if (!c?.status?.type?.completed) return false;
    return c.competitors?.some((t: any) => t.id === awayId);
  });

  let homeWins = 0, awayWins = 0, ties = 0;
  for (const e of h2hGames) {
    const c = e.competitions?.[0];
    const home = c?.competitors?.find((t: any) => t.id === homeId);
    const away = c?.competitors?.find((t: any) => t.id === awayId);
    if (!home || !away) continue;
    const hs = getScore(home);
    const as_ = getScore(away);
    if (hs > as_) homeWins++;
    else if (as_ > hs) awayWins++;
    else ties++;
  }

  return { homeWins, awayWins, ties, gamesFound: h2hGames.length };
}

async function getNBARecentMatchesUncached(teamName: string, limit: number): Promise<Array<{ homeTeam: string; awayTeam: string; homeScore: number; awayScore: number; date: string; }>> {
  const espnId = NBA_TEAM_ESPN_ID[teamName];
  if (!espnId) return [];
  const scheduleResult = await fetchSchedule('basketball', 'nba', espnId);
  if (!scheduleResult) return [];
  return scheduleResult.events
    .filter((e: any) => e.competitions?.[0]?.status?.type?.completed)
    .sort((a: any, b: any) => new Date(b.competitions?.[0]?.date||'').getTime() - new Date(a.competitions?.[0]?.date||'').getTime())
    .slice(0, limit)
    .map((e: any) => {
      const c = e.competitions[0];
      const home = c.competitors.find((t: any) => t.homeAway === 'home');
      const away = c.competitors.find((t: any) => t.homeAway === 'away');
      return {
        homeTeam: home?.team?.displayName || '',
        awayTeam: away?.team?.displayName || '',
        homeScore: getScore(home),
        awayScore: getScore(away),
        date: c.date || '',
      };
    });
}

async function getNFLRecentMatchesUncached(teamName: string, limit: number): Promise<Array<{ homeTeam: string; awayTeam: string; homeScore: number; awayScore: number; date: string; }>> {
  const espnId = NFL_TEAM_ESPN_ID[teamName];
  if (!espnId) return [];
  const scheduleResult = await fetchSchedule('football', 'nfl', espnId);
  if (!scheduleResult) return [];
  return scheduleResult.events
    .filter((e: any) => e.competitions?.[0]?.status?.type?.completed)
    .sort((a: any, b: any) => new Date(b.competitions?.[0]?.date||'').getTime() - new Date(a.competitions?.[0]?.date||'').getTime())
    .slice(0, limit)
    .map((e: any) => {
      const c = e.competitions[0];
      const home = c.competitors.find((t: any) => t.homeAway === 'home');
      const away = c.competitors.find((t: any) => t.homeAway === 'away');
      return {
        homeTeam: home?.team?.displayName || '',
        awayTeam: away?.team?.displayName || '',
        homeScore: getScore(home),
        awayScore: getScore(away),
        date: c.date || '',
      };
    });
}

// Memoized exports
export const getNBATeamInfo = memoizee(getNBATeamInfoUncached, { maxAge: 12 * 60 * 60 * 1000, promise: true, normalizer: (a) => a[0] });
export const getNFLTeamStats = memoizee(getNFLTeamStatsUncached, { maxAge: 24 * 60 * 60 * 1000, promise: true, normalizer: (a) => a[0] });
export const getNFLH2H = memoizee(getNFLH2HUncached, { maxAge: 24 * 60 * 60 * 1000, promise: true, normalizer: (a) => `${a[0]}|${a[1]}` });
export const getNBARecentMatches = memoizee(getNBARecentMatchesUncached, { maxAge: 4 * 60 * 60 * 1000, promise: true, normalizer: (a) => `${a[0]}:${a[1]}` });
export const getNFLRecentMatches = memoizee(getNFLRecentMatchesUncached, { maxAge: 12 * 60 * 60 * 1000, promise: true, normalizer: (a) => `${a[0]}:${a[1]}` });
