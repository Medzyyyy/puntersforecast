import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Cpu, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PremiumTease } from "@/components/PremiumTease";
import { useAuth } from "@/hooks/useAuth";
import { MACHINE_NAME } from "@shared/constants";
import type { SlateMatch } from "@/components/SlateGrid";
import { formatHeroTime, formatAmericanOdds, pickedMoneyline } from "./utils";

interface PredictionByMatch {
  match: { id: string; homeTeam: string; awayTeam: string; league: string; startTime: string; status: string };
  prediction: {
    machinePick: "HOME" | "AWAY" | "DRAW" | null;
    confidencePct: number | null;
    rationaleBullets: string[] | null;
    fullAnalysis: string | null;
  };
}

export function pickHero(matches: SlateMatch[]): SlateMatch | null {
  const unlocked = matches.filter(m => !m.isPremiumLocked);
  const withEdge = unlocked.filter(m => m.machinePick && m.edgePct !== null);
  if (withEdge.length > 0) {
    return [...withEdge].sort((a, b) => {
      const edgeDiff = (b.edgePct ?? 0) - (a.edgePct ?? 0);
      if (edgeDiff !== 0) return edgeDiff;
      return (b.confidencePct ?? 0) - (a.confidencePct ?? 0);
    })[0];
  }
  const withConf = unlocked.filter(m => m.machinePick && m.confidencePct !== null);
  if (withConf.length > 0) {
    return [...withConf].sort((a, b) => (b.confidencePct ?? 0) - (a.confidencePct ?? 0))[0];
  }
  return unlocked.find(m => m.machinePick) ?? null;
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
        <div className="mt-1 font-serif text-base sm:text-lg leading-tight text-foreground/80" data-testid="hero-matchup">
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
              <span className="inline-flex items-baseline gap-1.5 hidden sm:inline-flex" data-testid="hero-book">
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
