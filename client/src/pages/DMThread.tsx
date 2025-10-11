import { useQuery, useMutation } from "@tanstack/react-query";
import { useState, useEffect, useRef } from "react";
import { useParams, useLocation } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { useWebSocket } from "@/hooks/useWebSocket";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ArrowLeft, Send, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDistanceToNow } from "date-fns";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export default function DMThread() {
  const { threadId } = useParams();
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const [messageText, setMessageText] = useState("");
  const [isAddParticipantOpen, setIsAddParticipantOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const { data: thread } = useQuery({
    queryKey: [`/api/dm-threads/${threadId}/messages`],
    queryFn: async () => {
      const response = await fetch(`/api/dm-threads/${threadId}/messages`, {
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Failed to fetch thread');
      return response.json();
    },
    enabled: !!threadId && !!user,
  });

  const { data: participants } = useQuery({
    queryKey: [`/api/dm-threads/${threadId}`],
    queryFn: async () => {
      const threads = await fetch('/api/dm-threads', { credentials: 'include' }).then(r => r.json());
      const currentThread = threads.find((t: any) => t.id === threadId);
      return currentThread?.participants || [];
    },
    enabled: !!threadId && !!user,
  });

  const { data: searchResults } = useQuery({
    queryKey: ["/api/users/search", searchQuery],
    enabled: searchQuery.length > 0,
  });

  const { data: following } = useQuery({
    queryKey: [`/api/users/${user?.id}/summary`],
    enabled: !!user,
    select: (data: any) => data.following || [],
  });

  const sendMessageMutation = useMutation({
    mutationFn: async (text: string) => {
      return await apiRequest("POST", `/api/dm-threads/${threadId}/messages`, { text });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/dm-threads/${threadId}/messages`] });
      setMessageText("");
    },
  });

  const addParticipantsMutation = useMutation({
    mutationFn: async (participantIds: string[]) => {
      const response = await apiRequest("POST", `/api/dm-threads/${threadId}/participants`, { participantIds });
      return await response.json();
    },
    onSuccess: (data) => {
      if (data.newThread && data.thread) {
        queryClient.invalidateQueries({ queryKey: ["/api/dm-threads"] });
        navigate(`/messages/${data.thread.id}`);
      } else {
        queryClient.invalidateQueries({ queryKey: [`/api/dm-threads/${threadId}`] });
        queryClient.invalidateQueries({ queryKey: ["/api/dm-threads"] });
      }
      setIsAddParticipantOpen(false);
      setSelectedUsers([]);
      setSearchQuery("");
    },
  });

  useWebSocket((message) => {
    if (message.type === "dm" && message.data.threadId === threadId) {
      queryClient.invalidateQueries({ queryKey: [`/api/dm-threads/${threadId}/messages`] });
    }
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [thread]);

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (messageText.trim() && !sendMessageMutation.isPending) {
      sendMessageMutation.mutate(messageText.trim());
    }
  };

  const handleAddParticipants = () => {
    if (selectedUsers.length > 0) {
      addParticipantsMutation.mutate(selectedUsers);
    }
  };

  const getRankColor = (rank: string) => {
    const colors: Record<string, string> = {
      ROOKIE: "text-slate-500",
      APPRENTICE: "text-blue-500",
      VETERAN: "text-purple-500",
      MASTER: "text-orange-500",
      ORACLE: "text-yellow-500",
    };
    return colors[rank] || "text-slate-500";
  };

  const getThreadTitle = () => {
    if (!participants) return "Loading...";
    const otherParticipants = participants.filter((p: any) => p.userId !== user?.id);
    
    if (otherParticipants.length === 0) return "You";
    if (otherParticipants.length === 1) return otherParticipants[0].username;
    if (otherParticipants.length === 2) {
      return `${otherParticipants[0].username}, ${otherParticipants[1].username}`;
    }
    return `${otherParticipants[0].username}, ${otherParticipants[1].username} +${otherParticipants.length - 2}`;
  };

  if (!user) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Please log in to view messages</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full" data-testid="page-dm-thread">
      <div className="border-b p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button
            size="icon"
            variant="ghost"
            onClick={() => navigate("/messages")}
            data-testid="button-back-to-messages"
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h2 className="font-mono font-semibold">{getThreadTitle()}</h2>
            <p className="text-sm text-muted-foreground">
              {participants?.length || 0} participant{participants?.length !== 1 ? 's' : ''}
            </p>
          </div>
        </div>

        <Dialog open={isAddParticipantOpen} onOpenChange={setIsAddParticipantOpen}>
          <DialogTrigger asChild>
            <Button size="icon" variant="ghost" data-testid="button-add-participant">
              <Plus className="w-4 h-4" />
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="font-mono">ADD PARTICIPANTS</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <Input
                placeholder="Search users you follow..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                data-testid="input-search-add-participant"
              />

              {searchQuery && searchResults && (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {searchResults.map((searchUser: any) => {
                    const isFollowing = following?.some((f: any) => f.followeeId === searchUser.id);
                    const isAlreadyParticipant = participants?.some((p: any) => p.userId === searchUser.id);
                    const isSelected = selectedUsers.includes(searchUser.id);
                    
                    if (!isFollowing || isAlreadyParticipant) return null;

                    return (
                      <button
                        key={searchUser.id}
                        onClick={() => {
                          if (isSelected) {
                            setSelectedUsers(selectedUsers.filter(id => id !== searchUser.id));
                          } else {
                            setSelectedUsers([...selectedUsers, searchUser.id]);
                          }
                        }}
                        className={`w-full flex items-center gap-3 p-3 rounded-md hover-elevate ${
                          isSelected ? "bg-accent" : ""
                        }`}
                        data-testid={`add-participant-option-${searchUser.id}`}
                      >
                        <Avatar className="w-8 h-8">
                          <AvatarImage src={searchUser.profileImageUrl} />
                          <AvatarFallback>{searchUser.username?.[0]?.toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <div className="flex-1 text-left">
                          <p className="font-mono text-sm">{searchUser.username}</p>
                        </div>
                        <Badge variant="secondary">
                          {searchUser.rank}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedUsers.length > 0 && (
                <Button
                  onClick={handleAddParticipants}
                  disabled={addParticipantsMutation.isPending}
                  className="w-full"
                  data-testid="button-confirm-add-participants"
                >
                  {addParticipantsMutation.isPending ? "Adding..." : `Add ${selectedUsers.length} participant${selectedUsers.length !== 1 ? 's' : ''}`}
                </Button>
              )}
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {thread && thread.map((message: any) => {
          const sender = participants?.find((p: any) => p.userId === message.userId);
          const isOwnMessage = message.userId === user.id;

          return (
            <div
              key={message.id}
              className={`flex gap-3 ${isOwnMessage ? "flex-row-reverse" : ""}`}
              data-testid={`message-${message.id}`}
            >
              <Avatar className="w-8 h-8 flex-shrink-0">
                <AvatarImage src={sender?.profileImageUrl} />
                <AvatarFallback>{sender?.username?.[0]?.toUpperCase()}</AvatarFallback>
              </Avatar>
              <div className={`flex-1 min-w-0 ${isOwnMessage ? "text-right" : ""}`}>
                <div className="flex items-baseline gap-2 mb-1">
                  <span className={`font-mono text-sm font-semibold ${getRankColor(sender?.rank || "ROOKIE")}`}>
                    [{sender?.rank || "ROOKIE"}] {sender?.username || "Unknown"}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatDistanceToNow(new Date(message.createdAt), { addSuffix: true })}
                  </span>
                </div>
                <p className="text-sm break-words">{message.text}</p>
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      <form onSubmit={handleSendMessage} className="border-t p-4">
        <div className="flex gap-2">
          <Input
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
            placeholder="Type a message..."
            disabled={sendMessageMutation.isPending}
            data-testid="input-dm-message"
          />
          <Button
            type="submit"
            size="icon"
            disabled={!messageText.trim() || sendMessageMutation.isPending}
            data-testid="button-send-dm"
          >
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}
