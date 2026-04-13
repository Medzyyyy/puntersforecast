import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { Calendar, Star, Flame, Trophy, CheckCircle2, Circle, Clock } from "lucide-react";

interface DailyActivity {
  day: string;
  dayIndex: number;
  isActive: boolean;
  isToday: boolean;
  isFuture: boolean;
}

interface WeeklyActivityData {
  weekStart: string;
  weekEnd: string;
  dailyActivity: DailyActivity[];
  activityStreak: number;
  bestActivityStreak: number;
  totalActiveDays: number;
  bonusStarsEarned: number;
  maxPossibleStars: number;
}

interface WeeklyProgressModalProps {
  trigger?: React.ReactNode;
}

export function WeeklyProgressModal({ trigger }: WeeklyProgressModalProps) {
  const { data: activity, isLoading } = useQuery<WeeklyActivityData>({
    queryKey: ['/api/user/weekly-activity'],
  });

  return (
    <Dialog>
      <DialogTrigger asChild>
        {trigger || (
          <Button variant="outline" size="sm" className="gap-2" data-testid="button-weekly-progress">
            <Flame className="w-4 h-4" />
            {activity?.activityStreak ?? 0} day streak
          </Button>
        )}
      </DialogTrigger>
      <DialogContent
        className="max-w-md border-2 border-primary/30 bg-background"
        data-testid="modal-weekly-progress"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3 text-xl font-mono">
            <Flame className="w-6 h-6 text-orange-500" />
            <span>PREDICTION STREAK</span>
          </DialogTitle>
        </DialogHeader>

        {isLoading ? (
          <div className="py-8 text-center font-mono text-muted-foreground">Loading...</div>
        ) : activity ? (
          <div className="space-y-6 font-mono">

            {/* Hero streak number */}
            <div className="flex flex-col items-center py-4 gap-1">
              <Flame className="w-12 h-12 text-orange-500" />
              <div className="text-6xl font-bold" data-testid="text-activity-streak">
                {activity.activityStreak}
              </div>
              <div className="text-muted-foreground text-sm uppercase tracking-widest">
                Day Streak
              </div>
              {activity.activityStreak > 0 && (
                <div className="text-xs text-orange-500 mt-1">
                  {activity.activityStreak === 1
                    ? "Great start — come back tomorrow to keep it going!"
                    : `${activity.activityStreak} consecutive days predicting!`}
                </div>
              )}
              {activity.activityStreak === 0 && (
                <div className="text-xs text-muted-foreground mt-1">
                  Make a prediction today to start your streak!
                </div>
              )}
            </div>

            {/* Best streak */}
            <div className="flex items-center justify-between px-4 py-3 border border-border bg-card/50">
              <div className="flex items-center gap-2 text-muted-foreground text-sm">
                <Trophy className="w-4 h-4 text-yellow-500" />
                Best Streak
              </div>
              <div className="font-bold text-lg" data-testid="text-best-activity-streak">
                {activity.bestActivityStreak} <span className="text-sm text-muted-foreground font-normal">days</span>
              </div>
            </div>

            {/* This week's daily activity grid */}
            <div className="space-y-3">
              <div className="text-xs text-muted-foreground uppercase tracking-wide">
                This Week (Mon – Sun)
              </div>
              <div className="grid grid-cols-7 gap-2">
                {activity.dailyActivity.map((day) => (
                  <div
                    key={day.dayIndex}
                    className={`flex flex-col items-center p-2 border ${
                      day.isToday
                        ? 'border-primary bg-primary/10'
                        : day.isActive
                          ? 'border-orange-500/50 bg-orange-500/10'
                          : day.isFuture
                            ? 'border-border/30 bg-muted/20'
                            : 'border-border/50 bg-muted/10'
                    }`}
                    data-testid={`day-${day.day.toLowerCase()}`}
                  >
                    <span className={`text-xs font-bold ${
                      day.isToday ? 'text-primary' : 'text-muted-foreground'
                    }`}>
                      {day.day}
                    </span>
                    <div className="mt-1">
                      {day.isActive ? (
                        <Flame className="w-5 h-5 text-orange-500" />
                      ) : day.isFuture ? (
                        <Clock className="w-5 h-5 text-muted-foreground/50" />
                      ) : (
                        <Circle className="w-5 h-5 text-muted-foreground/30" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Weekly bonus stars */}
            <div className="p-4 border-2 border-yellow-500/30 bg-yellow-500/5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Star className="w-5 h-5 text-yellow-500" />
                  <span className="font-bold">Weekly Bonus Stars</span>
                </div>
                <div className="text-xl font-bold text-yellow-500" data-testid="text-bonus-stars">
                  +{activity.bonusStarsEarned}
                </div>
              </div>
              <div className="flex items-center gap-2 mt-2">
                <div className="flex-1 bg-muted/30 h-2 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-yellow-500 transition-all"
                    style={{ width: `${(activity.totalActiveDays / 7) * 100}%` }}
                  />
                </div>
                <span className="text-xs text-muted-foreground">
                  {activity.totalActiveDays}/7 days
                </span>
              </div>
              <div className="text-xs text-muted-foreground mt-2">
                Earn +1 bonus star for each day you make a prediction this week.
              </div>
            </div>

            <div className="text-xs text-muted-foreground text-center">
              Your streak resets if you miss a day — keep it alive!
            </div>
          </div>
        ) : (
          <div className="py-8 text-center font-mono text-muted-foreground">
            Unable to load activity data
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
