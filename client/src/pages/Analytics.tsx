import { useQuery, useMutation } from "@tanstack/react-query";
import { Brain, Calendar, RefreshCw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { Link } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface AnalyticsData {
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
  dailyPerformance: Array<{
    date: string;
    wins: number;
    losses: number;
    winRate: string;
    units: string;
    roi: string;
  }>;
}

export default function Analytics() {
  const [teamA, setTeamA] = useState<string>("");
  const [teamB, setTeamB] = useState<string>("");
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
    <div className="min-h-screen bg-background p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="border-2 border-foreground rounded-none p-6 bg-background">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-4">
              <Brain className="w-8 h-8" />
              <h1 className="text-3xl font-mono font-bold" data-testid="text-page-title">
                ANALYTICS DASHBOARD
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

        {/* TEAM POWER RANKINGS */}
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

        {/* TRACK RECORD - DAILY PERFORMANCE */}
        <div>
          <div className="flex items-center gap-3 mb-4">
            <Calendar className="w-6 h-6" />
            <h2 className="text-2xl font-mono font-bold">TRACK RECORD - DAILY PERFORMANCE</h2>
          </div>

          <Card className="border-2 border-foreground rounded-none">
            <CardHeader>
              <CardTitle className="text-sm font-mono">How The Machine Performs Each Day</CardTitle>
              <p className="text-xs text-muted-foreground font-mono mt-2">
                Recent daily prediction performance showing win rate, units, and ROI per day
              </p>
            </CardHeader>
            <CardContent>
              {analytics.dailyPerformance.length === 0 ? (
                <div className="text-center p-8 text-muted-foreground font-mono">
                  No daily performance data yet - waiting for graded matches
                </div>
              ) : (
                <div className="border-2 border-foreground rounded-none max-h-[600px] overflow-y-auto">
                  <div className="overflow-x-auto">
                    <table className="w-full font-mono text-xs">
                      <thead>
                        <tr className="border-b-2 border-foreground bg-muted/50">
                          <th className="p-3 text-left font-bold">DATE</th>
                          <th className="p-3 text-center font-bold">RECORD</th>
                          <th className="p-3 text-center font-bold">WIN%</th>
                          <th className="p-3 text-right font-bold">UNITS</th>
                          <th className="p-3 text-right font-bold">ROI</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.dailyPerformance.map((day, index) => (
                          <tr key={index} className="border-b border-border last:border-b-0 hover-elevate" data-testid={`row-daily-${day.date}`}>
                            <td className="p-3">{day.date}</td>
                            <td className="p-3 text-center font-bold">{day.wins}-{day.losses}</td>
                            <td className="p-3 text-center">
                              <span className={`font-bold ${parseFloat(day.winRate) >= 50 ? 'text-green-500' : 'text-red-500'}`}>
                                {day.winRate}%
                              </span>
                            </td>
                            <td className={`p-3 text-right font-bold ${parseFloat(day.units) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                              {parseFloat(day.units) >= 0 ? '+' : ''}{day.units}U
                            </td>
                            <td className={`p-3 text-right font-bold ${parseFloat(day.roi) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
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
