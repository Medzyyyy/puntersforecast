import { useQuery, useMutation } from "@tanstack/react-query";
import { useRoute, useLocation } from "wouter";
import { useState, useRef, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { isUnauthorizedError } from "@/lib/authUtils";
import { Send, Share2, Check } from "lucide-react";
import { useWebSocket } from "@/hooks/useWebSocket";

interface ChatMessage {
  id: string;
  kind: "USER" | "SYSTEM";
  text: string;
  userId?: string;
  username?: string;
  rank?: string;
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
  homeTeamName: string;
  awayTeamName: string;
  scoreHome: number;
  scoreAway: number;
  status: string;
  startTime: string;
}

export default function MatchChat() {
  const [, params] = useRoute("/match-chat/:matchId");
  const [, navigate] = useLocation();
  const { user: currentUser } = useAuth();
  const { toast } = useToast();
  const [message, setMessage] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const playByPlayEndRef = useRef<HTMLDivElement>(null);
  const { lastMessage: wsMessage } = useWebSocket();

  const { data: messages, isLoading } = useQuery<ChatMessage[]>({
    queryKey: ["/api/matches", params?.matchId, "chat"],
    enabled: !!params?.matchId,
    refetchInterval: 3000,
  });

  const { data: match } = useQuery<MatchDetails>({
    queryKey: ["/api/matches", params?.matchId],
    enabled: !!params?.matchId,
    refetchInterval: 3000,
  });

  const { data: playByPlayEvents } = useQuery<PlayByPlayEvent[]>({
    queryKey: ["/api/matches", params?.matchId, "play-by-play"],
    enabled: !!params?.matchId,
    refetchInterval: 3000,
  });

  const { data: userPick } = useQuery<{ pick: string } | null>({
    queryKey: ["/api/picks", params?.matchId],
    enabled: !!params?.matchId && !!currentUser,
    retry: false,
  });

  const sendMessageMutation = useMutation({
    mutationFn: async (text: string) => {
      await apiRequest("POST", `/api/matches/${params?.matchId}/chat`, { text });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["/api/matches", params?.matchId, "chat"],
      });
      setMessage("");
    },
    onError: (error) => {
      if (isUnauthorizedError(error as Error)) {
        toast({
          title: "Unauthorized",
          description: "You are logged out. Logging in again...",
          variant: "destructive",
        });
        setTimeout(() => {
          window.location.href = "/api/login";
        }, 500);
        return;
      }
      toast({
        title: "Error",
        description: (error as Error).message || "Failed to send message",
        variant: "destructive",
      });
    },
  });

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    playByPlayEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [playByPlayEvents]);

  // Listen for WebSocket score updates and invalidate match query for instant refresh
  useEffect(() => {
    if (wsMessage && wsMessage.type === "score_update" && wsMessage.data.matchId === params?.matchId) {
      queryClient.invalidateQueries({ queryKey: ["/api/matches", params?.matchId] });
    }
    
    // Also listen for chat messages to refresh chat
    if (wsMessage && wsMessage.type === "chat" && wsMessage.data.matchId === params?.matchId) {
      queryClient.invalidateQueries({ queryKey: ["/api/matches", params?.matchId, "chat"] });
    }
  }, [wsMessage, params?.matchId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    sendMessageMutation.mutate(message.trim());
  };

  const handleShareLink = async () => {
    const url = `${window.location.origin}/match-chat/${params?.matchId}`;
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      toast({
        title: "Link copied!",
        description: "Share this match chat with anyone",
      });
      setTimeout(() => setLinkCopied(false), 2000);
    } catch (error) {
      toast({
        title: "Failed to copy",
        description: "Please copy the URL manually",
        variant: "destructive",
      });
    }
  };

  const canParticipate = currentUser && userPick;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-muted-foreground font-mono">Loading chat...</div>
      </div>
    );
  }

  const userMessages = messages?.filter((m) => m.kind === "USER") || [];

  return (
    <div className="container mx-auto py-4 px-4 max-w-6xl h-[calc(100vh-4rem)] flex flex-col gap-4">
      <Card className="flex-[3] flex flex-col overflow-hidden">
        <CardHeader className="py-3">
          <CardTitle className="text-lg font-mono">
            {match && match.status === "LIVE" 
              ? `${match.awayTeamAbbr} ${match.scoreAway || 0} - ${match.scoreHome || 0} ${match.homeTeamAbbr}`
              : "Live Play-by-Play"}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex-1 overflow-y-auto p-3 space-y-2">
          {!playByPlayEvents || playByPlayEvents.length === 0 ? (
            <div className="text-sm text-muted-foreground font-mono">
              No updates yet. Play-by-play will appear here when the match starts.
            </div>
          ) : (
            playByPlayEvents.map((event) => (
              <div
                key={event.id}
                className="p-2 border border-border text-sm font-mono"
                data-testid={`play-by-play-${event.id}`}
              >
                <div className="flex justify-between items-start gap-2">
                  <div className="flex-1">
                    {event.period && event.clock && (
                      <span className="text-muted-foreground mr-2">
                        Q{event.period} {event.clock}
                      </span>
                    )}
                    {event.description}
                  </div>
                  {event.scoreHome !== undefined && event.scoreAway !== undefined && (
                    <span className="text-muted-foreground whitespace-nowrap">
                      {event.scoreHome}-{event.scoreAway}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
          <div ref={playByPlayEndRef} />
        </CardContent>
      </Card>

      <Card className="flex-[5] flex flex-col overflow-hidden">
        <CardHeader className="py-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-lg font-mono">Match Chat</CardTitle>
            <Button
              size="sm"
              variant="outline"
              onClick={handleShareLink}
              data-testid="button-share-chat"
            >
              {linkCopied ? (
                <>
                  <Check className="h-4 w-4 mr-2" />
                  Copied
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4 mr-2" />
                  Share
                </>
              )}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="flex-1 flex flex-col p-0">
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {userMessages.length === 0 ? (
              <div className="text-sm text-muted-foreground font-mono p-2">
                No messages yet. Be the first to share your thoughts!
              </div>
            ) : (
              userMessages.map((msg) => (
                <div
                  key={msg.id}
                  className="p-2 border border-border font-mono text-sm break-words"
                  data-testid={`chat-message-${msg.id}`}
                >
                  [{msg.rank}] {msg.username}: {msg.text}
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          {!currentUser ? (
            <div className="p-3 border-t border-border">
              <div className="text-sm font-mono text-center space-y-2">
                <p className="text-muted-foreground">
                  Viewing as guest. Sign in to join the conversation.
                </p>
                <Button
                  variant="outline"
                  onClick={() => (window.location.href = "/api/login")}
                  data-testid="button-sign-in-chat"
                  className="w-full"
                >
                  Sign In to Chat
                </Button>
              </div>
            </div>
          ) : !userPick ? (
            <div className="p-3 border-t border-border">
              <div className="text-sm font-mono text-center space-y-2">
                <p className="text-muted-foreground">
                  Make a prediction to join the conversation.
                </p>
                <Button
                  variant="outline"
                  onClick={() => navigate("/")}
                  data-testid="button-make-pick-chat"
                  className="w-full"
                >
                  Make a Prediction
                </Button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="p-3 border-t border-border flex gap-2"
              data-testid="form-chat"
            >
              <Input
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Type your message..."
                disabled={sendMessageMutation.isPending}
                className="flex-1 font-mono"
                data-testid="input-message"
              />
              <Button
                type="submit"
                size="icon"
                disabled={sendMessageMutation.isPending || !message.trim()}
                data-testid="button-send"
              >
                <Send className="h-4 w-4" />
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
