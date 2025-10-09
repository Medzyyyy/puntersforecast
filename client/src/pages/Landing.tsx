import { Button } from "@/components/ui/button";
import { TrendingUp, Target, Trophy } from "lucide-react";

export default function Landing() {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <div className="flex-1 flex flex-col items-center justify-center p-6">
        <div className="max-w-3xl w-full space-y-8 text-center">
          <div className="space-y-4">
            <h1 className="text-5xl md:text-7xl font-mono font-bold tracking-tight" data-testid="text-hero-title">
              THE MACHINE
            </h1>
            <p className="text-xl md:text-2xl text-muted-foreground font-mono max-w-2xl mx-auto">
              Daily NBA and EPL predictions powered by AI. Agree or disagree. Climb the ranks.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-4 justify-center pt-8">
            <Button
              asChild
              size="lg"
              className="text-lg font-mono hover-elevate active-elevate-2"
              data-testid="button-get-started"
            >
              <a href="/api/login">[ GET STARTED ]</a>
            </Button>
          </div>

          <div className="grid sm:grid-cols-3 gap-6 pt-12">
            <div className="space-y-2">
              <Target className="h-8 w-8 mx-auto text-foreground" />
              <h3 className="font-mono font-bold text-lg">Daily Predictions</h3>
              <p className="text-sm text-muted-foreground">
                The Machine analyzes games and posts predictions. Agree or disagree.
              </p>
            </div>

            <div className="space-y-2">
              <TrendingUp className="h-8 w-8 mx-auto text-foreground" />
              <h3 className="font-mono font-bold text-lg">Rank Up</h3>
              <p className="text-sm text-muted-foreground">
                Win stars. Build streaks. Progress from Rookie to Oracle.
              </p>
            </div>

            <div className="space-y-2">
              <Trophy className="h-8 w-8 mx-auto text-foreground" />
              <h3 className="font-mono font-bold text-lg">Compete</h3>
              <p className="text-sm text-muted-foreground">
                Climb leaderboards. Challenge The Machine. Prove your picks.
              </p>
            </div>
          </div>

          <div className="pt-8 space-y-2">
            <div className="text-sm text-muted-foreground font-mono">
              Terminal aesthetic. Text-first. No noise.
            </div>
          </div>
        </div>
      </div>

      <footer className="border-t border-border p-6 text-center">
        <p className="text-sm text-muted-foreground font-mono">
          PuntersForecast © 2025
        </p>
      </footer>
    </div>
  );
}
