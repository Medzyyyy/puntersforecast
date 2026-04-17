import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { usePageMeta } from "@/hooks/usePageMeta";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDistanceToNow } from "date-fns";
import { Check, X, Radio } from "lucide-react";
import { useState } from "react";

interface SportStreak {
  league: string;
  currentStreak: number;
  bestStreak: number;
  totalCorrect: number;
  totalGraded: number;
}

interface BySportStats {
  bySport: SportStreak[];
}

interface TeamAccuracy {
  correct: number;
  total: number;
  pct: number;
}

interface CompletedMatch {
  id: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  startTime: string;
  status: string;
  scoreHome: number;
  scoreAway: number;
  clock?: string;
  machinePick: string;
  userChoice?: string;
  isGold: boolean;
  isMachineCorrect?: boolean;
  isUserCorrect?: boolean;
  machinePickAccuracy?: TeamAccuracy | null;
}

type SportFilter = 'ALL' | 'NBA' | 'EPL' | 'NFL' | 'MLB' | 'AFL' | 'NRL' | 'NHL';

const SPORT_ORDER: SportFilter[] = ['NBA', 'EPL', 'NFL', 'MLB', 'AFL', 'NRL', 'NHL'];

export default function Completed() {
  usePageMeta(
    "Past Predictions",
    "Browse every prediction The Machine has ever made. Results, accuracy, and full match breakdowns across NBA, EPL, NFL, MLB, AFL, NRL, and NHL.",
    "/completed"
  );
  const [sportFilter, setSportFilter] = useState<SportFilter>('ALL');

  const { data: matches, isLoading } = useQuery<CompletedMatch[]>({
    queryKey: ["/api/completed/live"],
    refetchInterval: 10000,
  });

  const { data: bySportData } = useQuery<BySportStats>({
    queryKey: ["/api/machine/stats/by-sport"],
    refetchInterval: 60000,
  });

  const visibleStreaks = bySportData?.bySport.filter(s => s.totalGraded > 0) ?? [];

  const statusColor = (status: string) => {
    if (status === "LIVE") return "bg-green-600 text-white";
    if (status === "PROVISIONAL") return "bg-yellow-600 text-black";
    if (status === "FINAL") return "bg-muted text-muted-foreground";
    return "bg-muted";
  };

  const filteredMatches = matches?.filter(m =>
    sportFilter === 'ALL' || m.league === sportFilter
  ) || [];

  // Defensive guard: if a match has been "LIVE" for >6h with no score, it is
  // almost certainly a stale-status bug rather than a real in-progress game.
  const isStaleLive = (m: CompletedMatch) => {
    if (m.status !== 'LIVE') return false;
    const startedMs = new Date(m.startTime).getTime();
    const ageHours = (Date.now() - startedMs) / 3_600_000;
    const noScore = (m.homeScore ?? 0) === 0 && (m.awayScore ?? 0) === 0;
    return ageHours > 6 && noScore;
  };

  const liveMatches = filteredMatches.filter(m => m.status === 'LIVE' && !isStaleLive(m));
  const completedMatches = filteredMatches.filter(m => m.status !== 'LIVE' || isStaleLive(m));

  const groupBySport = (matchList: CompletedMatch[]) => {
    const grouped: Record<string, CompletedMatch[]> = {};
    SPORT_ORDER.forEach(sport => {
      const sportMatches = matchList.filter(m => m.league === sport);
      if (sportMatches.length > 0) {
        grouped[sport] = sportMatches;
      }
    });
    return grouped;
  };

  const renderMatchCard = (match: CompletedMatch) => (
    <Link key={match.id} href={`/completed/${match.id}`}>
      <div
        className="flex items-center justify-between p-4 border border-border hover-elevate active-elevate-2 cursor-pointer"
        data-testid={`match-${match.id}`}
      >
        <div className="flex-1 space-y-2">
          <div className="flex items-center gap-3 flex-wrap">
            <Badge className={statusColor(match.status)}>
              {match.status}
            </Badge>
            {match.isGold && (
              <Badge className="bg-rank-oracle text-black">GOLD</Badge>
            )}
            <span className="text-sm text-muted-foreground uppercase">
              {match.league}
            </span>
          </div>

          <div className="font-mono font-semibold text-lg">
            {match.awayTeam} {match.scoreAway} - {match.scoreHome} {match.homeTeam}
          </div>

          {match.clock && (
            <div className="text-sm text-muted-foreground">{match.clock}</div>
          )}

          <div className="flex items-center gap-4 text-sm flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-muted-foreground">
                Machine: {match.machinePick === "HOME" ? match.homeTeam : match.machinePick === "AWAY" ? match.awayTeam : match.machinePick}
              </span>
              {match.isMachineCorrect !== undefined && (
                match.isMachineCorrect ? (
                  <Check className="w-4 h-4 text-green-500" data-testid={`machine-correct-${match.id}`} />
                ) : (
                  <X className="w-4 h-4 text-red-500" data-testid={`machine-wrong-${match.id}`} />
                )
              )}
              {match.machinePickAccuracy && match.machinePickAccuracy.total > 0 && (
                <span
                  className="font-mono text-[10px] tracking-wide text-muted-foreground"
                  data-testid={`machine-accuracy-${match.id}`}
                >
                  ({match.machinePickAccuracy.correct}/{match.machinePickAccuracy.total} · {match.machinePickAccuracy.pct}%)
                </span>
              )}
            </div>
            {match.userChoice && (
              <div className="flex items-center gap-1">
                <span className="text-muted-foreground">You: {match.userChoice}</span>
                {match.isUserCorrect !== undefined && (
                  match.isUserCorrect ? (
                    <Check className="w-4 h-4 text-green-500" data-testid={`user-correct-${match.id}`} />
                  ) : (
                    <X className="w-4 h-4 text-red-500" data-testid={`user-wrong-${match.id}`} />
                  )
                )}
              </div>
            )}
          </div>
        </div>

        <div className="text-sm text-muted-foreground">
          {formatDistanceToNow(new Date(match.startTime), { addSuffix: true })}
        </div>
      </div>
    </Link>
  );

  const renderSection = (title: string, matchList: CompletedMatch[], isLive: boolean) => {
    if (matchList.length === 0) return null;

    const grouped = sportFilter === 'ALL' ? groupBySport(matchList) : { [sportFilter]: matchList };

    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          {isLive && <Radio className="w-5 h-5 text-green-500 animate-pulse" />}
          <h2 className="text-xl font-mono font-bold" data-testid={`section-${title.toLowerCase()}`}>
            {title} ({matchList.length})
          </h2>
        </div>

        {Object.entries(grouped).map(([sport, sportMatches]) => (
          <div key={sport} className="space-y-2">
            {sportFilter === 'ALL' && (
              <div className="flex items-center gap-2 py-1">
                <div className="text-sm font-mono font-semibold text-muted-foreground uppercase">
                  {sport}
                </div>
                <div className="flex-1 h-px bg-border" />
              </div>
            )}
            <div className="space-y-3">
              {sportMatches.map(renderMatchCard)}
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto w-full">
      <div className="px-4 sm:px-8 pt-8 pb-6 border-b border-border mb-6">
        <div className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground mb-2">
          PUNTERSFORECAST · RESULTS
        </div>
        <h1 className="font-mono font-bold text-2xl sm:text-3xl leading-none tracking-tight" data-testid="text-page-title">
          RESULTS
        </h1>
      </div>
      <div className="px-4 sm:px-8">
      <div className="flex flex-col gap-4 mb-6">

        {visibleStreaks.length > 0 && (
          <div className="border border-border p-3">
            <div className="font-mono text-xs text-muted-foreground mb-2 tracking-widest">
              MACHINE STREAK · CURRENT / BEST
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              {SPORT_ORDER.filter(s => visibleStreaks.some(v => v.league === s)).map(sport => {
                const streak = visibleStreaks.find(v => v.league === sport)!;
                return (
                  <div key={sport} className="flex items-baseline gap-2" data-testid={`streak-${sport.toLowerCase()}`}>
                    <span className="font-mono text-xs text-muted-foreground">{sport}</span>
                    <span className="font-mono font-bold text-base">
                      <span className={streak.currentStreak > 0 ? 'text-green-500' : 'text-foreground'}>
                        {streak.currentStreak}
                      </span>
                      <span className="text-muted-foreground text-xs">/{streak.bestStreak}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 mb-6">
        {(['ALL', 'NBA', 'EPL', 'NFL', 'MLB', 'AFL', 'NRL', 'NHL'] as SportFilter[]).map((sport) => (
          <Button
            key={sport}
            size="sm"
            variant={sportFilter === sport ? 'default' : 'outline'}
            onClick={() => setSportFilter(sport)}
            className="font-mono text-xs"
            data-testid={`button-filter-${sport.toLowerCase()}`}
          >
            {sport}
          </Button>
        ))}
      </div>

      {isLoading && (
        <div className="text-center p-8 text-muted-foreground font-mono">Loading...</div>
      )}

      {!isLoading && filteredMatches.length === 0 && (
        <div className="text-center p-8 text-muted-foreground font-mono">
          No {sportFilter === 'ALL' ? '' : sportFilter + ' '}matches yet
        </div>
      )}

      <div className="space-y-8">
        {renderSection('LIVE', liveMatches, true)}

        {liveMatches.length > 0 && completedMatches.length > 0 && (
          <div className="border-t border-border" />
        )}

        {renderSection('COMPLETED', completedMatches, false)}
      </div>
      </div>
    </div>
  );
}
