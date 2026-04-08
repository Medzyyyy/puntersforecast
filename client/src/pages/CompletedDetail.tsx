import { useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";
import { ArrowLeft, Check, X, ChevronDown, ChevronUp, TrendingUp, Target, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";
import { format } from "date-fns";
import { FormattedAnalysis } from "@/lib/formatAnalysis";
import { useTheme } from "@/contexts/ThemeContext";
import { getTeamColor } from "@/lib/teamColors";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface SpreadPrediction {
  id: string;
  matchId: string;
  league: string;
  predictedHomeScore: number;
  predictedAwayScore: number;
  predictedSpread: number;
  predictedTotal: number;
  spreadConfidence: number;
  totalConfidence: number;
  marketTotalLine: number | null;
  marketSpreadLine: number | null;
  aiTotalPick: string | null;
  actualHomeScore: number | null;
  actualAwayScore: number | null;
  spreadResult: string | null;
  totalResult: string | null;
  spreadError: number | null;
  totalError: number | null;
}

interface CompletedDetailData {
  match: {
    id: string;
    homeTeam: string;
    awayTeam: string;
    league: string;
    sport: string;
    startTime: string;
    status: string;
    scoreHome: number;
    scoreAway: number;
    officialResult: string;
  };
  prediction: {
    machinePick: string;
    confidencePct: number;
    rationaleBullets: string[];
    fullAnalysis: string | null;
    sources: Array<{ title: string; url: string; kind: string; capturedAt: string }>;
    analysisAt: string;
    modelVersion: string;
    contentHash: string;
  };
  grading: {
    isMachineCorrect: boolean;
    postMortemAnalysis: string | null;
  } | null;
  propTip: {
    playerName: string;
    market: string;
    line: number;
    pick: string;
    odds: number | null;
    confidence: number | null;
    rationale: string | null;
    playerRecentAvg: number | null;
    result: string | null;
    actualValue: number | null;
  } | null;
  userResult?: {
    choice: string;
    wasCorrect: boolean;
    starsDelta: number;
    newStreak: number;
    streakProgress: string;
  };
  isGold: boolean;
  teamBackingStats?: {
    teamName: string;
    total: number;
    correct: number;
    pct: number;
  } | null;
  aflTableStats?: {
    quarters: { home: (number | null)[]; away: (number | null)[] };
    homeTopPerformers: Array<{ name: string; disposals: number; goals: number; tackles: number }>;
    awayTopPerformers: Array<{ name: string; disposals: number; goals: number; tackles: number }>;
  } | null;
}

interface PlayerStat {
  playerName: string;
  position: string | null;
  isStarter: boolean;
  minutes: string;
  points: number;
  rebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fouls: number;
  fieldGoalsMade: number;
  fieldGoalsAttempted: number;
  threePointersMade: number;
  threePointersAttempted: number;
  freeThrowsMade: number;
  freeThrowsAttempted: number;
  plusMinus: number;
}

interface H2HData {
  teamAName: string;
  teamBName: string;
  teamAWins: number;
  teamBWins: number;
  draws: number;
  total: number;
  recentMatches: Array<{
    date: string;
    teamAScore: number;
    teamBScore: number;
    winner: 'A' | 'B' | 'DRAW';
    league: string;
  }>;
}

interface PlayerStatsData {
  match: {
    id: string;
    homeTeamName: string;
    awayTeamName: string;
    sport: string;
    league: string;
  };
  homePlayerStats: PlayerStat[];
  awayPlayerStats: PlayerStat[];
}

function BoxScore({ teamName, playerStats }: { teamName: string; playerStats: PlayerStat[] }) {
  if (!playerStats || playerStats.length === 0) {
    return null;
  }

  const calculateFGPct = (made: number, attempted: number) => {
    if (attempted === 0) return '0.0';
    return ((made / attempted) * 100).toFixed(1);
  };

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-mono font-bold" data-testid={`text-team-${teamName}`}>
        {teamName}
      </h3>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-border">
              <TableHead className="font-mono text-xs">PLAYER</TableHead>
              <TableHead className="font-mono text-xs text-center">MIN</TableHead>
              <TableHead className="font-mono text-xs text-center">PTS</TableHead>
              <TableHead className="font-mono text-xs text-center">REB</TableHead>
              <TableHead className="font-mono text-xs text-center">AST</TableHead>
              <TableHead className="font-mono text-xs text-center">FG</TableHead>
              <TableHead className="font-mono text-xs text-center">3PT</TableHead>
              <TableHead className="font-mono text-xs text-center">FT</TableHead>
              <TableHead className="font-mono text-xs text-center">+/-</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {playerStats.map((player, idx) => (
              <TableRow key={idx} className="border-border" data-testid={`row-player-${idx}`}>
                <TableCell className="font-mono text-xs">
                  <div className="flex items-center gap-2">
                    {player.position && (
                      <span className="text-muted-foreground">{player.position}</span>
                    )}
                    <span className={player.isStarter ? 'font-semibold' : ''}>
                      {player.playerName}
                    </span>
                  </div>
                </TableCell>
                <TableCell className="font-mono text-xs text-center">{player.minutes}</TableCell>
                <TableCell className="font-mono text-xs text-center font-semibold">
                  {player.points}
                </TableCell>
                <TableCell className="font-mono text-xs text-center">{player.rebounds}</TableCell>
                <TableCell className="font-mono text-xs text-center">{player.assists}</TableCell>
                <TableCell className="font-mono text-xs text-center text-muted-foreground">
                  {player.fieldGoalsMade}-{player.fieldGoalsAttempted}
                  <span className="ml-1">
                    ({calculateFGPct(player.fieldGoalsMade, player.fieldGoalsAttempted)}%)
                  </span>
                </TableCell>
                <TableCell className="font-mono text-xs text-center text-muted-foreground">
                  {player.threePointersMade}-{player.threePointersAttempted}
                </TableCell>
                <TableCell className="font-mono text-xs text-center text-muted-foreground">
                  {player.freeThrowsMade}-{player.freeThrowsAttempted}
                </TableCell>
                <TableCell className="font-mono text-xs text-center">
                  {player.plusMinus > 0 ? '+' : ''}{player.plusMinus}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <div className="font-mono font-bold text-sm text-foreground">{children}</div>
  );
}

function SectionDivider() {
  return <div className="border-t border-border" />;
}

export default function CompletedDetail() {
  const [, params] = useRoute("/completed/:id");
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(true);
  const [fullAnalysisExpanded, setFullAnalysisExpanded] = useState(false);
  const [postMortemExpanded, setPostMortemExpanded] = useState(true);

  const { data, isLoading, isError, error, refetch } = useQuery<CompletedDetailData>({
    queryKey: ["/api/completed", params?.id, "recap"],
    enabled: !!params?.id,
  });

  const { data: playerStatsData, isLoading: isLoadingStats } = useQuery<PlayerStatsData>({
    queryKey: ["/api/matches", params?.id, "player-stats"],
    enabled: !!params?.id && data?.match?.sport?.toLowerCase() === 'basketball',
  });

  const { data: spreadPred } = useQuery<SpreadPrediction | null>({
    queryKey: ["/api/spread-predictions/match", params?.id],
    queryFn: async () => {
      const res = await fetch(`/api/spread-predictions/match/${params?.id}`);
      if (!res.ok) return null;
      return res.json();
    },
    enabled: !!params?.id,
    retry: false,
  });

  const awayTeam = data?.match?.awayTeam ?? '';
  const homeTeam = data?.match?.homeTeam ?? '';
  const { data: h2hData } = useQuery<H2HData>({
    queryKey: [`/api/analytics/h2h?teamA=${encodeURIComponent(awayTeam)}&teamB=${encodeURIComponent(homeTeam)}`],
    enabled: !!awayTeam && !!homeTeam,
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-muted-foreground font-mono">Loading...</div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-4">
        <div className="text-destructive font-mono">
          Failed to load match details
        </div>
        <div className="text-sm text-muted-foreground font-mono">
          {error instanceof Error ? error.message : "An unexpected error occurred"}
        </div>
        <Button
          onClick={() => refetch()}
          variant="outline"
          data-testid="button-retry"
        >
          Retry
        </Button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-muted-foreground font-mono">Match not found</div>
      </div>
    );
  }

  const { match, prediction, grading, propTip, userResult, isGold } = data;
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const homeColor = getTeamColor(match.homeTeam, isDark);
  const awayColor = getTeamColor(match.awayTeam, isDark);

  const scoreMargin =
    match.scoreAway != null && match.scoreHome != null
      ? Math.abs(match.scoreAway - match.scoreHome)
      : null;

  const winnerName =
    match.scoreAway != null && match.scoreHome != null
      ? match.scoreAway > match.scoreHome
        ? match.awayTeam
        : match.scoreHome > match.scoreAway
        ? match.homeTeam
        : null
      : null;

  const pickedTeamName =
    prediction
      ? prediction.machinePick === 'HOME'
        ? match.homeTeam
        : prediction.machinePick === 'AWAY'
        ? match.awayTeam
        : prediction.machinePick
      : null;

  const userPickedTeam =
    userResult && prediction && pickedTeamName
      ? userResult.choice === 'AGREE'
        ? pickedTeamName
        : prediction.machinePick === 'HOME'
        ? match.awayTeam
        : match.homeTeam
      : null;

  return (
    <div className="container mx-auto py-6 px-4 max-w-3xl space-y-4">
      <Link href="/completed">
        <Button
          variant="ghost"
          className="hover-elevate active-elevate-2"
          data-testid="button-back"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Completed
        </Button>
      </Link>
      <Card>
        <div className="px-6 pt-5 pb-0">
          {/* Meta row */}
          <div className="flex items-center gap-2 flex-wrap mb-5">
            <Badge data-testid="badge-status">{match.status}</Badge>
            {isGold && (
              <Badge className="bg-rank-oracle text-black">GOLD</Badge>
            )}
            <span className="font-mono text-xs text-muted-foreground uppercase tracking-wider">
              {match.league}
            </span>
            <span className="font-mono text-xs text-muted-foreground ml-auto">
              {match.startTime
                ? format(new Date(match.startTime), 'MMM d, yyyy')
                : ''}
            </span>
          </div>

          {/* Score row */}
          <div className="flex items-stretch justify-center gap-4 mb-5" data-testid="section-score-hero">
            <div className="text-center flex-1">
              <div
                className="font-mono font-black tabular-nums leading-none"
                style={{ fontSize: 'clamp(2.5rem, 10vw, 5rem)', color: awayColor }}
                data-testid="text-score-away"
              >
                {match.scoreAway ?? '–'}
              </div>
              <div className="font-mono text-sm text-muted-foreground mt-2 leading-tight">
                {match.awayTeam}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground/60 uppercase tracking-widest mt-0.5">
                AWAY
              </div>
            </div>

            <div className="flex flex-col items-center justify-center shrink-0 pt-1">
              <span className="font-mono text-xl text-muted-foreground/30">–</span>
              {winnerName && scoreMargin != null && (
                <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest mt-1">
                  by {scoreMargin}
                </span>
              )}
            </div>

            <div className="text-center flex-1">
              <div
                className="font-mono font-black tabular-nums leading-none"
                style={{ fontSize: 'clamp(2.5rem, 10vw, 5rem)', color: homeColor }}
                data-testid="text-score-home"
              >
                {match.scoreHome ?? '–'}
              </div>
              <div className="font-mono text-sm text-muted-foreground mt-2 leading-tight">
                {match.homeTeam}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground/60 uppercase tracking-widest mt-0.5">
                HOME
              </div>
            </div>
          </div>

          {/* Machine verdict */}
          {prediction && grading && (
            <div
              className={`flex items-center gap-4 px-4 py-3 mb-0 border-t border-border ${
                grading.isMachineCorrect
                  ? 'bg-green-500/5'
                  : 'bg-destructive/5'
              }`}
              data-testid="section-machine-verdict"
            >
              <div
                className={`flex items-center justify-center rounded-full shrink-0 ${
                  grading.isMachineCorrect
                    ? 'bg-green-500/20 text-green-500'
                    : 'bg-destructive/20 text-destructive'
                }`}
                style={{ width: 40, height: 40 }}
              >
                {grading.isMachineCorrect ? (
                  <Check className="h-5 w-5" strokeWidth={3} />
                ) : (
                  <X className="h-5 w-5" strokeWidth={3} />
                )}
              </div>
              <div className="min-w-0">
                <div
                  className={`font-mono font-black text-base leading-none ${
                    grading.isMachineCorrect ? 'text-green-500' : 'text-destructive'
                  }`}
                >
                  {grading.isMachineCorrect ? 'MACHINE CORRECT' : 'MACHINE WRONG'}
                </div>
                <div className="font-mono text-xs text-muted-foreground mt-1">
                  Backed{' '}
                  <span className="text-foreground font-semibold">{pickedTeamName}</span>
                  {' '}at{' '}
                  <span className="text-foreground font-semibold">{prediction.confidencePct}%</span>
                  {' '}confidence
                </div>
              </div>
              {data.teamBackingStats && data.teamBackingStats.total > 0 && (
                <div
                  className="font-mono text-[10px] text-muted-foreground ml-auto text-right shrink-0"
                  data-testid="text-team-backing-stats"
                >
                  Record on<br />
                  <span className="text-foreground font-semibold">
                    {data.teamBackingStats.correct}/{data.teamBackingStats.total}
                  </span>{' '}
                  ({data.teamBackingStats.pct}%)
                </div>
              )}
            </div>
          )}

          {!prediction && (
            <div className="px-0 py-3 font-mono text-sm text-muted-foreground border-t border-border mb-0">
              No prediction available for this match
            </div>
          )}
        </div>
        <div className="px-6 py-4 flex flex-wrap gap-2 border-t border-border" data-testid="section-tldr-chips">
          {/* LIVE indicator */}
          {match.status === 'LIVE' && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 border border-green-500/30 bg-green-500/10 rounded-md">
              <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse inline-block" />
              <span className="font-mono text-xs text-green-500">LIVE</span>
            </div>
          )}

          {/* Margin chip */}
          {scoreMargin != null && winnerName && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-muted/40 border border-border rounded-md">
              <TrendingUp className="h-3 w-3 text-muted-foreground shrink-0" />
              <span className="font-mono text-xs text-foreground font-semibold">
                {winnerName.split(' ').slice(-1)[0]} +{scoreMargin}
              </span>
            </div>
          )}

          {/* Machine confidence chip */}
          {prediction && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-muted/40 border border-border rounded-md">
              <Target className="h-3 w-3 text-muted-foreground shrink-0" />
              <span className="font-mono text-xs text-muted-foreground">confidence</span>
              <span className="font-mono text-xs text-foreground font-semibold">{prediction.confidencePct}%</span>
            </div>
          )}

          {/* Prop result chip */}
          {propTip && propTip.result && (
            <div
              className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-md ${
                propTip.result === 'WON'
                  ? 'bg-green-500/10 border-green-500/30'
                  : 'bg-destructive/10 border-destructive/30'
              }`}
              data-testid="badge-prop-summary-result"
            >
              <Zap className="h-3 w-3 text-muted-foreground shrink-0" />
              <span className="font-mono text-xs text-muted-foreground">{propTip.playerName.split(' ').slice(-1)[0]}</span>
              <span className={`font-mono text-xs font-bold ${propTip.result === 'WON' ? 'text-green-500' : 'text-destructive'}`}>
                {propTip.result === 'WON' ? 'HIT' : 'MISS'}
              </span>
            </div>
          )}

          {/* Spread result chip */}
          {spreadPred?.spreadResult && (
            <div
              className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-md ${
                spreadPred.spreadResult === 'WON'
                  ? 'bg-green-500/10 border-green-500/30'
                  : spreadPred.spreadResult === 'PUSH'
                  ? 'bg-yellow-500/10 border-yellow-500/30'
                  : 'bg-destructive/10 border-destructive/30'
              }`}
              data-testid="badge-score-summary-result"
            >
              <span className="font-mono text-xs text-muted-foreground">spread</span>
              <span className={`font-mono text-xs font-bold ${
                spreadPred.spreadResult === 'WON' ? 'text-green-500' :
                spreadPred.spreadResult === 'PUSH' ? 'text-yellow-500' :
                'text-destructive'
              }`}>
                {spreadPred.spreadResult === 'WON' ? 'ON TARGET' : spreadPred.spreadResult === 'PUSH' ? 'PUSH' : 'OFF TARGET'}
              </span>
            </div>
          )}

          {/* User result chip */}
          {userResult && (
            <div
              className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-md ${
                userResult.wasCorrect
                  ? 'bg-green-500/10 border-green-500/30'
                  : 'bg-destructive/10 border-destructive/30'
              }`}
              data-testid="chip-user-result"
            >
              {userResult.wasCorrect
                ? <Check className="h-3 w-3 text-green-500 shrink-0" strokeWidth={3} />
                : <X className="h-3 w-3 text-destructive shrink-0" strokeWidth={3} />
              }
              <span className="font-mono text-xs text-muted-foreground">you</span>
              <span className={`font-mono text-xs font-bold ${userResult.wasCorrect ? 'text-green-500' : 'text-destructive'}`}>
                {userResult.wasCorrect ? 'CORRECT' : 'WRONG'}
              </span>
              {userResult.starsDelta > 0 && (
                <span className="font-mono text-xs text-muted-foreground">+{userResult.starsDelta}</span>
              )}
            </div>
          )}
        </div>
      </Card>
      {grading && !grading.isMachineCorrect && (
        <Card>
          <CardContent className="pt-5">
            <div
              className="rounded-md border border-destructive/30 bg-destructive/5 p-4"
              data-testid="text-post-mortem"
            >
              <div className="flex items-center gap-2 mb-3">
                <X className="h-4 w-4 text-destructive shrink-0" strokeWidth={2.5} />
                <span className="font-mono font-bold text-sm text-destructive">
                  WHY THE MACHINE MISSED
                </span>
              </div>
              {grading.postMortemAnalysis ? (() => {
                const LIMIT = 500;
                const full = grading.postMortemAnalysis;
                const hasMore = full.length > LIMIT;
                const lead = hasMore
                  ? full.slice(0, full.lastIndexOf(' ', LIMIT)) + '…'
                  : full;
                return (
                  <>
                    <FormattedAnalysis
                      text={postMortemExpanded ? full : lead}
                      className="text-sm font-mono text-muted-foreground leading-relaxed"
                    />
                    {hasMore && (
                      <button
                        onClick={() => setPostMortemExpanded(v => !v)}
                        className="mt-3 flex items-center gap-1 font-mono text-[10px] tracking-widest text-muted-foreground hover-elevate active-elevate-2"
                        data-testid="button-toggle-post-mortem"
                      >
                        {postMortemExpanded ? (
                          <>COLLAPSE <ChevronUp className="h-3 w-3" /></>
                        ) : (
                          <>READ MORE <ChevronDown className="h-3 w-3" /></>
                        )}
                      </button>
                    )}
                  </>
                );
              })() : (
                <div className="text-sm font-mono text-muted-foreground">
                  Post-mortem analysis is being generated. Check back soon.
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}
      {userResult && (
        <Card>
          <CardContent className="pt-5 space-y-3">
            <SectionHeading>Your Pick</SectionHeading>
            <SectionDivider />
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="space-y-1">
                <div className="font-mono text-sm text-muted-foreground">
                  You backed{' '}
                  <span className="text-foreground font-bold">{userPickedTeam ?? (userResult.choice === 'AGREE' ? 'Machine pick' : 'Other side')}</span>
                </div>
                <div className="font-mono text-xs text-muted-foreground">
                  {userResult.choice === 'AGREE' ? 'Agreed' : 'Disagreed'} with the Machine
                  {userResult.starsDelta > 0 ? ` · +${userResult.starsDelta} star` : ''}
                  {' · '}Streak: {userResult.streakProgress}
                </div>
                {isGold && userResult.wasCorrect && (
                  <div className="font-mono text-xs text-rank-oracle">
                    Gold bonus was active on this match.
                  </div>
                )}
              </div>
              <div
                className={`flex items-center gap-2 px-4 py-2 rounded-md border ${
                  userResult.wasCorrect
                    ? 'bg-green-500/10 border-green-500/30'
                    : 'bg-destructive/10 border-destructive/30'
                }`}
              >
                {userResult.wasCorrect
                  ? <Check className="h-4 w-4 text-green-500" strokeWidth={3} />
                  : <X className="h-4 w-4 text-destructive" strokeWidth={3} />
                }
                <span className={`font-mono font-bold text-sm ${userResult.wasCorrect ? 'text-green-500' : 'text-destructive'}`}>
                  {userResult.wasCorrect ? 'CORRECT' : 'WRONG'}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
      {spreadPred && (
        <Card>
          <CardContent className="pt-5 space-y-4" data-testid="section-score-projection">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <SectionHeading>Score Projection</SectionHeading>
              <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                accuracy tracking
              </span>
            </div>
            <SectionDivider />

            {(() => {
              const actualAway = spreadPred.actualAwayScore ?? match.scoreAway;
              const actualHome = spreadPred.actualHomeScore ?? match.scoreHome;
              const hasActual = actualAway != null && actualHome != null;
              const spreadResultColor =
                spreadPred.spreadResult === 'WON'
                  ? 'text-green-400'
                  : spreadPred.spreadResult === 'LOST'
                  ? 'text-destructive'
                  : 'text-foreground';

              const predMarginAbs = Math.abs(spreadPred.predictedSpread);
              const predFavored =
                spreadPred.predictedSpread < 0 ? match.homeTeam : match.awayTeam;

              const actualDiff =
                hasActual ? (actualAway as number) - (actualHome as number) : null;
              const actualFavored =
                actualDiff !== null
                  ? actualDiff < 0
                    ? match.homeTeam
                    : match.awayTeam
                  : null;
              const actualMargin =
                actualDiff !== null ? Math.abs(actualDiff) : null;

              const marginDelta =
                hasActual && actualDiff !== null
                  ? Math.abs(predMarginAbs - Math.abs(actualDiff))
                  : null;

              return (
                <div className="space-y-4">
                  {/* Scores side by side */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <div className="font-mono text-[10px] text-muted-foreground tracking-widest uppercase mb-2">
                        Projected
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono font-black text-3xl tabular-nums leading-none text-foreground">
                          {spreadPred.predictedAwayScore.toFixed(0)}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground">{match.awayTeam}</span>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono font-black text-3xl tabular-nums leading-none text-foreground">
                          {spreadPred.predictedHomeScore.toFixed(0)}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground">{match.homeTeam}</span>
                      </div>
                    </div>

                    {hasActual && (
                      <div className="space-y-1">
                        <div className="font-mono text-[10px] text-muted-foreground tracking-widest uppercase mb-2">
                          Actual
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span className={`font-mono font-black text-3xl tabular-nums leading-none ${spreadResultColor}`}>
                            {actualAway}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground">{match.awayTeam}</span>
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span className={`font-mono font-black text-3xl tabular-nums leading-none ${spreadResultColor}`}>
                            {actualHome}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground">{match.homeTeam}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Margin + delta pill row */}
                  <div className="flex items-center justify-between flex-wrap gap-3">
                    <div className="font-mono text-xs text-muted-foreground space-y-1">
                      <div>
                        Pred margin:{' '}
                        <span className="text-foreground">
                          {predFavored} -{predMarginAbs.toFixed(1)}
                        </span>
                      </div>
                      {actualFavored && actualMargin != null && (
                        <div>
                          Actual margin:{' '}
                          <span className="text-foreground">
                            {actualFavored} -{actualMargin}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Margin accuracy delta pill */}
                      {marginDelta != null && (
                        <div className="px-2 py-1 bg-muted/50 border border-border rounded-md font-mono text-[10px] text-muted-foreground">
                          off by{' '}
                          <span className="text-foreground font-semibold">
                            {marginDelta.toFixed(1)} pts
                          </span>
                        </div>
                      )}

                      {spreadPred.marketSpreadLine !== null && spreadPred.spreadResult ? (
                        <Badge
                          className={
                            spreadPred.spreadResult === 'WON'
                              ? 'bg-green-500/20 text-green-400 border-green-500/30'
                              : spreadPred.spreadResult === 'PUSH'
                              ? 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30'
                              : 'bg-destructive/20 text-destructive border-destructive/30'
                          }
                          data-testid="badge-spread-result"
                        >
                          {spreadPred.spreadResult === 'WON'
                            ? 'ON TARGET'
                            : spreadPred.spreadResult === 'PUSH'
                            ? 'PUSH'
                            : 'OFF TARGET'}
                        </Badge>
                      ) : spreadPred.marketSpreadLine === null ? (
                        <span
                          className="font-mono text-[10px] text-muted-foreground"
                          data-testid="badge-spread-result"
                        >
                          projection only
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* O/U row */}
                  {(spreadPred.aiTotalPick || spreadPred.marketTotalLine !== null) && (
                    <div className="flex items-center justify-between flex-wrap gap-2 pt-1 border-t border-border">
                      <div className="font-mono text-xs text-muted-foreground">
                        {spreadPred.aiTotalPick && spreadPred.marketTotalLine !== null ? (
                          <>
                            O/U Pick:{' '}
                            <span className="text-foreground font-semibold">{spreadPred.aiTotalPick}</span>
                            {' '}{spreadPred.marketTotalLine.toFixed(1)}
                          </>
                        ) : (
                          <>
                            Projected Total:{' '}
                            <span className="text-foreground">{spreadPred.predictedTotal.toFixed(0)} pts</span>
                          </>
                        )}
                        {hasActual && (() => {
                          const actualTotal = (actualAway as number) + (actualHome as number);
                          return (
                            <span className="ml-2 text-foreground">
                              · Actual {actualTotal}
                              {spreadPred.marketTotalLine !== null && (
                                <> · Line {spreadPred.marketTotalLine.toFixed(1)}</>
                              )}
                            </span>
                          );
                        })()}
                      </div>
                      {spreadPred.marketTotalLine !== null && spreadPred.totalResult ? (
                        <Badge
                          className={
                            spreadPred.totalResult === 'OVER_WON' || spreadPred.totalResult === 'UNDER_WON'
                              ? 'bg-green-500/20 text-green-400 border-green-500/30'
                              : spreadPred.totalResult === 'PUSH'
                              ? 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30'
                              : 'bg-destructive/20 text-destructive border-destructive/30'
                          }
                          data-testid="badge-total-result"
                        >
                          {spreadPred.totalResult === 'OVER_WON' || spreadPred.totalResult === 'UNDER_WON'
                            ? 'ON TARGET'
                            : spreadPred.totalResult === 'PUSH'
                            ? 'PUSH'
                            : 'OFF TARGET'}
                        </Badge>
                      ) : spreadPred.marketTotalLine === null ? (
                        <span className="font-mono text-[10px] text-muted-foreground" data-testid="badge-total-result">
                          projection only
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })()}
          </CardContent>
        </Card>
      )}
      {propTip && (
        <Card>
          <CardContent className="pt-5 space-y-4" data-testid="section-player-prop">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <SectionHeading>Player Prop</SectionHeading>
              {propTip.result && (
                <Badge
                  className={
                    propTip.result === 'WON'
                      ? 'bg-green-500/20 text-green-400 border-green-500/30'
                      : propTip.result === 'LOST'
                      ? 'bg-destructive/20 text-destructive border-destructive/30'
                      : 'bg-muted text-muted-foreground'
                  }
                  data-testid="badge-prop-result"
                >
                  {propTip.result === 'WON' ? 'HIT' : propTip.result === 'LOST' ? 'MISS' : propTip.result}
                </Badge>
              )}
            </div>
            <SectionDivider />

            <div className="space-y-2">
              <div className="font-mono text-[10px] text-muted-foreground tracking-widest uppercase">
                {propTip.market}
              </div>
              <div className="font-mono text-base font-semibold text-foreground">
                {propTip.playerName}
              </div>
              <div className="flex items-baseline gap-4 flex-wrap">
                <div className="flex items-baseline gap-2">
                  <span
                    className={`font-mono font-black tabular-nums leading-none ${
                      propTip.pick === 'OVER'
                        ? 'text-sky-400'
                        : propTip.pick === 'UNDER'
                        ? 'text-amber-400'
                        : 'text-foreground'
                    }`}
                    style={{ fontSize: '2.25rem' }}
                  >
                    {propTip.pick}
                  </span>
                  <span className="font-mono font-black tabular-nums text-foreground" style={{ fontSize: '2.25rem' }}>
                    {propTip.line}
                  </span>
                </div>
                {propTip.actualValue !== null && (
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-mono text-[10px] text-muted-foreground tracking-widest uppercase">actual</span>
                    <span
                      className={`font-mono font-black tabular-nums leading-none ${
                        propTip.result === 'WON'
                          ? 'text-green-400'
                          : propTip.result === 'LOST'
                          ? 'text-destructive'
                          : 'text-foreground'
                      }`}
                      style={{ fontSize: '2.25rem' }}
                    >
                      {propTip.actualValue}
                    </span>
                  </div>
                )}
              </div>
              {propTip.playerRecentAvg !== null && (
                <div className="font-mono text-xs text-muted-foreground">
                  Recent avg: {propTip.playerRecentAvg}
                </div>
              )}
            </div>

            {(propTip.confidence !== null || propTip.rationale) && (
              <div className="space-y-1 pt-1 border-t border-border">
                {propTip.confidence !== null && (
                  <div className="font-mono text-xs text-muted-foreground">
                    Confidence: {propTip.confidence}%
                    {propTip.odds !== null && (
                      <span className="ml-2">· Odds: {propTip.odds > 0 ? '+' : ''}{propTip.odds}</span>
                    )}
                  </div>
                )}
                {propTip.rationale && (
                  <div className="font-mono text-xs text-muted-foreground leading-relaxed">
                    {propTip.rationale}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}
      {prediction && (
        <Card>
          <CardContent className="pt-5 space-y-4" data-testid="section-machine-analysis">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <SectionHeading>Machine's Analysis</SectionHeading>
              <div className="font-mono text-[10px] text-muted-foreground">
                {prediction.analysisAt && (
                  <>Captured {format(new Date(prediction.analysisAt), 'MMM d')} · </>
                )}
                Model {prediction.modelVersion ?? 'unknown'}
                {prediction.contentHash && prediction.contentHash.length >= 9
                  ? ` · ${prediction.contentHash.slice(0, 6)}…${prediction.contentHash.slice(-3)}`
                  : prediction.contentHash
                  ? ` · ${prediction.contentHash}`
                  : ''}
              </div>
            </div>
            <SectionDivider />

            <div data-testid="text-machine-analysis">
              {prediction.rationaleBullets && prediction.rationaleBullets.length > 0 ? (
                <div className="space-y-2">
                  {prediction.rationaleBullets.map((bullet, i) => (
                    <div key={i} className="flex items-start gap-3">
                      <span className="font-mono text-[10px] text-muted-foreground/60 pt-0.5 shrink-0 tabular-nums w-4 text-right">
                        {i + 1}.
                      </span>
                      <span className="text-sm font-mono text-muted-foreground leading-relaxed">
                        {bullet}
                      </span>
                    </div>
                  ))}

                  {prediction.fullAnalysis && (
                    <>
                      {fullAnalysisExpanded && (
                        <div className="mt-4 pt-4 border-t border-border">
                          <FormattedAnalysis
                            text={prediction.fullAnalysis}
                            className="text-sm font-mono text-muted-foreground leading-relaxed"
                          />
                        </div>
                      )}
                      <button
                        onClick={() => setFullAnalysisExpanded(v => !v)}
                        className="mt-3 flex items-center gap-1 font-mono text-[10px] tracking-widest text-muted-foreground hover-elevate active-elevate-2"
                        data-testid="button-toggle-full-analysis"
                      >
                        {fullAnalysisExpanded ? (
                          <>COLLAPSE <ChevronUp className="h-3 w-3" /></>
                        ) : (
                          <>FULL ANALYSIS <ChevronDown className="h-3 w-3" /></>
                        )}
                      </button>
                    </>
                  )}
                </div>
              ) : prediction.fullAnalysis ? (
                <FormattedAnalysis
                  text={prediction.fullAnalysis}
                  className="text-sm font-mono text-muted-foreground leading-relaxed"
                />
              ) : (
                <div className="text-sm font-mono text-muted-foreground">
                  Analysis data unavailable for this match.
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}
      {h2hData && h2hData.total > 0 && (
        <Card>
          <CardContent className="pt-5 space-y-4" data-testid="section-h2h">
            <SectionHeading>Head-to-Head History</SectionHeading>
            <SectionDivider />

            {/* Win record */}
            <div className="flex items-center justify-between">
              <div className="text-center min-w-[60px]">
                <div className="font-mono text-2xl font-black" style={{ color: awayColor }}>{h2hData.teamAWins}</div>
                <div className="font-mono text-[10px] text-muted-foreground uppercase">{match.awayTeam.split(' ').pop()}</div>
              </div>
              {h2hData.draws > 0 && (
                <div className="text-center min-w-[40px]">
                  <div className="font-mono text-2xl font-black text-muted-foreground">{h2hData.draws}</div>
                  <div className="font-mono text-[10px] text-muted-foreground">DRAW</div>
                </div>
              )}
              <div className="text-center min-w-[60px]">
                <div className="font-mono text-2xl font-black" style={{ color: homeColor }}>{h2hData.teamBWins}</div>
                <div className="font-mono text-[10px] text-muted-foreground uppercase">{match.homeTeam.split(' ').pop()}</div>
              </div>
            </div>

            {/* Recent meetings */}
            <div className="space-y-1">
              {h2hData.recentMatches.slice(0, 5).map((m, i) => {
                const aWon = m.winner === 'A';
                const bWon = m.winner === 'B';
                return (
                  <div
                    key={i}
                    className="flex items-center justify-between py-1 border-b border-border last:border-0"
                    data-testid={`h2h-match-${i}`}
                  >
                    <span className="font-mono text-xs text-muted-foreground w-16 shrink-0">
                      {format(new Date(m.date), 'MMM d')}
                    </span>
                    <span className="font-mono text-xs flex-1 text-center">
                      <span className={aWon ? 'font-bold' : 'text-muted-foreground'} style={aWon ? { color: awayColor } : undefined}>
                        {match.awayTeam.split(' ').pop()} {m.teamAScore}
                      </span>
                      <span className="text-muted-foreground"> – </span>
                      <span className={bWon ? 'font-bold' : 'text-muted-foreground'} style={bWon ? { color: homeColor } : undefined}>
                        {m.teamBScore} {match.homeTeam.split(' ').pop()}
                      </span>
                    </span>
                    <span className="font-mono text-xs font-bold w-20 text-right shrink-0" style={{ color: aWon ? awayColor : bWon ? homeColor : undefined }}>
                      {aWon ? match.awayTeam.split(' ').pop() : bWon ? match.homeTeam.split(' ').pop() : 'DRAW'}{m.winner !== 'DRAW' ? ' W' : ''}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="text-[10px] font-mono text-muted-foreground">
              Last {h2hData.total} meetings
            </div>
          </CardContent>
        </Card>
      )}
      {match.sport?.toLowerCase() === 'basketball' &&
        playerStatsData &&
        ((playerStatsData.homePlayerStats?.length ?? 0) > 0 ||
          (playerStatsData.awayPlayerStats?.length ?? 0) > 0) && (
          <Card>
            <CardContent className="pt-5 space-y-4">
              <button
                onClick={() => setStatsOpen(!statsOpen)}
                className="w-full flex items-center justify-between hover-elevate active-elevate-2"
                data-testid="button-toggle-stats"
              >
                <SectionHeading>Player Statistics</SectionHeading>
                {statsOpen ? (
                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                )}
              </button>
              <SectionDivider />

              {statsOpen && (
                <div className="space-y-6" data-testid="section-player-stats">
                  {isLoadingStats ? (
                    <div className="text-sm font-mono text-muted-foreground">
                      Loading player statistics...
                    </div>
                  ) : (
                    <>
                      {(playerStatsData.awayPlayerStats?.length ?? 0) > 0 && (
                        <BoxScore
                          teamName={playerStatsData.match?.awayTeamName ?? ''}
                          playerStats={playerStatsData.awayPlayerStats}
                        />
                      )}
                      {(playerStatsData.homePlayerStats?.length ?? 0) > 0 && (
                        <BoxScore
                          teamName={playerStatsData.match?.homeTeamName ?? ''}
                          playerStats={playerStatsData.homePlayerStats}
                        />
                      )}
                    </>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      {match.league === 'AFL' && !data.aflTableStats && (
        <Card data-testid="section-afl-stats-unavailable">
          <CardContent className="pt-5">
            <SectionHeading>AFL Match Stats</SectionHeading>
            <SectionDivider />
            <p className="font-mono text-xs text-muted-foreground mt-3">
              Quarter-by-quarter stats not yet available for this match.
            </p>
          </CardContent>
        </Card>
      )}
      {data.aflTableStats && match.league === 'AFL' && (
        <Card data-testid="section-afl-match-stats">
          <CardContent className="pt-5 space-y-4">
            <SectionHeading>AFL Match Stats</SectionHeading>
            <SectionDivider />

            {/* Quarter-by-quarter scoring grid */}
            {(data.aflTableStats.quarters.home.some(q => q !== null) ||
              data.aflTableStats.quarters.away.some(q => q !== null)) && (
              <div className="overflow-x-auto">
                <table className="w-full font-mono text-xs border-collapse" data-testid="table-quarters">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="text-left py-1 pr-3 text-muted-foreground font-normal">TEAM</th>
                      {['Q1', 'Q2', 'Q3', 'Q4'].map(q => (
                        <th key={q} className="text-center py-1 px-2 text-muted-foreground font-normal w-10">{q}</th>
                      ))}
                      <th className="text-center py-1 px-2 text-foreground font-bold w-14">FINAL</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-border/50">
                      <td className="py-1.5 pr-3 font-semibold" style={{ color: awayColor }}>{match.awayTeam}</td>
                      {data.aflTableStats.quarters.away.map((q, i) => (
                        <td key={i} className="text-center py-1.5 px-2 text-muted-foreground">
                          {q ?? '–'}
                        </td>
                      ))}
                      <td className="text-center py-1.5 px-2 font-bold text-foreground">
                        {match.scoreAway ?? '–'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 font-semibold" style={{ color: homeColor }}>{match.homeTeam}</td>
                      {data.aflTableStats.quarters.home.map((q, i) => (
                        <td key={i} className="text-center py-1.5 px-2 text-muted-foreground">
                          {q ?? '–'}
                        </td>
                      ))}
                      <td className="text-center py-1.5 px-2 font-bold text-foreground">
                        {match.scoreHome ?? '–'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {/* Top performers */}
            {(data.aflTableStats.homeTopPerformers.length > 0 ||
              data.aflTableStats.awayTopPerformers.length > 0) && (
              <div className="space-y-3">
                <div className="font-mono text-xs text-muted-foreground uppercase tracking-wider">Top Performers</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    { teamName: match.awayTeam, performers: data.aflTableStats.awayTopPerformers, teamColor: awayColor },
                    { teamName: match.homeTeam, performers: data.aflTableStats.homeTopPerformers, teamColor: homeColor },
                  ].map(({ teamName, performers, teamColor }) => performers.length > 0 && (
                    <div key={teamName} className="space-y-1.5">
                      <div className="font-mono text-xs font-semibold" style={{ color: teamColor }}>{teamName}</div>
                      {performers.map((p, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between gap-2 px-2 py-1.5 bg-muted/30 rounded-md"
                          data-testid={`row-afl-performer-${i}`}
                        >
                          <span className="font-mono text-xs text-foreground truncate">{p.name}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              <span className="text-foreground font-semibold">{p.disposals}</span> dis
                            </span>
                            <span className="font-mono text-[10px] text-muted-foreground">
                              <span className="text-foreground font-semibold">{p.goals}</span> gl
                            </span>
                            <span className="font-mono text-[10px] text-muted-foreground">
                              <span className="text-foreground font-semibold">{p.tackles}</span> tk
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {prediction && prediction.sources && prediction.sources.length > 0 && (
        <Card>
          <CardContent className="pt-5">
            <button
              onClick={() => setSourcesOpen(!sourcesOpen)}
              className="w-full flex items-center justify-between hover-elevate active-elevate-2"
              data-testid="button-toggle-sources"
            >
              <span className="font-mono text-xs text-muted-foreground">
                Sources ({prediction.sources.length})
              </span>
              {sourcesOpen ? (
                <ChevronUp className="h-4 w-4 text-muted-foreground" />
              ) : (
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              )}
            </button>

            {sourcesOpen && (
              <div className="mt-3 space-y-1 border-t border-border pt-3">
                {prediction.sources.map((source, i) => (
                  <div key={i} className="text-sm font-mono text-muted-foreground">
                    - {source.title} ({source.kind})
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
