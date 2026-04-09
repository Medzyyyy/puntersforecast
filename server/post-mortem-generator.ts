import OpenAI from "openai";
import type { Match, Prediction, Team } from "@shared/schema";
import { teamBettingPatterns, playerGameStats } from "@shared/schema";
import { db } from "./db";
import { eq } from "drizzle-orm";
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

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmt(n: number | null | undefined, decimals = 1): string {
  return n != null ? n.toFixed(decimals) : "—";
}

function delta(actual: number, average: number | null | undefined): string {
  if (average == null) return "";
  const diff = actual - average;
  const sign = diff >= 0 ? "+" : "";
  return ` (${sign}${diff.toFixed(1)} vs avg)`;
}

function resultSequence(results: string[] | null | undefined): string {
  if (!results || results.length === 0) return "—";
  return results.slice(-10).join("-");
}

// ── Team scoring profile block ────────────────────────────────────────────────

type TeamPattern = typeof teamBettingPatterns.$inferSelect;

function buildScoringProfileBlock(
  team: Team,
  isHome: boolean,
  actualScore: number,
  actualAllowed: number,
  pattern: TeamPattern | undefined,
): string {
  if (!pattern) return "";

  const venue = isHome ? "home" : "away";
  const avgScored = isHome ? pattern.avgScoredHome : pattern.avgScoredAway;
  const avgAllowed = isHome ? pattern.avgAllowedHome : pattern.avgAllowedAway;

  const scoredDelta = delta(actualScore, avgScored);
  const allowedDelta = delta(actualAllowed, avgAllowed);

  let block = `\n${team.name.toUpperCase()} SCORING PROFILE (${venue.toUpperCase()}):`;
  block += `\n  Scored today: ${actualScore}${scoredDelta}`;
  if (avgScored != null) block += `  |  Season avg scored (${venue}): ${fmt(avgScored)}`;
  block += `\n  Allowed today: ${actualAllowed}${allowedDelta}`;
  if (avgAllowed != null) block += `  |  Season avg allowed (${venue}): ${fmt(avgAllowed)}`;

  if (pattern.last5AvgScored != null) {
    block += `\n  Last-5 avg scored: ${fmt(pattern.last5AvgScored)}`;
  }
  if (pattern.last10Results && pattern.last10Results.length > 0) {
    block += `  |  Last ${pattern.last10Results.length} results: ${resultSequence(pattern.last10Results)}`;
  }

  if (pattern.scorePatternConfidence != null) {
    block += `\n  Score prediction accuracy: ${pattern.scorePatternConfidence.toFixed(0)}%`;
    if (pattern.avgScoreError != null) block += `  |  Avg error: ±${fmt(pattern.avgScoreError)} pts`;
  }

  if (pattern.atsWins + pattern.atsLosses > 0) {
    block += `\n  ATS record: ${pattern.atsWins}W-${pattern.atsLosses}L`;
  }

  // Rest-day splits
  if (pattern.avgScore1DayRest != null || pattern.avgScore2_3DayRest != null || pattern.avgScore4PlusRest != null) {
    const restParts: string[] = [];
    if (pattern.avgScore1DayRest != null) restParts.push(`B2B: ${fmt(pattern.avgScore1DayRest)}`);
    if (pattern.avgScore2_3DayRest != null) restParts.push(`2-3 days: ${fmt(pattern.avgScore2_3DayRest)}`);
    if (pattern.avgScore4PlusRest != null) restParts.push(`4+ days: ${fmt(pattern.avgScore4PlusRest)}`);
    if (restParts.length > 0) block += `\n  Rest-day scoring — ${restParts.join(" | ")}`;
  }

  // Opponent-tier splits
  if (pattern.avgScoreVsElite != null || pattern.avgScoreVsWeak != null) {
    const tierParts: string[] = [];
    if (pattern.avgScoreVsElite != null) tierParts.push(`vs Elite (ELO 1650+): ${fmt(pattern.avgScoreVsElite)}`);
    if (pattern.avgScoreVsStrong != null) tierParts.push(`vs Strong: ${fmt(pattern.avgScoreVsStrong)}`);
    if (pattern.avgScoreVsWeak != null) tierParts.push(`vs Weak: ${fmt(pattern.avgScoreVsWeak)}`);
    if (tierParts.length > 0) block += `\n  Opponent-tier scoring — ${tierParts.join(" | ")}`;
  }

  // Sport-specific extras
  if (pattern.sportData) {
    const sd = pattern.sportData as Record<string, unknown>;
    const league = pattern.league;

    if (league === "NBA") {
      const extras: string[] = [];
      if (sd.pace != null) extras.push(`Pace: ${Number(sd.pace).toFixed(0)} poss/game`);
      if (sd.offRating != null) extras.push(`OffRtg: ${Number(sd.offRating).toFixed(1)}`);
      if (sd.defRating != null) extras.push(`DefRtg: ${Number(sd.defRating).toFixed(1)}`);
      if (sd.b2bWins != null) extras.push(`B2B record: ${sd.b2bWins}W-${sd.b2bLosses ?? 0}L`);
      if (extras.length > 0) block += `\n  NBA specifics — ${extras.join(" | ")}`;
    } else if (league === "EPL") {
      const extras: string[] = [];
      if (sd.cleanSheetsHome != null) extras.push(`Clean sheets (H): ${sd.cleanSheetsHome}`);
      if (sd.cleanSheetsAway != null) extras.push(`Clean sheets (A): ${sd.cleanSheetsAway}`);
      if (sd.bttsRate != null) extras.push(`BTTS rate: ${sd.bttsRate}%`);
      if (sd.over2GoalsRate != null) extras.push(`Over 2 goals: ${sd.over2GoalsRate}%`);
      if (extras.length > 0) block += `\n  EPL specifics — ${extras.join(" | ")}`;
    } else if (league === "MLB") {
      const extras: string[] = [];
      if (sd.runsPerGameHome != null) extras.push(`RPG (H): ${Number(sd.runsPerGameHome).toFixed(1)}`);
      if (sd.runsPerGameAway != null) extras.push(`RPG (A): ${Number(sd.runsPerGameAway).toFixed(1)}`);
      if (sd.parkFactor != null) extras.push(`Park factor: ${Number(sd.parkFactor).toFixed(2)} (${Number(sd.parkFactor) > 1 ? "hitter-friendly" : "pitcher-friendly"})`);
      if (extras.length > 0) block += `\n  MLB specifics — ${extras.join(" | ")}`;
    } else if (league === "AFL") {
      const extras: string[] = [];
      if (sd.avgScoreHome != null) extras.push(`Avg score (H): ${Number(sd.avgScoreHome).toFixed(1)}`);
      if (sd.avgScoreAway != null) extras.push(`Avg score (A): ${Number(sd.avgScoreAway).toFixed(1)}`);
      if (sd.interstateRecord != null) extras.push(`Interstate record: ${sd.interstateRecord}`);
      if (extras.length > 0) block += `\n  AFL specifics — ${extras.join(" | ")}`;
    }
  }

  return block;
}

// ── Player box score block ─────────────────────────────────────────────────────

async function buildPlayerBlock(match: Match, homeTeam: Team, awayTeam: Team): Promise<string> {
  const players = await db
    .select()
    .from(playerGameStats)
    .where(eq(playerGameStats.matchId, match.id));

  if (players.length === 0) return "";

  const homePlayers = players.filter(p => p.teamId === homeTeam.id);
  const awayPlayers = players.filter(p => p.teamId === awayTeam.id);

  const league = match.league;

  function formatNBAPlayer(p: typeof players[0]): string {
    const mins = p.minutes ?? "?";
    const pts = p.points ?? 0;
    const reb = p.rebounds ?? 0;
    const ast = p.assists ?? 0;
    const pm = p.plusMinus != null ? ` (${p.plusMinus >= 0 ? "+" : ""}${p.plusMinus})` : "";
    return `  ${p.playerName}: ${pts}pts / ${reb}reb / ${ast}ast in ${mins}min${pm}`;
  }

  function formatEPLPlayer(p: typeof players[0]): string {
    const goals = p.goals ?? 0;
    const shots = p.shots ?? 0;
    const sot = p.shotsOnTarget ?? 0;
    const ast = p.assists ?? 0;
    const yellow = p.yellowCards ? ` [YC]` : "";
    const red = p.redCards ? ` [RC]` : "";
    return `  ${p.playerName}: ${goals}G / ${sot}/${shots} shots on target / ${ast}ast${yellow}${red}`;
  }

  function formatGenericPlayer(p: typeof players[0]): string {
    const parts: string[] = [];
    if (p.points != null) parts.push(`${p.points}pts`);
    if (p.goals != null) parts.push(`${p.goals}G`);
    if (p.assists != null) parts.push(`${p.assists}ast`);
    if (p.rebounds != null) parts.push(`${p.rebounds}reb`);
    if (parts.length === 0) return "";
    return `  ${p.playerName}: ${parts.join(" / ")}`;
  }

  const lines: string[] = [];

  if (league === "NBA") {
    const topHome = homePlayers
      .filter(p => p.points != null)
      .sort((a, b) => (b.points ?? 0) - (a.points ?? 0))
      .slice(0, 3);
    const topAway = awayPlayers
      .filter(p => p.points != null)
      .sort((a, b) => (b.points ?? 0) - (a.points ?? 0))
      .slice(0, 3);

    const extremePM = players
      .filter(p => p.plusMinus != null && Math.abs(p.plusMinus) >= 15)
      .sort((a, b) => Math.abs(b.plusMinus ?? 0) - Math.abs(a.plusMinus ?? 0))
      .slice(0, 3);

    if (topHome.length > 0) {
      lines.push(`${homeTeam.name}:`);
      topHome.forEach(p => { lines.push(formatNBAPlayer(p)); });
    }
    if (topAway.length > 0) {
      lines.push(`${awayTeam.name}:`);
      topAway.forEach(p => { lines.push(formatNBAPlayer(p)); });
    }
    if (extremePM.length > 0) {
      lines.push(`Extreme +/- players: ${extremePM.map(p => `${p.playerName} (${p.plusMinus! >= 0 ? "+" : ""}${p.plusMinus})`).join(", ")}`);
    }
  } else if (league === "EPL") {
    const topHome = homePlayers
      .sort((a, b) => ((b.goals ?? 0) + (b.shots ?? 0)) - ((a.goals ?? 0) + (a.shots ?? 0)))
      .slice(0, 4);
    const topAway = awayPlayers
      .sort((a, b) => ((b.goals ?? 0) + (b.shots ?? 0)) - ((a.goals ?? 0) + (a.shots ?? 0)))
      .slice(0, 4);

    if (topHome.length > 0) {
      lines.push(`${homeTeam.name}:`);
      topHome.forEach(p => { lines.push(formatEPLPlayer(p)); });
    }
    if (topAway.length > 0) {
      lines.push(`${awayTeam.name}:`);
      topAway.forEach(p => { lines.push(formatEPLPlayer(p)); });
    }
  } else {
    // MLB / NFL / AFL — use whatever stats fields are populated
    const hasAnyStats = (p: typeof players[0]) =>
      p.points != null || p.goals != null || p.assists != null || p.rebounds != null;

    const scoreContrib = (p: typeof players[0]) =>
      (p.points ?? 0) + (p.goals ?? 0) * 2 + (p.assists ?? 0) + (p.rebounds ?? 0);

    const topHome = homePlayers
      .filter(hasAnyStats)
      .sort((a, b) => scoreContrib(b) - scoreContrib(a))
      .slice(0, 4);
    const topAway = awayPlayers
      .filter(hasAnyStats)
      .sort((a, b) => scoreContrib(b) - scoreContrib(a))
      .slice(0, 4);

    if (topHome.length > 0) {
      lines.push(`${homeTeam.name}:`);
      topHome.forEach(p => {
        const line = formatGenericPlayer(p);
        if (line) lines.push(line);
      });
    }
    if (topAway.length > 0) {
      lines.push(`${awayTeam.name}:`);
      topAway.forEach(p => {
        const line = formatGenericPlayer(p);
        if (line) lines.push(line);
      });
    }
  }

  if (lines.length === 0) return "";
  return "\nPLAYER PERFORMANCES (ACTUAL BOX SCORES):\n" + lines.join("\n");
}

// ── Weather block ─────────────────────────────────────────────────────────────

function buildWeatherBlock(
  match: Match,
  homeAvgScored: number | null | undefined,
  awayAvgScored: number | null | undefined,
): string {
  // NBA is always indoors
  if (match.league === "NBA") return "";
  if (match.isDomeGame) return "";

  const condRaw = match.weatherConditions;
  const cond = condRaw?.toLowerCase().trim() ?? null;
  const wind = match.weatherWindKph;
  const temp = match.weatherTempC;
  const precip = match.weatherPrecipMm;

  // Only include if conditions are non-trivial
  const isRainy = cond != null && (cond.includes("rain") || cond.includes("snow") || cond.includes("storm") || cond.includes("sleet")) || (precip != null && precip > 2);
  const isWindy = (wind != null && wind > 20) || (cond != null && cond.includes("wind"));
  const isCold = temp != null && temp < 5;

  if (!isRainy && !isWindy && !isCold) return "";

  let block = "\nWEATHER CONTEXT:";
  if (condRaw) block += `\n  Conditions: ${condRaw.charAt(0).toUpperCase() + condRaw.slice(1)}`;
  if (temp != null) block += `  |  Temp: ${temp.toFixed(0)}°C`;
  if (wind != null) block += `  |  Wind: ${wind.toFixed(0)} kph`;
  if (precip != null && precip > 0) block += `  |  Precip: ${precip.toFixed(1)} mm`;

  const homeActual = match.scoreHome ?? 0;
  const awayActual = match.scoreAway ?? 0;
  const totalActual = homeActual + awayActual;

  if (homeAvgScored != null && awayAvgScored != null) {
    const expectedTotal = homeAvgScored + awayAvgScored;
    const totalDiff = totalActual - expectedTotal;
    const sign = totalDiff >= 0 ? "+" : "";
    block += `\n  Combined actual total: ${totalActual} vs expected ~${expectedTotal.toFixed(0)} (${sign}${totalDiff.toFixed(1)})`;
    if (isRainy || isWindy) {
      block += ` — weather may have ${totalDiff < -3 ? "suppressed" : "had minimal impact on"} scoring`;
    }
  }

  return block;
}

// ── Main ──────────────────────────────────────────────────────────────────────

export async function generatePostMortemAnalysis(context: PostMortemContext): Promise<string> {
  const { match, prediction, homeTeam, awayTeam, actualWinner, isMachineCorrect } = context;
  const homeTeamName = homeTeam.name;
  const awayTeamName = awayTeam.name;

  console.log(`[POST-MORTEM] Analyzing ${isMachineCorrect ? "CORRECT" : "INCORRECT"} prediction for ${homeTeamName} vs ${awayTeamName}`);

  const sportName = match.league as "NBA" | "EPL" | "NFL" | "MLB" | "AFL";
  const gameDate = match.startTime.toISOString().split("T")[0];

  // Fetch all data in parallel — patterns fetched once and reused for scoring blocks + weather
  const [injuryData, gameRecaps, homePatternRows, awayPatternRows, playerBlock] = await Promise.all([
    match.league === "NBA" ? getNBAInjuries(match.startTime) : Promise.resolve([]),
    searchGameRecap(homeTeamName, awayTeamName, sportName, gameDate),
    db.select().from(teamBettingPatterns).where(eq(teamBettingPatterns.teamId, homeTeam.id)).limit(1),
    db.select().from(teamBettingPatterns).where(eq(teamBettingPatterns.teamId, awayTeam.id)).limit(1),
    buildPlayerBlock(match, homeTeam, awayTeam),
  ]);

  const homePattern = homePatternRows[0];
  const awayPattern = awayPatternRows[0];

  const homeScoringBlock = buildScoringProfileBlock(homeTeam, true, match.scoreHome ?? 0, match.scoreAway ?? 0, homePattern);
  const awayScoringBlock = buildScoringProfileBlock(awayTeam, false, match.scoreAway ?? 0, match.scoreHome ?? 0, awayPattern);

  const weatherBlock = buildWeatherBlock(
    match,
    homePattern?.avgScoredHome ?? null,
    awayPattern?.avgScoredAway ?? null,
  );

  const actualWinnerName = actualWinner === "HOME" ? homeTeamName : actualWinner === "AWAY" ? awayTeamName : "DRAW";
  const predictedWinner = prediction.machinePick === "HOME" ? homeTeamName : prediction.machinePick === "AWAY" ? awayTeamName : "DRAW";

  const newsInfo = gameRecaps.length > 0
    ? `POST-GAME RECAPS:\n${gameRecaps.slice(0, 4).map((a: any) => `- ${a.title} (${a.source})\n  ${a.snippet.substring(0, 150)}...`).join("\n\n")}`
    : "⚠️ No post-game recaps available — analyze from the platform data and final score.";

  const injuryInfo = injuryData.length > 0
    ? `\nINJURY CONTEXT:\n${formatInjuriesForAI(injuryData)}`
    : "";

  const isDraw = actualWinner === "DRAW";
  const team1 = isDraw ? homeTeamName : actualWinnerName;
  const team2 = isDraw ? awayTeamName : (actualWinner === "HOME" ? awayTeamName : homeTeamName);

  const sportLens: Record<string, string> = {
    NBA: `NBA lens: pace control, foul trouble on key players, fourth-quarter execution, bench depth, three-point shooting variance, paint scoring vs perimeter defence. Focus on the 2-3 that actually mattered.`,
    EPL: `EPL lens: pressing intensity, formation matchup, set-piece danger, fullback attacking contribution, goalkeeper decisions, impact of subs. Focus on the 2-3 that actually mattered.`,
    NFL: `NFL lens: turnover margin, red zone efficiency (TDs vs field goals), QB performance under pressure, third-down conversion rate, special teams. Focus on the 2-3 that actually mattered.`,
    MLB: `MLB lens: starting pitcher performance (innings, ERs, K/BB), bullpen usage, batting average with RISP, defensive errors, how the lineup attacked the opposing starter. Focus on the 2-3 that actually mattered.`,
    AFL: `AFL lens: clearance rate, contested ball, forward-line efficiency, rebound-50 defence, pressure acts. Focus on the 2-3 that actually mattered.`,
  };
  const leagueLens = sportLens[match.league] || sportLens.NBA;

  // Build the platform data section
  const platformData = [homeScoringBlock, awayScoringBlock, playerBlock, weatherBlock]
    .filter(Boolean)
    .join("\n");

  const hasPlatformData = platformData.trim().length > 0;
  const hasScoringBlocks = homeScoringBlock.length > 0 || awayScoringBlock.length > 0;
  const hasWeatherBlock = weatherBlock.length > 0;

  const prompt = `You are "The Machine" — a cold, honest sports prediction system writing a post-match autopsy. Your job is to explain what actually happened and why, using the platform's own data as your primary source.

MATCH: ${homeTeamName} ${match.scoreHome ?? "?"} – ${match.scoreAway ?? "?"} ${awayTeamName} (${match.league})
RESULT: ${isDraw ? "DRAW" : `${actualWinnerName} won`}
YOUR PREDICTION: ${predictedWinner} — ${isMachineCorrect ? "CORRECT ✓" : "WRONG ✗"}
CONFIDENCE: ${prediction.confidencePct}%
${hasPlatformData ? `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
PLATFORM DATA (use this as your primary reference — these are real numbers from the database):
${platformData}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━` : ""}
${newsInfo}${injuryInfo}

${leagueLens}

${isMachineCorrect
  ? `YOUR PREDICTION WAS CORRECT. Write an honest account of which signals held up. Reference the actual scores vs averages from the platform data. If a team over or underperformed their average, explain why. Name specific players. If something went right for the wrong reason, say so.`
  : `YOUR PREDICTION WAS WRONG. Write an honest autopsy. Reference the actual scores vs averages from the platform data — specifically call out if a team dramatically over or underperformed their season average. Name specific players who made the difference. Identify what you underestimated, overestimated, or missed.`}

${hasScoringBlocks ? `MANDATORY: Reference the scoring averages from the platform data block above. If a team scored significantly above or below their average, explain it.` : ""}
${hasWeatherBlock ? `MANDATORY: The weather conditions above are real data. Assess whether they affected the final total.` : ""}

FORMAT:
Write exactly two sections. Begin each with **[Team Name] Analysis:** on its own line, followed by 2-3 paragraphs of flowing prose — no bullet points.
Name specific players. Describe what actually happened, not what typically happens.
Use words like "struggled", "dominated", "exploited", "overestimated", "missed".

BANNED:
- "As I analyze the match..."
- "will be a reliable pattern to consider in future predictions"  
- Any sentence that could apply to any game in any sport
- Made-up statistics not in the platform data or recaps above

LENGTH: 220-280 words total.

**${team1} Analysis:**

**${team2} Analysis:**`;

  try {
    const completion = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.8,
      max_tokens: 900,
    });

    const analysis = completion.choices[0]?.message?.content?.trim() || "Analysis unavailable";
    console.log(`[POST-MORTEM] Generated analysis (${analysis.length} chars): ${analysis.substring(0, 100)}...`);

    // Extract team-specific memories from the analysis (unchanged)
    try {
      let existingMemories: Array<{ id: string; teamId: string; category: string; insight: string; memoryType: string }> = [];
      if (isMachineCorrect) {
        const homeMemories = await storage.getTeamMemories(homeTeam.id);
        const awayMemories = await storage.getTeamMemories(awayTeam.id);
        existingMemories = [...homeMemories, ...awayMemories];
      }

      const memories = await extractTeamMemoriesFromAnalysis(
        analysis,
        match,
        homeTeam,
        awayTeam,
        actualWinner,
        isMachineCorrect,
        existingMemories,
      );

      console.log(`[POST-MORTEM] Extracted ${memories.length} team-specific memories`);

      for (const memory of memories) {
        if (memory.shouldValidateExisting && memory.existingMemoryId) {
          await storage.incrementMemoryValidation(memory.existingMemoryId, true);
        } else {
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
        }
      }
    } catch (learningError) {
      console.error("[POST-MORTEM] Error extracting/storing team memories:", learningError);
    }

    return analysis;
  } catch (error) {
    console.error("[POST-MORTEM] Error generating analysis:", error);
    return "Unable to generate post-mortem analysis at this time.";
  }
}
