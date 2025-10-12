import { useQuery, useMutation } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { useState, useRef, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { isUnauthorizedError } from "@/lib/authUtils";
import { Send } from "lucide-react";

interface ChatMessage {
  id: string;
  kind: "USER" | "SYSTEM";
  text: string;
  userId?: string;
  username?: string;
  userRank?: string;
  createdAt: string;
}

interface MatchData {
  id: string;
  homeTeamAbbr: string;
  awayTeamAbbr: string;
  homeTeam: string;
  awayTeam: string;
  scoreHome: number | null;
  scoreAway: number | null;
  status: string;
  clock: string | null;
  startTime: string;
}

export default function MatchChat() {
  const [, params] = useRoute("/match-chat/:matchId");
  const { user: currentUser } = useAuth();
  const { toast } = useToast();
  const [message, setMessage] = useState("");
  const chatEndRef = useRef<HTMLDivElement>(null);

  const { data: messages, isLoading } = useQuery<ChatMessage[]>({
    queryKey: ["/api/matches", params?.matchId, "chat"],
    enabled: !!params?.matchId,
    refetchInterval: 3000,
  });

  const { data: matchData } = useQuery<MatchData>({
    queryKey: ["/api/matches", params?.matchId],
    enabled: !!params?.matchId,
    refetchInterval: 3000,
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    sendMessageMutation.mutate(message.trim());
  };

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
      {matchData && (
        <Card className="overflow-hidden">
          <CardContent className="p-6 text-center">
            <div className="text-4xl font-mono font-bold" data-testid="text-live-score">
              {matchData.homeTeamAbbr} {matchData.scoreHome ?? 0} - {matchData.scoreAway ?? 0} {matchData.awayTeamAbbr}
            </div>
            <div className="text-sm text-muted-foreground font-mono mt-2">
              {matchData.status === "LIVE" && matchData.clock && (
                <span data-testid="text-game-clock">{matchData.clock}</span>
              )}
              {matchData.status === "SCHEDULED" && (
                <span data-testid="text-match-status">Scheduled: {new Date(matchData.startTime).toLocaleString()}</span>
              )}
              {(matchData.status === "FINAL" || matchData.status === "PROVISIONAL") && (
                <span data-testid="text-match-status">{matchData.status}</span>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="flex-[5] flex flex-col overflow-hidden">
        <CardHeader className="py-3">
          <CardTitle className="text-lg font-mono">Match Chat</CardTitle>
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
                  [{msg.userRank}] {msg.username}: {msg.text}
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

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
        </CardContent>
      </Card>
    </div>
  );
}
