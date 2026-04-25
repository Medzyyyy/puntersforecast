import { useMemo } from "react";
import { Activity, Zap, Flame, TrendingDown, TrendingUp, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SlateMatch } from "@/components/SlateGrid";
import {
  type MachineStats,
  type AccuracySummary,
  isYesterdayRow,
  unitsForRow,
  useMachineStats,
  useAccuracy,
  useYesterdayResults,
} from "./utils";

export type MachineMoodKey =
  | "STREAKING"
  | "OVERCONFIDENT"
  | "BURNED"
  | "CALIBRATING"
  | "LOCKED_IN"
  | "WORKING";

export interface MoodDescriptor {
  key: MachineMoodKey;
  label: string;
  confession: string;
  Icon: typeof Activity;
  tone: "positive" | "neutral" | "warning" | "negative";
}

export function deriveMood(args: {
  stats?: MachineStats;
  accuracy?: AccuracySummary;
  matches: SlateMatch[];
  yesterdayNet: number | null;
}): MoodDescriptor {
  const { stats, accuracy, matches, yesterdayNet } = args;
  const streak = stats?.currentStreak ?? 0;
  const recent = accuracy?.recent7Days?.accuracy ?? 0;
  const sample = accuracy?.recent7Days?.totalGraded ?? 0;

  const allEdges = matches
    .map(m => m.edgePct)
    .filter((v): v is number => v !== null);
  const avgEdge =
    allEdges.length > 0
      ? allEdges.reduce((s, v) => s + v, 0) / allEdges.length
      : 0;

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

export function useDerivedMood(matches: SlateMatch[]) {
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
