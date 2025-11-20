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
import CosmeticLoadoutModal from "@/components/CosmeticLoadoutModal";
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

interface Cosmetic {
  id: string;
  type: "BADGE" | "COLOR" | "TITLE";
  name: string;
  description: string;
  rarity: "COMMON" | "RARE" | "LEGENDARY";
  unlockMethod: "BOUNTY" | "ACHIEVEMENT" | "PREMIUM";
  cssData: Record<string, any>;
  unlocked: boolean;
  equipped: boolean;
  unlockedAt?: string | null;
}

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
  const [cosmeticModalOpen, setCosmeticModalOpen] = useState(false);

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

  // Fetch user's cosmetics collection
  const { data: cosmeticsData } = useQuery<{ cosmetics: Cosmetic[] }>({
    queryKey: ["/api/users", params?.id, "cosmetics"],
    enabled: !!params?.id,
  });

  const equipCosmeticMutation = useMutation({
    mutationFn: async (cosmeticId: string) => {
      await apiRequest("POST", `/api/cosmetics/${cosmeticId}/equip`, {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/users", params?.id, "cosmetics"] });
      toast({ description: "Cosmetic equipped successfully" });
    },
    onError: (error: any) => {
      const message = error.message || "Failed to equip cosmetic";
      toast({ description: message, variant: "destructive" });
    },
  });

  const unequipCosmeticMutation = useMutation({
    mutationFn: async (cosmeticId: string) => {
      await apiRequest("POST", `/api/cosmetics/${cosmeticId}/unequip`, {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/users", params?.id, "cosmetics"] });
      toast({ description: "Cosmetic unequipped successfully" });
    },
    onError: (error: any) => {
      const message = error.message || "Failed to unequip cosmetic";
      toast({ description: message, variant: "destructive" });
    },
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

  // Extract equipped cosmetics for display
  const equippedCosmetics = cosmeticsData?.cosmetics ? {
    badge: cosmeticsData.cosmetics.find(c => c.type === "BADGE" && c.equipped) || null,
    title: cosmeticsData.cosmetics.find(c => c.type === "TITLE" && c.equipped) || null,
    color: cosmeticsData.cosmetics.find(c => c.type === "COLOR" && c.equipped) || null,
  } : undefined;

  return (
    <div className="container mx-auto py-8 px-4 max-w-4xl">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <RankTag rank={data.user.rank as any} />
                <CardTitle className="text-2xl font-mono flex items-center gap-2" data-testid="text-username">
                  {isOwnProfile ? (
                    <button
                      onClick={() => setCosmeticModalOpen(true)}
                      className="hover-elevate active-elevate-2 transition-all"
                      data-testid="button-open-cosmetics"
                    >
                      <UsernameBadge 
                        username={data.user.username} 
                        isPremium={data.user.isPremium || false}
                        equippedCosmetics={equippedCosmetics}
                      />
                    </button>
                  ) : (
                    <UsernameBadge 
                      username={data.user.username} 
                      isPremium={data.user.isPremium || false}
                      equippedCosmetics={equippedCosmetics}
                    />
                  )}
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

      {cosmeticsData && cosmeticsData.cosmetics.length > 0 && (
        <Card>
          <CardContent className="pt-6">
            <h3 className="font-mono font-bold mb-3">Cosmetics Collection</h3>
            
            {/* Equipped Items */}
            <div className="mb-6">
              <h4 className="font-mono text-sm text-muted-foreground mb-2">EQUIPPED</h4>
              <div className="flex flex-wrap gap-2">
                {cosmeticsData.cosmetics.filter(c => c.equipped).length === 0 ? (
                  <div className="text-sm text-muted-foreground">No cosmetics equipped</div>
                ) : (
                  cosmeticsData.cosmetics.filter(c => c.equipped).map((cosmetic) => (
                    <div
                      key={cosmetic.id}
                      className="flex items-center gap-2 px-3 py-2 border border-border bg-card"
                      data-testid={`equipped-cosmetic-${cosmetic.id}`}
                    >
                      <span className="font-mono text-sm">{cosmetic.name}</span>
                      {isOwnProfile && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => unequipCosmeticMutation.mutate(cosmetic.id)}
                          disabled={unequipCosmeticMutation.isPending}
                          data-testid={`button-unequip-${cosmetic.id}`}
                        >
                          [X]
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Collection */}
            <div>
              <h4 className="font-mono text-sm text-muted-foreground mb-2">COLLECTION</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {cosmeticsData.cosmetics.filter(c => c.unlocked).map((cosmetic) => (
                  <div
                    key={cosmetic.id}
                    className="flex items-center justify-between p-3 border border-border"
                    data-testid={`cosmetic-${cosmetic.id}`}
                  >
                    <div>
                      <div className="font-mono text-sm font-bold">{cosmetic.name}</div>
                      <div className="text-xs text-muted-foreground">{cosmetic.description}</div>
                      <div className="flex gap-2 mt-1">
                        <Badge 
                          className={`font-mono text-xs ${
                            cosmetic.rarity === "LEGENDARY" ? "bg-purple-600 text-white" :
                            cosmetic.rarity === "RARE" ? "bg-cyan-600 text-white" :
                            "bg-green-600 text-white"
                          }`}
                          data-testid={`rarity-${cosmetic.id}`}
                        >
                          {cosmetic.rarity}
                        </Badge>
                        <Badge className="font-mono text-xs" variant="outline" data-testid={`type-${cosmetic.id}`}>
                          {cosmetic.type}
                        </Badge>
                      </div>
                    </div>
                    {isOwnProfile && (
                      <Button
                        size="sm"
                        variant={cosmetic.equipped ? "secondary" : "outline"}
                        onClick={() => {
                          if (cosmetic.equipped) {
                            unequipCosmeticMutation.mutate(cosmetic.id);
                          } else {
                            equipCosmeticMutation.mutate(cosmetic.id);
                          }
                        }}
                        disabled={equipCosmeticMutation.isPending || unequipCosmeticMutation.isPending}
                        data-testid={`button-toggle-${cosmetic.id}`}
                      >
                        {cosmetic.equipped ? "Equipped" : "Equip"}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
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
                    // Sort by tier
                    const tierOrder = { BRONZE: 1, SILVER: 2, GOLD: 3, PLATINUM: 4, SPECIAL: 5 };
                    return (tierOrder[a.tier as keyof typeof tierOrder] || 0) - (tierOrder[b.tier as keyof typeof tierOrder] || 0);
                  })
                  .map((achievement) => (
                    <Badge
                      key={achievement.id}
                      className={`font-mono ${getTierBadgeClass(achievement.tier)}`}
                      data-testid={`achievement-${achievement.id}`}
                    >
                      {achievement.title}
                    </Badge>
                  ))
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

      {/* Cosmetic Loadout Modal */}
      {isOwnProfile && (
        <CosmeticLoadoutModal
          isOpen={cosmeticModalOpen}
          onClose={() => setCosmeticModalOpen(false)}
          username={data.user.username}
          userId={data.user.id}
          isAdmin={currentUser?.isAdmin || false}
        />
      )}
    </div>
  );
}
