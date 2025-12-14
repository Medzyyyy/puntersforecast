import { cn } from "@/lib/utils";
import { Crown } from "lucide-react";

interface UsernameBadgeProps {
  username: string;
  isPremium?: boolean; // Kept for API compatibility but not displayed (premium not available)
  currentWeeklyChampion?: boolean;
  currentMonthlyChampion?: boolean;
  className?: string;
  badgeClassName?: string;
  showBadge?: boolean;
}

export function UsernameBadge({ 
  username, 
  currentWeeklyChampion = false,
  currentMonthlyChampion = false,
  className = "",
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
      {showBadge && currentWeeklyChampion && !currentMonthlyChampion && (
        <span title="Weekly Champion">
          <Crown className="w-4 h-4 text-yellow-500" />
        </span>
      )}
    </span>
  );
}
