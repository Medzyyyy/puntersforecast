import { useState, useEffect } from "react";
import { useSearch, Link } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Shield, Trash2, MessageSquare, Activity, Users, Flag, Search, UserX, UserCheck, BarChart2, Globe, Smartphone, ExternalLink, FileText, ChevronDown, ChevronUp, ClipboardList, UserSquare2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useWebSocket } from "@/hooks/useWebSocket";

interface SocialPost {
  id: string;
  content: string;
  authorId: string | null;
  username: string | null;
  realUsername: string | null;
  isAnonymous: boolean;
  upvotes: number;
  downvotes: number;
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
  senderId: string | null;
  kind: string;
  text: string;
  isGuest: boolean;
  guestUsername: string | null;
  postAsRole: string | null;
  createdAt: string;
  username: string;
  displayName: string | null;
  isBanned: boolean;
}

interface ContentReport {
  id: string;
  reporterId: string;
  reporterUsername: string;
  contentType: string;
  contentId: string;
  matchId: string | null;
  reason: string;
  status: string;
  reviewedBy: string | null;
  reviewerUsername: string | null;
  reviewedAt: string | null;
  createdAt: string;
  contentSnippet: string | null;
  contentAuthorId: string | null;
  contentAuthorUsername: string | null;
  contextMessages?: { id: string; text: string; username: string; createdAt: string; isFlagged: boolean }[];
}

interface UserSearchResult {
  id: string;
  username: string | null;
  email: string;
  isAdmin: boolean;
  isModerator: boolean;
  isSuperAdmin: boolean;
  isBanned: boolean;
  bannedReason: string | null;
  stars: number;
  rank: string | null;
  createdAt: string;
}

function StaffDataShortcut() {
  const { data } = useQuery<{ pendingCount: number }>({
    queryKey: ['/api/staff/pending-count'],
    queryFn: async () => {
      const res = await apiRequest('GET', '/api/staff/pending-count');
      if (!res.ok) return { pendingCount: 0 };
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
    staleTime: 2 * 60 * 1000,
  });

  const pendingCount = data?.pendingCount ?? 0;

  return (
    <div className="border border-border">
      <div className="border-b border-border px-4 py-3 flex items-center gap-2">
        <ClipboardList className="w-4 h-4 text-muted-foreground" />
        <span className="font-mono text-[10px] tracking-widest text-muted-foreground">STAFF DATA MANAGEMENT</span>
      </div>
      <div className="p-4">
        <Link href="/staff/data">
          <div className="border border-border p-4 hover-elevate cursor-pointer space-y-2" data-testid="link-staff-data-manager">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-5 h-5" />
              <span className="font-mono font-bold text-sm">Staff Data Manager</span>
              {pendingCount > 0 && (
                <Badge className="font-mono text-xs bg-amber-600 text-white no-default-hover-elevate ml-1" data-testid="badge-pending-intel-count">
                  {pendingCount} PENDING
                </Badge>
              )}
              <ExternalLink className="w-3 h-3 ml-auto text-muted-foreground" />
            </div>
            <p className="font-mono text-xs text-muted-foreground">View pre-match intel and player stats (admin or analyst role required to edit)</p>
          </div>
        </Link>
      </div>
    </div>
  );
}

function PlayerImpactShortcut() {
  const { data } = useQuery<{ pendingCount: number }>({
    queryKey: ['/api/mod/player-impact-jobs/pending-count'],
    queryFn: async () => {
      const res = await apiRequest('GET', '/api/mod/player-impact-jobs/pending-count');
      if (!res.ok) return { pendingCount: 0 };
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
    staleTime: 2 * 60 * 1000,
  });

  const pendingCount = data?.pendingCount ?? 0;

  return (
    <div className="border border-border">
      <div className="border-b border-border px-4 py-3 flex items-center gap-2">
        <UserSquare2 className="w-4 h-4 text-muted-foreground" />
        <span className="font-mono text-[10px] tracking-widest text-muted-foreground">PLAYER IMPACT WORKFLOW</span>
      </div>
      <div className="p-4">
        <Link href="/player-impact">
          <div className="border border-border p-4 hover-elevate cursor-pointer space-y-2" data-testid="link-player-impact-editor-mod">
            <div className="flex items-center gap-2">
              <Activity className="w-5 h-5" />
              <span className="font-mono font-bold text-sm">Player Impact Editor</span>
              {pendingCount > 0 && (
                <Badge className="font-mono text-xs bg-amber-600 text-white no-default-hover-elevate ml-1" data-testid="badge-pending-pi-jobs-count">
                  {pendingCount} PENDING
                </Badge>
              )}
              <ExternalLink className="w-3 h-3 ml-auto text-muted-foreground" />
            </div>
            <p className="font-mono text-xs text-muted-foreground">Review player rosters, injury notes, and ratings after each completed match</p>
          </div>
        </Link>
      </div>
    </div>
  );
}

export default function Moderator() {
  const { user, isAdmin, isModerator } = useAuth();
  const { toast } = useToast();
  const [activeSection, setActiveSection] = useState<"social" | "chat" | "log" | "reports" | "users">("social");
  const [auditPage, setAuditPage] = useState(1);
  const [auditActionFilter, setAuditActionFilter] = useState("");
  const [auditStaffFilter, setAuditStaffFilter] = useState("");
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [reportStatusFilter, setReportStatusFilter] = useState("pending");
  const [reportPage, setReportPage] = useState(1);
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [userSearchInput, setUserSearchInput] = useState("");
  const [banReason, setBanReason] = useState<Record<string, string>>({});
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [signupPeriod, setSignupPeriod] = useState<"today" | "week" | "month" | null>(null);
  const [showVisitorBreakdown, setShowVisitorBreakdown] = useState(false);

  const isMod = isModerator || isAdmin;

  const searchString = useSearch();
  useEffect(() => {
    const params = new URLSearchParams(searchString);
    const section = params.get("section");
    if (section === "social" || section === "chat" || section === "log" || section === "reports" || section === "users") {
      setActiveSection(section);
    } else if (section === "requests") {
      setActiveSection("reports");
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

  const { data: visitorStats } = useQuery<{
    today: number; week: number; month: number; year: number; allTime: number;
    countries?: Array<{ country: string; count: number }>;
    devices?: Array<{ device: string; count: number }>;
    referrers?: Array<{ referrer: string; count: number }>;
    pages?: Array<{ path: string; count: number }>;
    returning?: number; newVisitors?: number;
  }>({
    queryKey: ['/api/admin/stats/visitors'],
    enabled: isMod,
    staleTime: 5 * 60 * 1000,
  });

  const { data: recentSignups, isLoading: signupsLoading } = useQuery<{
    id: string; username: string | null; email: string; subscriptionStatus: string;
    subscriptionTier: string | null; country: string | null; createdAt: string;
  }[]>({
    queryKey: ['/api/admin/recent-signups', signupPeriod],
    queryFn: async () => {
      const res = await apiRequest('GET', `/api/admin/recent-signups?period=${signupPeriod}`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    enabled: !!signupPeriod,
    staleTime: 2 * 60 * 1000,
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

  const { data: reportsData, isLoading: reportsLoading } = useQuery<{
    reports: ContentReport[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>({
    queryKey: ["/api/admin/reports", reportStatusFilter, reportPage],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(reportPage) });
      if (reportStatusFilter) params.set("status", reportStatusFilter);
      const res = await apiRequest("GET", `/api/admin/reports?${params}`);
      if (!res.ok) throw new Error("Failed to fetch reports");
      return res.json();
    },
    enabled: activeSection === "reports" && isMod,
  });

  const { data: userSearchResults, isLoading: userSearchLoading } = useQuery<UserSearchResult[]>({
    queryKey: ["/api/admin/users/search", userSearchQuery],
    queryFn: async () => {
      if (!userSearchQuery || userSearchQuery.trim().length < 2) return [];
      const res = await apiRequest("GET", `/api/admin/users/search?q=${encodeURIComponent(userSearchQuery)}`);
      if (!res.ok) throw new Error("Failed to search users");
      return res.json();
    },
    enabled: activeSection === "users" && isMod && userSearchQuery.trim().length >= 2,
  });

  // Pending report count for badge (always loaded when mod is logged in)
  const { data: pendingReportsData } = useQuery<{ reports: ContentReport[]; pagination: { total: number } }>({
    queryKey: ["/api/admin/reports", "pending", 1],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/admin/reports?status=pending&page=1`);
      if (!res.ok) return { reports: [], pagination: { total: 0 } };
      return res.json();
    },
    enabled: !!isMod,
    refetchInterval: 60000,
  });
  const pendingReportCount = pendingReportsData?.pagination?.total ?? 0;

  interface UserActivity {
    picks: { id: string; matchId: string; choice: string; isCorrect: boolean | null; createdAt: string; homeTeamName: string | null; awayTeamName: string | null; officialResult: string | null; league: string | null }[];
    posts: { id: string; content: string; createdAt: string; isAnonymous: boolean }[];
    communityPosts: { id: string; content: string; createdAt: string }[];
    chatMessages: { id: string; text: string; threadId: string; createdAt: string; matchId: string | null; homeTeamName: string | null; awayTeamName: string | null; league: string | null }[];
    dmStats: { sentCount: number; uniqueRecipients: number };
  }

  const { data: userActivity, isLoading: activityLoading } = useQuery<UserActivity>({
    queryKey: ["/api/admin/users", expandedUserId, "activity"],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/admin/users/${expandedUserId}/activity`);
      if (!res.ok) throw new Error("Failed to fetch activity");
      return res.json();
    },
    enabled: !!expandedUserId && activeSection === "users" && isMod,
  });

  const reviewReportMutation = useMutation({
    mutationFn: async ({ id, status, deleteContent }: { id: string; status: "reviewed" | "dismissed"; deleteContent?: boolean }) => {
      const res = await apiRequest("PATCH", `/api/admin/reports/${id}`, { status, deleteContent: !!deleteContent });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to update report");
      }
      return res.json();
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/reports"] });
      toast({ title: vars.deleteContent ? "Content deleted and report dismissed" : "Report updated" });
    },
    onError: (err: any) => toast({ title: err.message || "Failed to update report", variant: "destructive" }),
  });

  const banUserMutation = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const res = await apiRequest("POST", `/api/admin/users/${id}/ban`, { reason });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to ban user");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users/search", userSearchQuery] });
      toast({ title: "User banned" });
    },
    onError: (err: any) => toast({ title: err.message || "Failed to ban user", variant: "destructive" }),
  });

  const unbanUserMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/users/${id}/unban`, {});
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to unban user");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users/search", userSearchQuery] });
      toast({ title: "User unbanned" });
    },
    onError: (err: any) => toast({ title: err.message || "Failed to unban user", variant: "destructive" }),
  });

  interface BulletinRequest {
    id: string;
    authorId: string | null;
    realUsername: string | null;
    content: string;
    isAnonymous: boolean;
    category: string;
    status: string;
    resolvedBy: string | null;
    resolvedAt: string | null;
    resolvedByUsername: string | null;
    createdAt: string;
  }

  const { data: bulletinRequests = [], isLoading: requestsLoading } = useQuery<BulletinRequest[]>({
    queryKey: ["/api/admin/requests"],
    enabled: activeSection === "reports" && isMod,
  });

  const updateRequestStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const res = await apiRequest("PATCH", `/api/community-board/${id}/status`, { status });
      if (!res.ok) throw new Error("Failed to update status");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/requests"] });
      toast({ title: "Request status updated" });
    },
    onError: () => toast({ title: "Failed to update status", variant: "destructive" }),
  });

  const deleteRequestMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/community-board/${id}`);
      if (!res.ok) throw new Error("Failed to delete request");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/requests"] });
      toast({ title: "Request removed" });
    },
    onError: () => toast({ title: "Failed to remove request", variant: "destructive" }),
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
          <div className="border border-border p-8 text-center">
            <Shield className="w-12 h-12 text-destructive mx-auto mb-4" />
            <div className="font-mono text-xl font-bold mb-2">ACCESS DENIED</div>
            <div className="font-mono text-sm text-muted-foreground">
              You do not have moderator privileges to access this page.
            </div>
          </div>
        </div>
      </div>
    );
  }

  const posts = (socialPosts || []).filter((p) => !p.deletedAt);

  return (
    <div className="min-h-screen bg-background p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="border-b border-foreground px-4 py-5 flex items-center gap-4">
          <Shield className="w-7 h-7" />
          <div>
            <h1 className="text-2xl font-mono font-bold tracking-widest" data-testid="text-mod-title">MODERATOR DASHBOARD</h1>
            <p className="font-mono text-xs text-muted-foreground tracking-widest mt-0.5">CONTENT MODERATION</p>
          </div>
        </div>

        {/* Platform Activity (mod-only quick stats) */}
        {isMod && (<>
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {/* Live */}
              <div className="border border-foreground p-3">
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="inline-block w-2 h-2 bg-green-500 rounded-full animate-pulse" />
                  <span className="text-xs font-mono text-muted-foreground uppercase">Live</span>
                </div>
                <div className="text-xl font-mono font-bold" data-testid="text-mod-online-count">{liveOnlineCount}</div>
              </div>
              {/* Clickable signup counts */}
              {([
                { key: 'today', label: 'New Today', value: activityStats?.newUsersToday },
                { key: 'week', label: 'This Week', value: activityStats?.newUsersThisWeek },
                { key: 'month', label: 'This Month', value: activityStats?.newUsersThisMonth },
              ] as const).map(({ key, label, value }) => (
                <button
                  key={key}
                  className="border border-foreground p-3 text-left hover-elevate"
                  onClick={() => setSignupPeriod(key)}
                  data-testid={`button-mod-signups-${key}`}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <Users className="w-3 h-3 text-muted-foreground" />
                    <span className="text-xs font-mono text-muted-foreground uppercase">{label}</span>
                  </div>
                  <div className="text-xl font-mono font-bold">{value ?? '—'}</div>
                </button>
              ))}
              <div className="border border-foreground p-3">
                <div className="flex items-center gap-1.5 mb-1">
                  <Users className="w-3 h-3 text-muted-foreground" />
                  <span className="text-xs font-mono text-muted-foreground uppercase">Total Users</span>
                </div>
                <div className="text-xl font-mono font-bold">{activityStats?.totalUsers ?? '—'}</div>
              </div>
            </div>
            {/* Visitor counts row */}
            <div className="border border-foreground p-3">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5">
                  <BarChart2 className="w-3 h-3 text-muted-foreground" />
                  <span className="text-xs font-mono text-muted-foreground uppercase">Total Visitors</span>
                </div>
                <button
                  onClick={() => setShowVisitorBreakdown(v => !v)}
                  className="flex items-center gap-1 font-mono text-[10px] tracking-widest text-muted-foreground hover:text-foreground transition-colors"
                  data-testid="button-mod-toggle-visitor-breakdown"
                >
                  {showVisitorBreakdown ? 'HIDE' : 'BREAKDOWN'}
                  {showVisitorBreakdown ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              </div>
              <div className="grid grid-cols-5 gap-2 text-center">
                {[
                  { label: 'Today', value: visitorStats?.today },
                  { label: 'Week', value: visitorStats?.week },
                  { label: 'Month', value: visitorStats?.month },
                  { label: 'Year', value: visitorStats?.year },
                  { label: 'All Time', value: visitorStats?.allTime },
                ].map(({ label, value }) => (
                  <div key={label}>
                    <div className="text-xs text-muted-foreground mb-0.5">{label}</div>
                    <div className="font-mono font-bold">{value ?? '—'}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Visitor breakdown (collapsible) */}
          {showVisitorBreakdown && (<>

          {/* Country breakdown */}
          {visitorStats?.countries && visitorStats.countries.length > 0 && (
            <div className="border border-foreground">
              <div className="border-b border-foreground px-3 py-2 flex items-center gap-2">
                <Globe className="w-3 h-3 text-muted-foreground" />
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">VISITORS BY COUNTRY — 30 DAYS</span>
              </div>
              <div className="p-3 space-y-2">
                {(() => {
                  const total = visitorStats.countries!.reduce((s, r) => s + r.count, 0);
                  return visitorStats.countries!.map(row => (
                    <div key={row.country} className="flex items-center gap-3" data-testid={`row-mod-country-${row.country}`}>
                      <span className="font-mono text-xs w-8 shrink-0">{row.country}</span>
                      <div className="flex-1 h-2 bg-muted rounded-none overflow-hidden">
                        <div className="h-full bg-foreground" style={{ width: `${Math.round((row.count / total) * 100)}%` }} />
                      </div>
                      <span className="font-mono text-xs text-muted-foreground w-20 text-right shrink-0">
                        {row.count} <span className="text-[10px]">({Math.round((row.count / total) * 100)}%)</span>
                      </span>
                    </div>
                  ));
                })()}
              </div>
            </div>
          )}

          {/* Device + Referrer + Returning/New */}
          {visitorStats && (visitorStats.devices?.length || visitorStats.referrers?.length || visitorStats.returning !== undefined) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {visitorStats.devices && visitorStats.devices.length > 0 && (
                <div className="border border-foreground">
                  <div className="border-b border-foreground px-3 py-2 flex items-center gap-2">
                    <Smartphone className="w-3 h-3 text-muted-foreground" />
                    <span className="font-mono text-[10px] tracking-widest text-muted-foreground">DEVICE TYPE</span>
                  </div>
                  <div className="p-3 space-y-2">
                    {(() => {
                      const total = visitorStats.devices!.reduce((s, r) => s + r.count, 0);
                      return visitorStats.devices!.map(r => (
                        <div key={r.device} className="flex items-center gap-3" data-testid={`row-mod-device-${r.device}`}>
                          <span className="font-mono text-xs capitalize w-16 shrink-0">{r.device}</span>
                          <div className="flex-1 h-2 bg-muted rounded-none overflow-hidden">
                            <div className="h-full bg-foreground" style={{ width: `${Math.round((r.count / total) * 100)}%` }} />
                          </div>
                          <span className="font-mono text-xs text-muted-foreground w-10 text-right shrink-0">{Math.round((r.count / total) * 100)}%</span>
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              )}
              {visitorStats.referrers && visitorStats.referrers.length > 0 && (
                <div className="border border-foreground">
                  <div className="border-b border-foreground px-3 py-2 flex items-center gap-2">
                    <ExternalLink className="w-3 h-3 text-muted-foreground" />
                    <span className="font-mono text-[10px] tracking-widest text-muted-foreground">TRAFFIC SOURCE</span>
                  </div>
                  <div className="p-3 space-y-2">
                    {(() => {
                      const total = visitorStats.referrers!.reduce((s, r) => s + r.count, 0);
                      const labels: Record<string, string> = { direct: 'Direct', google: 'Search', social: 'Social', other: 'Other' };
                      return visitorStats.referrers!.map(r => (
                        <div key={r.referrer} className="flex items-center gap-3" data-testid={`row-mod-referrer-${r.referrer}`}>
                          <span className="font-mono text-xs w-16 shrink-0">{labels[r.referrer] ?? r.referrer}</span>
                          <div className="flex-1 h-2 bg-muted rounded-none overflow-hidden">
                            <div className="h-full bg-foreground" style={{ width: `${Math.round((r.count / total) * 100)}%` }} />
                          </div>
                          <span className="font-mono text-xs text-muted-foreground w-10 text-right shrink-0">{Math.round((r.count / total) * 100)}%</span>
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              )}
              {visitorStats.returning !== undefined && (
                <div className="border border-foreground">
                  <div className="border-b border-foreground px-3 py-2 flex items-center gap-2">
                    <Activity className="w-3 h-3 text-muted-foreground" />
                    <span className="font-mono text-[10px] tracking-widest text-muted-foreground">VISITOR LOYALTY</span>
                  </div>
                  <div className="p-3 space-y-2">
                    {(() => {
                      const ret = visitorStats.returning ?? 0;
                      const nw = visitorStats.newVisitors ?? 0;
                      const total = ret + nw;
                      return [{ label: 'New', count: nw }, { label: 'Returning', count: ret }].map(r => (
                        <div key={r.label} className="flex items-center gap-3" data-testid={`row-mod-loyalty-${r.label.toLowerCase()}`}>
                          <span className="font-mono text-xs w-16 shrink-0">{r.label}</span>
                          <div className="flex-1 h-2 bg-muted rounded-none overflow-hidden">
                            <div className="h-full bg-foreground" style={{ width: total ? `${Math.round((r.count / total) * 100)}%` : '0%' }} />
                          </div>
                          <span className="font-mono text-xs text-muted-foreground w-10 text-right shrink-0">{r.count}</span>
                        </div>
                      ));
                    })()}
                    <div className="text-[10px] font-mono text-muted-foreground pt-1 border-t border-foreground/20">Last 30 days</div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Top pages */}
          {visitorStats?.pages && visitorStats.pages.length > 0 && (
            <div className="border border-foreground">
              <div className="border-b border-foreground px-3 py-2 flex items-center gap-2">
                <FileText className="w-3 h-3 text-muted-foreground" />
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">TOP PAGES — 30 DAYS</span>
              </div>
              <div className="p-3 space-y-2">
                {(() => {
                  const top = visitorStats.pages![0]?.count ?? 1;
                  return visitorStats.pages!.map(r => (
                    <div key={r.path} className="flex items-center gap-3" data-testid={`row-mod-page-${r.path.replace(/\//g, '-')}`}>
                      <span className="font-mono text-xs w-28 shrink-0 truncate">{r.path || '/'}</span>
                      <div className="flex-1 h-2 bg-muted rounded-none overflow-hidden">
                        <div className="h-full bg-foreground" style={{ width: `${Math.round((r.count / top) * 100)}%` }} />
                      </div>
                      <span className="font-mono text-xs text-muted-foreground w-10 text-right shrink-0">{r.count}</span>
                    </div>
                  ));
                })()}
              </div>
            </div>
          )}
          </>)}
        </>)}

        {/* Staff Data Manager shortcut — visible to mods; page itself requires admin/analyst */}
        <StaffDataShortcut />

        {/* Player Impact Editor shortcut */}
        <PlayerImpactShortcut />

        <div className="flex border border-border overflow-x-auto">
          {(([
            { key: "social", label: "SOCIAL POSTS", testId: "button-section-social" },
            { key: "chat", label: "MATCH CHAT", testId: "button-section-chat" },
            { key: "reports", label: `REPORTS${pendingReportCount > 0 ? ` (${pendingReportCount})` : ""}`, testId: "button-section-reports", onClick: () => { setActiveSection("reports"); setReportPage(1); } },
            { key: "users", label: "USER SEARCH", testId: "button-section-users" },
            { key: "log", label: "ACTION LOG", testId: "button-section-log" },
          ]) as Array<{ key: string; label: string; testId: string; onClick?: () => void }>).map((tab) => (
            <button
              key={tab.key}
              onClick={tab.onClick ?? (() => setActiveSection(tab.key as typeof activeSection))}
              className={`px-4 py-3 font-mono text-xs tracking-widest whitespace-nowrap transition-colors border-r border-border last:border-r-0 ${
                activeSection === tab.key
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
              }`}
              data-testid={tab.testId}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeSection === "social" && (
          <div className="border border-border">
            <div className="border-b border-border px-4 py-3">
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">SOCIAL POSTS — RECENT 50</span>
            </div>
            <div className="p-4">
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
                            {post.isAnonymous
                              ? `Anonymous (${post.realUsername || post.username || "unknown"})`
                              : (post.realUsername || post.username || "Unknown")}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {new Date(post.createdAt).toLocaleString()}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {post.upvotes} likes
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
            </div>
          </div>
        )}

        {activeSection === "chat" && (
          <div className="space-y-4">
            <div className="border border-border">
              <div className="border-b border-border px-4 py-3">
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">TODAY'S MATCH CHATS</span>
              </div>
              <div className="p-4">
                {chatsLoading ? (
                  <div className="font-mono text-sm text-muted-foreground py-2">Loading chats...</div>
                ) : !matchChats || matchChats.length === 0 ? (
                  <div className="font-mono text-sm text-muted-foreground py-2">No match chats today yet.</div>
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
              </div>
            </div>

            {selectedMatchId && (
              <div className="border border-border">
                <div className="border-b border-border px-4 py-3 flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-muted-foreground" />
                    <span className="font-mono text-[10px] tracking-widest text-muted-foreground">CHAT MESSAGES</span>
                    {messagesLoading && <span className="text-xs font-normal text-muted-foreground ml-2">Loading...</span>}
                </div>
                <div className="p-4">
                  {!chatMessages || chatMessages.length === 0 ? (
                    <div className="font-mono text-sm text-muted-foreground py-2">No messages in this chat</div>
                  ) : (
                    <div className="space-y-2">
                      {chatMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className="border border-border p-3 space-y-2"
                          data-testid={`msg-row-${msg.id}`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-xs font-bold">
                                  {msg.postAsRole ? `[${msg.postAsRole.toUpperCase()}] ` : ""}{msg.username}
                                </span>
                                {msg.isGuest && <Badge variant="outline" className="font-mono text-xs">GUEST</Badge>}
                                {msg.isBanned && <Badge variant="destructive" className="font-mono text-xs">BANNED</Badge>}
                                <span className="font-mono text-xs text-muted-foreground">
                                  {new Date(msg.createdAt).toLocaleString()}
                                </span>
                              </div>
                              <div className="font-mono text-sm break-words">{msg.text}</div>
                            </div>
                            <div className="flex gap-1.5 shrink-0">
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
                          </div>
                          {msg.senderId && !msg.isGuest && msg.kind !== "SYSTEM" && (
                            <div className="flex gap-2 flex-wrap pt-1">
                              {!msg.isBanned ? (
                                <div className="flex items-center gap-2">
                                  <Input
                                    placeholder="Ban reason..."
                                    value={banReason[msg.senderId] || ""}
                                    onChange={(e) => setBanReason(prev => ({ ...prev, [msg.senderId!]: e.target.value }))}
                                    className="font-mono text-xs h-7 w-36"
                                    data-testid={`input-chat-ban-reason-${msg.id}`}
                                  />
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="font-mono text-xs text-destructive border-destructive h-7"
                                    onClick={() => {
                                      if (!banReason[msg.senderId!]?.trim()) {
                                        toast({ title: "Enter a ban reason", variant: "destructive" });
                                        return;
                                      }
                                      banUserMutation.mutate({ id: msg.senderId!, reason: banReason[msg.senderId!] });
                                    }}
                                    disabled={banUserMutation.isPending}
                                    data-testid={`button-chat-ban-${msg.id}`}
                                  >
                                    <UserX className="w-3 h-3 mr-1" />
                                    Ban Sender
                                  </Button>
                                </div>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="font-mono text-xs h-7"
                                  onClick={() => unbanUserMutation.mutate(msg.senderId!)}
                                  disabled={unbanUserMutation.isPending}
                                  data-testid={`button-chat-unban-${msg.id}`}
                                >
                                  <UserCheck className="w-3 h-3 mr-1" />
                                  Unban Sender
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {activeSection === "reports" && (
          <div className="border border-border">
            <div className="border-b border-border px-4 py-3 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                  <Flag className="w-4 h-4 text-muted-foreground" />
                  <span className="font-mono text-[10px] tracking-widest text-muted-foreground">CONTENT REPORTS</span>
              </div>
                <Select
                  value={reportStatusFilter || "all"}
                  onValueChange={(v) => { setReportStatusFilter(v === "all" ? "" : v); setReportPage(1); }}
                >
                  <SelectTrigger className="font-mono text-xs w-36" data-testid="select-report-status">
                    <SelectValue placeholder="Filter" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Reports</SelectItem>
                    <SelectItem value="pending">Pending</SelectItem>
                    <SelectItem value="reviewed">Reviewed</SelectItem>
                    <SelectItem value="dismissed">Dismissed</SelectItem>
                  </SelectContent>
                </Select>
            </div>
            <div>
              {reportsLoading ? (
                <div className="font-mono text-xs text-muted-foreground px-6 py-4">Loading...</div>
              ) : !reportsData?.reports.length ? (
                <div className="font-mono text-xs text-muted-foreground px-6 py-4">No reports found.</div>
              ) : (
                <div className="space-y-0 divide-y divide-border">
                  {reportsData.reports.map((report) => (
                    <div key={report.id} className="px-4 py-3 space-y-3" data-testid={`report-row-${report.id}`}>
                      <div className="flex items-start justify-between gap-3 flex-wrap">
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge variant="outline" className="font-mono text-xs capitalize">
                              {report.contentType.replace(/_/g, " ")}
                            </Badge>
                            <Badge
                              variant="outline"
                              className={`font-mono text-xs ${
                                report.status === "pending"
                                  ? "border-yellow-500 text-yellow-600"
                                  : report.status === "reviewed"
                                  ? "border-green-500 text-green-600"
                                  : "border-muted-foreground"
                              }`}
                            >
                              {report.status.toUpperCase()}
                            </Badge>
                            <span className="font-mono text-xs text-muted-foreground">
                              Reported by {report.reporterUsername} · {new Date(report.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-bold">Reason:</span>
                            <span className="font-mono text-xs">{report.reason}</span>
                          </div>
                          {report.contentAuthorUsername && (
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs text-muted-foreground">Author:</span>
                              <span className="font-mono text-xs font-bold">{report.contentAuthorUsername}</span>
                            </div>
                          )}
                          {report.contentSnippet && (
                            <div className="border border-border p-2 bg-muted/30">
                              <p className="font-mono text-xs text-muted-foreground break-words line-clamp-3">
                                "{report.contentSnippet}"
                              </p>
                            </div>
                          )}
                          {!report.contentSnippet && (
                            <p className="font-mono text-xs text-muted-foreground italic">
                              Content ID: {report.contentId} (content may have been deleted)
                            </p>
                          )}
                          {report.contentType === "chat_message" && report.matchId && (
                            <div>
                              <a
                                href={`/match-chat/${report.matchId}`}
                                target="_blank"
                                rel="noreferrer"
                                className="font-mono text-xs text-blue-500 underline"
                                data-testid={`link-view-match-chat-${report.id}`}
                              >
                                View full match chat
                              </a>
                            </div>
                          )}
                          {report.contentType === "chat_message" && report.contextMessages && report.contextMessages.length > 0 && (
                            <div className="border border-border p-2 space-y-1 bg-muted/20">
                              <p className="font-mono text-xs font-bold uppercase text-muted-foreground mb-1">Message Context</p>
                              {report.contextMessages.map((ctx) => (
                                <div
                                  key={ctx.id}
                                  className={`font-mono text-xs px-2 py-1 rounded-sm ${ctx.isFlagged ? "bg-destructive/10 border border-destructive/40" : ""}`}
                                >
                                  <span className="font-bold text-muted-foreground">{ctx.username}:</span>{" "}
                                  <span className={ctx.isFlagged ? "text-destructive" : ""}>{ctx.text}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                        {report.status === "pending" && (
                          <div className="flex flex-col gap-2 shrink-0 items-end">
                            <Button
                              size="sm"
                              variant="outline"
                              className="font-mono text-xs w-full"
                              onClick={() => reviewReportMutation.mutate({ id: report.id, status: "reviewed" })}
                              disabled={reviewReportMutation.isPending}
                              data-testid={`button-review-report-${report.id}`}
                            >
                              Mark Reviewed
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="font-mono text-xs w-full text-destructive border-destructive"
                              onClick={() => reviewReportMutation.mutate({ id: report.id, status: "dismissed", deleteContent: true })}
                              disabled={reviewReportMutation.isPending}
                              data-testid={`button-delete-dismiss-report-${report.id}`}
                            >
                              <Trash2 className="w-3 h-3 mr-1" />
                              Delete &amp; Dismiss
                            </Button>
                            {report.contentType === "chat_message" && report.contentAuthorId && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="font-mono text-xs w-full text-orange-600 border-orange-400"
                                onClick={() => {
                                  if (confirm(`Ban sender @${report.contentAuthorUsername || report.contentAuthorId}?`)) {
                                    banUserMutation.mutate({ id: report.contentAuthorId!, reason: `Banned via report: ${report.reason}` });
                                    reviewReportMutation.mutate({ id: report.id, status: "reviewed" });
                                  }
                                }}
                                disabled={banUserMutation.isPending}
                                data-testid={`button-ban-sender-report-${report.id}`}
                              >
                                <UserX className="w-3 h-3 mr-1" />
                                Ban Sender
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="font-mono text-xs w-full text-muted-foreground"
                              onClick={() => reviewReportMutation.mutate({ id: report.id, status: "dismissed" })}
                              disabled={reviewReportMutation.isPending}
                              data-testid={`button-dismiss-report-${report.id}`}
                            >
                              Dismiss
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {reportsData?.pagination && reportsData.pagination.totalPages > 1 && (
                <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-border">
                  <span className="font-mono text-xs text-muted-foreground">
                    Page {reportsData.pagination.page} of {reportsData.pagination.totalPages} ({reportsData.pagination.total} total)
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" className="font-mono text-xs" disabled={reportPage <= 1} onClick={() => setReportPage(p => p - 1)}>Prev</Button>
                    <Button size="sm" variant="outline" className="font-mono text-xs" disabled={reportPage >= reportsData.pagination.totalPages} onClick={() => setReportPage(p => p + 1)}>Next</Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeSection === "users" && (
          <div className="space-y-4">
            <div className="border border-border">
              <div className="border-b border-border px-4 py-3 flex items-center gap-2">
                <Search className="w-4 h-4 text-muted-foreground" />
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">USER SEARCH</span>
              </div>
              <div className="p-4">
                <form
                  onSubmit={(e) => { e.preventDefault(); setUserSearchQuery(userSearchInput); }}
                  className="flex gap-2"
                >
                  <Input
                    value={userSearchInput}
                    onChange={(e) => setUserSearchInput(e.target.value)}
                    placeholder="Search by username or email..."
                    className="font-mono text-sm flex-1"
                    data-testid="input-user-search"
                  />
                  <Button type="submit" size="sm" className="font-mono" data-testid="button-user-search-submit">
                    Search
                  </Button>
                </form>
              </div>
            </div>

            {userSearchQuery.length >= 2 && (
              <div className="border border-border">
                <div className="p-4">
                  {userSearchLoading ? (
                    <div className="font-mono text-xs text-muted-foreground py-2">Searching...</div>
                  ) : !userSearchResults?.length ? (
                    <div className="font-mono text-xs text-muted-foreground py-2">No users found for "{userSearchQuery}"</div>
                  ) : (
                    <div className="space-y-3">
                      {userSearchResults.map((u) => (
                        <div key={u.id} className="border border-border p-3 space-y-3" data-testid={`user-result-${u.id}`}>
                          <div className="flex items-start justify-between gap-3 flex-wrap">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-bold text-sm">{u.username || u.email}</span>
                                {u.isSuperAdmin && <Badge className="font-mono text-xs">SUPER ADMIN</Badge>}
                                {u.isAdmin && !u.isSuperAdmin && <Badge variant="outline" className="font-mono text-xs">ADMIN</Badge>}
                                {u.isModerator && <Badge variant="outline" className="font-mono text-xs">MOD</Badge>}
                                {u.isBanned && <Badge variant="destructive" className="font-mono text-xs">BANNED</Badge>}
                              </div>
                              <div className="font-mono text-xs text-muted-foreground">
                                {u.email} · {u.stars} stars · Rank: {u.rank || "—"} · Joined {new Date(u.createdAt).toLocaleDateString()}
                              </div>
                              {u.isBanned && u.bannedReason && (
                                <div className="font-mono text-xs text-destructive">
                                  Ban reason: {u.bannedReason}
                                </div>
                              )}
                            </div>
                            <div className="flex gap-2 shrink-0 flex-wrap">
                              <Button
                                size="sm"
                                variant="outline"
                                className="font-mono text-xs"
                                onClick={() => setExpandedUserId(expandedUserId === u.id ? null : u.id)}
                                data-testid={`button-activity-${u.id}`}
                              >
                                {expandedUserId === u.id ? "Hide" : "Activity"}
                              </Button>
                              {!u.isBanned && !u.isAdmin && !u.isModerator && !u.isSuperAdmin && (
                                <div className="flex items-center gap-2">
                                  <Input
                                    placeholder="Ban reason..."
                                    value={banReason[u.id] || ""}
                                    onChange={(e) => setBanReason(prev => ({ ...prev, [u.id]: e.target.value }))}
                                    className="font-mono text-xs w-36"
                                    data-testid={`input-ban-reason-${u.id}`}
                                  />
                                  <Button
                                    size="sm"
                                    variant="destructive"
                                    className="font-mono text-xs shrink-0"
                                    onClick={() => {
                                      if (!banReason[u.id]?.trim()) {
                                        toast({ title: "Enter a ban reason", variant: "destructive" });
                                        return;
                                      }
                                      banUserMutation.mutate({ id: u.id, reason: banReason[u.id] });
                                    }}
                                    disabled={banUserMutation.isPending}
                                    data-testid={`button-ban-user-${u.id}`}
                                  >
                                    <UserX className="w-3.5 h-3.5 mr-1" />
                                    Ban
                                  </Button>
                                </div>
                              )}
                              {u.isBanned && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="font-mono text-xs"
                                  onClick={() => unbanUserMutation.mutate(u.id)}
                                  disabled={unbanUserMutation.isPending}
                                  data-testid={`button-unban-user-${u.id}`}
                                >
                                  <UserCheck className="w-3.5 h-3.5 mr-1" />
                                  Unban
                                </Button>
                              )}
                            </div>
                          </div>

                          {expandedUserId === u.id && (
                            <div className="border-t border-border pt-3 space-y-3">
                              {activityLoading ? (
                                <div className="font-mono text-xs text-muted-foreground">Loading activity...</div>
                              ) : !userActivity ? (
                                <div className="font-mono text-xs text-muted-foreground">No activity data.</div>
                              ) : (
                                <div className="space-y-3">
                                  {userActivity.picks.length > 0 && (
                                    <div>
                                      <p className="font-mono text-xs font-bold uppercase mb-1 text-muted-foreground">Recent Picks ({userActivity.picks.length})</p>
                                      <div className="space-y-1">
                                        {userActivity.picks.map((p) => (
                                          <div key={p.id} className="font-mono text-xs space-y-0.5">
                                            <div className="flex gap-2 items-center">
                                              <span className="text-muted-foreground">{new Date(p.createdAt).toLocaleDateString()}</span>
                                              {p.league && <span className="text-muted-foreground">[{p.league}]</span>}
                                              {p.homeTeamName && p.awayTeamName && (
                                                <span className="font-bold">{p.homeTeamName} vs {p.awayTeamName}</span>
                                              )}
                                            </div>
                                            <div className="flex gap-2 items-center ml-4">
                                              <span>Pick: <span className="font-bold">{p.choice}</span></span>
                                              {p.isCorrect !== null && (
                                                <span className={p.isCorrect ? "text-green-600 font-bold" : "text-destructive font-bold"}>
                                                  {p.isCorrect ? "CORRECT" : "WRONG"}
                                                </span>
                                              )}
                                              {p.officialResult && <span className="text-muted-foreground">Result: {p.officialResult}</span>}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {userActivity.posts.length > 0 && (
                                    <div>
                                      <p className="font-mono text-xs font-bold uppercase mb-1 text-muted-foreground">Recent Social Posts ({userActivity.posts.length})</p>
                                      <div className="space-y-1">
                                        {userActivity.posts.map((p) => (
                                          <div key={p.id} className="font-mono text-xs">
                                            <span className="text-muted-foreground">{new Date(p.createdAt).toLocaleDateString()}</span>
                                            {p.isAnonymous && <span className="ml-1 italic text-muted-foreground">Anonymous</span>}
                                            <span className="ml-2">{p.content.slice(0, 80)}{p.content.length > 80 ? "..." : ""}</span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {userActivity.communityPosts.length > 0 && (
                                    <div>
                                      <p className="font-mono text-xs font-bold uppercase mb-1 text-muted-foreground">Recent Community Posts ({userActivity.communityPosts.length})</p>
                                      <div className="space-y-1">
                                        {userActivity.communityPosts.map((p) => (
                                          <div key={p.id} className="font-mono text-xs">
                                            <span className="text-muted-foreground">{new Date(p.createdAt).toLocaleDateString()}</span>
                                            <span className="ml-2">{p.content.slice(0, 80)}{p.content.length > 80 ? "..." : ""}</span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {userActivity.chatMessages.length > 0 && (
                                    <div>
                                      <p className="font-mono text-xs font-bold uppercase mb-1 text-muted-foreground">Recent Chat Messages ({userActivity.chatMessages.length})</p>
                                      <div className="space-y-1">
                                        {userActivity.chatMessages.map((m) => (
                                          <div key={m.id} className="font-mono text-xs space-y-0.5">
                                            <div className="flex gap-2 text-muted-foreground">
                                              <span>{new Date(m.createdAt).toLocaleDateString()}</span>
                                              {m.homeTeamName && m.awayTeamName && (
                                                <span>{m.homeTeamName} vs {m.awayTeamName} {m.league ? `[${m.league}]` : ""}</span>
                                              )}
                                            </div>
                                            <div className="ml-4">{m.text.slice(0, 100)}{m.text.length > 100 ? "..." : ""}</div>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {userActivity.dmStats && (userActivity.dmStats.sentCount > 0 || userActivity.dmStats.uniqueRecipients > 0) && (
                                    <div>
                                      <p className="font-mono text-xs font-bold uppercase mb-1 text-muted-foreground">Direct Messages</p>
                                      <div className="font-mono text-xs">
                                        <span className="text-muted-foreground">Sent:</span>{" "}
                                        <span className="font-bold">{userActivity.dmStats.sentCount}</span>
                                        <span className="text-muted-foreground ml-3">Unique recipients:</span>{" "}
                                        <span className="font-bold">{userActivity.dmStats.uniqueRecipients}</span>
                                      </div>
                                    </div>
                                  )}
                                  {userActivity.picks.length === 0 && userActivity.posts.length === 0 && userActivity.communityPosts.length === 0 && userActivity.chatMessages.length === 0 && !userActivity.dmStats?.sentCount && (
                                    <div className="font-mono text-xs text-muted-foreground">No recent activity found.</div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {activeSection === "reports" && (
          <div className="border border-border">
            <div className="border-b border-border px-4 py-3">
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">BULLETIN REQUESTS</span>
            </div>
            <div className="p-4">
              {requestsLoading ? (
                <div className="font-mono text-sm text-muted-foreground py-4 text-center">Loading requests...</div>
              ) : bulletinRequests.length === 0 ? (
                <div className="font-mono text-sm text-muted-foreground py-4 text-center">No requests submitted yet.</div>
              ) : (
                <div className="space-y-3">
                  {bulletinRequests.map((req) => (
                    <div
                      key={req.id}
                      className="border border-border p-3 space-y-2"
                      data-testid={`request-row-${req.id}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-bold">
                              {req.isAnonymous
                                ? `Anonymous (${req.realUsername || "unknown"})`
                                : (req.realUsername || "Unknown")}
                            </span>
                            <Badge variant="outline" className="font-mono text-xs capitalize">
                              {req.category}
                            </Badge>
                            <span className="font-mono text-xs text-muted-foreground">
                              {new Date(req.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <p className="font-mono text-sm break-words">{req.content}</p>
                          {req.status === "resolved" && req.resolvedByUsername && (
                            <p className="font-mono text-xs text-muted-foreground" data-testid={`text-resolved-by-${req.id}`}>
                              Resolved by {req.resolvedByUsername}
                              {req.resolvedAt ? ` on ${new Date(req.resolvedAt).toLocaleString()}` : ""}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Select
                            value={req.status}
                            onValueChange={(val) => updateRequestStatusMutation.mutate({ id: req.id, status: val })}
                          >
                            <SelectTrigger className="font-mono text-xs h-8 w-36" data-testid={`select-request-status-${req.id}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="open">Open</SelectItem>
                              <SelectItem value="in_progress">In Progress</SelectItem>
                              <SelectItem value="resolved">Resolved</SelectItem>
                            </SelectContent>
                          </Select>
                          <Button
                            size="icon"
                            variant="destructive"
                            onClick={() => deleteRequestMutation.mutate(req.id)}
                            disabled={deleteRequestMutation.isPending}
                            data-testid={`button-delete-request-${req.id}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeSection === "log" && (
          <div className="border border-border">
            <div className="border-b border-border px-4 py-3 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2" data-testid="text-mod-audit-log-title">
                  <Activity className="w-4 h-4 text-muted-foreground" />
                  <span className="font-mono text-[10px] tracking-widest text-muted-foreground">ACTION LOG</span>
              </div>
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
            <div>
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
            </div>
          </div>
        )}
      </div>

      {/* Recent Signups Dialog */}
      <Dialog open={!!signupPeriod} onOpenChange={(open) => { if (!open) setSignupPeriod(null); }}>
        <DialogContent className="max-w-lg font-mono">
          <DialogHeader>
            <DialogTitle className="font-mono uppercase">
              New Signups — {signupPeriod === 'today' ? 'Today' : signupPeriod === 'week' ? 'This Week' : 'This Month'}
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto space-y-1 pr-1">
            {signupsLoading ? (
              <div className="text-xs text-muted-foreground py-4 text-center">Loading...</div>
            ) : !recentSignups?.length ? (
              <div className="text-xs text-muted-foreground py-4 text-center">No signups in this period.</div>
            ) : recentSignups.map((u) => (
              <div key={u.id} className="border border-foreground/20 p-2 flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm truncate">{u.username ?? <span className="text-muted-foreground italic">no username</span>}</div>
                  <div className="text-xs text-muted-foreground truncate">{u.email}</div>
                  {u.country && <div className="text-xs text-muted-foreground">{u.country}</div>}
                </div>
                <div className="text-right shrink-0">
                  {u.subscriptionStatus !== 'free' ? (
                    <span className="text-xs font-bold text-amber-500 uppercase">{u.subscriptionTier ?? u.subscriptionStatus}</span>
                  ) : (
                    <span className="text-xs text-muted-foreground">Free</span>
                  )}
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {new Date(u.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    {' '}
                    {new Date(u.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="text-xs text-muted-foreground text-right pt-1">
            {recentSignups?.length ?? 0} user{recentSignups?.length !== 1 ? 's' : ''}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

