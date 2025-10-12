import { useState, useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { ChatDrawer } from "./ChatDrawer";
import { MessageSquare } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { isUnauthorizedError } from "@/lib/authUtils";

interface PredictionData {
  match: {
    id: string;
    sport: string;
    league: string;
    homeTeam: string;
    awayTeam: string;
    startTime: string;
    status: string;
  };
  prediction: {
    machinePick: string;
    confidencePct: number;
    rationaleBullets: string[];
  };
  isGold: boolean;
  userPick?: {
    choice: string;
  };
  communityStats?: {
    agreeCount: number;
    disagreeCount: number;
    totalCount: number;
    agreePercent: number;
    disagreePercent: number;
  };
}

function useCountdown(targetDate: string) {
  const [timeLeft, setTimeLeft] = useState("");

  useEffect(() => {
    const calculateTimeLeft = () => {
      const now = new Date().getTime();
      const target = new Date(targetDate).getTime();
      const difference = target - now;

      if (difference <= 0) {
        return "Match has started";
      }

      const days = Math.floor(difference / (1000 * 60 * 60 * 24));
      const hours = Math.floor((difference % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const minutes = Math.floor((difference % (1000 * 60 * 60)) / (1000 * 60));

      if (days > 0) {
        return `Starts in ${days}d ${hours}h`;
      } else if (hours > 0) {
        return `Starts in ${hours}h ${minutes}m`;
      } else if (minutes > 0) {
        return `Starts in ${minutes}m`;
      } else {
        return "Starting soon";
      }
    };

    setTimeLeft(calculateTimeLeft());
    const timer = setInterval(() => {
      setTimeLeft(calculateTimeLeft());
    }, 60000); // Update every minute

    return () => clearInterval(timer);
  }, [targetDate]);

  return timeLeft;
}

export function PredictionCard({ data, isAuthenticated, showAnalysis = false, onPickSuccess }: { data: PredictionData; isAuthenticated: boolean; showAnalysis?: boolean; onPickSuccess?: () => void }) {
  const { toast } = useToast();
  const [chatOpen, setChatOpen] = useState(false);
  const countdown = useCountdown(data.match.startTime);

  const pickMutation = useMutation({
    mutationFn: async (choice: "AGREE" | "DISAGREE") => {
      const response = await apiRequest("POST", "/api/picks", {
        matchId: data.match.id,
        choice,
      });
      return await response.json();
    },
    onSuccess: () => {
      // Invalidate both endpoints to ensure UI refreshes
      queryClient.invalidateQueries({ queryKey: ["/api/predictions/spotlight"] });
      queryClient.invalidateQueries({ queryKey: ["/api/predictions/random"] });
      toast({
        title: "Pick recorded",
        description: "Your prediction is locked.",
      });
      
      // Trigger parent component to load next prediction after toast is visible
      if (onPickSuccess) {
        setTimeout(() => {
          onPickSuccess();
        }, 1500);
      }
    },
    onError: (error) => {
      console.error("Pick mutation error:", error);
      if (isUnauthorizedError(error as Error)) {
        toast({
          title: "Unauthorized",
          description: "You are logged out. Logging in again...",
          variant: "destructive",
        });
        setTimeout(() => {
          window.location.href = "/api/login";
        }, 500);
        return;
      }
      toast({
        title: "Error",
        description: "Failed to record pick. Try again.",
        variant: "destructive",
      });
    },
  });

  const hasPicked = isAuthenticated && !!data.userPick;
  const formattedDate = new Date(data.match.startTime).toLocaleString();

  return (
    <Card className="max-w-2xl mx-auto">
      <CardHeader>
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="text-base font-mono text-muted-foreground" data-testid="text-countdown">
              {countdown}
            </div>
            <CardTitle className="text-2xl font-mono" data-testid="text-match-title">
              {data.match.homeTeam} @ {data.match.awayTeam}
            </CardTitle>
          </div>
          <Sheet open={chatOpen} onOpenChange={setChatOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                data-testid="button-open-chat"
                className="hover-elevate active-elevate-2"
              >
                <MessageSquare className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-full sm:max-w-md p-0">
              <ChatDrawer
                matchId={data.match.id}
                matchTitle={`${data.match.homeTeam} @ ${data.match.awayTeam}`}
                status={data.match.status}
                userHasPicked={hasPicked}
              />
            </SheetContent>
          </Sheet>
        </div>

        {data.isGold && (
          <Badge className="w-fit bg-yellow-600 dark:bg-yellow-500 text-black font-mono" data-testid="badge-gold">
            [ GOLD ] 5 stars!
          </Badge>
        )}
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="text-center py-2">
          <div className="text-sm font-mono text-muted-foreground mb-1">The Machine predicts</div>
          <div className={`text-2xl font-mono font-bold ${data.isGold ? "text-yellow-600 dark:text-yellow-500" : "text-foreground"}`} data-testid="text-machine-pick">
            {data.prediction.machinePick === "HOME" ? data.match.homeTeam : data.match.awayTeam}
          </div>
        </div>

        {!isAuthenticated && (
          <div className="pt-4">
            <Button
              asChild
              className="w-full font-mono text-sm hover-elevate active-elevate-2"
              size="lg"
              data-testid="button-login-cta"
            >
              <a href="/signup">
                Sign up to beat the machine
              </a>
            </Button>
          </div>
        )}

        {isAuthenticated && !hasPicked && (
          <div className="flex gap-3 pt-2">
            <Button
              className="flex-1 font-mono text-base hover-elevate active-elevate-2"
              onClick={() => pickMutation.mutate("AGREE")}
              disabled={pickMutation.isPending}
              data-testid="button-agree"
            >
              [ AGREE ]
            </Button>
            <Button
              variant="secondary"
              className="flex-1 font-mono text-base hover-elevate active-elevate-2"
              onClick={() => pickMutation.mutate("DISAGREE")}
              disabled={pickMutation.isPending}
              data-testid="button-disagree"
            >
              [ DISAGREE ]
            </Button>
          </div>
        )}

        {hasPicked && (
          <div className="space-y-3 pt-2">
            <div className="text-center font-mono text-muted-foreground" data-testid="text-locked">
              Your prediction is locked.
            </div>

            {data.communityStats && (
              <div className="p-4 border border-border">
                <div className="font-mono text-sm" data-testid="text-community-stats">
                  Community:{" "}
                  {data.communityStats.totalCount >= 25 ? (
                    <>
                      Agree {data.communityStats.agreePercent}% • Disagree{" "}
                      {data.communityStats.disagreePercent}% (n={data.communityStats.totalCount})
                    </>
                  ) : (
                    <>
                      Agree {data.communityStats.agreeCount} • Disagree{" "}
                      {data.communityStats.disagreeCount}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
