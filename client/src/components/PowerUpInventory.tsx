import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChevronDown, ChevronUp, Clock, Zap, Shield, RotateCcw, Eye, Users } from "lucide-react";
import { useState, useEffect } from "react";
import { cn } from "@/lib/utils";

interface PowerUpInventoryData {
  premiumTactical: {
    safetyNet: { available: number; max: number; resetsAt: string };
    secondChance: { available: number; resetsAt: string };
  };
  earnedInventory: {
    analysisPeek: number;
    consensusPeek: number;
    secondChance: number;
    analysisDayPass: number;
    consensusDayPass: number;
    weekEndDate: string;
  };
  activeDayPasses: Array<{
    powerUpType: string;
    expiresAt: string;
    timeRemainingMs: number;
  }>;
}

function formatTimeRemaining(targetDate: string): string {
  const now = new Date().getTime();
  const target = new Date(targetDate).getTime();
  const diff = target - now;

  if (diff <= 0) return "Expired";

  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

  if (days > 0) {
    return `${days}d ${hours}h`;
  } else if (hours > 0) {
    return `${hours}h ${minutes}m`;
  } else {
    return `${minutes}m`;
  }
}

interface PowerUpInventoryProps {
  isPremium: boolean;
}

export function PowerUpInventory({ isPremium }: PowerUpInventoryProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [, setTick] = useState(0);

  const { data, isLoading } = useQuery<PowerUpInventoryData>({
    queryKey: ["/api/powerups/full-inventory"],
    refetchInterval: 60000,
  });

  useEffect(() => {
    const interval = setInterval(() => {
      setTick((prev) => prev + 1);
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  if (isLoading || !data) {
    return (
      <Card data-testid="card-powerup-inventory">
        <CardHeader>
          <CardTitle className="text-sm font-mono">POWER-UP INVENTORY</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-xs text-muted-foreground font-mono">Loading...</div>
        </CardContent>
      </Card>
    );
  }

  const totalEarned =
    data.earnedInventory.analysisPeek +
    data.earnedInventory.consensusPeek +
    data.earnedInventory.secondChance +
    data.earnedInventory.analysisDayPass +
    data.earnedInventory.consensusDayPass;

  const totalActivePasses = data.activeDayPasses.length;

  return (
    <Card data-testid="card-powerup-inventory">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4" />
          <CardTitle className="text-sm font-mono">POWER-UP INVENTORY</CardTitle>
          <Badge variant="secondary" className="text-xs font-mono">
            PRIVATE
          </Badge>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setIsExpanded(!isExpanded)}
          data-testid="button-toggle-powerup-inventory"
          className="h-6 px-2"
        >
          {isExpanded ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <>
              <span className="text-xs font-mono mr-2">
                {totalEarned} earned {totalActivePasses > 0 && `• ${totalActivePasses} active`}
              </span>
              <ChevronDown className="h-4 w-4" />
            </>
          )}
        </Button>
      </CardHeader>

      {isExpanded && (
        <CardContent className="space-y-4">
          {isPremium && (
            <>
              <div className="space-y-2">
                <div className="text-xs font-mono text-muted-foreground mb-2">PREMIUM ALWAYS-ON</div>
                <div className="p-3 bg-primary/10 border border-primary/30">
                  <div className="space-y-1 text-xs font-mono text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <Eye className="h-3 w-3 text-primary" />
                      <span>Unlimited AI Analysis Access</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Users className="h-3 w-3 text-primary" />
                      <span>Unlimited Consensus View</span>
                    </div>
                  </div>
                </div>
              </div>
              
              <div className="space-y-2">
                <div className="text-xs font-mono text-muted-foreground mb-2">PREMIUM TACTICAL</div>
                
                <div className="flex items-center justify-between p-2 bg-muted/50 border border-border">
                  <div className="flex items-center gap-2">
                    <Shield className="h-3 w-3" />
                    <span className="text-xs font-mono">Safety Net</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={data.premiumTactical.safetyNet.available > 0 ? "default" : "secondary"}
                      className="text-xs font-mono"
                      data-testid="badge-safety-net-count"
                    >
                      {data.premiumTactical.safetyNet.available}/{data.premiumTactical.safetyNet.max}
                    </Badge>
                    <div className="text-xs text-muted-foreground font-mono flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {formatTimeRemaining(data.premiumTactical.safetyNet.resetsAt)}
                    </div>
                  </div>
                </div>
                
                <div className="flex items-center justify-between p-2 bg-muted/50 border border-border">
                  <div className="flex items-center gap-2">
                    <RotateCcw className="h-3 w-3" />
                    <span className="text-xs font-mono">Second Chance</span>
                  </div>
                  <div className="text-xs text-muted-foreground font-mono">
                    1 per day
                  </div>
                </div>
              </div>
            </>
          )}

          <div className="space-y-2">
            <div className="text-xs font-mono text-muted-foreground mb-2">
              EARNED INVENTORY
              <span className="ml-2 text-yellow-600">• Resets Sun 11:59 PM ET</span>
            </div>

            {totalEarned === 0 ? (
              <div className="p-3 bg-muted/30 border border-border text-center">
                <div className="text-xs font-mono text-muted-foreground">
                  Complete daily challenges to earn power-ups
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                {data.earnedInventory.analysisPeek > 0 && (
                  <PowerUpRow
                    icon={<Eye className="h-3 w-3" />}
                    label="Analysis Peek"
                    count={data.earnedInventory.analysisPeek}
                    testId="analysis-peek"
                  />
                )}
                {data.earnedInventory.consensusPeek > 0 && (
                  <PowerUpRow
                    icon={<Users className="h-3 w-3" />}
                    label="Consensus Peek"
                    count={data.earnedInventory.consensusPeek}
                    testId="consensus-peek"
                  />
                )}
                {data.earnedInventory.secondChance > 0 && (
                  <PowerUpRow
                    icon={<RotateCcw className="h-3 w-3" />}
                    label="Second Chance"
                    count={data.earnedInventory.secondChance}
                    testId="second-chance"
                  />
                )}
                {data.earnedInventory.analysisDayPass > 0 && (
                  <PowerUpRow
                    icon={<Eye className="h-3 w-3" />}
                    label="Analysis Day Pass"
                    count={data.earnedInventory.analysisDayPass}
                    testId="analysis-day-pass"
                    isRare
                  />
                )}
                {data.earnedInventory.consensusDayPass > 0 && (
                  <PowerUpRow
                    icon={<Users className="h-3 w-3" />}
                    label="Consensus Day Pass"
                    count={data.earnedInventory.consensusDayPass}
                    testId="consensus-day-pass"
                    isRare
                  />
                )}
              </div>
            )}

            <div className="text-xs text-muted-foreground font-mono flex items-center gap-1 pt-1">
              <Clock className="h-3 w-3" />
              Expires in {formatTimeRemaining(data.earnedInventory.weekEndDate)}
            </div>
          </div>

          {data.activeDayPasses.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-mono text-muted-foreground mb-2">ACTIVE DAY PASSES</div>
              <div className="space-y-1">
                {data.activeDayPasses.map((pass) => (
                  <div
                    key={pass.powerUpType}
                    className="flex items-center justify-between p-2 bg-primary/10 border border-primary/30"
                    data-testid={`active-pass-${pass.powerUpType.toLowerCase()}`}
                  >
                    <div className="flex items-center gap-2">
                      {pass.powerUpType === "ANALYSIS_DAY_PASS" ? (
                        <Eye className="h-3 w-3 text-primary" />
                      ) : (
                        <Users className="h-3 w-3 text-primary" />
                      )}
                      <span className="text-xs font-mono">
                        {pass.powerUpType === "ANALYSIS_DAY_PASS" ? "Analysis" : "Consensus"} Pass
                      </span>
                      <Badge variant="default" className="text-xs font-mono">
                        ACTIVE
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground font-mono flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {formatTimeRemaining(pass.expiresAt)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}

interface PowerUpRowProps {
  icon: React.ReactNode;
  label: string;
  count: number;
  testId: string;
  isRare?: boolean;
}

function PowerUpRow({ icon, label, count, testId, isRare }: PowerUpRowProps) {
  return (
    <div className="flex items-center justify-between p-2 bg-muted/50 border border-border">
      <div className="flex items-center gap-2">
        {icon}
        <span className="text-xs font-mono">{label}</span>
        {isRare && (
          <Badge variant="default" className="text-xs font-mono bg-yellow-600 hover:bg-yellow-700">
            RARE
          </Badge>
        )}
      </div>
      <Badge variant="default" className="text-xs font-mono" data-testid={`badge-${testId}-count`}>
        {count}
      </Badge>
    </div>
  );
}
