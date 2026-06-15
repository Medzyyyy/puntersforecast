import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Clock, ChevronRight, Sparkles } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { PremiumTease } from "@/components/PremiumTease";

interface SportRecord {
  league: string;
  totalCorrect: number;
  totalGraded: number;
}

export interface SlateMatch {
  id: string;
  league: string;
  sport: string;
  homeTeam: string;
  awayTeam: string;
  startTime: string;
  machinePick: 'HOME' | 'AWAY' | 'DRAW' | null;
  confidencePct: number | null;
  edgePct: number | null;
  userPickChoice: 'AGREE' | 'DISAGREE' | null;
  communityStats: {
    agreeCount: number;
    disagreeCount: number;
    totalCount: number;
    agreePercent: number;
    disagreePercent: number;
  } | null;
}

function formatStartTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isTomorrow = d.toDateString() === tomorrow.toDateString();
  const time = format(d, 'h:mma').toLowerCase();
  if (sameDay) return `Today ${time}`;
  if (isTomorrow) return `Tomorrow ${time}`;
  return `${format(d, 'EEE')} ${time}`;
}

function MachinePickPill({
  match,
  sportRecord,
}: {
  match: SlateMatch;
  sportRecord?: SportRecord;
}) {
  if (!match.machinePick) {
    return (
      <span className="font-mono text-[10px] text-muted-foreground">PENDING</span>
    );
  }
  const team = match.machinePick === 'HOME'
    ? match.homeTeam
    : match.machinePick === 'AWAY'
    ? match.awayTeam
    : 'DRAW';
  const sideColor =
    match.machinePick === 'HOME' ? 'text-team-home' :
    match.machinePick === 'AWAY' ? 'text-team-away' :
    'text-foreground';

  const recordLabel = sportRecord && sportRecord.totalGraded > 0
    ? `${sportRecord.totalCorrect}/${sportRecord.totalGraded}`
    : null;

  return (
    <div className="flex items-baseline gap-2 flex-wrap">
      <span className="font-mono text-[9px] tracking-widest text-muted-foreground">PICK</span>
      <span className={cn("font-mono text-sm font-black truncate", sideColor)}>{team}</span>
      {recordLabel && (
        <span
          className="font-mono text-[10px] text-muted-foreground tabular-nums shrink-0"
          title={`${match.league} machine record: ${recordLabel} correct`}
          data-testid={`slate-record-${match.id}`}
        >
          {recordLabel}
        </span>
      )}
      {match.edgePct !== null && match.edgePct > 0 && (
        <span className="font-mono text-[10px] tabular-nums shrink-0 inline-flex items-baseline gap-1">
          <span className="text-muted-foreground">·</span>
          <PremiumTease
            value={`+${match.edgePct}% edge`}
            variant="inline"
            noLink
            className="font-mono text-[10px] tabular-nums text-emerald-500"
            testId={`slate-edge-${match.id}`}
          />
        </span>
      )}
    </div>
  );
}

export function SlateGrid({
  matches,
  emptyMessage = "No matches scheduled right now.",
}: {
  matches: SlateMatch[];
  emptyMessage?: string;
}) {
  const { data: bySportData } = useQuery<{ bySport: SportRecord[] }>({
    queryKey: ["/api/machine/stats/by-sport"],
    staleTime: 5 * 60_000,
  });

  const sportMap = new Map<string, SportRecord>();
  bySportData?.bySport?.forEach(s => sportMap.set(s.league, s));

  if (matches.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground font-mono text-sm" data-testid="slate-empty">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="slate-grid">
      {matches.map(m => (
        <Link key={m.id} href={`/match/${m.id}`}>
          <div
            id={`match-${m.id}`}
            className="border border-border bg-card hover-elevate active-elevate-2 p-3 cursor-pointer flex flex-col gap-2 scroll-mt-24"
            data-testid={`slate-card-${m.id}`}
          >
            {/* Top: league + time */}
            <div className="flex items-center justify-between gap-2">
              <Badge className="font-mono text-[9px] no-default-active-elevate shrink-0">
                {m.league}
              </Badge>
              <span className="font-mono text-[10px] text-muted-foreground flex items-center gap-1">
                <Clock className="w-2.5 h-2.5" />
                {formatStartTime(m.startTime)}
              </span>
            </div>

            {/* Teams */}
            <div className="font-mono text-sm leading-tight">
              <span className="text-team-away">{m.awayTeam}</span>
              <span className="text-muted-foreground/50 mx-1">@</span>
              <span className="text-team-home">{m.homeTeam}</span>
            </div>

            {/* Machine pick */}
            <MachinePickPill match={m} sportRecord={sportMap.get(m.league)} />

            {/* Bottom: user pick + community + chevron */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/60">
              <div className="flex items-center gap-2 min-w-0">
                {m.userPickChoice ? (
                  <span
                    className={cn(
                      "font-mono text-[9px] px-1.5 py-0.5 border",
                      m.userPickChoice === 'AGREE'
                        ? "border-green-500/50 text-green-500 bg-green-500/10"
                        : "border-destructive/50 text-destructive bg-destructive/10"
                    )}
                    data-testid={`slate-user-pick-${m.id}`}
                  >
                    {m.userPickChoice}
                  </span>
                ) : (
                  <span className="font-mono text-[10px] text-muted-foreground flex items-center gap-1">
                    <Sparkles className="w-2.5 h-2.5" />
                    Tap to vote
                  </span>
                )}
                {m.userPickChoice && m.communityStats && m.communityStats.totalCount > 0 && (
                  <span className="font-mono text-[9px] text-muted-foreground tabular-nums truncate">
                    {m.communityStats.agreePercent}% agree · {m.communityStats.totalCount} voters
                  </span>
                )}
              </div>
              <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}

export function useSlate(leagueFilter?: string) {
  const url = leagueFilter && leagueFilter !== 'ALL'
    ? `/api/predictions/slate?league=${leagueFilter}`
    : '/api/predictions/slate';
  return useQuery<{ matches: SlateMatch[] }>({
    queryKey: [url],
    staleTime: 30_000,
  });
}
