import { Link } from "wouter";
import { Menu, Search, User, Bell, Crown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { SearchPanel } from "./SearchPanel";
import { NotificationsPanel } from "./NotificationsPanel";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";

interface HeaderProps {
  onMenuClick?: () => void;
}

export function Header({ onMenuClick }: HeaderProps) {
  const { isAuthenticated, user, isPremium } = useAuth();
  const { showLoginModal } = useAuthModal();
  const [searchOpen, setSearchOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const { toast } = useToast();

  const { data: unreadCount } = useQuery<{ count: number }>({
    queryKey: ["/api/notifications/unread-count"],
    enabled: isAuthenticated,
    refetchInterval: 30000,
  });

  const { data: unreadMessages } = useQuery<{ count: number }>({
    queryKey: ["/api/messages/unread-count"],
    enabled: isAuthenticated,
    refetchInterval: 30000,
  });

  const hasUnreadMessages = unreadMessages && unreadMessages.count > 0;

  const logoutMutation = useMutation({
    mutationFn: async () => {
      return await apiRequest("POST", "/api/auth/logout", {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      toast({
        title: "Logged out",
        description: "You've been logged out successfully",
      });
      window.location.href = "/";
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to logout",
        variant: "destructive",
      });
    },
  });

  return (
    <header className="border-b border-border bg-background sticky top-0 z-50">
      <div className="flex items-center justify-between h-14 px-4">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={onMenuClick}
            data-testid="button-nav-menu"
            className="hover-elevate active-elevate-2"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <Link href="/">
            <h1 className="text-xl font-mono font-bold tracking-tight" data-testid="text-logo">
              <span className="md:hidden">PF</span>
              <span className="hidden md:inline">PuntersForecast</span>
            </h1>
          </Link>
        </div>

        <div className="flex items-center gap-2">
          {isAuthenticated && !isPremium && (
            <Button
              asChild
              size="sm"
              className="font-mono hover-elevate active-elevate-2 bg-yellow-500 text-black border border-yellow-600"
              data-testid="button-upgrade-header"
            >
              <Link href="/subscribe">
                <Crown className="h-4 w-4 mr-1" />
                <span className="hidden sm:inline">Upgrade</span>
              </Link>
            </Button>
          )}

          {isAuthenticated && isPremium && (
            <Button
              asChild
              size="sm"
              variant="outline"
              className="font-mono hover-elevate active-elevate-2"
              data-testid="button-premium-dashboard"
            >
              <Link href="/analytics">
                <span className="hidden sm:inline">Premium Dashboard</span>
                <span className="sm:hidden">Dashboard</span>
              </Link>
            </Button>
          )}
          
          {isAuthenticated && (
            <>
              <Sheet open={searchOpen} onOpenChange={setSearchOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    data-testid="button-search"
                    className="hover-elevate active-elevate-2"
                  >
                    <Search className="h-5 w-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-full sm:max-w-md">
                  <SearchPanel />
                </SheetContent>
              </Sheet>

              <Sheet open={notificationsOpen} onOpenChange={setNotificationsOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    data-testid="button-notifications"
                    className="hover-elevate active-elevate-2 relative"
                  >
                    <Bell className="h-5 w-5" />
                    {unreadCount && unreadCount.count > 0 && (
                      <Badge 
                        className="absolute -top-1 -right-1 h-5 w-5 flex items-center justify-center p-0 text-xs bg-destructive text-destructive-foreground"
                        data-testid="badge-unread-count"
                      >
                        {unreadCount.count > 9 ? '9+' : unreadCount.count}
                      </Badge>
                    )}
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-full sm:max-w-md">
                  <NotificationsPanel />
                </SheetContent>
              </Sheet>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    className="gap-2 hover-elevate active-elevate-2"
                    data-testid="button-user-menu"
                  >
                    <User className="h-5 w-5" />
                    <span className="hidden sm:flex items-center gap-1">
                      <span>{user?.username || user?.email}</span>
                      {isPremium && (
                        <Crown className="h-4 w-4 text-yellow-500" data-testid="icon-premium-badge" />
                      )}
                    </span>
                    <span>▼</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem asChild>
                    <Link href={`/profile/${user?.id}`} data-testid="link-profile">
                      Profile
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/messages" data-testid="link-messages" className="flex items-center justify-between">
                      <span>Messages</span>
                      {hasUnreadMessages && (
                        <span className="inline-block w-2 h-2 bg-destructive rounded-full" data-testid="indicator-unread-messages"></span>
                      )}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/settings" data-testid="link-settings">
                      Settings
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem 
                    onSelect={() => logoutMutation.mutate()}
                    data-testid="button-logout"
                  >
                    Logout
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}

          {!isAuthenticated && (
            <div className="flex items-center gap-2">
              <Button 
                variant="ghost" 
                data-testid="button-login" 
                className="hover-elevate active-elevate-2"
                onClick={showLoginModal}
              >
                Log in
              </Button>
              <Button asChild data-testid="button-signup" className="hover-elevate active-elevate-2">
                <Link href="/signup">Sign up</Link>
              </Button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
