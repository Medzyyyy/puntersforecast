import { Link, useLocation, useSearch } from "wouter";
import { Home, Trophy, MessageSquare, LogIn, BarChart3, ClipboardList, Code2, Crown, Lightbulb, CheckCircle2, Target, Gamepad2, TrendingUp, CalendarDays } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { Separator } from "@/components/ui/separator";

const navItems = [
  { href: "/", guestHref: "/slate", label: "Today's Slate", icon: CalendarDays, testId: "link-today", match: (p: string, _s: string) => p === "/" || p === "/slate" },
  { href: "/machine", label: "Machine Lab", icon: TrendingUp, testId: "link-machine-lab", match: (p: string, _s: string) => p.startsWith("/machine") },
  { href: "/track-record", label: "Track Record", icon: ClipboardList, testId: "link-track-record", match: (p: string, _s: string) => p.startsWith("/track-record") || p.startsWith("/results") || p.startsWith("/completed") || p.startsWith("/analytics") },
  { href: "/compete", label: "Compete", icon: Trophy, testId: "link-compete", match: (p: string, s: string) => (p.startsWith("/compete") && !s.includes("tab=arcade")) || p.startsWith("/leaderboards") || p.startsWith("/victory-log") || p.startsWith("/monthly-competition") || p.startsWith("/achievements") },
  { href: "/compete?tab=arcade", label: "Arcade", icon: Gamepad2, testId: "link-arcade", match: (p: string, s: string) => (p.startsWith("/compete") && s.includes("tab=arcade")) || p.startsWith("/play") },
  { href: "/community", label: "Community", icon: MessageSquare, testId: "link-community", match: (p: string, _s: string) => p.startsWith("/community") || p.startsWith("/socials") || p.startsWith("/chats") || p.startsWith("/messages") },
];

interface NavigationMenuProps {
  onNavigate?: () => void;
}

export function NavigationMenu({ onNavigate }: NavigationMenuProps) {
  const [location] = useLocation();
  const search = useSearch();
  const { isAuthenticated, isPremium } = useAuth();
  const { showLoginModal } = useAuthModal();

  const { data: matchChats = [] } = useQuery<any[]>({
    queryKey: ["/api/match-chats"],
    enabled: isAuthenticated,
    retry: false,
    staleTime: 30000,
  });

  const hasUnreadChats = matchChats.some(chat => chat.unreadCount > 0);

  return (
    <nav className="flex flex-col gap-1.5 p-4 h-full">
      {!isAuthenticated && (
        <>
          <Button
            onClick={() => {
              showLoginModal();
              onNavigate?.();
            }}
            className="w-full justify-start gap-3"
            data-testid="button-sign-in"
          >
            <LogIn className="h-5 w-5" />
            <span>Sign In</span>
          </Button>
          <Separator className="my-2" />
        </>
      )}

      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive = item.match(location, search);
        const showUnreadDot = item.href === "/community" && hasUnreadChats;
        const resolvedHref = !isAuthenticated && (item as any).guestHref
          ? (item as any).guestHref
          : item.href;

        return (
          <Link key={item.href} href={resolvedHref}>
            <Button
              variant="ghost"
              className={cn(
                "w-full justify-start gap-3",
                isActive && "bg-accent"
              )}
              onClick={onNavigate}
              data-testid={item.testId}
            >
              <div className="relative">
                <Icon className="h-5 w-5" />
                {showUnreadDot && (
                  <span className="absolute -top-1 -right-1 w-2 h-2 bg-destructive rounded-full" />
                )}
              </div>
              <span>{item.label}</span>
            </Button>
          </Link>
        );
      })}

      <div className="mt-auto space-y-1.5">
        <Separator className="mb-3" />
        {!isPremium && (
          <Link href="/subscribe">
            <Button
              variant="ghost"
              className="w-full justify-start gap-3 text-blue-500"
              onClick={onNavigate}
              data-testid="link-upgrade"
            >
              <Crown className="h-5 w-5" />
              <span>Pro Researcher</span>
              <Badge variant="secondary" className="ml-auto text-[9px]">$9.99/mo</Badge>
            </Button>
          </Link>
        )}
        <Link href="/results">
          <Button
            variant="ghost"
            className={cn(
              "w-full justify-start gap-3",
              location.startsWith("/results") && "bg-accent"
            )}
            onClick={onNavigate}
            data-testid="link-results"
          >
            <CheckCircle2 className="h-5 w-5" />
            <span>Results</span>
          </Button>
        </Link>
        <Link href="/analytics">
          <Button
            variant="ghost"
            className={cn(
              "w-full justify-start gap-3",
              location.startsWith("/analytics") && "bg-accent"
            )}
            onClick={onNavigate}
            data-testid="link-intel"
          >
            <BarChart3 className="h-5 w-5" />
            <span>Intel</span>
          </Button>
        </Link>
        <Link href="/calibration">
          <Button
            variant="ghost"
            className={cn(
              "w-full justify-start gap-3",
              location.startsWith("/calibration") && "bg-accent"
            )}
            onClick={onNavigate}
            data-testid="link-calibration"
          >
            <Target className="h-5 w-5" />
            <span>Calibration</span>
          </Button>
        </Link>
        <Link href="/community-board">
          <Button
            variant="ghost"
            className={cn(
              "w-full justify-start gap-3",
              location === "/community-board" && "bg-accent"
            )}
            onClick={onNavigate}
            data-testid="link-community-board"
          >
            <Lightbulb className="h-5 w-5" />
            <span>Bulletin</span>
          </Button>
        </Link>
        {isAuthenticated && (
          <Link href="/my-api">
            <Button
              variant="ghost"
              className={cn(
                "w-full justify-start gap-3",
                location === "/my-api" && "bg-accent"
              )}
              onClick={onNavigate}
              data-testid="link-my-api"
            >
              <Code2 className="h-5 w-5" />
              <span>My API Key</span>
            </Button>
          </Link>
        )}
      </div>
    </nav>
  );
}
