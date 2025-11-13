import { useState, useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ChatDrawer } from "./ChatDrawer";
import { MessageSquare, AlertCircle, Share2, Check, Zap, Shield, Eye, ChevronDown } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { useToast } from "@/hooks/use-toast";
import { isUnauthorizedError } from "@/lib/authUtils";
import { analytics } from "@/lib/analytics";

interface InjuryReport {
  playerName: string;
  status: string;
  description: string;
  date?: string;
}

interface PredictionData {
  match: {
    id: string;
    sport: string;
    league: string;
    homeTeam: string;
    awayTeam: string;
    startTime: string;
    status: string;
  };
  prediction: {
    machinePick: string;
    confidencePct: number;
    rawConfidencePct?: number;
    rationaleBullets: string[];
    fullAnalysis?: string | null;
    leagueInjuries?: InjuryReport[];
  };
  isGold: boolean;
  isPremium?: boolean;
  userPick?: {
    choice: string;
  };
  communityStats?: {
    agreeCount: number;
    disagreeCount: number;
    totalCount: number;
    agreePercent: number;
    disagreePercent: number;
  };
}

interface PowerUpsAvailable {
  doubleDownAvailable: number;
  safetyNetAvailable: number;
  oracleModeAvailable: number;
  perfectWeekInsuranceAvailable: number;
}

type PowerUpType = 'DOUBLE_DOWN' | 'SAFETY_NET' | 'ORACLE_MODE' | null;

function useCountdown(targetDate: string) {
  const [timeLeft, setTimeLeft] = useState("");

  useEffect(() => {
    const calculateTimeLeft = () => {
      const now = new Date().getTime();
      const target = new Date(targetDate).getTime();
      const difference = target - now;

      if (difference <= 0) {
        return "Match has started";
      }

      const days = Math.floor(difference / (1000 * 60 * 60 * 24));
      const hours = Math.floor((difference % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const minutes = Math.floor((difference % (1000 * 60 * 60)) / (1000 * 60));

      if (days > 0) {
        return `Starts in ${days}d ${hours}h`;
      } else if (hours > 0) {
        return `Starts in ${hours}h ${minutes}m`;
      } else if (minutes > 0) {
        return `Starts in ${minutes}m`;
      } else {
        return "Starting soon";
      }
    };

    setTimeLeft(calculateTimeLeft());
    const timer = setInterval(() => {
      setTimeLeft(calculateTimeLeft());
    }, 60000); // Update every minute

    return () => clearInterval(timer);
  }, [targetDate]);

  return timeLeft;
}

export function PredictionCard({ data, isAuthenticated, showAnalysis = false, onPickSuccess }: { data: PredictionData; isAuthenticated: boolean; showAnalysis?: boolean; onPickSuccess?: () => void }) {
  const { toast } = useToast();
  const { showLoginModal } = useAuthModal();
  const { isPremium } = useAuth();
  const [chatOpen, setChatOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [powerUpsOpen, setPowerUpsOpen] = useState(false);
  const [selectedPowerUp, setSelectedPowerUp] = useState<PowerUpType>(null);
  const countdown = useCountdown(data.match.startTime);

  // Track prediction view on mount
  useEffect(() => {
    analytics.prediction.view(data.match.id, data.match.league as 'NBA' | 'EPL');
  }, [data.match.id, data.match.league]);

  // Fetch power-ups only for premium users
  const { data: powerUps, isLoading: isPowerUpsLoading } = useQuery<PowerUpsAvailable>({
    queryKey: ['/api/powerups/available'],
    enabled: isPremium && isAuthenticated,
  });

  const handlePickAttempt = (choice: "AGREE" | "DISAGREE") => {
    if (!isAuthenticated) {
      showLoginModal();
      return;
    }
    pickMutation.mutate(choice);
  };

  const handlePowerUpToggle = (powerUpType: PowerUpType) => {
    if (selectedPowerUp === powerUpType) {
      setSelectedPowerUp(null);
    } else {
      setSelectedPowerUp(powerUpType);
    }
  };

  const handleShareChat = async () => {
    const url = `${window.location.origin}/match-chat/${data.match.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      
      // Track share click
      analytics.prediction.share(data.match.id, data.match.league as 'NBA' | 'EPL');
      
      toast({
        title: "Link copied!",
        description: "Share this match chat with anyone",
      });
      setTimeout(() => setLinkCopied(false), 2000);
    } catch (error) {
      toast({
        title: "Failed to copy",
        description: "Please copy the URL manually",
        variant: "destructive",
      });
    }
  };

  const pickMutation = useMutation({
    mutationFn: async (choice: "AGREE" | "DISAGREE") => {
      // Step 1: Activate power-up if selected
      if (selectedPowerUp) {
        try {
          const activationResponse = await apiRequest("POST", "/api/powerups/activate", {
            matchId: data.match.id,
            powerUpType: selectedPowerUp,
          });
          
          if (!activationResponse.ok) {
            const errorData = await activationResponse.json();
            throw new Error(errorData.error || "Failed to activate power-up");
          }
        } catch (error) {
          console.error("Power-up activation error:", error);
          throw new Error(`Power-up activation failed: ${(error as Error).message}`);
        }
      }

      // Step 2: Submit pick
      const response = await apiRequest("POST", "/api/picks", {
        matchId: data.match.id,
        choice,
      });
      return await response.json();
    },
    onSuccess: async (_, choice) => {
      // Track pick made
      const team = choice === "AGREE" ? 
        (data.prediction.machinePick === "HOME" ? "home" : "away") :
        (data.prediction.machinePick === "HOME" ? "away" : "home");
      analytics.prediction.pick(data.match.id, data.match.league as 'NBA' | 'EPL', team);
      
      // Reset power-up selection and close collapsible
      setSelectedPowerUp(null);
      setPowerUpsOpen(false);
      
      // Invalidate both endpoints and power-ups cache
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/predictions/spotlight"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/predictions/random"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/powerups/available"] }),
      ]);
      
      toast({
        title: "Pick recorded",
        description: selectedPowerUp ? "Your prediction is locked with power-up activated!" : "Your prediction is locked.",
      });
      
      // Load next prediction after cache is invalidated
      if (onPickSuccess) {
        onPickSuccess();
      }
    },
    onError: (error) => {
      console.error("Pick mutation error:", error);
      if (isUnauthorizedError(error as Error)) {
        toast({
          title: "Unauthorized",
          description: "You are logged out. Logging in again...",
          variant: "destructive",
        });
        setTimeout(() => {
          window.location.href = "/api/login";
        }, 500);
        return;
      }
      toast({
        title: "Error",
        description: (error as Error).message || "Failed to record pick. Try again.",
        variant: "destructive",
      });
    },
  });

  const hasPicked = isAuthenticated && !!data.userPick;
  const formattedDate = new Date(data.match.startTime).toLocaleString();

  return (
    <Card className="max-w-2xl mx-auto">
      <CardHeader>
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="text-base font-mono text-muted-foreground" data-testid="text-countdown">
              {countdown}
            </div>
            <CardTitle className="text-2xl font-mono" data-testid="text-match-title">
              {data.match.awayTeam} @ {data.match.homeTeam}
            </CardTitle>
          </div>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={handleShareChat}
              data-testid="button-share-chat-card"
              className="hover-elevate active-elevate-2"
            >
              {linkCopied ? (
                <Check className="h-5 w-5" />
              ) : (
                <Share2 className="h-5 w-5" />
              )}
            </Button>
            <Sheet open={chatOpen} onOpenChange={setChatOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  data-testid="button-open-chat"
                  className="hover-elevate active-elevate-2"
                >
                  <MessageSquare className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-full sm:max-w-md p-0">
                <ChatDrawer
                  matchId={data.match.id}
                  matchTitle={`${data.match.awayTeam} @ ${data.match.homeTeam}`}
                  status={data.match.status}
                  userHasPicked={hasPicked}
                />
              </SheetContent>
            </Sheet>
          </div>
        </div>

        {data.isGold && (
          <Badge className="w-fit bg-yellow-600 dark:bg-yellow-500 text-black font-mono" data-testid="badge-gold">
            [ GOLD ] 3 stars!
          </Badge>
        )}
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Injury Alerts - League-wide context */}
        {data.match.league === 'NBA' && data.prediction.leagueInjuries && data.prediction.leagueInjuries.length > 0 ? (
          <div className="border border-red-600/50 dark:border-red-500/50 bg-red-600/5 dark:bg-red-500/5 p-3" data-testid="injury-alert">
            <div className="flex items-start gap-2">
              <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-500 flex-shrink-0 mt-0.5" />
              <div className="flex-1 space-y-1">
                <div className="font-mono text-xs text-red-600 dark:text-red-500 font-bold">
                  NBA INJURY CONTEXT
                </div>
                <div className="font-mono text-xs text-muted-foreground">
                  {data.prediction.leagueInjuries
                    .filter(injury => injury.status === "Out" || injury.status === "Questionable")
                    .slice(0, 5)
                    .map((injury, idx) => (
                      <div key={idx} data-testid={`injury-${idx}`}>
                        {injury.playerName}: {injury.status} ({injury.description})
                      </div>
                    ))}
                  {data.prediction.leagueInjuries.length > 5 && (
                    <div className="text-muted-foreground/70 mt-1">
                      + {data.prediction.leagueInjuries.length - 5} more injuries league-wide
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        <div className="text-center py-2">
          <div className="text-sm font-mono text-muted-foreground mb-1">The Machine predicts</div>
          <div className={`text-2xl font-mono font-bold ${data.isGold ? "text-yellow-600 dark:text-yellow-500" : "text-foreground"}`} data-testid="text-machine-pick">
            {data.prediction.machinePick === "HOME" ? data.match.homeTeam : 
             data.prediction.machinePick === "AWAY" ? data.match.awayTeam :
             "DRAW"}
          </div>

          {/* Oracle Mode Reveal - Show exact raw confidence when Oracle Mode is active */}
          {isPremium && powerUps && selectedPowerUp === 'ORACLE_MODE' && data.prediction.rawConfidencePct && (
            <div className="mt-3 p-3 border border-blue-500/50 bg-blue-500/10" data-testid="oracle-confidence-reveal">
              <div className="font-mono text-xs text-blue-500 font-bold mb-1">
                👁️ ORACLE MODE ACTIVATED
              </div>
              <div className="font-mono text-lg font-bold text-blue-500">
                Exact Confidence: {data.prediction.rawConfidencePct.toFixed(1)}%
              </div>
            </div>
          )}
        </div>

        {/* Power-Up Selection UI - Premium Only */}
        {!hasPicked && isPremium && isPowerUpsLoading && (
          <div className="py-3 text-center font-mono text-sm text-muted-foreground" data-testid="loading-powerups">
            Loading power-ups...
          </div>
        )}
        {!hasPicked && isPremium && powerUps && (
          <Collapsible open={powerUpsOpen} onOpenChange={setPowerUpsOpen}>
            <CollapsibleTrigger asChild>
              <Button
                variant="ghost"
                className="w-full font-mono text-sm hover-elevate active-elevate-2"
                data-testid="button-toggle-powerups"
              >
                <div className="flex items-center justify-between w-full">
                  <span>⚡ POWER-UPS</span>
                  <ChevronDown className={`h-4 w-4 transition-transform ${powerUpsOpen ? 'rotate-180' : ''}`} />
                </div>
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-2 pt-2">
              {/* Double Down */}
              {powerUps.doubleDownAvailable > 0 && (
                <Button
                  variant={selectedPowerUp === 'DOUBLE_DOWN' ? 'default' : 'outline'}
                  className={`w-full font-mono text-sm justify-start gap-2 ${
                    selectedPowerUp === 'DOUBLE_DOWN' 
                      ? 'bg-yellow-600 dark:bg-yellow-500 text-black border-yellow-600 dark:border-yellow-500' 
                      : ''
                  }`}
                  onClick={() => handlePowerUpToggle('DOUBLE_DOWN')}
                  data-testid="button-powerup-double-down"
                >
                  <Zap className="h-4 w-4" />
                  <div className="flex-1 text-left">
                    <div>Double Down</div>
                    <div className="text-xs opacity-70">2x stars (win or lose)</div>
                  </div>
                  <Badge variant="secondary" className="font-mono text-xs">
                    {powerUps.doubleDownAvailable}x remaining
                  </Badge>
                </Button>
              )}

              {/* Safety Net */}
              {powerUps.safetyNetAvailable > 0 && (
                <Button
                  variant={selectedPowerUp === 'SAFETY_NET' ? 'default' : 'outline'}
                  className={`w-full font-mono text-sm justify-start gap-2 ${
                    selectedPowerUp === 'SAFETY_NET' 
                      ? 'bg-green-600 dark:bg-green-500 text-black border-green-600 dark:border-green-500' 
                      : ''
                  }`}
                  onClick={() => handlePowerUpToggle('SAFETY_NET')}
                  data-testid="button-powerup-safety-net"
                >
                  <Shield className="h-4 w-4" />
                  <div className="flex-1 text-left">
                    <div>Safety Net</div>
                    <div className="text-xs opacity-70">Protected pick (0 stars on loss)</div>
                  </div>
                  <Badge variant="secondary" className="font-mono text-xs">
                    {powerUps.safetyNetAvailable}x remaining
                  </Badge>
                </Button>
              )}

              {/* Oracle Mode */}
              {powerUps.oracleModeAvailable > 0 && (
                <Button
                  variant={selectedPowerUp === 'ORACLE_MODE' ? 'default' : 'outline'}
                  className={`w-full font-mono text-sm justify-start gap-2 ${
                    selectedPowerUp === 'ORACLE_MODE' 
                      ? 'bg-blue-600 dark:bg-blue-500 text-black border-blue-600 dark:border-blue-500' 
                      : ''
                  }`}
                  onClick={() => handlePowerUpToggle('ORACLE_MODE')}
                  data-testid="button-powerup-oracle-mode"
                >
                  <Eye className="h-4 w-4" />
                  <div className="flex-1 text-left">
                    <div>Oracle Mode</div>
                    <div className="text-xs opacity-70">See exact AI confidence</div>
                  </div>
                  <Badge variant="secondary" className="font-mono text-xs">
                    {powerUps.oracleModeAvailable}x remaining
                  </Badge>
                </Button>
              )}

              {powerUps.doubleDownAvailable === 0 && powerUps.safetyNetAvailable === 0 && powerUps.oracleModeAvailable === 0 && (
                <div className="text-center py-2 font-mono text-xs text-muted-foreground" data-testid="text-no-powerups">
                  No power-ups available this week
                </div>
              )}
            </CollapsibleContent>
          </Collapsible>
        )}

        {!hasPicked && (
          <div className="space-y-3 pt-2">
            {/* Active Power-Up Indicator */}
            {selectedPowerUp && (
              <div 
                className={`p-3 border ${
                  selectedPowerUp === 'DOUBLE_DOWN' 
                    ? 'border-yellow-600/50 dark:border-yellow-500/50 bg-yellow-600/10 dark:bg-yellow-500/10' 
                    : selectedPowerUp === 'SAFETY_NET'
                    ? 'border-green-600/50 dark:border-green-500/50 bg-green-600/10 dark:bg-green-500/10'
                    : 'border-blue-600/50 dark:border-blue-500/50 bg-blue-600/10 dark:bg-blue-500/10'
                }`}
                data-testid="active-powerup-indicator"
              >
                <div className="font-mono text-xs font-bold text-center">
                  {selectedPowerUp === 'DOUBLE_DOWN' && '⚡ DOUBLE DOWN ACTIVE - 2x stars (win or lose)'}
                  {selectedPowerUp === 'SAFETY_NET' && '🛡️ SAFETY NET ACTIVE - Protected from loss'}
                  {selectedPowerUp === 'ORACLE_MODE' && '👁️ ORACLE MODE ACTIVE - Exact confidence revealed'}
                </div>
              </div>
            )}

            <div className="flex gap-3">
              <Button
                className={`flex-1 font-mono text-base ${
                  selectedPowerUp === 'DOUBLE_DOWN' 
                    ? 'border-2 border-yellow-600 dark:border-yellow-500' 
                    : selectedPowerUp === 'SAFETY_NET'
                    ? 'border-2 border-green-600 dark:border-green-500'
                    : selectedPowerUp === 'ORACLE_MODE'
                    ? 'border-2 border-blue-600 dark:border-blue-500'
                    : ''
                }`}
                onClick={() => handlePickAttempt("AGREE")}
                disabled={pickMutation.isPending}
                data-testid="button-agree"
              >
                [ AGREE ]
              </Button>
              <Button
                variant="secondary"
                className={`flex-1 font-mono text-base ${
                  selectedPowerUp === 'DOUBLE_DOWN' 
                    ? 'border-2 border-yellow-600 dark:border-yellow-500' 
                    : selectedPowerUp === 'SAFETY_NET'
                    ? 'border-2 border-green-600 dark:border-green-500'
                    : selectedPowerUp === 'ORACLE_MODE'
                    ? 'border-2 border-blue-600 dark:border-blue-500'
                    : ''
                }`}
                onClick={() => handlePickAttempt("DISAGREE")}
                disabled={pickMutation.isPending}
                data-testid="button-disagree"
              >
                [ DISAGREE ]
              </Button>
            </div>
          </div>
        )}

        {hasPicked && (
          <div className="space-y-3 pt-2">
            <div className="text-center font-mono text-muted-foreground" data-testid="text-locked">
              Your prediction is locked.
            </div>

            {data.communityStats && (
              <div className="p-4 border border-border">
                <div className="font-mono text-sm" data-testid="text-community-stats">
                  Community:{" "}
                  {data.communityStats.totalCount >= 25 ? (
                    <>
                      Agree {data.communityStats.agreePercent}% • Disagree{" "}
                      {data.communityStats.disagreePercent}% (n={data.communityStats.totalCount})
                    </>
                  ) : (
                    <>
                      Agree {data.communityStats.agreeCount} • Disagree{" "}
                      {data.communityStats.disagreeCount}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        
        {/* AI Analysis Section - Premium gated before match starts */}
        {data.prediction.fullAnalysis ? (
          <div className="pt-4 border-t border-border">
            <div className="font-mono text-sm font-bold mb-2">THE MACHINE'S ANALYSIS</div>
            <div className="font-mono text-sm text-muted-foreground whitespace-pre-wrap" data-testid="text-full-analysis">
              {data.prediction.fullAnalysis}
            </div>
          </div>
        ) : !data.isPremium && new Date(data.match.startTime).getTime() > Date.now() ? (
          <div className="pt-4 border-t border-border">
            <div className="p-4 border border-yellow-500/30 bg-yellow-500/5 text-center">
              <div className="font-mono text-sm text-yellow-500 font-bold mb-2">
                🔒 DETAILED ANALYSIS LOCKED
              </div>
              <div className="font-mono text-xs text-muted-foreground mb-3">
                Upgrade to Pro Punter to see The Machine's full breakdown before the match starts
              </div>
              <Button
                variant="outline"
                size="sm"
                className="font-mono hover-elevate active-elevate-2"
                data-testid="button-upgrade-analysis"
                onClick={() => window.location.href = "/subscribe"}
              >
                Upgrade to Pro - $9.99/mo
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
