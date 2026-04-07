import { useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";
import { ArrowLeft, ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { format } from "date-fns";
import { FormattedAnalysis } from "@/lib/formatAnalysis";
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

export default function CompletedDetail() {
  const [, params] = useRoute("/completed/:id");
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [fullAnalysisExpanded, setFullAnalysisExpanded] = useState(false);
  const [postMortemExpanded, setPostMortemExpanded] = useState(false);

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

  return (
    <div className="container mx-auto py-8 px-4 max-w-3xl">
      <Link href="/completed">
        <Button
          variant="ghost"
          className="mb-6 hover-elevate active-elevate-2"
          data-testid="button-back"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Completed
        </Button>
      </Link>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-3 mb-2">
            <Badge>{match.status}</Badge>
            {isGold && (
              <Badge className="bg-rank-oracle text-black">GOLD</Badge>
            )}
            <span className="text-sm text-muted-foreground uppercase">
              {match.league}
            </span>
          </div>

          <CardTitle className="text-2xl font-mono">
            {match.awayTeam} {match.scoreAway ?? "–"} – {match.scoreHome ?? "–"} {match.homeTeam}
            {match.officialResult && (
              <span className="block text-base font-normal text-muted-foreground mt-1">
                Result: {match.officialResult.replace(/_/g, " ")}
              </span>
            )}
          </CardTitle>

          <div className="text-sm text-muted-foreground">
            {match.startTime ? new Date(match.startTime).toLocaleString() : "Time unknown"}
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {match.status === "LIVE" && (
            <div className="flex items-center gap-2 p-3 border border-green-500/30 bg-green-500/10 text-green-500 font-mono text-sm">
              <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse inline-block" />
              Game is currently live — scores and results will update when it finishes
            </div>
          )}

          <div className="space-y-2">
            {prediction ? (
              <div className="space-y-1">
                <div className="font-mono">
                  The Machine picked: <span className="font-bold">
                    {prediction.machinePick === "HOME" ? match.homeTeam : prediction.machinePick === "AWAY" ? match.awayTeam : prediction.machinePick}
                  </span> (
                  {prediction.confidencePct}%)
                  {grading && (
                    <span
                      className={
                        grading.isMachineCorrect ? "text-green-500 ml-2" : "text-destructive ml-2"
                      }
                    >
                      {grading.isMachineCorrect ? "✓" : "✗"}
                    </span>
                  )}
                </div>
                {data.teamBackingStats && data.teamBackingStats.total > 0 && (
                  <div className="font-mono text-xs text-muted-foreground" data-testid="text-team-backing-stats">
                    Machine record backing {data.teamBackingStats.teamName}:{" "}
                    <span className="text-foreground">
                      {data.teamBackingStats.correct}/{data.teamBackingStats.total} ({data.teamBackingStats.pct}%)
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="font-mono text-muted-foreground">
                No prediction available for this match
              </div>
            )}

            {userResult && (
              <div className="p-4 border border-border space-y-1">
                <div className="font-mono">
                  Your result:{" "}
                  <span
                    className={
                      userResult.wasCorrect ? "text-green-500" : "text-destructive"
                    }
                  >
                    {userResult.wasCorrect ? "Correct" : "Incorrect"}
                  </span>
                </div>
                <div className="text-sm font-mono text-muted-foreground">
                  Stars: {userResult.starsDelta > 0 ? "+" : ""}
                  {userResult.starsDelta} | Streak: {userResult.streakProgress}
                </div>
                {isGold && userResult.wasCorrect && (
                  <div className="text-sm font-mono text-rank-oracle">
                    Gold bonus was active on this match.
                  </div>
                )}
              </div>
            )}
          </div>

          {(spreadPred || propTip) && (
            <div className="space-y-1.5">
              {spreadPred && (
                <div className="border border-border bg-muted/20 px-3 py-2 flex items-center justify-between gap-3 flex-wrap" data-testid="text-score-summary">
                  <div className="font-mono text-[10px] text-muted-foreground tracking-widest uppercase shrink-0">
                    Score Proj.
                  </div>
                  <div className="flex items-center gap-2 flex-wrap flex-1 justify-end">
                    <span className="font-mono text-sm">
                      <span className="text-muted-foreground text-xs">{match.awayTeam}</span>
                      {" "}<span className="font-bold tabular-nums text-foreground">{spreadPred.predictedAwayScore.toFixed(0)}</span>
                      <span className="text-muted-foreground mx-1.5">–</span>
                      <span className="font-bold tabular-nums text-foreground">{spreadPred.predictedHomeScore.toFixed(0)}</span>
                      {" "}<span className="text-muted-foreground text-xs">{match.homeTeam}</span>
                    </span>
                    {spreadPred.spreadResult ? (
                      <Badge
                        className={
                          spreadPred.spreadResult === "WON"
                            ? "bg-green-500/20 text-green-400 border-green-500/30"
                            : spreadPred.spreadResult === "PUSH"
                            ? "bg-yellow-500/20 text-yellow-400 border-yellow-500/30"
                            : "bg-muted text-muted-foreground"
                        }
                        data-testid="badge-score-summary-result"
                      >
                        {spreadPred.spreadResult === "WON" ? "ON TARGET" : spreadPred.spreadResult === "LOST" ? "OFF TARGET" : "PUSH"}
                      </Badge>
                    ) : (
                      <span className="font-mono text-[10px] text-muted-foreground">projection only</span>
                    )}
                  </div>
                </div>
              )}

              {propTip && (
                <div className="border border-border bg-muted/20 px-3 py-2 flex items-center justify-between gap-3 flex-wrap" data-testid="text-prop-summary">
                  <div className="font-mono text-[10px] text-muted-foreground tracking-widest uppercase shrink-0">
                    Prop
                  </div>
                  <div className="flex items-center gap-2 flex-wrap flex-1 justify-end">
                    <span className="font-mono text-sm">
                      <span className="font-semibold text-foreground">{propTip.playerName}</span>
                      <span className="text-muted-foreground mx-1.5">·</span>
                      <span className="font-semibold text-foreground">{propTip.pick} {propTip.line}</span>
                      <span className="text-muted-foreground ml-1.5 text-xs">{propTip.market}</span>
                    </span>
                    {propTip.result ? (
                      <Badge
                        className={
                          propTip.result === "WON"
                            ? "bg-green-500/20 text-green-400 border-green-500/30"
                            : propTip.result === "LOST"
                            ? "bg-destructive/20 text-destructive border-destructive/30"
                            : "bg-muted text-muted-foreground"
                        }
                        data-testid="badge-prop-summary-result"
                      >
                        {propTip.result === "WON" ? "HIT" : propTip.result === "LOST" ? "MISS" : propTip.result}
                      </Badge>
                    ) : null}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="border-t border-border">
            <button
              onClick={() => {
                if (showDetails) {
                  setFullAnalysisExpanded(false);
                  setPostMortemExpanded(false);
                }
                setShowDetails(v => !v);
              }}
              className="w-full flex items-center justify-between py-3 hover-elevate active-elevate-2"
              data-testid="button-toggle-details"
            >
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">
                {showDetails ? 'HIDE DETAILS' : 'SHOW DETAILS'}
              </span>
              {showDetails ? <ChevronUp className="h-3 w-3 text-muted-foreground" /> : <ChevronDown className="h-3 w-3 text-muted-foreground" />}
            </button>
          </div>

          {showDetails && <>

          {grading && !grading.isMachineCorrect && (
            <div className="border-t border-border pt-6">
              <div className="text-sm text-destructive mb-2 font-mono">
                Why The Machine Got This Wrong
              </div>
              <div className="border-t border-border my-2" />
              <div data-testid="text-post-mortem">
                {grading.postMortemAnalysis ? (() => {
                  const LIMIT = 350;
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
            </div>
          )}

          {propTip && (
            <div className="border-t border-border pt-6" data-testid="section-player-prop">
              <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                <div className="text-xs font-mono text-muted-foreground tracking-widest uppercase">
                  Player Prop
                </div>
                {propTip.result && (
                  <Badge
                    className={
                      propTip.result === "WON"
                        ? "bg-green-500/20 text-green-400 border-green-500/30"
                        : propTip.result === "LOST"
                        ? "bg-destructive/20 text-destructive border-destructive/30"
                        : "bg-muted text-muted-foreground"
                    }
                    data-testid="badge-prop-result"
                  >
                    {propTip.result === "WON" ? "HIT" : propTip.result === "LOST" ? "MISS" : propTip.result}
                  </Badge>
                )}
              </div>
              <div className="border border-border bg-muted/20 p-3 space-y-1">
                <div className="font-mono text-[10px] text-muted-foreground tracking-widest uppercase">
                  {propTip.market}
                </div>
                <div className="font-mono">
                  <span className="text-base font-bold text-foreground">{propTip.playerName}</span>
                </div>
                <div className="font-mono flex items-baseline gap-2 pt-0.5">
                  <span className="text-xl font-bold tabular-nums text-foreground">{propTip.pick}</span>
                  <span className="text-xl font-bold tabular-nums text-foreground">{propTip.line}</span>
                </div>
                {propTip.actualValue !== null && (
                  <div className="font-mono text-xs text-muted-foreground pt-1">
                    Actual:{" "}
                    <span className={
                      propTip.result === "WON" ? "text-green-400 font-semibold" :
                      propTip.result === "LOST" ? "text-destructive font-semibold" :
                      "text-foreground font-semibold"
                    }>
                      {propTip.actualValue}
                    </span>
                    {propTip.playerRecentAvg !== null && (
                      <span className="ml-2">(Recent avg: {propTip.playerRecentAvg})</span>
                    )}
                  </div>
                )}
              </div>
              <div className="space-y-1.5 mt-3">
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
            </div>
          )}

          {spreadPred && (
            <div className="border-t border-border pt-6" data-testid="section-score-projection">
              <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                <div className="text-xs font-mono text-muted-foreground tracking-widest uppercase">
                  Machine's Score Projection
                </div>
                <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                  Projection accuracy tracking
                </div>
              </div>
              <div className="border-t border-border my-2" />

              {(() => {
                const actualAway = spreadPred.actualAwayScore ?? match.scoreAway;
                const actualHome = spreadPred.actualHomeScore ?? match.scoreHome;
                const hasActual = actualAway != null && actualHome != null;
                const spreadResultColor = spreadPred.spreadResult === "WON"
                  ? "text-green-400"
                  : spreadPred.spreadResult === "LOST"
                  ? "text-destructive"
                  : "text-foreground";
                return (
                  <div className="space-y-3 mt-3">
                    <div className={`grid gap-2 ${hasActual ? "grid-cols-2" : "grid-cols-1"}`}>
                      <div className="border border-border bg-muted/20 p-3 space-y-2">
                        <div className="font-mono text-[10px] text-muted-foreground tracking-widest uppercase">Projected</div>
                        <div className="font-mono space-y-0.5">
                          <div className="flex items-baseline gap-2">
                            <span className="text-2xl font-bold tabular-nums text-foreground">{spreadPred.predictedAwayScore.toFixed(0)}</span>
                            <span className="text-xs text-muted-foreground truncate">{match.awayTeam}</span>
                          </div>
                          <div className="flex items-baseline gap-2">
                            <span className="text-2xl font-bold tabular-nums text-foreground">{spreadPred.predictedHomeScore.toFixed(0)}</span>
                            <span className="text-xs text-muted-foreground truncate">{match.homeTeam}</span>
                          </div>
                        </div>
                      </div>
                      {hasActual && (
                        <div className="border border-border bg-muted/20 p-3 space-y-2">
                          <div className="font-mono text-[10px] text-muted-foreground tracking-widest uppercase">Actual</div>
                          <div className="font-mono space-y-0.5">
                            <div className="flex items-baseline gap-2">
                              <span className={`text-2xl font-bold tabular-nums ${spreadResultColor}`}>{actualAway}</span>
                              <span className="text-xs text-muted-foreground truncate">{match.awayTeam}</span>
                            </div>
                            <div className="flex items-baseline gap-2">
                              <span className={`text-2xl font-bold tabular-nums ${spreadResultColor}`}>{actualHome}</span>
                              <span className="text-xs text-muted-foreground truncate">{match.homeTeam}</span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-4 flex-wrap">
                      <div className="text-xs font-mono text-muted-foreground space-y-1">
                        {(() => {
                          const predMargin = Math.abs(spreadPred.predictedSpread);
                          const predFavored = spreadPred.predictedSpread < 0 ? match.homeTeam : match.awayTeam;
                          return (
                            <div>
                              Pred margin:{" "}
                              <span className="text-foreground">{predFavored} -{predMargin.toFixed(1)}</span>
                            </div>
                          );
                        })()}
                        {hasActual && (() => {
                          const actualDiff = (actualAway as number) - (actualHome as number);
                          const actualFavored = actualDiff < 0 ? match.homeTeam : match.awayTeam;
                          const actualMargin = Math.abs(actualDiff);
                          return (
                            <div>
                              Actual margin:{" "}
                              <span className="text-foreground">{actualFavored} -{actualMargin}</span>
                            </div>
                          );
                        })()}
                      </div>
                      {spreadPred.marketSpreadLine !== null && spreadPred.spreadResult ? (
                        <Badge
                          className={
                            spreadPred.spreadResult === "WON"
                              ? "bg-green-500/20 text-green-400 border-green-500/30"
                              : spreadPred.spreadResult === "PUSH"
                              ? "bg-yellow-500/20 text-yellow-400 border-yellow-500/30"
                              : "bg-muted text-muted-foreground"
                          }
                          data-testid="badge-spread-result"
                        >
                          {spreadPred.spreadResult === "WON" ? "ON TARGET" : spreadPred.spreadResult === "LOST" ? "OFF TARGET" : "PUSH"}
                        </Badge>
                      ) : spreadPred.marketSpreadLine === null ? (
                        <span className="font-mono text-[10px] text-muted-foreground" data-testid="badge-spread-result">
                          projection only
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between gap-4 flex-wrap">
                      <div className="text-xs font-mono text-muted-foreground space-y-1">
                        {spreadPred.aiTotalPick && spreadPred.marketTotalLine !== null ? (
                          <div>
                            O/U Pick:{" "}
                            <span className="text-foreground font-semibold">{spreadPred.aiTotalPick}</span>
                            {" "}{spreadPred.marketTotalLine.toFixed(1)}
                          </div>
                        ) : (
                          <div>
                            Projected Total:{" "}
                            <span className="text-foreground">{spreadPred.predictedTotal.toFixed(0)} pts</span>
                          </div>
                        )}
                        {hasActual && (() => {
                          const actualTotal = (actualAway as number) + (actualHome as number);
                          return (
                            <div>
                              Pred total:{" "}
                              <span className="text-foreground">{spreadPred.predictedTotal.toFixed(0)}</span>
                              {" | "}Actual total:{" "}
                              <span className="text-foreground">{actualTotal}</span>
                              {spreadPred.marketTotalLine !== null && (
                                <>
                                  {" | "}Line:{" "}
                                  <span className="text-foreground">{spreadPred.marketTotalLine.toFixed(1)}</span>
                                </>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                      {spreadPred.marketTotalLine !== null && spreadPred.totalResult ? (
                        <Badge
                          className={
                            spreadPred.totalResult === "OVER_WON" || spreadPred.totalResult === "UNDER_WON"
                              ? "bg-green-500/20 text-green-400 border-green-500/30"
                              : spreadPred.totalResult === "PUSH"
                              ? "bg-yellow-500/20 text-yellow-400 border-yellow-500/30"
                              : "bg-muted text-muted-foreground"
                          }
                          data-testid="badge-total-result"
                        >
                          {spreadPred.totalResult === "OVER_WON" || spreadPred.totalResult === "UNDER_WON"
                            ? "ON TARGET"
                            : spreadPred.totalResult === "PUSH"
                            ? "PUSH"
                            : "OFF TARGET"}
                        </Badge>
                      ) : spreadPred.marketTotalLine === null ? (
                        <span className="font-mono text-[10px] text-muted-foreground" data-testid="badge-total-result">
                          projection only
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {prediction && (
            <div className="border-t border-border pt-6">
              <div className="text-sm font-mono mb-2">
                The Machine's Analysis
              </div>
              <div className="text-xs text-muted-foreground mb-2">
                {prediction.analysisAt && (
                  <>Captured {new Date(prediction.analysisAt).toLocaleString()} • </>
                )}
                Model {prediction.modelVersion ?? "unknown"}
                {prediction.contentHash && prediction.contentHash.length >= 9 ? (
                  <> • Hash {prediction.contentHash.slice(0, 6)}...{prediction.contentHash.slice(-3)}</>
                ) : prediction.contentHash ? (
                  <> • Hash {prediction.contentHash}</>
                ) : null}
              </div>
              <div className="border-t border-border my-2" />

              <div data-testid="text-machine-analysis">
                {prediction.rationaleBullets && prediction.rationaleBullets.length > 0 ? (
                  <div className="space-y-1">
                    {prediction.rationaleBullets.map((bullet, i) => (
                      <div key={i} className="text-sm font-mono text-muted-foreground">
                        • {bullet}
                      </div>
                    ))}
                    {prediction.fullAnalysis && (
                      <>
                        {fullAnalysisExpanded && (
                          <div className="mt-4 pt-3 border-t border-border">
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
            </div>
          )}

          {h2hData && h2hData.total > 0 && (
            <div className="border-t border-border pt-6" data-testid="section-h2h">
              <div className="text-sm font-mono mb-3">Head-to-Head History</div>
              <div className="border-t border-border my-2" />
              {/* Win record */}
              <div className="flex items-center justify-between mb-4">
                <div className="text-center min-w-[60px]">
                  <div className="font-mono text-2xl font-bold text-sky-500">{h2hData.teamAWins}</div>
                  <div className="font-mono text-[10px] text-muted-foreground uppercase">{match.awayTeam.split(' ').pop()}</div>
                </div>
                {h2hData.draws > 0 && (
                  <div className="text-center min-w-[40px]">
                    <div className="font-mono text-2xl font-bold text-muted-foreground">{h2hData.draws}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">DRAW</div>
                  </div>
                )}
                <div className="text-center min-w-[60px]">
                  <div className="font-mono text-2xl font-bold text-amber-500">{h2hData.teamBWins}</div>
                  <div className="font-mono text-[10px] text-muted-foreground uppercase">{match.homeTeam.split(' ').pop()}</div>
                </div>
              </div>
              {/* Recent meetings */}
              <div className="space-y-1">
                {h2hData.recentMatches.slice(0, 5).map((m, i) => {
                  const aWon = m.winner === 'A';
                  const bWon = m.winner === 'B';
                  return (
                    <div key={i} className="flex items-center justify-between py-1 border-b border-border last:border-0" data-testid={`h2h-match-${i}`}>
                      <span className="font-mono text-xs text-muted-foreground w-16 shrink-0">
                        {format(new Date(m.date), 'MMM d')}
                      </span>
                      <span className="font-mono text-xs flex-1 text-center">
                        <span className={aWon ? 'font-bold text-sky-500' : 'text-muted-foreground'}>
                          {match.awayTeam.split(' ').pop()} {m.teamAScore}
                        </span>
                        <span className="text-muted-foreground"> – </span>
                        <span className={bWon ? 'font-bold text-amber-500' : 'text-muted-foreground'}>
                          {m.teamBScore} {match.homeTeam.split(' ').pop()}
                        </span>
                      </span>
                      <span className={`font-mono text-xs font-bold w-20 text-right shrink-0 ${aWon ? 'text-sky-500' : bWon ? 'text-amber-500' : 'text-muted-foreground'}`}>
                        {aWon ? match.awayTeam.split(' ').pop() : bWon ? match.homeTeam.split(' ').pop() : 'DRAW'}{m.winner !== 'DRAW' ? ' W' : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 text-[10px] font-mono text-muted-foreground">
                Last {h2hData.total} meetings
              </div>
            </div>
          )}

          {match.sport?.toLowerCase() === 'basketball' && playerStatsData && ((playerStatsData.homePlayerStats?.length ?? 0) > 0 || (playerStatsData.awayPlayerStats?.length ?? 0) > 0) && (
            <div className="border-t border-border pt-6">
              <button
                onClick={() => setStatsOpen(!statsOpen)}
                className="flex items-center gap-2 text-sm font-mono mb-4 hover:text-foreground transition-colors"
                data-testid="button-toggle-stats"
              >
                Player Statistics
                {statsOpen ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>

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
            </div>
          )}

          {prediction && prediction.sources && prediction.sources.length > 0 && (
            <div className="border-t border-border pt-6">
              <button
                onClick={() => setSourcesOpen(!sourcesOpen)}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
                data-testid="button-toggle-sources"
              >
                Sources ({prediction.sources.length})
                {sourcesOpen ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>

              {sourcesOpen && (
                <div className="mt-2 space-y-1 pl-4">
                  {prediction.sources.map((source, i) => (
                    <div key={i} className="text-sm font-mono text-muted-foreground">
                      - {source.title} ({source.kind})
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          </>}

        </CardContent>
      </Card>
    </div>
  );
}
