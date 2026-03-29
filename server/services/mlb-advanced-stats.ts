import memoizee from "memoizee";
import { MLB_TEAM_ID_MAPPING } from "./mlb-stats";

const MLB_API = "https://statsapi.mlb.com/api/v1";

export interface MLBAdvancedStats {
  teamName: string;
  ops: string;
  battingAvg: string;
  runsPerGame: number;
  homeRunsPerGame: number;
  era: string;
  whip: string;
  strikeoutsPer9: string;
  walksPer9: string;
  oppBattingAvg: string;
}

async function getMLBAdvancedStatsUncached(teamName: string): Promise<MLBAdvancedStats | null> {
  const teamId = MLB_TEAM_ID_MAPPING[teamName];
  if (!teamId) {
    console.log(`[MLB-ADVANCED] No MLB Stats API ID for team: ${teamName}`);
    return null;
  }

  const season = new Date().getFullYear();

  try {
    const [hitRes, pitchRes] = await Promise.all([
      fetch(`${MLB_API}/teams/${teamId}/stats?season=${season}&stats=season&group=hitting`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(8000),
      }),
      fetch(`${MLB_API}/teams/${teamId}/stats?season=${season}&stats=season&group=pitching`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(8000),
      }),
    ]);

    if (!hitRes.ok || !pitchRes.ok) return null;

    const [hitData, pitchData] = await Promise.all([hitRes.json(), pitchRes.json()]);

    const hitting = hitData.stats?.[0]?.splits?.[0]?.stat;
    const pitching = pitchData.stats?.[0]?.splits?.[0]?.stat;

    if (!hitting || !pitching) return null;

    const gamesPlayed = hitting.gamesPlayed || 1;
    const runsPerGame = (hitting.runs || 0) / gamesPlayed;
    const hrPerGame = (hitting.homeRuns || 0) / gamesPlayed;

    return {
      teamName,
      ops: hitting.ops || '.000',
      battingAvg: hitting.avg || '.000',
      runsPerGame: Math.round(runsPerGame * 10) / 10,
      homeRunsPerGame: Math.round(hrPerGame * 100) / 100,
      era: pitching.era || '0.00',
      whip: pitching.whip || '0.00',
      strikeoutsPer9: pitching.strikeoutsPer9Inn || '0.0',
      walksPer9: pitching.walksPer9Inn || '0.0',
      oppBattingAvg: pitching.avg || '.000',
    };
  } catch (err) {
    console.error(`[MLB-ADVANCED] Error fetching stats for ${teamName}:`, err);
    return null;
  }
}

export const getMLBAdvancedStats = memoizee(getMLBAdvancedStatsUncached, {
  maxAge: 24 * 60 * 60 * 1000,
  promise: true,
  normalizer: (args) => args[0],
});
