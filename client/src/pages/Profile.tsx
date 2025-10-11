import { useQuery, useMutation } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RankTag } from "@/components/RankTag";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { isUnauthorizedError } from "@/lib/authUtils";

interface ProfileData {
  user: {
    id: string;
    username: string;
    rank: string;
    stars: number;
    currentStreak: number;
    bestStreak: number;
  };
  stats: {
    totalPicks: number;
    correctPicks: number;
    winRate: number;
  };
  achievements: Array<{
    id: string;
    title: string;
    tier: string;
    unlockedAt: string;
  }>;
  recentPicks: Array<{
    matchId: string;
    homeTeam: string;
    awayTeam: string;
    choice: string;
    wasCorrect?: boolean;
  }>;
  isFollowing?: boolean;
  canMessage?: boolean;
  followersCount: number;
  followingCount: number;
}

export default function Profile() {
  const [, params] = useRoute("/profile/:id");
  const { user: currentUser } = useAuth();
  const { toast } = useToast();

  const { data, isLoading } = useQuery<ProfileData>({
    queryKey: ["/api/users", params?.id, "summary"],
    enabled: !!params?.id,
  });

  const followMutation = useMutation({
    mutationFn: async () => {
      if (data?.isFollowing) {
        await apiRequest("DELETE", `/api/follow/${params?.id}`, {});
      } else {
        await apiRequest("POST", `/api/follow/${params?.id}`, {});
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/users", params?.id, "summary"] });
    },
    onError: (error) => {
      if (isUnauthorizedError(error as Error)) {
        toast({
          title: "Unauthorized",
          description: "You are logged out. Logging in again...",
          variant: "destructive",
        });
        setTimeout(() => {
          window.location.href = "/api/login";
        }, 500);
        return;
      }
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-muted-foreground font-mono">Loading...</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-muted-foreground font-mono">User not found</div>
      </div>
    );
  }

  const isOwnProfile = currentUser?.id === params?.id;

  return (
    <div className="container mx-auto py-8 px-4 max-w-4xl">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <RankTag rank={data.user.rank as any} />
                <CardTitle className="text-2xl font-mono" data-testid="text-username">
                  {data.user.username}
                </CardTitle>
              </div>
            </div>

            {!isOwnProfile && (
              <div className="flex gap-2">
                <Button
                  onClick={() => followMutation.mutate()}
                  disabled={followMutation.isPending}
                  data-testid="button-follow"
                  className="hover-elevate active-elevate-2"
                >
                  {data.isFollowing ? "Following" : "Follow"}
                </Button>
              </div>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="space-y-1">
              <div className="text-2xl font-mono font-bold" data-testid="text-stars">
                {data.user.stars}★
              </div>
              <div className="text-sm text-muted-foreground">Stars</div>
            </div>

            <div className="space-y-1">
              <div className="text-2xl font-mono font-bold" data-testid="text-win-rate">
                {data.stats.winRate}%
              </div>
              <div className="text-sm text-muted-foreground">Win Rate</div>
            </div>

            <div className="space-y-1">
              <div className="text-2xl font-mono font-bold" data-testid="text-streak">
                {data.user.currentStreak}/{data.user.bestStreak}
              </div>
              <div className="text-sm text-muted-foreground">Current/Best Streak</div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 border-t border-border pt-6">
            <div className="space-y-1">
              <div className="text-2xl font-mono font-bold" data-testid="text-followers">
                {data.followersCount}
              </div>
              <div className="text-sm text-muted-foreground">Followers</div>
            </div>

            <div className="space-y-1">
              <div className="text-2xl font-mono font-bold" data-testid="text-following">
                {data.followingCount}
              </div>
              <div className="text-sm text-muted-foreground">Following</div>
            </div>
          </div>

          <div className="border-t border-border pt-6">
            <h3 className="font-mono font-bold mb-3">Achievements</h3>
            <div className="flex flex-wrap gap-2">
              {data.achievements.length === 0 ? (
                <div className="text-sm text-muted-foreground">No achievements yet</div>
              ) : (
                data.achievements.map((achievement) => (
                  <Badge
                    key={achievement.id}
                    variant="secondary"
                    className="font-mono"
                    data-testid={`achievement-${achievement.id}`}
                  >
                    {achievement.title}
                  </Badge>
                ))
              )}
            </div>
          </div>

          <div className="border-t border-border pt-6">
            <h3 className="font-mono font-bold mb-3">
              Recent Picks
              {!isOwnProfile && (
                <span className="text-sm text-muted-foreground font-normal ml-2">
                  (shared matchups only)
                </span>
              )}
            </h3>
            <div className="space-y-2">
              {data.recentPicks.length === 0 ? (
                <div className="text-sm text-muted-foreground">
                  {isOwnProfile ? "No picks yet" : "No shared picks"}
                </div>
              ) : (
                data.recentPicks.map((pick, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between p-3 border border-border text-sm"
                    data-testid={`recent-pick-${i}`}
                  >
                    <div className="font-mono">
                      {pick.homeTeam} @ {pick.awayTeam}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">{pick.choice}</span>
                      {pick.wasCorrect !== undefined ? (
                        <span
                          className={
                            pick.wasCorrect ? "text-green-500" : "text-destructive"
                          }
                        >
                          {pick.wasCorrect ? "✓" : "✗"}
                        </span>
                      ) : (
                        <Badge variant="secondary" className="text-xs font-mono">
                          PENDING
                        </Badge>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
