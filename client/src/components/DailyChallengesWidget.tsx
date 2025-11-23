import { useQuery } from "@tanstack/react-query";
import { Target, TrendingUp, Users, Sparkles, Trophy, ChevronRight, Zap } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";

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
  const { data: bounty, isLoading } = useQuery<DailyBounty>({
    queryKey: ['/api/bounty/daily'],
  });

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="p-4 border-b border-border">
          <div className="flex items-center justify-between">
            <h3 className="font-mono font-bold text-sm">DAILY BOUNTY</h3>
          </div>
        </CardHeader>
        <CardContent className="p-4 text-center text-sm text-muted-foreground">
          Loading...
        </CardContent>
      </Card>
    );
  }

  if (!bounty) {
    return (
      <Card>
        <CardHeader className="p-4 border-b border-border">
          <div className="flex items-center justify-between">
            <h3 className="font-mono font-bold text-sm">DAILY BOUNTY</h3>
          </div>
        </CardHeader>
        <CardContent className="p-4 text-center text-sm text-muted-foreground">
          No bounty available
        </CardContent>
      </Card>
    );
  }

  const Icon = getBountyIcon(bounty.task?.title || bounty.title);
  const progress = bounty.task?.goal ? (bounty.task.progress / bounty.task.goal * 100) : 0;

  return (
    <Card data-testid="card-daily-bounty">
      <CardHeader className="p-4 border-b border-border">
        <div className="flex items-center justify-between">
          <h3 className="font-mono font-bold text-sm">DAILY BOUNTY</h3>
          <Badge variant={bounty.isCompleted ? "default" : "outline"} className="text-xs font-mono" data-testid="badge-status">
            {bounty.isCompleted ? '✓ COMPLETED' : 'IN PROGRESS'}
          </Badge>
        </div>
      </CardHeader>
      
      <CardContent className="p-0">
        <div
          className={`p-4 ${bounty.isCompleted ? 'bg-green-500/5' : ''}`}
          data-testid="bounty-task"
        >
          <div className="flex items-start gap-3">
            <div className={`p-2 border border-border ${bounty.isCompleted ? 'bg-green-500/10 border-green-500/30' : 'bg-background'}`}>
              <Icon className={`w-4 h-4 ${bounty.isCompleted ? 'text-green-500' : 'text-muted-foreground'}`} />
            </div>
            
            <div className="flex-1 min-w-0">
              <div className="mb-1">
                <h4 className="font-mono font-bold text-sm mb-1" data-testid="text-task-title">
                  {bounty.task?.title || bounty.title}
                </h4>
                <p className="text-xs text-muted-foreground mb-2" data-testid="text-task-description">
                  {bounty.task?.description || bounty.description}
                </p>
              </div>
              
              {!bounty.isCompleted && bounty.task && bounty.task.goal > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Progress</span>
                    <span className="font-mono" data-testid="text-task-progress">
                      {bounty.task.progress}/{bounty.task.goal}
                    </span>
                  </div>
                  <Progress value={progress} className="h-1" data-testid="progress-task" />
                </div>
              )}
              
              <div className="mt-2 text-xs text-muted-foreground" data-testid="text-reward-info">
                🎁 {bounty.rewardInfo}
              </div>
            </div>
          </div>
        </div>
        
        <Link href="/challenges">
          <div className="p-4 border-t border-border hover-elevate active-elevate-2 cursor-pointer" data-testid="link-view-bounty-page">
            <div className="flex items-center justify-between text-sm font-mono">
              <span>View Bounty Details</span>
              <ChevronRight className="w-4 h-4" />
            </div>
          </div>
        </Link>
      </CardContent>
    </Card>
  );
}
