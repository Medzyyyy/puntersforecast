import { storage } from '../storage';
import type { InsertPropTip } from '@shared/schema';
import {
  getPlayerPropSignals,
  type PlayerPropPattern,
} from './ml/player-prop-patterns';

/**
 * Pattern-based prop tip engine.
 *
 * Uses box score history + player-prop-patterns.ts signal detection to pick
 * the most meaningful player trend for a match — no Odds API required.
 *
 * Selection priority (descending):
 *   |pctChange| × recencyScore × statBonus
 *
 * Stat priority bonus reflects predictive importance of each stat type
 * for betting signal quality. Primary scoring stats score highest; secondary
 * volume/defensive stats score lower as they are noisier signals.
 *
 * Pick direction: OVER when contextAvg > seasonAvg (pctChange > 0), else UNDER.
 * Line: player's season average rounded to nearest 0.5 (avoids pushes).
 */

const STAT_BONUS: Record<PlayerPropPattern['statType'], number> = {
  // NBA / scoring
  points:    1.2,
  rebounds:  1.0,
  assists:   0.9,
  threes:    0.8,
  // Soccer + multi-sport scoring
  goals:     1.2,
  shots:     0.75,   // shots on target (soccer/NHL/AFL); contact proxy (MLB)
  // NFL/AFL/NRL volume & defensive
  passes:    0.6,
  tackles:   0.6,
  // AFL primary touch stat
  disposals: 1.1,
  // NHL primary scoring stat (goals + assists)
  hockeyPts: 1.2,
};

function scoreSignal(s: PlayerPropPattern): number {
  return Math.abs(s.pctChange) * s.recencyScore * (STAT_BONUS[s.statType] ?? 1.0);
}

function pickFromSignal(s: PlayerPropPattern): 'OVER' | 'UNDER' {
  return s.pctChange > 0 ? 'OVER' : 'UNDER';
}

/** Round to nearest 0.5 — standard half-point line */
function roundToHalf(n: number): number {
  return Math.round(n * 2) / 2;
}

function confidenceFromTrend(absPct: number): number {
  if (absPct >= 0.35) return 78;
  if (absPct >= 0.25) return 72;
  if (absPct >= 0.18) return 65;
  return 57;
}

function buildRationale(signal: PlayerPropPattern): string {
  const parts = [signal.patternLabel];
  if (signal.defContextNote) parts.push(signal.defContextNote);
  return parts.join(' · ');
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

    console.log(`[PROP-ENGINE] Running pattern analysis for ${homeTeamName} vs ${awayTeamName}`);

    const signals = await getPlayerPropSignals(
      homeTeamData.id,
      awayTeamData.id,
      homeTeamName,
      awayTeamName,
      startTime,
      undefined,      // outPlayerNames — leave to default (no out-player filtering here)
      match.league,   // critical: defaults to 'NBA' otherwise, which would mis-select stats for other leagues
    );

    if (signals.activeSignals.length === 0) {
      console.log(`[PROP-ENGINE] No pattern signals found for ${matchId}`);
      return false;
    }

    // Pick the single strongest signal
    const ranked = [...signals.activeSignals].sort((a, b) => scoreSignal(b) - scoreSignal(a));
    const best = ranked[0];

    const pick = pickFromSignal(best);
    const line = roundToHalf(best.seasonAvg);
    const confidence = confidenceFromTrend(Math.abs(best.pctChange));
    const rationale = buildRationale(best);

    const propTip: InsertPropTip = {
      matchId,
      playerName: best.playerName,
      market: best.statType,
      line,
      pick,
      odds: -110,
      confidence,
      rationale,
      playerRecentAvg: Math.round(best.contextAvg * 10) / 10,
      bookmaker: null,
    };

    await storage.createPropTip(propTip);
    console.log(
      `[PROP-ENGINE] Created pattern prop tip: ${best.playerName} ${pick} ${line} ${best.statType}` +
      ` (trend ${(Math.abs(best.pctChange) * 100).toFixed(0)}%, conf ${confidence}%)`
    );
    return true;
  } catch (error) {
    console.error('[PROP-ENGINE] Error generating prop tip:', error);
    return false;
  }
}
