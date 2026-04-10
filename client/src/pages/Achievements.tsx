import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { usePageMeta } from "@/hooks/usePageMeta";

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
}

export default function Achievements() {
  usePageMeta(
    "Achievements",
    "Your PuntersForecast achievements. Unlock badges, track milestones, and show off your prediction history.",
    "/achievements"
  );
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

  const groupedByTier = achievements?.reduce((acc, ach) => {
    if (!acc[ach.tier]) acc[ach.tier] = [];
    acc[ach.tier].push(ach);
    return acc;
  }, {} as Record<string, Achievement[]>);

  // Define tier order: easiest to hardest
  const tierOrder = ["BRONZE", "SILVER", "GOLD", "PLATINUM", "SPECIAL"];
  
  const sortedTiers = tierOrder.filter(tier => groupedByTier?.[tier]?.length);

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

      <div className="space-y-8">
        {sortedTiers.map((tier) => (
            <div key={tier}>
              <h2 className="text-xl font-mono font-bold mb-4">{tier}</h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {groupedByTier![tier].map((ach) => (
                  <Card
                    key={ach.id}
                    className={!ach.unlocked ? "opacity-60" : ""}
                    data-testid={`achievement-${ach.id}`}
                  >
                    <CardHeader>
                      <div className="flex items-center justify-between mb-2">
                        <Badge className={tierColor(tier)}>{tier}</Badge>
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
                ))}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
