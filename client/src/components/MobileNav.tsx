import { Link, useLocation } from "wouter";
import { Home, BarChart3, Trophy, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const MOBILE_NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home, testId: "mobile-nav-home" },
  { href: "/analytics", label: "Intel", icon: BarChart3, testId: "mobile-nav-analytics" },
  { href: "/leaderboards", label: "Machine", icon: Trophy, testId: "mobile-nav-leaderboards" },
  { href: "/socials", label: "Community", icon: Users, testId: "mobile-nav-community" },
];

export function MobileNav() {
  const [location] = useLocation();

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-[9999] md:hidden border-t border-border bg-background"
      data-testid="mobile-bottom-nav"
    >
      <div className="flex items-stretch h-14">
        {MOBILE_NAV_ITEMS.map(item => {
          const Icon = item.icon;
          const isActive = item.href === "/"
            ? location === "/"
            : location.startsWith(item.href);

          return (
            <Link key={item.href} href={item.href} className="flex-1">
              <button
                className={cn(
                  "w-full h-full flex flex-col items-center justify-center gap-0.5 transition-colors",
                  isActive
                    ? "text-foreground"
                    : "text-muted-foreground"
                )}
                data-testid={item.testId}
              >
                <Icon className={cn("w-5 h-5", isActive && "stroke-[2.5px]")} />
                <span className={cn(
                  "font-mono text-[9px] tracking-wide",
                  isActive ? "text-foreground" : "text-muted-foreground/70"
                )}>
                  {item.label}
                </span>
              </button>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
