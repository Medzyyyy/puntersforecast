import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { isYesterdayRow, pickedTeam, useYesterdayResults } from "./utils";
import { TerminalChassis } from "./TerminalChassis";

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
