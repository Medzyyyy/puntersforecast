import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { PremiumTease } from "@/components/PremiumTease";
import type { SlateMatch } from "@/components/SlateGrid";
import { TerminalChassis } from "./TerminalChassis";

export function MarketTicker({ matches }: { matches: SlateMatch[] }) {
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
