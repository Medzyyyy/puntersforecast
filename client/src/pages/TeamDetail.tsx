import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowLeft, TrendingUp, TrendingDown,
  Shield, Zap, AlertTriangle, Clock, Home, ArrowLeftRight, Crosshair,
  CheckCircle2, XCircle, Flame, Thermometer, Activity,
  Target, BarChart2, Percent,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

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


interface PlayerPattern {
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

interface PlayerPatternsData {
  hasData: boolean;
  message?: string;
  teamId?: string;
  teamName?: string;
  league?: string;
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
  memories: Array<{
    id: string;
    type: string;
    insight: string;
    timesValidated: number;
    timesInvalidated: number;
    confidenceScore: string;
    avgOpponentStrength: string;
    lastValidatedAt: string | null;
    lastSeenAt: string;
  }>;
  validationHistory: Array<{
    matchId: string;
    date: string;
    wasValidated: boolean;
    recencyWeight: string;
    opponentMultiplier: string;
    finalWeight: string;
  }>;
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

function oppStrengthLabel(raw: string): string {
  const val = parseFloat(raw);
  if (isNaN(val) || val === 0) return 'All Opponents';
  if (val >= 1650) return 'vs. Elite Opponents';
  if (val >= 1500) return 'vs. Strong Opponents';
  if (val >= 1350) return 'vs. Average Opponents';
  return 'vs. Weaker Opponents';
}

type FactorType = 'defense' | 'offense' | 'injuries' | 'rest' | 'home' | 'h2h' | 'form' | 'general';

const FACTOR_PATTERNS: Array<{ factor: FactorType; keywords: string[] }> = [
  { factor: 'defense',  keywords: ['defense', 'defensive', 'defending', 'conceded', 'clean sheet', 'shutout', 'rim protection', 'perimeter defense'] },
  { factor: 'offense',  keywords: ['offense', 'offensive', 'attack', 'attacking', 'scoring', 'firepower', 'clinical', 'finishing', 'goals', 'points', 'possession'] },
  { factor: 'injuries', keywords: ['injur', 'absence', 'missing', 'depleted', 'roster', 'lineup', 'unavailable', 'health', 'healthy'] },
  { factor: 'rest',     keywords: ['rest', 'fatigue', 'tired', 'exhausted', 'fresh', 'back-to-back', 'schedule', 'days off', 'recovery'] },
  { factor: 'home',     keywords: ['home court', 'home field', 'home advantage', 'road', 'away', 'traveling', 'venue', 'home crowd', 'home'] },
  { factor: 'h2h',      keywords: ['head-to-head', 'h2h', 'history', 'past matchups', 'previous games', 'historical', 'rivalry'] },
  { factor: 'form',     keywords: ['form', 'momentum', 'streak', 'recent results', 'recent performance', 'run of form', 'struggling'] },
];

function detectFactor(text: string): FactorType {
  const lower = text.toLowerCase();
  for (const { factor, keywords } of FACTOR_PATTERNS) {
    if (keywords.some(k => lower.includes(k))) return factor;
  }
  return 'general';
}

function cleanInsightText(raw: string): string {
  let text = raw
    .replace(/^(Under|Over)estimated\s+[^:]+:\s*/i, '')
    .replace(/^[^:]+\s+was a critical factor in actual outcome:\s*/i, '')
    .replace(/Factor needs more weight in analysis\.?/gi, 'This factor carried more weight than expected.')
    .replace(/Factor was given too much weight\.?/gi, 'This factor was less decisive than expected.')
    .trim();
  if (text.length > 0) text = text[0].toUpperCase() + text.slice(1);
  if (text.length > 0 && !/[.!?]$/.test(text)) text += '.';
  return text || raw;
}

function factorMeta(factor: FactorType, league: string): { label: string; Icon: typeof Shield } {
  const isBasket = league === 'NBA';
  const map: Record<FactorType, { label: string; Icon: typeof Shield }> = {
    defense:  { label: isBasket ? 'Defensive Strength' : 'Defensive Organisation', Icon: Shield },
    offense:  { label: isBasket ? 'Offensive Output' : 'Attacking Threat', Icon: Zap },
    injuries: { label: 'Injury Impact', Icon: AlertTriangle },
    rest:     { label: 'Rest & Fatigue', Icon: Clock },
    home:     { label: isBasket ? 'Home Court Edge' : 'Home Field Advantage', Icon: Home },
    h2h:      { label: 'Head-to-Head History', Icon: ArrowLeftRight },
    form:     { label: 'Recent Form & Momentum', Icon: TrendingUp },
    general:  { label: 'Key Insight', Icon: Crosshair },
  };
  return map[factor];
}

function isTestedPattern(m: TeamDetailData['memories'][0]) {
  return (m.timesValidated + m.timesInvalidated) > 0;
}

// ── Pattern Row ─────────────────────────────────────────────────────────────

function PatternRow({
  memory,
  type,
  league,
  testId,
  last,
}: {
  memory: TeamDetailData['memories'][0];
  type: 'strength' | 'weakness';
  league: string;
  testId: string;
  last: boolean;
}) {
  const factor = detectFactor(memory.insight);
  const { label, Icon } = factorMeta(factor, league);
  const cleanText = cleanInsightText(memory.insight);
  const oppLabel = oppStrengthLabel(memory.avgOpponentStrength);
  const total = memory.timesValidated + memory.timesInvalidated;
  const reliabilityPct = total > 0 ? Math.round((memory.timesValidated / total) * 100) : 0;
  const confidence = parseFloat(memory.confidenceScore) || 0;
  const accentColor = type === 'strength' ? 'text-green-500' : 'text-red-500';

  return (
    <div
      className={`p-4 space-y-2 ${last ? '' : 'border-b border-border'}`}
      data-testid={testId}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Icon className={`w-3.5 h-3.5 shrink-0 ${accentColor}`} />
          <span className={`font-mono text-[10px] tracking-widest font-bold ${accentColor}`}>
            {label.toUpperCase()}
          </span>
        </div>
        <span className="font-mono text-[10px] tracking-widest text-muted-foreground">
          {confidence.toFixed(0)}% RELIABLE · {oppLabel.toUpperCase()}
        </span>
      </div>
      <p className="font-mono text-xs leading-relaxed text-foreground">{cleanText}</p>
      {total > 0 && (
        <div className="flex items-center gap-3">
          <div className="flex-1 h-1 bg-muted overflow-hidden">
            <div
              className={`h-full ${reliabilityPct >= 70 ? 'bg-green-500' : reliabilityPct >= 50 ? 'bg-foreground' : 'bg-red-500'}`}
              style={{ width: `${reliabilityPct}%` }}
            />
          </div>
          <span className="font-mono text-[10px] text-muted-foreground flex items-center gap-2 shrink-0">
            <span className="flex items-center gap-0.5 text-green-500">
              <CheckCircle2 className="w-2.5 h-2.5" />{memory.timesValidated}W
            </span>
            <span className="flex items-center gap-0.5 text-red-500">
              <XCircle className="w-2.5 h-2.5" />{memory.timesInvalidated}L
            </span>
          </span>
        </div>
      )}
    </div>
  );
}

// ── Stat Cell ────────────────────────────────────────────────────────────────

function StatCell({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="flex flex-col items-center justify-center p-4 text-center">
      <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">{label}</div>
      <div className={`font-mono font-bold text-2xl ${color ?? 'text-foreground'}`}>{value}</div>
      {sub && <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-1">{sub}</div>}
    </div>
  );
}

// ── Main Component ──────────────────────────────────────────────────────────

export default function TeamDetail() {
  const [location] = useLocation();
  const teamName = decodeURIComponent(location.split('/analytics/team/')[1] || '');
  const [showAllPlayers, setShowAllPlayers] = useState(false);

  const { data: teamData, isLoading } = useQuery<TeamDetailData>({
    queryKey: [`/api/analytics/team/${encodeURIComponent(teamName)}`],
    enabled: !!teamName,
  });

  const { data: eloData } = useQuery<TeamEloData>({
    queryKey: [`/api/analytics/team/${encodeURIComponent(teamName)}/elo`],
    enabled: !!teamName,
  });

  const { data: bpmData } = useQuery<TeamBPMData>({
    queryKey: [`/api/analytics/team/${encodeURIComponent(teamName)}/bpm`],
    enabled: !!teamName,
  });

  const { data: playerData } = useQuery<PlayerImpactData>({
    queryKey: [`/api/analytics/team/${encodeURIComponent(teamName)}/players`],
    enabled: !!teamName,
  });

  const { data: playerPatternsData } = useQuery<PlayerPatternsData>({
    queryKey: [`/api/analytics/team/${encodeURIComponent(teamName)}/player-patterns`],
    enabled: !!teamName,
  });

  const { data: bettingPatternsData } = useQuery<BettingPatternsData>({
    queryKey: [`/api/analytics/team/${encodeURIComponent(teamName)}/betting-patterns`],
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

  if (!teamData) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="font-mono text-[10px] tracking-widest text-muted-foreground">TEAM NOT FOUND</div>
      </div>
    );
  }

  const { team, memories, recentMatches } = teamData;

  const gradedMatches = recentMatches.filter(m => m.machineResult === 'CORRECT' || m.machineResult === 'WRONG');
  const correctCount = gradedMatches.filter(m => m.machineResult === 'CORRECT').length;
  const machineAccuracyPct = gradedMatches.length > 0 ? Math.round((correctCount / gradedMatches.length) * 100) : null;
  const last5 = recentMatches.slice(0, 5);

  const testedMemories = memories.filter(isTestedPattern);
  const untestedCount = memories.length - testedMemories.length;
  const strengthMemories = testedMemories.filter(m => m.type === 'strength');
  const weaknessMemories = testedMemories.filter(m => m.type === 'weakness');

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
              <div className="border border-border space-y-px">

                {/* Row 1: Pattern confidence + ATS record */}
                <div className="grid grid-cols-3 divide-x divide-border border-b border-border">
                  <div className="p-4 text-center" data-testid="stat-pattern-confidence">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">PATTERN CONFIDENCE</div>
                    <div className={`font-mono font-bold text-2xl ${
                      (bettingPatternsData.scorePatternConfidence ?? 0) >= 60 ? 'text-green-500' :
                      (bettingPatternsData.scorePatternConfidence ?? 0) >= 51 ? 'text-foreground' : 'text-red-500'
                    }`}>
                      {bettingPatternsData.scorePatternConfidence != null
                        ? `${bettingPatternsData.scorePatternConfidence}%`
                        : '—'}
                    </div>
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-1">
                      {bettingPatternsData.scorePatternConfidence != null
                        ? bettingPatternsData.scorePatternConfidence >= 51 ? 'OVER SIGNAL' : 'UNDER SIGNAL'
                        : 'NO DATA YET'}
                    </div>
                  </div>
                  <div className="p-4 text-center" data-testid="stat-ats-record">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">ATS RECORD</div>
                    <div className="font-mono font-bold text-2xl">
                      {(bettingPatternsData.atsWins ?? 0) + (bettingPatternsData.atsLosses ?? 0) + (bettingPatternsData.atsPushes ?? 0) > 0
                        ? `${bettingPatternsData.atsWins}W-${bettingPatternsData.atsLosses}L`
                        : '—'}
                    </div>
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-1">
                      {bettingPatternsData.atsPushes ? `${bettingPatternsData.atsPushes} PUSH` : 'AGAINST SPREAD'}
                    </div>
                  </div>
                  <div className="p-4 text-center" data-testid="stat-score-error">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">AVG SCORE ERROR</div>
                    <div className="font-mono font-bold text-2xl">
                      {bettingPatternsData.avgScoreError != null ? `±${bettingPatternsData.avgScoreError}` : '—'}
                    </div>
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-1">
                      {bettingPatternsData.scorePredictionsTotal
                        ? `${bettingPatternsData.scorePredictionsTotal} GRADED`
                        : 'PROJECTION ERROR'}
                    </div>
                  </div>
                </div>

                {/* Row 2: Home/Away ATS splits */}
                {((bettingPatternsData.atsHomeWins ?? 0) + (bettingPatternsData.atsHomeLosses ?? 0) > 0) && (
                  <div className="grid grid-cols-2 divide-x divide-border border-b border-border">
                    <div className="p-4 text-center" data-testid="stat-home-ats">
                      <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">HOME ATS</div>
                      <div className="font-mono font-bold text-xl">
                        {bettingPatternsData.atsHomeWins}W-{bettingPatternsData.atsHomeLosses}L
                      </div>
                      <div className="font-mono text-[10px] text-muted-foreground mt-1">
                        {(bettingPatternsData.atsHomeWins ?? 0) + (bettingPatternsData.atsHomeLosses ?? 0) > 0
                          ? `${Math.round(((bettingPatternsData.atsHomeWins ?? 0) / ((bettingPatternsData.atsHomeWins ?? 0) + (bettingPatternsData.atsHomeLosses ?? 1))) * 100)}% COVER RATE`
                          : ''}
                      </div>
                    </div>
                    <div className="p-4 text-center" data-testid="stat-away-ats">
                      <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">AWAY ATS</div>
                      <div className="font-mono font-bold text-xl">
                        {bettingPatternsData.atsAwayWins}W-{bettingPatternsData.atsAwayLosses}L
                      </div>
                      <div className="font-mono text-[10px] text-muted-foreground mt-1">
                        {(bettingPatternsData.atsAwayWins ?? 0) + (bettingPatternsData.atsAwayLosses ?? 0) > 0
                          ? `${Math.round(((bettingPatternsData.atsAwayWins ?? 0) / ((bettingPatternsData.atsAwayWins ?? 0) + (bettingPatternsData.atsAwayLosses ?? 1))) * 100)}% COVER RATE`
                          : ''}
                      </div>
                    </div>
                  </div>
                )}

                {/* Row 3: Scoring splits */}
                {(bettingPatternsData.avgScoredHome != null || bettingPatternsData.avgScoredAway != null) && (
                  <div className="grid grid-cols-3 divide-x divide-border border-b border-border">
                    <StatCell
                      label="AVG SCORED (H)"
                      value={bettingPatternsData.avgScoredHome?.toFixed(1) ?? '—'}
                      sub={`ALLOWED: ${bettingPatternsData.avgAllowedHome?.toFixed(1) ?? '—'}`}
                    />
                    <StatCell
                      label="AVG SCORED (A)"
                      value={bettingPatternsData.avgScoredAway?.toFixed(1) ?? '—'}
                      sub={`ALLOWED: ${bettingPatternsData.avgAllowedAway?.toFixed(1) ?? '—'}`}
                    />
                    <StatCell
                      label="NET MARGIN"
                      value={bettingPatternsData.avgMarginHome != null
                        ? `${bettingPatternsData.avgMarginHome > 0 ? '+' : ''}${bettingPatternsData.avgMarginHome.toFixed(1)}`
                        : '—'}
                      sub={`AWAY: ${bettingPatternsData.avgMarginAway != null
                        ? `${bettingPatternsData.avgMarginAway > 0 ? '+' : ''}${bettingPatternsData.avgMarginAway.toFixed(1)}`
                        : '—'}`}
                      color={bettingPatternsData.avgMarginHome != null
                        ? bettingPatternsData.avgMarginHome > 0 ? 'text-green-500' : 'text-red-500'
                        : undefined}
                    />
                  </div>
                )}

                {/* Row 4: Rest-day scoring (NBA/NFL primarily) */}
                {bettingPatternsData.avgScore1DayRest != null && (
                  <div className="grid grid-cols-3 divide-x divide-border border-b border-border">
                    <StatCell
                      label="BACK-TO-BACK"
                      value={bettingPatternsData.avgScore1DayRest?.toFixed(1) ?? '—'}
                      sub="1-DAY REST"
                      color="text-red-500"
                    />
                    <StatCell
                      label="2-3 DAY REST"
                      value={bettingPatternsData.avgScore2_3DayRest?.toFixed(1) ?? '—'}
                      sub="AVG SCORED"
                    />
                    <StatCell
                      label="FRESH (4+ DAYS)"
                      value={bettingPatternsData.avgScore4PlusRest?.toFixed(1) ?? '—'}
                      sub="AVG SCORED"
                      color="text-green-500"
                    />
                  </div>
                )}

                {/* Row 5: Opponent strength scoring */}
                {bettingPatternsData.avgScoreVsElite != null && (
                  <div className="grid grid-cols-4 divide-x divide-border border-b border-border">
                    <StatCell
                      label="VS ELITE OPP"
                      value={bettingPatternsData.avgScoreVsElite?.toFixed(1) ?? '—'}
                      sub="ELO 1650+"
                      color="text-red-500"
                    />
                    <StatCell
                      label="VS STRONG OPP"
                      value={bettingPatternsData.avgScoreVsStrong?.toFixed(1) ?? '—'}
                      sub="ELO 1500-1649"
                    />
                    <StatCell
                      label="VS AVERAGE OPP"
                      value={bettingPatternsData.avgScoreVsAverage?.toFixed(1) ?? '—'}
                      sub="ELO 1350-1499"
                    />
                    <StatCell
                      label="VS WEAK OPP"
                      value={bettingPatternsData.avgScoreVsWeak?.toFixed(1) ?? '—'}
                      sub="ELO < 1350"
                      color="text-green-500"
                    />
                  </div>
                )}

                {/* Row 6: Injury impact */}
                {(bettingPatternsData.avgScoreFullRoster != null || bettingPatternsData.avgScoreKeyOut != null) && (
                  <div className="grid grid-cols-2 divide-x divide-border border-b border-border">
                    <StatCell
                      label="FULL ROSTER"
                      value={bettingPatternsData.avgScoreFullRoster?.toFixed(1) ?? '—'}
                      sub="NO KEY ABSENCES"
                      color="text-green-500"
                    />
                    <StatCell
                      label="KEY PLAYER OUT"
                      value={bettingPatternsData.avgScoreKeyOut?.toFixed(1) ?? '—'}
                      sub={`${bettingPatternsData.keyPlayerAbsenceGames ?? 0} GAMES`}
                      color="text-red-500"
                    />
                  </div>
                )}

                {/* Sport-specific extras */}
                {bettingPatternsData.league === 'NBA' && bettingPatternsData.sportData && (
                  <div className="grid grid-cols-3 divide-x divide-border border-b border-border">
                    <StatCell
                      label="B2B RECORD"
                      value={`${bettingPatternsData.sportData.b2bWins ?? 0}W-${bettingPatternsData.sportData.b2bLosses ?? 0}L`}
                      sub="BACK-TO-BACK GAMES"
                    />
                    <StatCell
                      label="B2B AVG PTS"
                      value={bettingPatternsData.sportData.b2bAvgScore?.toFixed(1) ?? '—'}
                      sub="SCORING IN B2B"
                      color="text-red-500"
                    />
                    <StatCell
                      label="PACE"
                      value={bettingPatternsData.sportData.pace?.toFixed(0) ?? '—'}
                      sub="POSS/GAME"
                    />
                  </div>
                )}

                {bettingPatternsData.league === 'EPL' && bettingPatternsData.sportData && (
                  <div className="grid grid-cols-4 divide-x divide-border border-b border-border">
                    <StatCell
                      label="CLEAN SHEETS (H)"
                      value={String(bettingPatternsData.sportData.cleanSheetsHome ?? '—')}
                      sub="HOME GAMES"
                    />
                    <StatCell
                      label="CLEAN SHEETS (A)"
                      value={String(bettingPatternsData.sportData.cleanSheetsAway ?? '—')}
                      sub="AWAY GAMES"
                    />
                    <StatCell
                      label="BTTS RATE"
                      value={bettingPatternsData.sportData.bttsRate != null
                        ? `${bettingPatternsData.sportData.bttsRate}%`
                        : '—'}
                      sub="BOTH TEAMS SCORE"
                    />
                    <StatCell
                      label="OVER 2 GOALS"
                      value={bettingPatternsData.sportData.over2GoalsRate != null
                        ? `${bettingPatternsData.sportData.over2GoalsRate}%`
                        : '—'}
                      sub="MATCH RATE"
                    />
                  </div>
                )}

                {bettingPatternsData.league === 'MLB' && bettingPatternsData.sportData && (
                  <div className="grid grid-cols-3 divide-x divide-border border-b border-border">
                    <StatCell
                      label="RUNS/GAME (HOME)"
                      value={bettingPatternsData.sportData.runsPerGameHome?.toFixed(1) ?? '—'}
                      sub="HOME AVERAGE"
                    />
                    <StatCell
                      label="RUNS/GAME (AWAY)"
                      value={bettingPatternsData.sportData.runsPerGameAway?.toFixed(1) ?? '—'}
                      sub="AWAY AVERAGE"
                    />
                    <StatCell
                      label="PARK FACTOR"
                      value={bettingPatternsData.sportData.parkFactor?.toFixed(2) ?? '1.00'}
                      sub={bettingPatternsData.sportData.parkFactor != null && bettingPatternsData.sportData.parkFactor > 1
                        ? "HITTER-FRIENDLY"
                        : "PITCHER-FRIENDLY"}
                      color={bettingPatternsData.sportData.parkFactor != null && bettingPatternsData.sportData.parkFactor > 1.05
                        ? 'text-green-500'
                        : bettingPatternsData.sportData.parkFactor != null && bettingPatternsData.sportData.parkFactor < 0.95
                        ? 'text-red-500' : undefined}
                    />
                  </div>
                )}

                {bettingPatternsData.league === 'NFL' && bettingPatternsData.sportData && (
                  <div className="grid grid-cols-3 divide-x divide-border border-b border-border">
                    <StatCell
                      label="PTS/GAME (HOME)"
                      value={bettingPatternsData.sportData.ptsForHome?.toFixed(1) ?? '—'}
                      sub="HOME AVERAGE"
                    />
                    <StatCell
                      label="PTS/GAME (AWAY)"
                      value={bettingPatternsData.sportData.ptsForAway?.toFixed(1) ?? '—'}
                      sub="AWAY AVERAGE"
                    />
                    <StatCell
                      label="VENUE TYPE"
                      value={bettingPatternsData.sportData.isDomeTeam ? 'DOME' : 'OUTDOOR'}
                      sub={bettingPatternsData.sportData.isDomeTeam ? 'WEATHER IRRELEVANT' : 'WEATHER IMPACTS'}
                    />
                  </div>
                )}

                {/* Weather performance patterns (outdoor leagues only) */}
                {bettingPatternsData.league !== 'NBA' &&
                  bettingPatternsData.sportData &&
                  (bettingPatternsData.sportData.avgScoreRain != null || bettingPatternsData.sportData.avgScoreClear != null) && (
                  <div className="grid grid-cols-4 divide-x divide-border border-b border-border">
                    <StatCell
                      label="IN CLEAR WEATHER"
                      value={bettingPatternsData.sportData.avgScoreClear?.toFixed(1) ?? '—'}
                      sub="AVG SCORED"
                      color="text-green-500"
                    />
                    <StatCell
                      label="IN RAIN/WET"
                      value={bettingPatternsData.sportData.avgScoreRain?.toFixed(1) ?? '—'}
                      sub="AVG SCORED"
                      color="text-red-500"
                    />
                    <StatCell
                      label="IN STRONG WIND"
                      value={bettingPatternsData.sportData.avgScoreWind?.toFixed(1) ?? '—'}
                      sub="25+ KPH"
                    />
                    <StatCell
                      label="WEATHER RESILIENCE"
                      value={bettingPatternsData.sportData.weatherResilience != null
                        ? bettingPatternsData.sportData.weatherResilience.toFixed(2)
                        : '—'}
                      sub={bettingPatternsData.sportData.weatherResilience != null
                        ? bettingPatternsData.sportData.weatherResilience >= 1.0
                          ? 'HANDLES RAIN WELL'
                          : 'RAIN HURTS SCORING'
                        : 'RAIN/CLEAR RATIO'}
                      color={bettingPatternsData.sportData.weatherResilience != null
                        ? bettingPatternsData.sportData.weatherResilience >= 1.0 ? 'text-green-500' : 'text-red-500'
                        : undefined}
                    />
                  </div>
                )}

                {/* Last 10 form dots */}
                {bettingPatternsData.last10Results && bettingPatternsData.last10Results.length > 0 && (
                  <div className="px-4 py-4 border-b border-border">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-3">
                      LAST {bettingPatternsData.last10Results.length} GAMES — SCORE TREND
                    </div>
                    <div className="flex items-end gap-1.5 flex-wrap">
                      {bettingPatternsData.last10Results.map((result, i) => {
                        const scored = bettingPatternsData.last10Scored?.[i];
                        const allowed = bettingPatternsData.last10Allowed?.[i];
                        const color =
                          result === 'W' ? 'bg-green-500 text-white' :
                          result === 'L' ? 'bg-red-500 text-white' :
                          'bg-muted text-muted-foreground';
                        return (
                          <div key={i} className="flex flex-col items-center gap-1">
                            <div className="font-mono text-[10px] text-muted-foreground">
                              {scored != null ? scored.toFixed(0) : '—'}
                            </div>
                            <div
                              className={`w-7 h-7 flex items-center justify-center text-xs font-mono font-bold ${color}`}
                              title={`${result} · Scored: ${scored ?? '?'} · Allowed: ${allowed ?? '?'}`}
                              data-testid={`pattern-form-${i}`}
                            >
                              {result}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {bettingPatternsData.last5AvgScored != null && (
                      <div className="font-mono text-[10px] text-muted-foreground mt-3">
                        LAST 5 AVG: <span className="text-foreground font-bold">{bettingPatternsData.last5AvgScored.toFixed(1)}</span> pts/goals/runs scored
                      </div>
                    )}
                  </div>
                )}

                {/* Footer */}
                <div className="px-4 py-3">
                  <p className="font-mono text-[10px] tracking-wide text-muted-foreground leading-relaxed">
                    Pattern confidence = % of predictions within accuracy threshold vs actual result. ≥51% signals OVER; &lt;51% signals UNDER. Refreshed daily at 4:30 AM UTC.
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

          {/* ── 04 PLAYER PATTERNS (NBA only) ────────────── */}
          {playerPatternsData && playerPatternsData.league === 'NBA' && (
            <div>
              <div className="flex items-center gap-3 mb-1">
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">{nextNum()}</span>
                <h2 className="font-mono font-bold text-xl">PLAYER PATTERNS</h2>
              </div>
              <p className="font-mono text-[10px] tracking-wide text-muted-foreground mb-4 ml-8">
                Statistical tendencies from historical box scores — last 10 games, situational splits, recent form.
              </p>

              {!playerPatternsData.hasData ? (
                <div className="border border-border p-6 font-mono text-xs text-muted-foreground text-center">
                  {playerPatternsData.message || "No player pattern data available yet."}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {playerPatternsData.players.map((player, idx) => {
                    const trendColor =
                      player.trendLabel === 'HOT' ? 'text-foreground' :
                      player.trendLabel === 'COLD' ? 'text-muted-foreground' :
                      'text-muted-foreground';

                    const TrendIcon =
                      player.trendLabel === 'HOT' ? Flame :
                      player.trendLabel === 'COLD' ? Thermometer :
                      Activity;

                    const homeVsAwayDiff =
                      player.homeAvgPts !== null && player.awayAvgPts !== null
                        ? player.homeAvgPts - player.awayAvgPts
                        : null;

                    const b2bVsRestedDiff =
                      player.b2bAvgPts !== null && player.restedAvgPts !== null
                        ? player.b2bAvgPts - player.restedAvgPts
                        : null;

                    return (
                      <div
                        key={player.playerName}
                        className="border border-border p-4 space-y-3"
                        data-testid={`player-pattern-${idx}`}
                      >
                        <div className="flex items-start justify-between gap-2 flex-wrap">
                          <div>
                            <div className="font-mono font-bold text-sm" data-testid={`player-pattern-name-${idx}`}>
                              {player.playerName}
                            </div>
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
                              <span className="flex items-center gap-1 text-muted-foreground">
                                <Home className="w-3 h-3" /> HOME/AWAY
                              </span>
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
                              <span className="flex items-center gap-1 text-muted-foreground">
                                <Clock className="w-3 h-3" /> B2B/RESTED
                              </span>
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

                        <div>
                          <div className="flex items-center justify-between font-mono text-xs mb-1">
                            <span className="text-muted-foreground">CONSISTENCY</span>
                            <span className={`font-bold ${
                              player.consistencyScore >= 70 ? 'text-green-500' :
                              player.consistencyScore >= 45 ? 'text-foreground' : 'text-red-500'
                            }`} data-testid={`player-consistency-${idx}`}>
                              {player.consistencyScore}/100
                            </span>
                          </div>
                          <div className="h-1 w-full bg-muted overflow-hidden">
                            <div
                              className={`h-full ${
                                player.consistencyScore >= 70 ? 'bg-green-500' :
                                player.consistencyScore >= 45 ? 'bg-foreground' : 'bg-red-500'
                              }`}
                              style={{ width: `${player.consistencyScore}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── 05 VALIDATED PATTERNS ────────────────────── */}
          <div>
            <div className="flex items-center gap-3 mb-1">
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">{nextNum()}</span>
              <h2 className="font-mono font-bold text-xl">VALIDATED PATTERNS</h2>
            </div>
            <p className="font-mono text-[10px] tracking-wide text-muted-foreground mb-4 ml-8">
              Patterns The Machine has learned about {team.name} — tested across real games and ranked by reliability.
              {untestedCount > 0 && ` (${untestedCount} pattern${untestedCount !== 1 ? 's' : ''} awaiting first game test not shown.)`}
            </p>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Strengths */}
              <div className="border border-border">
                <div className="px-4 py-3 border-b border-border flex items-center gap-2">
                  <TrendingUp className="w-3.5 h-3.5 text-green-500 shrink-0" />
                  <span className="font-mono text-[10px] tracking-widest font-bold text-green-500">
                    PROVEN STRENGTHS ({strengthMemories.length})
                  </span>
                </div>
                {strengthMemories.length === 0 ? (
                  <div className="p-8 text-center font-mono text-xs text-muted-foreground">
                    No confirmed strengths yet.
                  </div>
                ) : (
                  <div className="max-h-[600px] overflow-y-auto">
                    {strengthMemories.map((memory, i) => (
                      <PatternRow
                        key={memory.id}
                        memory={memory}
                        type="strength"
                        league={team.league}
                        testId={`memory-strength-${memory.id}`}
                        last={i === strengthMemories.length - 1}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Weaknesses */}
              <div className="border border-border">
                <div className="px-4 py-3 border-b border-border flex items-center gap-2">
                  <TrendingDown className="w-3.5 h-3.5 text-red-500 shrink-0" />
                  <span className="font-mono text-[10px] tracking-widest font-bold text-red-500">
                    KNOWN WEAKNESSES ({weaknessMemories.length})
                  </span>
                </div>
                {weaknessMemories.length === 0 ? (
                  <div className="p-8 text-center font-mono text-xs text-muted-foreground">
                    No confirmed weaknesses yet.
                  </div>
                ) : (
                  <div className="max-h-[600px] overflow-y-auto">
                    {weaknessMemories.map((memory, i) => (
                      <PatternRow
                        key={memory.id}
                        memory={memory}
                        type="weakness"
                        league={team.league}
                        testId={`memory-weakness-${memory.id}`}
                        last={i === weaknessMemories.length - 1}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ── 06 RECENT MATCHES ────────────────────────── */}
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
