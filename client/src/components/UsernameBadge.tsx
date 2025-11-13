import { cn } from "@/lib/utils";
import { PremiumBadge } from "./PremiumBadge";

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
        <PremiumBadge size="sm" className={badgeClassName} />
      )}
    </span>
  );
}
