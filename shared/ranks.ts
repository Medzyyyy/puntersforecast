// Shared rank system utilities for both client and server

export type BaseRank = "Rookie" | "Challenger" | "Elite" | "Master" | "Legend" | "Oracle" | "Sage" | "Prophet";
export type RankTier = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10; // Extended for Prophet
export type TieredRank = 
  | `${BaseRank} I` | `${BaseRank} II` | `${BaseRank} III` 
  | `${BaseRank} IV` | `${BaseRank} V` | `${BaseRank} VI`
  | `${BaseRank} VII` | `${BaseRank} VIII` | `${BaseRank} IX` | `${BaseRank} X`;

// Tiered rank system with progressive difficulty
// Rookie & Challenger: I-III (3 tiers)
// Elite, Master, Legend: I-IV (4 tiers)
// Oracle & Sage: I-V (5 tiers)
// Prophet: I-∞ (unlimited)
export const RANK_THRESHOLDS: Record<string, number> = {
  // Rookie (I-III)
  "Rookie I": 0,
  "Rookie II": 5,
  "Rookie III": 12,
  
  // Challenger (I-III)
  "Challenger I": 22,
  "Challenger II": 35,
  "Challenger III": 50,
  
  // Elite (I-IV)
  "Elite I": 70,
  "Elite II": 95,
  "Elite III": 125,
  "Elite IV": 160,
  
  // Master (I-IV)
  "Master I": 200,
  "Master II": 250,
  "Master III": 310,
  "Master IV": 380,
  
  // Legend (I-IV)
  "Legend I": 460,
  "Legend II": 555,
  "Legend III": 665,
  "Legend IV": 790,
  
  // Oracle (I-V)
  "Oracle I": 930,
  "Oracle II": 1085,
  "Oracle III": 1255,
  "Oracle IV": 1445,
  "Oracle V": 1655,
  
  // Sage (I-V)
  "Sage I": 1890,
  "Sage II": 2155,
  "Sage III": 2455,
  "Sage IV": 2795,
  "Sage V": 3175,
  
  // Prophet (I-∞) - Defined thresholds for tiers I-X
  "Prophet I": 3600,
  "Prophet II": 4500,
  "Prophet III": 5500,
  "Prophet IV": 6600,
  "Prophet V": 7800,
  "Prophet VI": 9100,
  "Prophet VII": 10500,
  "Prophet VIII": 12000,
  "Prophet IX": 13600,
  "Prophet X": 15300,
};

// Comprehensive Roman numeral conversion (handles any positive integer)
function toRoman(num: number): string {
  if (num <= 0) return "I";
  if (num >= 4000) return num.toString(); // For extremely high tiers, use Arabic
  
  const values = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1];
  const symbols = ["M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"];
  
  let result = "";
  for (let i = 0; i < values.length; i++) {
    while (num >= values[i]) {
      result += symbols[i];
      num -= values[i];
    }
  }
  return result;
}

function fromRoman(roman: string): number {
  // Handle Arabic numerals (for extremely high tiers)
  if (/^\d+$/.test(roman)) return parseInt(roman, 10);
  
  const romanValues: Record<string, number> = {
    I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000
  };
  
  let result = 0;
  for (let i = 0; i < roman.length; i++) {
    const current = romanValues[roman[i]];
    const next = romanValues[roman[i + 1]];
    
    if (next && current < next) {
      result -= current;
    } else {
      result += current;
    }
  }
  return result;
}

// Extract base rank name (without tier)
export function getBaseRank(rank: string): BaseRank {
  // Match Roman numerals or Arabic numbers at the end
  const baseRank = rank.replace(/ ([IVXLCDM]+|\d+)$/, "");
  return baseRank as BaseRank;
}

// Get the tier number from any tier suffix
export function getRankTier(rank: string): number {
  const match = rank.match(/ ([IVXLCDM]+|\d+)$/);
  if (!match) return 1;
  return fromRoman(match[1]);
}

// Get tier indicator (★ repeated)
export function getTierIndicator(rank: string): string {
  const tier = getRankTier(rank);
  return "★".repeat(Math.min(tier, 5)); // Cap visual stars at 5 for readability
}

// Format rank label with tier indicator
export function formatRankLabel(rank: string, includeTierStars: boolean = false): string {
  if (includeTierStars) {
    const baseRank = getBaseRank(rank);
    const tierIndicator = getTierIndicator(rank);
    const tier = getRankTier(rank);
    return `${baseRank} ${toRoman(tier)} ${tierIndicator}`;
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
  return `${abbrev}-${toRoman(tier)}`;
}

// Normalize legacy rank names to tiered format
export function normalizeRank(rank: string | undefined | null): string {
  if (!rank) return "Rookie I";
  
  // If already tiered with Roman numerals or Arabic numbers, return as-is
  if (rank.match(/ ([IVXLCDM]+|\d+)$/)) {
    return rank;
  }
  
  // Handle legacy uppercase rank names
  const legacyMap: Record<string, string> = {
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
  const oldTierMap: Record<string, string> = {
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
  
  return rank;
}

// Get Prophet tier threshold for any tier number
// Increment pattern: Prophet II = +900, III = +1000, IV = +1100, etc.
// Formula: increment to reach tier N = 700 + (N * 100)
function getProphetThreshold(tier: number): number {
  if (tier === 1) return 3600;
  
  let threshold = 3600;
  for (let t = 2; t <= tier; t++) {
    const increment = 700 + (t * 100);
    threshold += increment;
  }
  return threshold;
}

// Calculate Prophet tier dynamically for infinite scaling
function calculateProphetTier(stars: number): string {
  if (stars < 3600) return "Sage V"; // Shouldn't happen
  
  // Binary search for efficiency with high tiers
  let low = 1;
  let high = 100; // Start with reasonable upper bound
  
  // Extend upper bound if needed
  while (getProphetThreshold(high) <= stars) {
    high *= 2;
  }
  
  // Binary search for exact tier
  while (low < high) {
    const mid = Math.floor((low + high + 1) / 2);
    if (getProphetThreshold(mid) <= stars) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  
  return `Prophet ${toRoman(low)}`;
}

// Calculate rank from stars
export function calculateRank(stars: number): string {
  // Handle Prophet ranks specially (infinite scaling)
  if (stars >= 3600) {
    return calculateProphetTier(stars);
  }
  
  // For all other ranks, use the static threshold map
  const sortedRanks = Object.entries(RANK_THRESHOLDS)
    .filter(([rank]) => !rank.startsWith("Prophet")) // Exclude Prophet from static lookup
    .sort(([, a], [, b]) => b - a);
  
  for (const [rank, threshold] of sortedRanks) {
    if (stars >= threshold) {
      return rank;
    }
  }
  
  return "Rookie I";
}

// Alias for backwards compatibility
export const getRankFromStars = calculateRank;

// Get stars needed for next rank
export function getStarsToNextRank(currentStars: number): { nextRank: string; starsNeeded: number } | null {
  const currentRank = calculateRank(currentStars);
  
  // Handle Prophet ranks specially
  if (currentRank.startsWith("Prophet")) {
    const tier = getRankTier(currentRank);
    const nextTier = tier + 1;
    const nextThreshold = getProphetThreshold(nextTier);
    
    return {
      nextRank: `Prophet ${toRoman(nextTier)}`,
      starsNeeded: nextThreshold - currentStars,
    };
  }
  
  // For all other ranks, use static thresholds
  const sortedRanks = Object.entries(RANK_THRESHOLDS)
    .filter(([rank]) => !rank.startsWith("Prophet"))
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
  
  // Transition from Sage V to Prophet I
  if (currentRank === "Sage V") {
    return {
      nextRank: "Prophet I",
      starsNeeded: 3600 - currentStars,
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
