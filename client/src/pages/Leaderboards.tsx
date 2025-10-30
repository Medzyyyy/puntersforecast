import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RankTag } from "@/components/RankTag";
import { Link } from "wouter";
import { ChevronDown, ChevronUp, Info, Trophy, Calendar, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { useWeeklyCountdown } from "@/hooks/useWeeklyCountdown";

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
}

type Period = "daily" | "weekly" | "all";
type Board = "stars" | "ai_slayers" | "streak_kings" | "most_followed";

const RANK_INFO = [
  { rank: "Rookie", stars: 0, color: "text-rank-rookie" },
  { rank: "Challenger", stars: 15, color: "text-rank-apprentice" },
  { rank: "Elite", stars: 35, color: "text-rank-challenger" },
  { rank: "Master", stars: 80, color: "text-rank-master" },
  { rank: "Legend", stars: 150, color: "text-rank-slayer" },
  { rank: "Oracle", stars: 300, color: "text-rank-oracle" },
  { rank: "Sage", stars: 500, color: "text-rank-sage" },
  { rank: "Prophet", stars: 1000, color: "text-rank-prophet" },
];

function CompetitionCountdown() {
  const [timeLeft, setTimeLeft] = useState<{
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
  } | null>(null);

  useEffect(() => {
    const calculateTimeLeft = () => {
      // Competition ends November 2nd, 2025 at 11:59 PM ET
      const endDate = new Date('2025-11-02T23:59:59-05:00');
      const now = new Date();
      const diff = endDate.getTime() - now.getTime();

      if (diff <= 0) {
        return { days: 0, hours: 0, minutes: 0, seconds: 0 };
      }

      return {
        days: Math.floor(diff / (1000 * 60 * 60 * 24)),
        hours: Math.floor((diff / (1000 * 60 * 60)) % 24),
        minutes: Math.floor((diff / (1000 * 60)) % 60),
        seconds: Math.floor((diff / 1000) % 60),
      };
    };

    setTimeLeft(calculateTimeLeft());

    const timer = setInterval(() => {
      setTimeLeft(calculateTimeLeft());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  if (!timeLeft) return null;

  const isEnded = timeLeft.days === 0 && timeLeft.hours === 0 && timeLeft.minutes === 0 && timeLeft.seconds === 0;

  return (
    <div className="border border-yellow-500/20 bg-yellow-500/5 p-4 font-mono" data-testid="competition-banner">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Trophy className="w-5 h-5 text-yellow-500" />
          <div>
            <div className="text-yellow-500 font-bold text-sm">$50 USD COMPETITION</div>
            <div className="text-muted-foreground text-xs">Prize for #1 ranked player (PayPal)</div>
          </div>
        </div>
        
        {!isEnded ? (
          <div className="flex items-center gap-3">
            <Calendar className="w-4 h-4 text-yellow-500" />
            <div className="flex items-center gap-2 text-sm">
              <div className="flex flex-col items-center">
                <span className="text-yellow-500 font-bold text-lg">{timeLeft.days}</span>
                <span className="text-muted-foreground text-xs">DAYS</span>
              </div>
              <span className="text-yellow-500">:</span>
              <div className="flex flex-col items-center">
                <span className="text-yellow-500 font-bold text-lg">{String(timeLeft.hours).padStart(2, '0')}</span>
                <span className="text-muted-foreground text-xs">HRS</span>
              </div>
              <span className="text-yellow-500">:</span>
              <div className="flex flex-col items-center">
                <span className="text-yellow-500 font-bold text-lg">{String(timeLeft.minutes).padStart(2, '0')}</span>
                <span className="text-muted-foreground text-xs">MIN</span>
              </div>
              <span className="text-yellow-500">:</span>
              <div className="flex flex-col items-center">
                <span className="text-yellow-500 font-bold text-lg">{String(timeLeft.seconds).padStart(2, '0')}</span>
                <span className="text-muted-foreground text-xs">SEC</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-yellow-500 font-bold">COMPETITION ENDED</div>
        )}
      </div>
    </div>
  );
}

function WeeklyCountdown() {
  const countdown = useWeeklyCountdown();

  if (!countdown) return null;

  return (
    <div className="border border-primary/20 bg-primary/5 p-4 font-mono" data-testid="weekly-countdown">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Clock className="w-5 h-5 text-primary" />
          <div>
            <div className="text-primary font-bold text-sm">WEEKLY COMPETITION</div>
            <div className="text-muted-foreground text-xs">Week ends in:</div>
          </div>
        </div>
        
        <div className="text-primary font-bold text-lg">
          {countdown}
        </div>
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
        <div className="border-t border-border/50 p-4">
          <div className="space-y-3 font-mono text-sm">
            {RANK_INFO.map((rank, index) => (
              <div
                key={rank.rank}
                className={cn(
                  "flex items-center justify-between py-2 px-3 border border-border/30 bg-card/30",
                  index === RANK_INFO.length - 1 && "border-yellow-500/20 bg-yellow-500/5"
                )}
                data-testid={`rank-info-${rank.rank.toLowerCase()}`}
              >
                <span className={cn("font-bold", rank.color)}>{rank.rank.toUpperCase()}</span>
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">{rank.stars}★</span>
                  {index < RANK_INFO.length - 1 && (
                    <span className="text-muted-foreground text-xs">
                      ({RANK_INFO[index + 1].stars - rank.stars} to next)
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
          
          <div className="mt-4 pt-4 border-t border-border/30 text-xs text-muted-foreground space-y-1">
            <p>• Correct pick: +1★ (Gold picks: +5★)</p>
            <p>• Streak bonus: +1★ every 3 wins (Gold: +2★)</p>
            <p>• Wrong pick: -1★ (Elite rank and above)</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Leaderboards() {
  const [period, setPeriod] = useState<Period>("all");
  const [board, setBoard] = useState<Board>("stars");

  const { data: entries, isLoading } = useQuery<LeaderboardEntry[]>({
    queryKey: [`/api/leaderboards?period=${period}&board=${board}`],
  });

  return (
    <div className="container mx-auto py-8 px-4">
      <h1 className="text-3xl font-mono font-bold mb-6" data-testid="text-page-title">
        Leaderboards
      </h1>

      <div className="space-y-6">
        <CompetitionCountdown />
        
        <RankProgressionInfo />

        <Tabs value={period} onValueChange={(v) => setPeriod(v as Period)}>
          <TabsList className="grid w-full max-w-md grid-cols-3">
            <TabsTrigger value="daily" data-testid="tab-daily">
              Daily
            </TabsTrigger>
            <TabsTrigger value="weekly" data-testid="tab-weekly">
              Weekly
            </TabsTrigger>
            <TabsTrigger value="all" data-testid="tab-all">
              All-time
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {period === "weekly" && <WeeklyCountdown />}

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
                  <RankTag rank={entry.rank as any} />
                </div>
                <div className="col-span-3 font-semibold truncate">{entry.username}</div>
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
