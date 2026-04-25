import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { TrendingUp, Flame } from "lucide-react";

interface MachineStats {
  currentStreak: number;
  bestStreak: number;
  totalCorrect: number;
  totalGraded: number;
}

interface AccuracySummary {
  recent7Days: { totalGraded: number; totalCorrect: number; accuracy: number };
  overall: { totalGraded: number; totalCorrect: number; accuracy: number };
  clv?: {
    overall: { graded: number; beatClosePct: number; meanClv: number } | null;
    recent7Days: { graded: number; beatClosePct: number; meanClv: number } | null;
  };
}

const HIDDEN_PATHS = [
  "/",
  "/verify-email",
  "/forgot-password",
  "/signup",
];

export function TrackRecordStrip() {
  const [location] = useLocation();
  const isHidden =
    HIDDEN_PATHS.some(p => location === p || location.startsWith("/reset-password/"));

  const { data: stats } = useQuery<MachineStats>({
    queryKey: ["/api/machine/stats"],
    staleTime: 60_000,
    enabled: !isHidden,
  });

  const { data: accuracy } = useQuery<AccuracySummary>({
    queryKey: ["/api/accuracy"],
    staleTime: 5 * 60_000,
    enabled: !isHidden,
  });

  if (isHidden) return null;
  if (!stats || !accuracy) {
    return (
      <div className="bg-muted/40 border-b border-border h-7" data-testid="strip-track-record-loading" />
    );
  }

  const recent = accuracy.recent7Days;
  const recentColor =
    recent.accuracy >= 55 ? "text-green-500" :
    recent.accuracy < 50 ? "text-red-500" : "text-foreground";

  const clvRecent = accuracy.clv?.recent7Days ?? null;
  const showClv = clvRecent != null && clvRecent.graded >= 10;
  const clvColor = clvRecent
    ? clvRecent.beatClosePct >= 55 ? "text-green-500"
      : clvRecent.beatClosePct < 50 ? "text-red-500"
      : "text-foreground"
    : "text-foreground";

  return (
    <Link href="/track-record">
      <div
        className="bg-muted/40 border-b border-border hover:bg-muted/60 transition-colors cursor-pointer"
        data-testid="strip-track-record"
      >
        <div className="max-w-7xl mx-auto px-4 py-1.5 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 sm:gap-5 font-mono text-[10px] sm:text-[11px] flex-wrap">
            <span className="text-muted-foreground tracking-widest hidden sm:inline">MACHINE</span>
            <span className="flex items-center gap-1.5">
              <TrendingUp className="w-3 h-3 text-muted-foreground" />
              <span className="text-muted-foreground">7D</span>
              <span className={`font-bold tabular-nums ${recentColor}`} data-testid="strip-recent-accuracy">
                {recent.accuracy}%
              </span>
              <span className="text-muted-foreground/60 tabular-nums hidden sm:inline">
                ({recent.totalCorrect}/{recent.totalGraded})
              </span>
            </span>
            <span className="flex items-center gap-1.5">
              <Flame className={`w-3 h-3 ${stats.currentStreak >= 3 ? "text-orange-500" : "text-muted-foreground"}`} />
              <span className="text-muted-foreground">STREAK</span>
              <span className={`font-bold tabular-nums ${stats.currentStreak > 0 ? "text-green-500" : ""}`} data-testid="strip-current-streak">
                {stats.currentStreak}W
              </span>
            </span>
            {showClv && clvRecent && (
              <span className="flex items-center gap-1.5" data-testid="strip-beat-close">
                <span className="text-muted-foreground tracking-widest sm:hidden">CLV</span>
                <span className="text-muted-foreground tracking-widest hidden sm:inline">7D BEAT CLOSE</span>
                <span className={`font-bold tabular-nums ${clvColor}`} data-testid="strip-beat-close-pct">
                  {clvRecent.beatClosePct}%
                </span>
                <span className="text-muted-foreground/60 tabular-nums hidden md:inline">
                  ({clvRecent.graded})
                </span>
              </span>
            )}
            <span className="hidden md:flex items-center gap-1.5">
              <span className="text-muted-foreground">ALL-TIME</span>
              <span className="font-bold tabular-nums" data-testid="strip-overall-accuracy">
                {accuracy.overall.accuracy}%
              </span>
              <span className="text-muted-foreground/60 tabular-nums">
                ({accuracy.overall.totalGraded.toLocaleString()} picks)
              </span>
            </span>
          </div>
          <span className="font-mono text-[10px] text-muted-foreground hidden sm:inline">
            View track record →
          </span>
        </div>
      </div>
    </Link>
  );
}
