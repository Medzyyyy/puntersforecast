import { Link, useLocation } from "wouter";
import { Trophy, CheckSquare, MessageSquare, LogIn, Medal, BarChart3, Users, Lightbulb, Gamepad2, Code2, Gem } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { Separator } from "@/components/ui/separator";

const navItems = [
  { href: "/socials", label: "Social Feed", icon: Users, testId: "link-socials" },
  { href: "/analytics", label: "Intel", icon: BarChart3, testId: "link-analytics" },
  { href: "/completed", label: "Results", icon: CheckSquare, testId: "link-completed" },
  { href: "/leaderboards", label: "Rankings", icon: Trophy, testId: "link-leaderboards" },
  { href: "/victory-log", label: "Victory Log", icon: Medal, testId: "link-victory-log" },
  { href: "/chats", label: "Match Chats", icon: MessageSquare, testId: "link-chats" },
  { href: "/community", label: "Bulletin", icon: Lightbulb, testId: "link-community-board" },
  { href: "/play", label: "Arcade", icon: Gamepad2, testId: "link-arcade" },
];

interface NavigationMenuProps {
  onNavigate?: () => void;
}

export function NavigationMenu({ onNavigate }: NavigationMenuProps) {
  const [location] = useLocation();
  const { isAuthenticated, isPremium, isAdmin, isModerator } = useAuth();
  const canSeeEdge = isPremium || isAdmin || isModerator;
  const { showLoginModal } = useAuthModal();

  const { data: matchChats = [] } = useQuery<any[]>({
    queryKey: ["/api/match-chats"],
    enabled: isAuthenticated,
    retry: false,
    staleTime: 30000,
  });

  const hasUnreadChats = matchChats.some(chat => chat.unreadCount > 0);

  return (
    <nav className="flex flex-col gap-2 p-4 h-full">
      {!isAuthenticated && (
        <>
          <Button
            onClick={() => {
              showLoginModal();
              onNavigate?.();
            }}
            className="w-full justify-start gap-3 hover-elevate active-elevate-2"
            data-testid="button-sign-in"
          >
            <LogIn className="h-5 w-5" />
            <span>Sign In</span>
          </Button>
          <Separator className="my-2" />
        </>
      )}

      {canSeeEdge && (
        <>
          <Link href="/edge">
            <Button
              variant="ghost"
              className={cn(
                "w-full justify-start gap-3 hover-elevate active-elevate-2 font-mono tracking-wider",
                location === "/edge"
                  ? "bg-[rgba(201,168,76,0.15)] text-[#C9A84C]"
                  : "text-[#C9A84C]"
              )}
              onClick={onNavigate}
              data-testid="link-the-edge"
              style={{ letterSpacing: "0.08em" }}
            >
              <Gem className="h-5 w-5 shrink-0" style={{ color: "#C9A84C" }} />
              <span>The Edge</span>
            </Button>
          </Link>
          <Separator className="my-1" style={{ background: "rgba(201,168,76,0.2)" }} />
        </>
      )}

      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive = location === item.href;
        const showUnreadDot = item.href === "/chats" && hasUnreadChats;

        return (
          <Link key={item.href} href={item.href}>
            <Button
              variant="ghost"
              className={cn(
                "w-full justify-start gap-3 hover-elevate active-elevate-2",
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

      {isAuthenticated && (
        <div className="mt-auto">
          <Separator className="mb-3" />
          <Link href="/my-api">
            <Button
              variant="ghost"
              className={cn(
                "w-full justify-start gap-3 hover-elevate active-elevate-2",
                location === "/my-api" && "bg-accent"
              )}
              onClick={onNavigate}
              data-testid="link-my-api"
            >
              <Code2 className="h-5 w-5" />
              <span>My API Key</span>
            </Button>
          </Link>
        </div>
      )}
    </nav>
  );
}
