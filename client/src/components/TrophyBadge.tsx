import { Trophy } from "lucide-react";

interface TrophyBadgeProps {
  count: number;
  className?: string;
}

export function TrophyBadge({ count, className = "" }: TrophyBadgeProps) {
  if (count === 0) return null;
  
  return (
    <span className={`inline-flex items-center ${className}`}>
      {Array.from({ length: count }).map((_, i) => (
        <Trophy key={i} className="w-4 h-4 text-yellow-500" data-testid={`trophy-${i}`} />
      ))}
    </span>
  );
}
