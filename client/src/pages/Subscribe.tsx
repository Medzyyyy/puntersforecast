import { useStripe, Elements, PaymentElement, useElements } from '@stripe/react-stripe-js';
import { loadStripe } from '@stripe/stripe-js';
import { useEffect, useState } from 'react';
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Check, Sparkles, TrendingUp, Shield, Zap, Users, Loader2 } from "lucide-react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/useAuth";

// Initialize Stripe (from javascript_stripe blueprint)
if (!import.meta.env.VITE_STRIPE_PUBLIC_KEY) {
  throw new Error('Missing required Stripe key: VITE_STRIPE_PUBLIC_KEY');
}
const stripePromise = loadStripe(import.meta.env.VITE_STRIPE_PUBLIC_KEY);

const SubscribeForm = () => {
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

    const { error } = await stripe.confirmPayment({
      elements,
      confirmParams: {
        return_url: `${window.location.origin}/subscribe/success`,
      },
    });

    setIsLoading(false);

    if (error) {
      toast({
        title: "Payment Failed",
        description: error.message,
        variant: "destructive",
      });
    } else {
      toast({
        title: "Payment Processing",
        description: "You will be redirected to confirmation page...",
      });
      // On success, invalidate user data and subscription status to refresh premium state
      queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
      queryClient.invalidateQueries({ queryKey: ['/api/subscription/status'] });
      setLocation('/subscribe/success');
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
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  useEffect(() => {
    // Redirect if already premium
    if (isPremium) {
      toast({
        title: "Already Subscribed",
        description: "You already have an active Pro Punter subscription!",
      });
      setLocation('/');
      return;
    }

    // Create subscription as soon as the page loads
    apiRequest("POST", "/api/create-subscription")
      .then((res) => res.json())
      .then((data) => {
        if (data.clientSecret) {
          setClientSecret(data.clientSecret);
        } else if (data.status === 'active') {
          toast({
            title: "Already Active",
            description: "Your subscription is already active!",
          });
          setLocation('/');
        }
      })
      .catch((error) => {
        toast({
          title: "Error",
          description: "Failed to initialize subscription. Please try again.",
          variant: "destructive",
        });
      });
  }, [isPremium]);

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

  if (!clientSecret) {
    return (
      <div className="min-h-screen bg-background p-4 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-8 h-8 animate-spin" />
          <p className="font-mono text-muted-foreground">Loading payment details...</p>
        </div>
      </div>
    );
  }

  // Make SURE to wrap the form in <Elements> which provides the stripe context
  return (
    <div className="min-h-screen bg-background p-4">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="text-center space-y-2 pt-8">
          <h1 className="text-4xl font-mono font-bold flex items-center justify-center gap-2">
            <Sparkles className="w-8 h-8" />
            PRO PUNTER
          </h1>
          <p className="text-xl font-mono text-muted-foreground">
            $9.99/month - Unlock premium features
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          {/* Features Card */}
          <Card className="border-2 border-foreground rounded-none">
            <CardHeader>
              <CardTitle className="font-mono text-xl">WHAT YOU GET</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Check className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-mono font-semibold">Early Access to AI Analysis</p>
                  <p className="text-sm text-muted-foreground font-mono">
                    View full pre-match breakdowns from The Machine before matches start
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 border-2 border-foreground rounded-none flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Check className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-mono font-semibold">Full Analytics Dashboard</p>
                  <p className="text-sm text-muted-foreground font-mono">
                    Access ML metrics, power rankings, Elo trends, and advanced analytics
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
                    Show your Pro status on leaderboards and in chat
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
                    Shield one pick per day from breaking your streak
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
                    Modify one pick per day before the match starts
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
                    See real-time AGREE/DISAGREE percentages from the community
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Payment Card */}
          <Card className="border-2 border-foreground rounded-none">
            <CardHeader>
              <CardTitle className="font-mono text-xl">PAYMENT DETAILS</CardTitle>
              <CardDescription className="font-mono">
                Secure payment powered by Stripe
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Elements stripe={stripePromise} options={{ clientSecret }}>
                <SubscribeForm />
              </Elements>
            </CardContent>
            <CardFooter className="flex-col gap-2">
              <p className="text-xs text-muted-foreground font-mono text-center">
                By subscribing, you agree to our Terms of Service and Privacy Policy.
                Cancel anytime from your account settings.
              </p>
              <Link href="/">
                <Button variant="ghost" className="font-mono w-full" data-testid="button-back">
                  BACK TO HOME
                </Button>
              </Link>
            </CardFooter>
          </Card>
        </div>
      </div>
    </div>
  );
}
