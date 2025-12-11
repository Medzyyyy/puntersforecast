import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDistanceToNow } from "date-fns";
import { Check, X, Radio } from "lucide-react";
import { useState } from "react";

interface MachineStats {
  currentStreak: number;
  bestStreak: number;
  totalCorrect: number;
  totalGraded: number;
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
}

type SportFilter = 'ALL' | 'NBA' | 'EPL' | 'NFL' | 'MLB';

export default function Completed() {
  const [sportFilter, setSportFilter] = useState<SportFilter>('ALL');

  const { data: matches, isLoading } = useQuery<CompletedMatch[]>({
    queryKey: ["/api/completed/live"],
    refetchInterval: 10000,
  });

  const { data: machineStats } = useQuery<MachineStats>({
    queryKey: ["/api/machine/stats"],
    refetchInterval: 60000,
  });

  const statusColor = (status: string) => {
    if (status === "LIVE") return "bg-green-600 text-white";
    if (status === "PROVISIONAL") return "bg-yellow-600 text-black";
    if (status === "FINAL") return "bg-muted text-muted-foreground";
    return "bg-muted";
  };

  const filteredMatches = matches?.filter(m => 
    sportFilter === 'ALL' || m.league === sportFilter
  ) || [];

  const liveMatches = filteredMatches.filter(m => m.status === 'LIVE');
  const completedMatches = filteredMatches.filter(m => m.status !== 'LIVE');

  const sportOrder: SportFilter[] = ['NBA', 'EPL', 'NFL', 'MLB'];

  const groupBySport = (matchList: CompletedMatch[]) => {
    const grouped: Record<string, CompletedMatch[]> = {};
    sportOrder.forEach(sport => {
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
            <div className="flex items-center gap-1">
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
    <div className="container mx-auto py-8 px-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6 mb-6">
        <h1 className="text-2xl sm:text-3xl font-mono font-bold" data-testid="text-page-title">
          Live/Completed
        </h1>
        
        {machineStats && (
          <div className="flex flex-col items-center border-l border-border pl-6">
            <div className="text-2xl font-mono font-bold leading-none" data-testid="text-machine-streak">
              {machineStats.currentStreak}/{machineStats.bestStreak}
            </div>
            <div className="text-sm text-muted-foreground mt-1">
              Current/Best Streak
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 mb-6">
        {(['ALL', 'NBA', 'EPL', 'NFL', 'MLB'] as SportFilter[]).map((sport) => (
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
          <div className="font-mono text-muted-foreground text-xs">
            ═══════════════════════════════════════════════════════════════════════
          </div>
        )}
        
        {renderSection('COMPLETED', completedMatches, false)}
      </div>
    </div>
  );
}
