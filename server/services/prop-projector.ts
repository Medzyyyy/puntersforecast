/**
 * Player Prop Projector
 *
 * For each upcoming match in a league within the next N days, generate baseline
 * predictions for each active player and each prop type relevant to that league.
 *
 * Method (v1, intentionally simple & explainable):
 *   - Pull the player's last 10 game stats (regardless of opponent).
 *   - Take the simple mean as the predicted value.
 *   - Confidence: HIGH ≥10 games, MEDIUM ≥5, LOW <5.
 *   - Skip players whose status is OUT.
 *   - Apply a small opponent adjustment factor: opponent's allowed-per-game
 *     for this stat ÷ league average. Capped to [0.85, 1.15] so a single
 *     soft / brutal matchup can't dominate.
 *
 * Schema notes:
 *   - Writes into `player_prop_predictions`. created_at default now().
 *   - Designed to be idempotent per (player, match, prop_type): on re-run we
 *     delete existing un-graded rows for the upcoming match window and re-insert.
 */

import { db } from "../db";
import {
  matches,
  teams,
  playerImpact,
  playerGameStats,
  playerPropPredictions,
} from "@shared/schema";
import { and, eq, gte, lte, inArray, sql, desc } from "drizzle-orm";

const PROJECTION_WINDOW_DAYS = 7;
const ROLLING_WINDOW_GAMES = 10;
const OPP_ADJ_MIN = 0.85;
const OPP_ADJ_MAX = 1.15;

type PropDef = {
  /** internal column name on playerGameStats */
  column:
    | "points"
    | "rebounds"
    | "assists"
    | "threePointersMade"
    | "goals"
    | "shots"
    | "shotsOnTarget"
    | "disposals"
    | "marks"
    | "passingYards"
    | "rushingYards"
    | "receivingYards"
    | "receptions"
    | "hits"
    | "runs"
    | "rbi"
    | "homeRuns"
    | "strikeoutsPitcher";
  /** label written to player_prop_predictions.prop_type */
  label: string;
};

const SPORT_PROPS: Record<string, PropDef[]> = {
  NBA: [
    { column: "points", label: "points" },
    { column: "rebounds", label: "rebounds" },
    { column: "assists", label: "assists" },
    { column: "threePointersMade", label: "threes" },
  ],
  NHL: [
    { column: "goals", label: "goals" },
    { column: "assists", label: "assists" },
    { column: "shots", label: "shots" },
  ],
  NRL: [
    { column: "points", label: "points" },
    { column: "goals", label: "goals" },
    { column: "assists", label: "assists" },
  ],
  EPL: [
    { column: "goals", label: "goals" },
    { column: "shots", label: "shots" },
    { column: "shotsOnTarget", label: "shots_on_target" },
  ],
  NFL: [
    { column: "passingYards", label: "passing_yards" },
    { column: "rushingYards", label: "rushing_yards" },
    { column: "receivingYards", label: "receiving_yards" },
    { column: "receptions", label: "receptions" },
  ],
  AFL: [
    { column: "disposals", label: "disposals" },
    { column: "marks", label: "marks" },
    { column: "goals", label: "goals" },
  ],
  MLB: [
    { column: "hits", label: "hits" },
    { column: "runs", label: "runs" },
    { column: "rbi", label: "rbi" },
    { column: "homeRuns", label: "home_runs" },
    { column: "strikeoutsPitcher", label: "pitcher_strikeouts" },
  ],
};

function confidenceFor(sample: number): "LOW" | "MEDIUM" | "HIGH" {
  if (sample >= ROLLING_WINDOW_GAMES) return "HIGH";
  if (sample >= 5) return "MEDIUM";
  return "LOW";
}

interface PropProjectionResult {
  league: string;
  matches_processed: number;
  rows_inserted: number;
  rows_skipped_no_history: number;
}

/**
 * Compute league-wide average per-game value for a stat column, used as the
 * denominator of the opponent-adjustment factor.
 */
async function leagueAvgForStat(league: string, column: PropDef["column"]): Promise<number> {
  const col = playerGameStats[column];
  const result = await db
    .select({
      avg: sql<number>`COALESCE(AVG(${col}), 0)::float`,
    })
    .from(playerGameStats)
    .innerJoin(matches, eq(matches.id, playerGameStats.matchId))
    .where(and(eq(matches.league, league), sql`${col} IS NOT NULL`));
  return Number(result[0]?.avg ?? 0);
}

/**
 * Compute the opponent's allowed-per-game for a given stat column. This is the
 * mean of the column across all games where the opponent team was on the field.
 */
async function opponentAllowedForStat(
  league: string,
  opponentTeamId: string,
  column: PropDef["column"],
): Promise<number> {
  const col = playerGameStats[column];
  // "Allowed by opponent" = stats earned by players who were NOT on the opponent
  // team in matches where the opponent participated.
  const result = await db
    .select({
      avg: sql<number>`COALESCE(AVG(${col}), 0)::float`,
    })
    .from(playerGameStats)
    .innerJoin(matches, eq(matches.id, playerGameStats.matchId))
    .where(
      and(
        eq(matches.league, league),
        sql`${col} IS NOT NULL`,
        sql`(${matches.homeTeamId} = ${opponentTeamId} OR ${matches.awayTeamId} = ${opponentTeamId})`,
        sql`${playerGameStats.teamId} <> ${opponentTeamId}`,
      ),
    );
  return Number(result[0]?.avg ?? 0);
}

export async function generatePropProjectionsForSport(league: string): Promise<PropProjectionResult> {
  const props = SPORT_PROPS[league];
  if (!props) {
    return { league, matches_processed: 0, rows_inserted: 0, rows_skipped_no_history: 0 };
  }

  const now = new Date();
  const horizon = new Date(Date.now() + PROJECTION_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  // Upcoming matches in the projection window
  const upcoming = await db
    .select({
      id: matches.id,
      league: matches.league,
      homeTeamId: matches.homeTeamId,
      awayTeamId: matches.awayTeamId,
      startTime: matches.startTime,
    })
    .from(matches)
    .where(
      and(
        eq(matches.league, league),
        eq(matches.status, "SCHEDULED"),
        gte(matches.startTime, now),
        lte(matches.startTime, horizon),
      ),
    );

  if (upcoming.length === 0) {
    return { league, matches_processed: 0, rows_inserted: 0, rows_skipped_no_history: 0 };
  }

  // Pre-compute league averages once per stat
  const leagueAvgs = new Map<PropDef["column"], number>();
  for (const p of props) {
    leagueAvgs.set(p.column, await leagueAvgForStat(league, p.column));
  }

  // Cache opponent-allowed by (teamId, column) across matches
  const oppCache = new Map<string, number>();
  const oppAllowed = async (teamId: string, column: PropDef["column"]): Promise<number> => {
    const key = `${teamId}|${column}`;
    if (!oppCache.has(key)) {
      oppCache.set(key, await opponentAllowedForStat(league, teamId, column));
    }
    return oppCache.get(key)!;
  };

  // Clear existing un-graded predictions for these upcoming matches so re-run is idempotent
  const matchIds = upcoming.map((m) => m.id);
  await db
    .delete(playerPropPredictions)
    .where(
      and(
        inArray(playerPropPredictions.matchId, matchIds),
        sql`${playerPropPredictions.gradedAt} IS NULL`,
      ),
    );

  let rowsInserted = 0;
  let rowsSkippedNoHistory = 0;

  for (const match of upcoming) {
    for (const sideTeamId of [match.homeTeamId, match.awayTeamId]) {
      const opponentTeamId = sideTeamId === match.homeTeamId ? match.awayTeamId : match.homeTeamId;

      // Active players from player_impact (filter out OUT — keep QUESTIONABLE/DOUBTFUL with reduced confidence)
      const activePlayers = await db
        .select({
          playerName: playerImpact.playerName,
          status: playerImpact.status,
        })
        .from(playerImpact)
        .where(and(eq(playerImpact.teamId, sideTeamId), sql`${playerImpact.status} <> 'OUT'`));

      for (const player of activePlayers) {
        for (const prop of props) {
          const col = playerGameStats[prop.column];

          // Last N games for this player on this team for this league
          const history = await db
            .select({ value: col })
            .from(playerGameStats)
            .innerJoin(matches, eq(matches.id, playerGameStats.matchId))
            .where(
              and(
                eq(playerGameStats.playerName, player.playerName),
                eq(playerGameStats.teamId, sideTeamId),
                eq(matches.league, league),
                sql`${col} IS NOT NULL`,
              ),
            )
            .orderBy(desc(matches.startTime))
            .limit(ROLLING_WINDOW_GAMES);

          if (history.length === 0) {
            rowsSkippedNoHistory++;
            continue;
          }

          const values = history
            .map((h) => Number(h.value))
            .filter((n) => Number.isFinite(n));
          if (values.length === 0) {
            rowsSkippedNoHistory++;
            continue;
          }

          const baseAvg = values.reduce((a, b) => a + b, 0) / values.length;

          // Opponent adjustment
          const leagueAvg = leagueAvgs.get(prop.column) ?? 0;
          let oppFactor = 1.0;
          if (leagueAvg > 0) {
            const oppAvg = await oppAllowed(opponentTeamId, prop.column);
            if (oppAvg > 0) {
              oppFactor = Math.min(OPP_ADJ_MAX, Math.max(OPP_ADJ_MIN, oppAvg / leagueAvg));
            }
          }

          let predicted = baseAvg * oppFactor;
          // Down-weight predictions for non-fully-active players
          if (player.status === "QUESTIONABLE") predicted *= 0.85;
          else if (player.status === "DOUBTFUL") predicted *= 0.6;

          // Round to 1 decimal place
          predicted = Math.round(predicted * 10) / 10;

          await db.insert(playerPropPredictions).values({
            playerName: player.playerName,
            matchId: match.id,
            league,
            propType: prop.label,
            predictedValue: predicted,
            confidence: confidenceFor(values.length),
            sampleSizeAtPrediction: values.length,
            contextTags: {
              base_avg: Math.round(baseAvg * 100) / 100,
              opp_factor: Math.round(oppFactor * 100) / 100,
              player_status: player.status,
              method: "rolling_avg+opp_adj_v1",
            },
          });
          rowsInserted++;
        }
      }
    }
  }

  return {
    league,
    matches_processed: upcoming.length,
    rows_inserted: rowsInserted,
    rows_skipped_no_history: rowsSkippedNoHistory,
  };
}

export async function generatePropProjectionsForSports(leagues: string[]): Promise<PropProjectionResult[]> {
  const results: PropProjectionResult[] = [];
  for (const league of leagues) {
    console.log(`[PROP-PROJECTOR] ${league}: starting`);
    try {
      const r = await generatePropProjectionsForSport(league);
      console.log(
        `[PROP-PROJECTOR] ${league}: ${r.rows_inserted} rows inserted across ${r.matches_processed} matches (${r.rows_skipped_no_history} players skipped — no history)`,
      );
      results.push(r);
    } catch (err) {
      console.error(`[PROP-PROJECTOR] ${league} failed:`, err);
      results.push({ league, matches_processed: 0, rows_inserted: 0, rows_skipped_no_history: 0 });
    }
  }
  return results;
}
