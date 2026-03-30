import { useState, useEffect } from "react";
import { useSearch } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Shield, Trash2, MessageSquare, FileText, ChevronDown, ChevronUp, TrendingUp, CheckCircle2, XCircle, Clock, AlertCircle, Activity, Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useWebSocket } from "@/hooks/useWebSocket";

interface SocialPost {
  id: string;
  content: string;
  authorId: string | null;
  authorUsername: string;
  isAnonymous: boolean;
  likeCount: number;
  replyCount: number;
  isDeleted: boolean;
  deletedAt: string | null;
  createdAt: string;
}

interface MatchChat {
  id: string;
  homeTeamName: string;
  awayTeamName: string;
  league: string;
  sport: string;
  startTime: string;
  status: string;
  roomThreadId: string | null;
  messageCount: number;
  lastMessageAt: string | null;
}

interface ChatMessage {
  id: string;
  threadId: string;
  userId: string | null;
  kind: string;
  text: string;
  isGuest: boolean;
  guestUsername: string | null;
  postAsRole: string | null;
  createdAt: string;
  username: string;
  displayName: string | null;
}

interface ModeratorTip {
  id: string;
  tipType: string;
  league: string | null;
  description: string;
  odds: number;
  stake: number;
  status: "pending" | "won" | "lost" | "push" | "void";
  profitLoss: number | null;
  notes: string | null;
  eventDate: string;
  createdAt: string;
}

interface ModeratorTipStats {
  totalTips: number;
  won: number;
  lost: number;
  push: number;
  pending: number;
  winRate: number;
  unitsProfitLoss: number;
}

export default function Moderator() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [activeSection, setActiveSection] = useState<"tips" | "social" | "chat" | "log">("tips");
  const [auditPage, setAuditPage] = useState(1);
  const [auditActionFilter, setAuditActionFilter] = useState("");
  const [auditStaffFilter, setAuditStaffFilter] = useState("");
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [showAddTip, setShowAddTip] = useState(false);
  const [newTip, setNewTip] = useState({
    tipType: "moneyline",
    league: "NBA",
    description: "",
    odds: 0,
    stake: 1,
    eventDate: new Date().toISOString().split("T")[0],
    notes: "",
  });

  const isMod = user?.isModerator || user?.isAdmin;

  const searchString = useSearch();
  useEffect(() => {
    const params = new URLSearchParams(searchString);
    const section = params.get("section");
    if (section === "social" || section === "chat" || section === "tips" || section === "log") {
      setActiveSection(section);
    }
  }, [searchString]);

  const { onlineCount: wsOnlineCount } = useWebSocket();

  const { data: onlineData } = useQuery<{ count: number }>({
    queryKey: ['/api/admin/stats/online'],
    refetchInterval: 30000,
    enabled: isMod,
  });

  // Use WS value when available (including valid 0), fall back to REST poll
  const liveOnlineCount = wsOnlineCount !== null ? wsOnlineCount : (onlineData?.count ?? 0);

  const { data: activityStats } = useQuery<{ newUsersToday: number; newUsersThisWeek: number; newUsersThisMonth: number; totalUsers: number }>({
    queryKey: ['/api/admin/stats/activity'],
    enabled: isMod,
  });

  const { data: tipsData, isLoading: tipsLoading } = useQuery<{ tips: ModeratorTip[]; stats: ModeratorTipStats }>({
    queryKey: ["/api/moderator-tips"],
    enabled: activeSection === "tips",
  });

  const { data: socialPosts, isLoading: socialLoading } = useQuery<SocialPost[]>({
    queryKey: ["/api/admin/social-posts"],
    enabled: activeSection === "social",
  });

  const { data: matchChats, isLoading: chatsLoading } = useQuery<MatchChat[]>({
    queryKey: ["/api/admin/match-chats"],
    enabled: activeSection === "chat",
  });

  const { data: chatMessages, isLoading: messagesLoading } = useQuery<ChatMessage[]>({
    queryKey: ["/api/admin/match-chats", selectedMatchId, "messages"],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/admin/match-chats/${selectedMatchId}/messages`);
      if (!res.ok) throw new Error("Failed to fetch messages");
      return res.json();
    },
    enabled: !!selectedMatchId,
  });

  interface AuditEntry {
    id: string;
    performedBy: string;
    performerUsername: string;
    actionType: string;
    targetUserId: string | null;
    targetUsername: string | null;
    detail: string | null;
    createdAt: string;
  }

  const { data: auditData, isLoading: auditLoading } = useQuery<{
    entries: AuditEntry[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>({
    queryKey: ["/api/admin/audit-log", auditPage, auditActionFilter, auditStaffFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(auditPage), limit: "50" });
      if (auditActionFilter) params.set("actionType", auditActionFilter);
      if (auditStaffFilter) params.set("performedBy", auditStaffFilter);
      const res = await apiRequest("GET", `/api/admin/audit-log?${params}`);
      if (!res.ok) throw new Error("Failed to fetch audit log");
      return res.json();
    },
    enabled: activeSection === "log",
  });

  const { data: roleHierarchyData } = useQuery<{ staff: { id: string; username: string; isAdmin: boolean; isModerator: boolean }[] }>({
    queryKey: ["/api/admin/role-hierarchy"],
    enabled: activeSection === "log",
  });

  const staffList = roleHierarchyData?.staff ?? [];

  const AUDIT_ACTION_LABELS: Record<string, string> = {
    BAN_USER: "Ban User", UNBAN_USER: "Unban User", DELETE_USER: "Delete User",
    GRANT_PREMIUM: "Grant Premium", REVOKE_PREMIUM: "Revoke Premium",
    TOGGLE_MODERATOR: "Toggle Mod", DELETE_CHAT_MESSAGE: "Delete Chat Msg",
    GENERATE_INVITE_CODE: "Gen Invite", REVOKE_INVITE_CODE: "Revoke Invite",
    REDEEM_INVITE_CODE: "Redeem Invite", ADJUST_STARS: "Adjust Stars",
    EDIT_USERNAME: "Edit Username", GRANT_ACHIEVEMENT: "Grant Achievement",
    REMOVE_LEADERBOARD_ENTRIES: "Remove Leaderboard", CLEAR_ARCADE_SCORES: "Clear Arcade",
    CREATE_MOD_TIP: "Create Tip", GRADE_MOD_TIP: "Grade Tip", DELETE_SOCIAL_POST: "Delete Post",
  };

  function formatAuditDate(dateStr: string) {
    return new Date(dateStr).toLocaleString("en-GB", {
      day: "2-digit", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit",
    });
  }

  const auditEntries = auditData?.entries ?? [];
  const auditPagination = auditData?.pagination;

  const deletePostMutation = useMutation({
    mutationFn: async (postId: string) => {
      const res = await apiRequest("DELETE", `/api/socials/posts/${postId}`, { reason: "Removed by moderator" });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/social-posts"] });
      toast({ title: "Post removed" });
    },
    onError: () => toast({ title: "Failed to remove post", variant: "destructive" }),
  });

  const deleteMessageMutation = useMutation({
    mutationFn: async (messageId: string) => {
      const res = await apiRequest("DELETE", `/api/admin/messages/${messageId}`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/match-chats", selectedMatchId, "messages"] });
      toast({ title: "Message deleted" });
    },
    onError: () => toast({ title: "Failed to delete message", variant: "destructive" }),
  });

  const createTipMutation = useMutation({
    mutationFn: async (tipData: typeof newTip) => {
      const res = await apiRequest("POST", "/api/moderator-tips", tipData);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/moderator-tips"] });
      toast({ title: "Tip created successfully" });
      setShowAddTip(false);
      setNewTip({ tipType: "moneyline", league: "NBA", description: "", odds: 0, stake: 1, eventDate: new Date().toISOString().split("T")[0], notes: "" });
    },
    onError: () => toast({ title: "Failed to create tip", variant: "destructive" }),
  });

  const gradeTipMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const res = await apiRequest("PATCH", `/api/moderator-tips/${id}/grade`, { status });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/moderator-tips"] });
      toast({ title: "Tip graded" });
    },
    onError: () => toast({ title: "Failed to grade tip", variant: "destructive" }),
  });

  if (!user) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="font-mono text-muted-foreground">Please log in to access this page.</div>
      </div>
    );
  }

  if (!isMod) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-2xl mx-auto mt-20">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-center mb-4">
                <Shield className="w-12 h-12 text-red-500" />
              </div>
              <CardTitle className="text-center font-mono text-xl">ACCESS DENIED</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="font-mono text-sm text-muted-foreground text-center">
                You do not have moderator privileges to access this page.
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const tips = tipsData?.tips || [];
  const stats = tipsData?.stats;
  const posts = (socialPosts || []).filter((p) => !p.isDeleted);

  return (
    <div className="min-h-screen bg-background p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="border-2 border-foreground p-6">
          <div className="flex items-center gap-4">
            <Shield className="w-8 h-8" />
            <div>
              <h1 className="text-3xl font-mono font-bold" data-testid="text-mod-title">MODERATOR DASHBOARD</h1>
              <p className="font-mono text-sm text-muted-foreground mt-1">Content Moderation & Tip Management</p>
            </div>
          </div>
        </div>

        {/* Platform Activity (mod-only quick stats) */}
        {isMod && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="border border-foreground p-3">
              <div className="flex items-center gap-1.5 mb-1">
                <span className="inline-block w-2 h-2 bg-green-500 rounded-full animate-pulse" />
                <span className="text-xs font-mono text-muted-foreground uppercase">Live</span>
              </div>
              <div className="text-xl font-mono font-bold" data-testid="text-mod-online-count">
                {liveOnlineCount}
              </div>
            </div>
            <div className="border border-foreground p-3">
              <div className="flex items-center gap-1.5 mb-1">
                <Users className="w-3 h-3 text-muted-foreground" />
                <span className="text-xs font-mono text-muted-foreground uppercase">New Today</span>
              </div>
              <div className="text-xl font-mono font-bold">{activityStats?.newUsersToday ?? '—'}</div>
            </div>
            <div className="border border-foreground p-3">
              <div className="flex items-center gap-1.5 mb-1">
                <Activity className="w-3 h-3 text-muted-foreground" />
                <span className="text-xs font-mono text-muted-foreground uppercase">This Week</span>
              </div>
              <div className="text-xl font-mono font-bold">{activityStats?.newUsersThisWeek ?? '—'}</div>
            </div>
            <div className="border border-foreground p-3">
              <div className="flex items-center gap-1.5 mb-1">
                <Activity className="w-3 h-3 text-muted-foreground" />
                <span className="text-xs font-mono text-muted-foreground uppercase">This Month</span>
              </div>
              <div className="text-xl font-mono font-bold">{activityStats?.newUsersThisMonth ?? '—'}</div>
            </div>
            <div className="border border-foreground p-3">
              <div className="flex items-center gap-1.5 mb-1">
                <Users className="w-3 h-3 text-muted-foreground" />
                <span className="text-xs font-mono text-muted-foreground uppercase">Total Users</span>
              </div>
              <div className="text-xl font-mono font-bold">{activityStats?.totalUsers ?? '—'}</div>
            </div>
          </div>
        )}

        <div className="flex gap-2 flex-wrap">
          <Button
            variant={activeSection === "tips" ? "default" : "outline"}
            className="font-mono"
            onClick={() => setActiveSection("tips")}
            data-testid="button-section-tips"
          >
            <TrendingUp className="w-4 h-4 mr-2" />
            MOD TIPS
          </Button>
          <Button
            variant={activeSection === "social" ? "default" : "outline"}
            className="font-mono"
            onClick={() => setActiveSection("social")}
            data-testid="button-section-social"
          >
            <FileText className="w-4 h-4 mr-2" />
            SOCIAL POSTS
          </Button>
          <Button
            variant={activeSection === "chat" ? "default" : "outline"}
            className="font-mono"
            onClick={() => setActiveSection("chat")}
            data-testid="button-section-chat"
          >
            <MessageSquare className="w-4 h-4 mr-2" />
            MATCH CHAT
          </Button>
          <Button
            variant={activeSection === "log" ? "default" : "outline"}
            className="font-mono"
            onClick={() => setActiveSection("log")}
            data-testid="button-section-log"
          >
            <Activity className="w-4 h-4 mr-2" />
            ACTION LOG
          </Button>
        </div>

        {activeSection === "tips" && (
          <div className="space-y-4">
            {stats && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: "W-L-P", value: `${stats.won}-${stats.lost}-${stats.push}` },
                  { label: "Win Rate", value: `${(stats.winRate * 100).toFixed(0)}%` },
                  { label: "Units P/L", value: stats.unitsProfitLoss >= 0 ? `+${stats.unitsProfitLoss.toFixed(2)}u` : `${stats.unitsProfitLoss.toFixed(2)}u` },
                  { label: "Pending", value: stats.pending.toString() },
                ].map((stat) => (
                  <Card key={stat.label}>
                    <CardContent className="p-4 text-center">
                      <div className="font-mono text-xs text-muted-foreground">{stat.label}</div>
                      <div className="font-mono font-bold text-lg">{stat.value}</div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <CardTitle className="font-mono text-sm">MODERATOR TIPS</CardTitle>
                  <Button
                    size="sm"
                    className="font-mono"
                    onClick={() => setShowAddTip(!showAddTip)}
                    data-testid="button-add-tip"
                  >
                    {showAddTip ? <ChevronUp className="w-4 h-4 mr-1" /> : <ChevronDown className="w-4 h-4 mr-1" />}
                    {showAddTip ? "Cancel" : "Add Tip"}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {showAddTip && (
                  <div className="border border-border p-4 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="font-mono text-xs">Type</Label>
                        <Select value={newTip.tipType} onValueChange={(v) => setNewTip((p) => ({ ...p, tipType: v }))}>
                          <SelectTrigger data-testid="select-tip-type"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {["moneyline", "spread", "totals", "props", "parlay"].map((t) => (
                              <SelectItem key={t} value={t}>{t}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="font-mono text-xs">League</Label>
                        <Select value={newTip.league} onValueChange={(v) => setNewTip((p) => ({ ...p, league: v }))}>
                          <SelectTrigger data-testid="select-tip-league"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {["NBA", "EPL", "NFL", "MLB"].map((l) => (
                              <SelectItem key={l} value={l}>{l}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="font-mono text-xs">Description</Label>
                      <Input
                        value={newTip.description}
                        onChange={(e) => setNewTip((p) => ({ ...p, description: e.target.value }))}
                        placeholder="e.g. Lakers ML vs Warriors"
                        className="font-mono"
                        data-testid="input-tip-description"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <Label className="font-mono text-xs">Odds</Label>
                        <Input
                          type="number"
                          value={newTip.odds}
                          onChange={(e) => setNewTip((p) => ({ ...p, odds: parseFloat(e.target.value) || 0 }))}
                          className="font-mono"
                          data-testid="input-tip-odds"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="font-mono text-xs">Stake (units)</Label>
                        <Input
                          type="number"
                          value={newTip.stake}
                          onChange={(e) => setNewTip((p) => ({ ...p, stake: parseFloat(e.target.value) || 1 }))}
                          className="font-mono"
                          data-testid="input-tip-stake"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="font-mono text-xs">Event Date</Label>
                        <Input
                          type="date"
                          value={newTip.eventDate}
                          onChange={(e) => setNewTip((p) => ({ ...p, eventDate: e.target.value }))}
                          className="font-mono"
                          data-testid="input-tip-date"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="font-mono text-xs">Notes (optional)</Label>
                      <Textarea
                        value={newTip.notes}
                        onChange={(e) => setNewTip((p) => ({ ...p, notes: e.target.value }))}
                        placeholder="Analysis, rationale..."
                        className="font-mono resize-none"
                        rows={2}
                        data-testid="textarea-tip-notes"
                      />
                    </div>
                    <Button
                      onClick={() => createTipMutation.mutate(newTip)}
                      disabled={createTipMutation.isPending || !newTip.description.trim()}
                      className="font-mono w-full"
                      data-testid="button-submit-tip"
                    >
                      {createTipMutation.isPending ? "Submitting..." : "Submit Tip"}
                    </Button>
                  </div>
                )}

                {tipsLoading ? (
                  <div className="font-mono text-sm text-muted-foreground py-4 text-center">Loading tips...</div>
                ) : tips.length === 0 ? (
                  <div className="font-mono text-sm text-muted-foreground py-4 text-center">No tips yet</div>
                ) : (
                  <div className="space-y-3">
                    {tips.map((tip) => (
                      <div key={tip.id} className="border border-border p-3 space-y-2" data-testid={`tip-row-${tip.id}`}>
                        <div className="flex items-start justify-between gap-2 flex-wrap">
                          <div className="space-y-1 flex-1">
                            <div className="font-mono font-bold text-sm">{tip.description}</div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge variant="outline" className="font-mono text-xs">{tip.tipType}</Badge>
                              {tip.league && <Badge variant="outline" className="font-mono text-xs">{tip.league}</Badge>}
                              <span className="font-mono text-xs text-muted-foreground">
                                Odds: {tip.odds} | {tip.stake}u
                              </span>
                            </div>
                            {tip.notes && <div className="font-mono text-xs text-muted-foreground">{tip.notes}</div>}
                          </div>
                          <div className="flex items-center gap-2">
                            <TipStatusBadge status={tip.status} profitLoss={tip.profitLoss} />
                          </div>
                        </div>
                        {tip.status === "pending" && (
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs text-muted-foreground">Grade:</span>
                            {(["won", "lost", "push", "void"] as const).map((s) => (
                              <Button
                                key={s}
                                size="sm"
                                variant="outline"
                                className="font-mono text-xs h-7"
                                onClick={() => gradeTipMutation.mutate({ id: tip.id, status: s })}
                                disabled={gradeTipMutation.isPending}
                                data-testid={`button-grade-${s}-${tip.id}`}
                              >
                                {s.toUpperCase()}
                              </Button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {activeSection === "social" && (
          <Card>
            <CardHeader>
              <CardTitle className="font-mono text-sm">SOCIAL POSTS — RECENT 50</CardTitle>
            </CardHeader>
            <CardContent>
              {socialLoading ? (
                <div className="font-mono text-sm text-muted-foreground py-4 text-center">Loading posts...</div>
              ) : posts.length === 0 ? (
                <div className="font-mono text-sm text-muted-foreground py-4 text-center">No posts found</div>
              ) : (
                <div className="space-y-3">
                  {posts.map((post) => (
                    <div
                      key={post.id}
                      className="border border-border p-3 flex items-start justify-between gap-3"
                      data-testid={`post-row-${post.id}`}
                    >
                      <div className="flex-1 space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-bold">
                            {post.isAnonymous ? "ANON" : (post.authorUsername || "Unknown")}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {new Date(post.createdAt).toLocaleString()}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {post.likeCount} likes · {post.replyCount} replies
                          </span>
                        </div>
                        <div className="font-mono text-sm break-words">{post.content}</div>
                      </div>
                      <Button
                        size="icon"
                        variant="destructive"
                        onClick={() => deletePostMutation.mutate(post.id)}
                        disabled={deletePostMutation.isPending}
                        data-testid={`button-delete-post-${post.id}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {activeSection === "chat" && (
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="font-mono text-sm">SELECT MATCH CHAT</CardTitle>
              </CardHeader>
              <CardContent>
                {chatsLoading ? (
                  <div className="font-mono text-sm text-muted-foreground py-2">Loading chats...</div>
                ) : !matchChats || matchChats.length === 0 ? (
                  <div className="font-mono text-sm text-muted-foreground py-2">No active match chats found</div>
                ) : (
                  <div className="space-y-2">
                    {matchChats.map((match) => (
                      <button
                        key={match.id}
                        className={`w-full text-left border p-3 font-mono text-sm hover-elevate transition-all ${selectedMatchId === match.id ? "border-foreground bg-muted" : "border-border"}`}
                        onClick={() => setSelectedMatchId(match.id)}
                        data-testid={`button-select-match-${match.id}`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-bold">{match.homeTeamName} vs {match.awayTeamName}</span>
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className="text-xs">{match.league}</Badge>
                            <span className="text-xs text-muted-foreground">{match.messageCount} msgs</span>
                          </div>
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          {new Date(match.startTime).toLocaleDateString()} · Status: {match.status}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {selectedMatchId && (
              <Card>
                <CardHeader>
                  <CardTitle className="font-mono text-sm flex items-center gap-2">
                    <MessageSquare className="w-4 h-4" />
                    CHAT MESSAGES
                    {messagesLoading && <span className="text-xs font-normal text-muted-foreground">Loading...</span>}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {!chatMessages || chatMessages.length === 0 ? (
                    <div className="font-mono text-sm text-muted-foreground py-2">No messages in this chat</div>
                  ) : (
                    <div className="space-y-2">
                      {chatMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className="border border-border p-3 flex items-start justify-between gap-3"
                          data-testid={`msg-row-${msg.id}`}
                        >
                          <div className="flex-1 space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs font-bold">
                                {msg.postAsRole ? `[${msg.postAsRole.toUpperCase()}] ` : ""}{msg.username}
                                {msg.isGuest && <Badge variant="outline" className="text-xs ml-1">GUEST</Badge>}
                              </span>
                              <span className="font-mono text-xs text-muted-foreground">
                                {new Date(msg.createdAt).toLocaleString()}
                              </span>
                            </div>
                            <div className="font-mono text-sm break-words">{msg.text}</div>
                          </div>
                          {msg.kind !== "SYSTEM" && (
                            <Button
                              size="icon"
                              variant="destructive"
                              onClick={() => deleteMessageMutation.mutate(msg.id)}
                              disabled={deleteMessageMutation.isPending}
                              data-testid={`button-delete-msg-${msg.id}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {activeSection === "log" && (
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <CardTitle className="font-mono text-sm flex items-center gap-2" data-testid="text-mod-audit-log-title">
                  <Activity className="w-4 h-4" />
                  ACTION LOG
                </CardTitle>
                <div className="flex gap-2 flex-wrap">
                  <Select
                    value={auditStaffFilter || "all"}
                    onValueChange={(v) => { setAuditStaffFilter(v === "all" ? "" : v); setAuditPage(1); }}
                  >
                    <SelectTrigger className="font-mono text-xs" data-testid="select-mod-audit-staff">
                      <SelectValue placeholder="All Staff" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Staff</SelectItem>
                      {staffList.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.username}{s.isAdmin ? " (Admin)" : " (Mod)"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={auditActionFilter || "all"}
                    onValueChange={(v) => { setAuditActionFilter(v === "all" ? "" : v); setAuditPage(1); }}
                  >
                    <SelectTrigger className="font-mono text-xs" data-testid="select-mod-audit-filter">
                      <SelectValue placeholder="All Actions" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Actions</SelectItem>
                      {Object.entries(AUDIT_ACTION_LABELS).map(([k, v]) => (
                        <SelectItem key={k} value={k}>{v}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {auditLoading ? (
                <div className="font-mono text-xs text-muted-foreground px-6 py-4">Loading...</div>
              ) : auditEntries.length === 0 ? (
                <div className="font-mono text-xs text-muted-foreground px-6 py-4">No audit log entries yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full font-mono text-xs" data-testid="table-mod-audit-log">
                    <thead>
                      <tr className="border-b border-border bg-muted/30">
                        <th className="text-left px-4 py-2 font-normal text-muted-foreground whitespace-nowrap">TIME</th>
                        <th className="text-left px-4 py-2 font-normal text-muted-foreground whitespace-nowrap">STAFF</th>
                        <th className="text-left px-4 py-2 font-normal text-muted-foreground whitespace-nowrap">ACTION</th>
                        <th className="text-left px-4 py-2 font-normal text-muted-foreground whitespace-nowrap">TARGET</th>
                        <th className="text-left px-4 py-2 font-normal text-muted-foreground">DETAIL</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditEntries.map((entry) => (
                        <tr key={entry.id} className="border-b border-border/50 hover:bg-muted/20" data-testid={`row-audit-${entry.id}`}>
                          <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">{formatAuditDate(entry.createdAt)}</td>
                          <td className="px-4 py-2 font-semibold whitespace-nowrap">{entry.performerUsername}</td>
                          <td className="px-4 py-2 whitespace-nowrap">
                            <Badge variant="outline" className="font-mono text-xs">
                              {AUDIT_ACTION_LABELS[entry.actionType] ?? entry.actionType}
                            </Badge>
                          </td>
                          <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">{entry.targetUsername ?? "—"}</td>
                          <td className="px-4 py-2 text-muted-foreground max-w-xs truncate">{entry.detail ?? ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {auditPagination && auditPagination.totalPages > 1 && (
                <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-border">
                  <span className="font-mono text-xs text-muted-foreground">
                    Page {auditPagination.page} of {auditPagination.totalPages} ({auditPagination.total} entries)
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" className="font-mono text-xs" disabled={auditPagination.page <= 1} onClick={() => setAuditPage(p => p - 1)}>Prev</Button>
                    <Button size="sm" variant="outline" className="font-mono text-xs" disabled={auditPagination.page >= auditPagination.totalPages} onClick={() => setAuditPage(p => p + 1)}>Next</Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function TipStatusBadge({ status, profitLoss }: { status: string; profitLoss: number | null }) {
  if (status === "pending") return (
    <Badge variant="outline" className="font-mono text-xs flex items-center gap-1">
      <Clock className="w-3 h-3" />PENDING
    </Badge>
  );
  if (status === "won") return (
    <Badge className="bg-green-600 text-white font-mono text-xs flex items-center gap-1">
      <CheckCircle2 className="w-3 h-3" />WON {profitLoss !== null ? `+${profitLoss.toFixed(2)}u` : ""}
    </Badge>
  );
  if (status === "lost") return (
    <Badge variant="destructive" className="font-mono text-xs flex items-center gap-1">
      <XCircle className="w-3 h-3" />LOST {profitLoss !== null ? `${profitLoss.toFixed(2)}u` : ""}
    </Badge>
  );
  if (status === "push") return (
    <Badge variant="outline" className="font-mono text-xs flex items-center gap-1">
      <AlertCircle className="w-3 h-3" />PUSH
    </Badge>
  );
  return (
    <Badge variant="outline" className="font-mono text-xs">{status.toUpperCase()}</Badge>
  );
}
