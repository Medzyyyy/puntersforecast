import { Link, useLocation, useSearch } from "wouter";
import { Home, ClipboardList, Trophy, MessageSquare, Gamepad2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function BottomTabBar() {
  const [location] = useLocation();
  const search = useSearch();
  const isArcade = location.startsWith("/compete") && search.includes("tab=arcade");

  const TABS = [
    {
      href: "/",
      label: "Today",
      icon: Home,
      testId: "tab-today",
      active: location === "/",
    },
    {
      href: "/track-record",
      label: "Record",
      icon: ClipboardList,
      testId: "tab-track-record",
      active:
        location.startsWith("/track-record") ||
        location.startsWith("/results") ||
        location.startsWith("/completed") ||
        location.startsWith("/analytics"),
    },
    {
      href: "/compete",
      label: "Compete",
      icon: Trophy,
      testId: "tab-compete",
      active:
        !isArcade &&
        (location.startsWith("/compete") ||
          location.startsWith("/leaderboards") ||
          location.startsWith("/victory-log") ||
          location.startsWith("/achievements")),
    },
    {
      href: "/compete?tab=arcade",
      label: "Arcade",
      icon: Gamepad2,
      testId: "tab-arcade",
      active: isArcade || location.startsWith("/play"),
    },
    {
      href: "/community",
      label: "Community",
      icon: MessageSquare,
      testId: "tab-community",
      active:
        location.startsWith("/community") ||
        location.startsWith("/socials") ||
        location.startsWith("/chats") ||
        location.startsWith("/messages"),
    },
  ];

  const HIDDEN_PATHS = ["/verify-email", "/signup", "/forgot-password"];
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
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 flex-1 h-full px-1 active-elevate-2 transition-colors",
                tab.active ? "text-foreground" : "text-muted-foreground"
              )}
              data-testid={tab.testId}
              aria-current={tab.active ? "page" : undefined}
            >
              <Icon className={cn("w-4 h-4", tab.active && "stroke-[2.5]")} />
              <span className="font-mono text-[9px] tracking-wide">{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
