import { cn } from "@/lib/utils";
import { getBaseRank } from "@shared/ranks";

type Rank = "Rookie" | "Challenger" | "Elite" | "Master" | "Legend" | "Oracle" | "Sage" | "Prophet" | "ADMIN";

interface RankTagProps {
  rank?: Rank | string;
  className?: string;
  showAbbreviation?: boolean; // Force abbreviation display (for leaderboards)
}

const rankColors: Record<Rank, string> = {
  Rookie: "text-rank-rookie",
  Challenger: "text-rank-apprentice",
  Elite: "text-rank-challenger",
  Master: "text-rank-master",
  Legend: "text-rank-slayer",
  Oracle: "text-rank-oracle",
  Sage: "text-rank-sage",
  Prophet: "text-rank-prophet",
  ADMIN: "text-rank-admin",
};

const rankStyles: Record<Rank, string> = {
  Rookie: "",
  Challenger: "",
  Elite: "",
  Master: "font-[500] [font-variant:small-caps]",
  Legend: "tracking-[1px]",
  Oracle: "",
  Sage: "tracking-[0.5px] font-[500]",
  Prophet: "tracking-[1.5px] font-bold",
  ADMIN: "underline decoration-[#FF69B4]",
};

const rankAbbreviations: Record<Rank, string> = {
  Rookie: "RKE",
  Challenger: "CHL",
  Elite: "ELT",
  Master: "MTR",
  Legend: "LGD",
  Oracle: "ORC",
  Sage: "SGE",
  Prophet: "PRO",
  ADMIN: "ADM",
};

function normalizeRank(rank: string): Rank {
  // Handle ADMIN rank (special case)
  if (rank === "ADMIN") return "ADMIN";
  
  // Extract base rank from tiered ranks (e.g., "Rookie I" -> "Rookie")
  const baseRank = getBaseRank(rank);
  
  // Legacy mapping for old uppercase rank names
  const legacyMap: Record<string, Rank> = {
    ROOKIE: "Rookie",
    APPRENTICE: "Challenger",
    CHALLENGER: "Elite",
    MASTER: "Master",
    SLAYER: "Legend",
    ORACLE: "Oracle",
  };
  
  // Check if it's a legacy uppercase rank
  if (legacyMap[baseRank.toUpperCase()]) {
    return legacyMap[baseRank.toUpperCase()];
  }
  
  return baseRank as Rank;
}

export function RankTag({ rank, className, showAbbreviation }: RankTagProps) {
  const fullRank = rank || "Rookie I"; // Keep the full rank with tier
  const normalizedRank = normalizeRank(fullRank); // Get base rank for styling
  const abbreviation = rankAbbreviations[normalizedRank] || "RKE";
  
  return (
    <span
      className={cn(
        "font-mono text-sm uppercase",
        rankColors[normalizedRank],
        rankStyles[normalizedRank],
        className
      )}
      data-testid={`rank-tag-${normalizedRank.toLowerCase()}`}
    >
      {showAbbreviation ? (
        // Leaderboard: abbreviation on mobile, full rank with tier on desktop
        <>
          <span className="hidden md:inline">{fullRank}</span>
          <span className="md:hidden">[{abbreviation}]</span>
        </>
      ) : (
        // Profile/Victory Log: always show full rank with tier on all screen sizes
        <>{fullRank}</>
      )}
    </span>
  );
}
