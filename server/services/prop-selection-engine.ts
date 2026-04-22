import { storage } from '../storage';
import type { InsertPropTip } from '@shared/schema';
import {
  getPlayerPropSignals,
  type PlayerPropPattern,
} from './ml/player-prop-patterns';
import {
  fetchLinesForMatch,
  pickBookForSide,
  consensusLine,
  type BookOffer,
  type MatchWithTeams,
  keyOf,
} from './sportsbook-adapters';
import { getEdgeThreshold, normalizePlayerName } from '@shared/prop-thresholds';
import { applyPropTipCalibration } from './ml/prop-tip-calibration';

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
  bestBook: BookOffer;   // book chosen by side-aware arbitration
  edge: number;          // signed, in stat units (projection - chosen book's line)
  pick: 'OVER' | 'UNDER';
  oddsForPick: number;   // American odds for the side we're taking, at chosen book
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
      market: s.statType,
    }));

    // Enrich match with resolved team names so adapters can do team-name
    // lookups against external APIs (Bovada lists events by team name).
    const enrichedMatch: MatchWithTeams = {
      ...match,
      homeTeamName,
      awayTeamName,
    };
    const lineFetch = await fetchLinesForMatch(enrichedMatch, candidateKeys);

    if (lineFetch.byKey.size === 0) {
      console.log(
        `[PROP-ENGINE] No real bookmaker lines available for ${matchId} (${match.league}) — abstaining. ` +
        `Books returning data: ${lineFetch.bookmakers.length === 0 ? 'none' : lineFetch.bookmakers.join(', ')}` +
        (lineFetch.skippedBookmakers.length > 0 ? ` (skipped: ${lineFetch.skippedBookmakers.join(', ')})` : '')
      );
      return false;
    }

    // Score every candidate that has a real line.
    // For each candidate we:
    //   1. Compute the side (OVER/UNDER) using the *consensus* line across all
    //      books that posted this prop, so the side decision isn't biased by
    //      whichever book happened to sort first.
    //   2. Pick the bookmaker offering the best price on that chosen side.
    //   3. Recompute the edge against that chosen book's actual line.
    const scored: ScoredCandidate[] = [];
    for (const s of candidates) {
      const k = keyOf(normalizePlayerName(s.playerName), s.statType);
      const offers = lineFetch.byKey.get(k);
      if (!offers || offers.length === 0) continue;

      const projection = s.contextAvg;
      const consensus = consensusLine(offers);
      const consensusEdge = projection - consensus;
      const pick = pickFromEdge(consensusEdge);

      // Side-aware book pick: shortest odds on the side we're actually taking.
      const bestBook = pickBookForSide(offers, pick);
      const edge = projection - bestBook.line;
      // The chosen book's line can differ from the consensus line. If the
      // sign of the edge no longer agrees with the side we picked from
      // consensus, the chosen book has effectively neutralized the edge —
      // abstain on this candidate rather than ship a tip whose rationale
      // would contradict its own line (e.g., pick=UNDER with edge +0.6).
      const sideAgrees = (pick === 'OVER' && edge > 0) || (pick === 'UNDER' && edge < 0);
      if (!sideAgrees) {
        console.log(
          `[PROP-ENGINE] Side/edge sign conflict for ${s.playerName} ${s.statType}: ` +
          `consensus line ${consensus.toFixed(1)} → pick ${pick}, but chosen book ` +
          `${bestBook.bookmaker} line ${bestBook.line} flips edge to ${edge.toFixed(2)} — skipping`,
        );
        continue;
      }
      const oddsForPick = pick === 'OVER' ? bestBook.overOdds : bestBook.underOdds;
      const threshold = getEdgeThreshold(s.statType);
      scored.push({
        signal: s,
        bestBook,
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
        `proj ${closest.signal.contextAvg.toFixed(1)} vs ${closest.bestBook.bookmaker} line ${closest.bestBook.line}, ` +
        `edge ${closest.edge.toFixed(2)}) is inside abstain threshold ${closest.threshold} for ${matchId} — no tip`
      );
      return false;
    }

    // Pick the highest |edge|/threshold ratio (most edge relative to noise).
    cleared.sort((a, b) => b.ratio - a.ratio);
    const winner = cleared[0];

    const rawConfidence = confidenceFromEdge(winner.edge, winner.threshold);
    const { calibrated, scope } = await applyPropTipCalibration(match.league, rawConfidence);
    const rationale = buildRationale(
      winner.signal,
      winner.bestBook.line,
      winner.signal.contextAvg,
      winner.edge,
      winner.bestBook.bookmaker,
    );

    const propTip: InsertPropTip = {
      matchId,
      playerName: winner.signal.playerName,
      market: winner.signal.statType,
      line: winner.bestBook.line,
      pick: winner.pick,
      odds: winner.oddsForPick,
      confidence: calibrated,
      rawConfidence,
      calibrationScope: scope,
      rationale,
      playerRecentAvg: Math.round(winner.signal.contextAvg * 10) / 10,
      bookmaker: winner.bestBook.bookmaker,
      edge: Math.round(winner.edge * 100) / 100,
    };

    await storage.createPropTip(propTip);
    console.log(
      `[PROP-ENGINE] Created prop tip: ${winner.signal.playerName} ${winner.pick} ${winner.bestBook.line} ${winner.signal.statType}` +
      ` @ ${winner.bestBook.bookmaker} (${winner.oddsForPick > 0 ? '+' : ''}${winner.oddsForPick}, edge ${winner.edge.toFixed(2)}, raw ${rawConfidence}% → cal ${calibrated}% [${scope}])`
    );
    return true;
  } catch (error) {
    console.error('[PROP-ENGINE] Error generating prop tip:', error);
    return false;
  }
}
