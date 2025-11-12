import { useQuery } from "@tanstack/react-query";
import type { User } from "@shared/schema";

function isPremiumUser(user: User | undefined | null): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;
  
  // Match backend logic: any tier with active status is premium
  if (user.subscriptionStatus === "active" && user.subscriptionTier) {
    if (!user.subscriptionExpiresAt) return true; // Lifetime subscription
    const expiresAt = new Date(user.subscriptionExpiresAt);
    return expiresAt > new Date();
  }
  
  return false;
}

export function useAuth() {
  const { data: user, isLoading } = useQuery<User>({
    queryKey: ["/api/auth/user"],
    retry: false,
  });

  return {
    user,
    isLoading,
    isAuthenticated: !!user,
    isPremium: isPremiumUser(user),
  };
}
