// Shared rank system utilities for both client and server

export type BaseRank = "Rookie" | "Challenger" | "Elite" | "Master" | "Legend" | "Oracle" | "Sage" | "Prophet";
export type RankTier = 1 | 2 | 3;
export type TieredRank = `${BaseRank} I` | `${BaseRank} II` | `${BaseRank} III`;

// Tiered rank system with progressive difficulty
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
  "Prophet I": 2900,
  "Prophet II": 3500,
  "Prophet III": 4200,
};

// Extract base rank name (without tier)
export function getBaseRank(rank: string): BaseRank {
  const baseRank = rank.replace(/ (I|II|III)$/, "");
  return baseRank as BaseRank;
}

// Get the tier number (1, 2, or 3)
export function getRankTier(rank: string): RankTier {
  if (rank.includes(" III")) return 3;
  if (rank.includes(" II")) return 2;
  return 1;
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
    return `${baseRank} ${tier === 1 ? 'I' : tier === 2 ? 'II' : 'III'} ${tierIndicator}`;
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
  return `${abbrev}-${tier === 1 ? 'I' : tier === 2 ? 'II' : 'III'}`;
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

// Calculate rank from stars
export function calculateRank(stars: number): TieredRank {
  const sortedRanks = Object.entries(RANK_THRESHOLDS)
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

// Get stars needed for next rank
export function getStarsToNextRank(currentStars: number): { nextRank: string; starsNeeded: number } | null {
  const currentRank = calculateRank(currentStars);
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
