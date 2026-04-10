import { Link, useLocation } from "wouter";
import { Menu, Search, User, Bell, Calendar, MessageCircle } from "lucide-react";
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
import { WeeklyProgressModal } from "./WeeklyProgressModal";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";

interface HeaderProps {
  onMenuClick?: () => void;
}

export function Header({ onMenuClick }: HeaderProps) {
  const { isAuthenticated, user, isAdmin, isModerator, isAnalyst } = useAuth();
  const { showLoginModal, showSignupModal } = useAuthModal();
  const [, setLocation] = useLocation();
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
            <div className="flex flex-col items-center gap-0" data-testid="text-logo">
              <span className="font-mono font-black text-xl tracking-[0.18em] leading-tight select-none">
                PF
              </span>
              <span className="font-mono text-[7px] tracking-[0.22em] uppercase leading-tight text-muted-foreground select-none">
                PuntersForecast
              </span>
            </div>
          </Link>
          <Link
            href="/developer"
            className="hidden sm:inline-flex font-mono text-xs text-muted-foreground hover:text-foreground transition-colors"
            data-testid="link-header-developer-api"
          >
            API
          </Link>
        </div>

        <div className="flex items-center gap-2">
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
                  <SheetHeader className="sr-only">
                    <SheetTitle>Search</SheetTitle>
                  </SheetHeader>
                  <SearchPanel />
                </SheetContent>
              </Sheet>

              <WeeklyProgressModal 
                trigger={
                  <Button
                    variant="ghost"
                    size="icon"
                    data-testid="button-weekly-progress"
                    className="hover-elevate active-elevate-2"
                  >
                    <Calendar className="h-5 w-5" />
                  </Button>
                }
              />

              {/* Messages icon — direct nav with unread badge */}
              <Button
                variant="ghost"
                size="icon"
                data-testid="button-messages"
                className="hover-elevate active-elevate-2 relative"
                onClick={() => setLocation("/messages")}
              >
                <MessageCircle className="h-5 w-5" />
                {hasUnreadMessages && (
                  <span
                    className="absolute top-0 right-0 w-2.5 h-2.5 bg-destructive rounded-full"
                    data-testid="badge-unread-messages"
                  />
                )}
              </Button>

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
                <SheetContent side="right" className="w-full sm:max-w-md flex flex-col">
                  <SheetHeader className="sr-only">
                    <SheetTitle>Notifications</SheetTitle>
                  </SheetHeader>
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
                    <span className="hidden sm:flex items-center gap-1.5">
                      <span>{user?.username || user?.email}</span>
                    </span>
                    <span>▼</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem
                    onSelect={() => setLocation(`/profile/${user?.id}`)}
                    data-testid="link-profile"
                  >
                    Profile
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => setLocation("/settings")}
                    data-testid="link-settings"
                  >
                    Settings
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => setLocation("/developer")}
                    data-testid="link-developer-api"
                    className="sm:hidden"
                  >
                    API
                  </DropdownMenuItem>
                  {(isAdmin || isModerator || isAnalyst) && (
                    <>
                      <DropdownMenuSeparator />
                      {isAdmin && (
                        <DropdownMenuItem
                          onSelect={() => setLocation("/admin")}
                          data-testid="link-admin-panel"
                        >
                          Admin Panel
                        </DropdownMenuItem>
                      )}
                      {isModerator && (
                        <DropdownMenuItem
                          onSelect={() => setLocation("/moderator")}
                          data-testid="link-moderator-panel"
                        >
                          Moderator
                        </DropdownMenuItem>
                      )}
                      {isAnalyst && (
                        <DropdownMenuItem
                          onSelect={() => setLocation("/analyst")}
                          data-testid="link-analyst-panel"
                        >
                          Analyst Dashboard
                        </DropdownMenuItem>
                      )}
                    </>
                  )}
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
              <Link
                href="/developer"
                className="sm:hidden font-mono text-xs text-muted-foreground hover:text-foreground transition-colors px-2"
                data-testid="link-header-developer-api-mobile"
              >
                API
              </Link>
              <Button 
                variant="ghost" 
                data-testid="button-login" 
                className="hover-elevate active-elevate-2"
                onClick={showLoginModal}
              >
                Log in
              </Button>
              <Button
                data-testid="button-signup"
                className="hover-elevate active-elevate-2"
                onClick={showSignupModal}
              >
                Sign up
              </Button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
