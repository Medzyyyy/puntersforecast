import { useQuery } from "@tanstack/react-query";
import { PredictionCard } from "@/components/PredictionCard";
import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";

export default function Home() {
  const { isAuthenticated } = useAuth();
  const [refreshKey, setRefreshKey] = useState(0);

  const { data: prediction, isLoading, error } = useQuery<any>({
    queryKey: ["/api/predictions/random", refreshKey],
    enabled: true, // Always enabled, works for both auth and non-auth users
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

  return (
    <div className="container mx-auto py-8 px-4">
      <div className="text-center mb-8">
        <h1 className="text-4xl font-mono font-bold mb-2" data-testid="text-page-title">
          THE MACHINE
        </h1>
        <p className="text-muted-foreground font-mono">Daily predictions from the AI</p>
      </div>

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
  );
}
