import { storage } from "./storage";

// Bounty reward configuration
export const REWARD_TABLE = {
  common: ['second_chance', 'consensus_peek', 'insight_peek'],
  rare: ['safety_net', 'scout_day_pass', 'hint_token'],
  epic: ['streak_shield', 'rank_decay_shield', 'upset_radar'],
} as const;

type Rarity = keyof typeof REWARD_TABLE;

// Weighted random selection
function weightedPick(weights: Record<string, number>): string {
  const totalWeight = Object.values(weights).reduce((sum, w) => sum + w, 0);
  let random = Math.random() * totalWeight;
  
  for (const [key, weight] of Object.entries(weights)) {
    random -= weight;
    if (random <= 0) {
      return key;
    }
  }
  
  return Object.keys(weights)[0];
}

// Random choice from array (accepts readonly arrays)
function randomChoice<T>(array: readonly T[]): T {
  return array[Math.floor(Math.random() * array.length)];
}

// Roll rarity based on user tier
function rollRarity(tier: 'assist' | 'standard' | 'leader' | 'baseline', loginStreak?: number): Rarity {
  let commonChance = 0.60;
  let rareChance = 0.30;
  let epicChance = 0.10;
  
  // Small boost for assist tier
  if (tier === 'assist') {
    commonChance = 0.55;
    rareChance = 0.35;
    epicChance = 0.10;
  }
  
  // Login streak bonuses
  if (loginStreak && loginStreak >= 7) {
    epicChance += 0.05;
    commonChance -= 0.05;
  } else if (loginStreak && loginStreak >= 3) {
    rareChance += 0.05;
    commonChance -= 0.05;
  }
  
  const rarity = weightedPick({
    common: commonChance,
    rare: rareChance,
    epic: epicChance,
  });
  
  return rarity as Rarity;
}

// Grant bounty reward to user
export async function grantBountyReward(userId: string, loginStreak?: number): Promise<{
  rarity: Rarity;
  reward: string;
  powerUpType: string;
}> {
  const tier = await storage.getUtilityTier(userId, 'weekly');
  const rarity = rollRarity(tier, loginStreak);
  const pool = REWARD_TABLE[rarity];
  const reward: string = randomChoice(pool);
  
  await storage.grantPowerUp(userId, reward, 1);
  
  return { rarity, reward, powerUpType: reward };
}

// Get power-up display information
export function getPowerUpInfo(powerUpType: string): {
  name: string;
  description: string;
  rarity: Rarity;
} {
  const rarityMap: Record<string, Rarity> = {};
  
  for (const [rarity, types] of Object.entries(REWARD_TABLE)) {
    for (const type of types) {
      rarityMap[type] = rarity as Rarity;
    }
  }
  
  const nameMap: Record<string, string> = {
    second_chance: 'Second Chance',
    consensus_peek: 'Consensus Peek',
    insight_peek: 'Insight Peek',
    safety_net: 'Safety Net',
    scout_day_pass: 'Scout Day Pass',
    hint_token: 'Hint Token',
    streak_shield: 'Streak Shield',
    rank_decay_shield: 'Rank Decay Shield',
    upset_radar: 'Upset Radar',
  };
  
  const descriptionMap: Record<string, string> = {
    second_chance: 'Change your pick before match starts',
    consensus_peek: 'See community opinion snapshot',
    insight_peek: 'View AI reasoning for 1 match',
    safety_net: 'Prevents 1 wrong-pick loss (still records loss)',
    scout_day_pass: 'All analyses visible today',
    hint_token: 'Reveals key stat for a match',
    streak_shield: 'Protect login streak for 7 days',
    rank_decay_shield: 'Freeze rank for 14 days',
    upset_radar: 'Flag 1 likely upset this week',
  };
  
  return {
    name: nameMap[powerUpType] || powerUpType,
    description: descriptionMap[powerUpType] || 'Unknown power-up',
    rarity: rarityMap[powerUpType] || 'common',
  };
}
