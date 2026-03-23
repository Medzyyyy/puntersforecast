import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RankTag } from "@/components/RankTag";
import { UsernameBadge } from "@/components/UsernameBadge";
import { Link } from "wouter";
import { ChevronDown, ChevronUp, Info, Trophy, Calendar, Clock, TrendingUp, Activity } from "lucide-react";
import { cn } from "@/lib/utils";
import { useWeeklyCountdown } from "@/hooks/useWeeklyCountdown";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent } from "@/components/ui/card";
import { differenceInDays, differenceInHours, differenceInMinutes } from "date-fns";
import { rankColors } from "@shared/ranks";

interface LeaderboardEntry {
  position: number;
  userId: string;
  username: string;
  rank: string;
  stars?: number;
  correctDisagrees?: number;
  streak?: number;
  followers?: number;
  activityCount?: number;
  achievements: string[];
  isPremium: boolean;
  currentWeeklyChampion?: boolean;
  currentMonthlyChampion?: boolean;
}

type Period = "weekly" | "monthly";
type Board = "stars" | "ai_slayers" | "streak_kings" | "most_followed" | "active";

// Build the full tier-by-tier rank table matching RANK_THRESHOLDS exactly
const ALL_TIERS: { rank: string; base: string; threshold: number; next: number | null; color: string }[] = [
  // Rookie
  { rank: "Rookie I",      base: "Rookie",     threshold: 0,    next: 5,    color: rankColors["Rookie"] },
  { rank: "Rookie II",     base: "Rookie",     threshold: 5,    next: 12,   color: rankColors["Rookie"] },
  { rank: "Rookie III",    base: "Rookie",     threshold: 12,   next: 22,   color: rankColors["Rookie"] },
  // Challenger
  { rank: "Challenger I",  base: "Challenger", threshold: 22,   next: 35,   color: rankColors["Challenger"] },
  { rank: "Challenger II", base: "Challenger", threshold: 35,   next: 50,   color: rankColors["Challenger"] },
  { rank: "Challenger III",base: "Challenger", threshold: 50,   next: 70,   color: rankColors["Challenger"] },
  // Elite
  { rank: "Elite I",       base: "Elite",      threshold: 70,   next: 95,   color: rankColors["Elite"] },
  { rank: "Elite II",      base: "Elite",      threshold: 95,   next: 125,  color: rankColors["Elite"] },
  { rank: "Elite III",     base: "Elite",      threshold: 125,  next: 160,  color: rankColors["Elite"] },
  { rank: "Elite IV",      base: "Elite",      threshold: 160,  next: 200,  color: rankColors["Elite"] },
  // Master
  { rank: "Master I",      base: "Master",     threshold: 200,  next: 250,  color: rankColors["Master"] },
  { rank: "Master II",     base: "Master",     threshold: 250,  next: 310,  color: rankColors["Master"] },
  { rank: "Master III",    base: "Master",     threshold: 310,  next: 380,  color: rankColors["Master"] },
  { rank: "Master IV",     base: "Master",     threshold: 380,  next: 460,  color: rankColors["Master"] },
  // Legend
  { rank: "Legend I",      base: "Legend",     threshold: 460,  next: 555,  color: rankColors["Legend"] },
  { rank: "Legend II",     base: "Legend",     threshold: 555,  next: 665,  color: rankColors["Legend"] },
  { rank: "Legend III",    base: "Legend",     threshold: 665,  next: 790,  color: rankColors["Legend"] },
  { rank: "Legend IV",     base: "Legend",     threshold: 790,  next: 930,  color: rankColors["Legend"] },
  // Oracle
  { rank: "Oracle I",      base: "Oracle",     threshold: 930,  next: 1085, color: rankColors["Oracle"] },
  { rank: "Oracle II",     base: "Oracle",     threshold: 1085, next: 1255, color: rankColors["Oracle"] },
  { rank: "Oracle III",    base: "Oracle",     threshold: 1255, next: 1445, color: rankColors["Oracle"] },
  { rank: "Oracle IV",     base: "Oracle",     threshold: 1445, next: 1655, color: rankColors["Oracle"] },
  { rank: "Oracle V",      base: "Oracle",     threshold: 1655, next: 1890, color: rankColors["Oracle"] },
  // Sage
  { rank: "Sage I",        base: "Sage",       threshold: 1890, next: 2155, color: rankColors["Sage"] },
  { rank: "Sage II",       base: "Sage",       threshold: 2155, next: 2455, color: rankColors["Sage"] },
  { rank: "Sage III",      base: "Sage",       threshold: 2455, next: 2795, color: rankColors["Sage"] },
  { rank: "Sage IV",       base: "Sage",       threshold: 2795, next: 3175, color: rankColors["Sage"] },
  { rank: "Sage V",        base: "Sage",       threshold: 3175, next: 3600, color: rankColors["Sage"] },
  // Prophet
  { rank: "Prophet I",     base: "Prophet",    threshold: 3600, next: null, color: rankColors["Prophet"] },
];

function WeeklyCompetition() {
  const [isExpanded, setIsExpanded] = useState(false);
  const countdown = useWeeklyCountdown();
  const { user } = useAuth();

  const { data: myPosition } = useQuery<any>({
    queryKey: ['/api/leaderboards/my-position?period=weekly&board=stars'],
    enabled: !!user,
  });

  if (!countdown) return null;

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Your Position Card */}
      {user && myPosition && (
        <Card className="border-2 border-blue-500 bg-blue-500/10" data-testid="card-your-weekly-position">
          <CardContent className="p-3 sm:p-4">
            {myPosition.position ? (
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-mono text-blue-500 font-bold mb-1">YOUR POSITION</div>
                  <div className="text-2xl sm:text-3xl font-mono font-bold">#{myPosition.position}</div>
                  {myPosition.gapToFirst > 0 && (
                    <div className="text-xs sm:text-sm font-mono text-muted-foreground mt-1">
                      {myPosition.gapToFirst}★ behind #1
                    </div>
                  )}
                  {myPosition.position === 1 && (
                    <div className="text-xs sm:text-sm font-mono text-yellow-500 font-bold mt-1 flex items-center gap-1">
                      <Trophy className="w-3 h-3 sm:w-4 sm:h-4" /> Leading the pack!
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-xs font-mono text-muted-foreground mb-1">YOUR STARS</div>
                  <div className="text-2xl sm:text-3xl font-mono font-bold">{myPosition.stars}★</div>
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
              <div className="text-yellow-500 font-bold text-xs sm:text-sm">WEEKLY COMPETITION</div>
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
              <h3 className="text-yellow-500 font-bold mb-2">REWARD</h3>
              <div className="space-y-1 text-muted-foreground">
                <p>• <span className="text-yellow-500 font-bold">$10 cash prize</span> via PayPal or GCash</p>
                <p>• <span className="text-yellow-500 font-bold">Trophy Badge</span> until next champion</p>
                <p>• Winner announced in Victory Log</p>
                <p>• Badge displayed on profile, chat, and leaderboards</p>
              </div>
            </div>
            
            <div className="pt-2 sm:pt-3 border-t border-yellow-500/20">
              <h3 className="text-yellow-500 font-bold mb-2">SCORING</h3>
              <div className="space-y-1 text-muted-foreground">
                <p>• Any correct pick: +1★ | Wrong pick: 0★ (no penalty)</p>
                <p>• Rank Multipliers: Adaptive 1.0x-1.5x (auto-scales)</p>
                <p>• Stars floor: 0★ minimum (never negative)</p>
                <p>• Streak Protection: Power-up prevents streak reset</p>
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

  const { data: myPosition } = useQuery<any>({
    queryKey: ['/api/leaderboards/my-position?period=monthly&board=stars'],
    enabled: !!user,
  });

  const { data: currentMonth } = useQuery<any>({
    queryKey: ['/api/competitions/monthly/current'],
  });

  useEffect(() => {
    if (!currentMonth?.metadata?.endDate) return;

    const updateCountdown = () => {
      const now = new Date();
      const end = new Date(currentMonth.metadata.endDate);
      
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

  if (!timeLeft) return null;

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Your Position Card */}
      {user && myPosition && (
        <Card className="border-2 border-purple-500 bg-purple-500/10" data-testid="card-your-monthly-position">
          <CardContent className="p-3 sm:p-4">
            {myPosition.position ? (
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-mono text-purple-500 font-bold mb-1">YOUR POSITION</div>
                  <div className="text-2xl sm:text-3xl font-mono font-bold">#{myPosition.position}</div>
                  {myPosition.gapToFirst > 0 && (
                    <div className="text-xs sm:text-sm font-mono text-muted-foreground mt-1">
                      {myPosition.gapToFirst}★ behind #1
                    </div>
                  )}
                  {myPosition.position === 1 && (
                    <div className="text-xs sm:text-sm font-mono text-yellow-500 font-bold mt-1 flex items-center gap-1">
                      <Trophy className="w-3 h-3 sm:w-4 sm:h-4" /> Leading the pack!
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-xs font-mono text-muted-foreground mb-1">YOUR STARS</div>
                  <div className="text-2xl sm:text-3xl font-mono font-bold">{myPosition.stars}★</div>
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
              <div className="text-purple-500 font-bold text-xs sm:text-sm">MONTHLY COMPETITION</div>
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
              <h3 className="text-purple-500 font-bold mb-2">REWARD</h3>
              <div className="space-y-1 text-muted-foreground">
                <p>• <span className="text-purple-500 font-bold">$20 cash prize</span> via PayPal or GCash</p>
                <p>• <span className="text-purple-500 font-bold">Crown Badge</span> until next champion</p>
                <p>• Winner announced in Victory Log</p>
                <p>• Badge displayed on profile, chat, and leaderboards</p>
              </div>
            </div>
            
            <div className="pt-2 sm:pt-3 border-t border-purple-500/20">
              <h3 className="text-purple-500 font-bold mb-2">SCORING</h3>
              <div className="space-y-1 text-muted-foreground">
                <p>• Any correct pick: +1★ | Wrong pick: 0★ (no penalty)</p>
                <p>• Rank Multipliers: Adaptive 1.0x-1.5x (auto-scales)</p>
                <p>• Stars floor: 0★ minimum (never negative)</p>
                <p>• Streak Protection: Power-up prevents streak reset</p>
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
          <span className="text-muted-foreground">Rank Progression System</span>
        </div>
        {isExpanded ? (
          <ChevronUp className="w-4 h-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        )}
      </button>
      
      {isExpanded && (
        <div className="border-t border-border/50 p-4 space-y-3">

          {/* Group tiers by base rank and render each group */}
          {(() => {
            const groups: { base: string; color: string; tiers: typeof ALL_TIERS }[] = [];
            for (const tier of ALL_TIERS) {
              const last = groups[groups.length - 1];
              if (!last || last.base !== tier.base) {
                groups.push({ base: tier.base, color: tier.color, tiers: [tier] });
              } else {
                last.tiers.push(tier);
              }
            }

            return groups.map((group) => (
              <div key={group.base} className="border border-border/30">
                {/* Base rank header */}
                <div className={cn("px-3 py-1.5 flex items-center justify-between bg-card/50 border-b border-border/30")}>
                  <span className={cn("font-mono font-bold text-xs tracking-widest uppercase", group.color)}>
                    {group.base}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {group.tiers.length === 1 ? "infinite tiers" : `${group.tiers.length} tiers`}
                  </span>
                </div>

                {/* Tier rows */}
                <div className="divide-y divide-border/20">
                  {group.tiers.map((tier) => {
                    const gap = tier.next !== null ? tier.next - tier.threshold : null;
                    return (
                      <div
                        key={tier.rank}
                        className="grid grid-cols-3 items-center px-4 py-2 font-mono text-xs"
                        data-testid={`rank-info-${tier.rank.toLowerCase().replace(/ /g, '-')}`}
                      >
                        {/* Tier name */}
                        <span className="text-foreground/80">{tier.rank}</span>
                        {/* Unlock threshold */}
                        <span className="text-center text-muted-foreground">{tier.threshold}★ to unlock</span>
                        {/* Gap to next */}
                        <span className="text-right text-muted-foreground">
                          {gap !== null ? `+${gap}★ to advance` : "∞ — keep climbing"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ));
          })()}

          {/* How earning works */}
          <div className="pt-1 border-t border-border/30 text-xs text-muted-foreground space-y-1 font-mono">
            <p className="font-semibold text-foreground/70 mb-1">How stars are earned</p>
            <p>• Any correct pick: +1★ — works the same for both AGREE and DISAGREE</p>
            <p>• Wrong pick: 0★ — no penalty, stars never drop</p>
            <p>• Catch-up boost: lower ranks earn up to 1.5× multiplier to keep competition close</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Leaderboards() {
  const [period, setPeriod] = useState<Period>("weekly");
  const [board, setBoard] = useState<Board>("stars");

  // Use different endpoint for active users
  const queryKey = board === "active" 
    ? ['/api/leaderboards/active?days=7']
    : [`/api/leaderboards?period=${period}&board=${board}`];

  const { data: entries, isLoading } = useQuery<LeaderboardEntry[]>({
    queryKey,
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
          <TabsList className="grid w-full max-w-2xl grid-cols-2">
            <TabsTrigger value="weekly" data-testid="tab-weekly">
              Weekly
            </TabsTrigger>
            <TabsTrigger value="monthly" data-testid="tab-monthly">
              Monthly
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <Tabs value={board} onValueChange={(v) => setBoard(v as Board)}>
          <TabsList className="grid w-full max-w-4xl grid-cols-5 gap-2">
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
            <TabsTrigger value="active" data-testid="tab-active" className="text-[11px]">
              Active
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
              {board === "active" && "Picks"}
            </div>
            <div className="col-span-4 flex items-center">Achievements</div>
          </div>

          {isLoading && (
            <div className="p-8 text-center text-muted-foreground">Loading...</div>
          )}

          {!isLoading && (!entries || entries.length === 0) && (
            <div className="p-8 text-center space-y-2">
              <p className="text-muted-foreground font-mono">
                {board === "active" && "No active users in the last 7 days"}
                {board !== "active" && period === "weekly" && "No games graded this week yet"}
                {board !== "active" && period === "monthly" && "No games graded this month yet"}
              </p>
              <p className="text-muted-foreground text-sm">
                {board === "active" 
                  ? "Users appear here when they make predictions!"
                  : "Check back after games finish to see the rankings!"}
              </p>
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
                  <UsernameBadge 
                    username={entry.username} 
                    isPremium={entry.isPremium}
                    currentWeeklyChampion={entry.currentWeeklyChampion}
                    currentMonthlyChampion={entry.currentMonthlyChampion}
                  />
                </div>
                <div className="col-span-2">
                  {board === "stars" && `${entry.stars}★`}
                  {board === "ai_slayers" && entry.correctDisagrees}
                  {board === "streak_kings" && entry.streak}
                  {board === "most_followed" && entry.followers}
                  {board === "active" && entry.activityCount}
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
