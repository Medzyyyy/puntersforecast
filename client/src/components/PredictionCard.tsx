import { useState, useEffect, memo } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { MatchComments } from "./MatchComments";
import { MessageSquare, AlertCircle, Share2, Check, Zap, BarChart3, Lightbulb } from "lucide-react";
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

interface ParsedAnalysis {
  verdict: string;
  keyMetrics: string[];
  injuries: string[];
  analysis: string;
  xFactor: string;
}

function parseFullAnalysis(text: string): ParsedAnalysis {
  const result: ParsedAnalysis = { verdict: '', keyMetrics: [], injuries: [], analysis: '', xFactor: '' };
  
  const stripEmoji = (s: string) => s.replace(/\p{Emoji_Presentation}|\p{Extended_Pictographic}/gu, '').trim();

  // VERDICT line — first line starting with "VERDICT:"
  const verdictMatch = text.match(/VERDICT:\s*(.+?)(?:\n|$)/i);
  if (verdictMatch) result.verdict = verdictMatch[1].trim();

  // Key Metrics block
  const metricsMatch = text.match(/(?:📊\s*)?Key\s+Metrics:?\s*\n([\s\S]*?)(?=(?:🩼\s*)?Injur(?:ies|y):?\s*\n|(?:🔑|💡)\s*(?:The\s+Edge|Analysis):?\s*\n|⚡|$)/i);
  if (metricsMatch) {
    result.keyMetrics = metricsMatch[1]
      .split('\n')
      .map(line => stripEmoji(line.replace(/^[\s\-•*]+/, '')))
      .filter(line => line.length > 0);
  }

  // Injuries block
  const injuriesMatch = text.match(/(?:🩼\s*)?Injur(?:ies|y):?\s*\n([\s\S]*?)(?=(?:🔑|💡)\s*(?:The\s+Edge|Analysis):?\s*\n|⚡|$)/i);
  if (injuriesMatch) {
    result.injuries = injuriesMatch[1]
      .split('\n')
      .map(line => stripEmoji(line.trim()))
      .filter(line => line.length > 0);
  }

  // The Edge / Analysis block (supports both old "Analysis" and new "The Edge" headers)
  const edgeMatch = text.match(/(?:🔑|💡)\s*(?:The\s+Edge|Analysis):?\s*\n([\s\S]*?)(?=(?:Projected Score:|⚡|X-Factor:)|$)/i);
  if (edgeMatch) {
    result.analysis = stripEmoji(edgeMatch[1]).trim();
  } else {
    // Legacy fallback: plain "Analysis:" header
    const legacyMatch = text.match(/Analysis:?\s*\n([\s\S]*?)(?=Projected Score:|$)/i);
    if (legacyMatch) result.analysis = stripEmoji(legacyMatch[1]).trim();
  }

  // X-Factor line
  const xMatch = text.match(/(?:⚡\s*)?X-Factor:?\s*(.+?)(?:\n|$)/i);
  if (xMatch) result.xFactor = stripEmoji(xMatch[1]).trim();
  
  return result;
}

type MetricType = 'health' | 'signed' | 'percentage' | 'elo' | 'score';

interface MetricInfo {
  label: string;
  value: number;
  max: number;
  displayValue: string;
  type: MetricType;
  context?: string;
  delta?: number;
}

function extractMetricInfo(metricText: string): MetricInfo | null {
  const lower = metricText.toLowerCase();

  const healthMatch = metricText.match(/([^:]+(?:injury|health|impact)[^:]*):\s*([−\-]?[\d.]+)(?:\s*\/\s*(\d+))?\s*(?:\(([^)]+)\))?/i);
  if (healthMatch || lower.includes('injury') || lower.includes('health')) {
    const genMatch = metricText.match(/([^:]+):\s*([−\-]?[\d.]+)(?:\s*\/\s*(\d+))?\s*(?:\(([^)]+)\))?/i);
    if (genMatch) {
      const rawVal = genMatch[2].replace('−', '-');
      const val = parseFloat(rawVal);
      const maxVal = genMatch[3] ? parseInt(genMatch[3]) : 100;
      return {
        label: genMatch[1].trim(),
        value: Math.abs(val),
        max: maxVal,
        displayValue: rawVal + (genMatch[3] ? `/${maxVal}` : '') + (genMatch[4] ? ` (${genMatch[4]})` : ''),
        type: 'health',
        context: genMatch[4] || '',
      };
    }
  }

  const eloMatch = metricText.match(/([^:]*(?:elo|rating)[^:]*):\s*([−\-]?[\d.]+)\s*(?:\(([^)]*(?:avg|average|league|delta)[^)]*)\)?)?/i);
  if (eloMatch) {
    const val = parseFloat(eloMatch[2].replace('−', '-'));
    const ctx = eloMatch[3] || '';
    const deltaMatch = ctx.replace(/−/g, '-').match(/([+-][\d.]+)/);
    return {
      label: eloMatch[1].trim(),
      value: val,
      max: 2000,
      displayValue: val.toFixed(0) + (ctx ? ` (${ctx})` : ''),
      type: 'elo',
      context: ctx,
      delta: deltaMatch ? parseFloat(deltaMatch[1]) : undefined,
    };
  }

  const signedMatch = metricText.match(/([^:]+):\s*([+-][\d.]+)\s*(points?|pts)?/i);
  if (signedMatch) {
    const val = parseFloat(signedMatch[2]);
    return {
      label: signedMatch[1].trim(),
      value: Math.abs(val),
      max: 20,
      displayValue: (val > 0 ? '+' : '') + val.toFixed(1),
      type: 'signed',
    };
  }
  
  const pctMatch = metricText.match(/([^:]+):\s*([\d.]+)%\s*(?:\(([^)]+)\))?/);
  if (pctMatch) {
    const val = parseFloat(pctMatch[2]);
    return {
      label: pctMatch[1].trim(),
      value: val,
      max: 100,
      displayValue: val.toFixed(1) + '%' + (pctMatch[3] ? ` (${pctMatch[3]})` : ''),
      type: 'percentage',
      context: pctMatch[3] || '',
    };
  }

  const slashMatch = metricText.match(/([^:]+):\s*([−\-]?[\d.]+)\s*\/\s*(\d+)\s*(?:\(([^)]+)\))?/);
  if (slashMatch) {
    const rawVal = slashMatch[2].replace('−', '-');
    const val = parseFloat(rawVal);
    const maxVal = parseInt(slashMatch[3]);
    return {
      label: slashMatch[1].trim(),
      value: Math.abs(val),
      max: maxVal,
      displayValue: rawVal + '/' + maxVal + (slashMatch[4] ? ` (${slashMatch[4]})` : ''),
      type: 'health',
      context: slashMatch[4] || '',
    };
  }

  const scoreMatch = metricText.match(/([^:]+):\s*([−\-]?[\d.]+)\s*(?:\(([^)]+)\))?/);
  if (scoreMatch) {
    const rawVal = scoreMatch[2].replace('−', '-');
    const val = parseFloat(rawVal);
    const context = scoreMatch[3] || '';
    return {
      label: scoreMatch[1].trim(),
      value: Math.abs(val),
      max: Math.abs(val) > 100 ? 150 : 100,
      displayValue: rawVal + (context ? ` (${context})` : ''),
      type: 'score',
      context,
    };
  }
  
  return null;
}

function SignedBar({ metric }: { metric: MetricInfo }) {
  const numVal = parseFloat(metric.displayValue);
  const isPositive = numVal >= 0;
  const pct = Math.min((metric.value / metric.max) * 50, 50);
  
  return (
    <div className="space-y-1" data-testid="metric-bar">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-muted-foreground truncate">{metric.label}</span>
        <span className={`font-mono text-xs font-bold whitespace-nowrap ${isPositive ? 'text-emerald-500' : 'text-red-500'}`}>{metric.displayValue}</span>
      </div>
      <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden relative">
        <div className="absolute left-1/2 top-0 w-px h-full bg-muted-foreground/30" />
        <div
          className={`absolute top-0 h-full rounded-full transition-all ${isPositive ? 'bg-emerald-500' : 'bg-red-500'}`}
          style={isPositive
            ? { left: '50%', width: `${pct}%` }
            : { left: `${50 - pct}%`, width: `${pct}%` }
          }
        />
      </div>
    </div>
  );
}

function HealthMeter({ metric }: { metric: MetricInfo }) {
  const pct = Math.min((metric.value / metric.max) * 100, 100);
  const color = pct > 66 ? 'bg-red-500' : pct > 33 ? 'bg-amber-500' : 'bg-emerald-500';
  
  return (
    <div className="space-y-1" data-testid="metric-bar">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-muted-foreground truncate">{metric.label}</span>
        <span className="font-mono text-xs font-bold whitespace-nowrap">{metric.displayValue}</span>
      </div>
      <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function EloComparison({ metric }: { metric: MetricInfo }) {
  const delta = metric.delta;
  const hasPositiveDelta = delta !== undefined && delta > 0;
  const hasNegativeDelta = delta !== undefined && delta < 0;
  
  return (
    <div className="space-y-1" data-testid="metric-bar">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-muted-foreground truncate">{metric.label}</span>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-xs font-bold whitespace-nowrap">{metric.value.toFixed(0)}</span>
          {delta !== undefined && (
            <span className={`font-mono text-xs font-bold ${hasPositiveDelta ? 'text-emerald-500' : hasNegativeDelta ? 'text-red-500' : 'text-muted-foreground'}`}>
              {delta > 0 ? '+' : ''}{delta.toFixed(0)} vs avg
            </span>
          )}
        </div>
      </div>
      {metric.context && !delta && (
        <div className="font-mono text-xs text-muted-foreground">{metric.context}</div>
      )}
    </div>
  );
}

function GenericBar({ metric }: { metric: MetricInfo }) {
  const pct = Math.min((metric.value / metric.max) * 100, 100);
  
  return (
    <div className="space-y-1" data-testid="metric-bar">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-muted-foreground truncate">{metric.label}</span>
        <span className="font-mono text-xs font-bold whitespace-nowrap">{metric.displayValue}</span>
      </div>
      <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all bg-primary"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function MetricVisual({ metric }: { metric: MetricInfo }) {
  switch (metric.type) {
    case 'signed': return <SignedBar metric={metric} />;
    case 'health': return <HealthMeter metric={metric} />;
    case 'elo': return <EloComparison metric={metric} />;
    default: return <GenericBar metric={metric} />;
  }
}

function MetricFallback({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2 py-0.5" data-testid="metric-fallback">
      <span className="text-muted-foreground mt-0.5 text-xs">&#x25AA;</span>
      <span className="font-mono text-xs text-muted-foreground">{text}</span>
    </div>
  );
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

        {/* Community Consensus Bar — shown pre-pick and post-pick */}
        {data.communityStats && (
          <div className="pt-2" data-testid="community-consensus-bar">
            <div className="border border-border p-3 space-y-2">
              <div className="flex items-center justify-between font-mono text-xs">
                <span className="text-muted-foreground font-bold tracking-widest">
                  {hasPicked ? "THE CROWD PICKED:" : "THE CROWD"}
                </span>
                <span className="text-muted-foreground">
                  {data.communityStats.totalCount} picks
                </span>
              </div>
              <div className="flex h-4 w-full overflow-hidden" data-testid="consensus-bar">
                <div
                  className="bg-green-500/40 transition-all duration-500"
                  style={{ width: `${data.communityStats.agreePercent}%` }}
                />
                <div
                  className="bg-muted-foreground/20 flex-1 transition-all duration-500"
                />
              </div>
              <div className="flex justify-between font-mono text-xs">
                <span className="text-green-600 dark:text-green-400" data-testid="text-agree-percent">
                  AGREE {data.communityStats.agreePercent}%
                </span>
                <span className="text-muted-foreground" data-testid="text-disagree-percent">
                  DISAGREE {data.communityStats.disagreePercent}%
                </span>
              </div>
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
                    ? `+${Math.ceil(1 * multiplier.effectiveMultiplier)}★ / 0★` 
                    : '+1★ / 0★'}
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
                    ? `+${Math.ceil(1 * multiplier.effectiveMultiplier)}★ / 0★` 
                    : '+1★ / 0★'}
                </div>
              </Button>
            </div>
          </div>
        )}

        {hasPicked && (
          <div className="pt-2">
            <div className="text-center font-mono text-muted-foreground" data-testid="text-locked">
              Your prediction is locked.
            </div>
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
        {data.prediction.fullAnalysis && (() => {
          const parsed = parseFullAnalysis(data.prediction.fullAnalysis);
          const hasParsedContent = parsed.keyMetrics.length > 0 || parsed.analysis.length > 0 || parsed.verdict.length > 0;
          
          return (
            <div className="pt-4 border-t border-border" data-testid="text-full-analysis">
              <div className="font-mono text-xs font-bold mb-3 tracking-widest text-muted-foreground">
                THE MACHINE'S ANALYSIS
              </div>

              {hasParsedContent ? (
                <div className="space-y-4">

                  {/* VERDICT banner */}
                  {parsed.verdict && (
                    <div className="p-3 border border-border bg-muted/20" data-testid="analysis-verdict">
                      <div className="font-mono text-xs font-bold uppercase text-muted-foreground mb-1 tracking-widest">VERDICT</div>
                      <p className="text-sm font-semibold leading-snug">
                        {parsed.verdict}
                      </p>
                    </div>
                  )}

                  {/* Projected Score */}
                  {spreadPrediction && (
                    <div className="p-2 border border-border bg-muted/30" data-testid="projected-score">
                      <div className="flex items-center justify-between">
                        <div className="font-mono text-xs text-muted-foreground">PROJECTED SCORE</div>
                        <div className="font-mono text-sm font-bold">
                          {(() => {
                            let home = Math.round(spreadPrediction.predictedHomeScore);
                            let away = Math.round(spreadPrediction.predictedAwayScore);
                            if (home === away) home += 1;
                            return `${getTeamAbbreviation(data.match.awayTeam)} ${away} — ${home} ${getTeamAbbreviation(data.match.homeTeam)}`;
                          })()}
                        </div>
                      </div>
                      <div className="flex items-center justify-between mt-1">
                        <div className="font-mono text-xs text-muted-foreground">SPREAD</div>
                        <div className="font-mono text-xs">
                          {spreadPrediction.predictedSpread > 0 ? '+' : ''}{spreadPrediction.predictedSpread.toFixed(1)}
                        </div>
                      </div>
                      <div className="flex items-center justify-between mt-1">
                        <div className="font-mono text-xs text-muted-foreground">TOTAL</div>
                        <div className="font-mono text-xs">
                          {spreadPrediction.predictedTotal.toFixed(1)} pts
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Key Metrics */}
                  {parsed.keyMetrics.length > 0 && (
                    <div data-testid="analysis-key-metrics">
                      <div className="flex items-center gap-1.5 mb-2">
                        <BarChart3 className="w-3.5 h-3.5 text-muted-foreground" />
                        <span className="font-mono text-xs font-bold uppercase text-muted-foreground tracking-widest">Key Metrics</span>
                      </div>
                      <div className="space-y-2">
                        {parsed.keyMetrics.map((metric, i) => {
                          const info = extractMetricInfo(metric);
                          return info ? (
                            <MetricVisual key={i} metric={info} />
                          ) : (
                            <MetricFallback key={i} text={metric} />
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Injuries — suppressed for NBA when structured injury alert is already shown above */}
                  {parsed.injuries.length > 0 && !(data.match.league === 'NBA' && data.prediction.leagueInjuries && data.prediction.leagueInjuries.length > 0) && (
                    <div data-testid="analysis-injuries">
                      <div className="flex items-center gap-1.5 mb-2">
                        <span className="text-xs">🩼</span>
                        <span className="font-mono text-xs font-bold uppercase text-muted-foreground tracking-widest">Injury Report</span>
                      </div>
                      <div className="space-y-1.5">
                        {parsed.injuries.map((line, i) => {
                          const colonIdx = line.indexOf(':');
                          if (colonIdx === -1) return (
                            <div key={i} className="font-mono text-xs text-muted-foreground">{line}</div>
                          );
                          const team = line.slice(0, colonIdx).trim();
                          const players = line.slice(colonIdx + 1).split(',').map(p => p.trim()).filter(Boolean);
                          return (
                            <div key={i} className="flex flex-wrap items-start gap-1.5">
                              <span className="font-mono text-xs font-semibold text-foreground shrink-0 mt-0.5">{team}:</span>
                              {players.map((p, j) => {
                                const isOut = /\(out\)/i.test(p);
                                const isDoubtful = /\(doubtful\)/i.test(p);
                                const isQ = /\(questionable\)/i.test(p);
                                const playerName = p.replace(/\s*\([^)]+\)\s*/g, '').trim();
                                const statusText = isOut ? 'OUT' : isDoubtful ? 'DOUBTFUL' : isQ ? 'Q' : '';
                                return (
                                  <span
                                    key={j}
                                    className={`inline-flex items-center gap-1 font-mono text-xs px-1.5 py-0.5 border ${
                                      isOut
                                        ? 'border-destructive/50 text-destructive bg-destructive/10'
                                        : isDoubtful
                                        ? 'border-orange-500/50 text-orange-500 bg-orange-500/10'
                                        : 'border-yellow-500/50 text-yellow-500 bg-yellow-500/10'
                                    }`}
                                  >
                                    {playerName}
                                    {statusText && <span className="font-bold text-[10px]">{statusText}</span>}
                                  </span>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* The Edge */}
                  {parsed.analysis && (
                    <div data-testid="analysis-prose">
                      <div className="flex items-center gap-1.5 mb-1.5">
                        <Lightbulb className="w-3.5 h-3.5 text-muted-foreground" />
                        <span className="font-mono text-xs font-bold uppercase text-muted-foreground tracking-widest">The Edge</span>
                      </div>
                      <p className="text-sm leading-relaxed text-foreground/80" style={{ fontFamily: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' }}>
                        {parsed.analysis}
                      </p>
                    </div>
                  )}

                  {/* X-Factor */}
                  {parsed.xFactor && (
                    <div className="p-2.5 border border-border border-dashed" data-testid="analysis-xfactor">
                      <div className="font-mono text-xs font-bold uppercase text-muted-foreground mb-1 tracking-widest">X-Factor</div>
                      <p className="text-xs leading-relaxed text-muted-foreground italic">
                        {parsed.xFactor}
                      </p>
                    </div>
                  )}

                  {/* Rationale bullets */}
                  {data.prediction.rationaleBullets && data.prediction.rationaleBullets.length > 0 && (
                    <div data-testid="analysis-rationale">
                      <div className="font-mono text-xs font-bold uppercase text-muted-foreground mb-2 tracking-widest">Why This Pick</div>
                      <div className="space-y-1.5">
                        {data.prediction.rationaleBullets.map((bullet, i) => (
                          <div key={i} className="flex items-start gap-2">
                            <span className="font-mono text-xs font-bold text-muted-foreground mt-0.5 shrink-0">{i + 1}.</span>
                            <span className="text-xs text-muted-foreground leading-relaxed">{bullet}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                </div>
              ) : (
                <div className="font-mono text-sm text-muted-foreground whitespace-pre-wrap">
                  {data.prediction.fullAnalysis}
                </div>
              )}
            </div>
          );
        })()}
      </CardContent>
    </Card>
  );
});
