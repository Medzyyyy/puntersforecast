import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowLeft,
  AlertTriangle,
  Home, Clock,
  Flame, Thermometer, Activity,
  Target, BarChart2, Percent,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { isPremiumLeague } from "@/lib/premiumLeagues";

interface TeamEloData {
  hasData: boolean;
  message?: string;
  teamId?: string;
  teamName?: string;
  league?: string;
  currentElo?: number;
  rank?: number | null;
  totalTeams?: number;
  eloChange7d?: number;
  trend?: 'rising' | 'falling' | 'stable';
  lastUpdated?: string;
}

interface TeamBPMData {
  hasData: boolean;
  message?: string;
  teamId?: string;
  teamName?: string;
  league?: string;
  offensiveRating?: number;
  defensiveRating?: number;
  netRating?: number;
  gamesPlayed?: number;
}

interface PlayerImpactData {
  hasData: boolean;
  message?: string;
  teamId?: string;
  teamName?: string;
  league?: string;
  players: Array<{
    playerName: string;
    tier: 'HIGH' | 'MEDIUM' | 'LOW';
    netRating: number;
    projectedMinutes: number;
    importanceRating: number;
    roleTag: string;
    status: string;
    injuryDescription?: string | null;
  }>;
}


interface NBAPlayerPattern {
  sportType: 'nba';
  playerName: string;
  gamesAnalyzed: number;
  isStarter: boolean;
  seasonAvg: { points: number; rebounds: number; assists: number; minutes: number };
  last10Avg: { points: number; rebounds: number; assists: number; minutes: number };
  last5AvgPts: number;
  trendDelta: number;
  trendLabel: 'HOT' | 'COLD' | 'NEUTRAL';
  homeAvgPts: number | null;
  awayAvgPts: number | null;
  b2bAvgPts: number | null;
  restedAvgPts: number | null;
  b2bGamesCount: number;
  homeGamesCount: number;
  awayGamesCount: number;
  consistencyScore: number;
  stdDevPts: number;
}

interface HockeyPlayerPattern {
  sportType: 'hockey';
  playerName: string;
  position: string;
  isGoalie: boolean;
  gamesAnalyzed: number;
  isStarter: boolean;
  seasonAvgGoals: number;
  seasonAvgAssists: number;
  seasonAvgPoints: number;
  seasonAvgShots: number;
  seasonAvgSaves: number;
  seasonAvgPlusMinus: number;
  seasonAvgMin: number;
  last10AvgGoals: number;
  last10AvgAssists: number;
  last10AvgPoints: number;
  last10AvgShots: number;
  last10AvgSaves: number;
  last10AvgPlusMinus: number;
  last10AvgMin: number;
  last5AvgPoints: number;
  trendDelta: number;
  trendLabel: 'HOT' | 'COLD' | 'NEUTRAL';
  homeAvgPts: number | null;
  awayAvgPts: number | null;
  b2bAvgPts: number | null;
  restedAvgPts: number | null;
  b2bGamesCount: number;
  homeGamesCount: number;
  awayGamesCount: number;
  shootingPct: number | null;
  avgSavesPerGame: number;
  consistencyScore: number;
}

interface SoccerPlayerPattern {
  sportType: 'soccer';
  playerName: string;
  position: string;
  isGoalkeeper: boolean;
  gamesAnalyzed: number;
  isStarter: boolean;
  seasonAvgGoals: number;
  seasonAvgAssists: number;
  seasonAvgContrib: number;
  seasonAvgShots: number;
  seasonAvgShotsOnTarget: number;
  seasonAvgSaves: number;
  seasonAvgMin: number;
  last10AvgGoals: number;
  last10AvgAssists: number;
  last10AvgShots: number;
  last10AvgShotsOnTarget: number;
  last10AvgSaves: number;
  last10AvgMin: number;
  last5AvgContrib: number;
  trendDelta: number;
  trendLabel: 'HOT' | 'COLD' | 'NEUTRAL';
  homeAvgContrib: number | null;
  awayAvgContrib: number | null;
  homeGamesCount: number;
  awayGamesCount: number;
  shotAccuracy: number | null;
  conversionRate: number | null;
  consistencyScore: number;
}

interface NFLPlayerPattern {
  sportType: 'nfl';
  playerName: string;
  position: string | null;
  primaryRole: 'pass' | 'rush' | 'rec';
  gamesAnalyzed: number;
  isStarter: boolean;
  seasonAvg: {
    passingYards: number; passingTouchdowns: number;
    rushingYards: number; rushingTouchdowns: number;
    receivingYards: number; receivingTouchdowns: number;
    receptions: number; targets: number;
  };
  last10Avg: {
    passingYards: number; passingTouchdowns: number;
    rushingYards: number; rushingTouchdowns: number;
    receivingYards: number; receivingTouchdowns: number;
    receptions: number; targets: number;
  };
  trendDelta: number;
  trendLabel: 'HOT' | 'COLD' | 'NEUTRAL';
  homeAvgYds: number | null;
  awayAvgYds: number | null;
  homeGamesCount: number;
  awayGamesCount: number;
  completionPct: number | null;
  catchPct: number | null;
  yardsPerCarry: number | null;
  seasonPrimaryYds: number;
  consistencyScore: number;
}

interface MLBPlayerPattern {
  sportType: 'mlb';
  playerName: string;
  position: string | null;
  isPitcher: boolean;
  gamesAnalyzed: number;
  isStarter: boolean;
  seasonAvg: Record<string, number>;
  last10Avg: Record<string, number>;
  trendDelta: number;
  trendLabel: 'HOT' | 'COLD' | 'NEUTRAL';
  battingAvg?: number | null;
  era?: number | null;
  whip?: number | null;
  homeAvgHits?: number | null;
  awayAvgHits?: number | null;
  homeGamesCount?: number;
  awayGamesCount?: number;
  consistencyScore: number;
}

interface AFLPlayerPattern {
  sportType: 'afl';
  playerName: string;
  position: string | null;
  gamesAnalyzed: number;
  isStarter: boolean;
  seasonAvg: { disposals: number; kicks: number; handballs: number; marks: number; goals: number; behinds: number; tackles: number };
  last10Avg: { disposals: number; kicks: number; handballs: number; marks: number; goals: number; tackles: number };
  trendDelta: number;
  trendLabel: 'HOT' | 'COLD' | 'NEUTRAL';
  homeAvgDisp: number | null;
  awayAvgDisp: number | null;
  homeGamesCount: number;
  awayGamesCount: number;
  consistencyScore: number;
}

interface NRLPlayerPattern {
  sportType: 'nrl';
  playerName: string;
  position: string | null;
  gamesAnalyzed: number;
  isStarter: boolean;
  seasonAvg: { points: number; tackles: number; runs: number; goals: number; assists: number; triesProxy: number };
  last10Avg: { points: number; tackles: number; runs: number; goals: number };
  trendDelta: number;
  trendLabel: 'HOT' | 'COLD' | 'NEUTRAL';
  homeAvgPts: number | null;
  awayAvgPts: number | null;
  homeGamesCount: number;
  awayGamesCount: number;
  consistencyScore: number;
}

type PlayerPattern = NBAPlayerPattern | HockeyPlayerPattern | SoccerPlayerPattern | NFLPlayerPattern | MLBPlayerPattern | AFLPlayerPattern | NRLPlayerPattern;

interface PlayerPatternsData {
  hasData: boolean;
  message?: string;
  teamId?: string;
  teamName?: string;
  league?: string;
  sportType?: 'nba' | 'hockey' | 'soccer' | 'nfl' | 'mlb' | 'afl' | 'nrl' | 'unsupported';
  players: PlayerPattern[];
}

interface BettingPatternsData {
  hasData: boolean;
  teamId?: string;
  teamName?: string;
  league?: string;
  message?: string;

  atsWins?: number;
  atsLosses?: number;
  atsPushes?: number;
  atsHomeWins?: number;
  atsHomeLosses?: number;
  atsAwayWins?: number;
  atsAwayLosses?: number;

  scorePredictionsTotal?: number;
  scoreValidatedCount?: number;
  scorePatternConfidence?: number | null;
  avgScoreError?: number | null;

  avgScoredHome?: number | null;
  avgScoredAway?: number | null;
  avgAllowedHome?: number | null;
  avgAllowedAway?: number | null;
  avgMarginHome?: number | null;
  avgMarginAway?: number | null;
  scoreStdDev?: number | null;

  avgScore1DayRest?: number | null;
  avgScore2_3DayRest?: number | null;
  avgScore4PlusRest?: number | null;

  avgScoreVsElite?: number | null;
  avgScoreVsStrong?: number | null;
  avgScoreVsAverage?: number | null;
  avgScoreVsWeak?: number | null;

  last10Scored?: number[];
  last10Allowed?: number[];
  last10Results?: string[];
  last5AvgScored?: number | null;

  avgScoreFullRoster?: number | null;
  avgScoreKeyOut?: number | null;
  keyPlayerAbsenceGames?: number;

  sportData?: {
    b2bWins?: number;
    b2bLosses?: number;
    b2bAvgScore?: number | null;
    pace?: number | null;
    cleanSheetsHome?: number;
    cleanSheetsAway?: number;
    bttsRate?: number | null;
    over2GoalsRate?: number | null;
    runsPerGameHome?: number | null;
    runsPerGameAway?: number | null;
    parkFactor?: number;
    ptsForHome?: number | null;
    ptsForAway?: number | null;
    isDomeTeam?: boolean;
    avgScoreHome?: number | null;
    avgScoreAway?: number | null;
    homeGames?: number;
    awayGames?: number;
    avgScoreRain?: number | null;
    avgScoreClear?: number | null;
    avgScoreWind?: number | null;
    weatherResilience?: number | null;
    weatherGamesTracked?: number;
    cdnEfgPct?: number | null;
    cdnTovPct?: number | null;
    cdnOrbPct?: number | null;
    cdnFtr?: number | null;
    cdnTsPct?: number | null;
    cdnThreePPct?: number | null;
    cdnAstTovRatio?: number | null;
    cdnPaintPtsPct?: number | null;
    cdnFastBreakPtsPct?: number | null;
    cdnSecondChancePtsPct?: number | null;
    cdnAvgPointsFor?: number | null;
    cdnAvgPointsAgainst?: number | null;
    cdnAvgNetRating?: number | null;
    cdnGamesAnalyzed?: number | null;
  };
}

interface TeamDetailData {
  team: {
    id: string;
    name: string;
    league: string;
  };
  scoringBreakdown: {
    rawNetStrength: number;
    weightedNetStrength: string;
    avgConfidence: string;
    totalSampleSize: number;
    validationCount: number;
  };
  recentMatches: Array<{
    matchId: string;
    date: string;
    opponent: string;
    wasHome: boolean;
    score: string;
    machineResult: string;
    machinePick: string;
  }>;
}

// ── Helpers ────────────────────────────────────────────────────────────────

function getMatchResult(match: TeamDetailData['recentMatches'][0]): 'W' | 'L' | 'D' | null {
  if (!match.score || match.score === '—' || match.score === '-') return null;
  const parts = match.score.split('-').map(s => parseInt(s.trim(), 10));
  if (parts.length !== 2 || isNaN(parts[0]) || isNaN(parts[1])) return null;
  const [homeScore, awayScore] = parts;
  const teamScore = match.wasHome ? homeScore : awayScore;
  const oppScore = match.wasHome ? awayScore : homeScore;
  if (teamScore > oppScore) return 'W';
  if (teamScore < oppScore) return 'L';
  return 'D';
}


// ── Stat Cell ────────────────────────────────────────────────────────────────

function StatCell({ label, value, sub, color, compact }: { label: string; value: string; sub?: string; color?: string; compact?: boolean }) {
  return (
    <div className={`flex flex-col items-center justify-center text-center ${compact ? 'p-2' : 'p-4'}`}>
      <div className="font-mono text-[9px] tracking-widest text-muted-foreground mb-0.5">{label}</div>
      <div className={`font-mono font-bold ${compact ? 'text-base' : 'text-xl'} ${color ?? 'text-foreground'}`}>{value}</div>
      {sub && <div className="font-mono text-[9px] tracking-widest text-muted-foreground mt-0.5">{sub}</div>}
    </div>
  );
}

// ── Main Component ──────────────────────────────────────────────────────────

export default function TeamDetail() {
  const [location, navigate] = useLocation();
  // URL format: /analytics/team/:league/:teamName
  const afterPrefix = location.split('/analytics/team/')[1] || '';
  const slashIdx = afterPrefix.indexOf('/');
  const league = slashIdx >= 0 ? decodeURIComponent(afterPrefix.slice(0, slashIdx)) : '';
  const teamName = slashIdx >= 0 ? decodeURIComponent(afterPrefix.slice(slashIdx + 1)) : decodeURIComponent(afterPrefix);
  const teamPath = league ? `${encodeURIComponent(league)}/${encodeURIComponent(teamName)}` : encodeURIComponent(teamName);

  const [showAllPlayers, setShowAllPlayers] = useState(false);
  const { isPremium, isAdmin, isModerator } = useAuth();
  const canAccessPremium = isPremium || isAdmin || isModerator;

  const { data: teamData, isLoading, error: teamError } = useQuery<TeamDetailData>({
    queryKey: [`/api/analytics/team/${teamPath}`],
    enabled: !!teamName,
    retry: (failureCount, error: unknown) => {
      if (error instanceof Error && error.message.startsWith('403')) return false;
      return failureCount < 2;
    },
  });

  const { data: eloData } = useQuery<TeamEloData>({
    queryKey: [`/api/analytics/team/${teamPath}/elo`],
    enabled: !!teamName,
  });

  const { data: bpmData } = useQuery<TeamBPMData>({
    queryKey: [`/api/analytics/team/${teamPath}/bpm`],
    enabled: !!teamName,
  });

  const { data: playerData } = useQuery<PlayerImpactData>({
    queryKey: [`/api/analytics/team/${teamPath}/players`],
    enabled: !!teamName,
  });

  const { data: playerPatternsData } = useQuery<PlayerPatternsData>({
    queryKey: [`/api/analytics/team/${teamPath}/player-patterns`],
    enabled: !!teamName,
  });

  const { data: bettingPatternsData } = useQuery<BettingPatternsData>({
    queryKey: [`/api/analytics/team/${teamPath}/betting-patterns`],
    enabled: !!teamName,
  });


  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="font-mono text-[10px] tracking-widest text-muted-foreground animate-pulse">
          LOADING TEAM DATA&nbsp;&nbsp;▊
        </div>
      </div>
    );
  }

  // Gate premium league teams: check before the generic "not found" since 403 means !teamData
  const isPremiumGated =
    (teamError instanceof Error && teamError.message.startsWith('403')) ||
    (teamData?.team && isPremiumLeague(teamData.team.league) && !canAccessPremium);

  if (isPremiumGated) {
    navigate('/analytics');
    return null;
  }

  if (!teamData) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="font-mono text-[10px] tracking-widest text-muted-foreground">TEAM NOT FOUND</div>
      </div>
    );
  }

  const { team, recentMatches } = teamData;

  const gradedMatches = recentMatches.filter(m => m.machineResult === 'CORRECT' || m.machineResult === 'WRONG');
  const correctCount = gradedMatches.filter(m => m.machineResult === 'CORRECT').length;
  const machineAccuracyPct = gradedMatches.length > 0 ? Math.round((correctCount / gradedMatches.length) * 100) : null;
  const last5 = recentMatches.slice(0, 5);

  const injured = playerData?.hasData
    ? playerData.players.filter(p => p.status !== 'ACTIVE' && p.status !== 'active')
    : [];

  let sectionNum = 0;
  const nextNum = () => String(++sectionNum).padStart(2, '0');

  return (
    <div className="min-h-screen bg-background overflow-x-hidden">
      <div className="max-w-7xl mx-auto w-full">

        {/* ── PAGE HEADER ────────────────────────────────── */}
        <div className="px-4 sm:px-8 pt-8 pb-6 border-b border-border">
          <Link href="/analytics">
            <button
              className="font-mono text-[10px] tracking-widest text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1.5 mb-4"
              data-testid="button-back"
            >
              <ArrowLeft className="w-3 h-3" />
              INTEL
            </button>
          </Link>
          <div className="flex items-end justify-between flex-wrap gap-4">
            <div>
              <div className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground mb-2">
                PUNTERSFORECAST · TEAM PROFILE
              </div>
              <h1
                className="font-mono font-bold text-2xl sm:text-3xl leading-none tracking-tight"
                data-testid="text-team-name"
              >
                {team.name}
              </h1>
              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-1" data-testid="text-team-league">
                {team.league}
              </div>
            </div>

            {/* Machine accuracy + form */}
            <div className="flex items-start gap-6 flex-wrap">
              {machineAccuracyPct !== null && (
                <div data-testid="stat-machine-accuracy">
                  <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">MACHINE ACCURACY</div>
                  <div className={`font-mono font-bold text-2xl ${
                    machineAccuracyPct >= 60 ? 'text-green-500' :
                    machineAccuracyPct >= 45 ? 'text-foreground' : 'text-red-500'
                  }`}>
                    {machineAccuracyPct}%
                  </div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {correctCount}/{gradedMatches.length} PICKS
                  </div>
                </div>
              )}
              {last5.length > 0 && (
                <div>
                  <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">LAST {last5.length}</div>
                  <div className="flex gap-1" data-testid="form-guide">
                    {last5.map((m, i) => {
                      const result = getMatchResult(m);
                      const color = result === 'W' ? 'bg-green-500 text-white' :
                                    result === 'L' ? 'bg-red-500 text-white' :
                                    result === 'D' ? 'bg-muted text-muted-foreground' :
                                    'bg-muted text-muted-foreground';
                      return (
                        <div
                          key={i}
                          title={`${m.wasHome ? 'vs' : '@'} ${m.opponent} ${m.score}`}
                          className={`w-7 h-7 flex items-center justify-center text-xs font-mono font-bold ${color}`}
                          data-testid={`form-block-${i}`}
                        >
                          {result ?? '?'}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="px-4 sm:px-8 py-8 space-y-10">

          {/* ── 01 ELO POWER RATING ─────────────────────── */}
          <div>
            <div className="flex items-center gap-3 mb-4">
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">{nextNum()}</span>
              <h2 className="font-mono font-bold text-xl">ELO POWER RATING</h2>
            </div>

            {!eloData?.hasData ? (
              <div className="border border-border p-6 font-mono text-xs text-muted-foreground text-center">
                {eloData?.message || "Loading Elo data..."}
              </div>
            ) : (
              <div className="border border-border">
                <div className="grid grid-cols-3 divide-x divide-border">
                  <StatCell label="CURRENT ELO" value={String(eloData.currentElo)} sub="POWER RATING" data-testid="text-current-elo" />
                  <StatCell
                    label="LEAGUE RANK"
                    value={eloData.rank ? `#${eloData.rank}` : '—'}
                    sub={eloData.rank ? `OF ${eloData.totalTeams} TEAMS` : 'PENDING'}
                    data-testid="text-league-rank"
                  />
                  <StatCell
                    label="LAST CHANGE"
                    value={`${eloData.eloChange7d && eloData.eloChange7d > 0 ? '+' : ''}${eloData.eloChange7d || 0}`}
                    sub={eloData.trend === 'rising' ? 'RISING' : eloData.trend === 'falling' ? 'FALLING' : 'STABLE'}
                    color={eloData.eloChange7d && eloData.eloChange7d > 0 ? 'text-green-500' : eloData.eloChange7d && eloData.eloChange7d < 0 ? 'text-red-500' : undefined}
                    data-testid="text-elo-change"
                  />
                </div>
                <div className="border-t border-border px-4 py-3">
                  <p className="font-mono text-[10px] tracking-wide text-muted-foreground leading-relaxed">
                    ELO adjusts after each match result, weighted by opponent strength. Average rating is 1500. Higher = stronger team.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* ── 02 BOX PLUS/MINUS ────────────────────────── */}
          <div>
            <div className="flex items-center gap-3 mb-4">
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">{nextNum()}</span>
              <h2 className="font-mono font-bold text-xl">BOX PLUS/MINUS</h2>
            </div>

            {!bpmData?.hasData ? (
              <div className="border border-border p-6 font-mono text-xs text-muted-foreground text-center">
                {bpmData?.message || "Loading BPM data..."}
              </div>
            ) : (
              <div className="border border-border">
                <div className="grid grid-cols-3 divide-x divide-border">
                  <StatCell
                    label="OFFENSIVE RATING"
                    value={bpmData.offensiveRating?.toFixed(1) ?? '—'}
                    sub="AVG PTS SCORED"
                    color="text-green-500"
                    data-testid="text-offensive-rating"
                  />
                  <StatCell
                    label="DEFENSIVE RATING"
                    value={bpmData.defensiveRating?.toFixed(1) ?? '—'}
                    sub="AVG PTS ALLOWED"
                    color="text-red-500"
                    data-testid="text-defensive-rating"
                  />
                  <StatCell
                    label="NET RATING"
                    value={`${(bpmData.netRating ?? 0) > 0 ? '+' : ''}${bpmData.netRating?.toFixed(1) ?? '0.0'}`}
                    sub={`${bpmData.gamesPlayed} GAMES`}
                    color={(bpmData.netRating ?? 0) > 0 ? 'text-green-500' : (bpmData.netRating ?? 0) < 0 ? 'text-red-500' : undefined}
                    data-testid="text-net-rating"
                  />
                </div>
                <div className="border-t border-border px-4 py-3">
                  <p className="font-mono text-[10px] tracking-wide text-muted-foreground leading-relaxed">
                    Scoring differential per game. Positive net rating = team outscores opponents on average. Directly influences AI prediction adjustments.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* ── 03 MATCH PATTERNS ────────────────────────── */}
          <div>
            <div className="flex items-center gap-3 mb-1">
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">{nextNum()}</span>
              <h2 className="font-mono font-bold text-xl">MATCH PATTERNS</h2>
            </div>
            <p className="font-mono text-[10px] tracking-wide text-muted-foreground mb-4 ml-8">
              Score patterns and betting trends computed from actual post-game results. Pattern confidence drives over/under predictions.
            </p>

            {!bettingPatternsData || !bettingPatternsData.hasData ? (
              <div className="border border-border p-6 font-mono text-xs text-muted-foreground text-center">
                {bettingPatternsData?.message ?? "Computing patterns from match history…"}
              </div>
            ) : (
              <div className="border border-border divide-y divide-border">

                {/* ── GROUP 1: Betting Signal ─────────────────── */}
                <div>
                  <div className="px-3 py-1 bg-muted/40 border-b border-border">
                    <span className="font-mono text-[9px] tracking-widest text-muted-foreground">BETTING SIGNAL</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-border">
                    <div className="flex flex-col items-center justify-center p-3 text-center" data-testid="stat-pattern-confidence">
                      <div className="font-mono text-[9px] tracking-widest text-muted-foreground mb-0.5">CONFIDENCE</div>
                      <div className={`font-mono font-bold text-lg ${
                        (bettingPatternsData.scorePatternConfidence ?? 0) >= 60 ? 'text-green-500' :
                        (bettingPatternsData.scorePatternConfidence ?? 0) >= 51 ? 'text-foreground' : 'text-red-500'
                      }`}>
                        {bettingPatternsData.scorePatternConfidence != null ? `${bettingPatternsData.scorePatternConfidence}%` : '—'}
                      </div>
                      <div className="font-mono text-[9px] tracking-widest text-muted-foreground mt-0.5">PATTERN SCORE</div>
                    </div>
                    <div className="flex flex-col items-center justify-center p-3 text-center">
                      <div className="font-mono text-[9px] tracking-widest text-muted-foreground mb-0.5">O/U SIGNAL</div>
                      <div className={`font-mono font-bold text-lg ${
                        bettingPatternsData.scorePatternConfidence != null && bettingPatternsData.scorePatternConfidence >= 51 ? 'text-green-500' : 'text-red-500'
                      }`}>
                        {bettingPatternsData.scorePatternConfidence != null
                          ? bettingPatternsData.scorePatternConfidence >= 51 ? 'OVER' : 'UNDER'
                          : '—'}
                      </div>
                      <div className="font-mono text-[9px] tracking-widest text-muted-foreground mt-0.5">PREDICTED CALL</div>
                    </div>
                    <div className="flex flex-col items-center justify-center p-3 text-center" data-testid="stat-ats-record">
                      <div className="font-mono text-[9px] tracking-widest text-muted-foreground mb-0.5">ATS RECORD</div>
                      <div className="font-mono font-bold text-lg">
                        {(bettingPatternsData.atsWins ?? 0) + (bettingPatternsData.atsLosses ?? 0) > 0
                          ? `${bettingPatternsData.atsWins}W-${bettingPatternsData.atsLosses}L`
                          : '—'}
                      </div>
                      <div className="font-mono text-[9px] tracking-widest text-muted-foreground mt-0.5">
                        {bettingPatternsData.atsPushes ? `${bettingPatternsData.atsPushes} PUSH` : 'VS SPREAD'}
                      </div>
                    </div>
                    <div className="flex flex-col items-center justify-center p-3 text-center" data-testid="stat-score-error">
                      <div className="font-mono text-[9px] tracking-widest text-muted-foreground mb-0.5">SCORE ERROR</div>
                      <div className="font-mono font-bold text-lg">
                        {bettingPatternsData.avgScoreError != null ? `±${bettingPatternsData.avgScoreError}` : '—'}
                      </div>
                      <div className="font-mono text-[9px] tracking-widest text-muted-foreground mt-0.5">
                        {bettingPatternsData.scorePredictionsTotal ? `${bettingPatternsData.scorePredictionsTotal} GRADED` : 'AVG ERROR'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* ── GROUP 2: Home vs Away ───────────────────── */}
                {((bettingPatternsData.atsHomeWins ?? 0) + (bettingPatternsData.atsHomeLosses ?? 0) > 0 ||
                  bettingPatternsData.avgScoredHome != null) && (
                  <div>
                    <div className="px-3 py-1 bg-muted/40 border-b border-border">
                      <span className="font-mono text-[9px] tracking-widest text-muted-foreground">HOME vs AWAY</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-border">
                      <div className="flex flex-col items-center justify-center p-3 text-center" data-testid="stat-home-ats">
                        <div className="font-mono text-[9px] tracking-widest text-muted-foreground mb-0.5">HOME ATS</div>
                        <div className="font-mono font-bold text-lg">
                          {(bettingPatternsData.atsHomeWins ?? 0) + (bettingPatternsData.atsHomeLosses ?? 0) > 0
                            ? `${bettingPatternsData.atsHomeWins}W-${bettingPatternsData.atsHomeLosses}L`
                            : '—'}
                        </div>
                        <div className="font-mono text-[9px] text-muted-foreground mt-0.5">
                          {(bettingPatternsData.atsHomeWins ?? 0) + (bettingPatternsData.atsHomeLosses ?? 0) > 0
                            ? `${Math.round(((bettingPatternsData.atsHomeWins ?? 0) / ((bettingPatternsData.atsHomeWins ?? 0) + (bettingPatternsData.atsHomeLosses ?? 1))) * 100)}% COVER`
                            : 'NO DATA'}
                        </div>
                      </div>
                      <div className="flex flex-col items-center justify-center p-3 text-center" data-testid="stat-away-ats">
                        <div className="font-mono text-[9px] tracking-widest text-muted-foreground mb-0.5">AWAY ATS</div>
                        <div className="font-mono font-bold text-lg">
                          {(bettingPatternsData.atsAwayWins ?? 0) + (bettingPatternsData.atsAwayLosses ?? 0) > 0
                            ? `${bettingPatternsData.atsAwayWins}W-${bettingPatternsData.atsAwayLosses}L`
                            : '—'}
                        </div>
                        <div className="font-mono text-[9px] text-muted-foreground mt-0.5">
                          {(bettingPatternsData.atsAwayWins ?? 0) + (bettingPatternsData.atsAwayLosses ?? 0) > 0
                            ? `${Math.round(((bettingPatternsData.atsAwayWins ?? 0) / ((bettingPatternsData.atsAwayWins ?? 0) + (bettingPatternsData.atsAwayLosses ?? 1))) * 100)}% COVER`
                            : 'NO DATA'}
                        </div>
                      </div>
                      <StatCell compact label="AVG SCORED (H)"
                        value={bettingPatternsData.avgScoredHome?.toFixed(1) ?? '—'}
                        sub={`ALLOWED ${bettingPatternsData.avgAllowedHome?.toFixed(1) ?? '—'}`}
                      />
                      <StatCell compact label="AVG SCORED (A)"
                        value={bettingPatternsData.avgScoredAway?.toFixed(1) ?? '—'}
                        sub={`ALLOWED ${bettingPatternsData.avgAllowedAway?.toFixed(1) ?? '—'}`}
                      />
                    </div>
                    {bettingPatternsData.avgMarginHome != null && (
                      <div className="grid grid-cols-2 divide-x divide-border border-t border-border">
                        <StatCell compact label="HOME MARGIN"
                          value={`${bettingPatternsData.avgMarginHome > 0 ? '+' : ''}${bettingPatternsData.avgMarginHome.toFixed(1)}`}
                          sub="AVG POINT DIFF"
                          color={bettingPatternsData.avgMarginHome > 0 ? 'text-green-500' : 'text-red-500'}
                        />
                        <StatCell compact label="AWAY MARGIN"
                          value={bettingPatternsData.avgMarginAway != null
                            ? `${bettingPatternsData.avgMarginAway > 0 ? '+' : ''}${bettingPatternsData.avgMarginAway.toFixed(1)}`
                            : '—'}
                          sub="AVG POINT DIFF"
                          color={bettingPatternsData.avgMarginAway != null
                            ? bettingPatternsData.avgMarginAway > 0 ? 'text-green-500' : 'text-red-500'
                            : undefined}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* ── GROUP 3: Situational ────────────────────── */}
                {(bettingPatternsData.avgScore1DayRest != null || bettingPatternsData.avgScoreFullRoster != null) && (
                  <div>
                    <div className="px-3 py-1 bg-muted/40 border-b border-border">
                      <span className="font-mono text-[9px] tracking-widest text-muted-foreground">SITUATIONAL</span>
                    </div>
                    {bettingPatternsData.avgScore1DayRest != null && (
                      <div className="grid grid-cols-3 divide-x divide-border border-b border-border">
                        <StatCell compact label="BACK-TO-BACK" value={bettingPatternsData.avgScore1DayRest.toFixed(1)} sub="1-DAY REST" color="text-red-500" />
                        <StatCell compact label="2-3 DAY REST" value={bettingPatternsData.avgScore2_3DayRest?.toFixed(1) ?? '—'} sub="AVG SCORED" />
                        <StatCell compact label="FRESH (4+ DAYS)" value={bettingPatternsData.avgScore4PlusRest?.toFixed(1) ?? '—'} sub="AVG SCORED" color="text-green-500" />
                      </div>
                    )}
                    {bettingPatternsData.avgScoreFullRoster != null && (
                      <div className="grid grid-cols-2 divide-x divide-border">
                        <StatCell compact label="FULL ROSTER" value={bettingPatternsData.avgScoreFullRoster.toFixed(1)} sub="NO KEY ABSENCES" color="text-green-500" />
                        <StatCell compact label="KEY PLAYER OUT" value={bettingPatternsData.avgScoreKeyOut?.toFixed(1) ?? '—'} sub={`${bettingPatternsData.keyPlayerAbsenceGames ?? 0} GAMES`} color="text-red-500" />
                      </div>
                    )}
                  </div>
                )}

                {/* ── GROUP 4: Opponent Tier ──────────────────── */}
                {bettingPatternsData.avgScoreVsElite != null && (
                  <div>
                    <div className="px-3 py-1 bg-muted/40 border-b border-border">
                      <span className="font-mono text-[9px] tracking-widest text-muted-foreground">BY OPPONENT TIER</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-border">
                      <StatCell compact label="VS ELITE" value={bettingPatternsData.avgScoreVsElite.toFixed(1)} sub="ELO 1650+" color="text-red-500" />
                      <StatCell compact label="VS STRONG" value={bettingPatternsData.avgScoreVsStrong?.toFixed(1) ?? '—'} sub="1500-1649" />
                      <StatCell compact label="VS AVERAGE" value={bettingPatternsData.avgScoreVsAverage?.toFixed(1) ?? '—'} sub="1350-1499" />
                      <StatCell compact label="VS WEAK" value={bettingPatternsData.avgScoreVsWeak?.toFixed(1) ?? '—'} sub="ELO < 1350" color="text-green-500" />
                    </div>
                  </div>
                )}

                {/* ── GROUP 5: Sport-Specific ─────────────────── */}
                {bettingPatternsData.sportData && (
                  <div>
                    <div className="px-3 py-1 bg-muted/40 border-b border-border">
                      <span className="font-mono text-[9px] tracking-widest text-muted-foreground">
                        {bettingPatternsData.league} SPECIFICS
                      </span>
                    </div>
                    {bettingPatternsData.league === 'NBA' && (
                      <div className="grid grid-cols-3 divide-x divide-border">
                        <StatCell compact label="B2B RECORD" value={`${bettingPatternsData.sportData.b2bWins ?? 0}W-${bettingPatternsData.sportData.b2bLosses ?? 0}L`} sub="BACK-TO-BACK" />
                        <StatCell compact label="B2B AVG PTS" value={bettingPatternsData.sportData.b2bAvgScore?.toFixed(1) ?? '—'} sub="IN B2B GAMES" color="text-red-500" />
                        <StatCell compact label="PACE" value={bettingPatternsData.sportData.pace?.toFixed(0) ?? '—'} sub="POSS/GAME" />
                      </div>
                    )}
                    {['EPL'].includes(bettingPatternsData.league ?? '') && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-border">
                        <StatCell compact label="CLEAN SHEETS (H)" value={String(bettingPatternsData.sportData.cleanSheetsHome ?? '—')} sub="HOME GAMES" />
                        <StatCell compact label="CLEAN SHEETS (A)" value={String(bettingPatternsData.sportData.cleanSheetsAway ?? '—')} sub="AWAY GAMES" />
                        <StatCell compact label="BTTS RATE" value={bettingPatternsData.sportData.bttsRate != null ? `${bettingPatternsData.sportData.bttsRate}%` : '—'} sub="BOTH SCORE" />
                        <StatCell compact label="OVER 2 GOALS" value={bettingPatternsData.sportData.over2GoalsRate != null ? `${bettingPatternsData.sportData.over2GoalsRate}%` : '—'} sub="MATCH RATE" />
                      </div>
                    )}
                    {bettingPatternsData.league === 'NHL' && (
                      <div className="grid grid-cols-3 divide-x divide-border">
                        <StatCell compact label="B2B RECORD" value={`${bettingPatternsData.sportData.b2bWins ?? 0}W-${bettingPatternsData.sportData.b2bLosses ?? 0}L`} sub="BACK-TO-BACK" />
                        <StatCell compact label="B2B AVG GOALS" value={bettingPatternsData.sportData.b2bAvgScore?.toFixed(2) ?? '—'} sub="IN B2B GAMES" color="text-red-500" />
                        <StatCell compact label="GOALS/GAME" value={bettingPatternsData.avgScoredHome != null && bettingPatternsData.avgScoredAway != null
                          ? (((bettingPatternsData.avgScoredHome ?? 0) + (bettingPatternsData.avgScoredAway ?? 0)) / 2).toFixed(2)
                          : '—'} sub="SEASON AVG" />
                      </div>
                    )}
                    {bettingPatternsData.league === 'MLB' && (
                      <div className="grid grid-cols-3 divide-x divide-border">
                        <StatCell compact label="RUNS/GAME (H)" value={bettingPatternsData.sportData.runsPerGameHome?.toFixed(1) ?? '—'} sub="HOME AVG" />
                        <StatCell compact label="RUNS/GAME (A)" value={bettingPatternsData.sportData.runsPerGameAway?.toFixed(1) ?? '—'} sub="AWAY AVG" />
                        <StatCell compact label="PARK FACTOR"
                          value={bettingPatternsData.sportData.parkFactor?.toFixed(2) ?? '1.00'}
                          sub={bettingPatternsData.sportData.parkFactor != null && bettingPatternsData.sportData.parkFactor > 1 ? "HITTER-FRIENDLY" : "PITCHER-FRIENDLY"}
                          color={bettingPatternsData.sportData.parkFactor != null && bettingPatternsData.sportData.parkFactor > 1.05 ? 'text-green-500' : bettingPatternsData.sportData.parkFactor != null && bettingPatternsData.sportData.parkFactor < 0.95 ? 'text-red-500' : undefined}
                        />
                      </div>
                    )}
                    {bettingPatternsData.league === 'NFL' && (
                      <div className="grid grid-cols-3 divide-x divide-border">
                        <StatCell compact label="PTS/GAME (H)" value={bettingPatternsData.sportData.ptsForHome?.toFixed(1) ?? '—'} sub="HOME AVG" />
                        <StatCell compact label="PTS/GAME (A)" value={bettingPatternsData.sportData.ptsForAway?.toFixed(1) ?? '—'} sub="AWAY AVG" />
                        <StatCell compact label="VENUE TYPE"
                          value={bettingPatternsData.sportData.isDomeTeam ? 'DOME' : 'OUTDOOR'}
                          sub={bettingPatternsData.sportData.isDomeTeam ? 'INDOOR' : 'WEATHER AFFECTS'}
                        />
                      </div>
                    )}
                    {bettingPatternsData.league === 'AFL' && bettingPatternsData.sportData && (
                      <div className="grid grid-cols-2 divide-x divide-border">
                        <StatCell compact label="AVG SCORE (H)" value={bettingPatternsData.sportData.avgScoreHome?.toFixed(1) ?? bettingPatternsData.avgScoredHome?.toFixed(1) ?? '—'} sub="HOME GAMES" />
                        <StatCell compact label="AVG SCORE (A)" value={bettingPatternsData.sportData.avgScoreAway?.toFixed(1) ?? bettingPatternsData.avgScoredAway?.toFixed(1) ?? '—'} sub="AWAY GAMES" />
                      </div>
                    )}
                  </div>
                )}

                {/* ── GROUP 6: Weather ────────────────────────── */}
                {bettingPatternsData.league !== 'NBA' &&
                  bettingPatternsData.sportData &&
                  (bettingPatternsData.sportData.avgScoreRain != null || bettingPatternsData.sportData.avgScoreClear != null) && (
                  <div>
                    <div className="px-3 py-1 bg-muted/40 border-b border-border">
                      <span className="font-mono text-[9px] tracking-widest text-muted-foreground">WEATHER PERFORMANCE</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-border">
                      <StatCell compact label="CLEAR WEATHER" value={bettingPatternsData.sportData.avgScoreClear?.toFixed(1) ?? '—'} sub="AVG SCORED" color="text-green-500" />
                      <StatCell compact label="RAIN / WET" value={bettingPatternsData.sportData.avgScoreRain?.toFixed(1) ?? '—'} sub="AVG SCORED" color="text-red-500" />
                      <StatCell compact label="STRONG WIND" value={bettingPatternsData.sportData.avgScoreWind?.toFixed(1) ?? '—'} sub="25+ KPH" />
                      <StatCell compact label="RESILIENCE"
                        value={bettingPatternsData.sportData.weatherResilience != null ? bettingPatternsData.sportData.weatherResilience.toFixed(2) : '—'}
                        sub={bettingPatternsData.sportData.weatherResilience != null
                          ? bettingPatternsData.sportData.weatherResilience >= 1.0 ? 'RAIN RESISTANT' : 'RAIN SENSITIVE'
                          : 'RAIN/CLEAR RATIO'}
                        color={bettingPatternsData.sportData.weatherResilience != null
                          ? bettingPatternsData.sportData.weatherResilience >= 1.0 ? 'text-green-500' : 'text-red-500'
                          : undefined}
                      />
                    </div>
                  </div>
                )}

                {/* ── GROUP 7: Form Strip ─────────────────────── */}
                {bettingPatternsData.last10Results && bettingPatternsData.last10Results.length > 0 && (
                  <div className="px-3 py-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-mono text-[9px] tracking-widest text-muted-foreground">
                        LAST {bettingPatternsData.last10Results.length} GAMES
                      </span>
                      {bettingPatternsData.last5AvgScored != null && (
                        <span className="font-mono text-[9px] text-muted-foreground">
                          L5 AVG: <span className="text-foreground font-bold">{bettingPatternsData.last5AvgScored.toFixed(1)}</span>
                        </span>
                      )}
                    </div>
                    <div className="flex items-end gap-1 flex-wrap">
                      {bettingPatternsData.last10Results.map((result, i) => {
                        const scored = bettingPatternsData.last10Scored?.[i];
                        const allowed = bettingPatternsData.last10Allowed?.[i];
                        const color =
                          result === 'W' ? 'bg-green-500 text-white' :
                          result === 'L' ? 'bg-red-500 text-white' :
                          'bg-muted text-muted-foreground';
                        return (
                          <div key={i} className="flex flex-col items-center gap-0.5">
                            <div className="font-mono text-[9px] text-muted-foreground leading-none">
                              {scored != null ? scored.toFixed(0) : '·'}
                            </div>
                            <div
                              className={`w-6 h-6 flex items-center justify-center text-[10px] font-mono font-bold ${color}`}
                              title={`${result} · ${scored ?? '?'} scored · ${allowed ?? '?'} allowed`}
                              data-testid={`pattern-form-${i}`}
                            >
                              {result}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Footer */}
                <div className="px-3 py-2">
                  <p className="font-mono text-[9px] tracking-wide text-muted-foreground leading-relaxed">
                    Confidence = % of score predictions within accuracy threshold. ≥51% → OVER · &lt;51% → UNDER. Refreshed daily 4:30 AM UTC.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* ── 04 PLAYER IMPACT ─────────────────────────── */}
          <div>
            <div className="flex items-center gap-3 mb-4">
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">{nextNum()}</span>
              <h2 className="font-mono font-bold text-xl">PLAYER IMPACT</h2>
            </div>

            {injured.length > 0 && (
              <div className="mb-3 border border-red-500/50 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                  <span className="font-mono text-[10px] tracking-widest font-bold text-red-500">CURRENT INJURY REPORT</span>
                </div>
                <div className="space-y-1">
                  {injured.map((p, i) => (
                    <div key={i} className="flex items-center justify-between font-mono text-xs">
                      <span className="font-bold truncate">{p.playerName}</span>
                      <div className="flex items-center gap-2 shrink-0 ml-2">
                        {p.importanceRating >= 7 && (
                          <span className="font-mono text-[10px] text-red-400">{p.importanceRating}/10 importance</span>
                        )}
                        <Badge variant="destructive" className="font-mono text-[10px]">{p.status}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="font-mono text-[10px] text-muted-foreground mt-2">
                  The Machine adjusts win probability and projected scores for these absences.
                </p>
              </div>
            )}

            {!playerData?.hasData ? (
              <div className="border border-border p-6 font-mono text-xs text-muted-foreground text-center">
                {playerData?.message || "Loading player data..."}
              </div>
            ) : (
              <div className="border border-border">
                {(showAllPlayers ? playerData.players : playerData.players.slice(0, 5)).map((player, idx) => {
                  const isInjured = player.status !== 'ACTIVE' && player.status !== 'active';
                  const visiblePlayers = showAllPlayers ? playerData.players : playerData.players.slice(0, 5);
                  const isLast = idx === visiblePlayers.length - 1 && (showAllPlayers || playerData.players.length <= 5);
                  return (
                    <div
                      key={`${player.playerName}-${idx}`}
                      className={`flex items-center justify-between px-4 py-3 ${isLast ? '' : 'border-b border-border'} ${isInjured ? 'opacity-60' : ''}`}
                      data-testid={`player-impact-${idx}`}
                    >
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div
                          className={`w-7 h-7 shrink-0 flex items-center justify-center border font-mono font-bold text-xs ${
                            (player.importanceRating ?? 5) >= 8 ? 'border-green-500 text-green-500' :
                            (player.importanceRating ?? 5) >= 6 ? 'border-foreground text-foreground' :
                            'border-border text-muted-foreground'
                          }`}
                          data-testid={`player-importance-${idx}`}
                        >
                          {player.importanceRating ?? '?'}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-sm truncate" data-testid={`player-name-${idx}`}>
                              {player.playerName}
                            </span>
                            {isInjured && (
                              <Badge variant="destructive" className="font-mono text-[10px] shrink-0">{player.status}</Badge>
                            )}
                          </div>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {player.roleTag} · {player.projectedMinutes.toFixed(0)} MIN
                            {player.injuryDescription && <span className="text-red-400"> · {player.injuryDescription}</span>}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 shrink-0">
                        <div className="text-right">
                          <div className="font-mono text-[10px] tracking-widest text-muted-foreground">IMPORTANCE</div>
                          <div className={`font-mono font-bold text-sm ${
                            (player.importanceRating ?? 5) >= 8 ? 'text-green-500' :
                            (player.importanceRating ?? 5) >= 6 ? 'text-foreground' :
                            'text-muted-foreground'
                          }`}>
                            {player.importanceRating ?? '—'}/10
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono text-[10px] tracking-widest text-muted-foreground">NET/100</div>
                          <div className={`font-mono font-bold text-sm ${
                            player.netRating > 0 ? 'text-green-500' :
                            player.netRating < 0 ? 'text-red-500' : 'text-muted-foreground'
                          }`} data-testid={`player-net-${idx}`}>
                            {player.netRating > 0 ? '+' : ''}{player.netRating.toFixed(1)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {playerData.players.length > 5 && (
                  <div className="border-t border-border px-4 py-3 flex items-center justify-between gap-4">
                    <p className="font-mono text-[10px] tracking-wide text-muted-foreground leading-relaxed">
                      Importance (1–10): 8+ franchise player · 6–7 key starter · 4–5 rotation · 1–3 bench. Injured players rated 7+ trigger automatic adjustments.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="font-mono text-xs shrink-0"
                      onClick={() => setShowAllPlayers(v => !v)}
                      data-testid="button-toggle-all-players"
                    >
                      {showAllPlayers ? 'Show Less' : `Show All ${playerData.players.length}`}
                    </Button>
                  </div>
                )}
                {playerData.players.length <= 5 && (
                  <div className="border-t border-border px-4 py-3">
                    <p className="font-mono text-[10px] tracking-wide text-muted-foreground leading-relaxed">
                      Importance (1–10): 8+ franchise player · 6–7 key starter · 4–5 rotation · 1–3 bench. Injured players rated 7+ trigger automatic adjustments.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── 04 PLAYER PATTERNS (NBA, NHL, Soccer) ────── */}
          {playerPatternsData && playerPatternsData.sportType !== 'unsupported' && (
            <div>
              <div className="flex items-center gap-3 mb-1">
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">{nextNum()}</span>
                <h2 className="font-mono font-bold text-xl">PLAYER PATTERNS</h2>
              </div>
              <p className="font-mono text-[10px] tracking-wide text-muted-foreground mb-4 ml-8">
                {playerPatternsData.sportType === 'nba'
                  ? 'Statistical tendencies from historical box scores — last 10 games, situational splits, recent form.'
                  : playerPatternsData.sportType === 'hockey'
                  ? 'Goals, assists, shots, save% proxy, plus/minus and B2B fatigue effects from historical game data.'
                  : playerPatternsData.sportType === 'soccer'
                  ? 'Goal contributions, shot accuracy, conversion rates and home/away splits from historical match data.'
                  : playerPatternsData.sportType === 'nfl'
                  ? 'Passing, rushing and receiving yards by role, completion / catch rates, plus recent-form trend.'
                  : playerPatternsData.sportType === 'mlb'
                  ? 'Batting averages, home runs, RBI for hitters; ERA, WHIP and strikeouts for pitchers — from historical box scores.'
                  : playerPatternsData.sportType === 'afl'
                  ? 'Disposals, kicks, marks, goals and tackles per match plus home/away splits from historical AFL game data.'
                  : 'Points, tackles, runs and goals per match plus home/away splits from historical NRL game data.'}
              </p>

              {!playerPatternsData.hasData ? (
                <div className="border border-border p-6 font-mono text-xs text-muted-foreground text-center">
                  {playerPatternsData.message || "No player pattern data available yet."}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {playerPatternsData.players.map((player, idx) => {
                    const trendColor = player.trendLabel === 'HOT' ? 'text-foreground' : 'text-muted-foreground';
                    const TrendIcon = player.trendLabel === 'HOT' ? Flame : player.trendLabel === 'COLD' ? Thermometer : Activity;

                    const ConsistencyBar = ({ score }: { score: number }) => (
                      <div>
                        <div className="flex items-center justify-between font-mono text-xs mb-1">
                          <span className="text-muted-foreground">CONSISTENCY</span>
                          <span className={`font-bold ${score >= 70 ? 'text-green-500' : score >= 45 ? 'text-foreground' : 'text-red-500'}`}
                            data-testid={`player-consistency-${idx}`}>
                            {score}/100
                          </span>
                        </div>
                        <div className="h-1 w-full bg-muted overflow-hidden">
                          <div className={`h-full ${score >= 70 ? 'bg-green-500' : score >= 45 ? 'bg-foreground' : 'bg-red-500'}`}
                            style={{ width: `${score}%` }} />
                        </div>
                      </div>
                    );

                    // ── NBA card ──────────────────────────────────────────
                    if (player.sportType === 'nba') {
                      const homeVsAwayDiff = player.homeAvgPts !== null && player.awayAvgPts !== null
                        ? player.homeAvgPts - player.awayAvgPts : null;
                      const b2bVsRestedDiff = player.b2bAvgPts !== null && player.restedAvgPts !== null
                        ? player.b2bAvgPts - player.restedAvgPts : null;

                      return (
                        <div key={player.playerName} className="border border-border p-4 space-y-3" data-testid={`player-pattern-${idx}`}>
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div>
                              <div className="font-mono font-bold text-sm" data-testid={`player-pattern-name-${idx}`}>{player.playerName}</div>
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-0.5">
                                {player.isStarter ? 'STARTER' : 'BENCH'} · {player.gamesAnalyzed}G
                              </div>
                            </div>
                            <div className={`flex items-center gap-1 font-mono font-bold text-xs ${trendColor}`} data-testid={`player-pattern-trend-${idx}`}>
                              <TrendIcon className="w-3.5 h-3.5" />
                              {player.trendLabel}
                              {player.trendDelta !== 0 && (
                                <span className="text-xs">({player.trendDelta > 0 ? '+' : ''}{player.trendDelta} pts)</span>
                              )}
                            </div>
                          </div>
                          <div>
                            <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1.5">LAST 10 AVG</div>
                            <div className="grid grid-cols-4 divide-x divide-border border border-border">
                              {[
                                { label: 'PTS', value: player.last10Avg.points },
                                { label: 'REB', value: player.last10Avg.rebounds },
                                { label: 'AST', value: player.last10Avg.assists },
                                { label: 'MIN', value: player.last10Avg.minutes },
                              ].map(stat => (
                                <div key={stat.label} className="p-1.5 text-center">
                                  <div className="font-mono font-bold text-sm">{stat.value}</div>
                                  <div className="font-mono text-[10px] text-muted-foreground">{stat.label}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <div className="font-mono text-[10px] tracking-widest text-muted-foreground">SPLITS (PTS)</div>
                            {player.homeAvgPts !== null && player.awayAvgPts !== null && (
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground"><Home className="w-3 h-3" /> HOME/AWAY</span>
                                <span className="flex items-center gap-2">
                                  <span className="font-bold">{player.homeAvgPts}</span>
                                  <span className="text-muted-foreground">/</span>
                                  <span className="font-bold">{player.awayAvgPts}</span>
                                  {homeVsAwayDiff !== null && Math.abs(homeVsAwayDiff) >= 1.5 && (
                                    <span className={homeVsAwayDiff > 0 ? 'text-green-500' : 'text-red-500'}>
                                      ({homeVsAwayDiff > 0 ? '+' : ''}{homeVsAwayDiff.toFixed(1)})
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}
                            {player.b2bGamesCount >= 1 && player.restedAvgPts !== null && (
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground"><Clock className="w-3 h-3" /> B2B/RESTED</span>
                                <span className="flex items-center gap-2">
                                  <span className={`font-bold ${player.b2bAvgPts !== null && player.b2bAvgPts < (player.restedAvgPts ?? 0) - 2 ? 'text-red-500' : ''}`}>
                                    {player.b2bAvgPts ?? '—'}
                                  </span>
                                  <span className="text-muted-foreground">/</span>
                                  <span className="font-bold">{player.restedAvgPts}</span>
                                  {b2bVsRestedDiff !== null && Math.abs(b2bVsRestedDiff) >= 1.5 && (
                                    <span className={b2bVsRestedDiff > 0 ? 'text-green-500' : 'text-red-500'}>
                                      ({b2bVsRestedDiff > 0 ? '+' : ''}{b2bVsRestedDiff.toFixed(1)})
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}
                          </div>
                          <ConsistencyBar score={player.consistencyScore} />
                        </div>
                      );
                    }

                    // ── NHL card ──────────────────────────────────────────
                    if (player.sportType === 'hockey') {
                      const homeVsAwayDiff = player.homeAvgPts !== null && player.awayAvgPts !== null
                        ? player.homeAvgPts - player.awayAvgPts : null;
                      const b2bVsRestedDiff = player.b2bAvgPts !== null && player.restedAvgPts !== null
                        ? player.b2bAvgPts - player.restedAvgPts : null;

                      return (
                        <div key={player.playerName} className="border border-border p-4 space-y-3" data-testid={`player-pattern-${idx}`}>
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div>
                              <div className="font-mono font-bold text-sm" data-testid={`player-pattern-name-${idx}`}>{player.playerName}</div>
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-0.5">
                                {player.isGoalie ? 'GOALIE' : player.position || (player.isStarter ? 'STARTER' : 'BENCH')} · {player.gamesAnalyzed}G
                              </div>
                            </div>
                            <div className={`flex items-center gap-1 font-mono font-bold text-xs ${trendColor}`} data-testid={`player-pattern-trend-${idx}`}>
                              <TrendIcon className="w-3.5 h-3.5" />
                              {player.trendLabel}
                              {player.trendDelta !== 0 && (
                                <span className="text-xs">({player.trendDelta > 0 ? '+' : ''}{player.trendDelta} pts)</span>
                              )}
                            </div>
                          </div>

                          {player.isGoalie ? (
                            <div>
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1.5">LAST 10 AVG</div>
                              <div className="grid grid-cols-3 divide-x divide-border border border-border">
                                {[
                                  { label: 'SV/G', value: player.last10AvgSaves.toFixed(1) },
                                  { label: '+/-', value: player.last10AvgPlusMinus > 0 ? `+${player.last10AvgPlusMinus.toFixed(1)}` : player.last10AvgPlusMinus.toFixed(1) },
                                  { label: 'MIN', value: player.last10AvgMin.toFixed(0) },
                                ].map(stat => (
                                  <div key={stat.label} className="p-1.5 text-center">
                                    <div className="font-mono font-bold text-sm">{stat.value}</div>
                                    <div className="font-mono text-[10px] text-muted-foreground">{stat.label}</div>
                                  </div>
                                ))}
                              </div>
                              <div className="mt-2 font-mono text-[10px] text-muted-foreground">
                                Season avg: <span className="text-foreground font-bold">{player.seasonAvgSaves.toFixed(1)}</span> saves/game
                              </div>
                            </div>
                          ) : (
                            <div>
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1.5">LAST 10 AVG</div>
                              <div className="grid grid-cols-4 divide-x divide-border border border-border">
                                {[
                                  { label: 'G', value: player.last10AvgGoals.toFixed(2) },
                                  { label: 'A', value: player.last10AvgAssists.toFixed(2) },
                                  { label: 'SOG', value: player.last10AvgShots.toFixed(1) },
                                  { label: '+/-', value: player.last10AvgPlusMinus > 0 ? `+${player.last10AvgPlusMinus.toFixed(1)}` : player.last10AvgPlusMinus.toFixed(1) },
                                ].map(stat => (
                                  <div key={stat.label} className="p-1.5 text-center">
                                    <div className="font-mono font-bold text-sm">{stat.value}</div>
                                    <div className="font-mono text-[10px] text-muted-foreground">{stat.label}</div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="space-y-1.5">
                            <div className="font-mono text-[10px] tracking-widest text-muted-foreground">
                              {player.isGoalie ? 'GOALIE SPLITS' : 'SKATER SPLITS (PTS)'}
                            </div>
                            {player.homeAvgPts !== null && player.awayAvgPts !== null && (
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground"><Home className="w-3 h-3" /> HOME/AWAY</span>
                                <span className="flex items-center gap-2">
                                  <span className="font-bold">{player.homeAvgPts}</span>
                                  <span className="text-muted-foreground">/</span>
                                  <span className="font-bold">{player.awayAvgPts}</span>
                                  {homeVsAwayDiff !== null && Math.abs(homeVsAwayDiff) >= 0.3 && (
                                    <span className={homeVsAwayDiff > 0 ? 'text-green-500' : 'text-red-500'}>
                                      ({homeVsAwayDiff > 0 ? '+' : ''}{homeVsAwayDiff.toFixed(2)})
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}
                            {player.b2bGamesCount >= 1 && player.restedAvgPts !== null && (
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground"><Clock className="w-3 h-3" /> B2B/RESTED</span>
                                <span className="flex items-center gap-2">
                                  <span className={`font-bold ${player.b2bAvgPts !== null && b2bVsRestedDiff !== null && b2bVsRestedDiff < -0.3 ? 'text-red-500' : ''}`}>
                                    {player.b2bAvgPts ?? '—'}
                                  </span>
                                  <span className="text-muted-foreground">/</span>
                                  <span className="font-bold">{player.restedAvgPts}</span>
                                  {b2bVsRestedDiff !== null && Math.abs(b2bVsRestedDiff) >= 0.3 && (
                                    <span className={b2bVsRestedDiff > 0 ? 'text-green-500' : 'text-red-500'}>
                                      ({b2bVsRestedDiff > 0 ? '+' : ''}{b2bVsRestedDiff.toFixed(2)})
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}
                            {!player.isGoalie && player.shootingPct !== null && (
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground"><Target className="w-3 h-3" /> SHOOT%</span>
                                <span className="font-bold">{player.shootingPct}%</span>
                              </div>
                            )}
                          </div>
                          <ConsistencyBar score={player.consistencyScore} />
                        </div>
                      );
                    }

                    // ── Soccer card ───────────────────────────────────────
                    if (player.sportType === 'soccer') {
                      const homeVsAwayDiff = player.homeAvgContrib !== null && player.awayAvgContrib !== null
                        ? player.homeAvgContrib - player.awayAvgContrib : null;

                      return (
                        <div key={player.playerName} className="border border-border p-4 space-y-3" data-testid={`player-pattern-${idx}`}>
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div>
                              <div className="font-mono font-bold text-sm" data-testid={`player-pattern-name-${idx}`}>{player.playerName}</div>
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-0.5">
                                {player.isGoalkeeper ? 'GOALKEEPER' : player.position || (player.isStarter ? 'STARTER' : 'BENCH')} · {player.gamesAnalyzed}G
                              </div>
                            </div>
                            <div className={`flex items-center gap-1 font-mono font-bold text-xs ${trendColor}`} data-testid={`player-pattern-trend-${idx}`}>
                              <TrendIcon className="w-3.5 h-3.5" />
                              {player.trendLabel}
                              {player.trendDelta !== 0 && (
                                <span className="text-xs">({player.trendDelta > 0 ? '+' : ''}{player.trendDelta})</span>
                              )}
                            </div>
                          </div>

                          {player.isGoalkeeper ? (
                            <div>
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1.5">LAST 10 AVG</div>
                              <div className="grid grid-cols-3 divide-x divide-border border border-border">
                                {[
                                  { label: 'SV/G', value: player.last10AvgSaves.toFixed(1) },
                                  { label: 'MIN', value: player.last10AvgMin.toFixed(0) },
                                  { label: 'SEA SV', value: player.seasonAvgSaves.toFixed(1) },
                                ].map(stat => (
                                  <div key={stat.label} className="p-1.5 text-center">
                                    <div className="font-mono font-bold text-sm">{stat.value}</div>
                                    <div className="font-mono text-[10px] text-muted-foreground">{stat.label}</div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div>
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1.5">LAST 10 AVG</div>
                              <div className="grid grid-cols-4 divide-x divide-border border border-border">
                                {[
                                  { label: 'G', value: player.last10AvgGoals.toFixed(2) },
                                  { label: 'A', value: player.last10AvgAssists.toFixed(2) },
                                  { label: 'SH', value: player.last10AvgShots.toFixed(1) },
                                  { label: 'SOT', value: player.last10AvgShotsOnTarget.toFixed(1) },
                                ].map(stat => (
                                  <div key={stat.label} className="p-1.5 text-center">
                                    <div className="font-mono font-bold text-sm">{stat.value}</div>
                                    <div className="font-mono text-[10px] text-muted-foreground">{stat.label}</div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="space-y-1.5">
                            <div className="font-mono text-[10px] tracking-widest text-muted-foreground">
                              {player.isGoalkeeper ? 'KEEPER SPLITS' : 'CONTRIB SPLITS (G+A)'}
                            </div>
                            {player.homeAvgContrib !== null && player.awayAvgContrib !== null && (
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground"><Home className="w-3 h-3" /> HOME/AWAY</span>
                                <span className="flex items-center gap-2">
                                  <span className="font-bold">{player.homeAvgContrib}</span>
                                  <span className="text-muted-foreground">/</span>
                                  <span className="font-bold">{player.awayAvgContrib}</span>
                                  {homeVsAwayDiff !== null && Math.abs(homeVsAwayDiff) >= 0.2 && (
                                    <span className={homeVsAwayDiff > 0 ? 'text-green-500' : 'text-red-500'}>
                                      ({homeVsAwayDiff > 0 ? '+' : ''}{homeVsAwayDiff.toFixed(2)})
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}
                            {!player.isGoalkeeper && player.shotAccuracy !== null && (
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground"><BarChart2 className="w-3 h-3" /> SHOT ACC</span>
                                <span className="font-bold">{player.shotAccuracy}%</span>
                              </div>
                            )}
                            {!player.isGoalkeeper && player.conversionRate !== null && (
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground"><Percent className="w-3 h-3" /> CONV RATE</span>
                                <span className="font-bold">{player.conversionRate}%</span>
                              </div>
                            )}
                          </div>
                          <ConsistencyBar score={player.consistencyScore} />
                        </div>
                      );
                    }

                    // ── NFL card ──────────────────────────────────────────
                    if (player.sportType === 'nfl') {
                      const role = player.primaryRole;
                      const roleLabel = role === 'pass' ? 'PASSER' : role === 'rush' ? 'RUSHER' : 'RECEIVER';
                      const homeVsAwayDiff = player.homeAvgYds !== null && player.awayAvgYds !== null
                        ? player.homeAvgYds - player.awayAvgYds : null;
                      const statRow = role === 'pass'
                        ? [
                            { label: 'PASS YD', value: player.last10Avg.passingYards.toFixed(1) },
                            { label: 'PASS TD', value: player.last10Avg.passingTouchdowns.toFixed(2) },
                            { label: 'RUSH YD', value: player.last10Avg.rushingYards.toFixed(1) },
                            { label: 'CMP%', value: player.completionPct !== null ? `${player.completionPct}%` : '—' },
                          ]
                        : role === 'rush'
                        ? [
                            { label: 'RUSH YD', value: player.last10Avg.rushingYards.toFixed(1) },
                            { label: 'RUSH TD', value: player.last10Avg.rushingTouchdowns.toFixed(2) },
                            { label: 'REC YD', value: player.last10Avg.receivingYards.toFixed(1) },
                            { label: 'YPC', value: player.yardsPerCarry !== null ? player.yardsPerCarry.toFixed(2) : '—' },
                          ]
                        : [
                            { label: 'REC YD', value: player.last10Avg.receivingYards.toFixed(1) },
                            { label: 'REC', value: player.last10Avg.receptions.toFixed(1) },
                            { label: 'TGTS', value: player.last10Avg.targets.toFixed(1) },
                            { label: 'CATCH%', value: player.catchPct !== null ? `${player.catchPct}%` : '—' },
                          ];
                      return (
                        <div key={player.playerName} className="border border-border p-4 space-y-3" data-testid={`player-pattern-${idx}`}>
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div>
                              <div className="font-mono font-bold text-sm" data-testid={`player-pattern-name-${idx}`}>{player.playerName}</div>
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-0.5">
                                {player.position || roleLabel} · {player.gamesAnalyzed}G
                              </div>
                            </div>
                            <div className={`flex items-center gap-1 font-mono font-bold text-xs ${trendColor}`} data-testid={`player-pattern-trend-${idx}`}>
                              <TrendIcon className="w-3.5 h-3.5" />
                              {player.trendLabel}
                              {player.trendDelta !== 0 && (
                                <span className="text-xs">({player.trendDelta > 0 ? '+' : ''}{player.trendDelta})</span>
                              )}
                            </div>
                          </div>
                          <div>
                            <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1.5">LAST 10 AVG</div>
                            <div className="grid grid-cols-4 divide-x divide-border border border-border">
                              {statRow.map(stat => (
                                <div key={stat.label} className="p-1.5 text-center">
                                  <div className="font-mono font-bold text-sm">{stat.value}</div>
                                  <div className="font-mono text-[10px] text-muted-foreground">{stat.label}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                          {(player.homeAvgYds !== null && player.awayAvgYds !== null) && (
                            <div className="space-y-1.5">
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground">SPLITS (PRIMARY YDS)</div>
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground"><Home className="w-3 h-3" /> HOME/AWAY</span>
                                <span className="flex items-center gap-2">
                                  <span className="font-bold">{player.homeAvgYds.toFixed(1)}</span>
                                  <span className="text-muted-foreground">/</span>
                                  <span className="font-bold">{player.awayAvgYds.toFixed(1)}</span>
                                  {homeVsAwayDiff !== null && Math.abs(homeVsAwayDiff) >= 5 && (
                                    <span className={homeVsAwayDiff > 0 ? 'text-green-500' : 'text-red-500'}>
                                      ({homeVsAwayDiff > 0 ? '+' : ''}{homeVsAwayDiff.toFixed(1)})
                                    </span>
                                  )}
                                </span>
                              </div>
                            </div>
                          )}
                          <ConsistencyBar score={player.consistencyScore} />
                        </div>
                      );
                    }

                    // ── MLB card ──────────────────────────────────────────
                    if (player.sportType === 'mlb') {
                      const statRow = player.isPitcher
                        ? [
                            { label: 'K', value: (player.last10Avg.strikeouts ?? 0).toFixed(2) },
                            { label: 'IP', value: (player.last10Avg.inningsPitched ?? 0).toFixed(2) },
                            { label: 'ER', value: (player.last10Avg.earnedRuns ?? 0).toFixed(2) },
                            { label: 'ERA', value: player.era !== null && player.era !== undefined ? player.era.toFixed(2) : '—' },
                          ]
                        : [
                            { label: 'H', value: (player.last10Avg.hits ?? 0).toFixed(2) },
                            { label: 'HR', value: (player.last10Avg.homeRuns ?? 0).toFixed(2) },
                            { label: 'RBI', value: (player.last10Avg.rbi ?? 0).toFixed(2) },
                            { label: 'AVG', value: player.battingAvg !== null && player.battingAvg !== undefined ? player.battingAvg.toFixed(3).replace(/^0\./, '.') : '—' },
                          ];
                      return (
                        <div key={player.playerName} className="border border-border p-4 space-y-3" data-testid={`player-pattern-${idx}`}>
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div>
                              <div className="font-mono font-bold text-sm" data-testid={`player-pattern-name-${idx}`}>{player.playerName}</div>
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-0.5">
                                {player.isPitcher ? 'PITCHER' : (player.position || 'BATTER')} · {player.gamesAnalyzed}G
                              </div>
                            </div>
                            <div className={`flex items-center gap-1 font-mono font-bold text-xs ${trendColor}`} data-testid={`player-pattern-trend-${idx}`}>
                              <TrendIcon className="w-3.5 h-3.5" />
                              {player.trendLabel}
                              {player.trendDelta !== 0 && (
                                <span className="text-xs">({player.trendDelta > 0 ? '+' : ''}{player.trendDelta})</span>
                              )}
                            </div>
                          </div>
                          <div>
                            <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1.5">LAST 10 AVG</div>
                            <div className="grid grid-cols-4 divide-x divide-border border border-border">
                              {statRow.map(stat => (
                                <div key={stat.label} className="p-1.5 text-center">
                                  <div className="font-mono font-bold text-sm">{stat.value}</div>
                                  <div className="font-mono text-[10px] text-muted-foreground">{stat.label}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                          {player.isPitcher ? (
                            <div className="flex items-center justify-between font-mono text-xs">
                              <span className="flex items-center gap-1 text-muted-foreground"><BarChart2 className="w-3 h-3" /> WHIP</span>
                              <span className="font-bold">{player.whip !== null && player.whip !== undefined ? player.whip.toFixed(2) : '—'}</span>
                            </div>
                          ) : (
                            (player.homeAvgHits !== null && player.homeAvgHits !== undefined && player.awayAvgHits !== null && player.awayAvgHits !== undefined) && (
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground"><Home className="w-3 h-3" /> HITS H/A</span>
                                <span className="flex items-center gap-2">
                                  <span className="font-bold">{player.homeAvgHits.toFixed(2)}</span>
                                  <span className="text-muted-foreground">/</span>
                                  <span className="font-bold">{player.awayAvgHits.toFixed(2)}</span>
                                </span>
                              </div>
                            )
                          )}
                          <ConsistencyBar score={player.consistencyScore} />
                        </div>
                      );
                    }

                    // ── AFL card ──────────────────────────────────────────
                    if (player.sportType === 'afl') {
                      const homeVsAwayDiff = player.homeAvgDisp !== null && player.awayAvgDisp !== null
                        ? player.homeAvgDisp - player.awayAvgDisp : null;
                      return (
                        <div key={player.playerName} className="border border-border p-4 space-y-3" data-testid={`player-pattern-${idx}`}>
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div>
                              <div className="font-mono font-bold text-sm" data-testid={`player-pattern-name-${idx}`}>{player.playerName}</div>
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-0.5">
                                {player.position || (player.isStarter ? 'STARTER' : 'BENCH')} · {player.gamesAnalyzed}G
                              </div>
                            </div>
                            <div className={`flex items-center gap-1 font-mono font-bold text-xs ${trendColor}`} data-testid={`player-pattern-trend-${idx}`}>
                              <TrendIcon className="w-3.5 h-3.5" />
                              {player.trendLabel}
                              {player.trendDelta !== 0 && (
                                <span className="text-xs">({player.trendDelta > 0 ? '+' : ''}{player.trendDelta})</span>
                              )}
                            </div>
                          </div>
                          <div>
                            <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1.5">LAST 10 AVG</div>
                            <div className="grid grid-cols-4 divide-x divide-border border border-border">
                              {[
                                { label: 'DISP', value: player.last10Avg.disposals.toFixed(1) },
                                { label: 'MARK', value: player.last10Avg.marks.toFixed(1) },
                                { label: 'GOAL', value: player.last10Avg.goals.toFixed(2) },
                                { label: 'TKL', value: player.last10Avg.tackles.toFixed(1) },
                              ].map(stat => (
                                <div key={stat.label} className="p-1.5 text-center">
                                  <div className="font-mono font-bold text-sm">{stat.value}</div>
                                  <div className="font-mono text-[10px] text-muted-foreground">{stat.label}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <div className="font-mono text-[10px] tracking-widest text-muted-foreground">SPLITS (DISPOSALS)</div>
                            <div className="flex items-center justify-between font-mono text-xs">
                              <span className="flex items-center gap-1 text-muted-foreground"><BarChart2 className="w-3 h-3" /> KICKS / HB</span>
                              <span className="flex items-center gap-2">
                                <span className="font-bold">{player.last10Avg.kicks.toFixed(1)}</span>
                                <span className="text-muted-foreground">/</span>
                                <span className="font-bold">{player.last10Avg.handballs.toFixed(1)}</span>
                              </span>
                            </div>
                            {(player.homeAvgDisp !== null && player.awayAvgDisp !== null) && (
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground"><Home className="w-3 h-3" /> HOME/AWAY</span>
                                <span className="flex items-center gap-2">
                                  <span className="font-bold">{player.homeAvgDisp.toFixed(1)}</span>
                                  <span className="text-muted-foreground">/</span>
                                  <span className="font-bold">{player.awayAvgDisp.toFixed(1)}</span>
                                  {homeVsAwayDiff !== null && Math.abs(homeVsAwayDiff) >= 1.5 && (
                                    <span className={homeVsAwayDiff > 0 ? 'text-green-500' : 'text-red-500'}>
                                      ({homeVsAwayDiff > 0 ? '+' : ''}{homeVsAwayDiff.toFixed(1)})
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}
                          </div>
                          <ConsistencyBar score={player.consistencyScore} />
                        </div>
                      );
                    }

                    // ── NRL card ──────────────────────────────────────────
                    if (player.sportType === 'nrl') {
                      const homeVsAwayDiff = player.homeAvgPts !== null && player.awayAvgPts !== null
                        ? player.homeAvgPts - player.awayAvgPts : null;
                      return (
                        <div key={player.playerName} className="border border-border p-4 space-y-3" data-testid={`player-pattern-${idx}`}>
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div>
                              <div className="font-mono font-bold text-sm" data-testid={`player-pattern-name-${idx}`}>{player.playerName}</div>
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-0.5">
                                {player.position || (player.isStarter ? 'STARTER' : 'BENCH')} · {player.gamesAnalyzed}G
                              </div>
                            </div>
                            <div className={`flex items-center gap-1 font-mono font-bold text-xs ${trendColor}`} data-testid={`player-pattern-trend-${idx}`}>
                              <TrendIcon className="w-3.5 h-3.5" />
                              {player.trendLabel}
                              {player.trendDelta !== 0 && (
                                <span className="text-xs">({player.trendDelta > 0 ? '+' : ''}{player.trendDelta})</span>
                              )}
                            </div>
                          </div>
                          <div>
                            <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1.5">LAST 10 AVG</div>
                            <div className="grid grid-cols-4 divide-x divide-border border border-border">
                              {[
                                { label: 'PTS', value: player.last10Avg.points.toFixed(2) },
                                { label: 'TKL', value: player.last10Avg.tackles.toFixed(1) },
                                { label: 'RUNS', value: player.last10Avg.runs.toFixed(1) },
                                { label: 'TRY≈', value: player.seasonAvg.triesProxy.toFixed(2) },
                              ].map(stat => (
                                <div key={stat.label} className="p-1.5 text-center">
                                  <div className="font-mono font-bold text-sm">{stat.value}</div>
                                  <div className="font-mono text-[10px] text-muted-foreground">{stat.label}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                          {(player.homeAvgPts !== null && player.awayAvgPts !== null) && (
                            <div className="space-y-1.5">
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground">SPLITS (PTS)</div>
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground"><Home className="w-3 h-3" /> HOME/AWAY</span>
                                <span className="flex items-center gap-2">
                                  <span className="font-bold">{player.homeAvgPts.toFixed(2)}</span>
                                  <span className="text-muted-foreground">/</span>
                                  <span className="font-bold">{player.awayAvgPts.toFixed(2)}</span>
                                  {homeVsAwayDiff !== null && Math.abs(homeVsAwayDiff) >= 1 && (
                                    <span className={homeVsAwayDiff > 0 ? 'text-green-500' : 'text-red-500'}>
                                      ({homeVsAwayDiff > 0 ? '+' : ''}{homeVsAwayDiff.toFixed(2)})
                                    </span>
                                  )}
                                </span>
                              </div>
                            </div>
                          )}
                          <ConsistencyBar score={player.consistencyScore} />
                        </div>
                      );
                    }

                    return null;
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── 05 RECENT MATCHES ────────────────────────── */}
          <div>
            <div className="flex items-center gap-3 mb-4">
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">{nextNum()}</span>
              <h2 className="font-mono font-bold text-xl">RECENT GRADED MATCHES</h2>
            </div>

            <div className="border border-border overflow-x-auto">
              <table className="w-full font-mono text-xs min-w-[600px]">
                <thead>
                  <tr className="border-b border-border">
                    <th className="px-4 py-3 text-left font-mono text-[10px] tracking-widest text-muted-foreground font-normal">DATE</th>
                    <th className="px-4 py-3 text-left font-mono text-[10px] tracking-widest text-muted-foreground font-normal">MATCHUP</th>
                    <th className="px-4 py-3 text-center font-mono text-[10px] tracking-widest text-muted-foreground font-normal">SCORE</th>
                    <th className="px-4 py-3 text-center font-mono text-[10px] tracking-widest text-muted-foreground font-normal">RESULT</th>
                    <th className="px-4 py-3 text-center font-mono text-[10px] tracking-widest text-muted-foreground font-normal">MACHINE PICK</th>
                    <th className="px-4 py-3 text-center font-mono text-[10px] tracking-widest text-muted-foreground font-normal">MACHINE</th>
                  </tr>
                </thead>
                <tbody>
                  {recentMatches.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                        No graded matches yet
                      </td>
                    </tr>
                  ) : (
                    recentMatches.map((match, idx) => {
                      let predictedTeam = 'N/A';
                      const pickLower = match.machinePick?.toLowerCase();
                      if (pickLower === 'home') predictedTeam = team.name;
                      else if (pickLower === 'away') predictedTeam = match.opponent;
                      else if (pickLower === 'draw') predictedTeam = 'DRAW';
                      else if (match.machinePick) predictedTeam = match.machinePick;

                      const result = getMatchResult(match);
                      const resultColor = result === 'W' ? 'text-green-500' : result === 'L' ? 'text-red-500' : '';
                      const machineColor = match.machineResult === 'CORRECT' ? 'text-green-500' : match.machineResult === 'WRONG' ? 'text-red-500' : 'text-muted-foreground';
                      const isLast = idx === recentMatches.length - 1;

                      return (
                        <tr
                          key={match.matchId}
                          className={isLast ? '' : 'border-b border-border'}
                          data-testid={`match-row-${idx}`}
                        >
                          <td className="px-4 py-3 text-muted-foreground">{match.date}</td>
                          <td className="px-4 py-3 font-bold">
                            {match.wasHome ? 'vs' : '@'} {match.opponent}
                          </td>
                          <td className="px-4 py-3 text-center">{match.score || '—'}</td>
                          <td className={`px-4 py-3 text-center font-bold ${resultColor}`}>
                            {result ?? '—'}
                          </td>
                          <td className="px-4 py-3 text-center text-muted-foreground">{predictedTeam}</td>
                          <td className={`px-4 py-3 text-center font-bold ${machineColor}`}>
                            {match.machineResult === 'CORRECT' ? 'CORRECT' :
                             match.machineResult === 'WRONG' ? 'WRONG' : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
