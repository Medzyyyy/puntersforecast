import { useQuery } from "@tanstack/react-query";
import { Trophy, Calendar, Sparkles, Clock } from "lucide-react";
import { RankTag } from "@/components/RankTag";
import { PremiumBadge } from "@/components/PremiumBadge";
import { format, differenceInDays, differenceInHours, differenceInMinutes, endOfMonth } from "date-fns";
import { Card, CardContent } from "@/components/ui/card";
import { useState, useEffect } from "react";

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

export default function MonthlyCompetition() {
  const { data: winners, isLoading: isLoadingHistory } = useQuery<MonthlyWinner[]>({
    queryKey: ['/api/competitions/monthly/history'],
  });

  const { data: currentMonth, isLoading: isLoadingCurrent } = useQuery<MonthlyCompetitionData>({
    queryKey: ['/api/competitions/monthly/current'],
  });

  const [timeLeft, setTimeLeft] = useState<string>("Loading...");

  useEffect(() => {
    if (!currentMonth?.metadata?.endDate) {
      setTimeLeft("Loading...");
      return;
    }

    const updateCountdown = () => {
      const now = new Date();
      const end = new Date(currentMonth.metadata.endDate);
      
      // Validate dates
      if (isNaN(end.getTime())) {
        setTimeLeft("Invalid date");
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

  const latestWinner = winners && winners.length > 0 ? winners[0] : null;
  const currentLeader = currentMonth?.leaderboard?.[0];

  const isLoading = isLoadingHistory || isLoadingCurrent;

  return (
    <div className="container mx-auto py-8 px-4 max-w-4xl">
      <div className="mb-6">
        <h1 className="text-3xl font-mono font-bold mb-2 flex items-center gap-3" data-testid="text-page-title">
          <Trophy className="w-8 h-8 text-purple-500" />
          Monthly Competition
        </h1>
        <p className="text-muted-foreground font-mono text-sm">
          $50 prize for the most stars each month
        </p>
      </div>

      {isLoading && (
        <div className="p-8 text-center text-muted-foreground" data-testid="text-loading">
          Loading...
        </div>
      )}

      {!isLoading && (
        <>
          {currentMonth && (
            <Card className="mb-6 bg-gradient-to-br from-purple-500/10 to-purple-500/5 border-purple-500/30" data-testid="card-current-month">
              <CardContent className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2 text-purple-500 font-mono text-sm font-bold">
                    <Calendar className="w-4 h-4" />
                    <span>CURRENT MONTH</span>
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground font-mono text-sm" data-testid="text-countdown">
                    <Clock className="w-4 h-4" />
                    {timeLeft}
                  </div>
                </div>

                <div className="mb-4 text-center">
                  <div className="text-sm font-mono text-muted-foreground mb-1">
                    {currentMonth.metadata?.startDate && currentMonth.metadata?.endDate ? (
                      <>{format(new Date(currentMonth.metadata.startDate), 'MMMM d')} - {format(new Date(currentMonth.metadata.endDate), 'MMMM d, yyyy')}</>
                    ) : (
                      'Current Month'
                    )}
                  </div>
                  <div className="text-2xl font-mono font-bold text-purple-500">$50.00 Prize</div>
                </div>

                {currentLeader && (
                  <div className="p-4 bg-background/50 border border-border">
                    <div className="text-xs font-mono text-muted-foreground mb-2">CURRENT LEADER</div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-lg" data-testid="text-leader-username">
                            {currentLeader.username}
                          </span>
                          {currentLeader.isPremium && (
                            <PremiumBadge dataTestId="icon-leader-premium" />
                          )}
                        </div>
                        <div className="text-xs">•</div>
                        <RankTag rank={currentLeader.rank} />
                      </div>
                      <div className="font-mono font-bold text-2xl text-purple-500" data-testid="text-leader-stars">
                        {currentLeader.stars}★
                      </div>
                    </div>
                  </div>
                )}

                {currentMonth.leaderboard && currentMonth.leaderboard.length > 1 && (
                  <div className="mt-4 space-y-2">
                    <div className="text-xs font-mono text-muted-foreground mb-2">TOP CONTENDERS</div>
                    {currentMonth.leaderboard.slice(1, 5).map((entry, index) => (
                      <div
                        key={entry.userId}
                        className="p-3 bg-background/30 border border-border/50 hover-elevate"
                        data-testid={`contender-${index}`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="font-mono text-sm text-muted-foreground w-6">
                              #{index + 2}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold" data-testid={`text-contender-username-${index}`}>
                                {entry.username}
                              </span>
                              {entry.isPremium && (
                                <PremiumBadge dataTestId={`icon-contender-premium-${index}`} />
                              )}
                            </div>
                            <div className="text-xs">•</div>
                            <RankTag rank={entry.rank} />
                          </div>
                          <div className="font-mono font-bold text-purple-500">
                            {entry.stars}★
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {latestWinner && (
            <>
              <Card className="mb-6 bg-gradient-to-br from-yellow-500/10 to-yellow-500/5 border-yellow-500/30" data-testid="card-latest-winner">
                <CardContent className="p-6 text-center space-y-4">
                  <div className="flex items-center justify-center gap-2 text-yellow-500 font-mono text-sm font-bold">
                    <Sparkles className="w-4 h-4" />
                    <span>LAST MONTH'S CHAMPION</span>
                    <Sparkles className="w-4 h-4" />
                  </div>
                  
                  <Trophy className="w-16 h-16 text-yellow-500 mx-auto" />
                  
                  <div>
                    <div className="flex items-center justify-center gap-2 mb-2">
                      <span className="text-2xl font-mono font-bold" data-testid="text-winner-username">
                        {latestWinner.username}
                      </span>
                      {latestWinner.isPremium && (
                        <PremiumBadge size="xl" dataTestId="icon-winner-premium" />
                      )}
                    </div>
                    <RankTag rank={latestWinner.rank} />
                  </div>

                  <div className="grid grid-cols-3 gap-4 pt-2">
                    <div className="space-y-1">
                      <div className="text-2xl font-mono font-bold text-yellow-500" data-testid="text-winner-stars">
                        {latestWinner.stars}★
                      </div>
                      <div className="text-xs text-muted-foreground">Stars</div>
                    </div>
                    
                    <div className="space-y-1">
                      <div className="text-sm font-mono font-bold">
                        {latestWinner.monthStartDate ? format(new Date(latestWinner.monthStartDate), 'MMM yyyy') : '-'}
                      </div>
                      <div className="text-xs text-muted-foreground">Month</div>
                    </div>
                    
                    <div className="space-y-1">
                      <div className="text-2xl font-mono font-bold text-green-500" data-testid="text-winner-prize">
                        ${latestWinner.prizeAmount?.toFixed(2) || '0.00'}
                      </div>
                      <div className="text-xs text-muted-foreground">Prize</div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {winners && winners.length > 1 && (
                <div className="border border-border">
                  <div className="p-4 border-b border-border bg-card">
                    <h2 className="font-mono font-bold text-sm">PREVIOUS CHAMPIONS</h2>
                  </div>
                  
                  <div>
                    {winners.slice(1).map((winner, index) => (
                      <div
                        key={winner.id}
                        className="p-4 border-b border-border last:border-b-0 hover-elevate"
                        data-testid={`previous-winner-${index}`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <div className="font-mono text-sm text-muted-foreground">
                            {winner.monthStartDate ? format(new Date(winner.monthStartDate), 'MMMM yyyy') : '-'}
                          </div>
                        </div>
                        
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold" data-testid={`text-previous-winner-username-${index}`}>
                                {winner.username}
                              </span>
                              {winner.isPremium && (
                                <PremiumBadge dataTestId={`icon-previous-winner-premium-${index}`} />
                              )}
                            </div>
                            <div className="text-xs">•</div>
                            <RankTag rank={winner.rank} />
                            <div className="text-xs">•</div>
                            <div className="font-mono font-bold text-yellow-500">
                              {winner.stars}★
                            </div>
                          </div>
                        </div>
                        
                        <div className="mt-2 text-sm font-mono">
                          Prize: {winner.prizeAmount ? (
                            <span className="text-green-500 font-bold" data-testid={`text-previous-winner-prize-${index}`}>
                              ${winner.prizeAmount.toFixed(2)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">Pending</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {!latestWinner && (
            <Card>
              <CardContent className="p-8 text-center space-y-2">
                <Trophy className="w-12 h-12 text-muted-foreground/30 mx-auto" />
                <p className="text-muted-foreground font-mono" data-testid="text-no-winners">
                  No monthly champions yet
                </p>
                <p className="text-muted-foreground/70 text-sm">
                  The first champion will be crowned at the end of this month
                </p>
              </CardContent>
            </Card>
          )}

          <div className="mt-6 p-4 border border-border/50 bg-card/30 font-mono text-sm text-muted-foreground">
            <p className="mb-2 font-bold text-foreground">How it works:</p>
            <ul className="space-y-1">
              <li>• Monthly competition runs from 1st to last day of each month (ET timezone)</li>
              <li>• Winner is automatically captured on last day of month at 11:59 PM</li>
              <li>• #1 player on the monthly leaderboard wins $50</li>
              <li>• Prize is confirmed and paid by admin via PayPal</li>
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
