import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Sparkles, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import {
  MAY_PROMO_END,
  MAY_PROMO_TIER,
  isMayPromoActive,
} from "@shared/promo";

const STORAGE_KEY = "may2026-promo-banner-dismissed-v1";

const PROMO_END_LABEL = MAY_PROMO_END.toLocaleDateString(undefined, {
  month: "long",
  day: "numeric",
});

export default function AnnouncementBanner() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setDismissed(window.localStorage.getItem(STORAGE_KEY) === "1");
  }, []);

  if (isLoading) return null;
  if (!isMayPromoActive()) return null;

  const onPromo =
    isAuthenticated &&
    user?.subscriptionTier === MAY_PROMO_TIER &&
    user?.subscriptionStatus === "active";

  const hasPaidSub =
    isAuthenticated &&
    user?.subscriptionStatus === "active" &&
    user.subscriptionTier &&
    user.subscriptionTier !== MAY_PROMO_TIER;

  if (hasPaidSub) return null;

  let message: React.ReactNode;
  let cta: React.ReactNode = null;

  if (!isAuthenticated) {
    message = (
      <>
        Free Pro Punter access through {PROMO_END_LABEL} — sign up & verify your
        email to unlock.
      </>
    );
    cta = (
      <Link
        href="/signup"
        className="text-foreground underline underline-offset-2 hover:no-underline whitespace-nowrap"
        data-testid="link-promo-signup"
      >
        Sign up
      </Link>
    );
  } else if (user && !user.emailVerified) {
    message = (
      <>
        Verify your email to unlock free Pro Punter access through{" "}
        {PROMO_END_LABEL}.
      </>
    );
    cta = (
      <Link
        href="/verify-email"
        className="text-foreground underline underline-offset-2 hover:no-underline whitespace-nowrap"
        data-testid="link-promo-verify"
      >
        Verify now
      </Link>
    );
  } else if (onPromo) {
    if (dismissed) return null;
    message = (
      <>You've got Pro Punter free until {PROMO_END_LABEL}. Enjoy.</>
    );
  } else {
    return null;
  }

  return (
    <div
      className="bg-yellow-400/15 dark:bg-yellow-300/10 border-b border-yellow-400/40 dark:border-yellow-300/30 px-4 py-2 flex items-center justify-between gap-3 text-xs font-mono"
      data-testid="banner-may-promo"
    >
      <div
        className="flex items-center gap-2 min-w-0 flex-1 overflow-x-auto [&::-webkit-scrollbar]:hidden"
        style={{ scrollbarWidth: "none" }}
      >
        <Sparkles className="w-3 h-3 text-yellow-700 dark:text-yellow-300 shrink-0" />
        <span className="text-foreground whitespace-nowrap">{message}</span>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        {cta}
        {onPromo && (
          <button
            onClick={() => {
              window.localStorage.setItem(STORAGE_KEY, "1");
              setDismissed(true);
            }}
            className="text-muted-foreground hover:text-foreground"
            aria-label="Dismiss"
            data-testid="button-dismiss-may-promo"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
  );
}
