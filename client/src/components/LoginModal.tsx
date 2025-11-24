import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuthModal } from "@/contexts/AuthModalContext";

export function LoginModal() {
  const { isLoginModalOpen, hideLoginModal } = useAuthModal();

  const handleLogin = () => {
    hideLoginModal();
    window.location.href = "/api/login";
  };

  return (
    <Dialog open={isLoginModalOpen} onOpenChange={hideLoginModal}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-mono text-2xl">Log In</DialogTitle>
          <DialogDescription className="font-mono">
            Sign in to start making predictions and compete on the leaderboard
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Button
            onClick={handleLogin}
            className="w-full font-mono hover-elevate active-elevate-2"
            data-testid="button-login-submit"
          >
            Continue with Replit
          </Button>

          <p className="text-sm text-center text-muted-foreground font-mono">
            New here? Signing in will create your account automatically.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
