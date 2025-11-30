import { useQuery } from "@tanstack/react-query";
import type { User } from "@shared/schema";

export function useAuth() {
  const { data: user, isLoading } = useQuery<User>({
    queryKey: ["/api/auth/user"],
    retry: false,
  });

  const isPremium = user?.subscriptionStatus === 'active' || user?.subscriptionStatus === 'trialing';

  return {
    user,
    isLoading,
    isAuthenticated: !!user,
    isPremium,
  };
}
