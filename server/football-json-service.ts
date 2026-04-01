/**
 * Football.JSON Integration Service
 * Fetches historical EPL match data from openfootball/football.json
 * Source: https://github.com/openfootball/football.json
 */

import { storage } from "./storage";
import type { InsertHistoricalMatch } from "@shared/schema";

// Use native fetch (Node 18+)

const BASE_URL = "https://raw.githubusercontent.com/openfootball/football.json/master";

// Seasons available in football.json (EPL data)
const AVAILABLE_SEASONS = [
  "2024-25",
  "2023-24", 
  "2022-23",
  "2021-22",
  "2020-21",
  "2019-20",
  "2018-19",
  "2017-18",
  "2016-17",
  "2015-16",
  "2014-15",
  "2013-14",
  "2012-13",
  "2011-12",
  "2010-11",
];

interface FootballJsonMatch {
  round: string;
  date: string;
  time?: string;
  team1: string;
  team2: string;
  score?: {
    ft?: [number, number];
    ht?: [number, number];
  };
}

interface FootballJsonResponse {
  name: string;
  matches: FootballJsonMatch[];
}

// Normalize team names for consistent matching with ESPN data
const TEAM_NAME_MAP: Record<string, string> = {
  "Manchester United FC": "Manchester United",
  "Manchester City FC": "Manchester City",
  "Liverpool FC": "Liverpool",
  "Chelsea FC": "Chelsea",
  "Arsenal FC": "Arsenal",
  "Tottenham Hotspur FC": "Tottenham Hotspur",
  "Everton FC": "Everton",
  "Leicester City FC": "Leicester City",
  "West Ham United FC": "West Ham United",
  "Newcastle United FC": "Newcastle United",
  "Aston Villa FC": "Aston Villa",
  "Wolverhampton Wanderers FC": "Wolverhampton Wanderers",
  "Southampton FC": "Southampton",
  "Crystal Palace FC": "Crystal Palace",
  "Brighton & Hove Albion FC": "Brighton & Hove Albion",
  "Brentford FC": "Brentford",
  "AFC Bournemouth": "AFC Bournemouth",
  "Fulham FC": "Fulham",
  "Nottingham Forest FC": "Nottingham Forest",
  "Leeds United FC": "Leeds United",
  "Burnley FC": "Burnley",
  "West Bromwich Albion FC": "West Bromwich Albion",
  "Sheffield United FC": "Sheffield United",
  "Watford FC": "Watford",
  "Norwich City FC": "Norwich City",
  "Ipswich Town FC": "Ipswich Town",
  "Luton Town FC": "Luton Town",
  "Sunderland AFC": "Sunderland",
  "Stoke City FC": "Stoke City",
  "Swansea City AFC": "Swansea City",
  "Hull City AFC": "Hull City",
  "Middlesbrough FC": "Middlesbrough",
  "Cardiff City FC": "Cardiff City",
  "Huddersfield Town AFC": "Huddersfield Town",
  "Queens Park Rangers FC": "Queens Park Rangers",
  "Reading FC": "Reading",
  "Wigan Athletic FC": "Wigan Athletic",
  "Bolton Wanderers FC": "Bolton Wanderers",
  "Blackburn Rovers FC": "Blackburn Rovers",
  "Blackpool FC": "Blackpool",
  "Birmingham City FC": "Birmingham City",
  "Derby County FC": "Derby County",
};

function normalizeTeamName(name: string): string {
  return TEAM_NAME_MAP[name] || name.replace(/ FC$| AFC$/, "");
}

/**
 * Fetch EPL matches for a specific season
 */
export async function fetchSeasonData(season: string): Promise<FootballJsonMatch[]> {
  const url = `${BASE_URL}/${season}/en.1.json`;
  
  try {
    console.log(`[FOOTBALL-JSON] Fetching ${season} EPL data from ${url}`);
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`[FOOTBALL-JSON] Failed to fetch ${season}: ${response.status}`);
      return [];
    }
    
    const data = await response.json() as FootballJsonResponse;
    console.log(`[FOOTBALL-JSON] Fetched ${data.matches?.length || 0} matches for ${season}`);
    return data.matches || [];
  } catch (error) {
    console.error(`[FOOTBALL-JSON] Error fetching ${season}:`, error);
    return [];
  }
}

/**
 * Sync a single season's EPL data to the database
 */
export async function syncSeason(season: string): Promise<{ inserted: number; skipped: number }> {
  const matches = await fetchSeasonData(season);
  let inserted = 0;
  let skipped = 0;
  
  for (const match of matches) {
    // Only process completed matches with scores
    if (!match.score?.ft) {
      skipped++;
      continue;
    }
    
    try {
      const matchDate = new Date(`${match.date}T${match.time || "15:00"}:00Z`);
      
      const historicalMatch: InsertHistoricalMatch = {
        season,
        league: "EPL",
        round: match.round,
        matchDate,
        homeTeam: normalizeTeamName(match.team1),
        awayTeam: normalizeTeamName(match.team2),
        homeScore: match.score.ft[0],
        awayScore: match.score.ft[1],
        homeScoreHT: match.score.ht?.[0] ?? null,
        awayScoreHT: match.score.ht?.[1] ?? null,
      };
      
      await storage.upsertHistoricalMatch(historicalMatch);
      inserted++;
    } catch (error: any) {
      // Skip duplicates (constraint violation)
      if (error?.message?.includes("unique_hist_match")) {
        skipped++;
      } else {
        console.error(`[FOOTBALL-JSON] Error inserting match:`, error);
        skipped++;
      }
    }
  }
  
  return { inserted, skipped };
}

/**
 * Sync all available EPL seasons
 */
export async function syncAllSeasons(): Promise<{ 
  totalInserted: number; 
  totalSkipped: number;
  seasons: { season: string; inserted: number; skipped: number }[];
}> {
  console.log(`[FOOTBALL-JSON] Starting sync of ${AVAILABLE_SEASONS.length} seasons...`);
  
  const results: { season: string; inserted: number; skipped: number }[] = [];
  let totalInserted = 0;
  let totalSkipped = 0;
  
  for (const season of AVAILABLE_SEASONS) {
    const result = await syncSeason(season);
    results.push({ season, ...result });
    totalInserted += result.inserted;
    totalSkipped += result.skipped;
    
    // Small delay to avoid rate limiting
    await new Promise(r => setTimeout(r, 500));
  }
  
  console.log(`[FOOTBALL-JSON] Sync complete: ${totalInserted} inserted, ${totalSkipped} skipped`);
  return { totalInserted, totalSkipped, seasons: results };
}

/**
 * Get head-to-head historical record between two teams
 */
export async function getHeadToHead(team1: string, team2: string, limit: number = 10): Promise<{
  matches: { date: Date; homeTeam: string; awayTeam: string; homeScore: number; awayScore: number; season: string }[];
  team1Wins: number;
  team2Wins: number;
  draws: number;
}> {
  const matches = await storage.getHistoricalHeadToHead(team1, team2, limit);
  
  let team1Wins = 0;
  let team2Wins = 0;
  let draws = 0;
  
  for (const match of matches) {
    const isTeam1Home = match.homeTeam.toLowerCase().includes(team1.toLowerCase()) || 
                        team1.toLowerCase().includes(match.homeTeam.toLowerCase());
    
    if (match.homeScore === match.awayScore) {
      draws++;
    } else if ((isTeam1Home && match.homeScore! > match.awayScore!) ||
               (!isTeam1Home && match.awayScore! > match.homeScore!)) {
      team1Wins++;
    } else {
      team2Wins++;
    }
  }
  
  return {
    matches: matches.map((m: any) => ({
      date: m.matchDate,
      homeTeam: m.homeTeam,
      awayTeam: m.awayTeam,
      homeScore: m.homeScore!,
      awayScore: m.awayScore!,
      season: m.season,
    })),
    team1Wins,
    team2Wins,
    draws,
  };
}

/**
 * EPL multi-season head-to-head: fetches last 3 seasons directly from openfootball
 * raw GitHub endpoints (2022-23, 2023-24, 2024-25), normalizes team names, filters
 * to the target pair, deduplicates, sorts descending, and caps at `limit` (default 8).
 * Falls back to DB if GitHub fetch fails for a season.
 */
const EPL_H2H_SEASONS = ['2022-23', '2023-24', '2024-25'] as const;

function teamsMatch(raw: string, query: string): boolean {
  const r = raw.toLowerCase();
  const q = query.toLowerCase();
  return r.includes(q) || q.includes(r);
}

export async function getEPLMultiSeasonHeadToHead(team1: string, team2: string, limit: number = 8): Promise<{
  matches: { date: Date; homeTeam: string; awayTeam: string; homeScore: number; awayScore: number; season: string }[];
  team1Wins: number;
  team2Wins: number;
  draws: number;
}> {
  type RawH2HMatch = {
    date: Date;
    homeTeam: string;
    awayTeam: string;
    homeScore: number;
    awayScore: number;
    season: string;
  };

  const rawResults: RawH2HMatch[] = [];

  // Fetch each season directly from openfootball GitHub raw URLs (own fetch so errors propagate to DB fallback)
  for (const season of EPL_H2H_SEASONS) {
    let fetched = false;
    try {
      const url = `${BASE_URL}/${season}/en.1.json`;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json() as FootballJsonResponse;
      const matches: FootballJsonMatch[] = data.matches || [];
      for (const m of matches) {
        if (!m.score?.ft) continue;
        const home = normalizeTeamName(m.team1);
        const away = normalizeTeamName(m.team2);
        const isH2H =
          (teamsMatch(home, team1) && teamsMatch(away, team2)) ||
          (teamsMatch(home, team2) && teamsMatch(away, team1));
        if (!isH2H) continue;
        rawResults.push({
          date: new Date(m.date),
          homeTeam: home,
          awayTeam: away,
          homeScore: m.score.ft[0],
          awayScore: m.score.ft[1],
          season,
        });
      }
      fetched = true;
    } catch (err) {
      console.warn(`[EPL-H2H] GitHub fetch failed for ${season}, falling back to DB:`, err);
    }
    // DB fallback: used when GitHub fetch throws (network error, non-200, parse error)
    if (!fetched) {
      try {
        const dbMatches = await storage.getHistoricalHeadToHead(team1, team2, 50);
        for (const m of dbMatches) {
          if (m.season !== season) continue;
          rawResults.push({
            date: m.matchDate as Date,
            homeTeam: m.homeTeam,
            awayTeam: m.awayTeam,
            homeScore: m.homeScore ?? 0,
            awayScore: m.awayScore ?? 0,
            season: m.season,
          });
        }
      } catch { /* ignore DB fallback errors */ }
    }
  }

  // Deduplicate by home+away+date key
  const seen = new Set<string>();
  const deduped = rawResults.filter(m => {
    const key = `${m.homeTeam}|${m.awayTeam}|${m.date.toISOString().slice(0, 10)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Sort descending by date and cap
  deduped.sort((a, b) => b.date.getTime() - a.date.getTime());
  const capped = deduped.slice(0, limit);

  let team1Wins = 0;
  let team2Wins = 0;
  let draws = 0;

  for (const match of capped) {
    const isTeam1Home = teamsMatch(match.homeTeam, team1);
    if (match.homeScore === match.awayScore) {
      draws++;
    } else if (
      (isTeam1Home && match.homeScore > match.awayScore) ||
      (!isTeam1Home && match.awayScore > match.homeScore)
    ) {
      team1Wins++;
    } else {
      team2Wins++;
    }
  }

  return {
    matches: capped,
    team1Wins,
    team2Wins,
    draws,
  };
}

/**
 * Get recent form for a team (last N matches)
 */
export async function getTeamForm(teamName: string, limit: number = 5): Promise<{
  wins: number;
  losses: number;
  draws: number;
  goalsFor: number;
  goalsAgainst: number;
  matches: { date: Date; opponent: string; result: string; score: string }[];
}> {
  const matches = await storage.getTeamHistoricalMatches(teamName, limit);
  
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let goalsFor = 0;
  let goalsAgainst = 0;
  
  const formattedMatches = matches.map((match: any) => {
    const isHome = match.homeTeam.toLowerCase().includes(teamName.toLowerCase()) ||
                   teamName.toLowerCase().includes(match.homeTeam.toLowerCase());
    const opponent = isHome ? match.awayTeam : match.homeTeam;
    const scored = isHome ? match.homeScore! : match.awayScore!;
    const conceded = isHome ? match.awayScore! : match.homeScore!;
    
    goalsFor += scored;
    goalsAgainst += conceded;
    
    let result: string;
    if (scored > conceded) {
      wins++;
      result = "W";
    } else if (scored < conceded) {
      losses++;
      result = "L";
    } else {
      draws++;
      result = "D";
    }
    
    return {
      date: match.matchDate,
      opponent,
      result,
      score: isHome ? `${match.homeScore}-${match.awayScore}` : `${match.awayScore}-${match.homeScore}`,
    };
  });
  
  return { wins, losses, draws, goalsFor, goalsAgainst, matches: formattedMatches };
}
