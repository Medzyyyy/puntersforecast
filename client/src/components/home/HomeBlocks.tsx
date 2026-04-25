import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Cpu, Activity, Zap, Flame, ChevronRight, TrendingDown, TrendingUp } from "lucide-react";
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

/* ─────────────────────────────────────────────────────────────────────
   Mood derivation — real signal from machine stats + accuracy + slate
   ───────────────────────────────────────────────────────────────────── */

export type MachineMoodKey = "STREAKING" | "LOCKED_IN" | "CONFIDENT" | "CALIBRATING" | "WORKING";

interface MoodDescriptor {
  key: MachineMoodKey;
  label: string;
  confession: string;
  Icon: typeof Activity;
  tone: "positive" | "neutral" | "warning";
}

function deriveMood(args: {
  stats?: MachineStats;
  accuracy?: AccuracySummary;
  matches: SlateMatch[];
}): MoodDescriptor {
  const { stats, accuracy, matches } = args;
  const streak = stats?.currentStreak ?? 0;
  const recent = accuracy?.recent7Days?.accuracy ?? 0;
  const sample = accuracy?.recent7Days?.totalGraded ?? 0;
  const edges = matches
    .map(m => m.edgePct)
    .filter((v): v is number => v !== null && v > 0);
  const avgEdge = edges.length > 0 ? edges.reduce((s, v) => s + v, 0) / edges.length : 0;

  if (streak >= 3) {
    return {
      key: "STREAKING",
      label: "STREAKING",
      confession: `I'm seeing it clearly. ${streak} straight on the board.`,
      Icon: Flame,
      tone: "positive",
    };
  }
  if (sample >= 10 && recent < 48) {
    return {
      key: "CALIBRATING",
      label: "CALIBRATING",
      confession: `Last week was noise. Recalibrating priors before the next slate.`,
      Icon: TrendingDown,
      tone: "warning",
    };
  }
  if (sample >= 10 && recent >= 55) {
    return {
      key: "LOCKED_IN",
      label: "LOCKED IN",
      confession: `Models converged. Conviction holding at ${recent}% over the last 7 days.`,
      Icon: TrendingUp,
      tone: "positive",
    };
  }
  if (avgEdge >= 5 && matches.length >= 3) {
    return {
      key: "CONFIDENT",
      label: "CONFIDENT",
      confession: `The book is mispricing today. I'm averaging ${avgEdge.toFixed(1)}% edge across the slate.`,
      Icon: Zap,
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

/* ─────────────────────────────────────────────────────────────────────
   MachineStatusBar — tiny header strip just under page title
   ───────────────────────────────────────────────────────────────────── */

export function MachineStatusBar() {
  const { data: stats } = useMachineStats();
  const { data: accuracy } = useAccuracy();
  const recent = accuracy?.recent7Days;
  const recentAcc = recent?.accuracy ?? null;
  const streak = stats?.currentStreak ?? null;

  return (
    <div
      className="flex items-center gap-3 font-mono text-[10px] tracking-[0.2em] text-muted-foreground"
      data-testid="machine-status-bar"
    >
      <span className="inline-flex items-center gap-1.5 text-foreground font-bold">
        <Cpu className="w-3 h-3" />
        {MACHINE_NAME}
      </span>
      <span className="text-muted-foreground/60">·</span>
      <span className="tabular-nums" data-testid="status-version">{MACHINE_VERSION}</span>
      <span className="text-muted-foreground/60">·</span>
      <span className="inline-flex items-center gap-1" data-testid="status-online">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
        ONLINE
      </span>
      {recentAcc !== null && (
        <>
          <span className="text-muted-foreground/60 hidden sm:inline">·</span>
          <span className="tabular-nums hidden sm:inline" data-testid="status-7d-accuracy">
            7D <span className={cn(
              "font-bold",
              recentAcc >= 55 ? "text-emerald-500" : recentAcc < 50 ? "text-destructive" : "text-foreground"
            )}>{recentAcc}%</span>
          </span>
        </>
      )}
      {streak !== null && streak > 0 && (
        <>
          <span className="text-muted-foreground/60 hidden sm:inline">·</span>
          <span className="tabular-nums hidden sm:inline" data-testid="status-streak">
            STREAK <span className="font-bold text-emerald-500">{streak}W</span>
          </span>
        </>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   MachineMood — small mood pill + confession (first-person voice)
   ───────────────────────────────────────────────────────────────────── */

export function MachineMood({ matches }: { matches: SlateMatch[] }) {
  const { data: stats } = useMachineStats();
  const { data: accuracy } = useAccuracy();
  const mood = deriveMood({ stats, accuracy, matches });
  const Icon = mood.Icon;
  const toneCls =
    mood.tone === "positive" ? "text-emerald-500 border-emerald-500/40 bg-emerald-500/5" :
    mood.tone === "warning"  ? "text-amber-500 border-amber-500/40 bg-amber-500/5" :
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
  // Highest-edge match (any sign), among matches with a machinePick.
  const withEdge = matches.filter(m => m.machinePick && m.edgePct !== null);
  if (withEdge.length > 0) {
    return [...withEdge].sort((a, b) => (b.edgePct ?? 0) - (a.edgePct ?? 0))[0];
  }
  // Fallback only when no match has any edge data at all → highest confidence.
  const withConf = matches.filter(m => m.machinePick && m.confidencePct !== null);
  if (withConf.length > 0) {
    return [...withConf].sort((a, b) => (b.confidencePct ?? 0) - (a.confidencePct ?? 0))[0];
  }
  // Last resort: first match with any pick at all.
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

  // Always call hooks before early returns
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

  // Reasoning teaser: 1-2 short bullets if available, else templated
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
      {/* subtle radial glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          background:
            "radial-gradient(900px 320px at 80% -10%, hsl(var(--team-home) / 0.08), transparent 60%), radial-gradient(700px 260px at 0% 110%, hsl(var(--team-away) / 0.06), transparent 55%)",
        }}
      />

      {/* Top eyebrow strip */}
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

      {/* Match context */}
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

      {/* The verdict */}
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

        {/* Conviction line */}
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
                  noLink
                  className="font-mono text-sm font-bold text-emerald-500 tabular-nums"
                  testId="hero-edge"
                />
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

      {/* Reasoning */}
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

      {/* CTAs */}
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
   TerminalChassis — CRT-style frame around the slate grid
   ───────────────────────────────────────────────────────────────────── */

export function TerminalChassis({
  title,
  meta,
  children,
  testId = "terminal-chassis",
}: {
  title: string;
  meta?: string;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <section
      className="relative border border-border bg-card"
      data-testid={testId}
      aria-label={title}
    >
      {/* corner brackets */}
      <span aria-hidden className="pointer-events-none absolute -top-px -left-px w-2.5 h-2.5 border-t-2 border-l-2 border-foreground/70" />
      <span aria-hidden className="pointer-events-none absolute -top-px -right-px w-2.5 h-2.5 border-t-2 border-r-2 border-foreground/70" />
      <span aria-hidden className="pointer-events-none absolute -bottom-px -left-px w-2.5 h-2.5 border-b-2 border-l-2 border-foreground/70" />
      <span aria-hidden className="pointer-events-none absolute -bottom-px -right-px w-2.5 h-2.5 border-b-2 border-r-2 border-foreground/70" />

      <header className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border bg-muted/40">
        <div className="flex items-center gap-2 min-w-0">
          <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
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

      <div className="p-3 sm:p-4">
        {children}
      </div>

      <footer className="px-3 py-1.5 border-t border-border bg-muted/40 flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] tracking-widest text-muted-foreground">
          {MACHINE_NAME} · {MACHINE_VERSION}
        </span>
        <span className="font-mono text-[9px] tracking-widest text-muted-foreground/70">
          //EOF
        </span>
      </footer>
    </section>
  );
}
