import OpenAI from "openai";
import type { Match, Prediction, Team } from "@shared/schema";
import { getTeamInfo as getBallDontLieTeamInfo, getTeamLastResults as getBallDontLieTeamResults } from "./services/balldontlie-api";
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
  isMachineCorrect: boolean;
}

export async function generatePostMortemAnalysis(context: PostMortemContext): Promise<string> {
  const { match, prediction, homeTeam, awayTeam, actualWinner, isMachineCorrect } = context;
  const homeTeamName = homeTeam.name;
  const awayTeamName = awayTeam.name;
  
  console.log(`[POST-MORTEM] Analyzing ${isMachineCorrect ? 'CORRECT' : 'INCORRECT'} prediction for team-specific learnings: ${homeTeamName} vs ${awayTeamName}`);

  const sportMap: Record<string, string> = {
    'NBA': 'basketball_nba',
    'EPL': 'soccer_epl',
    'NFL': 'americanfootball_nfl',
    'MLB': 'baseball_mlb'
  };
  const sport = sportMap[match.league] || 'basketball_nba';
  const sportName = match.league as 'NBA' | 'EPL' | 'NFL' | 'MLB';

  // Fetch injury data for NBA matches (other sports use different injury sources)
  const injuryData = match.league === 'NBA' ? await getNBAInjuries(match.startTime) : [];

  // Format game date for more targeted recap search
  const gameDate = match.startTime.toISOString().split('T')[0];
  
  // Fetch team info - NBA uses BallDontLie GOAT tier, EPL gets null (ESPN summaries used instead)
  const [homeTeamInfo, awayTeamInfo, gameRecaps] = await Promise.all([
    match.league === 'NBA' ? getBallDontLieTeamInfo(homeTeamName, 'NBA') : Promise.resolve(null),
    match.league === 'NBA' ? getBallDontLieTeamInfo(awayTeamName, 'NBA') : Promise.resolve(null),
    searchGameRecap(homeTeamName, awayTeamName, sportName, gameDate),
  ]);

  const actualWinnerName = actualWinner === "HOME" ? homeTeamName : actualWinner === "AWAY" ? awayTeamName : "DRAW";
  const predictedWinner = prediction.machinePick === "HOME" ? homeTeamName : prediction.machinePick === "AWAY" ? awayTeamName : "DRAW";

  const matchResult = `Final Score: ${homeTeamName} ${match.scoreHome} - ${match.scoreAway} ${awayTeamName}`;

  const newsInfo = gameRecaps.length > 0
    ? `\nPOST-GAME ANALYSIS & RECAPS:\n${gameRecaps.slice(0, 5).map((a: any) => `- ${a.title} (${a.source})\n  ${a.snippet.substring(0, 150)}...`).join('\n\n')}`
    : '\n⚠️ No post-game recaps available - analyze based on the final score and match context.';

  const injuryInfo = injuryData.length > 0 
    ? `\n\nINJURY CONTEXT:\n${formatInjuriesForAI(injuryData)}`
    : '';

  // Determine analysis structure based on result
  const isDraw = actualWinner === "DRAW";
  
  // Sport-specific analysis lens — what actually matters in each league
  const sportLens: Record<string, string> = {
    NBA: `NBA lens: Focus on whichever 2-3 of these were decisive — pace control, foul trouble on key players, fourth-quarter execution, bench depth, three-point shooting variance, paint scoring vs perimeter defence, pick-and-roll coverage, transition points. Ignore factors that weren't relevant to this game.`,
    EPL: `EPL lens: Focus on whichever 2-3 of these were decisive — pressing intensity and effectiveness, formation matchup (who exploited which flank), set-piece danger, fullback attacking contribution, goalkeeper decision-making, how subs changed the game. Ignore factors that weren't relevant.`,
    NFL: `NFL lens: Focus on whichever 2-3 of these were decisive — turnover margin (the most predictive NFL stat), red zone efficiency (TDs vs field goals), QB performance under pressure, offensive vs defensive line battle, third-down conversion rate, special teams impact. Ignore factors that weren't relevant.`,
    MLB: `MLB lens: Focus on whichever 2-3 of these were decisive — starting pitcher performance (innings, earned runs, K/BB ratio), bullpen usage and effectiveness, batting average with runners in scoring position, defensive errors, how the lineup attacked the opposing starter. Ignore factors that weren't relevant.`,
  };
  const leagueLens = sportLens[match.league] || sportLens.NBA;

  const team1 = isDraw ? homeTeamName : actualWinnerName;
  const team2 = isDraw ? awayTeamName : (actualWinner === "HOME" ? awayTeamName : homeTeamName);

  const prompt = `You are "The Machine" — a cold, honest sports prediction system writing a post-match autopsy. Your job is to extract 2-3 specific, useful insights per team from this game to sharpen future predictions.

MATCH: ${homeTeamName} ${match.scoreHome} – ${match.scoreAway} ${awayTeamName} (${match.league})
RESULT: ${isDraw ? 'DRAW' : `${actualWinnerName} won`}
YOUR PREDICTION: ${predictedWinner} — ${isMachineCorrect ? 'CORRECT ✓' : 'WRONG ✗'}
CONFIDENCE CALLED: ${prediction.confidencePct}%

${newsInfo}${injuryInfo}

${leagueLens}

${isMachineCorrect
  ? `YOUR PREDICTION WAS CORRECT. Write an honest account of which signals held up and why they were reliable — not self-congratulation. If something went right for the wrong reason, say so. If there was a factor you didn't model that still ended up helping, acknowledge it.`
  : `YOUR PREDICTION WAS WRONG. Write an honest autopsy. Identify what you underestimated, what you overestimated, and what you missed entirely. Be specific about the gap between your model and reality. Don't make excuses — find the correctable pattern.`}

FORMAT (required):
Write exactly two team sections. Each section must begin with the header **[Team Name] Analysis:** on its own line, followed by 2-3 paragraphs of flowing prose — no bullet points, no numbered lists.

Pick the 2-3 factors that actually explain each team's performance in THIS game. Ignore the rest.
Name specific players from the recaps where available. Describe what happened concretely.
Use natural analytical language — words like "struggled", "dominated", "exploited", "failed", "overestimated", "underestimated", "missed", "overlooked" belong in a real autopsy.

FACT-GROUNDING RULE (mandatory):
Only cite specific stats or numbers that appear in the post-game recaps provided above.
If exact numbers aren't available, describe performance qualitatively — never invent figures.

BANNED PHRASES (do not use these):
- "As I analyze the match, I identified that..."
- "will be a reliable pattern to consider in future predictions"
- "proved accurate" repeated as a closing formula
- Any sentence that could apply to any game in any sport

LENGTH: 200-260 words total across both sections.

**${team1} Analysis:**

**${team2} Analysis:**`;


  try {
    const completion = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.85,
      max_tokens: 800,
    });

    const analysis = completion.choices[0]?.message?.content?.trim() || "Analysis unavailable";
    console.log(`[POST-MORTEM] Generated dual-team analysis: ${analysis.substring(0, 100)}...`);
    
    // Extract team-specific memories from the analysis
    try {
      // If prediction was correct, fetch existing memories to check for pattern validation
      let existingMemories: Array<{id: string, teamId: string, category: string, insight: string, memoryType: string}> = [];
      if (isMachineCorrect) {
        const homeMemories = await storage.getTeamMemories(homeTeam.id);
        const awayMemories = await storage.getTeamMemories(awayTeam.id);
        existingMemories = [...homeMemories, ...awayMemories];
        console.log(`[POST-MORTEM] Fetched ${existingMemories.length} existing memories for validation check`);
      }
      
      const memories = await extractTeamMemoriesFromAnalysis(
        analysis,
        match,
        homeTeam,
        awayTeam,
        actualWinner,
        isMachineCorrect,
        existingMemories
      );
      
      console.log(`[POST-MORTEM] Extracted ${memories.length} team-specific memories`);
      
      // Store each memory or validate existing patterns
      for (const memory of memories) {
        if (memory.shouldValidateExisting && memory.existingMemoryId) {
          // Increment validation counter for existing memory
          await storage.incrementMemoryValidation(memory.existingMemoryId, true);
          console.log(`[POST-MORTEM] ✓ Validated existing pattern: ${memory.insight.substring(0, 60)}...`);
        } else {
          // Create new memory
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
          
          console.log(`[POST-MORTEM] Stored new memory for ${memory.teamId}: ${memory.insight.substring(0, 60)}...`);
        }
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
