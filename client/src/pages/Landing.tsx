import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { Target, TrendingUp, Trophy } from "lucide-react";
import { useAuthModal } from "@/contexts/AuthModalContext";

interface MachineStats {
  currentStreak: number;
  bestStreak: number;
  totalCorrect: number;
  totalGraded: number;
}

interface BySportEntry {
  league: string;
  currentStreak: number;
  bestStreak: number;
  totalCorrect: number;
  totalGraded: number;
}

const SPORT_ORDER = ["NBA", "EPL", "AFL", "NFL", "MLB"];

export default function Landing() {
  const { showLoginModal } = useAuthModal();
  const { data: stats } = useQuery<MachineStats>({
    queryKey: ["/api/machine/stats"],
  });

  const { data: bySportData } = useQuery<{ bySport: BySportEntry[] }>({
    queryKey: ["/api/machine/stats/by-sport"],
  });

  const overallAccuracy =
    stats && stats.totalGraded > 0
      ? Math.round((stats.totalCorrect / stats.totalGraded) * 100)
      : null;

  const sports = bySportData?.bySport
    ? [...bySportData.bySport].sort(
        (a, b) =>
          SPORT_ORDER.indexOf(a.league) - SPORT_ORDER.indexOf(b.league)
      )
    : [];

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <div className="flex-1 flex flex-col max-w-3xl mx-auto w-full px-6">

        {/* ── HERO ───────────────────────────────────────── */}
        <div className="flex-1 flex flex-col justify-center py-20 gap-6">
          <div>
            <span className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground">
              PUNTERSFORECAST · INTELLIGENCE PLATFORM
            </span>
          </div>

          <h1
            className="font-mono font-black text-6xl sm:text-7xl md:text-8xl leading-none tracking-tight"
            data-testid="text-hero-title"
          >
            THE<br />MACHINE
          </h1>

          <p className="font-mono text-sm sm:text-base text-muted-foreground max-w-md leading-relaxed">
            Daily model forecasts across NBA, EPL, NFL, MLB and AFL.
            Cast your own — agree or disagree. Build streaks. Climb the ranks.
          </p>

          <div className="flex items-center gap-3 flex-wrap">
            <Button size="lg" className="font-mono" data-testid="button-get-started" onClick={showLoginModal}>
              GET STARTED
            </Button>
            <Button size="lg" variant="outline" className="font-mono" data-testid="button-todays-picks" onClick={showLoginModal}>
              TODAY'S FORECASTS
            </Button>
          </div>
        </div>

        {/* ── LIVE STATS ─────────────────────────────────── */}
        <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)] mb-3" data-testid="stats-panel">
          <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
            <Target className="w-3 h-3 text-muted-foreground" />
            <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">
              MODEL PERFORMANCE
            </span>
            <span className="ml-auto font-mono text-[9px] text-muted-foreground/50 tracking-widest">
              LIVE
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4">
            <div className="px-4 py-5 border-r border-b sm:border-b-0 border-border">
              <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">
                WIN RATE
              </div>
              <div
                className={`font-mono font-black text-3xl tabular-nums leading-none ${
                  overallAccuracy !== null && overallAccuracy >= 60
                    ? "text-green-500 dark:text-green-400"
                    : overallAccuracy !== null && overallAccuracy >= 50
                    ? "text-amber-500 dark:text-amber-400"
                    : "text-foreground"
                }`}
                data-testid="text-overall-accuracy"
              >
                {overallAccuracy !== null ? (
                  <>{overallAccuracy}<span className="text-muted-foreground font-normal text-lg ml-0.5">%</span></>
                ) : (
                  <span className="text-muted-foreground/30 text-lg">—</span>
                )}
              </div>
            </div>

            <div className="px-4 py-5 border-b sm:border-b-0 sm:border-r border-border">
              <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">
                PREDICTIONS
              </div>
              <div
                className="font-mono font-black text-3xl tabular-nums leading-none"
                data-testid="text-total-graded"
              >
                {stats ? (
                  stats.totalGraded.toLocaleString()
                ) : (
                  <span className="text-muted-foreground/30 text-lg">—</span>
                )}
              </div>
            </div>

            <div className="px-4 py-5 border-r border-border">
              <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">
                CUR STREAK
              </div>
              <div
                className={`font-mono font-black text-3xl tabular-nums leading-none ${
                  stats && stats.currentStreak >= 8
                    ? "text-red-500 dark:text-red-400"
                    : stats && stats.currentStreak >= 5
                    ? "text-orange-500 dark:text-orange-400"
                    : stats && stats.currentStreak >= 3
                    ? "text-green-500 dark:text-green-400"
                    : "text-foreground"
                }`}
                data-testid="text-current-streak"
              >
                {stats ? (
                  stats.currentStreak
                ) : (
                  <span className="text-muted-foreground/30 text-lg">—</span>
                )}
              </div>
            </div>

            <div className="px-4 py-5">
              <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">
                BEST STREAK
              </div>
              <div
                className="font-mono font-black text-3xl tabular-nums leading-none"
                data-testid="text-best-streak"
              >
                {stats ? (
                  stats.bestStreak
                ) : (
                  <span className="text-muted-foreground/30 text-lg">—</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ── BY SPORT ───────────────────────────────────── */}
        {sports.length > 0 && (
          <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)] mb-3" data-testid="by-sport-panel">
            <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
              <TrendingUp className="w-3 h-3 text-muted-foreground" />
              <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">
                BY SPORT
              </span>
            </div>
            <div className="divide-y divide-border">
              {sports.map((s) => {
                const pct =
                  s.totalGraded > 0
                    ? Math.round((s.totalCorrect / s.totalGraded) * 100)
                    : 0;
                const barColor =
                  pct >= 60
                    ? "bg-green-500"
                    : pct >= 50
                    ? "bg-amber-500"
                    : "bg-muted-foreground/40";
                return (
                  <div
                    key={s.league}
                    className="px-4 py-3 flex items-center gap-4"
                    data-testid={`sport-row-${s.league}`}
                  >
                    <span className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground w-8 shrink-0">
                      {s.league}
                    </span>
                    <div className="flex-1 h-1 bg-muted rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span
                      className={`font-mono font-bold text-sm tabular-nums w-10 text-right shrink-0 ${
                        pct >= 60
                          ? "text-green-500 dark:text-green-400"
                          : pct >= 50
                          ? "text-amber-500 dark:text-amber-400"
                          : "text-muted-foreground"
                      }`}
                    >
                      {pct}%
                    </span>
                    <span className="font-mono text-[9px] text-muted-foreground/40 w-16 text-right shrink-0 tabular-nums">
                      {s.totalGraded} rated
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── HOW IT WORKS ───────────────────────────────── */}
        <div className="border-2 border-yellow-400 dark:border-yellow-300 shadow-[0_0_24px_-6px_rgba(250,204,21,0.55)] dark:shadow-[0_0_28px_-4px_rgba(253,224,71,0.45)] mb-3" data-testid="how-it-works-panel">
          <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
            <Trophy className="w-3 h-3 text-muted-foreground" />
            <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">
              HOW IT WORKS
            </span>
          </div>
          <div className="divide-y divide-border">
            {[
              {
                num: "01",
                title: "DAILY FORECASTS",
                desc: "The model publishes a forecast for every upcoming game. Cast your own — agree or disagree — and your accuracy is tracked alongside it.",
              },
              {
                num: "02",
                title: "RANK UP",
                desc: "Win stars. Build streaks. Progress from Rookie to Oracle through consistent forecast accuracy.",
              },
              {
                num: "03",
                title: "COMPETE",
                desc: "Climb weekly and monthly leaderboards. Build your own forecasting track record alongside the model's.",
              },
            ].map((item) => (
              <div
                key={item.num}
                className="flex items-start gap-5 px-4 py-5"
                data-testid={`how-it-works-${item.num}`}
              >
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground/40 shrink-0 pt-0.5 w-5">
                  {item.num}
                </span>
                <div className="space-y-1">
                  <div className="font-mono font-bold text-xs tracking-wider">{item.title}</div>
                  <p className="font-mono text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── TAGLINE ─────────────────────────────────────── */}
        <div className="border-t border-border py-6">
          <span className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground">
            TERMINAL AESTHETIC · TEXT-FIRST · NO NOISE
          </span>
        </div>

      </div>

      <footer className="border-t border-border px-6 py-5 max-w-3xl mx-auto w-full">
        <p className="font-mono text-[10px] tracking-widest text-muted-foreground">
          PUNTERSFORECAST © 2025
        </p>
      </footer>
    </div>
  );
}
