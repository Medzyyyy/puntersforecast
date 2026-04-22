import { storage } from '../storage';
import type { InsertPropTip } from '@shared/schema';
import {
  getPlayerPropSignals,
  type PlayerPropPattern,
} from './ml/player-prop-patterns';
import { fetchLinesForMatch, type BestLine, keyOf } from './sportsbook-adapters';
import { getEdgeThreshold, normalizePlayerName } from '@shared/prop-thresholds';

/**
 * Pattern-based prop tip engine — now anchored to real bookmaker lines.
 *
 * Pipeline:
 *   1. Run player prop pattern detection → get N candidate (player, market) pairs.
 *   2. Fetch real lines for the top candidates from sportsbook public APIs
 *      (DraftKings + FanDuel for US sports, Sportsbet AU for AU sports).
 *   3. For each candidate where we have a real book line: compute edge =
 *      projection - bookLine. Score by |edge|.
 *   4. Apply per-market abstain threshold (shared with the client evaluator).
 *      If no candidate beats the threshold, emit no tip — better to skip than
 *      to lie about an edge that doesn't exist.
 *   5. Persist with the actual bookmaker name + side-specific American odds.
 */

const STAT_BONUS: Record<PlayerPropPattern['statType'], number> = {
  // NBA / scoring
  points:    1.2,
  rebounds:  1.0,
  assists:   0.9,
  threes:    0.8,
  // Soccer + multi-sport scoring
  goals:     1.2,
  shots:     0.75,
  // NFL/AFL/NRL volume & defensive
  passes:    0.6,
  tackles:   0.6,
  // AFL primary touch stat
  disposals: 1.1,
  // NHL primary scoring stat
  hockeyPts: 1.2,
};

// How many top candidates to fetch real lines for. Cap so we don't spam books.
const TOP_N_CANDIDATES = 8;

function patternScore(s: PlayerPropPattern): number {
  return Math.abs(s.pctChange) * s.recencyScore * (STAT_BONUS[s.statType] ?? 1.0);
}

function pickFromEdge(edge: number): 'OVER' | 'UNDER' {
  return edge > 0 ? 'OVER' : 'UNDER';
}

// Confidence as a function of edge magnitude relative to the abstain threshold.
// edgeRatio of 1 = exactly at threshold (we wouldn't bet); 2x = clear edge,
// 3x+ = strong edge. Caps at 78 to stay honest about our raw model accuracy.
function confidenceFromEdge(edge: number, threshold: number): number {
  const ratio = Math.abs(edge) / Math.max(threshold, 0.01);
  if (ratio >= 3) return 78;
  if (ratio >= 2.2) return 72;
  if (ratio >= 1.6) return 65;
  return 57;
}

function buildRationale(signal: PlayerPropPattern, line: number, projection: number, edge: number, bookmaker: string): string {
  const parts = [signal.patternLabel];
  if (signal.defContextNote) parts.push(signal.defContextNote);
  parts.push(`${bookmaker} line ${line}; projection ${projection.toFixed(1)}; edge ${edge >= 0 ? '+' : ''}${edge.toFixed(1)}`);
  return parts.join(' · ');
}

interface ScoredCandidate {
  signal: PlayerPropPattern;
  best: BestLine;
  edge: number;          // signed, in stat units
  pick: 'OVER' | 'UNDER';
  oddsForPick: number;   // American odds for the side we're taking
  threshold: number;
  ratio: number;         // |edge| / threshold — used for tiebreak
}

export async function generatePropTipForMatch(
  matchId: string,
  homeTeamName: string,
  awayTeamName: string
): Promise<boolean> {
  const existingProp = await storage.getPropTipByMatchId(matchId);
  if (existingProp) {
    console.log(`[PROP-ENGINE] Prop tip already exists for match ${matchId}`);
    return false;
  }

  try {
    const [homeTeamData, awayTeamData, match] = await Promise.all([
      storage.getTeamByName(homeTeamName),
      storage.getTeamByName(awayTeamName),
      storage.getMatch(matchId),
    ]);

    if (!homeTeamData || !awayTeamData || !match) {
      console.log(`[PROP-ENGINE] Missing team/match data for ${matchId}`);
      return false;
    }

    const startTime = match.startTime ? new Date(match.startTime) : new Date();

    console.log(`[PROP-ENGINE] Running pattern analysis for ${homeTeamName} vs ${awayTeamName} (${match.league})`);

    const signals = await getPlayerPropSignals(
      homeTeamData.id,
      awayTeamData.id,
      homeTeamName,
      awayTeamName,
      startTime,
      undefined,
      match.league,
    );

    if (signals.activeSignals.length === 0) {
      console.log(`[PROP-ENGINE] No pattern signals found for ${matchId}`);
      return false;
    }

    // Take top N candidates by raw pattern score before consulting the books.
    const ranked = [...signals.activeSignals].sort((a, b) => patternScore(b) - patternScore(a));
    const candidates = ranked.slice(0, TOP_N_CANDIDATES);

    // Fetch real lines from sportsbook public APIs for just these candidates.
    const candidateKeys = candidates.map((s) => ({
      playerNameNormalized: normalizePlayerName(s.playerName),
      market: s.statType as any,
    }));

    // Enrich match with resolved team names so adapters can do team-name
    // lookups against external APIs (Bovada lists events by team name).
    const enrichedMatch = {
      ...match,
      homeTeamName,
      awayTeamName,
    } as typeof match & { homeTeamName: string; awayTeamName: string };
    const lineFetch = await fetchLinesForMatch(enrichedMatch, candidateKeys);

    if (lineFetch.bestByKey.size === 0) {
      console.log(
        `[PROP-ENGINE] No real bookmaker lines available for ${matchId} (${match.league}) — abstaining. ` +
        `Books tried: ${lineFetch.bookmakers.length === 0 ? 'none returned data' : lineFetch.bookmakers.join(', ')}`
      );
      return false;
    }

    // Score every candidate that has a real line.
    const scored: ScoredCandidate[] = [];
    for (const s of candidates) {
      const k = keyOf(normalizePlayerName(s.playerName), s.statType);
      const best = lineFetch.bestByKey.get(k);
      if (!best) continue;
      const projection = s.contextAvg;
      const edge = projection - best.line;
      const threshold = getEdgeThreshold(s.statType);
      const pick = pickFromEdge(edge);
      const oddsForPick = pick === 'OVER' ? best.overOdds : best.underOdds;
      scored.push({
        signal: s,
        best,
        edge,
        pick,
        oddsForPick,
        threshold,
        ratio: Math.abs(edge) / Math.max(threshold, 0.01),
      });
    }

    if (scored.length === 0) {
      console.log(`[PROP-ENGINE] None of the ${candidates.length} candidates had a matching book line for ${matchId} — abstaining`);
      return false;
    }

    // Filter to candidates that clear their per-market abstain threshold.
    const cleared = scored.filter((c) => Math.abs(c.edge) >= c.threshold);
    if (cleared.length === 0) {
      const closest = scored.sort((a, b) => b.ratio - a.ratio)[0];
      console.log(
        `[PROP-ENGINE] Best candidate (${closest.signal.playerName} ${closest.signal.statType}: ` +
        `proj ${closest.signal.contextAvg.toFixed(1)} vs ${closest.best.bookmaker} line ${closest.best.line}, ` +
        `edge ${closest.edge.toFixed(2)}) is inside abstain threshold ${closest.threshold} for ${matchId} — no tip`
      );
      return false;
    }

    // Pick the highest |edge|/threshold ratio (most edge relative to noise).
    cleared.sort((a, b) => b.ratio - a.ratio);
    const winner = cleared[0];

    const confidence = confidenceFromEdge(winner.edge, winner.threshold);
    const rationale = buildRationale(
      winner.signal,
      winner.best.line,
      winner.signal.contextAvg,
      winner.edge,
      winner.best.bookmaker,
    );

    const propTip: InsertPropTip = {
      matchId,
      playerName: winner.signal.playerName,
      market: winner.signal.statType,
      line: winner.best.line,
      pick: winner.pick,
      odds: winner.oddsForPick,
      confidence,
      rationale,
      playerRecentAvg: Math.round(winner.signal.contextAvg * 10) / 10,
      bookmaker: winner.best.bookmaker,
    };

    await storage.createPropTip(propTip);
    console.log(
      `[PROP-ENGINE] Created prop tip: ${winner.signal.playerName} ${winner.pick} ${winner.best.line} ${winner.signal.statType}` +
      ` @ ${winner.best.bookmaker} (${winner.oddsForPick > 0 ? '+' : ''}${winner.oddsForPick}, edge ${winner.edge.toFixed(2)}, conf ${confidence}%)`
    );
    return true;
  } catch (error) {
    console.error('[PROP-ENGINE] Error generating prop tip:', error);
    return false;
  }
}
