import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Trophy, Calendar, Clock, ArrowRight } from "lucide-react";
import { Link } from "wouter";
import { formatDistanceToNow } from "date-fns";

interface WeekInfo {
  startDate: string;
  endDate: string;
  weekNumber: number;
}

export function WeeklyCompetitionBanner() {
  const [isOpen, setIsOpen] = useState(false);

  const { data: weekInfo } = useQuery<WeekInfo>({
    queryKey: ["/api/leaderboards/week-info"],
    refetchInterval: 60000, // Refresh every minute
  });

  if (!weekInfo) return null;

  const startDate = new Date(weekInfo.startDate);
  const endDate = new Date(weekInfo.endDate);
  const now = new Date();
  const timeUntilEnd = endDate.getTime() - now.getTime();
  const daysLeft = Math.ceil(timeUntilEnd / (1000 * 60 * 60 * 24));

  const formatDate = (date: Date) => {
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <button
          className="w-full bg-primary/10 border border-primary/30 p-4 hover-elevate active-elevate-2 transition-all"
          data-testid="button-weekly-competition"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Trophy className="h-5 w-5 text-primary" />
              <div className="text-left">
                <div className="font-mono font-bold text-primary text-sm">
                  WEEKLY COMPETITION - WIN $500
                </div>
                <div className="font-mono text-xs text-muted-foreground">
                  {formatDate(startDate)} - {formatDate(endDate)} • {daysLeft} day{daysLeft !== 1 ? 's' : ''} left
                </div>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-primary" />
          </div>
        </button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-lg font-mono">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-2xl">
            <Trophy className="h-6 w-6 text-primary" />
            Weekly Competition
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          {/* Prize Amount */}
          <div className="bg-primary/10 border border-primary/30 p-6 text-center">
            <div className="text-sm text-muted-foreground mb-2">TOP PRIZE</div>
            <div className="text-5xl font-bold text-primary">$500</div>
            <div className="text-xs text-muted-foreground mt-2">USD Cash Prize</div>
          </div>

          {/* Competition Dates */}
          <div className="space-y-3">
            <div className="flex items-center gap-3 text-sm">
              <Calendar className="h-4 w-4 text-muted-foreground" />
              <div>
                <span className="text-muted-foreground">Competition Week:</span>{" "}
                <span className="font-bold">
                  {formatDate(startDate)} - {formatDate(endDate)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3 text-sm">
              <Clock className="h-4 w-4 text-muted-foreground" />
              <div>
                <span className="text-muted-foreground">Time Remaining:</span>{" "}
                <span className="font-bold">
                  {formatDistanceToNow(endDate, { addSuffix: true })}
                </span>
              </div>
            </div>
          </div>

          {/* Rules */}
          <div className="border-t border-border pt-4">
            <div className="text-sm font-bold mb-3">Competition Rules:</div>
            <ul className="text-sm text-muted-foreground space-y-2">
              <li>• Make predictions on NBA & EPL matches</li>
              <li>• Earn stars for correct predictions</li>
              <li>• Build streaks for bonus stars (3-streak = +1 bonus)</li>
              <li>• Gold picks earn 5× stars (revealed daily at 6pm UTC)</li>
              <li>• Top user by Sunday 11:59 PM UTC wins $500</li>
              <li>• Must have verified email to be eligible</li>
            </ul>
          </div>

          {/* CTA */}
          <div className="flex gap-3">
            <Link href="/leaderboards" className="flex-1">
              <Button
                variant="default"
                className="w-full"
                onClick={() => setIsOpen(false)}
                data-testid="button-view-leaderboard"
              >
                View Leaderboard
              </Button>
            </Link>
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => setIsOpen(false)}
              data-testid="button-close-modal"
            >
              Close
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
