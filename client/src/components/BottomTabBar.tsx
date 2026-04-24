import { Link, useLocation } from "wouter";
import { Home, ClipboardList, Trophy, MessageSquare, BarChart3 } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/", label: "Today", icon: Home, testId: "tab-today", match: (p: string) => p === "/" },
  { href: "/track-record", label: "Record", icon: ClipboardList, testId: "tab-track-record", match: (p: string) => p.startsWith("/track-record") || p.startsWith("/results") || p.startsWith("/completed") },
  { href: "/analytics", label: "Intel", icon: BarChart3, testId: "tab-intel", match: (p: string) => p.startsWith("/analytics") },
  { href: "/compete", label: "Compete", icon: Trophy, testId: "tab-compete", match: (p: string) => p.startsWith("/compete") || p.startsWith("/leaderboards") || p.startsWith("/victory-log") || p.startsWith("/achievements") || p.startsWith("/play") },
  { href: "/community", label: "Community", icon: MessageSquare, testId: "tab-community", match: (p: string) => p.startsWith("/community") || p.startsWith("/socials") || p.startsWith("/chats") || p.startsWith("/messages") },
];

const HIDDEN_PATHS = ["/verify-email", "/signup", "/forgot-password"];

export function BottomTabBar() {
  const [location] = useLocation();
  const isHidden =
    HIDDEN_PATHS.some(p => location === p) ||
    location.startsWith("/reset-password/") ||
    location.startsWith("/match/") ||
    location.startsWith("/messages/") ||
    location.startsWith("/match-chat/") ||
    location.startsWith("/admin") ||
    location.startsWith("/moderator") ||
    location.startsWith("/analyst");

  if (isHidden) return null;

  return (
    <nav
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-background border-t border-border"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      data-testid="bottom-tab-bar"
    >
      <div className="flex items-stretch justify-around h-14">
        {TABS.map(tab => {
          const Icon = tab.icon;
          const active = tab.match(location);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 flex-1 h-full px-1 active-elevate-2 transition-colors",
                active ? "text-foreground" : "text-muted-foreground"
              )}
              data-testid={tab.testId}
              aria-current={active ? "page" : undefined}
            >
              <Icon className={cn("w-4 h-4", active && "stroke-[2.5]")} />
              <span className="font-mono text-[9px] tracking-wide">{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
