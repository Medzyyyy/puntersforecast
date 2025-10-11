import type { IStorage } from "./storage";
import type { Match, Prediction, Grading } from "@shared/schema";

export interface MatchupHistoryEntry {
  match: Match;
  prediction: Prediction | null;
  grading: Grading | null;
}

export async function getHistoricalMatchups(
  storage: IStorage,
  homeTeamId: string,
  awayTeamId: string,
  sport: string,
  league: string,
  limit: number = 10
): Promise<MatchupHistoryEntry[]> {
  const matches = await storage.getMatchesByTeams(homeTeamId, awayTeamId, sport, league);
  
  const finalizedMatches = matches
    .filter((m: Match) => m.status === "FINAL")
    .sort((a: Match, b: Match) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())
    .slice(0, limit);

  const historyEntries: MatchupHistoryEntry[] = [];

  for (const match of finalizedMatches) {
    const prediction = await storage.getPredictionByMatchId(match.id);
    const grading = await storage.getGradingByMatchId(match.id);
    
    historyEntries.push({
      match,
      prediction: prediction || null,
      grading: grading || null,
    });
  }

  return historyEntries;
}

export function formatHistoryForPrompt(history: MatchupHistoryEntry[]): string {
  if (history.length === 0) {
    return "No historical matchups available for these teams.";
  }

  const entries = history.map((entry, index) => {
    const { match, prediction, grading } = entry;
    const matchDate = new Date(match.startTime).toLocaleDateString();
    
    if (!prediction || !grading) {
      return `${index + 1}. ${matchDate}: Match finalized but no prediction/grading data available.`;
    }

    const outcome = grading.isMachineCorrect ? "CORRECT" : "WRONG";
    const score = match.scoreHome !== null && match.scoreAway !== null 
      ? `${match.scoreHome}-${match.scoreAway}` 
      : "Score unavailable";
    
    let analysis = `${index + 1}. ${matchDate} - Machine predicted ${prediction.machinePick}, Result: ${match.officialResult} (${score}) - Machine was ${outcome}`;
    
    if (grading.postMortemAnalysis && !grading.isMachineCorrect) {
      analysis += `\n   Learning: ${grading.postMortemAnalysis}`;
    }

    return analysis;
  });

  return `HISTORICAL MATCHUP DATA (${history.length} past games):\n${entries.join('\n')}`;
}
