import fetch from "node-fetch";

export interface InjuryReport {
  playerName: string;
  status: string; // "Out", "Questionable", "Doubtful", "Probable", "Day To Day"
  description: string; // Body part/injury type
  date?: string;
}

interface RapidAPIInjuryPlayer {
  playerName: string;
  currentInjuryStatus: string;
  desc: string;
  dateOfInjury?: string;
}

interface RapidAPIResponse {
  statusCode: number;
  body: RapidAPIInjuryPlayer[];
}

// Cache to avoid hitting API rate limits
const injuryCache = new Map<string, { data: InjuryReport[]; timestamp: number }>();
const CACHE_TTL = 1000 * 60 * 60; // 1 hour

/**
 * Fetch NBA injury data for a specific date from RapidAPI
 * Updates 3 times daily (11 AM, 3 PM, 5 PM ET)
 */
export async function getNBAInjuries(date: Date = new Date()): Promise<InjuryReport[]> {
  const dateStr = date.toISOString().split('T')[0]; // YYYY-MM-DD format
  
  // Check cache first
  const cached = injuryCache.get(dateStr);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    console.log(`[INJURIES] Using cached data for ${dateStr}`);
    return cached.data;
  }

  const apiKey = process.env.RAPIDAPI_NBA_INJURIES_KEY;
  if (!apiKey) {
    console.warn("[INJURIES] RAPIDAPI_NBA_INJURIES_KEY not configured");
    return [];
  }

  try {
    console.log(`[INJURIES] Fetching injury data for ${dateStr}`);
    
    const response = await fetch(
      `https://nba-injuries-reports.p.rapidapi.com/injuries/nba/${dateStr}`,
      {
        method: 'GET',
        headers: {
          'x-rapidapi-host': 'nba-injuries-reports.p.rapidapi.com',
          'x-rapidapi-key': apiKey,
        },
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.warn(`[INJURIES] API returned ${response.status} for ${dateStr}: ${errorText.substring(0, 200)}`);
      
      // Cache empty result to avoid repeated failed requests
      injuryCache.set(dateStr, { data: [], timestamp: Date.now() });
      return [];
    }

    const data = await response.json() as RapidAPIResponse;
    
    if (!data.body || !Array.isArray(data.body)) {
      console.warn("[INJURIES] Unexpected API response format");
      return [];
    }

    const injuries: InjuryReport[] = data.body.map((player) => ({
      playerName: player.playerName,
      status: player.currentInjuryStatus,
      description: player.desc,
      date: player.dateOfInjury,
    }));

    // Cache the result
    injuryCache.set(dateStr, { data: injuries, timestamp: Date.now() });
    
    console.log(`[INJURIES] Fetched ${injuries.length} injury reports for ${dateStr}`);
    return injuries;
  } catch (error) {
    console.warn("[INJURIES] Failed to fetch injury data, continuing without it:", error);
    // Cache empty result to avoid repeated failed requests
    injuryCache.set(dateStr, { data: [], timestamp: Date.now() });
    return [];
  }
}

/**
 * Get injuries for a specific team by filtering player names
 * Note: RapidAPI nichustm/nba-injuries-reports returns league-wide injuries
 * without team associations in the response. We return all injuries and let
 * the AI contextualize which players are relevant to each team.
 */
export async function getTeamInjuries(
  teamName: string,
  date: Date = new Date()
): Promise<InjuryReport[]> {
  const allInjuries = await getNBAInjuries(date);
  
  // TODO: If API adds team field in future, filter here:
  // return allInjuries.filter(inj => inj.team === teamName);
  
  return allInjuries;
}

/**
 * Get key injuries summary for AI prompt
 */
export function formatInjuriesForAI(injuries: InjuryReport[]): string {
  if (injuries.length === 0) {
    return "No significant injuries reported.";
  }

  const outInjuries = injuries.filter(i => i.status === "Out");
  const questionableInjuries = injuries.filter(i => i.status === "Questionable");
  
  const lines: string[] = [];
  
  if (outInjuries.length > 0) {
    lines.push(`OUT: ${outInjuries.map(i => `${i.playerName} (${i.description})`).join(', ')}`);
  }
  
  if (questionableInjuries.length > 0) {
    lines.push(`QUESTIONABLE: ${questionableInjuries.map(i => `${i.playerName} (${i.description})`).join(', ')}`);
  }

  return lines.join('\n');
}

/**
 * Get critical injuries (Out status) for display on frontend
 */
export function getCriticalInjuries(injuries: InjuryReport[]): InjuryReport[] {
  return injuries.filter(i => i.status === "Out" || i.status === "Questionable");
}
