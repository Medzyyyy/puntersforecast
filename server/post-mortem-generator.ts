import OpenAI from "openai";
import type { Match, Prediction, Team } from "@shared/schema";
import { teamBettingPatterns, playerGameStats } from "@shared/schema";
import { db } from "./db";
import { eq } from "drizzle-orm";
import { searchGameRecap } from "./services/brave-search-api";
import { getNBAInjuries, formatInjuriesForAI } from "./services/injuries";
import { extractCandidateNames } from "./services/player-name-validator";

export interface WrongPlayerAttribution {
  playerName: string;
  kind: "named_but_dnp" | "wrong_team" | "unknown";
  note?: string;
  /** TeamId of the team the pre-match prediction implied this player belonged to. Best-effort. */
  attributedTeamId?: string | null;
}

export interface PostMortemResult {
  text: string;
  wrongPlayerAttributions: WrongPlayerAttribution[];
}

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

async function fetchPlayerGameStats(matchId: string) {
  return db
    .select()
    .from(playerGameStats)
    .where(eq(playerGameStats.matchId, matchId));
}

function buildPlayerBlockFromRows(
  players: Awaited<ReturnType<typeof fetchPlayerGameStats>>,
  match: Match,
  homeTeam: Team,
  awayTeam: Team,
): string {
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

// ── Named-but-DNP detection ───────────────────────────────────────────────────

function normaliseName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 .'-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function detectNamedButDNP(
  predictionText: string,
  players: Awaited<ReturnType<typeof fetchPlayerGameStats>>,
  homeTeam: Team,
  awayTeam: Team,
  injuries: Array<{ playerName?: string | null; teamName?: string | null }> = [],
): WrongPlayerAttribution[] {
  if (!predictionText || players.length === 0) return [];

  // Per-call dynamic team-word stopwords so phrases like "Houston Rockets",
  // "Los Angeles Lakers", "Western Conference" are never treated as a
  // candidate player and silently flagged as named_but_dnp.
  const teamStop = new Set<string>();
  for (const teamName of [homeTeam.name, awayTeam.name]) {
    if (!teamName) continue;
    for (const tok of teamName.split(/\s+/)) {
      const norm = normaliseName(tok);
      if (norm && norm.length >= 2) teamStop.add(norm);
    }
  }

  // Build set of normalised names that ACTUALLY appeared in the box score
  // and a per-team surname index for attribution. If we don't have minutes,
  // any presence in playerGameStats counts as "appeared".
  const appeared = new Set<string>();
  // Map of surname → set of first names that appeared with that surname.
  // We use this for nickname-tolerant matching: "Steph Curry" should NOT
  // be flagged when "Stephen Curry" appeared, but "Mike Johnson" SHOULD be
  // flagged when only "Bob Johnson" appeared. We accept the surname match
  // only when the LLM's first name is a prefix of an appearing first name
  // (or vice versa, min 3 chars). This closes the recall gap of broad
  // surname-only acceptance while still tolerating common nicknames.
  const surnameToFirstNames = new Map<string, Set<string>>();
  // Track every team a given surname maps to so we can be conservative
  // when two players on opposing sides share the same surname.
  const surnameToTeams = new Map<string, Set<string>>();
  for (const p of players) {
    if (!p.playerName) continue;

    // Require explicit positive evidence the player actually featured. A
    // player_game_stats row alone is not enough — APIs sometimes pre-seed
    // rosters with zeroed lines for inactive players. We accept the player
    // as "appeared" when minutes start with a non-zero digit OR any counting
    // stat across the supported sports is > 0.
    // Parse minutes numerically across the formats real APIs return:
    //   "32:15" / "32:15:00" (NBA / soccer clock)  → 32
    //   "32"  / "32.5"     (plain integer / decimal) → 32
    //   "0:00" / "" / null / "DNP" / "—"           → 0 / NaN
    // A player counts as "minutes-positive" only when total parsed minutes > 0.
    const minutesStr = p.minutes != null ? String(p.minutes).trim() : "";
    const parsedMinutes = (() => {
      if (!minutesStr) return 0;
      if (minutesStr.includes(":")) {
        const parts = minutesStr.split(":").map((n) => Number(n));
        const mins = parts[0];
        const secs = parts[1];
        if (Number.isFinite(mins)) {
          return mins + (Number.isFinite(secs) ? secs / 60 : 0);
        }
        return 0;
      }
      const n = Number(minutesStr);
      return Number.isFinite(n) ? n : 0;
    })();
    const minutesPositive = parsedMinutes > 0;
    // Parse MLB innings_pitched ("6.1" / "6.2" — quirky baseball notation
    // where the decimal is partial innings, not a true decimal). Any
    // positive value is enough to count the pitcher as having appeared.
    const inningsPitchedStr =
      (p as { inningsPitched?: string | null }).inningsPitched != null
        ? String((p as { inningsPitched?: string | null }).inningsPitched).trim()
        : "";
    const inningsPitched = inningsPitchedStr ? Number(inningsPitchedStr) : 0;
    const inningsPositive = Number.isFinite(inningsPitched) && inningsPitched > 0;
    // Sport-aware "appeared" predicate. We accept ANY participation signal
    // across NBA / EPL / AFL / NFL / MLB so that a player who clearly took
    // the field but posted zeros in the narrow NBA-style stats is not
    // wrongly flagged as DNP.
    const countingStatPositive =
      // NBA box score
      (p.points ?? 0) > 0 ||
      (p.rebounds ?? 0) > 0 ||
      (p.assists ?? 0) > 0 ||
      (p.steals ?? 0) > 0 ||
      (p.blocks ?? 0) > 0 ||
      (p.turnovers ?? 0) > 0 ||
      (p.fouls ?? 0) > 0 ||
      (p.fieldGoalsAttempted ?? 0) > 0 ||
      (p.threePointersAttempted ?? 0) > 0 ||
      (p.freeThrowsAttempted ?? 0) > 0 ||
      // Soccer / EPL
      (p.goals ?? 0) > 0 ||
      (p.shots ?? 0) > 0 ||
      (p.shotsOnTarget ?? 0) > 0 ||
      (p.passes ?? 0) > 0 ||
      (p.tackles ?? 0) > 0 ||
      (p.interceptions ?? 0) > 0 ||
      (p.foulsCommitted ?? 0) > 0 ||
      (p.yellowCards ?? 0) > 0 ||
      (p.redCards ?? 0) > 0 ||
      (p.saves ?? 0) > 0 ||
      // AFL
      (p.disposals ?? 0) > 0 ||
      (p.kicks ?? 0) > 0 ||
      (p.handballs ?? 0) > 0 ||
      (p.marks ?? 0) > 0 ||
      (p.behinds ?? 0) > 0 ||
      (p.hitOuts ?? 0) > 0 ||
      // NFL — any pass / rush / receive participation counts as "played",
      // including zero-yard attempts.
      (p.passingYards ?? 0) > 0 ||
      (p.passAttempts ?? 0) > 0 ||
      (p.passCompletions ?? 0) > 0 ||
      (p.passingTouchdowns ?? 0) > 0 ||
      (p.interceptionsThrown ?? 0) > 0 ||
      (p.rushingYards ?? 0) > 0 ||
      (p.rushingAttempts ?? 0) > 0 ||
      (p.rushingTouchdowns ?? 0) > 0 ||
      (p.receivingYards ?? 0) > 0 ||
      (p.receivingTouchdowns ?? 0) > 0 ||
      (p.receptions ?? 0) > 0 ||
      (p.targets ?? 0) > 0 ||
      // MLB batting — at-bat / walk / run / RBI / strikeout all imply
      // the batter took the plate.
      (p.atBats ?? 0) > 0 ||
      (p.hits ?? 0) > 0 ||
      (p.runs ?? 0) > 0 ||
      (p.rbi ?? 0) > 0 ||
      (p.homeRuns ?? 0) > 0 ||
      (p.walks ?? 0) > 0 ||
      (p.strikeoutsBatter ?? 0) > 0 ||
      (p.stolenBases ?? 0) > 0 ||
      // MLB pitching
      (p.earnedRuns ?? 0) > 0 ||
      (p.strikeoutsPitcher ?? 0) > 0 ||
      (p.walksPitcher ?? 0) > 0 ||
      (p.hitsAllowed ?? 0) > 0;
    if (!minutesPositive && !inningsPositive && !countingStatPositive) continue;

    const key = normaliseName(p.playerName);
    appeared.add(key);
    const tokens = key.split(" ");
    if (tokens.length > 1) {
      const surname = tokens[tokens.length - 1];
      const firstName = tokens[0];
      let firstNameBucket = surnameToFirstNames.get(surname);
      if (!firstNameBucket) {
        firstNameBucket = new Set<string>();
        surnameToFirstNames.set(surname, firstNameBucket);
      }
      if (firstName) firstNameBucket.add(firstName);
      if (p.teamId) {
        let bucket = surnameToTeams.get(surname);
        if (!bucket) {
          bucket = new Set<string>();
          surnameToTeams.set(surname, bucket);
        }
        bucket.add(p.teamId);
      }
    }
  }

  if (appeared.size === 0) return [];

  const findings: WrongPlayerAttribution[] = [];
  const seen = new Set<string>();

  for (const candidate of extractCandidateNames(predictionText)) {
    const key = normaliseName(candidate);
    if (seen.has(key)) continue;
    seen.add(key);

    if (appeared.has(key)) continue;

    const candTokens = key.split(" ");
    // Skip if every token is a team-name / city / league word.
    if (candTokens.every((t) => teamStop.has(t))) continue;

    const lastToken = candTokens[candTokens.length - 1];
    if (!lastToken || lastToken.length < 3) continue;
    // Skip if the last token is itself a team-word (e.g. "Phoenix Suns").
    if (teamStop.has(lastToken)) continue;

    // Nickname-tolerant surname acceptance: only skip when an appeared
    // first name shares a prefix (≥3 chars) with the candidate's first
    // name. So "Steph Curry" passes against an appeared "Stephen Curry",
    // but "Mike Johnson" is still flagged when only "Bob Johnson" played.
    // If the candidate is a single token (no first name in extract), we
    // keep the legacy permissive behaviour.
    const firstNameBucket = surnameToFirstNames.get(lastToken);
    if (firstNameBucket && firstNameBucket.size > 0) {
      const candFirst = candTokens.length > 1 ? candTokens[0] : "";
      if (!candFirst) continue; // single-token reference, can't disambiguate
      let nicknameMatch = false;
      for (const appearedFirst of firstNameBucket) {
        if (!appearedFirst) continue;
        const minLen = Math.min(appearedFirst.length, candFirst.length);
        if (
          minLen >= 3 &&
          (appearedFirst.startsWith(candFirst) || candFirst.startsWith(appearedFirst))
        ) {
          nicknameMatch = true;
          break;
        }
      }
      if (nicknameMatch) continue;
    }

    // Best-effort attribution: prefer box-score surnames (only when they map
    // to a single team — opposite-side collisions stay null). When the box
    // score yields nothing, fall back to the pre-match injury list, which
    // also carries a teamName per entry. If both fail or are ambiguous,
    // leave null so the learning row is league-scoped instead of leaking
    // to the wrong team.
    const boxBucket = surnameToTeams.get(lastToken);
    let attributedTeamId: string | null = null;
    if (boxBucket && boxBucket.size === 1) {
      attributedTeamId = Array.from(boxBucket)[0];
    } else if (!boxBucket || boxBucket.size === 0) {
      const injTeams = new Set<string>();
      for (const inj of injuries) {
        if (!inj.playerName || !inj.teamName) continue;
        const injTokens = normaliseName(inj.playerName).split(" ");
        const injSurname = injTokens[injTokens.length - 1];
        if (injSurname !== lastToken) continue;
        if (inj.teamName === homeTeam.name) injTeams.add(homeTeam.id);
        else if (inj.teamName === awayTeam.name) injTeams.add(awayTeam.id);
      }
      if (injTeams.size === 1) attributedTeamId = Array.from(injTeams)[0];
    }

    findings.push({
      playerName: candidate,
      kind: "named_but_dnp",
      note: `Named in pre-match write-up but did not appear in the actual box score for ${homeTeam.name} vs ${awayTeam.name}.`,
      attributedTeamId,
    });
  }

  return findings;
}

function buildAttributionIssuesBlock(findings: WrongPlayerAttribution[]): string {
  if (findings.length === 0) return "";
  const lines = findings.map(f => `  - ${f.playerName}: ${f.note ?? f.kind}`);
  return `\nPRE-MATCH ATTRIBUTION ISSUES (you named these players but they didn't appear in the actual box score — explicitly acknowledge this in the autopsy):\n${lines.join("\n")}`;
}

// ── Main ──────────────────────────────────────────────────────────────────────

export async function generatePostMortemAnalysis(context: PostMortemContext): Promise<PostMortemResult> {
  const { match, prediction, homeTeam, awayTeam, actualWinner, isMachineCorrect } = context;
  const homeTeamName = homeTeam.name;
  const awayTeamName = awayTeam.name;

  console.log(`[POST-MORTEM] Analyzing ${isMachineCorrect ? "CORRECT" : "INCORRECT"} prediction for ${homeTeamName} vs ${awayTeamName}`);

  const sportName = match.league as "NBA" | "EPL" | "NFL" | "MLB" | "AFL";
  const gameDate = match.startTime.toISOString().split("T")[0];

  // Fetch all data in parallel — patterns fetched once and reused for scoring blocks + weather
  const [injuryData, gameRecaps, homePatternRows, awayPatternRows, playerStatsRows] = await Promise.all([
    match.league === "NBA" ? getNBAInjuries(match.startTime) : Promise.resolve([]),
    searchGameRecap(homeTeamName, awayTeamName, sportName, gameDate),
    db.select().from(teamBettingPatterns).where(eq(teamBettingPatterns.teamId, homeTeam.id)).limit(1),
    db.select().from(teamBettingPatterns).where(eq(teamBettingPatterns.teamId, awayTeam.id)).limit(1),
    fetchPlayerGameStats(match.id),
  ]);

  const playerBlock = buildPlayerBlockFromRows(playerStatsRows, match, homeTeam, awayTeam);
  const wrongPlayerAttributions = detectNamedButDNP(
    prediction.fullAnalysis ?? "",
    playerStatsRows,
    homeTeam,
    awayTeam,
    injuryData,
  );

  if (wrongPlayerAttributions.length > 0) {
    console.log(`[POST-MORTEM] Detected ${wrongPlayerAttributions.length} named-but-DNP player(s) for ${homeTeamName} vs ${awayTeamName}: ${wrongPlayerAttributions.map(f => f.playerName).join(", ")}`);
  }
  const attributionBlock = buildAttributionIssuesBlock(wrongPlayerAttributions);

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
${newsInfo}${injuryInfo}${attributionBlock}

${leagueLens}

${isMachineCorrect
  ? `YOUR PREDICTION WAS CORRECT. Explain which signals held up and what actually decided the game.`
  : `YOUR PREDICTION WAS WRONG. Explain what you missed and what actually decided the game.`}

FORMAT — exactly two blocks, separated by a blank line:

BLOCK 1 — VERDICT LINE (12-20 words, wrapped in **double asterisks** so it renders bold):
A single sentence that names the final margin, whether the game was one-sided or close, and the single biggest reason it went that way. No team-name padding, no fluff.

BLOCK 2 — ANALYSIS PARAGRAPH (90-130 words, one paragraph, no headers, no bullets, no line breaks inside):
Weave together, in any order that reads naturally:
- The key players on both sides who actually made the difference, named explicitly.
- The match pattern that decided it — pace, defense, turnovers, bullpen, rebounding, special teams, whichever applies to this sport.
- What The Machine over- or underestimated (only if the prediction was wrong).
${hasScoringBlocks ? `- Any team that dramatically over- or underperformed their scoring averages from the platform data above.` : ""}
${hasWeatherBlock ? `- The weather above, but only if it plausibly affected the final total.` : ""}

Use words like "struggled", "dominated", "exploited", "overestimated", "missed". Describe what actually happened, not what typically happens.

BANNED:
- "As I analyze the match..." or any meta opener
- Any sentence that could apply to any game in any sport
- Made-up statistics not in the platform data or recaps above
- Per-team section headers, bullet points, more than one paragraph in Block 2

EXAMPLE SHAPE (do not copy the words, only the shape):
**Lakers cruised by 18 because the Suns had no answer for Davis inside.**

Anthony Davis dominated the paint with 34 and 14, exploiting a Phoenix frontcourt missing Nurkic, while LeBron quietly controlled tempo and kept Booker's looks contested. The Suns leaned on Durant for 38 but got nothing from a bench that shot 4-of-19, and their 17 turnovers against an active Laker defense turned a one-possession third quarter into a runaway. Phoenix scored 11 below their season average and conceded 9 above theirs — exactly the kind of two-way collapse The Machine underrated when it leaned on Phoenix's recent home form rather than the injury report.`;

  try {
    const completion = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.8,
      max_tokens: 900,
    });

    const analysis = completion.choices[0]?.message?.content?.trim() || "Analysis unavailable";
    console.log(`[POST-MORTEM] Generated analysis (${analysis.length} chars): ${analysis.substring(0, 100)}...`);

    return { text: analysis, wrongPlayerAttributions };
  } catch (error) {
    console.error("[POST-MORTEM] Error generating analysis:", error);
    return {
      text: "Unable to generate post-mortem analysis at this time.",
      wrongPlayerAttributions,
    };
  }
}
