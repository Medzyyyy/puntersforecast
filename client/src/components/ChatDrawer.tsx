import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RankTag } from "./RankTag";
import { UsernameBadge } from "./UsernameBadge";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Send } from "lucide-react";
import { useWebSocket } from "@/hooks/useWebSocket";

interface Message {
  id: string;
  userId?: string;
  username?: string;
  rank?: string;
  isPremium?: boolean;
  kind: string;
  text: string;
  createdAt: string;
}

interface PlayByPlayEvent {
  id: string;
  eventType: string;
  description: string;
  period?: number;
  clock?: string;
  scoreHome?: number;
  scoreAway?: number;
  eventTime: string;
}

interface MatchDetails {
  id: string;
  homeTeamAbbr: string;
  awayTeamAbbr: string;
  scoreHome: number;
  scoreAway: number;
  status: string;
}

interface ChatDrawerProps {
  matchId: string;
  matchTitle: string;
  status: string;
  userHasPicked: boolean;
}

export function ChatDrawer({ matchId, matchTitle, status, userHasPicked }: ChatDrawerProps) {
  const { user, isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();
  const [message, setMessage] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const { lastMessage: wsMessage, joinChatRoom, leaveChatRoom, getUserCount } = useWebSocket();

  const { data: messages, refetch } = useQuery<Message[]>({
    queryKey: ["/api/matches", matchId, "chat"],
  });

  const { data: match } = useQuery<MatchDetails>({
    queryKey: ["/api/matches", matchId],
    refetchInterval: 3000,
  });

  const { data: playByPlayEvents } = useQuery<PlayByPlayEvent[]>({
    queryKey: ["/api/matches", matchId, "play-by-play"],
    refetchInterval: 3000,
  });

  useEffect(() => {
    const msgData = wsMessage?.data as Record<string, unknown> | undefined;
    if (wsMessage && wsMessage.type === "chat" && msgData?.matchId === matchId) {
      refetch();
    }
    
    // Listen for score updates and invalidate match query for instant refresh
    if (wsMessage && wsMessage.type === "score_update" && msgData?.matchId === matchId) {
      queryClient.invalidateQueries({ queryKey: ["/api/matches", matchId] });
    }
  }, [wsMessage, matchId, refetch]);

  const sendMutation = useMutation({
    mutationFn: async (text: string) => {
      await apiRequest("POST", `/api/matches/${matchId}/chat`, { text });
    },
    onSuccess: () => {
      setMessage("");
      queryClient.invalidateQueries({ queryKey: ["/api/matches", matchId, "chat"] });
    },
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Join chat room on mount, leave on unmount
  useEffect(() => {
    joinChatRoom(matchId);
    return () => {
      leaveChatRoom(matchId);
    };
  }, [matchId, joinChatRoom, leaveChatRoom]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (message.trim() && userHasPicked) {
      sendMutation.mutate(message.trim());
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between p-4 border-b border-border">
        <div className="flex items-center gap-3">
          <h3 className="font-mono font-bold" data-testid="text-chat-title">
            {matchTitle} — Group Chat · {status}
          </h3>
          <div className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground" data-testid="text-user-count">
            <span className="inline-block w-2 h-2 bg-green-500 rounded-full"></span>
            {getUserCount(matchId)} online
          </div>
        </div>
      </div>

      {/* Play-by-Play Section */}
      {status === "LIVE" && playByPlayEvents && playByPlayEvents.length > 0 && (
        <div className="border-b border-border p-3 max-h-48 overflow-y-auto">
          <h4 className="font-mono text-xs text-muted-foreground mb-2">
            {match 
              ? `${match.awayTeamAbbr} ${match.scoreAway || 0} - ${match.scoreHome || 0} ${match.homeTeamAbbr}`
              : "LIVE PLAY-BY-PLAY"}
          </h4>
          <div className="space-y-1">
            {playByPlayEvents.slice(-5).reverse().map((event) => (
              <div
                key={event.id}
                className="text-xs font-mono text-muted-foreground"
                data-testid={`play-by-play-${event.id}`}
              >
                {event.period && event.clock && (
                  <span className="mr-2">Q{event.period} {event.clock}</span>
                )}
                {event.description}
                {event.scoreHome !== undefined && event.scoreAway !== undefined && (
                  <span className="ml-2">{event.scoreHome}-{event.scoreAway}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Chat Messages Section */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {!messages || messages.length === 0 ? (
          <div className="text-sm text-muted-foreground text-center py-8">
            {!isAuthenticated ? "Sign in to join the chat" : userHasPicked ? "No messages yet. Start the conversation!" : "Make a pick to join the chat."}
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className="font-mono text-sm break-words"
              data-testid={`message-${msg.id}`}
            >
              {msg.kind === "SYSTEM" ? (
                <div className="text-muted-foreground">
                  <span className="text-accent-foreground">[SYSTEM]</span> {msg.text}
                </div>
              ) : (
                <div>
                  <RankTag rank={msg.rank as any} className="mr-2" />
                  <span className="font-semibold">
                    <UsernameBadge username={msg.username || "Unknown"} isPremium={msg.isPremium || false} />:
                  </span>{" "}
                  <span className="text-foreground">{msg.text}</span>
                </div>
              )}
            </div>
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {!isAuthenticated ? (
        <div className="p-4 border-t border-border">
          <Button
            onClick={showLoginModal}
            className="w-full hover-elevate active-elevate-2"
            data-testid="button-sign-in-chat"
          >
            Sign in to chat
          </Button>
        </div>
      ) : userHasPicked ? (
        <form onSubmit={handleSend} className="p-4 border-t border-border">
          <div className="flex gap-2">
            <Input
              type="text"
              placeholder="[ Type your message... ]"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              disabled={sendMutation.isPending}
              data-testid="input-chat-message"
              className="flex-1"
            />
            <Button
              type="submit"
              disabled={!message.trim() || sendMutation.isPending}
              data-testid="button-send-message"
              className="hover-elevate active-elevate-2"
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </form>
      ) : (
        <div className="p-4 border-t border-border text-sm text-muted-foreground text-center">
          Make a pick to post messages
        </div>
      )}
    </div>
  );
}
