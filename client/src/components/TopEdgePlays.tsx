import { Link } from "wouter";
import { Flame, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { PremiumTease } from "@/components/PremiumTease";
import type { SlateMatch } from "@/components/SlateGrid";

interface TopEdgePlaysProps {
  matches: SlateMatch[];
  limit?: number;
}

export function TopEdgePlays({ matches, limit = 3 }: TopEdgePlaysProps) {
  const ranked = matches
    .filter(m => m.edgePct !== null && m.edgePct > 0 && m.machinePick)
    .sort((a, b) => (b.edgePct ?? 0) - (a.edgePct ?? 0))
    .slice(0, limit);

  if (ranked.length === 0) return null;

  return (
    <section
      className="border border-border bg-card"
      data-testid="top-edge-plays"
      aria-labelledby="top-edge-plays-heading"
    >
      <header className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border">
        <div className="flex items-center gap-2 min-w-0">
          <Flame className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <h2
            id="top-edge-plays-heading"
            className="font-mono text-[10px] tracking-[0.2em] font-black truncate"
          >
            TOP EDGE PLAYS
          </h2>
        </div>
        <span className="font-mono text-[9px] text-muted-foreground tabular-nums shrink-0">
          {ranked.length} of {matches.length}
        </span>
      </header>
      <ol className="divide-y divide-border">
        {ranked.map((m, idx) => {
          const team = m.machinePick === 'HOME'
            ? m.homeTeam
            : m.machinePick === 'AWAY'
            ? m.awayTeam
            : 'DRAW';
          const sideColor =
            m.machinePick === 'HOME' ? 'text-team-home' :
            m.machinePick === 'AWAY' ? 'text-team-away' :
            'text-foreground';
          return (
            <li key={m.id}>
              <Link href={`/match/${m.id}`}>
                <div
                  className="flex items-center gap-3 px-3 py-2 hover-elevate active-elevate-2 cursor-pointer"
                  data-testid={`top-edge-play-${m.id}`}
                >
                  <span className="font-mono text-xs font-black text-muted-foreground tabular-nums w-4 shrink-0">
                    {idx + 1}
                  </span>
                  <div className="flex flex-col min-w-0 flex-1">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className={cn("font-mono text-sm font-black truncate", sideColor)}>
                        {team}
                      </span>
                      <span className="font-mono text-[9px] text-muted-foreground truncate">
                        {m.league} · {m.awayTeam} @ {m.homeTeam}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2 mt-0.5">
                      {m.confidencePct !== null && (
                        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                          {m.confidencePct}% conf
                        </span>
                      )}
                      <PremiumTease
                        value={`+${m.edgePct}% edge`}
                        variant="inline"
                        noLink
                        className="font-mono text-[10px] tabular-nums text-emerald-500 font-bold"
                        testId={`top-edge-value-${m.id}`}
                      />
                    </div>
                  </div>
                  <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />
                </div>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
