import { Link } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { Crown, Lock } from "lucide-react";
import { cn } from "@/lib/utils";

interface PremiumTeaseProps {
  /** The actual value (number, string, or React node) shown to premium/admin users. */
  value: React.ReactNode;
  /** Wider context when not gated — children replaces value when granted. */
  children?: React.ReactNode;
  /** Optional small label to show next to the lock icon when gated (e.g. "EDGE"). */
  label?: string;
  /** Inline (default) or block layout. Inline is best for single number replacements. */
  variant?: "inline" | "block";
  className?: string;
  testId?: string;
  /** If true, skip checking premium and always show the value (for non-gated rendering). */
  alwaysVisible?: boolean;
  /** When the tease is nested inside another <Link>, omit the inner Link to /subscribe to avoid nested anchors. */
  noLink?: boolean;
}

/**
 * Wraps a single piece of premium content (typically a number) with a blur+lock pattern.
 * Premium/admin users see the value; everyone else sees a blurred placeholder with a
 * tiny "Pro" pill that links to subscribe. Replaces GuestBlur for single-value teases.
 */
export function PremiumTease({
  value,
  children,
  label,
  variant = "inline",
  className,
  testId,
  alwaysVisible,
  noLink,
}: PremiumTeaseProps) {
  const { isPremium, isAdmin, isModerator, isSuperAdmin } = useAuth();
  const hasAccess = alwaysVisible || isPremium || isAdmin || isModerator || isSuperAdmin;

  const content = children ?? value;

  if (hasAccess) {
    return (
      <span className={className} data-testid={testId}>
        {content}
      </span>
    );
  }

  if (variant === "block") {
    const blockInner = (
      <div
        className={cn(
          "border border-blue-500/30 bg-blue-500/5 hover:bg-blue-500/10 px-3 py-2 cursor-pointer transition-colors",
          className
        )}
        data-testid={testId ?? "premium-tease-block"}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crown className="w-3.5 h-3.5 text-blue-500" />
            <span className="font-mono text-[10px] tracking-widest text-blue-500 font-bold">
              PRO {label ?? ""}
            </span>
          </div>
          <span className="font-mono text-[10px] text-blue-500 underline underline-offset-2">
            Unlock →
          </span>
        </div>
        <div className="mt-1 blur-sm select-none pointer-events-none" aria-hidden>
          {content}
        </div>
      </div>
    );
    return noLink ? blockInner : <Link href="/subscribe">{blockInner}</Link>;
  }

  // inline
  const inlineInner = (
    <span
      className={cn(
        "inline-flex items-center gap-1",
        !noLink && "cursor-pointer hover:opacity-80 transition-opacity",
        className
      )}
      data-testid={testId ?? "premium-tease-inline"}
    >
      <span className="blur-sm select-none pointer-events-none" aria-hidden>
        {content}
      </span>
      <span className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded-sm bg-blue-500/10 border border-blue-500/30 font-mono text-[8px] tracking-widest text-blue-500 font-bold">
        <Lock className="w-2 h-2" />
        PRO
      </span>
    </span>
  );
  return noLink ? inlineInner : <Link href="/subscribe">{inlineInner}</Link>;
}
