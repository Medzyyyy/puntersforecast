import { useState, useEffect, memo } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { MatchComments } from "./MatchComments";
import { MessageSquare, AlertCircle, Share2, Check, Zap, Shield, Eye, ChevronDown } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { useToast } from "@/hooks/use-toast";
import { isUnauthorizedError } from "@/lib/authUtils";
import { analytics } from "@/lib/analytics";

// Team abbreviation mapping for proper display (e.g., "GSW" not "GOL" for Golden State)
const TEAM_ABBREVIATIONS: Record<string, string> = {
  // NBA
  "Atlanta Hawks": "ATL",
  "Boston Celtics": "BOS",
  "Brooklyn Nets": "BKN",
  "Charlotte Hornets": "CHA",
  "Chicago Bulls": "CHI",
  "Cleveland Cavaliers": "CLE",
  "Dallas Mavericks": "DAL",
  "Denver Nuggets": "DEN",
  "Detroit Pistons": "DET",
  "Golden State Warriors": "GSW",
  "Houston Rockets": "HOU",
  "Indiana Pacers": "IND",
  "Los Angeles Clippers": "LAC",
  "LA Clippers": "LAC",
  "Los Angeles Lakers": "LAL",
  "LA Lakers": "LAL",
  "Memphis Grizzlies": "MEM",
  "Miami Heat": "MIA",
  "Milwaukee Bucks": "MIL",
  "Minnesota Timberwolves": "MIN",
  "New Orleans Pelicans": "NOP",
  "New York Knicks": "NYK",
  "Oklahoma City Thunder": "OKC",
  "Orlando Magic": "ORL",
  "Philadelphia 76ers": "PHI",
  "Phoenix Suns": "PHX",
  "Portland Trail Blazers": "POR",
  "Sacramento Kings": "SAC",
  "San Antonio Spurs": "SAS",
  "Toronto Raptors": "TOR",
  "Utah Jazz": "UTA",
  "Washington Wizards": "WAS",
  // EPL
  "Arsenal": "ARS",
  "Aston Villa": "AVL",
  "Bournemouth": "BOU",
  "Brentford": "BRE",
  "Brighton & Hove Albion": "BHA",
  "Brighton": "BHA",
  "Chelsea": "CHE",
  "Crystal Palace": "CRY",
  "Everton": "EVE",
  "Fulham": "FUL",
  "Ipswich Town": "IPS",
  "Leicester City": "LEI",
  "Liverpool": "LIV",
  "Manchester City": "MCI",
  "Manchester United": "MUN",
  "Newcastle United": "NEW",
  "Nottingham Forest": "NFO",
  "Southampton": "SOU",
  "Tottenham Hotspur": "TOT",
  "West Ham United": "WHU",
  "Wolverhampton Wanderers": "WOL",
  "Wolves": "WOL",
  // NFL
  "Arizona Cardinals": "ARI",
  "Atlanta Falcons": "ATL",
  "Baltimore Ravens": "BAL",
  "Buffalo Bills": "BUF",
  "Carolina Panthers": "CAR",
  "Chicago Bears": "CHI",
  "Cincinnati Bengals": "CIN",
  "Cleveland Browns": "CLE",
  "Dallas Cowboys": "DAL",
  "Denver Broncos": "DEN",
  "Detroit Lions": "DET",
  "Green Bay Packers": "GB",
  "Houston Texans": "HOU",
  "Indianapolis Colts": "IND",
  "Jacksonville Jaguars": "JAX",
  "Kansas City Chiefs": "KC",
  "Las Vegas Raiders": "LV",
  "Los Angeles Chargers": "LAC",
  "Los Angeles Rams": "LAR",
  "Miami Dolphins": "MIA",
  "Minnesota Vikings": "MIN",
  "New England Patriots": "NE",
  "New Orleans Saints": "NO",
  "New York Giants": "NYG",
  "New York Jets": "NYJ",
  "Philadelphia Eagles": "PHI",
  "Pittsburgh Steelers": "PIT",
  "San Francisco 49ers": "SF",
  "Seattle Seahawks": "SEA",
  "Tampa Bay Buccaneers": "TB",
  "Tennessee Titans": "TEN",
  "Washington Commanders": "WAS",
  // MLB
  "Arizona Diamondbacks": "ARI",
  "Atlanta Braves": "ATL",
  "Baltimore Orioles": "BAL",
  "Boston Red Sox": "BOS",
  "Chicago Cubs": "CHC",
  "Chicago White Sox": "CWS",
  "Cincinnati Reds": "CIN",
  "Cleveland Guardians": "CLE",
  "Colorado Rockies": "COL",
  "Detroit Tigers": "DET",
  "Houston Astros": "HOU",
  "Kansas City Royals": "KC",
  "Los Angeles Angels": "LAA",
  "Los Angeles Dodgers": "LAD",
  "Miami Marlins": "MIA",
  "Milwaukee Brewers": "MIL",
  "Minnesota Twins": "MIN",
  "New York Mets": "NYM",
  "New York Yankees": "NYY",
  "Oakland Athletics": "OAK",
  "Philadelphia Phillies": "PHI",
  "Pittsburgh Pirates": "PIT",
  "San Diego Padres": "SD",
  "San Francisco Giants": "SF",
  "Seattle Mariners": "SEA",
  "St. Louis Cardinals": "STL",
  "Tampa Bay Rays": "TB",
  "Texas Rangers": "TEX",
  "Toronto Blue Jays": "TOR",
  "Washington Nationals": "WSH",
};

function getTeamAbbreviation(teamName: string): string {
  // First check exact match
  if (TEAM_ABBREVIATIONS[teamName]) {
    return TEAM_ABBREVIATIONS[teamName];
  }
  // Check partial match (team name contains or is contained in mapping)
  for (const [name, abbr] of Object.entries(TEAM_ABBREVIATIONS)) {
    if (teamName.toLowerCase().includes(name.toLowerCase()) || 
        name.toLowerCase().includes(teamName.toLowerCase())) {
      return abbr;
    }
  }
  // Fallback: first 3 characters uppercase
  return teamName.slice(0, 3).toUpperCase();
}

interface InjuryReport {
  playerName: string;
  status: string;
  description: string;
  date?: string;
  // Impact tier fields (from playerImpact analysis)
  tier?: 'HIGH' | 'MEDIUM' | 'LOW';
  netDelta?: number;
  minutes?: number;
}

interface PropTip {
  playerName: string;
  market: string;
  line: number;
  pick: string;
  odds: number;
  confidence: number;
  rationale: string;
  playerRecentAvg?: number;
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
    factorWeights?: {
      elo: number;
      teamStats: number;
      injuries: number;
      h2hRestHome: number;
      isLive?: boolean;
    };
  };
  propTip?: PropTip | null;
  isGold: boolean;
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

interface PowerUpInventoryItem {
  id: string;
  powerUpType: string;
  quantity: number;
  name: string;
  description: string;
  rarity: 'common' | 'rare' | 'epic';
}

interface PowerUpsAvailable {
  tripleThreatsAvailable: number;
  streakProtectionsAvailable: number;
  inventory: PowerUpInventoryItem[];
}

interface RankMultiplier {
  weeklyMultiplier: number;
  monthlyMultiplier: number;
  effectiveMultiplier: number;
  boostActive: boolean;
}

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

export const PredictionCard = memo(function PredictionCard({ data, isAuthenticated, onPickSuccess }: { data: PredictionData; isAuthenticated: boolean; onPickSuccess?: () => void }) {
  const { toast } = useToast();
  const { showLoginModal } = useAuthModal();
  const [chatOpen, setChatOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [useStreakProtection, setUseStreakProtection] = useState(false);
  
  // State for tactical power-ups activation
  const [useSecondChance, setUseSecondChance] = useState(false);
  const [useConsensusPeek, setUseConsensusPeek] = useState(false);
  const [useSafetyNet, setUseSafetyNet] = useState(false);
  const [useRankDecayShield, setUseRankDecayShield] = useState(false);
  const [useStreakShield, setUseStreakShield] = useState(false);
  
  // State for power-ups section collapsible (collapsed by default)
  const [powerUpsExpanded, setPowerUpsExpanded] = useState(false);
  
  // State for power-up confirmation
  const [powerUpsConfirmed, setPowerUpsConfirmed] = useState(false);
  
  // State for consensus data from Consensus Peek power-up
  const [localConsensusData, setLocalConsensusData] = useState<{
    agreeCount: number;
    disagreeCount: number;
    totalCount: number;
    agreePercent: number;
    disagreePercent: number;
  } | null>(null);
  
  const countdown = useCountdown(data.match.startTime);

  // Load saved power-up state from localStorage on mount
  useEffect(() => {
    const storageKey = `powerups_${data.match.id}`;
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setUseStreakProtection(parsed.useStreakProtection || false);
        setUseSecondChance(parsed.useSecondChance || false);
        setUseConsensusPeek(parsed.useConsensusPeek || false);
        setUseSafetyNet(parsed.useSafetyNet || false);
        setUseRankDecayShield(parsed.useRankDecayShield || false);
        setUseStreakShield(parsed.useStreakShield || false);
        setPowerUpsConfirmed(parsed.powerUpsConfirmed || false);
      } catch (e) {
        console.error('Failed to parse saved power-ups:', e);
      }
    }
  }, [data.match.id]);

  // Save power-up state to localStorage whenever it changes (skip if all are false)
  useEffect(() => {
    const storageKey = `powerups_${data.match.id}`;
    const anyActive = useStreakProtection || useSecondChance || useConsensusPeek || useSafetyNet || useRankDecayShield || useStreakShield || powerUpsConfirmed;
    
    if (anyActive) {
      const state = {
        useStreakProtection,
        useSecondChance,
        useConsensusPeek,
        useSafetyNet,
        useRankDecayShield,
        useStreakShield,
        powerUpsConfirmed,
      };
      localStorage.setItem(storageKey, JSON.stringify(state));
    } else {
      // If everything is false, remove from localStorage
      localStorage.removeItem(storageKey);
    }
  }, [data.match.id, useStreakProtection, useSecondChance, useConsensusPeek, useSafetyNet, useRankDecayShield, useStreakShield, powerUpsConfirmed]);

  // Track prediction view on mount
  useEffect(() => {
    analytics.prediction.view(data.match.id, data.match.league as 'NBA' | 'EPL');
  }, [data.match.id, data.match.league]);


  // Fetch power-ups with caching to reduce network churn during transitions
  const { data: powerUps, isLoading: isPowerUpsLoading } = useQuery<PowerUpsAvailable>({
    queryKey: ['/api/powerups/available'],
    enabled: isAuthenticated,
    staleTime: 60000, // Cache for 1 minute to reduce refetches
  });

  // Fetch user's current rank multiplier with caching
  const { data: multiplier } = useQuery<RankMultiplier>({
    queryKey: ['/api/user/rank-multiplier'],
    enabled: isAuthenticated,
    staleTime: 60000, // Cache for 1 minute
  });

  // Fetch comment count for badge display (cached to reduce refetches)
  const { data: comments = [] } = useQuery<Array<{ id: string }>>({
    queryKey: ["/api/matches", data.match.id, "comments"],
    staleTime: 60000, // Cache for 1 minute to reduce network churn during transitions
  });
  const commentCount = comments.length;

  // Fetch spread prediction with caching to reduce refetches
  const { data: spreadPrediction } = useQuery<{
    predictedHomeScore: number;
    predictedAwayScore: number;
    predictedSpread: number;
    predictedTotal: number;
  }>({
    queryKey: ['/api/spread-predictions/match', data.match.id],
    staleTime: 300000, // Cache for 5 minutes - spread predictions rarely change
  });

  // Validate persisted power-up state against current inventory (runs when ANY power-up is active)
  useEffect(() => {
    const anyPowerUpActive = useStreakProtection || useSecondChance || useConsensusPeek || useSafetyNet || useRankDecayShield || useStreakShield;
    
    if (powerUps && anyPowerUpActive) {
      const hasSecondChance = powerUps.inventory?.some(item => item.powerUpType === 'second_chance' && item.quantity > 0) || false;
      const hasConsensusPeek = powerUps.inventory?.some(item => item.powerUpType === 'consensus_peek' && item.quantity > 0) || false;
      const hasSafetyNet = powerUps.inventory?.some(item => item.powerUpType === 'safety_net' && item.quantity > 0) || false;
      const hasRankDecayShield = powerUps.inventory?.some(item => item.powerUpType === 'rank_decay_shield' && item.quantity > 0) || false;
      const hasStreakShield = powerUps.inventory?.some(item => item.powerUpType === 'streak_shield' && item.quantity > 0) || false;
      const hasStreakProtection = (powerUps.streakProtectionsAvailable || 0) > 0;
      
      // Auto-clear power-ups that are no longer available in inventory
      if (useSecondChance && !hasSecondChance) setUseSecondChance(false);
      if (useConsensusPeek && !hasConsensusPeek) setUseConsensusPeek(false);
      if (useSafetyNet && !hasSafetyNet) setUseSafetyNet(false);
      if (useRankDecayShield && !hasRankDecayShield) setUseRankDecayShield(false);
      if (useStreakShield && !hasStreakShield) setUseStreakShield(false);
      if (useStreakProtection && !hasStreakProtection) setUseStreakProtection(false);
      
      // If no power-ups are valid anymore, clear confirmed state and localStorage
      const anyPowerUpStillValid = 
        (useStreakProtection && hasStreakProtection) ||
        (useSecondChance && hasSecondChance) ||
        (useConsensusPeek && hasConsensusPeek) ||
        (useSafetyNet && hasSafetyNet) ||
        (useRankDecayShield && hasRankDecayShield) ||
        (useStreakShield && hasStreakShield);
      
      if (!anyPowerUpStillValid) {
        setPowerUpsConfirmed(false);
        const storageKey = `powerups_${data.match.id}`;
        localStorage.removeItem(storageKey);
      }
    }
  }, [powerUps, data.match.id, useStreakProtection, useSecondChance, useConsensusPeek, useSafetyNet, useRankDecayShield, useStreakShield]);

  const handlePickAttempt = (choice: "AGREE" | "DISAGREE") => {
    if (!isAuthenticated) {
      showLoginModal();
      return;
    }
    
    // Optimistic UI: Load next prediction IMMEDIATELY on click
    // Don't wait for server response - makes the UI feel instant
    if (onPickSuccess) {
      onPickSuccess();
    }
    
    // Run mutation in background - will show error toast if it fails
    pickMutation.mutate(choice);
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

  const deletePickMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest('DELETE', `/api/picks/${data.match.id}`, {});
      return await response.json();
    },
    onSuccess: () => {
      // Invalidate queries to refetch fresh data
      queryClient.invalidateQueries({ queryKey: ["/api/predictions/spotlight"] });
      queryClient.invalidateQueries({ 
        predicate: (query) => {
          const key = query.queryKey[0];
          return typeof key === 'string' && key.startsWith('/api/predictions/random');
        }
      });
      queryClient.invalidateQueries({ queryKey: ["/api/powerups/available"] });
      
      toast({
        title: "Pick deleted",
        description: "You can now make a new pick for this match",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to delete pick",
        variant: "destructive",
      });
    },
  });

  const pickMutation = useMutation({
    mutationFn: async (choice: "AGREE" | "DISAGREE") => {
      // Binary choice system (AGREE/DISAGREE only) with tactical power-ups
      const streakProtectionActive = useStreakProtection;
      
      // Submit pick with choice and all power-up flags
      const response = await apiRequest("POST", "/api/picks", {
        matchId: data.match.id,
        choice,
        usedStreakProtection: streakProtectionActive,
        usedSecondChance: useSecondChance,
        usedConsensusPeek: useConsensusPeek,
        usedSafetyNet: useSafetyNet,
      });
      return await response.json();
    },
    onSuccess: (_, choice) => {
      // Track pick made
      const team = choice === "AGREE" ? 
        (data.prediction.machinePick === "HOME" ? "home" : "away") :
        (data.prediction.machinePick === "HOME" ? "away" : "home");
      analytics.prediction.pick(data.match.id, data.match.league as 'NBA' | 'EPL', team);
      
      // Build active power-ups description
      const activePowerUps = [];
      if (useStreakProtection) activePowerUps.push('Streak Protection');
      if (useSecondChance) activePowerUps.push('Second Chance');
      if (useConsensusPeek) activePowerUps.push('Consensus Peek');
      if (useSafetyNet) activePowerUps.push('Safety Net');
      if (useRankDecayShield) activePowerUps.push('Rank Decay Shield');
      if (useStreakShield) activePowerUps.push('Streak Shield');
      
      // Reset all power-up states
      setUseStreakProtection(false);
      setUseSecondChance(false);
      setUseConsensusPeek(false);
      setUseSafetyNet(false);
      setUseRankDecayShield(false);
      setUseStreakShield(false);
      setPowerUpsConfirmed(false);
      setLocalConsensusData(null);
      
      // Clear localStorage for this match
      const storageKey = `powerups_${data.match.id}`;
      localStorage.removeItem(storageKey);
      
      toast({
        title: "Pick recorded",
        description: activePowerUps.length > 0
          ? `${choice} with ${activePowerUps.join(', ')}!`
          : `${choice} locked in.`,
      });
      
      // Background tasks - invalidate caches and check bounties without blocking
      // Note: onPickSuccess already called immediately on click for instant UI
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/predictions/spotlight"] }),
        queryClient.invalidateQueries({ 
          predicate: (query) => {
            const key = query.queryKey[0];
            return typeof key === 'string' && key.startsWith('/api/predictions/random');
          }
        }),
        queryClient.invalidateQueries({ queryKey: ["/api/powerups/available"] }),
      ]).catch(err => console.error('Cache invalidation failed:', err));
      
      // Check bounty progress in background (non-blocking)
      (async () => {
        try {
          await queryClient.invalidateQueries({ queryKey: ['/api/bounty/daily'] });
          
          const bountyResponse = await fetch('/api/bounty/daily', { credentials: 'include' });
          if (bountyResponse.ok) {
            const bountyData = await bountyResponse.json();
            
            if (bountyData.task && !bountyData.isCompleted) {
              const newProgress = bountyData.task.progress;
              const goal = bountyData.task.goal;
              
              if (newProgress >= goal) {
                const claimResponse = await fetch('/api/bounty/complete', {
                  method: 'POST',
                  credentials: 'include',
                  headers: { 'Content-Type': 'application/json' },
                });
                
                if (claimResponse.ok) {
                  const claimData = await claimResponse.json();
                  queryClient.invalidateQueries({ queryKey: ['/api/bounty/daily'] });
                  queryClient.invalidateQueries({ queryKey: ['/api/powerups/available'] });
                  
                  toast({
                    title: "Daily Bounty Complete!",
                    description: `You earned: ${claimData.reward?.name || 'a power-up'}!`,
                  });
                }
              } else {
                toast({
                  title: "Bounty Progress",
                  description: `${bountyData.task.title}: ${newProgress}/${goal}`,
                });
              }
            }
          }
        } catch (bountyError) {
          console.error('Bounty check failed:', bountyError);
        }
      })();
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
                  variant="outline"
                  size="sm"
                  data-testid="button-open-comments"
                  className="gap-1.5 font-mono text-xs border-blue-500/50 text-blue-500 hover:text-blue-600 hover:bg-blue-500/10 hover:border-blue-500"
                >
                  <MessageSquare className="h-4 w-4" />
                  <span>{commentCount > 0 ? commentCount : "Chat"}</span>
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-full sm:max-w-md p-0">
                <MatchComments
                  matchId={data.match.id}
                  matchTitle={`${data.match.awayTeam} @ ${data.match.homeTeam}`}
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
        {/* Injury Alerts - League-wide context with Impact Tiers */}
        {data.match.league === 'NBA' && data.prediction.leagueInjuries && data.prediction.leagueInjuries.length > 0 ? (
          <div className="border border-red-600/50 dark:border-red-500/50 bg-red-600/5 dark:bg-red-500/5 p-3" data-testid="injury-alert">
            <div className="flex items-start gap-2">
              <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-500 flex-shrink-0 mt-0.5" />
              <div className="flex-1 space-y-2">
                <div className="font-mono text-xs text-red-600 dark:text-red-500 font-bold">
                  INJURY IMPACT ANALYSIS
                </div>
                <div className="space-y-1.5">
                  {data.prediction.leagueInjuries
                    .filter(injury => injury.status === "Out" || injury.status === "Questionable" || injury.status === "Doubtful")
                    .slice(0, 6)
                    .map((injury, idx) => (
                      <div key={idx} className="flex items-center gap-2 font-mono text-xs" data-testid={`injury-${idx}`}>
                        {/* Impact Badge */}
                        {injury.tier === 'HIGH' ? (
                          <span className="px-1.5 py-0.5 bg-red-500/20 border border-red-500/50 text-red-600 dark:text-red-400 text-[10px] font-bold" data-testid={`injury-tier-${idx}`}>
                            HIGH
                          </span>
                        ) : injury.tier === 'MEDIUM' ? (
                          <span className="px-1.5 py-0.5 bg-yellow-500/20 border border-yellow-500/50 text-yellow-600 dark:text-yellow-400 text-[10px] font-bold" data-testid={`injury-tier-${idx}`}>
                            MED
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 bg-muted border border-muted-foreground/30 text-muted-foreground text-[10px]" data-testid={`injury-tier-${idx}`}>
                            LOW
                          </span>
                        )}
                        {/* Player Name & Status */}
                        <span className={`${injury.tier === 'HIGH' ? 'text-foreground font-semibold' : 'text-muted-foreground'}`}>
                          {injury.playerName}
                        </span>
                        <span className="text-muted-foreground/70">
                          [{injury.status}]
                        </span>
                        {/* Net Rating Tooltip */}
                        {injury.netDelta !== undefined && injury.netDelta !== 0 && (
                          <span className={`text-[10px] ${injury.netDelta > 0 ? 'text-green-500' : 'text-red-500'}`}>
                            ({injury.netDelta > 0 ? '+' : ''}{injury.netDelta.toFixed(1)})
                          </span>
                        )}
                      </div>
                    ))}
                  {data.prediction.leagueInjuries.length > 6 && (
                    <div className="text-muted-foreground/70 text-xs mt-1 font-mono">
                      + {data.prediction.leagueInjuries.length - 6} more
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

        {/* Community Consensus View - Backend gates this based on authorization OR Consensus Peek power-up */}
        {!hasPicked && isAuthenticated && (data.communityStats || localConsensusData) && (
          <div className="p-3 border border-blue-500/30 bg-blue-500/5" data-testid="consensus-view">
            <div className="font-mono text-xs text-muted-foreground mb-1 flex items-center justify-between">
              <span>COMMUNITY CONSENSUS</span>
              {((data.communityStats?.totalCount ?? 0) < 25 || localConsensusData) && (
                <Badge variant="outline" className="text-xs">Consensus Peek Active</Badge>
              )}
            </div>
            <div className="font-mono text-sm">
              {(() => {
                const stats = localConsensusData || data.communityStats;
                if (!stats || stats.totalCount === 0) {
                  return (
                    <div className="text-muted-foreground/70" data-testid="consensus-empty">
                      No picks yet. You'll be the first!
                    </div>
                  );
                }
                return <>Agree {stats.agreePercent}% • Disagree {stats.disagreePercent}% (n={stats.totalCount})</>;
              })()}
            </div>
          </div>
        )}

        {!hasPicked && (
          <div className="space-y-4 pt-2">
            {/* Rank Multiplier Boost Banner */}
            {multiplier?.boostActive && (
              <div className="p-3 border border-green-500/50 bg-green-500/10" data-testid="multiplier-boost-banner">
                <div className="font-mono text-xs font-bold text-center text-green-600 dark:text-green-400">
                  🚀 {multiplier.effectiveMultiplier}x RANK BOOST ACTIVE
                </div>
                <div className="font-mono text-xs text-center text-muted-foreground mt-1">
                  Your wins earn {multiplier.effectiveMultiplier === 1.15 ? '15%' : '30%'} more stars until tomorrow's freeze
                </div>
              </div>
            )}

            {/* Power-Ups Inventory & Activation - Collapsible (collapsed by default) */}
            {powerUps && (powerUps.streakProtectionsAvailable > 0 || (powerUps.inventory && powerUps.inventory.length > 0)) && (
              <Collapsible
                open={powerUpsExpanded}
                onOpenChange={setPowerUpsExpanded}
                className="border border-border"
                data-testid="powerups-section"
              >
                <CollapsibleTrigger className="w-full p-3 flex items-center justify-between hover-elevate cursor-pointer" data-testid="powerups-toggle">
                  <div className="font-mono text-xs font-bold text-muted-foreground flex items-center gap-2">
                    <span className={`transition-transform ${powerUpsExpanded ? 'rotate-90' : ''}`}>▶</span>
                    POWER-UPS AVAILABLE
                  </div>
                  <Badge variant="outline" className="font-mono text-xs">
                    {(powerUps.streakProtectionsAvailable || 0) + (powerUps.inventory?.filter(i => i.quantity > 0 && i.powerUpType !== 'insight_peek').length || 0)}
                  </Badge>
                </CollapsibleTrigger>
                
                <CollapsibleContent className="px-3 pb-3 space-y-3">
                {/* Streak Protection (Daily Free) */}
                {powerUps.streakProtectionsAvailable > 0 && (
                  <div 
                    className={`flex items-start gap-3 p-2 border border-border/30 bg-card/30 ${powerUpsConfirmed ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover-elevate'}`}
                    onClick={() => {
                      if (!powerUpsConfirmed) {
                        setUseStreakProtection(!useStreakProtection);
                      }
                    }}
                    data-testid="powerup-streak-protection"
                  >
                    <Checkbox
                      checked={useStreakProtection}
                      onCheckedChange={(checked) => {
                        if (!powerUpsConfirmed) {
                          setUseStreakProtection(checked === true);
                        }
                      }}
                      disabled={powerUpsConfirmed}
                      className="mt-0.5"
                      data-testid="checkbox-streak-protection"
                    />
                    <div className="flex-1">
                      <div className="font-mono text-xs">
                        <span className="font-bold">Streak Protection</span> ({powerUps.streakProtectionsAvailable}x free today)
                      </div>
                      <div className="font-mono text-xs text-muted-foreground">
                        Prevent star loss & streak break
                      </div>
                    </div>
                  </div>
                )}
                
                {/* Earned Power-Ups from Bounties - Tactical (Activatable) */}
                {powerUps.inventory && powerUps.inventory.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-border/50">
                    <div className="font-mono text-xs text-muted-foreground">
                      Earned from Daily Bounties:
                    </div>
                    {powerUps.inventory.filter(item => item.quantity > 0 && item.powerUpType !== 'insight_peek' && item.powerUpType !== 'scout_day_pass').map((item) => {
                      const isTactical = ['second_chance', 'consensus_peek', 'safety_net', 'rank_decay_shield', 'streak_shield'].includes(item.powerUpType);
                      const isActivated = 
                        (item.powerUpType === 'second_chance' && useSecondChance) ||
                        (item.powerUpType === 'consensus_peek' && useConsensusPeek) ||
                        (item.powerUpType === 'safety_net' && useSafetyNet) ||
                        (item.powerUpType === 'rank_decay_shield' && useRankDecayShield) ||
                        (item.powerUpType === 'streak_shield' && useStreakShield);
                      
                      return (
                        <div key={item.id}>
                          {isTactical ? (
                            <div 
                              className={`flex items-start gap-3 p-2 border border-border/30 bg-card/30 ${powerUpsConfirmed ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover-elevate'}`} 
                              onClick={() => {
                                if (!powerUpsConfirmed) {
                                  if (item.powerUpType === 'second_chance') setUseSecondChance(!useSecondChance);
                                  else if (item.powerUpType === 'consensus_peek') setUseConsensusPeek(!useConsensusPeek);
                                  else if (item.powerUpType === 'safety_net') setUseSafetyNet(!useSafetyNet);
                                  else if (item.powerUpType === 'rank_decay_shield') setUseRankDecayShield(!useRankDecayShield);
                                  else if (item.powerUpType === 'streak_shield') setUseStreakShield(!useStreakShield);
                                }
                              }}
                              data-testid={`powerup-${item.powerUpType}`}
                            >
                              <Checkbox
                                checked={isActivated}
                                onCheckedChange={(checked) => {
                                  if (!powerUpsConfirmed) {
                                    if (item.powerUpType === 'second_chance') setUseSecondChance(checked === true);
                                    else if (item.powerUpType === 'consensus_peek') setUseConsensusPeek(checked === true);
                                    else if (item.powerUpType === 'safety_net') setUseSafetyNet(checked === true);
                                    else if (item.powerUpType === 'rank_decay_shield') setUseRankDecayShield(checked === true);
                                    else if (item.powerUpType === 'streak_shield') setUseStreakShield(checked === true);
                                  }
                                }}
                                disabled={powerUpsConfirmed}
                                className="mt-0.5"
                                data-testid={`checkbox-${item.powerUpType}`}
                              />
                              <span className={`text-lg ${item.rarity === 'epic' ? 'text-purple-500' : item.rarity === 'rare' ? 'text-blue-500' : 'text-green-500'}`}>
                                {item.rarity === 'epic' ? '💎' : item.rarity === 'rare' ? '⭐' : '✨'}
                              </span>
                              <div className="flex-1">
                                <div className="font-mono text-xs font-bold">
                                  {item.name} <span className="text-muted-foreground">×{item.quantity}</span>
                                </div>
                                <div className="font-mono text-xs text-muted-foreground">
                                  {item.description}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start gap-2 p-2 border border-border/30 bg-card/30" data-testid={`powerup-${item.powerUpType}`}>
                              <span className={`text-lg ${item.rarity === 'epic' ? 'text-purple-500' : item.rarity === 'rare' ? 'text-blue-500' : 'text-green-500'}`}>
                                {item.rarity === 'epic' ? '💎' : item.rarity === 'rare' ? '⭐' : '✨'}
                              </span>
                              <div className="flex-1">
                                <div className="font-mono text-xs font-bold">
                                  {item.name} <span className="text-muted-foreground">×{item.quantity}</span>
                                </div>
                                <div className="font-mono text-xs text-muted-foreground">
                                  {item.description}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                
                {/* Lock In / Reset Button */}
                {!powerUpsConfirmed && (useStreakProtection || useSecondChance || useConsensusPeek || useSafetyNet || useRankDecayShield || useStreakShield) && (
                  <Button
                    onClick={async () => {
                      // Build array of active power-ups
                      const activePowerUps = [];
                      if (useStreakProtection) activePowerUps.push('streak_protection');
                      if (useSecondChance) activePowerUps.push('second_chance');
                      if (useConsensusPeek) activePowerUps.push('consensus_peek');
                      if (useSafetyNet) activePowerUps.push('safety_net');
                      if (useRankDecayShield) activePowerUps.push('rank_decay_shield');
                      if (useStreakShield) activePowerUps.push('streak_shield');

                      try {
                        // Call backend to lock in power-ups (stores in session)
                        const response = await apiRequest('POST', '/api/powerups/lock', {
                          matchId: data.match.id,
                          powerUps: activePowerUps,
                        });

                        if (!response.ok) {
                          const error = await response.json();
                          throw new Error(error.error || 'Failed to lock power-ups');
                        }

                        const result = await response.json();

                        // Success - update frontend state
                        setPowerUpsConfirmed(true);
                        
                        // If consensus data was returned, save locally for instant display
                        if (result.consensusData) {
                          setLocalConsensusData(result.consensusData);
                          // Update spotlight query
                          queryClient.setQueryData(["/api/predictions/spotlight"], (old: any) => {
                            if (!old) return old;
                            return { ...old, communityStats: result.consensusData };
                          });
                          
                          // Update ALL random prediction queries (handles different refreshKeys/filters)
                          queryClient.setQueriesData(
                            { 
                              predicate: (query) => {
                                const key = query.queryKey[0];
                                return typeof key === 'string' && key.startsWith('/api/predictions/random');
                              }
                            },
                            (old: any) => {
                              if (!old) return old;
                              return { ...old, communityStats: result.consensusData };
                            }
                          );
                        }
                        
                        // Background refetch to ensure consistency
                        queryClient.invalidateQueries({ queryKey: ["/api/predictions/spotlight"] });
                        queryClient.invalidateQueries({ 
                          predicate: (query) => {
                            const key = query.queryKey[0];
                            return typeof key === 'string' && key.startsWith('/api/predictions/random');
                          }
                        });
                        
                        toast({
                          title: "Power-Ups Locked In!",
                          description: "Your selected power-ups are now active. Make your pick!",
                        });
                      } catch (error: any) {
                        toast({
                          title: "Error",
                          description: error.message || "Failed to lock in power-ups",
                          variant: "destructive",
                        });
                      }
                    }}
                    className="w-full font-mono text-sm"
                    data-testid="button-lock-in-powerups"
                  >
                    🔒 Lock In Power-Ups
                  </Button>
                )}
                </CollapsibleContent>
              </Collapsible>
            )}

            {/* Active Power-Ups Banner - Only show when confirmed */}
            {powerUpsConfirmed && (useStreakProtection || useSecondChance || useConsensusPeek || useSafetyNet || useRankDecayShield || useStreakShield) && (
              <div className="p-3 border border-green-500/50 bg-green-500/10" data-testid="active-config-summary">
                <div className="font-mono text-xs font-bold text-center mb-1">
                  LOCKED IN POWER-UPS
                </div>
                <div className="font-mono text-xs text-center text-muted-foreground space-y-0.5">
                  {useStreakProtection && <div>Streak Protection</div>}
                  {useSecondChance && <div>Second Chance</div>}
                  {useConsensusPeek && <div>Consensus Peek</div>}
                  {useSafetyNet && <div>Safety Net</div>}
                  {useRankDecayShield && <div>Rank Decay Shield (14 days)</div>}
                  {useStreakShield && <div>Streak Shield (7 days)</div>}
                </div>
                <div className="font-mono text-xs text-center text-muted-foreground mt-2">
                  These will be applied to THIS match only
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
                  {multiplier?.boostActive 
                    ? `+${Math.ceil(1 * multiplier.effectiveMultiplier)}★ / -0★` 
                    : '+1★ / -0★'}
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
                  {multiplier?.boostActive 
                    ? `+${Math.ceil(2 * multiplier.effectiveMultiplier)}★ / -1★` 
                    : '+2★ / -1★'}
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

            {/* Second Chance: Allow changing pick */}
            {data.userPick && (data.userPick as any).usedSecondChance && countdown && countdown !== "Match has started" && (
              <div className="p-3 border border-blue-500/50 bg-blue-500/10" data-testid="second-chance-banner">
                <div className="font-mono text-xs text-center mb-2">
                  🔄 <span className="font-bold">SECOND CHANCE ACTIVE</span>
                </div>
                <div className="font-mono text-xs text-center text-muted-foreground mb-3">
                  You can change your pick before the match starts
                </div>
                <Button
                  onClick={() => deletePickMutation.mutate()}
                  disabled={deletePickMutation.isPending}
                  variant="outline"
                  className="w-full font-mono text-sm"
                  data-testid="button-change-pick"
                >
                  {deletePickMutation.isPending ? "Deleting..." : "Change Pick"}
                </Button>
              </div>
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
        
        {/* Prop Tip Section - NBA only */}
        {data.propTip && data.match.league === 'NBA' && (
          <div className="pt-4 border-t border-border" data-testid="prop-tip-section">
            <div className="font-mono text-sm font-bold mb-2 flex items-center gap-2">
              <Zap className="w-4 h-4 text-yellow-500" />
              <span>PROP TIP</span>
              <Badge variant="outline" className="text-xs">
                {data.propTip.confidence}% CONFIDENCE
              </Badge>
            </div>
            <div className="bg-muted/50 p-3 space-y-2">
              <div className="flex items-center gap-2 font-mono" data-testid="prop-tip-pick">
                <span className="text-sm font-bold">{data.propTip.playerName}</span>
                <Badge 
                  variant={data.propTip.pick === 'OVER' ? 'default' : 'secondary'}
                  className="text-xs"
                >
                  {data.propTip.pick} {data.propTip.line}
                </Badge>
                <span className="text-xs text-muted-foreground uppercase">
                  {data.propTip.market}
                </span>
              </div>
              {data.propTip.playerRecentAvg && (
                <div className="text-xs text-muted-foreground font-mono">
                  Recent avg: {data.propTip.playerRecentAvg} | Line: {data.propTip.line} | Odds: {data.propTip.odds > 0 ? '+' : ''}{data.propTip.odds}
                </div>
              )}
              <div className="text-xs text-muted-foreground font-mono" data-testid="prop-tip-rationale">
                {data.propTip.rationale}
              </div>
            </div>
          </div>
        )}

        {/* AI Analysis Section - Always visible for all users (free betting tips) */}
        {data.prediction.fullAnalysis && (
          <div className="pt-4 border-t border-border">
            <div className="font-mono text-sm font-bold mb-2 flex items-center justify-between">
              <span>THE MACHINE'S ANALYSIS</span>
            </div>

            {/* Projected Score from AI Lines */}
            {spreadPrediction && (
              <div className="mb-3 p-2 border border-border bg-muted/30" data-testid="projected-score">
                <div className="flex items-center justify-between">
                  <div className="font-mono text-xs text-muted-foreground">PROJECTED SCORE</div>
                  <div className="font-mono text-sm font-bold">
                    {getTeamAbbreviation(data.match.awayTeam)} {Math.round(spreadPrediction.predictedAwayScore)} - {Math.round(spreadPrediction.predictedHomeScore)} {getTeamAbbreviation(data.match.homeTeam)}
                  </div>
                </div>
                <div className="flex items-center justify-between mt-1">
                  <div className="font-mono text-xs text-muted-foreground">SPREAD</div>
                  <div className="font-mono text-xs">
                    {spreadPrediction.predictedSpread > 0 ? '+' : ''}{spreadPrediction.predictedSpread.toFixed(1)}
                  </div>
                </div>
                <div className="flex items-center justify-between mt-1">
                  <div className="font-mono text-xs text-muted-foreground">PREDICTED TOTAL</div>
                  <div className="font-mono text-xs">
                    {spreadPrediction.predictedTotal.toFixed(1)} pts
                  </div>
                </div>
              </div>
            )}
            
            <div className="font-mono text-sm text-muted-foreground whitespace-pre-wrap" data-testid="text-full-analysis">
              {data.prediction.fullAnalysis}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
});
