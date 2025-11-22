import { useQuery } from "@tanstack/react-query";

export interface UtilityTierData {
  tier: 'assist' | 'standard' | 'leader' | 'baseline';
  allowances: {
    tier: 'assist' | 'standard' | 'leader' | 'baseline';
    bonusInsightPeeks: number;
    bonusConsensusPeeks: number;
    bonusSecondChances: number;
  };
}

export function useUtilityTier() {
  return useQuery<UtilityTierData>({
    queryKey: ['/api/user/utility-bonus'],
  });
}

export interface PowerUpInventoryItem {
  powerUpType: string;
  quantity: number;
}

export function usePowerUpInventory() {
  return useQuery<{ inventory: PowerUpInventoryItem[] }>({
    queryKey: ['/api/user/powerups'],
  });
}
