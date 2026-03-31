import { useParams, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ArrowLeft, Activity, MessageSquare, TrendingUp, AlertTriangle, Users } from "lucide-react";
import { format } from "date-fns";
import { useAuth } from "@/hooks/useAuth";

interface OverviewData {
  match: {
    id: string;
    homeTeam: string;
    awayTeam: string;
    league: string;
    sport: string;
    startTime: string;
    status: string;
    scoreHome: number | null;
    scoreAway: number | null;
  };
  prediction: {
    machinePick: string;
    confidencePct: number;
    analyticsWinProb: number | null;
    confidenceV3Pct: number | null; // Calibrated v3.0-analytics confidence (isotonic regression applied)
    rationaleBullets: string[] | null;
    fullAnalysis: string | null;
    projectedHomeScore: number | null;
    projectedAwayScore: number | null;
  } | null;
  comparison: {
    home: {
      eloRating: number | null;
      recentForm: string[];
      wins: number;
      losses: number;
      winPct: number | null;
    };
    away: {
      eloRating: number | null;
      recentForm: string[];
      wins: number;
      losses: number;
      winPct: number | null;
    };
    eloDelta: number;
  };
  headToHead: {
    homeWins: number;
    awayWins: number;
    draws: number;
    matches: Array<{
      date: string;
      homeTeam: string;
      awayTeam: string;
      homeScore: number;
      awayScore: number;
      winner: string;
    }>;
  } | null;
  injuries: {
    home: Array<{ playerName: string; status: string; description: string; teamName: string; tier?: 'HIGH' | 'MEDIUM' | 'LOW'; returnDate?: string }>;
    away: Array<{ playerName: string; status: string; description: string; teamName: string; tier?: 'HIGH' | 'MEDIUM' | 'LOW'; returnDate?: string }>;
  };
  community: {
    agreeCount: number;
    disagreeCount: number;
    totalCount: number;
    agreePercent: number;
    disagreePercent: number;
  } | null;
  edge: string;
}

function SplitBar({ homeValue, awayValue, homeLabel, awayLabel }: {
  homeValue: number;
  awayValue: number;
  homeLabel: string;
  awayLabel: string;
}) {
  const total = homeValue + awayValue;
  if (total === 0) return null;
  const homePct = Math.round((homeValue / total) * 100);
  const awayPct = 100 - homePct;
  const homeWins = homeValue > awayValue;
  const awayWins = awayValue > homeValue;

  return (
    <div className="w-full">
      {/*
        Tug-of-war bar — total width is 50% of container, centered.
        Two independent half-tracks: left half belongs to home, right half to away.
        Home segment is right-aligned in its half-track (grows leftward from center).
        Away segment is left-aligned in its half-track (grows rightward from center).
        Each segment max = 100% of its half-track (= 25% of container).
        Center tick is a fixed anchor showing the 50/50 equal point.
      */}
      <div className="w-1/2 mx-auto relative h-5">
        <div className="flex h-full">
          {/* Left half-track — home extends leftward from center (right-aligned) */}
          <div className="w-1/2 h-full flex justify-end">
            <div
              className={`h-full transition-all ${homeWins ? 'bg-foreground' : 'bg-muted-foreground/30'}`}
              style={{ width: `${homePct}%` }}
              data-testid="split-bar-home"
            />
          </div>
          {/* Right half-track — away extends rightward from center (left-aligned) */}
          <div className="w-1/2 h-full flex justify-start">
            <div
              className={`h-full transition-all ${awayWins ? 'bg-foreground' : 'bg-muted-foreground/30'}`}
              style={{ width: `${awayPct}%` }}
              data-testid="split-bar-away"
            />
          </div>
        </div>
        {/* Fixed center tick — always anchored at 50%, independent of segment widths */}
        <div className="absolute inset-y-0 left-1/2 -translate-x-px w-0.5 bg-muted-foreground/60 z-10 pointer-events-none" />
      </div>
      <div className="w-1/2 mx-auto flex justify-between mt-1">
        <span className="font-mono text-xs text-muted-foreground">{homeLabel}</span>
        <span className="font-mono text-xs text-muted-foreground">{awayLabel}</span>
      </div>
    </div>
  );
}

function FormDot({ result }: { result: string }) {
  const color =
    result === 'W' ? 'bg-foreground' :
    result === 'L' ? 'bg-muted-foreground/30' :
    'bg-muted-foreground/50';
  return (
    <div
      className={`w-6 h-6 rounded-none flex items-center justify-center ${color}`}
      data-testid={`form-dot-${result.toLowerCase()}`}
    >
      <span className={`font-mono text-xs font-bold ${result === 'W' ? 'text-background' : 'text-muted-foreground'}`}>
        {result}
      </span>
    </div>
  );
}

function ConfidenceMeter({ pct }: { pct: number }) {
  return (
    <div className="space-y-1">
      <div className="h-2 w-full bg-muted overflow-hidden">
        <div
          className="h-full bg-foreground transition-all"
          style={{ width: `${pct}%` }}
          data-testid="confidence-meter"
        />
      </div>
      <div className="flex justify-between">
        <span className="font-mono text-xs text-muted-foreground">0%</span>
        <span className="font-mono text-xs font-bold">{pct}% confidence</span>
        <span className="font-mono text-xs text-muted-foreground">100%</span>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === 'LIVE' || status === 'IN_PROGRESS') {
    return (
      <div className="flex items-center gap-1.5">
        <span className="w-2 h-2 rounded-full bg-foreground animate-pulse" />
        <span className="font-mono text-xs font-bold">LIVE</span>
      </div>
    );
  }
  if (status === 'FINAL' || status === 'COMPLETED') {
    return <span className="font-mono text-xs text-muted-foreground">FINAL</span>;
  }
  return <span className="font-mono text-xs text-muted-foreground">UPCOMING</span>;
}

export default function MatchDetail() {
  const { matchId } = useParams<{ matchId: string }>();
  const { user } = useAuth();

  const { data, isLoading, error } = useQuery<OverviewData>({
    queryKey: ['/api/matches', matchId, 'overview'],
    queryFn: () => fetch(`/api/matches/${matchId}/overview`).then(r => {
      if (!r.ok) throw new Error(`Failed to load match: ${r.status}`);
      return r.json() as Promise<OverviewData>;
    }),
    enabled: !!matchId,
  });

  const { data: confSetting } = useQuery<{ confidencePublic: boolean }>({
    queryKey: ['/api/system/confidence-public'],
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background p-4 sm:p-6 max-w-3xl mx-auto">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-muted w-1/3" />
          <div className="h-32 bg-muted" />
          <div className="h-48 bg-muted" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-background p-4 sm:p-6 max-w-3xl mx-auto">
        <p className="font-mono text-muted-foreground">Failed to load matchup data.</p>
        <Link href="/analytics">
          <Button variant="outline" size="sm" className="mt-3 font-mono">Back to Analytics</Button>
        </Link>
      </div>
    );
  }

  const { match, prediction, comparison, headToHead, injuries, community, edge } = data;
  const isLive = match.status === 'LIVE' || match.status === 'IN_PROGRESS';
  const isFinal = match.status === 'FINAL' || match.status === 'COMPLETED';

  const machinePickLabel =
    prediction?.machinePick === 'HOME' ? match.homeTeam :
    prediction?.machinePick === 'AWAY' ? match.awayTeam :
    prediction?.machinePick ?? '';

  const homeElo = comparison.home.eloRating ?? 1500;
  const awayElo = comparison.away.eloRating ?? 1500;

  // Confidence display is gated: only super admin can see until the system is trained and made public
  const showConfidence = !!user?.isSuperAdmin || !!(confSetting?.confidencePublic);
  // confidenceV3Pct is server-side gated: only included in payload when showConfidence is appropriate.
  // applyCalibratedProb falls through to raw analyticsWinProb when no calibration curve is trained yet.
  const confidenceDisplayPct = prediction?.confidenceV3Pct ?? null;

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-3xl mx-auto px-4 py-4 sm:px-6 sm:py-6 space-y-4">

        {/* Back nav */}
        <Link href="/analytics">
          <button className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground hover-elevate" data-testid="button-back-analytics">
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Analytics
          </button>
        </Link>

        {/* ── Match Header ── */}
        <Card className="border-2 border-foreground rounded-none" data-testid="match-header">
          <CardContent className="p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
              <Badge variant="outline" className="font-mono text-xs rounded-none">{match.league}</Badge>
              <div className="flex items-center gap-3">
                <StatusBadge status={match.status} />
                <span className="font-mono text-xs text-muted-foreground">
                  {format(new Date(match.startTime), 'EEE, MMM d · h:mm a')}
                </span>
              </div>
            </div>

            {/* Teams + score */}
            {(isLive || isFinal) && match.scoreHome !== null && match.scoreAway !== null ? (
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-lg sm:text-xl flex-1 text-left" data-testid="text-away-team">{match.awayTeam}</span>
                <div className="font-mono font-bold text-2xl sm:text-3xl tabular-nums" data-testid="text-score">
                  {match.scoreAway} <span className="text-muted-foreground font-normal text-lg">–</span> {match.scoreHome}
                </div>
                <span className="font-mono font-bold text-lg sm:text-xl flex-1 text-right" data-testid="text-home-team">{match.homeTeam}</span>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-4">
                <span className="font-mono font-bold text-base sm:text-lg flex-1 text-left" data-testid="text-away-team">{match.awayTeam}</span>
                <span className="font-mono text-sm text-muted-foreground">vs</span>
                <span className="font-mono font-bold text-base sm:text-lg flex-1 text-right" data-testid="text-home-team">{match.homeTeam}</span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* ── Team Comparison ── */}
        <Card className="border-2 border-foreground rounded-none" data-testid="team-comparison">
          <CardHeader className="px-4 sm:px-5 pt-4 pb-0">
            <div className="font-mono text-[10px] tracking-widest text-muted-foreground flex items-center gap-1.5">
              <TrendingUp className="w-3 h-3" />
              TEAM COMPARISON
            </div>
          </CardHeader>
          <CardContent className="px-4 sm:px-5 pb-4 pt-3 space-y-5">

            {/* Team name headers */}
            <div className="flex justify-between items-center">
              <span className="font-mono font-bold text-sm" data-testid="text-comparison-away">{match.awayTeam}</span>
              <span className="font-mono text-xs text-muted-foreground">vs</span>
              <span className="font-mono font-bold text-sm" data-testid="text-comparison-home">{match.homeTeam}</span>
            </div>

            {/* ELO Rating bar */}
            {(comparison.home.eloRating || comparison.away.eloRating) && (
              <div data-testid="elo-comparison">
                <div className="flex justify-between mb-2">
                  <span className="font-mono text-xs font-bold" data-testid="text-away-elo">
                    {awayElo}
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground tracking-widest">ELO RATING</span>
                  <span className="font-mono text-xs font-bold" data-testid="text-home-elo">
                    {homeElo}
                  </span>
                </div>
                <SplitBar
                  homeValue={homeElo}
                  awayValue={awayElo}
                  homeLabel={homeElo > awayElo ? `+${Math.abs(comparison.eloDelta)}` : ''}
                  awayLabel={awayElo > homeElo ? `+${Math.abs(comparison.eloDelta)}` : ''}
                />
              </div>
            )}

            {/* Win rate bar */}
            {(comparison.home.winPct !== null || comparison.away.winPct !== null) && (
              <div data-testid="winrate-comparison">
                <div className="flex justify-between mb-2">
                  <span className="font-mono text-xs font-bold">
                    {comparison.away.wins}W–{comparison.away.losses}L
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground tracking-widest">WIN RECORD</span>
                  <span className="font-mono text-xs font-bold">
                    {comparison.home.wins}W–{comparison.home.losses}L
                  </span>
                </div>
                <SplitBar
                  homeValue={comparison.home.wins || 0}
                  awayValue={comparison.away.wins || 0}
                  homeLabel={comparison.home.winPct !== null ? `${Math.round((comparison.home.winPct) * 100)}%` : ''}
                  awayLabel={comparison.away.winPct !== null ? `${Math.round((comparison.away.winPct) * 100)}%` : ''}
                />
              </div>
            )}

            {/* Last 5 form */}
            {(comparison.home.recentForm.length > 0 || comparison.away.recentForm.length > 0) && (
              <div data-testid="form-comparison">
                <div className="flex justify-between mb-2">
                  <div className="flex gap-1">
                    {comparison.away.recentForm.slice(0, 5).map((r, i) => (
                      <FormDot key={i} result={r} />
                    ))}
                    {comparison.away.recentForm.length === 0 && (
                      <span className="font-mono text-xs text-muted-foreground">—</span>
                    )}
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground tracking-widest self-center">LAST 5</span>
                  <div className="flex gap-1">
                    {comparison.home.recentForm.slice(0, 5).map((r, i) => (
                      <FormDot key={i} result={r} />
                    ))}
                    {comparison.home.recentForm.length === 0 && (
                      <span className="font-mono text-xs text-muted-foreground">—</span>
                    )}
                  </div>
                </div>
                {/* Form bar */}
                {comparison.home.recentForm.length > 0 && comparison.away.recentForm.length > 0 && (
                  <SplitBar
                    homeValue={comparison.home.recentForm.filter(r => r === 'W').length}
                    awayValue={comparison.away.recentForm.filter(r => r === 'W').length}
                    homeLabel={`${comparison.home.recentForm.filter(r => r === 'W').length}/${comparison.home.recentForm.length} W`}
                    awayLabel={`${comparison.away.recentForm.filter(r => r === 'W').length}/${comparison.away.recentForm.length} W`}
                  />
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* ── Head-to-Head ── */}
        {headToHead && (
          <Card className="border-2 border-foreground rounded-none" data-testid="head-to-head">
            <CardHeader className="px-4 sm:px-5 pt-4 pb-0">
              <div className="font-mono text-[10px] tracking-widest text-muted-foreground">HEAD-TO-HEAD</div>
            </CardHeader>
            <CardContent className="px-4 sm:px-5 pb-4 pt-3 space-y-3">
              {/* H2H tally */}
              <div className="flex items-center justify-between gap-2">
                <div className="text-center">
                  <div className="font-mono text-2xl font-bold" data-testid="text-away-h2h-wins">{headToHead.awayWins}</div>
                  <div className="font-mono text-[10px] text-muted-foreground truncate max-w-20">{match.awayTeam.split(' ').pop()}</div>
                </div>
                {headToHead.draws > 0 && (
                  <div className="text-center">
                    <div className="font-mono text-2xl font-bold text-muted-foreground">{headToHead.draws}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">DRAWS</div>
                  </div>
                )}
                <div className="font-mono text-xs text-muted-foreground">LAST {headToHead.matches?.length ?? 0}</div>
                <div className="text-center">
                  <div className="font-mono text-2xl font-bold" data-testid="text-home-h2h-wins">{headToHead.homeWins}</div>
                  <div className="font-mono text-[10px] text-muted-foreground truncate max-w-20">{match.homeTeam.split(' ').pop()}</div>
                </div>
              </div>

              {/* H2H split bar */}
              {(headToHead.homeWins + headToHead.awayWins) > 0 && (
                <SplitBar
                  homeValue={headToHead.homeWins}
                  awayValue={headToHead.awayWins}
                  homeLabel=""
                  awayLabel=""
                />
              )}

              {/* Recent H2H meetings */}
              {headToHead.matches?.length > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="font-mono text-[10px] text-muted-foreground tracking-widest mb-2">RECENT MEETINGS</div>
                  {headToHead.matches.slice(0, 5).map((m, i) => (
                    <div key={i} className="flex items-center justify-between py-1 border-b border-border last:border-0" data-testid={`h2h-match-${i}`}>
                      <span className="font-mono text-xs text-muted-foreground w-20 shrink-0">
                        {format(new Date(m.date), 'MMM d')}
                      </span>
                      <span className="font-mono text-xs font-bold flex-1 text-center">
                        {m.awayTeam?.split(' ').pop()} {m.awayScore} – {m.homeScore} {m.homeTeam?.split(' ').pop()}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground w-20 text-right shrink-0">
                        {m.winner?.split(' ').pop()} W
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* ── Injury Report ── */}
        {(injuries.home.length > 0 || injuries.away.length > 0) && (
          <Card className="border-2 border-foreground rounded-none" data-testid="injury-report">
            <CardHeader className="px-4 sm:px-5 pt-4 pb-0">
              <div className="font-mono text-[10px] tracking-widest text-muted-foreground flex items-center gap-1.5">
                <AlertTriangle className="w-3 h-3" />
                INJURY REPORT
              </div>
            </CardHeader>
            <CardContent className="px-4 sm:px-5 pb-4 pt-3">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="font-mono text-[10px] text-muted-foreground mb-2 truncate">{match.awayTeam}</div>
                  {injuries.away.length === 0 ? (
                    <span className="font-mono text-xs text-muted-foreground">No reported injuries</span>
                  ) : (
                    <ul className="space-y-2">
                      {injuries.away.slice(0, 5).map((inj, i) => {
                        const isHighImpact = inj.tier === 'HIGH';
                        return (
                          <li key={i} className="font-mono text-xs" data-testid={`injury-away-${i}`}>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`font-bold ${isHighImpact ? 'text-red-500' : ''}`}>{inj.playerName}</span>
                              <span className="text-muted-foreground uppercase text-[10px]">{inj.status}</span>
                              {isHighImpact && (
                                <span className="font-mono text-[9px] font-bold text-red-500 border border-red-500/50 px-1">HIGH IMPACT</span>
                              )}
                              {inj.tier === 'MEDIUM' && (
                                <span className="font-mono text-[9px] text-muted-foreground border border-muted-foreground/30 px-1">MED IMPACT</span>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
                <div>
                  <div className="font-mono text-[10px] text-muted-foreground mb-2 truncate">{match.homeTeam}</div>
                  {injuries.home.length === 0 ? (
                    <span className="font-mono text-xs text-muted-foreground">No reported injuries</span>
                  ) : (
                    <ul className="space-y-2">
                      {injuries.home.slice(0, 5).map((inj, i) => {
                        const isHighImpact = inj.tier === 'HIGH';
                        return (
                          <li key={i} className="font-mono text-xs" data-testid={`injury-home-${i}`}>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`font-bold ${isHighImpact ? 'text-red-500' : ''}`}>{inj.playerName}</span>
                              <span className="text-muted-foreground uppercase text-[10px]">{inj.status}</span>
                              {isHighImpact && (
                                <span className="font-mono text-[9px] font-bold text-red-500 border border-red-500/50 px-1">HIGH IMPACT</span>
                              )}
                              {inj.tier === 'MEDIUM' && (
                                <span className="font-mono text-[9px] text-muted-foreground border border-muted-foreground/30 px-1">MED IMPACT</span>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── Community Consensus ── */}
        {community && (
          <Card className="border-2 border-foreground rounded-none" data-testid="community-consensus">
            <CardHeader className="px-4 sm:px-5 pt-4 pb-0">
              <div className="font-mono text-[10px] tracking-widest text-muted-foreground flex items-center gap-1.5">
                <Users className="w-3 h-3" />
                COMMUNITY CONSENSUS
              </div>
            </CardHeader>
            <CardContent className="px-4 sm:px-5 pb-4 pt-3 space-y-3">
              <div className="flex justify-between items-center">
                <div>
                  <div className="font-mono text-lg font-bold" data-testid="text-agree-pct">{community.agreePercent}%</div>
                  <div className="font-mono text-[10px] text-muted-foreground">AGREE WITH MACHINE</div>
                </div>
                <div className="font-mono text-xs text-muted-foreground">
                  {community.totalCount} picks
                </div>
                <div className="text-right">
                  <div className="font-mono text-lg font-bold" data-testid="text-disagree-pct">{community.disagreePercent}%</div>
                  <div className="font-mono text-[10px] text-muted-foreground">DISAGREE</div>
                </div>
              </div>
              {/* consensus split bar */}
              <div className="h-5 w-full flex overflow-hidden">
                <div
                  className="h-full bg-foreground transition-all"
                  style={{ width: `${community.agreePercent}%` }}
                  data-testid="consensus-agree-bar"
                />
                <div className="w-px h-full bg-background shrink-0" />
                <div
                  className="h-full bg-muted-foreground/30 transition-all"
                  style={{ width: `${community.disagreePercent}%` }}
                  data-testid="consensus-disagree-bar"
                />
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── Machine Verdict ── */}
        {prediction && (
          <Card className="border-2 border-foreground rounded-none" data-testid="machine-verdict">
            <CardHeader className="px-4 sm:px-5 pt-4 pb-0">
              <div className="font-mono text-[10px] tracking-widest text-muted-foreground flex items-center gap-1.5">
                <Activity className="w-3 h-3" />
                THE MACHINE'S VERDICT
              </div>
            </CardHeader>
            <CardContent className="px-4 sm:px-5 pb-4 pt-3 space-y-4">

              {/* Pick + confidence */}
              <div className="flex flex-col sm:flex-row sm:items-start gap-3 sm:gap-6">
                <div className="flex-1">
                  <div className="font-mono text-[10px] text-muted-foreground mb-1 tracking-widest">PICK</div>
                  <div className="font-mono font-bold text-xl sm:text-2xl" data-testid="text-machine-pick">{machinePickLabel}</div>
                </div>
                {prediction.projectedHomeScore !== null && prediction.projectedAwayScore !== null && (
                  <div className="flex-1">
                    <div className="font-mono text-[10px] text-muted-foreground mb-1 tracking-widest">PROJECTED SCORE</div>
                    <div className="font-mono font-bold text-lg" data-testid="text-projected-score">
                      {match.awayTeam.split(' ').pop()} {prediction.projectedAwayScore.toFixed(0)}
                      <span className="text-muted-foreground font-normal"> – </span>
                      {match.homeTeam.split(' ').pop()} {prediction.projectedHomeScore.toFixed(0)}
                    </div>
                  </div>
                )}
              </div>

              {/* Confidence meter — gated: super admin only until made public */}
              {showConfidence && confidenceDisplayPct != null && (
                <div>
                  {user?.isSuperAdmin && !confSetting?.confidencePublic && (
                    <div className="font-mono text-[9px] text-muted-foreground/50 mb-1 tracking-widest">[SUPER ADMIN VIEW — NOT YET PUBLIC]</div>
                  )}
                  <ConfidenceMeter pct={confidenceDisplayPct} />
                </div>
              )}

              {/* The Edge */}
              <div className="border border-border p-3">
                <div className="font-mono text-[10px] text-muted-foreground mb-1.5 tracking-widest">THE EDGE</div>
                <p className="font-mono text-xs" data-testid="text-the-edge">{edge}</p>
              </div>

              {/* Rationale bullets */}
              {(prediction.rationaleBullets ?? []).length > 0 && (
                <div>
                  <div className="font-mono text-[10px] text-muted-foreground mb-2 tracking-widest">KEY FACTORS</div>
                  <ul className="space-y-1.5">
                    {(prediction.rationaleBullets ?? []).map((bullet, i) => (
                      <li key={i} className="flex items-start gap-2 font-mono text-xs">
                        <span className="text-muted-foreground/50 shrink-0 mt-0.5">›</span>
                        <span data-testid={`text-bullet-${i}`}>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Full analysis */}
              {prediction.fullAnalysis && (
                <div className="border-t border-border pt-3">
                  <div className="font-mono text-[10px] text-muted-foreground mb-2 tracking-widest">FULL ANALYSIS</div>
                  <p className="font-mono text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap" data-testid="text-full-analysis">
                    {prediction.fullAnalysis}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* ── CTAs ── */}
        <div className="flex gap-3 flex-wrap pb-6">
          <Link href="/">
            <Button variant="default" className="font-mono text-xs rounded-none" data-testid="button-make-pick">
              MAKE YOUR PICK
            </Button>
          </Link>
          <Link href={`/match-chat/${match.id}`}>
            <Button variant="outline" className="font-mono text-xs rounded-none gap-1.5" data-testid="button-match-chat">
              <MessageSquare className="w-3.5 h-3.5" />
              MATCH CHAT
            </Button>
          </Link>
        </div>

      </div>
    </div>
  );
}
