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
import { ReportButton } from "@/components/ReportButton";
import { useWebSocket } from "@/hooks/useWebSocket";
import { GuestUsernameModal } from "@/components/GuestUsernameModal";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { analytics } from "@/lib/analytics";
import { UsernameBadge } from "@/components/UsernameBadge";
import { RoleIdentityPicker, RoleBadge, type PostAsRole } from "@/components/RoleIdentityPicker";
import { useSessionRole } from "@/hooks/useSessionRole";

interface ChatMessage {
  id: string;
  kind: "USER" | "SYSTEM";
  text: string;
  userId?: string;
  username?: string;
  rank?: string;
  weeklyWinCount?: number;
  isPremium?: boolean;
  currentWeeklyChampion?: boolean;
  currentMonthlyChampion?: boolean;
  isGuest?: boolean;
  guestUsername?: string;
  postAsRole?: string | null;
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
  const { user: currentUser, isAdmin, isModerator } = useAuth();
  const { showLoginModal } = useAuthModal();
  const { toast } = useToast();
  const [message, setMessage] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const [showGuestModal, setShowGuestModal] = useState(false);
  const [chatPostAsRole, setChatPostAsRole] = useSessionRole();

  const [guestUsername, setGuestUsername] = useState<string>(() => {
    return localStorage.getItem("guestUsername") || "";
  });
  const chatEndRef = useRef<HTMLDivElement>(null);
  const playByPlayEndRef = useRef<HTMLDivElement>(null);
  const { lastMessage: wsMessage, joinChatRoom, leaveChatRoom, getUserCount } = useWebSocket();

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
      const payload: { text: string; isGuest?: boolean; guestUsername?: string; postAsRole?: string } = { text };
      
      if (!currentUser && guestUsername) {
        payload.isGuest = true;
        payload.guestUsername = guestUsername;
      }

      if (currentUser && chatPostAsRole !== "self") {
        payload.postAsRole = chatPostAsRole;
      }
      
      await apiRequest("POST", `/api/matches/${params?.matchId}/chat`, payload);
    },
    onSuccess: () => {
      // Track chat message sent
      if (params?.matchId) {
        analytics.chat.message(params.matchId, !currentUser);
      }
      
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
    const msgData = wsMessage?.data as Record<string, unknown> | undefined;
    if (wsMessage && wsMessage.type === "score_update" && msgData?.matchId === params?.matchId) {
      queryClient.invalidateQueries({ queryKey: ["/api/matches", params?.matchId] });
    }
    
    // Also listen for chat messages to refresh chat
    if (wsMessage && wsMessage.type === "chat" && msgData?.matchId === params?.matchId) {
      queryClient.invalidateQueries({ queryKey: ["/api/matches", params?.matchId, "chat"] });
    }
  }, [wsMessage, params?.matchId]);

  // Join chat room on mount, leave on unmount
  useEffect(() => {
    if (params?.matchId) {
      joinChatRoom(params.matchId);
      return () => {
        leaveChatRoom(params.matchId);
      };
    }
  }, [params?.matchId, joinChatRoom, leaveChatRoom]);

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
      
      // Track share click
      if (params?.matchId) {
        analytics.chat.share(params.matchId);
      }
      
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

  const handleGuestUsernameSubmit = (username: string) => {
    setGuestUsername(username);
    localStorage.setItem("guestUsername", username);
    setShowGuestModal(false);
    
    // Track guest username set and chat join
    analytics.user.guestUsername();
    if (params?.matchId) {
      analytics.chat.join(params.matchId, true);
    }
    
    toast({
      title: "Welcome!",
      description: `Chatting as ${username}`,
    });
  };

  const handleJoinChat = () => {
    setShowGuestModal(true);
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
    <div className="container mx-auto px-4 max-w-6xl h-[calc(100vh-4rem)] flex flex-col">
      {/* Page header */}
      <div className="py-5 border-b border-border shrink-0">
        <div className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground mb-1.5">
          PUNTERSFORECAST · MATCH CHAT
        </div>
        <h1 className="font-mono font-bold text-xl sm:text-2xl leading-none tracking-tight">
          {match ? `${match.awayTeamName} vs ${match.homeTeamName}` : 'MATCH CHAT'}
        </h1>
      </div>
      {/* Content */}
      <div className="flex-1 py-3 flex flex-col gap-4 min-h-0">
      <Card className="flex-[3] flex flex-col overflow-hidden min-h-0">
        <CardHeader className="py-3 shrink-0">
          <CardTitle className="text-lg font-mono">
            {match && match.status === "LIVE" 
              ? `${match.awayTeamAbbr} ${match.scoreAway || 0} - ${match.scoreHome || 0} ${match.homeTeamAbbr}`
              : "Live Play-by-Play"}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex-1 overflow-y-auto p-3 space-y-2 min-h-0">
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
            <div className="flex items-center gap-3">
              <CardTitle className="text-lg font-mono">Match Chat</CardTitle>
              <div className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
                <span className="inline-block w-2 h-2 bg-green-500 rounded-full"></span>
                {getUserCount(params?.matchId || "")} online
              </div>
            </div>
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
        <CardContent className="flex-1 flex flex-col p-0 min-h-0">
          <div className="flex-1 overflow-y-auto p-3 space-y-2 min-h-0">
            {userMessages.length === 0 ? (
              <div className="text-sm text-muted-foreground font-mono p-2">
                No messages yet. Be the first to share your thoughts!
              </div>
            ) : (
              userMessages.map((msg) => (
                <div
                  key={msg.id}
                  className="p-2 border border-border font-mono text-sm break-words flex items-start justify-between gap-2"
                  data-testid={`chat-message-${msg.id}`}
                >
                  <div className="flex-1 min-w-0">
                    {msg.isGuest ? (
                      <>
                        <span className="text-muted-foreground">[Guest]</span> {msg.guestUsername}: {msg.text}
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 flex-wrap">
                        {msg.postAsRole && <RoleBadge role={msg.postAsRole} />}
                        [{msg.rank}] <UsernameBadge 
                          username={msg.username || "Unknown"} 
                          isPremium={msg.isPremium || false}
                          currentWeeklyChampion={msg.currentWeeklyChampion}
                          currentMonthlyChampion={msg.currentMonthlyChampion}
                        />
                        : {msg.text}
                      </span>
                    )}
                  </div>
                  {currentUser && msg.kind === "USER" && currentUser.id !== msg.userId && (
                    <div className="shrink-0">
                      <ReportButton contentType="chat_message" contentId={msg.id} matchId={params?.matchId} />
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          {!currentUser ? (
            guestUsername ? (
              <form
                onSubmit={handleSubmit}
                className="p-3 border-t border-border"
                data-testid="form-chat"
              >
                <div className="flex gap-2">
                  <Input
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder={`Chatting as ${guestUsername}...`}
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
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <p className="text-xs text-muted-foreground font-mono">
                    Chatting as guest: {guestUsername}
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => (window.location.href = "/api/login")}
                    data-testid="button-sign-in-chat"
                  >
                    Sign in for full features
                  </Button>
                </div>
              </form>
            ) : (
              <div className="p-3 border-t border-border">
                <div className="text-sm font-mono text-center space-y-2">
                  <p className="text-muted-foreground">
                    Join the conversation as a guest
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      onClick={handleJoinChat}
                      data-testid="button-join-chat-guest"
                      className="flex-1"
                    >
                      Join Chat as Guest
                    </Button>
                    <Button
                      variant="default"
                      onClick={showLoginModal}
                      data-testid="button-sign-in-chat"
                      className="flex-1"
                    >
                      Sign In
                    </Button>
                  </div>
                </div>
              </div>
            )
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
            <div className="border-t border-border">
              {(isAdmin || isModerator) && (
                <div className="px-3 pt-2 flex items-center gap-2">
                  <RoleIdentityPicker
                    currentRole={chatPostAsRole}
                    onChange={setChatPostAsRole}
                    username={currentUser?.username || ""}
                    isAdmin={isAdmin}
                    isModerator={isModerator}
                  />
                </div>
              )}
              <form
                onSubmit={handleSubmit}
                className="p-3 flex gap-2"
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
            </div>
          )}
        </CardContent>
      </Card>

      </div>

      <GuestUsernameModal
        isOpen={showGuestModal}
        onClose={() => setShowGuestModal(false)}
        onSubmit={handleGuestUsernameSubmit}
      />
    </div>
  );
}
