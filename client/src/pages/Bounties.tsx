import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { isUnauthorizedError } from "@/lib/authUtils";
import { 
  Trophy, 
  Target, 
  TrendingUp, 
  Award, 
  Zap, 
  CheckCircle2, 
  Lock, 
  AlertCircle, 
  Crown 
} from "lucide-react";

// Feature flag: Enable Bounties System
const ENABLE_BOUNTIES = import.meta.env.VITE_ENABLE_BOUNTIES === 'true';

interface Bounty {
  id: string;
  type: string;
  title: string;
  description: string;
  target: number;
  rarity: 'common' | 'rare';
}

interface ActiveBounty {
  id: string;
  slot: number;
  bountyId: string;
  status: 'ACTIVE' | 'COMPLETED' | 'FAILED';
  progress: number;
  target: number;
  bounty: Bounty;
  powerUpAwarded?: {
    type: string;
    rarity: string;
  };
}

const rarityColors = {
  common: "bg-blue-500/20 text-blue-400 border-blue-500/30",
  rare: "bg-purple-500/20 text-purple-400 border-purple-500/30",
};

const rarityIcons = {
  common: <Zap className="w-4 h-4" />,
  rare: <Crown className="w-4 h-4" />,
};

export default function Bounties() {
  const { isAuthenticated, isPremium } = useAuth();
  const { showLoginModal } = useAuthModal();
  const { toast } = useToast();

  // Redirect if feature is disabled
  if (!ENABLE_BOUNTIES) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-6">
        <AlertCircle className="w-16 h-16 text-muted-foreground mb-4" />
        <h2 className="font-mono text-2xl mb-2">BOUNTIES UNAVAILABLE</h2>
        <p className="text-muted-foreground text-center">
          This feature is currently disabled.
        </p>
      </div>
    );
  }

  // Fetch daily bounties
  const { data: dailyBounties, isLoading: loadingDaily } = useQuery<Bounty[]>({
    queryKey: ['/api/bounties/daily'],
    enabled: isAuthenticated,
  });

  // Fetch bounty progress (all statuses)
  const { data: progressData, isLoading: loadingProgress } = useQuery<{
    bounties: ActiveBounty[];
    date: string;
  }>({
    queryKey: ['/api/bounties/progress'],
    enabled: isAuthenticated,
  });

  // Extract active bounties from progress data
  const activeBounties = progressData?.bounties.filter(b => b.status === 'ACTIVE') || [];
  const completedBounties = progressData?.bounties.filter(b => b.status === 'COMPLETED') || [];
  const failedBounties = progressData?.bounties.filter(b => b.status === 'FAILED') || [];
  const allBounties = progressData?.bounties || [];

  // Track selected slot for premium users
  const [selectedSlot, setSelectedSlot] = useState<number>(1);
  
  // Get available slots for premium users
  const usedSlots = activeBounties.map(b => b.slot);
  const availableSlots = isPremium 
    ? [1, 2].filter(s => !usedSlots.includes(s))
    : usedSlots.includes(1) ? [] : [1];
  
  // Auto-select first available slot whenever availableSlots changes
  useEffect(() => {
    if (availableSlots.length > 0 && !availableSlots.includes(selectedSlot)) {
      setSelectedSlot(availableSlots[0]);
    }
  }, [availableSlots.join(','), selectedSlot]);

  // Select bounty mutation
  const selectBountyMutation = useMutation({
    mutationFn: async ({ bountyId, slot }: { bountyId: string; slot: number }) => {
      const response = await apiRequest("POST", "/api/bounties/select", {
        bountyId,
        slot,
      });
      return await response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/bounties/progress'] });
      toast({
        title: "✅ Bounty Selected",
        description: "Start making picks to track your progress!",
      });
    },
    onError: (error: Error) => {
      if (isUnauthorizedError(error)) {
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
        description: error.message || "Failed to select bounty. Try again.",
        variant: "destructive",
      });
    },
  });

  const handleSelectBounty = (bountyId: string) => {
    if (!isAuthenticated) {
      showLoginModal();
      return;
    }
    selectBountyMutation.mutate({ bountyId, slot: selectedSlot });
  };

  if (!isAuthenticated) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-6">
        <Lock className="w-16 h-16 text-muted-foreground mb-4" />
        <h2 className="font-mono text-2xl mb-2">LOGIN REQUIRED</h2>
        <p className="text-muted-foreground mb-6 text-center">
          Sign in to access daily bounties and earn power-ups
        </p>
        <Button onClick={showLoginModal} data-testid="button-login">
          Log In
        </Button>
      </div>
    );
  }

  const activeCount = activeBounties?.filter(b => b.status === 'ACTIVE').length || 0;
  const maxSlots = isPremium ? 2 : 1;
  const canSelectMore = activeCount < maxSlots;

  return (
    <div className="container max-w-4xl mx-auto p-4 space-y-6">
      {/* Header */}
      <div className="space-y-2">
        <h1 className="font-mono text-3xl font-bold flex items-center gap-2">
          <Target className="w-8 h-8" />
          DAILY BOUNTIES
        </h1>
        <p className="text-muted-foreground font-mono text-sm">
          Complete challenges to earn power-ups. Choose {maxSlots} bounty per day{isPremium && ' (Premium: 2 slots)'}.
        </p>
      </div>

      {/* Active Bounties Section */}
      {activeBounties && activeBounties.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-mono text-xl font-bold flex items-center gap-2">
            <TrendingUp className="w-5 h-5" />
            YOUR ACTIVE BOUNTIES
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {activeBounties.map((active) => (
              <Card key={active.id} className="border-2 border-primary/30" data-testid={`card-active-bounty-${active.slot}`}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <CardTitle className="font-mono text-lg flex items-center gap-2">
                        {active.bounty.title}
                        {isPremium && (
                          <Badge variant="outline" className="text-xs">
                            SLOT {active.slot}
                          </Badge>
                        )}
                      </CardTitle>
                      <p className="text-sm text-muted-foreground mt-1">
                        {active.bounty.description}
                      </p>
                    </div>
                    <Badge 
                      variant="outline" 
                      className={rarityColors[active.bounty.rarity]}
                    >
                      {rarityIcons[active.bounty.rarity]}
                      <span className="ml-1">{active.bounty.rarity.toUpperCase()}</span>
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm font-mono">
                      <span>Progress</span>
                      <span className="font-bold">
                        {active.progress} / {active.target}
                      </span>
                    </div>
                    <Progress 
                      value={(active.progress / active.target) * 100} 
                      className="h-2" 
                      data-testid={`progress-bounty-${active.slot}`}
                    />
                  </div>
                  
                  {active.status === 'COMPLETED' && active.powerUpAwarded && (
                    <div className="flex items-center gap-2 p-2 bg-green-500/10 border border-green-500/30">
                      <CheckCircle2 className="w-4 h-4 text-green-400" />
                      <span className="text-sm font-mono text-green-400">
                        COMPLETED! Earned: {active.powerUpAwarded.type}
                      </span>
                    </div>
                  )}
                  
                  {active.status === 'FAILED' && (
                    <div className="flex items-center gap-2 p-2 bg-red-500/10 border border-red-500/30">
                      <AlertCircle className="w-4 h-4 text-red-400" />
                      <span className="text-sm font-mono text-red-400">
                        FAILED - Try a different bounty tomorrow
                      </span>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Available Bounties Section */}
      {dailyBounties && dailyBounties.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-mono text-xl font-bold flex items-center gap-2">
              <Trophy className="w-5 h-5" />
              TODAY'S BOUNTIES
            </h2>
            {!canSelectMore && (
              <Badge variant="outline" className="font-mono">
                {maxSlots}/{maxSlots} ACTIVE
              </Badge>
            )}
          </div>
          
          {!canSelectMore && (
            <div className="p-3 bg-muted/50 border border-border">
              <p className="text-sm text-muted-foreground font-mono">
                {isPremium 
                  ? "Both bounty slots are active. Complete or abandon one to select a new bounty."
                  : "You have an active bounty. Complete it first or upgrade to Premium for 2 slots."}
              </p>
            </div>
          )}
          
          {/* Slot Selection for Premium Users */}
          {isPremium && canSelectMore && availableSlots.length > 1 && (
            <div className="p-3 border border-primary/30 bg-primary/5">
              <div className="font-mono text-sm font-bold mb-2">SELECT SLOT:</div>
              <div className="flex gap-2">
                {availableSlots.map(slot => (
                  <Button
                    key={slot}
                    variant={selectedSlot === slot ? 'default' : 'outline'}
                    onClick={() => setSelectedSlot(slot)}
                    className="flex-1 font-mono"
                    data-testid={`button-slot-${slot}`}
                  >
                    SLOT {slot}
                  </Button>
                ))}
              </div>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {dailyBounties.map((bounty) => {
              const isActive = activeBounties?.some(a => a.bountyId === bounty.id);
              
              return (
                <Card 
                  key={bounty.id} 
                  className={isActive ? "opacity-50" : ""}
                  data-testid={`card-bounty-${bounty.id}`}
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <CardTitle className="font-mono text-lg">
                        {bounty.title}
                      </CardTitle>
                      <Badge 
                        variant="outline" 
                        className={rarityColors[bounty.rarity]}
                      >
                        {rarityIcons[bounty.rarity]}
                        <span className="ml-1">{bounty.rarity.toUpperCase()}</span>
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-sm text-muted-foreground">
                      {bounty.description}
                    </p>
                    
                    <div className="flex items-center gap-2 text-sm font-mono">
                      <Award className="w-4 h-4 text-primary" />
                      <span>Target: {bounty.target}</span>
                    </div>
                    
                    <div className="pt-2 border-t border-border">
                      <p className="text-xs text-muted-foreground mb-2">
                        REWARD: Random power-up ({bounty.rarity === 'rare' ? '30%' : '70%'} {bounty.rarity})
                      </p>
                      
                      {isActive ? (
                        <Button 
                          disabled 
                          className="w-full font-mono"
                          data-testid={`button-select-${bounty.id}`}
                        >
                          ACTIVE
                        </Button>
                      ) : (
                        <Button
                          onClick={() => handleSelectBounty(bounty.id)}
                          disabled={!canSelectMore || selectBountyMutation.isPending}
                          className="w-full font-mono"
                          data-testid={`button-select-${bounty.id}`}
                        >
                          {selectBountyMutation.isPending ? 'SELECTING...' : 'SELECT BOUNTY'}
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {loadingDaily && loadingProgress && (
        <div className="text-center py-12">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          <p className="mt-4 text-muted-foreground font-mono">Loading bounties...</p>
        </div>
      )}
    </div>
  );
}
