import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Crown, Lock, Sparkles, Shield, Star } from "lucide-react";
import { Link } from "wouter";

type CosmeticType = "BADGE" | "NAME_COLOR" | "TITLE";
type CosmeticRarity = "COMMON" | "RARE" | "LEGENDARY";

interface Cosmetic {
  id: string;
  name: string;
  description: string;
  type: CosmeticType;
  rarity: CosmeticRarity;
  value: string;
  unlocked: boolean;
  equipped: boolean;
  ownershipCount: number;
}

interface CosmeticsResponse {
  cosmetics: Cosmetic[];
  totalUsers: number;
}

export default function Cosmetics() {
  const [selectedTab, setSelectedTab] = useState<"all" | "badges" | "titles" | "colors">("all");

  const { data, isLoading } = useQuery<CosmeticsResponse>({
    queryKey: ["/api/cosmetics"],
  });

  if (isLoading) {
    return (
      <div className="container mx-auto px-4 py-6 max-w-4xl">
        <div className="flex items-center justify-center min-h-screen">
          <div className="text-sm text-muted-foreground font-mono">LOADING COSMETICS VAULT...</div>
        </div>
      </div>
    );
  }

  const cosmetics = data?.cosmetics || [];
  const totalUsers = data?.totalUsers || 0;

  const totalUnlocked = cosmetics.filter((c) => c.unlocked).length;
  const totalCosmetics = cosmetics.length;
  const completionRate = totalCosmetics > 0 ? Math.round((totalUnlocked / totalCosmetics) * 100) : 0;

  const getRarityBadgeVariant = (rarity: CosmeticRarity): "default" | "secondary" | "destructive" => {
    switch (rarity) {
      case "LEGENDARY":
        return "destructive";
      case "RARE":
        return "default";
      default:
        return "secondary";
    }
  };

  const getIconForType = (type: CosmeticType) => {
    switch (type) {
      case "BADGE":
        return Shield;
      case "TITLE":
        return Crown;
      case "NAME_COLOR":
        return Sparkles;
    }
  };

  const filteredCosmetics = cosmetics.filter((cosmetic) => {
    if (selectedTab === "all") return true;
    if (selectedTab === "badges") return cosmetic.type === "BADGE";
    if (selectedTab === "titles") return cosmetic.type === "TITLE";
    if (selectedTab === "colors") return cosmetic.type === "NAME_COLOR";
    return true;
  });

  const renderCosmeticPreview = (cosmetic: Cosmetic) => {
    const Icon = getIconForType(cosmetic.type);

    if (cosmetic.type === "NAME_COLOR") {
      return (
        <div className="flex items-center gap-2 p-3 bg-muted border border-border font-mono">
          <Sparkles className="h-4 w-4" />
          <span
            className="text-sm font-mono font-bold"
            style={{ color: cosmetic.value }}
          >
            YourUsername
          </span>
        </div>
      );
    }

    if (cosmetic.type === "TITLE") {
      return (
        <div className="flex items-center gap-2 p-3 bg-muted border border-border font-mono">
          <Crown className="h-4 w-4" />
          <span className="text-xs font-mono text-muted-foreground">
            {cosmetic.value}
          </span>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-2 p-3 bg-muted border border-border font-mono">
        <Icon className="h-4 w-4" />
        <span className="text-xs font-mono">{cosmetic.name}</span>
      </div>
    );
  };

  const getOwnershipPercentage = (count: number) => {
    if (totalUsers === 0) return 0;
    return Math.round((count / totalUsers) * 100);
  };

  return (
    <div className="container mx-auto px-4 py-6 max-w-4xl">
      {/* Hero Section */}
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-2">
          <Crown className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-mono font-bold">COSMETICS VAULT</h1>
        </div>
        <p className="text-sm text-muted-foreground font-mono mb-4">
          Exclusive rewards for Pro Punters. Unlock badges, titles, and name colors through daily bounty completions.
        </p>

        {/* Stats Row - Zero border radius divs */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="border border-border bg-card p-4" data-testid="card-cosmetics-collection">
            <div className="text-xs text-muted-foreground font-mono mb-1">YOUR COLLECTION</div>
            <div className="text-2xl font-mono font-bold">
              {totalUnlocked}/{totalCosmetics}
            </div>
            <div className="text-xs text-muted-foreground font-mono mt-1">
              {completionRate}% Complete
            </div>
          </div>

          <div className="border border-border bg-card p-4" data-testid="card-exclusive-access">
            <div className="text-xs text-muted-foreground font-mono mb-1">STATUS</div>
            <div className="text-sm font-mono font-bold text-primary flex items-center gap-1">
              <Lock className="h-3 w-3" />
              PREMIUM ONLY
            </div>
            <div className="text-xs text-muted-foreground font-mono mt-1">
              40% drop rate per bounty
            </div>
          </div>
        </div>

        {/* Premium CTA - Zero border radius */}
        {totalUnlocked === 0 && (
          <div className="bg-primary/5 border border-primary/20 p-4" data-testid="card-premium-cta">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1">
                <div className="text-sm font-mono font-bold mb-1">Unlock Exclusive Cosmetics</div>
                <div className="text-xs text-muted-foreground font-mono">
                  Premium users earn cosmetic rewards from bounty completions (40% chance). Build your collection and stand out.
                </div>
              </div>
              <Link href="/subscribe">
                <Button size="sm" data-testid="button-upgrade-premium" className="font-mono shrink-0">
                  Upgrade
                </Button>
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* Filter Tabs - Custom implementation with zero border radius */}
      <div className="mb-4">
        <div className="grid grid-cols-4 gap-2 bg-muted p-1 border border-border" data-testid="tabs-cosmetic-filter">
          <button
            onClick={() => setSelectedTab("all")}
            className={`px-3 py-2 text-sm font-mono font-medium transition-colors hover-elevate active-elevate-2 ${
              selectedTab === "all" ? "bg-background border border-border" : "bg-transparent"
            }`}
            data-testid="tab-all"
          >
            All
          </button>
          <button
            onClick={() => setSelectedTab("badges")}
            className={`px-3 py-2 text-sm font-mono font-medium transition-colors hover-elevate active-elevate-2 ${
              selectedTab === "badges" ? "bg-background border border-border" : "bg-transparent"
            }`}
            data-testid="tab-badges"
          >
            Badges
          </button>
          <button
            onClick={() => setSelectedTab("titles")}
            className={`px-3 py-2 text-sm font-mono font-medium transition-colors hover-elevate active-elevate-2 ${
              selectedTab === "titles" ? "bg-background border border-border" : "bg-transparent"
            }`}
            data-testid="tab-titles"
          >
            Titles
          </button>
          <button
            onClick={() => setSelectedTab("colors")}
            className={`px-3 py-2 text-sm font-mono font-medium transition-colors hover-elevate active-elevate-2 ${
              selectedTab === "colors" ? "bg-background border border-border" : "bg-transparent"
            }`}
            data-testid="tab-colors"
          >
            Colors
          </button>
        </div>
      </div>

      {/* Cosmetics Grid - Zero border radius */}
      <div className="grid gap-3">
        {filteredCosmetics.map((cosmetic) => {
          const ownershipPct = getOwnershipPercentage(cosmetic.ownershipCount);

          return (
            <div
              key={cosmetic.id}
              className={`border border-border bg-card p-4 ${cosmetic.unlocked ? "" : "opacity-60"}`}
              data-testid={`card-cosmetic-${cosmetic.id}`}
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="text-sm font-mono font-bold">{cosmetic.name}</span>
                    <Badge
                      variant={getRarityBadgeVariant(cosmetic.rarity)}
                      className="text-xs font-mono"
                      data-testid={`badge-rarity-${cosmetic.rarity.toLowerCase()}`}
                    >
                      {cosmetic.rarity}
                    </Badge>
                    {!cosmetic.unlocked && (
                      <Lock className="h-3 w-3 text-muted-foreground" data-testid="icon-locked" />
                    )}
                    {cosmetic.equipped && (
                      <Star className="h-3 w-3 text-primary fill-primary" data-testid="icon-equipped" />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground font-mono mb-2">
                    {cosmetic.description}
                  </p>

                  {/* Ownership Stats - FOMO */}
                  <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono flex-wrap">
                    <span data-testid={`text-ownership-count-${cosmetic.id}`}>
                      {cosmetic.ownershipCount} users own this ({ownershipPct}%)
                    </span>
                    {ownershipPct > 0 && ownershipPct < 10 && (
                      <Badge variant="secondary" className="text-xs font-mono">
                        ULTRA RARE
                      </Badge>
                    )}
                    {ownershipPct >= 10 && ownershipPct < 25 && (
                      <Badge variant="secondary" className="text-xs font-mono">
                        RARE
                      </Badge>
                    )}
                  </div>
                </div>
              </div>

              {/* Preview */}
              {renderCosmeticPreview(cosmetic)}

              {/* Locked State */}
              {!cosmetic.unlocked && (
                <div className="mt-3 p-2 bg-muted/50 border border-border">
                  <div className="text-xs text-muted-foreground font-mono text-center">
                    <Lock className="h-3 w-3 inline mr-1" />
                    Unlock through premium bounty completions
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {filteredCosmetics.length === 0 && (
        <div className="text-center py-12">
          <div className="text-sm text-muted-foreground font-mono">No cosmetics in this category</div>
        </div>
      )}
    </div>
  );
}
