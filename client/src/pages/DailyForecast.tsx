import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { format, formatDistanceToNowStrict } from "date-fns";
import { Crown, TrendingUp, Layers, Activity, Calendar, AlertCircle } from "lucide-react";
import { PremiumGuard } from "@/components/PremiumGuard";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type DailyForecastMatch = {
  matchId: string;
  sport: string;
  league: string;
  startTime: string;
  venue: string | null;
  home: { id: string; name: string; logo: string | null };
  away: { id: string; name: string; logo: string | null };
  prediction: { machinePick: string; confidencePct: number };
  spread: {
    predictedHomeScore: number;
    predictedAwayScore: number;
    predictedTotal: number;
    marketTotalLine: number | null;
    aiTotalPick: string | null;
    totalConfidence: number;
  };
  propTip: {
    playerName: string;
    market: string;
    line: number;
    pick: string;
    odds: number;
    confidence: number;
    edge: number | null;
    bookmaker: string | null;
    rationale: string;
    calibrationScope: string | null;
  } | null;
  secondaryProps: Array<{
    playerName: string;
    market: string;
    line: number;
    overOdds: number | null;
    underOdds: number | null;
    bookmaker: string | null;
  }>;
  composite: number;
  rationale: string;
};

type DailyForecastPayload = {
  generatedAt: string;
  sports: Array<{ sport: string; matches: DailyForecastMatch[] }>;
  multiLeg: {
    legs: Array<{ matchId: string; league: string; kind: string; description: string; confidence: number; odds: number }>;
    combinedAmericanOdds: number;
    combinedDecimalOdds: number;
    combinedHitProb: number;
    note: string;
  } | null;
};

const fmtAmerican = (n: number) => (n > 0 ? `+${n}` : `${n}`);

function ConfidenceBar({ value, label }: { value: number; label?: string }) {
  return (
    <div className="flex items-center gap-2">
      {label && <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground shrink-0">{label}</span>}
      <div className="flex items-center gap-0.5">
        {Array.from({ length: 10 }).map((_, i) => (
          <div
            key={i}
            className={`h-2 w-3 ${i < Math.round(value / 10) ? "bg-[hsl(var(--team-home))]" : "bg-muted-foreground/20"}`}
          />
        ))}
      </div>
      <span className="font-mono text-[10px] font-bold">{value}%</span>
    </div>
  );
}

function MatchCard({ m }: { m: DailyForecastMatch }) {
  const start = new Date(m.startTime);
  const countdown = formatDistanceToNowStrict(start, { addSuffix: true });
  return (
    <Link href={`/match/${m.matchId}`}>
      <Card
        className="premium-view hover-elevate active-elevate-2 cursor-pointer border-2"
        data-testid={`card-forecast-${m.matchId}`}
      >
        <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="font-mono text-[9px] tracking-widest border-[hsl(var(--team-home))] text-[hsl(var(--team-home))]" data-testid={`badge-sport-${m.matchId}`}>
                {m.league}
              </Badge>
              <span className="font-mono text-[10px] text-muted-foreground flex items-center gap-1">
                <Calendar className="w-3 h-3" /> {format(start, "EEE h:mm a")} · {countdown}
              </span>
              {m.venue && <span className="font-mono text-[10px] text-muted-foreground/70">@ {m.venue}</span>}
            </div>
            <div className="font-mono font-black text-lg sm:text-xl leading-tight" data-testid={`text-matchup-${m.matchId}`}>
              {m.away.name} <span className="text-muted-foreground/60">@</span> {m.home.name}
            </div>
            <p className="font-mono text-[10px] text-muted-foreground italic leading-snug">{m.rationale}</p>
          </div>
          <div className="text-right shrink-0">
            <div className="font-mono text-[9px] tracking-widest text-muted-foreground">COMPOSITE</div>
            <div className="font-mono text-2xl font-black text-[hsl(var(--team-home))]" data-testid={`text-composite-${m.matchId}`}>
              {Math.round(m.composite)}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-0">
          {/* Winner */}
          <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
            <div>
              <div className="font-mono text-[9px] tracking-widest text-muted-foreground mb-1">PROJECTED WINNER</div>
              <div className="font-mono font-black text-base" data-testid={`text-winner-${m.matchId}`}>{m.prediction.machinePick}</div>
            </div>
            <ConfidenceBar value={m.prediction.confidencePct} />
          </div>

          {/* Scores + total */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-border pt-3">
            <div>
              <div className="font-mono text-[9px] tracking-widest text-muted-foreground mb-1">PROJECTED SCORE</div>
              <div className="font-mono font-bold text-sm" data-testid={`text-scoreline-${m.matchId}`}>
                {m.away.name.split(" ").pop()} {Math.round(m.spread.predictedAwayScore)}
                <span className="text-muted-foreground/60"> — </span>
                {Math.round(m.spread.predictedHomeScore)} {m.home.name.split(" ").pop()}
              </div>
            </div>
            <div>
              <div className="font-mono text-[9px] tracking-widest text-muted-foreground mb-1">TOTAL</div>
              <div className="font-mono text-sm font-bold flex items-center gap-2 flex-wrap" data-testid={`text-total-${m.matchId}`}>
                <span>Proj {m.spread.predictedTotal.toFixed(1)}</span>
                {m.spread.aiTotalPick && m.spread.marketTotalLine != null && (
                  <span className="border border-[hsl(var(--team-home))] px-1.5 py-0.5 text-[hsl(var(--team-home))]">
                    {m.spread.aiTotalPick} {m.spread.marketTotalLine}
                  </span>
                )}
                <span className="font-normal text-[10px] text-muted-foreground">({m.spread.totalConfidence}% conf)</span>
              </div>
            </div>
          </div>

          {/* Player props */}
          <div className="border-t border-border pt-3 space-y-2">
            <div className="font-mono text-[9px] tracking-widest text-muted-foreground flex items-center gap-2">
              <TrendingUp className="w-3 h-3" /> PLAYER PROPS
            </div>
            {!m.propTip && m.secondaryProps.length === 0 && (
              <p className="font-mono text-[10px] text-muted-foreground/70">No props available for this match yet.</p>
            )}
            {m.propTip && (
              <div className="border border-[hsl(var(--team-home))] p-2.5 space-y-1.5" data-testid={`prop-tip-card-${m.matchId}`}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-mono font-black text-sm">{m.propTip.playerName}</span>
                  <Badge variant="outline" className="font-mono text-[9px] border-[hsl(var(--team-home))] text-[hsl(var(--team-home))]">CALIBRATED</Badge>
                </div>
                <div className="font-mono text-xs flex items-center gap-2 flex-wrap">
                  <span className="font-bold">{m.propTip.pick.toUpperCase() === "OVER" ? "↑ OVER" : "↓ UNDER"} {m.propTip.line}</span>
                  <span className="text-muted-foreground">{m.propTip.market}</span>
                  <span className="border border-border px-1.5 py-0.5">{fmtAmerican(m.propTip.odds)}</span>
                  {m.propTip.bookmaker && <span className="text-muted-foreground/70 text-[10px]">@ {m.propTip.bookmaker}</span>}
                  {m.propTip.edge != null && (
                    <span className={`text-[10px] font-bold ${m.propTip.edge >= 0 ? "text-green-500" : "text-red-500"}`}>
                      edge {m.propTip.edge >= 0 ? "+" : ""}{m.propTip.edge.toFixed(1)}
                    </span>
                  )}
                </div>
                <ConfidenceBar value={m.propTip.confidence} />
              </div>
            )}
            {m.secondaryProps.slice(0, m.propTip ? 2 : 3).map((sp, i) => (
              <div key={i} className="border border-border p-2.5 space-y-1" data-testid={`secondary-prop-${m.matchId}-${i}`}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-mono font-bold text-sm">{sp.playerName}</span>
                  <Badge variant="outline" className="font-mono text-[9px]">PREVIEW</Badge>
                </div>
                <div className="font-mono text-xs flex items-center gap-2 flex-wrap text-muted-foreground">
                  <span>line {sp.line}</span>
                  <span>{sp.market}</span>
                  {sp.overOdds != null && <span>O {fmtAmerican(sp.overOdds)}</span>}
                  {sp.underOdds != null && <span>U {fmtAmerican(sp.underOdds)}</span>}
                  {sp.bookmaker && <span className="text-muted-foreground/70 text-[10px]">@ {sp.bookmaker}</span>}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

function MultiLegBanner({ payload }: { payload: NonNullable<DailyForecastPayload["multiLeg"]> }) {
  return (
    <Card className="premium-view border-2 border-[hsl(var(--team-home))]" data-testid="card-multileg">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-[hsl(var(--team-home))]" />
            <span className="font-mono font-black tracking-widest text-sm">DAILY MULTI-LEG</span>
            <Badge variant="outline" className="font-mono text-[9px] border-[hsl(var(--team-home))] text-[hsl(var(--team-home))]">
              {payload.legs.length} LEGS
            </Badge>
          </div>
          <div className="text-right">
            <div className="font-mono text-[9px] tracking-widest text-muted-foreground">COMBINED ODDS</div>
            <div className="font-mono text-xl font-black text-[hsl(var(--team-home))]" data-testid="text-multileg-odds">
              {fmtAmerican(payload.combinedAmericanOdds)} ({payload.combinedDecimalOdds.toFixed(2)})
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          {payload.legs.map((l, i) => (
            <div key={i} className="flex items-center justify-between gap-3 border border-border p-2" data-testid={`multileg-leg-${i}`}>
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <Badge variant="outline" className="font-mono text-[9px] shrink-0">{l.league}</Badge>
                <Badge variant="outline" className="font-mono text-[9px] shrink-0">{l.kind.toUpperCase()}</Badge>
                <span className="font-mono text-xs truncate">{l.description}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-xs text-muted-foreground">{l.confidence}%</span>
                <span className="font-mono text-xs font-bold border border-border px-1.5 py-0.5">{fmtAmerican(l.odds)}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3 flex-wrap">
          <div>
            <div className="font-mono text-[9px] tracking-widest text-muted-foreground">PROJECTED HIT PROBABILITY</div>
            <div className="font-mono text-lg font-black" data-testid="text-multileg-hitprob">{payload.combinedHitProb}%</div>
            <p className="font-mono text-[9px] text-muted-foreground/70 mt-1">{payload.note}</p>
          </div>
          <Button variant="outline" disabled data-testid="button-save-parlay">Save to picks (coming soon)</Button>
        </div>
      </CardContent>
    </Card>
  );
}

function DailyForecastInner() {
  const { data, isLoading, error } = useQuery<DailyForecastPayload>({
    queryKey: ["/api/daily-forecast"],
  });

  return (
    <div className="container mx-auto py-8 px-4 max-w-5xl space-y-6" data-testid="page-daily-forecast">
      <header className="space-y-2">
        <div className="flex items-center gap-3">
          <Crown className="w-6 h-6 text-[hsl(var(--team-home))]" />
          <h1 className="font-mono text-3xl font-black tracking-tight">Daily Forecast</h1>
        </div>
        <p className="font-mono text-sm text-muted-foreground">
          The AI's strongest reads for the next 72 hours.
        </p>
        {data?.generatedAt && (
          <p className="font-mono text-[10px] text-muted-foreground/70" data-testid="text-generated-at">
            Updated {formatDistanceToNowStrict(new Date(data.generatedAt), { addSuffix: true })}
          </p>
        )}
      </header>

      {isLoading && (
        <div className="space-y-4" data-testid="loading-skeleton">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="border-2 animate-pulse">
              <CardHeader><div className="h-6 bg-muted rounded w-1/2" /></CardHeader>
              <CardContent><div className="h-32 bg-muted rounded" /></CardContent>
            </Card>
          ))}
        </div>
      )}

      {error && (
        <Card className="border-2 border-destructive" data-testid="error-state">
          <CardContent className="flex items-center gap-3 py-6">
            <AlertCircle className="w-5 h-5 text-destructive" />
            <span className="font-mono text-sm">Couldn't load the daily forecast. Try again in a moment.</span>
          </CardContent>
        </Card>
      )}

      {data && data.sports.length === 0 && (
        <Card className="border-2" data-testid="empty-state">
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Activity className="w-8 h-8 text-muted-foreground" />
            <p className="font-mono text-sm text-muted-foreground">
              No high-conviction matches in the next 72 hours just yet. Check back closer to game day — new picks publish every hour.
            </p>
          </CardContent>
        </Card>
      )}

      {data && data.sports.length > 0 && (
        <div className="space-y-8">
          {data.sports.map(group => (
            <section key={group.sport} className="space-y-3" data-testid={`section-sport-${group.sport}`}>
              <div className="flex items-center gap-2 border-b border-border pb-2">
                <h2 className="font-mono text-lg font-black tracking-widest">{group.sport.toUpperCase()}</h2>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {group.matches.length} match{group.matches.length === 1 ? "" : "es"}
                </span>
              </div>
              <div className="space-y-4">
                {group.matches.map(m => <MatchCard key={m.matchId} m={m} />)}
              </div>
            </section>
          ))}

          {data.multiLeg && <MultiLegBanner payload={data.multiLeg} />}

          <p className="font-mono text-[10px] text-muted-foreground/60 text-center pt-4 border-t border-border">
            Probabilistic picks aren't guarantees. The AI's confidence reflects pattern strength, not certainty. Bet responsibly.
          </p>
        </div>
      )}
    </div>
  );
}

export default function DailyForecast() {
  return (
    <PremiumGuard>
      <DailyForecastInner />
    </PremiumGuard>
  );
}
