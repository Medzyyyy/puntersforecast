import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { formatDistanceToNow } from "date-fns";
import { Check, X } from "lucide-react";

interface MachineStats {
  currentStreak: number;
  bestStreak: number;
  totalCorrect: number;
  totalGraded: number;
}

interface CompletedMatch {
  id: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  startTime: string;
  status: string;
  scoreHome: number;
  scoreAway: number;
  clock?: string;
  machinePick: string;
  userChoice?: string;
  isGold: boolean;
  isMachineCorrect?: boolean;
  isUserCorrect?: boolean;
}

export default function Completed() {
  const { data: matches, isLoading } = useQuery<CompletedMatch[]>({
    queryKey: ["/api/completed/live"],
    refetchInterval: 10000,
  });

  const { data: machineStats } = useQuery<MachineStats>({
    queryKey: ["/api/machine/stats"],
    refetchInterval: 60000,
  });

  const statusColor = (status: string) => {
    if (status === "LIVE") return "bg-green-600 text-white";
    if (status === "PROVISIONAL") return "bg-yellow-600 text-black";
    if (status === "FINAL") return "bg-muted text-muted-foreground";
    return "bg-muted";
  };

  return (
    <div className="container mx-auto py-8 px-4">
      <div className="flex items-center gap-6 mb-6">
        <h1 className="text-3xl font-mono font-bold" data-testid="text-page-title">
          Completed Matches
        </h1>
        
        {machineStats && (
          <div className="flex flex-col items-center border-l border-border pl-6">
            <div className="text-2xl font-mono font-bold leading-none" data-testid="text-machine-streak">
              {machineStats.currentStreak}/{machineStats.bestStreak}
            </div>
            <div className="text-sm text-muted-foreground mt-1">
              Current/Best Streak
            </div>
          </div>
        )}
      </div>

      {isLoading && (
        <div className="text-center p-8 text-muted-foreground">Loading...</div>
      )}

      {!isLoading && (!matches || matches.length === 0) && (
        <div className="text-center p-8 text-muted-foreground">No completed matches yet</div>
      )}

      <div className="space-y-3">
        {matches?.map((match) => (
          <Link key={match.id} href={`/completed/${match.id}`}>
            <div
              className="flex items-center justify-between p-4 border border-border hover-elevate active-elevate-2 cursor-pointer"
              data-testid={`match-${match.id}`}
            >
              <div className="flex-1 space-y-2">
                <div className="flex items-center gap-3">
                  <Badge className={statusColor(match.status)}>
                    {match.status}
                  </Badge>
                  {match.isGold && (
                    <Badge className="bg-rank-oracle text-black">GOLD</Badge>
                  )}
                  <span className="text-sm text-muted-foreground uppercase">
                    {match.league}
                  </span>
                </div>

                <div className="font-mono font-semibold text-lg">
                  {match.awayTeam} {match.scoreAway} - {match.scoreHome} {match.homeTeam}
                </div>

                {match.clock && (
                  <div className="text-sm text-muted-foreground">{match.clock}</div>
                )}

                <div className="flex items-center gap-4 text-sm">
                  <div className="flex items-center gap-1">
                    <span className="text-muted-foreground">
                      Machine: {match.machinePick === "HOME" ? match.homeTeam : match.machinePick === "AWAY" ? match.awayTeam : match.machinePick}
                    </span>
                    {match.isMachineCorrect !== undefined && (
                      match.isMachineCorrect ? (
                        <Check className="w-4 h-4 text-green-500" data-testid={`machine-correct-${match.id}`} />
                      ) : (
                        <X className="w-4 h-4 text-red-500" data-testid={`machine-wrong-${match.id}`} />
                      )
                    )}
                  </div>
                  {match.userChoice && (
                    <div className="flex items-center gap-1">
                      <span className="text-muted-foreground">You: {match.userChoice}</span>
                      {match.isUserCorrect !== undefined && (
                        match.isUserCorrect ? (
                          <Check className="w-4 h-4 text-green-500" data-testid={`user-correct-${match.id}`} />
                        ) : (
                          <X className="w-4 h-4 text-red-500" data-testid={`user-wrong-${match.id}`} />
                        )
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="text-sm text-muted-foreground">
                {formatDistanceToNow(new Date(match.startTime), { addSuffix: true })}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
