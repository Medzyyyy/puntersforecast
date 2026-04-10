import { useQuery, useQueries } from "@tanstack/react-query";
import { usePageMeta } from "@/hooks/usePageMeta";
import { Link } from "wouter";
import { MessageSquare } from "lucide-react";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { Button } from "@/components/ui/button";

interface MatchChat {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  startTime: string;
  messageCount: number;
  unreadCount: number;
}

export default function Chats() {
  usePageMeta(
    "Live Match Chats",
    "Chat live during matches with other PuntersForecast users. React to plays, debate picks, and follow the action in real time.",
    "/chats"
  );
  const { isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();

  const { data: matchChats = [], isLoading } = useQuery<MatchChat[]>({
    queryKey: ["/api/match-chats"],
    enabled: isAuthenticated,
    refetchInterval: 30000,
  });

  const userCountQueries = useQueries({
    queries: matchChats.map(chat => ({
      queryKey: ["/api/matches", chat.matchId, "user-count"],
      enabled: isAuthenticated,
      refetchInterval: 10000,
      retry: false,
    })),
  });

  const getUserCount = (matchId: string): number => {
    const idx = matchChats.findIndex(c => c.matchId === matchId);
    if (idx === -1) return 0;
    return (userCountQueries[idx]?.data as { count: number } | undefined)?.count || 0;
  };

  const totalUnread = matchChats.reduce((sum, c) => sum + (c.unreadCount || 0), 0);

  return (
    <div className="container mx-auto px-4 py-6 max-w-2xl">
      <div className="mb-6">
        <h1 className="text-2xl font-mono font-black tracking-wider">MATCH CHATS</h1>
        <p className="text-sm text-muted-foreground font-mono mt-1">
          Live group chats for active and upcoming matches
        </p>
        {totalUnread > 0 && (
          <Badge className="mt-2 font-mono text-xs bg-primary text-primary-foreground">
            {totalUnread} unread
          </Badge>
        )}
      </div>

      {!isAuthenticated && (
        <div className="border border-border p-6 text-center space-y-3 mb-6">
          <MessageSquare className="h-8 w-8 mx-auto text-muted-foreground" />
          <p className="font-mono text-sm text-muted-foreground">
            Sign in to join match chats and send messages
          </p>
          <Button onClick={showLoginModal} size="sm" className="font-mono">
            Sign In
          </Button>
        </div>
      )}

      {isAuthenticated && isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map(i => (
            <div key={i} className="border border-border p-4 animate-pulse">
              <div className="h-4 bg-muted rounded w-3/4 mb-2" />
              <div className="h-3 bg-muted rounded w-1/2" />
            </div>
          ))}
        </div>
      ) : isAuthenticated && matchChats.length === 0 ? (
        <div className="border border-border p-12 text-center">
          <MessageSquare className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
          <p className="font-mono text-muted-foreground text-sm">No active match chats</p>
          <p className="font-mono text-muted-foreground/60 text-xs mt-1">
            Chats open when predictions are available for upcoming matches
          </p>
        </div>
      ) : isAuthenticated ? (
        <div className="space-y-2">
          {matchChats.map(chat => {
            const onlineCount = getUserCount(chat.matchId);
            const hasUnread = chat.unreadCount > 0;

            return (
              <Link key={chat.matchId} href={`/match-chat/${chat.matchId}`}>
                <div
                  className="flex items-center gap-4 p-4 border border-border hover-elevate active-elevate-2 cursor-pointer"
                  data-testid={`chat-row-${chat.matchId}`}
                >
                  <MessageSquare className="h-5 w-5 text-muted-foreground shrink-0" />

                  <div className="flex-1 min-w-0">
                    <div className="font-mono font-semibold text-sm truncate">
                      {chat.awayTeam} @ {chat.homeTeam}
                    </div>
                    <div className="flex items-center gap-3 mt-0.5">
                      <span className="font-mono text-xs text-muted-foreground">
                        {chat.league}
                      </span>
                      <span className="text-muted-foreground/50 text-xs">·</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {format(new Date(chat.startTime), "MMM d, h:mm a")}
                      </span>
                      {onlineCount > 0 && (
                        <>
                          <span className="text-muted-foreground/50 text-xs">·</span>
                          <span className="flex items-center gap-1 font-mono text-xs text-green-500">
                            <span className="inline-block w-1.5 h-1.5 bg-green-500 rounded-full" />
                            {onlineCount} online
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {chat.messageCount > 0 && (
                      <span className="font-mono text-xs text-muted-foreground">
                        {chat.messageCount}
                      </span>
                    )}
                    {hasUnread && (
                      <div
                        className="bg-primary text-primary-foreground text-xs font-mono px-1.5 py-0.5 min-w-[1.25rem] text-center"
                        data-testid={`unread-badge-${chat.matchId}`}
                      >
                        {chat.unreadCount}
                      </div>
                    )}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
