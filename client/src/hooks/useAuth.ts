import { useQuery } from "@tanstack/react-query";

export type AuthUser = {
  id: string;
  email: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  rank: string;
  stars: number;
  currentStreak: number;
  bestStreak: number;
  profileImageUrl: string | null;
  canChangePassword: boolean;
  emailNotifications: boolean;
  notifyRankUp: boolean;
  notifyAchievement: boolean;
  notifyMatchStart: boolean;
  notifyFollowerPick: boolean;
  subscriptionStatus: string;
  subscriptionTier: string | null;
  subscriptionExpiresAt: string | null;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  role: "superadmin" | "admin" | "analyst" | "moderator" | "user";
};

export function useAuth() {
  const { data: user, isLoading } = useQuery<AuthUser>({
    queryKey: ["/api/auth/user"],
    retry: false,
  });

  const subActive = user?.subscriptionStatus === 'active' || user?.subscriptionStatus === 'trialing';
  const subNotExpired = !user?.subscriptionExpiresAt
    || new Date(user.subscriptionExpiresAt).getTime() > Date.now();
  const isPremium = subActive && subNotExpired;
  const isAdmin = user?.role === "admin" || user?.role === "superadmin";
  const isModerator = user?.role === "moderator";
  const isSuperAdmin = user?.role === "superadmin";
  const isAnalyst = user?.role === "analyst";

  return {
    user,
    isLoading,
    isAuthenticated: !!user,
    isPremium,
    isAdmin,
    isModerator,
    isSuperAdmin,
    isAnalyst,
  };
}
