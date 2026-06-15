import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePageMeta } from "@/hooks/usePageMeta";
import { Link } from "wouter";
import { Target, TrendingUp, BarChart2, ExternalLink, ArrowUp, ArrowDown, Minus } from "lucide-react";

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

interface SportEvolutionData {
  sports: Record<string, MonthlyEntry[]>;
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

/** Compare last 3 months vs previous 3 months to determine trend direction */
function getTrend(rows: MonthlyEntry[]): "up" | "down" | "flat" {
  if (rows.length < 2) return "flat";
  const recent  = rows.slice(-3);
  const prior   = rows.slice(-6, -3);
  if (prior.length === 0) return "flat";
  const avgRecent = recent.reduce((s, r) => s + r.accuracyPct, 0) / recent.length;
  const avgPrior  = prior.reduce((s, r) => s + r.accuracyPct, 0) / prior.length;
  const diff = avgRecent - avgPrior;
  if (diff > 2) return "up";
  if (diff < -2) return "down";
  return "flat";
}

export default function Machine() {
  usePageMeta(
    "Machine Record — PuntersForecast",
    "The Machine's full prediction history. Month-by-month accuracy, by-sport breakdown, and baseline comparisons. Every result is public.",
    "/machine"
  );

  const [selectedSport, setSelectedSport] = useState<string>("NBA");

  const { data: stats, isLoading: statsLoading } = useQuery<MachineStats>({
    queryKey: ["/api/machine/stats"],
  });

  const { data: bySportData, isLoading: sportLoading } = useQuery<{ bySport: BySportEntry[] }>({
    queryKey: ["/api/machine/stats/by-sport"],
  });

  const { data: evolution, isLoading: evolutionLoading } = useQuery<EvolutionData>({
    queryKey: ["/api/machine/evolution"],
  });

  const { data: sportEvolution, isLoading: sportEvolutionLoading } = useQuery<SportEvolutionData>({
    queryKey: ["/api/machine/evolution/by-sport"],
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

  const monthly   = evolution?.monthly ?? [];
  const last12    = monthly.slice(-12);

  // Per-sport trend data
  const allSportRows = sportEvolution?.sports ?? {};
  const availableSports = SPORT_ORDER.filter(s => (allSportRows[s]?.length ?? 0) > 0);
  const activeSport = availableSports.includes(selectedSport) ? selectedSport : (availableSports[0] ?? "NBA");
  const sportRows = (allSportRows[activeSport] ?? []).slice(-12);
  const trend = getTrend(allSportRows[activeSport] ?? []);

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

      {/* ── MACHINE EVOLUTION (all sports combined) ───── */}
      <div className="border-2 border-border" data-testid="panel-evolution">
        <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
          <BarChart2 className="w-3 h-3 text-muted-foreground" />
          <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">
            MACHINE EVOLUTION
          </span>
          <span className="ml-auto font-mono text-[9px] text-muted-foreground/40">ALL SPORTS · LAST 12 MONTHS</span>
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
                  <div key={row.month} className="px-4 py-2.5 flex items-center gap-3" data-testid={`evolution-row-${row.month}`}>
                    <span className="font-mono text-[10px] text-muted-foreground w-20 shrink-0">{row.monthLabel}</span>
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

      {/* ── PER-SPORT TREND ───────────────────────────── */}
      <div className="border-2 border-border" data-testid="panel-sport-trend">
        <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2 flex-wrap">
          <TrendingUp className="w-3 h-3 text-muted-foreground shrink-0" />
          <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">
            LEARNING BY SPORT
          </span>
          {!sportEvolutionLoading && trend === "up" && (
            <span className="ml-auto flex items-center gap-1 font-mono text-[9px] text-green-500 dark:text-green-400">
              <ArrowUp className="w-3 h-3" /> IMPROVING
            </span>
          )}
          {!sportEvolutionLoading && trend === "down" && (
            <span className="ml-auto flex items-center gap-1 font-mono text-[9px] text-red-500 dark:text-red-400">
              <ArrowDown className="w-3 h-3" /> DECLINING
            </span>
          )}
          {!sportEvolutionLoading && trend === "flat" && (
            <span className="ml-auto flex items-center gap-1 font-mono text-[9px] text-muted-foreground">
              <Minus className="w-3 h-3" /> STABLE
            </span>
          )}
        </div>

        {/* Sport selector tabs */}
        <div className="flex border-b border-border overflow-x-auto">
          {(availableSports.length > 0 ? availableSports : SPORT_ORDER).map((sport) => (
            <button
              key={sport}
              onClick={() => setSelectedSport(sport)}
              data-testid={`sport-tab-${sport}`}
              className={`font-mono text-[9px] tracking-widest px-4 py-2.5 border-r border-border shrink-0 transition-colors ${
                activeSport === sport
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {sport}
            </button>
          ))}
        </div>

        {sportEvolutionLoading ? (
          <div className="divide-y divide-border">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="px-4 py-3 flex items-center gap-4 animate-pulse">
                <div className="h-3 w-20 bg-muted" />
                <div className="flex-1 h-1 bg-muted" />
                <div className="h-3 w-16 bg-muted" />
              </div>
            ))}
          </div>
        ) : sportRows.length === 0 ? (
          <div className="px-4 py-8 text-center font-mono text-xs text-muted-foreground">
            No graded results for {activeSport} yet.
          </div>
        ) : (
          <>
            <div className="px-4 py-2 flex items-center gap-4">
              <BaselineDot label="Coin flip" pct={coinFlip} />
              <BaselineDot label="Home team" pct={homeTeam} />
            </div>
            <div className="divide-y divide-border">
              {sportRows.map((row, idx) => {
                const prev = sportRows[idx - 1];
                const delta = prev ? row.accuracyPct - prev.accuracyPct : null;
                const l = row.totalGraded - row.totalCorrect;
                const pctColor =
                  row.accuracyPct >= 60 ? "text-green-500 dark:text-green-400" :
                  row.accuracyPct >= homeTeam ? "text-amber-500 dark:text-amber-400" :
                  "text-muted-foreground";
                return (
                  <div key={row.month} className="px-4 py-2.5 flex items-center gap-3" data-testid={`sport-row-${activeSport}-${row.month}`}>
                    <span className="font-mono text-[10px] text-muted-foreground w-20 shrink-0">{row.monthLabel}</span>
                    <AccuracyBar pct={row.accuracyPct} baseline={homeTeam} />
                    <span className={`font-mono font-bold text-sm tabular-nums shrink-0 w-14 text-right ${pctColor}`}>
                      {row.accuracyPct}%
                    </span>
                    <span className="font-mono text-[9px] text-muted-foreground/50 tabular-nums shrink-0 w-14 text-right hidden sm:block">
                      {row.totalCorrect}W–{l}L
                    </span>
                    {delta !== null ? (
                      <span className={`font-mono text-[9px] tabular-nums shrink-0 w-10 text-right flex items-center justify-end gap-0.5 ${
                        delta > 0 ? "text-green-500/80" : delta < 0 ? "text-red-500/80" : "text-muted-foreground/40"
                      }`}>
                        {delta > 0 ? <ArrowUp className="w-2.5 h-2.5" /> : delta < 0 ? <ArrowDown className="w-2.5 h-2.5" /> : <Minus className="w-2.5 h-2.5" />}
                        {Math.abs(delta).toFixed(1)}
                      </span>
                    ) : (
                      <span className="w-10 shrink-0 hidden sm:block" />
                    )}
                  </div>
                );
              })}
            </div>
            {/* Trend summary */}
            {sportRows.length >= 2 && (() => {
              const first3 = sportRows.slice(0, 3);
              const last3  = sportRows.slice(-3);
              const avgFirst = first3.reduce((s, r) => s + r.accuracyPct, 0) / first3.length;
              const avgLast  = last3.reduce((s, r) => s + r.accuracyPct, 0) / last3.length;
              const overallDelta = avgLast - avgFirst;
              return (
                <div className="px-4 py-3 border-t border-border bg-muted/20 flex items-center gap-2">
                  <span className="font-mono text-[9px] text-muted-foreground">
                    {activeSport} — first 3 months avg:
                  </span>
                  <span className="font-mono text-[9px] tabular-nums font-bold">{avgFirst.toFixed(1)}%</span>
                  <span className="font-mono text-[9px] text-muted-foreground">→ recent 3 months avg:</span>
                  <span className="font-mono text-[9px] tabular-nums font-bold">{avgLast.toFixed(1)}%</span>
                  <span className={`font-mono text-[9px] tabular-nums font-bold ml-auto ${overallDelta >= 0 ? 'text-green-500 dark:text-green-400' : 'text-red-500 dark:text-red-400'}`}>
                    {overallDelta >= 0 ? '+' : ''}{overallDelta.toFixed(1)}%
                  </span>
                </div>
              );
            })()}
          </>
        )}
      </div>

      {/* ── BY SPORT (all-time totals) ─────────────────── */}
      <div className="border-2 border-border" data-testid="panel-by-sport">
        <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
          <BarChart2 className="w-3 h-3 text-muted-foreground" />
          <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">
            ALL-TIME BY SPORT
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
              const sportTrend = getTrend(allSportRows[s.league] ?? []);
              return (
                <div
                  key={s.league}
                  className="px-4 py-3 flex items-center gap-3 cursor-pointer hover-elevate"
                  onClick={() => setSelectedSport(s.league)}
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
                  <span className="ml-auto shrink-0">
                    {sportTrend === "up"   && <ArrowUp   className="w-3 h-3 text-green-500/70" />}
                    {sportTrend === "down" && <ArrowDown className="w-3 h-3 text-red-500/70" />}
                    {sportTrend === "flat" && <Minus     className="w-3 h-3 text-muted-foreground/30" />}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="px-4 py-3 border-t border-border bg-muted/20 flex flex-wrap gap-4">
          <BaselineDot label="Coin flip" pct={coinFlip} />
          <BaselineDot label="Home team always" pct={homeTeam} />
          <span className="font-mono text-[9px] text-muted-foreground ml-auto">↑↓ = trend vs prior 3 months · tap row to drill in</span>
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
