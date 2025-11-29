import { cn } from "@/lib/utils";
import { PremiumBadge } from "./PremiumBadge";
import { Trophy, Crown } from "lucide-react";

interface UsernameBadgeProps {
  username: string;
  isPremium?: boolean;
  currentWeeklyChampion?: boolean;
  currentMonthlyChampion?: boolean;
  className?: string;
  badgeClassName?: string;
  showBadge?: boolean;
}

export function UsernameBadge({ 
  username, 
  isPremium = false,
  currentWeeklyChampion = false,
  currentMonthlyChampion = false,
  className = "",
  badgeClassName = "",
  showBadge = true
}: UsernameBadgeProps) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span>{username}</span>
      {showBadge && currentMonthlyChampion && (
        <span title="Monthly Champion">
          <Crown className="w-4 h-4 text-purple-500" />
        </span>
      )}
      {showBadge && currentWeeklyChampion && (
        <span title="Weekly Champion">
          <Trophy className="w-4 h-4 text-yellow-500" />
        </span>
      )}
      {showBadge && isPremium && (
        <PremiumBadge className={badgeClassName} />
      )}
    </span>
  );
}
