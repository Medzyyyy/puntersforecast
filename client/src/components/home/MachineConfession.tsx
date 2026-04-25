import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { MACHINE_NAME } from "@shared/constants";
import {
  type ResultRow,
  isYesterdayRow,
  pickedTeam,
  unitsForRow,
  useYesterdayResults,
} from "./utils";

function confessionLine(row: ResultRow): string {
  if (row.post_mortem_analysis && row.post_mortem_analysis.trim().length > 0) {
    const trimmed = row.post_mortem_analysis.trim();
    const dot = trimmed.indexOf(". ");
    const first = dot > 0 ? trimmed.slice(0, dot + 1) : trimmed;
    return first.length > 200 ? `${first.slice(0, 197)}…` : first;
  }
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
      <section
        className="border border-border bg-card p-3 sm:p-4 space-y-2 animate-pulse"
        data-testid="machine-confession-loading"
      >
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
