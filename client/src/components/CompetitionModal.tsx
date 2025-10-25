import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Trophy, X, Star, TrendingUp, Calendar, DollarSign } from "lucide-react";

const STORAGE_KEY = "competition-modal-seen";

export default function CompetitionModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [showFab, setShowFab] = useState(false);

  useEffect(() => {
    const hasSeenModal = localStorage.getItem(STORAGE_KEY);
    if (!hasSeenModal) {
      setIsOpen(true);
    } else {
      setShowFab(true);
    }
  }, []);

  const handleClose = () => {
    setIsOpen(false);
    setShowFab(true);
    localStorage.setItem(STORAGE_KEY, "true");
  };

  const handleFabClick = () => {
    setIsOpen(true);
  };

  return (
    <>
      {/* Competition Modal */}
      <Dialog open={isOpen} onOpenChange={handleClose}>
        <DialogContent 
          className="max-w-2xl border-2 border-yellow-500/30 bg-background"
          data-testid="modal-competition"
        >
          <DialogHeader>
            <div className="flex items-center justify-between">
              <DialogTitle className="flex items-center gap-3 text-2xl font-mono">
                <Trophy className="w-8 h-8 text-yellow-500" />
                <span className="text-yellow-500">$50 USD COMPETITION</span>
              </DialogTitle>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleClose}
                data-testid="button-close-modal"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </DialogHeader>

          <div className="space-y-6 font-mono text-sm">
            {/* Competition Details */}
            <div className="p-4 border border-yellow-500/20 bg-yellow-500/5">
              <div className="flex items-center gap-2 mb-2">
                <Calendar className="w-4 h-4 text-yellow-500" />
                <span className="text-yellow-500 font-bold">DEADLINE: NOVEMBER 2ND, 2025</span>
              </div>
              <div className="flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-yellow-500" />
                <span className="text-muted-foreground">Payment via PayPal to #1 ranked player</span>
              </div>
            </div>

            {/* How to Win */}
            <div>
              <h3 className="text-lg font-bold mb-3 flex items-center gap-2">
                <TrendingUp className="w-5 h-5" />
                HOW TO WIN
              </h3>
              <p className="text-muted-foreground mb-4">
                Be ranked <span className="text-yellow-500 font-bold">#1 on the leaderboard</span> by November 2nd to claim the $50 USD prize.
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
                    <span className="font-bold text-foreground">Gold Matches:</span> Each day, The Machine selects one "Gold Match" - correctly predicting it earns bonus stars
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-yellow-500 font-bold shrink-0">2.</span>
                  <div>
                    <span className="font-bold text-foreground">Earn Stars:</span> Agree or Disagree with The Machine's predictions. Correct picks earn stars
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-yellow-500 font-bold shrink-0">3.</span>
                  <div>
                    <span className="font-bold text-foreground">Build Streaks:</span> Consecutive correct predictions multiply your star earnings
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-yellow-500 font-bold shrink-0">4.</span>
                  <div>
                    <span className="font-bold text-foreground">Rank Up:</span> Progress through ranks: Rookie → Scout → Analyst → Strategist → Expert → Oracle
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-yellow-500 font-bold shrink-0">5.</span>
                  <div>
                    <span className="font-bold text-foreground">Winner:</span> Player with the most total stars by Nov 2nd wins $50 USD via PayPal
                  </div>
                </div>
              </div>
            </div>

            {/* Call to Action */}
            <div className="p-4 border border-yellow-500/30 bg-yellow-500/10 text-center">
              <p className="text-foreground font-bold mb-2">
                START PREDICTING TO CLIMB THE LEADERBOARD
              </p>
              <p className="text-sm text-muted-foreground">
                The competition is live. Every prediction counts.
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

      {/* Floating Action Button (FAB) */}
      {showFab && (
        <button
          onClick={handleFabClick}
          className="fixed bottom-6 right-6 z-50 w-14 h-14 rounded-full bg-yellow-500 hover:bg-yellow-600 text-black shadow-lg flex items-center justify-center animate-pulse"
          data-testid="button-competition-fab"
          aria-label="View competition details"
        >
          <Trophy className="w-6 h-6" />
        </button>
      )}
    </>
  );
}
