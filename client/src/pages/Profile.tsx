import { useQuery, useMutation } from "@tanstack/react-query";
import { useRoute, Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RankTag } from "@/components/RankTag";
import { TrophyBadge } from "@/components/TrophyBadge";
import { UsernameBadge } from "@/components/UsernameBadge";
import { PowerUpInventory } from "@/components/PowerUpInventory";
import { PremiumBenefits } from "@/components/PremiumBenefits";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { isUnauthorizedError } from "@/lib/authUtils";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useState } from "react";
import { getStarsProgress, normalizeRank } from "@shared/ranks";

interface FollowerUser {
  id: string;
  username: string;
  rank: string;
  stars: number;
  isPremium: boolean;
}

interface Achievement {
  id: string;
  title: string;
  tier: string;
  unlockedAt: string;
  isLegacy?: boolean;
  season?: number;
}

// Helper to normalize season value across all achievement displays
const getNormalizedSeason = (achievement: Achievement): number => {
  // If season is explicitly set, use it
  if (achievement.season !== undefined && achievement.season !== null) {
    return achievement.season;
  }
  // If no season but isLegacy is false, treat as Season 2 (current default)
  if (achievement.isLegacy === false) {
    return 2;
  }
  // Default to Season 1 (legacy)
  return 1;
};

interface ProfileData {
  user: {
    id: string;
    username: string;
    rank: string;
    stars: number;
    totalCareerStars: number;
    currentStreak: number;
    bestStreak: number;
    weeklyWinCount: number;
    isPremium?: boolean;
  };
  stats: {
    totalPicks: number;
    correctPicks: number;
    winRate: number;
  };
  achievements: Array<Achievement>;
  recentPicks: Array<{
    matchId: string;
    homeTeam: string;
    awayTeam: string;
    choice: string;
    machinePick?: string;
    wasCorrect?: boolean | null;
    starsDelta?: number | null;
    isGold?: boolean;
    confidenceLevel?: "LOW" | "MEDIUM" | "HIGH";
  }>;
  isFollowing?: boolean;
  canMessage?: boolean;
  followersCount: number;
  followingCount: number;
}

export default function Profile() {
  const [, params] = useRoute("/profile/:id");
  const { user: currentUser, isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();
  const { toast } = useToast();
  const [followersOpen, setFollowersOpen] = useState(false);
  const [followingOpen, setFollowingOpen] = useState(false);

  const getTierBadgeClass = (tier: string) => {
    const bronzeClass = "bg-orange-700 text-white";
    const silverClass = "bg-white text-black border border-border";
    const goldClass = "bg-rank-oracle text-black";
    const platinumClass = "bg-pink-500 text-white";
    const specialClass = "bg-purple-600 text-white";
    const defaultClass = "bg-secondary text-secondary-foreground";

    if (tier === "BRONZE") return bronzeClass;
    if (tier === "SILVER") return silverClass;
    if (tier === "GOLD") return goldClass;
    if (tier === "PLATINUM") return platinumClass;
    if (tier === "SPECIAL") return specialClass;
    return defaultClass;
  };

  const { data, isLoading } = useQuery<ProfileData>({
    queryKey: ["/api/users", params?.id, "summary"],
    enabled: !!params?.id,
  });

  const { data: followers = [] } = useQuery<FollowerUser[]>({
    queryKey: [`/api/users/${params?.id}/followers`],
    enabled: followersOpen && !!params?.id,
  });

  const { data: following = [] } = useQuery<FollowerUser[]>({
    queryKey: [`/api/users/${params?.id}/following`],
    enabled: followingOpen && !!params?.id,
  });

  // Fetch real-time career stars from points ledger (single source of truth) when viewing own profile
  const isOwnProfile = currentUser?.id === params?.id;
  const { data: careerStarsData } = useQuery<{ totalCareerStars: number }>({
    queryKey: ["/api/user/career-stars"],
    enabled: isOwnProfile && isAuthenticated,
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

  const unfollowMutation = useMutation({
    mutationFn: async (userId: string) => {
      await apiRequest("DELETE", `/api/follow/${userId}`, {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/users/${params?.id}/following`] });
      queryClient.invalidateQueries({ queryKey: ["/api/users", params?.id, "summary"] });
    },
  });

  const removeFollowerMutation = useMutation({
    mutationFn: async (followerId: string) => {
      await apiRequest("DELETE", `/api/users/${params?.id}/remove-follower/${followerId}`, {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/users/${params?.id}/followers`] });
      queryClient.invalidateQueries({ queryKey: ["/api/users", params?.id, "summary"] });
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

  // Use real-time career stars from points ledger when viewing own profile, fallback to cached value
  const displayCareerStars = isOwnProfile && careerStarsData 
    ? careerStarsData.totalCareerStars 
    : data.user.totalCareerStars;

  return (
    <div className="container mx-auto py-8 px-4 max-w-4xl">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <RankTag rank={data.user.rank as any} />
                <CardTitle className="text-2xl font-mono flex items-center gap-2" data-testid="text-username">
                  <UsernameBadge username={data.user.username} isPremium={data.user.isPremium || false} />
                  <TrophyBadge count={data.user.weeklyWinCount} />
                </CardTitle>
              </div>
            </div>

            {!isOwnProfile && (
              <div className="flex gap-2">
                <Button
                  onClick={() => {
                    if (!isAuthenticated) {
                      showLoginModal();
                    } else {
                      followMutation.mutate();
                    }
                  }}
                  disabled={followMutation.isPending}
                  data-testid="button-follow"
                  className="hover-elevate active-elevate-2"
                >
                  {data.isFollowing ? "Following" : isAuthenticated ? "Follow" : "Sign in to Follow"}
                </Button>
              </div>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="space-y-1">
              <div className="text-2xl font-mono font-bold" data-testid="text-stars">
                {displayCareerStars}★
              </div>
              <div className="text-sm text-muted-foreground">All Time Stars</div>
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
            <Sheet open={followersOpen} onOpenChange={setFollowersOpen}>
              <SheetTrigger asChild>
                <button className="space-y-1 text-left hover-elevate active-elevate-2 p-2 -m-2" data-testid="button-followers">
                  <div className="text-2xl font-mono font-bold" data-testid="text-followers">
                    {data.followersCount}
                  </div>
                  <div className="text-sm text-muted-foreground">Followers</div>
                </button>
              </SheetTrigger>
              <SheetContent>
                <SheetHeader>
                  <SheetTitle className="font-mono">Followers</SheetTitle>
                </SheetHeader>
                <div className="mt-6 space-y-2">
                  {followers && followers.length > 0 ? (
                    followers.map((follower) => (
                      <div key={follower.id} className="flex items-center justify-between p-3 border border-border">
                        <Link href={`/profile/${follower.id}`}>
                          <button className="flex items-center gap-3 hover-elevate active-elevate-2 p-2 -m-2" data-testid={`follower-${follower.id}`}>
                            <RankTag rank={follower.rank as any} />
                            <span className="font-mono font-semibold">
                              <UsernameBadge username={follower.username} isPremium={follower.isPremium} />
                            </span>
                          </button>
                        </Link>
                        {isOwnProfile && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => removeFollowerMutation.mutate(follower.id)}
                            disabled={removeFollowerMutation.isPending}
                            data-testid={`button-remove-${follower.id}`}
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="text-sm text-muted-foreground text-center py-8">
                      No followers yet
                    </div>
                  )}
                </div>
              </SheetContent>
            </Sheet>

            <Sheet open={followingOpen} onOpenChange={setFollowingOpen}>
              <SheetTrigger asChild>
                <button className="space-y-1 text-left hover-elevate active-elevate-2 p-2 -m-2" data-testid="button-following">
                  <div className="text-2xl font-mono font-bold" data-testid="text-following">
                    {data.followingCount}
                  </div>
                  <div className="text-sm text-muted-foreground">Following</div>
                </button>
              </SheetTrigger>
              <SheetContent>
                <SheetHeader>
                  <SheetTitle className="font-mono">Following</SheetTitle>
                </SheetHeader>
                <div className="mt-6 space-y-2">
                  {following && following.length > 0 ? (
                    following.map((user) => (
                      <div key={user.id} className="flex items-center justify-between p-3 border border-border">
                        <Link href={`/profile/${user.id}`}>
                          <button className="flex items-center gap-3 hover-elevate active-elevate-2 p-2 -m-2" data-testid={`following-${user.id}`}>
                            <RankTag rank={user.rank as any} />
                            <span className="font-mono font-semibold">
                              <UsernameBadge username={user.username} isPremium={user.isPremium} />
                            </span>
                          </button>
                        </Link>
                        {isOwnProfile && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => unfollowMutation.mutate(user.id)}
                            disabled={unfollowMutation.isPending}
                            data-testid={`button-unfollow-${user.id}`}
                          >
                            Unfollow
                          </Button>
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="text-sm text-muted-foreground text-center py-8">
                      Not following anyone yet
                    </div>
                  )}
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </CardContent>
      </Card>

      {isOwnProfile && (
        <>
          <PowerUpInventory isPremium={data.user.isPremium || false} />
          {!data.user.isPremium && <PremiumBenefits />}
        </>
      )}

      <Card>
        <CardContent className="pt-6">
          <div>
            <h3 className="font-mono font-bold mb-3">Achievements</h3>
            <div className="flex flex-wrap gap-2">
              {data.achievements.length === 0 ? (
                <div className="text-sm text-muted-foreground">No achievements yet</div>
              ) : (
                [...data.achievements]
                  .sort((a, b) => {
                    // Sort by season (highest/current first), then by tier
                    const seasonA = getNormalizedSeason(a);
                    const seasonB = getNormalizedSeason(b);
                    if (seasonA !== seasonB) {
                      return seasonB - seasonA; // Higher season first
                    }
                    const tierOrder = { BRONZE: 1, SILVER: 2, GOLD: 3, PLATINUM: 4, SPECIAL: 5 };
                    return (tierOrder[a.tier as keyof typeof tierOrder] || 0) - (tierOrder[b.tier as keyof typeof tierOrder] || 0);
                  })
                  .map((achievement) => {
                    const season = getNormalizedSeason(achievement);
                    const showSeasonBadge = season !== 2; // Don't show badge for current season (S2)
                    
                    return (
                      <div key={achievement.id} className="relative">
                        <Badge
                          className={`font-mono ${getTierBadgeClass(achievement.tier)}`}
                          data-testid={`achievement-${achievement.id}`}
                        >
                          {achievement.title}
                        </Badge>
                        {showSeasonBadge && (
                          <Badge 
                            className="absolute -top-1 -right-1 h-4 px-1 text-[9px] bg-muted-foreground/80 text-white border-0"
                            data-testid={`season-badge-${achievement.id}`}
                          >
                            S{season}
                          </Badge>
                        )}
                      </div>
                    );
                  })
              )}
            </div>
          </div>

          {isAuthenticated && (
            <div className="border-t border-border pt-6">
              <h3 className="font-mono font-bold mb-3">
                Recent Picks
              </h3>
              <div className="space-y-2 max-h-96 overflow-y-auto pr-2">
                {data.recentPicks.length === 0 ? (
                  <div className="text-sm text-muted-foreground">
                    No picks yet
                  </div>
                ) : (
                  data.recentPicks.map((pick, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between p-3 border border-border text-sm"
                      data-testid={`recent-pick-${i}`}
                    >
                      <div className="font-mono">
                        <span className={pick.machinePick === "HOME" ? "underline" : ""}>
                          {pick.homeTeam}
                        </span>
                        {" @ "}
                        <span className={pick.machinePick === "AWAY" ? "underline" : ""}>
                          {pick.awayTeam}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {pick.confidenceLevel === "HIGH" && (
                          <Badge className="bg-destructive/20 text-destructive border-destructive font-mono text-xs" data-testid={`badge-confidence-${i}`}>
                            [ HIGH ]
                          </Badge>
                        )}
                        {pick.confidenceLevel === "MEDIUM" && (
                          <Badge className="bg-yellow-500/20 text-yellow-400 border-yellow-500 font-mono text-xs" data-testid={`badge-confidence-${i}`}>
                            [ MED ]
                          </Badge>
                        )}
                        {pick.isGold ? (
                          <Badge className="bg-yellow-600 dark:bg-yellow-500 text-black font-mono text-xs" data-testid={`badge-gold-${i}`}>
                            [ GOLD ]
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">{pick.choice}</span>
                        )}
                        {pick.wasCorrect !== null && pick.wasCorrect !== undefined ? (
                          <>
                            <span
                              className={
                                pick.wasCorrect ? "text-green-500" : "text-destructive"
                              }
                            >
                              {pick.wasCorrect ? "✓" : "✗"}
                            </span>
                            {pick.starsDelta !== null && pick.starsDelta !== undefined && (
                              <span
                                className={`font-mono font-bold ${
                                  pick.starsDelta > 0 ? "text-green-500" : pick.starsDelta < 0 ? "text-destructive" : "text-muted-foreground"
                                }`}
                                data-testid={`stars-delta-${i}`}
                              >
                                {pick.starsDelta > 0 ? "+" : ""}{pick.starsDelta}★
                              </span>
                            )}
                          </>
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
          )}
        </CardContent>
      </Card>
    </div>
  );
}
