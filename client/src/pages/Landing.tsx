import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ChevronDown, ChevronUp } from "lucide-react";

export default function Landing() {
  const [learnMoreExpanded, setLearnMoreExpanded] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <div className="flex-1 flex items-center justify-center px-4">
        <div className="max-w-3xl w-full text-center space-y-12">
          <div className="space-y-6">
            <h1 className="text-5xl md:text-7xl font-mono font-bold tracking-tight" data-testid="text-landing-title">
              PuntersForecast ⚙
            </h1>
            <p className="text-2xl md:text-3xl font-mono text-muted-foreground" data-testid="text-landing-tagline">
              Play Against The Machine.
            </p>
          </div>

          <div className="space-y-4 text-lg md:text-xl font-mono text-muted-foreground max-w-2xl mx-auto">
            <p data-testid="text-landing-desc-1">
              AI predicts sports outcomes.
            </p>
            <p data-testid="text-landing-desc-2">
              You decide whether to agree or disagree.
            </p>
            <p data-testid="text-landing-desc-3">
              Every pick earns stars.
              <br />
              Every win builds your rank.
              <br />
              Somewhere in today's feed, a hidden Gold prediction awaits.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
            <Button
              asChild
              size="lg"
              className="font-mono text-lg px-8 hover-elevate active-elevate-2 min-w-[200px]"
              data-testid="button-get-started"
            >
              <a href="/api/login">Get Started</a>
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="font-mono text-lg px-8 hover-elevate active-elevate-2 min-w-[200px]"
              onClick={() => setLearnMoreExpanded(!learnMoreExpanded)}
              data-testid="button-learn-more"
            >
              Learn More
              {learnMoreExpanded ? (
                <ChevronUp className="ml-2 h-4 w-4" />
              ) : (
                <ChevronDown className="ml-2 h-4 w-4" />
              )}
            </Button>
          </div>

          {learnMoreExpanded && (
            <div className="space-y-8 text-left max-w-2xl mx-auto pt-8 border-t border-border" data-testid="section-learn-more">
              <div className="space-y-3">
                <h3 className="text-xl font-mono font-bold">How It Works</h3>
                <p className="font-mono text-muted-foreground">
                  The Machine analyzes real sports data and predicts match outcomes.
                  For each prediction, you simply choose: AGREE or DISAGREE.
                  Your choice is locked in until the match completes.
                </p>
              </div>

              <div className="space-y-3">
                <h3 className="text-xl font-mono font-bold">Rank System</h3>
                <p className="font-mono text-muted-foreground">
                  Earn stars for correct predictions. Build win streaks for bonus stars.
                  Climb through ranks from Rookie to Oracle as you accumulate stars.
                  Your rank reflects your prediction skill.
                </p>
              </div>

              <div className="space-y-3">
                <h3 className="text-xl font-mono font-bold">The Machine</h3>
                <p className="font-mono text-muted-foreground">
                  Powered by advanced AI, The Machine processes team statistics,
                  recent form, betting odds, and news to generate daily predictions
                  for NBA and EPL matches.
                </p>
              </div>

              <div className="space-y-3">
                <h3 className="text-xl font-mono font-bold">Gold Predictions</h3>
                <p className="font-mono text-muted-foreground">
                  Each day, one lucky player is selected for a special Gold prediction
                  worth 5 stars. Find it in your daily feed and make your pick count.
                </p>
              </div>

              <div className="pt-4 pb-2">
                <p className="font-mono text-sm text-muted-foreground italic">
                  No gambling. Just prediction skill.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      <footer className="py-6 text-center">
        <p className="text-sm font-mono text-muted-foreground">
          © 2025 PuntersForecast. Challenge The Machine.
        </p>
      </footer>
    </div>
  );
}
