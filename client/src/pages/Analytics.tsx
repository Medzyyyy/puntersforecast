import { useQuery, useMutation } from "@tanstack/react-query";
import { Brain, Calendar, RefreshCw, TrendingUp, TrendingDown, Target, Gauge, Minus, Lock, Trophy, Medal, Crown, History, X, AlertTriangle, Shield, Activity as ActivityIcon, CheckCircle2, XCircle, ChevronDown, ChevronUp, Unlock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useState } from "react";
import { Link } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { RankTag } from "@/components/RankTag";

interface AnalyticsData {
  teamRankings: Array<{
    teamName: string;
    league: string;
    eloRating: number;
    eloChange: number;
    wins: number;
    losses: number;
    record: string;
  }>;
  dailyPerformance: Array<{
    date: string;
    wins: number;
    losses: number;
    winRate: string;
    units: string;
    roi: string;
  }>;
  biggestMovers?: {
    up: {
      teamName: string;
      league: string;
      eloRating: number;
      eloChange: number;
      wins: number;
      losses: number;
      record: string;
    };
    down: {
      teamName: string;
      league: string;
      eloRating: number;
      eloChange: number;
      wins: number;
      losses: number;
      record: string;
    };
  };
}


interface ModeratorTip {
  id: string;
  moderatorId: string;
  tipType: string;
  league: string | null;
  matchId: string | null;
  description: string;
  odds: number;
  stake: number;
  status: 'pending' | 'won' | 'lost' | 'push' | 'void';
  profitLoss: number | null;
  notes: string | null;
  eventDate: string;
  gradedAt: string | null;
  createdAt: string;
}

interface ModeratorTipStats {
  totalTips: number;
  won: number;
  lost: number;
  push: number;
  pending: number;
  winRate: number;
  unitsProfitLoss: number;
}

interface UpcomingMatch {
  id: string;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  league: string;
  startTime: string;
  status: string;
}

interface SpreadPrediction {
  id: string;
  matchId: string;
  league: string;
  predictedHomeScore: number;
  predictedAwayScore: number;
  predictedSpread: number;
  predictedTotal: number;
  spreadConfidence: number;
  totalConfidence: number;
  spreadResult: string | null;
  analysis?: string | null;
  homeTeamForm?: string | null;
  awayTeamForm?: string | null;
  keyFactors?: string | null;
  injuries?: string | null;
  h2hSummary?: string | null;
  totalResult: string | null;
  homeTeamName: string;
  awayTeamName: string;
  matchStartTime: string;
  matchStatus: string;
  actualHomeScore?: number;
  actualAwayScore?: number;
}

interface SpreadPredictionStats {
  totalPredictions: number;
  gradedPredictions: number;
  spreadWins: number;
  spreadLosses: number;
  totalWins: number;
  totalLosses: number;
  avgSpreadError: number | null;
  avgTotalError: number | null;
}

interface AccuracyData {
  overall: {
    totalGraded: number;
    totalCorrect: number;
    accuracy: number;
  };
  byLeague: Array<{
    league: string;
    totalGraded: number;
    totalCorrect: number;
    accuracy: number;
  }>;
  spreadPredictions: {
    total: number;
    spreadWins: number;
    spreadLosses: number;
    totalWins: number;
    totalLosses: number;
    avgSpreadError: number | null;
    avgTotalError: number | null;
  };
  recent7Days: {
    totalGraded: number;
    totalCorrect: number;
    accuracy: number;
  };
  currentStreak: number;
  bestStreak: number;
  calibration?: {
    brierScore: number | null;
    buckets: Array<{
      range: string;
      total: number;
      correct: number;
      accuracy: number;
    }>;
  };
}

interface InjuryReportData {
  fetchedAt: string;
  leagues: Array<{
    league: string;
    games: Array<{
      matchId: string;
      homeTeam: string;
      awayTeam: string;
      startTime: string;
      injuries: Array<{
        playerName: string;
        teamName: string;
        status: string;
        description: string;
        importanceRating: number | null;
        tier: string;
      }>;
    }>;
  }>;
}

function CollapsibleSection({ children, title, icon, extra, defaultCollapsed = true }: {
  children: React.ReactNode;
  title: string;
  icon: React.ReactNode;
  extra?: React.ReactNode;
  defaultCollapsed?: boolean;
}) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  return (
    <div>
      <div
        className="flex items-center justify-between gap-2 flex-wrap mb-3 sm:mb-4 cursor-pointer select-none"
        onClick={() => setCollapsed(c => !c)}
        role="button"
        tabIndex={0}
        onKeyDown={e => e.key === 'Enter' && setCollapsed(c => !c)}
      >
        <div className="flex items-center gap-2 sm:gap-3">
          {icon}
          <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">{title}</h2>
        </div>
        <div className="flex items-center gap-2">
          {extra && <div onClick={e => e.stopPropagation()}>{extra}</div>}
          {collapsed
            ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
            : <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />
          }
        </div>
      </div>
      {!collapsed && children}
    </div>
  );
}

interface UnlockedPrediction {
  matchId: string;
  match: {
    homeTeam: string;
    awayTeam: string;
    league: string;
    startTime: string;
    status: string;
    scoreHome: number | null;
    scoreAway: number | null;
  };
  prediction: {
    machinePick: string;
    confidencePct: number;
    rationaleBullets: string[];
    fullAnalysis: string | null;
    projectedHomeScore: number | null;
    projectedAwayScore: number | null;
  };
  userPick: {
    choice: string;
    wasCorrect: boolean | null;
  };
}

function UnlockedPredictionsSection() {
  const { user } = useAuth();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data, isLoading } = useQuery<{ predictions: UnlockedPrediction[] }>({
    queryKey: ['/api/predictions/unlocked'],
    enabled: !!user,
  });

  const toggle = (id: string) => setExpandedId(prev => prev === id ? null : id);

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

  const pickLabel = (pick: string, homeTeam: string, awayTeam: string) => {
    if (pick === 'HOME') return homeTeam;
    if (pick === 'AWAY') return awayTeam;
    return pick;
  };

  return (
    <div className="mb-6" data-testid="unlocked-predictions-section">
      <CollapsibleSection
        title="UPCOMING PREDICTIONS"
        icon={<Unlock className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />}
        extra={<Badge variant="outline" className="text-xs font-mono">UNLOCKED BY PICKS</Badge>}
      >

      {!user ? (
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-6 flex flex-col items-center gap-3 text-center">
            <Lock className="w-8 h-8 text-muted-foreground" />
            <div className="font-mono text-sm text-muted-foreground">
              Log in and make picks to unlock The Machine's full analysis
            </div>
            <Link href="/">
              <Button size="sm" variant="outline" className="font-mono">MAKE YOUR PICKS</Button>
            </Link>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-6 text-center font-mono text-muted-foreground">
            Loading predictions...
          </CardContent>
        </Card>
      ) : !data?.predictions.length ? (
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-6 flex flex-col items-center gap-3 text-center">
            <Lock className="w-8 h-8 text-muted-foreground" />
            <div className="font-mono text-sm text-muted-foreground">
              No upcoming predictions unlocked yet — make picks on today's matches to reveal The Machine's full analysis here
            </div>
            <Link href="/">
              <Button size="sm" variant="outline" className="font-mono">GO TO PICKS</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {data.predictions.map((item) => {
            const isExpanded = expandedId === item.matchId;
            const { match, prediction, userPick } = item;
            const machinePickLabel = pickLabel(prediction.machinePick, match.homeTeam, match.awayTeam);
            const isGraded = userPick.wasCorrect !== null;
            const isCorrect = userPick.wasCorrect === true;
            const isLive = match.status === 'LIVE';
            const isFinal = match.status === 'FINAL' || match.status === 'COMPLETED';

            return (
              <Card key={item.matchId} className="border-2 border-foreground rounded-none" data-testid={`prediction-card-${item.matchId}`}>
                {/* Header row — always visible */}
                <button
                  className="w-full text-left p-3 sm:p-4"
                  onClick={() => toggle(item.matchId)}
                  data-testid={`button-expand-prediction-${item.matchId}`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    {/* Left: match info */}
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <Badge variant="outline" className="font-mono text-xs shrink-0">{match.league}</Badge>
                      <span className="font-mono font-bold text-sm truncate">
                        {match.homeTeam} <span className="text-muted-foreground font-normal">vs</span> {match.awayTeam}
                      </span>
                      {isLive && (
                        <span className="flex items-center gap-1 font-mono text-xs text-green-500 shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse inline-block" />
                          LIVE
                        </span>
                      )}
                      {isFinal && match.scoreHome !== null && match.scoreAway !== null && (
                        <span className="font-mono text-xs text-muted-foreground shrink-0">
                          {match.scoreAway}–{match.scoreHome} FT
                        </span>
                      )}
                    </div>

                    {/* Right: result + expand */}
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-xs text-muted-foreground">{formatDate(match.startTime)}</span>
                      {isGraded ? (
                        isCorrect ? (
                          <CheckCircle2 className="w-4 h-4 text-green-500" />
                        ) : (
                          <XCircle className="w-4 h-4 text-red-500" />
                        )
                      ) : (
                        <span className="font-mono text-xs text-muted-foreground">PENDING</span>
                      )}
                      {isExpanded
                        ? <ChevronUp className="w-4 h-4 text-muted-foreground" />
                        : <ChevronDown className="w-4 h-4 text-muted-foreground" />
                      }
                    </div>
                  </div>
                </button>

                {/* Expanded content */}
                {isExpanded && (
                  <CardContent className="border-t border-border pt-4 pb-4 px-3 sm:px-4 space-y-4">
                    {/* Machine pick + your pick side by side */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-3 border border-border">
                        <div className="font-mono text-[10px] text-muted-foreground mb-1 tracking-widest">THE MACHINE PICKED</div>
                        <div className="font-mono font-bold text-sm">{machinePickLabel}</div>
                        <div className="font-mono text-xs text-muted-foreground mt-1">{prediction.confidencePct}% confidence</div>
                      </div>
                      <div className={`p-3 border ${isGraded ? (isCorrect ? 'border-green-500/40 bg-green-500/5' : 'border-red-500/40 bg-red-500/5') : 'border-border'}`}>
                        <div className="font-mono text-[10px] text-muted-foreground mb-1 tracking-widest">YOUR PICK</div>
                        <div className="font-mono font-bold text-sm">{pickLabel(userPick.choice, match.homeTeam, match.awayTeam)}</div>
                        <div className={`font-mono text-xs mt-1 ${isGraded ? (isCorrect ? 'text-green-500' : 'text-red-500') : 'text-muted-foreground'}`}>
                          {isGraded ? (isCorrect ? '+1★ Correct' : 'Wrong') : 'Awaiting result'}
                        </div>
                      </div>
                    </div>

                    {/* Projected scores */}
                    {(prediction.projectedHomeScore !== null || prediction.projectedAwayScore !== null) && (
                      <div className="p-3 border border-border">
                        <div className="font-mono text-[10px] text-muted-foreground mb-2 tracking-widest">PROJECTED SCORE</div>
                        <div className="font-mono text-sm font-bold">
                          {match.awayTeam} <span className="text-muted-foreground font-normal">–</span> {match.homeTeam}
                        </div>
                        <div className="font-mono text-lg font-bold mt-1">
                          {prediction.projectedAwayScore !== null ? prediction.projectedAwayScore.toFixed(0) : '–'}
                          <span className="text-muted-foreground mx-2">vs</span>
                          {prediction.projectedHomeScore !== null ? prediction.projectedHomeScore.toFixed(0) : '–'}
                        </div>
                      </div>
                    )}

                    {/* Key factors */}
                    {prediction.rationaleBullets?.length > 0 && (
                      <div>
                        <div className="font-mono text-[10px] text-muted-foreground mb-2 tracking-widest">KEY FACTORS</div>
                        <ul className="space-y-1">
                          {prediction.rationaleBullets.map((bullet, i) => (
                            <li key={i} className="flex items-start gap-2 font-mono text-xs text-muted-foreground">
                              <span className="text-foreground/40 shrink-0 mt-0.5">›</span>
                              <span>{bullet}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Full analysis */}
                    {prediction.fullAnalysis && (
                      <div className="border-t border-border pt-4">
                        <div className="font-mono text-[10px] text-muted-foreground mb-2 tracking-widest">THE MACHINE'S ANALYSIS</div>
                        <p className="font-mono text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">
                          {prediction.fullAnalysis}
                        </p>
                      </div>
                    )}

                    {/* Link to full detail */}
                    {(isFinal || isLive) && (
                      <div className="border-t border-border pt-3">
                        <Link href={`/completed/${item.matchId}`}>
                          <Button variant="outline" size="sm" className="font-mono text-xs">
                            VIEW FULL MATCH RECAP
                          </Button>
                        </Link>
                      </div>
                    )}
                  </CardContent>
                )}
              </Card>
            );
          })}
        </div>
      )}
      </CollapsibleSection>
    </div>
  );
}

function AccuracyDashboard() {
  const { data, isLoading } = useQuery<AccuracyData>({
    queryKey: ['/api/accuracy'],
  });

  if (isLoading) {
    return (
      <Card className="border-2 border-foreground rounded-none mb-6">
        <CardContent className="p-6">
          <div className="text-center text-muted-foreground font-mono">Loading accuracy stats...</div>
        </CardContent>
      </Card>
    );
  }

  if (!data) return null;

  const spreadTotal = data.spreadPredictions.total;
  const spreadAccuracy = spreadTotal > 0 ? Math.round((data.spreadPredictions.spreadWins / spreadTotal) * 1000) / 10 : 0;
  const totalsAccuracy = spreadTotal > 0 ? Math.round((data.spreadPredictions.totalWins / spreadTotal) * 1000) / 10 : 0;

  return (
    <div className="mb-6" data-testid="accuracy-dashboard">
      <div className="flex items-center gap-2 sm:gap-3 mb-3 sm:mb-4">
        <Target className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
        <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">PREDICTION ACCURACY</h2>
        <Badge variant="outline" className="text-xs font-mono">LIVE STATS</Badge>
      </div>

      <Card className="border-2 border-foreground rounded-none">
        <CardContent className="p-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
            <div className="text-center p-3 border border-border">
              <div className="font-mono text-2xl sm:text-3xl font-bold text-primary" data-testid="overall-accuracy">
                {data.overall.accuracy}%
              </div>
              <div className="font-mono text-xs text-muted-foreground">OVERALL ACCURACY</div>
              <div className="font-mono text-xs text-muted-foreground mt-1">
                {data.overall.totalCorrect}/{data.overall.totalGraded} picks
              </div>
            </div>
            <div className="text-center p-3 border border-border">
              <div className="font-mono text-2xl sm:text-3xl font-bold text-green-500" data-testid="recent-accuracy">
                {data.recent7Days.accuracy}%
              </div>
              <div className="font-mono text-xs text-muted-foreground">LAST 7 DAYS</div>
              <div className="font-mono text-xs text-muted-foreground mt-1">
                {data.recent7Days.totalCorrect}/{data.recent7Days.totalGraded} picks
              </div>
            </div>
            <div className="text-center p-3 border border-border">
              <div className="font-mono text-2xl sm:text-3xl font-bold" data-testid="current-streak">
                {data.currentStreak}
              </div>
              <div className="font-mono text-xs text-muted-foreground">CURRENT STREAK</div>
              <div className="font-mono text-xs text-muted-foreground mt-1">
                Best: {data.bestStreak}
              </div>
            </div>
            <div className="text-center p-3 border border-border">
              <div className="font-mono text-2xl sm:text-3xl font-bold text-blue-500" data-testid="spread-accuracy">
                {spreadAccuracy}%
              </div>
              <div className="font-mono text-xs text-muted-foreground">SPREAD ATS</div>
              <div className="font-mono text-xs text-muted-foreground mt-1">
                {data.spreadPredictions.spreadWins}/{spreadTotal} covers
              </div>
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <div className="font-mono text-xs text-muted-foreground mb-2">ACCURACY BY LEAGUE</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {data.byLeague.map(league => (
                <div key={league.league} className="flex items-center justify-between p-2 bg-muted/30" data-testid={`accuracy-${league.league.toLowerCase()}`}>
                  <Badge variant="outline" className="font-mono text-xs">{league.league}</Badge>
                  <div className="font-mono text-sm">
                    <span className={league.accuracy >= 55 ? 'text-green-500' : league.accuracy >= 50 ? 'text-yellow-500' : 'text-red-500'}>
                      {league.accuracy}%
                    </span>
                    <span className="text-xs text-muted-foreground ml-1">({league.totalGraded})</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {data.calibration && (
            <div className="border-t border-border pt-4 mt-4">
              <div className="flex items-center justify-between mb-3">
                <div className="font-mono text-xs text-muted-foreground">CONFIDENCE CALIBRATION</div>
                {data.calibration.brierScore !== null && (
                  <div className="font-mono text-xs">
                    Brier Score: <span className={data.calibration.brierScore < 0.25 ? 'text-green-500' : data.calibration.brierScore < 0.35 ? 'text-yellow-500' : 'text-red-500'}>
                      {data.calibration.brierScore.toFixed(3)}
                    </span>
                    <span className="text-muted-foreground ml-1">(lower is better)</span>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {data.calibration.buckets.map((bucket, idx) => (
                  <div key={bucket.range} className="text-center p-2 bg-muted/30" data-testid={`calibration-${bucket.range}`}>
                    <div className="font-mono text-xs text-muted-foreground mb-1">{bucket.range}%</div>
                    <div className={`font-mono text-sm font-bold ${bucket.accuracy >= parseInt(bucket.range.split('-')[0]) ? 'text-green-500' : 'text-yellow-500'}`}>
                      {bucket.accuracy}%
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {bucket.correct}/{bucket.total}
                    </div>
                    <div className="w-full bg-muted h-1 mt-1 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-primary" 
                        style={{ width: `${Math.min(100, bucket.accuracy)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="font-mono text-xs text-muted-foreground text-center mt-2">
                Well-calibrated predictions show higher accuracy at higher confidence levels
              </div>
            </div>
          )}

          <div className="border-t border-border pt-4 mt-4">
            <div className="font-mono text-xs text-muted-foreground text-center">
              Predictions are generated by The Machine using multi-factor analysis including Elo ratings, team statistics, injury reports, and historical performance data.
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function AILinesSection() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [leagueFilter, setLeagueFilter] = useState<string>('ALL');
  const isModerator = user?.isModerator || user?.isAdmin;
  
  const { data, isLoading } = useQuery<{ pending: SpreadPrediction[]; graded: SpreadPrediction[]; stats: SpreadPredictionStats }>({
    queryKey: ['/api/spread-predictions'],
  });

  const { data: historyData, isLoading: isLoadingHistory } = useQuery<{ graded: SpreadPrediction[]; stats: SpreadPredictionStats }>({
    queryKey: ['/api/spread-predictions/history'],
    enabled: showHistoryModal,
  });

  const generateAllMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest('POST', '/api/spread-predictions/generate-all');
      return response.json();
    },
    onSuccess: (data: any) => {
      toast({ title: `Generated ${data.created} AI Lines`, description: data.remaining > 0 ? `${data.remaining} more matches remaining` : undefined });
      queryClient.invalidateQueries({ queryKey: ['/api/spread-predictions'] });
    },
    onError: () => {
      toast({ title: "Failed to generate AI Lines", variant: "destructive" });
    },
  });

  const gradeMutation = useMutation({
    mutationFn: async ({ id, spreadResult, totalResult, actualHomeScore, actualAwayScore }: {
      id: string;
      spreadResult: string;
      totalResult: string;
      actualHomeScore?: number;
      actualAwayScore?: number;
    }) => {
      const response = await apiRequest('PATCH', `/api/spread-predictions/${id}/grade`, {
        spreadResult,
        totalResult,
        actualHomeScore,
        actualAwayScore,
      });
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Prediction graded successfully" });
      queryClient.invalidateQueries({ queryKey: ['/api/spread-predictions'] });
    },
    onError: () => {
      toast({ title: "Failed to grade prediction", variant: "destructive" });
    },
  });

  const autoGradeAllMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest('POST', '/api/spread-predictions/auto-grade-all');
      return response.json();
    },
    onSuccess: (data: any) => {
      toast({ 
        title: `Auto-graded ${data.gradedCount} AI Lines`, 
        description: data.errorCount > 0 ? `${data.errorCount} errors` : undefined 
      });
      queryClient.invalidateQueries({ queryKey: ['/api/spread-predictions'] });
    },
    onError: () => {
      toast({ title: "Failed to auto-grade AI Lines", variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div>
        <div className="flex items-center gap-2 sm:gap-3 mb-3 sm:mb-4">
          <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
          <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">AI LINES</h2>
        </div>
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-6">
            <div className="text-center text-muted-foreground font-mono">Loading AI Lines...</div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const allPending = data?.pending || [];
  const allGraded = data?.graded || [];
  const stats = data?.stats;
  
  // Filter by league
  const pending = leagueFilter === 'ALL' 
    ? allPending 
    : allPending.filter(p => p.league === leagueFilter);
  const graded = leagueFilter === 'ALL' 
    ? allGraded 
    : allGraded.filter(p => p.league === leagueFilter);
  
  // Get unique leagues for filter buttons
  const availableLeagues = Array.from(new Set([...allPending, ...allGraded].map(p => p.league))).sort();

  const formatSpread = (spread: number) => {
    if (spread === 0) return "PK";
    return spread > 0 ? `+${spread.toFixed(1)}` : spread.toFixed(1);
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3">
            <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
            <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold" data-testid="text-ai-lines-title">AI LINES</h2>
          </div>
          <div className="flex items-center gap-2">
          {graded.length > 0 && (
            <Dialog open={showHistoryModal} onOpenChange={setShowHistoryModal}>
              <DialogTrigger asChild>
                <Button 
                  variant="outline" 
                  size="sm"
                  data-testid="button-view-lines-history"
                >
                  <History className="w-4 h-4 mr-1" />
                  VIEW HISTORY
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto border-2 border-foreground rounded-none">
                <DialogHeader>
                  <DialogTitle className="font-mono text-xl">AI LINES HISTORY</DialogTitle>
                </DialogHeader>
                {isLoadingHistory ? (
                  <div className="text-center text-muted-foreground font-mono py-8">Loading history...</div>
                ) : (
                  <div className="space-y-4">
                    {historyData?.stats && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                        <div className="border-2 border-foreground rounded-none p-2 text-center">
                          <div className="text-muted-foreground">SPREAD RECORD</div>
                          <div className="font-bold text-lg">
                            <span className="text-green-500">{historyData.stats.spreadWins}</span>
                            <span className="text-muted-foreground">-</span>
                            <span className="text-red-500">{historyData.stats.spreadLosses}</span>
                          </div>
                          {(historyData.stats.spreadWins + historyData.stats.spreadLosses) > 0 && (
                            <div className={`text-xs font-bold ${(historyData.stats.spreadWins / (historyData.stats.spreadWins + historyData.stats.spreadLosses) * 100) >= 50 ? 'text-green-500' : 'text-red-500'}`}>
                              {((historyData.stats.spreadWins / (historyData.stats.spreadWins + historyData.stats.spreadLosses)) * 100).toFixed(1)}%
                            </div>
                          )}
                        </div>
                        <div className="border-2 border-foreground rounded-none p-2 text-center">
                          <div className="text-muted-foreground">TOTALS RECORD</div>
                          <div className="font-bold text-lg">
                            <span className="text-green-500">{historyData.stats.totalWins}</span>
                            <span className="text-muted-foreground">-</span>
                            <span className="text-red-500">{historyData.stats.totalLosses}</span>
                          </div>
                          {(historyData.stats.totalWins + historyData.stats.totalLosses) > 0 && (
                            <div className={`text-xs font-bold ${(historyData.stats.totalWins / (historyData.stats.totalWins + historyData.stats.totalLosses) * 100) >= 50 ? 'text-green-500' : 'text-red-500'}`}>
                              {((historyData.stats.totalWins / (historyData.stats.totalWins + historyData.stats.totalLosses)) * 100).toFixed(1)}%
                            </div>
                          )}
                        </div>
                        <div className="border-2 border-foreground rounded-none p-2 text-center">
                          <div className="text-muted-foreground">AVG SPREAD ERR</div>
                          <div className="font-bold text-lg">
                            {historyData.stats.avgSpreadError !== null ? `${historyData.stats.avgSpreadError.toFixed(1)}` : '-'}
                          </div>
                          <div className="text-xs text-muted-foreground">points off</div>
                        </div>
                        <div className="border-2 border-foreground rounded-none p-2 text-center">
                          <div className="text-muted-foreground">AVG TOTAL ERR</div>
                          <div className="font-bold text-lg">
                            {historyData.stats.avgTotalError !== null ? `${historyData.stats.avgTotalError.toFixed(1)}` : '-'}
                          </div>
                          <div className="text-xs text-muted-foreground">points off</div>
                        </div>
                      </div>
                    )}
                    
                    <div className="border-2 border-foreground rounded-none max-h-[400px] overflow-y-auto">
                      <table className="w-full font-mono text-xs">
                        <thead className="sticky top-0 bg-background">
                          <tr className="border-b-2 border-foreground bg-muted/50">
                            <th className="p-2 text-left">MATCHUP</th>
                            <th className="p-2 text-center">SPREAD</th>
                            <th className="p-2 text-center">TOTAL</th>
                            <th className="p-2 text-center hidden sm:table-cell">PROJ</th>
                            <th className="p-2 text-center hidden sm:table-cell">ACTUAL</th>
                            <th className="p-2 text-center">RESULT</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(historyData?.graded || []).map(pred => (
                            <tr key={pred.id} className="border-b border-border last:border-b-0">
                              <td className="p-2">
                                <div className="font-bold text-xs truncate max-w-[120px] sm:max-w-[180px]">
                                  {pred.awayTeamName} @ {pred.homeTeamName}
                                </div>
                                <div className="text-muted-foreground text-xs">
                                  {formatDate(pred.matchStartTime)} | {pred.league}
                                </div>
                              </td>
                              <td className="p-2 text-center">
                                <div className="font-bold">{pred.homeTeamName.split(' ').pop()} {formatSpread(-pred.predictedSpread)}</div>
                              </td>
                              <td className="p-2 text-center">
                                <div className="font-bold">{pred.predictedTotal.toFixed(1)}</div>
                              </td>
                              <td className="p-2 text-center hidden sm:table-cell text-muted-foreground">
                                {pred.predictedAwayScore.toFixed(0)}-{pred.predictedHomeScore.toFixed(0)}
                              </td>
                              <td className="p-2 text-center hidden sm:table-cell">
                                {pred.actualAwayScore !== undefined && pred.actualHomeScore !== undefined 
                                  ? `${pred.actualAwayScore}-${pred.actualHomeScore}`
                                  : '-'}
                              </td>
                              <td className="p-2 text-center">
                                <div className="space-y-0.5">
                                  {pred.spreadResult && (
                                    <Badge variant={pred.spreadResult === 'WON' ? 'default' : 'outline'} 
                                           className={`text-xs ${pred.spreadResult === 'WON' ? 'bg-green-500' : 'text-red-500 border-red-500'}`}>
                                      S:{pred.spreadResult === 'WON' ? 'W' : 'L'}
                                    </Badge>
                                  )}
                                  {pred.totalResult && (
                                    <Badge variant={pred.totalResult?.includes('WON') ? 'default' : 'outline'} 
                                           className={`text-xs ml-1 ${pred.totalResult?.includes('WON') ? 'bg-green-500' : 'text-red-500 border-red-500'}`}>
                                      T:{pred.totalResult?.includes('WON') ? 'W' : 'L'}
                                    </Badge>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </DialogContent>
            </Dialog>
          )}
          {user?.isAdmin && (
            <Button 
              variant="outline" 
              size="sm"
              onClick={() => generateAllMutation.mutate()}
              disabled={generateAllMutation.isPending}
              data-testid="button-generate-all-lines"
            >
              {generateAllMutation.isPending ? 'GENERATING...' : 'GENERATE ALL'}
            </Button>
          )}
          {isModerator && (
            <Button 
              variant="outline" 
              size="sm"
              onClick={() => autoGradeAllMutation.mutate()}
              disabled={autoGradeAllMutation.isPending}
              data-testid="button-auto-grade-all-lines"
            >
              {autoGradeAllMutation.isPending ? 'GRADING...' : 'AUTO-GRADE ALL'}
            </Button>
          )}
        </div>
        </div>
        
        {/* League filter buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant={leagueFilter === 'ALL' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setLeagueFilter('ALL')}
            className="font-mono text-xs rounded-none"
            data-testid="button-filter-all"
          >
            ALL ({allPending.length + allGraded.length})
          </Button>
          {['NBA', 'EPL', 'NFL', 'MLB'].map(league => {
            const count = [...allPending, ...allGraded].filter(p => p.league === league).length;
            if (count === 0 && !availableLeagues.includes(league)) return null;
            return (
              <Button
                key={league}
                variant={leagueFilter === league ? 'default' : 'outline'}
                size="sm"
                onClick={() => setLeagueFilter(league)}
                className="font-mono text-xs rounded-none"
                data-testid={`button-filter-${league.toLowerCase()}`}
              >
                {league} ({count})
              </Button>
            );
          })}
        </div>
      </div>

      {stats && (
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-3 sm:p-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs sm:text-sm">
              <div className="text-center border-2 border-foreground rounded-none p-2">
                <div className="text-muted-foreground text-xs">SPREAD RECORD</div>
                <div className="font-bold text-lg mt-1">
                  <span className="text-green-500">{stats.spreadWins}W</span>
                  <span className="text-muted-foreground"> - </span>
                  <span className="text-red-500">{stats.spreadLosses}L</span>
                </div>
                {(stats.spreadWins + stats.spreadLosses) > 0 && (
                  <div className={`text-xs mt-1 font-bold ${(stats.spreadWins / (stats.spreadWins + stats.spreadLosses) * 100) >= 50 ? 'text-green-500' : 'text-red-500'}`}>
                    {((stats.spreadWins / (stats.spreadWins + stats.spreadLosses)) * 100).toFixed(1)}% WIN RATE
                  </div>
                )}
              </div>
              <div className="text-center border-2 border-foreground rounded-none p-2">
                <div className="text-muted-foreground text-xs">TOTALS RECORD</div>
                {(stats.totalWins + stats.totalLosses) > 0 ? (
                  <>
                    <div className="font-bold text-lg mt-1">
                      <span className="text-green-500">{stats.totalWins}W</span>
                      <span className="text-muted-foreground"> - </span>
                      <span className="text-red-500">{stats.totalLosses}L</span>
                    </div>
                    <div className={`text-xs mt-1 font-bold ${(stats.totalWins / (stats.totalWins + stats.totalLosses) * 100) >= 50 ? 'text-green-500' : 'text-red-500'}`}>
                      {((stats.totalWins / (stats.totalWins + stats.totalLosses)) * 100).toFixed(1)}% WIN RATE
                    </div>
                  </>
                ) : (
                  <>
                    <div className="font-bold text-lg mt-1 text-muted-foreground">-</div>
                    <div className="text-xs mt-1 text-muted-foreground">Tracking soon</div>
                  </>
                )}
              </div>
              <div className="text-center border-2 border-foreground rounded-none p-2">
                <div className="text-muted-foreground text-xs">AVG SPREAD ERROR</div>
                <div className="font-bold text-lg mt-1">
                  {stats.avgSpreadError !== null ? `${stats.avgSpreadError.toFixed(1)} pts` : '-'}
                </div>
                <div className="text-xs text-muted-foreground mt-1">points off</div>
              </div>
              <div className="text-center border-2 border-foreground rounded-none p-2">
                <div className="text-muted-foreground text-xs">AVG TOTAL ERROR</div>
                <div className="font-bold text-lg mt-1">
                  {stats.avgTotalError !== null ? `${stats.avgTotalError.toFixed(1)} pts` : '-'}
                </div>
                <div className="text-xs text-muted-foreground mt-1">points off</div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {pending.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-mono font-bold text-muted-foreground">PENDING ({pending.length})</h3>
          <div className="space-y-2">
            {pending.map(pred => {
              let keyFactors: string[] = [];
              try {
                keyFactors = pred.keyFactors ? JSON.parse(pred.keyFactors) : [];
              } catch (e) {
                keyFactors = [];
              }
              return (
              <Card key={pred.id} className="border-2 border-foreground rounded-none">
                <CardContent className="p-3 sm:p-4">
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge className="bg-muted text-muted-foreground rounded-none">{pred.league}</Badge>
                          <span className="font-mono font-bold text-sm">{pred.awayTeamName} @ {pred.homeTeamName}</span>
                        </div>
                        <div className="flex items-center gap-4 font-mono text-xs sm:text-sm">
                          <div>
                            <span className="text-muted-foreground">SPREAD: </span>
                            <span className="font-bold">{pred.homeTeamName} {formatSpread(-pred.predictedSpread)}</span>
                            <span className="text-muted-foreground ml-1">({pred.spreadConfidence}%)</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">TOTAL: </span>
                            <span className="font-bold">{pred.predictedTotal.toFixed(1)}</span>
                            <span className="text-muted-foreground ml-1">({pred.totalConfidence}%)</span>
                          </div>
                        </div>
                        <div className="font-mono text-xs text-muted-foreground">
                          Projected: {pred.awayTeamName} {pred.predictedAwayScore.toFixed(0)} - {pred.predictedHomeScore.toFixed(0)} {pred.homeTeamName}
                        </div>
                        
                        {(pred.homeTeamForm || pred.awayTeamForm) && (
                          <div className="flex items-center gap-4 font-mono text-xs mt-2 pt-2 border-t border-border">
                            {pred.homeTeamForm && (
                              <div>
                                <span className="text-muted-foreground">{pred.homeTeamName.split(' ').pop()}: </span>
                                <span className="font-bold">{pred.homeTeamForm}</span>
                              </div>
                            )}
                            {pred.awayTeamForm && (
                              <div>
                                <span className="text-muted-foreground">{pred.awayTeamName.split(' ').pop()}: </span>
                                <span className="font-bold">{pred.awayTeamForm}</span>
                              </div>
                            )}
                            {pred.h2hSummary && pred.h2hSummary !== "No recent H2H data" && (
                              <div>
                                <span className="text-muted-foreground">H2H: </span>
                                <span className="font-bold">{pred.h2hSummary}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    
                      {isModerator && pred.matchStatus === 'FINAL' && (
                        <div className="flex flex-col gap-2">
                          <div className="text-xs font-mono text-muted-foreground">
                            Final: {pred.actualAwayScore} - {pred.actualHomeScore}
                          </div>
                          <div className="flex gap-1 flex-wrap">
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-green-500 border-green-500 hover:bg-green-500/20"
                              onClick={() => gradeMutation.mutate({
                                id: pred.id,
                                spreadResult: 'WON',
                                totalResult: 'OVER_WON',
                                actualHomeScore: pred.actualHomeScore,
                                actualAwayScore: pred.actualAwayScore,
                              })}
                              disabled={gradeMutation.isPending}
                              data-testid={`button-grade-spread-won-${pred.id}`}
                            >
                              SPREAD W
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-red-500 border-red-500 hover:bg-red-500/20"
                              onClick={() => gradeMutation.mutate({
                                id: pred.id,
                                spreadResult: 'LOST',
                                totalResult: 'UNDER_WON',
                                actualHomeScore: pred.actualHomeScore,
                                actualAwayScore: pred.actualAwayScore,
                              })}
                              disabled={gradeMutation.isPending}
                              data-testid={`button-grade-spread-lost-${pred.id}`}
                            >
                              SPREAD L
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                    
                    {pred.analysis && (
                      <div className="font-mono text-xs bg-muted/50 p-2 border-t border-border">
                        <span className="text-muted-foreground">ANALYSIS: </span>
                        <span>{pred.analysis}</span>
                      </div>
                    )}
                    
                    {keyFactors.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {keyFactors.slice(0, 4).map((factor: string, idx: number) => (
                          <Badge key={idx} variant="outline" className="text-xs font-mono rounded-none">
                            {factor}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
            })}
          </div>
        </div>
      )}

      {graded.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-mono font-bold text-muted-foreground">PICK HISTORY ({graded.length})</h3>
          <div className="border-2 border-foreground rounded-none max-h-[300px] overflow-y-auto">
            <table className="w-full font-mono text-xs">
              <thead className="sticky top-0 bg-background">
                <tr className="border-b-2 border-foreground bg-muted/50">
                  <th className="p-2 text-left">MATCHUP</th>
                  <th className="p-2 text-center hidden sm:table-cell">PRED</th>
                  <th className="p-2 text-center hidden sm:table-cell">ACTUAL</th>
                  <th className="p-2 text-center">SPREAD</th>
                  <th className="p-2 text-center">TOTAL</th>
                </tr>
              </thead>
              <tbody>
                {graded.map(pred => (
                  <tr key={pred.id} className="border-b border-border last:border-b-0" data-testid={`row-history-${pred.id}`}>
                    <td className="p-2">
                      <div className="font-bold text-xs truncate max-w-[120px] sm:max-w-[180px]">{pred.awayTeamName} @ {pred.homeTeamName}</div>
                      <div className="text-muted-foreground text-xs">{new Date(pred.matchStartTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</div>
                    </td>
                    <td className="p-2 text-center hidden sm:table-cell">
                      <div className="text-xs">{pred.predictedAwayScore}-{pred.predictedHomeScore}</div>
                    </td>
                    <td className="p-2 text-center hidden sm:table-cell">
                      <div className="text-xs">{pred.actualAwayScore ?? '-'}-{pred.actualHomeScore ?? '-'}</div>
                    </td>
                    <td className="p-2 text-center">
                      <div className="text-xs text-muted-foreground">{formatSpread(-pred.predictedSpread)}</div>
                      <span className={`font-bold ${pred.spreadResult === 'WON' ? 'text-green-500' : pred.spreadResult === 'LOST' ? 'text-red-500' : 'text-yellow-500'}`}>
                        {pred.spreadResult === 'WON' ? 'W' : pred.spreadResult === 'LOST' ? 'L' : 'P'}
                      </span>
                    </td>
                    <td className="p-2 text-center">
                      <div className="text-xs text-muted-foreground">{pred.predictedTotal.toFixed(1)}</div>
                      <span className={`font-bold ${pred.totalResult?.includes('WON') ? 'text-green-500' : pred.totalResult === 'PUSH' ? 'text-yellow-500' : 'text-red-500'}`}>
                        {pred.totalResult?.includes('OVER') ? 'O' : pred.totalResult?.includes('UNDER') ? 'U' : 'P'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {pending.length === 0 && graded.length === 0 && (
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-6">
            <div className="text-center text-muted-foreground font-mono">
              No AI Lines yet. Generate predictions for NBA matches to see spread and total projections.
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

interface AIForecast {
  predictionId: string;
  matchId: string;
  machinePick: string;
  confidencePct: number;
  matchStartTime: string;
  matchStatus: string;
  homeTeamName: string;
  awayTeamName: string;
  scoreHome: number | null;
  scoreAway: number | null;
  league: string;
  isMachineCorrect: boolean | null;
}

interface AIForecastData {
  predictions: AIForecast[];
  stats: {
    totalPredictions: number;
    gradedPredictions: number;
    wins: number;
    losses: number;
    winRate: number;
    currentStreak: number;
    bestStreak: number;
  };
}

function AIForecastHistorySection() {
  const { data, isLoading } = useQuery<AIForecastData>({
    queryKey: ['/api/ai-forecast-history'],
  });

  if (isLoading) {
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <Brain className="w-5 h-5 sm:w-6 sm:h-6" />
          <h2 className="text-lg sm:text-2xl font-mono font-bold">THE MACHINE'S FORECAST HISTORY</h2>
        </div>
        <Card className="border-2 border-foreground rounded-none animate-pulse">
          <CardContent className="p-6">
            <div className="h-24 bg-muted" />
          </CardContent>
        </Card>
      </div>
    );
  }

  const stats = data?.stats;
  const predictions = data?.predictions || [];
  const graded = predictions.filter(p => p.isMachineCorrect !== null);
  const pending = predictions.filter(p => p.isMachineCorrect === null);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Brain className="w-5 h-5 sm:w-6 sm:h-6" />
        <h2 className="text-lg sm:text-2xl font-mono font-bold">THE MACHINE'S FORECAST HISTORY</h2>
      </div>

      {stats && (
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-3 sm:p-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs sm:text-sm">
              <div className="text-center border-2 border-foreground rounded-none p-2">
                <div className="text-muted-foreground text-xs">RECORD</div>
                <div className="font-bold text-lg mt-1">
                  <span className="text-green-500">{stats.wins}W</span>
                  <span className="text-muted-foreground"> - </span>
                  <span className="text-red-500">{stats.losses}L</span>
                </div>
                {stats.gradedPredictions > 0 && (
                  <div className={`text-xs mt-1 font-bold ${stats.winRate >= 50 ? 'text-green-500' : 'text-red-500'}`}>
                    {stats.winRate.toFixed(1)}% WIN RATE
                  </div>
                )}
              </div>
              <div className="text-center border-2 border-foreground rounded-none p-2">
                <div className="text-muted-foreground text-xs">CURRENT STREAK</div>
                <div className={`font-bold text-lg mt-1 ${stats.currentStreak > 0 ? 'text-green-500' : stats.currentStreak < 0 ? 'text-red-500' : ''}`}>
                  {stats.currentStreak > 0 ? `${stats.currentStreak}W` : stats.currentStreak < 0 ? `${Math.abs(stats.currentStreak)}L` : '0'}
                </div>
                <div className="text-xs text-muted-foreground mt-1">in a row</div>
              </div>
              <div className="text-center border-2 border-foreground rounded-none p-2">
                <div className="text-muted-foreground text-xs">BEST STREAK</div>
                <div className="font-bold text-lg mt-1 text-green-500">
                  {stats.bestStreak}W
                </div>
                <div className="text-xs text-muted-foreground mt-1">all-time</div>
              </div>
              <div className="text-center border-2 border-foreground rounded-none p-2">
                <div className="text-muted-foreground text-xs">TOTAL PICKS</div>
                <div className="font-bold text-lg mt-1">
                  {stats.totalPredictions}
                </div>
                <div className="text-xs text-muted-foreground mt-1">{pending.length} pending</div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {graded.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-mono font-bold text-muted-foreground">FORECAST HISTORY ({graded.length})</h3>
          <div className="border-2 border-foreground rounded-none max-h-[300px] overflow-y-auto">
            <table className="w-full font-mono text-xs">
              <thead className="sticky top-0 bg-background">
                <tr className="border-b-2 border-foreground bg-muted/50">
                  <th className="p-2 text-left">MATCHUP</th>
                  <th className="p-2 text-center">PICK</th>
                  <th className="p-2 text-center hidden sm:table-cell">CONF</th>
                  <th className="p-2 text-center hidden sm:table-cell">SCORE</th>
                  <th className="p-2 text-center">RESULT</th>
                </tr>
              </thead>
              <tbody>
                {graded.map(pred => (
                  <tr key={pred.predictionId} className="border-b border-border last:border-b-0" data-testid={`row-forecast-${pred.predictionId}`}>
                    <td className="p-2">
                      <div className="font-bold text-xs truncate max-w-[120px] sm:max-w-[180px]">
                        {pred.awayTeamName} @ {pred.homeTeamName}
                      </div>
                      <div className="text-muted-foreground text-xs">
                        {new Date(pred.matchStartTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        <Badge variant="outline" className="ml-1 text-xs px-1 py-0">{pred.league}</Badge>
                      </div>
                    </td>
                    <td className="p-2 text-center">
                      <Badge variant="default" className="font-mono text-xs">
                        {pred.machinePick}
                      </Badge>
                    </td>
                    <td className="p-2 text-center hidden sm:table-cell">
                      <span className="text-muted-foreground">{pred.confidencePct}%</span>
                    </td>
                    <td className="p-2 text-center hidden sm:table-cell">
                      {pred.scoreAway !== null && pred.scoreHome !== null ? (
                        <span>{pred.scoreAway} - {pred.scoreHome}</span>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </td>
                    <td className="p-2 text-center">
                      {pred.isMachineCorrect ? (
                        <span className="text-green-500 font-bold">WON</span>
                      ) : (
                        <span className="text-red-500 font-bold">LOST</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {predictions.length === 0 && (
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-6 text-center font-mono text-muted-foreground">
            No forecast history yet. The Machine will generate predictions for upcoming matches.
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ModeratorTipsSection() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [showAddForm, setShowAddForm] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [newTip, setNewTip] = useState({
    tipType: 'moneyline',
    league: 'NBA',
    matchId: '',
    description: '',
    odds: 0,
    stake: 1,
    eventDate: new Date().toISOString().split('T')[0],
    notes: ''
  });
  
  const isModerator = user?.isModerator || user?.isAdmin;
  
  const { data, isLoading } = useQuery<{ tips: ModeratorTip[]; stats: ModeratorTipStats }>({
    queryKey: ['/api/moderator-tips'],
  });

  const { data: historyData, isLoading: isLoadingHistory } = useQuery<{ tips: ModeratorTip[]; stats: ModeratorTipStats }>({
    queryKey: ['/api/moderator-tips/history'],
    enabled: showHistoryModal,
  });

  const { data: allMatches } = useQuery<UpcomingMatch[]>({
    queryKey: ['/api/matches', 'SCHEDULED'],
    queryFn: async () => {
      const response = await fetch('/api/matches?status=SCHEDULED');
      return response.json();
    },
    enabled: showAddForm,
  });

  const upcomingMatches = (allMatches || [])
    .filter(m => newTip.league === '' || m.league === newTip.league)
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());

  const createTipMutation = useMutation({
    mutationFn: async (tipData: typeof newTip) => {
      const response = await apiRequest('POST', '/api/moderator-tips', tipData);
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Tip created successfully" });
      queryClient.invalidateQueries({ queryKey: ['/api/moderator-tips'] });
      setShowAddForm(false);
      setNewTip({
        tipType: 'moneyline',
        league: 'NBA',
        matchId: '',
        description: '',
        odds: 0,
        stake: 1,
        eventDate: new Date().toISOString().split('T')[0],
        notes: ''
      });
    },
    onError: (error: any) => {
      toast({ title: "Failed to create tip", description: error?.message, variant: "destructive" });
    }
  });

  const gradeTipMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const response = await apiRequest('PATCH', `/api/moderator-tips/${id}/grade`, { status });
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Tip graded successfully" });
      queryClient.invalidateQueries({ queryKey: ['/api/moderator-tips'] });
    },
    onError: (error: any) => {
      toast({ title: "Failed to grade tip", description: error?.message, variant: "destructive" });
    }
  });

  const tips = data?.tips || [];
  const stats = data?.stats || { totalTips: 0, won: 0, lost: 0, push: 0, pending: 0, winRate: 0, unitsProfitLoss: 0 };
  
  const pendingTips = tips.filter(t => t.status === 'pending');
  const gradedTips = tips.filter(t => t.status !== 'pending');
  const latestTips = [...pendingTips, ...gradedTips.slice(0, 3)];

  const formatOdds = (odds: number) => {
    return odds > 0 ? `+${odds}` : `${odds}`;
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'won': return 'text-green-500 border-green-500';
      case 'lost': return 'text-red-500 border-red-500';
      case 'push': return 'text-yellow-500 border-yellow-500';
      case 'void': return 'text-muted-foreground border-muted-foreground';
      default: return 'text-blue-500 border-blue-500';
    }
  };

  const getTipTypeLabel = (type: string) => {
    switch (type) {
      case 'prop': return 'PROP';
      case 'moneyline': return 'ML';
      case 'spread': return 'SPREAD';
      case 'total': return 'O/U';
      case 'parlay': return 'PARLAY';
      default: return type.toUpperCase();
    }
  };

  if (isLoading) {
    return (
      <div>
        <div className="flex items-center gap-2 sm:gap-3 mb-3 sm:mb-4">
          <Target className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
          <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">Daily Forecast</h2>
        </div>
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-6">
            <div className="text-center text-muted-foreground font-mono">Loading tips...</div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-2 sm:gap-3 mb-3 sm:mb-4">
        <div className="flex items-center gap-2 sm:gap-3">
          <Target className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
          <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">Daily Forecast</h2>
        </div>
        <div className="flex items-center gap-2">
          {gradedTips.length > 0 && (
            <Dialog open={showHistoryModal} onOpenChange={setShowHistoryModal}>
              <DialogTrigger asChild>
                <Button 
                  variant="outline" 
                  size="sm"
                  data-testid="button-view-tips-history"
                >
                  <History className="w-4 h-4 mr-1" />
                  VIEW HISTORY
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto border-2 border-foreground rounded-none">
                <DialogHeader>
                  <DialogTitle className="font-mono text-xl">DAILY FORECAST HISTORY</DialogTitle>
                </DialogHeader>
                {isLoadingHistory ? (
                  <div className="text-center text-muted-foreground font-mono py-8">Loading history...</div>
                ) : (
                  <div className="space-y-4">
                    {historyData?.stats && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                        <div className="border-2 border-foreground rounded-none p-2 text-center">
                          <div className="text-muted-foreground">RECORD</div>
                          <div className="font-bold text-lg">
                            <span className="text-green-500">{historyData.stats.won}</span>
                            <span className="text-muted-foreground">-</span>
                            <span className="text-red-500">{historyData.stats.lost}</span>
                            {historyData.stats.push > 0 && <span className="text-yellow-500">-{historyData.stats.push}</span>}
                          </div>
                        </div>
                        <div className="border-2 border-foreground rounded-none p-2 text-center">
                          <div className="text-muted-foreground">WIN RATE</div>
                          <div className={`font-bold text-lg ${historyData.stats.winRate >= 50 ? 'text-green-500' : 'text-red-500'}`}>
                            {historyData.stats.winRate.toFixed(1)}%
                          </div>
                        </div>
                        <div className="border-2 border-foreground rounded-none p-2 text-center">
                          <div className="text-muted-foreground">UNITS P/L</div>
                          <div className={`font-bold text-lg ${historyData.stats.unitsProfitLoss >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                            {historyData.stats.unitsProfitLoss >= 0 ? '+' : ''}{historyData.stats.unitsProfitLoss.toFixed(2)}u
                          </div>
                        </div>
                        <div className="border-2 border-foreground rounded-none p-2 text-center">
                          <div className="text-muted-foreground">TOTAL TIPS</div>
                          <div className="font-bold text-lg">{historyData.stats.totalTips}</div>
                        </div>
                      </div>
                    )}
                    
                    <div className="border-2 border-foreground rounded-none max-h-[400px] overflow-y-auto">
                      <table className="w-full font-mono text-xs">
                        <thead className="sticky top-0 bg-background">
                          <tr className="border-b-2 border-foreground bg-muted/50">
                            <th className="p-2 text-left">TIP</th>
                            <th className="p-2 text-center">TYPE</th>
                            <th className="p-2 text-center">ODDS</th>
                            <th className="p-2 text-center">P/L</th>
                            <th className="p-2 text-center">RESULT</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(historyData?.tips?.filter(t => t.status !== 'pending') || []).map(tip => (
                            <tr key={tip.id} className="border-b border-border last:border-b-0">
                              <td className="p-2">
                                <div className="font-bold text-xs truncate max-w-[150px] sm:max-w-[200px]">{tip.description}</div>
                                <div className="text-muted-foreground text-xs">{formatDate(tip.eventDate)} | {tip.league}</div>
                              </td>
                              <td className="p-2 text-center">{getTipTypeLabel(tip.tipType)}</td>
                              <td className="p-2 text-center">{formatOdds(tip.odds)}</td>
                              <td className={`p-2 text-center font-bold ${(tip.profitLoss || 0) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                                {(tip.profitLoss || 0) >= 0 ? '+' : ''}{(tip.profitLoss || 0).toFixed(2)}u
                              </td>
                              <td className="p-2 text-center">
                                <span className={`px-2 py-0.5 border rounded-none font-bold ${getStatusColor(tip.status)}`}>
                                  {tip.status.toUpperCase()}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </DialogContent>
            </Dialog>
          )}
          {isModerator && (
            <Button 
              variant="outline" 
              size="sm"
              onClick={() => setShowAddForm(!showAddForm)}
              data-testid="button-add-tip"
            >
              {showAddForm ? 'CANCEL' : '+ ADD TIP'}
            </Button>
          )}
        </div>
      </div>
      {/* Add Tip Form (Moderator Only) */}
      {isModerator && showAddForm && (
        <Card className="border-2 border-foreground rounded-none mb-4">
          <CardContent className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-mono text-muted-foreground">TIP TYPE</label>
                <select 
                  value={newTip.tipType}
                  onChange={(e) => setNewTip(prev => ({ ...prev, tipType: e.target.value }))}
                  className="w-full mt-1 p-2 bg-background border-2 border-foreground rounded-none font-mono text-sm"
                  data-testid="select-tip-type"
                >
                  <option value="moneyline">Moneyline</option>
                  <option value="spread">Spread</option>
                  <option value="total">Total (O/U)</option>
                  <option value="prop">Player Prop</option>
                  <option value="parlay">Parlay</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-mono text-muted-foreground">LEAGUE</label>
                <select 
                  value={newTip.league}
                  onChange={(e) => setNewTip(prev => ({ ...prev, league: e.target.value, matchId: '', description: '' }))}
                  className="w-full mt-1 p-2 bg-background border-2 border-foreground rounded-none font-mono text-sm"
                  data-testid="select-league"
                >
                  <option value="NBA">NBA</option>
                  <option value="EPL">EPL</option>
                  <option value="NFL">NFL</option>
                  <option value="MLB">MLB</option>
                  <option value="">Multi-Sport</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-mono text-muted-foreground">EVENT DATE</label>
                <input 
                  type="date"
                  value={newTip.eventDate}
                  onChange={(e) => setNewTip(prev => ({ ...prev, eventDate: e.target.value }))}
                  className="w-full mt-1 p-2 bg-background border-2 border-foreground rounded-none font-mono text-sm"
                  data-testid="input-event-date"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="text-xs font-mono text-muted-foreground">MATCHUP</label>
                <select 
                  value={newTip.matchId}
                  onChange={(e) => {
                    const selectedMatch = upcomingMatches.find(m => m.id === e.target.value);
                    if (selectedMatch) {
                      const matchDate = new Date(selectedMatch.startTime);
                      setNewTip(prev => ({ 
                        ...prev, 
                        matchId: e.target.value,
                        description: `${selectedMatch.awayTeamName} @ ${selectedMatch.homeTeamName}`,
                        eventDate: matchDate.toISOString().split('T')[0]
                      }));
                    } else {
                      setNewTip(prev => ({ ...prev, matchId: '', description: '' }));
                    }
                  }}
                  className="w-full mt-1 p-2 bg-background border-2 border-foreground rounded-none font-mono text-sm"
                  data-testid="select-matchup"
                >
                  <option value="">-- Select Upcoming Match --</option>
                  {upcomingMatches.map(match => {
                    const matchDate = new Date(match.startTime);
                    const dateStr = matchDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                    const timeStr = matchDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
                    return (
                      <option key={match.id} value={match.id}>
                        {match.awayTeamName} @ {match.homeTeamName} - {dateStr} {timeStr}
                      </option>
                    );
                  })}
                </select>
                {upcomingMatches.length === 0 && newTip.league && (
                  <p className="text-xs text-muted-foreground mt-1 font-mono">No upcoming {newTip.league} matches found</p>
                )}
              </div>
              <div>
                <label className="text-xs font-mono text-muted-foreground">ODDS (American)</label>
                <input 
                  type="number"
                  value={newTip.odds}
                  onChange={(e) => setNewTip(prev => ({ ...prev, odds: parseInt(e.target.value) || 0 }))}
                  placeholder="-110"
                  className="w-full mt-1 p-2 bg-background border-2 border-foreground rounded-none font-mono text-sm"
                  data-testid="input-odds"
                />
              </div>
              <div>
                <label className="text-xs font-mono text-muted-foreground">STAKE (Units)</label>
                <input 
                  type="number"
                  value={newTip.stake}
                  onChange={(e) => setNewTip(prev => ({ ...prev, stake: parseFloat(e.target.value) || 1 }))}
                  min="0.5"
                  step="0.5"
                  className="w-full mt-1 p-2 bg-background border-2 border-foreground rounded-none font-mono text-sm"
                  data-testid="input-stake"
                />
              </div>
              <div>
                <label className="text-xs font-mono text-muted-foreground">NOTES (Optional)</label>
                <input 
                  type="text"
                  value={newTip.notes}
                  onChange={(e) => setNewTip(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="Brief reasoning..."
                  className="w-full mt-1 p-2 bg-background border-2 border-foreground rounded-none font-mono text-sm"
                  data-testid="input-notes"
                />
              </div>
            </div>
            <div className="flex justify-end mt-4">
              <Button 
                onClick={() => createTipMutation.mutate(newTip)}
                disabled={!newTip.matchId || createTipMutation.isPending}
                data-testid="button-submit-tip"
              >
                {createTipMutation.isPending ? 'CREATING...' : 'CREATE TIP'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      {/* Performance Stats Banner */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 mb-4">
        <div className="border-2 border-foreground rounded-none p-2 sm:p-3 text-center" data-testid="stat-record">
          <div className="text-xs text-muted-foreground font-mono">RECORD</div>
          <div className="font-mono font-bold text-sm sm:text-lg mt-1">
            <span className="text-green-500">{stats.won}</span>
            <span className="text-muted-foreground">-</span>
            <span className="text-red-500">{stats.lost}</span>
            {stats.push > 0 && <span className="text-yellow-500">-{stats.push}</span>}
          </div>
        </div>
        <div className="border-2 border-foreground rounded-none p-2 sm:p-3 text-center" data-testid="stat-winrate">
          <div className="text-xs text-muted-foreground font-mono">WIN RATE</div>
          <div className={`font-mono font-bold text-sm sm:text-lg mt-1 ${stats.winRate >= 50 ? 'text-green-500' : 'text-red-500'}`}>
            {stats.winRate.toFixed(1)}%
          </div>
        </div>
        <div className="border-2 border-foreground rounded-none p-2 sm:p-3 text-center" data-testid="stat-units">
          <div className="text-xs text-muted-foreground font-mono">UNITS P/L</div>
          <div className={`font-mono font-bold text-sm sm:text-lg mt-1 ${stats.unitsProfitLoss >= 0 ? 'text-green-500' : 'text-red-500'}`}>
            {stats.unitsProfitLoss >= 0 ? '+' : ''}{stats.unitsProfitLoss.toFixed(2)}u
          </div>
        </div>
        <div className="border-2 border-foreground rounded-none p-2 sm:p-3 text-center" data-testid="stat-pending">
          <div className="text-xs text-muted-foreground font-mono">PENDING</div>
          <div className="font-mono font-bold text-sm sm:text-lg mt-1 text-blue-500">
            {stats.pending}
          </div>
        </div>
      </div>
      {/* Active Tips */}
      {pendingTips.length > 0 && (
        <div className="mb-4">
          <h3 className="text-sm font-mono font-bold text-blue-500 mb-2">ACTIVE TIPS ({pendingTips.length})</h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {pendingTips.map(tip => (
              <div 
                key={tip.id} 
                className="border-2 border-blue-500 bg-blue-500/10 rounded-none p-3 sm:p-4"
                data-testid={`card-tip-${tip.id}`}
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="flex-1">
                    <div className="font-mono text-xs text-muted-foreground">
                      {tip.league || 'MULTI'} | {getTipTypeLabel(tip.tipType)} | {formatDate(tip.eventDate)}
                    </div>
                    <div className="font-mono font-bold text-sm sm:text-base mt-1">
                      {tip.description}
                    </div>
                  </div>
                  <div className="font-mono font-bold text-xs px-2 py-1 border-2 border-blue-500 text-blue-500 rounded-none">
                    PENDING
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-current/20">
                  <div>
                    <div className="text-xs text-muted-foreground font-mono">ODDS</div>
                    <div className="font-mono font-bold text-xs sm:text-sm mt-0.5">{formatOdds(tip.odds)}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground font-mono">STAKE</div>
                    <div className="font-mono font-bold text-xs sm:text-sm mt-0.5">{tip.stake}u</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground font-mono">TO WIN</div>
                    <div className="font-mono font-bold text-xs sm:text-sm mt-0.5 text-green-500">
                      +{(tip.odds > 0 ? tip.stake * (tip.odds / 100) : tip.stake * (100 / Math.abs(tip.odds))).toFixed(2)}u
                    </div>
                  </div>
                </div>
                {tip.notes && (
                  <div className="mt-2 pt-2 border-t border-current/20">
                    <div className="text-xs font-mono text-muted-foreground">{tip.notes}</div>
                  </div>
                )}
                
                {/* Moderator Grading Buttons */}
                {isModerator && (
                  <div className="mt-3 pt-3 border-t border-current/20">
                    <div className="text-xs font-mono text-muted-foreground mb-2">GRADE TIP:</div>
                    <div className="flex gap-2 flex-wrap">
                      <Button 
                        size="sm" 
                        variant="outline"
                        className="text-green-500 border-green-500 hover:bg-green-500/20"
                        onClick={() => gradeTipMutation.mutate({ id: tip.id, status: 'won' })}
                        disabled={gradeTipMutation.isPending}
                        data-testid={`button-grade-won-${tip.id}`}
                      >
                        WON
                      </Button>
                      <Button 
                        size="sm" 
                        variant="outline"
                        className="text-red-500 border-red-500 hover:bg-red-500/20"
                        onClick={() => gradeTipMutation.mutate({ id: tip.id, status: 'lost' })}
                        disabled={gradeTipMutation.isPending}
                        data-testid={`button-grade-lost-${tip.id}`}
                      >
                        LOST
                      </Button>
                      <Button 
                        size="sm" 
                        variant="outline"
                        className="text-yellow-500 border-yellow-500 hover:bg-yellow-500/20"
                        onClick={() => gradeTipMutation.mutate({ id: tip.id, status: 'push' })}
                        disabled={gradeTipMutation.isPending}
                        data-testid={`button-grade-push-${tip.id}`}
                      >
                        PUSH
                      </Button>
                      <Button 
                        size="sm" 
                        variant="outline"
                        className="text-muted-foreground border-muted-foreground hover:bg-muted/20"
                        onClick={() => gradeTipMutation.mutate({ id: tip.id, status: 'void' })}
                        disabled={gradeTipMutation.isPending}
                        data-testid={`button-grade-void-${tip.id}`}
                      >
                        VOID
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {/* Recent Results */}
      {gradedTips.length > 0 && (
        <div>
          <h3 className="text-sm font-mono font-bold text-muted-foreground mb-2">RECENT RESULTS ({gradedTips.length})</h3>
          <div className="border-2 border-foreground rounded-none max-h-[300px] overflow-y-auto">
            <table className="w-full font-mono text-xs">
              <thead>
                <tr className="border-b-2 border-foreground bg-muted/50">
                  <th className="p-2 text-left">TIP</th>
                  <th className="p-2 text-center hidden sm:table-cell">TYPE</th>
                  <th className="p-2 text-center">ODDS</th>
                  <th className="p-2 text-center">P/L</th>
                  <th className="p-2 text-center">RESULT</th>
                </tr>
              </thead>
              <tbody>
                {gradedTips.slice(0, 20).map(tip => (
                  <tr key={tip.id} className="border-b border-border last:border-b-0">
                    <td className="p-2">
                      <div className="font-bold text-xs truncate max-w-[150px] sm:max-w-[200px]">{tip.description}</div>
                      <div className="text-muted-foreground text-xs">{formatDate(tip.eventDate)}</div>
                    </td>
                    <td className="p-2 text-center hidden sm:table-cell">{getTipTypeLabel(tip.tipType)}</td>
                    <td className="p-2 text-center">{formatOdds(tip.odds)}</td>
                    <td className={`p-2 text-center font-bold ${(tip.profitLoss || 0) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                      {(tip.profitLoss || 0) >= 0 ? '+' : ''}{(tip.profitLoss || 0).toFixed(2)}u
                    </td>
                    <td className="p-2 text-center">
                      <span className={`px-2 py-0.5 border rounded-none font-bold ${getStatusColor(tip.status)}`}>
                        {tip.status.toUpperCase()}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {tips.length === 0 && (
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-6">
            <div className="text-center text-muted-foreground font-mono">No moderator tips yet</div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function Analytics() {
  return <AnalyticsContent />;
}

function AnalyticsContent() {
  const [teamA, setTeamA] = useState<string>("");
  const [teamB, setTeamB] = useState<string>("");
  const [sportFilter, setSportFilter] = useState<'ALL' | 'NBA' | 'EPL' | 'NFL' | 'MLB'>('ALL');
  const [trackRecordLeague, setTrackRecordLeague] = useState<'ALL' | 'NBA' | 'EPL' | 'NFL' | 'MLB'>('ALL');
  const [injuryLeague, setInjuryLeague] = useState<'ALL' | 'NBA' | 'EPL' | 'NFL' | 'MLB'>('ALL');
  const [rankingsCollapsed, setRankingsCollapsed] = useState(false);
  const [trackRecordCollapsed, setTrackRecordCollapsed] = useState(false);
  const [injuryCollapsed, setInjuryCollapsed] = useState(false);
  const [crowdMachineCollapsed, setCrowdMachineCollapsed] = useState(false);
  const { toast } = useToast();
  const { user } = useAuth();
  const isAdmin = user?.isAdmin || user?.isModerator;
  
  const { data: analytics, isLoading } = useQuery<AnalyticsData>({
    queryKey: ['/api/analytics', trackRecordLeague],
    queryFn: async () => {
      const url = trackRecordLeague === 'ALL' 
        ? '/api/analytics'
        : `/api/analytics?league=${trackRecordLeague}`;
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch analytics');
      return res.json();
    },
  });

  type CrowdGroup = { total: number; machineCorrect: number; machineAccuracy: number; avgCrowdAgree: number } | null;
  type CrowdVsMachineData = {
    hasData: boolean;
    totalMatches: number;
    aligned: CrowdGroup;
    diverged: CrowdGroup;
    mixed: CrowdGroup;
    byLeague: Array<{ league: string; total: number; aligned: CrowdGroup; diverged: CrowdGroup }>;
  };
  const { data: crowdVsMachine, isLoading: crowdLoading } = useQuery<CrowdVsMachineData>({
    queryKey: ['/api/analytics/crowd-vs-machine'],
  });

  const batchValidateMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest('POST', '/api/analytics/batch-validate');
      const result = await response.json();
      return result;
    },
    onSuccess: (data: any) => {
      toast({
        title: "Batch Validation Complete",
        description: `Validated ${data.memoriesValidated} memories across ${data.matchesAnalyzed} matches`,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/analytics'] });
    },
    onError: (error: any) => {
      toast({
        title: "Validation Failed",
        description: error?.message || "Failed to run batch validation",
        variant: "destructive",
      });
    },
  });

  const recalculateEloMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest('POST', '/api/admin/recalculate-elo');
      const result = await response.json();
      return result;
    },
    onSuccess: (data: any) => {
      toast({
        title: "Elo Recalculation Complete",
        description: `Recalculated ${data.matchesProcessed} matches across ${data.daysProcessed} days for ${data.teamsProcessed} teams`,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/analytics'] });
    },
    onError: (error: any) => {
      toast({
        title: "Elo Recalculation Failed",
        description: error?.message || "Failed to recalculate Elo ratings",
        variant: "destructive",
      });
    },
  });

  const { data: injuryReport, isLoading: injuryLoading } = useQuery<InjuryReportData>({
    queryKey: ['/api/analytics/injuries'],
    staleTime: 1000 * 60 * 30, // cache 30 min
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-7xl mx-auto">
          <div className="p-8 text-center font-mono text-muted-foreground" data-testid="text-loading">
            LOADING PUNTERS FORECAST...
          </div>
        </div>
      </div>
    );
  }

  if (!analytics) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-7xl mx-auto">
          <div className="p-8 text-center font-mono text-muted-foreground">
            FAILED TO LOAD PUNTERS FORECAST
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-2 sm:p-4 lg:p-6 overflow-x-hidden">
      <div className="max-w-7xl mx-auto space-y-3 sm:space-y-4 lg:space-y-6 w-full">
        {/* Header */}
        <div className="border-2 border-foreground rounded-none p-3 sm:p-4 lg:p-6 bg-background">
          <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
            <div className="flex items-center gap-2 sm:gap-3 lg:gap-4">
              <Brain className="w-5 h-5 sm:w-6 sm:h-6 lg:w-8 lg:h-8" />
              <h1 className="text-lg sm:text-2xl lg:text-3xl font-mono font-bold" data-testid="text-page-title">
                PUNTERS FORECAST
              </h1>
            </div>
            {isAdmin && (
              <div className="hidden sm:flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => batchValidateMutation.mutate()}
                  disabled={batchValidateMutation.isPending}
                  data-testid="button-batch-validate"
                  className="font-mono"
                >
                  <RefreshCw className={`w-4 h-4 mr-2 ${batchValidateMutation.isPending ? 'animate-spin' : ''}`} />
                  {batchValidateMutation.isPending ? 'VALIDATING...' : 'VALIDATE MEMORIES'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => recalculateEloMutation.mutate()}
                  disabled={recalculateEloMutation.isPending}
                  data-testid="button-recalculate-elo"
                  className="font-mono"
                >
                  <Gauge className={`w-4 h-4 mr-2 ${recalculateEloMutation.isPending ? 'animate-spin' : ''}`} />
                  {recalculateEloMutation.isPending ? 'RECALCULATING...' : 'VALIDATE ELO'}
                </Button>
              </div>
            )}
          </div>
          <p className="font-mono text-xs sm:text-sm text-muted-foreground ml-7 sm:ml-9 lg:ml-12">
            Pro Punter Competitive Intelligence • Deep Analytics for Maximum Betting Edge
          </p>
        </div>

        {/* MY PREDICTIONS — unlocked by making picks */}
        <UnlockedPredictionsSection />

        {/* TEAM POWER RANKINGS */}
        <div>
          <div
            className="flex items-center justify-between flex-wrap gap-2 sm:gap-3 mb-3 sm:mb-4 cursor-pointer select-none"
            onClick={() => setRankingsCollapsed(c => !c)}
          >
            <div className="flex items-center gap-2 sm:gap-3">
              <Brain className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
              <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">TEAM POWER RANKINGS</h2>
            </div>
            <div className="flex items-center gap-2">
            {/* Sport Filter */}
            <div className="flex flex-wrap gap-1 sm:gap-2" onClick={e => e.stopPropagation()}>
              <Button
                size="sm"
                variant={sportFilter === 'ALL' ? 'default' : 'outline'}
                onClick={() => setSportFilter('ALL')}
                className="font-mono text-xs"
                data-testid="button-filter-all"
              >
                ALL
              </Button>
              <Button
                size="sm"
                variant={sportFilter === 'NBA' ? 'default' : 'outline'}
                onClick={() => setSportFilter('NBA')}
                className="font-mono text-xs"
                data-testid="button-filter-nba"
              >
                NBA
              </Button>
              <Button
                size="sm"
                variant={sportFilter === 'EPL' ? 'default' : 'outline'}
                onClick={() => setSportFilter('EPL')}
                className="font-mono text-xs"
                data-testid="button-filter-epl"
              >
                EPL
              </Button>
              <Button
                size="sm"
                variant={sportFilter === 'NFL' ? 'default' : 'outline'}
                onClick={() => setSportFilter('NFL')}
                className="font-mono text-xs"
                data-testid="button-filter-nfl"
              >
                NFL
              </Button>
              <Button
                size="sm"
                variant={sportFilter === 'MLB' ? 'default' : 'outline'}
                onClick={() => setSportFilter('MLB')}
                className="font-mono text-xs"
                data-testid="button-filter-mlb"
              >
                MLB
              </Button>
            </div>
            {rankingsCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />}
            </div>
          </div>

          {!rankingsCollapsed && <>
          {/* BIGGEST MOVERS BANNER - now filtered by sport */}
          {(() => {
            const filteredTeams = analytics.teamRankings.filter(
              team => sportFilter === 'ALL' || team.league === sportFilter
            );
            const biggestRiser = filteredTeams.reduce((max, team) => 
              team.eloChange > (max?.eloChange || -Infinity) ? team : max, filteredTeams[0]);
            const biggestFaller = filteredTeams.reduce((min, team) => 
              team.eloChange < (min?.eloChange || Infinity) ? team : min, filteredTeams[0]);
            
            if (!biggestRiser || !biggestFaller) return null;
            
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 lg:gap-4 mb-3 sm:mb-4">
                {/* Biggest Riser */}
                <div className="border-2 border-green-500 bg-green-500/10 rounded-none p-2 sm:p-3 lg:p-4" data-testid="card-biggest-mover-up">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1 sm:gap-2">
                      <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6 text-green-500" />
                      <div className="text-xs font-mono text-green-500 font-bold">BIGGEST RISER</div>
                    </div>
                    <div className="flex items-center gap-1 sm:gap-2">
                      <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 text-green-500" />
                      <span className="text-lg sm:text-xl lg:text-2xl font-mono font-bold text-green-500" data-testid="text-biggest-mover-up-change">
                        {biggestRiser.eloChange > 0 ? '+' : ''}{biggestRiser.eloChange}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1 sm:mt-2">
                    <Link 
                      href={`/analytics/team/${encodeURIComponent(biggestRiser.teamName)}`}
                      className="text-sm sm:text-base lg:text-xl font-mono font-bold hover:text-green-400 transition-colors"
                      data-testid="link-biggest-mover-up"
                    >
                      {biggestRiser.teamName}
                    </Link>
                    <div className="text-xs sm:text-sm font-mono text-muted-foreground mt-0.5 sm:mt-1">
                      {biggestRiser.league}
                    </div>
                  </div>
                </div>

                {/* Biggest Faller */}
                <div className="border-2 border-red-500 bg-red-500/10 rounded-none p-2 sm:p-3 lg:p-4" data-testid="card-biggest-mover-down">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1 sm:gap-2">
                      <TrendingDown className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6 text-red-500" />
                      <div className="text-xs font-mono text-red-500 font-bold">BIGGEST FALLER</div>
                    </div>
                    <div className="flex items-center gap-1 sm:gap-2">
                      <TrendingDown className="w-4 h-4 sm:w-5 sm:h-5 text-red-500" />
                      <span className="text-lg sm:text-xl lg:text-2xl font-mono font-bold text-red-500" data-testid="text-biggest-mover-down-change">
                        {biggestFaller.eloChange}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1 sm:mt-2">
                    <Link 
                      href={`/analytics/team/${encodeURIComponent(biggestFaller.teamName)}`}
                      className="text-sm sm:text-base lg:text-xl font-mono font-bold hover:text-red-400 transition-colors"
                      data-testid="link-biggest-mover-down"
                    >
                      {biggestFaller.teamName}
                    </Link>
                    <div className="text-xs sm:text-sm font-mono text-muted-foreground mt-0.5 sm:mt-1">
                      {biggestFaller.league}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          <Card className="border-2 border-foreground rounded-none">
            <CardHeader className="p-3 sm:p-4 lg:p-6">
              <CardTitle className="text-xs sm:text-sm font-mono">
                Teams Ranked by Elo Power Rating
              </CardTitle>
              <p className="text-xs text-muted-foreground font-mono mt-1 sm:mt-2 hidden sm:block">
                Dynamic rating system adjusting with every game. CHG shows movement since last recorded update.
              </p>
            </CardHeader>
            <CardContent className="p-2 sm:p-4 lg:p-6">
              {analytics.teamRankings.length === 0 ? (
                <div className="text-center p-4 sm:p-8 text-muted-foreground font-mono text-xs sm:text-sm">
                  No team rankings yet - Elo ratings being calculated
                </div>
              ) : (
                <div className="border-2 border-foreground rounded-none max-h-[400px] sm:max-h-[600px] overflow-y-auto">
                  <div className="overflow-x-auto">
                    <table className="w-full font-mono text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b-2 border-foreground bg-muted/50">
                          <th className="p-1.5 sm:p-2 lg:p-3 text-left font-bold text-xs">RK</th>
                          <th className="p-1.5 sm:p-2 lg:p-3 text-left font-bold text-xs">TEAM</th>
                          <th className="p-1.5 sm:p-2 lg:p-3 text-center font-bold text-xs">CHG</th>
                          <th className="p-1.5 sm:p-2 lg:p-3 text-center font-bold text-xs hidden sm:table-cell">RCRD</th>
                          <th className="p-1.5 sm:p-2 lg:p-3 text-center font-bold text-xs">ELO</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.teamRankings
                          .filter(team => sportFilter === 'ALL' || team.league === sportFilter)
                          .map((team, index) => (
                          <tr key={index} className="border-b border-border last:border-b-0 hover-elevate">
                            <td className="p-1.5 sm:p-2 lg:p-3 text-muted-foreground text-xs">{index + 1}</td>
                            <td className="p-1.5 sm:p-2 lg:p-3 font-bold">
                              <Link 
                                href={`/analytics/team/${encodeURIComponent(team.teamName)}`}
                                className="hover:text-primary transition-colors text-xs sm:text-sm"
                                data-testid={`link-team-${team.teamName}`}
                              >
                                {team.teamName}
                              </Link>
                              <div className="text-xs text-muted-foreground mt-0.5">{team.league}</div>
                            </td>
                            <td className="p-1.5 sm:p-2 lg:p-3 text-center">
                              <div className={`flex items-center justify-center gap-0.5 sm:gap-1 font-bold text-xs ${
                                team.eloChange > 5 ? 'text-green-500' : 
                                team.eloChange < -5 ? 'text-red-500' : 
                                'text-muted-foreground'
                              }`}>
                                {team.eloChange > 5 ? (
                                  <>
                                    <TrendingUp className="w-3 h-3 sm:w-4 sm:h-4" />
                                    <span className="text-xs">+{team.eloChange}</span>
                                  </>
                                ) : team.eloChange < -5 ? (
                                  <>
                                    <TrendingDown className="w-3 h-3 sm:w-4 sm:h-4" />
                                    <span className="text-xs">{team.eloChange}</span>
                                  </>
                                ) : (
                                  <>
                                    <Minus className="w-3 h-3 sm:w-4 sm:h-4" />
                                    <span className="text-xs">--</span>
                                  </>
                                )}
                              </div>
                            </td>
                            <td className="p-1.5 sm:p-2 lg:p-3 text-center font-mono text-xs hidden sm:table-cell">{team.record}</td>
                            <td className="p-1.5 sm:p-2 lg:p-3 text-center font-bold text-blue-500 text-xs sm:text-sm">{team.eloRating}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
          
          {/* Head-to-Head Comparison Tool */}
          <Card className="border-2 border-foreground rounded-none mt-4">
            <CardHeader>
              <CardTitle className="text-sm font-mono">HEAD-TO-HEAD COMPARISON</CardTitle>
              <p className="text-xs text-muted-foreground font-mono mt-2">
                Compare two teams to see who has the betting edge based on validated patterns
              </p>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="text-xs font-mono font-bold mb-2 block">TEAM A</label>
                  <select 
                    value={teamA}
                    onChange={(e) => setTeamA(e.target.value)}
                    className="w-full p-2 border-2 border-foreground rounded-none bg-background font-mono text-sm"
                    data-testid="select-team-a"
                  >
                    <option value="">Select Team...</option>
                    {analytics.teamRankings.map((team, idx) => (
                      <option key={idx} value={team.teamName}>
                        {team.teamName} ({team.league})
                      </option>
                    ))}
                  </select>
                </div>
                
                <div>
                  <label className="text-xs font-mono font-bold mb-2 block">TEAM B</label>
                  <select 
                    value={teamB}
                    onChange={(e) => setTeamB(e.target.value)}
                    className="w-full p-2 border-2 border-foreground rounded-none bg-background font-mono text-sm"
                    data-testid="select-team-b"
                  >
                    <option value="">Select Team...</option>
                    {analytics.teamRankings.map((team, idx) => (
                      <option key={idx} value={team.teamName}>
                        {team.teamName} ({team.league})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              
              {teamA && teamB && (() => {
                const teamAData = analytics.teamRankings.find(t => t.teamName === teamA);
                const teamBData = analytics.teamRankings.find(t => t.teamName === teamB);
                
                if (!teamAData || !teamBData) return null;
                
                const winner = teamAData.eloRating > teamBData.eloRating ? teamA : 
                               teamBData.eloRating > teamAData.eloRating ? teamB : 
                               'TIE';
                const eloDiff = Math.abs(teamAData.eloRating - teamBData.eloRating);
                
                return (
                  <div className="border-2 border-foreground rounded-none p-4 bg-muted/10">
                    <div className="text-center mb-4">
                      <div className="text-xs text-muted-foreground font-mono mb-1">POWER ADVANTAGE</div>
                      <div className={`text-3xl font-mono font-bold ${
                        winner === teamA ? 'text-green-500' : 
                        winner === teamB ? 'text-green-500' : 
                        'text-yellow-500'
                      }`}>
                        {winner === 'TIE' ? 'EVENLY MATCHED' : `FAVOR ${winner}`}
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4 font-mono text-sm">
                      <div className="text-center p-3 border-2 border-foreground rounded-none">
                        <div className="font-bold mb-2">{teamA}</div>
                        <div className="text-xs text-muted-foreground mb-1">ELO RATING</div>
                        <div className="text-2xl font-bold text-blue-500">
                          {teamAData.eloRating}
                        </div>
                        <div className="text-xs text-muted-foreground mt-2">RECORD</div>
                        <div className="text-xl font-bold">{teamAData.record}</div>
                        <div className="text-xs mt-2">
                          <span className={`font-bold ${
                            teamAData.eloChange > 0 ? 'text-green-500' : 
                            teamAData.eloChange < 0 ? 'text-red-500' : 
                            'text-muted-foreground'
                          }`}>
                            {teamAData.eloChange > 0 ? '+' : ''}{teamAData.eloChange} (LAST)
                          </span>
                        </div>
                      </div>
                      
                      <div className="text-center p-3 border-2 border-foreground rounded-none">
                        <div className="font-bold mb-2">{teamB}</div>
                        <div className="text-xs text-muted-foreground mb-1">ELO RATING</div>
                        <div className="text-2xl font-bold text-blue-500">
                          {teamBData.eloRating}
                        </div>
                        <div className="text-xs text-muted-foreground mt-2">RECORD</div>
                        <div className="text-xl font-bold">{teamBData.record}</div>
                        <div className="text-xs mt-2">
                          <span className={`font-bold ${
                            teamBData.eloChange > 0 ? 'text-green-500' : 
                            teamBData.eloChange < 0 ? 'text-red-500' : 
                            'text-muted-foreground'
                          }`}>
                            {teamBData.eloChange > 0 ? '+' : ''}{teamBData.eloChange} (LAST)
                          </span>
                        </div>
                      </div>
                    </div>
                    
                    <div className="text-center mt-4 p-3 border-t-2 border-foreground">
                      <div className="text-xs font-mono">
                        {winner === 'TIE' ? (
                          <span className="text-muted-foreground">Both teams have identical Elo ratings. No statistical edge.</span>
                        ) : (
                          <span>
                            <span className="font-bold text-green-500">{winner}</span> has a{' '}
                            <span className="font-bold text-blue-500">{eloDiff}</span> point Elo advantage
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
          </>}
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* TRACK RECORD - DAILY PERFORMANCE */}
        <div>
          <div
            className="flex items-center justify-between gap-2 sm:gap-3 mb-3 sm:mb-4 flex-wrap cursor-pointer select-none"
            onClick={() => setTrackRecordCollapsed(c => !c)}
          >
            <div className="flex items-center gap-2 sm:gap-3">
              <Calendar className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
              <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">TRACK RECORD</h2>
            </div>
            <div className="flex items-center gap-2">
            <div className="flex gap-1 flex-wrap" onClick={e => e.stopPropagation()}>
              {(['ALL', 'NBA', 'NFL', 'EPL', 'MLB'] as const).map((league) => (
                <Button
                  key={league}
                  size="sm"
                  variant={trackRecordLeague === league ? 'default' : 'outline'}
                  onClick={() => setTrackRecordLeague(league)}
                  className="font-mono text-xs px-2 py-1 h-7"
                  data-testid={`button-track-record-${league.toLowerCase()}`}
                >
                  {league}
                </Button>
              ))}
            </div>
            {trackRecordCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />}
            </div>
          </div>

          {!trackRecordCollapsed && <Card className="border-2 border-foreground rounded-none">
            <CardHeader className="p-3 sm:p-4 lg:p-6">
              <CardTitle className="text-xs sm:text-sm font-mono">
                How The Machine Performs Each Day {trackRecordLeague !== 'ALL' && `(${trackRecordLeague})`}
              </CardTitle>
              <p className="text-xs text-muted-foreground font-mono mt-1 sm:mt-2 hidden sm:block">
                {trackRecordLeague === 'ALL' 
                  ? 'Recent daily prediction performance showing win rate, units, and ROI per day'
                  : `${trackRecordLeague} predictions only - win rate, units, and ROI per day`}
              </p>
            </CardHeader>
            <CardContent className="p-2 sm:p-4 lg:p-6">
              {analytics.dailyPerformance.length === 0 ? (
                <div className="text-center p-4 sm:p-8 text-muted-foreground font-mono text-xs sm:text-sm">
                  No daily performance data yet - waiting for graded matches
                </div>
              ) : (
                <div className="border-2 border-foreground rounded-none max-h-[400px] sm:max-h-[600px] overflow-y-auto">
                  <div className="overflow-x-auto">
                    <table className="w-full font-mono text-xs">
                      <thead>
                        <tr className="border-b-2 border-foreground bg-muted/50">
                          <th className="p-1.5 sm:p-2 lg:p-3 text-left font-bold text-xs">DATE</th>
                          <th className="p-1.5 sm:p-2 lg:p-3 text-center font-bold text-xs">RCRD</th>
                          <th className="p-1.5 sm:p-2 lg:p-3 text-center font-bold text-xs">WIN%</th>
                          <th className="p-1.5 sm:p-2 lg:p-3 text-right font-bold text-xs hidden sm:table-cell">UNITS</th>
                          <th className="p-1.5 sm:p-2 lg:p-3 text-right font-bold text-xs hidden sm:table-cell">ROI</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.dailyPerformance.map((day, index) => (
                          <tr key={index} className="border-b border-border last:border-b-0 hover-elevate" data-testid={`row-daily-${day.date}`}>
                            <td className="p-1.5 sm:p-2 lg:p-3 text-xs">{day.date}</td>
                            <td className="p-1.5 sm:p-2 lg:p-3 text-center font-bold text-xs">{day.wins}-{day.losses}</td>
                            <td className="p-1.5 sm:p-2 lg:p-3 text-center">
                              <span className={`font-bold text-xs ${parseFloat(day.winRate) >= 50 ? 'text-green-500' : 'text-red-500'}`}>
                                {day.winRate}%
                              </span>
                            </td>
                            <td className={`p-1.5 sm:p-2 lg:p-3 text-right font-bold text-xs hidden sm:table-cell ${parseFloat(day.units) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                              {parseFloat(day.units) >= 0 ? '+' : ''}{day.units}U
                            </td>
                            <td className={`p-1.5 sm:p-2 lg:p-3 text-right font-bold text-xs hidden sm:table-cell ${parseFloat(day.roi) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                              {parseFloat(day.roi) >= 0 ? '+' : ''}{day.roi}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>}
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* CROWD vs MACHINE */}
        <div data-testid="crowd-vs-machine-section">
          <div
            className="flex items-center justify-between gap-2 sm:gap-3 mb-3 sm:mb-4 flex-wrap cursor-pointer select-none"
            onClick={() => setCrowdMachineCollapsed(c => !c)}
          >
            <div className="flex items-center gap-2 sm:gap-3">
              <Target className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
              <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">CROWD vs MACHINE</h2>
              <Badge variant="outline" className="font-mono text-xs">CASE STUDY</Badge>
            </div>
            <div className="flex items-center gap-2">
              {crowdMachineCollapsed
                ? <ChevronDown className="w-4 h-4 text-muted-foreground" />
                : <ChevronUp className="w-4 h-4 text-muted-foreground" />}
            </div>
          </div>

          {!crowdMachineCollapsed && (
            <Card>
              <CardContent className="pt-4 sm:pt-6">
                {crowdLoading ? (
                  <div className="font-mono text-xs text-muted-foreground text-center py-8">
                    LOADING DATA...
                  </div>
                ) : !crowdVsMachine?.hasData ? (
                  <div className="space-y-4">
                    <div className="font-mono text-xs text-muted-foreground text-center py-4">
                      NOT ENOUGH DATA YET — building as matches are graded with crowd picks
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {[
                        { label: "CROWD ALIGNED", desc: "≥60% agree with The Machine", color: "text-green-600 dark:text-green-400" },
                        { label: "CROWD SPLIT", desc: "41–59% agree with The Machine", color: "text-yellow-600 dark:text-yellow-400" },
                        { label: "CROWD DIVERGED", desc: "≤40% agree with The Machine", color: "text-red-500 dark:text-red-400" },
                      ].map(g => (
                        <div key={g.label} className="border p-3 space-y-1">
                          <div className={`font-mono text-xs font-bold ${g.color}`}>{g.label}</div>
                          <div className="font-mono text-xs text-muted-foreground">{g.desc}</div>
                          <div className="font-mono text-lg font-bold text-muted-foreground/40">--%</div>
                          <div className="font-mono text-xs text-muted-foreground">Machine accuracy</div>
                        </div>
                      ))}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground border p-3 space-y-1">
                      <div className="font-bold">WHAT THIS WILL SHOW</div>
                      <div>When the crowd strongly agrees with The Machine, does accuracy go up? When they disagree, does it drop — or does The Machine hold firm? This section tracks those patterns as data accumulates and reveals whether crowd wisdom can predict Machine errors.</div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4 sm:space-y-6">
                    {/* Summary row */}
                    <div className="font-mono text-xs text-muted-foreground">
                      BASED ON {crowdVsMachine.totalMatches} GRADED MATCHES WITH CROWD DATA
                    </div>

                    {/* Three group cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {/* Aligned */}
                      <div className="border p-3 space-y-2" data-testid="crowd-aligned-card">
                        <div className="font-mono text-xs font-bold text-green-600 dark:text-green-400">CROWD ALIGNED</div>
                        <div className="font-mono text-xs text-muted-foreground">≥60% agreed with Machine</div>
                        {crowdVsMachine.aligned ? (
                          <>
                            <div className="font-mono text-2xl font-bold">{crowdVsMachine.aligned.machineAccuracy}%</div>
                            <div className="font-mono text-xs text-muted-foreground">
                              Machine accuracy · {crowdVsMachine.aligned.machineCorrect}/{crowdVsMachine.aligned.total} correct
                            </div>
                            <div className="font-mono text-xs text-muted-foreground">
                              avg crowd agree {crowdVsMachine.aligned.avgCrowdAgree}%
                            </div>
                          </>
                        ) : (
                          <div className="font-mono text-xs text-muted-foreground">No data yet</div>
                        )}
                      </div>

                      {/* Mixed */}
                      <div className="border p-3 space-y-2" data-testid="crowd-mixed-card">
                        <div className="font-mono text-xs font-bold text-yellow-600 dark:text-yellow-400">CROWD SPLIT</div>
                        <div className="font-mono text-xs text-muted-foreground">41–59% agreed with Machine</div>
                        {crowdVsMachine.mixed ? (
                          <>
                            <div className="font-mono text-2xl font-bold">{crowdVsMachine.mixed.machineAccuracy}%</div>
                            <div className="font-mono text-xs text-muted-foreground">
                              Machine accuracy · {crowdVsMachine.mixed.machineCorrect}/{crowdVsMachine.mixed.total} correct
                            </div>
                            <div className="font-mono text-xs text-muted-foreground">
                              avg crowd agree {crowdVsMachine.mixed.avgCrowdAgree}%
                            </div>
                          </>
                        ) : (
                          <div className="font-mono text-xs text-muted-foreground">No data yet</div>
                        )}
                      </div>

                      {/* Diverged */}
                      <div className="border p-3 space-y-2" data-testid="crowd-diverged-card">
                        <div className="font-mono text-xs font-bold text-red-500 dark:text-red-400">CROWD DIVERGED</div>
                        <div className="font-mono text-xs text-muted-foreground">≤40% agreed with Machine</div>
                        {crowdVsMachine.diverged ? (
                          <>
                            <div className="font-mono text-2xl font-bold">{crowdVsMachine.diverged.machineAccuracy}%</div>
                            <div className="font-mono text-xs text-muted-foreground">
                              Machine accuracy · {crowdVsMachine.diverged.machineCorrect}/{crowdVsMachine.diverged.total} correct
                            </div>
                            <div className="font-mono text-xs text-muted-foreground">
                              avg crowd agree {crowdVsMachine.diverged.avgCrowdAgree}%
                            </div>
                          </>
                        ) : (
                          <div className="font-mono text-xs text-muted-foreground">No data yet</div>
                        )}
                      </div>
                    </div>

                    {/* Key insight */}
                    {crowdVsMachine.aligned && crowdVsMachine.diverged && (
                      <div className="border p-3 font-mono text-xs space-y-1">
                        <div className="font-bold">INSIGHT</div>
                        {crowdVsMachine.aligned.machineAccuracy > crowdVsMachine.diverged.machineAccuracy ? (
                          <div className="text-muted-foreground">
                            The Machine is {crowdVsMachine.aligned.machineAccuracy - crowdVsMachine.diverged.machineAccuracy}pp more accurate when the crowd agrees.
                            Crowd consensus is a positive signal.
                          </div>
                        ) : crowdVsMachine.diverged.machineAccuracy > crowdVsMachine.aligned.machineAccuracy ? (
                          <div className="text-muted-foreground">
                            The Machine is {crowdVsMachine.diverged.machineAccuracy - crowdVsMachine.aligned.machineAccuracy}pp more accurate when the crowd disagrees.
                            The Machine holds firm against the crowd.
                          </div>
                        ) : (
                          <div className="text-muted-foreground">
                            Crowd agreement makes no difference to Machine accuracy — The Machine is independent.
                          </div>
                        )}
                      </div>
                    )}

                    {/* Per-league breakdown */}
                    {crowdVsMachine.byLeague.length > 0 && (
                      <div className="space-y-2">
                        <div className="font-mono text-xs font-bold">BY LEAGUE</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {crowdVsMachine.byLeague.map(l => (
                            <div key={l.league} className="border p-3 space-y-2" data-testid={`crowd-league-${l.league.toLowerCase()}`}>
                              <div className="flex items-center justify-between gap-2">
                                <div className="font-mono text-xs font-bold">{l.league}</div>
                                <div className="font-mono text-xs text-muted-foreground">{l.total} matches</div>
                              </div>
                              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                                <div>
                                  <div className="text-green-600 dark:text-green-400">ALIGNED</div>
                                  <div className="font-bold">
                                    {l.aligned ? `${l.aligned.machineAccuracy}%` : '--'}
                                  </div>
                                  {l.aligned && <div className="text-muted-foreground">{l.aligned.total} matches</div>}
                                </div>
                                <div>
                                  <div className="text-red-500 dark:text-red-400">DIVERGED</div>
                                  <div className="font-bold">
                                    {l.diverged ? `${l.diverged.machineAccuracy}%` : '--'}
                                  </div>
                                  {l.diverged && <div className="text-muted-foreground">{l.diverged.total} matches</div>}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* LIVE INJURY REPORT */}
        <div>
          <div
            className="flex items-center justify-between flex-wrap gap-2 mb-3 sm:mb-4 cursor-pointer select-none"
            onClick={() => setInjuryCollapsed(c => !c)}
          >
            <div className="flex items-center gap-2 sm:gap-3">
              <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6 text-red-500" />
              <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">LIVE INJURY REPORT</h2>
            </div>
            <div className="flex items-center gap-2">
            <div className="flex flex-wrap gap-1" onClick={e => e.stopPropagation()}>
              {(['ALL', 'NBA', 'EPL', 'NFL', 'MLB'] as const).map(l => (
                <Button
                  key={l}
                  size="sm"
                  variant={injuryLeague === l ? 'default' : 'outline'}
                  onClick={() => setInjuryLeague(l)}
                  className="font-mono text-xs"
                  data-testid={`button-injury-filter-${l.toLowerCase()}`}
                >
                  {l}
                </Button>
              ))}
            </div>
            {injuryCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />}
            </div>
          </div>
          {!injuryCollapsed && <>
          <p className="font-mono text-xs text-muted-foreground mb-3">
            Injury data for upcoming games (next 48 hours) · Importance rating reflects player's impact on team win probability
          </p>

          <Card className="border-2 border-foreground rounded-none">
            <CardContent className="p-4 sm:p-6">
              {injuryLoading ? (
                <div className="font-mono text-muted-foreground text-center py-8">
                  LOADING INJURY DATA...
                </div>
              ) : !injuryReport || injuryReport.leagues.length === 0 ? (
                <div className="font-mono text-muted-foreground text-center py-8">
                  NO UPCOMING GAMES FOUND IN NEXT 48 HOURS
                </div>
              ) : (() => {
                const filtered = injuryLeague === 'ALL'
                  ? injuryReport.leagues
                  : injuryReport.leagues.filter(l => l.league === injuryLeague);
                
                if (filtered.length === 0) {
                  return (
                    <div className="font-mono text-muted-foreground text-center py-8">
                      NO {injuryLeague} GAMES SCHEDULED IN NEXT 48 HOURS
                    </div>
                  );
                }
                
                // Helper: colored importance badge
                const ImportanceBadge = ({ rating }: { rating: number | null }) => {
                  if (rating === null) return null;
                  const color =
                    rating >= 8 ? 'border-red-500 text-red-500 bg-red-500/10' :
                    rating >= 6 ? 'border-yellow-500 text-yellow-500 bg-yellow-500/10' :
                    rating >= 4 ? 'border-blue-500 text-blue-500 bg-blue-500/10' :
                    'border-muted text-muted-foreground bg-muted/20';
                  return (
                    <span className={`font-mono text-[10px] font-bold px-1 py-0.5 border ${color}`}>
                      {rating}/10
                    </span>
                  );
                };

                // Helper: status chip
                const StatusChip = ({ status }: { status: string }) => {
                  const s = status.toLowerCase();
                  const style =
                    s === 'out' ? 'border-red-500/60 text-red-500 bg-red-500/10' :
                    s === 'doubtful' ? 'border-orange-500/60 text-orange-500 bg-orange-500/10' :
                    s === 'questionable' ? 'border-yellow-500/60 text-yellow-500 bg-yellow-500/10' :
                    'border-muted text-muted-foreground bg-muted/20';
                  const label =
                    s === 'out' ? 'OUT' :
                    s === 'doubtful' ? 'DOUBT' :
                    s === 'questionable' ? 'Q' :
                    status.toUpperCase().slice(0, 5);
                  return (
                    <span className={`font-mono text-[10px] font-bold px-1 py-0.5 border ${style}`}>
                      {label}
                    </span>
                  );
                };

                return (
                  <div className="space-y-6">
                    {filtered.map(leagueData => (
                      <div key={leagueData.league}>
                        <div className="flex items-center gap-2 mb-3">
                          <Badge variant="outline" className="font-mono rounded-none font-bold">
                            {leagueData.league}
                          </Badge>
                          <span className="font-mono text-xs text-muted-foreground">
                            {leagueData.games.length} game{leagueData.games.length !== 1 ? 's' : ''}
                          </span>
                        </div>
                        
                        <div className="space-y-3">
                          {leagueData.games.map(game => {
                            const allInjuries = game.injuries;
                            const homeInjuries = allInjuries.filter(i => i.teamName === game.homeTeam);
                            const awayInjuries = allInjuries.filter(i => i.teamName === game.awayTeam);

                            const renderTeamInjuries = (teamName: string, injuries: typeof allInjuries) => {
                              if (injuries.length === 0) {
                                return (
                                  <div className="flex items-center gap-1.5 font-mono text-xs text-green-500">
                                    <Shield className="w-3 h-3" />
                                    <span>Healthy</span>
                                  </div>
                                );
                              }
                              const keyOnes = injuries.filter(
                                i => (i.status === 'Out' || i.status === 'Doubtful') && (i.importanceRating ?? 0) >= 7
                              );
                              const rest = injuries.filter(
                                i => !((i.status === 'Out' || i.status === 'Doubtful') && (i.importanceRating ?? 0) >= 7)
                              );
                              return (
                                <div className="space-y-1.5">
                                  {keyOnes.map((inj, i) => (
                                    <div key={i} className="flex items-center justify-between gap-2 p-1.5 bg-red-500/5 border border-red-500/20" data-testid={`injury-key-${i}`}>
                                      <div className="min-w-0">
                                        <span className="font-mono font-bold text-xs">{inj.playerName}</span>
                                        {inj.description && (
                                          <span className="font-mono text-[10px] text-muted-foreground/60 ml-1.5 hidden sm:inline">· {inj.description.slice(0, 40)}</span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-1 shrink-0">
                                        <ImportanceBadge rating={inj.importanceRating} />
                                        <StatusChip status={inj.status} />
                                      </div>
                                    </div>
                                  ))}
                                  {rest.length > 0 && (
                                    <div className="flex flex-wrap gap-1" data-testid="injury-other-chips">
                                      {rest.slice(0, 6).map((inj, i) => {
                                        const s = inj.status.toLowerCase();
                                        const chipStyle =
                                          s === 'out' ? 'border-red-500/50 text-red-500 bg-red-500/10' :
                                          s === 'doubtful' ? 'border-orange-500/50 text-orange-500 bg-orange-500/10' :
                                          s === 'questionable' ? 'border-yellow-500/50 text-yellow-500 bg-yellow-500/10' :
                                          'border-muted text-muted-foreground bg-muted/10';
                                        const statusLabel =
                                          s === 'out' ? 'OUT' : s === 'doubtful' ? 'DBT' : s === 'questionable' ? 'Q' : inj.status.slice(0,3).toUpperCase();
                                        return (
                                          <span
                                            key={i}
                                            className={`inline-flex items-center gap-1 font-mono text-[11px] px-1 py-0.5 border ${chipStyle}`}
                                            title={inj.description || ''}
                                          >
                                            {inj.playerName}
                                            <span className="font-bold">{statusLabel}</span>
                                          </span>
                                        );
                                      })}
                                      {rest.length > 6 && (
                                        <span className="font-mono text-xs text-muted-foreground self-center">+{rest.length - 6}</span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            };

                            return (
                              <div key={game.matchId} className="border border-border p-3 sm:p-4">
                                {/* Game Header */}
                                <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                                  <div className="font-mono font-bold text-sm">
                                    {game.homeTeam} <span className="text-muted-foreground font-normal">vs</span> {game.awayTeam}
                                  </div>
                                  <div className="font-mono text-xs text-muted-foreground">
                                    {new Date(game.startTime).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} · {new Date(game.startTime).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                                  </div>
                                </div>

                                {allInjuries.length === 0 ? (
                                  <div className="flex items-center gap-2 font-mono text-xs text-green-500">
                                    <Shield className="w-3 h-3" />
                                    Both squads healthy
                                  </div>
                                ) : (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {/* Home team column */}
                                    <div>
                                      <div className="font-mono text-[10px] font-bold tracking-widest text-muted-foreground mb-1.5 uppercase">
                                        {game.homeTeam}
                                      </div>
                                      {renderTeamInjuries(game.homeTeam, homeInjuries)}
                                    </div>
                                    {/* Away team column */}
                                    <div className="sm:border-l sm:border-border sm:pl-3">
                                      <div className="font-mono text-[10px] font-bold tracking-widest text-muted-foreground mb-1.5 uppercase">
                                        {game.awayTeam}
                                      </div>
                                      {renderTeamInjuries(game.awayTeam, awayInjuries)}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                    
                    <div className="pt-2 border-t border-muted/30">
                      <p className="font-mono text-xs text-muted-foreground">
                        <strong>Importance rating (1-10)</strong> — NBA uses estimated Box Plus/Minus from box score data blended with minutes share. Other sports use minutes + net impact per 100 possessions. Players rated 7+ trigger score adjustments in The Machine's projections.
                        {injuryReport.fetchedAt && (
                          <span className="ml-2 text-muted-foreground/60">
                            · Updated {new Date(injuryReport.fetchedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
          </>}
        </div>

        {/* Footer */}
        <div className="border-2 border-foreground rounded-none p-4 bg-muted/30 font-mono text-xs text-muted-foreground text-center">
          Track Record units are calculated using standard -110 odds (Risk $110 to win $100 · common in US sportsbooks)
          <br />
          High Confidence = Predictions with 70%+ AI confidence rating
        </div>
      </div>
    </div>
  );
}

