import { useQuery } from "@tanstack/react-query";
import { PredictionCard } from "@/components/PredictionCard";
import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { RefreshCw, Clock, TrendingUp, X, Trophy, Star, ThumbsUp, Gamepad2 } from "lucide-react";
import { useLocation, useSearch } from "wouter";
import { useNextPredictionCountdown } from "@/hooks/useNextPredictionCountdown";
import { useUtilityTier } from "@/hooks/use-utility-tier";
import { Card, CardContent } from "@/components/ui/card";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";

type LeagueFilter = 'ALL' | 'AFL' | 'NBA' | 'EPL' | 'NFL' | 'MLB';

const LEAGUES: LeagueFilter[] = ['ALL', 'AFL', 'NBA', 'EPL', 'NFL', 'MLB'];

function SportFilterBar({ value, onChange }: { value: LeagueFilter; onChange: (v: string) => void }) {
  return (
    <div className="w-full overflow-x-auto scrollbar-none">
      <div className="flex justify-center gap-1.5 px-4 py-1 min-w-max mx-auto">
        {LEAGUES.map(league => (
          <button
            key={league}
            data-testid={`toggle-filter-${league.toLowerCase()}`}
            onClick={() => onChange(league)}
            className={cn(
              "font-mono text-xs px-3 py-1.5 rounded-full border transition-colors whitespace-nowrap",
              value === league
                ? "bg-foreground text-background border-foreground"
                : "bg-transparent text-muted-foreground border-border hover:text-foreground hover:border-foreground/50"
            )}
          >
            {league}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Home() {
  const { isAuthenticated } = useAuth();
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const targetMatchId = new URLSearchParams(searchString).get("matchId");
  const [refreshKey, setRefreshKey] = useState(0);
  const [leagueFilter, setLeagueFilter] = useState<LeagueFilter>('ALL');
  const [showHowItWorks, setShowHowItWorks] = useState(() => {
    try {
      return localStorage.getItem('pf_how_it_works_dismissed') !== 'true';
    } catch {
      return true;
    }
  });

  const dismissHowItWorks = () => {
    setShowHowItWorks(false);
    try { localStorage.setItem('pf_how_it_works_dismissed', 'true'); } catch {}
  };
  const countdown = useNextPredictionCountdown(leagueFilter);
  const { data: utilityData } = useUtilityTier();

  // Build query URL with league filter
  const buildQueryUrl = () => {
    const params = new URLSearchParams();
    if (leagueFilter !== 'ALL') {
      params.append('league', leagueFilter);
    }
    const queryString = params.toString();
    return `/api/predictions/random/${refreshKey}${queryString ? `?${queryString}` : ''}`;
  };

  // If a specific matchId is in the URL, fetch that match; otherwise fetch random
  const queryUrl = targetMatchId
    ? `/api/predictions/by-match/${targetMatchId}`
    : buildQueryUrl();

  const { data: prediction, isLoading, error } = useQuery<any>({
    queryKey: [queryUrl],
    queryFn: async () => {
      const res = await fetch(queryUrl, { credentials: 'include' });
      // 404 on by-match endpoint means match not found / not pickable — show end-of-day UI
      if (!res.ok) {
        if (res.status === 404) return { endOfDay: true };
        throw new Error(`${res.status}`);
      }
      return res.json();
    },
    enabled: true, // Always enabled, works for both auth and non-auth users
    staleTime: 30_000, // Cache for 30s — predictions don't change second-to-second
    refetchOnMount: true, // Refetch when component mounts after stale time expires
  });

  const handleRefresh = () => {
    if (targetMatchId) {
      // Clear the matchId deep-link and return to random feed
      setLocation('/');
    } else {
      setRefreshKey(prev => prev + 1);
    }
  };

  const handleLeagueFilterChange = (value: string) => {
    if (value && ['ALL', 'AFL', 'NBA', 'EPL', 'NFL', 'MLB'].includes(value)) {
      if (targetMatchId) setLocation('/');
      setLeagueFilter(value as LeagueFilter);
      setRefreshKey(prev => prev + 1);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col h-[calc(100vh-4rem)]">
        <div className="flex-1 overflow-y-auto">
          <div className="px-4 py-2">
            <SportFilterBar value={leagueFilter} onChange={handleLeagueFilterChange} />
          </div>
          <div className="max-w-2xl mx-auto px-4 py-2 space-y-3 animate-pulse">
            {/* Card header skeleton */}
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
              {/* Machine pick skeleton */}
              <div className="text-center py-2 space-y-2">
                <div className="h-3 w-36 bg-muted rounded mx-auto" />
                <div className="h-8 w-56 bg-muted rounded mx-auto" />
              </div>
              {/* Community bar skeleton */}
              <div className="border border-border p-3 space-y-2">
                <div className="flex justify-between">
                  <div className="h-3 w-16 bg-muted rounded" />
                  <div className="h-3 w-16 bg-muted rounded" />
                </div>
                <div className="h-4 w-full bg-muted rounded" />
              </div>
              {/* Analysis bullets skeleton */}
              <div className="space-y-2 pt-1">
                <div className="h-3 w-full bg-muted rounded" />
                <div className="h-3 w-5/6 bg-muted rounded" />
                <div className="h-3 w-4/6 bg-muted rounded" />
              </div>
              {/* Buttons skeleton */}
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
          {/* Sport Filter Toggle - Always visible */}
          <div className="pt-8 pb-4">
            <SportFilterBar value={leagueFilter} onChange={handleLeagueFilterChange} />
          </div>

          <div className="flex-1 flex items-center justify-center">
            <div className="max-w-md text-center space-y-6 px-4">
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
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Check if end of day
  if (prediction.endOfDay) {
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
          {/* Sport Filter Toggle - Always visible */}
          <div className="pt-8 pb-4">
            <SportFilterBar value={leagueFilter} onChange={handleLeagueFilterChange} />
          </div>

          <div className="flex-1 flex items-center justify-center">
            <div className="max-w-md text-center space-y-6 px-4">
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
          </div>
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
                          className="flex-shrink-0"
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
                <SportFilterBar value={leagueFilter} onChange={handleLeagueFilterChange} />

                {/* Assist Mode Banner - Bottom 50% players get extra tools */}
                {isAuthenticated && utilityData && utilityData.tier === 'assist' && (
                  <Card className="border-2 border-green-500 bg-green-500/10" data-testid="assist-mode-banner">
                    <CardContent className="p-4">
                      <div className="flex items-start gap-3">
                        <TrendingUp className="w-5 h-5 text-green-500 flex-shrink-0 mt-0.5" />
                        <div className="flex-1">
                          <div className="font-mono text-sm font-bold text-green-500 mb-1">
                            ASSIST MODE ACTIVE
                          </div>
                          <p className="font-mono text-xs text-muted-foreground mb-2">
                            You're in the bottom 50% this week. Extra tools granted to help you climb!
                          </p>
                          <div className="font-mono text-xs space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-green-500">+{utilityData.allowances.bonusInsightPeeks}</span>
                              <span className="text-muted-foreground">bonus Insight Peeks today</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-green-500">+{utilityData.allowances.bonusConsensusPeeks}</span>
                              <span className="text-muted-foreground">bonus Consensus Peeks today</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}
                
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
                
                <div className="flex justify-center">
                  <Button
                    onClick={handleRefresh}
                    variant="outline"
                    className="gap-2 hover-elevate active-elevate-2"
                    data-testid="button-refresh"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Next Prediction
                  </Button>
                </div>
              </div>
              
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
