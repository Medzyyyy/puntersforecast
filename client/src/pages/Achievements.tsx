import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChevronDown, ChevronUp } from "lucide-react";

interface Achievement {
  id: string;
  title: string;
  description: string;
  tier: string;
  type: string;
  progressNeeded?: number;
  unlocked: boolean;
  progress?: number;
  unlockedAt?: string;
  isLegacy?: boolean;
  season?: number;
}

// Helper to normalize season value across all achievement displays
const getNormalizedSeason = (achievement: Achievement): number => {
  // If season is explicitly set, use it
  if (achievement.season !== undefined && achievement.season !== null) {
    return achievement.season;
  }
  // If no season but isLegacy is false, treat as Season 2 (current default)
  if (achievement.isLegacy === false) {
    return 2;
  }
  // Default to Season 1 (legacy)
  return 1;
};

export default function Achievements() {
  const [showLegacy, setShowLegacy] = useState(false);
  
  const { data: achievements, isLoading } = useQuery<Achievement[]>({
    queryKey: ["/api/achievements"],
  });

  const tierColor = (tier: string) => {
    if (tier === "BRONZE") return "bg-orange-700 text-white";
    if (tier === "SILVER") return "bg-white text-black border border-border";
    if (tier === "GOLD") return "bg-rank-oracle text-black";
    if (tier === "PLATINUM") return "bg-pink-500 text-white";
    if (tier === "SPECIAL") return "bg-purple-600 text-white";
    return "bg-muted";
  };

  // Separate achievements by season using normalized season values
  const season2Achievements = achievements?.filter(ach => getNormalizedSeason(ach) === 2) || [];
  const legacyAchievements = achievements?.filter(ach => getNormalizedSeason(ach) === 1) || [];
  const futureAchievements = achievements?.filter(ach => getNormalizedSeason(ach) > 2) || [];

  const groupByTier = (achs: Achievement[]) => {
    return achs.reduce((acc, ach) => {
      if (!acc[ach.tier]) acc[ach.tier] = [];
      acc[ach.tier].push(ach);
      return acc;
    }, {} as Record<string, Achievement[]>);
  };

  const season2Grouped = groupByTier(season2Achievements);
  const legacyGrouped = groupByTier(legacyAchievements);
  const futureGrouped = groupByTier(futureAchievements);

  // Define tier order: easiest to hardest
  const tierOrder = ["BRONZE", "SILVER", "GOLD", "PLATINUM", "SPECIAL"];
  
  const season2Tiers = tierOrder.filter(tier => season2Grouped[tier]?.length);
  const legacyTiers = tierOrder.filter(tier => legacyGrouped[tier]?.length);
  const futureTiers = tierOrder.filter(tier => futureGrouped[tier]?.length);

  const renderAchievementCard = (ach: Achievement) => (
    <Card
      key={ach.id}
      className={!ach.unlocked ? "opacity-60" : ""}
      data-testid={`achievement-${ach.id}`}
    >
      <CardHeader>
        <div className="flex items-center justify-between mb-2">
          <Badge className={tierColor(ach.tier)}>{ach.tier}</Badge>
          {ach.unlocked && (
            <span className="text-green-500 text-lg">✓</span>
          )}
        </div>
        <CardTitle className="text-lg font-mono">{ach.title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-sm text-muted-foreground">{ach.description}</p>

        {!ach.unlocked && ach.type === "PROGRESS" && (
          <div className="text-sm font-mono">
            Progress: {ach.progress || 0} / {ach.progressNeeded}
          </div>
        )}

        {ach.unlocked && ach.unlockedAt && (
          <div className="text-xs text-muted-foreground">
            Unlocked {new Date(ach.unlockedAt).toLocaleDateString()}
          </div>
        )}
      </CardContent>
    </Card>
  );

  return (
    <div className="container mx-auto py-8 px-4">
      <h1 className="text-3xl font-mono font-bold mb-6" data-testid="text-page-title">
        Achievements
      </h1>

      {isLoading && (
        <div className="text-center p-8 text-muted-foreground">Loading...</div>
      )}

      {!isLoading && (!achievements || achievements.length === 0) && (
        <div className="text-center p-8 text-muted-foreground">No achievements available</div>
      )}

      {!isLoading && achievements && achievements.length > 0 && (
        <div className="space-y-8">
          {/* Future Season Achievements (if any exist) */}
          {futureTiers.length > 0 && (
            <div>
              <h2 className="text-2xl font-mono font-bold mb-4 text-primary" data-testid="text-future-season-header">
                Current Season Achievements
              </h2>
              <div className="space-y-6">
                {futureTiers.map((tier) => (
                  <div key={tier}>
                    <h3 className="text-xl font-mono font-bold mb-4">{tier}</h3>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {futureGrouped[tier].map(renderAchievementCard)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Season 2 Achievements */}
          {season2Tiers.length > 0 && (
            <div className={futureTiers.length > 0 ? "border-t pt-6" : ""}>
              <h2 className="text-2xl font-mono font-bold mb-4" data-testid="text-season2-header">
                {futureTiers.length > 0 ? "Season 2 Achievements" : "Current Season Achievements"}
              </h2>
              <div className="space-y-6">
                {season2Tiers.map((tier) => (
                  <div key={tier}>
                    <h3 className="text-xl font-mono font-bold mb-4">{tier}</h3>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {season2Grouped[tier].map(renderAchievementCard)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Legacy Achievements (Collapsible) */}
          {legacyTiers.length > 0 && (
            <div className="border-t pt-6">
              <Button
                variant="ghost"
                onClick={() => setShowLegacy(!showLegacy)}
                className="mb-4 w-full justify-between hover-elevate"
                data-testid="button-toggle-legacy"
              >
                <span className="text-xl font-mono font-bold text-muted-foreground">
                  Legacy Achievements (Season 1)
                </span>
                {showLegacy ? <ChevronUp /> : <ChevronDown />}
              </Button>
              
              {showLegacy && (
                <div className="space-y-6">
                  {legacyTiers.map((tier) => (
                    <div key={tier}>
                      <h3 className="text-xl font-mono font-bold mb-4 text-muted-foreground">{tier}</h3>
                      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {legacyGrouped[tier].map(renderAchievementCard)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
