import { useQuery } from "@tanstack/react-query";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useState } from "react";
import { CheckCircle2, XCircle, Minus, TrendingUp, Activity, ArrowUpDown } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataCoverageBox } from "@/components/DataCoverageBox";
import { Input } from "@/components/ui/input";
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
  match_status: string;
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
  clv?: {
    overall: { graded: number; beatClosePct: number; meanClv: number } | null;
    recent7Days: { graded: number; beatClosePct: number; meanClv: number } | null;
  };
}

interface PropLedgerRow {
  id: string;
  playerName: string;
  matchId: string;
  propType: string;
  contextTags: Record<string, unknown> | null;
  predictedValue: number;
  confidence: string;
  sampleSizeAtPrediction: number;
  actualValue: number | null;
  errorMargin: number | null;
  wasCorrect: boolean | null;
  createdAt: string;
  gradedAt: string | null;
  matchStartTime: string | null;
  homeTeamName: string | null;
  awayTeamName: string | null;
}

interface PropLedgerResponse {
  data: PropLedgerRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface ScoreLedgerRow {
  id: string;
  matchId: string;
  league: string;
  predictedHomeScore: number;
  predictedAwayScore: number;
  predictedTotal: number;
  contextTags: Record<string, unknown> | null;
  actualHomeScore: number | null;
  actualAwayScore: number | null;
  actualTotal: number | null;
  homeError: number | null;
  awayError: number | null;
  totalError: number | null;
  createdAt: string;
  gradedAt: string | null;
  matchStartTime: string | null;
  homeTeamName: string | null;
  awayTeamName: string | null;
}

interface ScoreLedgerResponse {
  data: ScoreLedgerRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface PropMAERow {
  player_name: string;
  prop_type: string;
  sample_size: number;
  mae: number;
  bias: number;
  correct_count: number;
  graded_count: number;
  last_graded: string | null;
}

interface ScoreMAERow {
  league: string;
  sample_size: number;
  total_mae: number;
  home_mae: number;
  away_mae: number;
  total_bias: number;
  last_graded: string | null;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const LEAGUES = ["ALL", "NBA", "EPL", "NFL", "MLB", "AFL", "NHL", "NRL"];
const PROP_TYPES = ["all", "points", "rebounds", "assists", "threes", "steals", "blocks"];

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

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(diff / 3600000);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(diff / 86400000);
  return `${days}d ago`;
}

function fmtNum(n: number | null | undefined, decimals = 1): string {
  if (n == null) return "—";
  return n.toFixed(decimals);
}

function signedNum(n: number | null | undefined, decimals = 1): string {
  if (n == null) return "—";
  const s = Math.abs(n).toFixed(decimals);
  return n > 0 ? `+${s}` : n < 0 ? `-${s}` : s;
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

function StatCard({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="p-4 flex flex-col gap-1">
      <div className="font-mono text-[10px] tracking-widest text-muted-foreground">{label}</div>
      <div className={`font-mono text-2xl font-bold tabular-nums ${color ?? ""}`}>{value}</div>
      {sub && <div className="font-mono text-[10px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

// ── Match Predictions tab ─────────────────────────────────────────────────────

function matchStatusLabel(s: string): { label: string; color: string } {
  const u = (s ?? "").toUpperCase();
  if (u === "LIVE" || u === "IN_PROGRESS")       return { label: "LIVE",      color: "text-red-500" };
  if (u === "PROVISIONAL")                       return { label: "LIVE",      color: "text-red-500" };
  if (u === "FINAL" || u === "COMPLETED")        return { label: "COMPLETED", color: "text-muted-foreground" };
  return { label: "UPCOMING", color: "text-blue-400" };
}

function MatchPredictionsTab() {
  const [league, setLeague]   = useState("ALL");
  const [result, setResult]   = useState("all");
  const [status, setStatus]   = useState("all");
  const [page, setPage]       = useState(1);

  function handleLeague(v: string) { setLeague(v); setPage(1); }
  function handleResult(v: string) { setResult(v); setPage(1); }
  function handleStatus(v: string) { setStatus(v); setPage(1); }

  const params = new URLSearchParams({ league, result, status, page: String(page) });

  const { data: resultsData, isLoading: resultsLoading } = useQuery<ResultsResponse>({
    queryKey: ["/api/results", league, result, status, page],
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

  const brierChart = brierTrend.filter(b => b.total >= 5).map(b => ({
    month: b.month.slice(0, 7),
    brier: b.brier_score,
    total: b.total,
  }));

  const confChart = buckets.map(b => ({
    label: b.range + "%",
    confidence: parseInt(b.range.split("-")[0]) + 4.5,
    actual: b.accuracy,
    total: b.total,
  }));

  const overallBrierColor = brier != null
    ? brier < 0.23 ? "#22c55e" : brier < 0.27 ? "#f59e0b" : "#ef4444"
    : "#71717a";

  return (
    <div>
      {/* Hero stats */}
      {(() => {
        const clvOverall = accuracy?.clv?.overall ?? null;
        const showClv = clvOverall != null && clvOverall.graded >= 10;
        const gridCols = showClv ? "sm:grid-cols-5" : "sm:grid-cols-4";
        const clvColor = clvOverall
          ? clvOverall.beatClosePct >= 55 ? "text-green-500"
            : clvOverall.beatClosePct < 50 ? "text-red-500"
            : ""
          : "";
        return (
          <div className={`border border-border grid grid-cols-2 ${gridCols} divide-y sm:divide-y-0 sm:divide-x divide-border mb-6`} data-testid="hero-stats">
            <StatCard
              label="OVERALL"
              value={`${overall?.accuracy ?? "—"}%`}
              sub={`${overall?.totalCorrect ?? "—"}/${overall?.totalGraded ?? "—"} graded`}
              color={(overall?.accuracy ?? 0) >= 55 ? "text-green-500" : (overall?.accuracy ?? 0) < 50 ? "text-red-500" : ""}
            />
            <StatCard
              label="BRIER SCORE"
              value={brier != null ? brier.toFixed(3) : "—"}
              sub="lower = better calibration"
              color=""
            />
            <StatCard
              label="LAST 7 DAYS"
              value={`${accuracy?.recent7Days.accuracy ?? "—"}%`}
              sub={`${accuracy?.recent7Days.totalCorrect ?? "—"}/${accuracy?.recent7Days.totalGraded ?? "—"} picks`}
              color={(accuracy?.recent7Days.accuracy ?? 0) >= 55 ? "text-green-500" : (accuracy?.recent7Days.accuracy ?? 0) < 50 ? "text-red-500" : ""}
            />
            <StatCard
              label="STREAK"
              value={accuracy?.currentStreak != null ? `${accuracy.currentStreak}W` : "—"}
              sub={`Best ever: ${accuracy?.bestStreak ?? "—"}`}
              color={(accuracy?.currentStreak ?? 0) >= 5 ? "text-green-500" : ""}
            />
            {showClv && clvOverall && (
              <StatCard
                label="BEAT CLOSE"
                value={`${clvOverall.beatClosePct}%`}
                sub={`${clvOverall.graded} graded · avg ${clvOverall.meanClv > 0 ? "+" : ""}${clvOverall.meanClv}`}
                color={clvColor}
              />
            )}
          </div>
        );
      })()}

      {/* League strip */}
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

      {/* Charts */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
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
                <Tooltip contentStyle={{ background: "hsl(var(--background))", border: "1px solid hsl(var(--border))", borderRadius: 4, fontSize: 11, fontFamily: "monospace" }} formatter={(v: number) => [v.toFixed(3), "Brier"]} />
                <ReferenceLine y={0.25} stroke="hsl(var(--border))" strokeDasharray="4 2" />
                <Line type="monotone" dataKey="brier" stroke={overallBrierColor} strokeWidth={1.5} dot={{ r: 2, fill: overallBrierColor }} activeDot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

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
                <Tooltip contentStyle={{ background: "hsl(var(--background))", border: "1px solid hsl(var(--border))", borderRadius: 4, fontSize: 11, fontFamily: "monospace" }} formatter={(v: number, name: string) => [`${v.toFixed(1)}%`, name === "confidence" ? "Expected" : "Actual"]} />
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

      {/* Filters */}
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
        <Select value={status} onValueChange={handleStatus}>
          <SelectTrigger className="w-36" data-testid="filter-status">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All matches</SelectItem>
            <SelectItem value="upcoming">Upcoming</SelectItem>
            <SelectItem value="live">Live</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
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

      {/* Prediction log */}
      <div className="border border-border" data-testid="prediction-log">
        <div className="hidden sm:grid grid-cols-[90px_70px_1fr_60px_100px_60px_80px_80px] gap-2 px-4 py-2 border-b border-border bg-muted/30">
          {["DATE", "STATUS", "MATCH", "LGE", "PICK", "CONF", "ODDS", "RESULT"].map(h => (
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
            const pick      = resolvePick(row.machine_pick, row.home_team_name, row.away_team_name);
            const odds      = getPickOdds(row);
            const isCorrect = row.is_machine_correct;
            const isPending = isCorrect === null;
            const hasScore  = row.score_home != null && row.score_away != null;
            const score     = hasScore ? `${row.score_home}–${row.score_away}` : null;
            const isLast    = i === rows.length - 1;
            const statusInfo = matchStatusLabel(row.match_status ?? "");
            return (
              <div
                key={row.prediction_id}
                className={`grid grid-cols-[1fr_auto] sm:grid-cols-[90px_70px_1fr_60px_100px_60px_80px_80px] gap-x-2 gap-y-0.5 items-center px-4 py-3 font-mono text-xs ${!isLast ? "border-b border-border" : ""} ${isCorrect === true ? "bg-green-500/[0.03]" : isCorrect === false ? "bg-red-500/[0.03]" : ""}`}
                data-testid={`prediction-row-${row.prediction_id}`}
              >
                <span className="text-muted-foreground text-[10px] hidden sm:block">{formatDate(row.start_time)}</span>
                <span className={`font-mono text-[9px] font-bold tracking-widest hidden sm:block ${statusInfo.color}`} data-testid={`status-${row.prediction_id}`}>
                  {statusInfo.label}
                </span>
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="truncate text-foreground">{row.home_team_name} <span className="text-muted-foreground">vs</span> {row.away_team_name}</span>
                  <span className="text-[9px] sm:hidden flex items-center gap-1.5">
                    <span className="text-muted-foreground">{formatDate(row.start_time)} · {row.league}</span>
                    <span className={`font-bold ${statusInfo.color}`}>{statusInfo.label}</span>
                  </span>
                </div>
                <span className="text-muted-foreground text-[10px] tracking-widest hidden sm:block">{row.league}</span>
                <span className="truncate text-foreground font-medium hidden sm:block" data-testid={`pick-${row.prediction_id}`}>{pick}</span>
                <div className="hidden sm:flex flex-col gap-0.5">
                  <span className={`tabular-nums font-bold ${row.confidence_pct >= 70 ? "text-green-500" : row.confidence_pct >= 60 ? "" : "text-muted-foreground"}`}>
                    {row.confidence_pct}%
                  </span>
                  {row.analysis_at && (
                    <span className="text-[9px] text-muted-foreground/60 tabular-nums" title={`Generated: ${new Date(row.analysis_at).toLocaleString()}`}>
                      gen {formatRelativeTime(row.analysis_at)}
                    </span>
                  )}
                </div>
                <span className="tabular-nums text-muted-foreground hidden sm:block">{odds ?? "—"}</span>
                <div className="flex items-center gap-1 justify-end sm:justify-start">
                  {isPending ? (
                    <><Minus className="w-3 h-3 text-muted-foreground shrink-0" /><span className="text-muted-foreground text-[10px] hidden sm:inline">{score ?? "TBD"}</span></>
                  ) : isCorrect ? (
                    <><CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0" /><span className="text-green-500 text-[10px] hidden sm:inline">{score}</span></>
                  ) : (
                    <><XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" /><span className="text-red-500 text-[10px] hidden sm:inline">{score}</span></>
                  )}
                  <span className="sm:hidden text-[10px] text-muted-foreground ml-1">{row.confidence_pct}%</span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {pag && pag.totalPages > 1 && (
        <div className="flex items-center justify-between mt-4 font-mono text-xs" data-testid="pagination">
          <Button variant="outline" size="sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} data-testid="button-prev-page">Previous</Button>
          <span className="text-muted-foreground">Page {pag.page} of {pag.totalPages}</span>
          <Button variant="outline" size="sm" onClick={() => setPage(p => Math.min(pag.totalPages, p + 1))} disabled={page >= pag.totalPages} data-testid="button-next-page">Next</Button>
        </div>
      )}
    </div>
  );
}

// ── Player Props tab ──────────────────────────────────────────────────────────

function PlayerPropsTab() {
  const [player, setPlayer]     = useState("");
  const [propType, setPropType] = useState("all");
  const [correct, setCorrect]   = useState("all");
  const [league, setLeague]     = useState("ALL");
  const [page, setPage]         = useState(1);

  function resetPage() { setPage(1); }

  const params = new URLSearchParams({
    page: String(page),
    ...(player ? { player } : {}),
    ...(propType !== "all" ? { prop_type: propType } : {}),
    ...(correct !== "all" ? { correct } : {}),
    ...(league !== "ALL" ? { league } : {}),
  });

  const { data: ledger, isLoading } = useQuery<PropLedgerResponse>({
    queryKey: ["/api/prop-ledger", player, propType, correct, league, page],
    queryFn: () => fetch(`/api/prop-ledger?${params}`).then(r => r.json()),
    staleTime: 60_000,
  });

  const { data: maeRows = [] } = useQuery<PropMAERow[]>({
    queryKey: ["/api/prop-mae"],
    staleTime: 5 * 60_000,
  });

  const rows = ledger?.data ?? [];
  const pag  = ledger?.pagination;

  // Summary stats from graded rows
  const graded  = rows.filter(r => r.gradedAt != null);
  const correct_ = graded.filter(r => r.wasCorrect === true);
  const maes    = graded.map(r => Math.abs(r.errorMargin ?? 0));
  const overallMAE = maes.length > 0 ? maes.reduce((a, b) => a + b, 0) / maes.length : null;

  // Total graded across all pages (from pagination total if no filter) — use count from filtered total
  const totalGraded    = pag?.total ?? 0;
  const correctPct     = graded.length > 0 ? Math.round((correct_.length / graded.length) * 100) : null;

  return (
    <div>
      {/* Tamper-proof note */}
      <div className="border border-border bg-muted/20 rounded-md px-4 py-3 mb-6">
        <p className="font-mono text-xs text-muted-foreground">
          <span className="text-foreground font-semibold">Tamper-proof ledger.</span>{" "}
          Every prediction written to the database before the match starts (
          <span className="font-mono">created_at</span> timestamp). Graded mechanically after each game using official box scores. No human involvement.
        </p>
      </div>

      {/* MAE summary — top players by accuracy */}
      {maeRows.length > 0 && (
        <div className="mb-6">
          <p className="font-mono text-[10px] tracking-widest text-muted-foreground mb-2">NBA PLAYER PROP MAE — TOP ACCURACY (min 5 graded)</p>
          <div className="border border-border overflow-x-auto">
            <div className="grid grid-cols-[1fr_80px_60px_70px_70px_60px] gap-2 px-3 py-2 border-b border-border bg-muted/30 min-w-max">
              {["PLAYER", "PROP", "SAMPLES", "MAE", "BIAS", "CORRECT"].map(h => (
                <span key={h} className="font-mono text-[9px] tracking-widest text-muted-foreground">{h}</span>
              ))}
            </div>
            {maeRows.slice(0, 15).map((row, i) => (
              <div
                key={`${row.player_name}-${row.prop_type}`}
                className={`grid grid-cols-[1fr_80px_60px_70px_70px_60px] gap-2 px-3 py-2 font-mono text-xs min-w-max ${i < maeRows.slice(0, 15).length - 1 ? "border-b border-border" : ""}`}
                data-testid={`mae-row-${i}`}
              >
                <span className="text-foreground truncate">{row.player_name}</span>
                <span className="text-muted-foreground capitalize">{row.prop_type}</span>
                <span className="tabular-nums text-muted-foreground">{row.sample_size}</span>
                <span className={`tabular-nums font-semibold ${row.mae <= 2.5 ? "text-green-500" : row.mae <= 4.0 ? "" : "text-red-500"}`}>
                  ±{fmtNum(row.mae)}
                </span>
                <span className={`tabular-nums ${Math.abs(row.bias) <= 1 ? "text-muted-foreground" : row.bias > 0 ? "text-blue-400" : "text-orange-400"}`}>
                  {signedNum(row.bias)}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {row.graded_count > 0 ? `${Math.round((row.correct_count / row.graded_count) * 100)}%` : "—"}
                </span>
              </div>
            ))}
          </div>
          <p className="font-mono text-[9px] text-muted-foreground/60 mt-1">
            MAE = Mean Absolute Error (lower = more accurate). Bias: positive = model underpredicts, negative = overpredicts.
          </p>
        </div>
      )}

      {/* Filters */}
      <div className="flex items-center gap-3 mb-4 flex-wrap" data-testid="prop-filters">
        <Select value={league} onValueChange={v => { setLeague(v); resetPage(); }}>
          <SelectTrigger className="w-28" data-testid="filter-prop-league">
            <SelectValue placeholder="Sport" />
          </SelectTrigger>
          <SelectContent>
            {LEAGUES.map(l => (
              <SelectItem key={l} value={l}>{l === "ALL" ? "All sports" : l}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          placeholder="Player name…"
          value={player}
          onChange={e => { setPlayer(e.target.value); resetPage(); }}
          className="w-40 font-mono text-xs h-9"
          data-testid="input-player-filter"
        />
        <Select value={propType} onValueChange={v => { setPropType(v); resetPage(); }}>
          <SelectTrigger className="w-32" data-testid="filter-prop-type">
            <SelectValue placeholder="Prop type" />
          </SelectTrigger>
          <SelectContent>
            {PROP_TYPES.map(t => (
              <SelectItem key={t} value={t}>{t === "all" ? "All props" : t}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={correct} onValueChange={v => { setCorrect(v); resetPage(); }}>
          <SelectTrigger className="w-32" data-testid="filter-correct">
            <SelectValue placeholder="Result" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All results</SelectItem>
            <SelectItem value="true">Correct</SelectItem>
            <SelectItem value="false">Incorrect</SelectItem>
          </SelectContent>
        </Select>
        {pag && (
          <span className="font-mono text-[10px] text-muted-foreground ml-auto">
            {pag.total.toLocaleString()} predictions
          </span>
        )}
      </div>

      {/* Prop ledger table */}
      <div className="border border-border" data-testid="prop-ledger">
        <div className="hidden sm:grid grid-cols-[110px_1fr_80px_80px_70px_70px_70px_60px] gap-2 px-3 py-2 border-b border-border bg-muted/30">
          {["WRITTEN AT", "MATCH", "PLAYER", "PROP", "PRED", "ACTUAL", "ERROR", "✓/✗"].map(h => (
            <span key={h} className="font-mono text-[9px] tracking-widest text-muted-foreground">{h}</span>
          ))}
        </div>
        {isLoading ? (
          Array.from({ length: 10 }).map((_, i) => <SkeletonRow key={i} />)
        ) : rows.length === 0 ? (
          <div className="px-4 py-12 text-center font-mono text-xs text-muted-foreground">
            No predictions match these filters.
          </div>
        ) : (
          rows.map((row, i) => {
            const isGraded  = row.gradedAt != null;
            const isCorrect = row.wasCorrect;
            const isLast    = i === rows.length - 1;
            const match     = row.homeTeamName && row.awayTeamName
              ? `${row.homeTeamName} vs ${row.awayTeamName}`
              : row.matchId.slice(0, 10) + "…";
            return (
              <div
                key={row.id}
                className={`grid grid-cols-[1fr_auto] sm:grid-cols-[110px_1fr_80px_80px_70px_70px_70px_60px] gap-x-2 gap-y-0.5 items-center px-3 py-3 font-mono text-xs ${!isLast ? "border-b border-border" : ""} ${isCorrect === true ? "bg-green-500/[0.03]" : isCorrect === false ? "bg-red-500/[0.03]" : ""}`}
                data-testid={`prop-row-${row.id}`}
              >
                <span className="text-muted-foreground text-[10px] hidden sm:block">{formatDate(row.createdAt)}</span>
                <span className="truncate text-foreground hidden sm:block">{match}</span>
                <span className="truncate text-foreground font-medium hidden sm:block">{row.playerName}</span>
                <span className="text-muted-foreground capitalize hidden sm:block">{row.propType}</span>
                <span className="tabular-nums hidden sm:block">{fmtNum(row.predictedValue)}</span>
                <span className={`tabular-nums hidden sm:block ${!isGraded ? "text-muted-foreground" : ""}`}>
                  {isGraded ? fmtNum(row.actualValue) : "TBD"}
                </span>
                <span className={`tabular-nums hidden sm:block ${row.errorMargin == null ? "text-muted-foreground" : Math.abs(row.errorMargin) <= 2 ? "text-green-500" : Math.abs(row.errorMargin) <= 5 ? "" : "text-red-500"}`}>
                  {row.errorMargin != null ? signedNum(row.errorMargin) : "—"}
                </span>
                {/* Mobile: condensed */}
                <div className="sm:hidden flex flex-col gap-0.5 min-w-0">
                  <span className="truncate text-foreground">{row.playerName} · {row.propType}</span>
                  <span className="text-[9px] text-muted-foreground">{match} · {formatDate(row.createdAt)}</span>
                </div>
                <div className="flex items-center gap-1 justify-end sm:justify-start">
                  {!isGraded ? (
                    <Minus className="w-3 h-3 text-muted-foreground shrink-0" />
                  ) : isCorrect ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {pag && pag.totalPages > 1 && (
        <div className="flex items-center justify-between mt-4 font-mono text-xs">
          <Button variant="outline" size="sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} data-testid="button-prop-prev">Previous</Button>
          <span className="text-muted-foreground">Page {pag.page} of {pag.totalPages}</span>
          <Button variant="outline" size="sm" onClick={() => setPage(p => Math.min(pag.totalPages, p + 1))} disabled={page >= pag.totalPages} data-testid="button-prop-next">Next</Button>
        </div>
      )}
    </div>
  );
}

// ── Score Predictions tab ─────────────────────────────────────────────────────

function ScorePredictionsTab() {
  const [page, setPage]     = useState(1);
  const [league, setLeague] = useState("ALL");

  function resetPage() { setPage(1); }

  const params = new URLSearchParams({
    page: String(page),
    ...(league !== "ALL" ? { league } : {}),
  });

  const { data: ledger, isLoading } = useQuery<ScoreLedgerResponse>({
    queryKey: ["/api/score-ledger", league, page],
    queryFn: () => fetch(`/api/score-ledger?${params}`).then(r => r.json()),
    staleTime: 60_000,
  });

  const { data: maeRows = [] } = useQuery<ScoreMAERow[]>({
    queryKey: ["/api/score-mae"],
    staleTime: 5 * 60_000,
  });

  const rows = ledger?.data ?? [];
  const pag  = ledger?.pagination;

  return (
    <div>
      {/* Tamper-proof note */}
      <div className="border border-border bg-muted/20 rounded-md px-4 py-3 mb-6">
        <p className="font-mono text-xs text-muted-foreground">
          <span className="text-foreground font-semibold">Tamper-proof ledger.</span>{" "}
          Score predictions written before match starts. Graded mechanically against official final scores. Error margin = actual − predicted.
        </p>
      </div>

      {/* MAE summary */}
      {maeRows.length > 0 && (
        <div className="mb-6">
          <p className="font-mono text-[10px] tracking-widest text-muted-foreground mb-2">SCORE PREDICTION MAE BY LEAGUE</p>
          <div className="border border-border overflow-x-auto">
            <div className="grid grid-cols-[80px_80px_80px_80px_80px_80px] gap-2 px-3 py-2 border-b border-border bg-muted/30 min-w-max">
              {["LEAGUE", "SAMPLES", "TOTAL MAE", "HOME MAE", "AWAY MAE", "BIAS"].map(h => (
                <span key={h} className="font-mono text-[9px] tracking-widest text-muted-foreground">{h}</span>
              ))}
            </div>
            {maeRows.map((row, i) => (
              <div
                key={row.league}
                className={`grid grid-cols-[80px_80px_80px_80px_80px_80px] gap-2 px-3 py-2 font-mono text-xs min-w-max ${i < maeRows.length - 1 ? "border-b border-border" : ""}`}
                data-testid={`score-mae-row-${row.league}`}
              >
                <span className="text-foreground font-semibold">{row.league}</span>
                <span className="tabular-nums text-muted-foreground">{row.sample_size}</span>
                <span className={`tabular-nums font-semibold ${row.total_mae <= 7 ? "text-green-500" : row.total_mae <= 12 ? "" : "text-red-500"}`}>
                  ±{fmtNum(row.total_mae)}
                </span>
                <span className="tabular-nums text-muted-foreground">±{fmtNum(row.home_mae)}</span>
                <span className="tabular-nums text-muted-foreground">±{fmtNum(row.away_mae)}</span>
                <span className={`tabular-nums ${Math.abs(row.total_bias) <= 2 ? "text-muted-foreground" : row.total_bias > 0 ? "text-blue-400" : "text-orange-400"}`}>
                  {signedNum(row.total_bias)}
                </span>
              </div>
            ))}
          </div>
          <p className="font-mono text-[9px] text-muted-foreground/60 mt-1">
            MAE = Mean Absolute Error in points. Bias: positive = model underpredicts totals, negative = overpredicts.
          </p>
        </div>
      )}

      {/* Filters */}
      <div className="flex items-center gap-3 mb-4 flex-wrap" data-testid="score-filters">
        <Select value={league} onValueChange={v => { setLeague(v); resetPage(); }}>
          <SelectTrigger className="w-28" data-testid="filter-score-league">
            <SelectValue placeholder="Sport" />
          </SelectTrigger>
          <SelectContent>
            {LEAGUES.map(l => (
              <SelectItem key={l} value={l}>{l === "ALL" ? "All sports" : l}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {pag && (
          <span className="font-mono text-[10px] text-muted-foreground ml-auto">
            {pag.total.toLocaleString()} predictions
          </span>
        )}
      </div>

      {/* Score ledger table */}

      <div className="border border-border" data-testid="score-ledger">
        <div className="hidden sm:grid grid-cols-[110px_1fr_110px_110px_80px_80px_80px] gap-2 px-3 py-2 border-b border-border bg-muted/30">
          {["WRITTEN AT", "MATCH", "PRED HOME", "PRED AWAY", "ACTUAL", "TOTAL ERR", "STATUS"].map(h => (
            <span key={h} className="font-mono text-[9px] tracking-widest text-muted-foreground">{h}</span>
          ))}
        </div>
        {isLoading ? (
          Array.from({ length: 10 }).map((_, i) => <SkeletonRow key={i} />)
        ) : rows.length === 0 ? (
          <div className="px-4 py-12 text-center font-mono text-xs text-muted-foreground">
            No score predictions yet. They will appear here as the model generates them.
          </div>
        ) : (
          rows.map((row, i) => {
            const isGraded  = row.gradedAt != null;
            const isLast    = i === rows.length - 1;
            const match     = row.homeTeamName && row.awayTeamName
              ? `${row.homeTeamName} vs ${row.awayTeamName}`
              : row.matchId.slice(0, 10) + "…";
            const totalErrAbs = row.totalError != null ? Math.abs(row.totalError) : null;
            return (
              <div
                key={row.id}
                className={`grid grid-cols-[1fr_auto] sm:grid-cols-[110px_1fr_110px_110px_80px_80px_80px] gap-x-2 gap-y-0.5 items-center px-3 py-3 font-mono text-xs ${!isLast ? "border-b border-border" : ""}`}
                data-testid={`score-row-${row.id}`}
              >
                <span className="text-muted-foreground text-[10px] hidden sm:block">{formatDate(row.createdAt)}</span>
                <span className="truncate text-foreground hidden sm:block">{match}</span>
                <span className="tabular-nums hidden sm:block">
                  {fmtNum(row.predictedHomeScore, 0)}
                  {isGraded && row.actualHomeScore != null && (
                    <span className="text-muted-foreground ml-1">({row.actualHomeScore})</span>
                  )}
                </span>
                <span className="tabular-nums hidden sm:block">
                  {fmtNum(row.predictedAwayScore, 0)}
                  {isGraded && row.actualAwayScore != null && (
                    <span className="text-muted-foreground ml-1">({row.actualAwayScore})</span>
                  )}
                </span>
                <span className="tabular-nums text-muted-foreground hidden sm:block">
                  {isGraded && row.actualTotal != null ? `${row.actualTotal}` : "TBD"}
                </span>
                <span className={`tabular-nums hidden sm:block ${totalErrAbs == null ? "text-muted-foreground" : totalErrAbs <= 5 ? "text-green-500" : totalErrAbs <= 12 ? "" : "text-red-500"}`}>
                  {row.totalError != null ? signedNum(row.totalError, 0) : "—"}
                </span>
                {/* Mobile condensed */}
                <div className="sm:hidden flex flex-col gap-0.5 min-w-0">
                  <span className="truncate text-foreground">{match}</span>
                  <span className="text-[9px] text-muted-foreground">{formatDate(row.createdAt)}</span>
                </div>
                <div className="flex items-center">
                  {!isGraded ? (
                    <span className="text-[9px] font-mono text-muted-foreground">PENDING</span>
                  ) : (
                    <span className={`text-[9px] font-mono font-semibold ${totalErrAbs != null && totalErrAbs <= 7 ? "text-green-500" : "text-muted-foreground"}`}>
                      {totalErrAbs != null && totalErrAbs <= 7 ? "SHARP" : "GRADED"}
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {pag && pag.totalPages > 1 && (
        <div className="flex items-center justify-between mt-4 font-mono text-xs">
          <Button variant="outline" size="sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} data-testid="button-score-prev">Previous</Button>
          <span className="text-muted-foreground">Page {pag.page} of {pag.totalPages}</span>
          <Button variant="outline" size="sm" onClick={() => setPage(p => Math.min(pag.totalPages, p + 1))} disabled={page >= pag.totalPages} data-testid="button-score-next">Next</Button>
        </div>
      )}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function Results() {
  usePageMeta("Track Record | PuntersForecast", "Every prediction ever made — full transparency on the AI's track record, accuracy, calibration, and MAE. Updated daily.");

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 sm:px-6">

      {/* Page title */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-1">
          <span className="font-mono text-[10px] tracking-widest text-muted-foreground">PUNTERSFORECAST · TRANSPARENCY</span>
        </div>
        <h1 className="font-mono text-2xl sm:text-3xl font-bold tracking-tight">TRACK RECORD</h1>
        <p className="text-sm text-muted-foreground mt-1 max-w-xl">
          Every prediction the machine has ever made — public, unedited, unfiltered. Written to the DB before match start. Updated daily.
        </p>
      </div>

      {/* Data coverage by sport */}
      <DataCoverageBox />

      {/* Three-tab layout */}
      <Tabs defaultValue="match-predictions">
        <TabsList className="mb-6" data-testid="results-tabs">
          <TabsTrigger value="match-predictions" className="font-mono text-xs" data-testid="tab-match-predictions">
            Match Predictions
          </TabsTrigger>
          <TabsTrigger value="player-props" className="font-mono text-xs" data-testid="tab-player-props">
            Player Props
          </TabsTrigger>
          <TabsTrigger value="score-predictions" className="font-mono text-xs" data-testid="tab-score-predictions">
            Score Predictions
          </TabsTrigger>
        </TabsList>

        <TabsContent value="match-predictions">
          <MatchPredictionsTab />
        </TabsContent>

        <TabsContent value="player-props">
          <PlayerPropsTab />
        </TabsContent>

        <TabsContent value="score-predictions">
          <ScorePredictionsTab />
        </TabsContent>
      </Tabs>

      {/* Footer note */}
      <div className="mt-8 pt-4 border-t border-border">
        <p className="font-mono text-[10px] text-muted-foreground/60 text-center">
          All picks generated before the match starts. No retroactive edits. Accuracy figures updated nightly. MAE graded mechanically against official results.
        </p>
      </div>
    </div>
  );
}
