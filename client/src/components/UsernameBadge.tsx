import { cn } from "@/lib/utils";
import { PremiumBadge } from "./PremiumBadge";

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
  // Extract cosmetic styles - note COLOR uses textColor, not color
  const usernameColor = equippedCosmetics?.color?.cssData?.textColor || undefined;
  const titleText = equippedCosmetics?.title?.name || undefined;
  const badgeIcon = equippedCosmetics?.badge;
  const badgeEmoji = badgeIcon?.cssData?.icon || undefined;
  const badgeColor = badgeIcon?.cssData?.color || undefined;

  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      {badgeEmoji && (
        <span 
          className="text-base leading-none"
          style={badgeColor ? { color: badgeColor } : undefined}
          data-testid={`badge-icon-${badgeIcon?.id}`}
        >
          {badgeEmoji}
        </span>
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
