import { useQuery } from "@tanstack/react-query";
import { Trophy, Sparkles, Crown, ArrowRight } from "lucide-react";
import { RankTag } from "@/components/RankTag";
import { PremiumBadge } from "@/components/PremiumBadge";
import { format } from "date-fns";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useLocation } from "wouter";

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

export default function VictoryLog() {
  const [, setLocation] = useLocation();
  const { data: winners, isLoading } = useQuery<WeeklyWinner[]>({
    queryKey: ['/api/victory-log'],
  });

  const currentChampion = winners && winners.length > 0 ? winners[winners.length - 1] : null;

  return (
    <div className="container mx-auto py-8 px-4 max-w-2xl">
      <div className="mb-6">
        <h1 className="text-3xl font-mono font-bold mb-2 flex items-center gap-3" data-testid="text-page-title">
          <Trophy className="w-8 h-8 text-yellow-500" />
          Victory Log
        </h1>
        <p className="text-muted-foreground font-mono text-sm">
          Hall of champions - Weekly and monthly trophy winners
        </p>
      </div>

      {/* Monthly Competition CTA */}
      <Card className="mb-6 bg-gradient-to-br from-purple-500/10 to-purple-500/5 border-purple-500/30" data-testid="monthly-competition-cta">
        <CardContent className="p-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Crown className="w-8 h-8 text-purple-500" />
              <div>
                <div className="font-mono font-bold text-lg mb-1">
                  Monthly Competition
                </div>
                <div className="text-sm text-muted-foreground">
                  Crown badge for the month's top performer
                </div>
              </div>
            </div>
            <Button 
              variant="outline" 
              className="gap-2 font-mono"
              onClick={() => setLocation("/monthly-competition")}
              data-testid="button-view-monthly"
            >
              View
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {isLoading && (
        <div className="p-8 text-center text-muted-foreground" data-testid="text-loading">
          Loading...
        </div>
      )}

      {!isLoading && (!winners || winners.length === 0) && (
        <Card>
          <CardContent className="p-8 text-center space-y-2">
            <Trophy className="w-12 h-12 text-muted-foreground/30 mx-auto" />
            <p className="text-muted-foreground font-mono" data-testid="text-no-winners">
              No weekly winners yet
            </p>
            <p className="text-muted-foreground/70 text-sm">
              The first winner will be recorded at the end of the current week
            </p>
          </CardContent>
        </Card>
      )}

      {!isLoading && currentChampion && (
        <>
          <Card className="mb-6 bg-gradient-to-br from-yellow-500/10 to-yellow-500/5 border-yellow-500/30" data-testid="pedestal-champion">
            <CardContent className="p-6 text-center space-y-4">
              <div className="flex items-center justify-center gap-2 text-yellow-500 font-mono text-sm font-bold">
                <Sparkles className="w-4 h-4" />
                <span>CURRENT CHAMPION</span>
                <Sparkles className="w-4 h-4" />
              </div>
              
              <Trophy className="w-16 h-16 text-yellow-500 mx-auto" />
              
              <div>
                <div className="flex items-center justify-center gap-2 mb-2">
                  <span className="text-2xl font-mono font-bold" data-testid="text-champion-username">
                    {currentChampion.username}
                  </span>
                  {currentChampion.isPremium && (
                    <PremiumBadge size="xl" dataTestId="icon-champion-premium" />
                  )}
                </div>
                <RankTag rank={currentChampion.rank} />
              </div>

              <div className="grid grid-cols-3 gap-4 pt-2">
                <div className="space-y-1">
                  <div className="text-2xl font-mono font-bold text-yellow-500" data-testid="text-champion-stars">
                    {currentChampion.stars}★
                  </div>
                  <div className="text-xs text-muted-foreground">Stars</div>
                </div>
                
                <div className="space-y-1">
                  <div className="text-sm font-mono font-bold">
                    {format(new Date(currentChampion.weekStartDate), 'MMM d')} - {format(new Date(currentChampion.weekEndDate), 'MMM d')}
                  </div>
                  <div className="text-xs text-muted-foreground">Week</div>
                </div>
                
                <div className="space-y-1">
                  <div className="text-2xl font-mono font-bold text-green-500" data-testid="text-champion-prize">
                    ${currentChampion.prizeAmount?.toFixed(2) || '0.00'}
                  </div>
                  <div className="text-xs text-muted-foreground">Prize</div>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="border border-border">
            <div className="p-4 border-b border-border bg-card">
              <h2 className="font-mono font-bold text-sm">HALL OF FAME</h2>
            </div>
            
            <div>
              {winners?.map((winner, index) => {
                const weekNumber = index + 1;
                const isCurrentChampion = index === winners?.length - 1;
                
                return (
                  <div
                    key={winner.id}
                    className={`p-4 border-b border-border last:border-b-0 hover-elevate ${
                      isCurrentChampion ? 'bg-yellow-500/5' : ''
                    }`}
                    data-testid={`winner-row-${index}`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="font-mono text-sm text-muted-foreground">
                        Week {weekNumber} ({format(new Date(winner.weekEndDate), 'MMM d')})
                      </div>
                      {isCurrentChampion && (
                        <div className="text-xs font-mono text-yellow-500 font-bold">
                          Current Champion
                        </div>
                      )}
                    </div>
                    
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold" data-testid={`text-winner-username-${index}`}>
                            {winner.username}
                          </span>
                          {winner.isPremium && (
                            <PremiumBadge dataTestId={`icon-premium-${index}`} />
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
                        <span className="text-green-500 font-bold" data-testid={`text-prize-${index}`}>
                          ${winner.prizeAmount.toFixed(2)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Pending</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-6 p-4 border border-border/50 bg-card/30 font-mono text-sm text-muted-foreground">
            <p className="mb-2 font-bold text-foreground">How it works:</p>
            <ul className="space-y-1">
              <li>• Weekly competition runs Monday-Sunday (ET timezone)</li>
              <li>• Winner is automatically captured every Sunday at 11:59 PM</li>
              <li>• #1 player on the weekly leaderboard wins the prize</li>
              <li>• Prize amount is confirmed and paid via PayPal</li>
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
