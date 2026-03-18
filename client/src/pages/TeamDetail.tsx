import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { ArrowLeft, TrendingUp, TrendingDown, Target, Award, Activity, Calendar, Users, AlertTriangle, Shield } from "lucide-react";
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
  rank?: number;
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
  // Parse teamName from pathname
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
                        #{eloData.rank}
                      </div>
                      <div className="text-xs text-muted-foreground font-mono mt-1">
                        of {eloData.totalTeams} Teams
                      </div>
                    </div>

                    <div className="text-center p-4 border-2 border-foreground rounded-none">
                      <div className="text-xs text-muted-foreground font-mono mb-1">7-DAY CHANGE</div>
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
                            {/* Importance Rating Badge */}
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

        {/* Team Memories */}
        <div>
          <div className="flex items-center gap-3 mb-4">
            <Activity className="w-6 h-6" />
            <h2 className="text-xl sm:text-2xl font-mono font-bold">VALIDATED PATTERNS</h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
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
