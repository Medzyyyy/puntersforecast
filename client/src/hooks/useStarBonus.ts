import { useQuery } from '@tanstack/react-query';

interface StarBonus {
  winBonus: number;
  lossReduction: number;
  tier: 'baseline' | 'catchup' | 'standard' | 'leader';
}

export function useStarBonus(period: 'weekly' | 'monthly' = 'weekly') {
  return useQuery<StarBonus>({
    queryKey: ['/api/user/star-bonus', period],
    queryFn: async () => {
      const response = await fetch(`/api/user/star-bonus?period=${period}`, {
        credentials: 'include',
      });
      
      if (!response.ok) {
        throw new Error('Failed to fetch star bonus');
      }
      
      return response.json();
    },
    staleTime: 60000, // Cache for 1 minute
    retry: 2,
  });
}
