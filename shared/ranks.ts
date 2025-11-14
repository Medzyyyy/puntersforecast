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

// Tiered rank system with progressive difficulty (Rookie-Sage capped at tier III)
export const RANK_THRESHOLDS: Record<string, number> = {
  "Rookie I": 0,
  "Rookie II": 10,
  "Rookie III": 25,
  "Challenger I": 45,
  "Challenger II": 65,
  "Challenger III": 95,
  "Elite I": 125,
  "Elite II": 160,
  "Elite III": 205,
  "Master I": 260,
  "Master II": 330,
  "Master III": 410,
  "Legend I": 500,
  "Legend II": 650,
  "Legend III": 800,
  "Oracle I": 1000,
  "Oracle II": 1200,
  "Oracle III": 1400,
  "Sage I": 1700,
  "Sage II": 2000,
  "Sage III": 2400,
  // Prophet ranks start at tier I and continue infinitely with 1000 stars per rank
  // Prophet I-III at fixed thresholds, Prophet IV+ uses +1000★ per tier
  "Prophet I": 4200,
  "Prophet II": 5200,
  "Prophet III": 6200,
  // Prophet IV+ calculated dynamically: 4200 + (tier - 1) * 1000
};

// Calculate Prophet rank threshold dynamically
export function getProphetThreshold(tier: number): number {
  if (tier <= 3) {
    return RANK_THRESHOLDS[`Prophet ${toRomanNumeral(tier)}`];
  }
  // Prophet IV+ = Prophet I (4200) + (tier - 1) * 1000
  // Prophet IV: 4200 + (4-1)*1000 = 7200★
  // Prophet X: 4200 + (10-1)*1000 = 13200★
  return 4200 + (tier - 1) * 1000;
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
  // Check if in Prophet range (4200+)
  if (stars >= RANK_THRESHOLDS["Prophet I"]) {
    // Calculate Prophet tier dynamically based on getProphetThreshold
    if (stars < RANK_THRESHOLDS["Prophet II"]) return "Prophet I";
    if (stars < RANK_THRESHOLDS["Prophet III"]) return "Prophet II";
    
    // Prophet III+ calculated dynamically
    // Prophet I starts at 4200, each tier requires +1000 stars
    // tier = 1 + floor((stars - 4200) / 1000)
    const starsAboveProphetI = stars - RANK_THRESHOLDS["Prophet I"];
    const tier = 1 + Math.floor(starsAboveProphetI / 1000);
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

// Get stars needed for next rank (supports unlimited Prophet progression)
export function getStarsToNextRank(currentStars: number): { nextRank: string; starsNeeded: number } | null {
  const currentRank = calculateRank(currentStars);
  const baseRank = getBaseRank(currentRank);
  
  // Special handling for Prophet ranks (unlimited progression)
  if (baseRank === "Prophet") {
    const currentTier = getRankTier(currentRank);
    const nextTier = currentTier + 1;
    const nextThreshold = getProphetThreshold(nextTier);
    
    return {
      nextRank: `Prophet ${toRomanNumeral(nextTier)}`,
      starsNeeded: nextThreshold - currentStars,
    };
  }
  
  // For non-Prophet ranks, use the static threshold table
  const sortedRanks = Object.entries(RANK_THRESHOLDS)
    .sort(([, a], [, b]) => a - b);
  
  for (let i = 0; i < sortedRanks.length; i++) {
    const [rank, threshold] = sortedRanks[i];
    if (rank === currentRank && i < sortedRanks.length - 1) {
      const [nextRank, nextThreshold] = sortedRanks[i + 1];
      return {
        nextRank,
        starsNeeded: nextThreshold - currentStars,
      };
    }
  }
  
  // If we're at Sage III, next is Prophet I
  if (currentRank === "Sage III") {
    return {
      nextRank: "Prophet I",
      starsNeeded: RANK_THRESHOLDS["Prophet I"] - currentStars,
    };
  }
  
  return null;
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
