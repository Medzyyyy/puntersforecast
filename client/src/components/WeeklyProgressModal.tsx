import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { Calendar, Star, Flame, TrendingUp, CheckCircle2, Circle, Clock } from "lucide-react";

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
  currentStreak: number;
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
            <Calendar className="w-4 h-4" />
            Weekly Progress
          </Button>
        )}
      </DialogTrigger>
      <DialogContent 
        className="max-w-md border-2 border-primary/30 bg-background"
        data-testid="modal-weekly-progress"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3 text-xl font-mono">
            <Calendar className="w-6 h-6 text-primary" />
            <span>WEEKLY ACTIVITY</span>
          </DialogTitle>
        </DialogHeader>

        {isLoading ? (
          <div className="py-8 text-center font-mono text-muted-foreground">
            Loading...
          </div>
        ) : activity ? (
          <div className="space-y-6 font-mono">
            {/* Daily Activity Grid */}
            <div className="space-y-3">
              <div className="text-xs text-muted-foreground uppercase tracking-wide">
                This Week (Mon-Sun)
              </div>
              <div className="grid grid-cols-7 gap-2">
                {activity.dailyActivity.map((day) => (
                  <div 
                    key={day.dayIndex}
                    className={`flex flex-col items-center p-2 border ${
                      day.isToday 
                        ? 'border-primary bg-primary/10' 
                        : day.isActive 
                          ? 'border-green-500/50 bg-green-500/10' 
                          : day.isFuture
                            ? 'border-border/30 bg-muted/20'
                            : 'border-red-500/30 bg-red-500/5'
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
                        <CheckCircle2 className="w-5 h-5 text-green-500" />
                      ) : day.isFuture ? (
                        <Clock className="w-5 h-5 text-muted-foreground/50" />
                      ) : (
                        <Circle className="w-5 h-5 text-red-500/50" />
                      )}
                    </div>
                    {day.isActive && (
                      <Star className="w-3 h-3 text-yellow-500 mt-1" />
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 gap-4">
              <div className="p-3 border border-border bg-card/50">
                <div className="flex items-center gap-2 text-muted-foreground text-xs mb-1">
                  <Flame className="w-4 h-4 text-orange-500" />
                  Current Streak
                </div>
                <div className="text-2xl font-bold">
                  {activity.currentStreak} <span className="text-sm text-muted-foreground">days</span>
                </div>
              </div>
              <div className="p-3 border border-border bg-card/50">
                <div className="flex items-center gap-2 text-muted-foreground text-xs mb-1">
                  <TrendingUp className="w-4 h-4 text-green-500" />
                  Active Days
                </div>
                <div className="text-2xl font-bold">
                  {activity.totalActiveDays} <span className="text-sm text-muted-foreground">/ 7</span>
                </div>
              </div>
            </div>

            {/* Bonus Stars Earned */}
            <div className="p-4 border-2 border-yellow-500/30 bg-yellow-500/5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Star className="w-5 h-5 text-yellow-500" />
                  <span className="font-bold">Bonus Stars Earned</span>
                </div>
                <div className="text-xl font-bold text-yellow-500">
                  +{activity.bonusStarsEarned}
                </div>
              </div>
              <div className="text-xs text-muted-foreground mt-2">
                Earn +1 bonus star for each day you make a prediction!
              </div>
            </div>

            {/* Tip */}
            <div className="text-xs text-muted-foreground text-center">
              Make at least one prediction daily to maximize your weekly bonus!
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
