import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ThumbsUp, ThumbsDown, Target, Activity, TrendingUp, TrendingDown, Check, X, Clock } from "lucide-react";
import { Link } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { RankTag } from "@/components/RankTag";
import { apiRequest } from "@/lib/queryClient";
import { formatDistanceToNow, differenceInMinutes, differenceInHours } from "date-fns";

interface PickLabData {
  user: {
    id: string;
    username: string;
    rank: string;
    stars: number;
  };
  stats: {
    totalReactions: number;
    graded: number;
    pending: number;
    correct: number;
    incorrect: number;
    accuracy: string;
    winsVsMachine: number;
    currentStreak: number;
    streakType: 'correct' | 'incorrect' | null;
    bestStreak: number;
  };
  comparison: {
    userAccuracy: string;
    aiAccuracy: string;
    userAhead: boolean;
    difference: string;
  };
  sportBreakdown: Array<{
    sport: string;
    total: number;
    correct: number;
    accuracy: string;
  }>;
  pendingReactions: Array<{
    id: string;
    matchId: string;
    choice: string;
    sport: string;
    league: string;
    matchup: string;
    startTime: string;
    pick: string; // Spread/over-under format: "Lakers -3.5", "Over 218.5"
    betType?: string;
    line?: number;
    odds?: number;
    confidence: number;
    status: string;
    communityAgree: number;
    communityDisagree: number;
    communityAgreePercent: string;
  }>;
  recentResults: Array<{
    id: string;
    matchId: string;
    choice: string;
    sport: string;
    league: string;
    matchup: string;
    pick: string; // Spread/over-under format
    betType?: string;
    line?: number;
    confidence: number;
    scoreHome: number;
    scoreAway: number;
    isMachineCorrect: boolean;
    userWasCorrect: boolean;
    gradedAt: string;
  }>;
}

interface LeaderboardEntry {
  position: number;
  userId: string;
  username: string;
  rank: string;
  totalPicks: number;
  correctPicks: number;
  winRate: string;
  winsVsMachine: number;
}

interface AvailablePrediction {
  id: string;
  matchId: string;
  matchup: string;
  league: string;
  sport: string;
  pick: string; // Spread/over-under format: "Lakers -3.5", "Over 218.5"
  betType: string;
  line: number | null;
  odds: number;
  confidence: number;
  confidenceLevel: 'high' | 'medium' | 'low';
  startTime: string;
  communityAgree: number;
  communityDisagree: number;
}

function getTimeUntilGame(startTime: string) {
  const now = new Date();
  const start = new Date(startTime);
  const hours = differenceInHours(start, now);
  const minutes = differenceInMinutes(start, now) % 60;
  
  if (hours < 0 || (hours === 0 && minutes < 0)) {
    return "In Progress";
  }
  
  if (hours > 24) {
    const days = Math.floor(hours / 24);
    return `${days}d ${hours % 24}h`;
  }
  
  return `${hours}h ${minutes}m`;
}

export default function PickLab() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const queryClient = useQueryClient();

  const { data: pickLab, isLoading } = useQuery<PickLabData>({
    queryKey: ['/api/pick-lab'],
    enabled: isAuthenticated,
  });

  const { data: leaderboard } = useQuery<LeaderboardEntry[]>({
    queryKey: ['/api/pick-lab/leaderboard'],
  });

  const { data: availablePredictions } = useQuery<AvailablePrediction[]>({
    queryKey: ['/api/pick-lab/available'],
    enabled: isAuthenticated,
  });

  const pickMutation = useMutation({
    mutationFn: async ({ matchId, choice }: { matchId: string; choice: string }) => {
      return apiRequest('POST', '/api/picks', { matchId, choice });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/pick-lab'] });
      queryClient.invalidateQueries({ queryKey: ['/api/pick-lab/available'] });
    },
  });

  const removePick = useMutation({
    mutationFn: async (matchId: string) => {
      return apiRequest('DELETE', `/api/picks/${matchId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/pick-lab'] });
      queryClient.invalidateQueries({ queryKey: ['/api/pick-lab/available'] });
    },
  });

  if (authLoading) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-4xl mx-auto">
          <div className="p-8 text-center font-mono text-muted-foreground" data-testid="text-loading">
            LOADING...
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-4xl mx-auto space-y-6">
          <div className="border-2 border-foreground p-6">
            <h1 className="text-2xl font-mono font-bold mb-2" data-testid="text-title">
              PICK LAB
            </h1>
            <p className="text-sm font-mono text-muted-foreground">
              REACT TO AI PREDICTIONS - TRACK YOUR ACCURACY
            </p>
          </div>
          
          <div className="border border-foreground p-8 text-center">
            <div className="text-muted-foreground font-mono mb-4">
              SIGN IN TO TRACK YOUR REACTIONS
            </div>
            <p className="text-sm text-muted-foreground font-mono">
              Agree or disagree with AI predictions and see if you can beat the machine.
            </p>
          </div>

          {leaderboard && leaderboard.length > 0 && (
            <div className="border border-foreground p-4" data-testid="card-leaderboard">
              <h2 className="font-mono font-bold mb-4 flex items-center gap-2">
                <Target className="h-5 w-5" />
                TOP PREDICTORS
              </h2>
              <div className="space-y-2 font-mono text-sm">
                {leaderboard.slice(0, 10).map((entry) => (
                  <div key={entry.userId} className="flex justify-between items-center p-2 border border-foreground/30" data-testid={`row-leaderboard-${entry.position}`}>
                    <div className="flex items-center gap-3">
                      <span className="text-muted-foreground w-6">#{entry.position}</span>
                      <Link href={`/profile/${entry.userId}`} className="hover:underline">
                        {entry.username}
                      </Link>
                      <RankTag rank={entry.rank} />
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="text-muted-foreground">{entry.totalPicks} picks</span>
                      <span className="font-bold">{entry.winRate}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-4xl mx-auto">
          <div className="p-8 text-center font-mono text-muted-foreground" data-testid="text-loading">
            LOADING PICK LAB...
          </div>
        </div>
      </div>
    );
  }

  const accuracy = pickLab?.stats.accuracy ? parseFloat(pickLab.stats.accuracy) : 0;
  const aiAccuracy = pickLab?.comparison.aiAccuracy ? parseFloat(pickLab.comparison.aiAccuracy) : 60;
  const vsAiDiff = accuracy - aiAccuracy;

  return (
    <div className="min-h-screen bg-background p-3 sm:p-6 font-mono">
      <div className="max-w-4xl mx-auto space-y-4">
        
        {/* Header with Stats */}
        <div className="border-2 border-foreground p-4">
          <h1 className="text-xl sm:text-2xl font-bold mb-4" data-testid="text-title">
            PICK LAB
          </h1>
          
          {/* Stats Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
            <div data-testid="stat-accuracy">
              <div className="text-xs text-muted-foreground mb-1">ACCURACY</div>
              <div className="text-xl flex items-center gap-1">
                <Target className="h-5 w-5" />
                {accuracy}%
              </div>
              <div className="text-xs text-muted-foreground">
                {pickLab?.stats.correct || 0}/{pickLab?.stats.graded || 0} correct
              </div>
            </div>
            
            <div data-testid="stat-record">
              <div className="text-xs text-muted-foreground mb-1">RECORD</div>
              <div className="text-xl">
                {pickLab?.stats.correct || 0}W - {pickLab?.stats.incorrect || 0}L
              </div>
              <div className="text-xs text-muted-foreground">
                {pickLab?.stats.pending || 0} pending
              </div>
            </div>
            
            <div data-testid="stat-vs-ai">
              <div className="text-xs text-muted-foreground mb-1">VS AI</div>
              <div className={`text-xl ${vsAiDiff > 0 ? 'text-green-500' : vsAiDiff < 0 ? 'text-red-500' : ''}`}>
                {vsAiDiff > 0 ? '+' : ''}{vsAiDiff.toFixed(1)}%
              </div>
              <div className="text-xs text-muted-foreground">
                {vsAiDiff > 0 ? "Beating the AI!" : `AI: ${aiAccuracy}%`}
              </div>
            </div>
            
            <div data-testid="stat-streak">
              <div className="text-xs text-muted-foreground mb-1">STREAK</div>
              <div className="text-xl flex items-center gap-1">
                <Activity className="h-5 w-5" />
                {pickLab?.stats.currentStreak || 0}
              </div>
              <div className="text-xs text-muted-foreground">
                {pickLab?.stats.streakType === 'correct' ? 'correct' : pickLab?.stats.streakType === 'incorrect' ? 'incorrect' : 'none'} | best: {pickLab?.stats.bestStreak || 0}
              </div>
            </div>
          </div>

          <div className="text-xs text-muted-foreground pt-3 border-t border-foreground/30">
            Total reactions: {pickLab?.stats.totalReactions || 0} | Machine Slayer Count: {pickLab?.stats.winsVsMachine || 0}
          </div>
        </div>

        {/* Available Picks - Predictions to react to */}
        {availablePredictions && availablePredictions.length > 0 && (
          <div className="border-2 border-foreground p-4" data-testid="section-available">
            <h2 className="text-sm font-bold mb-3">AVAILABLE PICKS ({availablePredictions.length})</h2>
            <div className="space-y-3">
              {availablePredictions.slice(0, 8).map((pred) => {
                const totalCommunity = pred.communityAgree + pred.communityDisagree;
                const agreePercent = totalCommunity > 0 ? ((pred.communityAgree / totalCommunity) * 100).toFixed(1) : '0';
                
                return (
                  <div key={pred.id} className="border border-foreground p-4" data-testid={`available-${pred.id}`}>
                    <div className="flex justify-between items-start mb-3">
                      <div className="flex-1">
                        <div className="text-xs text-muted-foreground mb-1">
                          {pred.matchup} | {pred.league}
                        </div>
                        <div className="text-lg">{pred.pick}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        {pred.confidence >= 70 && <TrendingUp className="h-4 w-4" />}
                        {pred.confidence < 55 && <TrendingDown className="h-4 w-4" />}
                        <span className="text-xs uppercase px-2 py-1 border border-foreground">
                          {pred.confidence >= 70 ? 'HIGH' : pred.confidence >= 55 ? 'MEDIUM' : 'LOW'}
                        </span>
                      </div>
                    </div>

                    {/* Community Sentiment */}
                    {totalCommunity > 0 && (
                      <div className="text-sm mb-3 pb-3 border-b border-foreground/30">
                        <span className="text-muted-foreground">COMMUNITY: </span>
                        <ThumbsUp className="h-3 w-3 inline" /> {pred.communityAgree} <ThumbsDown className="h-3 w-3 inline ml-2" /> {pred.communityDisagree}
                        <span className="text-muted-foreground"> ({agreePercent}% agree)</span>
                      </div>
                    )}

                    {/* Reaction Buttons */}
                    <div className="flex gap-3">
                      <div className="relative flex-1">
                        {pred.communityAgree > 0 && (
                          <span className="absolute -top-2 -right-2 z-10 min-w-[20px] h-5 px-1 bg-foreground text-background text-xs font-mono font-bold flex items-center justify-center rounded-full">
                            {pred.communityAgree}
                          </span>
                        )}
                        <button
                          onClick={() => pickMutation.mutate({ matchId: pred.matchId, choice: 'AGREE' })}
                          className="w-full border border-foreground p-3 hover-elevate flex items-center justify-center gap-2"
                          disabled={pickMutation.isPending}
                          data-testid={`btn-agree-${pred.id}`}
                        >
                          <ThumbsUp className="h-5 w-5" />
                          AGREE
                        </button>
                      </div>
                      <div className="relative flex-1">
                        {pred.communityDisagree > 0 && (
                          <span className="absolute -top-2 -right-2 z-10 min-w-[20px] h-5 px-1 bg-foreground text-background text-xs font-mono font-bold flex items-center justify-center rounded-full">
                            {pred.communityDisagree}
                          </span>
                        )}
                        <button
                          onClick={() => pickMutation.mutate({ matchId: pred.matchId, choice: 'DISAGREE' })}
                          className="w-full border border-foreground p-3 hover-elevate flex items-center justify-center gap-2"
                          disabled={pickMutation.isPending}
                          data-testid={`btn-disagree-${pred.id}`}
                        >
                          <ThumbsDown className="h-5 w-5" />
                          DISAGREE
                        </button>
                      </div>
                    </div>

                    <div className="text-xs text-muted-foreground mt-3">
                      Starts in: {getTimeUntilGame(pred.startTime)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Pending Reactions */}
        {pickLab?.pendingReactions && pickLab.pendingReactions.length > 0 && (
          <div className="border border-yellow-500/50 p-4" data-testid="section-pending">
            <h2 className="text-sm font-bold mb-3 flex items-center gap-2">
              <Clock className="h-4 w-4 text-yellow-500" />
              YOUR PENDING REACTIONS ({pickLab.pendingReactions.length})
            </h2>
            <div className="space-y-3">
              {pickLab.pendingReactions.map((pick) => (
                <div key={pick.id} className="border border-foreground/50 p-3" data-testid={`pending-${pick.id}`}>
                  <div className="flex justify-between items-start mb-2">
                    <div className="flex-1">
                      <div className="text-xs text-muted-foreground mb-1">
                        {pick.matchup} | {pick.league}
                      </div>
                      <div className="text-sm">AI Pick: {pick.pick}</div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Starts in: {getTimeUntilGame(pick.startTime)}
                    </div>
                  </div>
                  
                  {/* Community Sentiment */}
                  <div className="text-xs text-muted-foreground mb-2 pb-2 border-b border-foreground/20">
                    COMMUNITY: <ThumbsUp className="h-3 w-3 inline" /> {pick.communityAgree} <ThumbsDown className="h-3 w-3 inline ml-2" /> {pick.communityDisagree} ({pick.communityAgreePercent}% agree)
                  </div>
                  
                  <div className="flex gap-3 items-center">
                    <div className="flex-1 text-sm">
                      YOU {pick.choice === 'AGREE' ? (
                        <><ThumbsUp className="h-4 w-4 inline mx-1" /> AGREED</>
                      ) : (
                        <><ThumbsDown className="h-4 w-4 inline mx-1" /> DISAGREED</>
                      )}
                    </div>
                    <button
                      onClick={() => pickMutation.mutate({ 
                        matchId: pick.matchId, 
                        choice: pick.choice === 'AGREE' ? 'DISAGREE' : 'AGREE' 
                      })}
                      className="border border-foreground/50 px-3 py-1 text-xs hover-elevate"
                      disabled={pickMutation.isPending}
                      data-testid={`btn-change-${pick.id}`}
                    >
                      CHANGE
                    </button>
                    <button
                      onClick={() => removePick.mutate(pick.matchId)}
                      className="border border-foreground/50 px-3 py-1 text-xs hover-elevate"
                      disabled={removePick.isPending}
                      data-testid={`btn-remove-${pick.id}`}
                    >
                      REMOVE
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Recent Results */}
        {pickLab?.recentResults && pickLab.recentResults.length > 0 && (
          <div className="border border-foreground p-4" data-testid="section-results">
            <h2 className="text-sm font-bold mb-3">RECENT RESULTS</h2>
            <div className="space-y-2">
              {pickLab.recentResults.slice(0, 10).map((result) => (
                <div
                  key={result.id}
                  className={`text-sm p-3 border ${
                    result.userWasCorrect 
                      ? 'border-green-500/50 bg-green-500/5' 
                      : 'border-red-500/50 bg-red-500/5 opacity-70'
                  }`}
                  data-testid={`result-${result.id}`}
                >
                  <div className="flex justify-between items-center">
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        {result.userWasCorrect ? (
                          <Check className="h-4 w-4 text-green-500" />
                        ) : (
                          <X className="h-4 w-4 text-red-500" />
                        )}
                        <span>{result.pick}</span>
                        <span className="text-muted-foreground">|</span>
                        <span>You {result.choice === 'AGREE' ? <ThumbsUp className="h-3 w-3 inline" /> : <ThumbsDown className="h-3 w-3 inline" />}</span>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        {result.matchup} | Final: {result.scoreAway}-{result.scoreHome}
                      </div>
                    </div>
                    <div className="text-xs">
                      {result.userWasCorrect ? (
                        <span className="text-green-500">CORRECT</span>
                      ) : (
                        <span className="text-red-500">INCORRECT</span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Sport Breakdown */}
        {pickLab?.sportBreakdown && pickLab.sportBreakdown.length > 0 && (
          <div className="border border-foreground p-4" data-testid="section-sports">
            <h2 className="text-sm font-bold mb-3">ACCURACY BY SPORT</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {pickLab.sportBreakdown.map(sport => (
                <div key={sport.sport} className="p-3 border border-foreground/50 text-center" data-testid={`sport-${sport.sport}`}>
                  <div className="text-xs text-muted-foreground mb-1">{sport.sport}</div>
                  <div className="text-xl font-bold">{sport.accuracy}%</div>
                  <div className="text-xs text-muted-foreground">{sport.correct}/{sport.total}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Leaderboard */}
        {leaderboard && leaderboard.length > 0 && (
          <div className="border border-foreground p-4" data-testid="section-leaderboard">
            <h2 className="text-sm font-bold mb-3 flex items-center gap-2">
              <Target className="h-4 w-4" />
              TOP PREDICTORS
            </h2>
            <div className="space-y-2 text-sm">
              {leaderboard.slice(0, 10).map((entry) => (
                <div 
                  key={entry.userId} 
                  className={`flex justify-between items-center p-2 border ${
                    entry.userId === pickLab?.user.id ? 'border-foreground bg-foreground/10' : 'border-foreground/30'
                  }`}
                  data-testid={`leaderboard-${entry.position}`}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-muted-foreground w-6">#{entry.position}</span>
                    <Link href={`/profile/${entry.userId}`} className="hover:underline">
                      {entry.username}
                    </Link>
                    <RankTag rank={entry.rank} />
                    {entry.userId === pickLab?.user.id && (
                      <span className="text-xs text-muted-foreground">(you)</span>
                    )}
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-muted-foreground">{entry.totalPicks} picks</span>
                    <span className="font-bold">{entry.winRate}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="border border-foreground/50 p-4 text-xs text-muted-foreground">
          <div>React to AI predictions with AGREE/DISAGREE | Track your accuracy vs the machine</div>
          <div className="mt-1">Reactions graded when games finish | Minimum 10 graded picks for leaderboard</div>
        </div>
      </div>
    </div>
  );
}
