import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ChevronRight } from "lucide-react";

interface OnboardingProps {
  open: boolean;
  onComplete: () => void;
}

export function Onboarding({ open, onComplete }: OnboardingProps) {
  const [currentSlide, setCurrentSlide] = useState(0);

  const slides = [
    {
      title: "Welcome to PuntersForecast",
      content: (
        <div className="space-y-4 font-mono text-muted-foreground">
          <p>
            The Machine predicts. You decide whether to agree or disagree.
          </p>
          <p>
            Every decision earns XP and stars.
          </p>
        </div>
      ),
    },
    {
      title: "The Game",
      content: (
        <div className="space-y-4 font-mono text-muted-foreground">
          <p>
            Each day, you'll get a new set of predictions.
          </p>
          <p>
            You can only play with today's matches — no repeats, no do-overs.
          </p>
          <p>
            When you're done, The Machine will tell you: <span className="italic">No more predictions for today.</span>
          </p>
        </div>
      ),
    },
    {
      title: "Gold Prediction",
      content: (
        <div className="space-y-4 font-mono text-muted-foreground">
          <p>
            Somewhere in the mix, a special hidden prediction exists.
          </p>
          <p>
            Find it. Win it. Earn <span className="font-bold text-yellow-600 dark:text-yellow-500">+5 stars</span>.
          </p>
        </div>
      ),
    },
    {
      title: "Ready?",
      content: (
        <div className="space-y-4 font-mono text-muted-foreground">
          <p>
            You're all set.
          </p>
          <p>
            Start playing and see if you can outsmart The Machine.
          </p>
        </div>
      ),
    },
  ];

  const handleNext = () => {
    if (currentSlide < slides.length - 1) {
      setCurrentSlide(currentSlide + 1);
    } else {
      onComplete();
    }
  };

  return (
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-md" data-testid="dialog-onboarding">
        <DialogHeader>
          <DialogTitle className="text-2xl font-mono" data-testid={`text-onboarding-title-${currentSlide}`}>
            {slides[currentSlide].title}
          </DialogTitle>
        </DialogHeader>

        <div className="py-6" data-testid={`text-onboarding-content-${currentSlide}`}>
          {slides[currentSlide].content}
        </div>

        <div className="flex items-center justify-between pt-4">
          <div className="flex gap-1">
            {slides.map((_, index) => (
              <div
                key={index}
                className={`h-1.5 w-8 rounded-full transition-colors ${
                  index === currentSlide ? "bg-foreground" : "bg-muted"
                }`}
                data-testid={`indicator-slide-${index}`}
              />
            ))}
          </div>

          <Button
            onClick={handleNext}
            className="font-mono hover-elevate active-elevate-2"
            data-testid="button-onboarding-next"
          >
            {currentSlide < slides.length - 1 ? (
              <>
                Next
                <ChevronRight className="ml-1 h-4 w-4" />
              </>
            ) : (
              "Start Playing"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
