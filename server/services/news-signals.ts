import { getTeamRawArticles, type NewsSport, type RawArticleForSignal } from './espn-news-feed';

export interface TeamNewsSignals {
  injuryArticleCount: number;
  suspensionFlag: boolean;
  lineupOutFlag: boolean;
  breakingNewsCount: number;
  positiveNewsCount: number;
  signalScore: number;
  reasons: string[];
}

const EMPTY_SIGNALS: TeamNewsSignals = {
  injuryArticleCount: 0,
  suspensionFlag: false,
  lineupOutFlag: false,
  breakingNewsCount: 0,
  positiveNewsCount: 0,
  signalScore: 0,
  reasons: [],
};

const INJURY_RX =
  /\b(injur\w*|knee|ankle|hamstring|concussion|illness|sidelined|placed on (?:the )?(?:il|injured)|day-to-day|questionable|doubtful)\b/i;
const SUSPENSION_RX = /\b(suspend\w*|ban(?:ned|s)?|ejected|red card|disciplin\w*)\b/i;
const LINEUP_OUT_RX =
  /\b(ruled out|won['’]t play|will not play|out for (?:the )?(?:game|season|match)|miss(?:es|ing) (?:the )?(?:game|match)|scratched|inactive)\b/i;
const POSITIVE_RX = /\b(returns?|cleared|activated|upgraded to (?:probable|available)|back from)\b/i;

function isBreaking(published: string | null, hours: number = 6): boolean {
  if (!published) return false;
  const ageMs = Date.now() - new Date(published).getTime();
  return ageMs >= 0 && ageMs <= hours * 60 * 60 * 1000;
}

function classify(article: RawArticleForSignal): {
  injury: boolean;
  suspension: boolean;
  lineupOut: boolean;
  positive: boolean;
} {
  const text = `${article.headline} ${article.description}`;
  return {
    injury: INJURY_RX.test(text),
    suspension: SUSPENSION_RX.test(text),
    lineupOut: LINEUP_OUT_RX.test(text),
    positive: POSITIVE_RX.test(text),
  };
}

export async function getTeamNewsSignals(
  teamName: string,
  sport: NewsSport,
): Promise<TeamNewsSignals> {
  try {
    const articles = await getTeamRawArticles(teamName, sport, 48);
    if (articles.length === 0) return { ...EMPTY_SIGNALS };

    let injuryCount = 0;
    let suspension = false;
    let lineupOut = false;
    let breakingCount = 0;
    let positive = 0;
    const reasons: string[] = [];

    for (const a of articles) {
      const c = classify(a);
      const breaking = isBreaking(a.published, 6);
      if (breaking && (c.injury || c.suspension || c.lineupOut)) {
        breakingCount++;
      }
      if (c.injury && a.hasAthleteTag) injuryCount++;
      if (c.suspension) {
        suspension = true;
        reasons.push(`suspension: ${a.headline.substring(0, 80)}`);
      }
      if (c.lineupOut) {
        lineupOut = true;
        reasons.push(`ruled out: ${a.headline.substring(0, 80)}`);
      }
      if (c.positive && a.hasAthleteTag) {
        positive++;
        reasons.push(`positive: ${a.headline.substring(0, 80)}`);
      }
    }

    let score = 0;
    if (lineupOut) score -= 2;
    if (suspension) score -= 1.5;
    if (injuryCount >= 2) score -= 1.5;
    else if (injuryCount === 1) score -= 0.75;
    if (breakingCount >= 1) score -= 0.5;
    if (positive >= 1) score += Math.min(1.5, positive * 0.75);

    score = Math.max(-5, Math.min(5, score));

    return {
      injuryArticleCount: injuryCount,
      suspensionFlag: suspension,
      lineupOutFlag: lineupOut,
      breakingNewsCount: breakingCount,
      positiveNewsCount: positive,
      signalScore: Number(score.toFixed(2)),
      reasons: reasons.slice(0, 4),
    };
  } catch (err) {
    console.warn('[NEWS-SIGNALS] Non-fatal error for', teamName, sport, err);
    return { ...EMPTY_SIGNALS };
  }
}

export function newsSignalsToReason(home: TeamNewsSignals, away: TeamNewsSignals): string | null {
  const diff = home.signalScore - away.signalScore;
  if (Math.abs(diff) < 0.5) return null;
  const favored = diff > 0 ? 'home' : 'away';
  const adverse = diff > 0 ? away : home;
  const bits: string[] = [];
  if (adverse.lineupOutFlag) bits.push('key player ruled out');
  if (adverse.suspensionFlag) bits.push('suspension');
  if (adverse.injuryArticleCount > 0) bits.push(`${adverse.injuryArticleCount} injury report(s)`);
  if (adverse.breakingNewsCount > 0) bits.push(`${adverse.breakingNewsCount} breaking item(s) <6h`);
  if (bits.length === 0) return null;
  return `News-feed signals favor ${favored} side: ${bits.join(', ')} (Δ ${diff.toFixed(1)} pts).`;
}
