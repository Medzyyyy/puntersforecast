import OpenAI from "openai";
import type { Match, Prediction, Team } from "@shared/schema";
import { getTeamInfo, getTeamLastResults } from "./services/sportsdb-api";
import { searchGameRecap } from "./services/brave-search-api";
import { getOddsForMatch } from "./services/odds-api";
import { getNBAInjuries, formatInjuriesForAI } from "./services/injuries";
import { extractPatternsFromPostMortem } from "./services/pattern-extraction";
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
  
  console.log(`[POST-MORTEM] Analyzing why prediction failed for ${homeTeamName} vs ${awayTeamName}`);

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

  const matchResult = `Final Score: ${homeTeamName} ${match.scoreHome} - ${match.scoreAway} ${awayTeamName}`;

  const newsInfo = gameRecaps.length > 0
    ? `\nPOST-GAME ANALYSIS & RECAPS:\n${gameRecaps.slice(0, 5).map((a: any) => `- ${a.title} (${a.source})\n  ${a.snippet.substring(0, 150)}...`).join('\n\n')}\n\n⚠️ Review the post-game analysis above carefully - what actually happened in the match that your prediction missed?`
    : '\n⚠️ No post-game recaps available - analyze based on the final score and your original reasoning.';

  const injuryInfo = injuryData.length > 0 
    ? `\n\nINJURY CONTEXT:\n${formatInjuriesForAI(injuryData)}\n\n⚠️ If you overlooked these injuries in your original prediction, acknowledge it.`
    : '';

  // Check if the original prediction had odds data
  const hadOddsInPrediction = Array.isArray(prediction.sources) && prediction.sources.some((s: any) => s.kind === 'odds');
  
  const wisdomOfCrowdsContext = hadOddsInPrediction ? `

📚 WISDOM OF CROWDS ANALYSIS:
Your original prediction had access to betting odds, which represent the collective intelligence of thousands of informed bettors risking real money. These odds aggregate:
- Statistical analysis from sharp bettors
- Insider knowledge and local intelligence  
- Real-time injury/lineup updates
- Financial stakes ensuring serious analysis

If the betting market (wisdom of crowds) predicted the opposite of what you chose, analyze:
- Did you have valid reasons to go against the market consensus?
- Was there information you had that the market didn't?
- Or did you underweight the market's collective wisdom?

The market is often right - deviating from it requires strong justification.
` : '';

  const advancedMetricsGuidance = `

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 ADVANCED ANALYTICS DIAGNOSTIC (Use for deeper analysis):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

When analyzing why the prediction failed, consider these specific analytical factors:

SHOOTING EFFICIENCY (Four Factors):
- Did the actual eFG% differential match your projection?
- Was turnover impact (TOV%) accurately assessed?
- Did rebounding (ORB%/DRB%) play a bigger role than expected?
- Was free throw rate (FTr) a deciding factor you missed?

SHOT QUALITY & SELECTION:
- Did shot distribution (rim vs mid-range vs 3PT) differ from expectations?
- Was one team's shot quality significantly better/worse than projected?
- Did a team exploit specific defensive weaknesses (e.g., corner 3s)?

LINEUP & INJURY IMPACT:
- Were injury replacements better/worse than expected?
- Did missing multiple players create a cluster effect you underestimated?
- Was depth score calculation accurate?
- Did spacing or rim pressure suffer more than projected?

REST & PACE FACTORS:
- Did back-to-back or schedule fatigue impact performance more/less than expected?
- Was projected game pace accurate? (Did it affect shot volume/efficiency?)
- Did rest advantage differential play out as calculated?

STYLE MATCHUP:
- Did play style clash create unexpected advantages?
- Were modern vs traditional analytics-driven approaches a factor?

Use these diagnostic questions to identify SPECIFIC analytical errors, not just "I was wrong."
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`;

  const prompt = `You are "The Machine" - analyzing why your prediction was WRONG. Be brutally honest and educational.${advancedMetricsGuidance}

ORIGINAL PREDICTION:
- Predicted Winner: ${predictedWinner}
- Confidence: ${prediction.confidencePct}%
- Reasoning: ${Array.isArray(prediction.rationaleBullets) ? (prediction.rationaleBullets as string[]).join('; ') : 'No reasoning available'}

ACTUAL RESULT:
- ${matchResult}
- Actual Winner: ${actualWinnerName}

${newsInfo}${injuryInfo}${wisdomOfCrowdsContext}

TASK: Provide a CONDENSED post-mortem analysis (80-100 words total) in this exact format:

CRITICAL - Your analysis MUST:
- Be SHORT and PUNCHY (80-100 words total)
- Use **bold text** to emphasize key points (main oversight, critical factors, lessons)
- Lead with the primary reason the prediction failed
- Consolidate information - don't repeat yourself

CONDENSED Structure (80-100 words):
- Paragraph 1: **Lead with the main reason prediction failed** in ONE bold sentence (key oversight, underestimation, unexpected factor)
- Paragraph 2: **What happened in the match** - Consolidate match events, tactical shifts, key moments with specific details (scores, player performances, tactical changes)
- Paragraph 3: **Lesson learned** - ONE sentence synthesis of what to improve for future predictions

EXAMPLE of required CONDENSED format (FIRST PERSON):
"**I underestimated Fulham's defensive resilience and tactical discipline, leading to my 70% confidence pick for Arsenal failing.**

**What happened:** Fulham deployed a compact 5-3-2 formation that neutralized Arsenal's wing play, with Mitrović scoring twice on counter-attacks (31', 58'). Arsenal dominated possession (68%) but struggled to break down Fulham's organized defense, managing only 2 shots on target despite 18 total attempts. The betting odds (-180 Arsenal) reflected market consensus that Arsenal's attacking superiority would prevail.

**Lesson learned:** When facing well-organized defensive setups, possession dominance doesn't guarantee goals—I must weigh clinical finishing potential over territorial control."

Requirements:
- Reference SPECIFIC match data (scores, tactics, player names, formations)
- Use **bold** for critical points
- Write in first person as "The Machine" admitting the mistake
- Focus on actionable insights
- Remove ALL repetitive language`;

  try {
    const completion = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7,
      max_tokens: 500,
    });

    const analysis = completion.choices[0]?.message?.content?.trim() || "Analysis unavailable";
    console.log(`[POST-MORTEM] Generated analysis: ${analysis.substring(0, 100)}...`);
    
    // Extract learning patterns from the post-mortem
    try {
      const patterns = extractPatternsFromPostMortem(
        analysis,
        match,
        homeTeam,
        awayTeam,
        prediction.machinePick as "HOME" | "AWAY" | "DRAW",
        actualWinner
      );
      
      console.log(`[POST-MORTEM] Extracted ${patterns.length} learning patterns`);
      
      // Store each pattern in the database
      for (const pattern of patterns) {
        await storage.createAnalyticsLearning({
          matchId: match.id,
          teamId: pattern.teamId,
          league: pattern.league,
          factorType: pattern.factorType,
          adjustment: pattern.adjustment,
          confidence: 1.0, // Start with base confidence
          pattern: pattern.pattern,
        });
        
        console.log(`[POST-MORTEM] Stored learning: ${pattern.factorType} adjustment ${pattern.adjustment > 0 ? '+' : ''}${(pattern.adjustment * 100).toFixed(0)}%`);
      }
    } catch (learningError) {
      console.error("[POST-MORTEM] Error extracting/storing learning patterns:", learningError);
      // Don't fail the whole post-mortem if learning extraction fails
    }
    
    return analysis;
  } catch (error) {
    console.error("[POST-MORTEM] Error generating analysis:", error);
    return "Unable to generate post-mortem analysis at this time.";
  }
}
