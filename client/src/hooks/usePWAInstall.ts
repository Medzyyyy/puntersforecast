import { useState, useEffect } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;

function detectIOS(): boolean {
  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    // iPad on iOS 13+ reports as MacIntel with touch support
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function detectAndroid(): boolean {
  return /android/i.test(navigator.userAgent);
}

function detectDesktop(): boolean {
  return !detectIOS() && !detectAndroid();
}

function detectEdge(): boolean {
  return /edg\//i.test(navigator.userAgent);
}

function detectChrome(): boolean {
  // Chrome but not Edge (Edge also includes "Chrome" in its UA)
  return /chrome\/\d/i.test(navigator.userAgent) && !detectEdge();
}

export function usePWAInstall() {
  const [canInstall, setCanInstall] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS] = useState<boolean>(() => detectIOS());
  const [isDesktop] = useState<boolean>(() => detectDesktop());
  const [isEdge] = useState<boolean>(() => detectEdge());
  const [isChrome] = useState<boolean>(() => detectChrome());

  useEffect(() => {
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true;

    if (isStandalone) {
      setIsInstalled(true);
      return;
    }

    if (deferredPrompt) {
      setCanInstall(true);
    }

    const handler = (e: Event) => {
      e.preventDefault();
      deferredPrompt = e as BeforeInstallPromptEvent;
      setCanInstall(true);
    };

    window.addEventListener("beforeinstallprompt", handler);

    window.addEventListener("appinstalled", () => {
      deferredPrompt = null;
      setCanInstall(false);
      setIsInstalled(true);
    });

    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
    };
  }, []);

  const promptInstall = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      deferredPrompt = null;
      setCanInstall(false);
      setIsInstalled(true);
      fetch("/api/stats/app-install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "pwa" }),
      }).catch(() => {});
    }
    return outcome === "accepted";
  };

  return { canInstall, isInstalled, isIOS, isDesktop, isEdge, isChrome, promptInstall };
}
