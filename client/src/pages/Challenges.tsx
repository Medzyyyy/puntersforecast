import { useQuery } from "@tanstack/react-query";
import { Target, TrendingUp, Users, Sparkles, Trophy, Calendar, Star } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";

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

interface CompletedChallenge {
  challengeId: string;
  title: string;
  description: string;
  bonusStars: number;
  completedAt: string;
  challengeDate: string;
}

const getChallengeIcon = (title: string) => {
  if (title.includes("Perfect Day")) return Trophy;
  if (title.includes("Streak")) return TrendingUp;
  if (title.includes("Contrarian")) return Users;
  if (title.includes("AI Whisperer")) return Sparkles;
  return Target;
};

export default function Challenges() {
  const { data: todaysChallenges, isLoading: isLoadingToday } = useQuery<DailyChallenge[]>({
    queryKey: ['/api/challenges/daily'],
  });

  const { data: history, isLoading: isLoadingHistory } = useQuery<CompletedChallenge[]>({
    queryKey: ['/api/challenges/history'],
  });

  const completedCount = todaysChallenges?.filter(c => c.isCompleted).length || 0;
  const totalStarsEarned = todaysChallenges?.reduce((sum, c) => sum + (c.bonusStarsAwarded || 0), 0) || 0;
  const isLoading = isLoadingToday || isLoadingHistory;

  return (
    <div className="container mx-auto py-8 px-4 max-w-4xl">
      <div className="mb-6">
        <h1 className="text-3xl font-mono font-bold mb-2 flex items-center gap-3" data-testid="text-page-title">
          <Target className="w-8 h-8 text-blue-500" />
          Daily Challenges
        </h1>
        <p className="text-muted-foreground font-mono text-sm">
          Complete challenges to earn bonus stars
        </p>
      </div>

      {isLoading && (
        <div className="p-8 text-center text-muted-foreground" data-testid="text-loading">
          Loading...
        </div>
      )}

      {!isLoading && (
        <>
          <Card className="mb-6 bg-gradient-to-br from-blue-500/10 to-blue-500/5 border-blue-500/30" data-testid="card-today">
            <CardHeader className="p-6 border-b border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-blue-500" />
                  <h2 className="font-mono font-bold">TODAY'S CHALLENGES</h2>
                </div>
                <div className="flex items-center gap-2">
                  {totalStarsEarned > 0 && (
                    <Badge className="bg-yellow-500 text-white text-xs font-mono" data-testid="badge-total-stars">
                      +{totalStarsEarned}★
                    </Badge>
                  )}
                  <Badge variant="outline" className="text-xs font-mono" data-testid="badge-completion">
                    {completedCount}/{todaysChallenges?.length || 0}
                  </Badge>
                </div>
              </div>
            </CardHeader>
            
            <CardContent className="p-0">
              {(!todaysChallenges || todaysChallenges.length === 0) ? (
                <div className="p-8 text-center text-muted-foreground">
                  No challenges available today
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {todaysChallenges.map((challenge) => {
                    const Icon = getChallengeIcon(challenge.title);
                    const progress = challenge.target ? (challenge.progress || 0) / challenge.target * 100 : 0;

                    return (
                      <div
                        key={challenge.id}
                        className={`p-6 hover-elevate ${challenge.isCompleted ? 'bg-green-500/5' : ''}`}
                        data-testid={`today-challenge-${challenge.id}`}
                      >
                        <div className="flex items-start gap-4">
                          <div className={`p-3 border border-border ${challenge.isCompleted ? 'bg-green-500/10 border-green-500/30' : 'bg-background'}`}>
                            <Icon className={`w-6 h-6 ${challenge.isCompleted ? 'text-green-500' : 'text-muted-foreground'}`} />
                          </div>
                          
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <h4 className="font-mono font-bold text-lg" data-testid={`text-today-title-${challenge.id}`}>
                                {challenge.title}
                              </h4>
                              <div className="flex items-center gap-1">
                                {challenge.isCompleted ? (
                                  <Badge className="bg-green-500 text-white font-mono" data-testid={`badge-today-completed-${challenge.id}`}>
                                    ✓ +{challenge.bonusStars}★
                                  </Badge>
                                ) : (
                                  <Badge variant="secondary" className="font-mono" data-testid={`badge-today-reward-${challenge.id}`}>
                                    {challenge.bonusStars}★ Reward
                                  </Badge>
                                )}
                              </div>
                            </div>
                            
                            <p className="text-sm text-muted-foreground mb-3" data-testid={`text-today-description-${challenge.id}`}>
                              {challenge.description}
                            </p>
                            
                            {!challenge.isCompleted && challenge.target && challenge.target > 0 && (
                              <div className="space-y-2">
                                <div className="flex items-center justify-between text-sm text-muted-foreground">
                                  <span>Progress</span>
                                  <span className="font-mono" data-testid={`text-today-progress-${challenge.id}`}>
                                    {challenge.progress || 0}/{challenge.target}
                                  </span>
                                </div>
                                <Progress value={progress} className="h-2" data-testid={`progress-today-${challenge.id}`} />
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
                  <Star className="w-4 h-4 text-yellow-500" />
                  RECENT COMPLETIONS (Last 7 Days)
                </h2>
              </div>
              
              <div>
                {history.map((completion, index) => {
                  const Icon = getChallengeIcon(completion.title);
                  
                  return (
                    <div
                      key={`${completion.challengeId}-${completion.completedAt}`}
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
                              {format(new Date(completion.challengeDate), 'MMM d, yyyy')}
                            </div>
                          </div>
                        </div>
                        <Badge className="bg-green-500 text-white font-mono" data-testid={`badge-history-stars-${index}`}>
                          +{completion.bonusStars}★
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
                  No completed challenges yet
                </p>
                <p className="text-muted-foreground/70 text-sm">
                  Start making predictions to complete challenges and earn bonus stars
                </p>
              </CardContent>
            </Card>
          )}

          <div className="mt-6 p-4 border border-border/50 bg-card/30 font-mono text-sm text-muted-foreground">
            <p className="mb-2 font-bold text-foreground">How it works:</p>
            <ul className="space-y-1">
              <li>• Four daily challenges reset at midnight Eastern Time</li>
              <li>• Complete challenges to earn bonus stars (2-3★ each)</li>
              <li>• Challenges are available to all users (free and premium)</li>
              <li>• Track your progress throughout the day</li>
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
