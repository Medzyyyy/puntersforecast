import { useQuery, useMutation } from "@tanstack/react-query";
import { useRoute, Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { RankTag } from "@/components/RankTag";
import { UsernameBadge } from "@/components/UsernameBadge";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { isUnauthorizedError } from "@/lib/authUtils";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ChevronDown, ChevronUp, Copy, Share2, Flame } from "lucide-react";
import { SiX, SiWhatsapp, SiFacebook } from "react-icons/si";
import { useState } from "react";

interface FollowerUser {
  id: string;
  username: string;
  rank: string;
  stars: number;
  isPremium: boolean;
  currentWeeklyChampion?: boolean;
  currentMonthlyChampion?: boolean;
}

interface ProfileData {
  user: {
    id: string;
    username: string;
    rank: string;
    stars: number;
    currentStreak: number;
    bestStreak: number;
    weeklyWinCount: number;
    isPremium?: boolean;
    currentWeeklyChampion?: boolean;
    currentMonthlyChampion?: boolean;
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
    matchStatus?: string;
    choice: string;
    machinePick?: string;
    wasCorrect?: boolean | null;
    starsDelta?: number | null;
    isGold?: boolean;
    confidenceLevel?: "LOW" | "MEDIUM" | "HIGH";
    usedTripleThreat?: boolean;
    usedStreakProtection?: boolean;
  }>;
  isFollowing?: boolean;
  canMessage?: boolean;
  followersCount: number;
  followingCount: number;
  streaksByLeague?: Array<{ league: string; currentStreak: number; bestStreak: number }>;
}

export default function Profile() {
  const [, params] = useRoute("/profile/:id");
  const { user: currentUser, isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();
  const { toast } = useToast();
  const [followersOpen, setFollowersOpen] = useState(false);
  const [followingOpen, setFollowingOpen] = useState(false);
  const [referralOpen, setReferralOpen] = useState(false);
  const [showAllAchievements, setShowAllAchievements] = useState(false);
  const [showRecentPicks, setShowRecentPicks] = useState(false);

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

  const isOwnProfile = currentUser?.id === params?.id;

  const { data: referralData } = useQuery<{
    referralCode: string;
    stats: { pending: number; completed: number; total: number };
    shareUrl: string;
  }>({
    queryKey: ['/api/referrals/me'],
    enabled: isOwnProfile && isAuthenticated,
  });

  const copyReferralCode = () => {
    if (referralData?.referralCode) {
      navigator.clipboard.writeText(referralData.referralCode);
      toast({ title: "Copied!", description: "Referral code copied to clipboard" });
    }
  };

  const copyShareLink = () => {
    if (referralData?.shareUrl) {
      navigator.clipboard.writeText(referralData.shareUrl);
      toast({ title: "Copied!", description: "Share link copied to clipboard" });
    }
  };

  const shareMessage = referralData?.referralCode
    ? `Join me on PuntersForecast and we both get a bonus star! Use code: ${referralData.referralCode} - Free sports predictions & leaderboard competitions: ${referralData.shareUrl}`
    : '';

  const shareToTwitter = () => window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareMessage)}`, '_blank');
  const shareToWhatsApp = () => window.open(`https://wa.me/?text=${encodeURIComponent(shareMessage)}`, '_blank');
  const shareToFacebook = () => window.open(`https://www.facebook.com/sharer/sharer.php?quote=${encodeURIComponent(shareMessage)}&u=${encodeURIComponent(referralData?.shareUrl || '')}`, '_blank');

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

  return (
    <div className="container mx-auto py-8 px-4 max-w-4xl">
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="shrink-0">
                  <RankTag rank={data.user.rank as any} />
                </div>
                <CardTitle className="text-2xl font-mono min-w-0 overflow-hidden" data-testid="text-username">
                  <UsernameBadge
                    username={data.user.username}
                    isPremium={data.user.isPremium || false}
                    currentWeeklyChampion={data.user.currentWeeklyChampion}
                    currentMonthlyChampion={data.user.currentMonthlyChampion}
                    className="min-w-0 overflow-hidden"
                  />
                </CardTitle>
              </div>
            </div>

            {!isOwnProfile && (
              <div className="shrink-0">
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

          {/* ── STREAK TRACKER ────────────────────────────── */}
          {data.streaksByLeague && data.streaksByLeague.length > 0 && (() => {
            const streakColor = (n: number) => {
              if (n >= 8) return 'text-red-500 dark:text-red-400';
              if (n >= 5) return 'text-orange-500 dark:text-orange-400';
              if (n >= 3) return 'text-green-500 dark:text-green-400';
              return 'text-foreground';
            };
            return (
              <div className="border-2 border-border" data-testid="streak-tracker">
                {/* header */}
                <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
                  <Flame className="w-3 h-3 text-muted-foreground" />
                  <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">STREAK TRACKER</span>
                  <span className="ml-auto font-mono text-[9px] text-muted-foreground/50 tracking-widest">CUR / BEST</span>
                </div>
                {/* rows */}
                <div className="divide-y divide-border">
                  {data.streaksByLeague.map(s => {
                    const pct = s.bestStreak > 0 ? Math.round((s.currentStreak / s.bestStreak) * 100) : 0;
                    const isOnFire = s.currentStreak >= 5;
                    const isNewBest = s.currentStreak > 0 && s.currentStreak === s.bestStreak;
                    return (
                      <div key={s.league} className="px-4 py-3 flex items-center gap-3" data-testid={`streak-league-${s.league}`}>
                        {/* league */}
                        <span className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground w-8 shrink-0">{s.league}</span>
                        {/* bar */}
                        <div className="flex-1 h-1 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${s.currentStreak >= 5 ? 'bg-orange-500' : s.currentStreak >= 3 ? 'bg-green-500' : 'bg-muted-foreground/40'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        {/* flame badge for hot streaks */}
                        {isOnFire && (
                          <Flame className="w-3 h-3 text-orange-500 shrink-0" />
                        )}
                        {/* numbers */}
                        <div className="flex items-baseline gap-1 shrink-0">
                          <span className={`font-mono text-sm font-bold tabular-nums ${streakColor(s.currentStreak)}`}>{s.currentStreak}</span>
                          <span className="font-mono text-[10px] text-muted-foreground/40">/</span>
                          <span className="font-mono text-xs text-muted-foreground tabular-nums">{s.bestStreak}</span>
                        </div>
                        {/* new best tag */}
                        {isNewBest && s.currentStreak > 0 && (
                          <span className="font-mono text-[8px] tracking-widest text-orange-500 border border-orange-500/40 px-1 py-0.5 shrink-0">BEST</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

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
                        <Link href={`/profile/${follower.id}`} onClick={() => setFollowersOpen(false)}>
                          <button className="flex items-center gap-3 hover-elevate active-elevate-2 p-2 -m-2" data-testid={`follower-${follower.id}`}>
                            <RankTag rank={follower.rank as any} />
                            <span className="font-mono font-semibold">
                              <UsernameBadge 
                                username={follower.username} 
                                isPremium={follower.isPremium}
                                currentWeeklyChampion={follower.currentWeeklyChampion}
                                currentMonthlyChampion={follower.currentMonthlyChampion}
                              />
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
                        <Link href={`/profile/${user.id}`} onClick={() => setFollowingOpen(false)}>
                          <button className="flex items-center gap-3 hover-elevate active-elevate-2 p-2 -m-2" data-testid={`following-${user.id}`}>
                            <RankTag rank={user.rank as any} />
                            <span className="font-mono font-semibold">
                              <UsernameBadge 
                                username={user.username} 
                                isPremium={user.isPremium}
                                currentWeeklyChampion={user.currentWeeklyChampion}
                                currentMonthlyChampion={user.currentMonthlyChampion}
                              />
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

          <div className="border-t border-border pt-6">
            <h3 className="font-mono font-bold mb-3">Achievements</h3>
            {data.achievements.length === 0 ? (
              <div className="text-sm text-muted-foreground">No achievements yet</div>
            ) : (() => {
              const sorted = [...data.achievements].sort((a, b) => {
                const tierOrder = { BRONZE: 1, SILVER: 2, GOLD: 3, PLATINUM: 4, SPECIAL: 5 };
                return (tierOrder[b.tier as keyof typeof tierOrder] || 0) - (tierOrder[a.tier as keyof typeof tierOrder] || 0);
              });
              const visible = showAllAchievements ? sorted : sorted.slice(0, 3);
              const hidden = sorted.length - 3;
              return (
                <div className="flex flex-wrap gap-2 items-center">
                  {visible.map((achievement) => (
                    <Badge
                      key={achievement.id}
                      className={`font-mono ${getTierBadgeClass(achievement.tier)}`}
                      data-testid={`achievement-${achievement.id}`}
                    >
                      {achievement.title}
                    </Badge>
                  ))}
                  {!showAllAchievements && hidden > 0 && (
                    <button
                      onClick={() => setShowAllAchievements(true)}
                      className="font-mono text-[10px] tracking-widest text-muted-foreground hover-elevate active-elevate-2 px-2 py-1 border border-border"
                      data-testid="button-show-more-achievements"
                    >
                      +{hidden} MORE
                    </button>
                  )}
                  {showAllAchievements && hidden > 0 && (
                    <button
                      onClick={() => setShowAllAchievements(false)}
                      className="font-mono text-[10px] tracking-widest text-muted-foreground hover-elevate active-elevate-2 px-2 py-1 border border-border"
                      data-testid="button-show-fewer-achievements"
                    >
                      SHOW LESS
                    </button>
                  )}
                </div>
              );
            })()}
          </div>

          {isOwnProfile && referralData && (
            <div className="border-t border-border pt-2">
              <button
                className="w-full flex items-center justify-between py-4 hover-elevate active-elevate-2 px-1 -mx-1"
                onClick={() => setReferralOpen((o) => !o)}
                data-testid="button-toggle-referral"
              >
                <div className="text-left">
                  <span className="font-mono font-bold text-sm">Referral Program</span>
                  <div className="text-xs text-muted-foreground font-mono mt-0.5">
                    {referralData.stats.completed} completed · {referralData.stats.pending} pending
                  </div>
                </div>
                {referralOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground shrink-0" /> : <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />}
              </button>

              {referralOpen && (
                <div className="space-y-4 pb-4">
                  <div className="space-y-2">
                    <div className="text-xs text-muted-foreground font-mono uppercase tracking-wider">Your Code</div>
                    <div className="flex gap-2">
                      <div className="flex-1 bg-muted p-3 font-mono text-lg font-bold tracking-widest text-center" data-testid="text-referral-code">
                        {referralData.referralCode}
                      </div>
                      <Button size="icon" variant="outline" onClick={copyReferralCode} data-testid="button-copy-referral-code">
                        <Copy className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs text-muted-foreground font-mono uppercase tracking-wider">Share Link</div>
                    <div className="flex gap-2">
                      <Input value={referralData.shareUrl} readOnly className="font-mono text-xs" data-testid="input-share-link" />
                      <Button size="icon" variant="outline" onClick={copyShareLink} data-testid="button-copy-share-link">
                        <Share2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={shareToTwitter} className="flex-1" data-testid="button-share-twitter">
                      <SiX className="h-4 w-4 mr-2" />X/Twitter
                    </Button>
                    <Button variant="outline" size="sm" onClick={shareToWhatsApp} className="flex-1" data-testid="button-share-whatsapp">
                      <SiWhatsapp className="h-4 w-4 mr-2" />WhatsApp
                    </Button>
                    <Button variant="outline" size="sm" onClick={shareToFacebook} className="flex-1" data-testid="button-share-facebook">
                      <SiFacebook className="h-4 w-4 mr-2" />Facebook
                    </Button>
                  </div>

                  <Separator />

                  <div className="grid grid-cols-3 gap-4 text-center">
                    <div>
                      <div className="text-2xl font-mono font-bold" data-testid="text-referral-total">{referralData.stats.total}</div>
                      <div className="text-xs text-muted-foreground font-mono">Total</div>
                    </div>
                    <div>
                      <div className="text-2xl font-mono font-bold text-amber-500" data-testid="text-referral-pending">{referralData.stats.pending}</div>
                      <div className="text-xs text-muted-foreground font-mono">Pending</div>
                    </div>
                    <div>
                      <div className="text-2xl font-mono font-bold text-green-500" data-testid="text-referral-completed">{referralData.stats.completed}</div>
                      <div className="text-xs text-muted-foreground font-mono">Completed</div>
                    </div>
                  </div>

                  <div className="text-xs text-muted-foreground font-mono p-3 bg-muted/50 space-y-1">
                    <p className="font-semibold">How it works:</p>
                    <p>· New user gets 1★ when they sign up with your code</p>
                    <p>· You get 1★ when they make 5+ predictions (after 7 days)</p>
                    <p>· Max 10 successful referrals per month</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {isAuthenticated && (
            <div className="border-t border-border pt-2">
              <button
                onClick={() => setShowRecentPicks(v => !v)}
                className="w-full flex items-center justify-between py-4 hover-elevate active-elevate-2 px-1 -mx-1"
                data-testid="button-toggle-recent-picks"
              >
                <div className="text-left">
                  <span className="font-mono text-[10px] tracking-widest text-muted-foreground">
                    {showRecentPicks ? 'HIDE RECENT PICKS' : 'SHOW RECENT PICKS'}
                  </span>
                  {!showRecentPicks && data.recentPicks.length > 0 && (
                    <div className="text-xs text-muted-foreground font-mono mt-0.5">
                      {data.recentPicks.length} pick{data.recentPicks.length !== 1 ? 's' : ''}
                    </div>
                  )}
                </div>
                {showRecentPicks ? <ChevronUp className="h-4 w-4 text-muted-foreground shrink-0" /> : <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />}
              </button>

              {showRecentPicks && (
              <div className="space-y-2 pb-4">
                {data.recentPicks.length === 0 ? (
                  <div className="text-sm text-muted-foreground">
                    No picks yet
                  </div>
                ) : (
                  data.recentPicks.map((pick, i) => {
                    const isCompleted = pick.matchStatus === 'completed' || pick.matchStatus === 'FINAL';
                    const rowContent = (
                      <div
                        className={`flex items-center justify-between p-3 border border-border text-sm${isCompleted ? " hover-elevate active-elevate-2 cursor-pointer" : ""}`}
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
                          {pick.usedTripleThreat && (
                            <Badge className="bg-purple-500/20 text-purple-400 border-purple-500 font-mono text-xs" data-testid={`badge-triple-threat-${i}`}>
                              [ TRIPLE THREAT ]
                            </Badge>
                          )}
                          {pick.usedStreakProtection && (
                            <Badge className="bg-blue-500/20 text-blue-400 border-blue-500 font-mono text-xs" data-testid={`badge-streak-protection-${i}`}>
                              [ PROTECTION ]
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
                              {pick.starsDelta !== null && pick.starsDelta !== undefined && pick.starsDelta > 0 && (
                                <span
                                  className="font-mono font-bold text-green-500"
                                  data-testid={`stars-delta-${i}`}
                                >
                                  +{pick.starsDelta}★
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
                    );
                    return isCompleted ? (
                      <Link key={i} href={`/completed/${pick.matchId}`}>
                        {rowContent}
                      </Link>
                    ) : (
                      <div key={i}>{rowContent}</div>
                    );
                  })
                )}
              </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
