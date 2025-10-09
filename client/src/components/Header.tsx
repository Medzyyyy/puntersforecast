import { Link } from "wouter";
import { Menu, Search, User, Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/useAuth";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { SearchPanel } from "./SearchPanel";
import { NotificationsPanel } from "./NotificationsPanel";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";

interface HeaderProps {
  onMenuClick?: () => void;
}

export function Header({ onMenuClick }: HeaderProps) {
  const { isAuthenticated, user } = useAuth();
  const [searchOpen, setSearchOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const { data: matchChats = [] } = useQuery<any[]>({
    queryKey: ["/api/match-chats"],
    enabled: isAuthenticated,
  });

  return (
    <header className="border-b border-border bg-background sticky top-0 z-50">
      <div className="flex items-center justify-between h-14 px-4">
        <div className="flex items-center gap-4">
          {isAuthenticated && (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={onMenuClick}
                data-testid="button-nav-menu"
                className="hover-elevate active-elevate-2"
              >
                <Menu className="h-5 w-5" />
              </Button>
              
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    data-testid="button-match-chats"
                    className="hover-elevate active-elevate-2"
                  >
                    <span className="text-lg">[≡]</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64">
                  <DropdownMenuLabel className="font-mono">Match Chats</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {matchChats.length === 0 ? (
                    <div className="px-2 py-6 text-sm text-muted-foreground text-center font-mono">
                      No active chats
                    </div>
                  ) : (
                    matchChats.map((chat) => (
                      <DropdownMenuItem key={chat.matchId} asChild>
                        <Link href={`/match/${chat.matchId}`} data-testid={`link-chat-${chat.matchId}`}>
                          <div className="flex items-center justify-between w-full gap-2">
                            <div className="flex flex-col gap-1 flex-1">
                              <div className="font-mono font-semibold text-sm">
                                {chat.homeTeam} vs {chat.awayTeam}
                              </div>
                              <div className="text-xs text-muted-foreground font-mono">
                                {format(new Date(chat.startTime), "MMM d, h:mm a")}
                              </div>
                            </div>
                            {chat.unreadCount > 0 && (
                              <div className="shrink-0 bg-primary text-primary-foreground text-xs font-mono px-1.5 py-0.5 rounded" data-testid={`badge-unread-${chat.matchId}`}>
                                {chat.unreadCount}
                              </div>
                            )}
                          </div>
                        </Link>
                      </DropdownMenuItem>
                    ))
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
          <Link href="/">
            <h1 className="text-xl font-mono font-bold tracking-tight" data-testid="text-logo">
              PuntersForecast
            </h1>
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
                  <SearchPanel />
                </SheetContent>
              </Sheet>

              <Sheet open={notificationsOpen} onOpenChange={setNotificationsOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    data-testid="button-notifications"
                    className="hover-elevate active-elevate-2"
                  >
                    <Bell className="h-5 w-5" />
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
                    <span className="hidden sm:inline">{user?.username || user?.email}</span>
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
                    <Link href="/messages" data-testid="link-messages">
                      Messages
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/settings" data-testid="link-settings">
                      Settings
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <a href="/api/logout" data-testid="link-logout">
                      Logout
                    </a>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}

          {!isAuthenticated && (
            <div className="flex items-center gap-2">
              <Button asChild variant="ghost" data-testid="button-login" className="hover-elevate active-elevate-2">
                <a href="/api/login">Log in</a>
              </Button>
              <Button asChild data-testid="button-signup" className="hover-elevate active-elevate-2">
                <a href="/api/login">Sign up</a>
              </Button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
