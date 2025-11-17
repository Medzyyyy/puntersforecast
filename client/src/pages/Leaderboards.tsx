import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RankTag } from "@/components/RankTag";
import { UsernameBadge } from "@/components/UsernameBadge";
import { Link } from "wouter";
import { ChevronDown, ChevronUp, Info, Trophy, Calendar, Clock, TrendingUp, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useWeeklyCountdown } from "@/hooks/useWeeklyCountdown";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent } from "@/components/ui/card";
import { differenceInDays, differenceInHours, differenceInMinutes } from "date-fns";
import { RANK_THRESHOLDS, getProphetThreshold, toRomanNumeral } from "@shared/ranks";

interface LeaderboardEntry {
  position: number;
  userId: string;
  username: string;
  rank: string;
  stars?: number;
  correctDisagrees?: number;
  streak?: number;
  followers?: number;
  achievements: string[];
  isPremium: boolean;
}

type Period = "daily" | "weekly" | "monthly" | "all";
type Board = "stars" | "ai_slayers" | "streak_kings" | "most_followed";

// Generate dynamic rank info including unlimited Prophet tiers
function generateRankInfo() {
  const baseRanks = [
    { rank: "Rookie I", stars: RANK_THRESHOLDS["Rookie I"], color: "text-rank-rookie" },
    { rank: "Rookie II", stars: RANK_THRESHOLDS["Rookie II"], color: "text-rank-rookie" },
    { rank: "Rookie III", stars: RANK_THRESHOLDS["Rookie III"], color: "text-rank-rookie" },
    { rank: "Challenger I", stars: RANK_THRESHOLDS["Challenger I"], color: "text-rank-apprentice" },
    { rank: "Challenger II", stars: RANK_THRESHOLDS["Challenger II"], color: "text-rank-apprentice" },
    { rank: "Challenger III", stars: RANK_THRESHOLDS["Challenger III"], color: "text-rank-apprentice" },
    { rank: "Elite I", stars: RANK_THRESHOLDS["Elite I"], color: "text-rank-challenger" },
    { rank: "Elite II", stars: RANK_THRESHOLDS["Elite II"], color: "text-rank-challenger" },
    { rank: "Elite III", stars: RANK_THRESHOLDS["Elite III"], color: "text-rank-challenger" },
    { rank: "Elite IV", stars: RANK_THRESHOLDS["Elite IV"], color: "text-rank-challenger" },
    { rank: "Master I", stars: RANK_THRESHOLDS["Master I"], color: "text-rank-master" },
    { rank: "Master II", stars: RANK_THRESHOLDS["Master II"], color: "text-rank-master" },
    { rank: "Master III", stars: RANK_THRESHOLDS["Master III"], color: "text-rank-master" },
    { rank: "Master IV", stars: RANK_THRESHOLDS["Master IV"], color: "text-rank-master" },
    { rank: "Legend I", stars: RANK_THRESHOLDS["Legend I"], color: "text-rank-slayer" },
    { rank: "Legend II", stars: RANK_THRESHOLDS["Legend II"], color: "text-rank-slayer" },
    { rank: "Legend III", stars: RANK_THRESHOLDS["Legend III"], color: "text-rank-slayer" },
    { rank: "Legend IV", stars: RANK_THRESHOLDS["Legend IV"], color: "text-rank-slayer" },
    { rank: "Legend V", stars: RANK_THRESHOLDS["Legend V"], color: "text-rank-slayer" },
    { rank: "Oracle I", stars: RANK_THRESHOLDS["Oracle I"], color: "text-rank-oracle" },
    { rank: "Oracle II", stars: RANK_THRESHOLDS["Oracle II"], color: "text-rank-oracle" },
    { rank: "Oracle III", stars: RANK_THRESHOLDS["Oracle III"], color: "text-rank-oracle" },
    { rank: "Oracle IV", stars: RANK_THRESHOLDS["Oracle IV"], color: "text-rank-oracle" },
    { rank: "Oracle V", stars: RANK_THRESHOLDS["Oracle V"], color: "text-rank-oracle" },
    { rank: "Sage I", stars: RANK_THRESHOLDS["Sage I"], color: "text-rank-sage" },
    { rank: "Sage II", stars: RANK_THRESHOLDS["Sage II"], color: "text-rank-sage" },
    { rank: "Sage III", stars: RANK_THRESHOLDS["Sage III"], color: "text-rank-sage" },
    { rank: "Sage IV", stars: RANK_THRESHOLDS["Sage IV"], color: "text-rank-sage" },
    { rank: "Sage V", stars: RANK_THRESHOLDS["Sage V"], color: "text-rank-sage" },
    { rank: "Prophet I", stars: getProphetThreshold(1), color: "text-rank-prophet" },
    { rank: "Prophet II", stars: getProphetThreshold(2), color: "text-rank-prophet" },
    { rank: "Prophet III", stars: getProphetThreshold(3), color: "text-rank-prophet" },
  ];

  // Add Prophet IV through Prophet X (tiers 4-10)
  for (let tier = 4; tier <= 10; tier++) {
    baseRanks.push({
      rank: `Prophet ${toRomanNumeral(tier)}`,
      stars: getProphetThreshold(tier),
      color: "text-rank-prophet"
    });
  }

  return baseRanks;
}

const RANK_INFO = generateRankInfo();

function WeeklyCompetition() {
  const [isExpanded, setIsExpanded] = useState(false);
  const countdown = useWeeklyCountdown();
  const { user } = useAuth();

  const { data: weeklyPosition } = useQuery<any>({
    queryKey: ['leaderboard-position', 'weekly', 'stars'],
    queryFn: async () => {
      const res = await fetch('/api/leaderboards/my-position?period=weekly&board=stars', {
        credentials: 'include',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) throw new Error('Failed to fetch position');
      return res.json();
    },
    enabled: !!user,
    staleTime: 30000,
  });

  if (!countdown) return null;

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Your Position Card */}
      {user && weeklyPosition && (
        <Card className="border-2 border-blue-500 bg-blue-500/10" data-testid="card-your-weekly-position">
          <CardContent className="p-3 sm:p-4">
            {weeklyPosition.position ? (
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-mono text-blue-500 font-bold mb-1">YOUR POSITION</div>
                  <div className="text-2xl sm:text-3xl font-mono font-bold">#{weeklyPosition.position}</div>
                  {weeklyPosition.gapToFirst > 0 && (
                    <div className="text-xs sm:text-sm font-mono text-muted-foreground mt-1">
                      {weeklyPosition.gapToFirst}★ behind #1
                    </div>
                  )}
                  {weeklyPosition.position === 1 && (
                    <div className="text-xs sm:text-sm font-mono text-yellow-500 font-bold mt-1 flex items-center gap-1">
                      <Trophy className="w-3 h-3 sm:w-4 sm:h-4" /> Leading the pack!
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-xs font-mono text-muted-foreground mb-1">YOUR STARS</div>
                  <div className="text-2xl sm:text-3xl font-mono font-bold">{weeklyPosition.stars}★</div>
                </div>
              </div>
            ) : (
              <div className="text-center py-2">
                <div className="text-xs font-mono text-blue-500 font-bold mb-2">NOT RANKED YET</div>
                <p className="text-xs sm:text-sm font-mono text-muted-foreground">
                  Make your first prediction to join the weekly competition!
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Competition Info */}
      <div className="border border-yellow-500/20 bg-yellow-500/5" data-testid="weekly-competition">
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="w-full flex items-center justify-between p-3 sm:p-4 hover-elevate active-elevate-2 font-mono"
          data-testid="button-toggle-competition"
        >
          <div className="flex items-center gap-2 sm:gap-3">
            <Trophy className="w-4 h-4 sm:w-5 sm:h-5 text-yellow-500" />
            <div className="text-left">
              <div className="text-yellow-500 font-bold text-xs sm:text-sm">$20 USD WEEKLY COMPETITION</div>
              <div className="text-muted-foreground text-xs">Week ends in: <span className="text-yellow-500 font-bold">{countdown}</span></div>
            </div>
          </div>
          {isExpanded ? (
            <ChevronUp className="w-4 h-4 text-yellow-500" />
          ) : (
            <ChevronDown className="w-4 h-4 text-yellow-500" />
          )}
        </button>
      
      {isExpanded && (
        <div className="border-t border-yellow-500/20 p-3 sm:p-4">
          <div className="space-y-3 sm:space-y-4 font-mono text-xs sm:text-sm">
            <div>
              <h3 className="text-yellow-500 font-bold mb-2">HOW IT WORKS</h3>
              <div className="space-y-1 text-muted-foreground">
                <p>• Competition runs Monday-Sunday (Eastern Time)</p>
                <p>• Player with most stars at week end wins</p>
                <p>• Winner automatically captured every Sunday 11:59 PM ET</p>
                <p>• New week starts immediately after</p>
              </div>
            </div>
            
            <div className="pt-2 sm:pt-3 border-t border-yellow-500/20">
              <h3 className="text-yellow-500 font-bold mb-2">PRIZE</h3>
              <div className="space-y-1 text-muted-foreground">
                <p>• <span className="text-yellow-500 font-bold">$20 USD</span> paid via PayPal</p>
                <p>• Winner announced in Victory Log</p>
                <p>• Prize paid within 48 hours of week end</p>
              </div>
            </div>
            
            <div className="pt-2 sm:pt-3 border-t border-yellow-500/20">
              <h3 className="text-yellow-500 font-bold mb-2">SCORING</h3>
              <div className="space-y-1 text-muted-foreground">
                <p>• LOW: +1★ win, no penalty</p>
                <p>• MEDIUM: +2★ win, -1★ loss (all ranks)</p>
                <p>• HIGH: +3★ win, -2★ loss (all ranks, Premium only)</p>
                <p>• Streak bonus: +1★ every 6 wins (HIGH: +2★)</p>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

function MonthlyCompetition() {
  const [isExpanded, setIsExpanded] = useState(false);
  const [timeLeft, setTimeLeft] = useState<string>("");
  const { user } = useAuth();

  const { data: monthlyPosition } = useQuery<any>({
    queryKey: ['leaderboard-position', 'monthly', 'stars'],
    queryFn: async () => {
      const res = await fetch('/api/leaderboards/my-position?period=monthly&board=stars', {
        credentials: 'include',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) throw new Error('Failed to fetch position');
      return res.json();
    },
    enabled: !!user,
    staleTime: 30000,
  });

  const { data: currentMonth } = useQuery<any>({
    queryKey: ['/api/competitions/monthly/current'],
  });

  useEffect(() => {
    if (!currentMonth?.metadata?.endDate) {
      setTimeLeft("Loading...");
      return;
    }

    const updateCountdown = () => {
      const now = new Date();
      const end = new Date(currentMonth.metadata.endDate);
      
      // Validate dates
      if (isNaN(end.getTime())) {
        setTimeLeft("Invalid date");
        return;
      }
      
      const days = differenceInDays(end, now);
      const hours = differenceInHours(end, now) % 24;
      const minutes = differenceInMinutes(end, now) % 60;

      if (days <= 0 && hours <= 0 && minutes <= 0) {
        setTimeLeft("Competition ending soon...");
      } else if (days > 0) {
        setTimeLeft(`${days}d ${hours}h remaining`);
      } else {
        setTimeLeft(`${hours}h ${minutes}m remaining`);
      }
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 60000);
    return () => clearInterval(interval);
  }, [currentMonth]);

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Your Position Card */}
      {user && monthlyPosition && (
        <Card className="border-2 border-purple-500 bg-purple-500/10" data-testid="card-your-monthly-position">
          <CardContent className="p-3 sm:p-4">
            {monthlyPosition.position ? (
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-mono text-purple-500 font-bold mb-1">YOUR POSITION</div>
                  <div className="text-2xl sm:text-3xl font-mono font-bold">#{monthlyPosition.position}</div>
                  {monthlyPosition.gapToFirst > 0 && (
                    <div className="text-xs sm:text-sm font-mono text-muted-foreground mt-1">
                      {monthlyPosition.gapToFirst}★ behind #1
                    </div>
                  )}
                  {monthlyPosition.position === 1 && (
                    <div className="text-xs sm:text-sm font-mono text-yellow-500 font-bold mt-1 flex items-center gap-1">
                      <Trophy className="w-3 h-3 sm:w-4 sm:h-4" /> Leading the pack!
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-xs font-mono text-muted-foreground mb-1">YOUR STARS</div>
                  <div className="text-2xl sm:text-3xl font-mono font-bold">{monthlyPosition.stars}★</div>
                </div>
              </div>
            ) : (
              <div className="text-center py-2">
                <div className="text-xs font-mono text-purple-500 font-bold mb-2">NOT RANKED YET</div>
                <p className="text-xs sm:text-sm font-mono text-muted-foreground">
                  Make your first prediction to join the monthly competition!
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Competition Info */}
      <div className="border border-purple-500/20 bg-purple-500/5" data-testid="monthly-competition">
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="w-full flex items-center justify-between p-3 sm:p-4 hover-elevate active-elevate-2 font-mono"
          data-testid="button-toggle-monthly-competition"
        >
          <div className="flex items-center gap-2 sm:gap-3">
            <Trophy className="w-4 h-4 sm:w-5 sm:h-5 text-purple-500" />
            <div className="text-left">
              <div className="text-purple-500 font-bold text-xs sm:text-sm">$50 USD MONTHLY COMPETITION</div>
              <div className="text-muted-foreground text-xs">Month ends in: <span className="text-purple-500 font-bold">{timeLeft}</span></div>
            </div>
          </div>
          {isExpanded ? (
            <ChevronUp className="w-4 h-4 text-purple-500" />
          ) : (
            <ChevronDown className="w-4 h-4 text-purple-500" />
          )}
        </button>
      
      {isExpanded && (
        <div className="border-t border-purple-500/20 p-3 sm:p-4">
          <div className="space-y-3 sm:space-y-4 font-mono text-xs sm:text-sm">
            <div>
              <h3 className="text-purple-500 font-bold mb-2">HOW IT WORKS</h3>
              <div className="space-y-1 text-muted-foreground">
                <p>• Competition runs 1st-last day of month (Eastern Time)</p>
                <p>• Player with most cumulative stars at month end wins</p>
                <p>• Winner automatically captured every month on last day 11:59 PM ET</p>
                <p>• New month starts immediately after</p>
              </div>
            </div>
            
            <div className="pt-2 sm:pt-3 border-t border-purple-500/20">
              <h3 className="text-purple-500 font-bold mb-2">PRIZE</h3>
              <div className="space-y-1 text-muted-foreground">
                <p>• <span className="text-purple-500 font-bold">$50 USD</span> paid via PayPal</p>
                <p>• Winner announced in Victory Log</p>
                <p>• Prize paid within 48 hours of month end</p>
              </div>
            </div>
            
            <div className="pt-2 sm:pt-3 border-t border-purple-500/20">
              <h3 className="text-purple-500 font-bold mb-2">SCORING</h3>
              <div className="space-y-1 text-muted-foreground">
                <p>• LOW: +1★ win, no penalty</p>
                <p>• MEDIUM: +2★ win, -1★ loss (all ranks)</p>
                <p>• HIGH: +3★ win, -2★ loss (all ranks, Premium only)</p>
                <p>• Streak bonus: +1★ every 6 wins (HIGH: +2★)</p>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

function RankProgressionInfo() {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="border border-border/50" data-testid="rank-info">
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full flex items-center justify-between p-4 hover-elevate active-elevate-2 font-mono text-sm"
        data-testid="button-toggle-rank-info"
      >
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-muted-foreground" />
          <span className="text-muted-foreground">Rank Progression & Decay System</span>
        </div>
        {isExpanded ? (
          <ChevronUp className="w-4 h-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        )}
      </button>
      
      {isExpanded && (
        <div className="border-t border-border/50 p-4">
          <div className="space-y-3 font-mono text-sm">
            {RANK_INFO.map((rank, index) => (
              <div
                key={rank.rank}
                className={cn(
                  "flex items-center justify-between py-2 px-3 border border-border/30 bg-card/30",
                  rank.rank.startsWith("Prophet") && "border-yellow-500/20 bg-yellow-500/5"
                )}
                data-testid={`rank-info-${rank.rank.toLowerCase().replace(/ /g, '-')}`}
              >
                <span className={cn("font-bold", rank.color)}>{rank.rank.toUpperCase()}</span>
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">{rank.stars.toLocaleString()}★</span>
                  {index < RANK_INFO.length - 1 && (
                    <span className="text-muted-foreground text-xs">
                      ({(RANK_INFO[index + 1].stars - rank.stars).toLocaleString()} to next)
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Unlimited Prophet Progression Explanation */}
          <div className="mt-4 pt-4 border-t border-yellow-500/20 bg-yellow-500/5 p-3 text-xs space-y-1">
            <p className="text-yellow-500 font-bold mb-1">UNLIMITED PROPHET PROGRESSION</p>
            <p className="text-muted-foreground">• Prophet ranks keep climbing—each new tier costs +1,000★</p>
            <p className="text-muted-foreground">• Prophet IV begins at 7,200★, Prophet X at 13,200★</p>
            <p className="text-muted-foreground">• No rank cap—challenge yourself to reach Prophet XX and beyond!</p>
          </div>

          {/* Rank Decay System */}
          <div className="mt-4 pt-4 border-t border-red-500/20 bg-red-500/5 p-3 text-xs space-y-1">
            <p className="text-red-500 font-bold mb-1 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" /> RANK DECAY SYSTEM
            </p>
            <p className="text-muted-foreground">• Inactive users lose 5★ every 14 days of inactivity</p>
            <p className="text-muted-foreground">• Activity tracked by daily picks and logins</p>
            <p className="text-muted-foreground">• Minimum rank floor: Challenger I (cannot decay below 45★)</p>
            <p className="text-muted-foreground">• Stay active to protect your rank!</p>
          </div>
          
          <div className="mt-4 pt-4 border-t border-border/30 text-xs text-muted-foreground space-y-1">
            <p className="font-bold mb-1">SCORING SYSTEM</p>
            <p>• LOW confidence: +1★ win, no penalty</p>
            <p>• MEDIUM confidence: +2★ win, -1★ loss (all ranks)</p>
            <p>• HIGH confidence: +3★ win, -2★ loss (all ranks, Premium)</p>
            <p>• Streak bonus: +1★ every 6 wins (HIGH: +2★)</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Leaderboards() {
  const [period, setPeriod] = useState<Period>("all");
  const [board, setBoard] = useState<Board>("stars");
  const queryClient = useQueryClient();

  useEffect(() => {
    queryClient.removeQueries({ 
      queryKey: ['/api/leaderboards/my-position']
    });
  }, [queryClient]);

  const { data: entries, isLoading } = useQuery<LeaderboardEntry[]>({
    queryKey: [`/api/leaderboards?period=${period}&board=${board}`],
  });

  return (
    <div className="container mx-auto py-8 px-4">
      <h1 className="text-3xl font-mono font-bold mb-6" data-testid="text-page-title">
        Leaderboards
      </h1>

      <div className="space-y-6">
        {period === "weekly" && <WeeklyCompetition />}
        {period === "monthly" && <MonthlyCompetition />}
        
        <RankProgressionInfo />

        <Tabs value={period} onValueChange={(v) => setPeriod(v as Period)}>
          <TabsList className="grid w-full max-w-2xl grid-cols-4">
            <TabsTrigger value="daily" data-testid="tab-daily">
              Daily
            </TabsTrigger>
            <TabsTrigger value="weekly" data-testid="tab-weekly">
              Weekly
            </TabsTrigger>
            <TabsTrigger value="monthly" data-testid="tab-monthly">
              Monthly
            </TabsTrigger>
            <TabsTrigger value="all" data-testid="tab-all">
              All-time
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <Tabs value={board} onValueChange={(v) => setBoard(v as Board)}>
          <TabsList className="grid w-full max-w-4xl grid-cols-4 gap-2">
            <TabsTrigger value="stars" data-testid="tab-stars" className="text-[11px]">
              Stars
            </TabsTrigger>
            <TabsTrigger value="ai_slayers" data-testid="tab-slayers" className="text-[11px]">
              AI Slayers
            </TabsTrigger>
            <TabsTrigger value="streak_kings" data-testid="tab-streaks" className="text-[11px]">
              Streak Kings
            </TabsTrigger>
            <TabsTrigger value="most_followed" data-testid="tab-followed" className="text-[11px]">
              Most Followed
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="border border-border">
          <div className="grid grid-cols-12 gap-6 p-5 border-b border-border font-mono text-sm text-muted-foreground">
            <div className="col-span-1 flex items-center">#</div>
            <div className="col-span-2 flex items-center">Rank</div>
            <div className="col-span-3 flex items-center">Username</div>
            <div className="col-span-2 flex items-center">
              {board === "stars" && "Stars"}
              {board === "ai_slayers" && "Wins"}
              {board === "streak_kings" && "Streak"}
              {board === "most_followed" && "Flwrs"}
            </div>
            <div className="col-span-4 flex items-center">Achievements</div>
          </div>

          {isLoading && (
            <div className="p-8 text-center text-muted-foreground">Loading...</div>
          )}

          {!isLoading && (!entries || entries.length === 0) && (
            <div className="p-8 text-center space-y-2">
              <p className="text-muted-foreground font-mono">
                {period === "daily" && "No games graded today yet"}
                {period === "weekly" && "No games graded this week yet"}
                {period === "all" && "No data available"}
              </p>
              {period !== "all" && (
                <p className="text-muted-foreground text-sm">
                  Check back after games finish to see the rankings!
                </p>
              )}
            </div>
          )}

          {entries?.map((entry) => (
            <Link key={entry.userId} href={`/profile/${entry.userId}`}>
              <div
                className="grid grid-cols-12 gap-6 p-5 border-b border-border last:border-b-0 hover-elevate active-elevate-2 cursor-pointer font-mono text-sm items-center"
                data-testid={`leaderboard-entry-${entry.position}`}
              >
                <div className="col-span-1">{entry.position}</div>
                <div className="col-span-2">
                  <RankTag rank={entry.rank as any} showAbbreviation={true} />
                </div>
                <div className="col-span-3 font-semibold truncate">
                  <UsernameBadge username={entry.username} isPremium={entry.isPremium} />
                </div>
                <div className="col-span-2">
                  {board === "stars" && `${entry.stars}★`}
                  {board === "ai_slayers" && entry.correctDisagrees}
                  {board === "streak_kings" && entry.streak}
                  {board === "most_followed" && entry.followers}
                </div>
                <div className="col-span-4 text-muted-foreground truncate">
                  {entry.achievements.slice(0, 2).join(" ")}
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
