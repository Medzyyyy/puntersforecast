import { useState } from "react";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useSessionRole } from "@/hooks/useSessionRole";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowUp, ArrowDown, MessageSquare, Trash2 } from "lucide-react";
import { ReportButton } from "@/components/ReportButton";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { RankTag } from "@/components/RankTag";
import { UsernameBadge } from "@/components/UsernameBadge";
import { RoleIdentityPicker, RoleBadge, type PostAsRole } from "@/components/RoleIdentityPicker";
import { formatDistanceToNow } from "date-fns";
import { Link } from "wouter";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

interface SocialPost {
  id: string;
  authorId: string | null;
  username: string;
  content: string;
  upvotes: number;
  downvotes: number;
  parentId: string | null;
  isAnonymous?: boolean;
  postAsRole?: string | null;
  createdAt: string;
  deletedAt?: string | null;
  userVote?: "up" | "down" | null;
  authorRank?: string;
  replyCount?: number;
}

interface LeaderboardEntry {
  position: number;
  userId: string;
  username: string;
  rank: string;
  stars: number;
  achievements: string[];
  isPremium: boolean;
  currentWeeklyChampion?: boolean;
  currentMonthlyChampion?: boolean;
}

interface PostCardProps {
  post: SocialPost;
  isReply?: boolean;
  onReplySuccess?: () => void;
}

function PostCard({ post, isReply = false, onReplySuccess }: PostCardProps) {
  const { user, isAuthenticated, isAdmin, isModerator } = useAuth();
  const { toast } = useToast();
  const [showReplyForm, setShowReplyForm] = useState(false);
  const [replyContent, setReplyContent] = useState("");
  const [replyAnonymous, setReplyAnonymous] = useState(false);
  const [replyPostAsRole, setReplyPostAsRole] = useSessionRole();
  const [showReplies, setShowReplies] = useState(false);

  const { data: replies = [] } = useQuery<SocialPost[]>({
    queryKey: [`/api/socials/posts/${post.id}/replies`],
    enabled: !isReply && showReplies,
  });

  const voteMutation = useMutation({
    mutationFn: async (voteType: "up" | "down") => {
      const response = await apiRequest("POST", `/api/socials/posts/${post.id}/vote`, {
        voteType,
      });
      return await response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ 
        predicate: (query) => 
          typeof query.queryKey[0] === 'string' && 
          query.queryKey[0].startsWith('/api/socials/posts?sort=')
      });
      if (isReply) {
        queryClient.invalidateQueries({ queryKey: [`/api/socials/posts/${post.parentId}/replies`] });
      }
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to vote on post",
        variant: "destructive",
      });
    },
  });

  const replyMutation = useMutation({
    mutationFn: async ({ content, isAnonymous, postAsRole }: { content: string; isAnonymous: boolean; postAsRole?: string | null }) => {
      const response = await apiRequest("POST", "/api/socials/posts", {
        content,
        parentId: post.id,
        isAnonymous,
        postAsRole: postAsRole && postAsRole !== "self" ? postAsRole : null,
      });
      return await response.json();
    },
    onSuccess: () => {
      toast({
        title: "Success",
        description: "Reply posted successfully",
      });
      setReplyContent("");
      setReplyAnonymous(false);
      setShowReplyForm(false);
      setShowReplies(true);
      queryClient.invalidateQueries({ queryKey: [`/api/socials/posts/${post.id}/replies`] });
      queryClient.invalidateQueries({ 
        predicate: (query) => 
          typeof query.queryKey[0] === 'string' && 
          query.queryKey[0].startsWith('/api/socials/posts?sort=')
      });
      onReplySuccess?.();
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to post reply",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("DELETE", `/api/socials/posts/${post.id}`);
      return await response.json();
    },
    onSuccess: () => {
      toast({
        title: "Success",
        description: "Post deleted successfully",
      });
      queryClient.invalidateQueries({ 
        predicate: (query) => 
          typeof query.queryKey[0] === 'string' && 
          query.queryKey[0].startsWith('/api/socials/posts?sort=')
      });
      if (post.parentId) {
        queryClient.invalidateQueries({ queryKey: [`/api/socials/posts/${post.parentId}/replies`] });
      }
      onReplySuccess?.();
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to delete post",
        variant: "destructive",
      });
    },
  });

  const handleVote = (voteType: "up" | "down") => {
    voteMutation.mutate(voteType);
  };

  const handleReplySubmit = () => {
    if (!replyContent.trim()) {
      toast({
        title: "Error",
        description: "Reply cannot be empty",
        variant: "destructive",
      });
      return;
    }
    if (replyContent.length > 2000) {
      toast({
        title: "Error",
        description: "Reply must be 2000 characters or less",
        variant: "destructive",
      });
      return;
    }
    replyMutation.mutate({ content: replyContent, isAnonymous: replyAnonymous, postAsRole: replyPostAsRole });
  };

  const isAuthor = isAuthenticated && user?.id === post.authorId;

  return (
    <div className={isReply ? "ml-3 sm:ml-6 border-l-2 border-muted pl-3 sm:pl-4" : ""}>
      <Card className="mb-3" data-testid={`post-${post.id}`}>
        <CardContent className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <RoleBadge role={post.postAsRole} />
                {post.authorId ? (
                  <Link href={`/profile/${post.authorId}`}>
                    <span className="font-mono font-bold hover-elevate cursor-pointer">
                      {post.username}
                    </span>
                  </Link>
                ) : (
                  <span className="font-mono font-bold">{post.username}</span>
                )}
                {post.authorId && post.authorRank && (
                  <RankTag rank={post.authorRank} />
                )}
              </div>
              <p className="font-mono text-sm whitespace-pre-wrap break-words">{post.content}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap text-xs font-mono text-muted-foreground">
            <span>{formatDistanceToNow(new Date(post.createdAt), { addSuffix: true })}</span>
            {!post.deletedAt && (
              <>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className={`h-7 px-2 ${post.userVote === "up" ? "text-green-500" : ""}`}
                    onClick={() => handleVote("up")}
                    data-testid={`button-upvote-${post.id}`}
                  >
                    <ArrowUp className="w-4 h-4" />
                    <span className="ml-1">{post.upvotes}</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className={`h-7 px-2 ${post.userVote === "down" ? "text-red-500" : ""}`}
                    onClick={() => handleVote("down")}
                    data-testid={`button-downvote-${post.id}`}
                  >
                    <ArrowDown className="w-4 h-4" />
                    <span className="ml-1">{post.downvotes}</span>
                  </Button>
                </div>
                {!isReply && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2"
                    onClick={() => setShowReplyForm(!showReplyForm)}
                    data-testid={`button-reply-${post.id}`}
                  >
                    <MessageSquare className="w-4 h-4 mr-1" />
                    Reply
                  </Button>
                )}
              </>
            )}
            {!isReply && (post.replyCount || 0) > 0 && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2"
                onClick={() => setShowReplies(!showReplies)}
              >
                {showReplies ? "Hide" : "Show"} {post.replyCount} {post.replyCount === 1 ? "reply" : "replies"}
              </Button>
            )}
            {isAdmin && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-destructive hover:text-destructive"
                    data-testid={`button-delete-${post.id}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete Post</AlertDialogTitle>
                    <AlertDialogDescription>
                      Are you sure you want to delete this post? This action cannot be undone.
                      {!isReply && (post.replyCount || 0) > 0 && (
                        <span className="block mt-2 text-destructive">
                          Note: This post has {post.replyCount} {post.replyCount === 1 ? "reply" : "replies"} that will remain visible.
                        </span>
                      )}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => deleteMutation.mutate()}
                      disabled={deleteMutation.isPending}
                      className="bg-destructive hover:bg-destructive/90"
                    >
                      {deleteMutation.isPending ? "Deleting..." : "Delete"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {!isAuthor && !post.deletedAt && user && (
              <ReportButton contentType="social_post" contentId={post.id} />
            )}
          </div>

          {showReplyForm && (
            <div className="space-y-2 pt-2 border-t">
              <Textarea
                placeholder="Write a reply..."
                value={replyContent}
                onChange={(e) => setReplyContent(e.target.value)}
                maxLength={2000}
                className="resize-none font-mono text-sm"
                data-testid={`textarea-reply-${post.id}`}
              />
              {isAuthenticated && (
                <div className="flex items-center gap-2 flex-wrap">
                  <Checkbox
                    id={`reply-anonymous-${post.id}`}
                    checked={replyAnonymous}
                    onCheckedChange={(checked) => {
                      const val = checked === true;
                      setReplyAnonymous(val);
                      if (val) setReplyPostAsRole("self");
                    }}
                    data-testid={`checkbox-anonymous-reply-${post.id}`}
                  />
                  <label
                    htmlFor={`reply-anonymous-${post.id}`}
                    className="text-xs font-mono text-muted-foreground cursor-pointer"
                  >
                    Post anonymously
                  </label>
                  {(isAdmin || isModerator) && !replyAnonymous && (
                    <RoleIdentityPicker
                      currentRole={replyPostAsRole}
                      onChange={setReplyPostAsRole}
                      username={user?.username || ""}
                      isAdmin={isAdmin}
                      isModerator={isModerator}
                    />
                  )}
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-muted-foreground">
                  {replyContent.length}/2000
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setShowReplyForm(false);
                      setReplyContent("");
                      setReplyAnonymous(false);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleReplySubmit}
                    disabled={replyMutation.isPending}
                    data-testid={`button-submit-reply-${post.id}`}
                  >
                    {replyMutation.isPending ? "Posting..." : "Reply"}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {!isReply && showReplies && replies.length > 0 && (
        <div className="space-y-2 mb-3">
          {replies.map((reply) => (
            <PostCard key={reply.id} post={reply} isReply onReplySuccess={() => {
              queryClient.invalidateQueries({ queryKey: [`/api/socials/posts/${post.id}/replies`] });
            }} />
          ))}
        </div>
      )}
    </div>
  );
}

function PostCreationForm() {
  const { user, isAuthenticated, isAdmin, isModerator } = useAuth();
  const { toast } = useToast();
  const [content, setContent] = useState("");
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [postAsRole, setPostAsRole] = useSessionRole();

  const createPostMutation = useMutation({
    mutationFn: async ({ content, isAnonymous, postAsRole }: { content: string; isAnonymous: boolean; postAsRole: PostAsRole }) => {
      const response = await apiRequest("POST", "/api/socials/posts", {
        content,
        parentId: null,
        isAnonymous,
        postAsRole: postAsRole !== "self" ? postAsRole : null,
      });
      return await response.json();
    },
    onSuccess: () => {
      toast({
        title: "Success",
        description: "Post created successfully",
      });
      setContent("");
      setIsAnonymous(false);
      queryClient.invalidateQueries({ 
        predicate: (query) => 
          typeof query.queryKey[0] === 'string' && 
          query.queryKey[0].startsWith('/api/socials/posts?sort=')
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to create post",
        variant: "destructive",
      });
    },
  });

  const handleSubmit = () => {
    if (!content.trim()) {
      toast({
        title: "Error",
        description: "Post cannot be empty",
        variant: "destructive",
      });
      return;
    }
    if (content.length > 2000) {
      toast({
        title: "Error",
        description: "Post must be 2000 characters or less",
        variant: "destructive",
      });
      return;
    }
    createPostMutation.mutate({ content, isAnonymous, postAsRole });
  };

  const displayUsername =
    isAnonymous
      ? "Anonymous"
      : postAsRole !== "self"
      ? postAsRole === "admin"
        ? "Admin"
        : "Moderator"
      : (user?.username || "Anonymous");

  return (
    <div className="border border-border mb-6">
      <div className="px-4 py-2.5 border-b border-border flex items-center justify-between flex-wrap gap-2">
        <span className="font-mono text-[10px] tracking-widest text-muted-foreground">NEW POST</span>
        <span className="font-mono text-[10px] text-muted-foreground">
          AS: <span className="font-bold text-foreground">{isAuthenticated ? displayUsername : "ANONYMOUS"}</span>
        </span>
      </div>
      <div className="p-4 space-y-3">
        <Textarea
          placeholder="Share your thoughts..."
          value={content}
          onChange={(e) => setContent(e.target.value)}
          maxLength={2000}
          rows={4}
          className="resize-none font-mono text-sm"
          data-testid="textarea-create-post"
        />
        {isAuthenticated && (
          <div className="flex items-center gap-2 flex-wrap">
            <Checkbox
              id="post-anonymous"
              checked={isAnonymous}
              onCheckedChange={(checked) => {
                setIsAnonymous(checked === true);
                if (checked) setPostAsRole("self");
              }}
              data-testid="checkbox-anonymous-post"
            />
            <label
              htmlFor="post-anonymous"
              className="text-xs font-mono text-muted-foreground cursor-pointer"
            >
              Post anonymously
            </label>
            {(isAdmin || isModerator) && !isAnonymous && (
              <RoleIdentityPicker
                currentRole={postAsRole}
                onChange={setPostAsRole}
                username={user?.username || ""}
                isAdmin={isAdmin}
                isModerator={isModerator}
              />
            )}
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-xs font-mono text-muted-foreground">
            {content.length}/2000
          </span>
          <Button
            size="sm"
            onClick={handleSubmit}
            disabled={createPostMutation.isPending}
            data-testid="button-submit-post"
          >
            {createPostMutation.isPending ? "POSTING..." : "POST"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function FullLeaderboardTab() {
  const { data: leaderboard = [], isLoading } = useQuery<LeaderboardEntry[]>({
    queryKey: ["/api/leaderboards?period=all&board=stars"],
  });

  return (
    <div>
      {isLoading ? (
        <div className="text-center py-8 font-mono text-xs text-muted-foreground">
          LOADING...
        </div>
      ) : leaderboard.length === 0 ? (
        <div className="border border-border p-8 text-center font-mono text-xs text-muted-foreground">
          No leaderboard data yet
        </div>
      ) : (
        <div className="border border-border">
          <div className="px-4 py-2.5 border-b border-border">
            <span className="font-mono text-[10px] tracking-widest text-muted-foreground">ALL-TIME STANDINGS</span>
          </div>
          {leaderboard.map((entry, i) => (
            <Link key={entry.userId} href={`/profile/${entry.userId}`}>
              <div
                className={`px-4 py-3 hover-elevate cursor-pointer flex items-center justify-between gap-4 ${i < leaderboard.length - 1 ? 'border-b border-border' : ''}`}
                data-testid={`leaderboard-entry-${entry.userId}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-[10px] text-muted-foreground w-8 shrink-0">#{entry.position}</span>
                  <div className="flex flex-col min-w-0">
                    <UsernameBadge
                      username={entry.username}
                      isPremium={entry.isPremium}
                      currentWeeklyChampion={entry.currentWeeklyChampion}
                      currentMonthlyChampion={entry.currentMonthlyChampion}
                    />
                    <RankTag rank={entry.rank} className="mt-0.5" />
                  </div>
                </div>
                <span className="font-mono font-bold text-sm tabular-nums shrink-0">{entry.stars} pts</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Socials() {
  usePageMeta(
    "Latest News",
    "Follow the latest from PuntersForecast. News, updates, and highlights across all supported leagues.",
    "/socials"
  );
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'most_liked'>('newest');

  const { data: posts = [], isLoading } = useQuery<SocialPost[]>({
    queryKey: [`/api/socials/posts?sort=${sortBy}`],
  });

  const topLevelPosts = posts.filter((post) => !post.parentId);

  return (
    <div className="min-h-screen bg-background overflow-x-hidden">
      <div className="max-w-7xl mx-auto w-full">

      {/* Page header */}
      <div className="px-4 sm:px-6 pt-8 pb-6 border-b border-border">
        <div className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground mb-2">
          PUNTERSFORECAST · COMMUNITY
        </div>
        <h1 className="font-mono font-bold text-2xl sm:text-3xl leading-none tracking-tight" data-testid="text-page-title">
          SOCIAL FEED
        </h1>
      </div>

      <div className="px-4 sm:px-6 py-8">
      <Tabs defaultValue="feed" className="w-full">
        <TabsList className="font-mono mb-6 w-full">
          <TabsTrigger value="feed" className="flex-1" data-testid="tab-feed">
            FEED
          </TabsTrigger>
          <TabsTrigger value="leaderboard" className="flex-1" data-testid="tab-leaderboard">
            ALL-TIME LEADERBOARD
          </TabsTrigger>
        </TabsList>

        <TabsContent value="feed" className="space-y-4">
          <div className="flex items-center gap-2 mb-4">
            <span className="font-mono text-sm font-bold text-muted-foreground">SORT:</span>
            <Button
              variant={sortBy === 'newest' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setSortBy('newest')}
              data-testid="button-sort-newest"
            >
              Newest
            </Button>
            <Button
              variant={sortBy === 'oldest' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setSortBy('oldest')}
              data-testid="button-sort-oldest"
            >
              Oldest
            </Button>
            <Button
              variant={sortBy === 'most_liked' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setSortBy('most_liked')}
              data-testid="button-sort-most-liked"
            >
              Most Liked Today
            </Button>
          </div>

          <PostCreationForm />

          {isLoading ? (
            <div className="text-center py-8">
              <p className="font-mono text-muted-foreground">Loading posts...</p>
            </div>
          ) : topLevelPosts.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center">
                <p className="font-mono text-muted-foreground">
                  No posts yet. Be the first to share your thoughts!
                </p>
              </CardContent>
            </Card>
          ) : (
            topLevelPosts.map((post) => (
              <PostCard key={post.id} post={post} />
            ))
          )}
        </TabsContent>

        <TabsContent value="leaderboard">
          <FullLeaderboardTab />
        </TabsContent>
      </Tabs>
      </div>
      </div>
    </div>
  );
}
