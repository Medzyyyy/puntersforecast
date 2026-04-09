import { useQuery, useMutation } from "@tanstack/react-query";
import { Brain, Calendar, RefreshCw, TrendingUp, TrendingDown, Target, Gauge, Minus, Lock, Trophy, Medal, Crown, History, X, AlertTriangle, Shield, Activity as ActivityIcon, CheckCircle2, XCircle, ChevronDown, ChevronUp, Unlock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useState, useRef, useEffect } from "react";
import { format } from "date-fns";
import { Link } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";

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

  const { data, isLoading } = useQuery<{ predictions: UnlockedPrediction[] }>({
    queryKey: ['/api/predictions/unlocked'],
    enabled: !!user,
  });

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
            const { match, prediction, userPick } = item;
            const machinePickLabel = pickLabel(prediction.machinePick, match.homeTeam, match.awayTeam);
            const isGraded = userPick.wasCorrect !== null;
            const isCorrect = userPick.wasCorrect === true;
            const isLive = match.status === 'LIVE';
            const isFinal = match.status === 'FINAL' || match.status === 'COMPLETED';

            return (
              <Link key={item.matchId} href={`/match/${item.matchId}`}>
                <Card
                  className="border-2 border-foreground rounded-none hover-elevate cursor-pointer"
                  data-testid={`prediction-card-${item.matchId}`}
                >
                  <div className="p-3 sm:p-4">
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

                      {/* Right: pick result + date + arrow */}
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
                        <ChevronDown className="w-4 h-4 text-muted-foreground -rotate-90" />
                      </div>
                    </div>

                    {/* Teaser: machine pick + your pick */}
                    <div className="mt-3 flex items-center gap-4 flex-wrap">
                      <div>
                        <div className="font-mono text-[10px] text-muted-foreground tracking-widest">MACHINE</div>
                        <div className="font-mono text-xs font-bold">{machinePickLabel} · {prediction.confidencePct}%</div>
                      </div>
                      <div>
                        <div className="font-mono text-[10px] text-muted-foreground tracking-widest">YOUR PICK</div>
                        <div className={`font-mono text-xs font-bold ${isGraded ? (isCorrect ? 'text-green-500' : 'text-red-500') : ''}`}>
                          {pickLabel(userPick.choice, match.homeTeam, match.awayTeam)}
                          {isGraded && <span className="ml-1">{isCorrect ? '✓' : '✗'}</span>}
                        </div>
                      </div>
                      <div className="ml-auto font-mono text-[10px] text-muted-foreground tracking-widest">
                        DEEP DIVE →
                      </div>
                    </div>
                  </div>
                </Card>
              </Link>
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
    staleTime: 1000 * 60 * 5, // 5 minutes
  });

  if (isLoading) {
    return (
      <div className="mb-8 animate-pulse">
        <div className="h-2 w-32 bg-muted rounded mb-6" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-border">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="bg-background p-6 flex flex-col gap-3">
              <div className="h-12 w-24 bg-muted rounded" />
              <div className="h-2 w-20 bg-muted rounded" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!data) return null;

  const spreadTotal = data.spreadPredictions.total;
  const spreadAccuracy = spreadTotal > 0 ? Math.round((data.spreadPredictions.spreadWins / spreadTotal) * 1000) / 10 : 0;
  const totalsAccuracy = spreadTotal > 0 ? Math.round((data.spreadPredictions.totalWins / spreadTotal) * 1000) / 10 : 0;
  const overallBar = Math.min(100, data.overall.accuracy);
  const recentBar = Math.min(100, data.recent7Days.accuracy);

  return (
    <div data-testid="accuracy-dashboard">
      {/* Four key stats — simple bordered row */}
      <div className="border border-border divide-y sm:divide-y-0 sm:divide-x divide-border grid grid-cols-2 sm:grid-cols-4">
        <div className="p-4 flex flex-col gap-1" data-testid="overall-accuracy">
          <div className="font-mono text-[10px] tracking-widest text-muted-foreground">OVERALL</div>
          <div className="font-mono text-2xl font-bold tabular-nums">{data.overall.accuracy}%</div>
          <div className="font-mono text-[10px] text-muted-foreground">{data.overall.totalCorrect}/{data.overall.totalGraded} picks</div>
          <div className="w-full h-px bg-border overflow-hidden mt-1">
            <div className="h-full bg-foreground" style={{ width: `${overallBar}%` }} />
          </div>
        </div>

        <div className="p-4 flex flex-col gap-1" data-testid="recent-accuracy">
          <div className="font-mono text-[10px] tracking-widest text-muted-foreground">LAST 7 DAYS</div>
          <div className={`font-mono text-2xl font-bold tabular-nums ${data.recent7Days.accuracy >= 55 ? 'text-green-500' : data.recent7Days.accuracy < 50 ? 'text-red-500' : ''}`}>
            {data.recent7Days.accuracy}%
          </div>
          <div className="font-mono text-[10px] text-muted-foreground">{data.recent7Days.totalCorrect}/{data.recent7Days.totalGraded} picks</div>
          <div className="w-full h-px bg-border overflow-hidden mt-1">
            <div className={`h-full ${data.recent7Days.accuracy >= 55 ? 'bg-green-500' : data.recent7Days.accuracy < 50 ? 'bg-red-500' : 'bg-foreground'}`} style={{ width: `${recentBar}%` }} />
          </div>
        </div>

        <div className="p-4 flex flex-col gap-1" data-testid="current-streak">
          <div className="font-mono text-[10px] tracking-widest text-muted-foreground">CURRENT STREAK</div>
          <div className={`font-mono text-2xl font-bold tabular-nums ${data.currentStreak > 0 ? 'text-green-500' : ''}`}>
            {data.currentStreak}W
          </div>
          <div className="font-mono text-[10px] text-muted-foreground">Best: {data.bestStreak}</div>
        </div>

        <div className="p-4 flex flex-col gap-1" data-testid="spread-accuracy">
          <div className="font-mono text-[10px] tracking-widest text-muted-foreground">SPREAD ATS</div>
          <div className="font-mono text-2xl font-bold tabular-nums">{spreadAccuracy}%</div>
          <div className="font-mono text-[10px] text-muted-foreground">{data.spreadPredictions.spreadWins}/{spreadTotal} covers</div>
          <div className="w-full h-px bg-border overflow-hidden mt-1">
            <div className="h-full bg-foreground" style={{ width: `${Math.min(100, spreadAccuracy)}%` }} />
          </div>
        </div>
      </div>

      {/* League accuracy — simple table */}
      {data.byLeague.length > 0 && (
        <div className="border border-t-0 border-border">
          {data.byLeague.map((league, i) => {
            const acc = league.accuracy;
            return (
              <div
                key={league.league}
                className={`flex items-center justify-between px-4 py-2.5 font-mono text-xs ${i < data.byLeague.length - 1 ? 'border-b border-border' : ''}`}
                data-testid={`accuracy-${league.league.toLowerCase()}`}
              >
                <span className="text-muted-foreground tracking-widest text-[10px]">{league.league}</span>
                <div className="flex items-center gap-4">
                  <div className="w-20 h-px bg-border overflow-hidden hidden sm:block">
                    <div className={`h-full ${acc >= 55 ? 'bg-green-500' : acc < 50 ? 'bg-red-500' : 'bg-foreground'}`} style={{ width: `${Math.min(100, acc)}%` }} />
                  </div>
                  <span className={`font-bold tabular-nums w-10 text-right ${acc >= 55 ? 'text-green-500' : acc < 50 ? 'text-red-500' : ''}`}>{acc}%</span>
                  <span className="text-muted-foreground text-[10px]">{league.totalCorrect}/{league.totalGraded}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Calibration */}
      {data.calibration && (
        <div className="border border-t-0 border-border">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-border flex-wrap gap-2">
            <span className="font-mono text-[10px] tracking-widest text-muted-foreground">CONFIDENCE CALIBRATION</span>
            {data.calibration.brierScore !== null && (
              <span className="font-mono text-[10px] text-muted-foreground">
                Brier: <span className={data.calibration.brierScore < 0.25 ? 'text-green-500' : data.calibration.brierScore < 0.35 ? '' : 'text-red-500'}>
                  {data.calibration.brierScore.toFixed(3)}
                </span>
              </span>
            )}
          </div>
          <div className="grid grid-cols-4 divide-x divide-border">
            {data.calibration.buckets.map((bucket) => (
              <div key={bucket.range} className="px-3 py-3 flex flex-col gap-1" data-testid={`calibration-${bucket.range}`}>
                <div className="font-mono text-[10px] text-muted-foreground tracking-widest">{bucket.range}%</div>
                <div className={`font-mono text-base font-bold tabular-nums ${bucket.accuracy >= parseInt(bucket.range.split('-')[0]) ? 'text-green-500' : 'text-red-500'}`}>
                  {bucket.accuracy}%
                </div>
                <div className="font-mono text-[10px] text-muted-foreground">{bucket.correct}/{bucket.total}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function AILinesSection() {
  const { user, isAdmin, isModerator: isMod } = useAuth();
  const { toast } = useToast();
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [leagueFilter, setLeagueFilter] = useState<string>('ALL');
  const isModerator = isMod || isAdmin;
  
  const { data, isLoading } = useQuery<{ pending: SpreadPrediction[]; graded: SpreadPrediction[]; stats: SpreadPredictionStats }>({
    queryKey: ['/api/spread-predictions'],
    staleTime: 1000 * 60 * 2, // 2 minutes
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
          <CardContent className="p-0">
            <div className="animate-pulse">
              <div className="grid grid-cols-3 divide-x divide-border border-b border-border">
                {[0, 1, 2].map(i => (
                  <div key={i} className="p-4 flex flex-col gap-2">
                    <div className="h-2 w-16 bg-muted rounded" />
                    <div className="h-6 w-12 bg-muted rounded" />
                  </div>
                ))}
              </div>
              {[...Array(4)].map((_, i) => (
                <div key={i} className="flex items-center gap-4 px-4 py-4 border-b border-border last:border-b-0">
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-40 bg-muted rounded" />
                    <div className="h-2 w-28 bg-muted rounded" />
                  </div>
                  <div className="h-4 w-16 bg-muted rounded" />
                  <div className="h-4 w-10 bg-muted rounded" />
                </div>
              ))}
            </div>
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
          {isAdmin && (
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
          {['NBA', 'EPL', 'NFL', 'MLB', 'AFL'].map(league => {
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
                              disabled={gradeMutation.isPending}
                              data-testid={`button-grade-sw-to-${pred.id}`}
                              onClick={() => gradeMutation.mutate({
                                id: pred.id,
                                spreadResult: 'WON',
                                totalResult: 'OVER_WON',
                                actualHomeScore: pred.actualHomeScore,
                                actualAwayScore: pred.actualAwayScore,
                              })}
                            >
                              S:W T:O
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-green-500 border-green-500 hover:bg-green-500/20"
                              disabled={gradeMutation.isPending}
                              data-testid={`button-grade-sw-tu-${pred.id}`}
                              onClick={() => gradeMutation.mutate({
                                id: pred.id,
                                spreadResult: 'WON',
                                totalResult: 'UNDER_WON',
                                actualHomeScore: pred.actualHomeScore,
                                actualAwayScore: pred.actualAwayScore,
                              })}
                            >
                              S:W T:U
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-red-500 border-red-500 hover:bg-red-500/20"
                              disabled={gradeMutation.isPending}
                              data-testid={`button-grade-sl-to-${pred.id}`}
                              onClick={() => gradeMutation.mutate({
                                id: pred.id,
                                spreadResult: 'LOST',
                                totalResult: 'OVER_WON',
                                actualHomeScore: pred.actualHomeScore,
                                actualAwayScore: pred.actualAwayScore,
                              })}
                            >
                              S:L T:O
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-red-500 border-red-500 hover:bg-red-500/20"
                              disabled={gradeMutation.isPending}
                              data-testid={`button-grade-sl-tu-${pred.id}`}
                              onClick={() => gradeMutation.mutate({
                                id: pred.id,
                                spreadResult: 'LOST',
                                totalResult: 'UNDER_WON',
                                actualHomeScore: pred.actualHomeScore,
                                actualAwayScore: pred.actualAwayScore,
                              })}
                            >
                              S:L T:U
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>

                    {pred.analysis && (
                      <div className="space-y-1 pt-2 border-t border-border">
                        <div className="font-mono text-xs text-muted-foreground font-bold">ANALYSIS:</div>
                        <div className="font-mono text-xs text-muted-foreground leading-relaxed">{pred.analysis}</div>
                      </div>
                    )}

                    {keyFactors.length > 0 && (
                      <div className="space-y-1 pt-2 border-t border-border">
                        <div className="font-mono text-xs text-muted-foreground font-bold">KEY FACTORS:</div>
                        <div className="space-y-0.5">
                          {keyFactors.slice(0, 3).map((factor, i) => (
                            <div key={i} className="font-mono text-xs text-muted-foreground flex items-start gap-1">
                              <span className="text-foreground mt-0.5">·</span>
                              <span>{factor}</span>
                            </div>
                          ))}
                        </div>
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
          <h3 className="text-sm font-mono font-bold text-muted-foreground">GRADED ({graded.length})</h3>
          <Card className="border-2 border-foreground rounded-none">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full font-mono text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/50">
                      <th className="p-2 sm:p-3 text-left">MATCHUP</th>
                      <th className="p-2 sm:p-3 text-center">SPREAD</th>
                      <th className="p-2 sm:p-3 text-center">TOTAL</th>
                      <th className="p-2 sm:p-3 text-center hidden sm:table-cell">SCORE</th>
                      <th className="p-2 sm:p-3 text-center">RESULT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {graded.map(pred => (
                      <tr key={pred.id} className="border-b border-border last:border-b-0">
                        <td className="p-2 sm:p-3">
                          <div className="font-bold truncate max-w-[120px] sm:max-w-[200px]">
                            {pred.awayTeamName} @ {pred.homeTeamName}
                          </div>
                          <div className="text-muted-foreground text-[10px]">
                            {formatDate(pred.matchStartTime)} | {pred.league}
                          </div>
                        </td>
                        <td className="p-2 sm:p-3 text-center">
                          <div>{pred.homeTeamName.split(' ').pop()} {formatSpread(-pred.predictedSpread)}</div>
                          <div className="text-muted-foreground">({pred.spreadConfidence}%)</div>
                        </td>
                        <td className="p-2 sm:p-3 text-center">
                          <div>{pred.predictedTotal.toFixed(1)}</div>
                          <div className="text-muted-foreground">({pred.totalConfidence}%)</div>
                        </td>
                        <td className="p-2 text-center hidden sm:table-cell">
                          {pred.actualAwayScore !== undefined && pred.actualHomeScore !== undefined ? (
                            <span>{pred.actualAwayScore} - {pred.actualHomeScore}</span>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </td>
                        <td className="p-2 text-center">
                          {pred.spreadResult ? (
                            <span className={`font-mono text-xs font-bold ${pred.spreadResult === 'WON' ? 'text-green-500' : 'text-red-500'}`}>
                              {pred.spreadResult === 'WON' ? 'WON' : 'LOST'}
                            </span>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {pending.length === 0 && graded.length === 0 && (
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-6 text-center font-mono text-muted-foreground">
            No forecast history yet. The Machine will generate predictions for upcoming matches.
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
  const [teamA, setTeamA] = useState<{ name: string; league: string } | null>(null);
  const [teamB, setTeamB] = useState<{ name: string; league: string } | null>(null);
  const [teamASearch, setTeamASearch] = useState<string>("");
  const [teamBSearch, setTeamBSearch] = useState<string>("");
  const [teamAOpen, setTeamAOpen] = useState(false);
  const [teamBOpen, setTeamBOpen] = useState(false);
  const teamARef = useRef<HTMLDivElement>(null);
  const teamBRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (teamARef.current && !teamARef.current.contains(e.target as Node)) setTeamAOpen(false);
      if (teamBRef.current && !teamBRef.current.contains(e.target as Node)) setTeamBOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  const [sportFilter, setSportFilter] = useState<string>('ALL');
  const [trackRecordLeague, setTrackRecordLeague] = useState<string>('ALL');
  const [injuryLeague, setInjuryLeague] = useState<'ALL' | 'NBA' | 'EPL' | 'NFL' | 'MLB' | 'AFL'>('ALL');
  const [rankingsCollapsed, setRankingsCollapsed] = useState(false);
  const [trackRecordCollapsed, setTrackRecordCollapsed] = useState(false);
  const [injuryCollapsed, setInjuryCollapsed] = useState(false);
  const [crowdMachineCollapsed, setCrowdMachineCollapsed] = useState(false);
  const { toast } = useToast();
  const { user, isAdmin: currentUserIsAdmin, isModerator: currentUserIsMod } = useAuth();
  const isAdmin = currentUserIsAdmin || currentUserIsMod;
  
  const { data: analytics, isLoading, isFetching, isError: analyticsError } = useQuery<AnalyticsData>({
    queryKey: ['/api/analytics', trackRecordLeague],
    queryFn: async () => {
      const url = trackRecordLeague === 'ALL' 
        ? '/api/analytics'
        : `/api/analytics?league=${trackRecordLeague}`;
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch analytics');
      return res.json();
    },
    placeholderData: (previousData) => previousData,
    staleTime: 1000 * 60 * 3, // 3 minutes
  });

  interface SportStreak {
    league: string;
    currentStreak: number;
    bestStreak: number;
    totalCorrect: number;
    totalGraded: number;
  }
  const { data: bySportData } = useQuery<{ bySport: SportStreak[] }>({
    queryKey: ['/api/machine/stats/by-sport'],
    refetchInterval: 60000,
    staleTime: 1000 * 60 * 3, // 3 minutes
  });
  const { isPremium } = useAuth();
  const canAccessPremiumAnalytics = isPremium || isAdmin;
  const sportStreaks = bySportData?.bySport.filter(s => s.totalGraded > 0) ?? [];

  // Fetch analytics-specific active leagues (broader: any league with ELO data)
  const { data: analyticsLeaguesData } = useQuery<{ leagues: Array<{ code: string; count: number }> }>({
    queryKey: ['/api/analytics/active-leagues'],
    staleTime: 5 * 60 * 1000,
  });
  const analyticsActiveCodes = (analyticsLeaguesData?.leagues ?? []).map(l => l.code);

  // Build SPORT_ORDER_ANALYTICS by merging the API-returned leagues with the
  // full hardcoded list. The API drives what's "active" but known leagues must
  // never disappear from the filter just because the API returned a smaller set
  // (e.g. new leagues with no completed matches yet wouldn't pass an ELO check).
  const BASE_SPORT_ORDER = ['NBA', 'EPL', 'NFL', 'MLB', 'AFL'];
  const PREMIUM_SPORT_ORDER = ['NHL', 'LA_LIGA', 'BUNDESLIGA', 'UCL', 'MLS'];
  const GUARANTEED_LEAGUES = [
    ...BASE_SPORT_ORDER,
    ...(canAccessPremiumAnalytics ? PREMIUM_SPORT_ORDER : []),
  ];
  // Merge: start with API results (in their order), then append any guaranteed
  // league not already in that list so nothing gets dropped.
  const SPORT_ORDER_ANALYTICS = analyticsActiveCodes.length > 0
    ? [
        ...analyticsActiveCodes,
        ...GUARANTEED_LEAGUES.filter(l => !analyticsActiveCodes.includes(l)),
      ]
    : GUARANTEED_LEAGUES;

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
    staleTime: 1000 * 60 * 10, // 10 minutes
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

  interface H2HData {
    teamAName: string;
    teamBName: string;
    teamAWins: number;
    teamBWins: number;
    draws: number;
    total: number;
    recentMatches: Array<{
      date: string;
      teamAScore: number;
      teamBScore: number;
      winner: 'A' | 'B' | 'DRAW';
      league: string;
    }>;
  }
  interface H2HEloData {
    hasData: boolean;
    currentElo?: number;
    rank?: number | null;
    totalTeams?: number;
    eloChange7d?: number;
    trend?: 'rising' | 'falling' | 'stable';
  }
  interface H2HTeamDetail {
    team: { id: string; name: string; league: string };
    recentMatches: Array<{
      matchId: string;
      date: string;
      opponent: string;
      wasHome: boolean;
      score: string;
      machineResult: string;
      machinePick: string;
    }>;
    scoringBreakdown: {
      rawNetStrength: number;
      weightedNetStrength: string;
      avgConfidence: string;
      totalSampleSize: number;
      validationCount: number;
    };
    memories: unknown[];
    validationHistory: unknown[];
  }

  // H2H enabled when both teams are selected and they are different (composite key comparison)
  const h2hEnabled = !!(
    teamA && teamB &&
    !(teamA.name === teamB.name && teamA.league === teamB.league)
  );

  // League and path are taken directly from stored composite identity — no ambiguous name lookup
  const teamALeague = teamA?.league ?? '';
  const teamBLeague = teamB?.league ?? '';
  const teamAPath = teamA ? `${encodeURIComponent(teamA.league)}/${encodeURIComponent(teamA.name)}` : '';
  const teamBPath = teamB ? `${encodeURIComponent(teamB.league)}/${encodeURIComponent(teamB.name)}` : '';

  const { data: h2hData, isLoading: h2hLoading } = useQuery<H2HData>({
    queryKey: ['/api/analytics/h2h', teamA?.name, teamB?.name],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/h2h?teamA=${encodeURIComponent(teamA!.name)}&teamB=${encodeURIComponent(teamB!.name)}`, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch H2H data');
      return res.json();
    },
    enabled: h2hEnabled,
    staleTime: 1000 * 60 * 5,
  });
  const { data: teamAElo } = useQuery<H2HEloData>({
    queryKey: [`/api/analytics/team/${teamAPath}/elo`],
    enabled: h2hEnabled && !!teamALeague,
    staleTime: 1000 * 60 * 5,
  });
  const { data: teamBElo } = useQuery<H2HEloData>({
    queryKey: [`/api/analytics/team/${teamBPath}/elo`],
    enabled: h2hEnabled && !!teamBLeague,
    staleTime: 1000 * 60 * 5,
  });
  const { data: teamADetail } = useQuery<H2HTeamDetail>({
    queryKey: [`/api/analytics/team/${teamAPath}`],
    enabled: h2hEnabled && !!teamALeague,
    staleTime: 1000 * 60 * 5,
  });
  const { data: teamBDetail } = useQuery<H2HTeamDetail>({
    queryKey: [`/api/analytics/team/${teamBPath}`],
    enabled: h2hEnabled && !!teamBLeague,
    staleTime: 1000 * 60 * 5,
  });


  return (
    <div className="min-h-screen bg-background overflow-x-hidden">
      <div className="max-w-7xl mx-auto w-full">

        {/* ── PAGE HEADER ────────────────────────────────── */}
        <div className="px-4 sm:px-8 pt-8 pb-6 border-b border-border">
          <div className="flex items-end justify-between flex-wrap gap-4">
            <div>
              <div className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground mb-2">
                PUNTERSFORECAST · INTELLIGENCE HUB
              </div>
              <h1 className="font-mono font-bold text-2xl sm:text-3xl leading-none tracking-tight" data-testid="text-page-title">
                INTEL
              </h1>
            </div>
            <div className="flex flex-col items-end gap-3">
              <div className="font-mono text-[10px] tracking-widest text-muted-foreground text-right">
                PRO PUNTER EDGE<br />DEEP ANALYTICS
              </div>
              {isAdmin && (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => batchValidateMutation.mutate()}
                    disabled={batchValidateMutation.isPending}
                    data-testid="button-batch-validate"
                    className="font-mono text-[10px]"
                  >
                    <RefreshCw className={`w-3 h-3 mr-1.5 ${batchValidateMutation.isPending ? 'animate-spin' : ''}`} />
                    {batchValidateMutation.isPending ? 'VALIDATING' : 'VALIDATE'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => recalculateEloMutation.mutate()}
                    disabled={recalculateEloMutation.isPending}
                    data-testid="button-recalculate-elo"
                    className="font-mono text-[10px]"
                  >
                    <Gauge className={`w-3 h-3 mr-1.5 ${recalculateEloMutation.isPending ? 'animate-spin' : ''}`} />
                    {recalculateEloMutation.isPending ? 'RECALCULATING' : 'ELO'}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>

        <Tabs defaultValue="overview" className="w-full">

          {/* ── STICKY TAB BAR ─────────────────────────── */}
          <div className="sticky top-0 z-50 bg-background border-b border-border">
            <div className="px-4 sm:px-8 overflow-x-auto">
              <TabsList className="h-auto w-full justify-start rounded-none bg-transparent p-0 gap-0 flex border-0 min-w-max">
                <TabsTrigger
                  value="overview"
                  className="rounded-none font-mono text-[11px] sm:text-xs tracking-widest px-4 sm:px-6 py-3 h-auto border-b-2 border-transparent shadow-none bg-transparent data-[state=active]:shadow-none data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:border-foreground text-muted-foreground whitespace-nowrap"
                  data-testid="tab-overview"
                >
                  OVERVIEW
                </TabsTrigger>
                <TabsTrigger
                  value="rankings"
                  className="rounded-none font-mono text-[11px] sm:text-xs tracking-widest px-4 sm:px-6 py-3 h-auto border-b-2 border-transparent shadow-none bg-transparent data-[state=active]:shadow-none data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:border-foreground text-muted-foreground whitespace-nowrap"
                  data-testid="tab-rankings"
                >
                  RANKINGS
                </TabsTrigger>
                <TabsTrigger
                  value="signals"
                  className="rounded-none font-mono text-[11px] sm:text-xs tracking-widest px-4 sm:px-6 py-3 h-auto border-b-2 border-transparent shadow-none bg-transparent data-[state=active]:shadow-none data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:border-foreground text-muted-foreground whitespace-nowrap"
                  data-testid="tab-signals"
                >
                  SIGNALS
                </TabsTrigger>
                <TabsTrigger
                  value="history"
                  className="rounded-none font-mono text-[11px] sm:text-xs tracking-widest px-4 sm:px-6 py-3 h-auto border-b-2 border-transparent shadow-none bg-transparent data-[state=active]:shadow-none data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:border-foreground text-muted-foreground whitespace-nowrap"
                  data-testid="tab-history"
                >
                  HISTORY
                </TabsTrigger>
              </TabsList>
            </div>
          </div>

          {/* ── OVERVIEW ────────────────────────────────── */}
          <TabsContent value="overview" forceMount className="mt-0 focus-visible:outline-none focus-visible:ring-0 data-[state=inactive]:hidden">
            <div className="px-4 sm:px-8 pt-6 pb-12 space-y-8">

              <AccuracyDashboard />

              {/* Biggest Movers — all sports */}
              {analytics && analytics.teamRankings.length > 0 && (() => {
                const allTeams = analytics.teamRankings;
                const biggestRiser = allTeams.reduce((max, team) =>
                  team.eloChange > max.eloChange ? team : max, allTeams[0]);
                const biggestFaller = allTeams.reduce((min, team) =>
                  team.eloChange < min.eloChange ? team : min, allTeams[0]);
                return (
                  <div>
                    <h2 className="text-base sm:text-xl font-mono font-bold tracking-tight mb-4">BIGGEST MOVERS</h2>
                    <div className="grid grid-cols-2 divide-x divide-border border border-border">
                      <div className="p-4 flex flex-col justify-between gap-3" data-testid="card-biggest-mover-up">
                        <div className="flex items-center gap-1.5">
                          <TrendingUp className="w-3 h-3 text-green-500" />
                          <span className="font-mono text-[10px] tracking-widest text-green-500">BIGGEST RISER</span>
                        </div>
                        <div>
                          <div className="font-mono font-bold text-lg text-green-500 tabular-nums" data-testid="text-biggest-mover-up-change">
                            {biggestRiser.eloChange > 0 ? '+' : ''}{biggestRiser.eloChange}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground mt-0.5">ELO CHG</div>
                        </div>
                        <div>
                          <Link
                            href={`/analytics/team/${encodeURIComponent(biggestRiser.league)}/${encodeURIComponent(biggestRiser.teamName)}`}
                            className="font-mono font-bold text-sm sm:text-base hover:text-green-500 transition-colors"
                            data-testid="link-biggest-mover-up"
                          >
                            {biggestRiser.teamName}
                          </Link>
                          <div className="font-mono text-[10px] text-muted-foreground tracking-widest mt-0.5">
                            {biggestRiser.league}
                          </div>
                        </div>
                      </div>
                      <div className="p-4 flex flex-col justify-between gap-3" data-testid="card-biggest-mover-down">
                        <div className="flex items-center gap-1.5">
                          <TrendingDown className="w-3 h-3 text-red-500" />
                          <span className="font-mono text-[10px] tracking-widest text-red-500">BIGGEST FALLER</span>
                        </div>
                        <div>
                          <div className="font-mono font-bold text-lg text-red-500 tabular-nums" data-testid="text-biggest-mover-down-change">
                            {biggestFaller.eloChange}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground mt-0.5">ELO CHG</div>
                        </div>
                        <div>
                          <Link
                            href={`/analytics/team/${encodeURIComponent(biggestFaller.league)}/${encodeURIComponent(biggestFaller.teamName)}`}
                            className="font-mono font-bold text-sm sm:text-base hover:text-red-500 transition-colors"
                            data-testid="link-biggest-mover-down"
                          >
                            {biggestFaller.teamName}
                          </Link>
                          <div className="font-mono text-[10px] text-muted-foreground tracking-widest mt-0.5">
                            {biggestFaller.league}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

            </div>
          </TabsContent>

          {/* ── RANKINGS ────────────────────────────────── */}
          <TabsContent value="rankings" forceMount className="mt-0 focus-visible:outline-none focus-visible:ring-0 data-[state=inactive]:hidden">
            <div className="px-4 sm:px-8 pt-6 pb-12">
              <div>
                <div
                  className="flex items-center justify-between flex-wrap gap-3 mb-4 cursor-pointer select-none group"
                  onClick={() => setRankingsCollapsed(c => !c)}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <h2 className="text-base sm:text-xl font-mono font-bold tracking-tight">TEAM POWER RANKINGS</h2>
                    {rankingsCollapsed
                      ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
                      : <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />}
                  </div>
                  <div className="flex items-center gap-2">
                  {/* Sport Filter — dynamic from analytics active leagues */}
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
                    {SPORT_ORDER_ANALYTICS.map(league => (
                      <Button
                        key={league}
                        size="sm"
                        variant={sportFilter === league ? 'default' : 'outline'}
                        onClick={() => setSportFilter(league)}
                        className="font-mono text-xs"
                        data-testid={`button-filter-${league.toLowerCase()}`}
                      >
                        {league}
                      </Button>
                    ))}
                  </div>
                  </div>
                </div>

                {!rankingsCollapsed && (analyticsError && !analytics ? (
                  <div className="text-center p-8 text-muted-foreground font-mono text-xs border border-border">
                    FAILED TO LOAD RANKINGS — CHECK CONNECTION
                  </div>
                ) : isLoading && !analytics ? (
                  <div className="animate-pulse space-y-4">
                    <div className="border border-border">
                      <div className="p-4 border-b border-border">
                        <div className="h-2 w-56 bg-muted rounded" />
                      </div>
                      {[...Array(6)].map((_, i) => (
                        <div key={i} className="flex items-center gap-4 px-3 py-3 border-b border-border last:border-b-0">
                          <div className="h-2 w-4 bg-muted rounded" />
                          <div className="flex-1 space-y-1">
                            <div className="h-3 w-32 bg-muted rounded" />
                            <div className="h-2 w-12 bg-muted rounded" />
                          </div>
                          <div className="h-3 w-8 bg-muted rounded" />
                          <div className="h-4 w-12 bg-muted rounded" />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : <>
                  <Card className="rounded-none border-border">
                    <CardHeader className="p-4 sm:p-5 border-b border-border">
                      <div className="font-mono text-[10px] tracking-widest text-muted-foreground">TEAMS RANKED BY ELO POWER RATING</div>
                      <p className="text-[10px] text-muted-foreground font-mono mt-1 hidden sm:block">
                        Dynamic rating updates each game. CHG shows movement since last recorded update.
                      </p>
                    </CardHeader>
                    <CardContent className="p-0">
                      {(analytics?.teamRankings ?? []).length === 0 ? (
                        <div className="text-center p-8 text-muted-foreground font-mono text-xs">
                          No team rankings yet — Elo ratings being calculated
                        </div>
                      ) : (
                        <div className="max-h-[400px] sm:max-h-[600px] overflow-y-auto">
                          <div className="overflow-x-auto">
                            <table className="w-full font-mono text-xs">
                              <thead className="sticky top-0 z-10">
                                <tr className="border-b border-border bg-muted/80">
                                  <th className="p-2 sm:p-3 text-left font-mono text-[10px] tracking-widest text-muted-foreground">#</th>
                                  <th className="p-2 sm:p-3 text-left font-mono text-[10px] tracking-widest text-muted-foreground">TEAM</th>
                                  <th className="p-2 sm:p-3 text-center font-mono text-[10px] tracking-widest text-muted-foreground">CHG</th>
                                  <th className="p-2 sm:p-3 text-center font-mono text-[10px] tracking-widest text-muted-foreground hidden sm:table-cell">RCRD</th>
                                  <th className="p-2 sm:p-3 text-right font-mono text-[10px] tracking-widest text-muted-foreground">ELO</th>
                                </tr>
                              </thead>
                              <tbody>
                                {(analytics?.teamRankings ?? [])
                                  .filter(team => sportFilter === 'ALL' || team.league === sportFilter)
                                  .map((team, index) => (
                                  <tr key={index} className="border-b border-border last:border-b-0 hover-elevate">
                                    <td className="p-2 sm:p-3 text-muted-foreground font-mono text-[10px]">{index + 1}</td>
                                    <td className="p-2 sm:p-3">
                                      <Link
                                        href={`/analytics/team/${encodeURIComponent(team.league)}/${encodeURIComponent(team.teamName)}`}
                                        className="font-mono font-bold text-xs sm:text-sm hover:text-muted-foreground transition-colors"
                                        data-testid={`link-team-${team.teamName}`}
                                      >
                                        {team.teamName}
                                      </Link>
                                      <div className="font-mono text-[10px] text-muted-foreground tracking-widest mt-0.5">{team.league}</div>
                                    </td>
                                    <td className="p-2 sm:p-3 text-center">
                                      <div className={`flex items-center justify-center gap-0.5 font-black text-xs tabular-nums ${
                                        team.eloChange > 5 ? 'text-green-500' :
                                        team.eloChange < -5 ? 'text-red-500' :
                                        'text-muted-foreground'
                                      }`}>
                                        {team.eloChange > 5 ? `+${team.eloChange}` : team.eloChange < -5 ? `${team.eloChange}` : '—'}
                                      </div>
                                    </td>
                                    <td className="p-2 sm:p-3 text-center font-mono text-xs text-muted-foreground hidden sm:table-cell">{team.record}</td>
                                    <td className="p-2 sm:p-3 text-right font-mono font-black text-sm tabular-nums">{team.eloRating}</td>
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
                  <Card className="rounded-none border-border mt-4">
                    <CardHeader className="px-4 sm:px-5 pt-4 pb-0 border-b border-border">
                      <div className="font-mono text-[10px] tracking-widest text-muted-foreground">HEAD-TO-HEAD COMPARISON</div>
                    </CardHeader>
                    <CardContent className="px-4 sm:px-5 pb-4 pt-3 space-y-4">

                      {/* Team pickers */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {/* Team A combobox */}
                        <div ref={teamARef} className="relative">
                          <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1.5">TEAM A</div>
                          <div
                            className={`flex items-center border ${teamAOpen ? 'border-foreground' : 'border-border'} bg-background px-3 py-2 gap-2 cursor-text`}
                            onClick={() => { setTeamAOpen(true); }}
                          >
                            <input
                              data-testid="input-team-a"
                              className="flex-1 bg-transparent font-mono text-xs outline-none placeholder:text-muted-foreground"
                              placeholder="Search team..."
                              value={teamAOpen ? teamASearch : (teamA ? `${teamA.name} (${teamA.league})` : '')}
                              onChange={e => { setTeamASearch(e.target.value); setTeamAOpen(true); }}
                              onFocus={() => { setTeamASearch(''); setTeamAOpen(true); }}
                            />
                            {teamA && (
                              <button onClick={e => { e.stopPropagation(); setTeamA(null); setTeamASearch(''); }} className="text-muted-foreground hover:text-foreground">
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          {teamAOpen && (
                            <div className="absolute z-50 top-full left-0 right-0 border border-border bg-background max-h-52 overflow-y-auto shadow-md">
                              {(analytics?.teamRankings ?? [])
                                .filter(t => {
                                  const q = teamASearch.toLowerCase();
                                  return !q || t.teamName.toLowerCase().includes(q) || t.league.toLowerCase().includes(q);
                                })
                                .map((t, i) => (
                                  <button
                                    key={i}
                                    data-testid={`option-team-a-${i}`}
                                    className="w-full text-left px-3 py-2 font-mono text-xs hover-elevate flex items-center justify-between gap-2"
                                    onMouseDown={e => { e.preventDefault(); setTeamA({ name: t.teamName, league: t.league }); setTeamASearch(''); setTeamAOpen(false); }}
                                  >
                                    <span>{t.teamName}</span>
                                    <span className="text-muted-foreground text-[10px]">{t.league}</span>
                                  </button>
                                ))}
                              {(analytics?.teamRankings ?? []).filter(t => { const q = teamASearch.toLowerCase(); return !q || t.teamName.toLowerCase().includes(q) || t.league.toLowerCase().includes(q); }).length === 0 && (
                                <div className="px-3 py-2 font-mono text-xs text-muted-foreground">No teams found</div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Team B combobox */}
                        <div ref={teamBRef} className="relative">
                          <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1.5">TEAM B</div>
                          <div
                            className={`flex items-center border ${teamBOpen ? 'border-foreground' : 'border-border'} bg-background px-3 py-2 gap-2 cursor-text`}
                            onClick={() => { setTeamBOpen(true); }}
                          >
                            <input
                              data-testid="input-team-b"
                              className="flex-1 bg-transparent font-mono text-xs outline-none placeholder:text-muted-foreground"
                              placeholder="Search team..."
                              value={teamBOpen ? teamBSearch : (teamB ? `${teamB.name} (${teamB.league})` : '')}
                              onChange={e => { setTeamBSearch(e.target.value); setTeamBOpen(true); }}
                              onFocus={() => { setTeamBSearch(''); setTeamBOpen(true); }}
                            />
                            {teamB && (
                              <button onClick={e => { e.stopPropagation(); setTeamB(null); setTeamBSearch(''); }} className="text-muted-foreground hover:text-foreground">
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          {teamBOpen && (
                            <div className="absolute z-50 top-full left-0 right-0 border border-border bg-background max-h-52 overflow-y-auto shadow-md">
                              {(analytics?.teamRankings ?? [])
                                .filter(t => {
                                  const q = teamBSearch.toLowerCase();
                                  return !q || t.teamName.toLowerCase().includes(q) || t.league.toLowerCase().includes(q);
                                })
                                .map((t, i) => (
                                  <button
                                    key={i}
                                    data-testid={`option-team-b-${i}`}
                                    className="w-full text-left px-3 py-2 font-mono text-xs hover-elevate flex items-center justify-between gap-2"
                                    onMouseDown={e => { e.preventDefault(); setTeamB({ name: t.teamName, league: t.league }); setTeamBSearch(''); setTeamBOpen(false); }}
                                  >
                                    <span>{t.teamName}</span>
                                    <span className="text-muted-foreground text-[10px]">{t.league}</span>
                                  </button>
                                ))}
                              {(analytics?.teamRankings ?? []).filter(t => { const q = teamBSearch.toLowerCase(); return !q || t.teamName.toLowerCase().includes(q) || t.league.toLowerCase().includes(q); }).length === 0 && (
                                <div className="px-3 py-2 font-mono text-xs text-muted-foreground">No teams found</div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Deep Dive Comparison */}
                      {h2hEnabled && (() => {
                        const teamAData = (analytics?.teamRankings ?? []).find(t => t.teamName === teamA?.name && t.league === teamA?.league);
                        const teamBData = (analytics?.teamRankings ?? []).find(t => t.teamName === teamB?.name && t.league === teamB?.league);
                        if (!teamAData || !teamBData) return null;

                        // ── helpers ──────────────────────────────────────────────
                        const Bar = ({ a, b }: { a: number; b: number }) => {
                          const total = a + b;
                          if (total === 0) return <div className="w-full h-2 bg-border" />;
                          return (
                            <div className="flex w-full h-2 gap-px">
                              <div className="h-full bg-team-away transition-all" style={{ width: `${(a / total) * 100}%` }} />
                              <div className="h-full bg-team-home transition-all" style={{ width: `${(b / total) * 100}%` }} />
                            </div>
                          );
                        };

                        const Row = ({ labelA, center, labelB, bold }: {
                          labelA: string; center: string; labelB: string; bold?: boolean;
                        }) => (
                          <div className="flex items-center justify-between gap-2 py-2 border-b border-border last:border-0">
                            <span className={`font-mono text-xs ${bold ? 'font-bold' : 'text-muted-foreground'} text-left flex-1`}>{labelA}</span>
                            <span className="font-mono text-[10px] tracking-widest text-muted-foreground shrink-0 text-center">{center}</span>
                            <span className={`font-mono text-xs ${bold ? 'font-bold' : 'text-muted-foreground'} text-right flex-1`}>{labelB}</span>
                          </div>
                        );

                        const BarRow = ({ a, b, aLabel, bLabel, center }: {
                          a: number; b: number; aLabel: string; bLabel: string; center: string;
                        }) => (
                          <div className="py-2 border-b border-border last:border-0 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className={`font-mono text-xs font-bold text-left flex-1 ${a >= b ? 'text-team-away' : 'text-muted-foreground'}`}>{aLabel}</span>
                              <span className="font-mono text-[10px] tracking-widest text-muted-foreground shrink-0 text-center">{center}</span>
                              <span className={`font-mono text-xs font-bold text-right flex-1 ${b > a ? 'text-team-home' : 'text-muted-foreground'}`}>{bLabel}</span>
                            </div>
                            <Bar a={a} b={b} />
                          </div>
                        );

                        const winPctA = teamAData.wins + teamAData.losses > 0 ? teamAData.wins / (teamAData.wins + teamAData.losses) : 0;
                        const winPctB = teamBData.wins + teamBData.losses > 0 ? teamBData.wins / (teamBData.wins + teamBData.losses) : 0;
                        const eloWinner = teamAData.eloRating > teamBData.eloRating ? 'A' : teamBData.eloRating > teamAData.eloRating ? 'B' : 'TIE';
                        const eloDiff = Math.abs(teamAData.eloRating - teamBData.eloRating);

                        // machine accuracy from detail data
                        const calcAccuracy = (detail?: H2HTeamDetail) => {
                          if (!detail) return null;
                          const graded = detail.recentMatches.filter(m => m.machineResult === 'CORRECT' || m.machineResult === 'WRONG');
                          const correct = graded.filter(m => m.machineResult === 'CORRECT').length;
                          return graded.length > 0 ? { pct: Math.round((correct / graded.length) * 100), correct, total: graded.length } : null;
                        };
                        const accA = calcAccuracy(teamADetail);
                        const accB = calcAccuracy(teamBDetail);

                        // recent form from detail data
                        const getForm = (detail?: H2HTeamDetail) => {
                          if (!detail) return [];
                          return detail.recentMatches.slice(0, 5).map(m => {
                            const parts = m.score.split('-').map(s => parseInt(s.trim(), 10));
                            if (parts.length !== 2 || isNaN(parts[0]) || isNaN(parts[1])) return '?';
                            const [h, a] = parts;
                            const teamScore = m.wasHome ? h : a;
                            const oppScore = m.wasHome ? a : h;
                            if (teamScore > oppScore) return 'W';
                            if (teamScore < oppScore) return 'L';
                            return 'D';
                          });
                        };
                        const formA = getForm(teamADetail);
                        const formB = getForm(teamBDetail);

                        const FormBlocks = ({ form }: { form: string[] }) => (
                          <div className="flex gap-0.5">
                            {form.length === 0
                              ? <span className="font-mono text-[10px] text-muted-foreground">—</span>
                              : form.map((r, i) => (
                                <div
                                  key={i}
                                  className={`w-5 h-5 flex items-center justify-center font-mono text-[10px] font-bold ${
                                    r === 'W' ? 'bg-green-500 text-white' :
                                    r === 'L' ? 'bg-red-500 text-white' :
                                    r === 'D' ? 'bg-muted text-muted-foreground' :
                                    'bg-muted text-muted-foreground'
                                  }`}
                                >{r}</div>
                              ))}
                          </div>
                        );

                        return (
                          <div className="space-y-0">

                            {/* ── Team header ── */}
                            <div className="flex items-center justify-between gap-4 py-3 border-b border-border">
                              <div className="flex-1">
                                <Link href={`/analytics/team/${encodeURIComponent(teamAData.league)}/${encodeURIComponent(teamA!.name)}`} className="font-mono font-bold text-sm text-team-away hover:opacity-80 transition-opacity" data-testid="h2h-team-a-name">{teamA!.name}</Link>
                                <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-0.5">{teamAData.league}</div>
                              </div>
                              <span className="font-mono text-[10px] text-muted-foreground tracking-widest shrink-0">VS</span>
                              <div className="flex-1 text-right">
                                <Link href={`/analytics/team/${encodeURIComponent(teamBData.league)}/${encodeURIComponent(teamB!.name)}`} className="font-mono font-bold text-sm text-team-home hover:opacity-80 transition-opacity" data-testid="h2h-team-b-name">{teamB!.name}</Link>
                                <div className="font-mono text-[10px] tracking-widest text-muted-foreground mt-0.5">{teamBData.league}</div>
                              </div>
                            </div>

                            {/* ── 01 ELO POWER RATING ── */}
                            <div className="pt-3 pb-1">
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-2">01 · ELO POWER RATING</div>
                              <div className="space-y-0">
                                <BarRow
                                  a={teamAData.eloRating}
                                  b={teamBData.eloRating}
                                  aLabel={String(teamAData.eloRating)}
                                  bLabel={String(teamBData.eloRating)}
                                  center="ELO"
                                />
                                {(teamAElo?.rank || teamBElo?.rank) && (
                                  <Row
                                    labelA={teamAElo?.rank ? `#${teamAElo.rank} of ${teamAElo.totalTeams}` : '—'}
                                    center="LEAGUE RANK"
                                    labelB={teamBElo?.rank ? `#${teamBElo.rank} of ${teamBElo.totalTeams}` : '—'}
                                  />
                                )}
                                <Row
                                  labelA={`${teamAData.eloChange > 0 ? '+' : ''}${teamAData.eloChange}`}
                                  center="ELO TREND"
                                  labelB={`${teamBData.eloChange > 0 ? '+' : ''}${teamBData.eloChange}`}
                                />
                                <div className="py-2 text-center border-b border-border">
                                  {eloWinner === 'TIE' ? (
                                    <span className="font-mono text-xs text-muted-foreground">EVENLY MATCHED</span>
                                  ) : (
                                    <span className={`font-mono text-xs font-bold ${eloWinner === 'A' ? 'text-team-away' : 'text-team-home'}`}>
                                      {eloWinner === 'A' ? teamA!.name : teamB!.name} +{eloDiff} ELO ADVANTAGE
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* ── 02 SEASON RECORD ── */}
                            <div className="pt-3 pb-1">
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-2">02 · SEASON RECORD</div>
                              <div className="space-y-0">
                                <BarRow
                                  a={winPctA * 100}
                                  b={winPctB * 100}
                                  aLabel={`${Math.round(winPctA * 100)}%`}
                                  bLabel={`${Math.round(winPctB * 100)}%`}
                                  center="WIN %"
                                />
                                <Row labelA={teamAData.record} center="W–L RECORD" labelB={teamBData.record} />
                              </div>
                            </div>

                            {/* ── 03 RECENT FORM ── */}
                            {(formA.length > 0 || formB.length > 0) && (
                              <div className="pt-3 pb-1">
                                <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-2">03 · RECENT FORM</div>
                                <div className="flex items-center justify-between gap-4 py-2 border-b border-border">
                                  <FormBlocks form={formA} />
                                  <span className="font-mono text-[10px] text-muted-foreground tracking-widest shrink-0">LAST 5</span>
                                  <FormBlocks form={formB} />
                                </div>
                              </div>
                            )}

                            {/* ── 04 MACHINE TRACK RECORD ── */}
                            {(accA || accB) && (
                              <div className="pt-3 pb-1">
                                <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-2">04 · MACHINE TRACK RECORD</div>
                                <div className="space-y-0">
                                  <BarRow
                                    a={accA?.pct ?? 0}
                                    b={accB?.pct ?? 0}
                                    aLabel={accA ? `${accA.pct}%` : '—'}
                                    bLabel={accB ? `${accB.pct}%` : '—'}
                                    center="ACCURACY"
                                  />
                                  <Row
                                    labelA={accA ? `${accA.correct}/${accA.total} picks` : '—'}
                                    center="SAMPLE"
                                    labelB={accB ? `${accB.correct}/${accB.total} picks` : '—'}
                                  />
                                </div>
                              </div>
                            )}

                            {/* ── 05 HEAD-TO-HEAD HISTORY ── */}
                            <div className="pt-3">
                              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-2">05 · HEAD-TO-HEAD HISTORY</div>
                              {h2hLoading && (
                                <div className="font-mono text-xs text-muted-foreground text-center py-3 animate-pulse">Loading H2H history...</div>
                              )}
                              {h2hData && h2hData.total > 0 && (
                                <div className="space-y-2">
                                  <div className="flex justify-between items-center py-1">
                                    <span className="font-mono text-sm font-bold text-team-away" data-testid="h2h-record-a">{h2hData.teamAWins}W</span>
                                    <span className="font-mono text-[10px] text-muted-foreground tracking-widest">
                                      {h2hData.total} MEETINGS{h2hData.draws > 0 ? ` · ${h2hData.draws}D` : ''}
                                    </span>
                                    <span className="font-mono text-sm font-bold text-team-home" data-testid="h2h-record-b">{h2hData.teamBWins}W</span>
                                  </div>
                                  {(h2hData.teamAWins + h2hData.teamBWins) > 0 && (
                                    <Bar a={h2hData.teamAWins} b={h2hData.teamBWins} />
                                  )}
                                  <div className="pt-1">
                                    {h2hData.recentMatches.slice(0, 5).map((m, i) => {
                                      const aWon = m.winner === 'A';
                                      const bWon = m.winner === 'B';
                                      return (
                                        <div key={i} className="flex items-center justify-between py-1.5 border-b border-border last:border-0 font-mono text-xs" data-testid={`h2h-row-${i}`}>
                                          <span className="text-muted-foreground w-14 shrink-0">{format(new Date(m.date), 'MMM d')}</span>
                                          <span className="flex-1 text-center">
                                            <span className={aWon ? 'font-bold text-team-away' : 'text-muted-foreground'}>{teamA!.name.split(' ').pop()} {m.teamAScore}</span>
                                            <span className="text-muted-foreground"> – </span>
                                            <span className={bWon ? 'font-bold text-team-home' : 'text-muted-foreground'}>{m.teamBScore} {teamB!.name.split(' ').pop()}</span>
                                          </span>
                                          <span className={`w-16 text-right shrink-0 font-bold ${aWon ? 'text-team-away' : bWon ? 'text-team-home' : 'text-muted-foreground'}`}>
                                            {aWon ? `${teamA!.name.split(' ').pop()} W` : bWon ? `${teamB!.name.split(' ').pop()} W` : 'DRAW'}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                              {h2hData && h2hData.total === 0 && (
                                <div className="font-mono text-xs text-muted-foreground text-center py-3" data-testid="h2h-no-data">
                                  No completed matches found between these teams
                                </div>
                              )}
                            </div>

                          </div>
                        );
                      })()}

                    </CardContent>
                  </Card>
                </>)}
              </div>
            </div>
          </TabsContent>

          {/* ── SIGNALS ─────────────────────────────────── */}
          <TabsContent value="signals" forceMount className="mt-0 focus-visible:outline-none focus-visible:ring-0 data-[state=inactive]:hidden">
            <div className="px-4 sm:px-8 pt-6 pb-12 space-y-8">

              <AILinesSection />

              {/* Live Injury Report */}
              <div>
                <div
                  className="flex items-center justify-between flex-wrap gap-3 mb-4 cursor-pointer select-none"
                  onClick={() => setInjuryCollapsed(c => !c)}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <h2 className="text-base sm:text-xl font-mono font-bold tracking-tight">LIVE INJURY REPORT</h2>
                    {injuryCollapsed
                      ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
                      : <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />}
                  </div>
                  <div className="flex flex-wrap gap-1" onClick={e => e.stopPropagation()}>
                    {(['ALL', 'NBA', 'EPL', 'NFL', 'MLB', 'AFL'] as const).map(l => (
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
                </div>
                {!injuryCollapsed && <>
                <p className="font-mono text-[10px] tracking-widest text-muted-foreground mb-4">
                  UPCOMING GAMES (NEXT 48H) · IMPORTANCE RATING REFLECTS WIN PROBABILITY IMPACT
                </p>

                <Card className="rounded-none border-border">
                  <CardContent className="p-4 sm:p-6">
                    {injuryLoading ? (
                      <div className="animate-pulse space-y-3">
                        {[...Array(3)].map((_, i) => (
                          <div key={i} className="border border-border p-4 space-y-2">
                            <div className="h-3 w-40 bg-muted rounded" />
                            <div className="h-2 w-56 bg-muted rounded" />
                            <div className="h-2 w-48 bg-muted rounded" />
                          </div>
                        ))}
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

              <UnlockedPredictionsSection />

            </div>
          </TabsContent>

          {/* ── HISTORY ─────────────────────────────────── */}
          <TabsContent value="history" forceMount className="mt-0 focus-visible:outline-none focus-visible:ring-0 data-[state=inactive]:hidden">
            <div className="px-4 sm:px-8 pt-6 pb-12 space-y-8">

              {/* Track Record */}
              <div>
                <div
                  className="flex items-center justify-between flex-wrap gap-3 mb-4 cursor-pointer select-none"
                  onClick={() => setTrackRecordCollapsed(c => !c)}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <h2 className="text-base sm:text-xl font-mono font-bold tracking-tight">TRACK RECORD</h2>
                    {isFetching && !isLoading && (
                      <span className="w-1.5 h-1.5 rounded-full bg-foreground/40 animate-pulse shrink-0" />
                    )}
                    {trackRecordCollapsed
                      ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
                      : <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />}
                  </div>
                  <div className="flex gap-1 flex-wrap" onClick={e => e.stopPropagation()}>
                    {(['ALL', 'NBA', 'NFL', 'EPL', 'MLB', 'AFL',
                      ...(canAccessPremiumAnalytics ? ['NHL', 'LA_LIGA', 'BUNDESLIGA', 'UCL', 'MLS'] : [])
                    ]).map((league) => (
                      <Button
                        key={league}
                        size="sm"
                        variant={trackRecordLeague === league ? 'default' : 'outline'}
                        onClick={() => setTrackRecordLeague(league)}
                        className="font-mono text-xs"
                        data-testid={`button-track-record-${league.toLowerCase()}`}
                      >
                        {league}
                      </Button>
                    ))}
                  </div>
                </div>

                {!trackRecordCollapsed && (
                  <div>
                    {/* Per-sport streak list */}
                    {sportStreaks.length > 0 && (
                      <div className="border border-border mb-4">
                        {SPORT_ORDER_ANALYTICS.filter(s => sportStreaks.some(v => v.league === s)).map((sport, i, arr) => {
                          const streak = sportStreaks.find(v => v.league === sport)!;
                          return (
                            <div
                              key={sport}
                              className={`flex items-center justify-between px-4 py-3 font-mono text-xs ${i < arr.length - 1 ? 'border-b border-border' : ''}`}
                              data-testid={`intel-streak-${sport.toLowerCase()}`}
                            >
                              <span className="text-[10px] tracking-widest text-muted-foreground">{sport}</span>
                              <div className="flex items-center gap-6">
                                <span className="text-muted-foreground text-[10px]">BEST {streak.bestStreak}</span>
                                <span className={`font-bold tabular-nums ${streak.currentStreak > 0 ? 'text-green-500' : ''}`}>
                                  {streak.currentStreak}W {streak.currentStreak > 0 ? 'ACTIVE' : '—'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <Card className="rounded-none border-border">
                      <CardHeader className="p-4 sm:p-5 border-b border-border">
                        <div className="font-mono text-[10px] tracking-widest text-muted-foreground">
                          {trackRecordLeague === 'ALL' ? 'MACHINE DAILY PERFORMANCE — ALL SPORTS' : `MACHINE DAILY PERFORMANCE — ${trackRecordLeague}`}
                        </div>
                      </CardHeader>
                      <CardContent className="p-0">
                        {analyticsError && !analytics ? (
                          <div className="text-center p-8 text-muted-foreground font-mono text-xs">
                            FAILED TO LOAD PERFORMANCE DATA — CHECK CONNECTION
                          </div>
                        ) : isLoading && !analytics ? (
                          <div className="animate-pulse">
                            {[...Array(5)].map((_, i) => (
                              <div key={i} className="flex items-center gap-4 px-3 py-3 border-b border-border last:border-b-0">
                                <div className="h-2 w-20 bg-muted rounded" />
                                <div className="flex-1" />
                                <div className="h-3 w-10 bg-muted rounded" />
                                <div className="h-4 w-12 bg-muted rounded" />
                              </div>
                            ))}
                          </div>
                        ) : (analytics?.dailyPerformance ?? []).length === 0 ? (
                          <div className="text-center p-8 text-muted-foreground font-mono text-xs">
                            No daily performance data yet — waiting for graded matches
                          </div>
                        ) : (
                          <div className="max-h-[400px] sm:max-h-[600px] overflow-y-auto">
                            <div className="overflow-x-auto">
                              <table className="w-full font-mono text-xs">
                                <thead className="sticky top-0 z-10">
                                  <tr className="border-b border-border bg-muted/80">
                                    <th className="p-2 sm:p-3 text-left font-mono text-[10px] tracking-widest text-muted-foreground">DATE</th>
                                    <th className="p-2 sm:p-3 text-center font-mono text-[10px] tracking-widest text-muted-foreground">RCRD</th>
                                    <th className="p-2 sm:p-3 text-center font-mono text-[10px] tracking-widest text-muted-foreground">WIN%</th>
                                    <th className="p-2 sm:p-3 text-right font-mono text-[10px] tracking-widest text-muted-foreground hidden sm:table-cell">UNITS</th>
                                    <th className="p-2 sm:p-3 text-right font-mono text-[10px] tracking-widest text-muted-foreground hidden sm:table-cell">ROI</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(analytics?.dailyPerformance ?? []).map((day, index) => (
                                    <tr key={index} className="border-b border-border last:border-b-0 hover-elevate" data-testid={`row-daily-${day.date}`}>
                                      <td className="p-2 sm:p-3 font-mono text-xs text-muted-foreground">{day.date}</td>
                                      <td className="p-2 sm:p-3 text-center font-mono font-bold text-xs">{day.wins}-{day.losses}</td>
                                      <td className="p-2 sm:p-3 text-center">
                                        <span className={`font-mono font-black text-sm tabular-nums ${parseFloat(day.winRate) >= 50 ? 'text-green-500' : 'text-red-500'}`}>
                                          {day.winRate}%
                                        </span>
                                      </td>
                                      <td className={`p-2 sm:p-3 text-right font-mono font-bold text-xs hidden sm:table-cell ${parseFloat(day.units) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                                        {parseFloat(day.units) >= 0 ? '+' : ''}{day.units}U
                                      </td>
                                      <td className={`p-2 sm:p-3 text-right font-mono font-bold text-xs hidden sm:table-cell ${parseFloat(day.roi) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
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
                    </Card>
                  </div>
                )}
              </div>

              {/* Crowd vs Machine */}
              <div data-testid="crowd-vs-machine-section">
                <div
                  className="flex items-center gap-3 mb-4 cursor-pointer select-none"
                  onClick={() => setCrowdMachineCollapsed(c => !c)}
                >
                  <h2 className="text-base sm:text-xl font-mono font-bold tracking-tight">CROWD VS MACHINE</h2>
                  <Badge variant="outline" className="font-mono text-[10px] tracking-widest">CASE STUDY</Badge>
                  {crowdMachineCollapsed
                    ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
                    : <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />}
                </div>

                {!crowdMachineCollapsed && (
                  <Card className="rounded-none border-border">
                    <CardContent className="pt-4 sm:pt-6">
                      {crowdLoading ? (
                        <div className="animate-pulse space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {[0, 1, 2].map(i => (
                              <div key={i} className="border p-3 space-y-2">
                                <div className="h-2 w-24 bg-muted rounded" />
                                <div className="h-2 w-32 bg-muted rounded" />
                                <div className="h-8 w-16 bg-muted rounded" />
                                <div className="h-2 w-28 bg-muted rounded" />
                              </div>
                            ))}
                          </div>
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

            </div>
          </TabsContent>

          {/* ── FOOTER ───────────────────────────────────── */}
          <div className="px-4 sm:px-8">
            <div className="border-t border-border pt-6 pb-2">
              <div className="font-mono text-[10px] tracking-widest text-muted-foreground text-center space-y-1">
                <div>TRACK RECORD UNITS · STANDARD -110 ODDS · RISK $110 TO WIN $100</div>
                <div>HIGH CONFIDENCE = PREDICTIONS WITH 70%+ AI CONFIDENCE RATING</div>
              </div>
            </div>
          </div>

        </Tabs>

      </div>{/* /max-w-7xl */}
    </div>
  );
}
