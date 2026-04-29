/**
 * Score calibration: shift raw projected scores so the implied margin
 * matches the AI engine's calibrated win probability.
 *
 * Without calibration, the spread service can produce a near-tie projection
 * (e.g. 113-112) while the AI engine reports 67% home-win confidence — the
 * displayed score then visually contradicts the verdict.
 *
 * Approach: convert win probability → expected margin via the inverse normal
 * CDF scaled by the league's historical margin standard deviation. Blend the
 * calibrated margin with the raw stats-based margin (so the projected score
 * still respects the underlying form data, just nudged toward what the
 * win-probability implies).
 */

// League-specific standard deviation of final-score margins. Empirical values
// from regular-season historical data. NBA spreads have a sigma of ~12; low-
// scoring leagues (MLB, EPL, NHL, MLS) sit much smaller.
const SPORT_MARGIN_SIGMA: Record<string, number> = {
  NBA: 12.0,
  WNBA: 11.0,
  NCAAB: 11.5,
  NFL: 13.5,
  NCAAF: 17.0,
  MLB: 3.5,
  // Soccer / football (low-scoring; goal-difference sigma ~1.6)
  EPL: 1.6,
  LA_LIGA: 1.6,
  BUNDESLIGA: 1.7,
  SERIE_A: 1.5,
  LIGUE_1: 1.6,
  UCL: 1.7,
  MLS: 1.6,
  // Hockey
  NHL: 2.0,
  // Aussie rules / rugby league
  AFL: 25.0,
  NRL: 12.5,
};

// Fallback only used if a brand-new league key reaches calibration before its
// sigma is registered above. Logged once per league via `getSigma` so missing
// coverage is immediately visible.
const DEFAULT_SIGMA = 5.0;
const _warnedLeagues = new Set<string>();
function getSigma(league: string): number {
  const sigma = SPORT_MARGIN_SIGMA[league];
  if (sigma !== undefined) return sigma;
  if (!_warnedLeagues.has(league)) {
    _warnedLeagues.add(league);
    console.warn(
      `[CALIBRATION] No sigma registered for league "${league}" — falling back to DEFAULT_SIGMA=${DEFAULT_SIGMA}. ` +
      `Add it to SPORT_MARGIN_SIGMA in server/services/score-calibration.ts to fix.`
    );
  }
  return DEFAULT_SIGMA;
}

/**
 * Acklam's inverse-normal-CDF approximation. Returns the z-score such that
 * P(Z <= z) = p for a standard normal distribution. Accurate to ~1e-9 across
 * the entire valid range — far more precision than we actually need here, but
 * the implementation is short and well-known.
 */
function invNormCDF(p: number): number {
  if (p <= 0 || p >= 1 || Number.isNaN(p)) {
    throw new Error(`invNormCDF: p must be in (0, 1), got ${p}`);
  }
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.383577518672690e2, -3.066479806614716e1, 2.506628277459239e0,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838e0,
    -2.549732539343734e0, 4.374664141464968e0, 2.938163982698783e0,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996e0,
    3.754408661907416e0,
  ];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  let q: number, r: number;
  if (p < pLow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (
      ((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]
    ) / (
      (((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1
    );
  } else if (p <= pHigh) {
    q = p - 0.5;
    r = q * q;
    return (
      ((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]
    ) * q / (
      ((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1
    );
  } else {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(
      ((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]
    ) / (
      (((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1
    );
  }
}

export interface CalibrationOptions {
  /**
   * Weight given to the calibrated (probability-implied) margin vs the raw
   * stats-based margin. 0.0 = use raw only, 1.0 = use calibrated only.
   * Default 0.65 — strong prior toward calibration so the displayed margin
   * actually reflects the verdict, while keeping some signal from the raw
   * projection.
   */
  blendWeight?: number;
  /**
   * Multiplier applied to the league sigma. Used to tighten the calibrated
   * margin in playoff games (e.g. 0.85 for NBA postseason) or loosen it for
   * preseason (e.g. 1.4). Defaults to 1.0 (regular season).
   */
  sigmaMultiplier?: number;
}

export interface CalibrationResult {
  homeScore: number;
  awayScore: number;
  rawMargin: number;
  calibratedMargin: number;
  finalMargin: number;
  applied: boolean;
}

/**
 * Re-balance home/away projected scores so the resulting margin is consistent
 * with `homeWinProbability`. The TOTAL points scored is preserved — we only
 * shift points between the two teams.
 *
 * @param homeScore           Raw projected home score
 * @param awayScore           Raw projected away score
 * @param homeWinProbability  AI-engine home win probability (0-100)
 * @param league              League key for sigma lookup (e.g. 'NBA')
 * @param opts                Optional blend weight
 */
export function calibrateProjectedScores(
  homeScore: number,
  awayScore: number,
  homeWinProbability: number,
  league: string,
  opts: CalibrationOptions = {},
): CalibrationResult {
  const blendWeight = opts.blendWeight ?? 0.65;
  const sigmaMultiplier = opts.sigmaMultiplier ?? 1.0;
  const sigma = getSigma(league) * sigmaMultiplier;
  const rawMargin = homeScore - awayScore;

  // Clamp probability into a safe interior so invNormCDF never blows up on
  // 100/0 edge cases (the AI engine occasionally reports values like 95+).
  const probClamped = Math.min(0.97, Math.max(0.03, homeWinProbability / 100));
  const calibratedMargin = invNormCDF(probClamped) * sigma;

  // Blend raw + calibrated margins.
  const blendedMargin = calibratedMargin * blendWeight + rawMargin * (1 - blendWeight);

  // Cap at ±2.5 sigma so an extreme win probability + extreme raw margin
  // can't combine into a wildly unrealistic projection.
  const maxMargin = sigma * 2.5;
  const cappedMargin = Math.max(-maxMargin, Math.min(maxMargin, blendedMargin));

  // Preserve total points; redistribute around the new margin.
  const total = homeScore + awayScore;
  const newHome = (total + cappedMargin) / 2;
  const newAway = (total - cappedMargin) / 2;

  // Round to nearest 0.5 to match the spread-prediction service's rounding.
  const roundedHome = Math.round(newHome * 2) / 2;
  const roundedAway = Math.round(newAway * 2) / 2;

  // If the calibration didn't actually change the displayed integer scores,
  // skip the override so logs / behaviour stay clean.
  const applied = roundedHome !== homeScore || roundedAway !== awayScore;

  return {
    homeScore: roundedHome,
    awayScore: roundedAway,
    rawMargin,
    calibratedMargin,
    finalMargin: cappedMargin,
    applied,
  };
}
