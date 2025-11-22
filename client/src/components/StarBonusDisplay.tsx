import { TrendingUp, Zap, Crown } from "lucide-react";
import { useStarBonus } from "@/hooks/useStarBonus";

interface StarBonusDisplayProps {
  period?: 'weekly' | 'monthly';
  compact?: boolean;
}

export function StarBonusDisplay({ period = 'weekly', compact = false }: StarBonusDisplayProps) {
  const { data: bonus, isLoading, error } = useStarBonus(period);

  if (isLoading || error || !bonus) return null;

  const tierConfig = {
    catchup: {
      label: '📈 Catch-up Bonus',
      color: 'text-green-600 dark:text-green-400',
      bgColor: 'bg-green-50 dark:bg-green-950',
      description: '+1★ wins, -1★ loss reduction',
      icon: TrendingUp,
    },
    standard: {
      label: '⚖️ Standard',
      color: 'text-blue-600 dark:text-blue-400',
      bgColor: 'bg-blue-50 dark:bg-blue-950',
      description: 'No bonus multipliers',
      icon: Zap,
    },
    leader: {
      label: '👑 Leader Mode',
      color: 'text-amber-600 dark:text-amber-400',
      bgColor: 'bg-amber-50 dark:bg-amber-950',
      description: '+2★ loss penalty',
      icon: Crown,
    },
    baseline: {
      label: '⭐ Baseline',
      color: 'text-gray-600 dark:text-gray-400',
      bgColor: 'bg-gray-50 dark:bg-gray-950',
      description: 'Not enough data yet',
      icon: Zap,
    },
  };

  const config = tierConfig[bonus.tier] || tierConfig.baseline;
  const Icon = config.icon;

  if (compact) {
    return (
      <div className={`flex items-center gap-2 px-3 py-1 rounded-md text-sm ${config.bgColor} ${config.color}`} data-testid="star-bonus-compact">
        <Icon className="w-4 h-4" />
        <span className="font-medium">{config.label}</span>
      </div>
    );
  }

  return (
    <div className={`p-3 rounded-lg border ${config.bgColor} ${config.color}`} data-testid="star-bonus-display">
      <div className="flex items-center gap-2 mb-1">
        <Icon className="w-5 h-5" />
        <span className="font-semibold">{config.label}</span>
      </div>
      <p className="text-xs opacity-75">{config.description}</p>
      {bonus.tier === 'catchup' && (
        <p className="text-xs mt-2 font-medium">
          You're in the bottom 50%! Climb to improve your standing.
        </p>
      )}
      {bonus.tier === 'leader' && (
        <p className="text-xs mt-2 font-medium">
          You're in the top 10%! Maintain your position.
        </p>
      )}
    </div>
  );
}
