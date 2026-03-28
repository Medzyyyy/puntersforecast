import { Link, useLocation } from "wouter";
import { Trophy, CheckSquare, MessageSquare, Award, LogIn, Medal, BarChart3, Users, Lightbulb, Gamepad2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { Separator } from "@/components/ui/separator";

const navItems = [
  { href: "/leaderboards", label: "Leaderboards", icon: Trophy, testId: "link-leaderboards" },
  { href: "/chats", label: "Chats", icon: MessageSquare, testId: "link-chats" },
  { href: "/socials", label: "Socials", icon: Users, testId: "link-socials" },
  { href: "/victory-log", label: "Victory Log", icon: Medal, testId: "link-victory-log" },
  { href: "/completed", label: "Live/Completed", icon: CheckSquare, testId: "link-completed" },
  { href: "/community", label: "Community Board", icon: Lightbulb, testId: "link-community-board" },
  { href: "/play", label: "Arcade", icon: Gamepad2, testId: "link-arcade" },
];

interface NavigationMenuProps {
  onNavigate?: () => void;
}

export function NavigationMenu({ onNavigate }: NavigationMenuProps) {
  const [location] = useLocation();
  const { isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();

  const { data: matchChats = [] } = useQuery<any[]>({
    queryKey: ["/api/match-chats"],
    enabled: isAuthenticated,
    retry: false,
    staleTime: 30000,
  });

  const hasUnreadChats = matchChats.some(chat => chat.unreadCount > 0);

  return (
    <nav className="flex flex-col gap-2 p-4">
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

      <Link href="/analytics">
        <Button
          variant="ghost"
          className={cn(
            "w-full justify-start gap-3 hover-elevate active-elevate-2",
            location === "/analytics" && "bg-accent"
          )}
          onClick={onNavigate}
          data-testid="link-analytics"
        >
          <BarChart3 className="h-5 w-5" />
          <span>Punters Forecast</span>
        </Button>
      </Link>
    </nav>
  );
}
