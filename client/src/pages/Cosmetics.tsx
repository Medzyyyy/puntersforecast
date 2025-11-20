import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Crown, Lock, Sparkles, Shield, Star, Eye } from "lucide-react";

type CosmeticType = "BADGE" | "COLOR" | "TITLE";
type CosmeticRarity = "COMMON" | "RARE" | "LEGENDARY";

interface Cosmetic {
  id: string;
  name: string;
  description: string;
  type: CosmeticType;
  rarity: CosmeticRarity;
  cssData: Record<string, any>;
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
  const [previewCosmetic, setPreviewCosmetic] = useState<Cosmetic | null>(null);

  const { data, isLoading } = useQuery<CosmeticsResponse>({
    queryKey: ["/api/cosmetics"],
  });

  const { data: userData } = useQuery<{ username: string }>({
    queryKey: ["/api/auth/user"],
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
  const username = userData?.username || "YourUsername";

  const totalUnlocked = cosmetics.filter((c) => c.unlocked).length;
  const totalCosmetics = cosmetics.length;
  const completionRate = totalCosmetics > 0 ? Math.round((totalUnlocked / totalCosmetics) * 100) : 0;

  const getRarityClass = (rarity: CosmeticRarity) => {
    switch (rarity) {
      case "LEGENDARY":
        return "bg-destructive/10 border-destructive text-destructive";
      case "RARE":
        return "bg-primary/10 border-primary text-primary";
      default:
        return "bg-muted border-border text-muted-foreground";
    }
  };

  const getIconForType = (type: CosmeticType) => {
    switch (type) {
      case "BADGE":
        return Shield;
      case "TITLE":
        return Crown;
      case "COLOR":
        return Sparkles;
      default:
        return Shield;
    }
  };

  const filteredCosmetics = cosmetics.filter((cosmetic) => {
    if (selectedTab === "all") return true;
    if (selectedTab === "badges") return cosmetic.type === "BADGE";
    if (selectedTab === "titles") return cosmetic.type === "TITLE";
    if (selectedTab === "colors") return cosmetic.type === "COLOR";
    return true;
  });

  const renderCosmeticPreview = (cosmetic: Cosmetic) => {
    const Icon = getIconForType(cosmetic.type);

    if (cosmetic.type === "COLOR") {
      return (
        <div className="flex items-center gap-2 p-3 bg-muted border border-border font-mono">
          <Sparkles className="h-4 w-4" />
          <span
            className="text-sm font-mono font-bold"
            style={{ color: cosmetic.cssData?.textColor || "#ffffff" }}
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
            {cosmetic.cssData?.display || cosmetic.name}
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
    <div className="container mx-auto px-4 py-6 max-w-4xl font-mono">
      {/* Hero Section */}
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-2">
          <Crown className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-mono font-bold">COSMETICS VAULT</h1>
        </div>
        <p className="text-sm text-muted-foreground font-mono mb-4">
          Exclusive rewards for Pro Punters. Unlock badges, titles, and name colors through daily bounty completions.
        </p>

        {/* Stats Row */}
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
      </div>

      {/* Filter Tabs */}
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

      {/* Cosmetics Grid */}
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
                    <span
                      className={`px-2 py-0.5 text-xs font-mono border ${getRarityClass(cosmetic.rarity)}`}
                      data-testid={`badge-rarity-${cosmetic.rarity.toLowerCase()}`}
                    >
                      {cosmetic.rarity}
                    </span>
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

                  {/* Ownership Stats */}
                  <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono flex-wrap">
                    <span data-testid={`text-ownership-count-${cosmetic.id}`}>
                      {cosmetic.ownershipCount} users own this ({ownershipPct}%)
                    </span>
                    {ownershipPct > 0 && ownershipPct < 10 && (
                      <span className="px-2 py-0.5 bg-secondary border border-border text-xs font-mono">
                        ULTRA RARE
                      </span>
                    )}
                    {ownershipPct >= 10 && ownershipPct < 25 && (
                      <span className="px-2 py-0.5 bg-secondary border border-border text-xs font-mono">
                        RARE
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Preview */}
              {renderCosmeticPreview(cosmetic)}

              {/* Preview Button */}
              <button
                onClick={() => setPreviewCosmetic(cosmetic)}
                className="mt-3 w-full p-2 bg-background border border-border text-sm font-mono hover-elevate active-elevate-2 flex items-center justify-center gap-2"
                data-testid={`button-preview-${cosmetic.id}`}
              >
                <Eye className="h-3 w-3" />
                Preview on Username
              </button>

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

      {/* Preview Modal */}
      {previewCosmetic && (
        <div
          className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
          onClick={() => setPreviewCosmetic(null)}
          data-testid="modal-preview"
        >
          <div
            className="bg-background border border-border p-6 max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-mono font-bold">Preview: {previewCosmetic.name}</h2>
              <button
                onClick={() => setPreviewCosmetic(null)}
                className="text-muted-foreground hover-elevate active-elevate-2 p-2"
                data-testid="button-close-preview"
              >
                ✕
              </button>
            </div>

            {/* Preview Display */}
            <div className="mb-6 p-6 bg-muted border border-border">
              <div className="text-xs text-muted-foreground font-mono mb-3 text-center">
                How you'll appear in chat, leaderboards, and profiles:
              </div>
              
              <div className="flex items-center justify-center gap-2 p-4 bg-background border border-border">
                {/* Badge Preview */}
                {previewCosmetic.type === "BADGE" && (
                  <>
                    <span className="text-2xl" role="img" aria-label="badge">
                      {previewCosmetic.cssData?.icon || "🛡"}
                    </span>
                    <span className="text-base font-mono font-bold">{username}</span>
                  </>
                )}

                {/* Title Preview */}
                {previewCosmetic.type === "TITLE" && (
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-xs font-mono text-muted-foreground px-2 py-0.5 bg-muted border border-border">
                      {previewCosmetic.cssData?.display || previewCosmetic.name}
                    </span>
                    <span className="text-base font-mono font-bold">{username}</span>
                  </div>
                )}

                {/* Name Color Preview */}
                {previewCosmetic.type === "COLOR" && (
                  <span
                    className="text-base font-mono font-bold"
                    style={{ color: previewCosmetic.cssData?.textColor || "#ffffff" }}
                  >
                    {username}
                  </span>
                )}
              </div>
            </div>

            {/* Cosmetic Info */}
            <div className="mb-4">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-sm font-mono font-bold">{previewCosmetic.name}</span>
                <span
                  className={`px-2 py-0.5 text-xs font-mono border ${getRarityClass(previewCosmetic.rarity)}`}
                >
                  {previewCosmetic.rarity}
                </span>
              </div>
              <p className="text-xs text-muted-foreground font-mono">
                {previewCosmetic.description}
              </p>
            </div>

            {/* Close Button */}
            <button
              onClick={() => setPreviewCosmetic(null)}
              className="w-full p-2 bg-primary text-primary-foreground border border-primary-border font-mono hover-elevate active-elevate-2"
              data-testid="button-close-preview-bottom"
            >
              Close Preview
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
