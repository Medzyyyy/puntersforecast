import { useQuery } from "@tanstack/react-query";
import { useState, useEffect, useRef } from "react";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { useLocation } from "wouter";
import { useNextPredictionCountdown } from "@/hooks/useNextPredictionCountdown";
import { cn } from "@/lib/utils";
import { isPremiumLeague, PREMIUM_LEAGUE_DISPLAY } from "@/lib/premiumLeagues";
import { useSlate } from "@/components/SlateGrid";
import { MachineStatusBar } from "@/components/home/MachineStatusBar";
import { MachineMood } from "@/components/home/MachineMood";
import { HeroPickOfTheDay } from "@/components/home/HeroPickOfTheDay";
import { MachineConfession } from "@/components/home/MachineConfession";
import { TerminalPlayCard } from "@/components/home/TerminalPlayCard";
import { TerminalChassis } from "@/components/home/TerminalChassis";
import { TerminalEmptyState } from "@/components/home/TerminalEmptyState";
import { MarketTicker } from "@/components/home/MarketTicker";
import { Last24HLog } from "@/components/home/Last24HLog";
import { HomeFooter } from "@/components/home/HomeFooter";
import type { SlateMatch } from "@/components/SlateGrid";

type LeagueFilter = string;

const LS_FILTER_KEY = "pf_league_filter";

interface ActiveLeagueItem {
  code: string;
  count: number;
}

function getLeagueLabel(league: string): string {
  if (league === "ALL") return "ALL";
  if (PREMIUM_LEAGUE_DISPLAY[league]) return PREMIUM_LEAGUE_DISPLAY[league];
  return league;
}

function pickHeroForExclude(matches: SlateMatch[]): SlateMatch | null {
  const withEdge = matches.filter(m => m.machinePick && m.edgePct !== null);
  if (withEdge.length > 0) {
    return [...withEdge].sort((a, b) => {
      const d = (b.edgePct ?? 0) - (a.edgePct ?? 0);
      if (d !== 0) return d;
      return (b.confidencePct ?? 0) - (a.confidencePct ?? 0);
    })[0];
  }
  const withConf = matches.filter(m => m.machinePick && m.confidencePct !== null);
  if (withConf.length > 0) {
    return [...withConf].sort((a, b) => (b.confidencePct ?? 0) - (a.confidencePct ?? 0))[0];
  }
  return matches.find(m => m.machinePick) ?? null;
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
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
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
        style={{ maskImage: showFade ? "linear-gradient(to right, black 80%, transparent 100%)" : undefined }}
      >
        <div className="flex justify-start md:justify-center gap-1.5 px-4 py-1 min-w-max mx-auto">
          {leagues.map(league => {
            const count = league === "ALL" ? undefined : activeCounts[league];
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
  usePageMeta(
    "PuntersForecast — Daily AI Sports Predictions",
    "The Machine picks daily winners across NBA, EPL, NFL, MLB, AFL, NHL and NRL. Agree or disagree — earn stars and climb the leaderboard.",
    "/"
  );
  const { isPremium, isAdmin, isModerator } = useAuth();
  const canAccessPremium = isPremium || isAdmin || isModerator;
  const [, setLocation] = useLocation();

  // Active leagues with counts (for filter pills)
  const { data: activeLeaguesData, isLoading: activeLeaguesLoading } = useQuery<{ leagues: ActiveLeagueItem[] }>({
    queryKey: ["/api/predictions/active-leagues"],
    staleTime: 60_000,
  });

  const activeLeagueItems = activeLeaguesData?.leagues ?? [];
  const activeCodes = activeLeagueItems.map(l => l.code);
  const activeCounts: Record<string, number> = {};
  for (const l of activeLeagueItems) activeCounts[l.code] = l.count;

  const visibleActiveCodes = canAccessPremium
    ? activeCodes
    : activeCodes.filter(c => !isPremiumLeague(c));

  const sortedLeagues = [
    "ALL",
    ...visibleActiveCodes.sort((a, b) => a.localeCompare(b)),
  ];

  const [leagueFilter, setLeagueFilterState] = useState<LeagueFilter>(() => {
    try {
      const saved = localStorage.getItem(LS_FILTER_KEY);
      if (saved) return saved;
    } catch {}
    return "ALL";
  });

  const hasAppliedPersistedFilter = useRef(false);
  useEffect(() => {
    if (!activeLeaguesData || hasAppliedPersistedFilter.current) return;
    hasAppliedPersistedFilter.current = true;
    try {
      const saved = localStorage.getItem(LS_FILTER_KEY);
      if (!saved || saved === "ALL") return;
      if (activeCodes.includes(saved)) {
        setLeagueFilterState(saved);
      } else {
        setLeagueFilterState("ALL");
        localStorage.setItem(LS_FILTER_KEY, "ALL");
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLeaguesData]);

  const handleLeagueFilterChange = (value: string) => {
    if (value && sortedLeagues.includes(value)) {
      setLeagueFilterState(value);
      try { localStorage.setItem(LS_FILTER_KEY, value); } catch {}
    }
  };

  const countdown = useNextPredictionCountdown(leagueFilter);
  const { data: slateData, isLoading: slateLoading } = useSlate(leagueFilter);
  const matches = slateData?.matches ?? [];
  const isEmpty = !slateLoading && matches.length === 0;

  // Hero is auto-picked from the slate; "the other plays" excludes it.
  const heroForExclude = pickHeroForExclude(matches);
  const otherPlays = heroForExclude
    ? matches.filter(m => m.id !== heroForExclude.id).slice(0, 5)
    : matches.slice(0, 5);

  return (
    <div className={cn("flex flex-col min-h-full", canAccessPremium && "premium-view")} data-testid="home-page-root">
      {/* Page heading — Machine status + ritual title */}
      <div className="border-b border-border bg-background">
        <div className="max-w-7xl mx-auto px-4 pt-4 pb-3 space-y-3">
          <MachineStatusBar matches={matches} />
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="space-y-1 min-w-0">
              <h1
                className="font-serif text-3xl sm:text-4xl md:text-5xl font-black tracking-tight leading-[0.95]"
                data-testid="text-page-title"
              >
                Today&rsquo;s Forecast
              </h1>
              <p className="font-mono text-[10px] sm:text-xs text-muted-foreground tracking-wide">
                Auto-picked from the next 12&ndash;48 hours · Tap any match to drill in
              </p>
            </div>
            {!slateLoading && matches.length > 0 && (
              <span
                className="font-mono text-[10px] text-muted-foreground tabular-nums hidden sm:inline shrink-0 mt-2"
                data-testid="text-slate-count"
              >
                {matches.length} {matches.length === 1 ? "play" : "plays"}
              </span>
            )}
          </div>
        </div>
        <div className="max-w-7xl mx-auto pb-2">
          <SportFilterBar
            value={leagueFilter}
            onChange={handleLeagueFilterChange}
            leagues={sortedLeagues}
            activeCounts={activeCounts}
            isLoading={activeLeaguesLoading}
          />
        </div>
      </div>

      <div className="max-w-7xl mx-auto w-full px-4 py-4">
        {slateLoading ? (
          <div className="space-y-4">
            <div className="border border-border bg-card p-6 animate-pulse space-y-3">
              <div className="h-3 w-40 bg-muted" />
              <div className="h-10 w-2/3 bg-muted" />
              <div className="h-3 w-1/2 bg-muted" />
              <div className="h-10 w-full bg-muted mt-4" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[0, 1, 2, 3].map(i => (
                <div key={i} className="border border-border bg-card p-3 animate-pulse">
                  <div className="flex items-center justify-between mb-2">
                    <div className="h-4 w-12 bg-muted" />
                    <div className="h-3 w-20 bg-muted" />
                  </div>
                  <div className="h-4 w-3/4 bg-muted mb-2" />
                  <div className="h-3 w-1/2 bg-muted mb-3" />
                  <div className="h-3 w-2/3 bg-muted" />
                </div>
              ))}
            </div>
          </div>
        ) : isEmpty ? (
          <TerminalEmptyState
            countdown={countdown}
            scopeLabel={leagueFilter === "ALL" ? "UPCOMING" : getLeagueLabel(leagueFilter)}
            onSeeAll={() => handleLeagueFilterChange("ALL")}
            showSeeAll={leagueFilter !== "ALL"}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-4">
            {/* Main column: hero → confession → mood → other plays */}
            <div className="space-y-4 min-w-0">
              <HeroPickOfTheDay matches={matches} />
              <MachineConfession />
              <MachineMood matches={matches} />
              <TerminalChassis
                title="THE OTHER PLAYS"
                meta={`${otherPlays.length} ${otherPlays.length === 1 ? "PLAY" : "PLAYS"}`}
                testId="terminal-other-plays"
              >
                {otherPlays.length === 0 ? (
                  <div className="font-mono text-[10px] tracking-widest text-muted-foreground">
                    NO ADDITIONAL PLAYS ON THIS SLATE
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {otherPlays.map(m => (
                      <TerminalPlayCard key={m.id} match={m} />
                    ))}
                  </div>
                )}
                {matches.length > otherPlays.length + 1 && (
                  <div className="mt-3 flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="font-mono text-[10px] tracking-widest"
                      onClick={() => setLocation("/predictions")}
                      data-testid="button-see-full-slate"
                    >
                      VIEW FULL SLATE ({matches.length}) →
                    </Button>
                  </div>
                )}
              </TerminalChassis>

              {/* Mobile-only: stacked ticker + log below the cards. */}
              <div className="lg:hidden space-y-4" data-testid="home-rail-mobile">
                <MarketTicker matches={matches} />
                <Last24HLog />
              </div>
            </div>

            {/* Right rail (desktop-only): market ticker + last 24h log. */}
            <aside
              className="hidden lg:block space-y-4 lg:sticky lg:top-4 lg:self-start"
              data-testid="home-right-rail"
            >
              <MarketTicker matches={matches} />
              <Last24HLog />
            </aside>
          </div>
        )}
      </div>

      <HomeFooter />
    </div>
  );
}
