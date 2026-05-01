import { Link } from "wouter";
import { Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { MAY_PROMO_END, isMayPromoActive } from "@shared/promo";

const PROMO_END_LABEL = MAY_PROMO_END.toLocaleDateString(undefined, {
  month: "long",
  day: "numeric",
});

export default function AnnouncementBanner() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) return null;
  if (!isMayPromoActive()) return null;

  // Once a user is verified, hide the banner entirely — they've already
  // unlocked the promo (or have a paid sub) and don't need to see it.
  if (isAuthenticated && user?.emailVerified) return null;

  let message: React.ReactNode;
  let cta: React.ReactNode;

  if (!isAuthenticated) {
    message = (
      <>
        Free Pro Researcher access through {PROMO_END_LABEL} — sign up & verify your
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
  } else {
    message = (
      <>
        Verify your email to unlock free Pro Researcher access through{" "}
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
      <div className="flex items-center gap-3 shrink-0">{cta}</div>
    </div>
  );
}
