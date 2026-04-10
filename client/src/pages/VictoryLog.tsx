import { useQuery } from "@tanstack/react-query";
import { usePageMeta } from "@/hooks/usePageMeta";
import { Trophy, Calendar, Clock } from "lucide-react";
import { RankTag } from "@/components/RankTag";
import { format, differenceInDays, differenceInHours, differenceInMinutes } from "date-fns";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";

interface WeeklyWinner {
  id: string;
  weekStartDate: string;
  weekEndDate: string;
  userId: string;
  username: string;
  stars: number;
  rank: string;
  prizeAmount: number | null;
  createdAt: string;
  isPremium?: boolean;
}

interface MonthlyWinner {
  id: string;
  monthStartDate: string;
  monthEndDate: string;
  userId: string;
  username: string;
  stars: number;
  rank: string;
  prizeAmount: number | null;
  createdAt: string;
  isPremium?: boolean;
}

interface LeaderboardEntry {
  userId: string;
  username: string;
  rank: string;
  stars: number;
  isPremium?: boolean;
}

interface MonthlyCompetitionData {
  leaderboard: LeaderboardEntry[];
  metadata: {
    startDate: string;
    endDate: string;
    daysRemaining: number;
  };
}

export default function VictoryLog() {
  usePageMeta(
    "Victory Log",
    "The permanent record of monthly competition winners. Past champions and top predictors from every season.",
    "/victory-log"
  );
  const { user, isAuthenticated } = useAuth();

  const { data: weeklyWinners, isLoading: isLoadingWeekly } = useQuery<WeeklyWinner[]>({
    queryKey: ['/api/victory-log'],
  });

  const { data: monthlyWinners, isLoading: isLoadingMonthlyHistory } = useQuery<MonthlyWinner[]>({
    queryKey: ['/api/competitions/monthly/history'],
  });

  const { data: currentMonth, isLoading: isLoadingMonthly } = useQuery<MonthlyCompetitionData>({
    queryKey: ['/api/competitions/monthly/current'],
  });

  const [timeLeft, setTimeLeft] = useState<string>("");

  useEffect(() => {
    if (!currentMonth?.metadata?.endDate) return;

    const updateCountdown = () => {
      const now = new Date();
      const end = new Date(currentMonth.metadata.endDate);

      if (isNaN(end.getTime())) {
        setTimeLeft("--");
        return;
      }

      const days = differenceInDays(end, now);
      const hours = differenceInHours(end, now) % 24;
      const minutes = differenceInMinutes(end, now) % 60;

      if (days <= 0 && hours <= 0 && minutes <= 0) {
        setTimeLeft("Competition ending soon...");
      } else if (days > 0) {
        setTimeLeft(`${days}d ${hours}h remaining`);
      } else {
        setTimeLeft(`${hours}h ${minutes}m remaining`);
      }
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 60000);
    return () => clearInterval(interval);
  }, [currentMonth]);

  const currentWeeklyChampion = weeklyWinners && weeklyWinners.length > 0 ? weeklyWinners[weeklyWinners.length - 1] : null;
  const latestMonthlyWinner = monthlyWinners && monthlyWinners.length > 0 ? monthlyWinners[0] : null;
  const currentMonthlyLeader = currentMonth?.leaderboard?.[0];

  const currentUserId = (user as any)?.id || (user as any)?.claims?.sub;

  return (
    <div className="min-h-screen bg-background overflow-x-hidden">
      <div className="max-w-2xl mx-auto w-full">

        {/* Page header */}
        <div className="px-4 sm:px-6 pt-8 pb-6 border-b border-border">
          <div className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground mb-2">
            PUNTERSFORECAST · CHAMPIONS ARCHIVE
          </div>
          <h1 className="font-mono font-bold text-2xl sm:text-3xl leading-none tracking-tight" data-testid="text-page-title">
            VICTORY LOG
          </h1>
          <p className="font-mono text-[10px] tracking-widest text-muted-foreground mt-2">
            WEEKLY AND MONTHLY TROPHY WINNERS
          </p>
        </div>

        <div className="px-4 sm:px-6 py-8">
          <Tabs defaultValue="weekly" className="w-full">
            <TabsList className="w-full mb-6">
              <TabsTrigger value="weekly" className="flex-1 font-mono" data-testid="tab-weekly">
                WEEKLY
              </TabsTrigger>
              <TabsTrigger value="monthly" className="flex-1 font-mono" data-testid="tab-monthly">
                MONTHLY
              </TabsTrigger>
            </TabsList>

            {/* ── WEEKLY ── */}
            <TabsContent value="weekly">
              {isLoadingWeekly && (
                <div className="p-8 text-center font-mono text-xs text-muted-foreground" data-testid="text-loading-weekly">
                  LOADING...
                </div>
              )}

              {!isLoadingWeekly && (!weeklyWinners || weeklyWinners.length === 0) && (
                <div className="border border-border p-8 text-center space-y-2">
                  <Trophy className="w-6 h-6 text-muted-foreground/30 mx-auto" />
                  <p className="text-muted-foreground font-mono text-xs" data-testid="text-no-weekly-winners">
                    No weekly winners yet
                  </p>
                  <p className="text-muted-foreground/50 font-mono text-[10px]">
                    First winner recorded at end of current week
                  </p>
                </div>
              )}

              {!isLoadingWeekly && currentWeeklyChampion && (
                <div className="space-y-4">
                  {/* Current champion block */}
                  <div className="border border-border" data-testid="pedestal-champion">
                    <div className="px-4 py-2.5 border-b border-border">
                      <span className="font-mono text-[10px] tracking-widest text-muted-foreground">CURRENT CHAMPION</span>
                    </div>
                    <div className="px-4 py-4 flex items-center justify-between flex-wrap gap-3">
                      <div className="space-y-1">
                        <div className="font-mono font-bold text-lg" data-testid="text-champion-username">
                          {currentWeeklyChampion.username}
                        </div>
                        <RankTag rank={currentWeeklyChampion.rank} />
                      </div>
                      <div className="text-right space-y-1">
                        <div className="font-mono font-bold text-2xl tabular-nums" data-testid="text-champion-stars">
                          {currentWeeklyChampion.stars}
                        </div>
                        <div className="font-mono text-[10px] tracking-widest text-muted-foreground">STARS</div>
                      </div>
                    </div>
                    <div className="px-4 py-2.5 border-t border-border flex items-center justify-between">
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {format(new Date(currentWeeklyChampion.weekStartDate), 'MMM d')} — {format(new Date(currentWeeklyChampion.weekEndDate), 'MMM d')}
                      </span>
                      {isAuthenticated && currentUserId === currentWeeklyChampion.userId && (
                        <span className="font-mono text-[10px] tracking-widest text-green-500">YOU</span>
                      )}
                    </div>
                  </div>

                  {/* Hall of fame list */}
                  <div className="border border-border">
                    <div className="px-4 py-2.5 border-b border-border">
                      <span className="font-mono text-[10px] tracking-widest text-muted-foreground">HALL OF FAME</span>
                    </div>
                    {weeklyWinners?.map((winner, index) => {
                      const weekNumber = index + 1;
                      const isCurrentChampion = index === weeklyWinners.length - 1;
                      return (
                        <div
                          key={winner.id}
                          className="px-4 py-3 border-b border-border last:border-b-0 hover-elevate flex items-center justify-between flex-wrap gap-2"
                          data-testid={`winner-row-${index}`}
                        >
                          <div className="flex items-center gap-3 flex-wrap">
                            <span className="font-mono text-[10px] text-muted-foreground w-14 shrink-0">WK {weekNumber}</span>
                            <span className="font-mono font-bold text-sm" data-testid={`text-winner-username-${index}`}>
                              {winner.username}
                            </span>
                            <RankTag rank={winner.rank} />
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-xs text-muted-foreground tabular-nums">
                              {winner.stars} pts
                            </span>
                            {isCurrentChampion && (
                              <span className="font-mono text-[10px] tracking-widest text-green-500">CURRENT</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* How it works */}
                  <div className="border border-border px-4 py-3 font-mono text-[10px] text-muted-foreground space-y-1 tracking-wide">
                    <div className="font-bold text-foreground mb-1.5 tracking-widest">HOW IT WORKS</div>
                    <div>· Weekly competition runs Monday–Sunday (ET timezone)</div>
                    <div>· Winner captured every Sunday at 11:59 PM</div>
                    <div>· #1 on the weekly leaderboard wins the Weekly Champion badge</div>
                  </div>
                </div>
              )}
            </TabsContent>

            {/* ── MONTHLY ── */}
            <TabsContent value="monthly">
              {(isLoadingMonthly || isLoadingMonthlyHistory) && (
                <div className="p-8 text-center font-mono text-xs text-muted-foreground" data-testid="text-loading-monthly">
                  LOADING...
                </div>
              )}

              {!isLoadingMonthly && !isLoadingMonthlyHistory && (
                <div className="space-y-4">
                  {/* Current month block */}
                  {currentMonth && (
                    <div className="border border-border" data-testid="card-current-month">
                      <div className="px-4 py-2.5 border-b border-border flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <Calendar className="w-3 h-3 text-muted-foreground" />
                          <span className="font-mono text-[10px] tracking-widest text-muted-foreground">CURRENT MONTH</span>
                        </div>
                        {timeLeft && (
                          <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground" data-testid="text-countdown">
                            <Clock className="w-3 h-3" />
                            {timeLeft}
                          </div>
                        )}
                      </div>

                      <div className="px-4 py-2.5 border-b border-border">
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {currentMonth.metadata?.startDate && currentMonth.metadata?.endDate
                            ? `${format(new Date(currentMonth.metadata.startDate), 'MMMM d')} — ${format(new Date(currentMonth.metadata.endDate), 'MMMM d, yyyy')}`
                            : 'Current Month'}
                        </span>
                      </div>

                      {currentMonthlyLeader && (
                        <div className="px-4 py-4 border-b border-border flex items-center justify-between flex-wrap gap-3">
                          <div className="space-y-1">
                            <div className="font-mono text-[10px] tracking-widest text-muted-foreground">CURRENT LEADER</div>
                            <div className="font-mono font-bold text-lg" data-testid="text-leader-username">
                              {currentMonthlyLeader.username}
                            </div>
                            <RankTag rank={currentMonthlyLeader.rank} />
                          </div>
                          <div className="text-right space-y-1">
                            <div className="font-mono font-bold text-2xl tabular-nums" data-testid="text-leader-stars">
                              {currentMonthlyLeader.stars}
                            </div>
                            <div className="font-mono text-[10px] tracking-widest text-muted-foreground">STARS</div>
                          </div>
                        </div>
                      )}

                      {currentMonth.leaderboard && currentMonth.leaderboard.length > 1 && (
                        <div>
                          <div className="px-4 py-2 border-b border-border">
                            <span className="font-mono text-[10px] tracking-widest text-muted-foreground">TOP CONTENDERS</span>
                          </div>
                          {currentMonth.leaderboard.slice(1, 5).map((entry, index) => (
                            <div
                              key={entry.userId}
                              className="px-4 py-3 border-b border-border last:border-b-0 hover-elevate flex items-center justify-between flex-wrap gap-2"
                              data-testid={`contender-${index}`}
                            >
                              <div className="flex items-center gap-3">
                                <span className="font-mono text-[10px] text-muted-foreground w-6">#{index + 2}</span>
                                <span className="font-mono font-bold text-sm" data-testid={`text-contender-username-${index}`}>
                                  {entry.username}
                                </span>
                                <RankTag rank={entry.rank} />
                              </div>
                              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                                {entry.stars} pts
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Last month's champion */}
                  {latestMonthlyWinner && (
                    <div className="border border-border" data-testid="card-latest-winner">
                      <div className="px-4 py-2.5 border-b border-border">
                        <span className="font-mono text-[10px] tracking-widest text-muted-foreground">LAST MONTH'S CHAMPION</span>
                      </div>
                      <div className="px-4 py-4 flex items-center justify-between flex-wrap gap-3">
                        <div className="space-y-1">
                          <div className="font-mono font-bold text-lg" data-testid="text-winner-username">
                            {latestMonthlyWinner.username}
                          </div>
                          <RankTag rank={latestMonthlyWinner.rank} />
                        </div>
                        <div className="text-right space-y-1">
                          <div className="font-mono font-bold text-2xl tabular-nums" data-testid="text-winner-stars">
                            {latestMonthlyWinner.stars}
                          </div>
                          <div className="font-mono text-[10px] tracking-widest text-muted-foreground">STARS</div>
                        </div>
                      </div>
                      <div className="px-4 py-2.5 border-t border-border flex items-center justify-between">
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {latestMonthlyWinner.monthStartDate ? format(new Date(latestMonthlyWinner.monthStartDate), 'MMMM yyyy') : '-'}
                        </span>
                        {isAuthenticated && currentUserId === latestMonthlyWinner.userId && (
                          <span className="font-mono text-[10px] tracking-widest text-green-500">YOU</span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Previous champions */}
                  {monthlyWinners && monthlyWinners.length > 1 && (
                    <div className="border border-border">
                      <div className="px-4 py-2.5 border-b border-border">
                        <span className="font-mono text-[10px] tracking-widest text-muted-foreground">PREVIOUS CHAMPIONS</span>
                      </div>
                      {monthlyWinners.slice(1).map((winner, index) => (
                        <div
                          key={winner.id}
                          className="px-4 py-3 border-b border-border last:border-b-0 hover-elevate flex items-center justify-between flex-wrap gap-2"
                          data-testid={`previous-winner-${index}`}
                        >
                          <div className="flex items-center gap-3 flex-wrap">
                            <span className="font-mono text-[10px] text-muted-foreground shrink-0">
                              {winner.monthStartDate ? format(new Date(winner.monthStartDate), 'MMM yyyy') : '-'}
                            </span>
                            <span className="font-mono font-bold text-sm" data-testid={`text-previous-winner-username-${index}`}>
                              {winner.username}
                            </span>
                            <RankTag rank={winner.rank} />
                          </div>
                          <span className="font-mono text-xs text-muted-foreground tabular-nums">
                            {winner.stars} pts
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {!latestMonthlyWinner && !currentMonth && (
                    <div className="border border-border p-8 text-center space-y-2">
                      <Trophy className="w-6 h-6 text-muted-foreground/30 mx-auto" />
                      <p className="text-muted-foreground font-mono text-xs" data-testid="text-no-monthly-winners">
                        No monthly champions yet
                      </p>
                      <p className="text-muted-foreground/50 font-mono text-[10px]">
                        First champion crowned at end of this month
                      </p>
                    </div>
                  )}

                  {/* How it works */}
                  <div className="border border-border px-4 py-3 font-mono text-[10px] text-muted-foreground space-y-1 tracking-wide">
                    <div className="font-bold text-foreground mb-1.5 tracking-widest">HOW IT WORKS</div>
                    <div>· Monthly competition runs 1st to last day of each month (ET timezone)</div>
                    <div>· Winner captured on last day of month at 11:59 PM</div>
                    <div>· #1 on the monthly leaderboard wins the Monthly Champion badge</div>
                  </div>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
