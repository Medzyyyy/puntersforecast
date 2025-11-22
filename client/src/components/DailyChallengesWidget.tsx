import { useQuery } from "@tanstack/react-query";
import { Target, TrendingUp, Users, Sparkles, Trophy, ChevronRight, Zap } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";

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

export function DailyChallengesWidget() {
  const { data: bounties, isLoading } = useQuery<Bounty[]>({
    queryKey: ['/api/bounties/daily'],
  });

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="p-4 border-b border-border">
          <div className="flex items-center justify-between">
            <h3 className="font-mono font-bold text-sm">DAILY BOUNTIES</h3>
          </div>
        </CardHeader>
        <CardContent className="p-4 text-center text-sm text-muted-foreground">
          Loading...
        </CardContent>
      </Card>
    );
  }

  if (!bounties || bounties.length === 0) {
    return (
      <Card>
        <CardHeader className="p-4 border-b border-border">
          <div className="flex items-center justify-between">
            <h3 className="font-mono font-bold text-sm">DAILY BOUNTIES</h3>
          </div>
        </CardHeader>
        <CardContent className="p-4 text-center text-sm text-muted-foreground">
          No bounties available
        </CardContent>
      </Card>
    );
  }

  const completedCount = bounties.filter(b => b.isCompleted).length;

  return (
    <Card data-testid="card-daily-bounties">
      <CardHeader className="p-4 border-b border-border">
        <div className="flex items-center justify-between">
          <h3 className="font-mono font-bold text-sm">DAILY BOUNTIES</h3>
          <Badge variant="outline" className="text-xs font-mono" data-testid="badge-progress">
            {completedCount}/{bounties.length}
          </Badge>
        </div>
      </CardHeader>
      
      <CardContent className="p-0">
        <div className="divide-y divide-border">
          {bounties.map((bounty) => {
            const Icon = getBountyIcon(bounty.title);
            const progress = bounty.targetCount ? (bounty.currentCount || 0) / bounty.targetCount * 100 : 0;

            return (
              <div
                key={bounty.id}
                className={`p-4 hover-elevate ${bounty.isCompleted ? 'bg-green-500/5' : ''}`}
                data-testid={`bounty-${bounty.id}`}
              >
                <div className="flex items-start gap-3">
                  <div className={`p-2 border border-border ${bounty.isCompleted ? 'bg-green-500/10 border-green-500/30' : 'bg-background'}`}>
                    <Icon className={`w-4 h-4 ${bounty.isCompleted ? 'text-green-500' : 'text-muted-foreground'}`} />
                  </div>
                  
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <h4 className="font-mono font-bold text-sm" data-testid={`text-bounty-title-${bounty.id}`}>
                        {bounty.title}
                      </h4>
                      <div className="flex items-center gap-1">
                        {bounty.isCompleted ? (
                          <Badge className="bg-green-500 text-white text-xs font-mono" data-testid={`badge-completed-${bounty.id}`}>
                            ✓ {bounty.reward.type}
                          </Badge>
                        ) : (
                          <Badge className={`text-xs font-mono capitalize ${getRarityColor(bounty.reward.rarity)}`} variant="outline" data-testid={`badge-reward-${bounty.id}`}>
                            {bounty.reward.type}
                          </Badge>
                        )}
                      </div>
                    </div>
                    
                    <p className="text-xs text-muted-foreground mb-2" data-testid={`text-bounty-description-${bounty.id}`}>
                      {bounty.description}
                    </p>
                    
                    {!bounty.isCompleted && bounty.targetCount && bounty.targetCount > 0 && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span>Progress</span>
                          <span className="font-mono" data-testid={`text-bounty-progress-${bounty.id}`}>
                            {bounty.currentCount || 0}/{bounty.targetCount}
                          </span>
                        </div>
                        <Progress value={progress} className="h-1" data-testid={`progress-${bounty.id}`} />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        
        <Link href="/challenges">
          <div className="p-4 border-t border-border hover-elevate active-elevate-2 cursor-pointer" data-testid="link-view-all-bounties">
            <div className="flex items-center justify-between text-sm font-mono">
              <span>View Bounty History</span>
              <ChevronRight className="w-4 h-4" />
            </div>
          </div>
        </Link>
      </CardContent>
    </Card>
  );
}
