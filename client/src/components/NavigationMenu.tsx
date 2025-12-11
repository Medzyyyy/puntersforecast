import { Link, useLocation } from "wouter";
import { Home, Trophy, CheckSquare, MessageSquare, Award, LogIn, Medal, BarChart3, Calendar, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useQuery, useQueries } from "@tanstack/react-query";
import { format } from "date-fns";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";

const navItems = [
  { href: "/", label: "Home", icon: Home, testId: "link-home" },
  { href: "/leaderboards", label: "Leaderboards", icon: Trophy, testId: "link-leaderboards" },
  { href: "/socials", label: "Socials", icon: Users, testId: "link-socials" },
  { 
    href: "/competitions", 
    label: "Competitions", 
    icon: Medal, 
    testId: "link-competitions",
    subItems: [
      { href: "/victory-log", label: "Weekly", icon: Trophy, testId: "link-victory-log" },
      { href: "/monthly-competition", label: "Monthly", icon: Calendar, testId: "link-monthly-competition" },
    ]
  },
  { href: "/completed", label: "Completed", icon: CheckSquare, testId: "link-completed" },
  { href: "/achievements", label: "Achievements", icon: Award, testId: "link-achievements" },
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
  });

  // Fetch user counts for each match chat using useQueries (Rules of Hooks compliant)
  const userCountQueries = useQueries({
    queries: matchChats.map(chat => ({
      queryKey: ["/api/matches", chat.matchId, "user-count"],
      enabled: isAuthenticated && !!chat.matchId,
      refetchInterval: 5000, // Refresh every 5 seconds
      retry: false,
    })),
  });

  const getUserCountForMatch = (matchId: string): number => {
    const idx = matchChats.findIndex(chat => chat.matchId === matchId);
    if (idx === -1) return 0;
    return (userCountQueries[idx]?.data as { count: number } | undefined)?.count || 0;
  };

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
        const hasSubItems = 'subItems' in item && item.subItems;
        // Parent is active if current location matches OR any sub-item matches
        const isActive = location === item.href || 
          (hasSubItems && item.subItems.some((sub: any) => location === sub.href));

        return (
          <div key={item.href}>
            {hasSubItems ? (
              // For items with sub-items, the parent is just a label (not clickable)
              <div
                className={cn(
                  "flex items-center gap-3 px-4 py-2 text-sm font-medium",
                  isActive && "text-foreground"
                )}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </div>
            ) : (
              <Link href={item.href}>
                <Button
                  variant="ghost"
                  className={cn(
                    "w-full justify-start gap-3 hover-elevate active-elevate-2",
                    isActive && "bg-accent"
                  )}
                  onClick={onNavigate}
                  data-testid={item.testId}
                >
                  <Icon className="h-5 w-5" />
                  <span>{item.label}</span>
                </Button>
              </Link>
            )}
            {hasSubItems && item.subItems.map((subItem: any) => {
              const SubIcon = subItem.icon;
              const isSubActive = location === subItem.href;
              return (
                <Link key={subItem.href} href={subItem.href}>
                  <Button
                    variant="ghost"
                    className={cn(
                      "w-full justify-start gap-3 hover-elevate active-elevate-2 pl-10",
                      isSubActive && "bg-accent"
                    )}
                    onClick={onNavigate}
                    data-testid={subItem.testId}
                  >
                    <SubIcon className="h-4 w-4" />
                    <span className="text-sm">{subItem.label}</span>
                  </Button>
                </Link>
              );
            })}
          </div>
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
          <span>Analytics</span>
        </Button>
      </Link>
      
      {isAuthenticated && <Separator className="my-2" />}
      
      {isAuthenticated && (
        <>
          <div className="px-3 py-2">
            <h3 className="text-xs font-mono font-semibold text-muted-foreground uppercase tracking-wider">
              Match Chats
            </h3>
          </div>
          
          {matchChats.length === 0 ? (
            <div className="px-3 py-4 text-sm text-muted-foreground font-mono">
              No active chats
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {matchChats.map((chat) => {
            const isActive = location === `/match-chat/${chat.matchId}`;
            
            return (
              <Link key={chat.matchId} href={`/match-chat/${chat.matchId}`}>
                <Button
                  variant="ghost"
                  className={cn(
                    "w-full justify-start gap-3 hover-elevate active-elevate-2 h-auto py-2",
                    isActive && "bg-accent"
                  )}
                  onClick={onNavigate}
                  data-testid={`link-chat-${chat.matchId}`}
                >
                  <MessageSquare className="h-4 w-4 shrink-0" />
                  <div className="flex flex-col items-start gap-1 flex-1 min-w-0">
                    <div className="font-mono font-semibold text-sm truncate w-full">
                      {chat.awayTeam} @ {chat.homeTeam}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
                      <span>{format(new Date(chat.startTime), "MMM d, h:mm a")}</span>
                      {getUserCountForMatch(chat.matchId) > 0 && (
                        <span className="flex items-center gap-1">
                          · <span className="inline-block w-1.5 h-1.5 bg-green-500 rounded-full"></span>
                          {getUserCountForMatch(chat.matchId)}
                        </span>
                      )}
                    </div>
                  </div>
                  {chat.unreadCount > 0 && (
                    <div className="shrink-0 bg-primary text-primary-foreground text-xs font-mono px-1.5 py-0.5" data-testid={`badge-unread-${chat.matchId}`}>
                      {chat.unreadCount}
                    </div>
                  )}
                </Button>
              </Link>
            );
              })}
            </div>
          )}
        </>
      )}
    </nav>
  );
}
