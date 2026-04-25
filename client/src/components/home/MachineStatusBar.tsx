import { useEffect, useState } from "react";
import { Cpu, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { MACHINE_NAME, MACHINE_VERSION } from "@shared/constants";
import type { SlateMatch } from "@/components/SlateGrid";
import { sessionNumber, useAccuracy } from "./utils";
import { useDerivedMood } from "./MachineMood";

function format2(n: number): string {
  return String(n).padStart(2, "0");
}

export function MachineStatusBar({ matches = [] }: { matches?: SlateMatch[] }) {
  const { user } = useAuth();
  const { data: accuracy } = useAccuracy();
  const { mood } = useDerivedMood(matches);

  const username = user?.username || user?.firstName || (user ? user.email?.split("@")[0] : null) || "GUEST";
  const session = sessionNumber();
  const recentAcc = accuracy?.recent7Days?.accuracy ?? null;

  const [now, setNow] = useState<Date>(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  const localTime = `${format2(now.getHours())}:${format2(now.getMinutes())}`;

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
        <span className="tabular-nums hidden sm:inline-flex items-center gap-1" data-testid="status-local-time">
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
        <span className="hidden sm:inline-flex items-center gap-1" data-testid="status-online">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          ONLINE
        </span>
      </div>
    </div>
  );
}
