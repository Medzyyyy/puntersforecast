import fetch from "node-fetch";

export interface InjuryReport {
  playerName: string;
  status: string; // "Out", "Questionable", "Doubtful", "Probable", "Day To Day"
  description: string; // Body part/injury type
  date?: string;
  teamName?: string;
}

interface ESPNInjury {
  id: string;
  longComment: string;
  shortComment: string;
  status: string;
  date: string;
  athlete: {
    firstName: string;
    lastName: string;
    displayName: string;
    shortName: string;
  };
}

interface ESPNInjuryResponse {
  timestamp: string;
  status: string;
  season: {
    year: number;
    type: number;
    name: string;
    displayName: string;
  };
  injuries: ESPNInjury[];
}

// Cache to avoid repeated requests
const injuryCache = new Map<string, { data: InjuryReport[]; timestamp: number }>();
const CACHE_TTL = 1000 * 60 * 60; // 1 hour

// Team name to ESPN abbreviation mapping
const TEAM_ABBR_MAP: Record<string, string> = {
  // NBA Teams
  'Atlanta Hawks': 'ATL',
  'Boston Celtics': 'BOS',
  'Brooklyn Nets': 'BKN',
  'Charlotte Hornets': 'CHA',
  'Chicago Bulls': 'CHI',
  'Cleveland Cavaliers': 'CLE',
  'Dallas Mavericks': 'DAL',
  'Denver Nuggets': 'DEN',
  'Detroit Pistons': 'DET',
  'Golden State Warriors': 'GSW',
  'Houston Rockets': 'HOU',
  'Indiana Pacers': 'IND',
  'Los Angeles Clippers': 'LAC',
  'Los Angeles Lakers': 'LAL',
  'Memphis Grizzlies': 'MEM',
  'Miami Heat': 'MIA',
  'Milwaukee Bucks': 'MIL',
  'Minnesota Timberwolves': 'MIN',
  'New Orleans Pelicans': 'NOP',
  'New York Knicks': 'NYK',
  'Oklahoma City Thunder': 'OKC',
  'Orlando Magic': 'ORL',
  'Philadelphia 76ers': 'PHI',
  'Phoenix Suns': 'PHX',
  'Portland Trail Blazers': 'POR',
  'Sacramento Kings': 'SAC',
  'San Antonio Spurs': 'SAS',
  'Toronto Raptors': 'TOR',
  'Utah Jazz': 'UTA',
  'Washington Wizards': 'WSH',
};

function getTeamAbbreviation(teamName: string): string | null {
  // Direct match
  if (TEAM_ABBR_MAP[teamName]) {
    return TEAM_ABBR_MAP[teamName];
  }
  
  // Normalize team name (handle variations like "LA Clippers" vs "Los Angeles Clippers")
  const normalized = teamName
    .replace(/^LA\s+/i, 'Los Angeles ')
    .replace(/^L\.A\.\s+/i, 'Los Angeles ')
    .trim();
  
  if (TEAM_ABBR_MAP[normalized]) {
    return TEAM_ABBR_MAP[normalized];
  }
  
  // Partial match (e.g., "Lakers" -> "LAL", "Clippers" -> "LAC")
  const normalizedSearch = normalized.toLowerCase();
  for (const [fullName, abbr] of Object.entries(TEAM_ABBR_MAP)) {
    const fullNameLower = fullName.toLowerCase();
    // Check if the search term contains the team name or vice versa
    if (fullNameLower.includes(normalizedSearch) || normalizedSearch.includes(fullNameLower)) {
      return abbr;
    }
    // Also check if just the team nickname matches (e.g., "Warriors", "Lakers")
    const teamNickname = fullName.split(' ').pop()?.toLowerCase();
    if (teamNickname && normalizedSearch.includes(teamNickname)) {
      return abbr;
    }
  }
  
  return null;
}

/**
 * Fetch NBA injury data from ESPN's public API
 * Free, no authentication required, updated regularly
 */
export async function getESPNInjuries(homeTeam: string, awayTeam: string): Promise<InjuryReport[]> {
  const homeAbbr = getTeamAbbreviation(homeTeam);
  const awayAbbr = getTeamAbbreviation(awayTeam);
  
  if (!homeAbbr || !awayAbbr) {
    console.warn(`[ESPN-INJURIES] Could not find abbreviations for ${homeTeam} or ${awayTeam}`);
    return [];
  }
  
  const cacheKey = `${homeAbbr}-${awayAbbr}`;
  
  // Check cache first
  const cached = injuryCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    console.log(`[ESPN-INJURIES] Using cached data for ${homeTeam} vs ${awayTeam}`);
    return cached.data;
  }
  
  try {
    console.log(`[ESPN-INJURIES] Fetching injury data for ${homeTeam} (${homeAbbr}) vs ${awayTeam} (${awayAbbr})`);
    
    // Fetch both teams' injuries separately so we can tag them properly
    const [homeResponse, awayResponse] = await Promise.all([
      fetch(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries?team=${homeAbbr}`),
      fetch(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries?team=${awayAbbr}`)
    ]);
    
    if (!homeResponse.ok || !awayResponse.ok) {
      console.warn(`[ESPN-INJURIES] API returned error for ${homeTeam} vs ${awayTeam}`);
      return [];
    }
    
    const homeData = await homeResponse.json() as ESPNInjuryResponse;
    const awayData = await awayResponse.json() as ESPNInjuryResponse;
    
    const injuries: InjuryReport[] = [];
    
    // Process home team injuries
    if (homeData.injuries && Array.isArray(homeData.injuries)) {
      for (const injury of homeData.injuries) {
        injuries.push({
          playerName: injury.athlete.displayName,
          status: injury.status,
          description: injury.longComment || injury.shortComment || 'Injury details unavailable',
          date: injury.date,
          teamName: homeTeam,
        });
      }
    }
    
    // Process away team injuries
    if (awayData.injuries && Array.isArray(awayData.injuries)) {
      for (const injury of awayData.injuries) {
        injuries.push({
          playerName: injury.athlete.displayName,
          status: injury.status,
          description: injury.longComment || injury.shortComment || 'Injury details unavailable',
          date: injury.date,
          teamName: awayTeam,
        });
      }
    }
    
    // Cache the result
    injuryCache.set(cacheKey, { data: injuries, timestamp: Date.now() });
    
    console.log(`[ESPN-INJURIES] Fetched ${injuries.length} injury reports for ${homeTeam} vs ${awayTeam}`);
    return injuries;
  } catch (error) {
    console.warn("[ESPN-INJURIES] Failed to fetch injury data:", error);
    return [];
  }
}


// ESPN sport path mapping for multi-sport injury lookups
const SPORT_ESPN_PATH: Record<string, string> = {
  NBA: 'basketball/nba',
  NFL: 'football/nfl',
  NHL: 'hockey/nhl',
  MLB: 'baseball/mlb',
  EPL: 'soccer/eng.1',
};

/**
 * Fetch injuries for a single team by abbreviation and sport.
 * Used by the lineup-change cron to get current injuries without relying on
 * the NBA-specific TEAM_ABBR_MAP.
 */
export async function getInjuriesForTeam(
  teamAbbr: string,
  teamName: string,
  sport: string
): Promise<InjuryReport[]> {
  const sportPath = SPORT_ESPN_PATH[sport];
  if (!sportPath || !teamAbbr) return [];

  try {
    const url = `https://site.api.espn.com/apis/site/v2/sports/${sportPath}/injuries?team=${teamAbbr}`;
    const resp = await fetch(url);
    if (!resp.ok) return [];

    const data = await resp.json() as ESPNInjuryResponse;
    const injuries: InjuryReport[] = [];

    if (data.injuries && Array.isArray(data.injuries)) {
      for (const injury of data.injuries) {
        injuries.push({
          playerName: injury.athlete.displayName,
          status: injury.status,
          description: injury.longComment || injury.shortComment || 'Injury details unavailable',
          date: injury.date,
          teamName,
        });
      }
    }
    return injuries;
  } catch {
    return [];
  }
}

/**
 * Format injuries for AI analysis with critical players highlighted
 */
export function formatInjuriesForAI(injuries: InjuryReport[]): string {
  if (injuries.length === 0) {
    return "No injuries reported";
  }
  
  const byTeam = injuries.reduce((acc, injury) => {
    const team = injury.teamName || 'Unknown Team';
    if (!acc[team]) acc[team] = [];
    acc[team].push(injury);
    return acc;
  }, {} as Record<string, InjuryReport[]>);
  
  let formatted = '';
  for (const [team, teamInjuries] of Object.entries(byTeam)) {
    formatted += `\n${team}:\n`;
    for (const injury of teamInjuries) {
      formatted += `  - ${injury.playerName} (${injury.status}): ${injury.description}\n`;
    }
  }
  
  return formatted.trim();
}

/**
 * Heuristic: detect non-NBA-rotation players (G-League, two-way, inactive list)
 * by scanning the injury description for affiliate / development-league markers.
 */
// G-League affiliate names — used only when paired with explicit "assigned to"
// language so we don't false-positive on a real NBA player whose injury note
// happens to mention an affiliate city.
const G_LEAGUE_AFFILIATES = [
  "skyhawks", "long island nets", "raptors 905", "stockton kings",
  "south bay lakers", "santa cruz warriors", "rio grande valley vipers",
  "westchester knicks", "windy city bulls", "delaware blue coats",
  "iowa wolves", "memphis hustle", "wisconsin herd", "salt lake city stars",
  "capital city go-go", "college park", "osceola magic", "cleveland charge",
  "maine celtics", "grand rapids gold", "sioux falls skyforce",
  "mexico city capitanes", "valley suns", "indiana mad ants",
  "motor city cruise", "birmingham squadron", "austin spurs",
  "oklahoma city blue", "g league", "g-league",
];

const AFFILIATE_RE = new RegExp(`(${G_LEAGUE_AFFILIATES.join('|')})`, 'i');

// Phrases that establish a player is *currently based in* the G-League
// (vs. a real NBA player on a rehab assignment).
const G_LEAGUE_CONTEXT_RE = /(reps with|with the|for the|stint with|playing for|playing in the g[\s-]?league|in the g[\s-]?league|to the g[\s-]?league|sent to|recalled from|looks at the nba level|prove himself|prove themselves|chance to prove)/i;

// Strong direct markers that always indicate non-rotation status
const STRONG_NON_ROTATION_RE = /(assigned to|two[\s-]?way (contract|player|deal)|on a 10[\s-]?day contract|signed to .{0,30}10[\s-]?day|exhibit 10)/i;

export function isLikelyNonRotationPlayer(injury: InjuryReport): boolean {
  const text = `${injury.description || ""}`;
  if (STRONG_NON_ROTATION_RE.test(text)) return true;
  // Combine: needs both an affiliate / G-League mention AND context phrasing
  // showing the player belongs there. A real NBA player's rehab note won't
  // hit both.
  const hasAffiliate = AFFILIATE_RE.test(text) || /\bg[\s-]?league\b/i.test(text);
  return hasAffiliate && G_LEAGUE_CONTEXT_RE.test(text);
}

/**
 * Get critical injuries (Out/Questionable status), excluding G-League /
 * two-way / inactive-list players who don't impact the NBA rotation.
 */
export function getCriticalInjuries(injuries: InjuryReport[]): InjuryReport[] {
  return injuries.filter(injury => {
    const status = injury.status.toLowerCase();
    if (!status.includes('out') && !status.includes('questionable')) return false;
    if (isLikelyNonRotationPlayer(injury)) return false;
    return true;
  });
}
