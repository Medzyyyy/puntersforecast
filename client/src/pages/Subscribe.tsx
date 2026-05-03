import { useState } from 'react';
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Check, Sparkles, TrendingUp, Shield, Zap, Users, Loader2, BarChart3, Settings, Trophy } from "lucide-react";
import { PremiumBadge } from "@/components/PremiumBadge";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";

type Plan = "monthly" | "annual";

export default function Subscribe() {
  const { user, isPremium } = useAuth();
  const [isCreatingSubscription, setIsCreatingSubscription] = useState(false);
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  const [plan, setPlan] = useState<Plan>("monthly");
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { showLoginModal } = useAuthModal();

  // Subscribe → redirect to Stripe-hosted Checkout. Cancellation comes back to /subscribe;
  // success comes back to /subscribe/success and the webhook flips premium state.
  // `promo === 'intro'` attaches the 50%-off-first-payment coupon server-side.
  const handleSubscribeClick = async (promo?: "intro") => {
    if (!user) {
      toast({
        title: "Login Required",
        description: "Please log in to subscribe to Pro Researcher.",
        variant: "destructive",
      });
      showLoginModal();
      return;
    }

    setIsCreatingSubscription(true);
    try {
      const res = await apiRequest("POST", "/api/subscribe/checkout", { plan, promo });
      const data = await res.json();

      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error(data.error || 'No checkout URL returned');
      }
    } catch (error: any) {
      console.error("[Subscribe] Checkout error:", error);
      toast({
        title: "Checkout Error",
        description: error?.message || "Failed to start checkout. Please try again.",
        variant: "destructive",
      });
      setIsCreatingSubscription(false);
    }
  };

  // Manage Subscription → open Stripe Customer Portal in same tab.
  const handleManageClick = async () => {
    setIsOpeningPortal(true);
    try {
      const res = await apiRequest("POST", "/api/subscribe/billing-portal");
      const data = await res.json();

      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error(data.error || 'No portal URL returned');
      }
    } catch (error: any) {
      console.error("[Subscribe] Portal error:", error);
      toast({
        title: "Portal Error",
        description: error?.message || "Failed to open billing portal. Please try again.",
        variant: "destructive",
      });
      setIsOpeningPortal(false);
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-background p-4 flex items-center justify-center">
        <Card className="border-2 border-foreground rounded-none max-w-md">
          <CardHeader>
            <CardTitle className="font-mono">Login Required</CardTitle>
            <CardDescription className="font-mono">
              You need to be logged in to subscribe to Pro Researcher
            </CardDescription>
          </CardHeader>
          <CardFooter>
            <Button
              className="font-mono w-full"
              data-testid="button-login"
              onClick={showLoginModal}
            >
              LOGIN
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  // Premium Dashboard - show if user is already premium
  if (isPremium) {
    return (
      <div className="min-h-screen bg-background p-4">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Header */}
          <div className="text-center space-y-3 pt-6">
            <h1 className="text-3xl font-mono font-bold flex items-center justify-center gap-2">
              <PremiumBadge size="xl" />
              PRO RESEARCHER DASHBOARD
            </h1>
            <p className="text-sm font-mono text-muted-foreground max-w-2xl mx-auto">
              You have full access to the analytics data centre
            </p>
          </div>

          {/* Status Card */}
          <Card className="border-2 border-yellow-500 rounded-none">
            <CardHeader>
              <CardTitle className="font-mono text-lg flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-yellow-500" />
                SUBSCRIPTION ACTIVE
              </CardTitle>
              <CardDescription className="font-mono">
                Your Pro Researcher subscription is currently active
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                    <BarChart3 className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono font-semibold">Full ML Dashboard</p>
                    <p className="text-sm text-muted-foreground font-mono">
                      Power rankings, Elo trends, and model performance metrics
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono font-semibold">Calibration Deep Dive</p>
                    <p className="text-sm text-muted-foreground font-mono">
                      Reliability curves and raw vs calibrated confidence by sport
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono font-semibold">Full Forecast Archive</p>
                    <p className="text-sm text-muted-foreground font-mono">
                      Every past model forecast with outcome and confidence - searchable model history
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Trophy className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono font-semibold">Premium League Access</p>
                    <p className="text-sm text-muted-foreground font-mono">
                      First access to new premium leagues as they are added to the data centre
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Shield className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono font-semibold">Member Perks: Streak &amp; Edits</p>
                    <p className="text-sm text-muted-foreground font-mono">
                      Shield one wrong call per day plus the ability to edit your forecast before kickoff
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono font-semibold">Member Perks: Badge &amp; Consensus</p>
                    <p className="text-sm text-muted-foreground font-mono">
                      Blue Pro Researcher badge on leaderboards plus the live community AGREE/DISAGREE meter
                    </p>
                  </div>
                </div>
              </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 w-full">
                <Link href="/analytics" className="w-full">
                  <Button className="w-full font-mono" data-testid="button-analytics-dashboard">
                    <BarChart3 className="w-4 h-4 mr-2" />
                    PUNTERS FORECAST
                  </Button>
                </Link>
                <Button
                  variant="outline"
                  className="w-full font-mono"
                  data-testid="button-manage-subscription"
                  onClick={handleManageClick}
                  disabled={isOpeningPortal}
                >
                  {isOpeningPortal ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      OPENING...
                    </>
                  ) : (
                    <>
                      <Settings className="w-4 h-4 mr-2" />
                      MANAGE SUBSCRIPTION
                    </>
                  )}
                </Button>
              </div>
              <Link href="/" className="w-full">
                <Button variant="ghost" className="font-mono w-full" data-testid="button-back-home">
                  BACK TO HOME
                </Button>
              </Link>
            </CardFooter>
          </Card>
        </div>
      </div>
    );
  }

  // Features landing page → click subscribe → redirect to Stripe Checkout
  return (
    <div className="min-h-screen bg-background p-4">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="text-center space-y-3 pt-6">
          <h1 className="text-3xl font-mono font-bold flex items-center justify-center gap-2">
            <Sparkles className="w-7 h-7 text-yellow-500" />
            UNLOCK THE DATA CENTRE
          </h1>
          <p className="text-sm font-mono text-muted-foreground max-w-2xl mx-auto">
            Full access to the model dashboards, calibration deep dives, and forecast archive that power the analytics data centre
          </p>

          {/* Plan toggle */}
          <div className="flex items-center justify-center gap-2 pt-2">
            <Button
              variant={plan === "monthly" ? "default" : "outline"}
              className="font-mono"
              data-testid="button-plan-monthly"
              onClick={() => setPlan("monthly")}
            >
              MONTHLY · $9.99/MO
            </Button>
            <Button
              variant={plan === "annual" ? "default" : "outline"}
              className="font-mono"
              data-testid="button-plan-annual"
              onClick={() => setPlan("annual")}
            >
              ANNUAL · $79/YR
              <span className="ml-2 text-xs px-1.5 py-0.5 border border-current">SAVE 34%</span>
            </Button>
          </div>
          <p className="text-xs font-mono text-muted-foreground" data-testid="text-plan-summary">
            {plan === "annual"
              ? "Billed once a year — works out to $6.58/month."
              : "Billed monthly. Cancel anytime."}
          </p>
        </div>

        {/* Features Grid */}
        <Card className="border-2 border-foreground rounded-none">
          <CardHeader>
            <CardTitle className="font-mono text-lg text-center">DATA CENTRE ACCESS</CardTitle>
            <CardDescription className="font-mono text-center text-xs">
              Deeper model history, full calibration views, and member perks for serious researchers
            </CardDescription>
          </CardHeader>
          <CardContent className="grid md:grid-cols-2 gap-4 p-4">
            <div className="flex items-start gap-3">
              <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                <BarChart3 className="w-4 h-4" />
              </div>
              <div>
                <p className="font-mono font-semibold">Full ML Dashboard</p>
                <p className="text-sm text-muted-foreground font-mono">
                  Power rankings, Elo trends, and model performance metrics - the complete research view
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                <Check className="w-4 h-4" />
              </div>
              <div>
                <p className="font-mono font-semibold">Calibration Deep Dive</p>
                <p className="text-sm text-muted-foreground font-mono">
                  Reliability curves, raw vs calibrated confidence, and sport-by-sport breakdowns
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div>
                <p className="font-mono font-semibold">Full Forecast Archive</p>
                <p className="text-sm text-muted-foreground font-mono">
                  Every past model forecast with outcome and confidence - searchable model history
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                <Trophy className="w-4 h-4" />
              </div>
              <div>
                <p className="font-mono font-semibold">Premium League Access</p>
                <p className="text-sm text-muted-foreground font-mono">
                  First access to new premium leagues as they are added to the data centre
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                <Shield className="w-4 h-4" />
              </div>
              <div>
                <p className="font-mono font-semibold">Member Perks: Streak &amp; Edits</p>
                <p className="text-sm text-muted-foreground font-mono">
                  Shield one wrong call per day plus the ability to edit your forecast before kickoff
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <p className="font-mono font-semibold">Member Perks: Badge &amp; Consensus</p>
                <p className="text-sm text-muted-foreground font-mono">
                  Blue Pro Researcher badge on leaderboards plus the live community AGREE/DISAGREE meter
                </p>
              </div>
            </div>
          </CardContent>
          <CardFooter className="flex flex-col gap-3 pt-4">
            <Button
              onClick={() => handleSubscribeClick()}
              disabled={isCreatingSubscription}
              className="w-full font-mono bg-yellow-500 text-black border border-yellow-600"
              data-testid="button-proceed-to-payment"
            >
              {isCreatingSubscription ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  REDIRECTING TO STRIPE...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 mr-2" />
                  SUBSCRIBE NOW · {plan === "annual" ? "$79/YR" : "$9.99/MO"}
                </>
              )}
            </Button>
            <Button
              variant="outline"
              onClick={() => handleSubscribeClick("intro")}
              disabled={isCreatingSubscription}
              className="w-full font-mono"
              data-testid="button-intro-discount"
            >
              TRY {plan === "annual" ? "FIRST YEAR" : "FIRST MONTH"} 50% OFF
            </Button>
            <p className="text-xs text-muted-foreground font-mono text-center">
              Cancel anytime • Secure payment by Stripe • Promo code field available at checkout
            </p>
            <Link href="/" className="w-full">
              <Button variant="ghost" className="font-mono w-full" data-testid="button-back-home">
                BACK TO HOME
              </Button>
            </Link>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
