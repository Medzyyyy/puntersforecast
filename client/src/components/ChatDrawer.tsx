import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RankTag } from "./RankTag";
import { useAuth } from "@/hooks/useAuth";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Send } from "lucide-react";
import { useWebSocket } from "@/hooks/useWebSocket";

interface Message {
  id: string;
  userId?: string;
  username?: string;
  rank?: string;
  kind: string;
  text: string;
  createdAt: string;
}

interface ChatDrawerProps {
  matchId: string;
  matchTitle: string;
  status: string;
  userHasPicked: boolean;
}

export function ChatDrawer({ matchId, matchTitle, status, userHasPicked }: ChatDrawerProps) {
  const { user } = useAuth();
  const [message, setMessage] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const { lastMessage: wsMessage } = useWebSocket();

  const { data: messages, refetch } = useQuery<Message[]>({
    queryKey: ["/api/matches", matchId, "chat"],
  });

  useEffect(() => {
    if (wsMessage && wsMessage.type === "chat" && wsMessage.data.matchId === matchId) {
      refetch();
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

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (message.trim() && userHasPicked) {
      sendMutation.mutate(message.trim());
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between p-4 border-b border-border">
        <h3 className="font-mono font-bold" data-testid="text-chat-title">
          {matchTitle} — Group Chat · {status}
        </h3>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {!messages || messages.length === 0 ? (
          <div className="text-sm text-muted-foreground text-center py-8">
            {userHasPicked ? "No messages yet. Start the conversation!" : "Make a pick to join the chat."}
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
                  <span className="font-semibold">{msg.username}:</span>{" "}
                  <span className="text-foreground">{msg.text}</span>
                </div>
              )}
            </div>
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {userHasPicked ? (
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
