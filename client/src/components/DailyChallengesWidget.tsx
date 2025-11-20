import { useQuery } from "@tanstack/react-query";
import { Target, TrendingUp, Users, Sparkles, Trophy, ChevronRight } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";

interface DailyChallenge {
  id: string;
  title: string;
  description: string;
  bonusStars: number;
  sortOrder: number;
  progress?: number;
  target?: number;
  isCompleted?: boolean;
  bonusStarsAwarded?: number;
}

const getChallengeIcon = (title: string) => {
  if (title.includes("Perfect Day")) return Trophy;
  if (title.includes("Streak")) return TrendingUp;
  if (title.includes("Contrarian")) return Users;
  if (title.includes("AI Whisperer")) return Sparkles;
  return Target;
};

export function DailyChallengesWidget() {
  const { data: challenges, isLoading } = useQuery<DailyChallenge[]>({
    queryKey: ['/api/challenges/daily'],
  });

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="p-4 border-b border-border">
          <div className="flex items-center justify-between">
            <h3 className="font-mono font-bold text-sm">DAILY CHALLENGES</h3>
          </div>
        </CardHeader>
        <CardContent className="p-4 text-center text-sm text-muted-foreground">
          Loading...
        </CardContent>
      </Card>
    );
  }

  if (!challenges || challenges.length === 0) {
    return (
      <Card>
        <CardHeader className="p-4 border-b border-border">
          <div className="flex items-center justify-between">
            <h3 className="font-mono font-bold text-sm">DAILY CHALLENGES</h3>
          </div>
        </CardHeader>
        <CardContent className="p-4 text-center text-sm text-muted-foreground">
          No challenges available
        </CardContent>
      </Card>
    );
  }

  const completedCount = challenges.filter(c => c.isCompleted).length;
  const totalStarsEarned = challenges.reduce((sum, c) => sum + (c.bonusStarsAwarded || 0), 0);

  return (
    <Card data-testid="card-daily-challenges">
      <CardHeader className="p-4 border-b border-border">
        <div className="flex items-center justify-between">
          <h3 className="font-mono font-bold text-sm">DAILY CHALLENGES</h3>
          <div className="flex items-center gap-2">
            {totalStarsEarned > 0 && (
              <Badge variant="secondary" className="text-xs font-mono" data-testid="badge-stars-earned">
                +{totalStarsEarned}★
              </Badge>
            )}
            <Badge variant="outline" className="text-xs font-mono" data-testid="badge-progress">
              {completedCount}/{challenges.length}
            </Badge>
          </div>
        </div>
      </CardHeader>
      
      <CardContent className="p-0">
        <div className="divide-y divide-border">
          {challenges.map((challenge) => {
            const Icon = getChallengeIcon(challenge.title);
            const progress = challenge.target ? (challenge.progress || 0) / challenge.target * 100 : 0;

            return (
              <div
                key={challenge.id}
                className={`p-4 hover-elevate ${challenge.isCompleted ? 'bg-green-500/5' : ''}`}
                data-testid={`challenge-${challenge.id}`}
              >
                <div className="flex items-start gap-3">
                  <div className={`p-2 border border-border ${challenge.isCompleted ? 'bg-green-500/10 border-green-500/30' : 'bg-background'}`}>
                    <Icon className={`w-4 h-4 ${challenge.isCompleted ? 'text-green-500' : 'text-muted-foreground'}`} />
                  </div>
                  
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <h4 className="font-mono font-bold text-sm" data-testid={`text-challenge-title-${challenge.id}`}>
                        {challenge.title}
                      </h4>
                      <div className="flex items-center gap-1">
                        {challenge.isCompleted ? (
                          <Badge className="bg-green-500 text-white text-xs font-mono" data-testid={`badge-completed-${challenge.id}`}>
                            ✓ +{challenge.bonusStars}★
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-xs font-mono" data-testid={`badge-reward-${challenge.id}`}>
                            {challenge.bonusStars}★
                          </Badge>
                        )}
                      </div>
                    </div>
                    
                    <p className="text-xs text-muted-foreground mb-2" data-testid={`text-challenge-description-${challenge.id}`}>
                      {challenge.description}
                    </p>
                    
                    {!challenge.isCompleted && challenge.target && challenge.target > 0 && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span>Progress</span>
                          <span className="font-mono" data-testid={`text-challenge-progress-${challenge.id}`}>
                            {challenge.progress || 0}/{challenge.target}
                          </span>
                        </div>
                        <Progress value={progress} className="h-1" data-testid={`progress-${challenge.id}`} />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        
        <Link href="/challenges">
          <div className="p-4 border-t border-border hover-elevate active-elevate-2 cursor-pointer" data-testid="link-view-all-challenges">
            <div className="flex items-center justify-between text-sm font-mono">
              <span>View Challenge History</span>
              <ChevronRight className="w-4 h-4" />
            </div>
          </div>
        </Link>
      </CardContent>
    </Card>
  );
}
