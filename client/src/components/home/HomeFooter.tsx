import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { MACHINE_NAME } from "@shared/constants";
import { useAccuracy, useMachineStats } from "./utils";

export function HomeFooter() {
  const { data: stats } = useMachineStats();
  const { data: accuracy } = useAccuracy();
  const totalCorrect = stats?.totalCorrect ?? 0;
  const totalGraded = stats?.totalGraded ?? 0;
  const totalLosses = Math.max(0, totalGraded - totalCorrect);
  const overallAcc = accuracy?.overall?.accuracy ?? null;
  const clv = accuracy?.clv?.overall ?? null;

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
