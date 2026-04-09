import { useQuery } from "@tanstack/react-query";
import { PredictionCard } from "@/components/PredictionCard";
import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Clock, X, Trophy, Star, ThumbsUp, Gamepad2, ChevronRight } from "lucide-react";
import { useLocation, useSearch } from "wouter";
import { useNextPredictionCountdown } from "@/hooks/useNextPredictionCountdown";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { isPremiumLeague, PREMIUM_LEAGUE_DISPLAY } from "@/lib/premiumLeagues";

type LeagueFilter = string;

const LS_FILTER_KEY = 'pf_league_filter';

interface ActiveLeagueItem {
  code: string;
  count: number;
}

interface TodayPickRow {
  match: {
    id: string;
    league: string;
    sport: string;
    homeTeam: string;
    awayTeam: string;
    startTime: string;
  };
  machinePick: string | null;
  userPickChoice: string | null;
  communityStats: {
    agreeCount: number;
    disagreeCount: number;
    totalCount: number;
    agreePercent: number;
    disagreePercent: number;
  } | null;
}

function PickReviewList({ picks, leagueFilter, onRowClick }: {
  picks: TodayPickRow[];
  leagueFilter: LeagueFilter;
  onRowClick: (matchId: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);

  const filtered = leagueFilter === 'ALL'
    ? picks
    : picks.filter(p => p.match.league === leagueFilter);

  if (filtered.length === 0) return null;

  // Sort by startTime ascending (soonest match first)
  const sorted = [...filtered].sort((a, b) =>
    new Date(a.match.startTime).getTime() - new Date(b.match.startTime).getTime()
  );

  // Group by league
  const grouped: Record<string, TodayPickRow[]> = {};
  for (const row of sorted) {
    if (!grouped[row.match.league]) grouped[row.match.league] = [];
    grouped[row.match.league].push(row);
  }
  const leagueOrder = Object.keys(grouped);

  const visible = showAll ? sorted : sorted.slice(0, 2);
  const visibleSet = new Set(visible.map(r => r.match.id));

  return (
    <div className="max-w-2xl mx-auto px-4 pb-8" data-testid="section-pick-review">
      <div className="flex items-center justify-between mb-3">
        <div className="text-xs font-mono text-muted-foreground tracking-widest uppercase">
          Your Picks Today
        </div>
        {sorted.length > 2 && (
          <button
            onClick={() => setShowAll(v => !v)}
            className="font-mono text-[10px] text-muted-foreground underline underline-offset-2 hover:text-foreground transition-colors"
            data-testid="button-toggle-all-picks"
          >
            {showAll ? 'Show Less' : `Show All (${sorted.length})`}
          </button>
        )}
      </div>
      <div className="space-y-0.5">
        {leagueOrder.map(league => {
          const rows = grouped[league].filter(r => visibleSet.has(r.match.id));
          if (rows.length === 0) return null;
          return (
            <div key={league}>
              {/* League group separator */}
              {leagueOrder.length > 1 && (
                <div className="flex items-center gap-2 py-1.5 mt-1 first:mt-0">
                  <div className="h-px flex-1 bg-border" />
                  <span className="font-mono text-[9px] tracking-widest text-muted-foreground/60">{league}</span>
                  <div className="h-px flex-1 bg-border" />
                </div>
              )}
              {rows.map((row) => {
                const machineTeam = row.machinePick === 'HOME'
                  ? row.match.homeTeam
                  : row.machinePick === 'AWAY'
                  ? row.match.awayTeam
                  : row.machinePick ?? '—';

                return (
                  <button
                    key={row.match.id}
                    onClick={() => onRowClick(row.match.id)}
                    className="w-full text-left border border-border bg-card hover-elevate active-elevate-2 p-3 flex items-center gap-3"
                    data-testid={`row-pick-review-${row.match.id}`}
                  >
                    <Badge className="font-mono text-[10px] shrink-0 no-default-active-elevate">
                      {row.match.league}
                    </Badge>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="font-mono text-xs text-foreground truncate">
                        {row.match.awayTeam} @ {row.match.homeTeam}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {row.userPickChoice && (
                          <span
                            className={cn(
                              "font-mono text-[10px] px-1.5 py-0.5 border",
                              row.userPickChoice === 'AGREE'
                                ? "border-green-500/50 text-green-500 bg-green-500/10"
                                : "border-destructive/50 text-destructive bg-destructive/10"
                            )}
                            data-testid={`badge-user-pick-${row.match.id}`}
                          >
                            {row.userPickChoice}
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-muted-foreground">
                          Machine: <span className="text-foreground">{machineTeam}</span>
                        </span>
                      </div>
                      {row.communityStats && (
                        <div className="space-y-0.5" data-testid={`consensus-bar-${row.match.id}`}>
                          <div className="h-1 w-full bg-muted overflow-hidden">
                            <div
                              className="h-full bg-foreground/60"
                              style={{ width: `${row.communityStats.agreePercent}%` }}
                            />
                          </div>
                          <div className="flex justify-between font-mono text-[9px] text-muted-foreground">
                            <span>AGREE {row.communityStats.agreePercent}%</span>
                            <span>DISAGREE {row.communityStats.disagreePercent}%</span>
                          </div>
                        </div>
                      )}
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function getLeagueLabel(league: string): string {
  if (league === 'ALL') return 'ALL';
  if (PREMIUM_LEAGUE_DISPLAY[league]) return PREMIUM_LEAGUE_DISPLAY[league];
  return league;
}

function SportFilterBar({
  value,
  onChange,
  leagues,
  activeCounts,
  isLoading: filtersLoading,
}: {
  value: LeagueFilter;
  onChange: (v: string) => void;
  leagues: string[];
  activeCounts: Record<string, number>;
  isLoading?: boolean;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [showFade, setShowFade] = useState(false);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const check = () => setShowFade(el.scrollWidth > el.clientWidth + 4);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [leagues]);

  if (filtersLoading) {
    return (
      <div className="w-full flex justify-center px-4 py-1 gap-1.5">
        {[0, 1, 2].map(i => (
          <div key={i} className="h-7 w-14 bg-muted rounded-full animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="relative w-full">
      <div
        ref={wrapperRef}
        className="w-full overflow-x-auto scrollbar-none"
        style={{ maskImage: showFade ? 'linear-gradient(to right, black 80%, transparent 100%)' : undefined }}
      >
        <div className="flex justify-center gap-1.5 px-4 py-1 min-w-max mx-auto">
          {leagues.map(league => {
            const count = league === 'ALL' ? undefined : activeCounts[league];
            return (
              <button
                key={league}
                data-testid={`toggle-filter-${league.toLowerCase()}`}
                onClick={() => onChange(league)}
                className={cn(
                  "font-mono text-xs px-3 py-1.5 rounded-full border transition-colors whitespace-nowrap flex items-center gap-1.5",
                  value === league
                    ? "bg-foreground text-background border-foreground"
                    : "bg-transparent text-muted-foreground border-border hover:text-foreground hover:border-foreground/50"
                )}
              >
                {getLeagueLabel(league)}
                {count !== undefined && count > 0 && (
                  <span className={cn(
                    "font-mono text-[9px]",
                    value === league ? "text-background/70" : "text-muted-foreground/60"
                  )}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  const { isAuthenticated, isPremium, isAdmin, isModerator } = useAuth();
  const canAccessPremium = isPremium || isAdmin || isModerator;
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const targetMatchId = new URLSearchParams(searchString).get("matchId");
  const [refreshKey, setRefreshKey] = useState(0);
  const [showHowItWorks, setShowHowItWorks] = useState(() => {
    try {
      return localStorage.getItem('pf_how_it_works_dismissed') !== 'true';
    } catch {
      return true;
    }
  });

  // Fetch active leagues with counts
  const { data: activeLeaguesData, isLoading: activeLeaguesLoading } = useQuery<{ leagues: ActiveLeagueItem[] }>({
    queryKey: ['/api/predictions/active-leagues'],
    staleTime: 60_000,
  });

  const activeLeagueItems = activeLeaguesData?.leagues ?? [];
  const activeCodes = activeLeagueItems.map(l => l.code);
  const activeCounts: Record<string, number> = {};
  for (const l of activeLeagueItems) activeCounts[l.code] = l.count;

  // Build the filter pill list: ALL + only active leagues (filtered by premium access)
  const visibleActiveCodes = canAccessPremium
    ? activeCodes
    : activeCodes.filter(c => !isPremiumLeague(c));

  // Only show tabs for leagues that are actually active — plus ALL always
  const sortedLeagues = [
    'ALL',
    ...visibleActiveCodes.sort((a, b) => a.localeCompare(b)),
  ];

  // Initialize to saved value (or ALL). Will be validated once active leagues load.
  const [leagueFilter, setLeagueFilterState] = useState<LeagueFilter>(() => {
    try {
      const saved = localStorage.getItem(LS_FILTER_KEY);
      if (saved) return saved;
    } catch {}
    return 'ALL';
  });

  // Once active leagues load, validate & restore persisted filter:
  // - if saved league is still active, keep it
  // - if saved league is no longer active (or invalid), fall back to ALL
  const hasAppliedPersistedFilter = useRef(false);
  useEffect(() => {
    if (!activeLeaguesData || hasAppliedPersistedFilter.current) return;
    hasAppliedPersistedFilter.current = true;
    try {
      const saved = localStorage.getItem(LS_FILTER_KEY);
      if (!saved || saved === 'ALL') return;
      if (activeCodes.includes(saved)) {
        // Saved league is still active — apply it
        setLeagueFilterState(saved);
      } else {
        // Saved league no longer has picks — silently fall back
        setLeagueFilterState('ALL');
        localStorage.setItem(LS_FILTER_KEY, 'ALL');
      }
    } catch {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLeaguesData]);

  const countdown = useNextPredictionCountdown(leagueFilter);

  // Auto-redirect to ALL when no results on a specific league filter
  const [autoRedirectCountdown, setAutoRedirectCountdown] = useState<number | null>(null);
  const autoRedirectRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearAutoRedirect = () => {
    if (autoRedirectRef.current) {
      clearInterval(autoRedirectRef.current);
      autoRedirectRef.current = null;
    }
    setAutoRedirectCountdown(null);
  };

  // Fetch today's picks for post-pick review (authenticated users only)
  const { data: todayPicksData } = useQuery<{ picks: TodayPickRow[] }>({
    queryKey: ["/api/predictions/today-picks"],
    enabled: isAuthenticated,
    staleTime: 30_000,
  });

  // Build query URL with league filter
  const buildQueryUrl = () => {
    const params = new URLSearchParams();
    if (leagueFilter !== 'ALL') {
      params.append('league', leagueFilter);
    }
    const queryString = params.toString();
    return `/api/predictions/random/${refreshKey}${queryString ? `?${queryString}` : ''}`;
  };

  const queryUrl = targetMatchId
    ? `/api/predictions/by-match/${targetMatchId}`
    : buildQueryUrl();

  const { data: prediction, isLoading, error } = useQuery<any>({
    queryKey: [queryUrl],
    queryFn: async () => {
      const res = await fetch(queryUrl, { credentials: 'include' });
      if (!res.ok) {
        if (res.status === 404) return { endOfDay: true };
        throw new Error(`${res.status}`);
      }
      return res.json();
    },
    enabled: true,
    staleTime: 30_000,
    refetchOnMount: true,
  });

  // Determine empty/no-results state
  const isEmptyForFilter = !isLoading && !error && (!prediction || prediction.endOfDay) && leagueFilter !== 'ALL';

  // Start auto-redirect countdown when we're showing an empty filtered state
  useEffect(() => {
    if (isEmptyForFilter && !targetMatchId) {
      setAutoRedirectCountdown(3);
      autoRedirectRef.current = setInterval(() => {
        setAutoRedirectCountdown(prev => {
          if (prev === null) return null;
          if (prev <= 1) {
            clearInterval(autoRedirectRef.current!);
            autoRedirectRef.current = null;
            // Switch to ALL
            setLeagueFilterState('ALL');
            try { localStorage.setItem(LS_FILTER_KEY, 'ALL'); } catch {}
            setRefreshKey(k => k + 1);
            return null;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      clearAutoRedirect();
    }
    return () => clearAutoRedirect();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEmptyForFilter, leagueFilter, targetMatchId]);

  const handleRefresh = () => {
    if (targetMatchId) {
      setLocation('/');
    } else {
      setRefreshKey(prev => prev + 1);
    }
  };

  const handleLeagueFilterChange = (value: string) => {
    if (value && sortedLeagues.includes(value)) {
      if (targetMatchId) setLocation('/');
      setLeagueFilterState(value);
      try { localStorage.setItem(LS_FILTER_KEY, value); } catch {}
      setRefreshKey(prev => prev + 1);
    }
  };

  const handlePickReviewRowClick = (matchId: string) => {
    setLocation(`/?matchId=${matchId}`);
  };

  const dismissHowItWorks = () => {
    setShowHowItWorks(false);
    try { localStorage.setItem('pf_how_it_works_dismissed', 'true'); } catch {}
  };

  if (isLoading) {
    return (
      <div className="flex flex-col h-[calc(100vh-4rem)]">
        <div className="flex-1 overflow-y-auto">
          <div className="px-4 py-2">
            <SportFilterBar
              value={leagueFilter}
              onChange={handleLeagueFilterChange}
              leagues={sortedLeagues}
              activeCounts={activeCounts}
              isLoading={activeLeaguesLoading}
            />
          </div>
          <div className="max-w-2xl mx-auto px-4 py-2 space-y-3 animate-pulse">
            <div className="border rounded-md p-4 space-y-4 bg-card">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="h-3 w-24 bg-muted rounded" />
                  <div className="h-6 w-48 bg-muted rounded" />
                </div>
                <div className="flex gap-2">
                  <div className="h-9 w-9 bg-muted rounded-md" />
                  <div className="h-9 w-9 bg-muted rounded-md" />
                </div>
              </div>
              <div className="text-center py-2 space-y-2">
                <div className="h-3 w-36 bg-muted rounded mx-auto" />
                <div className="h-8 w-56 bg-muted rounded mx-auto" />
              </div>
              <div className="border border-border p-3 space-y-2">
                <div className="flex justify-between">
                  <div className="h-3 w-16 bg-muted rounded" />
                  <div className="h-3 w-16 bg-muted rounded" />
                </div>
                <div className="h-4 w-full bg-muted rounded" />
              </div>
              <div className="space-y-2 pt-1">
                <div className="h-3 w-full bg-muted rounded" />
                <div className="h-3 w-5/6 bg-muted rounded" />
                <div className="h-3 w-4/6 bg-muted rounded" />
              </div>
              <div className="flex gap-3 pt-1">
                <div className="h-10 flex-1 bg-muted rounded-md" />
                <div className="h-10 flex-1 bg-muted rounded-md" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-muted-foreground font-mono">Failed to load prediction</div>
      </div>
    );
  }

  if (!prediction) {
    return (
      <div className="flex flex-col h-[calc(100vh-4rem)]">
        <div className="sticky top-0 z-50 bg-background border-b border-border">
          <div className="container mx-auto px-4 py-6 text-center">
            <h1 className="text-4xl font-mono font-bold" data-testid="text-page-title">
              THE MACHINE
            </h1>
          </div>
        </div>

        <div className="flex-1 flex flex-col">
          <div className="pt-8 pb-4">
            <SportFilterBar
              value={leagueFilter}
              onChange={handleLeagueFilterChange}
              leagues={sortedLeagues}
              activeCounts={activeCounts}
            />
          </div>

          <div className="flex-1 flex items-center justify-center">
            <div className="max-w-md text-center space-y-6 px-4">
              {leagueFilter !== 'ALL' ? (
                <>
                  <div className="text-2xl font-mono font-bold" data-testid="text-no-predictions-title">
                    No {getLeagueLabel(leagueFilter)} picks right now
                  </div>
                  <div className="text-muted-foreground font-mono text-sm" data-testid="text-no-predictions-message">
                    Try another sport or check back later.
                  </div>
                  {autoRedirectCountdown !== null && (
                    <div className="font-mono text-xs text-muted-foreground" data-testid="text-auto-redirect">
                      Switching to All Sports in {autoRedirectCountdown}…
                    </div>
                  )}
                  <div className="flex flex-col items-center gap-3">
                    <Button
                      variant="default"
                      className="font-mono"
                      onClick={() => {
                        clearAutoRedirect();
                        handleLeagueFilterChange('ALL');
                      }}
                      data-testid="button-see-all-sports"
                    >
                      See All Sports →
                    </Button>
                    {autoRedirectCountdown !== null && (
                      <button
                        className="font-mono text-xs text-muted-foreground underline underline-offset-2"
                        onClick={() => clearAutoRedirect()}
                        data-testid="button-cancel-auto-redirect"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                  <div className="pt-4 border-t border-border">
                    <p className="font-mono text-xs text-muted-foreground mb-3">While you wait — play Hoop Shot</p>
                    <Button
                      variant="outline"
                      className="font-mono"
                      onClick={() => setLocation("/play")}
                      data-testid="button-play-arcade-idle"
                    >
                      <Gamepad2 className="w-4 h-4 mr-2" />
                      PLAY
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-2xl font-mono font-bold" data-testid="text-no-predictions-title">
                    No predictions available yet
                  </div>
                  <div className="text-muted-foreground font-mono space-y-2" data-testid="text-no-predictions-message">
                    <p>Predictions are available 12 hours before each match starts.</p>
                    <div className="flex items-center justify-center gap-2 text-lg mt-4">
                      <Clock className="h-5 w-5" />
                      <span data-testid="text-countdown">Next prediction in: {countdown}</span>
                    </div>
                  </div>
                  <div className="pt-2">
                    <p className="font-mono text-xs text-muted-foreground mb-3">While you wait — play Hoop Shot</p>
                    <Button
                      variant="outline"
                      className="font-mono"
                      onClick={() => setLocation("/play")}
                      data-testid="button-play-arcade-idle"
                    >
                      <Gamepad2 className="w-4 h-4 mr-2" />
                      PLAY
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (prediction.endOfDay) {
    const allTodayPicks = todayPicksData?.picks ?? [];
    const filteredTodayPicks = leagueFilter === 'ALL'
      ? allTodayPicks
      : allTodayPicks.filter(p => p.match.league === leagueFilter);
    const hasPicks = isAuthenticated && filteredTodayPicks.length > 0;
    return (
      <div className="flex flex-col h-[calc(100vh-4rem)]">
        <div className="sticky top-0 z-50 bg-background border-b border-border">
          <div className="container mx-auto px-4 py-6 text-center">
            <h1 className="text-4xl font-mono font-bold" data-testid="text-page-title">
              THE MACHINE
            </h1>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="pt-8 pb-4">
            <SportFilterBar
              value={leagueFilter}
              onChange={handleLeagueFilterChange}
              leagues={sortedLeagues}
              activeCounts={activeCounts}
            />
          </div>

          {leagueFilter !== 'ALL' && filteredTodayPicks.length === 0 ? (
            /* Empty state for specific league in end-of-day view */
            <div className="flex items-center justify-center min-h-[200px]">
              <div className="max-w-md text-center space-y-4 px-4">
                <div className="text-xl font-mono font-bold">
                  No {getLeagueLabel(leagueFilter)} picks right now
                </div>
                <div className="text-muted-foreground font-mono text-sm">
                  Try another sport or check back later.
                </div>
                {autoRedirectCountdown !== null && (
                  <div className="font-mono text-xs text-muted-foreground" data-testid="text-auto-redirect-eod">
                    Switching to All Sports in {autoRedirectCountdown}…
                  </div>
                )}
                <div className="flex flex-col items-center gap-3">
                  <Button
                    variant="default"
                    className="font-mono"
                    onClick={() => {
                      clearAutoRedirect();
                      handleLeagueFilterChange('ALL');
                    }}
                    data-testid="button-see-all-sports-eod"
                  >
                    See All Sports →
                  </Button>
                  {autoRedirectCountdown !== null && (
                    <button
                      className="font-mono text-xs text-muted-foreground underline underline-offset-2"
                      onClick={() => clearAutoRedirect()}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="text-center space-y-4 px-4 pb-8">
                <div className="text-2xl font-mono font-bold" data-testid="text-end-of-day-title">
                  That's all for today!
                </div>
                <div className="text-muted-foreground font-mono space-y-2" data-testid="text-end-of-day-message">
                  <p>Predictions are available 12 hours before each match.</p>
                  <div className="flex items-center justify-center gap-2 text-lg mt-4">
                    <Clock className="h-5 w-5" />
                    <span data-testid="text-countdown">Next prediction in: {countdown}</span>
                  </div>
                </div>
                <div className="pt-2">
                  <p className="font-mono text-xs text-muted-foreground mb-3">While you wait — play Hoop Shot</p>
                  <Button
                    variant="outline"
                    className="font-mono"
                    onClick={() => setLocation("/play")}
                    data-testid="button-play-arcade-eod"
                  >
                    <Gamepad2 className="w-4 h-4 mr-2" />
                    PLAY
                  </Button>
                </div>
              </div>

              {hasPicks && (
                <>
                  <div className="max-w-2xl mx-auto px-4 mb-4">
                    <div className="border-t border-border" />
                  </div>
                  <PickReviewList
                    picks={todayPicksData?.picks ?? []}
                    leagueFilter={leagueFilter}
                    onRowClick={handlePickReviewRowClick}
                  />
                </>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)]">
      <div className="sticky top-0 z-50 bg-background border-b border-border">
        <div className="container mx-auto px-4 py-6 text-center">
          <h1 className="text-4xl font-mono font-bold" data-testid="text-page-title">
            THE MACHINE
          </h1>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="container mx-auto px-4 py-8">
          <div className="max-w-5xl mx-auto">
            <div className="grid grid-cols-1 gap-6">
              <div className="space-y-4">
                {/* How It Works Onboarding Banner */}
                {showHowItWorks && (
                  <Card className="border border-border bg-card/50" data-testid="card-how-it-works">
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1">
                          <div className="font-mono text-sm font-bold mb-3">HOW IT WORKS</div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="flex items-start gap-2">
                              <ThumbsUp className="w-4 h-4 text-muted-foreground flex-shrink-0 mt-0.5" />
                              <div>
                                <div className="font-mono text-xs font-bold">AGREE OR DISAGREE</div>
                                <div className="font-mono text-xs text-muted-foreground">Challenge The Machine's AI prediction on each match</div>
                              </div>
                            </div>
                            <div className="flex items-start gap-2">
                              <Star className="w-4 h-4 text-yellow-500 flex-shrink-0 mt-0.5" />
                              <div>
                                <div className="font-mono text-xs font-bold">EARN STARS</div>
                                <div className="font-mono text-xs text-muted-foreground">Get +1★ for every correct pick. Climb the weekly &amp; monthly leaderboards</div>
                              </div>
                            </div>
                            <div className="flex items-start gap-2">
                              <Trophy className="w-4 h-4 text-yellow-500 flex-shrink-0 mt-0.5" />
                              <div>
                                <div className="font-mono text-xs font-bold">CLIMB THE LEADERBOARD</div>
                                <div className="font-mono text-xs text-muted-foreground">Compete weekly &amp; monthly to become the champion</div>
                              </div>
                            </div>
                          </div>
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="flex-shrink-0 animate-pulse"
                          onClick={dismissHowItWorks}
                          data-testid="button-dismiss-how-it-works"
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Sport Filter Toggle */}
                <SportFilterBar
                  value={leagueFilter}
                  onChange={handleLeagueFilterChange}
                  leagues={sortedLeagues}
                  activeCounts={activeCounts}
                  isLoading={activeLeaguesLoading}
                />

                <AnimatePresence mode="wait">
                  <motion.div
                    key={prediction?.prediction?.id || refreshKey}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.15, ease: "easeOut" }}
                  >
                    <PredictionCard
                      data={prediction}
                      isAuthenticated={isAuthenticated}
                      onPickSuccess={handleRefresh}
                    />
                  </motion.div>
                </AnimatePresence>

              </div>

            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
