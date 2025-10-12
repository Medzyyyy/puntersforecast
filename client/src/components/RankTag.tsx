import { cn } from "@/lib/utils";

type Rank = "ROOKIE" | "APPRENTICE" | "CHALLENGER" | "MASTER" | "SLAYER" | "ORACLE" | "ADMIN";

interface RankTagProps {
  rank?: Rank | string;
  className?: string;
}

const rankColors: Record<Rank, string> = {
  ROOKIE: "text-rank-rookie",
  APPRENTICE: "text-rank-apprentice",
  CHALLENGER: "text-rank-challenger",
  MASTER: "text-rank-master",
  SLAYER: "text-rank-slayer",
  ORACLE: "text-rank-oracle",
  ADMIN: "text-rank-admin",
};

const rankStyles: Record<Rank, string> = {
  ROOKIE: "",
  APPRENTICE: "",
  CHALLENGER: "",
  MASTER: "font-[500] [font-variant:small-caps]",
  SLAYER: "tracking-[1px]",
  ORACLE: "",
  ADMIN: "underline decoration-[#FF69B4]",
};

export function RankTag({ rank, className }: RankTagProps) {
  const safeRank = (rank?.toUpperCase() || "ROOKIE") as Rank;
  
  return (
    <span
      className={cn(
        "font-mono text-sm uppercase",
        rankColors[safeRank],
        rankStyles[safeRank],
        className
      )}
      data-testid={`rank-tag-${safeRank.toLowerCase()}`}
    >
      [{safeRank}]
    </span>
  );
}
