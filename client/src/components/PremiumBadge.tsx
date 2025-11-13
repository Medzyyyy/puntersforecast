import { Crown } from "lucide-react";
import { cn } from "@/lib/utils";

interface PremiumBadgeProps {
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
  dataTestId?: string;
}

export function PremiumBadge({ className, size = "md", dataTestId = "icon-premium-badge" }: PremiumBadgeProps) {
  const sizeClasses = {
    sm: "w-4 h-4",
    md: "w-5 h-5",
    lg: "w-6 h-6",
    xl: "w-8 h-8",
  };

  const iconSizes = {
    sm: "w-2.5 h-2.5",
    md: "w-3.5 h-3.5",
    lg: "w-4 h-4",
    xl: "w-5 h-5",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center rounded-sm relative",
        "bg-gradient-to-br from-blue-500 via-blue-600 to-blue-700",
        "shadow-lg shadow-blue-500/50",
        "border border-blue-400/30",
        sizeClasses[size],
        className
      )}
      data-testid={dataTestId}
    >
      {/* Glossy overlay effect */}
      <span className="absolute inset-0 rounded-sm bg-gradient-to-b from-white/20 to-transparent" />
      
      {/* Crown icon */}
      <Crown 
        className={cn(
          "relative z-10 text-white",
          iconSizes[size]
        )} 
        strokeWidth={2.5}
      />
    </span>
  );
}
