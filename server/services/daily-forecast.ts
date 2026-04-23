import { db } from '../db';
import { matches, predictions, spreadPredictions, propTips, playerPropLines, teams } from '@shared/schema';
import { and, eq, gte, lte, inArray, asc } from 'drizzle-orm';
import { SUPPORTED_PROP_LEAGUES } from './ml/player-prop-patterns';
import { calculateParlayOdds } from './betting-lab';

const ALLOWED_LEAGUES = SUPPORTED_PROP_LEAGUES;
const MIN_WINNER_CONFIDENCE = 65;
const MAX_FEATURED_MATCHES = 8;
const MAX_PROPS_PER_MATCH = 3;
const PARLAY_MIN_LEGS = 3;
const PARLAY_MAX_LEGS = 5;
const PARLAY_MIN_LEG_CONFIDENCE = 70;
const FORECAST_WINDOW_HOURS = 72;

export interface DailyForecastProp {
  player_name: string;
  market: string;
  line: number;
  pick: 'OVER' | 'UNDER';
  confidence: number;
  raw_confidence: number | null;
  edge: number | null;
  bookmaker: string | null;
  book_odds: number;
  is_official: boolean;
}

export interface DailyForecastMatch {
  match_id: string;
  sport: string;
  league: string;
  home_team: { id: string; name: string; logo: string | null };
  away_team: { id: string; name: string; logo: string | null };
  start_time: string;
  venue: string | null;
  predicted_winner: string;
  winner_confidence: number;
  predicted_home_score: number;
  predicted_away_score: number;
  predicted_total: number;
  market_total_line: number | null;
  ai_total_pick: 'OVER' | 'UNDER' | null;
  total_confidence: number;
  home_moneyline: number | null;
  away_moneyline: number | null;
  composite_confidence: number;
  rationale: string;
  player_props: DailyForecastProp[];
  match_url: string;
}

export interface DailyForecastParlayLeg {
  match_id: string;
  game: string;
  selection: string;
  market: string;
  american_odds: number;
  confidence: number;
}

export interface DailyForecastParlay {
  legs: DailyForecastParlayLeg[];
  combined_american_odds: number;
  combined_hit_probability: number;
  disclaimer: string;
}

export interface DailyForecastSportGroup {
  sport: string;
  league_codes: string[];
  matches: DailyForecastMatch[];
}

export interface DailyForecastPayload {
  generated_at: string;
  window_hours: number;
  sport_groups: DailyForecastSportGroup[];
  parlay: DailyForecastParlay | null;
  total_matches: number;
}

function americanOddsToDecimal(american: number): number {
  return american > 0 ? american / 100 + 1 : 100 / Math.abs(american) + 1;
}


function rankSecondaryProps(
  lines: typeof playerPropLines.$inferSelect[],
  officialPlayer: string | null,
  officialMarket: string | null,
): DailyForecastProp[] {
  const seen = new Set<string>();
  const candidates: DailyForecastProp[] = [];

  for (const line of lines) {
    const key = `${line.playerNameNormalized}|${line.market}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (
      officialPlayer &&
      officialMarket &&
      line.playerNameDisplay.toLowerCase() === officialPlayer.toLowerCase() &&
      line.market === officialMarket
    ) {
      continue;
    }

    const overDecimal = americanOddsToDecimal(line.overOdds);
    const underDecimal = americanOddsToDecimal(line.underOdds);
    const overImpliedProb = 1 / overDecimal;
    const underImpliedProb = 1 / underDecimal;
    // Pick the side the market thinks is MORE likely (higher implied probability).
    const pick: 'OVER' | 'UNDER' = overImpliedProb > underImpliedProb ? 'OVER' : 'UNDER';
    const bookOdds = pick === 'OVER' ? line.overOdds : line.underOdds;
    const impliedProb = pick === 'OVER' ? overImpliedProb : underImpliedProb;
    // Cap secondary-prop confidence below the official-tip range so the official tip still leads.
    const confidence = Math.min(74, Math.max(55, Math.round(impliedProb * 100)));

    candidates.push({
      player_name: line.playerNameDisplay,
      market: line.market,
      line: line.line,
      pick,
      confidence,
      raw_confidence: null,
      edge: null,
      bookmaker: line.bookmaker,
      book_odds: bookOdds,
      is_official: false,
    });
  }

  candidates.sort((a, b) => b.confidence - a.confidence);
  return candidates;
}

function pickParlayLegs(featured: DailyForecastMatch[]): DailyForecastParlay | null {
  type Candidate = {
    match_id: string;
    game: string;
    selection: string;
    market: string;
    american_odds: number;
    confidence: number;
  };

  const candidates: Candidate[] = [];

  for (const m of featured) {
    const game = `${m.away_team.name} @ ${m.home_team.name}`;
    const matchCands: Candidate[] = [];

    // Moneyline leg: only include if the bookmaker moneyline for the predicted side is actually known.
    // We never fabricate odds — if the market price is missing, the leg is skipped.
    const winnerOdds = m.predicted_winner === m.home_team.name
      ? m.home_moneyline
      : m.away_moneyline;
    if (
      m.winner_confidence >= PARLAY_MIN_LEG_CONFIDENCE &&
      winnerOdds !== null &&
      winnerOdds !== undefined
    ) {
      matchCands.push({
        match_id: m.match_id,
        game,
        selection: `${m.predicted_winner} ML`,
        market: 'moneyline',
        american_odds: winnerOdds,
        confidence: m.winner_confidence,
      });
    }

    // Totals odds are not stored on the match record, so we cannot include a totals leg
    // in the parlay without inventing a price. We deliberately skip totals for parlays
    // and only surface them on the per-match card.

    const officialProp = m.player_props.find(p => p.is_official);
    if (officialProp && officialProp.confidence >= PARLAY_MIN_LEG_CONFIDENCE) {
      matchCands.push({
        match_id: m.match_id,
        game,
        selection: `${officialProp.player_name} ${officialProp.pick} ${officialProp.line} ${officialProp.market}`,
        market: `prop_${officialProp.market}`,
        american_odds: officialProp.book_odds,
        confidence: officialProp.confidence,
      });
    }

    matchCands.sort((a, b) => b.confidence - a.confidence);
    if (matchCands[0]) candidates.push(matchCands[0]);
  }

  candidates.sort((a, b) => b.confidence - a.confidence);
  const legs = candidates.slice(0, PARLAY_MAX_LEGS);

  if (legs.length < PARLAY_MIN_LEGS) return null;

  // Reuse the same parlay odds math the rest of the system uses (server/services/betting-lab.ts).
  const combinedAmerican = calculateParlayOdds(legs.map(l => l.american_odds));
  const combinedProb = legs.reduce((acc, l) => acc * (l.confidence / 100), 1);

  return {
    legs,
    combined_american_odds: combinedAmerican,
    combined_hit_probability: Math.round(combinedProb * 1000) / 10,
    disclaimer:
      'Combined hit probability is a naive product of leg confidences and does not model correlation. Probabilistic picks are not guarantees.',
  };
}

export async function buildDailyForecast(): Promise<DailyForecastPayload> {
  const now = new Date();
  const windowEnd = new Date(now.getTime() + FORECAST_WINDOW_HOURS * 60 * 60 * 1000);

  const allowedLeaguesArr = Array.from(ALLOWED_LEAGUES);

  const upcoming = await db
    .select({
      match: matches,
      prediction: predictions,
      spread: spreadPredictions,
      home: teams,
    })
    .from(matches)
    .innerJoin(predictions, eq(predictions.matchId, matches.id))
    .innerJoin(spreadPredictions, eq(spreadPredictions.matchId, matches.id))
    .innerJoin(teams, eq(teams.id, matches.homeTeamId))
    .where(
      and(
        eq(matches.status, 'SCHEDULED'),
        gte(matches.startTime, now),
        lte(matches.startTime, windowEnd),
        gte(predictions.confidencePct, MIN_WINNER_CONFIDENCE),
        inArray(matches.league, allowedLeaguesArr),
      ),
    )
    .orderBy(asc(matches.startTime))
    .limit(80);

  if (upcoming.length === 0) {
    return {
      generated_at: now.toISOString(),
      window_hours: FORECAST_WINDOW_HOURS,
      sport_groups: [],
      parlay: null,
      total_matches: 0,
    };
  }

  const matchIds = upcoming.map(r => r.match.id);
  const awayTeamIds = upcoming.map(r => r.match.awayTeamId);

  const [awayTeams, propTipRows, propLineRows] = await Promise.all([
    db.select().from(teams).where(inArray(teams.id, awayTeamIds)),
    db.select().from(propTips).where(inArray(propTips.matchId, matchIds)),
    db.select().from(playerPropLines).where(inArray(playerPropLines.matchId, matchIds)),
  ]);

  const awayById = new Map(awayTeams.map(t => [t.id, t]));
  const propTipByMatch = new Map(propTipRows.map(t => [t.matchId, t]));
  const linesByMatch = new Map<string, typeof playerPropLines.$inferSelect[]>();
  for (const line of propLineRows) {
    const arr = linesByMatch.get(line.matchId) ?? [];
    arr.push(line);
    linesByMatch.set(line.matchId, arr);
  }

  const featured: DailyForecastMatch[] = upcoming.map(row => {
    const m = row.match;
    const pred = row.prediction;
    const spread = row.spread;
    const home = row.home;
    const away = awayById.get(m.awayTeamId);
    const officialTip = propTipByMatch.get(m.id);
    const lines = linesByMatch.get(m.id) ?? [];

    const props: DailyForecastProp[] = [];
    if (officialTip) {
      props.push({
        player_name: officialTip.playerName,
        market: officialTip.market,
        line: officialTip.line,
        pick: officialTip.pick as 'OVER' | 'UNDER',
        confidence: officialTip.confidence,
        raw_confidence: officialTip.rawConfidence,
        edge: officialTip.edge,
        bookmaker: officialTip.bookmaker,
        book_odds: officialTip.odds,
        is_official: true,
      });
    }

    const secondary = rankSecondaryProps(
      lines,
      officialTip?.playerName ?? null,
      officialTip?.market ?? null,
    );
    for (const p of secondary) {
      if (props.length >= MAX_PROPS_PER_MATCH) break;
      props.push(p);
    }

    const winnerConf = pred.confidencePct;
    const totalConf = spread.totalConfidence;
    const propConf = props[0]?.confidence ?? 0;
    const composite = Math.round((winnerConf + totalConf + propConf) / 3);

    const rationaleParts: string[] = [];
    rationaleParts.push(`winner ${winnerConf}%`);
    rationaleParts.push(`total ${totalConf}%`);
    if (propConf > 0) rationaleParts.push(`top prop ${propConf}%`);
    const rationale = `Model channels agree — ${rationaleParts.join(', ')}.`;

    return {
      match_id: m.id,
      sport: m.sport,
      league: m.league,
      home_team: { id: home.id, name: home.name, logo: home.logo ?? null },
      away_team: {
        id: m.awayTeamId,
        name: away?.name ?? 'Unknown',
        logo: away?.logo ?? null,
      },
      start_time: m.startTime.toISOString(),
      venue: m.venue ?? null,
      predicted_winner: pred.machinePick === 'HOME' ? home.name : (away?.name ?? 'Away'),
      winner_confidence: winnerConf,
      predicted_home_score: spread.predictedHomeScore,
      predicted_away_score: spread.predictedAwayScore,
      predicted_total: spread.predictedTotal,
      market_total_line: spread.marketTotalLine ?? null,
      ai_total_pick: (spread.aiTotalPick as 'OVER' | 'UNDER' | null) ?? null,
      total_confidence: totalConf,
      home_moneyline: m.homeMoneyline ?? null,
      away_moneyline: m.awayMoneyline ?? null,
      composite_confidence: composite,
      rationale,
      player_props: props,
      match_url: `/match/${m.id}`,
    };
  });

  featured.sort((a, b) => b.composite_confidence - a.composite_confidence);
  // Show up to MAX_FEATURED_MATCHES — if fewer qualify, show what we have.
  const trimmed = featured.slice(0, MAX_FEATURED_MATCHES);

  const SPORT_DISPLAY: Record<string, string> = {
    basketball: 'Basketball',
    soccer: 'Soccer',
    football: 'Football',
    hockey: 'Hockey',
    baseball: 'Baseball',
    'aussie rules': 'Aussie Rules',
    rugby: 'Rugby',
  };

  const groupsMap = new Map<string, DailyForecastMatch[]>();
  for (const m of trimmed) {
    const key = m.sport;
    const arr = groupsMap.get(key) ?? [];
    arr.push(m);
    groupsMap.set(key, arr);
  }

  const sport_groups: DailyForecastSportGroup[] = Array.from(groupsMap.entries()).map(
    ([sport, matchList]) => ({
      sport: SPORT_DISPLAY[sport.toLowerCase()] ?? sport,
      league_codes: Array.from(new Set(matchList.map(m => m.league))),
      matches: matchList,
    }),
  );

  sport_groups.sort((a, b) => b.matches.length - a.matches.length);

  const parlay = pickParlayLegs(trimmed);

  return {
    generated_at: now.toISOString(),
    window_hours: FORECAST_WINDOW_HOURS,
    sport_groups,
    parlay,
    total_matches: trimmed.length,
  };
}

const CACHE_TTL_MS = 5 * 60 * 1000;
let cache: { at: number; payload: DailyForecastPayload } | null = null;

export async function getDailyForecast(): Promise<DailyForecastPayload> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.payload;
  const payload = await buildDailyForecast();
  cache = { at: Date.now(), payload };
  return payload;
}

export function clearDailyForecastCache(): void {
  cache = null;
}
