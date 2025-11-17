// Shared rank system utilities for both client and server

export type BaseRank = "Rookie" | "Challenger" | "Elite" | "Master" | "Legend" | "Oracle" | "Sage" | "Prophet";
export type RankTier = number; // Unlimited tiers for Prophet ranks
export type TieredRank = string; // Dynamic string for unlimited Prophet progression

// Convert number to Roman numeral (supports I-X and beyond)
export function toRomanNumeral(num: number): string {
  const romanNumerals: [number, string][] = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
  ];
  
  let result = '';
  for (const [value, numeral] of romanNumerals) {
    while (num >= value) {
      result += numeral;
      num -= value;
    }
  }
  return result;
}

// Convert Roman numeral to number
export function fromRomanNumeral(roman: string): number {
  const romanMap: Record<string, number> = {
    'I': 1, 'V': 5, 'X': 10, 'L': 50,
    'C': 100, 'D': 500, 'M': 1000
  };
  
  let result = 0;
  for (let i = 0; i < roman.length; i++) {
    const current = romanMap[roman[i]];
    const next = romanMap[roman[i + 1]];
    if (next && current < next) {
      result -= current;
    } else {
      result += current;
    }
  }
  return result;
}

// Tiered rank system with balanced progressive difficulty
// Rookie-Challenger: I-III (3 tiers) - Quick start (15-35 star jumps)
// Elite-Master: I-IV (4 tiers) - Steady climb (40-75 star jumps)
// Legend: I-V (5 tiers) - Major achievements (40 star jumps)
// Oracle-Sage: I-V (5 tiers each) - Elite mastery (19-25 star jumps)
// Prophet: Unlimited tiers (tier × 1000 formula)
export const RANK_THRESHOLDS: Record<string, number> = {
  "Rookie I": 0,
  "Rookie II": 15,
  "Rookie III": 35,
  "Challenger I": 60,
  "Challenger II": 90,
  "Challenger III": 125,
  "Elite I": 165,
  "Elite II": 210,
  "Elite III": 260,
  "Elite IV": 315,
  "Master I": 375,
  "Master II": 440,
  "Master III": 510,
  "Master IV": 585,
  "Legend I": 625,
  "Legend II": 665,
  "Legend III": 705,
  "Legend IV": 745,
  "Legend V": 785,
  "Oracle I": 804,
  "Oracle II": 823,
  "Oracle III": 842,
  "Oracle IV": 861,
  "Oracle V": 880,
  "Sage I": 899,
  "Sage II": 918,
  "Sage III": 937,
  "Sage IV": 956,
  "Sage V": 975,
  // Prophet ranks use simple formula: tier × 1000 stars
  "Prophet I": 1000,
  "Prophet II": 2000,
  "Prophet III": 3000,
  // Prophet IV+: tier × 1000 (Prophet IV = 4000★, Prophet X = 10000★)
};

// Calculate Prophet rank threshold dynamically using tier × 1000 formula
export function getProphetThreshold(tier: number): number {
  // Simple formula: Prophet tier N = N × 1000 stars
  // Prophet I: 1 × 1000 = 1000★
  // Prophet IV: 4 × 1000 = 4000★
  // Prophet X: 10 × 1000 = 10000★
  return tier * 1000;
}

// Extract base rank name (without tier)
export function getBaseRank(rank: string): BaseRank {
  // Remove any Roman numeral tier suffix
  const baseRank = rank.replace(/ [IVXLCDM]+$/, "");
  return baseRank as BaseRank;
}

// Get the tier number (supports unlimited tiers for Prophet)
export function getRankTier(rank: string): RankTier {
  const match = rank.match(/ ([IVXLCDM]+)$/);
  if (!match) return 1;
  
  const romanNumeral = match[1];
  const tier = fromRomanNumeral(romanNumeral);
  
  // Validate: tier must be positive
  if (!tier || tier < 1) return 1;
  
  return tier;
}

// Get tier indicator (★, ★★, or ★★★)
export function getTierIndicator(rank: string): string {
  const tier = getRankTier(rank);
  return "★".repeat(tier);
}

// Format rank label with tier indicator
export function formatRankLabel(rank: string, includeTierStars: boolean = false): string {
  if (includeTierStars) {
    const baseRank = getBaseRank(rank);
    const tierIndicator = getTierIndicator(rank);
    const tier = getRankTier(rank);
    return `${baseRank} ${toRomanNumeral(tier)} ${tierIndicator}`;
  }
  return rank;
}

// Format rank abbreviation with tier
export function formatRankAbbreviation(rank: string): string {
  const baseRank = getBaseRank(rank);
  const tier = getRankTier(rank);
  const abbreviations: Record<BaseRank, string> = {
    Rookie: "RKE",
    Challenger: "CHL",
    Elite: "ELT",
    Master: "MTR",
    Legend: "LGD",
    Oracle: "ORC",
    Sage: "SGE",
    Prophet: "PRO",
  };
  const abbrev = abbreviations[baseRank] || "RKE";
  return `${abbrev}-${toRomanNumeral(tier)}`;
}

// Normalize legacy rank names to tiered format
export function normalizeRank(rank: string | undefined | null): TieredRank {
  if (!rank) return "Rookie I";
  
  // If already tiered, return as-is
  if (rank.includes(" I") || rank.includes(" II") || rank.includes(" III")) {
    return rank as TieredRank;
  }
  
  // Handle legacy uppercase rank names
  const legacyMap: Record<string, TieredRank> = {
    ROOKIE: "Rookie I",
    APPRENTICE: "Challenger I",
    CHALLENGER: "Elite I",
    MASTER: "Master I",
    SLAYER: "Legend I",
    ORACLE: "Oracle I",
  };
  
  if (legacyMap[rank.toUpperCase()]) {
    return legacyMap[rank.toUpperCase()];
  }
  
  // Handle old single-tier rank names
  const oldTierMap: Record<string, TieredRank> = {
    Rookie: "Rookie I",
    Challenger: "Challenger I",
    Elite: "Elite I",
    Master: "Master I",
    Legend: "Legend I",
    Oracle: "Oracle I",
    Sage: "Sage I",
    Prophet: "Prophet I",
  };
  
  if (oldTierMap[rank]) {
    return oldTierMap[rank];
  }
  
  return rank as TieredRank;
}

// Calculate rank from stars (supports unlimited Prophet ranks)
export function calculateRank(stars: number): TieredRank {
  // Check if in Prophet range (1000+)
  if (stars >= RANK_THRESHOLDS["Prophet I"]) {
    // Calculate Prophet tier using simple formula: tier = floor(stars / 1000)
    // 1000 stars → tier 1 (Prophet I)
    // 2500 stars → tier 2 (Prophet II)
    // 10000 stars → tier 10 (Prophet X)
    const tier = Math.floor(stars / 1000);
    return `Prophet ${toRomanNumeral(tier)}` as TieredRank;
  }
  
  // For non-Prophet ranks, use the static threshold table
  const sortedRanks = Object.entries(RANK_THRESHOLDS)
    .filter(([rank]) => !rank.startsWith("Prophet"))
    .sort(([, a], [, b]) => b - a);
  
  for (const [rank, threshold] of sortedRanks) {
    if (stars >= threshold) {
      return rank as TieredRank;
    }
  }
  
  return "Rookie I";
}

// Alias for backwards compatibility
export const getRankFromStars = calculateRank;

// Get stars needed for next rank (uses within-tier stars with reset system)
export function getStarsToNextRank(
  rank: TieredRank,
  starsWithinTier: number
): { nextRank: string; starsNeeded: number; maxStars: number } | null {
  const maxStars = getStarsNeededForCurrentRank(rank);
  const nextRank = getNextRank(rank);
  
  if (!nextRank) {
    return null; // No more ranks (shouldn't happen with unlimited Prophet)
  }
  
  const starsNeeded = maxStars - starsWithinTier;
  
  return {
    nextRank,
    starsNeeded,
    maxStars,
  };
}

// Helper to get star progress info for UI display
export function getStarsProgress(
  rank: TieredRank,
  starsWithinTier: number
): {
  current: number;
  max: number;
  percentage: number;
  nextRank: string | null;
  starsNeeded: number;
  displayText: string;
} {
  const maxStars = getStarsNeededForCurrentRank(rank);
  
  // Defensive clamp for legacy data where stars might exceed max
  const clampedStars = Math.min(starsWithinTier, maxStars - 1);
  const nextRankInfo = getStarsToNextRank(rank, clampedStars);
  
  return {
    current: clampedStars,
    max: maxStars,
    percentage: Math.min((clampedStars / maxStars) * 100, 100),
    nextRank: nextRankInfo?.nextRank || null,
    starsNeeded: nextRankInfo?.starsNeeded || 0,
    displayText: `${rank} - ${clampedStars}★/${maxStars}★`,
  };
}

// Rank style metadata for UI components
export const rankStyles: Record<BaseRank, string> = {
  Rookie: "",
  Challenger: "",
  Elite: "",
  Master: "font-[500] [font-variant:small-caps]",
  Legend: "tracking-[1px]",
  Oracle: "",
  Sage: "tracking-[0.5px] font-[500]",
  Prophet: "tracking-[1.5px] font-bold",
};

// Rank colors (CSS classes)
export const rankColors: Record<BaseRank, string> = {
  Rookie: "text-rank-rookie",
  Challenger: "text-rank-apprentice",
  Elite: "text-rank-challenger",
  Master: "text-rank-master",
  Legend: "text-rank-slayer",
  Oracle: "text-rank-oracle",
  Sage: "text-rank-sage",
  Prophet: "text-rank-prophet",
};

// ===== NEW RESET SYSTEM FUNCTIONS =====

// Get stars needed to rank up from current rank (within-tier threshold)
export function getStarsNeededForCurrentRank(rank: TieredRank): number {
  const baseRank = getBaseRank(rank);
  
  // For Prophet ranks, always 1000 stars per tier
  if (baseRank === "Prophet") {
    return 1000;
  }
  
  // For non-Prophet ranks, calculate difference between current and next threshold
  const sortedRanks = Object.entries(RANK_THRESHOLDS)
    .filter(([r]) => !r.startsWith("Prophet"))
    .sort(([, a], [, b]) => a - b);
  
  const currentIndex = sortedRanks.findIndex(([r]) => r === rank);
  if (currentIndex === -1) return 1000; // Default for unknown ranks
  
  const currentThreshold = sortedRanks[currentIndex][1];
  
  // Check if there's a next non-Prophet rank
  if (currentIndex < sortedRanks.length - 1) {
    const nextThreshold = sortedRanks[currentIndex + 1][1];
    return nextThreshold - currentThreshold;
  }
  
  // If at Sage V (highest non-Prophet rank), next is Prophet I
  if (rank === "Sage V") {
    return RANK_THRESHOLDS["Prophet I"] - RANK_THRESHOLDS["Sage V"]; // 1000 - 975 = 25
  }
  
  return 1000; // Default
}

// Get next rank from current rank
export function getNextRank(rank: TieredRank): TieredRank | null {
  const baseRank = getBaseRank(rank);
  
  // For Prophet ranks, increment tier
  if (baseRank === "Prophet") {
    const currentTier = getRankTier(rank);
    return `Prophet ${toRomanNumeral(currentTier + 1)}` as TieredRank;
  }
  
  // For non-Prophet ranks, look up next in table
  const sortedRanks = Object.entries(RANK_THRESHOLDS)
    .filter(([r]) => !r.startsWith("Prophet"))
    .sort(([, a], [, b]) => a - b);
  
  const currentIndex = sortedRanks.findIndex(([r]) => r === rank);
  if (currentIndex === -1 || currentIndex === sortedRanks.length - 1) {
    // At Sage V (highest non-Prophet), next is Prophet I
    if (rank === "Sage V") return "Prophet I";
    return null;
  }
  
  return sortedRanks[currentIndex + 1][0] as TieredRank;
}

// Get previous rank from current rank (for demotion)
export function getPreviousRank(rank: TieredRank): TieredRank | null {
  const baseRank = getBaseRank(rank);
  
  // For Prophet ranks, decrement tier
  if (baseRank === "Prophet") {
    const currentTier = getRankTier(rank);
    if (currentTier === 1) return "Sage V"; // Prophet I → Sage V
    return `Prophet ${toRomanNumeral(currentTier - 1)}` as TieredRank;
  }
  
  // For non-Prophet ranks, look up previous in table
  const sortedRanks = Object.entries(RANK_THRESHOLDS)
    .filter(([r]) => !r.startsWith("Prophet"))
    .sort(([, a], [, b]) => a - b);
  
  const currentIndex = sortedRanks.findIndex(([r]) => r === rank);
  if (currentIndex === -1 || currentIndex === 0) {
    return null; // At lowest rank
  }
  
  return sortedRanks[currentIndex - 1][0] as TieredRank;
}

// Apply star delta with automatic rank promotion/demotion
export function applyStarDelta(
  currentRank: TieredRank,
  currentStars: number,
  delta: number
): { rank: TieredRank; stars: number; rankChanged: boolean; direction?: "promotion" | "demotion" } {
  let newStars = currentStars + delta;
  let newRank = currentRank;
  let rankChanged = false;
  let direction: "promotion" | "demotion" | undefined;
  
  // Handle promotions (positive overflow)
  while (newStars >= getStarsNeededForCurrentRank(newRank)) {
    const starsNeeded = getStarsNeededForCurrentRank(newRank);
    newStars -= starsNeeded; // Carry overflow to next tier
    const nextRank = getNextRank(newRank);
    if (!nextRank) break; // No more ranks to promote to
    newRank = nextRank;
    rankChanged = true;
    direction = "promotion";
  }
  
  // Handle demotions (negative underflow)
  while (newStars < 0) {
    const previousRank = getPreviousRank(newRank);
    if (!previousRank) {
      // At lowest rank, clamp to 0
      newStars = 0;
      break;
    }
    // Demote and add stars from previous tier
    newRank = previousRank;
    newStars += getStarsNeededForCurrentRank(previousRank);
    rankChanged = true;
    direction = "demotion";
  }
  
  return {
    rank: newRank,
    stars: Math.max(0, newStars), // Ensure never negative
    rankChanged,
    direction,
  };
}
