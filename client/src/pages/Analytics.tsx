import { useQuery, useMutation } from "@tanstack/react-query";
import { DollarSign, TrendingUp, Target, Brain, Calendar, Clock, RefreshCw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { Link } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface AnalyticsData {
  profitability: {
    totalBets: number;
    wins: number;
    losses: number;
    winRate: string;
    netUnits: string;
    roi: string;
    startingBankroll: number;
    currentBankroll: string;
    highConfidence: {
      total: number;
      wins: number;
      winRate: string;
      roi: string;
    };
  };
  leaguePerformance: Array<{
    league: string;
    total: number;
    wins: number;
    losses: number;
    winRate: string;
    units: string;
    roi: string;
  }>;
  monthlyPerformance: Array<{
    month: string;
    wins: number;
    total: number;
    winRate: string;
    units: string;
    roi: string;
  }>;
  teamRankings: Array<{
    teamName: string;
    league: string;
    netStrength: number;
    edgeScore: number;
    totalValidations: number;
    confidence: string;
    sampleSize: number;
    signal: string;
  }>;
  bettingEdges: {
    currentStreak: number;
    bestStreak: number;
    bestDay: string;
    worstDay: string;
    bestLeague: string;
    worstLeague: string;
    dayOfWeekData: Array<{
      day: string;
      winRate: string;
      record: string;
    }>;
  };
  recentPicks: Array<{
    matchId: string;
    league: string;
    date: string;
    confidence: number;
    result: string;
    units: string;
  }>;
}

export default function Analytics() {
  const [selectedLeague, setSelectedLeague] = useState<string>("ALL");
  const [teamA, setTeamA] = useState<string>("");
  const [teamB, setTeamB] = useState<string>("");
  const { toast } = useToast();
  
  const { data: analytics, isLoading } = useQuery<AnalyticsData>({
    queryKey: ['/api/analytics'],
  });

  const batchValidateMutation = useMutation({
    mutationFn: async () => {
      console.log('[Analytics] Starting batch validation...');
      const response = await apiRequest('POST', '/api/analytics/batch-validate');
      const result = await response.json();
      console.log('[Analytics] Batch validation result:', result);
      return result;
    },
    onSuccess: (data: any) => {
      console.log('[Analytics] Batch validation succeeded:', data);
      toast({
        title: "Batch Validation Complete",
        description: `Validated ${data.memoriesValidated} memories across ${data.matchesAnalyzed} matches`,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/analytics'] });
    },
    onError: (error: any) => {
      console.error('[Analytics] Batch validation failed:', error);
      toast({
        title: "Validation Failed",
        description: error?.message || "Failed to run batch validation",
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

  const filteredLeagues = selectedLeague === "ALL" 
    ? analytics.leaguePerformance 
    : analytics.leaguePerformance.filter(l => l.league === selectedLeague);

  return (
    <div className="min-h-screen bg-background p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="border-2 border-foreground rounded-none p-6 bg-background">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-4">
              <Target className="w-8 h-8" />
              <h1 className="text-3xl font-mono font-bold" data-testid="text-page-title">
                BETTING ANALYTICS
              </h1>
            </div>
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
          </div>
          <p className="font-mono text-sm text-muted-foreground ml-12">
            The Machine's Performance • Units Calculated at -110 Standard Odds
          </p>
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* SECTION 1: PROFITABILITY CENTER */}
        <div>
          <div className="flex items-center gap-3 mb-4">
            <DollarSign className="w-6 h-6" />
            <h2 className="text-2xl font-mono font-bold">PROFITABILITY CENTER</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-2 border-foreground rounded-none" data-testid="card-roi">
              <CardHeader className="pb-3">
                <CardTitle className="text-xs font-mono text-muted-foreground">ROI</CardTitle>
              </CardHeader>
              <CardContent>
                <div className={`text-4xl font-mono font-bold ${parseFloat(analytics.profitability.roi) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                  {parseFloat(analytics.profitability.roi) >= 0 ? '+' : ''}{analytics.profitability.roi}%
                </div>
                <div className="text-xs text-muted-foreground font-mono mt-1">
                  Return on Investment
                </div>
              </CardContent>
            </Card>

            <Card className="border-2 border-foreground rounded-none" data-testid="card-net-units">
              <CardHeader className="pb-3">
                <CardTitle className="text-xs font-mono text-muted-foreground">NET UNITS</CardTitle>
              </CardHeader>
              <CardContent>
                <div className={`text-4xl font-mono font-bold ${parseFloat(analytics.profitability.netUnits) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                  {parseFloat(analytics.profitability.netUnits) >= 0 ? '+' : ''}{analytics.profitability.netUnits}
                </div>
                <div className="text-xs text-muted-foreground font-mono mt-1">
                  {analytics.profitability.wins}-{analytics.profitability.losses} ({analytics.profitability.winRate}%)
                </div>
              </CardContent>
            </Card>

            <Card className="border-2 border-foreground rounded-none" data-testid="card-bankroll">
              <CardHeader className="pb-3">
                <CardTitle className="text-xs font-mono text-muted-foreground">BANKROLL SIM</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-4xl font-mono font-bold">
                  {analytics.profitability.currentBankroll}U
                </div>
                <div className="text-xs text-muted-foreground font-mono mt-1">
                  Started: {analytics.profitability.startingBankroll}U
                </div>
              </CardContent>
            </Card>

            <Card className="border-2 border-foreground rounded-none" data-testid="card-high-confidence">
              <CardHeader className="pb-3">
                <CardTitle className="text-xs font-mono text-muted-foreground">HIGH CONF (70%+)</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-4xl font-mono font-bold text-yellow-500">
                  {analytics.profitability.highConfidence.roi}%
                </div>
                <div className="text-xs text-muted-foreground font-mono mt-1">
                  {analytics.profitability.highConfidence.wins}-{analytics.profitability.highConfidence.total - analytics.profitability.highConfidence.wins} ({analytics.profitability.highConfidence.winRate}%)
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* SECTION 2: LEAGUE PERFORMANCE */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <TrendingUp className="w-6 h-6" />
              <h2 className="text-2xl font-mono font-bold">LEAGUE PERFORMANCE</h2>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setSelectedLeague("ALL")}
                className={`px-4 py-2 font-mono text-sm border-2 rounded-none hover-elevate active-elevate-2 ${selectedLeague === "ALL" ? 'bg-foreground text-background border-foreground' : 'bg-background text-foreground border-foreground'}`}
                data-testid="button-filter-all"
              >
                ALL
              </button>
              {analytics.leaguePerformance.map(league => (
                <button
                  key={league.league}
                  onClick={() => setSelectedLeague(league.league)}
                  className={`px-4 py-2 font-mono text-sm border-2 rounded-none hover-elevate active-elevate-2 ${selectedLeague === league.league ? 'bg-foreground text-background border-foreground' : 'bg-background text-foreground border-foreground'}`}
                  data-testid={`button-filter-${league.league.toLowerCase()}`}
                >
                  {league.league}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredLeagues.map(league => (
              <Card key={league.league} className="border-2 border-foreground rounded-none">
                <CardHeader>
                  <CardTitle className="text-xl font-mono font-bold">{league.league}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 font-mono text-sm">
                  <div className="flex justify-between border-b border-border pb-2">
                    <span className="text-muted-foreground">Record:</span>
                    <span className="font-bold">{league.wins}-{league.losses} ({league.winRate}%)</span>
                  </div>
                  <div className="flex justify-between border-b border-border pb-2">
                    <span className="text-muted-foreground">Units:</span>
                    <span className={`font-bold ${parseFloat(league.units) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                      {parseFloat(league.units) >= 0 ? '+' : ''}{league.units}U
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">ROI:</span>
                    <span className={`font-bold ${parseFloat(league.roi) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                      {parseFloat(league.roi) >= 0 ? '+' : ''}{league.roi}%
                    </span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* SECTION 3: TEAM POWER RANKINGS */}
        <div>
          <div className="flex items-center gap-3 mb-4">
            <Brain className="w-6 h-6" />
            <h2 className="text-2xl font-mono font-bold">TEAM POWER RANKINGS</h2>
          </div>

          <Card className="border-2 border-foreground rounded-none">
            <CardHeader>
              <CardTitle className="text-sm font-mono">
                Teams Ranked by Weighted Strength Scores
              </CardTitle>
              <p className="text-xs text-muted-foreground font-mono mt-2">
                Rankings use recency weighting, opponent strength, and confidence scoring. Stars (⭐) indicate sample size & reliability.
              </p>
            </CardHeader>
            <CardContent>
              {analytics.teamRankings.length === 0 ? (
                <div className="text-center p-8 text-muted-foreground font-mono">
                  No team rankings yet - AI is building memory database
                </div>
              ) : (
                <div className="border-2 border-foreground rounded-none max-h-[600px] overflow-y-auto">
                  <div className="overflow-x-auto">
                    <table className="w-full font-mono text-sm">
                      <thead>
                        <tr className="border-b-2 border-foreground bg-muted/50">
                          <th className="p-3 text-left font-bold">RANK</th>
                          <th className="p-3 text-left font-bold">TEAM</th>
                          <th className="p-3 text-center font-bold">LEAGUE</th>
                          <th className="p-3 text-center font-bold">NET</th>
                          <th className="p-3 text-center font-bold">CONF%</th>
                          <th className="p-3 text-center font-bold">TESTS</th>
                          <th className="p-3 text-center font-bold">EDGE%</th>
                          <th className="p-3 text-center font-bold">SIGNAL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.teamRankings.map((team, index) => (
                          <tr key={index} className="border-b border-border last:border-b-0 hover-elevate">
                            <td className="p-3 text-muted-foreground">#{index + 1}</td>
                            <td className="p-3 font-bold">
                              <Link 
                                href={`/analytics-9k7m4x2p8q6n3j5r1v0c8z/team/${encodeURIComponent(team.teamName)}`}
                                className="hover:text-primary transition-colors"
                                data-testid={`link-team-${team.teamName}`}
                              >
                                {team.teamName}
                              </Link>
                            </td>
                            <td className="p-3 text-center">{team.league}</td>
                            <td className={`p-3 text-center font-bold ${
                              team.netStrength > 0 ? 'text-green-500' : team.netStrength < 0 ? 'text-red-500' : 'text-muted-foreground'
                            }`}>
                              {team.netStrength > 0 ? '+' : ''}{team.netStrength.toFixed(1)}
                            </td>
                            <td className="p-3 text-center font-bold text-blue-500">{team.confidence}%</td>
                            <td className="p-3 text-center text-muted-foreground">{team.sampleSize}</td>
                            <td className="p-3 text-center text-yellow-500 font-bold">{team.edgeScore}%</td>
                            <td className="p-3 text-center">
                              <span className={`px-3 py-1 rounded-none border-2 font-bold text-xs ${
                                team.signal.includes('BACK') 
                                  ? 'border-green-500 text-green-500 bg-green-500/10' 
                                  : team.signal.includes('FADE')
                                  ? 'border-red-500 text-red-500 bg-red-500/10'
                                  : 'border-muted text-muted-foreground'
                              }`}>
                                {team.signal}
                              </span>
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
                
                const winner = teamAData.netStrength > teamBData.netStrength ? teamA : 
                               teamBData.netStrength > teamAData.netStrength ? teamB : 
                               'TIE';
                const edgeDiff = Math.abs(teamAData.edgeScore - teamBData.edgeScore);
                
                return (
                  <div className="border-2 border-foreground rounded-none p-4 bg-muted/10">
                    <div className="text-center mb-4">
                      <div className="text-xs text-muted-foreground font-mono mb-1">BETTING EDGE</div>
                      <div className={`text-3xl font-mono font-bold ${
                        winner === teamA ? 'text-green-500' : 
                        winner === teamB ? 'text-green-500' : 
                        'text-yellow-500'
                      }`}>
                        {winner === 'TIE' ? 'NO CLEAR EDGE' : `BACK ${winner}`}
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4 font-mono text-sm">
                      <div className="text-center p-3 border-2 border-foreground rounded-none">
                        <div className="font-bold mb-2">{teamA}</div>
                        <div className="text-xs text-muted-foreground mb-1">NET STRENGTH</div>
                        <div className={`text-2xl font-bold ${teamAData.netStrength > 0 ? 'text-green-500' : 'text-red-500'}`}>
                          {teamAData.netStrength > 0 ? '+' : ''}{teamAData.netStrength}
                        </div>
                        <div className="text-xs text-muted-foreground mt-2">EDGE SCORE</div>
                        <div className="text-xl text-yellow-500 font-bold">{teamAData.edgeScore}%</div>
                        <div className="text-xs mt-2">
                          <span className="text-blue-500">{teamAData.confidence} CONF</span> / <span className="text-muted-foreground">{teamAData.sampleSize} TESTS</span>
                        </div>
                      </div>
                      
                      <div className="text-center p-3 border-2 border-foreground rounded-none">
                        <div className="font-bold mb-2">{teamB}</div>
                        <div className="text-xs text-muted-foreground mb-1">NET STRENGTH</div>
                        <div className={`text-2xl font-bold ${teamBData.netStrength > 0 ? 'text-green-500' : 'text-red-500'}`}>
                          {teamBData.netStrength > 0 ? '+' : ''}{teamBData.netStrength}
                        </div>
                        <div className="text-xs text-muted-foreground mt-2">EDGE SCORE</div>
                        <div className="text-xl text-yellow-500 font-bold">{teamBData.edgeScore}%</div>
                        <div className="text-xs mt-2">
                          <span className="text-blue-500">{teamBData.confidence} CONF</span> / <span className="text-muted-foreground">{teamBData.sampleSize} TESTS</span>
                        </div>
                      </div>
                    </div>
                    
                    <div className="text-center mt-4 p-3 border-t-2 border-foreground">
                      <div className="text-xs font-mono">
                        {winner === 'TIE' ? (
                          <span className="text-muted-foreground">Both teams have similar validated patterns. No statistical edge.</span>
                        ) : (
                          <span>
                            <span className="font-bold text-green-500">{winner}</span> has a{' '}
                            <span className="font-bold text-yellow-500">{edgeDiff}%</span> higher edge score{' '}
                            with <span className="font-bold">{Math.abs(teamAData.netStrength - teamBData.netStrength)}</span> more net validations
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

        {/* SECTION 4: BETTING EDGES */}
        <div>
          <div className="flex items-center gap-3 mb-4">
            <Target className="w-6 h-6" />
            <h2 className="text-2xl font-mono font-bold">BETTING EDGES</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
            <Card className="border-2 border-foreground rounded-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-xs font-mono text-muted-foreground">CURRENT STREAK</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-4xl font-mono font-bold">
                  {analytics.bettingEdges.currentStreak}
                </div>
                <div className="text-xs text-muted-foreground font-mono mt-1">
                  Best: {analytics.bettingEdges.bestStreak}
                </div>
              </CardContent>
            </Card>

            <Card className="border-2 border-foreground rounded-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-xs font-mono text-muted-foreground">BEST DAY</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-mono font-bold text-green-500">
                  {analytics.bettingEdges.bestDay}
                </div>
              </CardContent>
            </Card>

            <Card className="border-2 border-foreground rounded-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-xs font-mono text-muted-foreground">WORST DAY</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-mono font-bold text-red-500">
                  {analytics.bettingEdges.worstDay}
                </div>
              </CardContent>
            </Card>

            <Card className="border-2 border-foreground rounded-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-xs font-mono text-muted-foreground">BEST LEAGUE</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-mono font-bold text-green-500">
                  {analytics.bettingEdges.bestLeague}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="border-2 border-foreground rounded-none">
            <CardHeader>
              <CardTitle className="text-sm font-mono">Day of Week Analysis</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 font-mono text-sm">
                {analytics.bettingEdges.dayOfWeekData.map((day) => (
                  <div key={day.day} className="border-2 border-foreground rounded-none p-3 text-center">
                    <div className="font-bold mb-1">{day.day.substring(0, 3).toUpperCase()}</div>
                    <div className="text-2xl font-bold mb-1">{day.winRate}%</div>
                    <div className="text-xs text-muted-foreground">{day.record}</div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* SECTION 5: TRACK RECORD */}
        <div>
          <div className="flex items-center gap-3 mb-4">
            <Calendar className="w-6 h-6" />
            <h2 className="text-2xl font-mono font-bold">TRACK RECORD</h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Monthly Performance */}
            <Card className="border-2 border-foreground rounded-none">
              <CardHeader>
                <CardTitle className="text-sm font-mono">Monthly Breakdown</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="border-2 border-foreground rounded-none">
                  <div className="overflow-x-auto">
                    <table className="w-full font-mono text-xs">
                      <thead>
                        <tr className="border-b-2 border-foreground bg-muted/50">
                          <th className="p-2 text-left font-bold">MONTH</th>
                          <th className="p-2 text-center font-bold">RECORD</th>
                          <th className="p-2 text-center font-bold">WIN%</th>
                          <th className="p-2 text-right font-bold">UNITS</th>
                          <th className="p-2 text-right font-bold">ROI</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.monthlyPerformance.slice(0, 6).map((month) => (
                          <tr key={month.month} className="border-b border-border last:border-b-0">
                            <td className="p-2">{month.month}</td>
                            <td className="p-2 text-center">{month.wins}-{month.total - month.wins}</td>
                            <td className="p-2 text-center">{month.winRate}%</td>
                            <td className={`p-2 text-right font-bold ${parseFloat(month.units) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                              {parseFloat(month.units) >= 0 ? '+' : ''}{month.units}
                            </td>
                            <td className={`p-2 text-right font-bold ${parseFloat(month.roi) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                              {parseFloat(month.roi) >= 0 ? '+' : ''}{month.roi}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Recent Picks */}
            <Card className="border-2 border-foreground rounded-none">
              <CardHeader>
                <CardTitle className="text-sm font-mono">Last 10 Picks</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="border-2 border-foreground rounded-none">
                  <div className="overflow-x-auto">
                    <table className="w-full font-mono text-xs">
                      <thead>
                        <tr className="border-b-2 border-foreground bg-muted/50">
                          <th className="p-2 text-left font-bold">DATE</th>
                          <th className="p-2 text-center font-bold">LEAGUE</th>
                          <th className="p-2 text-center font-bold">CONF%</th>
                          <th className="p-2 text-center font-bold">RESULT</th>
                          <th className="p-2 text-right font-bold">UNITS</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.recentPicks.map((pick, idx) => (
                          <tr key={idx} className="border-b border-border last:border-b-0">
                            <td className="p-2">{pick.date}</td>
                            <td className="p-2 text-center">{pick.league}</td>
                            <td className="p-2 text-center">{pick.confidence}%</td>
                            <td className="p-2 text-center">
                              <span className={pick.result === 'W' ? 'text-green-500 font-bold' : 'text-red-500 font-bold'}>
                                {pick.result}
                              </span>
                            </td>
                            <td className={`p-2 text-right font-bold ${pick.units.startsWith('+') ? 'text-green-500' : 'text-red-500'}`}>
                              {pick.units}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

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
