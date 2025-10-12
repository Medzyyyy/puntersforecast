import { useQuery, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDistanceToNow } from "date-fns";

interface SearchUser {
  id: string;
  username: string;
  rank: string;
  stars: number;
  profileImageUrl?: string;
}

interface DMThread {
  id: string;
  participants: Array<{
    userId: string;
    username: string;
    rank: string;
    profileImageUrl?: string;
  }>;
  lastMessage?: {
    text: string;
    createdAt: string;
  };
}

interface FollowRelation {
  followeeId: string;
}

interface UserSummary {
  user: any;
  stats: any;
  achievements: any[];
  recentPicks: any[];
  isFollowing?: boolean;
  canMessage?: boolean;
  followersCount: number;
  followingCount: number;
  following?: FollowRelation[];
}

export default function Messages() {
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [isNewDMOpen, setIsNewDMOpen] = useState(false);

  const { data: dmThreads, isLoading } = useQuery<DMThread[]>({
    queryKey: ["/api/dm-threads"],
    enabled: !!user,
  });

  const { data: searchResults } = useQuery<SearchUser[]>({
    queryKey: [`/api/users/search?q=${encodeURIComponent(searchQuery)}`],
    enabled: searchQuery.length > 0,
  });

  const { data: following } = useQuery<UserSummary, Error, FollowRelation[]>({
    queryKey: [`/api/users/${user?.id}/summary`],
    enabled: !!user,
    staleTime: 0,
    select: (data): FollowRelation[] => data.following || [],
  });

  const createDMThreadMutation = useMutation<DMThread, Error, string[]>({
    mutationFn: async (participantIds: string[]) => {
      const response = await apiRequest("POST", "/api/dm-threads", { participantIds });
      return await response.json();
    },
    onSuccess: (data: DMThread) => {
      queryClient.invalidateQueries({ queryKey: ["/api/dm-threads"] });
      setIsNewDMOpen(false);
      setSelectedUsers([]);
      setSearchQuery("");
      window.location.href = `/messages/${data.id}`;
    },
  });

  const getRankColor = (rank: string) => {
    const colors: Record<string, string> = {
      ROOKIE: "bg-slate-500",
      APPRENTICE: "bg-blue-500",
      VETERAN: "bg-purple-500",
      MASTER: "bg-orange-500",
      ORACLE: "bg-yellow-500",
    };
    return colors[rank] || "bg-slate-500";
  };

  const getThreadTitle = (thread: DMThread) => {
    const otherParticipants = thread.participants.filter(
      (p) => p.userId !== user?.id
    );
    
    if (otherParticipants.length === 0) return "You";
    if (otherParticipants.length === 1) return otherParticipants[0].username;
    if (otherParticipants.length === 2) {
      return `${otherParticipants[0].username}, ${otherParticipants[1].username}`;
    }
    return `${otherParticipants[0].username}, ${otherParticipants[1].username} +${otherParticipants.length - 2}`;
  };

  const handleStartDM = () => {
    if (selectedUsers.length > 0) {
      createDMThreadMutation.mutate(selectedUsers);
    }
  };

  if (!user) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Please log in to view messages</p>
      </div>
    );
  }

  return (
    <div className="container max-w-4xl py-8 space-y-6" data-testid="page-messages">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold font-mono">MESSAGES</h1>
        <Dialog open={isNewDMOpen} onOpenChange={setIsNewDMOpen}>
          <DialogTrigger asChild>
            <Button size="icon" data-testid="button-new-dm">
              <Plus className="w-4 h-4" />
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="font-mono">START NEW MESSAGE</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder="Search users you follow..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9"
                  data-testid="input-search-users"
                />
              </div>

              {searchQuery && searchResults && (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {searchResults.map((user) => {
                    const isFollowing = following?.some((f) => f.followeeId === user.id);
                    const isSelected = selectedUsers.includes(user.id);
                    
                    console.log('[MESSAGES] User check:', {
                      userId: user.id,
                      username: user.username,
                      following: following,
                      isFollowing,
                      isSelected,
                      selectedUsers
                    });
                    
                    if (!isFollowing) return null;

                    return (
                      <button
                        key={user.id}
                        onClick={() => {
                          if (isSelected) {
                            setSelectedUsers(selectedUsers.filter(id => id !== user.id));
                          } else {
                            setSelectedUsers([...selectedUsers, user.id]);
                          }
                        }}
                        className={`w-full flex items-center gap-3 p-3 rounded-md hover-elevate ${
                          isSelected ? "bg-accent" : ""
                        }`}
                        data-testid={`user-option-${user.id}`}
                      >
                        <Avatar className="w-8 h-8">
                          <AvatarImage src={user.profileImageUrl} />
                          <AvatarFallback>{user.username?.[0]?.toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <div className="flex-1 text-left">
                          <p className="font-mono text-sm">{user.username}</p>
                        </div>
                        <Badge className={getRankColor(user.rank)} variant="secondary">
                          {user.rank}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedUsers.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {selectedUsers.map(userId => {
                    const user = searchResults?.find((u) => u.id === userId);
                    if (!user) return null;
                    return (
                      <Badge key={userId} variant="secondary" className="gap-1">
                        {user.username}
                        <button
                          onClick={() => setSelectedUsers(selectedUsers.filter(id => id !== userId))}
                          className="ml-1 hover:text-destructive"
                        >
                          ×
                        </button>
                      </Badge>
                    );
                  })}
                </div>
              )}

              <Button
                onClick={handleStartDM}
                disabled={selectedUsers.length === 0 || createDMThreadMutation.isPending}
                className="w-full"
                data-testid="button-start-dm"
              >
                {createDMThreadMutation.isPending ? "Creating..." : "Start Message"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {isLoading ? (
        <div className="space-y-4">
          {[1, 2, 3].map(i => (
            <div key={i} className="p-4 border rounded-md animate-pulse">
              <div className="h-4 bg-muted rounded w-1/4 mb-2"></div>
              <div className="h-3 bg-muted rounded w-1/2"></div>
            </div>
          ))}
        </div>
      ) : dmThreads && dmThreads.length > 0 ? (
        <div className="space-y-2">
          {dmThreads.map((thread) => (
            <Link key={thread.id} href={`/messages/${thread.id}`}>
              <button
                className="w-full p-4 border rounded-md hover-elevate text-left"
                data-testid={`dm-thread-${thread.id}`}
              >
                <div className="flex items-center gap-3">
                  <div className="flex -space-x-2">
                    {thread.participants
                      .filter((p) => p.userId !== user.id)
                      .slice(0, 3)
                      .map((p) => (
                        <Avatar key={p.userId} className="w-10 h-10 border-2 border-background">
                          <AvatarImage src={p.profileImageUrl} />
                          <AvatarFallback>{p.username?.[0]?.toUpperCase()}</AvatarFallback>
                        </Avatar>
                      ))}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-mono font-semibold truncate">
                      {getThreadTitle(thread)}
                    </p>
                    {thread.lastMessage && (
                      <p className="text-sm text-muted-foreground truncate">
                        {thread.lastMessage.text}
                      </p>
                    )}
                  </div>
                  {thread.lastMessage && (
                    <p className="text-xs text-muted-foreground">
                      {formatDistanceToNow(new Date(thread.lastMessage.createdAt), { addSuffix: true })}
                    </p>
                  )}
                </div>
              </button>
            </Link>
          ))}
        </div>
      ) : (
        <div className="text-center py-12">
          <p className="text-muted-foreground mb-4">No messages yet</p>
          <Button variant="outline" onClick={() => setIsNewDMOpen(true)} data-testid="button-start-first-dm">
            Start your first message
          </Button>
        </div>
      )}
    </div>
  );
}
