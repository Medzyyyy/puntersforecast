import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { ArrowLeft, TrendingUp, TrendingDown, Target, Award, Activity, Calendar } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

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

export default function TeamDetail() {
  // Parse teamName from pathname manually since we're using hidden page pattern
  const [location] = useLocation();
  const teamName = decodeURIComponent(
    location.split('/analytics-9k7m4x2p8q6n3j5r1v0c8z/team/')[1] || ''
  );

  const { data: teamData, isLoading } = useQuery<TeamDetailData>({
    queryKey: ['/api/analytics/team', teamName],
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

  const strengthMemories = memories.filter(m => m.type === 'strength');
  const weaknessMemories = memories.filter(m => m.type === 'weakness');

  return (
    <div className="min-h-screen bg-background p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <Link href="/analytics-9k7m4x2p8q6n3j5r1v0c8z">
            <Button variant="ghost" className="font-mono" data-testid="button-back">
              <ArrowLeft className="w-4 h-4 mr-2" />
              BACK TO ANALYTICS
            </Button>
          </Link>
        </div>

        {/* Team Header Card */}
        <Card className="border-2 border-foreground rounded-none">
          <CardHeader>
            <div className="flex items-center justify-between flex-wrap gap-4">
              <div>
                <CardTitle className="text-3xl font-mono font-bold" data-testid="text-team-name">
                  {team.name}
                </CardTitle>
                <p className="text-sm text-muted-foreground font-mono mt-1" data-testid="text-team-league">
                  {team.league}
                </p>
              </div>
            </div>
          </CardHeader>
        </Card>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* Scoring Breakdown */}
        <div>
          <div className="flex items-center gap-3 mb-4">
            <Target className="w-6 h-6" />
            <h2 className="text-2xl font-mono font-bold">WEIGHTED SCORING BREAKDOWN</h2>
          </div>

          <Card className="border-2 border-foreground rounded-none">
            <CardContent className="p-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="text-center p-4 border-2 border-foreground rounded-none">
                  <div className="text-xs text-muted-foreground font-mono mb-1">RAW NET</div>
                  <div className={`text-3xl font-mono font-bold ${
                    scoringBreakdown.rawNetStrength > 0 ? 'text-green-500' : 
                    scoringBreakdown.rawNetStrength < 0 ? 'text-red-500' : 'text-muted-foreground'
                  }`} data-testid="text-raw-net">
                    {scoringBreakdown.rawNetStrength > 0 ? '+' : ''}{scoringBreakdown.rawNetStrength}
                  </div>
                  <div className="text-xs text-muted-foreground font-mono mt-1">
                    Simple Count
                  </div>
                </div>

                <div className="text-center p-4 border-2 border-foreground rounded-none bg-accent/10">
                  <div className="text-xs text-muted-foreground font-mono mb-1">WEIGHTED NET</div>
                  <div className={`text-3xl font-mono font-bold ${
                    parseFloat(scoringBreakdown.weightedNetStrength) > 0 ? 'text-green-500' : 
                    parseFloat(scoringBreakdown.weightedNetStrength) < 0 ? 'text-red-500' : 'text-muted-foreground'
                  }`} data-testid="text-weighted-net">
                    {parseFloat(scoringBreakdown.weightedNetStrength) > 0 ? '+' : ''}{scoringBreakdown.weightedNetStrength}
                  </div>
                  <div className="text-xs text-muted-foreground font-mono mt-1">
                    Recency Adjusted
                  </div>
                </div>

                <div className="text-center p-4 border-2 border-foreground rounded-none">
                  <div className="text-xs text-muted-foreground font-mono mb-1">CONFIDENCE</div>
                  <div className="text-3xl font-mono font-bold text-blue-500" data-testid="text-confidence">
                    {scoringBreakdown.avgConfidence}%
                  </div>
                  <div className="text-xs text-muted-foreground font-mono mt-1">
                    {scoringBreakdown.totalSampleSize} Tests
                  </div>
                </div>
              </div>

              <div className="mt-6 p-4 bg-muted/20 border-2 border-muted rounded-none">
                <p className="text-xs font-mono text-muted-foreground leading-relaxed">
                  <strong>How Weighted Scoring Works:</strong> The system applies exponential recency decay (e^(-days/30)), 
                  opponent strength multipliers (0.5x to 2.0x based on ranking), and sample size adjustments. 
                  Recent validations against strong opponents count significantly more than older patterns against weak teams.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* ASCII Divider */}
        <div className="font-mono text-muted-foreground text-xs">
          ═══════════════════════════════════════════════════════════════════════
        </div>

        {/* Team Memories */}
        <div>
          <div className="flex items-center gap-3 mb-4">
            <Activity className="w-6 h-6" />
            <h2 className="text-2xl font-mono font-bold">VALIDATED PATTERNS</h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Strengths */}
            <Card className="border-2 border-green-500 rounded-none">
              <CardHeader>
                <CardTitle className="text-lg font-mono flex items-center gap-2">
                  <TrendingUp className="w-5 h-5 text-green-500" />
                  STRENGTHS ({strengthMemories.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 max-h-[600px] overflow-y-auto">
                {strengthMemories.length === 0 ? (
                  <div className="text-center p-8 text-muted-foreground font-mono text-sm">
                    No validated strengths yet
                  </div>
                ) : (
                  strengthMemories.map((memory) => (
                    <div 
                      key={memory.id} 
                      className="p-3 border-2 border-foreground rounded-none hover-elevate"
                      data-testid={`memory-strength-${memory.id}`}
                    >
                      <div className="flex justify-between items-start gap-2 mb-2">
                        <p className="text-sm font-mono flex-1">{memory.insight}</p>
                        <div className="text-xs font-mono font-bold text-green-500 whitespace-nowrap">
                          {memory.confidenceScore}%
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 text-xs font-mono text-muted-foreground">
                        <span className="text-green-500">✓ {memory.timesValidated}</span>
                        <span className="text-red-500">✗ {memory.timesInvalidated}</span>
                        <span>•</span>
                        <span>OPP STR: {memory.avgOpponentStrength}</span>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {/* Weaknesses */}
            <Card className="border-2 border-red-500 rounded-none">
              <CardHeader>
                <CardTitle className="text-lg font-mono flex items-center gap-2">
                  <TrendingDown className="w-5 h-5 text-red-500" />
                  WEAKNESSES ({weaknessMemories.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 max-h-[600px] overflow-y-auto">
                {weaknessMemories.length === 0 ? (
                  <div className="text-center p-8 text-muted-foreground font-mono text-sm">
                    No validated weaknesses yet
                  </div>
                ) : (
                  weaknessMemories.map((memory) => (
                    <div 
                      key={memory.id} 
                      className="p-3 border-2 border-foreground rounded-none hover-elevate"
                      data-testid={`memory-weakness-${memory.id}`}
                    >
                      <div className="flex justify-between items-start gap-2 mb-2">
                        <p className="text-sm font-mono flex-1">{memory.insight}</p>
                        <div className="text-xs font-mono font-bold text-red-500 whitespace-nowrap">
                          {memory.confidenceScore}%
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 text-xs font-mono text-muted-foreground">
                        <span className="text-green-500">✓ {memory.timesValidated}</span>
                        <span className="text-red-500">✗ {memory.timesInvalidated}</span>
                        <span>•</span>
                        <span>OPP STR: {memory.avgOpponentStrength}</span>
                      </div>
                    </div>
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
            <h2 className="text-2xl font-mono font-bold">RECENT GRADED MATCHES</h2>
          </div>

          <Card className="border-2 border-foreground rounded-none">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full font-mono text-sm">
                  <thead>
                    <tr className="border-b-2 border-foreground bg-muted/50">
                      <th className="p-3 text-left font-bold">DATE</th>
                      <th className="p-3 text-left font-bold">MATCHUP</th>
                      <th className="p-3 text-center font-bold">SCORE</th>
                      <th className="p-3 text-center font-bold">MACHINE PICK</th>
                      <th className="p-3 text-center font-bold">RESULT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentMatches.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-muted-foreground">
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
                            <td className="p-3 text-center text-xs">{predictedTeam}</td>
                            <td className="p-3 text-center">
                              <span className={`px-3 py-1 rounded-none border-2 font-bold text-xs ${
                                match.machineResult === 'CORRECT'
                                  ? 'border-green-500 text-green-500 bg-green-500/10'
                                  : 'border-red-500 text-red-500 bg-red-500/10'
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
