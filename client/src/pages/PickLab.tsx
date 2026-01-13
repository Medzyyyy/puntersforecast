import { useQuery } from "@tanstack/react-query";
import { DollarSign, TrendingUp, TrendingDown, Target, Trophy, Activity, Clock, Check, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { RankTag } from "@/components/RankTag";
import { format } from "date-fns";

interface PickLabData {
  user: {
    id: string;
    username: string;
    rank: string;
    stars: number;
    currentStreak: number;
    bestStreak: number;
  };
  stats: {
    totalPicks: number;
    correctPicks: number;
    winRate: string;
    winsVsMachine: number;
    currentStreak: number;
    streakType: 'win' | 'loss' | null;
    bestStreak: number;
  };
  bankroll: {
    starting: number;
    current: number;
    peak: number;
    profit: number;
    roi: string;
  };
  comparison: {
    userWinRate: string;
    aiWinRate: string;
    userAhead: boolean;
    difference: string;
  };
  sportBreakdown: Array<{
    sport: string;
    total: number;
    correct: number;
    winRate: string;
  }>;
  pendingPicks: Array<{
    id: string;
    matchId: string;
    choice: string;
    sport: string;
    league: string;
    matchup: string;
    startTime: string;
    machinePick: string;
    confidence: number;
    status: string;
  }>;
  recentPicks: Array<{
    id: string;
    matchId: string;
    choice: string;
    sport: string;
    league: string;
    matchup: string;
    machinePick: string;
    confidence: number;
    scoreHome: number;
    scoreAway: number;
    isMachineCorrect: boolean;
    userWasCorrect: boolean;
    gradedAt: string;
  }>;
}

interface LeaderboardEntry {
  position: number;
  userId: string;
  username: string;
  rank: string;
  totalPicks: number;
  correctPicks: number;
  winRate: string;
  winsVsMachine: number;
}

export default function PickLab() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const { data: pickLab, isLoading } = useQuery<PickLabData>({
    queryKey: ['/api/pick-lab'],
    enabled: isAuthenticated,
  });

  const { data: leaderboard } = useQuery<LeaderboardEntry[]>({
    queryKey: ['/api/pick-lab/leaderboard'],
  });

  if (authLoading) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-7xl mx-auto">
          <div className="p-8 text-center font-mono text-muted-foreground" data-testid="text-loading">
            LOADING...
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-4xl mx-auto space-y-6">
          <div className="border-2 border-foreground p-6 rounded-none bg-background">
            <h1 className="text-2xl font-mono font-bold mb-2" data-testid="text-title">
              PICK LAB
            </h1>
            <p className="text-sm font-mono text-muted-foreground">
              TRACK YOUR PREDICTION PERFORMANCE VS THE AI
            </p>
          </div>
          
          <Card className="rounded-none border-2 border-foreground">
            <CardContent className="p-8 text-center">
              <div className="text-muted-foreground font-mono mb-4">
                SIGN IN TO TRACK YOUR PICKS
              </div>
              <p className="text-sm text-muted-foreground font-mono">
                Make predictions on upcoming matches and see how you stack up against The Machine.
              </p>
            </CardContent>
          </Card>

          {leaderboard && leaderboard.length > 0 && (
            <Card className="rounded-none border-2 border-foreground" data-testid="card-leaderboard">
              <CardHeader>
                <CardTitle className="font-mono font-bold flex items-center gap-2">
                  <Trophy className="h-5 w-5" />
                  TOP PREDICTORS
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2 font-mono text-sm">
                  {leaderboard.slice(0, 10).map((entry) => (
                    <div key={entry.userId} className="flex justify-between items-center p-2 border border-foreground/30 rounded-none" data-testid={`row-leaderboard-${entry.position}`}>
                      <div className="flex items-center gap-3">
                        <span className="text-muted-foreground w-6">#{entry.position}</span>
                        <Link href={`/profile/${entry.userId}`} className="hover:underline">
                          {entry.username}
                        </Link>
                        <RankTag rank={entry.rank} />
                      </div>
                      <div className="flex items-center gap-4">
                        <span className="text-muted-foreground">{entry.totalPicks} picks</span>
                        <span className="font-bold">{entry.winRate}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-7xl mx-auto">
          <div className="p-8 text-center font-mono text-muted-foreground" data-testid="text-loading">
            LOADING PICK LAB...
          </div>
        </div>
      </div>
    );
  }

  if (!pickLab) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-7xl mx-auto">
          <div className="p-8 text-center font-mono text-muted-foreground">
            NO PICK DATA AVAILABLE
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-3 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6">
        <div className="border-2 border-foreground p-4 sm:p-6 rounded-none bg-background">
          <h1 className="text-xl sm:text-2xl font-mono font-bold mb-2" data-testid="text-title">
            PICK LAB
          </h1>
          <p className="text-xs sm:text-sm font-mono text-muted-foreground">
            YOUR PREDICTION PERFORMANCE VS THE MACHINE
          </p>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          <Card className="rounded-none border-2 border-foreground" data-testid="card-bankroll">
            <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 pb-2">
              <CardTitle className="text-xs sm:text-sm font-mono font-bold">BANKROLL</CardTitle>
              <DollarSign className="h-4 w-4" />
            </CardHeader>
            <CardContent>
              <div className="text-lg sm:text-2xl font-mono font-bold" data-testid="text-bankroll">
                ${pickLab.bankroll.current}
              </div>
              <p className={`text-xs font-mono ${pickLab.bankroll.profit >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                {pickLab.bankroll.profit >= 0 ? '+' : ''}{pickLab.bankroll.profit}
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-none border-2 border-foreground" data-testid="card-record">
            <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 pb-2">
              <CardTitle className="text-xs sm:text-sm font-mono font-bold">RECORD</CardTitle>
              <Target className="h-4 w-4" />
            </CardHeader>
            <CardContent>
              <div className="text-lg sm:text-2xl font-mono font-bold" data-testid="text-record">
                {pickLab.stats.correctPicks}W-{pickLab.stats.totalPicks - pickLab.stats.correctPicks}L
              </div>
              <p className="text-xs font-mono text-muted-foreground">
                {pickLab.stats.winRate}% win rate
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-none border-2 border-foreground" data-testid="card-roi">
            <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 pb-2">
              <CardTitle className="text-xs sm:text-sm font-mono font-bold">ROI</CardTitle>
              <TrendingUp className="h-4 w-4" />
            </CardHeader>
            <CardContent>
              <div className={`text-lg sm:text-2xl font-mono font-bold ${parseFloat(pickLab.bankroll.roi) >= 0 ? '' : 'text-red-500'}`} data-testid="text-roi">
                {parseFloat(pickLab.bankroll.roi) >= 0 ? '+' : ''}{pickLab.bankroll.roi}%
              </div>
              <p className="text-xs font-mono text-muted-foreground">
                lifetime
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-none border-2 border-foreground" data-testid="card-streak">
            <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 pb-2">
              <CardTitle className="text-xs sm:text-sm font-mono font-bold">STREAK</CardTitle>
              <Activity className="h-4 w-4" />
            </CardHeader>
            <CardContent>
              <div className="text-lg sm:text-2xl font-mono font-bold flex items-center gap-1" data-testid="text-streak">
                {pickLab.stats.currentStreak}
              </div>
              <p className="text-xs font-mono text-muted-foreground">
                {pickLab.stats.streakType === 'win' ? 'winning' : pickLab.stats.streakType === 'loss' ? 'losing' : 'none'} | best: {pickLab.stats.bestStreak}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* You vs AI Comparison */}
        <Card className="rounded-none border-2 border-foreground" data-testid="card-comparison">
          <CardHeader>
            <CardTitle className="font-mono font-bold">YOU VS THE MACHINE</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between font-mono">
              <div className="text-center flex-1">
                <div className="text-2xl sm:text-4xl font-bold">{pickLab.comparison.userWinRate}%</div>
                <div className="text-xs text-muted-foreground mt-1">YOUR WIN RATE</div>
              </div>
              <div className="text-center px-4">
                <div className={`text-lg font-bold ${pickLab.comparison.userAhead ? 'text-green-500' : 'text-red-500'}`}>
                  {pickLab.comparison.userAhead ? (
                    <TrendingUp className="h-8 w-8 mx-auto" />
                  ) : (
                    <TrendingDown className="h-8 w-8 mx-auto" />
                  )}
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  {pickLab.comparison.difference}% {pickLab.comparison.userAhead ? 'AHEAD' : 'BEHIND'}
                </div>
              </div>
              <div className="text-center flex-1">
                <div className="text-2xl sm:text-4xl font-bold">{pickLab.comparison.aiWinRate}%</div>
                <div className="text-xs text-muted-foreground mt-1">AI WIN RATE</div>
              </div>
            </div>
            <div className="mt-4 pt-4 border-t border-foreground/20 text-center">
              <span className="font-mono text-sm text-muted-foreground">
                Machine Slayer Count: <span className="text-foreground font-bold">{pickLab.stats.winsVsMachine}</span>
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Sport Breakdown */}
        {pickLab.sportBreakdown.length > 0 && (
          <Card className="rounded-none border-2 border-foreground" data-testid="card-sports">
            <CardHeader>
              <CardTitle className="font-mono font-bold">SPORT BREAKDOWN</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                {pickLab.sportBreakdown.map(sport => (
                  <div key={sport.sport} className="p-3 border border-foreground rounded-none text-center" data-testid={`sport-${sport.sport}`}>
                    <div className="text-xs text-muted-foreground mb-1">{sport.sport}</div>
                    <div className="text-xl font-bold">{sport.winRate}%</div>
                    <div className="text-xs text-muted-foreground">{sport.correct}/{sport.total}</div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Pending Picks */}
        {pickLab.pendingPicks.length > 0 && (
          <Card className="rounded-none border-2 border-yellow-500" data-testid="card-pending">
            <CardHeader>
              <CardTitle className="font-mono font-bold flex items-center gap-2">
                <Clock className="h-5 w-5 text-yellow-500" />
                PENDING PICKS ({pickLab.pendingPicks.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2 font-mono text-sm">
                {pickLab.pendingPicks.map((pick) => (
                  <div
                    key={pick.id}
                    className="flex justify-between items-center p-3 border border-foreground/30 rounded-none"
                    data-testid={`row-pending-${pick.id}`}
                  >
                    <div className="flex-1">
                      <div className="text-xs text-muted-foreground mb-1">{pick.league}</div>
                      <div className="font-bold">{pick.matchup}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`px-2 py-1 text-xs ${pick.choice === 'AGREE' ? 'bg-green-500/20 text-green-500' : 'bg-red-500/20 text-red-500'}`}>
                        {pick.choice}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {format(new Date(pick.startTime), 'MMM d, h:mm a')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Recent Picks */}
        <Card className="rounded-none border-2 border-foreground" data-testid="card-recent">
          <CardHeader>
            <CardTitle className="font-mono font-bold">RECENT PICKS</CardTitle>
          </CardHeader>
          <CardContent>
            {pickLab.recentPicks.length === 0 ? (
              <div className="p-8 text-center font-mono text-muted-foreground">
                NO GRADED PICKS YET
              </div>
            ) : (
              <div className="space-y-2 font-mono text-sm">
                {pickLab.recentPicks.map((pick) => (
                  <div
                    key={pick.id}
                    className={`flex justify-between items-center p-3 border rounded-none ${
                      pick.userWasCorrect ? 'border-green-500/50 bg-green-500/5' : 'border-red-500/50 bg-red-500/5'
                    }`}
                    data-testid={`row-pick-${pick.id}`}
                  >
                    <div className="flex-1">
                      <div className="text-xs text-muted-foreground mb-1">{pick.league}</div>
                      <div className="font-bold">{pick.matchup}</div>
                      <div className="text-xs text-muted-foreground mt-1">
                        Final: {pick.scoreAway} - {pick.scoreHome}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <span className={`px-2 py-1 text-xs ${pick.choice === 'AGREE' ? 'bg-green-500/20 text-green-500' : 'bg-red-500/20 text-red-500'}`}>
                          {pick.choice}
                        </span>
                        <div className="text-xs text-muted-foreground mt-1">
                          AI: {pick.isMachineCorrect ? 'Correct' : 'Wrong'}
                        </div>
                      </div>
                      <div className={`flex items-center gap-1 ${pick.userWasCorrect ? 'text-green-500' : 'text-red-500'}`}>
                        {pick.userWasCorrect ? <Check className="h-5 w-5" /> : <X className="h-5 w-5" />}
                        <span className="font-bold">
                          {pick.choice === 'AGREE' 
                            ? (pick.userWasCorrect ? '+$20' : '-$20')
                            : (pick.userWasCorrect ? '+$40' : '-$20')
                          }
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Leaderboard */}
        {leaderboard && leaderboard.length > 0 && (
          <Card className="rounded-none border-2 border-foreground" data-testid="card-leaderboard">
            <CardHeader>
              <CardTitle className="font-mono font-bold flex items-center gap-2">
                <Trophy className="h-5 w-5" />
                ACCURACY LEADERBOARD
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2 font-mono text-sm">
                {leaderboard.slice(0, 20).map((entry) => (
                  <div 
                    key={entry.userId} 
                    className={`flex justify-between items-center p-2 border rounded-none ${
                      entry.userId === pickLab.user.id ? 'border-foreground bg-foreground/10' : 'border-foreground/30'
                    }`}
                    data-testid={`row-leaderboard-${entry.position}`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-muted-foreground w-6">#{entry.position}</span>
                      <Link href={`/profile/${entry.userId}`} className="hover:underline">
                        {entry.username}
                      </Link>
                      <RankTag rank={entry.rank} />
                      {entry.userId === pickLab.user.id && (
                        <span className="text-xs text-muted-foreground">(you)</span>
                      )}
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="text-muted-foreground">{entry.totalPicks} picks</span>
                      <span className="font-bold">{entry.winRate}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Footer */}
        <div className="border border-foreground/50 p-4 text-xs font-mono text-muted-foreground">
          <div>Simulated $1,000 bankroll | $20 flat stake | AGREE: +$20 win/-$20 loss | DISAGREE: +$40 win/-$20 loss</div>
          <div className="mt-1">Minimum 10 picks required for leaderboard | Win rate calculated on graded picks only</div>
        </div>
      </div>
    </div>
  );
}
