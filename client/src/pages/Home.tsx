import { useQuery } from "@tanstack/react-query";
import { useState, useEffect, useRef } from "react";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Clock, X, Trophy, Star, ThumbsUp, Gamepad2 } from "lucide-react";
import { useLocation } from "wouter";
import { useNextPredictionCountdown } from "@/hooks/useNextPredictionCountdown";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { isPremiumLeague, PREMIUM_LEAGUE_DISPLAY } from "@/lib/premiumLeagues";
import { SlateGrid, useSlate } from "@/components/SlateGrid";
import { TopEdgePlays } from "@/components/TopEdgePlays";
import {
  MachineStatusBar,
  MachineMood,
  HeroPickOfTheDay,
  TerminalChassis,
} from "@/components/home/HomeBlocks";

type LeagueFilter = string;

const LS_FILTER_KEY = "pf_league_filter";
const LS_HOW_IT_WORKS_KEY = "pf_how_it_works_dismissed";

interface ActiveLeagueItem {
  code: string;
  count: number;
}

function getLeagueLabel(league: string): string {
  if (league === "ALL") return "ALL";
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

function HowItWorksBanner({ onDismiss }: { onDismiss: () => void }) {
  return (
    <Card className="border border-border bg-card/50" data-testid="card-how-it-works">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1">
            <div className="font-mono text-sm font-bold mb-3">HOW IT WORKS</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex items-start gap-2">
                <ThumbsUp className="w-4 h-4 text-muted-foreground flex-shrink-0 mt-0.5" />
                <div>
                  <div className="font-mono text-xs font-bold">AGREE OR FADE</div>
                  <div className="font-mono text-xs text-muted-foreground">Ride with The Machine — or fade its pick — on every match</div>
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
            className="flex-shrink-0"
            onClick={onDismiss}
            data-testid="button-dismiss-how-it-works"
            aria-label="Dismiss how it works"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      </CardContent>
    </Card>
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

  const [showHowItWorks, setShowHowItWorks] = useState(() => {
    try {
      return localStorage.getItem(LS_HOW_IT_WORKS_KEY) !== "true";
    } catch {
      return true;
    }
  });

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

  const dismissHowItWorks = () => {
    setShowHowItWorks(false);
    try { localStorage.setItem(LS_HOW_IT_WORKS_KEY, "true"); } catch {}
  };

  const countdown = useNextPredictionCountdown(leagueFilter);
  const { data: slateData, isLoading: slateLoading } = useSlate(leagueFilter);
  const matches = slateData?.matches ?? [];
  const isEmpty = !slateLoading && matches.length === 0;

  return (
    <div className={cn("flex flex-col min-h-full", canAccessPremium && "premium-view")} data-testid="home-page-root">
      {/* Page heading — Machine status + ritual title */}
      <div className="border-b border-border bg-background">
        <div className="max-w-7xl mx-auto px-4 pt-4 pb-3 flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-2 min-w-0">
            <MachineStatusBar />
            <h1
              className="font-serif text-3xl sm:text-4xl md:text-5xl font-black tracking-tight leading-[0.95]"
              data-testid="text-page-title"
            >
              Today's Forecast
            </h1>
            <p className="font-mono text-[10px] sm:text-xs text-muted-foreground tracking-wide">
              Auto-picked from the next 12–48 hours · Tap any match to drill in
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

      <div className="max-w-7xl mx-auto w-full px-4 py-4 space-y-4">
        {showHowItWorks && <HowItWorksBanner onDismiss={dismissHowItWorks} />}

        {slateLoading ? (
          <>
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
          </>
        ) : isEmpty ? (
          <div className="text-center py-12 space-y-4">
            <div className="text-xl font-mono font-bold" data-testid="text-no-predictions-title">
              {leagueFilter === "ALL"
                ? "No upcoming plays right now"
                : `No ${getLeagueLabel(leagueFilter)} plays right now`}
            </div>
            <div className="text-muted-foreground font-mono text-sm space-y-1" data-testid="text-no-predictions-message">
              <p>Predictions appear 12–48 hours before each match.</p>
              <div className="flex items-center justify-center gap-2 pt-2 text-base">
                <Clock className="h-4 w-4" />
                <span data-testid="text-countdown">Next prediction in: {countdown}</span>
              </div>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              {leagueFilter !== "ALL" && (
                <Button
                  variant="default"
                  className="font-mono"
                  onClick={() => handleLeagueFilterChange("ALL")}
                  data-testid="button-see-all-sports"
                >
                  See All Sports →
                </Button>
              )}
              <Button
                variant="outline"
                className="font-mono"
                onClick={() => setLocation("/compete?tab=arcade")}
                data-testid="button-play-arcade-idle"
              >
                <Gamepad2 className="w-4 h-4 mr-2" />
                Play Hoop Shot
              </Button>
            </div>
          </div>
        ) : (
          <>
            {/* HERO — auto-picked highest-edge play */}
            <HeroPickOfTheDay matches={matches} />

            {/* The Machine speaks — mood + first-person confession */}
            <MachineMood matches={matches} />

            {/* Top edge plays leaderboard */}
            <TopEdgePlays matches={matches} />

            {/* Full slate — terminal chassis */}
            <TerminalChassis
              title="SCHEDULED PLAYS"
              meta={`${matches.length} ${matches.length === 1 ? "MATCH" : "MATCHES"}`}
              testId="terminal-slate"
            >
              <SlateGrid matches={matches} />
            </TerminalChassis>
          </>
        )}
      </div>
    </div>
  );
}
