import { useQuery } from "@tanstack/react-query";
import { Trophy, Calendar } from "lucide-react";
import { RankTag } from "@/components/RankTag";
import { format } from "date-fns";

interface WeeklyWinner {
  id: string;
  weekStartDate: string;
  weekEndDate: string;
  userId: string;
  username: string;
  stars: number;
  rank: string;
  prizeAmount: number | null;
  createdAt: string;
}

export default function VictoryLog() {
  const { data: winners, isLoading } = useQuery<WeeklyWinner[]>({
    queryKey: ['/api/victory-log'],
  });

  return (
    <div className="container mx-auto py-8 px-4">
      <div className="mb-6">
        <h1 className="text-3xl font-mono font-bold mb-2 flex items-center gap-3" data-testid="text-page-title">
          <Trophy className="w-8 h-8 text-yellow-500" />
          Victory Log
        </h1>
        <p className="text-muted-foreground font-mono text-sm">
          Hall of fame: Weekly competition winners
        </p>
      </div>

      <div className="border border-border">
        <div className="grid grid-cols-12 gap-6 p-5 border-b border-border font-mono text-sm text-muted-foreground">
          <div className="col-span-3 flex items-center">Week Ended</div>
          <div className="col-span-3 flex items-center">Winner</div>
          <div className="col-span-2 flex items-center">Rank</div>
          <div className="col-span-2 flex items-center">Stars</div>
          <div className="col-span-2 flex items-center">Prize</div>
        </div>

        {isLoading && (
          <div className="p-8 text-center text-muted-foreground" data-testid="text-loading">
            Loading...
          </div>
        )}

        {!isLoading && (!winners || winners.length === 0) && (
          <div className="p-8 text-center space-y-2">
            <Trophy className="w-12 h-12 text-muted-foreground/30 mx-auto" />
            <p className="text-muted-foreground font-mono" data-testid="text-no-winners">
              No weekly winners yet
            </p>
            <p className="text-muted-foreground/70 text-sm">
              The first winner will be recorded at the end of the current week
            </p>
          </div>
        )}

        {!isLoading && winners && winners.length > 0 && (
          <div>
            {winners.map((winner, index) => (
              <div
                key={winner.id}
                className={`grid grid-cols-12 gap-6 p-5 border-b border-border last:border-b-0 hover-elevate ${
                  index === 0 ? 'bg-yellow-500/5 border-yellow-500/20' : ''
                }`}
                data-testid={`winner-row-${index}`}
              >
                <div className="col-span-3 flex flex-col justify-center font-mono text-sm">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-muted-foreground" />
                    <span>{format(new Date(winner.weekEndDate), 'MMM d, yyyy')}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {format(new Date(winner.weekStartDate), 'MMM d')} - {format(new Date(winner.weekEndDate), 'MMM d')}
                  </span>
                </div>

                <div className="col-span-3 flex items-center font-mono font-bold">
                  {index === 0 && <Trophy className="w-4 h-4 text-yellow-500 mr-2" />}
                  <span data-testid={`text-winner-username-${index}`}>{winner.username}</span>
                </div>

                <div className="col-span-2 flex items-center">
                  <RankTag rank={winner.rank} />
                </div>

                <div className="col-span-2 flex items-center font-mono font-bold text-yellow-500">
                  {winner.stars}★
                </div>

                <div className="col-span-2 flex items-center font-mono text-sm">
                  {winner.prizeAmount ? (
                    <span className="text-green-500 font-bold" data-testid={`text-prize-${index}`}>
                      ${winner.prizeAmount.toFixed(2)}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">Pending</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {!isLoading && winners && winners.length > 0 && (
        <div className="mt-6 p-4 border border-border/50 bg-card/30 font-mono text-sm text-muted-foreground">
          <p className="mb-2 font-bold text-foreground">How it works:</p>
          <ul className="space-y-1">
            <li>• Weekly competition runs Monday-Sunday (ET timezone)</li>
            <li>• Winner is automatically captured every Sunday at 11:59 PM</li>
            <li>• #1 player on the weekly leaderboard wins the prize</li>
            <li>• Prize amount is confirmed and paid via PayPal</li>
          </ul>
        </div>
      )}
    </div>
  );
}
