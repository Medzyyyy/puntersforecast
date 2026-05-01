import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Crown, Lock, TrendingUp, Shield, Zap, Calendar } from "lucide-react";
import { Link } from "wouter";
import { useAuthModal } from "@/contexts/AuthModalContext";

interface PremiumGuardProps {
  children: React.ReactNode;
}

export function PremiumGuard({ children }: PremiumGuardProps) {
  const { isPremium, isAuthenticated, isLoading, isAdmin, isModerator, isSuperAdmin } = useAuth();
  const { showLoginModal } = useAuthModal();
  const hasAccess = isPremium || isAdmin || isModerator || isSuperAdmin;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-muted-foreground font-mono">Loading...</div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="container mx-auto py-16 px-4 max-w-4xl">
        <Card className="border-2">
          <CardHeader className="text-center space-y-4">
            <div className="flex justify-center">
              <div className="p-4 bg-primary/10 rounded">
                <Lock className="w-12 h-12 text-primary" />
              </div>
            </div>
            <CardTitle className="text-3xl font-mono">Authentication Required</CardTitle>
            <CardDescription className="text-lg">
              Sign in to access premium features
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-4 pb-8">
            <Button size="lg" data-testid="button-login" onClick={showLoginModal}>
              Sign In
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!hasAccess) {
    return (
      <div className="container mx-auto py-16 px-4 max-w-5xl">
        <Card className="border-2">
          <CardHeader className="text-center space-y-4">
            <div className="flex justify-center">
              <div className="p-4 bg-blue-500/10 rounded">
                <Crown className="w-12 h-12 text-blue-500" />
              </div>
            </div>
            <CardTitle className="text-3xl font-mono">Premium Feature</CardTitle>
            <CardDescription className="text-lg">
              Upgrade to Pro Researcher to unlock advanced analytics and exclusive features
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-8 pb-8">
            <div className="grid md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <TrendingUp className="w-5 h-5 text-blue-500 mt-1 flex-shrink-0" />
                  <div>
                    <div className="font-mono font-semibold">Full Punters Forecast Dashboard</div>
                    <div className="text-sm text-muted-foreground">
                      Access ML metrics, Elo ratings, and team analytics
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Zap className="w-5 h-5 text-blue-500 mt-1 flex-shrink-0" />
                  <div>
                    <div className="font-mono font-semibold">Early AI Analysis</div>
                    <div className="text-sm text-muted-foreground">
                      Get predictions before they go public
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Shield className="w-5 h-5 text-blue-500 mt-1 flex-shrink-0" />
                  <div>
                    <div className="font-mono font-semibold">Streak Protection</div>
                    <div className="text-sm text-muted-foreground">
                      No star loss or streak break on wrong picks (1x daily)
                    </div>
                  </div>
                </div>
              </div>
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <Calendar className="w-5 h-5 text-blue-500 mt-1 flex-shrink-0" />
                  <div>
                    <div className="font-mono font-semibold">Prediction Changes</div>
                    <div className="text-sm text-muted-foreground">
                      Change picks before matches start
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Crown className="w-5 h-5 text-blue-500 mt-1 flex-shrink-0" />
                  <div>
                    <div className="font-mono font-semibold">Blue Verified Badge</div>
                    <div className="text-sm text-muted-foreground">
                      Stand out with the premium crown badge
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <TrendingUp className="w-5 h-5 text-blue-500 mt-1 flex-shrink-0" />
                  <div>
                    <div className="font-mono font-semibold">Top Punter Tracker</div>
                    <div className="text-sm text-muted-foreground">
                      See who's dominating the leaderboards
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center gap-4 pt-4">
              <div className="text-center">
                <div className="text-2xl font-mono font-bold">$9.99/month</div>
                <div className="text-sm text-muted-foreground">Cancel anytime</div>
              </div>
              <Button size="lg" asChild className="w-full md:w-auto" data-testid="button-upgrade">
                <Link href="/subscribe">
                  <Crown className="w-4 h-4 mr-2" />
                  Upgrade to Pro Researcher
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
