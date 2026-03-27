import { useEffect } from "react";

interface CapacitorGlobal {
  isNativePlatform(): boolean;
}

declare global {
  interface Window {
    Capacitor?: CapacitorGlobal;
  }
}

export function useCapacitorInstall() {
  useEffect(() => {
    const isNative = window.Capacitor?.isNativePlatform() === true;
    if (isNative) {
      const key = "pf_android_install_pinged";
      if (!localStorage.getItem(key)) {
        localStorage.setItem(key, "1");
        fetch("/api/stats/app-install", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "android" }),
        }).catch(() => {});
      }
    }
  }, []);
}
