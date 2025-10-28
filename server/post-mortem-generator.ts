import OpenAI from "openai";
import type { Match, Prediction, Team } from "@shared/schema";
import { getTeamInfo, getTeamLastResults } from "./services/sportsdb-api";
import { searchGameRecap } from "./services/brave-search-api";
import { getNBAInjuries, formatInjuriesForAI } from "./services/injuries";
import { extractTeamMemoriesFromAnalysis } from "./services/team-memory-extraction";
import { storage } from "./storage";

const groq = new OpenAI({
  apiKey: process.env.GROQ_API_KEY || "",
  baseURL: "https://api.groq.com/openai/v1",
});

interface PostMortemContext {
  match: Match;
  prediction: Prediction;
  homeTeam: Team;
  awayTeam: Team;
  actualWinner: "HOME" | "AWAY" | "DRAW";
}

export async function generatePostMortemAnalysis(context: PostMortemContext): Promise<string> {
  const { match, prediction, homeTeam, awayTeam, actualWinner } = context;
  const homeTeamName = homeTeam.name;
  const awayTeamName = awayTeam.name;
  
  console.log(`[POST-MORTEM] Analyzing match for team-specific learnings: ${homeTeamName} vs ${awayTeamName}`);

  const sport = match.league === 'NBA' ? 'basketball_nba' : 'soccer_epl';
  const sportName = match.league === 'NBA' ? 'NBA' : 'EPL';

  // Fetch injury data for NBA matches
  const injuryData = match.league === 'NBA' ? await getNBAInjuries(match.startTime) : [];

  // Format game date for more targeted recap search
  const gameDate = match.startTime.toISOString().split('T')[0];
  
  const [homeTeamInfo, awayTeamInfo, gameRecaps] = await Promise.all([
    getTeamInfo(homeTeamName, match.league === 'NBA' ? 'NBA' : 'English Premier League'),
    getTeamInfo(awayTeamName, match.league === 'NBA' ? 'NBA' : 'English Premier League'),
    searchGameRecap(homeTeamName, awayTeamName, sportName, gameDate),
  ]);

  const actualWinnerName = actualWinner === "HOME" ? homeTeamName : actualWinner === "AWAY" ? awayTeamName : "DRAW";
  const predictedWinner = prediction.machinePick === "HOME" ? homeTeamName : prediction.machinePick === "AWAY" ? awayTeamName : "DRAW";
  const wasMachineCorrect = prediction.machinePick === actualWinner;

  const matchResult = `Final Score: ${homeTeamName} ${match.scoreHome} - ${match.scoreAway} ${awayTeamName}`;

  const newsInfo = gameRecaps.length > 0
    ? `\nPOST-GAME ANALYSIS & RECAPS:\n${gameRecaps.slice(0, 5).map((a: any) => `- ${a.title} (${a.source})\n  ${a.snippet.substring(0, 150)}...`).join('\n\n')}`
    : '\n⚠️ No post-game recaps available - analyze based on the final score and match context.';

  const injuryInfo = injuryData.length > 0 
    ? `\n\nINJURY CONTEXT:\n${formatInjuriesForAI(injuryData)}`
    : '';

  // Determine which team won and which team lost
  const winningTeamName = actualWinnerName;
  const losingTeamName = actualWinner === "HOME" ? awayTeamName : actualWinner === "AWAY" ? homeTeamName : null;

  const prompt = `You are "The Machine" analyzing a completed match to extract team-specific performance insights for future predictions.

MATCH RESULT:
- ${matchResult}
- Winner: ${actualWinnerName}
- Machine Prediction: ${predictedWinner} ${wasMachineCorrect ? '(CORRECT)' : '(INCORRECT)'}
- Confidence: ${prediction.confidencePct}%

${newsInfo}${injuryInfo}

CRITICAL TASK: Create TWO separate analyses to build team-specific memories for future predictions:

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 DUAL-TEAM ANALYSIS FRAMEWORK
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

**Analysis 1: ${winningTeamName} - Why They Won (Strengths Demonstrated)**
Analyze what ${winningTeamName} did RIGHT that led to victory:
- Offensive strengths they exhibited (shooting, ball movement, pace control)
- Defensive patterns that worked (perimeter defense, rim protection, transition D)
- Tactical advantages they exploited
- Key player performances that made the difference
- Situational strengths (e.g., "Strong in close games", "Dominates tired opponents")

**Analysis 2: ${losingTeamName || 'Draw Analysis'} - Why They ${losingTeamName ? 'Lost' : 'Drew'} (Weaknesses Exposed)**
Analyze what ${losingTeamName || 'both teams'} did WRONG or struggled with:
- Offensive weaknesses exposed (poor shooting zones, turnovers, stagnant offense)
- Defensive vulnerabilities (allowing high eFG%, poor rebounding, transition defense gaps)
- Tactical mistakes or matchup problems
- Impact of missing players or fatigue
- Situational weaknesses (e.g., "Struggles against zone defense", "Poor on back-to-backs")

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📝 REQUIRED OUTPUT FORMAT (180-220 words total)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

**${winningTeamName} Performance Analysis:**

[2-3 paragraphs analyzing what they did well. Include specific stats, player names, tactical decisions. Focus on actionable patterns for future predictions. Be specific about offensive/defensive strengths demonstrated.]

**${losingTeamName || 'Match'} Performance Analysis:**

[2-3 paragraphs analyzing what went wrong${losingTeamName ? ' for them' : ''}. Include specific stats, tactical errors, vulnerabilities exposed. Focus on actionable weaknesses for future predictions. Be specific about what didn't work.]

**Key Takeaways for Future Predictions:**
- ${winningTeamName}: [One sentence strength to remember]
- ${losingTeamName || 'Teams'}: [One sentence weakness to remember]

CRITICAL REQUIREMENTS:
✓ Write in first person as "The Machine"
✓ Be SPECIFIC: Use player names, stats, formations, tactical details
✓ Focus on ACTIONABLE patterns (not generic observations)
✓ Each team analysis should inform their NEXT matchup independently
✓ Include both offensive AND defensive insights for each team
✓ Use **bold text** for critical insights`;

  try {
    const completion = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7,
      max_tokens: 600,
    });

    const analysis = completion.choices[0]?.message?.content?.trim() || "Analysis unavailable";
    console.log(`[POST-MORTEM] Generated dual-team analysis: ${analysis.substring(0, 100)}...`);
    
    // Extract team-specific memories from the analysis
    try {
      const memories = await extractTeamMemoriesFromAnalysis(
        analysis,
        match,
        homeTeam,
        awayTeam,
        actualWinner
      );
      
      console.log(`[POST-MORTEM] Extracted ${memories.length} team-specific memories`);
      
      // Store each memory in the database
      for (const memory of memories) {
        await storage.createTeamPerformanceMemory({
          teamId: memory.teamId,
          matchId: match.id,
          league: match.league,
          memoryType: memory.memoryType,
          category: memory.category,
          insight: memory.insight,
          context: memory.context,
          timesValidated: 0,
          timesInvalidated: 0,
          lastSeenAt: new Date(),
        });
        
        console.log(`[POST-MORTEM] Stored memory for ${memory.teamId}: ${memory.insight.substring(0, 60)}...`);
      }
    } catch (learningError) {
      console.error("[POST-MORTEM] Error extracting/storing team memories:", learningError);
      // Don't fail the whole post-mortem if memory extraction fails
    }
    
    return analysis;
  } catch (error) {
    console.error("[POST-MORTEM] Error generating analysis:", error);
    return "Unable to generate post-mortem analysis at this time.";
  }
}
