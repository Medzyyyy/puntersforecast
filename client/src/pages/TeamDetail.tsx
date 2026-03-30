import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import {
  ArrowLeft, TrendingUp, TrendingDown, Target, Award, Activity, Calendar,
  Users, AlertTriangle, Shield, Zap, Clock, Home, ArrowLeftRight, Crosshair,
  CheckCircle2, XCircle, Flame, Thermometer, BarChart2
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

/** Determine if the team won, lost, or drew a match based on score + venue */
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

/** Convert numeric Elo strength value to a human-readable label */
function oppStrengthLabel(raw: string): string {
  const val = parseFloat(raw);
  if (isNaN(val) || val === 0) return 'All Opponents';
  if (val >= 1650) return 'vs. Elite Opponents';
  if (val >= 1500) return 'vs. Strong Opponents';
  if (val >= 1350) return 'vs. Average Opponents';
  return 'vs. Weaker Opponents';
}

/** Factor type extracted from insight text */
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

/** Strip known machine-generated prefixes and return clean, readable prose */
function cleanInsightText(raw: string): string {
  // Remove patterns like "Underestimated defense: " or "Overestimated offense: "
  let text = raw
    .replace(/^(Under|Over)estimated\s+[^:]+:\s*/i, '')
    .replace(/^[^:]+\s+was a critical factor in actual outcome:\s*/i, '')
    .replace(/Factor needs more weight in analysis\.?/gi, 'This factor carried more weight than expected.')
    .replace(/Factor was given too much weight\.?/gi, 'This factor was less decisive than expected.')
    .trim();

  // Capitalise first letter
  if (text.length > 0) text = text[0].toUpperCase() + text.slice(1);
  // Add period if missing
  if (text.length > 0 && !/[.!?]$/.test(text)) text += '.';
  return text || raw;
}

/** Human-readable label + icon for a factor type */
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

/** Whether a pattern has been tested at all */
function isTestedPattern(m: TeamDetailData['memories'][0]) {
  return (m.timesValidated + m.timesInvalidated) > 0;
}

// ── Pattern Card ────────────────────────────────────────────────────────────

function PatternCard({
  memory,
  type,
  league,
  testId,
}: {
  memory: TeamDetailData['memories'][0];
  type: 'strength' | 'weakness';
  league: string;
  testId: string;
}) {
  const factor = detectFactor(memory.insight);
  const { label, Icon } = factorMeta(factor, league);
  const cleanText = cleanInsightText(memory.insight);
  const oppLabel = oppStrengthLabel(memory.avgOpponentStrength);
  const total = memory.timesValidated + memory.timesInvalidated;
  const reliabilityPct = total > 0 ? Math.round((memory.timesValidated / total) * 100) : 0;
  const confidence = parseFloat(memory.confidenceScore) || 0;

  const accentColor = type === 'strength' ? 'text-green-500' : 'text-red-500';
  const barColor = reliabilityPct >= 70 ? 'bg-green-500' : reliabilityPct >= 50 ? 'bg-yellow-500' : 'bg-red-500';

  return (
    <div
      className="p-4 border-2 border-foreground rounded-none hover-elevate space-y-3"
      data-testid={testId}
    >
      {/* Factor label + confidence */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Icon className={`w-4 h-4 shrink-0 ${accentColor}`} />
          <span className={`text-xs font-mono font-bold uppercase tracking-wide ${accentColor}`}>
            {label}
          </span>
        </div>
        <span className={`text-xs font-mono font-bold ${accentColor}`}>
          {confidence.toFixed(0)}% reliable
        </span>
      </div>

      {/* Human-readable insight */}
      <p className="text-sm font-mono leading-relaxed text-foreground">
        {cleanText}
      </p>

      {/* Reliability bar + stats */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
          <span>{oppLabel}</span>
          {total > 0 && (
            <span className="flex items-center gap-2">
              <span className="flex items-center gap-1 text-green-500">
                <CheckCircle2 className="w-3 h-3" /> {memory.timesValidated}W
              </span>
              <span className="flex items-center gap-1 text-red-500">
                <XCircle className="w-3 h-3" /> {memory.timesInvalidated}L
              </span>
            </span>
          )}
        </div>
        {total > 0 && (
          <div className="h-1.5 w-full bg-muted rounded-none overflow-hidden">
            <div
              className={`h-full ${barColor} transition-all`}
              style={{ width: `${reliabilityPct}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main Component ──────────────────────────────────────────────────────────

export default function TeamDetail() {
  const [location] = useLocation();
  const teamName = decodeURIComponent(
    location.split('/analytics/team/')[1] || ''
  );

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

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background p-4 md:p-8">
        <div className="max-w-7xl mx-auto">
          <div className="font-mono text-center text-muted-foreground">
            LOADING TEAM DATA...
          </div>
        </div>
      </div>
    );
  }

  if (!teamData) {
    return (
      <div className="min-h-screen bg-background p-4 md:p-8">
        <div className="max-w-7xl mx-auto">
          <div className="font-mono text-center text-destructive">
            TEAM NOT FOUND
          </div>
        </div>
      </div>
    );
  }

  const { team, scoringBreakdown, memories, validationHistory, recentMatches } = teamData;

  // Machine accuracy for this team
  const gradedMatches = recentMatches.filter(m => m.machineResult === 'CORRECT' || m.machineResult === 'WRONG');
  const correctCount = gradedMatches.filter(m => m.machineResult === 'CORRECT').length;
  const machineAccuracyPct = gradedMatches.length > 0 ? Math.round((correctCount / gradedMatches.length) * 100) : null;

  // Last-5 form guide (team W/L/D, not machine result)
  const last5 = recentMatches.slice(0, 5);

  // Filter patterns: only show those with at least 1 tested game
  const testedMemories = memories.filter(isTestedPattern);
  const untestedCount = memories.length - testedMemories.length;
  const strengthMemories = testedMemories.filter(m => m.type === 'strength');
  const weaknessMemories = testedMemories.filter(m => m.type === 'weakness');

  return (
    <div className="min-h-screen bg-background p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <Link href="/analytics">
            <Button variant="ghost" className="font-mono" data-testid="button-back">
              <ArrowLeft className="w-4 h-4 mr-2" />
              BACK TO PUNTERS FORECAST
            </Button>
          </Link>
        </div>

        {/* Team Header Card */}
        <Card className="border-2 border-foreground rounded-none">
          <CardHeader>
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div>
                <CardTitle className="text-3xl font-mono font-bold" data-testid="text-team-name">
                  {team.name}
                </CardTitle>
                <p className="text-sm text-muted-foreground font-mono mt-1" data-testid="text-team-league">
                  {team.league}
                </p>
              </div>

              {/* Right side: accuracy + form */}
              <div className="flex flex-wrap items-start gap-4 sm:gap-6">
                {/* Machine Accuracy */}
                {machineAccuracyPct !== null && (
                  <div className="text-center" data-testid="stat-machine-accuracy">
                    <div className={`text-2xl font-mono font-bold ${
                      machineAccuracyPct >= 60 ? 'text-green-500' :
                      machineAccuracyPct >= 45 ? 'text-yellow-500' : 'text-red-500'
                    }`}>
                      {machineAccuracyPct}%
                    </div>
                    <div className="text-xs text-muted-foreground font-mono">
                      Machine Accuracy
                    </div>
                    <div className="text-xs text-muted-foreground font-mono">
                      ({correctCount}/{gradedMatches.length} picks)
                    </div>
                  </div>
                )}

                {/* Form guide */}
                {last5.length > 0 && (
                  <div>
                    <div className="text-xs text-muted-foreground font-mono mb-1">LAST {last5.length} RESULTS</div>
                    <div className="flex gap-1" data-testid="form-guide">
                      {last5.map((m, i) => {
                        const result = getMatchResult(m);
                        const color = result === 'W' ? 'bg-green-500 text-white' :
                                      result === 'L' ? 'bg-red-500 text-white' :
                                      result === 'D' ? 'bg-yellow-500 text-black' :
                                      'bg-muted text-muted-foreground';
                        return (
                          <div
                            key={i}
                            title={`${m.wasHome ? 'vs' : '@'} ${m.opponent} ${m.score}`}
                            className={`w-7 h-7 flex items-center justify-center text-xs font-mono font-bold rounded-none ${color}`}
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
          </CardHeader>
        </Card>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* Elo Power Rating */}
        <div>
          <div className="flex items-center gap-3 mb-4">
            <Target className="w-6 h-6" />
            <h2 className="text-2xl font-mono font-bold">ELO POWER RATING</h2>
          </div>

          <Card className="border-2 border-foreground rounded-none">
            <CardContent className="p-4 sm:p-6">
              {!eloData?.hasData ? (
                <div className="text-center p-8 text-muted-foreground font-mono">
                  {eloData?.message || "Loading Elo data..."}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
                    <div className="text-center p-4 border-2 border-foreground rounded-none">
                      <div className="text-xs text-muted-foreground font-mono mb-1">CURRENT ELO</div>
                      <div className="text-3xl sm:text-4xl font-mono font-bold text-primary" data-testid="text-current-elo">
                        {eloData.currentElo}
                      </div>
                      <div className="text-xs text-muted-foreground font-mono mt-1">
                        Power Rating
                      </div>
                    </div>

                    <div className="text-center p-4 border-2 border-foreground rounded-none bg-accent/10">
                      <div className="text-xs text-muted-foreground font-mono mb-1">LEAGUE RANK</div>
                      <div className="text-3xl sm:text-4xl font-mono font-bold text-blue-500" data-testid="text-league-rank">
                        {eloData.rank ? `#${eloData.rank}` : '—'}
                      </div>
                      <div className="text-xs text-muted-foreground font-mono mt-1">
                        {eloData.rank ? `of ${eloData.totalTeams} Teams` : 'Ranking pending'}
                      </div>
                    </div>

                    <div className="text-center p-4 border-2 border-foreground rounded-none">
                      <div className="text-xs text-muted-foreground font-mono mb-1">LAST CHANGE</div>
                      <div className={`text-3xl sm:text-4xl font-mono font-bold flex items-center justify-center gap-2 ${
                        eloData.eloChange7d && eloData.eloChange7d > 0 ? 'text-green-500' :
                        eloData.eloChange7d && eloData.eloChange7d < 0 ? 'text-red-500' : 'text-muted-foreground'
                      }`} data-testid="text-elo-change">
                        {eloData.trend === 'rising' && <TrendingUp className="w-6 h-6 sm:w-8 sm:h-8" />}
                        {eloData.trend === 'falling' && <TrendingDown className="w-6 h-6 sm:w-8 sm:h-8" />}
                        {eloData.eloChange7d && eloData.eloChange7d > 0 ? '+' : ''}{eloData.eloChange7d || 0}
                      </div>
                      <div className="text-xs text-muted-foreground font-mono mt-1">
                        {eloData.trend === 'rising' ? 'Rising' : eloData.trend === 'falling' ? 'Falling' : 'Stable'}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 sm:mt-6 p-3 sm:p-4 bg-muted/20 border-2 border-muted rounded-none">
                    <p className="text-xs font-mono text-muted-foreground leading-relaxed">
                      <strong>How Elo Ratings Work:</strong> Elo is a dynamic rating system that adjusts based on match outcomes.
                      Teams gain points for wins and lose points for losses, with adjustments weighted by opponent strength.
                      Higher ratings indicate stronger teams. Average rating is 1500 for most leagues.
                    </p>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* Team BPM (Box Plus/Minus) */}
        <div>
          <div className="flex items-center gap-3 mb-4">
            <Award className="w-6 h-6" />
            <h2 className="text-2xl font-mono font-bold">BOX PLUS/MINUS</h2>
          </div>

          <Card className="border-2 border-foreground rounded-none">
            <CardContent className="p-4 sm:p-6">
              {!bpmData?.hasData ? (
                <div className="text-center p-8 text-muted-foreground font-mono">
                  {bpmData?.message || "Loading BPM data..."}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
                    <div className="text-center p-4 border-2 border-foreground rounded-none">
                      <div className="text-xs text-muted-foreground font-mono mb-1">OFFENSIVE RATING</div>
                      <div className="text-3xl sm:text-4xl font-mono font-bold text-green-500" data-testid="text-offensive-rating">
                        {bpmData.offensiveRating?.toFixed(1)}
                      </div>
                      <div className="text-xs text-muted-foreground font-mono mt-1">
                        Avg Points Scored
                      </div>
                    </div>

                    <div className="text-center p-4 border-2 border-foreground rounded-none">
                      <div className="text-xs text-muted-foreground font-mono mb-1">DEFENSIVE RATING</div>
                      <div className="text-3xl sm:text-4xl font-mono font-bold text-red-500" data-testid="text-defensive-rating">
                        {bpmData.defensiveRating?.toFixed(1)}
                      </div>
                      <div className="text-xs text-muted-foreground font-mono mt-1">
                        Avg Points Allowed
                      </div>
                    </div>

                    <div className="text-center p-4 border-2 border-foreground rounded-none bg-accent/10">
                      <div className="text-xs text-muted-foreground font-mono mb-1">NET RATING</div>
                      <div className={`text-3xl sm:text-4xl font-mono font-bold ${
                        (bpmData.netRating ?? 0) > 0 ? 'text-green-500' :
                        (bpmData.netRating ?? 0) < 0 ? 'text-red-500' : 'text-muted-foreground'
                      }`} data-testid="text-net-rating">
                        {(bpmData.netRating ?? 0) > 0 ? '+' : ''}{bpmData.netRating?.toFixed(1)}
                      </div>
                      <div className="text-xs text-muted-foreground font-mono mt-1">
                        {bpmData.gamesPlayed} Games Analyzed
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 sm:mt-6 p-3 sm:p-4 bg-muted/20 border-2 border-muted rounded-none">
                    <p className="text-xs font-mono text-muted-foreground leading-relaxed">
                      <strong>How BPM Works:</strong> Box Plus/Minus measures a team's scoring differential per game.
                      Positive net rating means the team outscores opponents on average.
                      This metric directly influences AI prediction adjustments.
                    </p>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* Player Impact */}
        <div>
          <div className="flex items-center gap-3 mb-4">
            <Users className="w-6 h-6" />
            <h2 className="text-2xl font-mono font-bold">PLAYER IMPACT</h2>
          </div>

          {/* Injury Alert Banner */}
          {playerData?.hasData && (() => {
            const injured = playerData.players.filter(
              p => p.status !== 'ACTIVE' && p.status !== 'active'
            );
            if (injured.length === 0) return null;
            return (
              <div className="mb-3 border-2 border-red-500/60 rounded-none p-3 bg-red-500/5">
                <div className="flex items-center gap-2 mb-2">
                  <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
                  <span className="font-mono font-bold text-sm text-red-500">CURRENT INJURY REPORT</span>
                </div>
                <div className="space-y-1">
                  {injured.map((p, i) => (
                    <div key={i} className="flex items-center justify-between font-mono text-xs">
                      <span className="font-bold truncate">{p.playerName}</span>
                      <div className="flex items-center gap-2 shrink-0 ml-2">
                        {p.importanceRating >= 7 && (
                          <span className="text-red-400">
                            {p.importanceRating}/10 importance
                          </span>
                        )}
                        <Badge className="font-mono text-xs rounded-none bg-red-500 text-white">
                          {p.status}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="font-mono text-xs text-muted-foreground mt-2">
                  The Machine adjusts win probability and projected scores for these absences.
                </p>
              </div>
            );
          })()}

          <Card className="border-2 border-foreground rounded-none">
            <CardContent className="p-4 sm:p-6">
              {!playerData?.hasData ? (
                <div className="text-center p-8 text-muted-foreground font-mono">
                  {playerData?.message || "Loading player data..."}
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    {playerData.players.map((player, idx) => {
                      const isInjured = player.status !== 'ACTIVE' && player.status !== 'active';
                      return (
                        <div
                          key={`${player.playerName}-${idx}`}
                          className={`flex items-center justify-between p-3 border-2 rounded-none hover-elevate ${
                            isInjured ? 'border-red-500/50 bg-red-500/5' : 'border-foreground'
                          }`}
                          data-testid={`player-impact-${idx}`}
                        >
                          <div className="flex items-center gap-3 flex-1 min-w-0">
                            <div className={`w-8 h-8 shrink-0 flex items-center justify-center border-2 rounded-none font-mono font-bold text-sm ${
                              (player.importanceRating ?? 5) >= 8 ? 'border-red-500 text-red-500' :
                              (player.importanceRating ?? 5) >= 6 ? 'border-yellow-500 text-yellow-500' :
                              (player.importanceRating ?? 5) >= 4 ? 'border-blue-500 text-blue-500' :
                              'border-muted text-muted-foreground'
                            }`} data-testid={`player-importance-${idx}`}>
                              {player.importanceRating ?? '?'}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-bold text-sm truncate" data-testid={`player-name-${idx}`}>
                                  {player.playerName}
                                </span>
                                {isInjured && (
                                  <Badge className="font-mono text-xs rounded-none bg-red-500 text-white shrink-0">
                                    {player.status}
                                  </Badge>
                                )}
                              </div>
                              <span className="font-mono text-xs text-muted-foreground">
                                {player.roleTag} · {player.projectedMinutes.toFixed(0)} MIN
                                {player.injuryDescription && (
                                  <span className="text-red-400"> · {player.injuryDescription}</span>
                                )}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <div className="text-right">
                              <div className="font-mono text-xs text-muted-foreground">IMPORTANCE</div>
                              <div className={`font-mono font-bold text-sm ${
                                (player.importanceRating ?? 5) >= 8 ? 'text-red-500' :
                                (player.importanceRating ?? 5) >= 6 ? 'text-yellow-500' :
                                (player.importanceRating ?? 5) >= 4 ? 'text-blue-500' :
                                'text-muted-foreground'
                              }`}>
                                {player.importanceRating ?? '—'}/10
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-mono text-xs text-muted-foreground">NET/100</div>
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
                  </div>

                  <div className="mt-4 sm:mt-6 p-3 sm:p-4 bg-muted/20 border-2 border-muted rounded-none">
                    <div className="flex items-start gap-2">
                      <Shield className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
                      <p className="text-xs font-mono text-muted-foreground leading-relaxed">
                        <strong>Importance Rating (1-10)</strong> reflects a player's contribution to team outcomes — combining minutes played and net impact per 100 possessions. Rating 8+ = franchise player; 6-7 = key starter; 4-5 = rotation contributor; 1-3 = bench role. Injured players rated 7+ trigger automatic score and win probability adjustments in The Machine.
                      </p>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* Player Patterns — NBA only */}
        {playerPatternsData && playerPatternsData.league === 'NBA' && (
          <>
            <div>
              <div className="flex items-center gap-3 mb-2">
                <BarChart2 className="w-6 h-6" />
                <h2 className="text-xl sm:text-2xl font-mono font-bold">PLAYER PATTERNS</h2>
              </div>
              <p className="text-xs font-mono text-muted-foreground mb-4">
                Statistical tendencies derived from historical box scores — last 10 games, situational splits, and recent form.
              </p>

              {!playerPatternsData.hasData ? (
                <Card className="border-2 border-foreground rounded-none">
                  <CardContent className="p-6 text-center font-mono text-muted-foreground text-sm">
                    {playerPatternsData.message || "No player pattern data available yet."}
                  </CardContent>
                </Card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {playerPatternsData.players.map((player, idx) => {
                    const trendColor =
                      player.trendLabel === 'HOT' ? 'text-orange-500' :
                      player.trendLabel === 'COLD' ? 'text-blue-400' :
                      'text-muted-foreground';

                    const TrendIcon =
                      player.trendLabel === 'HOT' ? Flame :
                      player.trendLabel === 'COLD' ? Thermometer :
                      Activity;

                    const consistencyColor =
                      player.consistencyScore >= 70 ? 'text-green-500' :
                      player.consistencyScore >= 45 ? 'text-yellow-500' :
                      'text-red-400';

                    const homeVsAwayDiff =
                      player.homeAvgPts !== null && player.awayAvgPts !== null
                        ? player.homeAvgPts - player.awayAvgPts
                        : null;

                    const b2bVsRestedDiff =
                      player.b2bAvgPts !== null && player.restedAvgPts !== null
                        ? player.b2bAvgPts - player.restedAvgPts
                        : null;

                    return (
                      <Card
                        key={player.playerName}
                        className="border-2 border-foreground rounded-none"
                        data-testid={`player-pattern-${idx}`}
                      >
                        <CardContent className="p-4 space-y-3">
                          {/* Header: name + trend indicator */}
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div>
                              <div className="font-mono font-bold text-sm" data-testid={`player-pattern-name-${idx}`}>
                                {player.playerName}
                              </div>
                              <div className="font-mono text-xs text-muted-foreground mt-0.5">
                                {player.isStarter ? 'STARTER' : 'BENCH'} · {player.gamesAnalyzed}G
                              </div>
                            </div>
                            <div className={`flex items-center gap-1 font-mono font-bold text-xs ${trendColor}`} data-testid={`player-pattern-trend-${idx}`}>
                              <TrendIcon className="w-3.5 h-3.5" />
                              {player.trendLabel}
                              {player.trendDelta !== 0 && (
                                <span className="text-xs">
                                  ({player.trendDelta > 0 ? '+' : ''}{player.trendDelta} pts)
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Last-10 averages */}
                          <div>
                            <div className="font-mono text-xs text-muted-foreground mb-1.5">LAST 10 AVG</div>
                            <div className="grid grid-cols-4 gap-1 text-center">
                              {[
                                { label: 'PTS', value: player.last10Avg.points },
                                { label: 'REB', value: player.last10Avg.rebounds },
                                { label: 'AST', value: player.last10Avg.assists },
                                { label: 'MIN', value: player.last10Avg.minutes },
                              ].map(stat => (
                                <div key={stat.label} className="border border-border rounded-none p-1">
                                  <div className="font-mono font-bold text-sm">{stat.value}</div>
                                  <div className="font-mono text-xs text-muted-foreground">{stat.label}</div>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Situational splits */}
                          <div className="space-y-1.5">
                            <div className="font-mono text-xs text-muted-foreground">SPLITS (PTS)</div>

                            {/* Home vs Away */}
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
                                    <span className={homeVsAwayDiff > 0 ? 'text-green-500' : 'text-red-400'}>
                                      ({homeVsAwayDiff > 0 ? '+' : ''}{homeVsAwayDiff.toFixed(1)})
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}

                            {/* B2B vs Rested */}
                            {player.b2bGamesCount >= 1 && player.restedAvgPts !== null && (
                              <div className="flex items-center justify-between font-mono text-xs">
                                <span className="flex items-center gap-1 text-muted-foreground">
                                  <Clock className="w-3 h-3" /> B2B/RESTED
                                </span>
                                <span className="flex items-center gap-2">
                                  <span className={`font-bold ${player.b2bAvgPts !== null && player.b2bAvgPts < (player.restedAvgPts ?? 0) - 2 ? 'text-red-400' : ''}`}>
                                    {player.b2bAvgPts ?? '—'}
                                  </span>
                                  <span className="text-muted-foreground">/</span>
                                  <span className="font-bold">{player.restedAvgPts}</span>
                                  {b2bVsRestedDiff !== null && Math.abs(b2bVsRestedDiff) >= 1.5 && (
                                    <span className={b2bVsRestedDiff > 0 ? 'text-green-500' : 'text-red-400'}>
                                      ({b2bVsRestedDiff > 0 ? '+' : ''}{b2bVsRestedDiff.toFixed(1)})
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}
                          </div>

                          {/* Consistency score */}
                          <div className="flex items-center justify-between font-mono text-xs">
                            <span className="text-muted-foreground">CONSISTENCY</span>
                            <span className={`font-bold ${consistencyColor}`} data-testid={`player-consistency-${idx}`}>
                              {player.consistencyScore}/100
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-muted rounded-none overflow-hidden">
                            <div
                              className={`h-full transition-all ${
                                player.consistencyScore >= 70 ? 'bg-green-500' :
                                player.consistencyScore >= 45 ? 'bg-yellow-500' :
                                'bg-red-400'
                              }`}
                              style={{ width: `${player.consistencyScore}%` }}
                            />
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>

            {/* ASCII Divider */}
            <div className="font-mono text-muted-foreground text-xs">
              ═══════════════════════════════════════════════════════════════════════
            </div>
          </>
        )}

        {/* Validated Patterns */}
        <div>
          <div className="flex items-center gap-3 mb-2">
            <Activity className="w-6 h-6" />
            <h2 className="text-xl sm:text-2xl font-mono font-bold">VALIDATED PATTERNS</h2>
          </div>
          <p className="text-xs font-mono text-muted-foreground mb-4">
            Patterns The Machine has learned about {team.name} — tested across real games and ranked by reliability.
            {untestedCount > 0 && (
              <span className="ml-1 text-muted-foreground/60">
                ({untestedCount} pattern{untestedCount !== 1 ? 's' : ''} awaiting first game test not shown.)
              </span>
            )}
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
            {/* Strengths */}
            <Card className="border-2 border-green-500 rounded-none">
              <CardHeader className="pb-2">
                <CardTitle className="text-lg font-mono flex items-center gap-2">
                  <TrendingUp className="w-5 h-5 text-green-500" />
                  PROVEN STRENGTHS
                  <span className="text-sm font-normal text-muted-foreground">({strengthMemories.length})</span>
                </CardTitle>
                <p className="text-xs text-muted-foreground font-mono">
                  Edges the AI has confirmed hold up in real matches
                </p>
              </CardHeader>
              <CardContent className="space-y-3 max-h-[600px] overflow-y-auto">
                {strengthMemories.length === 0 ? (
                  <div className="text-center p-8 text-muted-foreground font-mono text-sm space-y-2">
                    <TrendingUp className="w-8 h-8 mx-auto opacity-30" />
                    <p>No confirmed strengths yet.</p>
                    <p className="text-xs">Patterns are confirmed after The Machine uses them in a prediction and is correct.</p>
                  </div>
                ) : (
                  strengthMemories.map((memory) => (
                    <PatternCard
                      key={memory.id}
                      memory={memory}
                      type="strength"
                      league={team.league}
                      testId={`memory-strength-${memory.id}`}
                    />
                  ))
                )}
              </CardContent>
            </Card>

            {/* Weaknesses */}
            <Card className="border-2 border-red-500 rounded-none">
              <CardHeader className="pb-2">
                <CardTitle className="text-lg font-mono flex items-center gap-2">
                  <TrendingDown className="w-5 h-5 text-red-500" />
                  KNOWN WEAKNESSES
                  <span className="text-sm font-normal text-muted-foreground">({weaknessMemories.length})</span>
                </CardTitle>
                <p className="text-xs text-muted-foreground font-mono">
                  Vulnerabilities the AI has identified through post-match analysis
                </p>
              </CardHeader>
              <CardContent className="space-y-3 max-h-[600px] overflow-y-auto">
                {weaknessMemories.length === 0 ? (
                  <div className="text-center p-8 text-muted-foreground font-mono text-sm space-y-2">
                    <TrendingDown className="w-8 h-8 mx-auto opacity-30" />
                    <p>No confirmed weaknesses yet.</p>
                    <p className="text-xs">Weaknesses are identified when a prediction fails and the post-match analysis finds a pattern.</p>
                  </div>
                ) : (
                  weaknessMemories.map((memory) => (
                    <PatternCard
                      key={memory.id}
                      memory={memory}
                      type="weakness"
                      league={team.league}
                      testId={`memory-weakness-${memory.id}`}
                    />
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* Recent Matches */}
        <div>
          <div className="flex items-center gap-3 mb-4">
            <Calendar className="w-6 h-6" />
            <h2 className="text-xl sm:text-2xl font-mono font-bold">RECENT GRADED MATCHES</h2>
          </div>

          <Card className="border-2 border-foreground rounded-none w-full">
            <CardContent className="p-0 overflow-hidden">
              <div className="overflow-x-auto -webkit-overflow-scrolling-touch w-full">
                <table className="w-full font-mono text-xs sm:text-sm min-w-[640px]">
                  <thead>
                    <tr className="border-b-2 border-foreground bg-muted/50">
                      <th className="p-3 text-left font-bold">DATE</th>
                      <th className="p-3 text-left font-bold">MATCHUP</th>
                      <th className="p-3 text-center font-bold">SCORE</th>
                      <th className="p-3 text-center font-bold">RESULT</th>
                      <th className="p-3 text-center font-bold">MACHINE PICK</th>
                      <th className="p-3 text-center font-bold">MACHINE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentMatches.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-muted-foreground">
                          No graded matches yet
                        </td>
                      </tr>
                    ) : (
                      recentMatches.map((match, idx) => {
                        let predictedTeam = 'N/A';
                        const pickLower = match.machinePick?.toLowerCase();
                        if (pickLower === 'home') {
                          predictedTeam = match.wasHome ? team.name : match.opponent;
                        } else if (pickLower === 'away') {
                          predictedTeam = match.wasHome ? match.opponent : team.name;
                        }

                        const teamResult = getMatchResult(match);

                        return (
                          <tr key={match.matchId} className="border-b border-border last:border-b-0 hover-elevate">
                            <td className="p-3 text-muted-foreground">{match.date}</td>
                            <td className="p-3">
                              {match.wasHome ? (
                                <span><strong>{team.name}</strong> vs {match.opponent}</span>
                              ) : (
                                <span>{match.opponent} @ <strong>{team.name}</strong></span>
                              )}
                            </td>
                            <td className="p-3 text-center font-bold">{match.score}</td>
                            <td className="p-3 text-center">
                              {teamResult ? (
                                <span className={`px-2 py-0.5 rounded-none border font-bold text-xs ${
                                  teamResult === 'W' ? 'border-green-500 text-green-500 bg-green-500/10' :
                                  teamResult === 'L' ? 'border-red-500 text-red-500 bg-red-500/10' :
                                  'border-yellow-500 text-yellow-500 bg-yellow-500/10'
                                }`}>
                                  {teamResult}
                                </span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            <td className="p-3 text-center text-xs text-muted-foreground">{predictedTeam}</td>
                            <td className="p-3 text-center">
                              <span className={`px-2 py-0.5 rounded-none border font-bold text-xs ${
                                match.machineResult === 'CORRECT'
                                  ? 'border-green-500 text-green-500 bg-green-500/10'
                                  : match.machineResult === 'WRONG'
                                  ? 'border-red-500 text-red-500 bg-red-500/10'
                                  : 'border-muted text-muted-foreground'
                              }`}>
                                {match.machineResult}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
