import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Crown, Lock, Sparkles, Shield, X } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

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
  expiresAt?: string | null; // Badges expire after 7 days
}

interface CosmeticsResponse {
  cosmetics: Cosmetic[];
  totalUsers: number;
}

interface CosmeticLoadoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  username: string;
  userId: string;
  isAdmin?: boolean;
}

export default function CosmeticLoadoutModal({
  isOpen,
  onClose,
  username,
  userId,
  isAdmin = false,
}: CosmeticLoadoutModalProps) {
  const { toast } = useToast();
  const [selectedBadge, setSelectedBadge] = useState<string | null>(null);
  const [selectedTitle, setSelectedTitle] = useState<string | null>(null);
  const [selectedColor, setSelectedColor] = useState<string | null>(null);

  const { data, isLoading } = useQuery<CosmeticsResponse>({
    queryKey: ["/api/cosmetics"],
    enabled: isOpen,
  });

  // Initialize selections from currently equipped cosmetics
  useEffect(() => {
    if (data?.cosmetics && isOpen) {
      const equippedBadge = data.cosmetics.find(c => c.type === "BADGE" && c.equipped);
      const equippedTitle = data.cosmetics.find(c => c.type === "TITLE" && c.equipped);
      const equippedColor = data.cosmetics.find(c => c.type === "COLOR" && c.equipped);
      
      setSelectedBadge(equippedBadge?.id || null);
      setSelectedTitle(equippedTitle?.id || null);
      setSelectedColor(equippedColor?.id || null);
    }
  }, [data, isOpen]);

  const applyMutation = useMutation({
    mutationFn: async (data: { badgeId: string | null; titleId: string | null; colorId: string | null }) => {
      const response = await fetch("/api/cosmetics/apply", {
        method: "POST",
        body: JSON.stringify(data),
        headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to apply cosmetics");
      }
      return response.json();
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.refetchQueries({ queryKey: ["/api/cosmetics"] }),
        queryClient.refetchQueries({ queryKey: ["/api/auth/user"] }),
        queryClient.refetchQueries({ queryKey: ["/api/users", userId, "cosmetics"] }),
      ]);
      toast({
        title: "Cosmetics Applied",
        description: "Your loadout has been updated successfully!",
      });
      onClose();
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to apply cosmetics",
        variant: "destructive",
      });
    },
  });

  if (!isOpen) return null;

  const cosmetics = data?.cosmetics || [];
  
  const badges = cosmetics.filter((c) => c.type === "BADGE");
  const titles = cosmetics.filter((c) => c.type === "TITLE");
  const colors = cosmetics.filter((c) => c.type === "COLOR");

  const selectedBadgeData = badges.find((b) => b.id === selectedBadge);
  const selectedTitleData = titles.find((t) => t.id === selectedTitle);
  const selectedColorData = colors.find((c) => c.id === selectedColor);

  const handleApply = () => {
    applyMutation.mutate({
      badgeId: selectedBadge,
      titleId: selectedTitle,
      colorId: selectedColor,
    });
  };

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

  const getTimeRemaining = (expiresAt: string | null | undefined) => {
    if (!expiresAt) return null;
    
    const now = new Date();
    const expiry = new Date(expiresAt);
    const diff = expiry.getTime() - now.getTime();
    
    if (diff <= 0) return "EXPIRED";
    
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    
    if (days > 0) {
      return `${days}d ${hours}h left`;
    } else if (hours > 0) {
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      return `${hours}h ${minutes}m left`;
    } else {
      const minutes = Math.floor(diff / (1000 * 60));
      return `${minutes}m left`;
    }
  };

  const renderCosmeticItem = (
    cosmetic: Cosmetic,
    isSelected: boolean,
    onSelect: () => void
  ) => {
    const canSelect = isAdmin || cosmetic.unlocked;
    
    return (
      <button
        key={cosmetic.id}
        onClick={() => canSelect && onSelect()}
        disabled={!canSelect}
        className={`p-3 border ${
          isSelected ? "border-primary bg-primary/10" : "border-border bg-background"
        } ${!canSelect ? "opacity-50 cursor-not-allowed" : "hover-elevate active-elevate-2"}`}
        data-testid={`cosmetic-item-${cosmetic.id}`}
      >
        <div className="flex items-center gap-2 mb-2">
          <span className="text-sm font-mono font-bold">{cosmetic.name}</span>
          {!canSelect && <Lock className="h-3 w-3 text-muted-foreground" />}
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
          {cosmetic.type === "BADGE" && (
            cosmetic.cssData?.icon ? (
              <span className="text-lg" role="img" aria-label="badge">
                {cosmetic.cssData.icon}
              </span>
            ) : (
              <Shield className="h-4 w-4" />
            )
          )}
          {cosmetic.type === "TITLE" && (
            <span className="px-2 py-0.5 bg-muted border border-border">
              {cosmetic.cssData?.display || cosmetic.name}
            </span>
          )}
          {cosmetic.type === "COLOR" && (
            <span
              className="font-bold"
              style={{ color: cosmetic.cssData?.textColor || "#ffffff" }}
            >
              Sample
            </span>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className={`px-2 py-0.5 text-xs font-mono border inline-block ${getRarityClass(cosmetic.rarity)}`}>
            {cosmetic.rarity}
          </div>
          {cosmetic.type === "BADGE" && cosmetic.expiresAt && canSelect && (
            <div className="px-2 py-0.5 text-xs font-mono border border-destructive/50 text-destructive bg-destructive/10 inline-block">
              ⏰ {getTimeRemaining(cosmetic.expiresAt)}
            </div>
          )}
        </div>
      </button>
    );
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
      onClick={onClose}
      data-testid="modal-cosmetic-loadout"
    >
      <div
        className="bg-background border border-border p-6 max-w-4xl w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-mono font-bold">COSMETIC LOADOUT</h2>
          <button
            onClick={onClose}
            className="text-muted-foreground hover-elevate active-elevate-2 p-2"
            data-testid="button-close-loadout"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Preview */}
        <div className="mb-6 p-6 bg-muted border border-border">
          <div className="text-xs text-muted-foreground font-mono mb-3 text-center">
            PREVIEW: How you'll appear
          </div>
          <div className="flex items-center justify-center gap-3 p-4 bg-background border border-border">
            {selectedBadgeData && (
              selectedBadgeData.cssData?.icon ? (
                <span className="text-2xl" role="img" aria-label="badge">
                  {selectedBadgeData.cssData.icon}
                </span>
              ) : (
                <Shield className="h-6 w-6" />
              )
            )}
            <div className="flex flex-col items-center gap-1">
              {selectedTitleData && (
                <span className="text-xs font-mono text-muted-foreground px-2 py-0.5 bg-muted border border-border">
                  {selectedTitleData.cssData?.display || selectedTitleData.name}
                </span>
              )}
              <span
                className="text-lg font-mono font-bold"
                style={{
                  color: selectedColorData?.cssData?.textColor || undefined,
                }}
              >
                {username}
              </span>
            </div>
          </div>
        </div>

        {isLoading ? (
          <div className="text-center py-12">
            <div className="text-sm text-muted-foreground font-mono">LOADING COSMETICS...</div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Badges */}
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Shield className="h-4 w-4" />
                <h3 className="text-lg font-mono font-bold">BADGES</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {badges.map((badge) =>
                  renderCosmeticItem(
                    badge,
                    badge.id === selectedBadge,
                    () => setSelectedBadge(badge.id === selectedBadge ? null : badge.id)
                  )
                )}
              </div>
            </div>

            {/* Titles */}
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Crown className="h-4 w-4" />
                <h3 className="text-lg font-mono font-bold">TITLES</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {titles.map((title) =>
                  renderCosmeticItem(
                    title,
                    title.id === selectedTitle,
                    () => setSelectedTitle(title.id === selectedTitle ? null : title.id)
                  )
                )}
              </div>
            </div>

            {/* Colors */}
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Sparkles className="h-4 w-4" />
                <h3 className="text-lg font-mono font-bold">NAME COLORS</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {colors.map((color) =>
                  renderCosmeticItem(
                    color,
                    color.id === selectedColor,
                    () => setSelectedColor(color.id === selectedColor ? null : color.id)
                  )
                )}
              </div>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-6 flex gap-3">
          <button
            onClick={handleApply}
            disabled={applyMutation.isPending}
            className="flex-1 p-3 bg-primary text-primary-foreground border border-primary-border font-mono font-bold hover-elevate active-elevate-2 disabled:opacity-50 disabled:cursor-not-allowed"
            data-testid="button-apply-cosmetics"
          >
            {applyMutation.isPending ? "APPLYING..." : "APPLY LOADOUT"}
          </button>
          <button
            onClick={onClose}
            className="px-6 p-3 bg-background border border-border font-mono hover-elevate active-elevate-2"
            data-testid="button-cancel-loadout"
          >
            CANCEL
          </button>
        </div>
      </div>
    </div>
  );
}
