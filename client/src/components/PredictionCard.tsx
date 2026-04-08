import { useState, useEffect, memo } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { MessageSquare, AlertCircle, Share2, Check, Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Link } from "wouter";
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
    analyticsWinProb?: number | null;
    confidenceV3Pct?: number | null; // Calibrated v3.0-analytics confidence — gated server-side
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
  const { user } = useAuth();
  const [linkCopied, setLinkCopied] = useState(false);
  const countdown = useCountdown(data.match.startTime);

  // Guest vote state — persisted in localStorage so it survives page refresh
  const [guestChoice, setGuestChoice] = useState<"AGREE" | "DISAGREE" | null>(() => {
    try { return localStorage.getItem(`guest_vote_${data.match.id}`) as "AGREE" | "DISAGREE" | null; }
    catch { return null; }
  });
  const [localCommunityStats, setLocalCommunityStats] = useState<typeof data.communityStats>(null);
  // Optimistic auth choice — set immediately on mutation success so the reveal
  // appears instantly without waiting for the cache refetch to complete
  const [authChoice, setAuthChoice] = useState<"AGREE" | "DISAGREE" | null>(null);

  // Fetch overview for machine accuracy (cached; shared with MatchDetail if user navigated from there)
  const { data: overviewData } = useQuery<{
    comparison: {
      home: { machineAccuracy: { correct: number; total: number; pct: number } | null };
      away: { machineAccuracy: { correct: number; total: number; pct: number } | null };
    };
  }>({
    queryKey: ['/api/matches', data.match.id, 'overview'],
    staleTime: 5 * 60 * 1000,
  });

  const pickedTeamAccuracy = data.prediction.machinePick === 'HOME'
    ? overviewData?.comparison.home.machineAccuracy ?? null
    : data.prediction.machinePick === 'AWAY'
    ? overviewData?.comparison.away.machineAccuracy ?? null
    : null;

  // Track prediction view on mount
  useEffect(() => {
    analytics.prediction.view(data.match.id, data.match.league as 'NBA' | 'EPL');
  }, [data.match.id, data.match.league]);


  // Fetch comment count for badge display (cached to reduce refetches)
  const { data: comments = [] } = useQuery<Array<{ id: string }>>({
    queryKey: ["/api/matches", data.match.id, "comments"],
    staleTime: 60000, // Cache for 1 minute to reduce network churn during transitions
  });
  const commentCount = comments.length;

  const guestVoteMutation = useMutation({
    mutationFn: async (choice: "AGREE" | "DISAGREE") => {
      const res = await fetch('/api/picks/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchId: data.match.id, choice }),
      });
      if (!res.ok) throw new Error('Failed to vote');
      return res.json();
    },
    onSuccess: (result, choice) => {
      try { localStorage.setItem(`guest_vote_${data.match.id}`, choice); } catch {}
      setGuestChoice(choice);
      if (result.community) setLocalCommunityStats(result.community);
    },
    onError: () => {
      toast({ title: "Failed to record vote", description: "Please try again.", variant: "destructive" });
    },
  });

  const handlePickAttempt = (choice: "AGREE" | "DISAGREE") => {
    if (!isAuthenticated) {
      if (guestChoice) return;
      guestVoteMutation.mutate(choice);
      return;
    }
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

  const pickMutation = useMutation({
    mutationFn: async (choice: "AGREE" | "DISAGREE") => {
      const response = await apiRequest("POST", "/api/picks", {
        matchId: data.match.id,
        choice,
      });
      return await response.json();
    },
    onSuccess: (result, choice) => {
      const team = choice === "AGREE" ? 
        (data.prediction.machinePick === "HOME" ? "home" : "away") :
        (data.prediction.machinePick === "HOME" ? "away" : "home");
      analytics.prediction.pick(data.match.id, data.match.league as 'NBA' | 'EPL', team);
      setAuthChoice(choice);
      if (result?.community) setLocalCommunityStats(result.community);

      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/predictions/spotlight"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/predictions/today-picks"] }),
        // NOTE: do NOT invalidate the random prediction query here — that would refetch
        // a new random match, change the card key, and auto-advance before the user
        // sees the consensus reveal. The random query refreshes naturally when the
        // user clicks "Next prediction" (which increments refreshKey in Home.tsx).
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

  const hasPicked = (isAuthenticated && (!!data.userPick || !!authChoice)) || !!guestChoice;
  const hasGuestVoted = !isAuthenticated && !!guestChoice;
  const displayStats = localCommunityStats ?? data.communityStats;
  const formattedDate = new Date(data.match.startTime).toLocaleString();

  return (
    <Card className="max-w-2xl mx-auto">
      <CardHeader>
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="text-base font-mono text-muted-foreground" data-testid="text-countdown">
              {countdown}
            </div>
            <CardTitle
              className="text-2xl font-mono"
              data-testid="text-match-title"
            >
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
            <Link href={`/match-chat/${data.match.id}`}>
              <Button
                variant="outline"
                size="sm"
                data-testid="button-open-comments"
                className="gap-1.5 font-mono text-xs border-blue-500/50 text-blue-500 hover:text-blue-600 hover:bg-blue-500/10 hover:border-blue-500"
              >
                <MessageSquare className="h-4 w-4" />
                <span>{commentCount > 0 ? commentCount : "Chat"}</span>
              </Button>
            </Link>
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
          {pickedTeamAccuracy && (
            <div className="mt-1 font-mono text-xs text-muted-foreground flex items-center justify-center gap-1" data-testid="text-machine-accuracy">
              Machine: <span className={
                pickedTeamAccuracy.pct >= 60 ? 'text-green-500 font-bold' :
                pickedTeamAccuracy.pct >= 45 ? 'text-yellow-500 font-bold' :
                'text-red-500 font-bold'
              }>{pickedTeamAccuracy.pct}%</span> on this team ({pickedTeamAccuracy.correct}/{pickedTeamAccuracy.total})
              <Tooltip delayDuration={0}>
                <TooltipTrigger asChild>
                  <Info className="w-3.5 h-3.5 text-muted-foreground shrink-0 cursor-help" />
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-52 text-center font-mono text-xs animate-none">
                  How often the Machine has correctly predicted results when picking this team — correct picks out of total picks.
                </TooltipContent>
              </Tooltip>
            </div>
          )}
        </div>

        {!hasPicked && (
          <div className="space-y-3 pt-2">
            {/* AGREE/DISAGREE Buttons */}
            <div className="flex gap-3">
              <Button
                className="flex-1 font-mono text-base h-auto py-3 flex-col"
                onClick={() => handlePickAttempt("AGREE")}
                disabled={pickMutation.isPending || guestVoteMutation.isPending}
                data-testid="button-agree"
              >
                <div>[ AGREE ]</div>
                {isAuthenticated && <div className="text-xs opacity-70">+1★ / 0★</div>}
              </Button>
              <Button
                variant="secondary"
                className="flex-1 font-mono text-base h-auto py-3 flex-col"
                onClick={() => handlePickAttempt("DISAGREE")}
                disabled={pickMutation.isPending || guestVoteMutation.isPending}
                data-testid="button-disagree"
              >
                <div>[ DISAGREE ]</div>
                {isAuthenticated && <div className="text-xs opacity-70">+1★ / 0★</div>}
              </Button>
            </div>
            {!isAuthenticated && (
              <p className="text-center font-mono text-[10px] text-muted-foreground tracking-wide" data-testid="text-anon-hint">
                Anonymous votes don't count on the leaderboard —{" "}
                <button
                  className="underline underline-offset-2 hover:text-foreground transition-colors"
                  onClick={() => showLoginModal()}
                  data-testid="link-sign-in-hint"
                >
                  sign in to earn stars
                </button>
              </p>
            )}
            {onPickSuccess && (
              <div className="flex justify-end">
                <Button
                  size="sm"
                  variant="ghost"
                  className="font-mono text-xs text-muted-foreground"
                  onClick={onPickSuccess}
                  data-testid="button-next-prediction-pre"
                >
                  Next prediction →
                </Button>
              </div>
            )}
          </div>
        )}

        {hasPicked && (
          <div className="pt-2 space-y-3">
            {/* Consensus reveal — THE CROWD PICKED */}
            {displayStats ? (
              <div data-testid="community-consensus-bar">
                <div className="border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between font-mono text-xs">
                    <span className="text-muted-foreground font-bold tracking-widest">
                      THE CROWD PICKED:
                    </span>
                    <span className="text-muted-foreground">
                      {displayStats.totalCount} votes
                    </span>
                  </div>
                  <div className="flex h-3 w-full border border-border" data-testid="consensus-bar">
                    {/* Left half — agree fills from centre leftward */}
                    <div className="relative w-1/2 h-full overflow-hidden">
                      <div
                        className="absolute inset-y-0 right-0 bg-team-away transition-all duration-500"
                        style={{ width: `${displayStats.agreePercent}%` }}
                      />
                    </div>
                    {/* Permanent centre divider */}
                    <div className="w-px shrink-0 bg-border" />
                    {/* Right half — disagree fills from centre rightward */}
                    <div className="relative w-1/2 h-full overflow-hidden">
                      <div
                        className="absolute inset-y-0 left-0 bg-muted-foreground/30 transition-all duration-500"
                        style={{ width: `${displayStats.disagreePercent}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex justify-between font-mono text-xs">
                    <span className="text-muted-foreground" data-testid="text-agree-percent">
                      AGREE {displayStats.agreePercent}%
                    </span>
                    <span className="text-muted-foreground" data-testid="text-disagree-percent">
                      DISAGREE {displayStats.disagreePercent}%
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="border border-border p-3 font-mono text-xs text-center text-muted-foreground" data-testid="community-consensus-bar">
                <span className="tracking-widest font-bold">THE CROWD PICKED:</span>
                <p className="mt-1">No community votes yet — be the first.</p>
              </div>
            )}

            {/* Auth user locked state */}
            {!hasGuestVoted && (
              <div className="flex items-center justify-center gap-3" data-testid="text-locked">
                <span className="font-mono text-muted-foreground text-sm">Your prediction is locked.</span>
                {onPickSuccess && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="font-mono text-xs"
                    onClick={onPickSuccess}
                    data-testid="button-next-prediction"
                  >
                    Next prediction →
                  </Button>
                )}
              </div>
            )}

            {/* Guest user post-vote state */}
            {hasGuestVoted && (
              <div className="border border-border p-3 space-y-2 font-mono" data-testid="guest-voted-state">
                <div className="text-sm text-center">
                  You voted{" "}
                  <span className={guestChoice === "AGREE" ? "text-green-500 font-bold" : "text-muted-foreground font-bold"}>
                    {guestChoice}
                  </span>
                </div>
                <p className="text-[10px] text-muted-foreground text-center tracking-wide">
                  Sign in to earn stars and join the leaderboard
                </p>
                <div className="flex justify-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="font-mono text-xs"
                    onClick={() => showLoginModal()}
                    data-testid="button-sign-in-leaderboard"
                  >
                    Sign in →
                  </Button>
                  {onPickSuccess && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="font-mono text-xs"
                      onClick={onPickSuccess}
                      data-testid="button-next-prediction"
                    >
                      Next prediction →
                    </Button>
                  )}
                </div>
              </div>
            )}

          </div>
        )}

        {/* DEEP DIVE link */}
        <div className="mt-4 pt-3 border-t border-border flex justify-end">
          <Link href={`/match/${data.match.id}`} onClick={(e: React.MouseEvent) => e.stopPropagation()}>
            <Button variant="outline" size="sm" className="font-mono text-xs" data-testid={`button-deep-dive-${data.match.id}`}>
              DEEP DIVE →
            </Button>
          </Link>
        </div>
      </CardContent>

    </Card>
  );
});
