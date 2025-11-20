import { cn } from "@/lib/utils";
import { PremiumBadge } from "./PremiumBadge";
import { Shield } from "lucide-react";

interface EquippedCosmetics {
  badge?: {
    id: string;
    name: string;
    cssData: Record<string, any>;
  } | null;
  title?: {
    id: string;
    name: string;
    cssData: Record<string, any>;
  } | null;
  color?: {
    id: string;
    name: string;
    cssData: Record<string, any>;
  } | null;
}

interface UsernameBadgeProps {
  username: string;
  isPremium?: boolean;
  className?: string;
  badgeClassName?: string;
  showBadge?: boolean;
  equippedCosmetics?: EquippedCosmetics;
}

export function UsernameBadge({ 
  username, 
  isPremium = false, 
  className = "",
  badgeClassName = "",
  showBadge = true,
  equippedCosmetics
}: UsernameBadgeProps) {
  const usernameColor = equippedCosmetics?.color?.cssData?.color || undefined;
  const titleText = equippedCosmetics?.title?.name || undefined;
  const badgeIcon = equippedCosmetics?.badge;

  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      {badgeIcon && (
        <Shield 
          className="w-4 h-4" 
          style={{ color: badgeIcon.cssData?.color }}
          data-testid={`badge-icon-${badgeIcon.id}`}
        />
      )}
      {titleText && (
        <span className="text-xs opacity-70" data-testid="equipped-title">
          [{titleText}]
        </span>
      )}
      <span style={usernameColor ? { color: usernameColor } : undefined}>
        {username}
      </span>
      {showBadge && isPremium && (
        <PremiumBadge className={badgeClassName} />
      )}
    </span>
  );
}
