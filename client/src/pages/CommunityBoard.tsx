import { useState } from "react";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Inbox, Bug, Lightbulb, HelpCircle, MessageSquare } from "lucide-react";

interface BulletinRequest {
  id: string;
  authorId: string | null;
  authorUsername: string | null;
  content: string;
  isAnonymous: boolean;
  category: string;
  status: string;
  upvotes: number;
  downvotes: number;
  createdAt: string;
}

const CATEGORIES = [
  { value: "bug", label: "Bug Report", icon: Bug },
  { value: "feature", label: "Feature Request", icon: Lightbulb },
  { value: "question", label: "Question", icon: HelpCircle },
  { value: "other", label: "Other", icon: MessageSquare },
];

const STATUS_CONFIG: Record<string, { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  open: { label: "Open", variant: "default" },
  in_progress: { label: "In Progress", variant: "secondary" },
  resolved: { label: "Resolved", variant: "outline" },
};

export default function CommunityBoard() {
  usePageMeta(
    "Community Board",
    "Join the PuntersForecast community. Posts, discussion, and sports talk from predictors around the world.",
    "/community"
  );
  const { user, isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();
  const { toast } = useToast();
  const [content, setContent] = useState("");
  const [category, setCategory] = useState("bug");
  const [isAnonymous, setIsAnonymous] = useState(false);

  const { data: requests = [], isLoading } = useQuery<BulletinRequest[]>({
    queryKey: ["/api/community-board"],
  });

  const createRequestMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/community-board", {
        content: content.trim(),
        isAnonymous,
        category,
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to submit request");
      }
      return await response.json();
    },
    onSuccess: () => {
      toast({ title: "Request submitted", description: "A moderator will look into it." });
      setContent("");
      setIsAnonymous(false);
      setCategory("bug");
      queryClient.invalidateQueries({ queryKey: ["/api/community-board"] });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message || "Failed to submit request.", variant: "destructive" });
    },
  });

  const handleSubmit = () => {
    if (!isAuthenticated) {
      showLoginModal();
      return;
    }
    if (content.trim().length < 10) {
      toast({ title: "Too short", description: "Request must be at least 10 characters.", variant: "destructive" });
      return;
    }
    if (content.trim().length > 1000) {
      toast({ title: "Too long", description: "Request must be 1000 characters or less.", variant: "destructive" });
      return;
    }
    createRequestMutation.mutate();
  };

  const formatTimestamp = (ts: string) => {
    const d = new Date(ts);
    return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) +
      " " + d.toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit" });
  };

  const getCategoryLabel = (cat: string) => CATEGORIES.find(c => c.value === cat)?.label ?? cat;

  return (
    <div className="max-w-2xl mx-auto w-full">
      <div className="px-4 sm:px-8 pt-8 pb-6 border-b border-border">
        <div className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground mb-2">
          PUNTERSFORECAST · BULLETIN
        </div>
        <h1 className="font-mono font-bold text-2xl sm:text-3xl leading-none tracking-tight">
          BULLETIN
        </h1>
        <p className="font-mono text-xs text-muted-foreground mt-2">
          Submit bug reports, feature requests, or questions.
        </p>
      </div>
      <div className="px-4 sm:px-8 py-6 space-y-6">

      {/* Submission form */}
      <Card>
        <CardContent className="pt-4 space-y-3">
          <div className="flex items-center gap-2">
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="font-mono text-xs w-44" data-testid="select-request-category">
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map((cat) => (
                  <SelectItem key={cat.value} value={cat.value} className="font-mono text-xs">
                    {cat.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Textarea
            placeholder={isAuthenticated
              ? "Describe your request in detail... (10–1000 characters)"
              : "Sign in to submit a request."}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={1000}
            rows={4}
            disabled={!isAuthenticated}
            className="resize-none font-mono text-sm"
            data-testid="textarea-community-post"
          />
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              {isAuthenticated && (
                <>
                  <Checkbox
                    id="bulletin-anonymous"
                    checked={isAnonymous}
                    onCheckedChange={(checked) => setIsAnonymous(checked === true)}
                    data-testid="checkbox-community-anonymous"
                  />
                  <label
                    htmlFor="bulletin-anonymous"
                    className="text-xs font-mono text-muted-foreground cursor-pointer"
                  >
                    Submit anonymously
                  </label>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-muted-foreground">{content.length}/1000</span>
              {isAuthenticated ? (
                <Button
                  size="sm"
                  onClick={handleSubmit}
                  disabled={createRequestMutation.isPending || !content.trim()}
                  data-testid="button-community-post-submit"
                >
                  Submit Request
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={showLoginModal}
                  data-testid="button-community-sign-in"
                >
                  Sign In to Submit
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Requests list */}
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
      ) : requests.length === 0 ? (
        <Card>
          <CardContent className="pt-6 pb-6 text-center">
            <p className="text-sm font-mono text-muted-foreground">
              No requests yet. Be the first to submit one.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {requests.map((req) => {
            const statusCfg = STATUS_CONFIG[req.status] ?? { label: req.status, variant: "outline" as const };
            return (
              <Card key={req.id} data-testid={`card-community-post-${req.id}`}>
                <CardContent className="pt-4">
                  <div className="flex items-start justify-between gap-2 mb-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono font-semibold" data-testid={`text-community-author-${req.id}`}>
                        {req.isAnonymous ? "Anonymous" : (req.authorUsername || "User")}
                      </span>
                      <Badge variant="outline" className="font-mono text-xs capitalize">
                        {getCategoryLabel(req.category)}
                      </Badge>
                      <Badge variant={statusCfg.variant} className="font-mono text-xs" data-testid={`badge-request-status-${req.id}`}>
                        {statusCfg.label}
                      </Badge>
                      <span className="text-xs font-mono text-muted-foreground">
                        {req.createdAt ? formatTimestamp(req.createdAt) : ""}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm font-mono whitespace-pre-wrap break-words" data-testid={`text-community-content-${req.id}`}>
                    {req.content}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
}
