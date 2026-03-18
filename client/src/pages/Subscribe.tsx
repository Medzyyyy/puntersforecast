import { useStripe, Elements, PaymentElement, useElements } from '@stripe/react-stripe-js';
import { loadStripe } from '@stripe/stripe-js';
import { useEffect, useState } from 'react';
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Check, Sparkles, TrendingUp, Shield, Zap, Users, Loader2, BarChart3, Settings, Trophy } from "lucide-react";
import { PremiumBadge } from "@/components/PremiumBadge";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/useAuth";

// Initialize Stripe (from javascript_stripe blueprint)
if (!import.meta.env.VITE_STRIPE_PUBLIC_KEY) {
  throw new Error('Missing required Stripe key: VITE_STRIPE_PUBLIC_KEY');
}
const stripePromise = loadStripe(import.meta.env.VITE_STRIPE_PUBLIC_KEY);

const SubscribeForm = ({ setupIntentId }: { setupIntentId: string }) => {
  const stripe = useStripe();
  const elements = useElements();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!stripe || !elements) {
      return;
    }

    setIsLoading(true);

    try {
      // Step 1: Confirm the SetupIntent to collect payment method
      const { error: confirmError, setupIntent } = await stripe.confirmSetup({
        elements,
        redirect: 'if_required',
        confirmParams: {
          return_url: `${window.location.origin}/subscribe/success`,
        },
      });

      if (confirmError) {
        throw new Error(confirmError.message);
      }

      if (setupIntent?.status === 'succeeded') {
        // Step 2: Create subscription with confirmed payment method
        const subscriptionRes = await apiRequest("POST", "/api/confirm-and-subscribe", {
          setupIntentId: setupIntent.id,
        });
        
        const subscriptionData = await subscriptionRes.json();
        
        if (!subscriptionRes.ok) {
          throw new Error(subscriptionData.error || 'Failed to create subscription');
        }

        toast({
          title: "Success!",
          description: "Your Pro Punter subscription is now active!",
        });

        // Invalidate user data and subscription status to refresh premium state
        queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
        queryClient.invalidateQueries({ queryKey: ['/api/subscription/status'] });
        
        setLocation('/subscribe/success');
      }
    } catch (error: any) {
      console.error("[Subscribe] Error:", error);
      toast({
        title: "Payment Failed",
        description: error.message || "Failed to complete subscription. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <PaymentElement />
      <Button 
        type="submit" 
        disabled={!stripe || isLoading} 
        className="w-full font-mono"
        data-testid="button-submit-payment"
      >
        {isLoading ? (
          <>
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            PROCESSING...
          </>
        ) : (
          <>
            <Sparkles className="w-4 h-4 mr-2" />
            SUBSCRIBE TO PRO PUNTER
          </>
        )}
      </Button>
    </form>
  );
};

export default function Subscribe() {
  const { user, isPremium } = useAuth();
  const [clientSecret, setClientSecret] = useState("");
  const [setupIntentId, setSetupIntentId] = useState("");
  const [showPayment, setShowPayment] = useState(false);
  const [isCreatingSubscription, setIsCreatingSubscription] = useState(false);
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  // No redirect needed - we'll show premium dashboard instead

  const handleSubscribeClick = async () => {
    // Check if user is logged in
    if (!user) {
      toast({
        title: "Login Required",
        description: "Please log in to subscribe to Pro Punter.",
        variant: "destructive",
      });
      setLocation('/auth/login');
      return;
    }

    setIsCreatingSubscription(true);
    
    try {
      const res = await apiRequest("POST", "/api/create-setup-intent");
      const data = await res.json();
      
      console.log("[Subscribe] API Response:", data);
      
      if (data.clientSecret) {
        setClientSecret(data.clientSecret);
        setSetupIntentId(data.setupIntentId);
        setShowPayment(true);
      } else if (data.status === 'active') {
        toast({
          title: "Already Active",
          description: "Your subscription is already active!",
        });
        setLocation('/');
      } else {
        // Unexpected response
        console.error("[Subscribe] Unexpected response:", data);
        toast({
          title: "Setup Error",
          description: "Failed to initialize payment setup. Please try again.",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("[Subscribe] Error:", error);
      toast({
        title: "Error",
        description: "Failed to initialize subscription. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsCreatingSubscription(false);
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-background p-4 flex items-center justify-center">
        <Card className="border-2 border-foreground rounded-none max-w-md">
          <CardHeader>
            <CardTitle className="font-mono">Login Required</CardTitle>
            <CardDescription className="font-mono">
              You need to be logged in to subscribe to Pro Punter
            </CardDescription>
          </CardHeader>
          <CardFooter>
            <Link href="/auth/login">
              <Button className="font-mono w-full" data-testid="button-login">
                LOGIN
              </Button>
            </Link>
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
              PRO PUNTER DASHBOARD
            </h1>
            <p className="text-sm font-mono text-muted-foreground max-w-2xl mx-auto">
              You have full access to all premium features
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
                Your Pro Punter subscription is currently active
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono font-semibold">Early Access to AI Analysis</p>
                    <p className="text-sm text-muted-foreground font-mono">
                      Pre-match insights from The Machine
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono font-semibold">Full Punters Forecast Dashboard</p>
                    <p className="text-sm text-muted-foreground font-mono">
                      ML metrics, power rankings, Elo trends
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono font-semibold">Blue Verified Badge</p>
                    <p className="text-sm text-muted-foreground font-mono">
                      Pro status on leaderboards and chat
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Shield className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono font-semibold">Daily Streak Protection</p>
                    <p className="text-sm text-muted-foreground font-mono">
                      Shield one pick per day
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Zap className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono font-semibold">Prediction Changes</p>
                    <p className="text-sm text-muted-foreground font-mono">
                      Modify picks before matches start
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono font-semibold">Live Consensus Meter</p>
                    <p className="text-sm text-muted-foreground font-mono">
                      Real-time community percentages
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
                <Link href="/settings" className="w-full">
                  <Button variant="outline" className="w-full font-mono" data-testid="button-manage-subscription">
                    <Settings className="w-4 h-4 mr-2" />
                    MANAGE SUBSCRIPTION
                  </Button>
                </Link>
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

  // Show features landing page (no payment form yet)
  if (!showPayment) {
    return (
      <div className="min-h-screen bg-background p-4">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Header */}
          <div className="text-center space-y-3 pt-6">
            <div className="inline-block border-2 border-yellow-500 bg-yellow-500/10 px-4 py-2 mb-2">
              <p className="text-sm font-mono font-bold text-yellow-500 flex items-center gap-2 justify-center">
                <Trophy className="w-4 h-4" /> CASH PRIZES LAUNCHING APRIL 1 — $10 WEEKLY / $20 MONTHLY
              </p>
            </div>
            <h1 className="text-3xl font-mono font-bold flex items-center justify-center gap-2">
              <Sparkles className="w-7 h-7 text-yellow-500" />
              GET THE WINNING EDGE
            </h1>
            <p className="text-xl font-mono font-bold">
              $9.99<span className="text-muted-foreground">/month</span>
            </p>
            <p className="text-sm font-mono text-muted-foreground max-w-2xl mx-auto">
              Pro Punters will dominate the upcoming $10 weekly and $20 monthly cash competitions — launching April 1. Get ahead now with advanced analytics, AI insights, and tools free users don't have
            </p>
          </div>

          {/* Features Grid */}
          <Card className="border-2 border-foreground rounded-none">
            <CardHeader>
              <CardTitle className="font-mono text-lg text-center">COMPETITIVE ADVANTAGES</CardTitle>
              <CardDescription className="font-mono text-center text-xs">
                Tools to outperform free users and win the $10 weekly / $20 monthly cash prizes — launching April 1
              </CardDescription>
            </CardHeader>
            <CardContent className="grid md:grid-cols-2 gap-4 p-4">
              <div className="flex items-start gap-3">
                <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                  <BarChart3 className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-mono font-semibold">Tournament Standings Dashboard</p>
                  <p className="text-sm text-muted-foreground font-mono">
                    Real-time rank, gap to #1, scenario builder - be ready to win from day one (April 1)
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Check className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-mono font-semibold">ML Analytics Intelligence</p>
                  <p className="text-sm text-muted-foreground font-mono">
                    Power rankings, calibration curves, Elo trends - spot high-confidence picks
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Shield className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-mono font-semibold">Streak Protection</p>
                  <p className="text-sm text-muted-foreground font-mono">
                    No star loss or streak break on wrong picks (1x daily)
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Zap className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-mono font-semibold">Change Predictions</p>
                  <p className="text-sm text-muted-foreground font-mono">
                    Modify picks before kickoff - pivot when new intel surfaces
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Check className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-mono font-semibold">Early AI Analysis</p>
                  <p className="text-sm text-muted-foreground font-mono">
                    View full Machine breakdowns before matches start
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-mono font-semibold">Consensus Meter</p>
                  <p className="text-sm text-muted-foreground font-mono">
                    See AGREE/DISAGREE percentages - fade or follow the crowd
                  </p>
                </div>
              </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-3 pt-4">
              <Button
                onClick={handleSubscribeClick}
                disabled={isCreatingSubscription}
                className="w-full font-mono bg-yellow-500 text-black border border-yellow-600"
                data-testid="button-proceed-to-payment"
              >
                {isCreatingSubscription ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    LOADING...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 mr-2" />
                    SUBSCRIBE NOW - $9.99/MO
                  </>
                )}
              </Button>
              <p className="text-xs text-muted-foreground font-mono text-center">
                Cancel anytime • Secure payment by Stripe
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

  // Show payment form after user clicks subscribe
  if (!clientSecret) {
    return (
      <div className="min-h-screen bg-background p-4 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-8 h-8 animate-spin" />
          <p className="font-mono text-muted-foreground">Preparing secure payment...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-4">
      <div className="max-w-2xl mx-auto space-y-6 pt-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-mono font-bold flex items-center justify-center gap-2">
            <Sparkles className="w-6 h-6 text-yellow-500" />
            COMPLETE YOUR SUBSCRIPTION
          </h1>
          <p className="text-sm font-mono text-muted-foreground">
            $9.99/month - Cancel anytime
          </p>
        </div>

        {/* Payment Card */}
        <Card className="border-2 border-foreground rounded-none">
          <CardHeader>
            <CardTitle className="font-mono text-lg">PAYMENT DETAILS</CardTitle>
            <CardDescription className="font-mono text-sm">
              Secure payment powered by Stripe
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Elements stripe={stripePromise} options={{ clientSecret }}>
              <SubscribeForm setupIntentId={setupIntentId} />
            </Elements>
          </CardContent>
          <CardFooter className="flex-col gap-2">
            <p className="text-xs text-muted-foreground font-mono text-center">
              By subscribing, you agree to our Terms of Service and Privacy Policy.
              Cancel anytime from your account settings.
            </p>
            <Button 
              variant="ghost" 
              className="font-mono w-full" 
              onClick={() => setShowPayment(false)}
              data-testid="button-back"
            >
              ← BACK TO FEATURES
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
