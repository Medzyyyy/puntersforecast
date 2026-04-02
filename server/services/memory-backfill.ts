import OpenAI from "openai";
import { storage } from "../storage";
import { db } from "../db";
import { teams, matches } from "@shared/schema";
import type { Team, Match } from "@shared/schema";
import { fetchNBAGameSummary } from "./espn-news";
import { eq, and, or } from "drizzle-orm";

const groq = new OpenAI({
  apiKey: process.env.GROQ_API_KEY || "",
  baseURL: "https://api.groq.com/openai/v1",
});

interface BackfillMemory {
  teamId: string;
  memoryType: "strength" | "weakness";
  category: "offense" | "defense" | "injuries" | "rest" | "situational" | "tactical";
  insight: string;
  context: string;
}

/**
 * Backfills team performance memories from completed games this season
 * Uses ESPN game summaries + scores to generate memories for both teams
 */
export async function backfillTeamMemories(
  league: "NBA" | "EPL" | "NFL" | "MLB" | "AFL",
  limitPerTeam: number = 5
): Promise<number> {
  console.log(`[MEMORY-BACKFILL] Starting backfill for ${league} teams (${limitPerTeam} games each)`);

  // Get all teams in the league  
  const allTeams = await db.select().from(teams).where(eq(teams.league, league));
  const leagueTeams = allTeams;
  
  console.log(`[MEMORY-BACKFILL] Found ${leagueTeams.length} ${league} teams to backfill`);
  
  let totalMemoriesCreated = 0;

  // Process each team
  for (const team of leagueTeams) {
    try {
      const memoriesCreated = await backfillSingleTeam(team, limitPerTeam);
      totalMemoriesCreated += memoriesCreated;
      console.log(`[MEMORY-BACKFILL] Created ${memoriesCreated} memories for ${team.name}`);
    } catch (error) {
      console.error(`[MEMORY-BACKFILL] Error backfilling ${team.name}:`, error);
    }
  }

  console.log(`[MEMORY-BACKFILL] Backfill complete: ${totalMemoriesCreated} total memories created`);
  return totalMemoriesCreated;
}

/**
 * Backfill memories for a single team from their recent completed games
 */
async function backfillSingleTeam(team: Team, limit: number): Promise<number> {
  // Get completed matches for this team
  const allMatches = await storage.getMatches();
  const teamMatches = allMatches.filter((m: Match) => 
    (m.homeTeamId === team.id || m.awayTeamId === team.id) && m.league === team.league
  );
  const completedMatches = teamMatches
    .filter((m: Match) => m.status === "FINAL" && m.scoreHome !== null && m.scoreAway !== null)
    .sort((a: Match, b: Match) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())
    .slice(0, limit);

  if (completedMatches.length === 0) {
    console.log(`[MEMORY-BACKFILL] No completed matches found for ${team.name}`);
    return 0;
  }

  console.log(`[MEMORY-BACKFILL] Processing ${completedMatches.length} completed matches for ${team.name}`);

  let memoriesCreated = 0;

  for (const match of completedMatches) {
    try {
      // Check if we already have memories for this match
      const existingMemories = await storage.getTeamMemories(team.id, 100);
      const matchMemories = existingMemories.filter((mem: any) => mem.matchId === match.id);
      if (matchMemories.length > 0) {
        console.log(`[MEMORY-BACKFILL] Skipping ${match.id} - memories already exist`);
        continue;
      }

      // Generate memories from this match
      const memories = await generateMemoriesFromMatch(match, team);
      
      // Store memories
      for (const memory of memories) {
        await storage.createTeamPerformanceMemory({
          teamId: memory.teamId,
          matchId: match.id,
          league: team.league,
          memoryType: memory.memoryType,
          category: memory.category,
          insight: memory.insight,
          context: memory.context,
          lastSeenAt: match.startTime, // Use match date as last seen
          isBackfilled: true, // Mark as backfilled historical memory
        });
        memoriesCreated++;
      }

      console.log(`[MEMORY-BACKFILL] Created ${memories.length} memories from match ${match.id}`);
    } catch (error) {
      console.error(`[MEMORY-BACKFILL] Error processing match ${match.id}:`, error);
    }
  }

  return memoriesCreated;
}

/**
 * Generate team-specific memories from a completed match
 * Uses AI to analyze the result and extract strengths/weaknesses
 */
async function generateMemoriesFromMatch(
  match: Match,
  team: Team
): Promise<BackfillMemory[]> {
  // Get opponent team
  const opponentId = match.homeTeamId === team.id ? match.awayTeamId : match.homeTeamId;
  const opponent = await storage.getTeam(opponentId);
  
  if (!opponent) {
    console.log(`[MEMORY-BACKFILL] Opponent not found for match ${match.id}`);
    return [];
  }

  // Determine match outcome for this team
  const isHome = match.homeTeamId === team.id;
  const teamScore = isHome ? match.scoreHome! : match.scoreAway!;
  const opponentScore = isHome ? match.scoreAway! : match.scoreHome!;
  
  let outcome: "win" | "loss" | "draw";
  if (teamScore > opponentScore) outcome = "win";
  else if (teamScore < opponentScore) outcome = "loss";
  else outcome = "draw";

  // Fetch game summary for context (if available)
  // Currently only NBA has ESPN game summary support
  // NFL/MLB/EPL will proceed without recap - AI can still generate memories from score
  let gameSummary = "";
  if (match.externalId) {
    try {
      if (match.league === "NBA") {
        const summary = await fetchNBAGameSummary(match.externalId);
        if (summary?.article?.headline) {
          gameSummary = `Recap: ${summary.article.headline}. ${summary.article.description || ""}`;
        }
      }
      // NFL, MLB, EPL - no game summary fetch available yet
      // Memories will be generated based on match result and AI analysis
    } catch (error) {
      console.error(`[MEMORY-BACKFILL] Error fetching game summary:`, error);
    }
  }

  // Generate memories using AI
  const prompt = `Analyze this completed ${match.league} match and extract 2-3 specific performance insights for ${team.name}.

MATCH RESULT:
${team.name} ${teamScore} - ${opponent.name} ${opponentScore}
Outcome for ${team.name}: ${outcome.toUpperCase()}
${isHome ? `(Home game for ${team.name})` : `(Away game for ${team.name})`}
${gameSummary ? `\n${gameSummary}` : ''}

TASK: Extract ${outcome === "win" ? "STRENGTHS" : outcome === "loss" ? "WEAKNESSES" : "STRENGTHS & WEAKNESSES"} demonstrated by ${team.name} in this match.

${outcome === "win" ? `
Since ${team.name} WON, focus on what they did RIGHT:
- Offensive strengths (scoring efficiency, shot selection, pace)
- Defensive patterns that worked (perimeter defense, rim protection)
- Tactical advantages they exploited
- Key performance factors that led to victory
` : outcome === "loss" ? `
Since ${team.name} LOST, focus on what went WRONG:
- Offensive weaknesses (poor shooting, turnovers, stagnant offense)
- Defensive vulnerabilities (allowing high scoring, poor rebounding)
- Tactical mistakes or matchup problems
- Performance gaps that led to defeat
` : `
Since the match was a DRAW, identify BOTH:
- What ${team.name} did well (strengths shown)
- What ${team.name} struggled with (weaknesses exposed)
`}

OUTPUT FORMAT: Return a JSON array of 2-3 insights. Each insight must have:
{
  "memoryType": "${outcome === "win" ? "strength" : outcome === "loss" ? "weakness" : "strength or weakness"}",
  "category": "offense | defense | injuries | rest | situational | tactical",
  "insight": "Specific actionable insight (1 sentence, <100 chars)"
}

CRITICAL RULES:
- Be SPECIFIC: Reference the actual score, opponent, performance patterns
- Make it ACTIONABLE: Insights should inform future predictions
- Keep insights CONCISE: 1 sentence max per insight
- Categories: offense, defense, injuries, rest, situational, tactical
- ${outcome === "win" ? 'All insights should be memoryType: "strength"' : outcome === "loss" ? 'All insights should be memoryType: "weakness"' : 'Mix strength and weakness insights based on what you observed'}

Respond with ONLY the JSON array, no additional text.`;

  try {
    const completion = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [
        {
          role: "system",
          content: "You are an expert sports analyst. Extract specific performance insights. Respond only with valid JSON.",
        },
        {
          role: "user",
          content: prompt,
        },
      ],
      temperature: 0.6,
      max_tokens: 400,
    });

    const responseText = completion.choices[0]?.message?.content?.trim() || "[]";
    
    // Extract JSON array
    const jsonMatch = responseText.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      console.error(`[MEMORY-BACKFILL] No JSON array found in response`);
      return [];
    }

    const insights = JSON.parse(jsonMatch[0]) as Array<{
      memoryType: "strength" | "weakness";
      category: "offense" | "defense" | "injuries" | "rest" | "situational" | "tactical";
      insight: string;
    }>;

    // Convert to BackfillMemory format
    return insights.map(insight => ({
      teamId: team.id,
      memoryType: insight.memoryType,
      category: insight.category,
      insight: insight.insight,
      context: `From ${outcome} vs ${opponent.name} (${teamScore}-${opponentScore}) on ${match.startTime.toISOString().split('T')[0]}`,
    }));

  } catch (error) {
    console.error(`[MEMORY-BACKFILL] AI generation error:`, error);
    return [];
  }
}
