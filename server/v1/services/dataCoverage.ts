import { db } from '../../db';
import { teams, playerImpact, playerGameStats, playerPropPredictions, matches } from '@shared/schema';
import { sql, and, eq, gte } from 'drizzle-orm';
import { getActiveSports, type SportConfig } from '../config/sports';

export type CoverageLevel = 'live' | 'partial' | 'empty';

export interface SportDataCoverage {
  slug: string;
  id: string;
  name: string;
  rosters: {
    level: CoverageLevel;
    player_count: number;
    last_updated_at: string | null;
  };
  injuries: {
    level: CoverageLevel;
    flagged_count: number;
    last_updated_at: string | null;
  };
  player_stats: {
    level: CoverageLevel;
    rows: number;
    last_game_date: string | null;
  };
  player_props: {
    level: CoverageLevel;
    upcoming_count: number;
    last_generated_at: string | null;
  };
  schedule: {
    level: CoverageLevel;
    upcoming_count: number;
  };
  predictions: {
    level: CoverageLevel;
    upcoming_count: number;
  };
}

export interface DataCoverageResponse {
  sports: SportDataCoverage[];
  generated_at: string;
}

function levelFromCount(count: number, threshold = 1): CoverageLevel {
  if (count === 0) return 'empty';
  if (count < threshold) return 'partial';
  return 'live';
}

async function coverageForSport(sport: SportConfig): Promise<SportDataCoverage> {
  // Roster: count distinct active players in player_impact for this league's teams
  const [rosterRow] = await db
    .select({
      count: sql<number>`COUNT(DISTINCT ${playerImpact.playerName} || '::' || ${playerImpact.teamId})::int`,
      lastUpdated: sql<Date | null>`MAX(${playerImpact.updatedAt})`,
    })
    .from(playerImpact)
    .innerJoin(teams, eq(playerImpact.teamId, teams.id))
    .where(eq(teams.league, sport.id));

  const rosterCount = Number(rosterRow?.count ?? 0);

  // Injuries: count rows with non-ACTIVE status
  const [injRow] = await db
    .select({
      count: sql<number>`COUNT(*)::int`,
      lastUpdated: sql<Date | null>`MAX(${playerImpact.updatedAt})`,
    })
    .from(playerImpact)
    .innerJoin(teams, eq(playerImpact.teamId, teams.id))
    .where(and(eq(teams.league, sport.id), sql`${playerImpact.status} <> 'ACTIVE'`));

  const injuriesCount = Number(injRow?.count ?? 0);

  // Player stats: rows + most recent game date
  const [statsRow] = await db
    .select({
      rows: sql<number>`COUNT(*)::int`,
      lastGameDate: sql<Date | null>`MAX(${matches.startTime})`,
    })
    .from(playerGameStats)
    .innerJoin(matches, eq(playerGameStats.matchId, matches.id))
    .where(eq(matches.league, sport.id));

  const statsRows = Number(statsRow?.rows ?? 0);

  // Player props: upcoming projections (created in last 7d AND match still in the future).
  // Without the future-match filter, recently-played games would inflate "upcoming" counts.
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const nowForProps = new Date();
  const [propRow] = await db
    .select({
      count: sql<number>`COUNT(*)::int`,
      lastCreated: sql<Date | null>`MAX(${playerPropPredictions.createdAt})`,
    })
    .from(playerPropPredictions)
    .innerJoin(matches, eq(playerPropPredictions.matchId, matches.id))
    .where(
      and(
        eq(matches.league, sport.id),
        gte(playerPropPredictions.createdAt, sevenDaysAgo),
        gte(matches.startTime, nowForProps),
      ),
    );

  const propsCount = Number(propRow?.count ?? 0);

  // Schedule: upcoming matches in next 14 days
  const fourteenDaysOut = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  const now = new Date();
  const [schedRow] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(matches)
    .where(
      and(
        eq(matches.league, sport.id),
        gte(matches.startTime, now),
        sql`${matches.startTime} <= ${fourteenDaysOut}`,
      ),
    );

  const scheduleCount = Number(schedRow?.count ?? 0);

  // Predictions: upcoming predictions
  const [predRow] = await db
    .select({ count: sql<number>`COUNT(${matches.id})::int` })
    .from(matches)
    .innerJoin(
      sql`predictions`,
      sql`predictions.match_id = ${matches.id}`,
    )
    .where(
      and(
        eq(matches.league, sport.id),
        gte(matches.startTime, now),
        sql`${matches.startTime} <= ${fourteenDaysOut}`,
      ),
    );

  const predictionsCount = Number(predRow?.count ?? 0);

  return {
    slug: sport.slug,
    id: sport.id,
    name: sport.name,
    rosters: {
      level: levelFromCount(rosterCount, 50),
      player_count: rosterCount,
      last_updated_at: rosterRow?.lastUpdated ? new Date(rosterRow.lastUpdated).toISOString() : null,
    },
    injuries: {
      // Injuries are 'live' as soon as the sync has run (even if 0 reported, that's valid data).
      // We treat 'live' = roster sync has run (so we have an ACTIVE baseline) AND there's at least one updatedAt timestamp.
      level: rosterCount > 0 ? 'live' : 'empty',
      flagged_count: injuriesCount,
      last_updated_at: injRow?.lastUpdated ? new Date(injRow.lastUpdated).toISOString() : null,
    },
    player_stats: {
      level: levelFromCount(statsRows, 100),
      rows: statsRows,
      last_game_date: statsRow?.lastGameDate ? new Date(statsRow.lastGameDate).toISOString() : null,
    },
    player_props: {
      level: levelFromCount(propsCount, 1),
      upcoming_count: propsCount,
      last_generated_at: propRow?.lastCreated ? new Date(propRow.lastCreated).toISOString() : null,
    },
    schedule: {
      level: levelFromCount(scheduleCount, 1),
      upcoming_count: scheduleCount,
    },
    predictions: {
      level: levelFromCount(predictionsCount, 1),
      upcoming_count: predictionsCount,
    },
  };
}

export async function getDataCoverage(): Promise<DataCoverageResponse> {
  const sports = getActiveSports();
  const results = await Promise.all(sports.map(coverageForSport));
  return {
    sports: results,
    generated_at: new Date().toISOString(),
  };
}
