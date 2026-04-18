import { useQuery, useMutation } from "@tanstack/react-query";
import { useRoute, Link } from "wouter";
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
import { ChevronDown, ChevronUp, Copy, Share2, Flame, Target, Users, Award, TrendingUp, Gift } from "lucide-react";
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
    activityStreak?: number;
    bestActivityStreak?: number;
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

const streakColor = (n: number) => {
  if (n >= 8) return "text-red-500 dark:text-red-400";
  if (n >= 5) return "text-orange-500 dark:text-orange-400";
  if (n >= 3) return "text-green-500 dark:text-green-400";
  return "text-foreground";
};

const winRateColor = (pct: number) => {
  if (pct >= 60) return "text-green-500 dark:text-green-400";
  if (pct >= 50) return "text-amber-500 dark:text-amber-400";
  return "text-foreground";
};

const getTierBadgeClass = (tier: string) => {
  if (tier === "BRONZE") return "bg-orange-700 text-white";
  if (tier === "SILVER") return "bg-white text-black border border-border";
  if (tier === "GOLD") return "bg-rank-oracle text-black";
  if (tier === "PLATINUM") return "bg-pink-500 text-white";
  if (tier === "SPECIAL") return "bg-purple-600 text-white";
  return "bg-secondary text-secondary-foreground";
};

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
    queryKey: ["/api/referrals/me"],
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
    : "";

  const shareToTwitter = () => window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareMessage)}`, "_blank");
  const shareToWhatsApp = () => window.open(`https://wa.me/?text=${encodeURIComponent(shareMessage)}`, "_blank");
  const shareToFacebook = () => window.open(`https://www.facebook.com/sharer/sharer.php?quote=${encodeURIComponent(shareMessage)}&u=${encodeURIComponent(referralData?.shareUrl || "")}`, "_blank");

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
        toast({ title: "Unauthorized", description: "You are logged out. Logging in again...", variant: "destructive" });
        setTimeout(() => { window.location.href = "/api/login"; }, 500);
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
        <div className="font-mono text-[9px] tracking-[0.3em] text-muted-foreground animate-pulse">LOADING...</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="font-mono text-muted-foreground">User not found</div>
      </div>
    );
  }

  const sortedAchievements = [...data.achievements].sort((a, b) => {
    const tierOrder = { BRONZE: 1, SILVER: 2, GOLD: 3, PLATINUM: 4, SPECIAL: 5 };
    return (tierOrder[b.tier as keyof typeof tierOrder] || 0) - (tierOrder[a.tier as keyof typeof tierOrder] || 0);
  });
  const visibleAchievements = showAllAchievements ? sortedAchievements : sortedAchievements.slice(0, 4);
  const hiddenAchievements = sortedAchievements.length - 4;

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-5 space-y-3">

      {/* ── BREADCRUMB ─────────────────────────────────── */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-mono text-[9px] tracking-[0.3em] text-muted-foreground/50">PUNTERSFORECAST</span>
        <span className="text-muted-foreground/30 font-mono text-[9px]">·</span>
        <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground/50">PLAYER PROFILE</span>
      </div>

      {/* ── IDENTITY ───────────────────────────────────── */}
      <div className="flex items-start justify-between gap-4 flex-wrap pb-1">
        <div className="space-y-2 min-w-0 flex-1">
          <div className="flex items-center gap-3 flex-wrap min-w-0">
            <RankTag rank={data.user.rank as any} />
            <h1 className="font-mono font-black text-3xl sm:text-4xl leading-none min-w-0 overflow-hidden" data-testid="text-username">
              <UsernameBadge
                username={data.user.username}
                isPremium={data.user.isPremium || false}
                currentWeeklyChampion={data.user.currentWeeklyChampion}
                currentMonthlyChampion={data.user.currentMonthlyChampion}
                className="min-w-0 overflow-hidden"
              />
            </h1>
          </div>
          <div className="font-mono text-[10px] text-muted-foreground tracking-widest flex items-center gap-1.5 flex-wrap">
            <span>{data.user.rank.toUpperCase()} · {data.stats.totalPicks} PICKS MADE</span>
            {(data.user.activityStreak ?? 0) >= 2 && (
              <span
                className={`inline-flex items-center gap-1 ${streakColor(data.user.activityStreak ?? 0)}`}
                data-testid="text-header-activity-streak"
                title={`Predicted ${data.user.activityStreak} days in a row (best: ${data.user.bestActivityStreak ?? 0})`}
              >
                <span className="text-muted-foreground/40">·</span>
                <Flame className="w-2.5 h-2.5" />
                <span className="tabular-nums">{data.user.activityStreak} DAY STREAK</span>
              </span>
            )}
          </div>
        </div>
        {!isOwnProfile && (
          <Button
            onClick={() => !isAuthenticated ? showLoginModal() : followMutation.mutate()}
            disabled={followMutation.isPending}
            data-testid="button-follow"
            variant={data.isFollowing ? "outline" : "default"}
            className="shrink-0"
          >
            {data.isFollowing ? "Following" : isAuthenticated ? "Follow" : "Sign in to Follow"}
          </Button>
        )}
      </div>

      {/* ── THE NUMBERS ────────────────────────────────── */}
      <div className="border-2 border-border" data-testid="stats-panel">
        <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
          <Target className="w-3 h-3 text-muted-foreground" />
          <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">THE NUMBERS</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4">
          <div className="px-4 py-5 border-r border-b sm:border-b-0 border-border">
            <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">STARS</div>
            <div className="font-mono font-black text-3xl tabular-nums leading-none" data-testid="text-stars">
              {data.user.stars}<span className="text-muted-foreground font-normal text-lg ml-0.5">★</span>
            </div>
          </div>
          <div className="px-4 py-5 border-b sm:border-b-0 sm:border-r border-border">
            <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">WIN RATE</div>
            <div className={`font-mono font-black text-3xl tabular-nums leading-none ${winRateColor(data.stats.winRate)}`} data-testid="text-win-rate">
              {data.stats.winRate}<span className="text-muted-foreground font-normal text-lg ml-0.5">%</span>
            </div>
          </div>
          <div className="px-4 py-5 border-r border-border">
            <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">CORRECT / TOTAL</div>
            <div className="font-mono font-black leading-none" data-testid="text-picks">
              <span className="text-3xl text-green-500 dark:text-green-400 tabular-nums">{data.stats.correctPicks}</span>
              <span className="text-muted-foreground/40 text-xl mx-0.5">/</span>
              <span className="text-xl tabular-nums">{data.stats.totalPicks}</span>
            </div>
          </div>
          <div className="px-4 py-5">
            <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">STREAK</div>
            <div className="font-mono font-black leading-none" data-testid="text-streak">
              <span className={`text-3xl tabular-nums ${streakColor(data.user.currentStreak)}`}>{data.user.currentStreak}</span>
              <span className="text-muted-foreground/40 text-xl mx-0.5">/</span>
              <span className="text-xl tabular-nums">{data.user.bestStreak}</span>
            </div>
            <div className="font-mono text-[8px] text-muted-foreground/40 mt-1 tracking-widest">CUR / BEST</div>
          </div>
        </div>
      </div>

      {/* ── STREAK TRACKER ─────────────────────────────── */}
      {data.streaksByLeague && data.streaksByLeague.length > 0 && (
        <div className="border-2 border-border" data-testid="streak-tracker">
          <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
            <Flame className="w-3 h-3 text-muted-foreground" />
            <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">STREAK TRACKER</span>
            <span className="ml-auto font-mono text-[9px] text-muted-foreground/50 tracking-widest">CUR / BEST</span>
          </div>
          <div className="divide-y divide-border">
            {data.streaksByLeague.map(s => {
              const pct = s.bestStreak > 0 ? Math.round((s.currentStreak / s.bestStreak) * 100) : 0;
              const isOnFire = s.currentStreak >= 5;
              const isNewBest = s.currentStreak > 0 && s.currentStreak === s.bestStreak;
              return (
                <div key={s.league} className="px-4 py-3 flex items-center gap-3" data-testid={`streak-league-${s.league}`}>
                  <span className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground w-8 shrink-0">{s.league}</span>
                  <div className="flex-1 h-1 bg-muted rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${s.currentStreak >= 5 ? "bg-orange-500" : s.currentStreak >= 3 ? "bg-green-500" : "bg-muted-foreground/40"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {isOnFire && <Flame className="w-3 h-3 text-orange-500 shrink-0" />}
                  <div className="flex items-baseline gap-1 shrink-0">
                    <span className={`font-mono text-sm font-bold tabular-nums ${streakColor(s.currentStreak)}`}>{s.currentStreak}</span>
                    <span className="font-mono text-[10px] text-muted-foreground/40">/</span>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">{s.bestStreak}</span>
                  </div>
                  {isNewBest && s.currentStreak > 0 && (
                    <span className="font-mono text-[8px] tracking-widest text-orange-500 border border-orange-500/40 px-1 py-0.5 shrink-0">BEST</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── NETWORK ────────────────────────────────────── */}
      <div className="border-2 border-border" data-testid="network-panel">
        <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
          <Users className="w-3 h-3 text-muted-foreground" />
          <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">NETWORK</span>
        </div>
        <div className="grid grid-cols-2 divide-x divide-border">
          <Sheet open={followersOpen} onOpenChange={setFollowersOpen}>
            <SheetTrigger asChild>
              <button className="px-4 py-5 text-left hover-elevate active-elevate-2" data-testid="button-followers">
                <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">FOLLOWERS</div>
                <div className="font-mono font-black text-3xl tabular-nums leading-none" data-testid="text-followers">{data.followersCount}</div>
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
                  <div className="text-sm text-muted-foreground text-center py-8">No followers yet</div>
                )}
              </div>
            </SheetContent>
          </Sheet>

          <Sheet open={followingOpen} onOpenChange={setFollowingOpen}>
            <SheetTrigger asChild>
              <button className="px-4 py-5 text-left hover-elevate active-elevate-2" data-testid="button-following">
                <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">FOLLOWING</div>
                <div className="font-mono font-black text-3xl tabular-nums leading-none" data-testid="text-following">{data.followingCount}</div>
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
                  <div className="text-sm text-muted-foreground text-center py-8">Not following anyone yet</div>
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>

      {/* ── ACHIEVEMENTS ───────────────────────────────── */}
      {data.achievements.length > 0 && (
        <div className="border-2 border-border" data-testid="achievements-panel">
          <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
            <Award className="w-3 h-3 text-muted-foreground" />
            <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">ACHIEVEMENTS</span>
            <span className="ml-auto font-mono text-[9px] text-muted-foreground/50">{data.achievements.length} UNLOCKED</span>
          </div>
          <div className="p-4 flex flex-wrap gap-2 items-center">
            {visibleAchievements.map((achievement) => (
              <Badge
                key={achievement.id}
                className={`font-mono ${getTierBadgeClass(achievement.tier)}`}
                data-testid={`achievement-${achievement.id}`}
              >
                {achievement.title}
              </Badge>
            ))}
            {!showAllAchievements && hiddenAchievements > 0 && (
              <button
                onClick={() => setShowAllAchievements(true)}
                className="font-mono text-[9px] tracking-widest text-muted-foreground hover-elevate active-elevate-2 px-2 py-1 border border-border"
                data-testid="button-show-more-achievements"
              >
                +{hiddenAchievements} MORE
              </button>
            )}
            {showAllAchievements && hiddenAchievements > 0 && (
              <button
                onClick={() => setShowAllAchievements(false)}
                className="font-mono text-[9px] tracking-widest text-muted-foreground hover-elevate active-elevate-2 px-2 py-1 border border-border"
                data-testid="button-show-fewer-achievements"
              >
                SHOW LESS
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── RECENT PICKS ───────────────────────────────── */}
      {isAuthenticated && (
        <div className="border-2 border-border" data-testid="recent-picks-panel">
          <button
            onClick={() => setShowRecentPicks(v => !v)}
            className="w-full px-4 py-3 flex items-center gap-2 hover-elevate active-elevate-2"
            data-testid="button-toggle-recent-picks"
          >
            <TrendingUp className="w-3 h-3 text-muted-foreground" />
            <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">RECENT PICKS</span>
            {data.recentPicks.length > 0 && (
              <span className="ml-1 font-mono text-[9px] text-muted-foreground/50">{data.recentPicks.length} PICKS</span>
            )}
            {showRecentPicks
              ? <ChevronUp className="w-3 h-3 text-muted-foreground ml-auto" />
              : <ChevronDown className="w-3 h-3 text-muted-foreground ml-auto" />}
          </button>

          {showRecentPicks && (
            <div className="border-t-2 border-border divide-y divide-border">
              {data.recentPicks.length === 0 ? (
                <div className="px-4 py-8 font-mono text-xs text-muted-foreground text-center">No picks yet</div>
              ) : (
                data.recentPicks.map((pick, i) => {
                  const isCompleted = pick.matchStatus === "completed" || pick.matchStatus === "FINAL";
                  const rowContent = (
                    <div
                      className={`px-4 py-3 flex items-center justify-between gap-3${isCompleted ? " hover-elevate active-elevate-2 cursor-pointer" : ""}`}
                      data-testid={`recent-pick-${i}`}
                    >
                      <div className="font-mono text-xs min-w-0 truncate">
                        <span className={pick.machinePick === "HOME" ? "underline" : ""}>{pick.homeTeam}</span>
                        <span className="text-muted-foreground/40 mx-1">@</span>
                        <span className={pick.machinePick === "AWAY" ? "underline" : ""}>{pick.awayTeam}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                        {pick.confidenceLevel === "HIGH" && (
                          <Badge className="bg-destructive/20 text-destructive border-destructive font-mono text-[9px]" data-testid={`badge-confidence-${i}`}>HIGH</Badge>
                        )}
                        {pick.usedTripleThreat && (
                          <Badge className="bg-purple-500/20 text-purple-400 border-purple-500 font-mono text-[9px]" data-testid={`badge-triple-threat-${i}`}>3X</Badge>
                        )}
                        {pick.usedStreakProtection && (
                          <Badge className="bg-blue-500/20 text-blue-400 border-blue-500 font-mono text-[9px]" data-testid={`badge-streak-protection-${i}`}>SHIELD</Badge>
                        )}
                        {pick.isGold ? (
                          <Badge className="bg-yellow-600 dark:bg-yellow-500 text-black font-mono text-[9px]" data-testid={`badge-gold-${i}`}>GOLD</Badge>
                        ) : (
                          <span className="font-mono text-[9px] text-muted-foreground tracking-widest">{pick.choice}</span>
                        )}
                        {pick.wasCorrect !== null && pick.wasCorrect !== undefined ? (
                          <span className={`font-mono text-sm font-black ${pick.wasCorrect ? "text-green-500 dark:text-green-400" : "text-red-500 dark:text-red-400"}`}>
                            {pick.wasCorrect ? "✓" : "✗"}
                          </span>
                        ) : (
                          <span className="font-mono text-[9px] text-muted-foreground/40 tracking-widest">LIVE</span>
                        )}
                      </div>
                    </div>
                  );
                  return isCompleted ? (
                    <Link key={i} href={`/match/${pick.matchId}`}>{rowContent}</Link>
                  ) : (
                    <div key={i}>{rowContent}</div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* ── REFERRAL PROGRAM ───────────────────────────── */}
      {isOwnProfile && referralData && (
        <div className="border-2 border-border" data-testid="referral-panel">
          <button
            className="w-full px-4 py-3 flex items-center gap-2 hover-elevate active-elevate-2"
            onClick={() => setReferralOpen((o) => !o)}
            data-testid="button-toggle-referral"
          >
            <Gift className="w-3 h-3 text-muted-foreground" />
            <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">REFERRAL PROGRAM</span>
            <span className="ml-1 font-mono text-[9px] text-muted-foreground/50">
              {referralData.stats.completed} COMPLETED
            </span>
            {referralOpen
              ? <ChevronUp className="w-3 h-3 text-muted-foreground ml-auto" />
              : <ChevronDown className="w-3 h-3 text-muted-foreground ml-auto" />}
          </button>

          {referralOpen && (
            <div className="border-t-2 border-border p-4 space-y-4">
              {/* Code */}
              <div className="space-y-2">
                <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground">YOUR CODE</div>
                <div className="flex gap-2">
                  <div className="flex-1 bg-muted p-3 font-mono text-lg font-bold tracking-widest text-center" data-testid="text-referral-code">
                    {referralData.referralCode}
                  </div>
                  <Button size="icon" variant="outline" onClick={copyReferralCode} data-testid="button-copy-referral-code">
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {/* Share link */}
              <div className="space-y-2">
                <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground">SHARE LINK</div>
                <div className="flex gap-2">
                  <Input value={referralData.shareUrl} readOnly className="font-mono text-xs" data-testid="input-share-link" />
                  <Button size="icon" variant="outline" onClick={copyShareLink} data-testid="button-copy-share-link">
                    <Share2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {/* Social share */}
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={shareToTwitter} className="flex-1" data-testid="button-share-twitter">
                  <SiX className="h-4 w-4 mr-2" />X
                </Button>
                <Button variant="outline" size="sm" onClick={shareToWhatsApp} className="flex-1" data-testid="button-share-whatsapp">
                  <SiWhatsapp className="h-4 w-4 mr-2" />WhatsApp
                </Button>
                <Button variant="outline" size="sm" onClick={shareToFacebook} className="flex-1" data-testid="button-share-facebook">
                  <SiFacebook className="h-4 w-4 mr-2" />Facebook
                </Button>
              </div>

              <Separator />

              {/* Stats */}
              <div className="grid grid-cols-3 gap-0 border border-border divide-x divide-border">
                <div className="px-3 py-4 text-center">
                  <div className="font-mono font-black text-2xl tabular-nums" data-testid="text-referral-total">{referralData.stats.total}</div>
                  <div className="font-mono text-[9px] tracking-widest text-muted-foreground mt-1">TOTAL</div>
                </div>
                <div className="px-3 py-4 text-center">
                  <div className="font-mono font-black text-2xl tabular-nums text-amber-500" data-testid="text-referral-pending">{referralData.stats.pending}</div>
                  <div className="font-mono text-[9px] tracking-widest text-muted-foreground mt-1">PENDING</div>
                </div>
                <div className="px-3 py-4 text-center">
                  <div className="font-mono font-black text-2xl tabular-nums text-green-500" data-testid="text-referral-completed">{referralData.stats.completed}</div>
                  <div className="font-mono text-[9px] tracking-widest text-muted-foreground mt-1">DONE</div>
                </div>
              </div>

              <div className="font-mono text-[9px] text-muted-foreground p-3 bg-muted/50 space-y-1.5 leading-relaxed">
                <p className="font-bold tracking-wider">HOW IT WORKS</p>
                <p>· New user gets 1★ on signup with your code</p>
                <p>· You get 1★ when they make 5+ picks (after 7 days)</p>
                <p>· Max 10 successful referrals per month</p>
              </div>
            </div>
          )}
        </div>
      )}

    </div>
  );
}
