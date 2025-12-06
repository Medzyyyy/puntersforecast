import { useQuery, useMutation } from "@tanstack/react-query";
import { Brain, Calendar, RefreshCw, TrendingUp, TrendingDown, Target, Gauge, Minus, Lock, Trophy, Medal, Crown } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useState } from "react";
import { Link } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { RankTag } from "@/components/RankTag";
import { 
  LineChart, 
  Line, 
  BarChart,
  Bar,
  ScatterChart,
  Scatter,
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend, 
  ResponsiveContainer,
  ReferenceLine
} from 'recharts';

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

interface MetricsTrend {
  date: string;
  season: string;
  brierScore: number;
  logLoss: number;
  sampleSize: number;
}

interface CalibrationPoint {
  pIn: number;
  pOut: number;
}

interface WeightEvolution {
  season: string;
  league: string;
  elo: number;
  teamStats: number;
  injuries: number;
  h2h: number;
  rest: number;
  home: number;
  sampleSize: number;
}

interface EloDataPoint {
  date: string;
  eloRating: number;
  teamName: string;
}

interface UncertaintyData {
  hasData: boolean;
  message?: string;
  season?: string;
  meanPrediction?: number;
  confidenceInterval?: {
    lower: number;
    upper: number;
  };
  volatility?: number;
  riskScore?: number;
  category?: string;
}

interface BettingTip {
  matchId: string;
  league: string;
  homeTeam: string;
  awayTeam: string;
  startTime: string;
  machinePick: string;
  pickedTeam: string;
  confidence: number;
  bestBetType: string;
  odds: number;
  line: number | null;
  riskTier: 'SAFE' | 'MEDIUM' | 'HIGH';
  expectedValue: string;
  impliedProbability: string;
  potentialPayout: string;
  lineMovement: string;
  propTip: {
    playerName: string;
    statType: string;
    line: number;
    pick: string;
    confidence: number;
    rationale: string;
  } | null;
}

function BettingTipsSection() {
  const { data: bettingTipsData, isLoading } = useQuery<{ count: number; tips: BettingTip[] }>({
    queryKey: ['/api/betting-tips'],
  });

  const tips = bettingTipsData?.tips || [];
  
  // Separate tips by risk tier
  const highRiskTips = tips.filter(t => t.riskTier === 'HIGH');
  const mediumRiskTips = tips.filter(t => t.riskTier === 'MEDIUM');
  const safeTips = tips.filter(t => t.riskTier === 'SAFE');

  const getRiskColor = (tier: string) => {
    switch (tier) {
      case 'HIGH': return 'border-red-500 bg-red-500/10';
      case 'MEDIUM': return 'border-orange-500 bg-orange-500/10';
      case 'SAFE': return 'border-green-500 bg-green-500/10';
      default: return 'border-foreground';
    }
  };

  const getRiskBadgeColor = (tier: string) => {
    switch (tier) {
      case 'HIGH': return 'text-red-500';
      case 'MEDIUM': return 'text-orange-500';
      case 'SAFE': return 'text-green-500';
      default: return '';
    }
  };

  const formatOdds = (odds: number) => {
    return odds > 0 ? `+${odds}` : `${odds}`;
  };

  const formatTime = (startTime: string) => {
    const date = new Date(startTime);
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  };

  if (isLoading) {
    return (
      <div>
        <div className="flex items-center gap-2 sm:gap-3 mb-3 sm:mb-4">
          <Target className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
          <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">HIGH RISK / HIGH REWARD BETTING TIPS</h2>
        </div>
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-6">
            <div className="text-center text-muted-foreground font-mono">Loading betting tips...</div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (tips.length === 0) {
    return (
      <div>
        <div className="flex items-center gap-2 sm:gap-3 mb-3 sm:mb-4">
          <Target className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
          <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">HIGH RISK / HIGH REWARD BETTING TIPS</h2>
        </div>
        <Card className="border-2 border-foreground rounded-none">
          <CardContent className="p-6">
            <div className="text-center text-muted-foreground font-mono">No betting tips available for today</div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const renderTipCard = (tip: BettingTip) => (
    <div 
      key={tip.matchId} 
      className={`border-2 rounded-none p-3 sm:p-4 ${getRiskColor(tip.riskTier)}`}
      data-testid={`card-betting-tip-${tip.matchId}`}
    >
      <div className="flex items-start justify-between mb-2">
        <div className="flex-1">
          <div className="font-mono text-xs text-muted-foreground">{tip.league} • {formatTime(tip.startTime)}</div>
          <div className="font-mono font-bold text-sm sm:text-base mt-1">
            {tip.homeTeam} vs {tip.awayTeam}
          </div>
          <div className="font-mono text-xs mt-1">
            <span className="text-muted-foreground">Pick:</span> {tip.pickedTeam}
          </div>
        </div>
        <div className={`font-mono font-bold text-xs px-2 py-1 border-2 rounded-none ${getRiskColor(tip.riskTier)} ${getRiskBadgeColor(tip.riskTier)}`}>
          {tip.riskTier}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 pt-3 border-t border-current/20">
        <div>
          <div className="text-xs text-muted-foreground font-mono">BET TYPE</div>
          <div className="font-mono font-bold text-xs sm:text-sm mt-0.5">
            {tip.bestBetType.toUpperCase()}
            {tip.line !== null && <span className="text-muted-foreground ml-1">({tip.line > 0 ? '+' : ''}{tip.line})</span>}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground font-mono">ODDS</div>
          <div className="font-mono font-bold text-xs sm:text-sm mt-0.5">{formatOdds(tip.odds)}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground font-mono">EV</div>
          <div className={`font-mono font-bold text-xs sm:text-sm mt-0.5 ${parseFloat(tip.expectedValue) > 0 ? 'text-green-500' : 'text-red-500'}`}>
            {parseFloat(tip.expectedValue) > 0 ? '+' : ''}{tip.expectedValue}%
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground font-mono">PAYOUT</div>
          <div className="font-mono font-bold text-xs sm:text-sm mt-0.5">${tip.potentialPayout}</div>
        </div>
      </div>

      <div className="mt-2 pt-2 border-t border-current/20">
        <div className="text-xs font-mono text-muted-foreground">
          Confidence: <span className="text-foreground font-bold">{tip.confidence}%</span> • 
          Market: <span className="text-foreground">{tip.impliedProbability}%</span>
        </div>
        <div className="text-xs font-mono text-muted-foreground mt-1">
          {tip.lineMovement}
        </div>
      </div>

      {tip.propTip && (
        <div className="mt-3 pt-3 border-t border-current/20">
          <div className="text-xs font-mono text-muted-foreground mb-1">🎯 PROP TIP</div>
          <div className="font-mono text-xs sm:text-sm">
            <span className="font-bold">{tip.propTip.playerName}</span> {tip.propTip.statType} {tip.propTip.pick} {tip.propTip.line}
          </div>
          <div className="text-xs font-mono text-muted-foreground mt-1">
            {tip.propTip.rationale}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div>
      <div className="flex items-center gap-2 sm:gap-3 mb-3 sm:mb-4">
        <Target className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
        <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">HIGH RISK / HIGH REWARD BETTING TIPS</h2>
      </div>

      <div className="space-y-4">
        {/* High Risk Section */}
        {highRiskTips.length > 0 && (
          <div>
            <h3 className="text-sm font-mono font-bold text-red-500 mb-2 flex items-center gap-2">
              🔥 HIGH RISK - BIG UNDERDOGS ({highRiskTips.length})
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {highRiskTips.map(renderTipCard)}
            </div>
          </div>
        )}

        {/* Medium Risk Section */}
        {mediumRiskTips.length > 0 && (
          <div>
            <h3 className="text-sm font-mono font-bold text-orange-500 mb-2 flex items-center gap-2">
              ⚡ MEDIUM RISK - BALANCED VALUE ({mediumRiskTips.length})
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {mediumRiskTips.map(renderTipCard)}
            </div>
          </div>
        )}

        {/* Safe Bets Section */}
        {safeTips.length > 0 && (
          <div>
            <h3 className="text-sm font-mono font-bold text-green-500 mb-2 flex items-center gap-2">
              ✅ SAFE BETS - HIGH CONFIDENCE ({safeTips.length})
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {safeTips.map(renderTipCard)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Analytics() {
  return <AnalyticsContent />;
}

function AnalyticsContent() {
  const [teamA, setTeamA] = useState<string>("");
  const [teamB, setTeamB] = useState<string>("");
  const [sportFilter, setSportFilter] = useState<'ALL' | 'NBA' | 'EPL'>('ALL');
  const { toast } = useToast();
  
  const { data: analytics, isLoading } = useQuery<AnalyticsData>({
    queryKey: ['/api/analytics'],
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

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-7xl mx-auto">
          <div className="p-8 text-center font-mono text-muted-foreground" data-testid="text-loading">
            LOADING ANALYTICS...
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
            FAILED TO LOAD ANALYTICS
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-2 sm:p-4 lg:p-6">
      <div className="max-w-7xl mx-auto space-y-3 sm:space-y-4 lg:space-y-6">
        {/* Header */}
        <div className="border-2 border-foreground rounded-none p-3 sm:p-4 lg:p-6 bg-background">
          <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
            <div className="flex items-center gap-2 sm:gap-3 lg:gap-4">
              <Brain className="w-5 h-5 sm:w-6 sm:h-6 lg:w-8 lg:h-8" />
              <h1 className="text-lg sm:text-2xl lg:text-3xl font-mono font-bold" data-testid="text-page-title">
                WINNING EDGE ANALYTICS
              </h1>
            </div>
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
          </div>
          <p className="font-mono text-xs sm:text-sm text-muted-foreground ml-7 sm:ml-9 lg:ml-12">
            Pro Punter Competitive Intelligence • Deep Analytics to Dominate the $20 Weekly Competition
          </p>
        </div>

        {/* TOURNAMENT STANDINGS */}
        <TournamentStandings />

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* BETTING TIPS SECTION */}
        <BettingTipsSection />

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* TEAM POWER RANKINGS */}
        <div>
          <div className="flex items-center gap-2 sm:gap-3 mb-3 sm:mb-4">
            <Brain className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
            <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">TEAM POWER RANKINGS</h2>
          </div>

          {/* BIGGEST MOVERS BANNER */}
          {analytics.biggestMovers && (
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
                      +{analytics.biggestMovers.up.eloChange}
                    </span>
                  </div>
                </div>
                <div className="mt-1 sm:mt-2">
                  <Link 
                    href={`/analytics/team/${encodeURIComponent(analytics.biggestMovers.up.teamName)}`}
                    className="text-sm sm:text-base lg:text-xl font-mono font-bold hover:text-green-400 transition-colors"
                    data-testid="link-biggest-mover-up"
                  >
                    {analytics.biggestMovers.up.teamName}
                  </Link>
                  <div className="text-xs sm:text-sm font-mono text-muted-foreground mt-0.5 sm:mt-1">
                    {analytics.biggestMovers.up.league}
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
                      {analytics.biggestMovers.down.eloChange}
                    </span>
                  </div>
                </div>
                <div className="mt-1 sm:mt-2">
                  <Link 
                    href={`/analytics/team/${encodeURIComponent(analytics.biggestMovers.down.teamName)}`}
                    className="text-sm sm:text-base lg:text-xl font-mono font-bold hover:text-red-400 transition-colors"
                    data-testid="link-biggest-mover-down"
                  >
                    {analytics.biggestMovers.down.teamName}
                  </Link>
                  <div className="text-xs sm:text-sm font-mono text-muted-foreground mt-0.5 sm:mt-1">
                    {analytics.biggestMovers.down.league}
                  </div>
                </div>
              </div>
            </div>
          )}

          <Card className="border-2 border-foreground rounded-none">
            <CardHeader className="p-3 sm:p-4 lg:p-6">
              <div className="flex items-center justify-between flex-wrap gap-2 sm:gap-3 lg:gap-4">
                <div>
                  <CardTitle className="text-xs sm:text-sm font-mono">
                    Teams Ranked by Elo Power Rating
                  </CardTitle>
                  <p className="text-xs text-muted-foreground font-mono mt-1 sm:mt-2 hidden sm:block">
                    Dynamic rating system adjusting with every game. CHG shows 7-day movement.
                  </p>
                </div>
                
                {/* Sport Filter */}
                <div className="flex gap-1 sm:gap-2">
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
                </div>
              </div>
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
                            {teamAData.eloChange > 0 ? '+' : ''}{teamAData.eloChange} (7D)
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
                            {teamBData.eloChange > 0 ? '+' : ''}{teamBData.eloChange} (7D)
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
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* TRACK RECORD - DAILY PERFORMANCE */}
        <div>
          <div className="flex items-center gap-2 sm:gap-3 mb-3 sm:mb-4">
            <Calendar className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
            <h2 className="text-base sm:text-xl lg:text-2xl font-mono font-bold">TRACK RECORD</h2>
          </div>

          <Card className="border-2 border-foreground rounded-none">
            <CardHeader className="p-3 sm:p-4 lg:p-6">
              <CardTitle className="text-xs sm:text-sm font-mono">How The Machine Performs Each Day</CardTitle>
              <p className="text-xs text-muted-foreground font-mono mt-1 sm:mt-2 hidden sm:block">
                Recent daily prediction performance showing win rate, units, and ROI per day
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
          </Card>
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* ML MONITORING DASHBOARD */}
        <MLMonitoringDashboard />

        {/* Footer */}
        <div className="border-2 border-foreground rounded-none p-4 bg-muted/30 font-mono text-xs text-muted-foreground text-center">
          All units calculated at standard -110 American odds (Risk $110 to win $100)
          <br />
          High Confidence = Predictions with 70%+ confidence rating
        </div>
      </div>
    </div>
  );
}

function MLMonitoringDashboard() {
  const { toast } = useToast();
  const { user } = useAuth();
  
  const { data: metricsTrends } = useQuery<MetricsTrend[]>({
    queryKey: ['/api/ml/metrics-trends'],
  });

  const { data: calibrationCurve } = useQuery<CalibrationPoint[]>({
    queryKey: ['/api/ml/calibration-curve'],
  });

  const { data: weightEvolution } = useQuery<WeightEvolution[]>({
    queryKey: ['/api/ml/weight-evolution'],
  });

  const { data: eloTrends } = useQuery<Record<string, EloDataPoint[]>>({
    queryKey: ['/api/ml/elo-trends'],
  });

  const { data: uncertainty } = useQuery<UncertaintyData>({
    queryKey: ['/api/ml/uncertainty', '2024-25'],
  });

  const validateMLMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest('POST', '/api/admin/validate-ml');
      const result = await response.json();
      return result;
    },
    onSuccess: (data: any) => {
      toast({
        title: "ML Validation Complete",
        description: `Computed ${data.metricsComputed} metrics across ${data.modelVersions?.length || 0} model version(s) and ${data.seasons?.length || 0} season(s). Trained ${data.calibrationsTrained} calibration model(s).`,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/ml/metrics-trends'] });
      queryClient.invalidateQueries({ queryKey: ['/api/ml/calibration-curve'] });
      queryClient.invalidateQueries({ queryKey: ['/api/ml/weight-evolution'] });
      queryClient.invalidateQueries({ queryKey: ['/api/ml/elo-trends'] });
      queryClient.invalidateQueries({ queryKey: ['/api/ml/uncertainty'] });
    },
    onError: (error: any) => {
      toast({
        title: "Validation Failed",
        description: error?.message || "Failed to validate ML metrics",
        variant: "destructive",
      });
    },
  });

  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <TrendingUp className="w-6 h-6" />
          <h2 className="text-2xl font-mono font-bold">ML PERFORMANCE MONITORING</h2>
        </div>
        {user?.isAdmin && (
          <Button
            onClick={() => validateMLMutation.mutate()}
            disabled={validateMLMutation.isPending}
            size="sm"
            variant="outline"
            className="font-mono"
            data-testid="button-validate-ml"
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${validateMLMutation.isPending ? 'animate-spin' : ''}`} />
            {validateMLMutation.isPending ? 'VALIDATING...' : 'VALIDATE ML'}
          </Button>
        )}
      </div>

      <Tabs defaultValue="metrics" className="w-full">
        <TabsList className="grid w-full grid-cols-2 sm:grid-cols-5 gap-2 bg-transparent h-auto p-0 mb-4">
          <TabsTrigger 
            value="metrics" 
            className="border-2 border-foreground rounded-none data-[state=active]:bg-foreground data-[state=active]:text-background font-mono text-xs sm:text-sm"
            data-testid="tab-metrics"
          >
            METRICS
          </TabsTrigger>
          <TabsTrigger 
            value="calibration"
            className="border-2 border-foreground rounded-none data-[state=active]:bg-foreground data-[state=active]:text-background font-mono text-xs sm:text-sm"
            data-testid="tab-calibration"
          >
            CALIBRATION
          </TabsTrigger>
          <TabsTrigger 
            value="weights"
            className="border-2 border-foreground rounded-none data-[state=active]:bg-foreground data-[state=active]:text-background font-mono text-xs sm:text-sm"
            data-testid="tab-weights"
          >
            WEIGHTS
          </TabsTrigger>
          <TabsTrigger 
            value="elo"
            className="border-2 border-foreground rounded-none data-[state=active]:bg-foreground data-[state=active]:text-background font-mono text-xs sm:text-sm"
            data-testid="tab-elo"
          >
            ELO
          </TabsTrigger>
          <TabsTrigger 
            value="uncertainty"
            className="border-2 border-foreground rounded-none data-[state=active]:bg-foreground data-[state=active]:text-background font-mono text-xs sm:text-sm"
            data-testid="tab-uncertainty"
          >
            UNCERTAINTY
          </TabsTrigger>
        </TabsList>

        {/* Metrics Trends Tab */}
        <TabsContent value="metrics">
          <Card className="border-2 border-foreground rounded-none">
            <CardHeader>
              <CardTitle className="text-sm font-mono flex items-center gap-2">
                <Target className="w-4 h-4" />
                MODEL PERFORMANCE METRICS
              </CardTitle>
              <p className="text-xs text-muted-foreground font-mono mt-2">
                Brier Score and Log Loss track prediction accuracy over time. Lower is better.
              </p>
            </CardHeader>
            <CardContent>
              {!metricsTrends || metricsTrends.length === 0 ? (
                <div className="text-center p-8 text-muted-foreground font-mono">
                  Insufficient data for metrics visualization
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={400}>
                  <LineChart data={metricsTrends}>
                    <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                    <XAxis 
                      dataKey="date" 
                      tick={{ fontSize: 10, fontFamily: 'monospace' }}
                      stroke="currentColor"
                    />
                    <YAxis 
                      tick={{ fontSize: 10, fontFamily: 'monospace' }}
                      stroke="currentColor"
                      domain={[0, 0.5]}
                    />
                    <Tooltip 
                      contentStyle={{ 
                        backgroundColor: 'hsl(var(--background))',
                        border: '2px solid hsl(var(--foreground))',
                        borderRadius: 0,
                        fontFamily: 'monospace',
                        fontSize: 12
                      }}
                    />
                    <Legend 
                      wrapperStyle={{ fontFamily: 'monospace', fontSize: 12 }}
                    />
                    <Line 
                      type="monotone" 
                      dataKey="brierScore" 
                      stroke="hsl(var(--chart-1))" 
                      strokeWidth={2}
                      name="Brier Score"
                      dot={{ r: 3 }}
                    />
                    <Line 
                      type="monotone" 
                      dataKey="logLoss" 
                      stroke="hsl(var(--chart-2))" 
                      strokeWidth={2}
                      name="Log Loss"
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Calibration Curve Tab */}
        <TabsContent value="calibration">
          <Card className="border-2 border-foreground rounded-none">
            <CardHeader>
              <CardTitle className="text-sm font-mono flex items-center gap-2">
                <Target className="w-4 h-4" />
                CALIBRATION CURVE
              </CardTitle>
              <p className="text-xs text-muted-foreground font-mono mt-2">
                Shows how well predicted probabilities match actual outcomes. Perfect calibration = diagonal line.
              </p>
            </CardHeader>
            <CardContent>
              {!calibrationCurve || calibrationCurve.length === 0 ? (
                <div className="text-center p-8 text-muted-foreground font-mono">
                  Insufficient data for calibration visualization
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={400}>
                  <ScatterChart>
                    <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                    <XAxis 
                      type="number"
                      dataKey="pIn"
                      domain={[0, 1]}
                      tick={{ fontSize: 10, fontFamily: 'monospace' }}
                      stroke="currentColor"
                      label={{ value: 'Predicted Probability', position: 'insideBottom', offset: -5, style: { fontFamily: 'monospace', fontSize: 11 } }}
                    />
                    <YAxis 
                      type="number"
                      dataKey="pOut"
                      domain={[0, 1]}
                      tick={{ fontSize: 10, fontFamily: 'monospace' }}
                      stroke="currentColor"
                      label={{ value: 'Actual Win Rate', angle: -90, position: 'insideLeft', style: { fontFamily: 'monospace', fontSize: 11 } }}
                    />
                    <Tooltip 
                      contentStyle={{ 
                        backgroundColor: 'hsl(var(--background))',
                        border: '2px solid hsl(var(--foreground))',
                        borderRadius: 0,
                        fontFamily: 'monospace',
                        fontSize: 12
                      }}
                      formatter={(value: number) => `${(value * 100).toFixed(1)}%`}
                    />
                    <ReferenceLine 
                      stroke="hsl(var(--muted-foreground))" 
                      strokeDasharray="5 5"
                      segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]}
                    />
                    <Scatter 
                      data={calibrationCurve} 
                      fill="hsl(var(--chart-1))"
                      name="Calibration"
                    />
                  </ScatterChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Weight Evolution Tab */}
        <TabsContent value="weights">
          <Card className="border-2 border-foreground rounded-none">
            <CardHeader>
              <CardTitle className="text-sm font-mono flex items-center gap-2">
                <Gauge className="w-4 h-4" />
                LEARNED WEIGHTS EVOLUTION
              </CardTitle>
              <p className="text-xs text-muted-foreground font-mono mt-2">
                How the model learns which factors matter most over time
              </p>
            </CardHeader>
            <CardContent>
              {!weightEvolution || weightEvolution.length === 0 ? (
                <div className="text-center p-8 text-muted-foreground font-mono">
                  Insufficient data for weight evolution
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={400}>
                  <LineChart data={weightEvolution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                    <XAxis 
                      dataKey="season"
                      tick={{ fontSize: 10, fontFamily: 'monospace' }}
                      stroke="currentColor"
                    />
                    <YAxis 
                      tick={{ fontSize: 10, fontFamily: 'monospace' }}
                      stroke="currentColor"
                      domain={[0, 1]}
                      tickFormatter={(value) => `${(value * 100).toFixed(0)}%`}
                    />
                    <Tooltip 
                      contentStyle={{ 
                        backgroundColor: 'hsl(var(--background))',
                        border: '2px solid hsl(var(--foreground))',
                        borderRadius: 0,
                        fontFamily: 'monospace',
                        fontSize: 12
                      }}
                      formatter={(value: number) => `${(value * 100).toFixed(1)}%`}
                    />
                    <Legend 
                      wrapperStyle={{ fontFamily: 'monospace', fontSize: 10 }}
                    />
                    <Line type="monotone" dataKey="elo" stroke="hsl(var(--chart-1))" strokeWidth={2} name="Elo" />
                    <Line type="monotone" dataKey="teamStats" stroke="hsl(var(--chart-2))" strokeWidth={2} name="Stats" />
                    <Line type="monotone" dataKey="injuries" stroke="hsl(var(--chart-3))" strokeWidth={2} name="Injuries" />
                    <Line type="monotone" dataKey="h2h" stroke="hsl(var(--chart-4))" strokeWidth={2} name="H2H" />
                    <Line type="monotone" dataKey="rest" stroke="hsl(var(--chart-5))" strokeWidth={2} name="Rest" />
                    <Line type="monotone" dataKey="home" stroke="hsl(170 60% 50%)" strokeWidth={2} name="Home" />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Elo Trends Tab */}
        <TabsContent value="elo">
          <Card className="border-2 border-foreground rounded-none">
            <CardHeader>
              <CardTitle className="text-sm font-mono flex items-center gap-2">
                <TrendingUp className="w-4 h-4" />
                ELO RATING TRENDS
              </CardTitle>
              <p className="text-xs text-muted-foreground font-mono mt-2">
                Track how team strength evolves throughout the season (Top 5 teams)
              </p>
            </CardHeader>
            <CardContent>
              {!eloTrends || Object.keys(eloTrends).length === 0 ? (
                <div className="text-center p-8 text-muted-foreground font-mono">
                  Insufficient data for Elo visualization
                </div>
              ) : (() => {
                // Transform data: merge all team series into unified dataset
                const teamNames = Object.keys(eloTrends).slice(0, 5);
                const dateMap = new Map<string, Record<string, number>>();
                
                // Collect all unique dates and team ratings
                teamNames.forEach(teamName => {
                  eloTrends[teamName].forEach((point: EloDataPoint) => {
                    if (!dateMap.has(point.date)) {
                      dateMap.set(point.date, { date: point.date } as any);
                    }
                    dateMap.get(point.date)![teamName] = point.eloRating;
                  });
                });
                
                // Convert to array and sort by date
                const mergedData = Array.from(dateMap.values()).sort((a, b) => 
                  new Date(a.date).getTime() - new Date(b.date).getTime()
                );
                
                return (
                  <ResponsiveContainer width="100%" height={400}>
                    <LineChart data={mergedData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                      <XAxis 
                        dataKey="date"
                        tick={{ fontSize: 10, fontFamily: 'monospace' }}
                        stroke="currentColor"
                      />
                      <YAxis 
                        tick={{ fontSize: 10, fontFamily: 'monospace' }}
                        stroke="currentColor"
                        domain={[1200, 1800]}
                      />
                      <Tooltip 
                        contentStyle={{ 
                          backgroundColor: 'hsl(var(--background))',
                          border: '2px solid hsl(var(--foreground))',
                          borderRadius: 0,
                          fontFamily: 'monospace',
                          fontSize: 12
                        }}
                      />
                      <Legend 
                        wrapperStyle={{ fontFamily: 'monospace', fontSize: 10 }}
                      />
                      {teamNames.map((teamName, idx) => (
                        <Line 
                          key={teamName}
                          type="monotone" 
                          dataKey={teamName}
                          stroke={`hsl(var(--chart-${(idx % 5) + 1}))`}
                          strokeWidth={2}
                          name={teamName}
                          dot={false}
                          connectNulls
                        />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                );
              })()}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Uncertainty Tab */}
        <TabsContent value="uncertainty">
          <Card className="border-2 border-foreground rounded-none">
            <CardHeader>
              <CardTitle className="text-sm font-mono flex items-center gap-2">
                <Brain className="w-4 h-4" />
                MONTE CARLO UNCERTAINTY
              </CardTitle>
              <p className="text-xs text-muted-foreground font-mono mt-2">
                Bootstrap-based confidence intervals for prediction reliability (2024-25 season)
              </p>
            </CardHeader>
            <CardContent>
              {!uncertainty || !uncertainty.hasData ? (
                <div className="text-center p-8 text-muted-foreground font-mono">
                  {uncertainty?.message || "Insufficient data for uncertainty quantification"}
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Summary Stats */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="border-2 border-foreground rounded-none p-4 text-center">
                      <div className="text-xs text-muted-foreground font-mono mb-1">MEAN ACCURACY</div>
                      <div className="text-3xl font-mono font-bold">
                        {((uncertainty.meanPrediction ?? 0) * 100).toFixed(1)}%
                      </div>
                    </div>
                    <div className="border-2 border-foreground rounded-none p-4 text-center">
                      <div className="text-xs text-muted-foreground font-mono mb-1">95% CONFIDENCE</div>
                      <div className="text-xl font-mono font-bold">
                        {((uncertainty.confidenceInterval?.lower ?? 0) * 100).toFixed(1)}% - {((uncertainty.confidenceInterval?.upper ?? 0) * 100).toFixed(1)}%
                      </div>
                    </div>
                    <div className="border-2 border-foreground rounded-none p-4 text-center">
                      <div className="text-xs text-muted-foreground font-mono mb-1">RISK SCORE</div>
                      <div className={`text-3xl font-mono font-bold ${
                        (uncertainty.riskScore ?? 0) < 40 ? 'text-green-500' : 
                        (uncertainty.riskScore ?? 0) < 60 ? 'text-yellow-500' : 
                        'text-red-500'
                      }`}>
                        {uncertainty.riskScore ?? 0}/100
                      </div>
                      <div className="text-xs text-muted-foreground font-mono mt-1">
                        {uncertainty.category ?? 'Unknown'}
                      </div>
                    </div>
                  </div>

                  {/* Uncertainty Visualization */}
                  <div className="border-2 border-foreground rounded-none p-6">
                    <div className="relative h-24 bg-muted/30">
                      <div className="absolute top-0 left-0 right-0 bottom-0 flex items-center px-4">
                        {/* Confidence Interval Bar */}
                        <div 
                          className="absolute h-8 bg-blue-500/30 border-2 border-blue-500"
                          style={{
                            left: `${(uncertainty.confidenceInterval?.lower ?? 0) * 100}%`,
                            right: `${(1 - (uncertainty.confidenceInterval?.upper ?? 1)) * 100}%`
                          }}
                        />
                        {/* Mean Point */}
                        <div 
                          className="absolute w-1 h-12 bg-green-500"
                          style={{
                            left: `${(uncertainty.meanPrediction ?? 0) * 100}%`
                          }}
                        />
                        {/* Labels */}
                        <div className="absolute -bottom-8 left-0 text-xs font-mono">0%</div>
                        <div className="absolute -bottom-8 right-0 text-xs font-mono">100%</div>
                        <div 
                          className="absolute -top-6 text-xs font-mono font-bold text-green-500"
                          style={{
                            left: `${(uncertainty.meanPrediction ?? 0) * 100}%`,
                            transform: 'translateX(-50%)'
                          }}
                        >
                          {((uncertainty.meanPrediction ?? 0) * 100).toFixed(1)}%
                        </div>
                      </div>
                    </div>
                    <div className="text-center mt-12 text-xs font-mono text-muted-foreground">
                      Blue bar = 95% confidence interval • Green line = mean prediction
                    </div>
                  </div>

                  <div className="border-2 border-foreground rounded-none p-4 bg-muted/10">
                    <div className="text-xs font-mono">
                      <span className="font-bold">INTERPRETATION:</span> Based on 1000 bootstrap simulations,
                      the model's true accuracy for the 2024-25 season is estimated to be between{' '}
                      <span className="font-bold text-blue-500">{((uncertainty.confidenceInterval?.lower ?? 0) * 100).toFixed(1)}%</span> and{' '}
                      <span className="font-bold text-blue-500">{((uncertainty.confidenceInterval?.upper ?? 0) * 100).toFixed(1)}%</span>{' '}
                      with 95% confidence. Volatility: {((uncertainty.volatility ?? 0) * 100).toFixed(2)}%
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function TournamentStandings() {
  const { user } = useAuth();
  
  const { data: weeklyLeaderboard } = useQuery<any[]>({
    queryKey: ['/api/leaderboards?period=week&board=stars'],
  });

  const { data: weekInfo } = useQuery<any>({
    queryKey: ['/api/leaderboards/week-info'],
  });

  const currentUser = weeklyLeaderboard?.find(entry => entry.userId === user?.id);
  const topUser = weeklyLeaderboard?.[0];
  const gapToFirst = currentUser && topUser && currentUser.userId !== topUser.userId 
    ? Number(topUser.stars) - Number(currentUser.stars) 
    : 0;
  
  const timeRemaining = weekInfo ? new Date(weekInfo.endDate).getTime() - Date.now() : 0;
  const daysRemaining = Math.max(0, Math.floor(timeRemaining / (1000 * 60 * 60 * 24)));
  const hoursRemaining = Math.max(0, Math.floor((timeRemaining % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)));

  // Show loading state
  if (!weeklyLeaderboard || !weekInfo) {
    return (
      <div>
        <div className="flex items-center gap-3 mb-4">
          <Trophy className="w-6 h-6 text-yellow-500" />
          <h2 className="text-2xl font-mono font-bold">$20 WEEKLY TOURNAMENT STANDINGS</h2>
        </div>
        <Card className="border-2 border-foreground">
          <CardContent className="p-8 text-center">
            <p className="font-mono text-muted-foreground">Loading tournament data...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <Trophy className="w-6 h-6 text-yellow-500" />
        <h2 className="text-2xl font-mono font-bold">$20 WEEKLY TOURNAMENT STANDINGS</h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
        {/* Your Position */}
        <Card className="border-2 border-blue-500 bg-blue-500/10" data-testid="card-your-position">
          <CardContent className="p-4">
            <div className="text-xs font-mono text-blue-500 font-bold mb-2">YOUR POSITION</div>
            <div className="text-4xl font-mono font-bold mb-1" data-testid="text-your-rank">
              #{currentUser?.position || '—'}
            </div>
            <div className="text-sm font-mono text-muted-foreground">
              {currentUser?.stars || 0}★ earned this week
            </div>
          </CardContent>
        </Card>

        {/* Gap to #1 */}
        <Card className="border-2 border-yellow-500 bg-yellow-500/10" data-testid="card-gap-to-first">
          <CardContent className="p-4">
            <div className="text-xs font-mono text-yellow-500 font-bold mb-2">GAP TO #1</div>
            <div className="text-4xl font-mono font-bold mb-1" data-testid="text-gap-to-first">
              {gapToFirst > 0 ? `+${gapToFirst}★` : '—'}
            </div>
            <div className="text-sm font-mono text-muted-foreground">
              {gapToFirst > 0 ? 'stars needed to catch leader' : 'You are leading!'}
            </div>
          </CardContent>
        </Card>

        {/* Time Remaining */}
        <Card className="border-2 border-red-500 bg-red-500/10" data-testid="card-time-remaining">
          <CardContent className="p-4">
            <div className="text-xs font-mono text-red-500 font-bold mb-2">TIME REMAINING</div>
            <div className="text-4xl font-mono font-bold mb-1" data-testid="text-time-remaining">
              {daysRemaining}d {hoursRemaining}h
            </div>
            <div className="text-sm font-mono text-muted-foreground">
              Week ends Sunday 11:59 PM ET
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Top 5 Contenders */}
      <Card className="border-2 border-foreground" data-testid="card-top-contenders">
        <CardHeader>
          <CardTitle className="text-sm font-mono flex items-center gap-2">
            <Medal className="w-4 h-4" />
            TOP 5 CONTENDERS FOR $20 PRIZE
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {weeklyLeaderboard?.slice(0, 5).map((entry, index) => (
            <div
              key={entry.userId}
              className={`p-4 border-t border-border flex items-center justify-between ${
                entry.userId === user?.id ? 'bg-blue-500/10' : ''
              }`}
              data-testid={`contender-${index}`}
            >
              <div className="flex items-center gap-3">
                <div className={`text-2xl font-mono font-bold ${
                  index === 0 ? 'text-yellow-500' : 
                  index === 1 ? 'text-gray-400' : 
                  index === 2 ? 'text-orange-600' : 
                  'text-muted-foreground'
                }`}>
                  #{entry.position}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold" data-testid={`contender-username-${index}`}>
                      {entry.username}
                    </span>
                    {entry.userId === user?.id && (
                      <span className="text-xs font-mono text-blue-500 font-bold">(YOU)</span>
                    )}
                  </div>
                  <RankTag rank={entry.rank} />
                </div>
              </div>
              <div className="text-2xl font-mono font-bold text-yellow-500" data-testid={`contender-stars-${index}`}>
                {entry.stars}★
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Scenario Builder */}
      <Card className="border-2 border-green-500 bg-green-500/5 mt-4" data-testid="card-scenario-builder">
        <CardHeader>
          <CardTitle className="text-sm font-mono flex items-center gap-2">
            <Target className="w-4 h-4" />
            SCENARIO BUILDER
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            <div className="font-mono text-sm">
              <span className="font-bold">To reach #1:</span> You need{' '}
              <span className="text-green-500 font-bold">{gapToFirst > 0 ? gapToFirst + 1 : 0} more stars</span>
            </div>
            <div className="font-mono text-sm text-muted-foreground">
              • Each correct pick = 1★
              {' '}• Time left: {daysRemaining}d {hoursRemaining}h
              {' '}• Avg matches/day: ~8
            </div>
            <div className="border-t border-green-500/30 pt-3 mt-3">
              <div className="font-mono text-xs text-muted-foreground">
                <span className="font-bold text-foreground">Pro Tip:</span> Use the ML Analytics below to identify high-confidence picks and maximize your star earnings before the week ends.
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
