import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Crown, Shield, Zap, Eye, Users, TrendingUp } from "lucide-react";
import { Link } from "wouter";

interface PremiumBenefitsProps {
  compact?: boolean;
}

export function PremiumBenefits({ compact = false }: PremiumBenefitsProps) {
  // Hide premium upgrade CTAs until Stripe is configured
  // Users can still be granted premium via admin panel
  return null;

  if (compact) {
    return (
      <Card className="bg-gradient-to-br from-primary/5 to-primary/10 border-primary/20" data-testid="card-premium-benefits">
        <CardContent className="pt-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Crown className="h-5 w-5 text-primary" />
              <div>
                <div className="text-sm font-mono font-bold">Upgrade to Pro Punter</div>
                <div className="text-xs text-muted-foreground">Unlock information advantage</div>
              </div>
            </div>
            <Link href="/premium">
              <Button size="sm" data-testid="button-upgrade-premium" className="font-mono">
                View Benefits
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="bg-gradient-to-br from-primary/5 to-primary/10 border-primary/20" data-testid="card-premium-benefits">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Crown className="h-5 w-5 text-primary" />
          <CardTitle className="text-sm font-mono">PRO PUNTER BENEFITS</CardTitle>
          <Badge variant="default" className="text-xs font-mono">
            $9.99/mo
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="text-xs text-muted-foreground font-mono mb-3">
          Get the information advantage. Premium users have better tools, not more stars.
        </div>

        <div className="space-y-2">
          <div className="text-xs font-mono text-muted-foreground mb-2">ALWAYS-ON INFORMATION</div>
          
          <div className="flex items-start gap-2 p-2 bg-muted/50 border border-border">
            <Eye className="h-3 w-3 mt-0.5 text-primary" />
            <div className="flex-1">
              <div className="text-xs font-mono font-semibold">Unlimited AI Analysis</div>
              <div className="text-xs text-muted-foreground">Never locked out of The Machine's insights</div>
            </div>
          </div>

          <div className="flex items-start gap-2 p-2 bg-muted/50 border border-border">
            <Users className="h-3 w-3 mt-0.5 text-primary" />
            <div className="flex-1">
              <div className="text-xs font-mono font-semibold">Unlimited Consensus View</div>
              <div className="text-xs text-muted-foreground">See what the crowd picks instantly</div>
            </div>
          </div>

          <div className="flex items-start gap-2 p-2 bg-muted/50 border border-border">
            <TrendingUp className="h-3 w-3 mt-0.5 text-primary" />
            <div className="flex-1">
              <div className="text-xs font-mono font-semibold">Full Analytics Dashboard</div>
              <div className="text-xs text-muted-foreground">Advanced stats and trends</div>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-mono text-muted-foreground mb-2">TACTICAL POWER-UPS</div>
          
          <div className="flex items-start gap-2 p-2 bg-muted/50 border border-border">
            <Shield className="h-3 w-3 mt-0.5 text-primary" />
            <div className="flex-1">
              <div className="text-xs font-mono font-semibold">Safety Net (2/week)</div>
              <div className="text-xs text-muted-foreground">Convert a loss to a push - no stars lost</div>
            </div>
          </div>

          <div className="flex items-start gap-2 p-2 bg-muted/50 border border-border">
            <Zap className="h-3 w-3 mt-0.5 text-primary" />
            <div className="flex-1">
              <div className="text-xs font-mono font-semibold">Second Chance (1/day)</div>
              <div className="text-xs text-muted-foreground">Undo one pick per day</div>
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-border/50">
          <div className="text-xs font-mono text-muted-foreground mb-3">
            ⚡ Free users can earn power-ups through daily challenges
          </div>
          <Link href="/premium">
            <Button className="w-full font-mono" data-testid="button-upgrade-premium">
              Upgrade to Pro Punter
            </Button>
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
