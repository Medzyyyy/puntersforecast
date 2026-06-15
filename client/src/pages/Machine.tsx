import { useQuery } from "@tanstack/react-query";
import { usePageMeta } from "@/hooks/usePageMeta";
import { Link } from "wouter";
import { Target, TrendingUp, BarChart2, ExternalLink } from "lucide-react";

interface MachineStats {
  currentStreak: number;
  bestStreak: number;
  totalCorrect: number;
  totalGraded: number;
}

interface BySportEntry {
  league: string;
  totalCorrect: number;
  totalGraded: number;
}

interface MonthlyEntry {
  month: string;
  monthLabel: string;
  totalGraded: number;
  totalCorrect: number;
  accuracyPct: number;
}

interface EvolutionData {
  monthly: MonthlyEntry[];
  baselines: { coinFlip: number; homeTeam: number };
}

const SPORT_ORDER = ["NBA", "EPL", "AFL", "NFL", "MLB", "NHL", "NRL"];

function AccuracyBar({ pct, baseline }: { pct: number; baseline: number }) {
  const color =
    pct >= 60 ? "bg-green-500" :
    pct >= baseline ? "bg-amber-500" :
    "bg-muted-foreground/40";
  return (
    <div className="flex items-center gap-2 flex-1 min-w-0">
      <div className="flex-1 h-1 bg-muted overflow-hidden">
        <div className={`h-full ${color}`} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
    </div>
  );
}

function BaselineDot({ label, pct }: { label: string; pct: number }) {
  return (
    <div className="flex items-center gap-1.5">
      <div className="w-2 h-2 rounded-full bg-muted-foreground/40 shrink-0" />
      <span className="font-mono text-[9px] text-muted-foreground">{label}</span>
      <span className="font-mono text-[9px] text-muted-foreground tabular-nums">{pct}%</span>
    </div>
  );
}

export default function Machine() {
  usePageMeta(
    "Machine Record — PuntersForecast",
    "The Machine's full prediction history. Month-by-month accuracy, by-sport breakdown, and baseline comparisons. Every result is public.",
    "/machine"
  );

  const { data: stats, isLoading: statsLoading } = useQuery<MachineStats>({
    queryKey: ["/api/machine/stats"],
  });

  const { data: bySportData, isLoading: sportLoading } = useQuery<{ bySport: BySportEntry[] }>({
    queryKey: ["/api/machine/stats/by-sport"],
  });

  const { data: evolution, isLoading: evolutionLoading } = useQuery<EvolutionData>({
    queryKey: ["/api/machine/evolution"],
  });

  const wins   = stats?.totalCorrect ?? null;
  const losses = stats && wins !== null ? stats.totalGraded - wins : null;
  const overallPct = stats && stats.totalGraded > 0
    ? Math.round((stats.totalCorrect / stats.totalGraded) * 1000) / 10
    : null;

  const coinFlip = evolution?.baselines.coinFlip ?? 50.0;
  const homeTeam = evolution?.baselines.homeTeam ?? 51.1;

  const sports = bySportData?.bySport
    ? [...bySportData.bySport].sort(
        (a, b) => SPORT_ORDER.indexOf(a.league) - SPORT_ORDER.indexOf(b.league)
      )
    : [];

  const monthly = evolution?.monthly ?? [];
  const last12 = monthly.slice(-12);

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-4">

      {/* ── HEADER ────────────────────────────────────── */}
      <div className="space-y-1">
        <span className="font-mono text-[9px] tracking-[0.3em] text-muted-foreground">
          PUNTERSFORECAST · PERFORMANCE AUDIT
        </span>
        <h1 className="font-mono font-black text-3xl tracking-widest" data-testid="text-machine-page-title">
          MACHINE RECORD
        </h1>
        <p className="font-mono text-xs text-muted-foreground">
          Most prediction sites hide their misses. The Machine publishes everything.
        </p>
      </div>

      {/* ── OVERALL RECORD ────────────────────────────── */}
      <div className="border-2 border-border" data-testid="panel-overall-record">
        <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
          <Target className="w-3 h-3 text-muted-foreground" />
          <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">
            ALL-TIME RECORD
          </span>
        </div>
        {statsLoading ? (
          <div className="px-4 py-8 animate-pulse">
            <div className="h-10 w-48 bg-muted" />
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4">
            <div className="px-4 py-5 border-r border-b sm:border-b-0 border-border sm:col-span-2">
              <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">RECORD</div>
              <div className="font-mono font-black text-3xl tabular-nums leading-none" data-testid="text-overall-record">
                {wins !== null && losses !== null ? (
                  <>
                    <span className="text-green-500 dark:text-green-400">{wins.toLocaleString()}W</span>
                    <span className="text-muted-foreground font-normal mx-2">—</span>
                    <span>{losses.toLocaleString()}L</span>
                  </>
                ) : <span className="text-muted-foreground/30 text-lg">—</span>}
              </div>
              {overallPct !== null && (
                <div className="font-mono text-xs text-muted-foreground mt-1 tabular-nums">
                  {overallPct}% overall
                </div>
              )}
            </div>

            <div className="px-4 py-5 border-b sm:border-b-0 sm:border-r border-border">
              <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">vs COIN FLIP</div>
              <div className={`font-mono font-black text-2xl tabular-nums leading-none ${overallPct !== null && overallPct > coinFlip ? 'text-green-500 dark:text-green-400' : 'text-muted-foreground'}`}>
                {overallPct !== null ? (
                  <>{overallPct > coinFlip ? '+' : ''}{(overallPct - coinFlip).toFixed(1)}%</>
                ) : '—'}
              </div>
              <div className="font-mono text-[9px] text-muted-foreground mt-1">Baseline: {coinFlip}%</div>
            </div>

            <div className="px-4 py-5">
              <div className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground mb-2">vs HOME TEAM</div>
              <div className={`font-mono font-black text-2xl tabular-nums leading-none ${overallPct !== null && overallPct > homeTeam ? 'text-green-500 dark:text-green-400' : 'text-muted-foreground'}`}>
                {overallPct !== null ? (
                  <>{overallPct > homeTeam ? '+' : ''}{(overallPct - homeTeam).toFixed(1)}%</>
                ) : '—'}
              </div>
              <div className="font-mono text-[9px] text-muted-foreground mt-1">Baseline: {homeTeam}%</div>
            </div>
          </div>
        )}
      </div>

      {/* ── MACHINE EVOLUTION ─────────────────────────── */}
      <div className="border-2 border-border" data-testid="panel-evolution">
        <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
          <BarChart2 className="w-3 h-3 text-muted-foreground" />
          <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">
            MACHINE EVOLUTION
          </span>
          <span className="ml-auto font-mono text-[9px] text-muted-foreground/40">LAST 12 MONTHS</span>
        </div>

        {evolutionLoading ? (
          <div className="divide-y divide-border">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="px-4 py-3 flex items-center gap-4 animate-pulse">
                <div className="h-3 w-20 bg-muted" />
                <div className="flex-1 h-1 bg-muted" />
                <div className="h-3 w-16 bg-muted" />
              </div>
            ))}
          </div>
        ) : last12.length === 0 ? (
          <div className="px-4 py-8 text-center font-mono text-xs text-muted-foreground">
            No monthly data yet — check back once the season is underway.
          </div>
        ) : (
          <>
            <div className="px-4 py-2 flex items-center gap-4">
              <BaselineDot label="Coin flip" pct={coinFlip} />
              <BaselineDot label="Home team" pct={homeTeam} />
            </div>
            <div className="divide-y divide-border">
              {last12.map((row) => {
                const l = row.totalGraded - row.totalCorrect;
                const pctColor =
                  row.accuracyPct >= 60 ? "text-green-500 dark:text-green-400" :
                  row.accuracyPct >= homeTeam ? "text-amber-500 dark:text-amber-400" :
                  "text-muted-foreground";
                return (
                  <div
                    key={row.month}
                    className="px-4 py-2.5 flex items-center gap-3"
                    data-testid={`evolution-row-${row.month}`}
                  >
                    <span className="font-mono text-[10px] text-muted-foreground w-20 shrink-0">
                      {row.monthLabel}
                    </span>
                    <AccuracyBar pct={row.accuracyPct} baseline={homeTeam} />
                    <span className={`font-mono font-bold text-sm tabular-nums shrink-0 w-16 text-right ${pctColor}`}>
                      {row.accuracyPct}%
                    </span>
                    <span className="font-mono text-[9px] text-muted-foreground/50 tabular-nums shrink-0 w-16 text-right hidden sm:block">
                      {row.totalCorrect}W–{l}L
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* ── BY SPORT ──────────────────────────────────── */}
      <div className="border-2 border-border" data-testid="panel-by-sport">
        <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
          <TrendingUp className="w-3 h-3 text-muted-foreground" />
          <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">
            BY SPORT
          </span>
        </div>

        {sportLoading ? (
          <div className="divide-y divide-border">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="px-4 py-3 animate-pulse flex gap-4">
                <div className="h-3 w-10 bg-muted" />
                <div className="flex-1 h-1 bg-muted mt-1" />
                <div className="h-3 w-20 bg-muted" />
              </div>
            ))}
          </div>
        ) : (
          <div className="divide-y divide-border">
            {sports.map((s) => {
              const pct = s.totalGraded > 0
                ? Math.round((s.totalCorrect / s.totalGraded) * 1000) / 10
                : 0;
              const l = s.totalGraded - s.totalCorrect;
              const vsHome = pct - homeTeam;
              const pctColor =
                pct >= 60 ? "text-green-500 dark:text-green-400" :
                pct >= homeTeam ? "text-amber-500 dark:text-amber-400" :
                "text-muted-foreground";
              return (
                <div
                  key={s.league}
                  className="px-4 py-3 flex items-center gap-3"
                  data-testid={`sport-row-${s.league}`}
                >
                  <span className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground w-8 shrink-0">
                    {s.league}
                  </span>
                  <AccuracyBar pct={pct} baseline={homeTeam} />
                  <span className={`font-mono font-bold text-sm tabular-nums shrink-0 ${pctColor}`}>
                    {pct}%
                  </span>
                  <span className="font-mono text-[9px] text-muted-foreground/50 tabular-nums shrink-0 hidden sm:block">
                    {s.totalCorrect}W–{l}L
                  </span>
                  <span className={`font-mono text-[9px] tabular-nums shrink-0 hidden sm:block ${vsHome >= 0 ? 'text-green-500/70' : 'text-red-500/70'}`}>
                    {vsHome >= 0 ? '+' : ''}{vsHome.toFixed(1)}%
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="px-4 py-3 border-t border-border bg-muted/20 flex flex-wrap gap-4">
          <BaselineDot label="Coin flip" pct={coinFlip} />
          <BaselineDot label="Home team always" pct={homeTeam} />
        </div>
      </div>

      {/* ── CALIBRATION LINK ──────────────────────────── */}
      <div className="border border-border px-4 py-4 flex items-center justify-between gap-3" data-testid="panel-calibration-link">
        <div className="space-y-1">
          <div className="font-mono text-xs font-bold">CALIBRATION DATA</div>
          <p className="font-mono text-[10px] text-muted-foreground leading-relaxed">
            When the model says 70% — does it actually win 70% of the time?
            See the full reliability curves.
          </p>
        </div>
        <Link href="/calibration">
          <button
            className="font-mono text-[10px] tracking-wider text-muted-foreground border border-border px-3 py-2 hover-elevate whitespace-nowrap flex items-center gap-1.5"
            data-testid="button-calibration-link"
          >
            VIEW →
            <ExternalLink className="w-3 h-3" />
          </button>
        </Link>
      </div>

    </div>
  );
}
