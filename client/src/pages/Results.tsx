import { useQuery } from "@tanstack/react-query";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useState } from "react";
import { CheckCircle2, XCircle, Minus, TrendingUp, Activity } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine, Cell,
} from "recharts";

// ── Types ────────────────────────────────────────────────────────────────────

interface ResultRow {
  prediction_id: string;
  machine_pick: string;
  confidence_pct: number;
  analytics_win_prob: number | null;
  odds_logged_at: string | null;
  analysis_at: string;
  match_id: string;
  start_time: string;
  league: string;
  score_home: number | null;
  score_away: number | null;
  home_team_name: string;
  away_team_name: string;
  is_machine_correct: boolean | null;
  home_moneyline: number | null;
  away_moneyline: number | null;
  draw_odds: number | null;
}

interface ResultsResponse {
  data: ResultRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface BrierPoint { month: string; total: number; brier_score: number }

interface AccuracyData {
  overall: { totalGraded: number; totalCorrect: number; accuracy: number };
  recent7Days: { totalGraded: number; totalCorrect: number; accuracy: number };
  currentStreak: number;
  bestStreak: number;
  calibration?: {
    brierScore: number | null;
    buckets: Array<{ range: string; total: number; correct: number; accuracy: number }>;
  };
  byLeague: Array<{ league: string; totalGraded: number; totalCorrect: number; accuracy: number }>;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const LEAGUES = ["ALL", "NBA", "EPL", "NFL", "MLB", "AFL", "NHL", "NRL"];

function resolvePick(machinePick: string, homeTeam: string, awayTeam: string): string {
  if (machinePick === "HOME") return homeTeam;
  if (machinePick === "AWAY") return awayTeam;
  if (machinePick === "DRAW") return "Draw";
  return machinePick;
}

function formatOdds(n: number | null): string | null {
  if (n == null) return null;
  return n > 0 ? `+${n}` : String(n);
}

function getPickOdds(row: ResultRow): string | null {
  if (row.machine_pick === "HOME") return formatOdds(row.home_moneyline);
  if (row.machine_pick === "AWAY") return formatOdds(row.away_moneyline);
  if (row.machine_pick === "DRAW") return formatOdds(row.draw_odds);
  return null;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "2-digit" });
}

// ── Subcomponents ─────────────────────────────────────────────────────────────

function SkeletonRow() {
  return (
    <div className="flex items-center gap-4 px-4 py-3 border-b border-border animate-pulse">
      <div className="h-2 w-12 bg-muted rounded" />
      <div className="flex-1 h-2 bg-muted rounded" />
      <div className="h-2 w-8 bg-muted rounded" />
      <div className="h-2 w-10 bg-muted rounded" />
      <div className="h-2 w-8 bg-muted rounded" />
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function Results() {
  usePageMeta("Track Record | PuntersForecast", "Every prediction ever made — full transparency on the AI's track record, accuracy, and calibration.");

  const [league, setLeague]   = useState("ALL");
  const [result, setResult]   = useState("all");
  const [page, setPage]       = useState(1);

  // Reset to page 1 when filters change
  function handleLeague(v: string) { setLeague(v); setPage(1); }
  function handleResult(v: string) { setResult(v); setPage(1); }

  const params = new URLSearchParams({ league, result, page: String(page) });

  const { data: resultsData, isLoading: resultsLoading } = useQuery<ResultsResponse>({
    queryKey: ["/api/results", league, result, page],
    queryFn: () => fetch(`/api/results?${params}`).then(r => r.json()),
    staleTime: 60_000,
  });

  const { data: accuracy } = useQuery<AccuracyData>({
    queryKey: ["/api/accuracy"],
    staleTime: 5 * 60_000,
  });

  const { data: brierTrend = [] } = useQuery<BrierPoint[]>({
    queryKey: ["/api/brier-trend"],
    staleTime: 10 * 60_000,
  });

  const rows    = resultsData?.data ?? [];
  const pag     = resultsData?.pagination;
  const overall = accuracy?.overall;
  const brier   = accuracy?.calibration?.brierScore;
  const buckets = accuracy?.calibration?.buckets ?? [];

  // Normalise brier trend for chart — show only months with >= 5 graded
  const brierChart = brierTrend.filter(b => b.total >= 5).map(b => ({
    month: b.month.slice(0, 7), // YYYY-MM
    brier: b.brier_score,
    total: b.total,
  }));

  // Confidence accuracy chart — compare predicted confidence vs actual hit rate
  const confChart = buckets.map(b => ({
    label: b.range + "%",
    confidence: parseInt(b.range.split("-")[0]) + 4.5, // midpoint
    actual: b.accuracy,
    total: b.total,
  }));

  const overallBrierColor = brier != null
    ? brier < 0.23 ? "#22c55e" : brier < 0.27 ? "#f59e0b" : "#ef4444"
    : "#71717a";

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 sm:px-6">

      {/* ── Page title ─────────────────────────────────────────────────── */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-1">
          <span className="font-mono text-[10px] tracking-widest text-muted-foreground">PUNTERSFORECAST · TRANSPARENCY</span>
        </div>
        <h1 className="font-mono text-2xl sm:text-3xl font-bold tracking-tight">TRACK RECORD</h1>
        <p className="text-sm text-muted-foreground mt-1 max-w-xl">
          Every prediction the machine has ever made — public, unedited, unfiltered. Updated daily.
        </p>
      </div>

      {/* ── Hero stats ─────────────────────────────────────────────────── */}
      <div className="border border-border grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border mb-6" data-testid="hero-stats">
        <div className="p-4 flex flex-col gap-1">
          <div className="font-mono text-[10px] tracking-widest text-muted-foreground">OVERALL</div>
          <div className={`font-mono text-2xl font-bold tabular-nums ${(overall?.accuracy ?? 0) >= 55 ? "text-green-500" : (overall?.accuracy ?? 0) < 50 ? "text-red-500" : ""}`} data-testid="stat-overall-accuracy">
            {overall?.accuracy ?? "—"}%
          </div>
          <div className="font-mono text-[10px] text-muted-foreground">{overall?.totalCorrect ?? "—"}/{overall?.totalGraded ?? "—"} graded</div>
        </div>

        <div className="p-4 flex flex-col gap-1">
          <div className="font-mono text-[10px] tracking-widest text-muted-foreground">BRIER SCORE</div>
          <div className="font-mono text-2xl font-bold tabular-nums" style={{ color: overallBrierColor }} data-testid="stat-brier">
            {brier != null ? brier.toFixed(3) : "—"}
          </div>
          <div className="font-mono text-[10px] text-muted-foreground">lower = better calibration</div>
        </div>

        <div className="p-4 flex flex-col gap-1">
          <div className="font-mono text-[10px] tracking-widest text-muted-foreground">LAST 7 DAYS</div>
          <div className={`font-mono text-2xl font-bold tabular-nums ${(accuracy?.recent7Days.accuracy ?? 0) >= 55 ? "text-green-500" : (accuracy?.recent7Days.accuracy ?? 0) < 50 ? "text-red-500" : ""}`} data-testid="stat-recent">
            {accuracy?.recent7Days.accuracy ?? "—"}%
          </div>
          <div className="font-mono text-[10px] text-muted-foreground">{accuracy?.recent7Days.totalCorrect ?? "—"}/{accuracy?.recent7Days.totalGraded ?? "—"} picks</div>
        </div>

        <div className="p-4 flex flex-col gap-1">
          <div className="font-mono text-[10px] tracking-widest text-muted-foreground">STREAK</div>
          <div className={`font-mono text-2xl font-bold tabular-nums ${(accuracy?.currentStreak ?? 0) >= 5 ? "text-green-500" : ""}`} data-testid="stat-streak">
            {accuracy?.currentStreak != null ? `${accuracy.currentStreak}W` : "—"}
          </div>
          <div className="font-mono text-[10px] text-muted-foreground">Best ever: {accuracy?.bestStreak ?? "—"}</div>
        </div>
      </div>

      {/* ── League accuracy strip ───────────────────────────────────────── */}
      {(accuracy?.byLeague?.length ?? 0) > 0 && (
        <div className="border border-border mb-6 overflow-x-auto" data-testid="league-accuracy-strip">
          <div className="flex min-w-max divide-x divide-border">
            {accuracy!.byLeague.map(lg => {
              const acc = lg.accuracy;
              return (
                <div key={lg.league} className="px-4 py-2 flex flex-col items-center gap-0.5" data-testid={`league-stat-${lg.league.toLowerCase()}`}>
                  <span className="font-mono text-[10px] tracking-widest text-muted-foreground">{lg.league}</span>
                  <span className={`font-mono text-sm font-bold tabular-nums ${acc >= 55 ? "text-green-500" : acc < 50 ? "text-red-500" : ""}`}>{acc}%</span>
                  <span className="font-mono text-[9px] text-muted-foreground/60">{lg.totalCorrect}/{lg.totalGraded}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Charts ─────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">

        {/* Brier score trend */}
        <div className="border border-border p-4" data-testid="chart-brier-trend">
          <div className="flex items-center gap-2 mb-1">
            <Activity className="w-3 h-3 text-muted-foreground" />
            <span className="font-mono text-[10px] tracking-widest text-muted-foreground">BRIER SCORE TREND</span>
          </div>
          <p className="text-[10px] text-muted-foreground/70 mb-3">Monthly calibration quality — lower is sharper</p>
          {brierChart.length === 0 ? (
            <div className="h-36 flex items-center justify-center text-muted-foreground text-xs font-mono">
              Accumulating data…
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={140}>
              <LineChart data={brierChart} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                <XAxis dataKey="month" tick={{ fontSize: 9, fontFamily: "monospace" }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 9, fontFamily: "monospace" }} tickLine={false} axisLine={false} domain={["auto", "auto"]} />
                <Tooltip
                  contentStyle={{ background: "hsl(var(--background))", border: "1px solid hsl(var(--border))", borderRadius: 4, fontSize: 11, fontFamily: "monospace" }}
                  formatter={(v: number) => [v.toFixed(3), "Brier"]}
                />
                <ReferenceLine y={0.25} stroke="hsl(var(--border))" strokeDasharray="4 2" />
                <Line type="monotone" dataKey="brier" stroke={overallBrierColor} strokeWidth={1.5} dot={{ r: 2, fill: overallBrierColor }} activeDot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Confidence → accuracy distribution */}
        <div className="border border-border p-4" data-testid="chart-confidence-accuracy">
          <div className="flex items-center gap-2 mb-1">
            <TrendingUp className="w-3 h-3 text-muted-foreground" />
            <span className="font-mono text-[10px] tracking-widest text-muted-foreground">CONFIDENCE VS ACCURACY</span>
          </div>
          <p className="text-[10px] text-muted-foreground/70 mb-3">Does higher confidence actually mean more wins?</p>
          {confChart.length === 0 ? (
            <div className="h-36 flex items-center justify-center text-muted-foreground text-xs font-mono">
              Accumulating data…
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={140}>
              <BarChart data={confChart} margin={{ top: 4, right: 8, left: -20, bottom: 0 }} barGap={2}>
                <XAxis dataKey="label" tick={{ fontSize: 9, fontFamily: "monospace" }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 9, fontFamily: "monospace" }} tickLine={false} axisLine={false} domain={[0, 100]} unit="%" />
                <Tooltip
                  contentStyle={{ background: "hsl(var(--background))", border: "1px solid hsl(var(--border))", borderRadius: 4, fontSize: 11, fontFamily: "monospace" }}
                  formatter={(v: number, name: string) => [`${v.toFixed(1)}%`, name === "confidence" ? "Expected" : "Actual"]}
                />
                <ReferenceLine y={50} stroke="hsl(var(--border))" strokeDasharray="4 2" />
                <Bar dataKey="confidence" name="Expected" fill="hsl(var(--muted))" radius={[2, 2, 0, 0]} />
                <Bar dataKey="actual" name="Actual" radius={[2, 2, 0, 0]}>
                  {confChart.map((entry, i) => (
                    <Cell key={i} fill={entry.actual >= entry.confidence ? "#22c55e" : "#ef4444"} fillOpacity={0.8} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* ── Filters ─────────────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 mb-4 flex-wrap" data-testid="results-filters">
        <Select value={league} onValueChange={handleLeague}>
          <SelectTrigger className="w-32" data-testid="filter-league">
            <SelectValue placeholder="League" />
          </SelectTrigger>
          <SelectContent>
            {LEAGUES.map(l => (
              <SelectItem key={l} value={l} data-testid={`option-league-${l.toLowerCase()}`}>{l === "ALL" ? "All leagues" : l}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={result} onValueChange={handleResult}>
          <SelectTrigger className="w-36" data-testid="filter-result">
            <SelectValue placeholder="Result" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All results</SelectItem>
            <SelectItem value="correct">Won</SelectItem>
            <SelectItem value="incorrect">Lost</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
          </SelectContent>
        </Select>

        {pag && (
          <span className="font-mono text-[10px] text-muted-foreground ml-auto">
            {pag.total.toLocaleString()} predictions
          </span>
        )}
      </div>

      {/* ── Prediction log table ────────────────────────────────────────── */}
      <div className="border border-border" data-testid="prediction-log">

        {/* Table header */}
        <div className="hidden sm:grid grid-cols-[100px_1fr_60px_100px_60px_80px_80px] gap-2 px-4 py-2 border-b border-border bg-muted/30">
          {["DATE", "MATCH", "LGE", "PICK", "CONF", "ODDS", "RESULT"].map(h => (
            <span key={h} className="font-mono text-[9px] tracking-widest text-muted-foreground">{h}</span>
          ))}
        </div>

        {resultsLoading ? (
          Array.from({ length: 12 }).map((_, i) => <SkeletonRow key={i} />)
        ) : rows.length === 0 ? (
          <div className="px-4 py-12 text-center font-mono text-xs text-muted-foreground">
            No predictions match these filters.
          </div>
        ) : (
          rows.map((row, i) => {
            const pick        = resolvePick(row.machine_pick, row.home_team_name, row.away_team_name);
            const odds        = getPickOdds(row);
            const isCorrect   = row.is_machine_correct;
            const isPending   = isCorrect === null;
            const hasScore    = row.score_home != null && row.score_away != null;
            const score       = hasScore ? `${row.score_home}–${row.score_away}` : null;
            const isLast      = i === rows.length - 1;

            return (
              <div
                key={row.prediction_id}
                className={`grid grid-cols-[1fr_auto] sm:grid-cols-[100px_1fr_60px_100px_60px_80px_80px] gap-x-2 gap-y-0.5 items-center px-4 py-3 font-mono text-xs ${!isLast ? "border-b border-border" : ""} ${isCorrect === true ? "bg-green-500/[0.03]" : isCorrect === false ? "bg-red-500/[0.03]" : ""}`}
                data-testid={`prediction-row-${row.prediction_id}`}
              >
                {/* Date */}
                <span className="text-muted-foreground text-[10px] hidden sm:block">{formatDate(row.start_time)}</span>

                {/* Match */}
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="truncate text-foreground">{row.home_team_name} <span className="text-muted-foreground">vs</span> {row.away_team_name}</span>
                  <span className="text-[9px] text-muted-foreground sm:hidden">{formatDate(row.start_time)} · {row.league}</span>
                </div>

                {/* League */}
                <span className="text-muted-foreground text-[10px] tracking-widest hidden sm:block">{row.league}</span>

                {/* Pick */}
                <span className="truncate text-foreground font-medium hidden sm:block" data-testid={`pick-${row.prediction_id}`}>{pick}</span>

                {/* Confidence */}
                <div className="hidden sm:flex flex-col gap-0.5">
                  <span className={`tabular-nums font-bold ${row.confidence_pct >= 70 ? "text-green-500" : row.confidence_pct >= 60 ? "" : "text-muted-foreground"}`}>
                    {row.confidence_pct}%
                  </span>
                </div>

                {/* Odds */}
                <span className="tabular-nums text-muted-foreground hidden sm:block">{odds ?? "—"}</span>

                {/* Result */}
                <div className="flex items-center gap-1 justify-end sm:justify-start">
                  {isPending ? (
                    <>
                      <Minus className="w-3 h-3 text-muted-foreground shrink-0" />
                      <span className="text-muted-foreground text-[10px] hidden sm:inline">{score ?? "TBD"}</span>
                    </>
                  ) : isCorrect ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0" />
                      <span className="text-green-500 text-[10px] hidden sm:inline">{score}</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                      <span className="text-red-500 text-[10px] hidden sm:inline">{score}</span>
                    </>
                  )}
                  {/* Mobile: show pick + confidence inline */}
                  <span className="sm:hidden text-[10px] text-muted-foreground ml-1">{row.confidence_pct}%</span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ── Pagination ──────────────────────────────────────────────────── */}
      {pag && pag.totalPages > 1 && (
        <div className="flex items-center justify-between mt-4 font-mono text-xs" data-testid="pagination">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage(p => Math.max(1, p - 1))}
            disabled={page === 1}
            data-testid="button-prev-page"
          >
            Previous
          </Button>
          <span className="text-muted-foreground">
            Page {pag.page} of {pag.totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage(p => Math.min(pag.totalPages, p + 1))}
            disabled={page >= pag.totalPages}
            data-testid="button-next-page"
          >
            Next
          </Button>
        </div>
      )}

      {/* ── Footer note ─────────────────────────────────────────────────── */}
      <div className="mt-8 pt-4 border-t border-border">
        <p className="font-mono text-[10px] text-muted-foreground/60 text-center">
          All picks generated before the match starts. No retroactive edits. Accuracy figures updated nightly.
        </p>
      </div>
    </div>
  );
}
