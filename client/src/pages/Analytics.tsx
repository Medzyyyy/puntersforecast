import { useQuery } from "@tanstack/react-query";
import { TrendingUp, Users, Trophy, Target, BarChart3 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { format } from "date-fns";

interface AnalyticsData {
  machine: {
    overallWinRate: string;
    currentStreak: number;
    bestStreak: number;
    totalPredictions: number;
    totalGraded: number;
    totalCorrect: number;
    nbaStats: {
      total: number;
      correct: number;
      winRate: string;
    };
    eplStats: {
      total: number;
      correct: number;
      winRate: string;
    };
  };
  users: {
    total: number;
    active: number;
    totalPicks: number;
    correctPicks: number;
    userAccuracy: string;
  };
  competition: {
    currentWeekLeader: {
      username: string;
      stars: number;
      rank: string;
    } | null;
    weekStartDate: string;
    totalWeeks: number;
    totalPrizesAwarded: number;
    winners: Array<{
      week: string;
      username: string;
      stars: number;
      prizeAmount: number;
    }>;
  };
}

export default function Analytics() {
  const { data: analytics, isLoading } = useQuery<AnalyticsData>({
    queryKey: ['/api/analytics'],
  });

  if (isLoading) {
    return (
      <div className="container mx-auto py-8 px-4 max-w-6xl">
        <div className="p-8 text-center text-muted-foreground" data-testid="text-loading">
          Loading analytics...
        </div>
      </div>
    );
  }

  if (!analytics) {
    return (
      <div className="container mx-auto py-8 px-4 max-w-6xl">
        <div className="p-8 text-center text-muted-foreground">
          Failed to load analytics
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8 px-4 max-w-6xl">
      <div className="mb-6">
        <h1 className="text-3xl font-mono font-bold mb-2 flex items-center gap-3" data-testid="text-page-title">
          <BarChart3 className="w-8 h-8" />
          Platform Analytics
        </h1>
        <p className="text-muted-foreground font-mono text-sm">
          Internal metrics and performance data
        </p>
      </div>

      <div className="space-y-6">
        {/* Machine Performance */}
        <div>
          <div className="flex items-center gap-2 mb-4">
            <Target className="w-5 h-5 text-primary" />
            <h2 className="text-xl font-mono font-bold">Machine Performance</h2>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
            <Card data-testid="card-machine-winrate">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">Overall Win Rate</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-mono font-bold">{analytics.machine.overallWinRate}%</div>
                <div className="text-xs text-muted-foreground font-mono mt-1">
                  {analytics.machine.totalCorrect}/{analytics.machine.totalGraded} graded
                </div>
              </CardContent>
            </Card>

            <Card data-testid="card-machine-streak">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">Current Streak</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-mono font-bold">{analytics.machine.currentStreak}</div>
                <div className="text-xs text-muted-foreground font-mono mt-1">
                  Best: {analytics.machine.bestStreak}
                </div>
              </CardContent>
            </Card>

            <Card data-testid="card-machine-total">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">Total Predictions</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-mono font-bold">{analytics.machine.totalPredictions}</div>
                <div className="text-xs text-muted-foreground font-mono mt-1">
                  {analytics.machine.totalGraded} graded
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-mono">NBA Performance</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 font-mono text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Win Rate:</span>
                  <span className="font-bold">{analytics.machine.nbaStats.winRate}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Correct:</span>
                  <span>{analytics.machine.nbaStats.correct}/{analytics.machine.nbaStats.total}</span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-mono">EPL Performance</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 font-mono text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Win Rate:</span>
                  <span className="font-bold">{analytics.machine.eplStats.winRate}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Correct:</span>
                  <span>{analytics.machine.eplStats.correct}/{analytics.machine.eplStats.total}</span>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* User Engagement */}
        <div>
          <div className="flex items-center gap-2 mb-4">
            <Users className="w-5 h-5 text-primary" />
            <h2 className="text-xl font-mono font-bold">User Engagement</h2>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card data-testid="card-total-users">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">Total Users</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-mono font-bold">{analytics.users.total}</div>
                <div className="text-xs text-muted-foreground font-mono mt-1">
                  {analytics.users.active} active
                </div>
              </CardContent>
            </Card>

            <Card data-testid="card-total-picks">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">Total Picks</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-mono font-bold">{analytics.users.totalPicks.toLocaleString()}</div>
                <div className="text-xs text-muted-foreground font-mono mt-1">
                  {analytics.users.correctPicks.toLocaleString()} correct
                </div>
              </CardContent>
            </Card>

            <Card data-testid="card-user-accuracy">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">User Accuracy</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-mono font-bold">{analytics.users.userAccuracy}%</div>
                <div className="text-xs text-muted-foreground font-mono mt-1">
                  avg across all users
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Competition Stats */}
        <div>
          <div className="flex items-center gap-2 mb-4">
            <Trophy className="w-5 h-5 text-yellow-500" />
            <h2 className="text-xl font-mono font-bold">Competition Stats</h2>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">Current Leader</CardTitle>
              </CardHeader>
              <CardContent>
                {analytics.competition.currentWeekLeader ? (
                  <>
                    <div className="text-2xl font-mono font-bold truncate">
                      {analytics.competition.currentWeekLeader.username}
                    </div>
                    <div className="text-xs text-muted-foreground font-mono mt-1">
                      {analytics.competition.currentWeekLeader.stars} stars • {analytics.competition.currentWeekLeader.rank}
                    </div>
                  </>
                ) : (
                  <div className="text-muted-foreground font-mono">No leader yet</div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">Total Weeks</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-mono font-bold">{analytics.competition.totalWeeks}</div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">Prizes Awarded</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-mono font-bold text-green-500">
                  ${analytics.competition.totalPrizesAwarded.toFixed(2)}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Winners Table */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-mono">Weekly Winners History</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="border border-border">
                <div className="overflow-x-auto">
                  <table className="w-full font-mono text-sm">
                    <thead>
                      <tr className="border-b border-border bg-card">
                        <th className="p-3 text-left font-bold">Week Ending</th>
                        <th className="p-3 text-left font-bold">Winner</th>
                        <th className="p-3 text-right font-bold">Stars</th>
                        <th className="p-3 text-right font-bold">Prize</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.competition.winners.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="p-6 text-center text-muted-foreground">
                            No winners yet
                          </td>
                        </tr>
                      ) : (
                        analytics.competition.winners.map((winner, idx) => (
                          <tr key={idx} className="border-b border-border last:border-b-0 hover-elevate">
                            <td className="p-3">{format(new Date(winner.week), 'MMM d, yyyy')}</td>
                            <td className="p-3 font-bold">{winner.username}</td>
                            <td className="p-3 text-right text-yellow-500">{winner.stars}★</td>
                            <td className="p-3 text-right text-green-500 font-bold">
                              ${winner.prizeAmount.toFixed(2)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
