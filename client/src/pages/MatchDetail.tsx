import { useState } from "react";
import { useParams, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ArrowLeft, Activity, TrendingUp, AlertTriangle, Users, ChevronDown, ChevronUp, Flame, Thermometer, Zap, Wind } from "lucide-react";
import { format } from "date-fns";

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
      ppg: number | null;
      oppPpg: number | null;
      homeWins: number;
      homeLosses: number;
      awayWins: number;
      awayLosses: number;
      streak: { type: 'W' | 'L' | 'D' | 'T'; count: number } | null;
      machineAccuracy: { correct: number; total: number; pct: number } | null;
    };
    away: {
      eloRating: number | null;
      recentForm: string[];
      wins: number;
      losses: number;
      winPct: number | null;
      ppg: number | null;
      oppPpg: number | null;
      homeWins: number;
      homeLosses: number;
      awayWins: number;
      awayLosses: number;
      streak: { type: 'W' | 'L' | 'D' | 'T'; count: number } | null;
      machineAccuracy: { correct: number; total: number; pct: number } | null;
    };
    eloDelta: number;
    eloMin: number | null;
    eloMax: number | null;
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
  mlbEnrichment: {
    probablePitchers: {
      home: { id: number; name: string; throws: string; stats: { era: number | null; whip: number | null; wins: number; losses: number; strikeOuts: number; inningsPitched: string } | null } | null;
      away: { id: number; name: string; throws: string; stats: { era: number | null; whip: number | null; wins: number; losses: number; strikeOuts: number; inningsPitched: string } | null } | null;
    } | null;
    teamStats: {
      home: { battingAvg: number | null; ops: number | null; homeRuns: number | null; runsScored: number | null; gamesPlayed: number | null; teamEra: number | null; teamWhip: number | null } | null;
      away: { battingAvg: number | null; ops: number | null; homeRuns: number | null; runsScored: number | null; gamesPlayed: number | null; teamEra: number | null; teamWhip: number | null } | null;
    };
    savant: {
      home: { teamName: string; pitcherXEra: number; pitcherXwOba: number; batterXwOba: number; barrelPct: number; pitcherSampleSize: number; batterSampleSize: number } | null;
      away: { teamName: string; pitcherXEra: number; pitcherXwOba: number; batterXwOba: number; barrelPct: number; pitcherSampleSize: number; batterSampleSize: number } | null;
    };
  } | null;
  aflEnrichment: {
    homeStanding: { rank: number; wins: number; losses: number; draws: number; played: number; pts: number; percentage: number; goalsFor: number; goalsAgainst: number } | null;
    awayStanding: { rank: number; wins: number; losses: number; draws: number; played: number; pts: number; percentage: number; goalsFor: number; goalsAgainst: number } | null;
    round: number | null;
    roundName: string | null;
    venue: string | null;
    consensusHomeConfidence: number | null;
    consensusTipTeam: string | null;
    predictedHomeMargin: number | null;
    tips: Array<{ source: string; tip: string; confidence: number; margin: number | null }>;
    h2h: { homeWins: number; awayWins: number; draws: number; homeAvgScore: number; awayAvgScore: number; gamesConsidered: number } | null;
  } | null;
  propTip: {
    playerName: string;
    market: string;
    line: number;
    pick: string;
    odds: number;
    confidence: number;
    rationale: string;
    playerRecentAvg: number | null;
    result: string | null;
    actualValue: number | null;
  } | null;
}

interface PropSignal {
  playerName: string;
  teamSide: 'home' | 'away';
  statType: string;
  patternType: string;
  seasonAvg: number;
  contextAvg: number;
  pctChange: number;
  sampleSize: number;
  patternLabel: string;
  tonightNote: string;
  direction: 'helps_home' | 'helps_away';
  recencyScore: number;
}

interface PlayerPropsData {
  league: string;
  hasData: boolean;
  message?: string;
  activeSignals: PropSignal[];
  homePatterns: PropSignal[];
  awayPatterns: PropSignal[];
}

function SplitBar({ homeValue, awayValue, homeLabel, awayLabel, independent = false }: {
  homeValue: number;
  awayValue: number;
  homeLabel: string;
  awayLabel: string;
  independent?: boolean;
}) {
  const homeWins = homeValue > awayValue;
  const awayWins = awayValue > homeValue;

  let homePct: number;
  let awayPct: number;

  if (independent) {
    // Independent mode: values are already 0–100 percentages for each half-lane
    homePct = Math.min(Math.max(Math.round(homeValue), 0), 100);
    awayPct = Math.min(Math.max(Math.round(awayValue), 0), 100);
  } else {
    // Ratio mode: derive each team's share of the combined total
    const total = homeValue + awayValue;
    if (total === 0) return null;
    homePct = Math.round((homeValue / total) * 100);
    awayPct = 100 - homePct;
  }

  return (
    <div className="w-full">
      <div className="w-1/2 mx-auto h-5 flex">
        {/* Left half-lane — away grows leftward from center (right-aligned) */}
        <div className="relative w-1/2 h-full overflow-hidden">
          <div
            className={`absolute inset-y-0 right-0 h-full transition-all ${!homeWins ? 'bg-sky-500' : 'bg-sky-500/30'}`}
            style={{ width: `${awayPct}%` }}
            data-testid="split-bar-away"
          />
        </div>
        {/* Center tick — fixed divider between the two half-lanes */}
        <div className="w-0.5 h-full flex-shrink-0 bg-muted-foreground/50 z-10" />
        {/* Right half-lane — home grows rightward from center (left-aligned) */}
        <div className="relative w-1/2 h-full overflow-hidden">
          <div
            className={`absolute inset-y-0 left-0 h-full transition-all ${!awayWins ? 'bg-amber-500' : 'bg-amber-500/30'}`}
            style={{ width: `${homePct}%` }}
            data-testid="split-bar-home"
          />
        </div>
      </div>
      <div className="w-1/2 mx-auto flex justify-between mt-1">
        <span className="font-mono text-xs text-muted-foreground">{awayLabel}</span>
        <span className="font-mono text-xs text-muted-foreground">{homeLabel}</span>
      </div>
    </div>
  );
}

function FormDot({ result }: { result: string }) {
  const color =
    result === 'W' ? 'bg-green-500' :
    result === 'L' ? 'bg-red-500' :
    'bg-muted-foreground/50';
  return (
    <div
      className={`w-6 h-6 rounded-none flex items-center justify-center ${color}`}
      data-testid={`form-dot-${result.toLowerCase()}`}
    >
      <span className={`font-mono text-xs font-bold ${result === 'D' ? 'text-muted-foreground' : 'text-white'}`}>
        {result}
      </span>
    </div>
  );
}


function StatusBadge({ status }: { status: string }) {
  if (status === 'LIVE' || status === 'IN_PROGRESS') {
    return (
      <div className="flex items-center gap-1.5">
        <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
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
  const [showStatcast, setShowStatcast] = useState(false);
  const { data, isLoading, error } = useQuery<OverviewData>({
    queryKey: ['/api/matches', matchId, 'overview'],
    queryFn: () => fetch(`/api/matches/${matchId}/overview`).then(r => {
      if (!r.ok) throw new Error(`Failed to load match: ${r.status}`);
      return r.json() as Promise<OverviewData>;
    }),
    enabled: !!matchId,
  });

  const { data: playerPropsData } = useQuery<PlayerPropsData>({
    queryKey: ['/api/matches', matchId, 'player-props'],
    queryFn: () => fetch(`/api/matches/${matchId}/player-props`).then(r => r.json()),
    enabled: !!matchId && data?.match.league === 'NBA',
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

  const { match, prediction, comparison, headToHead, injuries, community, edge, mlbEnrichment, aflEnrichment, propTip } = data;
  const isMLB = match.league === 'MLB';
  const isAFL = match.league === 'AFL';
  const isLive = match.status === 'LIVE' || match.status === 'IN_PROGRESS';
  const isFinal = match.status === 'FINAL' || match.status === 'COMPLETED';

  const machinePickLabel =
    prediction?.machinePick === 'HOME' ? match.homeTeam :
    prediction?.machinePick === 'AWAY' ? match.awayTeam :
    prediction?.machinePick ?? '';

  const homeElo = comparison.home.eloRating ?? 1500;
  const awayElo = comparison.away.eloRating ?? 1500;
  const eloMin = comparison.eloMin;
  const eloMax = comparison.eloMax;
  // Normalize each team's Elo to 0–100 within the league's range
  const hasEloRange = eloMin !== null && eloMax !== null && eloMax > eloMin;
  const homeEloPct = hasEloRange ? Math.round(((homeElo - eloMin!) / (eloMax! - eloMin!)) * 100) : null;
  const awayEloPct = hasEloRange ? Math.round(((awayElo - eloMin!) / (eloMax! - eloMin!)) * 100) : null;

  // Machine accuracy colour coding (same thresholds as Team Profile)
  function accuracyColor(pct: number) {
    return pct >= 60 ? 'text-green-500' : pct >= 45 ? 'text-yellow-500' : 'text-red-500';
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-3xl mx-auto px-4 py-4 sm:px-6 sm:py-6 space-y-4">

        {/* Back nav — routes to home feed pre-loaded with this match */}
        <Link
          href={!isLive && !isFinal ? `/?matchId=${match.id}` : '/'}
          className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground hover-elevate"
          data-testid="button-back"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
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
                {hasEloRange && homeEloPct !== null && awayEloPct !== null ? (
                  <SplitBar
                    homeValue={homeEloPct}
                    awayValue={awayEloPct}
                    homeLabel={homeElo > awayElo ? `+${Math.abs(comparison.eloDelta)}` : ''}
                    awayLabel={awayElo > homeElo ? `+${Math.abs(comparison.eloDelta)}` : ''}
                    independent
                  />
                ) : (
                  <SplitBar
                    homeValue={homeElo}
                    awayValue={awayElo}
                    homeLabel={homeElo > awayElo ? `+${Math.abs(comparison.eloDelta)}` : ''}
                    awayLabel={awayElo > homeElo ? `+${Math.abs(comparison.eloDelta)}` : ''}
                  />
                )}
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
                  homeValue={comparison.home.winPct !== null ? comparison.home.winPct * 100 : 0}
                  awayValue={comparison.away.winPct !== null ? comparison.away.winPct * 100 : 0}
                  homeLabel={comparison.home.winPct !== null ? `${Math.round(comparison.home.winPct * 100)}%` : ''}
                  awayLabel={comparison.away.winPct !== null ? `${Math.round(comparison.away.winPct * 100)}%` : ''}
                  independent
                />
              </div>
            )}

            {/* Home/Away split */}
            {(comparison.home.homeWins + comparison.home.homeLosses + comparison.home.awayWins + comparison.home.awayLosses > 0 ||
              comparison.away.homeWins + comparison.away.homeLosses + comparison.away.awayWins + comparison.away.awayLosses > 0) && (
              <div data-testid="home-away-split" className="flex justify-between items-start">
                <div className="text-left">
                  <div className="font-mono text-xs text-muted-foreground">
                    {comparison.away.homeWins}-{comparison.away.homeLosses} <span className="text-[10px]">HOME</span>
                  </div>
                  <div className="font-mono text-xs text-muted-foreground">
                    {comparison.away.awayWins}-{comparison.away.awayLosses} <span className="text-[10px]">AWAY</span>
                  </div>
                </div>
                <span className="font-mono text-[10px] text-muted-foreground tracking-widest self-center">SPLITS</span>
                <div className="text-right">
                  <div className="font-mono text-xs text-muted-foreground">
                    <span className="text-[10px]">HOME</span> {comparison.home.homeWins}-{comparison.home.homeLosses}
                  </div>
                  <div className="font-mono text-xs text-muted-foreground">
                    <span className="text-[10px]">AWAY</span> {comparison.home.awayWins}-{comparison.home.awayLosses}
                  </div>
                </div>
              </div>
            )}

            {/* Scoring average */}
            {(comparison.home.ppg !== null || comparison.away.ppg !== null) && (
              <div data-testid="scoring-avg" className="flex justify-between items-center">
                <div className="text-left">
                  <div className="font-mono text-xs font-bold">{comparison.away.ppg ?? '—'}</div>
                  <div className="font-mono text-[10px] text-muted-foreground">{comparison.away.oppPpg ?? '—'} OPP</div>
                </div>
                <span className="font-mono text-[10px] text-muted-foreground tracking-widest">{isMLB ? 'RUNS AVG' : 'PTS AVG'}</span>
                <div className="text-right">
                  <div className="font-mono text-xs font-bold">{comparison.home.ppg ?? '—'}</div>
                  <div className="font-mono text-[10px] text-muted-foreground">OPP {comparison.home.oppPpg ?? '—'}</div>
                </div>
              </div>
            )}

            {/* Last 5 form */}
            {(comparison.home.recentForm.length > 0 || comparison.away.recentForm.length > 0) && (
              <div data-testid="form-comparison">
                <div className="flex justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className="flex gap-1">
                      {comparison.away.recentForm.slice(0, 5).map((r, i) => (
                        <FormDot key={i} result={r} />
                      ))}
                      {comparison.away.recentForm.length === 0 && (
                        <span className="font-mono text-xs text-muted-foreground">—</span>
                      )}
                    </div>
                    {comparison.away.streak && (
                      <span
                        className={`font-mono text-[10px] font-bold ${comparison.away.streak.type === 'W' ? 'text-foreground' : 'text-muted-foreground'}`}
                        data-testid="away-streak"
                      >
                        {comparison.away.streak.type}{comparison.away.streak.count}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground tracking-widest self-center">LAST 5</span>
                  <div className="flex items-center gap-2">
                    {comparison.home.streak && (
                      <span
                        className={`font-mono text-[10px] font-bold ${comparison.home.streak.type === 'W' ? 'text-foreground' : 'text-muted-foreground'}`}
                        data-testid="home-streak"
                      >
                        {comparison.home.streak.type}{comparison.home.streak.count}
                      </span>
                    )}
                    <div className="flex gap-1">
                      {comparison.home.recentForm.slice(0, 5).map((r, i) => (
                        <FormDot key={i} result={r} />
                      ))}
                      {comparison.home.recentForm.length === 0 && (
                        <span className="font-mono text-xs text-muted-foreground">—</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* ── Head-to-Head ── */}
        {headToHead && headToHead.matches?.length > 0 && (
          <Card className="border-2 border-foreground rounded-none" data-testid="head-to-head">
            <CardHeader className="px-4 sm:px-5 pt-4 pb-0">
              <div className="font-mono text-[10px] tracking-widest text-muted-foreground">HEAD-TO-HEAD</div>
            </CardHeader>
            <CardContent className="px-4 sm:px-5 pb-4 pt-3">
              {/* Win record summary */}
              <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                <div className="text-center min-w-[60px]">
                  <div className="font-mono text-2xl font-bold text-sky-500">{headToHead.awayWins}</div>
                  <div className="font-mono text-[10px] text-muted-foreground uppercase">{match.awayTeam.split(' ').pop()}</div>
                </div>
                {headToHead.draws > 0 && (
                  <div className="text-center min-w-[40px]">
                    <div className="font-mono text-2xl font-bold text-muted-foreground">{headToHead.draws}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">DRAW</div>
                  </div>
                )}
                <div className="text-center min-w-[60px]">
                  <div className="font-mono text-2xl font-bold text-amber-500">{headToHead.homeWins}</div>
                  <div className="font-mono text-[10px] text-muted-foreground uppercase">{match.homeTeam.split(' ').pop()}</div>
                </div>
              </div>
              {/* Recent meetings */}
              <div className="space-y-1">
                {headToHead.matches.slice(0, 5).map((m, i) => {
                  const winnerName = m.winner ?? '';
                  const isAwayWin = winnerName === match.awayTeam ||
                    (winnerName.split(' ').pop()?.toLowerCase() === match.awayTeam.split(' ').pop()?.toLowerCase());
                  const isHomeWin = !isAwayWin && (winnerName === match.homeTeam ||
                    (winnerName.split(' ').pop()?.toLowerCase() === match.homeTeam.split(' ').pop()?.toLowerCase()));
                  const winnerColour = isAwayWin ? 'text-sky-500' : isHomeWin ? 'text-amber-500' : 'text-muted-foreground';
                  return (
                  <div key={i} className="flex items-center justify-between py-1 border-b border-border last:border-0" data-testid={`h2h-match-${i}`}>
                    <span className="font-mono text-xs text-muted-foreground w-16 shrink-0">
                      {format(new Date(m.date), 'MMM d')}
                    </span>
                    <span className="font-mono text-xs flex-1 text-center">
                      <span className={isAwayWin ? 'font-bold text-sky-500' : 'text-muted-foreground'}>
                        {m.awayTeam?.split(' ').pop()} {m.awayScore}
                      </span>
                      <span className="text-muted-foreground"> – </span>
                      <span className={isHomeWin ? 'font-bold text-amber-500' : 'text-muted-foreground'}>
                        {m.homeScore} {m.homeTeam?.split(' ').pop()}
                      </span>
                    </span>
                    <span className={`font-mono text-xs font-bold w-20 text-right shrink-0 ${winnerColour}`}>
                      {m.winner?.split(' ').pop()} W
                    </span>
                  </div>
                  );
                })}
              </div>
              <div className="mt-2 text-[10px] font-mono text-muted-foreground">
                Last {headToHead.matches.length} meetings
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── MLB Deep Dive ── */}
        {isMLB && mlbEnrichment && (() => {
          const hasMlbContent =
            (mlbEnrichment.probablePitchers?.home || mlbEnrichment.probablePitchers?.away) ||
            (mlbEnrichment.teamStats.home || mlbEnrichment.teamStats.away) ||
            (mlbEnrichment.savant.home || mlbEnrichment.savant.away);
          if (!hasMlbContent) return null;
          return (
          <Card className="border-2 border-foreground rounded-none" data-testid="mlb-deep-dive">
            <CardHeader className="px-4 sm:px-5 pt-4 pb-0">
              <div className="font-mono text-[10px] tracking-widest text-muted-foreground">MLB DEEP DIVE</div>
            </CardHeader>
            <CardContent className="px-4 sm:px-5 pb-4 pt-3 space-y-5">

              {/* Probable Starters */}
              {mlbEnrichment.probablePitchers && (mlbEnrichment.probablePitchers.home || mlbEnrichment.probablePitchers.away) && (
                <div data-testid="mlb-probable-pitchers">
                  <div className="font-mono text-[10px] text-muted-foreground tracking-widest mb-2">PITCHING MATCHUP</div>
                  <div className="flex justify-between items-start gap-4">
                    {/* Away pitcher */}
                    <div className="flex-1 text-left">
                      {mlbEnrichment.probablePitchers.away ? (
                        <>
                          <div className="font-mono text-xs font-bold leading-tight" data-testid="mlb-away-pitcher-name">
                            {mlbEnrichment.probablePitchers.away.name}
                            <span className="font-normal text-muted-foreground ml-1 text-[10px]">({mlbEnrichment.probablePitchers.away.throws}HP)</span>
                          </div>
                          {mlbEnrichment.probablePitchers.away.stats && (
                            <div className="font-mono text-[10px] text-muted-foreground mt-0.5">
                              {mlbEnrichment.probablePitchers.away.stats.wins}-{mlbEnrichment.probablePitchers.away.stats.losses}
                              {mlbEnrichment.probablePitchers.away.stats.era != null && ` · ERA ${mlbEnrichment.probablePitchers.away.stats.era.toFixed(2)}`}
                              {mlbEnrichment.probablePitchers.away.stats.whip != null && ` · WHIP ${mlbEnrichment.probablePitchers.away.stats.whip.toFixed(2)}`}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="font-mono text-xs text-muted-foreground">TBD</span>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground tracking-widest self-start mt-0.5 shrink-0">vs</span>
                    {/* Home pitcher */}
                    <div className="flex-1 text-right">
                      {mlbEnrichment.probablePitchers.home ? (
                        <>
                          <div className="font-mono text-xs font-bold leading-tight" data-testid="mlb-home-pitcher-name">
                            <span className="font-normal text-muted-foreground mr-1 text-[10px]">({mlbEnrichment.probablePitchers.home.throws}HP)</span>
                            {mlbEnrichment.probablePitchers.home.name}
                          </div>
                          {mlbEnrichment.probablePitchers.home.stats && (
                            <div className="font-mono text-[10px] text-muted-foreground mt-0.5">
                              {mlbEnrichment.probablePitchers.home.stats.wins}-{mlbEnrichment.probablePitchers.home.stats.losses}
                              {mlbEnrichment.probablePitchers.home.stats.era != null && ` · ERA ${mlbEnrichment.probablePitchers.home.stats.era.toFixed(2)}`}
                              {mlbEnrichment.probablePitchers.home.stats.whip != null && ` · WHIP ${mlbEnrichment.probablePitchers.home.stats.whip.toFixed(2)}`}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="font-mono text-xs text-muted-foreground">TBD</span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Team Season Stats — comparison bars */}
              {(mlbEnrichment.teamStats.home || mlbEnrichment.teamStats.away) && (() => {
                const hs = mlbEnrichment.teamStats.home;
                const as_ = mlbEnrichment.teamStats.away;
                const hasOffense = hs?.battingAvg != null || as_?.battingAvg != null || hs?.ops != null || as_?.ops != null;
                const hasPitching = hs?.teamEra != null || as_?.teamEra != null;
                const fmt3 = (v: number | null) => v != null ? v.toFixed(3) : '—';
                const fmt2 = (v: number | null) => v != null ? v.toFixed(2) : '—';
                const fmtN = (v: number | null) => v != null ? String(v) : '—';
                return (
                  <>
                    {hasOffense && (
                      <div data-testid="mlb-team-offense">
                        <div className="font-mono text-[10px] text-muted-foreground tracking-widest mb-3">TEAM OFFENSE</div>
                        <div className="space-y-3">
                          {(hs?.battingAvg != null || as_?.battingAvg != null) && (
                            <div>
                              <div className="flex justify-between mb-1">
                                <span className="font-mono text-xs font-bold">{fmt3(as_?.battingAvg ?? null)}</span>
                                <span className="font-mono text-[10px] text-muted-foreground tracking-widest">AVG</span>
                                <span className="font-mono text-xs font-bold">{fmt3(hs?.battingAvg ?? null)}</span>
                              </div>
                              <SplitBar
                                homeValue={(hs?.battingAvg ?? 0) * 1000}
                                awayValue={(as_?.battingAvg ?? 0) * 1000}
                                homeLabel=""
                                awayLabel=""
                              />
                            </div>
                          )}
                          {(hs?.ops != null || as_?.ops != null) && (
                            <div>
                              <div className="flex justify-between mb-1">
                                <span className="font-mono text-xs font-bold">{fmt3(as_?.ops ?? null)}</span>
                                <span className="font-mono text-[10px] text-muted-foreground tracking-widest">OPS</span>
                                <span className="font-mono text-xs font-bold">{fmt3(hs?.ops ?? null)}</span>
                              </div>
                              <SplitBar
                                homeValue={(hs?.ops ?? 0) * 1000}
                                awayValue={(as_?.ops ?? 0) * 1000}
                                homeLabel=""
                                awayLabel=""
                              />
                            </div>
                          )}
                          {(hs?.homeRuns != null || as_?.homeRuns != null) && (
                            <div className="flex justify-between items-center">
                              <span className="font-mono text-xs font-bold">{fmtN(as_?.homeRuns ?? null)}</span>
                              <span className="font-mono text-[10px] text-muted-foreground tracking-widest">HR</span>
                              <span className="font-mono text-xs font-bold">{fmtN(hs?.homeRuns ?? null)}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                    {hasPitching && (
                      <div data-testid="mlb-team-pitching">
                        <div className="font-mono text-[10px] text-muted-foreground tracking-widest mb-3">TEAM PITCHING</div>
                        <div className="space-y-3">
                          {(hs?.teamEra != null || as_?.teamEra != null) && (
                            <div>
                              <div className="flex justify-between mb-1">
                                <span className="font-mono text-xs font-bold">{fmt2(as_?.teamEra ?? null)}</span>
                                <span className="font-mono text-[10px] text-muted-foreground tracking-widest">TEAM ERA</span>
                                <span className="font-mono text-xs font-bold">{fmt2(hs?.teamEra ?? null)}</span>
                              </div>
                              <SplitBar
                                homeValue={hs?.teamEra != null && hs.teamEra > 0 ? 1 / hs.teamEra : 0}
                                awayValue={as_?.teamEra != null && as_.teamEra > 0 ? 1 / as_.teamEra : 0}
                                homeLabel=""
                                awayLabel=""
                              />
                            </div>
                          )}
                          {(hs?.teamWhip != null || as_?.teamWhip != null) && (
                            <div>
                              <div className="flex justify-between mb-1">
                                <span className="font-mono text-xs font-bold">{fmt2(as_?.teamWhip ?? null)}</span>
                                <span className="font-mono text-[10px] text-muted-foreground tracking-widest">TEAM WHIP</span>
                                <span className="font-mono text-xs font-bold">{fmt2(hs?.teamWhip ?? null)}</span>
                              </div>
                              <SplitBar
                                homeValue={hs?.teamWhip != null && hs.teamWhip > 0 ? 1 / hs.teamWhip : 0}
                                awayValue={as_?.teamWhip != null && as_.teamWhip > 0 ? 1 / as_.teamWhip : 0}
                                homeLabel=""
                                awayLabel=""
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              {/* Projected Score — from The Machine */}
              {prediction && prediction.projectedHomeScore !== null && prediction.projectedAwayScore !== null && (
                <div data-testid="mlb-projected-score">
                  <div className="font-mono text-[10px] text-muted-foreground tracking-widest mb-2">PROJECTED SCORE</div>
                  <div className="flex justify-between items-center">
                    <span className="font-mono text-xs font-bold" data-testid="mlb-projected-away">{match.awayTeam.split(' ').pop()} {prediction.projectedAwayScore.toFixed(0)}</span>
                    <span className="font-mono text-[10px] text-muted-foreground tracking-widest">vs</span>
                    <span className="font-mono text-xs font-bold" data-testid="mlb-projected-home">{match.homeTeam.split(' ').pop()} {prediction.projectedHomeScore.toFixed(0)}</span>
                  </div>
                </div>
              )}

              {/* Statcast / Advanced Stats — collapsible */}
              {(mlbEnrichment.savant.home || mlbEnrichment.savant.away) && (
                <div data-testid="mlb-savant-stats">
                  <button
                    className="w-full flex items-center justify-between font-mono text-[10px] text-muted-foreground tracking-widest py-1 hover-elevate"
                    onClick={() => setShowStatcast(v => !v)}
                    data-testid="button-toggle-statcast"
                    aria-expanded={showStatcast}
                  >
                    <span>ADVANCED STATS (STATCAST)</span>
                    {showStatcast ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                  {showStatcast && (() => {
                    const hs = mlbEnrichment.savant.home;
                    const as_ = mlbEnrichment.savant.away;
                    return (
                      <div className="mt-3 space-y-3">
                        {(hs?.pitcherXEra != null || as_?.pitcherXEra != null) && (
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="font-mono text-xs font-bold">{as_?.pitcherXEra != null ? as_.pitcherXEra.toFixed(2) : '—'}</span>
                              <span className="font-mono text-[10px] text-muted-foreground tracking-widest">xERA</span>
                              <span className="font-mono text-xs font-bold">{hs?.pitcherXEra != null ? hs.pitcherXEra.toFixed(2) : '—'}</span>
                            </div>
                            {hs?.pitcherXEra != null && as_?.pitcherXEra != null && (
                              <SplitBar
                                homeValue={hs.pitcherXEra > 0 ? 1 / hs.pitcherXEra : 0}
                                awayValue={as_.pitcherXEra > 0 ? 1 / as_.pitcherXEra : 0}
                                homeLabel=""
                                awayLabel=""
                              />
                            )}
                          </div>
                        )}
                        {(hs?.batterXwOba != null || as_?.batterXwOba != null) && (
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="font-mono text-xs font-bold">{as_?.batterXwOba != null ? as_.batterXwOba.toFixed(3) : '—'}</span>
                              <span className="font-mono text-[10px] text-muted-foreground tracking-widest">xwOBA</span>
                              <span className="font-mono text-xs font-bold">{hs?.batterXwOba != null ? hs.batterXwOba.toFixed(3) : '—'}</span>
                            </div>
                            {hs?.batterXwOba != null && as_?.batterXwOba != null && (
                              <SplitBar
                                homeValue={hs.batterXwOba * 1000}
                                awayValue={as_.batterXwOba * 1000}
                                homeLabel=""
                                awayLabel=""
                              />
                            )}
                          </div>
                        )}
                        {(hs?.barrelPct != null || as_?.barrelPct != null) && (
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="font-mono text-xs font-bold">{as_?.barrelPct != null ? `${as_.barrelPct.toFixed(1)}%` : '—'}</span>
                              <span className="font-mono text-[10px] text-muted-foreground tracking-widest">BARREL%</span>
                              <span className="font-mono text-xs font-bold">{hs?.barrelPct != null ? `${hs.barrelPct.toFixed(1)}%` : '—'}</span>
                            </div>
                            {hs?.barrelPct != null && as_?.barrelPct != null && (
                              <SplitBar
                                homeValue={hs.barrelPct}
                                awayValue={as_.barrelPct}
                                homeLabel=""
                                awayLabel=""
                              />
                            )}
                          </div>
                        )}
                        <div className="font-mono text-[9px] text-muted-foreground/50">Source: Baseball Savant / MLB Stats API</div>
                      </div>
                    );
                  })()}
                </div>
              )}

            </CardContent>
          </Card>
          );
        })()}

        {/* ── AFL Deep Dive ── */}
        {isAFL && aflEnrichment && (() => {
          const hs = aflEnrichment.homeStanding;
          const as_ = aflEnrichment.awayStanding;
          const hasAflContent = hs || as_ || aflEnrichment.tips.length > 0 || aflEnrichment.h2h;
          if (!hasAflContent) return null;

          const consensusConfidence = aflEnrichment.consensusHomeConfidence;
          const tipTeam = aflEnrichment.consensusTipTeam;

          return (
            <Card className="border-2 border-foreground rounded-none" data-testid="afl-deep-dive">
              <CardHeader className="px-4 sm:px-5 pt-4 pb-0">
                <div className="flex items-center justify-between flex-wrap gap-1.5">
                  <div className="font-mono text-[10px] tracking-widest text-muted-foreground">
                    AFL DEEP DIVE
                  </div>
                  {aflEnrichment.roundName && (
                    <div className="font-mono text-[10px] text-muted-foreground" data-testid="afl-round-name">
                      {aflEnrichment.roundName}
                      {aflEnrichment.venue && ` · ${aflEnrichment.venue}`}
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent className="px-4 sm:px-5 pb-4 pt-3 space-y-5">

                {/* Ladder Standings Comparison */}
                {(hs || as_) && (
                  <div data-testid="afl-standings">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-3">LADDER STANDINGS</div>
                    <div className="space-y-2.5">
                      {/* Ladder Rank */}
                      {hs?.rank != null && as_?.rank != null && (
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="font-mono text-xs font-bold" data-testid="afl-away-rank">#{as_.rank}</span>
                            <span className="font-mono text-[10px] text-muted-foreground tracking-widest">LADDER RANK</span>
                            <span className="font-mono text-xs font-bold" data-testid="afl-home-rank">#{hs.rank}</span>
                          </div>
                          {/* Lower rank = better, so invert for SplitBar */}
                          <SplitBar
                            homeValue={19 - hs.rank}
                            awayValue={19 - as_.rank}
                            homeLabel=""
                            awayLabel=""
                          />
                        </div>
                      )}
                      {/* Win % / Percentage */}
                      {hs?.percentage != null && as_?.percentage != null && (
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="font-mono text-xs font-bold" data-testid="afl-away-pct">{as_.percentage.toFixed(1)}%</span>
                            <span className="font-mono text-[10px] text-muted-foreground tracking-widest">PERCENTAGE</span>
                            <span className="font-mono text-xs font-bold" data-testid="afl-home-pct">{hs.percentage.toFixed(1)}%</span>
                          </div>
                          <SplitBar homeValue={hs.percentage} awayValue={as_.percentage} homeLabel="" awayLabel="" />
                        </div>
                      )}
                      {/* W/L Record */}
                      {(hs || as_) && (
                        <div className="flex justify-between">
                          <span className="font-mono text-xs text-muted-foreground" data-testid="afl-away-record">
                            {as_ ? `${as_.wins}W ${as_.losses}L${as_.draws > 0 ? ` ${as_.draws}D` : ''}` : '—'}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground tracking-widest">RECORD</span>
                          <span className="font-mono text-xs text-muted-foreground" data-testid="afl-home-record">
                            {hs ? `${hs.wins}W ${hs.losses}L${hs.draws > 0 ? ` ${hs.draws}D` : ''}` : '—'}
                          </span>
                        </div>
                      )}
                      {/* Goals For */}
                      {hs?.goalsFor != null && as_?.goalsFor != null && (
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="font-mono text-xs font-bold" data-testid="afl-away-goals-for">{as_.goalsFor}</span>
                            <span className="font-mono text-[10px] text-muted-foreground tracking-widest">GOALS FOR</span>
                            <span className="font-mono text-xs font-bold" data-testid="afl-home-goals-for">{hs.goalsFor}</span>
                          </div>
                          <SplitBar homeValue={hs.goalsFor} awayValue={as_.goalsFor} homeLabel="" awayLabel="" />
                        </div>
                      )}
                      {/* Goals Against */}
                      {hs?.goalsAgainst != null && as_?.goalsAgainst != null && (
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="font-mono text-xs font-bold" data-testid="afl-away-goals-against">{as_.goalsAgainst}</span>
                            <span className="font-mono text-[10px] text-muted-foreground tracking-widest">GOALS AGAINST</span>
                            <span className="font-mono text-xs font-bold" data-testid="afl-home-goals-against">{hs.goalsAgainst}</span>
                          </div>
                          {/* Lower goals against = better, so invert */}
                          <SplitBar homeValue={1000 - hs.goalsAgainst} awayValue={1000 - as_.goalsAgainst} homeLabel="" awayLabel="" />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Squiggle Consensus Tips */}
                {aflEnrichment.tips.length > 0 && (
                  <div data-testid="afl-tips">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-3">
                      SQUIGGLE MODEL TIPS ({aflEnrichment.tips.length} MODELS)
                    </div>
                    {/* Consensus bar */}
                    {consensusConfidence != null && (
                      <div className="mb-3">
                        <div className="flex justify-between mb-1">
                          <span className="font-mono text-xs font-bold" data-testid="afl-away-confidence">
                            {(100 - consensusConfidence).toFixed(1)}%
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground tracking-widest">
                            {tipTeam ? `CONSENSUS TIP: ${tipTeam.split(' ').pop()}` : 'CONSENSUS'}
                          </span>
                          <span className="font-mono text-xs font-bold" data-testid="afl-home-confidence">
                            {consensusConfidence.toFixed(1)}%
                          </span>
                        </div>
                        <SplitBar
                          homeValue={consensusConfidence}
                          awayValue={100 - consensusConfidence}
                          homeLabel=""
                          awayLabel=""
                          independent
                        />
                      </div>
                    )}
                    {/* Predicted margin */}
                    {aflEnrichment.predictedHomeMargin != null && (
                      <div className="font-mono text-xs text-muted-foreground text-center mb-3" data-testid="afl-predicted-margin">
                        {aflEnrichment.predictedHomeMargin > 0
                          ? `${match.homeTeam?.split(' ').pop()} favoured by ${Math.abs(aflEnrichment.predictedHomeMargin).toFixed(1)} pts (avg)`
                          : aflEnrichment.predictedHomeMargin < 0
                          ? `${match.awayTeam?.split(' ').pop()} favoured by ${Math.abs(aflEnrichment.predictedHomeMargin).toFixed(1)} pts (avg)`
                          : 'Too close to call'}
                      </div>
                    )}
                    <div className="font-mono text-[9px] text-muted-foreground/50 mt-2">Source: api.squiggle.com.au</div>
                  </div>
                )}

                {/* Projected Score — from The Machine */}
                {prediction && prediction.projectedHomeScore !== null && prediction.projectedAwayScore !== null && (
                  <div data-testid="afl-projected-score">
                    <div className="font-mono text-[10px] text-muted-foreground tracking-widest mb-2">PROJECTED SCORE</div>
                    <div className="flex justify-between items-center">
                      <span className="font-mono text-xs font-bold" data-testid="afl-projected-away">{match.awayTeam.split(' ').pop()} {prediction.projectedAwayScore.toFixed(0)}</span>
                      <span className="font-mono text-[10px] text-muted-foreground tracking-widest">vs</span>
                      <span className="font-mono text-xs font-bold" data-testid="afl-projected-home">{match.homeTeam.split(' ').pop()} {prediction.projectedHomeScore.toFixed(0)}</span>
                    </div>
                  </div>
                )}

                {aflEnrichment.h2h && aflEnrichment.h2h.gamesConsidered > 0 && (
                  <div data-testid="afl-h2h">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-3">
                      HEAD TO HEAD (LAST {aflEnrichment.h2h.gamesConsidered} MEETINGS)
                    </div>
                    <div className="space-y-2">
                      {/* Win record bar */}
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="font-mono text-xs font-bold text-sky-500" data-testid="afl-h2h-away-wins">{aflEnrichment.h2h.awayWins}W</span>
                          <span className="font-mono text-[10px] text-muted-foreground tracking-widest">
                            H2H WINS{aflEnrichment.h2h.draws > 0 ? ` · ${aflEnrichment.h2h.draws}D` : ''}
                          </span>
                          <span className="font-mono text-xs font-bold text-amber-500" data-testid="afl-h2h-home-wins">{aflEnrichment.h2h.homeWins}W</span>
                        </div>
                        {(aflEnrichment.h2h.homeWins + aflEnrichment.h2h.awayWins) > 0 && (
                          <SplitBar
                            homeValue={aflEnrichment.h2h.homeWins}
                            awayValue={aflEnrichment.h2h.awayWins}
                            homeLabel=""
                            awayLabel=""
                          />
                        )}
                      </div>
                      {/* Avg score */}
                      <div className="flex justify-between">
                        <span className="font-mono text-xs text-muted-foreground" data-testid="afl-h2h-away-avg">{aflEnrichment.h2h.awayAvgScore} pts avg</span>
                        <span className="font-mono text-[10px] text-muted-foreground tracking-widest">AVG SCORE</span>
                        <span className="font-mono text-xs text-muted-foreground" data-testid="afl-h2h-home-avg">{aflEnrichment.h2h.homeAvgScore} pts avg</span>
                      </div>
                    </div>
                  </div>
                )}

              </CardContent>
            </Card>
          );
        })()}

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

              {/* Player Prop Signals — NBA only */}
              {playerPropsData?.hasData && playerPropsData.activeSignals.length > 0 && (
                <div data-testid="player-prop-signals">
                  <div className="font-mono text-[10px] text-muted-foreground mb-2 tracking-widest flex items-center gap-1.5">
                    <Zap className="w-3 h-3" />
                    PLAYER PROP SIGNALS
                  </div>
                  <div className="space-y-1.5">
                    {playerPropsData.activeSignals.map((signal, i) => {
                      const isHot = signal.patternType === 'hot' || signal.patternType === 'home_boost' || signal.patternType === 'away_boost' || signal.patternType === 'btb_boost';
                      const isCold = signal.patternType === 'cold' || signal.patternType === 'home_decline' || signal.patternType === 'away_decline' || signal.patternType === 'btb_decline';
                      const Icon = isHot ? Flame : isCold ? Wind : Activity;
                      const signalColor = isHot ? 'text-orange-500' : isCold ? 'text-blue-400' : 'text-muted-foreground';
                      const pctAbs = Math.abs(signal.pctChange * 100);
                      const statLabel = signal.statType === 'points' ? 'PTS' : signal.statType === 'rebounds' ? 'REB' : signal.statType === 'assists' ? 'AST' : 'TPM';
                      return (
                        <div
                          key={`${signal.playerName}-${i}`}
                          className="flex items-center gap-2 p-2 border border-border"
                          data-testid={`prop-signal-${i}`}
                        >
                          <Icon className={`w-3 h-3 shrink-0 ${signalColor}`} />
                          <div className="flex-1 min-w-0">
                            <span className="font-mono font-bold text-xs">{signal.playerName}</span>
                            <span className="font-mono text-xs text-muted-foreground ml-1.5">{signal.patternLabel}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-[10px] text-muted-foreground">{statLabel}</span>
                            <span className={`font-mono text-xs font-bold ${signalColor}`}>
                              {signal.contextAvg.toFixed(1)}
                              <span className="text-muted-foreground font-normal text-[10px] ml-0.5">
                                ({isHot ? '+' : '-'}{pctAbs.toFixed(0)}%)
                              </span>
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="font-mono text-[10px] text-muted-foreground mt-1.5">
                    {playerPropsData.activeSignals.length} active signal{playerPropsData.activeSignals.length !== 1 ? 's' : ''} · season avg → context avg · factored into The Machine's verdict
                  </p>
                </div>
              )}

              {/* Prop Tip — NBA only */}
              {propTip && match.league === 'NBA' && (
                <div className="border border-border p-3" data-testid="prop-tip-section">
                  <div className="font-mono text-[10px] text-muted-foreground mb-2 tracking-widest">
                    {propTip.result ? 'PROP TIP RESULT' : 'PROP TIP'}
                  </div>
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold" data-testid="prop-tip-player">{propTip.playerName}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {propTip.pick} {propTip.line} {propTip.market === 'points' ? 'PTS' : propTip.market === 'rebounds' ? 'REB' : propTip.market === 'assists' ? 'AST' : '3PM'}
                      </span>
                      {propTip.result && propTip.actualValue !== null && (
                        <span className="font-mono text-xs text-muted-foreground" data-testid="prop-tip-actual">
                          → actual: <span className="font-bold text-foreground">{propTip.actualValue}</span>
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {!propTip.result && (
                        <span className="font-mono text-[10px] text-muted-foreground" data-testid="prop-tip-pending">pending result</span>
                      )}
                      {propTip.result === 'WIN' && (
                        <span className="font-mono text-xs font-bold text-green-500" data-testid="prop-tip-result-win">WIN</span>
                      )}
                      {propTip.result === 'LOSS' && (
                        <span className="font-mono text-xs font-bold text-red-500" data-testid="prop-tip-result-loss">LOSS</span>
                      )}
                      {propTip.result === 'PUSH' && (
                        <span className="font-mono text-xs font-bold text-muted-foreground" data-testid="prop-tip-result-push">PUSH</span>
                      )}
                    </div>
                  </div>
                  {propTip.rationale && (
                    <p className="font-mono text-[10px] text-muted-foreground mt-1.5 leading-relaxed" data-testid="prop-tip-rationale">
                      {propTip.rationale}
                    </p>
                  )}
                </div>
              )}

              {/* Machine accuracy per team */}
              {(comparison.home.machineAccuracy || comparison.away.machineAccuracy) && (
                <div>
                  <div className="font-mono text-[10px] text-muted-foreground mb-2 tracking-widest">MACHINE ACCURACY</div>
                  <div className="flex gap-4 flex-wrap">
                    {comparison.home.machineAccuracy && (
                      <div data-testid="stat-home-machine-accuracy">
                        <span className="font-mono text-xs text-muted-foreground">{match.homeTeam}: </span>
                        <span className={`font-mono text-xs font-bold ${accuracyColor(comparison.home.machineAccuracy.pct)}`}>
                          {comparison.home.machineAccuracy.pct}%
                        </span>
                        <span className="font-mono text-xs text-muted-foreground"> ({comparison.home.machineAccuracy.correct}/{comparison.home.machineAccuracy.total})</span>
                      </div>
                    )}
                    {comparison.away.machineAccuracy && (
                      <div data-testid="stat-away-machine-accuracy">
                        <span className="font-mono text-xs text-muted-foreground">{match.awayTeam}: </span>
                        <span className={`font-mono text-xs font-bold ${accuracyColor(comparison.away.machineAccuracy.pct)}`}>
                          {comparison.away.machineAccuracy.pct}%
                        </span>
                        <span className="font-mono text-xs text-muted-foreground"> ({comparison.away.machineAccuracy.correct}/{comparison.away.machineAccuracy.total})</span>
                      </div>
                    )}
                  </div>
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

      </div>
    </div>
  );
}
