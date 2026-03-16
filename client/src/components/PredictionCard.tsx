import { useState, useEffect, memo } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { MatchComments } from "./MatchComments";
import { MessageSquare, AlertCircle, Share2, Check, Zap } from "lucide-react";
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
  const countdown = useCountdown(data.match.startTime);

  // Track prediction view on mount
  useEffect(() => {
    analytics.prediction.view(data.match.id, data.match.league as 'NBA' | 'EPL');
  }, [data.match.id, data.match.league]);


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
      const response = await apiRequest("POST", "/api/picks", {
        matchId: data.match.id,
        choice,
      });
      return await response.json();
    },
    onSuccess: (_, choice) => {
      const team = choice === "AGREE" ? 
        (data.prediction.machinePick === "HOME" ? "home" : "away") :
        (data.prediction.machinePick === "HOME" ? "away" : "home");
      analytics.prediction.pick(data.match.id, data.match.league as 'NBA' | 'EPL', team);

      toast({
        title: "Pick recorded",
        description: `${choice} locked in.`,
      });

      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/predictions/spotlight"] }),
        queryClient.invalidateQueries({ 
          predicate: (query) => {
            const key = query.queryKey[0];
            return typeof key === 'string' && key.startsWith('/api/predictions/random');
          }
        }),
      ]).catch(err => console.error('Cache invalidation failed:', err));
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

        {/* Community Consensus View - shown after picking */}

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
