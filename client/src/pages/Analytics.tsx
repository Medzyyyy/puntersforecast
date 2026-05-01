import { useQuery, useMutation } from "@tanstack/react-query";
import { usePageMeta } from "@/hooks/usePageMeta";
import { Brain, Calendar, RefreshCw, TrendingUp, TrendingDown, Target, Gauge, Minus, Lock, Trophy, Medal, Crown, History, X, CheckCircle2, XCircle, ChevronDown, ChevronUp } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useState, useRef, useEffect } from "react";
import { format } from "date-fns";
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
    lastUpdated: string | null;
    calibrationScope?: 'league' | 'global';
    calibrationSamples?: number;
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
      <div className="flex items-center gap-3 mb-4">
        <span className="font-mono text-[10px] tracking-widest text-muted-foreground">01</span>
        <div className="flex-1 h-px bg-border" />
        <span className="font-mono text-[10px] tracking-widest text-muted-foreground">MACHINE ACCURACY</span>
      </div>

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
                <div className="flex flex-col gap-0.5">
                  <span className="text-muted-foreground tracking-widest text-[10px]">{league.league}</span>
                  {league.lastUpdated && (
                    <span className="text-[9px] text-muted-foreground/60 tabular-nums" data-testid={`accuracy-updated-${league.league.toLowerCase()}`}>
                      {new Date(league.lastUpdated).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} UTC
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  {league.calibrationScope === 'league' ? (
                    <span
                      className="font-mono text-[10px] tracking-widest text-green-500 border border-green-500/30 px-1.5 py-0.5 rounded-sm hidden sm:inline"
                      data-testid={`calib-scope-${league.league.toLowerCase()}`}
                    >
                      LEAGUE CALIB
                    </span>
                  ) : (
                    <span
                      className="font-mono text-[10px] tracking-widest text-muted-foreground/50 border border-border px-1.5 py-0.5 rounded-sm hidden sm:inline"
                      data-testid={`calib-scope-${league.league.toLowerCase()}`}
                    >
                      {league.calibrationSamples ?? 0}/200
                    </span>
                  )}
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

export default function Analytics() {
  usePageMeta(
    "Power Rankings & Analytics",
    "Elo-based team power rankings and advanced analytics across NBA, EPL, NFL, MLB, AFL, NHL, NRL.",
    "/analytics"
  );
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
  const [rankingsCollapsed, setRankingsCollapsed] = useState(false);
  const [trackRecordCollapsed, setTrackRecordCollapsed] = useState(false);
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
  const BASE_SPORT_ORDER = ['NBA', 'EPL', 'NFL', 'MLB', 'AFL', 'NHL', 'NRL'];
  const GUARANTEED_LEAGUES = [
    ...BASE_SPORT_ORDER,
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
                PRO RESEARCHER EDGE<br />DEEP ANALYTICS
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

        <div className="px-4 sm:px-8 space-y-10 pb-12">

        <AccuracyDashboard />

        {/* ── TEAM POWER RANKINGS ─────────────────────── */}
        <div>
          <div
            className="flex items-center justify-between flex-wrap gap-3 mb-4 cursor-pointer select-none group"
            onClick={() => setRankingsCollapsed(c => !c)}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground shrink-0">02</span>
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
              <div className="grid grid-cols-2 divide-x divide-border border border-border">
                {[0, 1].map(i => (
                  <div key={i} className="p-4 flex flex-col gap-3">
                    <div className="h-2 w-20 bg-muted rounded" />
                    <div className="h-6 w-16 bg-muted rounded" />
                    <div className="h-4 w-28 bg-muted rounded" />
                  </div>
                ))}
              </div>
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
          {/* BIGGEST MOVERS BANNER - now filtered by sport */}
          {(() => {
            const filteredTeams = (analytics?.teamRankings ?? []).filter(
              team => sportFilter === 'ALL' || team.league === sportFilter
            );
            const biggestRiser = filteredTeams.reduce((max, team) => 
              team.eloChange > (max?.eloChange || -Infinity) ? team : max, filteredTeams[0]);
            const biggestFaller = filteredTeams.reduce((min, team) => 
              team.eloChange < (min?.eloChange || Infinity) ? team : min, filteredTeams[0]);
            
            if (!biggestRiser || !biggestFaller) return null;
            
            return (
              <div className="grid grid-cols-2 divide-x divide-border border border-border mb-4">
                {/* Biggest Riser */}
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

                {/* Biggest Faller */}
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
            );
          })()}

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

        {/* ── TRACK RECORD ─────────────────────────────── */}
        <div>
          <div
            className="flex items-center justify-between flex-wrap gap-3 mb-4 cursor-pointer select-none"
            onClick={() => setTrackRecordCollapsed(c => !c)}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground shrink-0">03</span>
              <h2 className="text-base sm:text-xl font-mono font-bold tracking-tight">TRACK RECORD</h2>
              {isFetching && !isLoading && (
                <span className="w-1.5 h-1.5 rounded-full bg-foreground/40 animate-pulse shrink-0" />
              )}
              {trackRecordCollapsed
                ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
                : <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />}
            </div>
            <div className="flex gap-1 flex-wrap" onClick={e => e.stopPropagation()}>
              {(['ALL', 'NBA', 'NFL', 'EPL', 'MLB', 'AFL', 'NHL', 'NRL'] as const).map((league) => (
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

        {/* ── CROWD vs MACHINE ─────────────────────────── */}
        <div data-testid="crowd-vs-machine-section">
          <div
            className="flex items-center gap-3 mb-4 cursor-pointer select-none"
            onClick={() => setCrowdMachineCollapsed(c => !c)}
          >
            <span className="font-mono text-[10px] tracking-widest text-muted-foreground shrink-0">04</span>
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

        {/* ── FOOTER ───────────────────────────────────── */}
        <div className="border-t border-border pt-6 pb-2">
          <div className="font-mono text-[10px] tracking-widest text-muted-foreground text-center space-y-1">
            <div>TRACK RECORD UNITS · STANDARD -110 ODDS · RISK $110 TO WIN $100</div>
            <div>HIGH CONFIDENCE = PREDICTIONS WITH 70%+ AI CONFIDENCE RATING</div>
          </div>
        </div>

        </div>{/* /px-4 sm:px-8 */}
      </div>{/* /max-w-7xl */}
    </div>
  );
}

