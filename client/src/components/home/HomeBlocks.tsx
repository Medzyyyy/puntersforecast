import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useEffect, useMemo, useState } from "react";
import {
  Cpu,
  Activity,
  Zap,
  Flame,
  ChevronRight,
  TrendingDown,
  TrendingUp,
  AlertTriangle,
  Clock,
  ArrowRight,
} from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PremiumTease } from "@/components/PremiumTease";
import { useAuth } from "@/hooks/useAuth";
import { MACHINE_NAME, MACHINE_VERSION } from "@shared/constants";
import type { SlateMatch } from "@/components/SlateGrid";

/* ─────────────────────────────────────────────────────────────────────
   Shared data hooks
   ───────────────────────────────────────────────────────────────────── */

interface MachineStats {
  currentStreak: number;
  bestStreak: number;
  totalCorrect: number;
  totalGraded: number;
}

interface AccuracySummary {
  recent7Days: { totalGraded: number; totalCorrect: number; accuracy: number };
  overall: { totalGraded: number; totalCorrect: number; accuracy: number };
  clvOverall?: { graded: number; beatClosePct: number; meanClv: number } | null;
}

interface ResultRow {
  prediction_id: string;
  match_id: string;
  start_time: string;
  league: string;
  match_status: string;
  score_home: number | null;
  score_away: number | null;
  home_team_name: string;
  away_team_name: string;
  machine_pick: "HOME" | "AWAY" | "DRAW" | null;
  confidence_pct: number | null;
  is_machine_correct: boolean | null;
  post_mortem_analysis: string | null;
  finalized_at: string | null;
  home_moneyline: number | null;
  away_moneyline: number | null;
  draw_odds: number | null;
}

interface ResultsResponse {
  data: ResultRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

function useMachineStats() {
  return useQuery<MachineStats>({
    queryKey: ["/api/machine/stats"],
    staleTime: 60_000,
  });
}

function useAccuracy() {
  return useQuery<AccuracySummary>({
    queryKey: ["/api/accuracy"],
    staleTime: 5 * 60_000,
  });
}

function useYesterdayResults() {
  // The default queryFn does `queryKey.join("/")`, so we have to encode the
  // query string into a single key segment.
  return useQuery<ResultsResponse>({
    queryKey: ["/api/results?status=completed&result=all&page=1"],
    staleTime: 5 * 60_000,
  });
}

/* ─────────────────────────────────────────────────────────────────────
   Utilities
   ───────────────────────────────────────────────────────────────────── */

function americanToProfitUnits(american: number | null): number {
  if (american === null || isNaN(american) || american === 0) return 0;
  if (american >= 100) return american / 100;
  return 100 / Math.abs(american);
}

function pickedOdds(row: ResultRow): number | null {
  if (row.machine_pick === "HOME") return row.home_moneyline;
  if (row.machine_pick === "AWAY") return row.away_moneyline;
  if (row.machine_pick === "DRAW") return row.draw_odds;
  return null;
}

function pickedTeam(row: ResultRow): string {
  if (row.machine_pick === "HOME") return row.home_team_name;
  if (row.machine_pick === "AWAY") return row.away_team_name;
  if (row.machine_pick === "DRAW") return "DRAW";
  return "—";
}

function unitsForRow(row: ResultRow): number {
  if (row.is_machine_correct === null) return 0;
  if (row.is_machine_correct) return americanToProfitUnits(pickedOdds(row));
  return -1;
}

function pickedMoneyline(m: SlateMatch): number | null {
  if (m.machinePick === "HOME") return m.homeMoneyline ?? null;
  if (m.machinePick === "AWAY") return m.awayMoneyline ?? null;
  if (m.machinePick === "DRAW") return m.drawOdds ?? null;
  return null;
}

function formatAmericanOdds(n: number | null): string {
  if (n === null || n === undefined || isNaN(n)) return "—";
  if (n >= 100) return `+${Math.round(n)}`;
  return `${Math.round(n)}`;
}

function isWithinHours(iso: string, hours: number): boolean {
  const t = new Date(iso).getTime();
  if (isNaN(t)) return false;
  return Date.now() - t <= hours * 3600_000;
}

// "Yesterday" filter — prefers `finalized_at` (when grading actually closed
// the row) and falls back to `start_time` so older rows without finalized_at
// still flow through. 30h covers late finalizations and timezone drift.
function isYesterdayRow(row: ResultRow, hours = 30): boolean {
  return isWithinHours(row.finalized_at ?? row.start_time, hours);
}

// Stable session number: days elapsed since 2024-01-01 (UTC).
function sessionNumber(): number {
  const epoch = Date.UTC(2024, 0, 1);
  return Math.floor((Date.now() - epoch) / (24 * 3600_000));
}

/* ─────────────────────────────────────────────────────────────────────
   Mood derivation — real signal, includes BURNED + OVERCONFIDENT
   ───────────────────────────────────────────────────────────────────── */

export type MachineMoodKey =
  | "STREAKING"
  | "OVERCONFIDENT"
  | "BURNED"
  | "CALIBRATING"
  | "LOCKED_IN"
  | "WORKING";

interface MoodDescriptor {
  key: MachineMoodKey;
  label: string;
  confession: string;
  Icon: typeof Activity;
  tone: "positive" | "neutral" | "warning" | "negative";
}

function deriveMood(args: {
  stats?: MachineStats;
  accuracy?: AccuracySummary;
  matches: SlateMatch[];
  yesterdayNet: number | null;
}): MoodDescriptor {
  const { stats, accuracy, matches, yesterdayNet } = args;
  const streak = stats?.currentStreak ?? 0;
  const recent = accuracy?.recent7Days?.accuracy ?? 0;
  const sample = accuracy?.recent7Days?.totalGraded ?? 0;

  // Spec: "today's average edgePct from the slate" — full-slate average, all signs.
  const allEdges = matches
    .map(m => m.edgePct)
    .filter((v): v is number => v !== null);
  const avgEdge =
    allEdges.length > 0
      ? allEdges.reduce((s, v) => s + v, 0) / allEdges.length
      : 0;

  // Mood ladder — spec-defined order (.local/tasks/home-redesign-graduate.md):
  // STREAKING → OVERCONFIDENT → BURNED → CALIBRATING → LOCKED IN → WORKING.
  if (streak >= 3) {
    return {
      key: "STREAKING",
      label: "STREAKING",
      confession: `I'm seeing it clearly. ${streak} straight on the board.`,
      Icon: Flame,
      tone: "positive",
    };
  }
  if (avgEdge >= 5 && yesterdayNet !== null && yesterdayNet < 0) {
    return {
      key: "OVERCONFIDENT",
      label: "OVERCONFIDENT",
      confession: `I'm seeing ${avgEdge.toFixed(1)}% edge on average. After yesterday I should be skeptical of myself.`,
      Icon: Zap,
      tone: "warning",
    };
  }
  if (yesterdayNet !== null && yesterdayNet <= -1) {
    return {
      key: "BURNED",
      label: "BURNED",
      confession: `Yesterday cost me ${yesterdayNet.toFixed(1)}u. Re-running priors with that pain in the loss function.`,
      Icon: AlertTriangle,
      tone: "negative",
    };
  }
  if (sample > 0 && recent < 48) {
    return {
      key: "CALIBRATING",
      label: "CALIBRATING",
      confession: `Last week was noise. Recalibrating priors before the next slate.`,
      Icon: TrendingDown,
      tone: "warning",
    };
  }
  if (sample > 0 && recent >= 55) {
    return {
      key: "LOCKED_IN",
      label: "LOCKED IN",
      confession: `Models converged. Conviction holding at ${recent}% over the last 7 days.`,
      Icon: TrendingUp,
      tone: "positive",
    };
  }
  return {
    key: "WORKING",
    label: "WORKING",
    confession: `Running the numbers. Standard slate — no heroics.`,
    Icon: Activity,
    tone: "neutral",
  };
}

function useDerivedMood(matches: SlateMatch[]) {
  const { data: stats } = useMachineStats();
  const { data: accuracy } = useAccuracy();
  const { data: results } = useYesterdayResults();

  const yesterdayRows = useMemo(() => {
    const rows = results?.data ?? [];
    return rows.filter(
      r =>
        r.is_machine_correct !== null &&
        (r.match_status === "FINAL" || r.match_status === "COMPLETED") &&
        isYesterdayRow(r, 30),
    );
  }, [results]);

  const yesterdayNet =
    yesterdayRows.length === 0
      ? null
      : yesterdayRows.reduce((s, r) => s + unitsForRow(r), 0);

  const mood = deriveMood({ stats, accuracy, matches, yesterdayNet });
  return { mood, yesterdayRows, yesterdayNet };
}

/* ─────────────────────────────────────────────────────────────────────
   MachineStatusBar — full chassis bar (USER · SESSION · MODEL · TIME · MOOD)
   ───────────────────────────────────────────────────────────────────── */

export function MachineStatusBar({ matches = [] }: { matches?: SlateMatch[] }) {
  const { user } = useAuth();
  const { data: accuracy } = useAccuracy();
  const { mood } = useDerivedMood(matches);

  const username = user?.username || user?.firstName || (user ? user.email?.split("@")[0] : null) || "GUEST";
  const session = sessionNumber();
  const recentAcc = accuracy?.recent7Days?.accuracy ?? null;

  // Live local time, ticking once per minute.
  const [now, setNow] = useState<Date>(new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);
  const localTime = format(now, "HH:mm");

  const moodToneCls =
    mood.tone === "positive" ? "text-emerald-500" :
    mood.tone === "warning"  ? "text-amber-500" :
    mood.tone === "negative" ? "text-destructive" :
                               "text-foreground";

  return (
    <div
      className="w-full border border-border bg-muted/40 px-3 py-1.5 flex items-center justify-between gap-3 font-mono text-[10px] tracking-[0.2em] text-muted-foreground"
      data-testid="machine-status-bar"
    >
      <div className="flex items-center gap-2 min-w-0 flex-wrap">
        <span className="inline-flex items-center gap-1.5 text-foreground font-bold shrink-0">
          <Cpu className="w-3 h-3" />
          {MACHINE_NAME}
        </span>
        <span className="text-muted-foreground/60">·</span>
        <span data-testid="status-user" className="truncate max-w-[140px]">
          USER:&nbsp;<span className="text-foreground font-bold">{String(username).toUpperCase()}</span>
        </span>
        <span className="text-muted-foreground/60 hidden sm:inline">·</span>
        <span className="tabular-nums hidden sm:inline" data-testid="status-session">
          SESSION&nbsp;#{session}
        </span>
        <span className="text-muted-foreground/60">·</span>
        <span className="tabular-nums" data-testid="status-version">
          MODEL&nbsp;{MACHINE_VERSION}
        </span>
        <span className="text-muted-foreground/60 hidden sm:inline">·</span>
        <span
          className="tabular-nums hidden sm:inline-flex items-center gap-1"
          data-testid="status-local-time"
        >
          <Clock className="w-3 h-3" />
          {localTime}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <span className="hidden xs:inline">MACHINE&nbsp;MOOD:</span>
        <span
          className={cn("font-bold", moodToneCls)}
          data-testid={`status-mood-${mood.key.toLowerCase()}`}
        >
          {mood.label}
        </span>
        {recentAcc !== null && (
          <>
            <span className="text-muted-foreground/60">·</span>
            <span className="tabular-nums" data-testid="status-7d-accuracy">
              <span
                className={cn(
                  "font-bold",
                  recentAcc >= 55 ? "text-emerald-500" :
                  recentAcc < 50 ? "text-destructive" :
                  "text-foreground",
                )}
              >
                {recentAcc}%
              </span>
            </span>
          </>
        )}
        <span className="text-muted-foreground/60 hidden sm:inline">·</span>
        <span
          className="hidden sm:inline-flex items-center gap-1"
          data-testid="status-online"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          ONLINE
        </span>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   MachineMood — small mood pill + confession (first-person voice)
   ───────────────────────────────────────────────────────────────────── */

export function MachineMood({ matches }: { matches: SlateMatch[] }) {
  const { mood } = useDerivedMood(matches);
  const Icon = mood.Icon;
  const toneCls =
    mood.tone === "positive" ? "text-emerald-500 border-emerald-500/40 bg-emerald-500/5" :
    mood.tone === "warning"  ? "text-amber-500 border-amber-500/40 bg-amber-500/5" :
    mood.tone === "negative" ? "text-destructive border-destructive/40 bg-destructive/5" :
                               "text-foreground border-border bg-muted/40";
  return (
    <div className="flex items-center gap-3 flex-wrap" data-testid="machine-mood">
      <span
        className={cn(
          "inline-flex items-center gap-1.5 px-2 py-1 border font-mono text-[10px] tracking-[0.25em] font-bold",
          toneCls,
        )}
        data-testid={`mood-pill-${mood.key.toLowerCase()}`}
      >
        <Icon className="w-3 h-3" />
        {mood.label}
      </span>
      <p
        className="font-serif italic text-sm sm:text-base text-foreground/85 leading-snug"
        data-testid="mood-confession"
      >
        &ldquo;{mood.confession}&rdquo;
      </p>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   HeroPickOfTheDay — ritual-style hero, auto-picks highest-edge match
   ───────────────────────────────────────────────────────────────────── */

interface PredictionByMatch {
  match: { id: string; homeTeam: string; awayTeam: string; league: string; startTime: string; status: string };
  prediction: {
    machinePick: "HOME" | "AWAY" | "DRAW" | null;
    confidencePct: number | null;
    rationaleBullets: string[] | null;
    fullAnalysis: string | null;
  };
}

function pickHero(matches: SlateMatch[]): SlateMatch | null {
  // Highest-edge match (any sign), tie-broken by confidence.
  const withEdge = matches.filter(m => m.machinePick && m.edgePct !== null);
  if (withEdge.length > 0) {
    return [...withEdge].sort((a, b) => {
      const edgeDiff = (b.edgePct ?? 0) - (a.edgePct ?? 0);
      if (edgeDiff !== 0) return edgeDiff;
      return (b.confidencePct ?? 0) - (a.confidencePct ?? 0);
    })[0];
  }
  // Fallback only when no match has any edge data at all → highest confidence.
  const withConf = matches.filter(m => m.machinePick && m.confidencePct !== null);
  if (withConf.length > 0) {
    return [...withConf].sort((a, b) => (b.confidencePct ?? 0) - (a.confidencePct ?? 0))[0];
  }
  return matches.find(m => m.machinePick) ?? null;
}

function formatHeroTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isTomorrow = d.toDateString() === tomorrow.toDateString();
  const time = format(d, "h:mma").toLowerCase();
  if (sameDay) return `Today · ${time}`;
  if (isTomorrow) return `Tomorrow · ${time}`;
  return `${format(d, "EEE")} · ${time}`;
}

export function HeroPickOfTheDay({ matches }: { matches: SlateMatch[] }) {
  const hero = pickHero(matches);
  const { isPremium, isAdmin, isModerator, isSuperAdmin } = useAuth();
  const canSeePremium = isPremium || isAdmin || isModerator || isSuperAdmin;

  const { data: detail, isLoading: detailLoading } = useQuery<PredictionByMatch>({
    queryKey: ["/api/predictions/by-match", hero?.id],
    enabled: !!hero?.id,
    staleTime: 60_000,
  });

  if (!hero || !hero.machinePick) return null;

  const pickTeam =
    hero.machinePick === "HOME" ? hero.homeTeam :
    hero.machinePick === "AWAY" ? hero.awayTeam : "DRAW";
  const sideColor =
    hero.machinePick === "HOME" ? "text-team-home" :
    hero.machinePick === "AWAY" ? "text-team-away" : "text-foreground";

  const bullets = (detail?.prediction.rationaleBullets ?? []).filter(Boolean).slice(0, 2);
  const fallbackReason =
    hero.edgePct !== null && hero.edgePct > 0
      ? `Model price diverges from market by ${hero.edgePct}%. Confidence at ${hero.confidencePct ?? "—"}% — the strongest spot on today's board.`
      : `Model converged on ${pickTeam} with ${hero.confidencePct ?? "—"}% confidence — the highest-conviction read on today's slate.`;

  return (
    <section
      className="relative border border-border bg-card overflow-hidden"
      data-testid="hero-pick-of-day"
      aria-labelledby="hero-pick-heading"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          background:
            "radial-gradient(900px 320px at 80% -10%, hsl(var(--team-home) / 0.08), transparent 60%), radial-gradient(700px 260px at 0% 110%, hsl(var(--team-away) / 0.06), transparent 55%)",
        }}
      />

      <div className="relative flex items-center justify-between gap-3 px-4 sm:px-6 pt-4 sm:pt-5">
        <div className="flex items-center gap-2 min-w-0">
          <Cpu className="w-3 h-3 text-emerald-500 shrink-0" />
          <span className="font-mono text-[10px] tracking-[0.3em] font-bold text-foreground truncate">
            {MACHINE_NAME} · PICK OF THE DAY
          </span>
        </div>
        <Badge className="font-mono text-[9px] no-default-active-elevate shrink-0">
          {hero.league}
        </Badge>
      </div>

      <div className="relative px-4 sm:px-6 pt-3">
        <div className="font-mono text-[10px] tracking-widest text-muted-foreground tabular-nums" data-testid="hero-time">
          {formatHeroTime(hero.startTime)}
        </div>
        <div
          className="mt-1 font-serif text-base sm:text-lg leading-tight text-foreground/80"
          data-testid="hero-matchup"
        >
          <span className="text-team-away">{hero.awayTeam}</span>
          <span className="text-muted-foreground/60 mx-2">at</span>
          <span className="text-team-home">{hero.homeTeam}</span>
        </div>
      </div>

      <div className="relative px-4 sm:px-6 pt-4 sm:pt-5">
        <div className="flex items-baseline flex-wrap gap-x-3 gap-y-1">
          <h1
            id="hero-pick-heading"
            className={cn(
              "font-serif font-black tracking-tight leading-[0.95] text-3xl sm:text-5xl md:text-6xl",
              sideColor,
            )}
            data-testid="hero-pick-team"
          >
            {pickTeam.toUpperCase()}
          </h1>
          <span className="font-serif italic text-lg sm:text-2xl text-muted-foreground">
            to win
          </span>
        </div>

        <div className="mt-3 flex items-center gap-3 flex-wrap font-mono text-[11px] tabular-nums">
          {hero.confidencePct !== null && (
            <span className="inline-flex items-baseline gap-1.5" data-testid="hero-confidence">
              <span className="text-muted-foreground tracking-widest">CONFIDENCE</span>
              <span className="font-bold text-foreground text-sm">{hero.confidencePct}%</span>
            </span>
          )}
          {hero.edgePct !== null && hero.edgePct > 0 && (
            <>
              <span className="text-muted-foreground/40">·</span>
              <span className="inline-flex items-baseline gap-1.5">
                <span className="text-muted-foreground tracking-widest">EDGE</span>
                <PremiumTease
                  value={`+${hero.edgePct}%`}
                  variant="inline"
                  className="font-mono text-sm font-bold text-emerald-500 tabular-nums"
                  testId="hero-edge"
                />
              </span>
            </>
          )}
          {pickedMoneyline(hero) !== null && (
            <>
              <span className="text-muted-foreground/40">·</span>
              <span className="inline-flex items-baseline gap-1.5" data-testid="hero-odds">
                <span className="text-muted-foreground tracking-widest">ODDS</span>
                <span className="font-bold text-foreground text-sm">
                  {formatAmericanOdds(pickedMoneyline(hero))}
                </span>
              </span>
            </>
          )}
          {hero.bookmaker && (
            <>
              <span className="text-muted-foreground/40 hidden sm:inline">·</span>
              <span
                className="inline-flex items-baseline gap-1.5 hidden sm:inline-flex"
                data-testid="hero-book"
              >
                <span className="text-muted-foreground tracking-widest">BOOK</span>
                <span className="font-bold text-foreground text-sm uppercase tracking-wide">
                  {hero.bookmaker}
                </span>
              </span>
            </>
          )}
          {hero.communityStats && hero.communityStats.totalCount > 0 && (
            <>
              <span className="text-muted-foreground/40 hidden sm:inline">·</span>
              <span className="inline-flex items-baseline gap-1.5 hidden sm:inline-flex" data-testid="hero-community">
                <span className="text-muted-foreground tracking-widest">PUBLIC</span>
                <span className="font-bold text-foreground text-sm">
                  {hero.communityStats.agreePercent}% agree
                </span>
              </span>
            </>
          )}
        </div>
      </div>

      <div className="relative px-4 sm:px-6 pt-4 sm:pt-5">
        {detailLoading && bullets.length === 0 ? (
          <div className="space-y-1.5">
            <div className="h-3 w-11/12 bg-muted animate-pulse" />
            <div className="h-3 w-9/12 bg-muted animate-pulse" />
          </div>
        ) : bullets.length > 0 ? (
          <ul className="space-y-1.5" data-testid="hero-reasoning">
            {bullets.map((b, i) => (
              <li key={i} className="flex gap-2 font-serif text-sm sm:text-base text-foreground/90 leading-snug">
                <span className="text-emerald-500 shrink-0 mt-1">›</span>
                <span>{b}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p
            className="font-serif text-sm sm:text-base text-foreground/85 leading-snug"
            data-testid="hero-reasoning-fallback"
          >
            {fallbackReason}
          </p>
        )}
        {!canSeePremium && detail?.prediction.fullAnalysis && (
          <Link
            href="/subscribe"
            className="mt-3 inline-block font-mono text-[10px] tracking-widest text-blue-500 hover:underline"
            data-testid="hero-unlock-analysis"
            aria-label="Unlock full analysis with PRO"
          >
            Unlock full analysis with PRO →
          </Link>
        )}
      </div>

      <div className="relative px-4 sm:px-6 py-4 sm:py-5 mt-4 border-t border-border flex flex-wrap items-center gap-2">
        <Link href={`/match/${hero.id}`} className="flex-1 min-w-[180px]">
          <Button className="w-full font-mono tracking-widest" data-testid="hero-cta-ride">
            RIDE WITH THE MACHINE
            <ChevronRight className="w-3 h-3 ml-1" />
          </Button>
        </Link>
        <Link href={`/match/${hero.id}`} className="flex-1 min-w-[140px]">
          <Button variant="outline" className="w-full font-mono tracking-widest" data-testid="hero-cta-fade">
            FADE THIS PICK
          </Button>
        </Link>
      </div>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   MachineConfession — yesterday's session log in The Machine's voice
   ───────────────────────────────────────────────────────────────────── */

function confessionLine(row: ResultRow): string {
  // Prefer The Machine's own post-mortem prose when grading wrote one.
  if (row.post_mortem_analysis && row.post_mortem_analysis.trim().length > 0) {
    // Take the first sentence so the bullet list stays scannable.
    const trimmed = row.post_mortem_analysis.trim();
    const dot = trimmed.indexOf(". ");
    const first = dot > 0 ? trimmed.slice(0, dot + 1) : trimmed;
    return first.length > 200 ? `${first.slice(0, 197)}…` : first;
  }
  // Fallback: synthesize a confession from grading data.
  const team = pickedTeam(row);
  const score = row.score_home !== null && row.score_away !== null
    ? `${row.score_home}-${row.score_away}`
    : "—";
  const verb = row.is_machine_correct ? "won" : "lost";
  return `I called ${team} and ${verb}. Final: ${score}.`;
}

export function MachineConfession() {
  const { isAuthenticated } = useAuth();
  const { data: results, isLoading } = useYesterdayResults();

  if (isLoading) {
    return (
      <section className="border border-border bg-card p-3 sm:p-4 space-y-2 animate-pulse" data-testid="machine-confession-loading">
        <div className="h-3 w-32 bg-muted" />
        <div className="h-3 w-3/4 bg-muted" />
        <div className="h-3 w-2/3 bg-muted" />
      </section>
    );
  }

  if (!isAuthenticated) {
    return (
      <section
        className="border border-border bg-card p-3 sm:p-4 space-y-2"
        data-testid="machine-confession-tease"
      >
        <div className="font-mono text-[10px] tracking-[0.25em] text-muted-foreground">
          {MACHINE_NAME} · YESTERDAY&apos;S SESSION LOG
        </div>
        <p className="font-serif italic text-sm text-foreground/80">
          &ldquo;Yesterday I was right and wrong in specific ways. Sign up to read the post-mortem in my own words.&rdquo;
        </p>
        <Link
          href="/signup"
          className="inline-block font-mono text-[10px] tracking-widest text-blue-500 hover:underline"
          data-testid="confession-signup-link"
          aria-label="Sign up to read yesterday's session log"
        >
          Sign up to read yesterday&apos;s session log →
        </Link>
      </section>
    );
  }

  const rows = (results?.data ?? []).filter(
    r =>
      r.is_machine_correct !== null &&
      (r.match_status === "FINAL" || r.match_status === "COMPLETED") &&
      isYesterdayRow(r, 30),
  );

  // Spec: hide block (don't fake it) when no graded results yesterday.
  if (rows.length === 0) return null;

  const showRows = rows.slice(0, 4);
  const net = rows.reduce((s, r) => s + unitsForRow(r), 0);
  const wins = rows.filter(r => r.is_machine_correct).length;
  const losses = rows.length - wins;
  const tone = net > 0.2 ? "positive" : net < -0.2 ? "negative" : "neutral";
  const closingLine =
    tone === "positive" ? `Net: ${net >= 0 ? "+" : ""}${net.toFixed(1)}u. Quietly satisfied.`
    : tone === "negative" ? `Net: ${net.toFixed(1)}u. Annoyed but not broken.`
    : `Net: ${net >= 0 ? "+" : ""}${net.toFixed(1)}u. Roughly flat — back to work.`;

  return (
    <section
      className="border border-border bg-card p-3 sm:p-4 space-y-2"
      data-testid="machine-confession"
      aria-label="Yesterday's session log"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="font-mono text-[10px] tracking-[0.25em] text-muted-foreground">
          {MACHINE_NAME} · YESTERDAY&apos;S SESSION LOG
        </div>
        <div className="font-mono text-[9px] tabular-nums text-muted-foreground" data-testid="confession-record">
          {wins}-{losses}
        </div>
      </div>
      <ul className="space-y-1" data-testid="confession-bullets">
        {showRows.map(r => (
          <li
            key={r.prediction_id}
            className="font-serif text-sm sm:text-base text-foreground/90 leading-snug flex gap-2"
          >
            <span
              className={cn(
                "shrink-0 mt-1 font-mono text-[10px]",
                r.is_machine_correct ? "text-emerald-500" : "text-destructive",
              )}
            >
              ›
            </span>
            <span>{confessionLine(r)}</span>
          </li>
        ))}
      </ul>
      <p
        className={cn(
          "font-serif italic text-sm sm:text-base leading-snug",
          tone === "positive" ? "text-emerald-500" :
          tone === "negative" ? "text-destructive" :
          "text-foreground/85",
        )}
        data-testid="confession-summary"
      >
        &ldquo;{closingLine}&rdquo;
      </p>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   TerminalPlayCard — ASCII-bordered mono card for "the other plays"
   ───────────────────────────────────────────────────────────────────── */

function ConfidenceBar({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="font-mono text-muted-foreground">—</span>;
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const filled = Math.round(clamped / 5); // 0..20 cells
  const cells = "█".repeat(filled) + "░".repeat(20 - filled);
  return (
    <span className="font-mono text-[10px] tabular-nums">
      <span className="text-emerald-500">{cells}</span>
      <span className="ml-2 text-foreground font-bold">{clamped}%</span>
    </span>
  );
}

function tierLabel(edge: number | null, conf: number | null): string {
  if (edge === null) return conf !== null && conf >= 65 ? "B" : "C";
  if (edge >= 8) return "A+";
  if (edge >= 5) return "A";
  if (edge >= 2) return "B";
  if (edge >= 0) return "C";
  return "D";
}

export function TerminalPlayCard({ match }: { match: SlateMatch }) {
  const { isPremium, isAdmin, isModerator, isSuperAdmin } = useAuth();
  const canSeePremium = isPremium || isAdmin || isModerator || isSuperAdmin;

  const pickTeam =
    match.machinePick === "HOME" ? match.homeTeam :
    match.machinePick === "AWAY" ? match.awayTeam :
    match.machinePick === "DRAW" ? "DRAW" : "—";

  const tier = tierLabel(match.edgePct, match.confidencePct);

  return (
    <article
      className="relative border border-border bg-card font-mono text-[11px]"
      data-testid={`terminal-card-${match.id}`}
    >
      <span aria-hidden className="pointer-events-none absolute -top-px -left-px w-2 h-2 border-t-2 border-l-2 border-foreground/60" />
      <span aria-hidden className="pointer-events-none absolute -top-px -right-px w-2 h-2 border-t-2 border-r-2 border-foreground/60" />
      <span aria-hidden className="pointer-events-none absolute -bottom-px -left-px w-2 h-2 border-b-2 border-l-2 border-foreground/60" />
      <span aria-hidden className="pointer-events-none absolute -bottom-px -right-px w-2 h-2 border-b-2 border-r-2 border-foreground/60" />

      <header className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border bg-muted/40">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[9px] tracking-widest font-bold text-muted-foreground shrink-0">
            {match.league}
          </span>
          <span className="text-muted-foreground/60">·</span>
          <span className="text-[10px] tabular-nums text-muted-foreground truncate">
            {formatHeroTime(match.startTime)}
          </span>
        </div>
        <span className="text-[9px] tabular-nums text-muted-foreground shrink-0">
          TIER&nbsp;<span className="text-foreground font-bold">{tier}</span>
        </span>
      </header>

      <div className="px-3 py-2 space-y-1.5">
        <div className="text-[12px] text-foreground/90 truncate">
          <span className="text-team-away">{match.awayTeam}</span>
          <span className="text-muted-foreground/60 mx-1.5">@</span>
          <span className="text-team-home">{match.homeTeam}</span>
        </div>
        <div className="grid grid-cols-[5rem_1fr] gap-x-2 gap-y-0.5 text-[10px]">
          <span className="text-muted-foreground tracking-widest">PICK</span>
          <span
            className={cn(
              "font-bold truncate",
              match.machinePick === "HOME" ? "text-team-home" :
              match.machinePick === "AWAY" ? "text-team-away" :
              "text-foreground",
            )}
            data-testid={`terminal-pick-${match.id}`}
          >
            {pickTeam.toUpperCase()}
          </span>
          <span className="text-muted-foreground tracking-widest">CONF</span>
          <ConfidenceBar pct={match.confidencePct} />
          <span className="text-muted-foreground tracking-widest">ODDS</span>
          <span
            className="tabular-nums font-bold text-foreground"
            data-testid={`terminal-odds-${match.id}`}
          >
            {formatAmericanOdds(pickedMoneyline(match))}
            {match.bookmaker && (
              <span className="ml-1.5 text-muted-foreground font-normal text-[9px] tracking-wide uppercase">
                @ {match.bookmaker}
              </span>
            )}
          </span>
          <span className="text-muted-foreground tracking-widest">EDGE</span>
          <span className="tabular-nums">
            {match.edgePct === null ? (
              <span className="text-muted-foreground">—</span>
            ) : (
              <PremiumTease
                value={`${match.edgePct >= 0 ? "+" : ""}${match.edgePct}%`}
                variant="inline"
                className={cn(
                  "font-mono text-[11px] font-bold tabular-nums",
                  match.edgePct > 0 ? "text-emerald-500" :
                  match.edgePct < 0 ? "text-destructive" :
                  "text-foreground",
                )}
                testId={`terminal-edge-${match.id}`}
              />
            )}
          </span>
          {match.communityStats && match.communityStats.totalCount > 0 && (
            <>
              <span className="text-muted-foreground tracking-widest">PUBLIC</span>
              <span className="tabular-nums text-foreground">
                {match.communityStats.agreePercent}% agree · {match.communityStats.totalCount}
              </span>
            </>
          )}
        </div>
      </div>

      <footer className="px-3 py-1.5 border-t border-border flex items-center gap-1.5">
        <Link href={`/match/${match.id}`} className="flex-1 min-w-0">
          <Button size="sm" variant="default" className="w-full font-mono text-[10px] tracking-widest" data-testid={`terminal-agree-${match.id}`}>
            AGREE
          </Button>
        </Link>
        <Link href={`/match/${match.id}`} className="flex-1 min-w-0">
          <Button size="sm" variant="outline" className="w-full font-mono text-[10px] tracking-widest" data-testid={`terminal-fade-${match.id}`}>
            FADE
          </Button>
        </Link>
        <Link href={`/match/${match.id}`} className="shrink-0">
          <Button size="sm" variant="ghost" className="font-mono text-[10px] tracking-widest" data-testid={`terminal-detail-${match.id}`}>
            DETAIL <ArrowRight className="w-3 h-3 ml-1" />
          </Button>
        </Link>
      </footer>
    </article>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   PremiumPlaysLockedTease — shown to non-premium users so the blur+PRO+
   subscribe pattern is present on Home regardless of slate filtering.
   ───────────────────────────────────────────────────────────────────── */

export function PremiumPlaysLockedTease() {
  const { isPremium, isAdmin, isModerator, isSuperAdmin } = useAuth();
  const canSeePremium = isPremium || isAdmin || isModerator || isSuperAdmin;
  if (canSeePremium) return null;

  return (
    <Link
      href="/subscribe"
      className="block border border-amber-500/30 bg-amber-500/5 hover-elevate active-elevate-2 px-3 py-2"
      data-testid="premium-plays-tease"
      aria-label="Unlock premium plays with PRO"
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Badge className="font-mono text-[9px] no-default-active-elevate shrink-0 bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/40">
            PRO
          </Badge>
          <div className="min-w-0">
            <div className="font-mono text-[10px] tracking-[0.2em] font-bold text-foreground">
              PREMIUM PLAYS LOCKED
            </div>
            <div className="font-mono text-[9px] tracking-wide text-muted-foreground truncate">
              Premium leagues are hidden — unlock the full slate with PRO.
            </div>
          </div>
        </div>
        <span className="font-mono text-[10px] tracking-widest text-blue-500 shrink-0">
          UNLOCK <ArrowRight className="w-3 h-3 inline ml-0.5 -mt-px" />
        </span>
      </div>
    </Link>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   TerminalChassis — CRT-style frame around any block (slate, ticker, etc)
   ───────────────────────────────────────────────────────────────────── */

export function TerminalChassis({
  title,
  meta,
  children,
  testId = "terminal-chassis",
  bare = false,
}: {
  title: string;
  meta?: string;
  children: React.ReactNode;
  testId?: string;
  bare?: boolean;
}) {
  return (
    <section
      className="relative border border-border bg-card"
      data-testid={testId}
      aria-label={title}
    >
      <span aria-hidden className="pointer-events-none absolute -top-px -left-px w-2.5 h-2.5 border-t-2 border-l-2 border-foreground/70" />
      <span aria-hidden className="pointer-events-none absolute -top-px -right-px w-2.5 h-2.5 border-t-2 border-r-2 border-foreground/70" />
      <span aria-hidden className="pointer-events-none absolute -bottom-px -left-px w-2.5 h-2.5 border-b-2 border-l-2 border-foreground/70" />
      <span aria-hidden className="pointer-events-none absolute -bottom-px -right-px w-2.5 h-2.5 border-b-2 border-r-2 border-foreground/70" />

      <header className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border bg-muted/40">
        <div className="flex items-center gap-2 min-w-0">
          <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
          <h2 className="font-mono text-[10px] tracking-[0.25em] font-black truncate">
            {title}
          </h2>
        </div>
        {meta && (
          <span className="font-mono text-[9px] tracking-widest text-muted-foreground tabular-nums shrink-0">
            {meta}
          </span>
        )}
      </header>

      <div className={bare ? "" : "p-3 sm:p-4"}>
        {children}
      </div>

      {!bare && (
        <footer className="px-3 py-1.5 border-t border-border bg-muted/40 flex items-center justify-between gap-2">
          <span className="font-mono text-[9px] tracking-widest text-muted-foreground">
            {MACHINE_NAME} · {MACHINE_VERSION}
          </span>
          <span className="font-mono text-[9px] tracking-widest text-muted-foreground/70">
            //EOF
          </span>
        </footer>
      )}
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   MarketTicker — today's lines snapshot (right rail on desktop)
   ───────────────────────────────────────────────────────────────────── */

export function MarketTicker({ matches }: { matches: SlateMatch[] }) {
  // "Line moves on today's plays" — show the model-vs-market divergence
  // (edgePct) per pick. This is the only line-move signal exposed by the
  // slate API today; positive = model thinks the line should move toward
  // The Machine's pick, negative = market is sharper than the model.
  const top = useMemo(
    () =>
      [...matches]
        .filter(m => m.machinePick && m.edgePct !== null)
        .sort((a, b) => Math.abs(b.edgePct ?? 0) - Math.abs(a.edgePct ?? 0))
        .slice(0, 6),
    [matches],
  );

  return (
    <TerminalChassis title="MARKET TICKER" meta={`${top.length} LINES`} testId="market-ticker">
      {top.length === 0 ? (
        <div className="font-mono text-[10px] text-muted-foreground tracking-widest">
          NO LINE DIVERGENCE TODAY
        </div>
      ) : (
        <ul className="space-y-1 font-mono text-[10px]" data-testid="ticker-list">
          {top.map(m => {
            const pickTeam =
              m.machinePick === "HOME" ? m.homeTeam :
              m.machinePick === "AWAY" ? m.awayTeam : "DRAW";
            const edge = m.edgePct ?? 0;
            const arrow = edge > 0 ? "▲" : edge < 0 ? "▼" : "·";
            const tone = edge > 0 ? "text-emerald-500" : edge < 0 ? "text-destructive" : "text-muted-foreground";
            return (
              <li
                key={m.id}
                className="flex items-center justify-between gap-2 tabular-nums"
                data-testid={`ticker-row-${m.id}`}
              >
                <span className="truncate text-foreground">
                  <span className="text-muted-foreground mr-1.5">[{m.league}]</span>
                  {pickTeam}
                </span>
                <span className="shrink-0 inline-flex items-baseline gap-1">
                  <span className={cn("font-bold", tone)}>{arrow}</span>
                  <PremiumTease
                    value={`${edge >= 0 ? "+" : ""}${edge}%`}
                    variant="inline"
                    className={cn("font-bold tabular-nums", tone)}
                    testId={`ticker-edge-${m.id}`}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </TerminalChassis>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   Last24HLog — yesterday's grading results (right rail on desktop)
   ───────────────────────────────────────────────────────────────────── */

export function Last24HLog() {
  const { data, isLoading } = useYesterdayResults();
  const rows = useMemo(
    () =>
      (data?.data ?? [])
        .filter(
          r =>
            r.is_machine_correct !== null &&
            (r.match_status === "FINAL" || r.match_status === "COMPLETED") &&
            isYesterdayRow(r, 30),
        )
        .slice(0, 8),
    [data],
  );

  return (
    <TerminalChassis title="LAST 24H LOG" meta={rows.length ? `${rows.length} GRADED` : ""} testId="last-24h-log">
      {isLoading ? (
        <div className="space-y-1 animate-pulse">
          <div className="h-3 w-2/3 bg-muted" />
          <div className="h-3 w-1/2 bg-muted" />
        </div>
      ) : rows.length === 0 ? (
        <div className="font-mono text-[10px] text-muted-foreground tracking-widest">
          NO GRADED RESULTS IN LAST 24H
        </div>
      ) : (
        <ul className="space-y-1 font-mono text-[10px]" data-testid="log-list">
          {rows.map(r => {
            const team = pickedTeam(r);
            const score = r.score_home !== null && r.score_away !== null
              ? `${r.score_home}-${r.score_away}`
              : "—";
            return (
              <li
                key={r.prediction_id}
                className="flex items-center justify-between gap-2 tabular-nums"
                data-testid={`log-row-${r.prediction_id}`}
              >
                <span className="truncate">
                  <span className={cn("font-bold mr-1.5", r.is_machine_correct ? "text-emerald-500" : "text-destructive")}>
                    {r.is_machine_correct ? "✓" : "✗"}
                  </span>
                  <span className="text-muted-foreground mr-1">[{r.league}]</span>
                  <span className="text-foreground">{team}</span>
                </span>
                <span className="shrink-0 text-muted-foreground">{score}</span>
              </li>
            );
          })}
        </ul>
      )}
    </TerminalChassis>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   HomeFooter — track record summary + results link
   ───────────────────────────────────────────────────────────────────── */

export function HomeFooter() {
  const { data: stats } = useMachineStats();
  const { data: accuracy } = useAccuracy();
  const totalCorrect = stats?.totalCorrect ?? 0;
  const totalGraded = stats?.totalGraded ?? 0;
  const totalLosses = Math.max(0, totalGraded - totalCorrect);
  const overallAcc = accuracy?.overall?.accuracy ?? null;
  const clv = accuracy?.clvOverall ?? null;

  return (
    <footer
      className="border-t border-border bg-muted/30 px-4 py-3 mt-2 flex items-center justify-between gap-3 flex-wrap font-mono text-[10px] tracking-widest text-muted-foreground"
      data-testid="home-footer"
    >
      <div className="flex items-center gap-2 flex-wrap">
        <span>{MACHINE_NAME}</span>
        <span className="text-muted-foreground/60">·</span>
        <span className="tabular-nums" data-testid="footer-record">
          SEASON&nbsp;<span className="text-foreground font-bold">{totalCorrect}-{totalLosses}</span>
        </span>
        {overallAcc !== null && (
          <>
            <span className="text-muted-foreground/60">·</span>
            <span className="tabular-nums">
              ACC&nbsp;<span className="text-foreground font-bold">{overallAcc}%</span>
            </span>
          </>
        )}
        {clv && clv.graded > 0 && (
          <>
            <span className="text-muted-foreground/60">·</span>
            <span className="tabular-nums" data-testid="footer-clv">
              CLV&nbsp;<span className={cn("font-bold", clv.meanClv >= 0 ? "text-emerald-500" : "text-destructive")}>
                {clv.meanClv >= 0 ? "+" : ""}{clv.meanClv}%
              </span>
            </span>
          </>
        )}
      </div>
      <Link
        href="/results"
        className="text-blue-500 hover:underline tracking-widest inline-flex items-center gap-1"
        data-testid="footer-session-log-link"
      >
        Read full session log <ArrowRight className="w-3 h-3" />
      </Link>
    </footer>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   TerminalEmptyState — `[NO PLAYS — NEXT IN <countdown>]`
   ───────────────────────────────────────────────────────────────────── */

export function TerminalEmptyState({
  countdown,
  scopeLabel,
  onSeeAll,
  showSeeAll,
}: {
  countdown: string;
  scopeLabel: string;
  onSeeAll?: () => void;
  showSeeAll?: boolean;
}) {
  return (
    <TerminalChassis title="STANDBY" meta="NO ACTIVE SLATE" testId="terminal-empty">
      <div className="py-6 text-center font-mono space-y-2" data-testid="terminal-empty-body">
        <div className="text-foreground text-sm tracking-[0.25em] font-bold">
          [ NO {scopeLabel.toUpperCase()} PLAYS ]
        </div>
        <div className="text-muted-foreground text-[11px] tracking-widest" data-testid="terminal-empty-countdown">
          NEXT IN {countdown.toUpperCase()}
        </div>
        <p className="text-muted-foreground text-[10px] tracking-wide pt-2">
          Predictions appear 12–48 hours before each match.
        </p>
        {showSeeAll && onSeeAll && (
          <div className="pt-3">
            <Button
              variant="outline"
              size="sm"
              className="font-mono tracking-widest"
              onClick={onSeeAll}
              data-testid="button-see-all-sports"
            >
              SEE ALL SPORTS →
            </Button>
          </div>
        )}
      </div>
    </TerminalChassis>
  );
}
