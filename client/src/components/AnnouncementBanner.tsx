import { useState, useEffect } from "react";
import { X, Info } from "lucide-react";
import { Button } from "@/components/ui/button";

const STORAGE_KEY = "prize-announcement-seen";

export default function AnnouncementBanner() {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const hasSeenAnnouncement = localStorage.getItem(STORAGE_KEY);
    if (!hasSeenAnnouncement) {
      setIsVisible(true);
    }
  }, []);

  const handleDismiss = () => {
    setIsVisible(false);
    localStorage.setItem(STORAGE_KEY, "true");
  };

  if (!isVisible) return null;

  return (
    <div 
      className="w-full bg-yellow-500/10 border-b border-yellow-500/30"
      data-testid="banner-announcement"
    >
      <div className="container mx-auto px-4 py-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1">
            <Info className="w-5 h-5 text-yellow-500 shrink-0" />
            <p className="text-sm font-mono text-foreground">
              <span className="font-bold text-yellow-500">UPDATE:</span> Cash prizes temporarily paused - they'll return once we reach sustainability! For now, compete for glory and trophy badges
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleDismiss}
            className="shrink-0 h-8 w-8"
            data-testid="button-dismiss-announcement"
            aria-label="Dismiss announcement"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
