import { useLocation } from "wouter";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { Button } from "@/components/ui/button";

interface GuestBlurProps {
  isGated: boolean;
  children: React.ReactNode;
  ctaText?: string;
}

export function GuestBlur({
  isGated,
  children,
  ctaText = "Free account — see the full analysis in seconds",
}: GuestBlurProps) {
  const { showSignupModal, setReturnTo } = useAuthModal();
  const [location] = useLocation();

  if (!isGated) return <>{children}</>;

  const handleSignup = () => {
    setReturnTo(location);
    showSignupModal();
  };

  return (
    <div className="relative" data-testid="guest-blur-container">
      <div
        className="blur-sm pointer-events-none select-none overflow-hidden"
        style={{ maxHeight: "280px" }}
        aria-hidden="true"
      >
        {children}
      </div>

      <div
        className="absolute inset-0 flex flex-col items-center justify-center"
        style={{
          background:
            "linear-gradient(to bottom, transparent 0%, hsl(var(--background) / 0.55) 30%, hsl(var(--background) / 0.92) 100%)",
        }}
      >
        <div className="text-center space-y-3 px-6 py-8">
          <p className="font-mono text-sm font-semibold leading-snug max-w-xs mx-auto" data-testid="text-guest-cta">
            {ctaText}
          </p>
          <Button
            onClick={handleSignup}
            data-testid="button-guest-signup"
            className="font-mono"
          >
            Create free account
          </Button>
          <p className="font-mono text-[10px] text-muted-foreground">
            No credit card · 30 seconds · instant access
          </p>
        </div>
      </div>
    </div>
  );
}
