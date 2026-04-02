import type { IStorage } from "../storage";
import type { Match } from "@shared/schema";

interface RecentMatch {
  homeScore: string;
  awayScore: string;
  homeTeam: string;
  awayTeam: string;
  dateEvent: string;
}

/**
 * Calculate EPL team recent form from completed matches in database
 * Returns match objects that analytics engine can process for offensive/defensive ratings
 */
export async function getEPLRecentMatches(
  storage: IStorage,
  teamId: string,
  teamName: string,
  limit: number = 5,
  league: string = 'EPL'
): Promise<RecentMatch[]> {
  try {
    const allMatches = await storage.getMatches();
    const allTeams = new Map<string, string>();
    
    // Build team ID to name map
    for (const match of allMatches) {
      if (!allTeams.has(match.homeTeamId)) {
        const team = await storage.getTeam(match.homeTeamId);
        if (team) allTeams.set(match.homeTeamId, team.name);
      }
      if (!allTeams.has(match.awayTeamId)) {
        const team = await storage.getTeam(match.awayTeamId);
        if (team) allTeams.set(match.awayTeamId, team.name);
      }
    }
    
    // Filter matches for this team that are completed
    const teamMatches = allMatches
      .filter(m => 
        (m.homeTeamId === teamId || m.awayTeamId === teamId) && 
        m.league === league &&
        m.status === 'FINAL' &&
        m.scoreHome !== null &&
        m.scoreAway !== null
      )
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())
      .slice(0, limit);
    
    return teamMatches.map(match => ({
      homeScore: String(match.scoreHome),
      awayScore: String(match.scoreAway),
      homeTeam: allTeams.get(match.homeTeamId) || 'Unknown',
      awayTeam: allTeams.get(match.awayTeamId) || 'Unknown',
      dateEvent: match.startTime.toISOString(),
    }));
  } catch (error) {
    console.error(`[EPL-FORM] Error calculating recent matches for team ${teamId}:`, error);
    return [];
  }
}
