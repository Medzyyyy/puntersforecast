import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RankTag } from "@/components/RankTag";
import { Link } from "wouter";
import { Calendar } from "lucide-react";

interface LeaderboardEntry {
  position: number;
  userId: string;
  username: string;
  rank: string;
  stars?: number;
  accuracy?: number;
  streak?: number;
  followers?: number;
  achievements: string[];
}

interface WeekInfo {
  startDate: string;
  endDate: string;
  weekNumber: number;
}

type Period = "daily" | "weekly" | "all";
type Board = "stars" | "slayers" | "streaks" | "followed";

export default function Leaderboards() {
  const [period, setPeriod] = useState<Period>("all");
  const [board, setBoard] = useState<Board>("stars");

  const { data: entries, isLoading } = useQuery<LeaderboardEntry[]>({
    queryKey: [`/api/leaderboards?period=${period}&board=${board}`],
  });

  const { data: weekInfo } = useQuery<WeekInfo>({
    queryKey: ["/api/leaderboards/week-info"],
    enabled: period === "weekly",
  });

  const formatDate = (date: Date) => {
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  return (
    <div className="container mx-auto py-8 px-4">
      <h1 className="text-3xl font-mono font-bold mb-6" data-testid="text-page-title">
        Leaderboards
      </h1>

      <div className="space-y-6">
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

        {period === "weekly" && weekInfo && (
          <div className="bg-primary/10 border border-primary/30 p-4 flex items-center gap-3 font-mono" data-testid="week-info-banner">
            <Calendar className="h-4 w-4 text-primary" />
            <div className="text-sm">
              <span className="text-muted-foreground">Current Week:</span>{" "}
              <span className="font-bold text-primary">
                {formatDate(new Date(weekInfo.startDate))} - {formatDate(new Date(weekInfo.endDate))}
              </span>
            </div>
          </div>
        )}

        <Tabs value={board} onValueChange={(v) => setBoard(v as Board)}>
          <TabsList className="grid w-full max-w-4xl grid-cols-4 gap-2">
            <TabsTrigger value="stars" data-testid="tab-stars" className="text-[11px]">
              Stars
            </TabsTrigger>
            <TabsTrigger value="slayers" data-testid="tab-slayers" className="text-[11px]">
              AI Slayers
            </TabsTrigger>
            <TabsTrigger value="streaks" data-testid="tab-streaks" className="text-[11px]">
              Streak Kings
            </TabsTrigger>
            <TabsTrigger value="followed" data-testid="tab-followed" className="text-[11px]">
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
              {board === "slayers" && "Acc"}
              {board === "streaks" && "Streak"}
              {board === "followed" && "Flwrs"}
            </div>
            <div className="col-span-4 flex items-center">Achievements</div>
          </div>

          {isLoading && (
            <div className="p-8 text-center text-muted-foreground">Loading...</div>
          )}

          {!isLoading && (!entries || entries.length === 0) && (
            <div className="p-8 text-center text-muted-foreground">No data available</div>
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
                  {board === "slayers" && `${entry.accuracy}%`}
                  {board === "streaks" && entry.streak}
                  {board === "followed" && entry.followers}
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
