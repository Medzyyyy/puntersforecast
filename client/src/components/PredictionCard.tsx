import { useState, useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ChatDrawer } from "./ChatDrawer";
import { MessageSquare, AlertCircle, Share2, Check, Zap, Shield, Eye, ChevronDown, Users, RotateCcw } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { useToast } from "@/hooks/use-toast";
import { isUnauthorizedError } from "@/lib/authUtils";
import { analytics } from "@/lib/analytics";

// Feature flag: Enable V2 Scoring (AGREE/DISAGREE without confidence levels)
const ENABLE_V2_SCORING = import.meta.env.VITE_ENABLE_V2_SCORING === 'true';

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
  const countdown = useCountdown(data.match.startTime);

  // Power-up state management
  const [powerUpInventory, setPowerUpInventory] = useState({
    analysisPeek: 0,
    consensusPeek: 0,
    secondChance: 0,
  });

  const [activeDayPasses, setActiveDayPasses] = useState({
    analysisPassActive: false,
    consensusPassActive: false,
    expiresAt: null as Date | null,
  });

  const [analysisUnlocked, setAnalysisUnlocked] = useState(false);
  const [consensusUnlocked, setConsensusUnlocked] = useState(false);

  const [showAnalysisConfirm, setShowAnalysisConfirm] = useState(false);
  const [showConsensusConfirm, setShowConsensusConfirm] = useState(false);
  const [showSecondChanceConfirm, setShowSecondChanceConfirm] = useState(false);

  // Track prediction view on mount
  useEffect(() => {
    analytics.prediction.view(data.match.id, data.match.league as 'NBA' | 'EPL');
  }, [data.match.id, data.match.league]);

  // Fetch power-up inventory and match-specific unlock state for free users
  useEffect(() => {
    if (isAuthenticated && !isPremium) {
      fetch('/api/powerups/inventory', { credentials: 'include' })
        .then(res => res.json())
        .then(data => setPowerUpInventory(data))
        .catch(err => console.error('Error fetching inventory:', err));

      fetch('/api/powerups/active-day-passes', { credentials: 'include' })
        .then(res => res.json())
        .then(data => setActiveDayPasses(data))
        .catch(err => console.error('Error fetching day passes:', err));

      // Check if this specific match has been unlocked via peek
      fetch(`/api/powerups/match-unlocks/${data.match.id}`, { credentials: 'include' })
        .then(res => res.json())
        .then(unlockData => {
          setAnalysisUnlocked(unlockData.analysisUnlocked || false);
          setConsensusUnlocked(unlockData.consensusUnlocked || false);
        })
        .catch(err => console.error('Error fetching match unlocks:', err));
    }
  }, [isAuthenticated, isPremium, data.match.id]);

  // Rehydrate unlock states from active day passes (takes priority over per-match unlocks)
  useEffect(() => {
    // Explicitly set unlock state based on day pass status
    if (activeDayPasses.analysisPassActive) {
      setAnalysisUnlocked(true);
    }
    if (activeDayPasses.consensusPassActive) {
      setConsensusUnlocked(true);
    }
    // Note: Don't set to false here - per-match unlocks from peeks should persist
  }, [activeDayPasses]);

  // Mutation: Activate single-use power-up (peek)
  const activatePowerUpMutation = useMutation({
    mutationFn: async (powerUpType: 'analysis_peek' | 'consensus_peek') => {
      const res = await apiRequest('POST', '/api/powerups/use-peek', {
        powerUpType: powerUpType === 'analysis_peek' ? 'ANALYSIS_PEEK' : 'CONSENSUS_PEEK',
        matchId: data.match.id,
      });
      return await res.json();
    },
    onSuccess: (_, powerUpType) => {
      setPowerUpInventory(prev => ({
        ...prev,
        [powerUpType === 'analysis_peek' ? 'analysisPeek' : 'consensusPeek']: prev[powerUpType === 'analysis_peek' ? 'analysisPeek' : 'consensusPeek'] - 1,
      }));

      if (powerUpType === 'analysis_peek') {
        setAnalysisUnlocked(true);
      } else {
        setConsensusUnlocked(true);
      }

      toast({
        title: '✨ Power-Up Activated',
        description: `${powerUpType === 'analysis_peek' ? 'AI Analysis' : 'Consensus View'} unlocked!`,
        duration: 5000,
      });
    },
    onError: (error: Error) => {
      toast({
        title: '❌ Failed to Activate',
        description: error.message,
        variant: 'destructive',
        duration: 5000,
      });
    },
  });

  // Mutation: Use Second Chance
  const useSecondChanceMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/powerups/use-second-chance', {
        matchId: data.match.id,
      });
      return await res.json();
    },
    onSuccess: (responseData) => {
      setPowerUpInventory(prev => ({
        ...prev,
        secondChance: responseData.remainingToday,
      }));

      queryClient.invalidateQueries({ queryKey: ['/api/picks'] });
      queryClient.invalidateQueries({ queryKey: ['/api/predictions/spotlight'] });
      queryClient.invalidateQueries({ queryKey: ['/api/predictions/random'] });

      toast({
        title: '🔄 Pick Undone',
        description: `Second Chance used. ${responseData.remainingToday} remaining.`,
        duration: 5000,
      });
    },
    onError: (error: Error) => {
      toast({
        title: '❌ Failed to Undo Pick',
        description: error.message,
        variant: 'destructive',
        duration: 5000,
      });
    },
  });

  const handlePickAttempt = (choice: "AGREE" | "DISAGREE") => {
    if (!isAuthenticated) {
      showLoginModal();
      return;
    }
    
    pickMutation.mutate(choice);
  };

  const handleConfidenceSelect = (level: ConfidenceLevel) => {
    // All confidence levels are free for all users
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
      // Submit pick with chosen confidence level (all levels are free)
      const response = await apiRequest("POST", "/api/picks", {
        matchId: data.match.id,
        choice,
        confidenceLevel: confidenceLevel,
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
      
      // Invalidate prediction endpoints
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/predictions/spotlight"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/predictions/random"] }),
      ]);
      
      toast({
        title: "Pick recorded",
        description: `${confidenceLevel} confidence locked.`,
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

  // Helper functions for power-up checks
  const canUnlockAnalysis = !isPremium && (
    activeDayPasses.analysisPassActive || powerUpInventory.analysisPeek > 0
  );

  const canUnlockConsensus = !isPremium && (
    activeDayPasses.consensusPassActive || powerUpInventory.consensusPeek > 0
  );

  const canUseSecondChance = hasPicked && countdown !== "Match has started" && (
    isPremium || powerUpInventory.secondChance > 0
  );

  // Handler functions for unlocking power-ups
  const handleUnlockAnalysis = () => {
    if (activeDayPasses.analysisPassActive) {
      setAnalysisUnlocked(true);
    } else if (powerUpInventory.analysisPeek > 0) {
      setShowAnalysisConfirm(true);
    }
  };

  const handleUnlockConsensus = () => {
    if (activeDayPasses.consensusPassActive) {
      setConsensusUnlocked(true);
    } else if (powerUpInventory.consensusPeek > 0) {
      setShowConsensusConfirm(true);
    }
  };

  return (
    <>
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

        {/* Consensus View - Premium or Unlocked */}
        {!hasPicked && (isPremium || consensusUnlocked) && data.communityStats && data.communityStats.totalCount >= 25 && (
          <div className="p-3 border border-blue-500/30 bg-blue-500/5" data-testid="consensus-view">
            <div className="font-mono text-xs text-muted-foreground mb-1">
              CONSENSUS VIEW {isPremium ? '(PREMIUM)' : '(UNLOCKED)'}
            </div>
            <div className="font-mono text-sm">
              Agree {data.communityStats.agreePercent}% • Disagree {data.communityStats.disagreePercent}% (n={data.communityStats.totalCount})
            </div>
          </div>
        )}

        {/* Consensus View Unlock Button for Free Users */}
        {!hasPicked && canUnlockConsensus && !consensusUnlocked && data.communityStats && data.communityStats.totalCount >= 25 && (
          <div className="p-3 border border-border">
            <Button
              onClick={handleUnlockConsensus}
              disabled={activatePowerUpMutation.isPending}
              className="w-full font-mono"
              variant="outline"
              data-testid="button-unlock-consensus"
            >
              <Users className="mr-2 h-4 w-4" />
              {activatePowerUpMutation.isPending ? (
                'Unlocking...'
              ) : activeDayPasses.consensusPassActive ? (
                'View Consensus (Day Pass Active)'
              ) : (
                `View Consensus (${powerUpInventory.consensusPeek} Peek${powerUpInventory.consensusPeek !== 1 ? 's' : ''} Left)`
              )}
            </Button>
          </div>
        )}

        {!hasPicked && (
          <div className="space-y-4 pt-2">
            {/* Confidence Selector (V1 only) */}
            {!ENABLE_V2_SCORING && (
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
                    className="font-mono text-sm flex-col h-auto py-3"
                    onClick={() => handleConfidenceSelect('HIGH')}
                    data-testid="button-confidence-high"
                  >
                    <div className="font-bold">HIGH</div>
                    <div className="text-xs opacity-70">+3 / -2★</div>
                  </Button>
                </div>
              </div>
            )}

            {/* AGREE/DISAGREE Buttons */}
            <div className="flex gap-3">
              <Button
                className="flex-1 font-mono text-base h-auto py-3 flex-col"
                onClick={() => handlePickAttempt("AGREE")}
                disabled={pickMutation.isPending}
                data-testid="button-agree"
              >
                <div>[ AGREE ]</div>
                <div className="text-xs opacity-70">
                  {ENABLE_V2_SCORING ? '+1★ / 0★' : `${confidenceLevel} ${confidenceLevel === 'LOW' ? '+1/0★' : confidenceLevel === 'MEDIUM' ? '+2/-1★' : '+3/-2★'}`}
                </div>
                {(isPremium || consensusUnlocked) && data.communityStats && data.communityStats.totalCount >= 25 && (
                  <div className="text-xs opacity-50 mt-1">
                    {data.communityStats.agreePercent}% community
                  </div>
                )}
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
                  {ENABLE_V2_SCORING ? '+2★ / -1★' : `${confidenceLevel} ${confidenceLevel === 'LOW' ? '+1/0★' : confidenceLevel === 'MEDIUM' ? '+2/-1★' : '+3/-2★'}`}
                </div>
                {(isPremium || consensusUnlocked) && data.communityStats && data.communityStats.totalCount >= 25 && (
                  <div className="text-xs opacity-50 mt-1">
                    {data.communityStats.disagreePercent}% community
                  </div>
                )}
              </Button>
            </div>
          </div>
        )}

        {hasPicked && (
          <div className="space-y-3 pt-2">
            <div className="text-center font-mono text-muted-foreground" data-testid="text-locked">
              Your prediction is locked.
            </div>

            {/* Second Chance Button */}
            {canUseSecondChance && (
              <Button
                onClick={() => setShowSecondChanceConfirm(true)}
                disabled={useSecondChanceMutation.isPending}
                className="w-full font-mono"
                variant="destructive"
                data-testid="button-use-second-chance"
              >
                <RotateCcw className="mr-2 h-4 w-4" />
                {useSecondChanceMutation.isPending ? (
                  'Undoing Pick...'
                ) : (
                  `Undo Pick (Second Chance)`
                )}
              </Button>
            )}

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
        
        {/* AI Analysis Section */}
        {(isPremium || analysisUnlocked) && data.prediction.fullAnalysis && (
          <div className="pt-4 border-t border-border">
            <div className="font-mono text-sm font-bold mb-2 flex items-center gap-2">
              <Eye className="w-4 h-4" />
              THE MACHINE'S ANALYSIS
              {isPremium && <Badge variant="secondary" className="text-xs">PREMIUM</Badge>}
              {!isPremium && analysisUnlocked && <Badge variant="secondary" className="text-xs">UNLOCKED</Badge>}
            </div>
            <div className="font-mono text-sm text-muted-foreground whitespace-pre-wrap" data-testid="text-full-analysis">
              {data.prediction.fullAnalysis}
            </div>
          </div>
        )}
        
        {/* Unlock Analysis Button for Free Users with Power-Ups */}
        {canUnlockAnalysis && !analysisUnlocked && data.prediction.fullAnalysis && (
          <div className="pt-4 border-t border-border">
            <div className="font-mono text-sm font-bold mb-2 text-muted-foreground flex items-center gap-2">
              <Eye className="w-4 h-4" />
              THE MACHINE'S ANALYSIS
              <Badge variant="outline" className="text-xs">LOCKED</Badge>
            </div>
            <Button
              onClick={handleUnlockAnalysis}
              disabled={activatePowerUpMutation.isPending}
              className="w-full font-mono"
              variant="outline"
              data-testid="button-unlock-analysis"
            >
              <Eye className="mr-2 h-4 w-4" />
              {activatePowerUpMutation.isPending ? (
                'Unlocking...'
              ) : activeDayPasses.analysisPassActive ? (
                'Unlock AI Analysis (Day Pass Active)'
              ) : (
                `Unlock AI Analysis (${powerUpInventory.analysisPeek} Peek${powerUpInventory.analysisPeek !== 1 ? 's' : ''} Left)`
              )}
            </Button>
          </div>
        )}

        {/* PREMIUM SYSTEM TEMPORARILY HIDDEN */}
        {/* Upgrade Prompt for Free Users without Power-Ups */}
        {/* {!isPremium && !canUnlockAnalysis && !analysisUnlocked && data.prediction.fullAnalysis && (
          <div className="pt-4 border-t border-border">
            <div className="font-mono text-sm font-bold mb-2 text-muted-foreground flex items-center gap-2">
              <Eye className="w-4 h-4" />
              THE MACHINE'S ANALYSIS
              <Badge variant="outline" className="text-xs">LOCKED</Badge>
            </div>
            <div className="font-mono text-sm text-muted-foreground italic">
              Upgrade to Pro Punter for unlimited AI analysis or complete daily challenges to earn Analysis Peeks.
            </div>
          </div>
        )} */}
      </CardContent>
    </Card>

    {/* Confirmation Dialogs */}
    <AlertDialog open={showAnalysisConfirm} onOpenChange={setShowAnalysisConfirm}>
      <AlertDialogContent data-testid="dialog-confirm-analysis">
        <AlertDialogHeader>
          <AlertDialogTitle>Use Analysis Peek?</AlertDialogTitle>
          <AlertDialogDescription>
            You have {powerUpInventory.analysisPeek} Analysis Peek{powerUpInventory.analysisPeek !== 1 ? 's' : ''} left this week.
            {powerUpInventory.analysisPeek === 1 && " This is your last one!"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="button-cancel-analysis">Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              setShowAnalysisConfirm(false);
              activatePowerUpMutation.mutate('analysis_peek');
            }}
            data-testid="button-confirm-analysis"
          >
            Use It
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog open={showConsensusConfirm} onOpenChange={setShowConsensusConfirm}>
      <AlertDialogContent data-testid="dialog-confirm-consensus">
        <AlertDialogHeader>
          <AlertDialogTitle>Use Consensus Peek?</AlertDialogTitle>
          <AlertDialogDescription>
            You have {powerUpInventory.consensusPeek} Consensus Peek{powerUpInventory.consensusPeek !== 1 ? 's' : ''} left this week.
            {powerUpInventory.consensusPeek === 1 && " This is your last one!"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="button-cancel-consensus">Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              setShowConsensusConfirm(false);
              activatePowerUpMutation.mutate('consensus_peek');
            }}
            data-testid="button-confirm-consensus"
          >
            Use It
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog open={showSecondChanceConfirm} onOpenChange={setShowSecondChanceConfirm}>
      <AlertDialogContent data-testid="dialog-confirm-second-chance">
        <AlertDialogHeader>
          <AlertDialogTitle>Use Second Chance?</AlertDialogTitle>
          <AlertDialogDescription>
            This will undo your pick and allow you to make a new prediction.
            {!isPremium && ` You have ${powerUpInventory.secondChance} Second Chance${powerUpInventory.secondChance !== 1 ? 's' : ''} remaining.`}
            {isPremium && " You get 1 per day."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="button-cancel-second-chance">Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              setShowSecondChanceConfirm(false);
              useSecondChanceMutation.mutate();
            }}
            data-testid="button-confirm-second-chance"
          >
            Undo Pick
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
