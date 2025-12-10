import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { ArrowUp, ArrowDown, Send } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { RankTag } from "@/components/RankTag";
import { UsernameBadge } from "@/components/UsernameBadge";
import { formatDistanceToNow } from "date-fns";
import { Link } from "wouter";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SheetHeader, SheetTitle } from "@/components/ui/sheet";

interface MatchComment {
  id: string;
  authorId: string | null;
  username: string;
  content: string;
  upvotes: number;
  downvotes: number;
  isAnonymous?: boolean;
  createdAt: string;
  deletedAt?: string | null;
  userVote?: "up" | "down" | null;
  authorRank?: string;
  replyCount?: number;
}

interface MatchCommentsProps {
  matchId: string;
  matchTitle: string;
}

function CommentCard({ comment, matchId }: { comment: MatchComment; matchId: string }) {
  const { toast } = useToast();

  const voteMutation = useMutation({
    mutationFn: async (voteType: "up" | "down") => {
      const response = await apiRequest("POST", `/api/socials/posts/${comment.id}/vote`, {
        voteType,
      });
      return await response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/matches", matchId, "comments"] });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to vote",
        variant: "destructive",
      });
    },
  });

  const isDeleted = comment.deletedAt !== null;
  const netVotes = comment.upvotes - comment.downvotes;

  return (
    <div className="p-3 border-b border-border last:border-b-0">
      <div className="flex items-start gap-2">
        <div className="flex flex-col items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className={`h-6 w-6 ${comment.userVote === "up" ? "text-green-500" : ""}`}
            onClick={() => voteMutation.mutate("up")}
            disabled={voteMutation.isPending}
            data-testid={`button-upvote-${comment.id}`}
          >
            <ArrowUp className="h-4 w-4" />
          </Button>
          <span className={`text-xs font-mono font-bold ${netVotes > 0 ? "text-green-500" : netVotes < 0 ? "text-red-500" : "text-muted-foreground"}`}>
            {netVotes}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className={`h-6 w-6 ${comment.userVote === "down" ? "text-red-500" : ""}`}
            onClick={() => voteMutation.mutate("down")}
            disabled={voteMutation.isPending}
            data-testid={`button-downvote-${comment.id}`}
          >
            <ArrowDown className="h-4 w-4" />
          </Button>
        </div>
        
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            {comment.authorId && !comment.isAnonymous ? (
              <Link href={`/profile/${comment.username}`}>
                <span className="font-mono text-sm font-bold hover:underline cursor-pointer">
                  <UsernameBadge username={comment.username} />
                </span>
              </Link>
            ) : (
              <span className="font-mono text-sm text-muted-foreground">Anonymous</span>
            )}
            {comment.authorRank && !comment.isAnonymous && (
              <RankTag rank={comment.authorRank} size="sm" />
            )}
            <span className="text-xs text-muted-foreground font-mono">
              {formatDistanceToNow(new Date(comment.createdAt), { addSuffix: true })}
            </span>
          </div>
          
          <p className={`text-sm font-mono ${isDeleted ? "text-muted-foreground italic" : ""}`}>
            {comment.content}
          </p>
        </div>
      </div>
    </div>
  );
}

export function MatchComments({ matchId, matchTitle }: MatchCommentsProps) {
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();
  const [content, setContent] = useState("");
  const [isAnonymous, setIsAnonymous] = useState(false);

  const { data: comments = [], isLoading } = useQuery<MatchComment[]>({
    queryKey: ["/api/matches", matchId, "comments"],
  });

  const createMutation = useMutation({
    mutationFn: async ({ content, isAnonymous }: { content: string; isAnonymous: boolean }) => {
      const response = await apiRequest("POST", `/api/matches/${matchId}/comments`, {
        content,
        isAnonymous,
      });
      return await response.json();
    },
    onSuccess: () => {
      toast({
        title: "Comment posted",
        description: "Your comment has been added",
      });
      setContent("");
      setIsAnonymous(false);
      queryClient.invalidateQueries({ queryKey: ["/api/matches", matchId, "comments"] });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to post comment",
        variant: "destructive",
      });
    },
  });

  const handleSubmit = () => {
    if (!content.trim()) return;
    createMutation.mutate({ content: content.trim(), isAnonymous });
  };

  return (
    <div className="flex flex-col h-full">
      <SheetHeader className="p-4 border-b">
        <SheetTitle className="font-mono text-base">
          Comments: {matchTitle}
        </SheetTitle>
      </SheetHeader>
      
      <ScrollArea className="flex-1">
        {isLoading ? (
          <div className="p-4 text-center">
            <div className="font-mono text-sm text-muted-foreground">Loading comments...</div>
          </div>
        ) : comments.length === 0 ? (
          <div className="p-8 text-center">
            <div className="font-mono text-sm text-muted-foreground mb-2">No comments yet</div>
            <div className="font-mono text-xs text-muted-foreground/70">
              Be the first to share your thoughts on this match!
            </div>
          </div>
        ) : (
          <div>
            {comments.map((comment) => (
              <CommentCard key={comment.id} comment={comment} matchId={matchId} />
            ))}
          </div>
        )}
      </ScrollArea>
      
      <div className="p-4 border-t bg-background">
        <Textarea
          placeholder={isAuthenticated ? "Share your thoughts on this match..." : "Sign in to comment"}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className="resize-none mb-3 font-mono text-sm"
          rows={3}
          disabled={!isAuthenticated || createMutation.isPending}
          data-testid="input-comment"
        />
        
        {isAuthenticated && (
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox
                checked={isAnonymous}
                onCheckedChange={(checked) => setIsAnonymous(checked === true)}
                data-testid="checkbox-anonymous"
              />
              <span className="text-xs font-mono text-muted-foreground">Post anonymously</span>
            </label>
            
            <Button
              onClick={handleSubmit}
              disabled={!content.trim() || createMutation.isPending}
              size="sm"
              className="gap-2 font-mono"
              data-testid="button-post-comment"
            >
              <Send className="h-4 w-4" />
              {createMutation.isPending ? "Posting..." : "Post"}
            </Button>
          </div>
        )}
        
        {!isAuthenticated && (
          <div className="text-center">
            <span className="text-xs font-mono text-muted-foreground">
              Sign in to join the discussion
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
