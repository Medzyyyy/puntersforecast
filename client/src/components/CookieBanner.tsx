import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { X } from "lucide-react";
import { Link } from "wouter";

export function CookieBanner() {
  const [showBanner, setShowBanner] = useState(false);

  useEffect(() => {
    const consent = localStorage.getItem("cookie-consent");
    if (!consent) {
      setShowBanner(true);
    }
  }, []);

  const handleAccept = () => {
    localStorage.setItem("cookie-consent", "accepted");
    setShowBanner(false);
  };

  const handleDismiss = () => {
    localStorage.setItem("cookie-consent", "dismissed");
    setShowBanner(false);
  };

  if (!showBanner) {
    return null;
  }

  return (
    <div className="fixed bottom-0 left-0 right-0 p-4 z-50">
      <Card className="max-w-4xl mx-auto p-4">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <h3 className="font-mono font-bold mb-2" data-testid="text-cookie-banner-title">
              Cookie Notice
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed mb-3">
              We use essential cookies to keep you logged in and ensure the platform functions properly. 
              We do not use third-party tracking or advertising cookies.{" "}
              <Link href="/privacy" className="underline hover:text-foreground">
                Learn more
              </Link>
            </p>
            <div className="flex gap-2">
              <Button 
                onClick={handleAccept}
                className="font-mono"
                data-testid="button-accept-cookies"
              >
                Accept
              </Button>
              <Button 
                onClick={handleDismiss}
                variant="outline"
                className="font-mono"
                data-testid="button-dismiss-cookies"
              >
                Dismiss
              </Button>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleDismiss}
            className="flex-shrink-0"
            data-testid="button-close-cookie-banner"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </Card>
    </div>
  );
}
