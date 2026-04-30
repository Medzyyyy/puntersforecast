import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Trophy, Star, TrendingUp, Calendar } from "lucide-react";

const STORAGE_KEY = "competition-modal-seen";

// Don't auto-pop on public/dev-facing pages — they're meant for clean viewing
const SUPPRESSED_PATHS = ["/track-record", "/results", "/developer", "/my-api"];

export default function CompetitionModal() {
  const [location] = useLocation();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const isSuppressed = SUPPRESSED_PATHS.some(p => location === p || location.startsWith(p));
    if (isSuppressed) return;
    if (typeof window !== 'undefined' && /[?&]nomodal=1\b/.test(window.location.search)) return;
    const hasSeenModal = localStorage.getItem(STORAGE_KEY);
    if (!hasSeenModal) {
      setIsOpen(true);
    }
  }, [location]);

  const handleClose = () => {
    setIsOpen(false);
    localStorage.setItem(STORAGE_KEY, "true");
  };

  return (
    <>
      {/* Competition Modal */}
      <Dialog open={isOpen} onOpenChange={handleClose}>
        <DialogContent 
          className="max-w-2xl max-h-[90svh] border-2 border-yellow-500/30 bg-background flex flex-col"
          data-testid="modal-competition"
        >
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-3 text-2xl font-mono">
              <Trophy className="w-8 h-8 text-yellow-500" />
              <span className="text-yellow-500">WEEKLY COMPETITION</span>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-6 font-mono text-sm overflow-y-auto pr-2 flex-1 min-h-0">
            {/* Competition Details */}
            <div className="p-4 border border-yellow-500/20 bg-yellow-500/5">
              <div className="flex items-center gap-2 mb-2">
                <Calendar className="w-4 h-4 text-yellow-500" />
                <span className="text-yellow-500 font-bold">FREQUENCY: WEEKLY</span>
              </div>
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-yellow-500" />
                <span className="text-muted-foreground">Top forecaster of the week wins the trophy badge until the next champion is crowned</span>
              </div>
            </div>

            {/* How to Win */}
            <div>
              <h3 className="text-lg font-bold mb-3 flex items-center gap-2">
                <TrendingUp className="w-5 h-5" />
                HOW TO WIN
              </h3>
              <p className="text-muted-foreground mb-4">
                Be ranked <span className="text-yellow-500 font-bold">#1 on the leaderboard</span> at the end of each week to win the <span className="text-yellow-500 font-bold">WEEKLY CHAMPION</span> badge and bragging rights.
              </p>
            </div>

            {/* Rules */}
            <div>
              <h3 className="text-lg font-bold mb-3 flex items-center gap-2">
                <Star className="w-5 h-5" />
                COMPETITION RULES
              </h3>
              <div className="space-y-3 text-muted-foreground">
                <div className="flex gap-3">
                  <span className="text-yellow-500 font-bold shrink-0">1.</span>
                  <div>
                    <span className="font-bold text-foreground">Simple Binary Choice:</span> AGREE or DISAGREE with the model's forecast on each match. Either way: correct call = +1★, wrong call = 0★. Everyone plays by the same rules.
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-yellow-500 font-bold shrink-0">2.</span>
                  <div>
                    <span className="font-bold text-foreground">Rank Multipliers:</span> Lower-ranked players get adaptive catch-up boosts (up to 1.5x). System automatically scales based on competition size. Winners rise faster from behind!
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-yellow-500 font-bold shrink-0">3.</span>
                  <div>
                    <span className="font-bold text-foreground">Build Streaks:</span> Win consecutively to grow your streak and climb the leaderboard faster.
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-yellow-500 font-bold shrink-0">4.</span>
                  <div>
                    <span className="font-bold text-foreground">Winner:</span> Player with the most stars each week earns the trophy badge and eternal glory. Fair, skill-based competition with zero pay-to-win.
                  </div>
                </div>
              </div>
            </div>

            {/* Call to Action */}
            <div className="p-4 border border-yellow-500/30 bg-yellow-500/10 text-center">
              <p className="text-foreground font-bold mb-2">
                START FORECASTING TO CLIMB THE LEADERBOARD
              </p>
              <p className="text-sm text-muted-foreground">
                The competition is live. Every forecast counts.
              </p>
            </div>

            <Button
              onClick={handleClose}
              className="w-full bg-yellow-500 hover:bg-yellow-600 text-black font-mono font-bold"
              data-testid="button-start-competing"
            >
              LET'S COMPETE
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
