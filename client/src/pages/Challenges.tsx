import { useQuery } from "@tanstack/react-query";
import { Zap, TrendingUp, Users, Sparkles, Trophy, Calendar, Gift, Star, Target, Shield, Eye, RotateCcw } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";
import { useUtilityTier } from "@/hooks/use-utility-tier";

interface Bounty {
  id: string;
  title: string;
  description: string;
  targetCount: number;
  currentCount?: number;
  isCompleted?: boolean;
  reward: {
    type: string;
    rarity: 'common' | 'rare' | 'epic';
  };
}

interface CompletedBounty {
  id: string;
  title: string;
  reward: string;
  rarity: string;
  completedAt: string;
}

const getBountyIcon = (title: string) => {
  if (title.includes("Pick")) return Sparkles;
  if (title.includes("Streak")) return TrendingUp;
  if (title.includes("Win")) return Trophy;
  if (title.includes("Community")) return Users;
  return Zap;
};

const getRarityColor = (rarity: string) => {
  if (rarity === 'epic') return 'text-purple-500';
  if (rarity === 'rare') return 'text-blue-500';
  return 'text-green-500';
};

export default function Challenges() {
  const { data: bounties, isLoading: isLoadingBounties } = useQuery<Bounty[]>({
    queryKey: ['/api/bounties/daily'],
  });

  const { data: history, isLoading: isLoadingHistory } = useQuery<CompletedBounty[]>({
    queryKey: ['/api/bounties/history'],
  });

  const { data: utilityData } = useUtilityTier();

  const completedCount = bounties?.filter(b => b.isCompleted).length || 0;
  const isLoading = isLoadingBounties || isLoadingHistory;

  return (
    <div className="container mx-auto py-8 px-4 max-w-4xl">
      <div className="mb-6">
        <h1 className="text-3xl font-mono font-bold mb-2 flex items-center gap-3" data-testid="text-page-title">
          <Zap className="w-8 h-8 text-yellow-500" />
          Daily Bounties
        </h1>
        <p className="text-muted-foreground font-mono text-sm">
          Complete bounties to earn power-ups and unlock strategic advantages
        </p>
      </div>

      {utilityData && (
        <Card className="mb-6" data-testid="card-utility-tier">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-primary" />
                <h2 className="font-mono font-semibold">Utility Tier</h2>
              </div>
              <Badge variant={utilityData.tier === 'assist' ? 'default' : utilityData.tier === 'leader' ? 'secondary' : 'outline'} data-testid="badge-tier">
                {utilityData.tier === 'assist' && 'Assist Mode'}
                {utilityData.tier === 'standard' && 'Standard'}
                {utilityData.tier === 'leader' && 'Leader Mode'}
                {utilityData.tier === 'baseline' && 'Baseline'}
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground mb-3">
              {utilityData.tier === 'assist' && "You're in the bottom 50% - earning extra daily power-ups to help you climb!"}
              {utilityData.tier === 'standard' && "You're in the middle 40% - standard daily allowances."}
              {utilityData.tier === 'leader' && "You're in the top 10% - proving yourself without extra help!"}
              {utilityData.tier === 'baseline' && "Complete some predictions to unlock your utility tier."}
            </p>
            {utilityData.allowances && (
              <div className="grid grid-cols-3 gap-3">
                <div className="text-center p-2 rounded-md bg-muted/50">
                  <div className="flex items-center justify-center gap-1 mb-1">
                    <RotateCcw className="w-4 h-4" />
                    <span className="text-lg font-bold" data-testid="text-second-chances">{utilityData.allowances.bonusSecondChances}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">Second Chances</p>
                </div>
                <div className="text-center p-2 rounded-md bg-muted/50">
                  <div className="flex items-center justify-center gap-1 mb-1">
                    <Eye className="w-4 h-4" />
                    <span className="text-lg font-bold" data-testid="text-insight-peeks">{utilityData.allowances.bonusInsightPeeks}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">Insight Peeks</p>
                </div>
                <div className="text-center p-2 rounded-md bg-muted/50">
                  <div className="flex items-center justify-center gap-1 mb-1">
                    <Users className="w-4 h-4" />
                    <span className="text-lg font-bold" data-testid="text-consensus-peeks">{utilityData.allowances.bonusConsensusPeeks}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">Consensus Peeks</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {isLoading && (
        <div className="p-8 text-center text-muted-foreground" data-testid="text-loading">
          Loading bounties...
        </div>
      )}

      {!isLoading && (
        <>
          <Card className="mb-6 bg-gradient-to-br from-yellow-500/10 to-yellow-500/5 border-yellow-500/30" data-testid="card-today">
            <CardHeader className="p-6 border-b border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-yellow-500" />
                  <h2 className="font-mono font-bold">TODAY'S BOUNTIES</h2>
                </div>
                <Badge variant="outline" className="text-xs font-mono" data-testid="badge-completion">
                  {completedCount}/{bounties?.length || 0}
                </Badge>
              </div>
            </CardHeader>
            
            <CardContent className="p-0">
              {(!bounties || bounties.length === 0) ? (
                <div className="p-8 text-center text-muted-foreground">
                  No bounties available today
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {bounties.map((bounty) => {
                    const Icon = getBountyIcon(bounty.title);
                    const progress = bounty.targetCount ? (bounty.currentCount || 0) / bounty.targetCount * 100 : 0;

                    return (
                      <div
                        key={bounty.id}
                        className={`p-6 hover-elevate ${bounty.isCompleted ? 'bg-green-500/5' : ''}`}
                        data-testid={`today-bounty-${bounty.id}`}
                      >
                        <div className="flex items-start gap-4">
                          <div className={`p-3 border border-border ${bounty.isCompleted ? 'bg-green-500/10 border-green-500/30' : 'bg-background'}`}>
                            <Icon className={`w-6 h-6 ${bounty.isCompleted ? 'text-green-500' : 'text-muted-foreground'}`} />
                          </div>
                          
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <h4 className="font-mono font-bold text-lg" data-testid={`text-today-title-${bounty.id}`}>
                                {bounty.title}
                              </h4>
                              <div className="flex items-center gap-1">
                                {bounty.isCompleted ? (
                                  <Badge className="bg-green-500 text-white font-mono" data-testid={`badge-today-completed-${bounty.id}`}>
                                    ✓ {bounty.reward.type}
                                  </Badge>
                                ) : (
                                  <Badge className={`font-mono ${getRarityColor(bounty.reward.rarity)}`} variant="outline" data-testid={`badge-today-reward-${bounty.id}`}>
                                    {bounty.reward.type}
                                  </Badge>
                                )}
                              </div>
                            </div>
                            
                            <p className="text-sm text-muted-foreground mb-3" data-testid={`text-today-description-${bounty.id}`}>
                              {bounty.description}
                            </p>
                            
                            {!bounty.isCompleted && bounty.targetCount && bounty.targetCount > 0 && (
                              <div className="space-y-2">
                                <div className="flex items-center justify-between text-sm text-muted-foreground">
                                  <span>Progress</span>
                                  <span className="font-mono" data-testid={`text-today-progress-${bounty.id}`}>
                                    {bounty.currentCount || 0}/{bounty.targetCount}
                                  </span>
                                </div>
                                <Progress value={progress} className="h-2" data-testid={`progress-today-${bounty.id}`} />
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {history && history.length > 0 && (
            <div className="border border-border">
              <div className="p-4 border-b border-border bg-card">
                <h2 className="font-mono font-bold text-sm flex items-center gap-2">
                  <Gift className="w-4 h-4 text-yellow-500" />
                  RECENT COMPLETIONS (Last 7 Days)
                </h2>
              </div>
              
              <div>
                {history.map((completion, index) => {
                  const Icon = getBountyIcon(completion.title);
                  
                  return (
                    <div
                      key={`${completion.id}-${completion.completedAt}`}
                      className="p-4 border-b border-border last:border-b-0 hover-elevate"
                      data-testid={`history-${index}`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="p-2 bg-green-500/10 border border-green-500/30">
                            <Icon className="w-4 h-4 text-green-500" />
                          </div>
                          <div>
                            <div className="font-mono font-bold text-sm" data-testid={`text-history-title-${index}`}>
                              {completion.title}
                            </div>
                            <div className="text-xs text-muted-foreground font-mono">
                              {format(new Date(completion.completedAt), 'MMM d, yyyy')}
                            </div>
                          </div>
                        </div>
                        <Badge className={`font-mono capitalize ${getRarityColor(completion.rarity)}`} variant="outline" data-testid={`badge-history-reward-${index}`}>
                          {completion.reward}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {(!history || history.length === 0) && (
            <Card>
              <CardContent className="p-8 text-center space-y-2">
                <Target className="w-12 h-12 text-muted-foreground/30 mx-auto" />
                <p className="text-muted-foreground font-mono" data-testid="text-no-history">
                  No completed bounties yet
                </p>
                <p className="text-muted-foreground/70 text-sm">
                  Complete bounties to earn power-ups and strategic advantages
                </p>
              </CardContent>
            </Card>
          )}

          <div className="mt-6 p-4 border border-border/50 bg-card/30 font-mono text-sm text-muted-foreground">
            <p className="mb-2 font-bold text-foreground">How Bounties Work:</p>
            <ul className="space-y-1">
              <li>• Four daily bounties reset at midnight Eastern Time</li>
              <li>• Complete bounties to earn power-ups (Common, Rare, Epic rarity)</li>
              <li>• Power-ups give strategic advantages: Second Chance, Safety Net, Insight Peek, and more</li>
              <li>• Available to all users - no paywall, pure community engagement</li>
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
