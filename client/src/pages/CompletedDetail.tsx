import { useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";
import { ArrowLeft, ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";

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
    sources: Array<{ title: string; url: string; kind: string; capturedAt: string }>;
    analysisAt: string;
    modelVersion: string;
    contentHash: string;
  };
  grading: {
    isMachineCorrect: boolean;
    postMortemAnalysis: string | null;
  } | null;
  userResult?: {
    choice: string;
    wasCorrect: boolean;
    starsDelta: number;
    newStreak: number;
    streakProgress: string;
  };
  isGold: boolean;
}

export default function CompletedDetail() {
  const [, params] = useRoute("/completed/:id");
  const [sourcesOpen, setSourcesOpen] = useState(false);

  const { data, isLoading } = useQuery<CompletedDetailData>({
    queryKey: ["/api/completed", params?.id, "recap"],
    enabled: !!params?.id,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-muted-foreground font-mono">Loading...</div>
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

  const { match, prediction, grading, userResult, isGold } = data;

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
            {match.officialResult}: {match.homeTeam} {match.scoreHome} – {match.scoreAway}{" "}
            {match.awayTeam}
          </CardTitle>

          <div className="text-sm text-muted-foreground">
            {new Date(match.startTime).toLocaleString()}
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          <div className="space-y-2">
            <div className="font-mono">
              The Machine picked: <span className="font-bold">{prediction.machinePick}</span> (
              {prediction.confidencePct}%)
            </div>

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

          <div className="border-t border-border pt-6">
            <div className="text-sm font-mono mb-2">
              The Machine's Analysis
            </div>
            <div className="text-xs text-muted-foreground mb-2">
              Captured {new Date(prediction.analysisAt).toLocaleString()} • Model{" "}
              {prediction.modelVersion} • Hash {prediction.contentHash.slice(0, 6)}...
              {prediction.contentHash.slice(-3)}
            </div>
            <div className="border-t border-border my-2" />

            <div className="space-y-1" data-testid="text-machine-analysis">
              {prediction.rationaleBullets.map((bullet, i) => (
                <div key={i} className="text-sm font-mono text-muted-foreground">
                  • {bullet}
                </div>
              ))}
            </div>
          </div>

          {grading && !grading.isMachineCorrect && (
            <div className="border-t border-border pt-6">
              <div className="text-sm text-destructive mb-2 font-mono">
                Why The Machine Got This Wrong
              </div>
              <div className="border-t border-border my-2" />
              <div className="text-sm font-mono text-muted-foreground" data-testid="text-post-mortem">
                {grading.postMortemAnalysis || "Post-mortem analysis is being generated. Check back soon for insights on why this prediction missed the mark."}
              </div>
            </div>
          )}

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
        </CardContent>
      </Card>
    </div>
  );
}
