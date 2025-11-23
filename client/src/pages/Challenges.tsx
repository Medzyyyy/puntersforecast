import { useQuery, useMutation } from "@tanstack/react-query";
import { Zap, Shield, Eye, RotateCcw, Users, Gift, CheckCircle2, Clock } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useUtilityTier } from "@/hooks/use-utility-tier";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface DailyBounty {
  title: string;
  description: string;
  isCompleted: boolean;
  rewardInfo: string;
  task?: {
    title: string;
    description: string;
    progress: number;
    goal: number;
    isComplete: boolean;
  };
}

interface BountyReward {
  rarity: string;
  powerUpType: string;
  name: string;
  description: string;
}

export default function Challenges() {
  const { toast } = useToast();
  
  const { data: bounty, isLoading } = useQuery<DailyBounty>({
    queryKey: ['/api/bounty/daily'],
  });

  const { data: utilityData } = useUtilityTier();

  const completeBountyMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('/api/bounty/complete', 'POST');
      const data = await res.json();
      
      // If 409 (already completed), show specific message
      if (res.status === 409) {
        toast({
          title: "Already Completed",
          description: data.message || "You've already completed today's bounty. Come back tomorrow!",
        });
        throw new Error('ALREADY_COMPLETED');
      }
      
      // Check if response is OK
      if (!res.ok) {
        throw new Error(data.message || "Failed to complete bounty");
      }
      
      // Ensure we have a valid reward
      if (!data.success || !data.reward) {
        throw new Error("Invalid response from server");
      }
      
      return data;
    },
    onSuccess: (data: { success: boolean; message: string; reward: BountyReward }) => {
      queryClient.invalidateQueries({ queryKey: ['/api/bounty/daily'] });
      queryClient.invalidateQueries({ queryKey: ['/api/user/powerups'] });
      
      const rarityColor = data.reward.rarity === 'epic' ? 'text-purple-500' : 
                          data.reward.rarity === 'rare' ? 'text-blue-500' : 
                          'text-green-500';
      
      toast({
        title: "Bounty Completed!",
        description: (
          <div className="space-y-1">
            <p>You earned: <span className={`font-bold ${rarityColor}`}>{data.reward.name}</span></p>
            <p className="text-xs text-muted-foreground">{data.reward.description}</p>
          </div>
        ),
      });
    },
    onError: (error: any) => {
      // Skip error toast for already completed (we already showed it)
      if (error.message === 'ALREADY_COMPLETED') {
        queryClient.invalidateQueries({ queryKey: ['/api/bounty/daily'] });
        return;
      }
      
      toast({
        title: "Error",
        description: error.message || "Failed to complete bounty",
        variant: "destructive",
      });
    }
  });

  return (
    <div className="container mx-auto py-8 px-4 max-w-4xl">
      <div className="mb-6">
        <h1 className="text-3xl font-mono font-bold mb-2 flex items-center gap-3" data-testid="text-page-title">
          <Zap className="w-8 h-8 text-yellow-500" />
          Daily Bounty
        </h1>
        <p className="text-muted-foreground font-mono text-sm">
          Complete one bounty per day to earn power-up rewards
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
          Loading bounty...
        </div>
      )}

      {!isLoading && bounty && (
        <Card className="mb-6 bg-gradient-to-br from-yellow-500/10 to-yellow-500/5 border-yellow-500/30" data-testid="card-daily-bounty">
          <CardHeader className="p-6 border-b border-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Gift className="w-6 h-6 text-yellow-500" />
                <h2 className="font-mono font-bold text-lg">{bounty.title}</h2>
              </div>
              {bounty.isCompleted ? (
                <Badge className="bg-green-500 text-white font-mono" data-testid="badge-completed">
                  <CheckCircle2 className="w-3 h-3 mr-1" />
                  COMPLETED
                </Badge>
              ) : (
                <Badge variant="outline" className="font-mono text-yellow-500 border-yellow-500/50" data-testid="badge-available">
                  <Clock className="w-3 h-3 mr-1" />
                  AVAILABLE
                </Badge>
              )}
            </div>
          </CardHeader>
          
          <CardContent className="p-6">
            <p className="text-muted-foreground mb-4">
              {bounty.description}
            </p>
            
            {/* Daily Task Progress */}
            {bounty.task && (
              <div className="bg-muted/50 p-4 rounded-md mb-4">
                <div className="flex items-start gap-2 mb-3">
                  <Zap className="w-4 h-4 mt-0.5 text-yellow-500" />
                  <div className="flex-1">
                    <p className="text-sm font-semibold">{bounty.task.title}</p>
                    <p className="text-xs text-muted-foreground">{bounty.task.description}</p>
                  </div>
                  {bounty.task.isComplete && (
                    <CheckCircle2 className="w-5 h-5 text-green-500" />
                  )}
                </div>
                
                {/* Progress Bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Progress</span>
                    <span className="font-mono">{bounty.task.progress} / {bounty.task.goal}</span>
                  </div>
                  <div className="h-2 bg-border rounded-full overflow-hidden">
                    <div 
                      className={`h-full transition-all ${bounty.task.isComplete ? 'bg-green-500' : 'bg-yellow-500'}`}
                      style={{ width: `${Math.min(100, (bounty.task.progress / bounty.task.goal) * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="bg-muted/50 p-4 rounded-md mb-4">
              <div className="flex items-start gap-2">
                <Gift className="w-4 h-4 mt-0.5 text-purple-500" />
                <div className="flex-1">
                  <p className="text-sm font-semibold">Reward</p>
                  <p className="text-xs text-muted-foreground">{bounty.rewardInfo}</p>
                </div>
              </div>
            </div>

            {bounty.isCompleted ? (
              <div className="text-center py-4">
                <p className="text-green-500 font-mono mb-2">✓ Bounty complete for today!</p>
                <p className="text-xs text-muted-foreground">Come back tomorrow for your next bounty</p>
              </div>
            ) : (
              <Button 
                onClick={() => completeBountyMutation.mutate()}
                disabled={completeBountyMutation.isPending || (bounty.task && !bounty.task.isComplete)}
                className="w-full font-mono"
                data-testid="button-complete-bounty"
              >
                {completeBountyMutation.isPending ? "Completing..." : bounty.task && !bounty.task.isComplete ? "Complete Task First" : "Claim Reward"}
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Info card about the bounty system */}
      <Card>
        <CardHeader>
          <h3 className="font-mono font-semibold">How It Works</h3>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex items-start gap-2">
            <span className="text-lg">🎯</span>
            <div>
              <p className="font-semibold">One Bounty Per Day</p>
              <p className="text-muted-foreground">Complete one bounty daily to earn power-up rewards</p>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <span className="text-lg">🎁</span>
            <div>
              <p className="font-semibold">Random Rewards</p>
              <p className="text-muted-foreground">Earn Common (60%), Rare (30%), or Epic (10%) power-ups</p>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <span className="text-lg">⏰</span>
            <div>
              <p className="font-semibold">Daily Reset</p>
              <p className="text-muted-foreground">New bounty available every day at midnight ET</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
