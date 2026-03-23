import { useQuery, useMutation } from "@tanstack/react-query";
import { Trophy, Sparkles, Calendar, Clock, DollarSign, CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { RankTag } from "@/components/RankTag";
import { format, differenceInDays, differenceInHours, differenceInMinutes } from "date-fns";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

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

interface PrizeClaim {
  id: string;
  userId: string;
  competitionType: string;
  competitionId: string;
  prizeAmount: number;
  paymentMethod: string;
  paymentHandle: string;
  status: string;
  adminNote: string | null;
  createdAt: string;
}

export default function VictoryLog() {
  const { user, isAuthenticated } = useAuth();
  const { toast } = useToast();

  const { data: weeklyWinners, isLoading: isLoadingWeekly } = useQuery<WeeklyWinner[]>({
    queryKey: ['/api/victory-log'],
  });

  const { data: monthlyWinners, isLoading: isLoadingMonthlyHistory } = useQuery<MonthlyWinner[]>({
    queryKey: ['/api/competitions/monthly/history'],
  });

  const { data: currentMonth, isLoading: isLoadingMonthly } = useQuery<MonthlyCompetitionData>({
    queryKey: ['/api/competitions/monthly/current'],
  });

  const { data: userClaims, refetch: refetchClaims } = useQuery<PrizeClaim[]>({
    queryKey: ['/api/user/prize-claims'],
    enabled: isAuthenticated,
  });

  const [timeLeft, setTimeLeft] = useState<string>("");

  // Claim dialog state
  const [claimDialog, setClaimDialog] = useState<{
    open: boolean;
    competitionId: string;
    competitionType: 'weekly' | 'monthly';
    prizeAmount: number;
  } | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<string>("paypal");
  const [paymentHandle, setPaymentHandle] = useState<string>("");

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

  const claimMutation = useMutation({
    mutationFn: async (data: {
      competitionType: string;
      competitionId: string;
      prizeAmount: number;
      paymentMethod: string;
      paymentHandle: string;
    }) => {
      return await apiRequest('POST', '/api/prize-claims', data);
    },
    onSuccess: () => {
      toast({
        title: "Claim submitted!",
        description: "We'll send your prize within 48 hours. Check back here for status updates.",
      });
      setClaimDialog(null);
      setPaymentHandle("");
      setPaymentMethod("paypal");
      refetchClaims();
      queryClient.invalidateQueries({ queryKey: ['/api/user/prize-claims'] });
    },
    onError: (error: any) => {
      toast({
        title: "Claim failed",
        description: error?.message || "Could not submit your claim. Please try again.",
        variant: "destructive",
      });
    },
  });

  const handleSubmitClaim = () => {
    if (!claimDialog) return;
    if (!paymentHandle.trim()) {
      toast({ title: "Enter your payment details", variant: "destructive" });
      return;
    }
    claimMutation.mutate({
      competitionType: claimDialog.competitionType,
      competitionId: claimDialog.competitionId,
      prizeAmount: claimDialog.prizeAmount,
      paymentMethod,
      paymentHandle,
    });
  };

  const getClaimForCompetition = (competitionId: string) =>
    userClaims?.find((c) => c.competitionId === competitionId);

  const currentWeeklyChampion = weeklyWinners && weeklyWinners.length > 0 ? weeklyWinners[weeklyWinners.length - 1] : null;
  const latestMonthlyWinner = monthlyWinners && monthlyWinners.length > 0 ? monthlyWinners[0] : null;
  const currentMonthlyLeader = currentMonth?.leaderboard?.[0];

  const currentUserId = (user as any)?.id || (user as any)?.claims?.sub;

  const ClaimBadge = ({ competitionId, prizeAmount, competitionType }: { competitionId: string; prizeAmount: number; competitionType: 'weekly' | 'monthly' }) => {
    const claim = getClaimForCompetition(competitionId);

    if (claim) {
      if (claim.status === 'paid') {
        return (
          <div className="flex items-center gap-2 text-green-500 font-mono text-sm" data-testid="text-claim-paid">
            <CheckCircle2 className="w-4 h-4" />
            Prize paid via {claim.paymentMethod === 'paypal' ? 'PayPal' : 'GCash'}
          </div>
        );
      }
      if (claim.status === 'rejected') {
        return (
          <div className="flex items-center gap-2 text-destructive font-mono text-sm" data-testid="text-claim-rejected">
            <XCircle className="w-4 h-4" />
            Claim rejected{claim.adminNote ? `: ${claim.adminNote}` : ''}
          </div>
        );
      }
      return (
        <div className="flex items-center gap-2 text-yellow-500 font-mono text-sm" data-testid="text-claim-pending">
          <Loader2 className="w-4 h-4 animate-spin" />
          Claim pending — payment within 48h
        </div>
      );
    }

    return (
      <Button
        variant="default"
        size="sm"
        className="font-mono"
        data-testid={`button-claim-prize-${competitionType}`}
        onClick={() => setClaimDialog({ open: true, competitionId, competitionType, prizeAmount })}
      >
        <DollarSign className="w-4 h-4 mr-1" />
        Claim ${prizeAmount} Prize
      </Button>
    );
  };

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

      <Tabs defaultValue="weekly" className="w-full">
        <TabsList className="w-full mb-6">
          <TabsTrigger value="weekly" className="flex-1 font-mono" data-testid="tab-weekly">
            Weekly
          </TabsTrigger>
          <TabsTrigger value="monthly" className="flex-1 font-mono" data-testid="tab-monthly">
            Monthly
          </TabsTrigger>
        </TabsList>

        <TabsContent value="weekly">
          {isLoadingWeekly && (
            <div className="p-8 text-center text-muted-foreground" data-testid="text-loading-weekly">
              Loading...
            </div>
          )}

          {!isLoadingWeekly && (!weeklyWinners || weeklyWinners.length === 0) && (
            <Card>
              <CardContent className="p-8 text-center space-y-2">
                <Trophy className="w-12 h-12 text-muted-foreground/30 mx-auto" />
                <p className="text-muted-foreground font-mono" data-testid="text-no-weekly-winners">
                  No weekly winners yet
                </p>
                <p className="text-muted-foreground/70 text-sm">
                  The first winner will be recorded at the end of the current week
                </p>
              </CardContent>
            </Card>
          )}

          {!isLoadingWeekly && currentWeeklyChampion && (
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
                        {currentWeeklyChampion.username}
                      </span>
                    </div>
                    <RankTag rank={currentWeeklyChampion.rank} />
                  </div>

                  <div className="grid grid-cols-2 gap-4 pt-2">
                    <div className="space-y-1">
                      <div className="text-2xl font-mono font-bold text-yellow-500" data-testid="text-champion-stars">
                        {currentWeeklyChampion.stars}★
                      </div>
                      <div className="text-xs text-muted-foreground">Stars</div>
                    </div>
                    
                    <div className="space-y-1">
                      <div className="text-sm font-mono font-bold">
                        {format(new Date(currentWeeklyChampion.weekStartDate), 'MMM d')} - {format(new Date(currentWeeklyChampion.weekEndDate), 'MMM d')}
                      </div>
                      <div className="text-xs text-muted-foreground">Week</div>
                    </div>
                  </div>

                  {isAuthenticated && currentUserId === currentWeeklyChampion.userId && (
                    <div className="pt-2 border-t border-yellow-500/20">
                      <p className="text-xs text-muted-foreground font-mono mb-3">You won this week's prize!</p>
                      <ClaimBadge
                        competitionId={currentWeeklyChampion.id}
                        prizeAmount={10}
                        competitionType="weekly"
                      />
                    </div>
                  )}
                </CardContent>
              </Card>

              <div className="border border-border">
                <div className="p-4 border-b border-border bg-card">
                  <h2 className="font-mono font-bold text-sm">HALL OF FAME</h2>
                </div>
                
                <div>
                  {weeklyWinners?.map((winner, index) => {
                    const weekNumber = index + 1;
                    const isCurrentChampion = index === weeklyWinners?.length - 1;
                    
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
                        
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-3">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold" data-testid={`text-winner-username-${index}`}>
                                {winner.username}
                              </span>
                            </div>
                            <div className="text-xs">•</div>
                            <RankTag rank={winner.rank} />
                            <div className="text-xs">•</div>
                            <div className="font-mono font-bold text-yellow-500">
                              {winner.stars}★
                            </div>
                          </div>
                          {isAuthenticated && currentUserId === winner.userId && (
                            <ClaimBadge
                              competitionId={winner.id}
                              prizeAmount={10}
                              competitionType="weekly"
                            />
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
                  <li>• #1 player on the weekly leaderboard wins $10 cash prize</li>
                  <li>• Prize paid via PayPal or GCash within 48 hours of claim</li>
                </ul>
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="monthly">
          {(isLoadingMonthly || isLoadingMonthlyHistory) && (
            <div className="p-8 text-center text-muted-foreground" data-testid="text-loading-monthly">
              Loading...
            </div>
          )}

          {!isLoadingMonthly && !isLoadingMonthlyHistory && (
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
                      <div className="text-2xl font-mono font-bold text-purple-500">Crown Badge + $20 Prize</div>
                    </div>

                    {currentMonthlyLeader && (
                      <div className="p-4 bg-background/50 border border-border">
                        <div className="text-xs font-mono text-muted-foreground mb-2">CURRENT LEADER</div>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-lg" data-testid="text-leader-username">
                                {currentMonthlyLeader.username}
                              </span>
                            </div>
                            <div className="text-xs">•</div>
                            <RankTag rank={currentMonthlyLeader.rank} />
                          </div>
                          <div className="font-mono font-bold text-2xl text-purple-500" data-testid="text-leader-stars">
                            {currentMonthlyLeader.stars}★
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

              {latestMonthlyWinner && (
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
                            {latestMonthlyWinner.username}
                          </span>
                        </div>
                        <RankTag rank={latestMonthlyWinner.rank} />
                      </div>

                      <div className="grid grid-cols-2 gap-4 pt-2">
                        <div className="space-y-1">
                          <div className="text-2xl font-mono font-bold text-yellow-500" data-testid="text-winner-stars">
                            {latestMonthlyWinner.stars}★
                          </div>
                          <div className="text-xs text-muted-foreground">Stars</div>
                        </div>
                        
                        <div className="space-y-1">
                          <div className="text-sm font-mono font-bold">
                            {latestMonthlyWinner.monthStartDate ? format(new Date(latestMonthlyWinner.monthStartDate), 'MMM yyyy') : '-'}
                          </div>
                          <div className="text-xs text-muted-foreground">Month</div>
                        </div>
                      </div>

                      {isAuthenticated && currentUserId === latestMonthlyWinner.userId && (
                        <div className="pt-2 border-t border-yellow-500/20">
                          <p className="text-xs text-muted-foreground font-mono mb-3">You won last month's prize!</p>
                          <ClaimBadge
                            competitionId={latestMonthlyWinner.id}
                            prizeAmount={20}
                            competitionType="monthly"
                          />
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {monthlyWinners && monthlyWinners.length > 1 && (
                    <div className="border border-border">
                      <div className="p-4 border-b border-border bg-card">
                        <h2 className="font-mono font-bold text-sm">PREVIOUS CHAMPIONS</h2>
                      </div>
                      
                      <div>
                        {monthlyWinners.slice(1).map((winner, index) => (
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
                            
                            <div className="flex items-center justify-between flex-wrap gap-2">
                              <div className="flex items-center gap-3">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold" data-testid={`text-previous-winner-username-${index}`}>
                                    {winner.username}
                                  </span>
                                </div>
                                <div className="text-xs">•</div>
                                <RankTag rank={winner.rank} />
                                <div className="text-xs">•</div>
                                <div className="font-mono font-bold text-yellow-500">
                                  {winner.stars}★
                                </div>
                              </div>
                              {isAuthenticated && currentUserId === winner.userId && (
                                <ClaimBadge
                                  competitionId={winner.id}
                                  prizeAmount={20}
                                  competitionType="monthly"
                                />
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {!latestMonthlyWinner && !currentMonth && (
                <Card>
                  <CardContent className="p-8 text-center space-y-2">
                    <Trophy className="w-12 h-12 text-muted-foreground/30 mx-auto" />
                    <p className="text-muted-foreground font-mono" data-testid="text-no-monthly-winners">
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
                  <li>• #1 player on the monthly leaderboard wins $20 cash prize</li>
                  <li>• Prize paid via PayPal or GCash within 48 hours of claim</li>
                </ul>
              </div>
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* Claim Prize Dialog */}
      <Dialog
        open={!!claimDialog?.open}
        onOpenChange={(open) => {
          if (!open) {
            setClaimDialog(null);
            setPaymentHandle("");
            setPaymentMethod("paypal");
          }
        }}
      >
        <DialogContent className="max-w-sm font-mono" data-testid="dialog-claim-prize">
          <DialogHeader>
            <DialogTitle className="font-mono flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-yellow-500" />
              Claim Your ${claimDialog?.prizeAmount} Prize
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <p className="text-sm text-muted-foreground">
              Enter your payment details below. We'll send your cash prize within 48 hours.
            </p>

            <div className="space-y-2">
              <Label htmlFor="payment-method" className="font-mono text-sm">Payment Method</Label>
              <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                <SelectTrigger id="payment-method" data-testid="select-payment-method">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="paypal">PayPal</SelectItem>
                  <SelectItem value="gcash">GCash</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="payment-handle" className="font-mono text-sm">
                {paymentMethod === 'paypal' ? 'PayPal Email Address' : 'GCash Mobile Number'}
              </Label>
              <Input
                id="payment-handle"
                placeholder={paymentMethod === 'paypal' ? 'you@example.com' : '+63 9XX XXX XXXX'}
                value={paymentHandle}
                onChange={(e) => setPaymentHandle(e.target.value)}
                data-testid="input-payment-handle"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <Button
                variant="outline"
                className="flex-1 font-mono"
                onClick={() => {
                  setClaimDialog(null);
                  setPaymentHandle("");
                  setPaymentMethod("paypal");
                }}
                data-testid="button-cancel-claim"
              >
                Cancel
              </Button>
              <Button
                className="flex-1 font-mono"
                onClick={handleSubmitClaim}
                disabled={claimMutation.isPending || !paymentHandle.trim()}
                data-testid="button-submit-claim"
              >
                {claimMutation.isPending ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Submitting...</>
                ) : (
                  'Submit Claim'
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
