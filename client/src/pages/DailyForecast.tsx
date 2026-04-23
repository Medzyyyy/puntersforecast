import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { PremiumGuard } from "@/components/PremiumGuard";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Layers, TrendingUp, Clock, MapPin, Sparkles } from "lucide-react";

interface DailyProp {
  player_name: string;
  market: string;
  line: number;
  pick: "OVER" | "UNDER";
  confidence: number;
  raw_confidence: number | null;
  edge: number | null;
  bookmaker: string | null;
  book_odds: number;
  is_official: boolean;
}

interface DailyMatch {
  match_id: string;
  sport: string;
  league: string;
  home_team: { id: string; name: string; logo: string | null };
  away_team: { id: string; name: string; logo: string | null };
  start_time: string;
  venue: string | null;
  predicted_winner: string;
  winner_confidence: number;
  predicted_home_score: number;
  predicted_away_score: number;
  predicted_total: number;
  market_total_line: number | null;
  ai_total_pick: "OVER" | "UNDER" | null;
  total_confidence: number;
  composite_confidence: number;
  rationale: string;
  player_props: DailyProp[];
  match_url: string;
}

interface ParlayLeg {
  match_id: string;
  game: string;
  selection: string;
  market: string;
  american_odds: number;
  confidence: number;
}

interface DailyForecastPayload {
  generated_at: string;
  window_hours: number;
  sport_groups: Array<{
    sport: string;
    league_codes: string[];
    matches: DailyMatch[];
  }>;
  parlay: {
    legs: ParlayLeg[];
    combined_american_odds: number;
    combined_hit_probability: number;
    disclaimer: string;
  } | null;
  total_matches: number;
}

function formatAmericanOdds(odds: number): string {
  return odds > 0 ? `+${odds}` : `${odds}`;
}

function formatCountdown(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "starting";
  const hrs = Math.floor(ms / (60 * 60 * 1000));
  const mins = Math.floor((ms % (60 * 60 * 1000)) / (60 * 1000));
  if (hrs >= 24) {
    const days = Math.floor(hrs / 24);
    return `in ${days}d ${hrs % 24}h`;
  }
  return `in ${hrs}h ${mins}m`;
}

function ConfidenceBar({ value, testId }: { value: number; testId: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="w-full" data-testid={testId}>
      <div className="flex items-center justify-between text-xs font-mono mb-1">
        <span className="text-muted-foreground">Confidence</span>
        <span className="font-semibold">{pct}%</span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
        <div
          className="h-full rounded-full"
          style={{
            width: `${pct}%`,
            background: "hsl(var(--team-home))",
          }}
        />
      </div>
    </div>
  );
}

function PropRow({ prop, matchId }: { prop: DailyProp; matchId: string }) {
  return (
    <div
      className="rounded-md border border-border p-3 space-y-2"
      data-testid={`row-prop-${matchId}-${prop.player_name.replace(/\s+/g, "")}-${prop.market}`}
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="min-w-0">
          <div className="font-mono text-sm font-semibold truncate" data-testid={`text-prop-player-${matchId}`}>
            {prop.player_name}
          </div>
          <div className="text-xs text-muted-foreground">
            {prop.pick} {prop.line} {prop.market}
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {prop.is_official && (
            <Badge variant="secondary" className="text-[10px]">
              Official
            </Badge>
          )}
          {prop.edge !== null && prop.edge !== undefined && (
            <Badge variant="outline" className="text-[10px] font-mono">
              edge {prop.edge > 0 ? "+" : ""}
              {prop.edge.toFixed(2)}
            </Badge>
          )}
          <span className="text-xs font-mono text-muted-foreground">
            {prop.bookmaker ?? "—"} {formatAmericanOdds(prop.book_odds)}
          </span>
        </div>
      </div>
      <ConfidenceBar value={prop.confidence} testId={`bar-prop-${matchId}-${prop.market}`} />
    </div>
  );
}

function MatchCard({ match }: { match: DailyMatch }) {
  return (
    <Link href={match.match_url}>
      <Card
        className="premium-view hover-elevate active-elevate-2 cursor-pointer"
        data-testid={`card-match-${match.match_id}`}
      >
        <CardHeader className="space-y-3 pb-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <Badge data-testid={`badge-league-${match.match_id}`}>{match.league}</Badge>
            <div className="flex items-center gap-1 text-xs text-muted-foreground font-mono">
              <Clock className="h-3 w-3" />
              <span data-testid={`text-countdown-${match.match_id}`}>{formatCountdown(match.start_time)}</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Avatar className="h-8 w-8">
                {match.away_team.logo && <AvatarImage src={match.away_team.logo} alt={match.away_team.name} />}
                <AvatarFallback className="text-[10px] font-mono">
                  {match.away_team.name.slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <span className="font-mono text-sm truncate" data-testid={`text-away-team-${match.match_id}`}>
                {match.away_team.name}
              </span>
            </div>
            <span className="text-xs text-muted-foreground font-mono shrink-0">@</span>
            <div className="flex items-center gap-2 min-w-0 flex-1 justify-end">
              <span className="font-mono text-sm truncate text-right" data-testid={`text-home-team-${match.match_id}`}>
                {match.home_team.name}
              </span>
              <Avatar className="h-8 w-8">
                {match.home_team.logo && <AvatarImage src={match.home_team.logo} alt={match.home_team.name} />}
                <AvatarFallback className="text-[10px] font-mono">
                  {match.home_team.name.slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
            </div>
          </div>

          {match.venue && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="h-3 w-3" />
              <span className="truncate">{match.venue}</span>
            </div>
          )}

          <div className="text-xs text-muted-foreground italic" data-testid={`text-rationale-${match.match_id}`}>
            {match.rationale}
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="rounded-md border border-border p-3 space-y-2">
            <div className="text-xs text-muted-foreground font-mono uppercase tracking-wide">Projected Winner</div>
            <div className="font-mono text-sm font-semibold" data-testid={`text-winner-${match.match_id}`}>
              {match.predicted_winner}
            </div>
            <ConfidenceBar value={match.winner_confidence} testId={`bar-winner-${match.match_id}`} />
          </div>

          <div className="rounded-md border border-border p-3 space-y-2">
            <div className="text-xs text-muted-foreground font-mono uppercase tracking-wide">Projected Score</div>
            <div className="font-mono text-sm" data-testid={`text-score-${match.match_id}`}>
              {match.away_team.name} {Math.round(match.predicted_away_score)} —{" "}
              {match.home_team.name} {Math.round(match.predicted_home_score)}
            </div>
            <div className="text-xs text-muted-foreground font-mono">
              Projected total {match.predicted_total.toFixed(1)}
              {match.ai_total_pick && match.market_total_line !== null && (
                <>
                  {" · "}
                  Pick:{" "}
                  <span className="font-semibold text-foreground">
                    {match.ai_total_pick} {match.market_total_line}
                  </span>{" "}
                  ({match.total_confidence}%)
                </>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs text-muted-foreground font-mono uppercase tracking-wide">
              Player Props
            </div>
            {match.player_props.length > 0 ? (
              match.player_props.map((p, i) => (
                <PropRow key={`${p.player_name}-${p.market}-${i}`} prop={p} matchId={match.match_id} />
              ))
            ) : (
              <div
                className="rounded-md border border-border p-3 text-xs text-muted-foreground italic"
                data-testid={`text-no-props-${match.match_id}`}
              >
                No props available for this match yet.
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

function ParlayBanner({ parlay }: { parlay: NonNullable<DailyForecastPayload["parlay"]> }) {
  return (
    <Card className="premium-view" data-testid="card-daily-parlay">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Layers className="h-5 w-5" style={{ color: "hsl(var(--team-home))" }} />
          <span className="font-mono text-lg font-bold">Daily Multi-Leg</span>
          <Badge variant="secondary" data-testid="badge-parlay-legs">
            {parlay.legs.length} legs
          </Badge>
        </div>
        <div className="text-xs text-muted-foreground">
          One-leg-per-match parlay built from today's highest-confidence picks.
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-2">
          {parlay.legs.map((leg, i) => (
            <div
              key={`${leg.match_id}-${i}`}
              className="flex items-center justify-between gap-3 rounded-md border border-border p-3 flex-wrap"
              data-testid={`row-parlay-leg-${i}`}
            >
              <div className="min-w-0">
                <div className="font-mono text-sm font-semibold truncate">{leg.selection}</div>
                <div className="text-xs text-muted-foreground truncate">{leg.game}</div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-xs font-mono text-muted-foreground">{leg.confidence}%</span>
                <span className="font-mono text-sm font-semibold">{formatAmericanOdds(leg.american_odds)}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3 pt-2">
          <div className="rounded-md border border-border p-3">
            <div className="text-xs text-muted-foreground font-mono uppercase tracking-wide">Combined Odds</div>
            <div className="font-mono text-xl font-bold" data-testid="text-parlay-odds">
              {formatAmericanOdds(parlay.combined_american_odds)}
            </div>
          </div>
          <div className="rounded-md border border-border p-3">
            <div className="text-xs text-muted-foreground font-mono uppercase tracking-wide">Hit Probability</div>
            <div className="font-mono text-xl font-bold" data-testid="text-parlay-prob">
              {parlay.combined_hit_probability.toFixed(1)}%
            </div>
          </div>
        </div>

        <div className="text-[11px] text-muted-foreground italic">{parlay.disclaimer}</div>
      </CardContent>
    </Card>
  );
}

function DailyForecastPage() {
  const { data, isLoading, error } = useQuery<DailyForecastPayload>({
    queryKey: ["/api/daily-forecast"],
    staleTime: 4 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <div className="container mx-auto py-8 px-4 max-w-5xl space-y-4">
        <div className="h-8 w-64 bg-muted rounded animate-pulse" />
        <div className="h-4 w-96 bg-muted rounded animate-pulse" />
        <div className="grid gap-4 md:grid-cols-2 mt-6">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-72 bg-muted/50 rounded-md animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container mx-auto py-16 px-4 max-w-5xl text-center">
        <div className="font-mono text-muted-foreground">Failed to load Daily Forecast.</div>
      </div>
    );
  }

  if (!data || data.total_matches === 0) {
    return (
      <div className="container mx-auto py-16 px-4 max-w-5xl text-center space-y-3">
        <Sparkles className="h-12 w-12 mx-auto text-muted-foreground" />
        <div className="font-mono text-lg">No qualifying matches in the next 72 hours.</div>
        <div className="text-sm text-muted-foreground">
          The Daily Forecast surfaces only the AI's highest-conviction picks. Check back soon.
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8 px-4 max-w-5xl space-y-6" data-testid="page-daily-forecast">
      <div className="space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <TrendingUp className="h-6 w-6" style={{ color: "hsl(var(--team-home))" }} />
          <h1 className="font-mono text-2xl font-bold" data-testid="text-page-title">
            Daily Forecast
          </h1>
        </div>
        <p className="text-sm text-muted-foreground">
          The AI's strongest reads for the next 72 hours. {data.total_matches} featured{" "}
          {data.total_matches === 1 ? "match" : "matches"}.
        </p>
        <p className="text-xs text-muted-foreground font-mono" data-testid="text-generated-at">
          Last updated {new Date(data.generated_at).toLocaleString()}
        </p>
      </div>

      {data.sport_groups.map(group => (
        <section key={group.sport} className="space-y-3" data-testid={`section-sport-${group.sport}`}>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-mono text-lg font-semibold">{group.sport}</h2>
            <span className="text-xs text-muted-foreground font-mono">
              {group.matches.length} {group.matches.length === 1 ? "match" : "matches"}
            </span>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {group.matches.map(m => (
              <MatchCard key={m.match_id} match={m} />
            ))}
          </div>
        </section>
      ))}

      {data.parlay && <ParlayBanner parlay={data.parlay} />}

      <div className="text-[11px] text-muted-foreground text-center pt-4 border-t border-border">
        Probabilistic picks are not guarantees. Bet responsibly. Past performance does not predict future results.
      </div>
    </div>
  );
}

export default function DailyForecast() {
  return (
    <PremiumGuard>
      <DailyForecastPage />
    </PremiumGuard>
  );
}
