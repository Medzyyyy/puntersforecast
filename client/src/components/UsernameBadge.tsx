import { Crown } from "lucide-react";
import { cn } from "@/lib/utils";

interface UsernameBadgeProps {
  username: string;
  isPremium?: boolean;
  className?: string;
  badgeClassName?: string;
  showBadge?: boolean;
}

export function UsernameBadge({ 
  username, 
  isPremium = false, 
  className = "",
  badgeClassName = "",
  showBadge = true
}: UsernameBadgeProps) {
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      <span>{username}</span>
      {showBadge && isPremium && (
        <Crown className={cn("h-4 w-4 text-yellow-500 inline-block", badgeClassName)} data-testid="icon-premium-badge" />
      )}
    </span>
  );
}
