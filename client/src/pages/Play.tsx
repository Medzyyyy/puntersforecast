import { useQuery } from "@tanstack/react-query";
import { PredictionCard } from "@/components/PredictionCard";
import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";
import { Onboarding } from "@/components/Onboarding";
import { apiRequest } from "@/lib/queryClient";

export default function Play() {
  const { user, isAuthenticated } = useAuth();
  const [refreshKey, setRefreshKey] = useState(0);
  const [showOnboarding, setShowOnboarding] = useState(false);

  useEffect(() => {
    if (user && !user.onboardingCompleted) {
      setShowOnboarding(true);
    }
  }, [user]);

  const handleOnboardingComplete = async () => {
    try {
      await apiRequest("POST", "/api/user/complete-onboarding", {});
      setShowOnboarding(false);
      window.location.reload();
    } catch (error) {
      console.error("Failed to complete onboarding:", error);
      setShowOnboarding(false);
    }
  };

  const { data: prediction, isLoading, error } = useQuery<any>({
    queryKey: ["/api/predictions/random", refreshKey],
    enabled: true,
  });

  const handleRefresh = () => {
    setRefreshKey(prev => prev + 1);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-muted-foreground font-mono">Loading...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-muted-foreground font-mono">Failed to load prediction</div>
      </div>
    );
  }

  if (!prediction) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-muted-foreground font-mono">No predictions available</div>
      </div>
    );
  }

  if (prediction.endOfDay) {
    return (
      <div className="flex flex-col h-[calc(100vh-4rem)]">
        <div className="sticky top-0 z-50 bg-background border-b border-border">
          <div className="container mx-auto px-4 py-6 text-center">
            <h1 className="text-4xl font-mono font-bold" data-testid="text-page-title">
              THE MACHINE
            </h1>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center">
          <div className="max-w-md text-center space-y-4 px-4">
            <div className="text-2xl font-mono font-bold" data-testid="text-end-of-day-title">
              That's all for today!
            </div>
            <div className="text-muted-foreground font-mono" data-testid="text-end-of-day-message">
              Check back tomorrow for more predictions.
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <Onboarding open={showOnboarding} onComplete={handleOnboardingComplete} />
      
      <div className="flex flex-col h-[calc(100vh-4rem)]">
        <div className="sticky top-0 z-50 bg-background border-b border-border">
          <div className="container mx-auto px-4 py-6 text-center">
            <h1 className="text-4xl font-mono font-bold" data-testid="text-page-title">
              THE MACHINE
            </h1>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="container mx-auto px-4 py-8">
            <div className="max-w-2xl mx-auto space-y-4">
              <PredictionCard data={prediction} isAuthenticated={isAuthenticated} />
              
              <div className="flex justify-center">
                <Button
                  onClick={handleRefresh}
                  variant="outline"
                  className="gap-2 hover-elevate active-elevate-2"
                  data-testid="button-refresh"
                >
                  <RefreshCw className="h-4 w-4" />
                  Next Prediction
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
