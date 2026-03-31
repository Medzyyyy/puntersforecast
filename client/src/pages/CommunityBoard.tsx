import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useSessionRole } from "@/hooks/useSessionRole";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Trash2, Users } from "lucide-react";
import { RoleIdentityPicker, RoleBadge } from "@/components/RoleIdentityPicker";
import { ReportButton } from "@/components/ReportButton";

interface CommunityBoardPost {
  id: string;
  authorId: string | null;
  authorUsername: string | null;
  content: string;
  isAnonymous: boolean;
  postAsRole: string | null;
  upvotes: number;
  downvotes: number;
  createdAt: string;
}

export default function CommunityBoard() {
  const { user, isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();
  const { toast } = useToast();
  const [content, setContent] = useState("");
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [postAsRole, setPostAsRole] = useSessionRole();

  const isAdmin = !!user?.isAdmin;
  const isModerator = !!user?.isModerator;

  const { data: posts = [], isLoading } = useQuery<CommunityBoardPost[]>({
    queryKey: ["/api/community-board"],
  });

  const createPostMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/community-board", {
        content: content.trim(),
        isAnonymous,
        postAsRole: postAsRole !== "self" ? postAsRole : null,
      });
      return await response.json();
    },
    onSuccess: () => {
      toast({ title: "Posted", description: "Your message was added to the board." });
      setContent("");
      setIsAnonymous(false);
      queryClient.invalidateQueries({ queryKey: ["/api/community-board"] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to post message.", variant: "destructive" });
    },
  });

  const deletePostMutation = useMutation({
    mutationFn: async (postId: string) => {
      const response = await apiRequest("DELETE", `/api/community-board/${postId}`);
      return await response.json();
    },
    onSuccess: () => {
      toast({ title: "Deleted", description: "Post removed." });
      queryClient.invalidateQueries({ queryKey: ["/api/community-board"] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to delete post.", variant: "destructive" });
    },
  });

  const handleSubmit = () => {
    if (!isAuthenticated) {
      showLoginModal();
      return;
    }
    if (content.trim().length < 10) {
      toast({ title: "Error", description: "Message must be at least 10 characters.", variant: "destructive" });
      return;
    }
    if (content.trim().length > 1000) {
      toast({ title: "Error", description: "Message must be 1000 characters or less.", variant: "destructive" });
      return;
    }
    createPostMutation.mutate();
  };

  const formatTimestamp = (ts: string) => {
    const d = new Date(ts);
    return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) +
      " " + d.toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit" });
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <div className="flex items-center gap-3">
        <Users className="h-5 w-5 text-muted-foreground" />
        <div>
          <h1 className="text-xl font-mono font-bold">Community Board</h1>
          <p className="text-sm font-mono text-muted-foreground">
            Public notices, tips, and discussion from the community.
          </p>
        </div>
      </div>

      {/* Post creation form */}
      <Card>
        <CardContent className="pt-4 space-y-3">
          <Textarea
            placeholder={isAuthenticated ? "Share something with the community... (10–1000 characters)" : "Sign in to post a message."}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={1000}
            rows={3}
            disabled={!isAuthenticated}
            className="resize-none font-mono text-sm"
            data-testid="textarea-community-post"
          />
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-3 flex-wrap">
              {isAuthenticated && (
                <>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="community-anonymous"
                      checked={isAnonymous}
                      onCheckedChange={(checked) => {
                        const val = checked === true;
                        setIsAnonymous(val);
                        if (val) setPostAsRole("self");
                      }}
                      data-testid="checkbox-community-anonymous"
                    />
                    <label
                      htmlFor="community-anonymous"
                      className="text-xs font-mono text-muted-foreground cursor-pointer"
                    >
                      Post anonymously
                    </label>
                  </div>
                  {(isAdmin || isModerator) && !isAnonymous && (
                    <RoleIdentityPicker
                      currentRole={postAsRole}
                      onChange={setPostAsRole}
                      username={user?.username || ""}
                      isAdmin={isAdmin}
                      isModerator={isModerator}
                    />
                  )}
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-muted-foreground">
                {content.length}/1000
              </span>
              {isAuthenticated ? (
                <Button
                  size="sm"
                  onClick={handleSubmit}
                  disabled={createPostMutation.isPending || !content.trim()}
                  data-testid="button-community-post-submit"
                >
                  Post
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={showLoginModal}
                  data-testid="button-community-sign-in"
                >
                  Sign In to Post
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Posts list */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardContent className="pt-4">
                <div className="h-16 bg-muted animate-pulse rounded" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : posts.length === 0 ? (
        <Card>
          <CardContent className="pt-6 pb-6 text-center">
            <p className="text-sm font-mono text-muted-foreground">
              No posts yet. Be the first to share something.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {posts.map((post) => (
            <Card key={post.id} data-testid={`card-community-post-${post.id}`}>
              <CardContent className="pt-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-2">
                      <span className="text-xs font-mono font-semibold" data-testid={`text-community-author-${post.id}`}>
                        {post.isAnonymous ? "Anonymous" : (post.authorUsername || "User")}
                      </span>
                      {post.postAsRole && (
                        <RoleBadge role={post.postAsRole} />
                      )}
                      <span className="text-xs font-mono text-muted-foreground">
                        {post.createdAt ? formatTimestamp(post.createdAt) : ""}
                      </span>
                    </div>
                    <p className="text-sm font-mono whitespace-pre-wrap break-words" data-testid={`text-community-content-${post.id}`}>
                      {post.content}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!isAdmin && !isModerator && isAuthenticated && user?.id !== post.authorId && (
                      <ReportButton contentType="community_post" contentId={post.id} />
                    )}
                    {(isAdmin || isModerator) && (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => deletePostMutation.mutate(post.id)}
                        disabled={deletePostMutation.isPending}
                        data-testid={`button-delete-community-post-${post.id}`}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
