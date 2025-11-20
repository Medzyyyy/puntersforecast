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
  tripleThreatsAvailable: number;
  streakProtectionsAvailable: number;
}

type ConfidenceLevel = 'LOW' | 'MEDIUM' | 'HIGH';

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
  const [confidenceLevel, setConfidenceLevel] = useState<ConfidenceLevel>('LOW');
  const [useTripleThreat, setUseTripleThreat] = useState(false);
  const [useStreakProtection, setUseStreakProtection] = useState(false);
  const countdown = useCountdown(data.match.startTime);

  // Track prediction view on mount
  useEffect(() => {
    analytics.prediction.view(data.match.id, data.match.league as 'NBA' | 'EPL');
  }, [data.match.id, data.match.league]);

  // Auto-downgrade confidence to LOW when Triple Threat is unchecked
  useEffect(() => {
    if (confidenceLevel === 'HIGH' && !useTripleThreat) {
      setConfidenceLevel('LOW');
      toast({
        title: "Confidence Downgraded",
        description: "HIGH confidence requires Triple Threat power-up",
      });
    }
  }, [useTripleThreat, confidenceLevel, toast]);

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
    
    // Validate HIGH confidence requires Triple Threat
    if (confidenceLevel === 'HIGH' && !useTripleThreat) {
      toast({
        title: "Triple Threat Required",
        description: "Activate Triple Threat power-up to use HIGH confidence",
        variant: "destructive",
      });
      return;
    }
    
    pickMutation.mutate(choice);
  };

  const handleConfidenceSelect = (level: ConfidenceLevel) => {
    // If selecting HIGH without Triple Threat, show tooltip
    if (level === 'HIGH' && !useTripleThreat && (!powerUps || powerUps.tripleThreatsAvailable === 0)) {
      toast({
        title: "Premium Feature",
        description: "Triple Threat power-up required for HIGH confidence",
      });
      return;
    }
    setConfidenceLevel(level);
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
      // Capture state snapshot at mutation start to prevent race conditions
      const tripleThreatActive = useTripleThreat;
      const streakProtectionActive = useStreakProtection;
      let safeConfidence = confidenceLevel;
      
      // SECURITY: Clamp HIGH confidence to MEDIUM if Triple Threat is not active
      // This prevents race condition where user unchecks Triple Threat and immediately submits
      if (safeConfidence === 'HIGH' && !tripleThreatActive) {
        safeConfidence = 'MEDIUM';
      }
      
      // Submit pick with validated confidence level and power-up flags
      const response = await apiRequest("POST", "/api/picks", {
        matchId: data.match.id,
        choice,
        confidenceLevel: safeConfidence,
        usedTripleThreat: tripleThreatActive,
        usedStreakProtection: streakProtectionActive,
      });
      return await response.json();
    },
    onSuccess: async (_, choice) => {
      // Track pick made
      const team = choice === "AGREE" ? 
        (data.prediction.machinePick === "HOME" ? "home" : "away") :
        (data.prediction.machinePick === "HOME" ? "away" : "home");
      analytics.prediction.pick(data.match.id, data.match.league as 'NBA' | 'EPL', team);
      
      // Reset state
      setConfidenceLevel('LOW');
      setUseTripleThreat(false);
      setUseStreakProtection(false);
      
      // Invalidate both endpoints and power-ups cache
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/predictions/spotlight"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/predictions/random"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/powerups/available"] }),
      ]);
      
      const powerUpsUsed = [];
      if (useTripleThreat) powerUpsUsed.push("Triple Threat");
      if (useStreakProtection) powerUpsUsed.push("Streak Protection");
      
      toast({
        title: "Pick recorded",
        description: powerUpsUsed.length > 0 
          ? `${confidenceLevel} confidence with ${powerUpsUsed.join(" + ")}!` 
          : `${confidenceLevel} confidence locked.`,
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

        </div>

        {/* Consensus View - Premium Only (before picking) */}
        {!hasPicked && isPremium && data.communityStats && data.communityStats.totalCount >= 25 && (
          <div className="p-3 border border-blue-500/30 bg-blue-500/5" data-testid="consensus-view">
            <div className="font-mono text-xs text-muted-foreground mb-1">
              CONSENSUS VIEW (PREMIUM)
            </div>
            <div className="font-mono text-sm">
              Agree {data.communityStats.agreePercent}% • Disagree {data.communityStats.disagreePercent}% (n={data.communityStats.totalCount})
            </div>
          </div>
        )}

        {!hasPicked && (
          <div className="space-y-4 pt-2">
            {/* Confidence Selector */}
            <div className="space-y-2">
              <div className="font-mono text-xs text-muted-foreground text-center">
                SELECT CONFIDENCE LEVEL
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Button
                  variant={confidenceLevel === 'LOW' ? 'default' : 'outline'}
                  className="font-mono text-sm flex-col h-auto py-3"
                  onClick={() => handleConfidenceSelect('LOW')}
                  data-testid="button-confidence-low"
                >
                  <div className="font-bold">LOW</div>
                  <div className="text-xs opacity-70">+1 / 0★</div>
                </Button>
                <Button
                  variant={confidenceLevel === 'MEDIUM' ? 'default' : 'outline'}
                  className="font-mono text-sm flex-col h-auto py-3"
                  onClick={() => handleConfidenceSelect('MEDIUM')}
                  data-testid="button-confidence-medium"
                >
                  <div className="font-bold">MEDIUM</div>
                  <div className="text-xs opacity-70">+2 / -1★</div>
                </Button>
                <Button
                  variant={confidenceLevel === 'HIGH' ? 'default' : 'outline'}
                  className={`font-mono text-sm flex-col h-auto py-3 ${
                    !useTripleThreat && 'opacity-50'
                  }`}
                  onClick={() => handleConfidenceSelect('HIGH')}
                  disabled={!useTripleThreat}
                  data-testid="button-confidence-high"
                >
                  <div className="font-bold">HIGH</div>
                  <div className="text-xs opacity-70">+3 / -2★ 🔒</div>
                </Button>
              </div>
            </div>

            {/* Power-Ups - Premium Only */}
            {isPremium && powerUps && (
              <div className="space-y-2 p-3 border border-border" data-testid="powerups-section">
                <div className="font-mono text-xs text-muted-foreground">
                  ⚡ POWER-UPS (1X/DAY)
                </div>
                
                {/* Triple Threat */}
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useTripleThreat}
                    onChange={(e) => setUseTripleThreat(e.target.checked)}
                    disabled={powerUps.tripleThreatsAvailable === 0}
                    className="mt-1"
                    data-testid="checkbox-triple-threat"
                  />
                  <div className="flex-1">
                    <div className="font-mono text-sm">
                      Triple Threat ({powerUps.tripleThreatsAvailable}x left)
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">
                      Unlocks HIGH confidence betting
                    </div>
                  </div>
                </label>

                {/* Streak Protection */}
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useStreakProtection}
                    onChange={(e) => setUseStreakProtection(e.target.checked)}
                    disabled={powerUps.streakProtectionsAvailable === 0}
                    className="mt-1"
                    data-testid="checkbox-streak-protection"
                  />
                  <div className="flex-1">
                    <div className="font-mono text-sm">
                      Streak Protection ({powerUps.streakProtectionsAvailable}x left)
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">
                      No star loss or streak break (HIGH capped at +2★)
                    </div>
                  </div>
                </label>
              </div>
            )}

            {/* Active Configuration Summary */}
            {(useTripleThreat || useStreakProtection) && (
              <div className="p-3 border border-green-500/50 bg-green-500/10" data-testid="active-config-summary">
                <div className="font-mono text-xs font-bold text-center">
                  {useTripleThreat && useStreakProtection && '⚡🛡️ TRIPLE THREAT + STREAK PROTECTION ACTIVE'}
                  {useTripleThreat && !useStreakProtection && '⚡ TRIPLE THREAT ACTIVE - HIGH confidence unlocked'}
                  {!useTripleThreat && useStreakProtection && '🛡️ STREAK PROTECTION ACTIVE - Streak protected'}
                </div>
              </div>
            )}

            {/* AGREE/DISAGREE Buttons with Confidence Display */}
            <div className="flex gap-3">
              <Button
                className="flex-1 font-mono text-base h-auto py-3 flex-col"
                onClick={() => handlePickAttempt("AGREE")}
                disabled={pickMutation.isPending}
                data-testid="button-agree"
              >
                <div>[ AGREE ]</div>
                <div className="text-xs opacity-70">
                  {confidenceLevel} {confidenceLevel === 'LOW' ? '+1/0★' : confidenceLevel === 'MEDIUM' ? '+2/-1★' : '+3/-2★'}
                </div>
              </Button>
              <Button
                variant="secondary"
                className="flex-1 font-mono text-base h-auto py-3 flex-col"
                onClick={() => handlePickAttempt("DISAGREE")}
                disabled={pickMutation.isPending}
                data-testid="button-disagree"
              >
                <div>[ DISAGREE ]</div>
                <div className="text-xs opacity-70">
                  {confidenceLevel} {confidenceLevel === 'LOW' ? '+1/0★' : confidenceLevel === 'MEDIUM' ? '+2/-1★' : '+3/-2★'}
                </div>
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
