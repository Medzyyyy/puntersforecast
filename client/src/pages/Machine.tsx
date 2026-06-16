import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePageMeta } from "@/hooks/usePageMeta";
import { Link } from "wouter";
import {
  Target, TrendingUp, BarChart2, ExternalLink, ArrowUp, ArrowDown,
  Minus, ChevronDown, ChevronUp, Info, FlaskConical, AlertTriangle, BookOpen,
} from "lucide-react";

// ── CONSTANTS ────────────────────────────────────────────────────────────────
// The ONLY permitted hardcoded value — a mathematical constant, not a measurement.
const COIN_FLIP = 50.0;

const SPORT_ORDER = ["NBA", "EPL", "AFL", "NFL", "MLB", "NHL", "NRL"];

// STATUS THRESHOLDS — guardrail #8: generated from these constants, never hardcoded per-sport.
// To adjust: change these numbers. Do not add per-sport conditionals.
const ST = { ELITE: 65, STRONG: 60, GOOD: 55, FLOOR: 50 } as const;

// Human-readable factor labels for the model weights panel
const FACTOR_LABELS: Record<string, string> = {
  elo: "ELO RATING",
  teamStats: "TEAM STATS",
  injuries: "INJURIES",
  h2h: "HEAD TO HEAD",
  rest: "REST DAYS",
  home: "HOME ADVANTAGE",
  recentForm: "RECENT FORM",
  offensiveEfficiency: "OFF. EFFICIENCY",
  defensiveEfficiency: "DEF. EFFICIENCY",
  depthScore: "DEPTH SCORE",
  shootingEfficiency: "SHOOTING EFF.",
  rebounding: "REBOUNDING",
  turnoverRate: "TURNOVER RATE",
  clutchPerformance: "CLUTCH PERF.",
  atsRate: "ATS RATE",
  hotPlayerNetEdge: "HOT PLAYER EDGE",
  scoringPatternConf: "SCORING PATTERN",
  overTendency: "OVER TENDENCY",
  npxGDiff: "NPxG DIFF",
  pressingIntensityDiff: "PRESSING INTENSITY",
  progressivePlayDiff: "PROGRESSIVE PLAY",
  squadValueDiff: "SQUAD VALUE",
  transferDisruptionScore: "TRANSFER DISRUPTION",
  newsSignalsDiff: "NEWS SIGNALS",
};

// ── TYPES ────────────────────────────────────────────────────────────────────
type TrendDir = "up" | "down" | "flat";
type StatusLabel =
  | "ELITE" | "STRONG" | "GOOD" | "MARGINAL" | "LEARNING"
  | "UNDER REVIEW" | "INSUFFICIENT DATA";

interface MachineStats { totalCorrect: number; totalGraded: number; }
interface BySportEntry { league: string; totalCorrect: number; totalGraded: number; }
interface MonthlyEntry {
  month: string; monthLabel: string;
  totalGraded: number; totalCorrect: number; accuracyPct: number;
}
interface EvolutionData {
  monthly: MonthlyEntry[];
  baselines: { coinFlip: number; homeTeam: number };
}
interface SportEvolutionData { sports: Record<string, MonthlyEntry[]>; }
interface BaselinesData {
  coinFlip: number; homeTeamWin: number; homeTeamGraded: number;
  machinePct: number; machineGraded: number; machineCorrect: number; machineAdvantage: number;
}
interface RollingWindow { n: number; correct: number; pct: number; }
interface RollingData { last30: RollingWindow; last100: RollingWindow; last500: RollingWindow; }
interface FactorEntry { name: string; weight: number; pct: number; }
interface CoefficientEntry {
  league: string; trainedOn: number; updatedAt: string | null; factors: FactorEntry[];
}
interface BrierEntry { month: string; avgBrier: number; n: number; }

// ── HELPERS ──────────────────────────────────────────────────────────────────
function getStatus(accuracyPct: number, trend: TrendDir, graded: number): StatusLabel {
  if (graded < 20) return "INSUFFICIENT DATA";
  if (accuracyPct >= ST.ELITE)  return "ELITE";
  if (accuracyPct >= ST.STRONG) return "STRONG";
  if (accuracyPct >= ST.GOOD)   return "GOOD";
  if (accuracyPct >= ST.FLOOR)  return trend === "up" ? "LEARNING" : "MARGINAL";
  return "UNDER REVIEW";
}

function statusCls(s: StatusLabel): string {
  const m: Record<StatusLabel, string> = {
    "ELITE":             "text-green-400 border-green-500/40 bg-green-500/10",
    "STRONG":            "text-green-400 border-green-500/30 bg-green-500/5",
    "GOOD":              "text-amber-400 border-amber-500/40 bg-amber-500/10",
    "LEARNING":          "text-blue-400 border-blue-500/40 bg-blue-500/10",
    "MARGINAL":          "text-muted-foreground border-border",
    "UNDER REVIEW":      "text-red-400 border-red-500/40 bg-red-500/10",
    "INSUFFICIENT DATA": "text-muted-foreground/40 border-border/40",
  };
  return m[s] ?? m["MARGINAL"];
}

function getTrend(rows: MonthlyEntry[]): TrendDir {
  if (rows.length < 2) return "flat";
  const recent = rows.slice(-3);
  const prior  = rows.slice(-6, -3);
  if (!prior.length) return "flat";
  const avg = (a: MonthlyEntry[]) => a.reduce((s, r) => s + r.accuracyPct, 0) / a.length;
  const d = avg(recent) - avg(prior);
  if (d >  2) return "up";
  if (d < -2) return "down";
  return "flat";
}

function calcPct(correct: number, total: number): number {
  return total > 0 ? Math.round((correct / total) * 1000) / 10 : 0;
}

function brierLabel(b: number): { text: string; cls: string } {
  if (b < 0.20) return { text: "EXCELLENT", cls: "text-green-400" };
  if (b < 0.25) return { text: "GOOD",      cls: "text-amber-400" };
  if (b < 0.30) return { text: "FAIR",      cls: "text-muted-foreground" };
  return              { text: "POOR",       cls: "text-red-400" };
}

// ── SUB-COMPONENTS ────────────────────────────────────────────────────────────
function PanelHeader({ icon: Icon, label, right }: { icon: any; label: string; right?: any }) {
  return (
    <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
      <Icon className="w-3 h-3 text-muted-foreground shrink-0" />
      <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">{label}</span>
      {right && <div className="ml-auto">{right}</div>}
    </div>
  );
}

function AccBar({ pct, baseline }: { pct: number; baseline: number | null }) {
  const cls =
    pct >= ST.STRONG                       ? "bg-green-500/60" :
    baseline !== null && pct >= baseline   ? "bg-amber-500/50" :
    baseline === null && pct >= COIN_FLIP  ? "bg-amber-500/50" :
    "bg-red-500/50";
  return (
    <div className="flex-1 min-w-0 h-1.5 bg-muted overflow-hidden">
      <div className={`h-full ${cls}`} style={{ width: `${Math.min(pct, 100)}%` }} />
    </div>
  );
}

function StatusBadge({ status }: { status: StatusLabel }) {
  return (
    <span className={`font-mono text-[8px] tracking-[0.12em] border px-1.5 py-0.5 whitespace-nowrap shrink-0 ${statusCls(status)}`}>
      {status}
    </span>
  );
}

// ── MAIN COMPONENT ────────────────────────────────────────────────────────────
export default function Machine() {
  usePageMeta(
    "THE MACHINE LAB — PuntersForecast",
    "A public record of model performance across 7 sports. Every win, loss, and failure shown. No spin.",
    "/machine"
  );

  const [chartSport,   setChartSport]   = useState<string>("ALL");
  const [weightSport,  setWeightSport]  = useState<string>("NBA");
  const [nflExpanded,  setNflExpanded]  = useState(false);

  // ── Queries ──────────────────────────────────────────────────────────────
  const { data: stats }         = useQuery<MachineStats>({ queryKey: ["/api/machine/stats"] });
  const { data: bySportData }   = useQuery<{ bySport: BySportEntry[] }>({ queryKey: ["/api/machine/stats/by-sport"] });
  const { data: evolution }     = useQuery<EvolutionData>({ queryKey: ["/api/machine/evolution"] });
  const { data: sportEvolution }= useQuery<SportEvolutionData>({ queryKey: ["/api/machine/evolution/by-sport"] });
  const { data: baselines }     = useQuery<BaselinesData>({ queryKey: ["/api/machine/baselines"] });
  const { data: rolling }       = useQuery<RollingData>({ queryKey: ["/api/machine/rolling"] });
  const { data: coefficients }  = useQuery<CoefficientEntry[]>({ queryKey: ["/api/machine/coefficients"] });
  const { data: brierTrend }    = useQuery<BrierEntry[]>({ queryKey: ["/api/machine/brier-trend"] });

  // ── Derived values ────────────────────────────────────────────────────────
  // homeBaseline must never fall back to a hardcoded number — only COIN_FLIP (50.0) is permitted.
  // If both endpoints haven't loaded yet, homeBaseline is null and the separator/bars are hidden.
  const homeBaseline: number | null = baselines?.homeTeamWin ?? evolution?.baselines.homeTeam ?? null;
  const homeBaselineGraded= baselines?.homeTeamGraded ?? 0;
  const machinePct        = baselines?.machinePct
    ?? (stats && stats.totalGraded > 0 ? calcPct(stats.totalCorrect, stats.totalGraded) : null);
  const machineGraded     = baselines?.machineGraded ?? stats?.totalGraded ?? 0;
  const allSportRows      = sportEvolution?.sports ?? {};

  // Per-sport enriched list, sorted by accuracy desc (guardrail #2: NFL never hidden)
  const sports = (bySportData?.bySport ?? [])
    .filter(s => SPORT_ORDER.includes(s.league))
    .map(s => {
      const p     = calcPct(s.totalCorrect, s.totalGraded);
      const trend = getTrend(allSportRows[s.league] ?? []);
      return { ...s, accuracyPct: p, trend, status: getStatus(p, trend, s.totalGraded) };
    })
    .sort((a, b) => b.accuracyPct - a.accuracyPct);

  // Split only when live baseline data has loaded — never against a hardcoded fallback
  const aboveBaseline = homeBaseline !== null ? sports.filter(s => s.accuracyPct >= homeBaseline) : sports;
  const belowBaseline = homeBaseline !== null ? sports.filter(s => s.accuracyPct < homeBaseline) : [];

  // ── Section A: Story cards — computed from live data, never hardcoded ─────
  const storyCards = (() => {
    type Card = { label: string; sport: string; main: string; sub: string; n: number; color: string };
    const cards: Card[] = [];
    const graded20 = sports.filter(s => s.totalGraded >= 20);

    // Best performer
    const best = [...graded20].sort((a, b) => b.accuracyPct - a.accuracyPct)[0];
    if (best) cards.push({
      label: "BEST PERFORMING", sport: best.league,
      main:  `${best.accuracyPct.toFixed(1)}%`,
      sub:   `${best.totalGraded} graded · ${best.status}`,
      n: best.totalGraded, color: "text-green-400",
    });

    // Largest sample
    const biggest = [...sports].sort((a, b) => b.totalGraded - a.totalGraded)[0];
    if (biggest) cards.push({
      label: "LARGEST SAMPLE", sport: biggest.league,
      main:  biggest.totalGraded.toLocaleString() + " graded",
      sub:   `${biggest.accuracyPct.toFixed(1)}% accuracy`,
      n: biggest.totalGraded, color: "text-muted-foreground",
    });

    // Biggest gain across all sports (accuracy delta first→last qualified month, ≥20 graded per month)
    let gainLeague = "", gainDelta = -Infinity, gainDesc = "";
    for (const [league, rows] of Object.entries(allSportRows)) {
      const q = rows.filter(r => r.totalGraded >= 20);
      if (q.length >= 2) {
        const d = q[q.length - 1].accuracyPct - q[0].accuracyPct;
        if (d > gainDelta) { gainDelta = d; gainLeague = league; gainDesc = `${q[0].monthLabel} → ${q[q.length-1].monthLabel}`; }
      }
    }
    if (gainLeague && gainDelta > 0) cards.push({
      label: "ACCURACY RISING", sport: gainLeague,
      main:  `+${gainDelta.toFixed(1)} pts`,
      sub:   gainDesc,
      n:     (allSportRows[gainLeague] ?? []).reduce((s, r) => s + r.totalGraded, 0),
      color: "text-blue-400",
    });

    // Under review (or lowest if none below 50%)
    const review = graded20.find(s => s.status === "UNDER REVIEW");
    if (review) {
      cards.push({
        label: "UNDER REVIEW", sport: review.league,
        main:  `${review.accuracyPct.toFixed(1)}%`,
        sub:   `${review.totalGraded} graded · below coin-flip baseline`,
        n: review.totalGraded, color: "text-red-400",
      });
    } else {
      const worst = [...graded20].sort((a, b) => a.accuracyPct - b.accuracyPct)[0];
      if (worst && cards.length < 4) cards.push({
        label: "LOWEST PERFORMER", sport: worst.league,
        main:  `${worst.accuracyPct.toFixed(1)}%`,
        sub:   `${worst.totalGraded} graded`,
        n: worst.totalGraded, color: "text-muted-foreground",
      });
    }

    return cards.slice(0, 4);
  })();

  // ── Section B: Chart data ─────────────────────────────────────────────────
  const rawChartData   = chartSport === "ALL"
    ? (evolution?.monthly ?? [])
    : (allSportRows[chartSport] ?? []);
  const chartData      = rawChartData.slice(-12);
  const availableChartSports = ["ALL", ...SPORT_ORDER.filter(s => (allSportRows[s]?.length ?? 0) > 0)];
  const chartTrend     = chartSport !== "ALL" ? getTrend(allSportRows[chartSport] ?? []) : null;
  const chartDelta     = (() => {
    if (chartData.length < 4) return null;
    const avg = (a: MonthlyEntry[]) => a.reduce((s, r) => s + r.accuracyPct, 0) / a.length;
    return avg(chartData.slice(-3)) - avg(chartData.slice(0, 3));
  })();

  // ── Section C: Biggest Lessons — computed from data + coefficients ────────
  const lessons = (() => {
    type Lesson = { label: string; sport: string; main: string; sub: string; n: number; color: string };
    const out: Lesson[] = [];

    // Biggest gain across all sports (≥20 graded per month, ≥2 qualifying months)
    let gLeague = "", gDelta = -Infinity, gDesc = "";
    for (const [league, rows] of Object.entries(allSportRows)) {
      const q = rows.filter(r => r.totalGraded >= 20);
      if (q.length >= 2) {
        const d = q[q.length-1].accuracyPct - q[0].accuracyPct;
        if (d > gDelta) { gDelta = d; gLeague = league; gDesc = `${q[0].monthLabel} → ${q[q.length-1].monthLabel}`; }
      }
    }
    if (gLeague && gDelta > 0) out.push({
      label: "BIGGEST GAIN", sport: gLeague, main: `+${gDelta.toFixed(1)} pts`, sub: gDesc,
      n: (allSportRows[gLeague] ?? []).reduce((s, r) => s + r.totalGraded, 0),
      color: "text-green-400",
    });

    // Biggest concern: sport with accuracy < 50% and most graded games.
    // If none below 50%, pick furthest below baseline with ≥30 graded.
    const below50 = sports.filter(s => s.accuracyPct < 50 && s.totalGraded >= 1);
    const concern = below50.length > 0
      ? below50.reduce((best, s) => s.totalGraded > best.totalGraded ? s : best)
      : sports.filter(s => s.totalGraded >= 30).sort((a, b) => a.accuracyPct - b.accuracyPct)[0];
    if (concern) out.push({
      label: "BIGGEST CONCERN", sport: concern.league,
      main: `${concern.accuracyPct.toFixed(1)}%`,
      sub: concern.accuracyPct < 50 ? "Below coin-flip baseline" : "Lowest performer (≥30 graded)",
      n: concern.totalGraded, color: "text-red-400",
    });

    // Strongest signal (highest coefficient weight, any sport)
    let strongFactor = "", strongLeague = "", strongWeight = -1;
    for (const c of coefficients ?? []) {
      for (const f of c.factors) {
        if (f.weight > strongWeight) { strongWeight = f.weight; strongFactor = FACTOR_LABELS[f.name] ?? f.name; strongLeague = c.league; }
      }
    }
    if (strongFactor) out.push({
      label: "STRONGEST SIGNAL", sport: strongLeague,
      main: `${(strongWeight * 100).toFixed(1)}% weight`, sub: strongFactor + " · dominant factor",
      n: coefficients?.find(c => c.league === strongLeague)?.trainedOn ?? 0,
      color: "text-blue-400",
    });

    // Weakest non-zero signal
    let weakFactor = "", weakLeague = "", weakWeight = Infinity;
    for (const c of coefficients ?? []) {
      for (const f of c.factors) {
        if (f.weight > 0 && f.weight < weakWeight) { weakWeight = f.weight; weakFactor = FACTOR_LABELS[f.name] ?? f.name; weakLeague = c.league; }
      }
    }
    if (weakFactor && isFinite(weakWeight)) out.push({
      label: "WEAKEST SIGNAL", sport: weakLeague,
      main: `${(weakWeight * 100).toFixed(1)}% weight`, sub: weakFactor + " · minimal influence",
      n: coefficients?.find(c => c.league === weakLeague)?.trainedOn ?? 0,
      color: "text-muted-foreground",
    });

    return out.slice(0, 4);
  })();

  // ── Section E: Baseline bars ──────────────────────────────────────────────
  // homeBaseline may be null while loading — only include it in barMax when present
  const barMax = Math.max(COIN_FLIP, homeBaseline ?? 0, machinePct ?? 0, 60);
  const barW   = (v: number) => `${Math.max((v / barMax) * 100, 0)}%`;

  // ── Section F: Model weights ──────────────────────────────────────────────
  const availWeightSports = (coefficients ?? []).map(c => c.league).filter(l => SPORT_ORDER.includes(l));
  const activeCoeff       = (coefficients ?? []).find(c => c.league === weightSport)
    ?? (coefficients ?? [])[0];

  // ── Section G: Brier trend ────────────────────────────────────────────────
  const recentBrier = (brierTrend ?? []).slice(-3);

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-[1200px] mx-auto px-4 py-8 space-y-4" data-testid="page-machine-lab">

      {/* ── HEADER ──────────────────────────────────────────────────────── */}
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-muted-foreground" />
          <span className="font-mono text-[9px] tracking-[0.3em] text-muted-foreground">
            PUNTERSFORECAST · PUBLIC MODEL RECORD
          </span>
        </div>
        <h1 className="font-mono font-black text-3xl tracking-widest" data-testid="text-machine-page-title">
          THE MACHINE LAB
        </h1>
        <p className="font-mono text-xs text-muted-foreground leading-relaxed">
          A public record of model performance across 7 sports. Updated after every graded match.
          No spin — every win, loss, and failure is shown.
        </p>
      </div>

      {/* ── SECTION A: 3 HEADLINE NUMBERS ─────────────────────────────── */}
      <div className="grid grid-cols-3 border-2 border-border" data-testid="panel-headline-numbers">
        <div className="px-3 py-4 border-r border-border">
          <div className="font-mono text-[9px] tracking-[0.15em] text-muted-foreground mb-1">ACCURACY</div>
          <div className="font-mono font-black text-2xl tabular-nums leading-none" data-testid="text-overall-accuracy">
            {machinePct !== null
              ? `${machinePct.toFixed(1)}%`
              : <span className="text-muted-foreground/30 text-base">—</span>}
          </div>
          <div className="font-mono text-[9px] text-muted-foreground/50 mt-1">all sports</div>
        </div>
        <div className="px-3 py-4 border-r border-border">
          <div className="font-mono text-[9px] tracking-[0.15em] text-muted-foreground mb-1">vs HOME TEAM</div>
          <div
            className={`font-mono font-black text-2xl tabular-nums leading-none ${
              baselines?.machineAdvantage != null && baselines.machineAdvantage >= 0
                ? "text-green-400" : "text-red-400"
            }`}
            data-testid="text-vs-home"
          >
            {baselines?.machineAdvantage != null
              ? `${baselines.machineAdvantage >= 0 ? "+" : ""}${baselines.machineAdvantage.toFixed(1)}%`
              : <span className="text-muted-foreground/30 text-base">—</span>}
          </div>
          <div className="font-mono text-[9px] text-muted-foreground/50 mt-1">edge</div>
        </div>
        <div className="px-3 py-4">
          <div className="font-mono text-[9px] tracking-[0.15em] text-muted-foreground mb-1">GRADED</div>
          <div className="font-mono font-black text-2xl tabular-nums leading-none" data-testid="text-total-graded">
            {machineGraded > 0
              ? machineGraded.toLocaleString()
              : <span className="text-muted-foreground/30 text-base">—</span>}
          </div>
          <div className="font-mono text-[9px] text-muted-foreground/50 mt-1">predictions</div>
        </div>
      </div>

      {/* ── SECTION A: SPORT MACHINES LEADERBOARD ─────────────────────── */}
      <div className="border-2 border-border" data-testid="panel-sport-machines">
        <PanelHeader icon={Target} label="SPORT MACHINES" />

        {sports.length === 0 ? (
          <div className="px-4 py-10 text-center font-mono text-xs text-muted-foreground animate-pulse">
            Loading sport records…
          </div>
        ) : (
          <>
            {/* Above baseline */}
            {aboveBaseline.map((s, i) => (
              <div
                key={s.league}
                className="px-4 py-3 flex items-center gap-3 border-b border-border"
                data-testid={`leaderboard-row-${s.league}`}
              >
                <span className="font-mono text-[9px] text-muted-foreground/50 w-5 shrink-0">#{i + 1}</span>
                <span className="font-mono text-[10px] tracking-[0.2em] font-bold w-8 shrink-0">{s.league}</span>
                <AccBar pct={s.accuracyPct} baseline={homeBaseline} />
                <span className={`font-mono font-bold text-sm tabular-nums shrink-0 w-14 text-right ${
                  s.accuracyPct >= ST.STRONG ? "text-green-400" : "text-amber-400"
                }`}>
                  {s.accuracyPct.toFixed(1)}%
                </span>
                <span className="font-mono text-[9px] text-muted-foreground/50 tabular-nums shrink-0 w-20 text-right hidden sm:block">
                  {s.totalGraded} graded
                </span>
                <StatusBadge status={s.status} />
              </div>
            ))}

            {/* Baseline separator — only render once live data has loaded */}
            {homeBaseline !== null && (
              <div className="px-4 py-1.5 flex items-center gap-2 bg-muted/20 border-b border-dashed border-border">
                <div className="flex-1 h-px bg-border" />
                <span className="font-mono text-[8px] text-muted-foreground/60 shrink-0 whitespace-nowrap">
                  BASELINE {homeBaseline.toFixed(1)}% — home team always wins
                  {homeBaselineGraded > 0 ? ` (${homeBaselineGraded.toLocaleString()} matches)` : ""}
                </span>
                <div className="flex-1 h-px bg-border" />
              </div>
            )}

            {/* Below baseline */}
            {belowBaseline.map((s, i) => {
              const isUnderReview = s.status === "UNDER REVIEW";
              return (
                <div key={s.league} className="border-b border-border last:border-b-0">
                  <div
                    className="px-4 py-3 flex items-center gap-3"
                    data-testid={`leaderboard-row-${s.league}`}
                  >
                    <span className="font-mono text-[9px] text-muted-foreground/50 w-5 shrink-0">
                      #{aboveBaseline.length + i + 1}
                    </span>
                    <span className="font-mono text-[10px] tracking-[0.2em] font-bold w-8 shrink-0">{s.league}</span>
                    <AccBar pct={s.accuracyPct} baseline={homeBaseline} />
                    <span className={`font-mono font-bold text-sm tabular-nums shrink-0 w-14 text-right ${
                      isUnderReview ? "text-red-400" : "text-muted-foreground"
                    }`}>
                      {s.accuracyPct.toFixed(1)}%
                    </span>
                    <span className="font-mono text-[9px] text-muted-foreground/50 tabular-nums shrink-0 w-20 text-right hidden sm:block">
                      {s.totalGraded} graded
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <StatusBadge status={s.status} />
                      {isUnderReview && (
                        <button
                          onClick={() => setNflExpanded(v => !v)}
                          className="text-muted-foreground/50"
                          data-testid={`button-expand-${s.league}`}
                        >
                          {nflExpanded
                            ? <ChevronUp className="w-3 h-3" />
                            : <ChevronDown className="w-3 h-3" />}
                        </button>
                      )}
                    </div>
                  </div>
                  {isUnderReview && nflExpanded && (
                    <div className="mx-4 mb-3 px-3 py-2.5 border border-red-500/20 bg-red-500/5 font-mono text-[9px] text-muted-foreground leading-relaxed">
                      <AlertTriangle className="w-3 h-3 text-red-400 inline mr-1.5 mb-0.5" />
                      The {s.league} model has graded {s.totalGraded} predictions at {s.accuracyPct.toFixed(1)}%
                      accuracy — below both the coin-flip ({COIN_FLIP}%){homeBaseline !== null ? ` and home-team baseline (${homeBaseline.toFixed(1)}%)` : ""}.
                      This is under investigation. {s.league} predictions are generated but carry elevated uncertainty.
                      Training continues.
                    </div>
                  )}
                </div>
              );
            })}

            {/* Baseline tooltip explanation */}
            <div className="px-4 py-2 border-t border-border bg-muted/10 flex items-start gap-1.5">
              <Info className="w-3 h-3 text-muted-foreground/40 shrink-0 mt-0.5" />
              <span className="font-mono text-[8px] text-muted-foreground/50 leading-relaxed">
                Home team baseline = what you'd score picking the home side every single match
                {homeBaselineGraded > 0 ? `, across ${homeBaselineGraded.toLocaleString()} graded games` : ""}.
                Anything above this beats a naive strategy.
              </span>
            </div>
          </>
        )}
      </div>

      {/* ── SECTION A: WHAT'S HAPPENING NOW (4 story cards) ──────────── */}
      {storyCards.length > 0 && (
        <div className="grid grid-cols-2 gap-2" data-testid="panel-story-cards">
          {storyCards.map(card => (
            <div
              key={card.label}
              className="border-2 border-border px-4 py-4 space-y-1"
              data-testid={`story-card-${card.label.replace(/\s+/g, '-').toLowerCase()}`}
            >
              <div className="font-mono text-[8px] tracking-[0.2em] text-muted-foreground/70">{card.label}</div>
              <div className="font-mono text-[10px] font-bold tracking-wider">{card.sport}</div>
              <div className={`font-mono font-black text-xl tabular-nums leading-tight ${card.color}`}>{card.main}</div>
              <div className="font-mono text-[9px] text-muted-foreground leading-relaxed">{card.sub}</div>
            </div>
          ))}
        </div>
      )}

      {/* ── SECTION C: BIGGEST LESSONS (full-width, before B/D grid) ──── */}
      {lessons.length > 0 && (
        <div className="border-2 border-border" data-testid="panel-biggest-lessons">
          <PanelHeader icon={BookOpen} label="BIGGEST LESSONS" />
          <div className="grid grid-cols-2 divide-x divide-y divide-border">
            {lessons.map(card => (
              <div key={card.label} className="px-4 py-4 space-y-1" data-testid={`lesson-${card.label.replace(/\s+/g,'-').toLowerCase()}`}>
                <div className="font-mono text-[8px] tracking-[0.2em] text-muted-foreground/70">{card.label}</div>
                <div className="font-mono text-[10px] font-bold">{card.sport}</div>
                <div className={`font-mono font-black text-lg tabular-nums leading-tight ${card.color}`}>{card.main}</div>
                <div className="font-mono text-[9px] text-muted-foreground leading-relaxed">{card.sub}</div>
                {card.n > 0 && (
                  <div className="font-mono text-[8px] text-muted-foreground/40 tabular-nums">({card.n.toLocaleString()} graded)</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── SECTIONS B + D: two-column on desktop ─────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

      {/* ── SECTION B: ACCURACY OVER TIME ─────────────────────────────── */}
      <div className="border-2 border-border" data-testid="panel-accuracy-over-time">
        <PanelHeader
          icon={BarChart2}
          label="ACCURACY OVER TIME"
          right={
            chartTrend === "up"   ? <span className="font-mono text-[9px] text-green-400 flex items-center gap-1"><ArrowUp className="w-3 h-3" />IMPROVING</span> :
            chartTrend === "down" ? <span className="font-mono text-[9px] text-red-400 flex items-center gap-1"><ArrowDown className="w-3 h-3" />DECLINING</span> :
            null
          }
        />

        {/* Sport tabs */}
        <div className="flex border-b border-border overflow-x-auto">
          {availableChartSports.map(sport => (
            <button
              key={sport}
              onClick={() => setChartSport(sport)}
              data-testid={`chart-tab-${sport}`}
              className={`font-mono text-[9px] tracking-widest px-3 py-2.5 border-r border-border shrink-0 transition-colors ${
                chartSport === sport ? "bg-foreground text-background" : "text-muted-foreground"
              }`}
            >
              {sport}
            </button>
          ))}
        </div>

        {/* Legend */}
        <div className="px-4 py-2 flex gap-4 border-b border-border bg-muted/10">
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 bg-muted-foreground/30 shrink-0" />
            <span className="font-mono text-[8px] text-muted-foreground/60">
              Coin flip {COIN_FLIP}% — pick randomly every time
            </span>
          </div>
          {homeBaseline !== null && (
            <div className="flex items-center gap-1.5">
              <div className="w-2 h-2 bg-border shrink-0" />
              <span className="font-mono text-[8px] text-muted-foreground/60">
                Home team {homeBaseline.toFixed(1)}%
                {homeBaselineGraded > 0 ? ` (${homeBaselineGraded.toLocaleString()} matches)` : ""}
              </span>
            </div>
          )}
        </div>

        {chartData.length === 0 ? (
          <div className="px-4 py-10 text-center font-mono text-xs text-muted-foreground">
            No graded results for this sport yet.
          </div>
        ) : (
          <>
            <div className="divide-y divide-border">
              {chartData.map((row, idx) => {
                const prev    = chartData[idx - 1];
                const delta   = prev ? row.accuracyPct - prev.accuracyPct : null;
                const above   = homeBaseline !== null ? row.accuracyPct >= homeBaseline : row.accuracyPct >= COIN_FLIP;
                const barCls  = row.accuracyPct >= ST.STRONG ? "bg-green-500/60" : above ? "bg-amber-500/50" : "bg-red-500/50";
                const textCls = above
                  ? (row.accuracyPct >= ST.STRONG ? "text-green-400" : "text-amber-400")
                  : "text-red-400";
                return (
                  <div key={row.month} className="px-4 py-2.5 flex items-center gap-3" data-testid={`chart-row-${row.month}`}>
                    <span className="font-mono text-[10px] text-muted-foreground w-20 shrink-0">{row.monthLabel}</span>
                    <div className="flex-1 min-w-0 h-1.5 bg-muted overflow-hidden">
                      <div className={`h-full ${barCls}`} style={{ width: `${Math.min(row.accuracyPct, 100)}%` }} />
                    </div>
                    <span className={`font-mono font-bold text-sm tabular-nums shrink-0 w-14 text-right ${textCls}`}>
                      {row.accuracyPct.toFixed(1)}%
                    </span>
                    <span className="font-mono text-[9px] text-muted-foreground/50 tabular-nums shrink-0 w-20 text-right hidden sm:block">
                      {row.totalGraded} games
                    </span>
                    {delta !== null ? (
                      <span className={`font-mono text-[9px] tabular-nums shrink-0 w-10 text-right ${
                        delta > 0 ? "text-green-400/70" : delta < 0 ? "text-red-400/70" : "text-muted-foreground/40"
                      }`}>
                        {delta > 0 ? "+" : ""}{delta.toFixed(1)}
                      </span>
                    ) : <span className="w-10 shrink-0 hidden sm:block" />}
                  </div>
                );
              })}
            </div>
            {chartDelta !== null && Math.abs(chartDelta) >= 2 && (
              <div className="px-4 py-2 border-t border-border bg-muted/10">
                <span className={`font-mono text-[9px] font-bold tabular-nums ${chartDelta > 0 ? "text-green-400" : "text-red-400"}`}>
                  {chartDelta > 0 ? "↑" : "↓"} {Math.abs(chartDelta).toFixed(1)} pts — first 3 months vs recent 3 months (avg)
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── SECTION D: RECENT FORM (rolling windows) ──────────────────── */}
      <div className="border-2 border-border" data-testid="panel-recent-form">
        <PanelHeader icon={TrendingUp} label="RECENT FORM" />
        {!rolling ? (
          <div className="grid grid-cols-3 divide-x divide-border">
            {[30, 100, 500].map(n => (
              <div key={n} className="px-4 py-5 animate-pulse space-y-2">
                <div className="h-2 w-16 bg-muted" />
                <div className="h-6 w-20 bg-muted" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-3 divide-x divide-border">
            {(["last30", "last100", "last500"] as const).map((key, idx) => {
              const w     = rolling[key];
              const label = ["LAST 30", "LAST 100", "LAST 500"][idx];
              const hot   = w.pct >= ST.STRONG;
              const cold  = w.pct < COIN_FLIP;
              const desc  = w.n === 0 ? "—" : hot ? "Hot window" : cold ? "Below baseline" : "Steady";
              const cls   = w.n === 0 ? "text-muted-foreground/30" : hot ? "text-green-400" : cold ? "text-red-400" : "text-foreground";
              return (
                <div key={key} className="px-4 py-5" data-testid={`rolling-${key}`}>
                  <div className="font-mono text-[9px] tracking-[0.15em] text-muted-foreground mb-2">{label}</div>
                  <div className={`font-mono font-black text-2xl tabular-nums leading-none ${cls}`}>
                    {w.n > 0 ? `${w.pct.toFixed(1)}%` : "—"}
                  </div>
                  {w.n > 0 && (
                    <div className="font-mono text-[9px] text-muted-foreground/60 mt-1 tabular-nums">
                      {w.correct} of {w.n}
                    </div>
                  )}
                  <div className="font-mono text-[9px] text-muted-foreground/50 mt-0.5">{desc}</div>
                </div>
              );
            })}
          </div>
        )}
        <div className="px-4 py-2 border-t border-border bg-muted/10">
          <span className="font-mono text-[8px] text-muted-foreground/50">
            Rolling windows update after each grading run. Small windows (last 30) are expected to be volatile.
          </span>
        </div>
      </div>

      </div>{/* ── END SECTIONS B+D two-column grid ─────────────────────────── */}

      {/* ── SECTION E: BASELINE COMPARISON ────────────────────────────── */}
      <div className="border-2 border-border" data-testid="panel-baseline-comparison">
        <PanelHeader icon={Target} label="DOES THE MACHINE BEAT SIMPLE STRATEGIES?" />
        <div className="px-4 py-4 space-y-4">
          {[
            {
              label:   "COIN FLIP",
              tooltip: "Pick randomly — heads HOME, tails AWAY. Theoretical minimum. No skill required.",
              value:   COIN_FLIP,
              graded:  null as number | null,
              hi:      false,
            },
            {
              label:   "HOME TEAM ALWAYS",
              tooltip: `Pick the home team in every single match${homeBaselineGraded > 0 ? `, across ${homeBaselineGraded.toLocaleString()} graded matches on this platform` : ""}.`,
              value:   homeBaseline ?? 0,
              graded:  homeBaselineGraded > 0 ? homeBaselineGraded : null,
              hi:      false,
            },
            {
              label:   "THE MACHINE",
              tooltip: `Actual prediction accuracy across ${machineGraded.toLocaleString()} graded matches, all sports combined.`,
              value:   machinePct ?? 0,
              graded:  machineGraded > 0 ? machineGraded : null,
              hi:      true,
            },
          ].map(b => (
            <div key={b.label} data-testid={`baseline-row-${b.label.replace(/\s+/g,'-').toLowerCase()}`}>
              <div className="flex items-start justify-between gap-2 mb-1.5">
                <div>
                  <div className={`font-mono text-[9px] tracking-[0.15em] ${b.hi ? "text-foreground font-bold" : "text-muted-foreground"}`}>
                    {b.label}
                  </div>
                  <div className="font-mono text-[8px] text-muted-foreground/50 mt-0.5 leading-relaxed max-w-xs">
                    {b.tooltip}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className={`font-mono font-bold tabular-nums ${b.hi ? "text-foreground" : "text-muted-foreground"}`}>
                    {b.value > 0 ? `${b.value.toFixed(1)}%` : "—"}
                  </span>
                  {b.graded && b.graded > 0 && (
                    <div className="font-mono text-[8px] text-muted-foreground/50 tabular-nums">
                      {b.graded.toLocaleString()} graded
                    </div>
                  )}
                </div>
              </div>
              <div className="h-2 bg-muted overflow-hidden">
                <div
                  className={b.hi ? "h-full bg-foreground/70" : "h-full bg-muted-foreground/30"}
                  style={{ width: b.value > 0 ? barW(b.value) : "0%" }}
                />
              </div>
            </div>
          ))}
        </div>
        {machinePct !== null && machinePct > 0 && (
          <div className="px-4 py-3 border-t border-border bg-muted/10 space-y-1">
            <div className="font-mono text-[9px] text-muted-foreground tabular-nums">
              +{(machinePct - COIN_FLIP).toFixed(1)} pts above coin flip
              {homeBaseline !== null && (
                <>
                  {" · "}
                  {machinePct >= homeBaseline
                    ? `+${(machinePct - homeBaseline).toFixed(1)} pts`
                    : `${(machinePct - homeBaseline).toFixed(1)} pts`
                  } vs home-team baseline
                </>
              )}
            </div>
            <div className="font-mono text-[8px] text-muted-foreground/50 leading-relaxed">
              {homeBaseline !== null
                ? `A ${Math.abs(machinePct - homeBaseline).toFixed(1)}-point edge over ${machineGraded.toLocaleString()} graded predictions is meaningful, but not a guarantee of future performance.`
                : `${machineGraded.toLocaleString()} graded predictions — not a guarantee of future performance.`
              }
            </div>
          </div>
        )}
      </div>

      {/* ── SECTION F: MODEL WEIGHTS ─────────────────────────────────── */}
      <div className="border-2 border-border" data-testid="panel-model-weights">
        <PanelHeader icon={BarChart2} label="WHAT THE MACHINE WEIGHS TODAY" />
        <div className="px-4 py-2 border-b border-border bg-muted/10">
          <span className="font-mono text-[8px] text-muted-foreground/60 leading-relaxed">
            Coefficients are learned from historical match outcomes. These represent what the model currently
            gives weight to for each sport — updated after every training run.
          </span>
        </div>

        {availWeightSports.length === 0 ? (
          <div className="px-4 py-8 text-center font-mono text-xs text-muted-foreground">
            No coefficient data available yet. Check back after the next training run.
          </div>
        ) : (
          <>
            <div className="flex border-b border-border overflow-x-auto">
              {availWeightSports.map(sport => (
                <button
                  key={sport}
                  onClick={() => setWeightSport(sport)}
                  data-testid={`weight-tab-${sport}`}
                  className={`font-mono text-[9px] tracking-widest px-3 py-2.5 border-r border-border shrink-0 transition-colors ${
                    weightSport === sport ? "bg-foreground text-background" : "text-muted-foreground"
                  }`}
                >
                  {sport}
                </button>
              ))}
            </div>
            {activeCoeff ? (
              <div className="divide-y divide-border">
                {activeCoeff.factors.slice(0, 12).map(f => (
                  <div key={f.name} className="px-4 py-2.5 flex items-center gap-3" data-testid={`weight-factor-${f.name}`}>
                    <span className="font-mono text-[9px] text-muted-foreground w-40 shrink-0">
                      {FACTOR_LABELS[f.name] ?? f.name.toUpperCase()}
                    </span>
                    <div className="flex-1 min-w-0 h-1.5 bg-muted overflow-hidden">
                      <div
                        className="h-full bg-foreground/50"
                        style={{ width: `${Math.min(f.pct * 2.5, 100)}%` }}
                      />
                    </div>
                    <span className="font-mono font-bold text-sm tabular-nums shrink-0 w-12 text-right">
                      {f.pct.toFixed(1)}%
                    </span>
                  </div>
                ))}
                <div className="px-4 py-2.5 bg-muted/10 flex flex-wrap gap-2 items-center justify-between">
                  <span className="font-mono text-[8px] text-muted-foreground/50">
                    Trained on {activeCoeff.trainedOn.toLocaleString()} matches
                  </span>
                  {activeCoeff.updatedAt && (
                    <span className="font-mono text-[8px] text-muted-foreground/40">
                      Last updated {new Date(activeCoeff.updatedAt).toLocaleDateString()}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="px-4 py-8 text-center font-mono text-xs text-muted-foreground">
                No coefficient data for {weightSport} yet.
              </div>
            )}
          </>
        )}
      </div>

      {/* ── SECTION G: CALIBRATION TEASER ─────────────────────────────── */}
      <div className="border-2 border-border" data-testid="panel-calibration">
        <PanelHeader icon={Target} label="IS THE MODEL WELL-CALIBRATED?" />
        <div className="px-4 py-3 border-b border-border bg-muted/10">
          <p className="font-mono text-[9px] text-muted-foreground leading-relaxed">
            A calibrated model is right as often as it claims. If it says 70% confident, it should win ~70% of the time.
            Brier score: lower is better. 0.25 is the rough threshold for "good". 0.0 is perfect.
          </p>
        </div>
        {recentBrier.length > 0 ? (
          <div
            className="grid divide-x divide-border"
            style={{ gridTemplateColumns: `repeat(${recentBrier.length}, 1fr)` }}
          >
            {recentBrier.map(b => {
              const [yr, mo] = b.month.split("-");
              const label = new Date(Number(yr), Number(mo) - 1, 1)
                .toLocaleString("default", { month: "short", year: "numeric" });
              const q = brierLabel(b.avgBrier);
              return (
                <div key={b.month} className="px-4 py-5 text-center" data-testid={`brier-${b.month}`}>
                  <div className="font-mono text-[9px] text-muted-foreground/60 mb-2">{label}</div>
                  <div className="font-mono font-black text-xl tabular-nums">{b.avgBrier.toFixed(3)}</div>
                  <div className={`font-mono text-[9px] mt-1 ${q.cls}`}>{q.text}</div>
                  <div className="font-mono text-[8px] text-muted-foreground/40 mt-1 tabular-nums">
                    {b.n.toLocaleString()} predictions
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="px-4 py-6 text-center font-mono text-xs text-muted-foreground">
            No calibration data yet. Brier scores populate after sufficient graded predictions accumulate.
          </div>
        )}
        <div className="px-4 py-3 border-t border-border flex items-center justify-between gap-3">
          <span className="font-mono text-[9px] text-muted-foreground/60">
            Full reliability diagrams and per-league confidence curves →
          </span>
          <Link href="/calibration">
            <button
              className="font-mono text-[9px] tracking-wider text-muted-foreground border border-border px-3 py-2 hover-elevate whitespace-nowrap flex items-center gap-1.5"
              data-testid="button-calibration-link"
            >
              /calibration <ExternalLink className="w-3 h-3" />
            </button>
          </Link>
        </div>
      </div>

      {/* ── SECTION H: WHAT'S NOT YET TRACKED ────────────────────────── */}
      <div className="border-2 border-border" data-testid="panel-not-tracked">
        <PanelHeader icon={Info} label="WHAT'S NOT YET TRACKED" />
        <div className="px-4 py-5 space-y-4">
          {[
            {
              label: "COEFFICIENT EVOLUTION OVER TIME",
              desc:  "History table started recording from today's training run. Return in 30 days to see how weights have shifted across runs.",
            },
            {
              label: "PER-SPORT BRIER SCORE BREAKDOWN",
              desc:  "Currently showing all-sport aggregated Brier score. Per-league calibration curves are on the roadmap.",
            },
            {
              label: `"FAVOURITE ALWAYS WINS" BASELINE`,
              desc:  "Requires a separate data join to determine the pre-game favourite. Not yet available.",
            },
            {
              label: "RETRAINING EVENT LOG",
              desc:  "A record of when the model retrained, on how many games, and what changed in the coefficients. Coming once history has accumulated.",
            },
          ].map(item => (
            <div key={item.label} className="flex items-start gap-3">
              <div className="w-2 h-2 mt-1 border border-muted-foreground/40 shrink-0" />
              <div>
                <div className="font-mono text-[9px] tracking-[0.15em] text-muted-foreground font-bold">{item.label}</div>
                <div className="font-mono text-[9px] text-muted-foreground/60 mt-0.5 leading-relaxed">{item.desc}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="px-4 py-3 border-t border-border bg-muted/10">
          <span className="font-mono text-[8px] text-muted-foreground/50">
            This page will grow as the model accumulates history. Check back monthly.
          </span>
        </div>
      </div>

    </div>
  );
}
