import { cn } from "@/lib/utils";
import { getBaseRank, formatRankAbbreviation, normalizeRank as sharedNormalizeRank, type BaseRank } from "@shared/ranks";

type Rank = BaseRank | "ADMIN";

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

export function RankTag({ rank, className, showAbbreviation }: RankTagProps) {
  if (!rank || rank === "ADMIN") {
    const displayRank = rank === "ADMIN" ? "ADMIN" : "Rookie";
    const baseRank = displayRank as Rank;
    return (
      <span
        className={cn(
          "font-mono text-sm uppercase",
          rankColors[baseRank],
          rankStyles[baseRank],
          className
        )}
        data-testid={`rank-tag-${displayRank.toLowerCase()}`}
      >
        {displayRank}
      </span>
    );
  }

  // Normalize tiered ranks (e.g., "Challenger I" -> "Challenger I")
  const normalizedRank = sharedNormalizeRank(rank);
  
  // Get base rank for styling (e.g., "Challenger I" -> "Challenger")
  const baseRank = getBaseRank(normalizedRank) as Rank;
  
  // Get abbreviation (e.g., "Challenger I" -> "CHL-I")
  const abbreviation = formatRankAbbreviation(normalizedRank);
  
  return (
    <span
      className={cn(
        "font-mono text-sm uppercase",
        rankColors[baseRank],
        rankStyles[baseRank],
        className
      )}
      data-testid={`rank-tag-${baseRank.toLowerCase()}`}
    >
      {showAbbreviation ? (
        // Leaderboard: abbreviation on mobile, full name on desktop
        <>
          <span className="hidden md:inline">{normalizedRank}</span>
          <span className="md:hidden">[{abbreviation}]</span>
        </>
      ) : (
        // Profile/Victory Log: always show full name on all screen sizes
        <>{normalizedRank}</>
      )}
    </span>
  );
}
