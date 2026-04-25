import { Link } from "wouter";
import { Lock, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PremiumTease } from "@/components/PremiumTease";
import type { SlateMatch } from "@/components/SlateGrid";
import { formatAmericanOdds, formatHeroTime, pickedMoneyline } from "./utils";

function ConfidenceBar({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="font-mono text-muted-foreground">—</span>;
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const filled = Math.round(clamped / 5);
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

function LockedTerminalCard({ match }: { match: SlateMatch }) {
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
        <Badge
          className="font-mono text-[9px] no-default-active-elevate shrink-0 bg-blue-500/15 text-blue-500 border-blue-500/40"
          data-testid={`terminal-pro-badge-${match.id}`}
        >
          <Lock className="w-2.5 h-2.5 mr-0.5" /> PRO
        </Badge>
      </header>

      <div className="px-3 py-2 space-y-1.5">
        <div className="text-[12px] text-foreground/90 truncate">
          <span className="text-team-away">{match.awayTeam}</span>
          <span className="text-muted-foreground/60 mx-1.5">@</span>
          <span className="text-team-home">{match.homeTeam}</span>
        </div>
        <div className="grid grid-cols-[5rem_1fr] gap-x-2 gap-y-0.5 text-[10px]">
          <span className="text-muted-foreground tracking-widest">PICK</span>
          <PremiumTease
            value="—"
            variant="inline"
            className="font-bold text-foreground"
            testId={`terminal-pick-locked-${match.id}`}
          />
          <span className="text-muted-foreground tracking-widest">CONF</span>
          <PremiumTease
            value="00%"
            variant="inline"
            className="font-mono text-[10px] tabular-nums text-foreground"
            testId={`terminal-conf-locked-${match.id}`}
          />
          <span className="text-muted-foreground tracking-widest">ODDS</span>
          <PremiumTease
            value="—"
            variant="inline"
            className="font-mono tabular-nums text-foreground"
            testId={`terminal-odds-locked-${match.id}`}
          />
          <span className="text-muted-foreground tracking-widest">EDGE</span>
          <PremiumTease
            value="+0.0%"
            variant="inline"
            className="font-mono text-[11px] font-bold tabular-nums text-emerald-500"
            testId={`terminal-edge-locked-${match.id}`}
          />
        </div>
      </div>

      <footer className="px-3 py-1.5 border-t border-border flex items-center gap-1.5">
        <Link href="/subscribe" className="flex-1 min-w-0">
          <Button
            size="sm"
            variant="default"
            className="w-full font-mono text-[10px] tracking-widest bg-blue-500 hover:bg-blue-600 text-white"
            data-testid={`terminal-unlock-${match.id}`}
          >
            <Lock className="w-3 h-3 mr-1" /> UNLOCK WITH PRO
          </Button>
        </Link>
      </footer>
    </article>
  );
}

export function TerminalPlayCard({ match }: { match: SlateMatch }) {
  if (match.isPremiumLocked) {
    return <LockedTerminalCard match={match} />;
  }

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
          <Button
            size="sm"
            variant="default"
            className="w-full font-mono text-[10px] tracking-widest"
            data-testid={`terminal-agree-${match.id}`}
          >
            AGREE
          </Button>
        </Link>
        <Link href={`/match/${match.id}`} className="flex-1 min-w-0">
          <Button
            size="sm"
            variant="outline"
            className="w-full font-mono text-[10px] tracking-widest"
            data-testid={`terminal-fade-${match.id}`}
          >
            FADE
          </Button>
        </Link>
        <Link href={`/match/${match.id}`} className="shrink-0">
          <Button
            size="sm"
            variant="ghost"
            className="font-mono text-[10px] tracking-widest"
            data-testid={`terminal-detail-${match.id}`}
          >
            DETAIL <ArrowRight className="w-3 h-3 ml-1" />
          </Button>
        </Link>
      </footer>
    </article>
  );
}
