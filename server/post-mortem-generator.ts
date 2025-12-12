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
  
  // Different prompt framework based on prediction accuracy
  const analysisType = isMachineCorrect ? "SUCCESS ANALYSIS" : "FAILURE ANALYSIS";
  const analysisGoal = isMachineCorrect 
    ? "validate which factors correctly predicted this outcome and reinforce successful patterns"
    : "identify which factors were missed or misweighted to improve future predictions";
  
  const prompt = `You are "The Machine" analyzing a completed match to extract team-specific performance insights for future predictions.

MATCH RESULT:
- ${matchResult}
- ${isDraw ? 'Result: DRAW' : `Winner: ${actualWinnerName}`}
- Machine Prediction: ${predictedWinner} ${isMachineCorrect ? '(CORRECT ✓)' : '(INCORRECT ✗)'}
- Confidence: ${prediction.confidencePct}%

${newsInfo}${injuryInfo}

ANALYSIS TYPE: ${analysisType}
GOAL: ${analysisGoal}

${isMachineCorrect ? `
🎯 CORRECT PREDICTION - REINFORCEMENT ANALYSIS

Since the prediction was CORRECT, analyze what factors led to success:
- Which key factors did we identify correctly? (injuries, home advantage, rest, form, etc.)
- What patterns proved reliable in this matchup?
- Were there any unexpected elements that worked in our favor despite not predicting them?
- Which team-specific strengths/weaknesses manifested as expected?

Focus: VALIDATE and STRENGTHEN the decision-making patterns that led to success.
` : `
⚠️ INCORRECT PREDICTION - ERROR ANALYSIS

Since the prediction was WRONG, analyze what we missed:
- Which key factors did we underweight or miss entirely?
- What patterns failed to materialize or were misread?
- Were there unexpected events (injuries, lineup changes, tactical surprises)?
- Which team-specific strengths/weaknesses did we misjudge?

Focus: IDENTIFY GAPS and ADJUST the decision-making patterns that led to failure.
`}

CRITICAL TASK: Create TWO separate team analyses to build team-specific memories for future predictions:

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 DUAL-TEAM ANALYSIS FRAMEWORK
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

${isMachineCorrect ? `
${isDraw ? `
**Analysis 1: ${homeTeamName} - Pattern Validation (What We Got Right)**
Analyze which of our pre-match insights about ${homeTeamName} proved accurate:
- Did predicted strengths manifest? (offensive/defensive patterns we identified)
- Did predicted weaknesses show up? (vulnerabilities we flagged)
- Were injury impacts accurate? (if applicable)
- Did situational factors play out as expected? (rest, home/away, momentum)
- Which team-specific memories proved reliable?

**Analysis 2: ${awayTeamName} - Pattern Validation (What We Got Right)**
Analyze which of our pre-match insights about ${awayTeamName} proved accurate:
- Did predicted strengths manifest? (offensive/defensive patterns we identified)
- Did predicted weaknesses show up? (vulnerabilities we flagged)
- Were injury impacts accurate? (if applicable)
- Did situational factors play out as expected? (rest, home/away, momentum)
- Which team-specific memories proved reliable?
` : `
**Analysis 1: ${actualWinnerName} - Pattern Validation (Why We Were Right)**
We correctly predicted ${actualWinnerName} would win. Analyze which factors we identified correctly:
- Which strengths did we correctly anticipate? (offensive/defensive advantages)
- Were our injury impact assessments accurate?
- Did predicted tactical advantages materialize?
- Which team-specific patterns proved reliable? (e.g., home dominance, rest advantage)
- What key factors confirmed our prediction?

**Analysis 2: ${actualWinner === "HOME" ? awayTeamName : homeTeamName} - Pattern Validation (Why We Were Right)**
We correctly predicted ${actualWinner === "HOME" ? awayTeamName : homeTeamName} would lose. Analyze which weaknesses we identified correctly:
- Which vulnerabilities did we correctly anticipate?
- Were our concerns about injuries/fatigue valid?
- Did predicted tactical disadvantages materialize?
- Which team-specific weaknesses proved reliable? (e.g., road struggles, back-to-back issues)
- What key factors confirmed our prediction?
`}` : `
${isDraw ? `
**Analysis 1: ${homeTeamName} - Missed Factors & Misjudgments**
Analyze what we MISSED or MISJUDGED about ${homeTeamName}:
- Did we underestimate certain strengths that emerged?
- Did we overestimate weaknesses that didn't show up?
- Were there unexpected tactical adjustments we didn't account for?
- Did we misjudge injury impacts or lineup changes?
- Which team-specific patterns failed to materialize as expected?

**Analysis 2: ${awayTeamName} - Missed Factors & Misjudgments**
Analyze what we MISSED or MISJUDGED about ${awayTeamName}:
- Did we underestimate certain strengths that emerged?
- Did we overestimate weaknesses that didn't show up?
- Were there unexpected tactical adjustments we didn't account for?
- Did we misjudge injury impacts or lineup changes?
- Which team-specific patterns failed to materialize as expected?
` : `
**Analysis 1: ${actualWinnerName} - Underestimated Factors (What We Missed)**
We did NOT predict ${actualWinnerName} would win. Analyze what we underestimated or missed:
- Which strengths did we fail to recognize or underweight?
- Were there unexpected advantages (tactical, personnel, motivation)?
- Did we misjudge injury impacts or lineup effectiveness?
- Which team-specific patterns did we overlook or dismiss?
- What key factors did we miss that led to their victory?

**Analysis 2: ${actualWinner === "HOME" ? awayTeamName : homeTeamName} - Overestimated Factors (What We Got Wrong)**
We incorrectly predicted ${actualWinner === "HOME" ? awayTeamName : homeTeamName} would win. Analyze what we overestimated:
- Which strengths did we overvalue that didn't materialize?
- Were there weaknesses we failed to account for?
- Did we misjudge tactical matchups or situational factors?
- Which team-specific patterns proved unreliable?
- What key factors did we overestimate that led to their loss?
`}`}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📝 REQUIRED OUTPUT FORMAT (180-220 words total)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

${isMachineCorrect ? `
**${isDraw ? `${homeTeamName}` : actualWinnerName} Analysis - Validated Factors:**

[2-3 paragraphs analyzing which pre-match factors proved accurate. Include specific stats, player names, tactical patterns that confirmed our prediction. Focus on reinforcing successful pattern recognition. ${isDraw ? 'Cover both predicted strengths and weaknesses that materialized.' : 'Be specific about which predicted advantages materialized.'}]

**${isDraw ? `${awayTeamName}` : (actualWinner === "HOME" ? awayTeamName : homeTeamName)} Analysis - Validated Factors:**

[2-3 paragraphs analyzing which pre-match factors proved accurate. Include specific stats, tactical decisions that confirmed our prediction. Focus on reinforcing successful pattern recognition. ${isDraw ? 'Cover both predicted strengths and weaknesses that materialized.' : 'Be specific about which predicted disadvantages materialized.'}]

**Key Patterns Validated for Future Predictions:**
- ${isDraw ? homeTeamName : actualWinnerName}: [One sentence about which pattern/factor proved reliable]
- ${isDraw ? awayTeamName : (actualWinner === "HOME" ? awayTeamName : homeTeamName)}: [One sentence about which pattern/factor proved reliable]
` : `
**${isDraw ? `${homeTeamName}` : actualWinnerName} Analysis - Missed/Underestimated Factors:**

[2-3 paragraphs analyzing what we missed or underestimated about this team. Include specific stats, player performances, tactical elements we failed to weight properly. Focus on identifying gaps in our analysis. ${isDraw ? 'Cover both underestimated strengths and overestimated weaknesses.' : 'Be specific about which advantages we failed to recognize.'}]

**${isDraw ? `${awayTeamName}` : (actualWinner === "HOME" ? awayTeamName : homeTeamName)} Analysis - Overestimated Factors:**

[2-3 paragraphs analyzing what we overestimated about this team. Include specific stats, tactical decisions that didn't play out as expected. Focus on identifying pattern failures. ${isDraw ? 'Cover both overestimated strengths and underestimated weaknesses.' : 'Be specific about which predicted advantages failed to materialize.'}]

**Key Lessons for Future Predictions:**
- ${isDraw ? homeTeamName : actualWinnerName}: [One sentence about what factor/pattern we need to adjust or add]
- ${isDraw ? awayTeamName : (actualWinner === "HOME" ? awayTeamName : homeTeamName)}: [One sentence about what factor/pattern we need to adjust or add]
`}

CRITICAL REQUIREMENTS:
✓ Write in first person as "The Machine"
✓ Be SPECIFIC: Use player names, stats, formations, tactical details
✓ Focus on ACTIONABLE patterns (not generic observations)
${isMachineCorrect 
  ? '✓ VALIDATE what worked - reinforce successful decision-making patterns'
  : '✓ IDENTIFY what failed - pinpoint gaps and adjustment needs'}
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
