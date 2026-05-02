import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { Shield, Search, Calendar, Crown, Ban, Trash2, X, BarChart2, TrendingDown, TrendingUp, Minus, UserCog, MessageSquare, FileText, ExternalLink, Activity, Smartphone, Users, Star, Key, Trophy, ListX, Gamepad2, Pencil, AlertTriangle, Globe, ChevronDown, ChevronUp, ClipboardList, UserSquare2, Code, RefreshCw, Power, Wifi, WifiOff, CheckCircle, AlertCircle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useState, useEffect } from "react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { useWebSocket } from "@/hooks/useWebSocket";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ErrorBoundary } from "@/components/ErrorBoundary";

type UserRole = "superadmin" | "admin" | "analyst" | "moderator" | "user";

interface AdminUser {
  id: string;
  replitUserId: string;
  username: string;
  email: string;
  displayName: string | null;
  role: UserRole;
  subscriptionStatus: string;
  subscriptionTier: string | null;
  subscriptionExpiresAt: string | null;
  isBanned: boolean;
  createdAt: string;
  totalStars: number;
  rank: string;
  stars?: number;
}

function isAdminRole(role: UserRole): boolean { return role === "admin" || role === "superadmin"; }
function isModRole(role: UserRole): boolean { return role === "moderator"; }
function isAnalystRole(role: UserRole): boolean { return role === "analyst"; }
function isSuperAdminRole(role: UserRole): boolean { return role === "superadmin"; }

interface SystemStats {
  totalUsers: number;
  premiumUsers: number;
  bannedUsers: number;
  totalPredictions: number;
  newUsersToday: number;
  newUsersThisWeek: number;
  newUsersThisMonth: number;
  activeSubscriptions: number;
  picksToday: number;
  picksTotalGraded: number;
}

interface InstallStats {
  pwa: number;
  android: number;
  total: number;
}

interface VisitorStats {
  today: number;
  week: number;
  month: number;
  year: number;
  allTime: number;
  countries?: Array<{ country: string; count: number }>;
  devices?: Array<{ device: string; count: number }>;
  referrers?: Array<{ referrer: string; count: number }>;
  pages?: Array<{ path: string; count: number }>;
  returning?: number;
  newVisitors?: number;
  daily?: Array<{ date: string; count: number }>;
  dayDetail?: {
    count: number;
    countries: Array<{ country: string; count: number }>;
    devices: Array<{ device: string; count: number }>;
  };
}

interface RecentSignup {
  id: string;
  username: string | null;
  email: string;
  subscriptionStatus: string;
  subscriptionTier: string | null;
  country: string | null;
  createdAt: string;
}

interface Achievement {
  id: string;
  name: string;
  description: string;
  icon: string;
}

function StaffDataCard({ isAdmin }: { isAdmin: boolean }) {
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
            <p className="font-mono text-xs text-muted-foreground">
              {isAdmin
                ? "Enter pre-match intel and player stats for upcoming and completed games"
                : "View pre-match intel and player stats (admin access required to edit)"}
            </p>
          </div>
        </Link>
      </div>
    </div>
  );
}

export default function Admin() {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [premiumMonths, setPremiumMonths] = useState("1");
  const [banReason, setBanReason] = useState("");
  // Power tool state
  const [starDelta, setStarDelta] = useState("0");
  const [starReason, setStarReason] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [achievementId, setAchievementId] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "moderator">("moderator");
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [arcadeConfirmUserId, setArcadeConfirmUserId] = useState<string | null>(null);
  const [signupPeriod, setSignupPeriod] = useState<"today" | "week" | "month" | null>(null);
  const [activeAdminTab, setActiveAdminTab] = useState<'overview' | 'users' | 'staff' | 'power-tools' | 'api'>('overview');
  const [ptSearchTerm, setPtSearchTerm] = useState("");
  const [ptTargetUser, setPtTargetUser] = useState<AdminUser | null>(null);
  const [staffSearchTerm, setStaffSearchTerm] = useState("");
  const [staffTargetUser, setStaffTargetUser] = useState<AdminUser | null>(null);
  const [staffGeneratedCode, setStaffGeneratedCode] = useState<string | null>(null);
  const [staffInviteRole, setStaffInviteRole] = useState<"admin" | "moderator">("moderator");
  const [showVisitorBreakdown, setShowVisitorBreakdown] = useState(false);
  const [selectedVisitorDate, setSelectedVisitorDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [gradingSportFilter, setGradingSportFilter] = useState<string>('');
  const [regradeMatchId, setRegradeMatchId] = useState('');
  const [showCreateKeyDialog, setShowCreateKeyDialog] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyTier, setNewKeyTier] = useState<'free' | 'pro'>('free');
  const [revokeConfirmKey, setRevokeConfirmKey] = useState<string | null>(null);
  const { toast } = useToast();
  const { user: currentUser, isLoading: isAuthLoading, isAdmin: currentUserIsAdmin, isSuperAdmin: currentUserIsSuperAdmin, isAnalyst: currentUserIsAnalyst } = useAuth();
  const currentUserIsStaff = currentUserIsAdmin || currentUserIsAnalyst;

  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchTerm(searchTerm.trim()), 250);
    return () => clearTimeout(t);
  }, [searchTerm]);

  const { data: usersResponse, isLoading } = useQuery<{ users: AdminUser[]; pagination: any }>({
    queryKey: ['/api/admin/users', { limit: 500, search: debouncedSearchTerm || undefined }],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: "500" });
      if (debouncedSearchTerm) params.set("search", debouncedSearchTerm);
      const res = await fetch(`/api/admin/users?${params.toString()}`, { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    enabled: currentUserIsAdmin,
    placeholderData: (previousData) => previousData,
  });
  
  const users = usersResponse?.users;

  const { data: stats } = useQuery<SystemStats>({
    queryKey: ['/api/admin/stats'],
    enabled: currentUserIsAdmin,
  });

  const { onlineCount: wsOnlineCount } = useWebSocket();

  const { data: onlineData } = useQuery<{ count: number }>({
    queryKey: ['/api/admin/stats/online'],
    refetchInterval: 30000,
    enabled: currentUserIsAdmin,
  });

  // Use WS value when available (including valid 0), fall back to REST poll
  const liveOnlineCount = wsOnlineCount !== null ? wsOnlineCount : (onlineData?.count ?? 0);

  const { data: installStats } = useQuery<InstallStats>({
    queryKey: ['/api/admin/stats/installs'],
    refetchInterval: 60000,
    enabled: currentUserIsAdmin,
  });

  // Query A — stable main stats (never changes when a bar is clicked)
  const { data: visitorStats } = useQuery<VisitorStats>({
    queryKey: ['/api/admin/stats/visitors'],
    queryFn: () => fetch('/api/admin/stats/visitors').then(r => r.json()),
    refetchInterval: 60000,
    staleTime: 5 * 60 * 1000,
    enabled: currentUserIsAdmin,
  });

  // Query B — day detail only (fires when a specific date bar is selected)
  const { data: dayDetail, isLoading: dayDetailLoading } = useQuery<{
    count: number;
    countries: Array<{ country: string; count: number }>;
    devices: Array<{ device: string; count: number }>;
  } | null>({
    queryKey: ['/api/admin/stats/visitors', selectedVisitorDate],
    queryFn: () =>
      fetch(`/api/admin/stats/visitors?date=${selectedVisitorDate}`)
        .then(r => r.json())
        .then((d: VisitorStats) => d.dayDetail ?? null),
    enabled: currentUserIsAdmin && !!selectedVisitorDate,
    staleTime: 5 * 60 * 1000,
  });

  interface GradingStatusRow {
    league: string;
    total_final: string;
    graded: string;
    ungraded: string;
    has_prediction: string;
    needs_grading: string;
  }
  interface UngradedMatch {
    id: string;
    league: string;
    home_team: string;
    away_team: string;
    score_home: number;
    score_away: number;
    start_time: string;
    machine_pick: string;
    is_machine_correct: boolean | null;
  }
  const { data: gradingStatus, refetch: refetchGradingStatus } = useQuery<{ bySport: GradingStatusRow[] }>({
    queryKey: ['/api/admin/grading/status'],
    enabled: currentUserIsAdmin && activeAdminTab === 'power-tools',
  });
  const { data: ungradedMatches, refetch: refetchUngraded } = useQuery<{ matches: UngradedMatch[] }>({
    queryKey: ['/api/admin/grading/ungraded', gradingSportFilter],
    queryFn: () => fetch(`/api/admin/grading/ungraded${gradingSportFilter ? `?sport=${gradingSportFilter}` : ''}`).then(r => r.json()),
    enabled: currentUserIsAdmin && activeAdminTab === 'power-tools',
  });
  const runGraderMutation = useMutation({
    mutationFn: (sport?: string) => apiRequest('POST', '/api/admin/grading/run', { sport: sport || undefined }).then(r => r.json()),
    onSuccess: async (data: any) => {
      toast({ title: `Grader complete: ${data.graded} graded, ${data.skipped} skipped` });
      await refetchGradingStatus();
      await refetchUngraded();
    },
    onError: () => toast({ title: 'Grader run failed', variant: 'destructive' }),
  });
  const regradeMatchMutation = useMutation({
    mutationFn: (matchId: string) => apiRequest('POST', '/api/admin/grading/regrade-match', { matchId }).then(r => r.json()),
    onSuccess: async () => {
      toast({ title: 'Match re-graded successfully' });
      setRegradeMatchId('');
      await refetchGradingStatus();
      await refetchUngraded();
    },
    onError: (e: any) => toast({ title: e?.message ?? 'Re-grade failed', variant: 'destructive' }),
  });
  const syncSportMutation = useMutation({
    mutationFn: (sport: string) => apiRequest('POST', '/api/admin/grading/sync-sport', { sport }).then(r => r.json()),
    onSuccess: async (data: any) => {
      toast({ title: `Sync complete: ${data.synced} ${data.sport} matches updated` });
      await refetchGradingStatus();
      await refetchUngraded();
    },
    onError: (e: any) => toast({ title: e?.message ?? 'Sync failed', variant: 'destructive' }),
  });
  const cleanUnpredictedMutation = useMutation({
    mutationFn: (sport?: string) => apiRequest('POST', '/api/admin/grading/clean-unpredicted', { sport: sport || undefined }).then(r => r.json()),
    onSuccess: async (data: any) => {
      toast({ title: `Cleaned up ${data.deleted} unpredicted FINAL match${data.deleted !== 1 ? 'es' : ''}` });
      await refetchGradingStatus();
      await refetchUngraded();
    },
    onError: (e: any) => toast({ title: e?.message ?? 'Clean failed', variant: 'destructive' }),
  });

  const { data: recentSignups, isLoading: signupsLoading } = useQuery<RecentSignup[]>({
    queryKey: ['/api/admin/recent-signups', signupPeriod],
    queryFn: async () => {
      const res = await apiRequest('GET', `/api/admin/recent-signups?period=${signupPeriod}`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    enabled: currentUserIsAdmin && !!signupPeriod,
    staleTime: 2 * 60 * 1000,
  });

  useEffect(() => {
    // Analysts (non-admins) can only see the power-tools tab
    if (currentUserIsAnalyst && !currentUserIsAdmin) {
      setActiveAdminTab('power-tools');
    }
  }, [currentUserIsAnalyst, currentUserIsAdmin]);

  const { data: achievements } = useQuery<Achievement[]>({
    queryKey: ['/api/achievements'],
  });

  interface StaffMember {
    id: string;
    username: string;
    role: UserRole;
    createdAt: string;
  }
  const { data: roleHierarchy } = useQuery<{ staff: StaffMember[] }>({
    queryKey: ['/api/admin/role-hierarchy'],
    enabled: currentUserIsAdmin,
  });

  interface ApiKeyRow {
    key: string;
    tier: 'free' | 'pro';
    allowed_sports: string[] | null;
    total_requests: number;
    by_endpoint: Record<string, number>;
    by_sport: Record<string, number>;
    last_seen: string;
    window_remaining: number;
    created_at: string;
    owner: { username: string; email: string } | null;
  }

  interface ApiHealth {
    status: string;
    timestamp: string;
    pipeline: { predictions_today: number; matches_today: number; last_prediction_at: string | null; last_spread_prediction_at: string | null; };
    cache: { hit_rate_pct: number; total_hits: number; total_misses: number; active_entries: number; };
    errors: { last_hour: number; last_24h: number; by_endpoint: Record<string, number>; recent: Array<{ endpoint: string; sport: string; error: string; at: string; }>; };
    active_sports: string[];
    stale_mode: boolean;
  }

  interface ApiMetrics {
    top_keys_by_usage: Array<{ key: string; requests: number; tier: string; }>;
    endpoint_popularity: Record<string, number>;
    sport_popularity: Record<string, number>;
    total_requests_today: number;
    total_requests_alltime: number;
    model_confidence_distribution: Record<string, number>;
    revenue_estimate: { note: string; pro_keys: number; free_keys: number; estimated_mrr: number; };
  }

  interface SportStatus { slug: string; name: string; active: boolean; id: string; }

  const { data: apiKeys, refetch: refetchApiKeys } = useQuery<ApiKeyRow[]>({
    queryKey: ['/api/admin/v1/keys'],
    enabled: currentUserIsAdmin && activeAdminTab === 'api',
  });

  const { data: apiHealth, refetch: refetchHealth } = useQuery<ApiHealth>({
    queryKey: ['/api/admin/v1/health'],
    enabled: currentUserIsAdmin && activeAdminTab === 'api',
    refetchInterval: 30000,
  });

  const { data: apiMetrics, refetch: refetchMetrics } = useQuery<ApiMetrics>({
    queryKey: ['/api/admin/v1/metrics'],
    enabled: currentUserIsAdmin && activeAdminTab === 'api',
  });

  const { data: apiSports, refetch: refetchSports } = useQuery<SportStatus[]>({
    queryKey: ['/api/admin/v1/sports'],
    enabled: currentUserIsAdmin && activeAdminTab === 'api',
  });

  const { data: ingestionHealth, refetch: refetchIngestionHealth } = useQuery<{
    summary: { totalRuns: number; totalFailures: number; sourcesTracked: number; windowHours: number };
    sources: Array<{
      source: string;
      total: number;
      successCount: number;
      failureCount: number;
      successRate: number | null;
      lastSuccessAt: string | null;
      lastFailureAt: string | null;
      lastErrorMessage: string | null;
      avgDurationMs: number | null;
      totalRowsOut: number | null;
    }>;
    generatedAt: string;
  }>({
    queryKey: ['/api/admin/ingestion-health'],
    enabled: (currentUserIsAdmin || currentUserIsAnalyst) && activeAdminTab === 'api',
    refetchInterval: 60000,
  });

  const createKeyMutation = useMutation({
    mutationFn: async ({ key, tier }: { key: string; tier: 'free' | 'pro' }) => {
      const res = await apiRequest('POST', '/api/admin/v1/keys', { key, tier });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Key created", description: `API key created successfully.` });
      setShowCreateKeyDialog(false);
      setNewKeyName('');
      setNewKeyTier('free');
      queryClient.invalidateQueries({ queryKey: ['/api/admin/v1/keys'] });
    },
    onError: async (err: any) => {
      toast({ title: "Error", description: err?.message ?? "Failed to create key", variant: "destructive" });
    },
  });

  const revokeKeyMutation = useMutation({
    mutationFn: async (key: string) => {
      const res = await apiRequest('DELETE', `/api/admin/v1/keys/${key}`);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Key revoked", description: "API key has been revoked." });
      setRevokeConfirmKey(null);
      queryClient.invalidateQueries({ queryKey: ['/api/admin/v1/keys'] });
    },
    onError: () => toast({ title: "Error", description: "Failed to revoke key", variant: "destructive" }),
  });

  const updateKeyTierMutation = useMutation({
    mutationFn: async ({ key, tier }: { key: string; tier: 'free' | 'pro' }) => {
      const res = await apiRequest('PATCH', `/api/admin/v1/keys/${key}`, { tier });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Tier updated" });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/v1/keys'] });
    },
    onError: () => toast({ title: "Error", description: "Failed to update tier", variant: "destructive" }),
  });

  const updateKeySportsMutation = useMutation({
    mutationFn: async ({ key, allowedSports }: { key: string; allowedSports: string[] | null }) => {
      const res = await apiRequest('PATCH', `/api/admin/v1/keys/${key}`, { allowedSports });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Sports updated", description: "Tier auto-derived from sport count." });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/v1/keys'] });
    },
    onError: () => toast({ title: "Error", description: "Failed to update sports", variant: "destructive" }),
  });

  const resetQuotaMutation = useMutation({
    mutationFn: async (key: string) => {
      const res = await apiRequest('POST', `/api/admin/v1/keys/${key}/reset-quota`);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Quota reset" });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/v1/keys'] });
    },
    onError: () => toast({ title: "Error", description: "Failed to reset quota", variant: "destructive" }),
  });

  const invalidateCacheMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/admin/v1/cache/invalidate', {});
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Cache cleared", description: "All cached responses have been invalidated." });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/v1/health'] });
    },
    onError: () => toast({ title: "Error", description: "Failed to invalidate cache", variant: "destructive" }),
  });

  const toggleStaleMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiRequest('POST', '/api/admin/v1/mode/stale', { enabled });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/v1/health'] });
    },
    onError: () => toast({ title: "Error", description: "Failed to toggle stale mode", variant: "destructive" }),
  });

  const toggleSportMutation = useMutation({
    mutationFn: async ({ slug, active }: { slug: string; active: boolean }) => {
      const res = await apiRequest('PATCH', `/api/admin/v1/sports/${slug}`, { active });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/v1/sports'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/v1/health'] });
    },
    onError: () => toast({ title: "Error", description: "Failed to toggle sport", variant: "destructive" }),
  });

  const grantPremiumMutation = useMutation({
    mutationFn: async ({ userId, months }: { userId: string; months: number }) => {
      let expiresAt: string | null = null;
      if (months !== -1) {
        const expireDate = new Date();
        expireDate.setMonth(expireDate.getMonth() + months);
        expiresAt = expireDate.toISOString();
      }
      
      const response = await apiRequest('POST', `/api/admin/users/${userId}/grant-premium`, { 
        tier: "pro",
        expiresAt,
      });
      return await response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stats'] });
      toast({
        title: "Premium Granted",
        description: "User has been upgraded to Pro Researcher",
      });
      setSelectedUserId(null);
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to grant premium access",
        variant: "destructive",
      });
    },
  });

  const revokePremiumMutation = useMutation({
    mutationFn: async (userId: string) => {
      const response = await apiRequest('POST', `/api/admin/users/${userId}/revoke-premium`, {});
      return await response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stats'] });
      toast({
        title: "Premium Revoked",
        description: "User premium access has been removed",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to revoke premium access",
        variant: "destructive",
      });
    },
  });

  const banUserMutation = useMutation({
    mutationFn: async ({ userId, reason }: { userId: string; reason: string }) => {
      const response = await apiRequest('POST', `/api/admin/users/${userId}/ban`, { reason });
      return await response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stats'] });
      toast({
        title: "User Banned",
        description: "User has been banned from the platform",
      });
      setSelectedUserId(null);
      setBanReason("");
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to ban user",
        variant: "destructive",
      });
    },
  });

  const unbanUserMutation = useMutation({
    mutationFn: async (userId: string) => {
      const response = await apiRequest('POST', `/api/admin/users/${userId}/unban`, {});
      return await response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stats'] });
      toast({
        title: "User Unbanned",
        description: "User ban has been lifted",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to unban user",
        variant: "destructive",
      });
    },
  });

  const deleteUserMutation = useMutation({
    mutationFn: async (userId: string) => {
      const response = await apiRequest('DELETE', `/api/admin/users/${userId}`);
      return await response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stats'] });
      toast({
        title: "User Deleted",
        description: "User account and all data have been removed (GDPR)",
      });
      setSelectedUserId(null);
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to delete user",
        variant: "destructive",
      });
    },
  });

  const toggleModeratorMutation = useMutation({
    mutationFn: async (userId: string) => {
      const response = await apiRequest('PATCH', `/api/admin/users/${userId}/toggle-moderator`, {});
      return await response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
      toast({ title: data.message || "Moderator role updated" });
    },
    onError: () => {
      toast({ title: "Failed to update moderator role", variant: "destructive" });
    },
  });

  const toggleAnalystMutation = useMutation({
    mutationFn: async (userId: string) => {
      const response = await apiRequest('PATCH', `/api/admin/users/${userId}/toggle-analyst`, {});
      return await response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/role-hierarchy'] });
      toast({ title: data.message || "Analyst role updated" });
    },
    onError: (err: any) => {
      toast({ title: err?.message || "Failed to update analyst role", variant: "destructive" });
    },
  });

  // Super-admin only: set a user's role instantly (no invite code needed).
  const setRoleMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: 'admin' | 'moderator' | 'analyst' | 'user' }) => {
      const response = await apiRequest('PATCH', `/api/admin/users/${userId}/role`, { role });
      return await response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/role-hierarchy'] });
      toast({ title: data.message || "Role updated" });
    },
    onError: (err: any) => {
      toast({ title: err?.message || "Failed to update role", variant: "destructive" });
    },
  });

  const cleanupStaleMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/admin/cleanup-stale-matches', {});
      return res.json();
    },
    onSuccess: (data: any) => {
      const desc = data.graded > 0 ? ` — ${data.graded} graded` : '';
      toast({ title: `Force-resolved ${data.cleaned} stale game${data.cleaned !== 1 ? 's' : ''}${desc}` });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/stats'] });
    },
    onError: () => toast({ title: "Force-resolve failed", variant: "destructive" }),
  });

  const warmupXGMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/admin/warmup-xg-cache', {});
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "xG cache warm-up started for all 20 EPL teams (runs in background)" });
    },
    onError: () => toast({ title: "xG warm-up failed", variant: "destructive" }),
  });

  const syncAFLMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/admin/sync-afl', {});
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || 'AFL sync failed');
      }
      return res.json();
    },
    onSuccess: (data: any) => {
      toast({ title: 'AFL Sync Complete', description: data.message });
      queryClient.invalidateQueries({ queryKey: ['/api/matches'] });
    },
    onError: (err: any) => toast({ title: 'AFL sync failed', description: err.message, variant: 'destructive' }),
  });

  const [backfillLeague, setBackfillLeague] = useState<'AFL' | 'NFL' | 'MLB'>('AFL');
  const [backfillJobId, setBackfillJobId] = useState<string | null>(null);
  const [backfillSummary, setBackfillSummary] = useState<Record<string, any> | null>(null);

  const backfillSeasonMutation = useMutation({
    mutationFn: async (sport: string) => {
      const res = await apiRequest('POST', `/api/admin/backfill-historical/${sport}`, {});
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Backfill failed');
      }
      return res.json();
    },
    onSuccess: (data: any) => {
      setBackfillJobId(data.jobId ?? null);
      setBackfillSummary(null);
      toast({ title: 'Backfill Job Started', description: `Job ${data.jobId} running for ${data.sport} (${data.season}). Check status below.` });
    },
    onError: (err: any) => toast({ title: 'Backfill failed', description: err.message, variant: 'destructive' }),
  });

  const checkBackfillStatusMutation = useMutation({
    mutationFn: async (sport: string) => {
      const res = await apiRequest('GET', `/api/admin/backfill-historical/${sport}/status`);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Status check failed');
      }
      return res.json();
    },
    onSuccess: (data: any) => {
      setBackfillSummary(data);
    },
    onError: (err: any) => toast({ title: 'Status check failed', description: err.message, variant: 'destructive' }),
  });

  const rebuildEloMutation = useMutation({
    mutationFn: async (league: string) => {
      const res = await apiRequest('POST', '/api/admin/rebuild-elo', { league });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Elo rebuild failed');
      }
      return res.json();
    },
    onSuccess: (data: any) => {
      toast({ title: 'Elo Rebuild Started', description: data.message });
    },
    onError: (err: any) => toast({ title: 'Elo rebuild failed', description: err.message, variant: 'destructive' }),
  });

  const [nrlBackfillLimit, setNrlBackfillLimit] = useState(30);
  const [nrlBackfillResult, setNrlBackfillResult] = useState<Record<string, any> | null>(null);

  const nrlPlayerStatsBackfillMutation = useMutation({
    mutationFn: async ({ limit, dryRun }: { limit: number; dryRun: boolean }) => {
      const res = await apiRequest('POST', '/api/admin/nrl-player-stats-backfill', { limit, dryRun });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || 'NRL backfill failed');
      }
      return res.json();
    },
    onSuccess: (data: any) => {
      setNrlBackfillResult(data);
      toast({ title: 'NRL Player Stats Backfill Started', description: data.message });
    },
    onError: (err: any) => toast({ title: 'NRL backfill failed', description: err.message, variant: 'destructive' }),
  });

  const generateMissingMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/admin/generate-all-predictions', {});
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Failed to generate predictions");
      }
      return res.json();
    },
    onSuccess: (data: any) => {
      if (data?.count === 0) {
        toast({ title: "All caught up", description: data.message });
      } else {
        toast({
          title: `Generating ${data?.count ?? "?"} prediction${data?.count === 1 ? "" : "s"}`,
          description: data?.message || "Running in background — check back shortly.",
        });
      }
    },
    onError: (err: any) => toast({ title: "Failed to generate predictions", description: err.message, variant: "destructive" }),
  });

  const validateMLMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/admin/validate-ml', {});
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'ML validation failed');
      }
      return res.json();
    },
    onSuccess: (data: any) => {
      toast({ title: 'ML Validation Complete', description: data.message ?? 'ML metrics recalculated successfully.' });
    },
    onError: (err: any) => toast({ title: 'ML validation failed', description: err.message, variant: 'destructive' }),
  });

  const valueBetMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/admin/run-value-bet-analysis', {});
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Value bet analysis failed');
      }
      return res.json();
    },
    onSuccess: (data: any) => {
      toast({ title: 'Value Bet Analysis Complete', description: data.message ?? 'Value bet analysis completed.' });
    },
    onError: (err: any) => toast({ title: 'Value bet analysis failed', description: err.message, variant: 'destructive' }),
  });

  const adjustStarsMutation = useMutation({
    mutationFn: async ({ userId, delta, reason }: { userId: string; delta: number; reason: string }) => {
      const res = await apiRequest('POST', `/api/admin/users/${userId}/adjust-stars`, { delta, reason });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
      toast({ title: "Stars adjusted" });
      setStarDelta("0");
      setStarReason("");
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to adjust stars", variant: "destructive" }),
  });

  const updateUsernameMutation = useMutation({
    mutationFn: async ({ userId, username }: { userId: string; username: string }) => {
      const res = await apiRequest('PATCH', `/api/admin/users/${userId}/username`, { username });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
      toast({ title: "Username updated" });
      setNewUsername("");
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to update username", variant: "destructive" }),
  });

  const grantAchievementMutation = useMutation({
    mutationFn: async ({ userId, achId }: { userId: string; achId: string }) => {
      const res = await apiRequest('POST', `/api/admin/users/${userId}/grant-achievement`, { achievementId: achId });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Achievement granted" });
      setAchievementId("");
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to grant achievement", variant: "destructive" }),
  });

  const removeLeaderboardMutation = useMutation({
    mutationFn: async ({ userId, period }: { userId: string; period: 'weekly' | 'monthly' }) => {
      const res = await apiRequest('DELETE', `/api/admin/users/${userId}/leaderboard/${period}`);
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
      toast({ title: `Removed ${data.removedEntries} leaderboard entries` });
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to remove entries", variant: "destructive" }),
  });

  const removeArcadeScoresMutation = useMutation({
    mutationFn: async (userId: string) => {
      const res = await apiRequest('DELETE', `/api/admin/users/${userId}/arcade-scores`);
      return res.json();
    },
    onSuccess: (data) => {
      toast({ title: `Removed ${data.removedScores} arcade score(s)` });
    },
    onError: () => toast({ title: "Failed to remove arcade scores", variant: "destructive" }),
  });

  const generateInviteMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: "admin" | "moderator" }) => {
      const res = await apiRequest('POST', '/api/admin/invite-codes', { userId, role });
      return res.json();
    },
    onSuccess: (data) => {
      setGeneratedCode(data.invite?.code ?? null);
      toast({ title: "Invite code generated" });
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to generate invite", variant: "destructive" }),
  });

  // Check if current user is admin
  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="font-mono text-sm text-muted-foreground">Loading...</div>
      </div>
    );
  }

  if (!currentUser || !currentUserIsStaff) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-7xl mx-auto">
          <div className="border border-border max-w-md mx-auto mt-20 p-8 text-center">
              <Shield className="w-12 h-12 text-destructive mx-auto mb-4" />
              <div className="font-mono text-xl font-bold mb-2">
                {!currentUser ? "SIGN IN REQUIRED" : "ACCESS DENIED"}
              </div>
              <div className="font-mono text-sm text-muted-foreground">
                {!currentUser
                  ? "Please sign in with an admin account to access this page."
                  : "You do not have administrative privileges to access this page."}
              </div>
          </div>
        </div>
      </div>
    );
  }

  const filteredUsers = users || [];

  // Only show the full-page loader on the very first mount (no data yet).
  // Subsequent fetches (e.g. when typing in the search box) keep the page rendered
  // and the input focused, thanks to placeholderData on the query.
  if (isLoading && !usersResponse) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-7xl mx-auto">
          <div className="p-8 text-center font-mono text-muted-foreground" data-testid="text-loading">
            LOADING ADMIN DASHBOARD...
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
    <div className="min-h-screen bg-background p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="border-b border-foreground px-4 py-5 flex items-center gap-4">
          <Shield className="w-7 h-7" />
          <div>
            <h1 className="text-2xl font-mono font-bold tracking-widest" data-testid="text-page-title">
              ADMIN DASHBOARD
            </h1>
            <p className="font-mono text-xs text-muted-foreground tracking-widest mt-0.5">
              USER MANAGEMENT & SYSTEM ADMINISTRATION
            </p>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-border sticky top-0 z-50 bg-background">
          {(['overview', 'users', 'staff', 'power-tools', 'api'] as const)
            .filter((tab) => {
              // Analysts can only access power-tools (ML/data pipelines)
              if (currentUserIsAnalyst && !currentUserIsAdmin) {
                return tab === 'power-tools';
              }
              // API tab only visible to admins
              if (tab === 'api') return currentUserIsAdmin;
              return true;
            })
            .map((tab) => {
            const labels: Record<string, string> = {
              overview: 'OVERVIEW',
              users: 'USERS',
              staff: 'STAFF',
              'power-tools': 'POWER TOOLS',
              api: 'API',
            };
            return (
              <button
                key={tab}
                onClick={() => setActiveAdminTab(tab)}
                className={`font-mono text-[10px] tracking-widest px-4 py-3 border-b-2 transition-colors flex items-center gap-1.5 ${
                  activeAdminTab === tab
                    ? 'border-foreground text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
                data-testid={`button-tab-${tab}`}
              >
                {tab === 'api' && <Code className="w-3 h-3" />}
                {labels[tab]}
              </button>
            );
          })}
        </div>

        {/* OVERVIEW TAB */}
        {activeAdminTab === 'overview' && <>
          {stats && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="border border-border p-4">
                <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">TOTAL USERS</div>
                <div className="text-3xl font-mono font-bold" data-testid="text-total-users">{stats.totalUsers}</div>
              </div>
              <div className="border border-border p-4">
                <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">PRO RESEARCHERS</div>
                <div className="text-3xl font-mono font-bold text-yellow-500" data-testid="text-premium-users">{stats.premiumUsers}</div>
              </div>
              <div className="border border-border p-4">
                <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">BANNED</div>
                <div className="text-3xl font-mono font-bold text-red-500" data-testid="text-banned-users">{stats.bannedUsers}</div>
              </div>
              <div className="border border-border p-4">
                <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">PREDICTIONS</div>
                <div className="text-3xl font-mono font-bold" data-testid="text-total-predictions">{stats.totalPredictions}</div>
              </div>
            </div>
          )}

          <div className="border border-border">
            <div className="border-b border-border px-4 py-3 flex items-center gap-2">
              <Activity className="w-4 h-4 text-muted-foreground" />
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">PLATFORM ACTIVITY</span>
            </div>
            <div className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="border border-foreground p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="inline-block w-2 h-2 bg-green-500 rounded-full animate-pulse" />
                    <span className="text-xs font-mono text-muted-foreground uppercase">Live Now</span>
                  </div>
                  <div className="text-3xl font-mono font-bold" data-testid="text-online-count">{liveOnlineCount}</div>
                  <div className="text-xs text-muted-foreground mt-1">connected users</div>
                </div>
                <div className="border border-foreground p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <Users className="w-3 h-3 text-muted-foreground" />
                    <span className="text-xs font-mono text-muted-foreground uppercase">New Signups</span>
                  </div>
                  <div className="space-y-1">
                    {(["today", "week", "month"] as const).map((p) => (
                      <button
                        key={p}
                        className="w-full flex justify-between items-center hover-elevate rounded-sm px-1 -mx-1 cursor-pointer"
                        onClick={() => setSignupPeriod(p)}
                        data-testid={`button-signups-${p}`}
                      >
                        <span className="text-xs text-muted-foreground capitalize">
                          {p === 'today' ? 'Today' : p === 'week' ? 'This week' : 'This month'}
                        </span>
                        <span className="font-mono font-bold" data-testid={`text-new-users-${p}`}>
                          {p === 'today' ? (stats?.newUsersToday ?? '—') : p === 'week' ? (stats?.newUsersThisWeek ?? '—') : (stats?.newUsersThisMonth ?? '—')}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="border border-foreground p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <Smartphone className="w-3 h-3 text-muted-foreground" />
                    <span className="text-xs font-mono text-muted-foreground uppercase">App Installs</span>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-muted-foreground">PWA</span>
                      <span className="font-mono font-bold" data-testid="text-install-pwa">{installStats?.pwa ?? '—'}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-muted-foreground">Android</span>
                      <span className="font-mono font-bold" data-testid="text-install-android">{installStats?.android ?? '—'}</span>
                    </div>
                    <div className="flex justify-between items-center border-t border-foreground/20 mt-1 pt-1">
                      <span className="text-xs text-muted-foreground">Total</span>
                      <span className="font-mono font-bold" data-testid="text-install-total">{installStats?.total ?? '—'}</span>
                    </div>
                  </div>
                </div>
                <div className="border border-foreground p-4 sm:col-span-2 lg:col-span-3">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <BarChart2 className="w-3 h-3 text-muted-foreground" />
                      <span className="text-xs font-mono text-muted-foreground uppercase">Total Visitors</span>
                    </div>
                    <button
                      onClick={() => setShowVisitorBreakdown(v => !v)}
                      className="flex items-center gap-1 font-mono text-[10px] tracking-widest text-muted-foreground hover:text-foreground transition-colors"
                      data-testid="button-toggle-visitor-breakdown"
                    >
                      {showVisitorBreakdown ? 'HIDE BREAKDOWN' : 'SHOW BREAKDOWN'}
                      {showVisitorBreakdown ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>
                  </div>
                  <div className="grid grid-cols-5 gap-3 text-center items-end">
                    <div className="flex flex-col">
                      <div className="text-xs text-muted-foreground flex-1 flex items-end justify-center pb-1">Today</div>
                      <div className="font-mono font-bold text-lg" data-testid="text-visitors-today">{visitorStats?.today ?? '—'}</div>
                    </div>
                    <div className="flex flex-col">
                      <div className="text-xs text-muted-foreground flex-1 flex items-end justify-center pb-1">This week</div>
                      <div className="font-mono font-bold text-lg" data-testid="text-visitors-week">{visitorStats?.week ?? '—'}</div>
                    </div>
                    <div className="flex flex-col">
                      <div className="text-xs text-muted-foreground flex-1 flex items-end justify-center pb-1">This month</div>
                      <div className="font-mono font-bold text-lg" data-testid="text-visitors-month">{visitorStats?.month ?? '—'}</div>
                    </div>
                    <div className="flex flex-col">
                      <div className="text-xs text-muted-foreground flex-1 flex items-end justify-center pb-1">This year</div>
                      <div className="font-mono font-bold text-lg" data-testid="text-visitors-year">{visitorStats?.year ?? '—'}</div>
                    </div>
                    <div className="flex flex-col">
                      <div className="text-xs text-muted-foreground flex-1 flex items-end justify-center pb-1">All time</div>
                      <div className="font-mono font-bold text-lg" data-testid="text-visitors-alltime">{visitorStats?.allTime ?? '—'}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Visitor Breakdown (collapsible) */}
          {showVisitorBreakdown && (<>

          {/* Weekly chart (visitors per calendar week) */}
          {visitorStats?.daily && visitorStats.daily.length > 0 && (
            <div className="border border-border">
              <div className="border-b border-border px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <BarChart2 className="w-3 h-3 text-muted-foreground" />
                  <span className="font-mono text-[10px] tracking-widest text-muted-foreground">VISITORS — LAST 7 DAYS</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] text-muted-foreground">Browse day:</span>
                  <input
                    type="date"
                    value={selectedVisitorDate}
                    onChange={e => setSelectedVisitorDate(e.target.value)}
                    className="font-mono text-xs bg-transparent border border-border px-2 py-1 text-foreground focus:outline-none focus:border-foreground"
                    data-testid="input-visitor-date"
                  />
                  {selectedVisitorDate && (
                    <button
                      onClick={() => setSelectedVisitorDate('')}
                      className="font-mono text-[10px] text-muted-foreground hover:text-foreground"
                      data-testid="button-clear-visitor-date"
                    >
                      CLEAR
                    </button>
                  )}
                </div>
              </div>
              <div className="p-4">
                {(() => {
                  // Build a full 7-day window (today − 6 → today), filling zeros for days with no data
                  const dataMap = new Map(visitorStats.daily!.map(d => [d.date, d.count]));
                  const days = Array.from({ length: 7 }, (_, i) => {
                    const d = new Date();
                    d.setDate(d.getDate() - (6 - i));
                    const date = d.toISOString().slice(0, 10);
                    return { date, count: dataMap.get(date) ?? 0 };
                  });
                  const max = Math.max(...days.map(d => d.count), 1);
                  const BAR_MAX_PX = 96;
                  const formatDate = (dateStr: string) => {
                    const d = new Date(dateStr + 'T12:00:00');
                    return d.toLocaleDateString('en-AU', { month: 'short', day: 'numeric' });
                  };
                  return (
                    <div className="flex items-end gap-1" style={{ height: `${BAR_MAX_PX + 32}px` }}>
                      {days.map(({ date, count }) => {
                        const barPx = Math.max(Math.round((count / max) * BAR_MAX_PX), 3);
                        const isSelected = selectedVisitorDate === date;
                        return (
                          <div
                            key={date}
                            className="flex-1 flex flex-col items-center justify-end gap-1 group cursor-pointer"
                            style={{ height: `${BAR_MAX_PX + 32}px` }}
                            onClick={() => setSelectedVisitorDate(isSelected ? '' : date)}
                            data-testid={`bar-day-${date}`}
                          >
                            <span className="font-mono text-[8px] text-muted-foreground/60 invisible group-hover:visible leading-none">
                              {count}
                            </span>
                            <div
                              title={`${formatDate(date)}: ${count} visitors`}
                              className={`w-full transition-colors ${isSelected ? 'bg-foreground/70' : 'bg-muted-foreground/40 hover:bg-muted-foreground/70'}`}
                              style={{ height: `${barPx}px` }}
                            />
                            <span className={`font-mono text-[8px] leading-none mt-1 whitespace-nowrap ${isSelected ? 'text-foreground font-bold' : 'text-muted-foreground'}`}>
                              {formatDate(date)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Day detail (when a specific date is selected) — uses separate query so main stats never flash */}
          {selectedVisitorDate && (
            <div className="border border-border">
              <div className="border-b border-border px-4 py-3 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Activity className="w-3 h-3 text-muted-foreground" />
                  <span className="font-mono text-[10px] tracking-widest text-muted-foreground">DAY BREAKDOWN — {selectedVisitorDate}</span>
                </div>
                {dayDetail && <span className="font-mono text-sm font-bold">{dayDetail.count} visitors</span>}
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {dayDetailLoading && (
                  <div className="font-mono text-xs text-muted-foreground col-span-2">Loading…</div>
                )}
                {!dayDetailLoading && dayDetail && dayDetail.countries.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-mono text-[10px] text-muted-foreground tracking-widest uppercase">By country</div>
                    {(() => {
                      const total = dayDetail.countries.reduce((s, r) => s + r.count, 0);
                      return dayDetail.countries.map(r => (
                        <div key={r.country} className="flex items-center gap-3">
                          <span className="font-mono text-xs w-8 shrink-0">{r.country}</span>
                          <div className="flex-1 h-1.5 bg-muted overflow-hidden">
                            <div className="h-full bg-foreground" style={{ width: `${Math.round((r.count / total) * 100)}%` }} />
                          </div>
                          <span className="font-mono text-xs text-muted-foreground w-8 text-right shrink-0">{r.count}</span>
                        </div>
                      ));
                    })()}
                  </div>
                )}
                {!dayDetailLoading && dayDetail && dayDetail.devices.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-mono text-[10px] text-muted-foreground tracking-widest uppercase">By device</div>
                    {(() => {
                      const total = dayDetail.devices.reduce((s, r) => s + r.count, 0);
                      return dayDetail.devices.map(r => (
                        <div key={r.device} className="flex items-center gap-3">
                          <span className="font-mono text-xs w-16 shrink-0 capitalize">{r.device}</span>
                          <div className="flex-1 h-1.5 bg-muted overflow-hidden">
                            <div className="h-full bg-foreground" style={{ width: `${Math.round((r.count / total) * 100)}%` }} />
                          </div>
                          <span className="font-mono text-xs text-muted-foreground w-8 text-right shrink-0">{Math.round((r.count / total) * 100)}%</span>
                        </div>
                      ));
                    })()}
                  </div>
                )}
                {!dayDetailLoading && !dayDetail && (
                  <div className="font-mono text-xs text-muted-foreground col-span-2">No data available for this day.</div>
                )}
                {!dayDetailLoading && dayDetail && dayDetail.countries.length === 0 && dayDetail.devices.length === 0 && (
                  <div className="font-mono text-xs text-muted-foreground col-span-2">No detailed data recorded for this day.</div>
                )}
              </div>
            </div>
          )}

          {/* Country Breakdown */}
          {visitorStats?.countries && visitorStats.countries.length > 0 && (
            <div className="border border-border">
              <div className="border-b border-border px-4 py-3 flex items-center gap-2">
                <Globe className="w-4 h-4 text-muted-foreground" />
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">VISITORS BY COUNTRY — LAST 30 DAYS</span>
              </div>
              <div className="p-4">
                <div className="space-y-2">
                  {(() => {
                    const total = visitorStats.countries!.reduce((sum, r) => sum + r.count, 0);
                    return visitorStats.countries!.map((row) => (
                      <div key={row.country} className="flex items-center gap-3" data-testid={`row-country-${row.country}`}>
                        <span className="font-mono text-sm w-8 shrink-0">{row.country}</span>
                        <div className="flex-1 h-2 bg-muted rounded-none overflow-hidden">
                          <div
                            className="h-full bg-foreground"
                            style={{ width: `${Math.round((row.count / total) * 100)}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs text-muted-foreground w-16 text-right shrink-0">
                          {row.count} <span className="text-[10px]">({Math.round((row.count / total) * 100)}%)</span>
                        </span>
                      </div>
                    ));
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* Device + Referrer + Returning/New (row of 3) */}
          {visitorStats && (visitorStats.devices?.length || visitorStats.referrers?.length || visitorStats.returning !== undefined) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Device breakdown */}
              {visitorStats.devices && visitorStats.devices.length > 0 && (
                <div className="border border-border">
                  <div className="border-b border-border px-4 py-3 flex items-center gap-2">
                    <Smartphone className="w-3 h-3 text-muted-foreground" />
                    <span className="font-mono text-[10px] tracking-widest text-muted-foreground">DEVICE TYPE</span>
                  </div>
                  <div className="p-4 space-y-2">
                    {(() => {
                      const total = visitorStats.devices!.reduce((s, r) => s + r.count, 0);
                      return visitorStats.devices!.map(r => (
                        <div key={r.device} className="flex items-center gap-3" data-testid={`row-device-${r.device}`}>
                          <span className="font-mono text-xs capitalize w-16 shrink-0">{r.device}</span>
                          <div className="flex-1 h-2 bg-muted rounded-none overflow-hidden">
                            <div className="h-full bg-foreground" style={{ width: `${Math.round((r.count / total) * 100)}%` }} />
                          </div>
                          <span className="font-mono text-xs text-muted-foreground w-12 text-right shrink-0">{Math.round((r.count / total) * 100)}%</span>
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              )}
              {/* Traffic source */}
              {visitorStats.referrers && visitorStats.referrers.length > 0 && (
                <div className="border border-border">
                  <div className="border-b border-border px-4 py-3 flex items-center gap-2">
                    <ExternalLink className="w-3 h-3 text-muted-foreground" />
                    <span className="font-mono text-[10px] tracking-widest text-muted-foreground">TRAFFIC SOURCE</span>
                  </div>
                  <div className="p-4 space-y-2">
                    {(() => {
                      const total = visitorStats.referrers!.reduce((s, r) => s + r.count, 0);
                      const labels: Record<string, string> = { direct: 'Direct', google: 'Search', social: 'Social', other: 'Other' };
                      return visitorStats.referrers!.map(r => (
                        <div key={r.referrer} className="flex items-center gap-3" data-testid={`row-referrer-${r.referrer}`}>
                          <span className="font-mono text-xs w-16 shrink-0">{labels[r.referrer] ?? r.referrer}</span>
                          <div className="flex-1 h-2 bg-muted rounded-none overflow-hidden">
                            <div className="h-full bg-foreground" style={{ width: `${Math.round((r.count / total) * 100)}%` }} />
                          </div>
                          <span className="font-mono text-xs text-muted-foreground w-12 text-right shrink-0">{Math.round((r.count / total) * 100)}%</span>
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              )}
              {/* Returning vs New */}
              {visitorStats.returning !== undefined && (
                <div className="border border-border">
                  <div className="border-b border-border px-4 py-3 flex items-center gap-2">
                    <Activity className="w-3 h-3 text-muted-foreground" />
                    <span className="font-mono text-[10px] tracking-widest text-muted-foreground">VISITOR LOYALTY</span>
                  </div>
                  <div className="p-4 space-y-2">
                    {(() => {
                      const ret = visitorStats.returning ?? 0;
                      const nw = Math.max(0, visitorStats.newVisitors ?? 0);
                      const total = ret + nw;
                      return [
                        { label: 'New', count: nw },
                        { label: 'Returning', count: ret },
                      ].map(r => (
                        <div key={r.label} className="flex items-center gap-3" data-testid={`row-loyalty-${r.label.toLowerCase()}`}>
                          <span className="font-mono text-xs w-16 shrink-0">{r.label}</span>
                          <div className="flex-1 h-2 bg-muted rounded-none overflow-hidden">
                            <div className="h-full bg-foreground" style={{ width: total ? `${Math.round((r.count / total) * 100)}%` : '0%' }} />
                          </div>
                          <span className="font-mono text-xs text-muted-foreground w-12 text-right shrink-0">{r.count}</span>
                        </div>
                      ));
                    })()}
                    <div className="text-[10px] font-mono text-muted-foreground pt-1 border-t border-border/50">Last 30 days</div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Top Pages */}
          {visitorStats?.pages && visitorStats.pages.length > 0 && (
            <div className="border border-border">
              <div className="border-b border-border px-4 py-3 flex items-center gap-2">
                <FileText className="w-3 h-3 text-muted-foreground" />
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">TOP PAGES — LAST 30 DAYS</span>
              </div>
              <div className="p-4">
                <div className="space-y-2">
                  {(() => {
                    const total = visitorStats.pages![0]?.count ?? 1;
                    return visitorStats.pages!.map(r => (
                      <div key={r.path} className="flex items-center gap-3" data-testid={`row-page-${r.path.replace(/\//g, '-')}`}>
                        <span className="font-mono text-xs w-32 shrink-0 truncate">{r.path || '/'}</span>
                        <div className="flex-1 h-2 bg-muted rounded-none overflow-hidden">
                          <div className="h-full bg-foreground" style={{ width: `${Math.round((r.count / total) * 100)}%` }} />
                        </div>
                        <span className="font-mono text-xs text-muted-foreground w-12 text-right shrink-0">{r.count}</span>
                      </div>
                    ));
                  })()}
                </div>
              </div>
            </div>
          )}

          </>)}
        </>}

        {/* STAFF TAB */}
        {activeAdminTab === 'staff' && <>
          <div className="border border-border">
            <div className="border-b border-border px-4 py-3 flex items-center gap-2">
              <Crown className="w-4 h-4 text-muted-foreground" />
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">STAFF ROLE HIERARCHY</span>
            </div>
            <div className="p-4">
              {!roleHierarchy ? (
                <div className="font-mono text-xs text-muted-foreground">Loading...</div>
              ) : roleHierarchy.staff.length === 0 ? (
                <div className="font-mono text-xs text-muted-foreground">No staff members found.</div>
              ) : (
                <div className="space-y-2">
                  {roleHierarchy.staff.map((member) => (
                    <div
                      key={member.id}
                      className="flex items-center justify-between gap-3 py-2 border-b border-border last:border-0"
                      data-testid={`row-staff-${member.id}`}
                    >
                      <span className="font-mono text-sm font-semibold">{member.username}</span>
                      <div className="flex gap-1 flex-wrap justify-end">
                        {isAdminRole(member.role) && (
                          <Badge className="font-mono text-xs bg-red-600 text-white no-default-hover-elevate" data-testid={`badge-admin-${member.id}`}>
                            ADMIN
                          </Badge>
                        )}
                        {isAnalystRole(member.role) && (
                          <Badge className="font-mono text-xs bg-amber-600 text-white no-default-hover-elevate" data-testid={`badge-analyst-${member.id}`}>
                            ANALYST
                          </Badge>
                        )}
                        {isModRole(member.role) && (
                          <Badge className="font-mono text-xs bg-blue-600 text-white no-default-hover-elevate" data-testid={`badge-mod-${member.id}`}>
                            MOD
                          </Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {currentUserIsSuperAdmin && (
            <div className="border border-border">
              <div className="border-b border-border px-4 py-3 flex items-center gap-2">
                <UserCog className="w-4 h-4 text-muted-foreground" />
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">MODERATOR MANAGEMENT</span>
              </div>
              <div className="p-4">
                {(() => {
                  const mods = (roleHierarchy?.staff ?? []).filter(m => isModRole(m.role));
                  if (mods.length === 0) {
                    return <div className="font-mono text-xs text-muted-foreground">No active moderators.</div>;
                  }
                  return (
                    <div className="space-y-2">
                      {mods.map((mod) => (
                        <div key={mod.id} className="flex items-center justify-between gap-3 py-2 border-b border-border last:border-0" data-testid={`row-mod-${mod.id}`}>
                          <span className="font-mono text-sm">{mod.username}</span>
                          <Button
                            size="sm"
                            variant="outline"
                            className="font-mono"
                            onClick={() => toggleModeratorMutation.mutate(mod.id)}
                            disabled={toggleModeratorMutation.isPending}
                            data-testid={`button-revoke-mod-${mod.id}`}
                          >
                            Revoke Mod
                          </Button>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Staff Data Manager */}
          <StaffDataCard isAdmin={currentUserIsAdmin} />

          {/* Content Moderation Shortcuts */}
          <div className="border border-border">
            <div className="border-b border-border px-4 py-3 flex items-center gap-2">
              <Shield className="w-4 h-4 text-muted-foreground" />
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">CONTENT MODERATION</span>
            </div>
            <div className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Link href="/moderator">
                  <div className="border border-border p-4 hover-elevate cursor-pointer space-y-2" data-testid="link-mod-tips">
                    <div className="flex items-center gap-2">
                      <BarChart2 className="w-5 h-5" />
                      <span className="font-mono font-bold text-sm">Mod Tips</span>
                      <ExternalLink className="w-3 h-3 ml-auto text-muted-foreground" />
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">Create and grade betting tips</p>
                  </div>
                </Link>
                <Link href="/moderator?section=social">
                  <div className="border border-border p-4 hover-elevate cursor-pointer space-y-2" data-testid="link-mod-social">
                    <div className="flex items-center gap-2">
                      <FileText className="w-5 h-5" />
                      <span className="font-mono font-bold text-sm">Social Posts</span>
                      <ExternalLink className="w-3 h-3 ml-auto text-muted-foreground" />
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">Review and remove posts</p>
                  </div>
                </Link>
                <Link href="/moderator?section=chat">
                  <div className="border border-border p-4 hover-elevate cursor-pointer space-y-2" data-testid="link-mod-chat">
                    <div className="flex items-center gap-2">
                      <MessageSquare className="w-5 h-5" />
                      <span className="font-mono font-bold text-sm">Match Chat</span>
                      <ExternalLink className="w-3 h-3 ml-auto text-muted-foreground" />
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">Moderate live match chat</p>
                  </div>
                </Link>
              </div>
            </div>
          </div>

          {/* Invite Code Generator */}
          {currentUserIsAdmin && (
            <div className="border border-border">
              <div className="border-b border-border px-4 py-3 flex items-center gap-2">
                <Key className="w-4 h-4 text-muted-foreground" />
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">INVITE CODE GENERATOR</span>
              </div>
              <div className="p-4 space-y-4">
                {!staffTargetUser ? (
                  <div className="space-y-2">
                    <div className="font-mono text-xs text-muted-foreground">Search for a user to generate an invite code for them:</div>
                    <Input
                      placeholder="Search by username or email..."
                      value={staffSearchTerm}
                      onChange={(e) => setStaffSearchTerm(e.target.value)}
                      className="font-mono"
                      data-testid="input-staff-invite-search"
                    />
                    {staffSearchTerm.length >= 2 && (
                      <div className="border border-border divide-y divide-border max-h-40 overflow-y-auto">
                        {(users || []).filter(u =>
                          u.username?.toLowerCase().includes(staffSearchTerm.toLowerCase()) ||
                          u.email?.toLowerCase().includes(staffSearchTerm.toLowerCase())
                        ).slice(0, 8).map(u => (
                          <button
                            key={u.id}
                            className="w-full text-left px-3 py-2 font-mono text-sm hover-elevate"
                            onClick={() => { setStaffTargetUser(u); setStaffSearchTerm(""); setStaffGeneratedCode(null); }}
                            data-testid={`button-staff-select-user-${u.id}`}
                          >
                            <span className="font-semibold">{u.username}</span>
                            <span className="text-muted-foreground text-xs ml-2">{u.email}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-mono text-sm">
                        Generating invite for: <strong>{staffTargetUser.username}</strong>
                      </div>
                      <Button size="sm" variant="outline" className="font-mono" onClick={() => { setStaffTargetUser(null); setStaffGeneratedCode(null); }} data-testid="button-staff-clear-user">
                        Change User
                      </Button>
                    </div>
                    <div className="space-y-2">
                      <Label className="font-mono text-xs">Role</Label>
                      <Select value={staffInviteRole} onValueChange={(v) => setStaffInviteRole(v as "admin" | "moderator")}>
                        <SelectTrigger data-testid="select-staff-invite-role"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {currentUserIsSuperAdmin && <SelectItem value="admin">Admin</SelectItem>}
                          <SelectItem value="moderator">Moderator</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {staffGeneratedCode && (
                      <div className="p-3 border border-foreground bg-muted">
                        <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">INVITE CODE — SHARE WITH USER:</div>
                        <div className="font-mono text-2xl font-bold tracking-widest" data-testid="text-staff-generated-code">{staffGeneratedCode}</div>
                        <div className="font-mono text-xs text-muted-foreground mt-1">Expires in 48 hours. Single use.</div>
                      </div>
                    )}
                    <Button
                      className="font-mono"
                      disabled={generateInviteMutation.isPending}
                      onClick={() => {
                        generateInviteMutation.mutate(
                          { userId: staffTargetUser.id, role: staffInviteRole },
                          { onSuccess: (data) => setStaffGeneratedCode((data as { invite?: { code: string } }).invite?.code ?? null) }
                        );
                      }}
                      data-testid="button-staff-generate-invite"
                    >
                      {generateInviteMutation.isPending ? "Generating..." : staffGeneratedCode ? "Regenerate Code" : "Generate Code"}
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </>}

        {/* USERS TAB */}
        {activeAdminTab === 'users' && <>
          <div className="border border-border p-4">
            <div className="flex items-center gap-2 mb-3">
              <Search className="w-4 h-4 text-muted-foreground" />
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">SEARCH USERS</span>
            </div>
            <Input
              placeholder="Search by username, email, or display name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="font-mono"
              data-testid="input-search-users"
            />
          </div>
          {searchTerm.trim() && (
            <div className="border border-border">
              <div className="border-b border-border px-4 py-3">
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">RESULTS ({filteredUsers.length})</span>
              </div>
              <div className="p-4">
                <div className="space-y-3">
                  {filteredUsers.map((user) => (
                    <div
                      key={user.id}
                      className="border border-border p-4 hover-elevate"
                      data-testid={`user-card-${user.id}`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex-1 space-y-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="font-mono font-bold" data-testid={`text-username-${user.id}`}>
                              {user.username}
                            </div>
                            {isAdminRole(user.role) && (
                              <Badge className="bg-red-500 text-white font-mono" data-testid={`badge-admin-${user.id}`}>
                                ADMIN
                              </Badge>
                            )}
                            {isAnalystRole(user.role) && (
                              <Badge className="bg-amber-500 text-white font-mono" data-testid={`badge-analyst-${user.id}`}>
                                ANALYST
                              </Badge>
                            )}
                            {isModRole(user.role) && (
                              <Badge className="bg-blue-500 text-white font-mono" data-testid={`badge-mod-${user.id}`}>
                                MOD
                              </Badge>
                            )}
                            {user.subscriptionStatus === "active" && user.subscriptionTier && (
                              <Badge className="bg-yellow-500 text-black font-mono" data-testid={`badge-premium-${user.id}`}>
                                {user.subscriptionTier.toUpperCase()}
                              </Badge>
                            )}
                            {user.isBanned && (
                              <Badge variant="destructive" className="font-mono" data-testid={`badge-banned-${user.id}`}>
                                BANNED
                              </Badge>
                            )}
                          </div>
                          <div className="font-mono text-sm text-muted-foreground">{user.email}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {user.totalStars}★ • {user.rank} • Joined {new Date(user.createdAt).toLocaleDateString()}
                          </div>
                          {user.subscriptionExpiresAt && (
                            <div className="font-mono text-xs text-yellow-500">
                              Premium expires: {new Date(user.subscriptionExpiresAt).toLocaleDateString()}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {!isAdminRole(user.role) && (<>
                            {/* Super admin: instant role change via dropdown. Normal admins must use the Invite code flow below. */}
                            {currentUserIsSuperAdmin && (
                              <Select
                                value={isAnalystRole(user.role) ? "analyst" : isModRole(user.role) ? "moderator" : "user"}
                                onValueChange={(v) => setRoleMutation.mutate({ userId: user.id, role: v as 'admin' | 'moderator' | 'analyst' | 'user' })}
                                disabled={setRoleMutation.isPending}
                              >
                                <SelectTrigger className="w-[140px] font-mono h-9" data-testid={`select-role-${user.id}`}>
                                  <UserCog className="w-4 h-4 mr-1" />
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="user">User</SelectItem>
                                  <SelectItem value="analyst">Analyst</SelectItem>
                                  <SelectItem value="moderator">Moderator</SelectItem>
                                  <SelectItem value="admin">Admin</SelectItem>
                                </SelectContent>
                              </Select>
                            )}
                            <Dialog onOpenChange={(open) => { if (!open) { setGeneratedCode(null); setInviteRole("moderator"); } }}>
                              <DialogTrigger asChild>
                                <Button size="sm" variant="outline" className="font-mono" onClick={() => setSelectedUserId(user.id)} data-testid={`button-invite-${user.id}`}>
                                  <Key className="w-4 h-4 mr-1" />Invite
                                </Button>
                              </DialogTrigger>
                              <DialogContent>
                                <DialogHeader><DialogTitle className="font-mono">Generate Role Invite</DialogTitle></DialogHeader>
                                <div className="space-y-4">
                                  <div className="font-mono text-sm text-muted-foreground">
                                    Generate a one-time 48h invite code for <strong>{user.username}</strong>. They enter it in Settings to activate the role.
                                  </div>
                                  <div className="space-y-2">
                                    <Label className="font-mono">Role</Label>
                                    <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as "admin" | "moderator")}>
                                      <SelectTrigger data-testid="select-invite-role"><SelectValue /></SelectTrigger>
                                      <SelectContent>
                                        {currentUserIsSuperAdmin && <SelectItem value="admin">Admin</SelectItem>}
                                        <SelectItem value="moderator">Moderator</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </div>
                                  {generatedCode && (
                                    <div className="p-3 border-2 border-foreground bg-muted">
                                      <div className="font-mono text-xs text-muted-foreground mb-1">INVITE CODE — share with user:</div>
                                      <div className="font-mono text-xl font-bold tracking-widest" data-testid="text-generated-code">{generatedCode}</div>
                                      <div className="font-mono text-xs text-muted-foreground mt-1">Expires in 48 hours. Single use.</div>
                                    </div>
                                  )}
                                </div>
                                <DialogFooter>
                                  <Button className="font-mono" disabled={generateInviteMutation.isPending} onClick={() => { if (selectedUserId) generateInviteMutation.mutate({ userId: selectedUserId, role: inviteRole }); }} data-testid="button-confirm-generate-invite">
                                    {generateInviteMutation.isPending ? "Generating..." : generatedCode ? "Regenerate Code" : "Generate Code"}
                                  </Button>
                                </DialogFooter>
                              </DialogContent>
                            </Dialog>
                            {currentUserIsAdmin && (
                              <Dialog onOpenChange={(open) => { if (!open) { setStarDelta("0"); setStarReason(""); setNewUsername(""); setAchievementId(""); } }}>
                                <DialogTrigger asChild>
                                  <Button size="sm" variant="outline" className="font-mono" onClick={() => setSelectedUserId(user.id)} data-testid={`button-power-tools-${user.id}`}>
                                    <Shield className="w-4 h-4 mr-1" />Power Tools
                                  </Button>
                                </DialogTrigger>
                                <DialogContent className="max-w-lg">
                                  <DialogHeader><DialogTitle className="font-mono">Power Tools — {user.username}</DialogTitle></DialogHeader>
                                  <div className="space-y-5 py-1">
                                    <div className="space-y-2 border border-border p-3">
                                      <div className="flex items-center gap-2">
                                        <Star className="w-4 h-4" />
                                        <Label className="font-mono font-semibold">Adjust Stars</Label>
                                        <span className="text-xs text-muted-foreground font-mono ml-auto">Current: {user.stars ?? user.totalStars}★</span>
                                      </div>
                                      <div className="flex gap-2">
                                        <Input type="number" value={starDelta} onChange={(e) => setStarDelta(e.target.value)} className="font-mono w-24" placeholder="±0" data-testid="input-star-delta" />
                                        <Input value={starReason} onChange={(e) => setStarReason(e.target.value)} className="font-mono flex-1" placeholder="Reason" data-testid="input-star-reason" />
                                      </div>
                                      <Button size="sm" className="font-mono" disabled={adjustStarsMutation.isPending || !starReason.trim() || starDelta === "0"} onClick={() => selectedUserId && adjustStarsMutation.mutate({ userId: selectedUserId, delta: parseInt(starDelta), reason: starReason })} data-testid="button-confirm-adjust-stars">
                                        {adjustStarsMutation.isPending ? "Applying..." : "Apply Adjustment"}
                                      </Button>
                                    </div>
                                    <div className="space-y-2 border border-border p-3">
                                      <div className="flex items-center gap-2">
                                        <Pencil className="w-4 h-4" />
                                        <Label className="font-mono font-semibold">Edit Username</Label>
                                      </div>
                                      <div className="flex gap-2">
                                        <Input value={newUsername} onChange={(e) => setNewUsername(e.target.value)} className="font-mono flex-1" placeholder={user.username} data-testid="input-new-username" />
                                        <Button size="sm" className="font-mono" disabled={updateUsernameMutation.isPending || newUsername.trim().length < 2} onClick={() => selectedUserId && updateUsernameMutation.mutate({ userId: selectedUserId, username: newUsername.trim() })} data-testid="button-confirm-update-username">
                                          {updateUsernameMutation.isPending ? "Saving..." : "Save"}
                                        </Button>
                                      </div>
                                    </div>
                                    <div className="space-y-2 border border-border p-3">
                                      <div className="flex items-center gap-2">
                                        <ListX className="w-4 h-4" />
                                        <Label className="font-mono font-semibold">Remove from Leaderboard</Label>
                                      </div>
                                      <div className="flex gap-2">
                                        <Button size="sm" variant="outline" className="font-mono" disabled={removeLeaderboardMutation.isPending} onClick={() => selectedUserId && removeLeaderboardMutation.mutate({ userId: selectedUserId, period: 'weekly' })} data-testid="button-remove-weekly">
                                          {removeLeaderboardMutation.isPending ? "..." : "This Week"}
                                        </Button>
                                        <Button size="sm" variant="outline" className="font-mono" disabled={removeLeaderboardMutation.isPending} onClick={() => selectedUserId && removeLeaderboardMutation.mutate({ userId: selectedUserId, period: 'monthly' })} data-testid="button-remove-monthly">
                                          {removeLeaderboardMutation.isPending ? "..." : "This Month"}
                                        </Button>
                                      </div>
                                    </div>
                                    <div className="space-y-2 border border-border p-3">
                                      <div className="flex items-center gap-2">
                                        <Gamepad2 className="w-4 h-4" />
                                        <Label className="font-mono font-semibold">Remove Arcade Scores</Label>
                                      </div>
                                      <Button size="sm" variant="destructive" className="font-mono" disabled={removeArcadeScoresMutation.isPending} onClick={() => selectedUserId && setArcadeConfirmUserId(selectedUserId)} data-testid="button-remove-arcade">
                                        <AlertTriangle className="w-3 h-3 mr-1" />{removeArcadeScoresMutation.isPending ? "Removing..." : "Clear All Arcade Scores"}
                                      </Button>
                                    </div>
                                    <div className="space-y-2 border border-border p-3">
                                      <div className="flex items-center gap-2">
                                        <Trophy className="w-4 h-4" />
                                        <Label className="font-mono font-semibold">Grant Achievement</Label>
                                      </div>
                                      <div className="flex gap-2">
                                        {achievements && achievements.length > 0 ? (
                                          <Select value={achievementId} onValueChange={setAchievementId}>
                                            <SelectTrigger className="font-mono flex-1" data-testid="select-achievement-id"><SelectValue placeholder="Select achievement..." /></SelectTrigger>
                                            <SelectContent>
                                              {achievements.map((ach) => (
                                                <SelectItem key={ach.id} value={ach.id} className="font-mono">{ach.icon} {ach.name}</SelectItem>
                                              ))}
                                            </SelectContent>
                                          </Select>
                                        ) : (
                                          <Input value={achievementId} onChange={(e) => setAchievementId(e.target.value)} className="font-mono flex-1" placeholder="Achievement ID" data-testid="input-achievement-id" />
                                        )}
                                        <Button size="sm" className="font-mono" disabled={grantAchievementMutation.isPending || !achievementId.trim()} onClick={() => selectedUserId && grantAchievementMutation.mutate({ userId: selectedUserId, achId: achievementId.trim() })} data-testid="button-confirm-grant-achievement">
                                          {grantAchievementMutation.isPending ? "Granting..." : "Grant"}
                                        </Button>
                                      </div>
                                    </div>
                                  </div>
                                </DialogContent>
                              </Dialog>
                            )}
                            {!(user.subscriptionStatus === "active" && user.subscriptionTier) ? (
                              <Dialog>
                                <DialogTrigger asChild>
                                  <Button size="sm" variant="outline" className="font-mono" data-testid={`button-grant-premium-${user.id}`} onClick={() => setSelectedUserId(user.id)}>
                                    <Crown className="w-4 h-4 mr-1" />Grant Premium
                                  </Button>
                                </DialogTrigger>
                                <DialogContent>
                                  <DialogHeader><DialogTitle className="font-mono">Grant Premium Access</DialogTitle></DialogHeader>
                                  <div className="space-y-4">
                                    <div className="space-y-2">
                                      <Label htmlFor="months" className="font-mono">Duration</Label>
                                      <Select value={premiumMonths} onValueChange={setPremiumMonths}>
                                        <SelectTrigger id="months" data-testid="select-premium-months"><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                          <SelectItem value="1">1 Month</SelectItem>
                                          <SelectItem value="3">3 Months</SelectItem>
                                          <SelectItem value="6">6 Months</SelectItem>
                                          <SelectItem value="12">1 Year</SelectItem>
                                          <SelectItem value="lifetime">Lifetime</SelectItem>
                                        </SelectContent>
                                      </Select>
                                    </div>
                                  </div>
                                  <DialogFooter>
                                    <Button onClick={() => { if (selectedUserId) grantPremiumMutation.mutate({ userId: selectedUserId, months: premiumMonths === "lifetime" ? -1 : parseInt(premiumMonths) }); }} disabled={grantPremiumMutation.isPending} className="font-mono" data-testid="button-confirm-grant-premium">
                                      {grantPremiumMutation.isPending ? "Granting..." : "Grant Premium"}
                                    </Button>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                            ) : (
                              <Button size="sm" variant="outline" className="font-mono" onClick={() => revokePremiumMutation.mutate(user.id)} disabled={revokePremiumMutation.isPending} data-testid={`button-revoke-premium-${user.id}`}>
                                <X className="w-4 h-4 mr-1" />Revoke Premium
                              </Button>
                            )}
                            {!user.isBanned ? (
                              <Dialog>
                                <DialogTrigger asChild>
                                  <Button size="sm" variant="destructive" className="font-mono" data-testid={`button-ban-${user.id}`} onClick={() => setSelectedUserId(user.id)}>
                                    <Ban className="w-4 h-4 mr-1" />Ban User
                                  </Button>
                                </DialogTrigger>
                                <DialogContent>
                                  <DialogHeader><DialogTitle className="font-mono">Ban User</DialogTitle></DialogHeader>
                                  <div className="space-y-4">
                                    <div className="space-y-2">
                                      <Label htmlFor="reason" className="font-mono">Reason</Label>
                                      <Input id="reason" placeholder="Violation of terms, spam, etc." value={banReason} onChange={(e) => setBanReason(e.target.value)} className="font-mono" data-testid="input-ban-reason" />
                                    </div>
                                  </div>
                                  <DialogFooter>
                                    <Button onClick={() => { if (selectedUserId && banReason.trim()) banUserMutation.mutate({ userId: selectedUserId, reason: banReason }); }} disabled={banUserMutation.isPending || !banReason.trim()} className="font-mono" variant="destructive" data-testid="button-confirm-ban">
                                      {banUserMutation.isPending ? "Banning..." : "Ban User"}
                                    </Button>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                            ) : (
                              <Button size="sm" variant="outline" className="font-mono" onClick={() => unbanUserMutation.mutate(user.id)} disabled={unbanUserMutation.isPending} data-testid={`button-unban-${user.id}`}>
                                Unban
                              </Button>
                            )}
                            <Dialog>
                              <DialogTrigger asChild>
                                <Button size="sm" variant="destructive" className="font-mono" data-testid={`button-delete-${user.id}`} onClick={() => setSelectedUserId(user.id)}>
                                  <Trash2 className="w-4 h-4 mr-1" />Delete
                                </Button>
                              </DialogTrigger>
                              <DialogContent>
                                <DialogHeader><DialogTitle className="font-mono text-red-500">DANGER: Delete User</DialogTitle></DialogHeader>
                                <div className="space-y-4">
                                  <div className="font-mono text-sm text-muted-foreground">
                                    This action is IRREVERSIBLE. All user data including picks, stars, achievements, and messages will be permanently deleted (GDPR compliance).
                                  </div>
                                  <div className="font-mono text-sm font-bold">User: {user.username} ({user.email})</div>
                                </div>
                                <DialogFooter>
                                  <Button onClick={() => { if (selectedUserId) deleteUserMutation.mutate(selectedUserId); }} disabled={deleteUserMutation.isPending} className="font-mono" variant="destructive" data-testid="button-confirm-delete">
                                    {deleteUserMutation.isPending ? "Deleting..." : "PERMANENTLY DELETE"}
                                  </Button>
                                </DialogFooter>
                              </DialogContent>
                            </Dialog>
                          </>)}
                        </div>
                      </div>
                    </div>
                  ))}
                  {filteredUsers.length === 0 && (
                    <div className="text-center py-8 font-mono text-muted-foreground" data-testid="text-no-users">No users found</div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>}

        {/* POWER TOOLS TAB */}
        {activeAdminTab === 'power-tools' && <>

          {/* Grading Control */}
          {currentUserIsAdmin && (
            <div className="border border-border">
              <div className="border-b border-border px-4 py-3 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <BarChart2 className="w-4 h-4 text-muted-foreground" />
                  <span className="font-mono text-[10px] tracking-widest text-muted-foreground">GRADING CONTROL</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Select value={gradingSportFilter || "all"} onValueChange={(v) => setGradingSportFilter(v === "all" ? "" : v)}>
                    <SelectTrigger className="font-mono text-xs w-32" data-testid="select-grading-sport">
                      <SelectValue placeholder="All sports" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All sports</SelectItem>
                      {['NBA','MLB','AFL','EPL','NFL','NHL','NRL'].map(s => (
                        <SelectItem key={s} value={s}>{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    size="sm"
                    variant="outline"
                    className="font-mono text-xs"
                    onClick={() => gradingSportFilter && syncSportMutation.mutate(gradingSportFilter)}
                    disabled={!gradingSportFilter || syncSportMutation.isPending}
                    data-testid="button-sync-sport"
                  >
                    {syncSportMutation.isPending ? 'Syncing...' : 'Sync Today'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="font-mono text-xs"
                    onClick={() => runGraderMutation.mutate(gradingSportFilter || undefined)}
                    disabled={runGraderMutation.isPending}
                    data-testid="button-run-grader"
                  >
                    {runGraderMutation.isPending ? 'Running...' : 'Grade Ungraded'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="font-mono text-xs text-destructive"
                    onClick={() => cleanUnpredictedMutation.mutate(gradingSportFilter || undefined)}
                    disabled={cleanUnpredictedMutation.isPending}
                    data-testid="button-clean-unpredicted"
                  >
                    {cleanUnpredictedMutation.isPending ? 'Cleaning...' : 'Clean Up'}
                  </Button>
                </div>
              </div>

              <div className="p-4 space-y-4">
                {/* Per-sport status table */}
                {gradingStatus?.bySport && gradingStatus.bySport.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full font-mono text-xs" data-testid="table-grading-status">
                      <thead>
                        <tr className="border-b border-border text-muted-foreground">
                          <th className="text-left py-2 pr-4">League</th>
                          <th className="text-right py-2 pr-4">FINAL</th>
                          <th className="text-right py-2 pr-4">Graded</th>
                          <th className="text-right py-2 pr-4">No Prediction</th>
                          <th className="text-right py-2">Needs Grading</th>
                        </tr>
                      </thead>
                      <tbody>
                        {gradingStatus.bySport.map(row => (
                          <tr key={row.league} className="border-b border-border/50" data-testid={`row-grading-${row.league}`}>
                            <td className="py-1.5 pr-4 font-semibold">{row.league}</td>
                            <td className="py-1.5 pr-4 text-right text-muted-foreground">{row.total_final}</td>
                            <td className="py-1.5 pr-4 text-right text-green-600 dark:text-green-400">{row.graded}</td>
                            <td className="py-1.5 pr-4 text-right text-muted-foreground">{row.ungraded}</td>
                            <td className="py-1.5 text-right">
                              {parseInt(row.needs_grading) > 0
                                ? <span className="text-yellow-600 dark:text-yellow-400 font-semibold">{row.needs_grading}</span>
                                : <span className="text-muted-foreground">0</span>
                              }
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Force re-grade a specific match */}
                <div className="border border-border p-3 space-y-2">
                  <div className="font-mono text-xs text-muted-foreground">Force re-grade a specific match (deletes old grading first):</div>
                  <div className="flex gap-2">
                    <Input
                      placeholder="Match ID..."
                      value={regradeMatchId}
                      onChange={e => setRegradeMatchId(e.target.value)}
                      className="font-mono text-xs"
                      data-testid="input-regrade-match-id"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="font-mono text-xs shrink-0"
                      onClick={() => regradeMatchId && regradeMatchMutation.mutate(regradeMatchId)}
                      disabled={!regradeMatchId || regradeMatchMutation.isPending}
                      data-testid="button-regrade-match"
                    >
                      {regradeMatchMutation.isPending ? 'Re-grading...' : 'Re-grade'}
                    </Button>
                  </div>
                </div>

                {/* Ungraded matches list */}
                {ungradedMatches?.matches && ungradedMatches.matches.length > 0 && (
                  <div>
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-2">
                      UNGRADED MATCHES WITH PREDICTIONS ({ungradedMatches.matches.length})
                    </div>
                    <div className="divide-y divide-border border border-border max-h-72 overflow-y-auto">
                      {ungradedMatches.matches.map(m => (
                        <div key={m.id} className="flex items-center justify-between gap-2 px-3 py-2" data-testid={`row-ungraded-${m.id}`}>
                          <div className="min-w-0 flex-1">
                            <div className="font-mono text-xs truncate">{m.home_team} vs {m.away_team}</div>
                            <div className="font-mono text-[10px] text-muted-foreground">
                              {m.league} · {m.score_home}-{m.score_away} · Pick: {m.machine_pick} · {new Date(m.start_time).toLocaleDateString()}
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            className="font-mono text-[10px] shrink-0"
                            onClick={() => regradeMatchMutation.mutate(m.id)}
                            disabled={regradeMatchMutation.isPending}
                            data-testid={`button-grade-match-${m.id}`}
                          >
                            Grade
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {ungradedMatches?.matches?.length === 0 && (
                  <div className="font-mono text-xs text-muted-foreground text-center py-2">
                    No ungraded matches with predictions{gradingSportFilter ? ` for ${gradingSportFilter}` : ''}.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* User Power Tools */}
          {currentUserIsAdmin && (
            <div className="border border-border">
              <div className="border-b border-border px-4 py-3 flex items-center gap-2">
                <Shield className="w-4 h-4 text-muted-foreground" />
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">USER POWER TOOLS</span>
              </div>
              <div className="p-4 space-y-4">
                {!ptTargetUser ? (
                  <div className="space-y-2">
                    <div className="font-mono text-xs text-muted-foreground">Search for a user to apply power tools:</div>
                    <Input
                      placeholder="Search by username or email..."
                      value={ptSearchTerm}
                      onChange={(e) => setPtSearchTerm(e.target.value)}
                      className="font-mono"
                      data-testid="input-pt-user-search"
                    />
                    {ptSearchTerm.length >= 2 && (
                      <div className="border border-border divide-y divide-border max-h-40 overflow-y-auto">
                        {(users || []).filter(u =>
                          u.username?.toLowerCase().includes(ptSearchTerm.toLowerCase()) ||
                          u.email?.toLowerCase().includes(ptSearchTerm.toLowerCase())
                        ).slice(0, 8).map(u => (
                          <button
                            key={u.id}
                            className="w-full text-left px-3 py-2 font-mono text-sm hover-elevate"
                            onClick={() => { setPtTargetUser(u); setPtSearchTerm(""); setSelectedUserId(u.id); setStarDelta("0"); setStarReason(""); setNewUsername(""); setAchievementId(""); }}
                            data-testid={`button-pt-select-user-${u.id}`}
                          >
                            <span className="font-semibold">{u.username}</span>
                            <span className="text-muted-foreground text-xs ml-2">{u.email}</span>
                            <span className="text-muted-foreground text-xs ml-2">{u.totalStars}★</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-mono text-sm">
                        Target: <strong>{ptTargetUser.username}</strong>
                        <span className="text-muted-foreground text-xs ml-2">{ptTargetUser.totalStars}★ · {ptTargetUser.rank}</span>
                      </div>
                      <Button size="sm" variant="outline" className="font-mono" onClick={() => { setPtTargetUser(null); setSelectedUserId(null); }} data-testid="button-pt-clear-user">
                        Change User
                      </Button>
                    </div>

                    {/* Adjust Stars */}
                    <div className="space-y-2 border border-border p-3">
                      <div className="flex items-center gap-2">
                        <Star className="w-4 h-4" />
                        <Label className="font-mono font-semibold">Adjust Stars</Label>
                        <span className="text-xs text-muted-foreground font-mono ml-auto">Current: {ptTargetUser.stars ?? ptTargetUser.totalStars}★</span>
                      </div>
                      <div className="flex gap-2">
                        <Input type="number" value={starDelta} onChange={(e) => setStarDelta(e.target.value)} className="font-mono w-24" placeholder="±0" data-testid="input-pt-star-delta" />
                        <Input value={starReason} onChange={(e) => setStarReason(e.target.value)} className="font-mono flex-1" placeholder="Reason" data-testid="input-pt-star-reason" />
                      </div>
                      <Button size="sm" className="font-mono" disabled={adjustStarsMutation.isPending || !starReason.trim() || starDelta === "0"} onClick={() => selectedUserId && adjustStarsMutation.mutate({ userId: selectedUserId, delta: parseInt(starDelta), reason: starReason })} data-testid="button-pt-confirm-adjust-stars">
                        {adjustStarsMutation.isPending ? "Applying..." : "Apply Adjustment"}
                      </Button>
                    </div>

                    {/* Edit Username */}
                    <div className="space-y-2 border border-border p-3">
                      <div className="flex items-center gap-2">
                        <Pencil className="w-4 h-4" />
                        <Label className="font-mono font-semibold">Edit Username</Label>
                      </div>
                      <div className="flex gap-2">
                        <Input value={newUsername} onChange={(e) => setNewUsername(e.target.value)} className="font-mono flex-1" placeholder={ptTargetUser.username ?? ""} data-testid="input-pt-new-username" />
                        <Button size="sm" className="font-mono" disabled={updateUsernameMutation.isPending || newUsername.trim().length < 2} onClick={() => selectedUserId && updateUsernameMutation.mutate({ userId: selectedUserId, username: newUsername.trim() })} data-testid="button-pt-confirm-update-username">
                          {updateUsernameMutation.isPending ? "Saving..." : "Save"}
                        </Button>
                      </div>
                    </div>

                    {/* Grant Achievement */}
                    <div className="space-y-2 border border-border p-3">
                      <div className="flex items-center gap-2">
                        <Trophy className="w-4 h-4" />
                        <Label className="font-mono font-semibold">Grant Achievement</Label>
                      </div>
                      <div className="flex gap-2">
                        {achievements && achievements.length > 0 ? (
                          <Select value={achievementId} onValueChange={setAchievementId}>
                            <SelectTrigger className="font-mono flex-1" data-testid="select-pt-achievement-id"><SelectValue placeholder="Select achievement..." /></SelectTrigger>
                            <SelectContent>
                              {achievements.map((ach) => (
                                <SelectItem key={ach.id} value={ach.id} className="font-mono">{ach.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Input value={achievementId} onChange={(e) => setAchievementId(e.target.value)} className="font-mono flex-1" placeholder="Achievement ID" data-testid="input-pt-achievement-id" />
                        )}
                        <Button size="sm" className="font-mono" disabled={grantAchievementMutation.isPending || !achievementId.trim()} onClick={() => selectedUserId && grantAchievementMutation.mutate({ userId: selectedUserId, achId: achievementId.trim() })} data-testid="button-pt-confirm-grant-achievement">
                          {grantAchievementMutation.isPending ? "Granting..." : "Grant"}
                        </Button>
                      </div>
                    </div>

                    {/* Clear Arcade Scores */}
                    <div className="space-y-2 border border-border p-3">
                      <div className="flex items-center gap-2">
                        <Gamepad2 className="w-4 h-4" />
                        <Label className="font-mono font-semibold">Remove Arcade Scores</Label>
                      </div>
                      <Button size="sm" variant="destructive" className="font-mono" disabled={removeArcadeScoresMutation.isPending} onClick={() => selectedUserId && setArcadeConfirmUserId(selectedUserId)} data-testid="button-pt-remove-arcade">
                        <AlertTriangle className="w-3 h-3 mr-1" />{removeArcadeScoresMutation.isPending ? "Removing..." : "Clear All Arcade Scores"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="border border-border">
            <div className="border-b border-border px-4 py-3 flex items-center gap-2">
              <Shield className="w-4 h-4 text-muted-foreground" />
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">MAINTENANCE</span>
            </div>
            <div className="p-4 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <p className="font-mono text-sm font-semibold">Force-Resolve Stale Live Games</p>
                  <p className="text-xs text-muted-foreground font-mono">
                    Mark all LIVE/SCHEDULED matches older than 4h as FINAL — fixes games stuck showing as "Live"
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="font-mono shrink-0"
                  disabled={cleanupStaleMutation.isPending}
                  onClick={() => cleanupStaleMutation.mutate()}
                  data-testid="button-cleanup-stale-matches"
                >
                  {cleanupStaleMutation.isPending ? "Cleaning…" : "Clean Up"}
                </Button>
              </div>
              <div className="flex items-center justify-between gap-4 pt-2 border-t border-border">
                <div className="space-y-0.5">
                  <p className="font-mono text-sm font-semibold">Warm EPL xG Cache</p>
                  <p className="text-xs text-muted-foreground font-mono">
                    Pre-fetch xG form data from Understat for all 20 EPL teams (6h cache). Run before EPL matchdays.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="font-mono shrink-0"
                  disabled={warmupXGMutation.isPending}
                  onClick={() => warmupXGMutation.mutate()}
                  data-testid="button-warmup-xg-cache"
                >
                  {warmupXGMutation.isPending ? "Starting…" : "Warm Cache"}
                </Button>
              </div>
              <div className="flex items-center justify-between gap-4 pt-2 border-t border-border">
                <div className="space-y-0.5">
                  <p className="font-mono text-sm font-semibold">Sync AFL Matches</p>
                  <p className="text-xs text-muted-foreground font-mono">
                    Fetches the 2026 AFL season from api.squiggle.com.au and syncs all games into the database. Creates teams if missing.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="font-mono shrink-0"
                  disabled={syncAFLMutation.isPending}
                  onClick={() => syncAFLMutation.mutate()}
                  data-testid="button-sync-afl"
                >
                  {syncAFLMutation.isPending ? "Syncing…" : "Sync AFL"}
                </Button>
              </div>
              <div className="flex items-center justify-between gap-4 pt-2 border-t border-border">
                <div className="space-y-0.5">
                  <p className="font-mono text-sm font-semibold">Run ML Validation</p>
                  <p className="text-xs text-muted-foreground font-mono">
                    Recalculate ML accuracy metrics and calibration scores for all prediction models.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="font-mono shrink-0"
                  disabled={validateMLMutation.isPending}
                  onClick={() => validateMLMutation.mutate()}
                  data-testid="button-validate-ml"
                >
                  {validateMLMutation.isPending ? "Running…" : "Run Validation"}
                </Button>
              </div>
              <div className="flex items-center justify-between gap-4 pt-2 border-t border-border">
                <div className="space-y-0.5">
                  <p className="font-mono text-sm font-semibold">Run Value Bet Analysis</p>
                  <p className="text-xs text-muted-foreground font-mono">
                    Identify value bets by comparing model odds to implied bookmaker probabilities.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="font-mono shrink-0"
                  disabled={valueBetMutation.isPending}
                  onClick={() => valueBetMutation.mutate()}
                  data-testid="button-run-value-bet"
                >
                  {valueBetMutation.isPending ? "Running…" : "Run Analysis"}
                </Button>
              </div>
              <div className="pt-2 border-t border-border space-y-2">
                <div className="space-y-0.5">
                  <p className="font-mono text-sm font-semibold">Backfill Season Matches + Elo</p>
                  <p className="text-xs text-muted-foreground font-mono">
                    Syncs all completed matches for the current season (AFL/NFL/MLB), rebuilds Elo ratings from scratch, then generates team performance memories. Runs in background — check server logs.
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Select
                    value={backfillLeague}
                    onValueChange={(v) => setBackfillLeague(v as typeof backfillLeague)}
                  >
                    <SelectTrigger className="font-mono h-8 w-28" data-testid="select-backfill-league">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="AFL">AFL</SelectItem>
                      <SelectItem value="NFL">NFL</SelectItem>
                      <SelectItem value="MLB">MLB</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    size="sm"
                    variant="outline"
                    className="font-mono"
                    disabled={backfillSeasonMutation.isPending}
                    onClick={() => backfillSeasonMutation.mutate(backfillLeague)}
                    data-testid="button-backfill-season"
                  >
                    {backfillSeasonMutation.isPending ? "Starting…" : "Backfill Season"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="font-mono"
                    disabled={rebuildEloMutation.isPending}
                    onClick={() => rebuildEloMutation.mutate(backfillLeague)}
                    data-testid="button-rebuild-elo"
                  >
                    {rebuildEloMutation.isPending ? "Rebuilding…" : "Rebuild Elo Only"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="font-mono"
                    disabled={checkBackfillStatusMutation.isPending}
                    onClick={() => checkBackfillStatusMutation.mutate(backfillLeague)}
                    data-testid="button-backfill-status"
                  >
                    {checkBackfillStatusMutation.isPending ? "Checking…" : "Check Status"}
                  </Button>
                </div>
                {backfillSummary && (
                  <div className="text-xs font-mono p-2 rounded-md bg-muted space-y-0.5" data-testid="backfill-summary">
                    <p className="font-semibold">
                      {backfillSummary.sport} {backfillSummary.season} — status: <span className={backfillSummary.status === 'complete' ? 'text-green-600 dark:text-green-400' : backfillSummary.status === 'error' ? 'text-destructive' : 'text-muted-foreground'}>{backfillSummary.status}</span>
                    </p>
                    {backfillSummary.matchesSynced !== undefined && (
                      <p>Matches synced: {backfillSummary.matchesSynced} · Elo rows: {backfillSummary.eloRowsProcessed} · Memories: {backfillSummary.memoriesCreated}</p>
                    )}
                    {backfillSummary.error && <p className="text-destructive">{backfillSummary.error}</p>}
                    {backfillJobId && <p className="text-muted-foreground">Job: {backfillJobId}</p>}
                  </div>
                )}
              </div>
              <div className="pt-2 border-t border-border space-y-2">
                <div className="space-y-0.5">
                  <p className="font-mono text-sm font-semibold">NRL Player Stats Backfill</p>
                  <p className="text-xs text-muted-foreground font-mono">
                    Fetches per-player box score data (tries, assists, tackles, passes, points) from the NRL match centre for completed NRL matches that are missing player stats. Runs in background — check server logs for progress.
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-mono text-muted-foreground">Limit:</span>
                    <select
                      className="text-xs font-mono h-8 rounded-md border border-input bg-background px-2"
                      value={nrlBackfillLimit}
                      onChange={e => setNrlBackfillLimit(Number(e.target.value))}
                      data-testid="select-nrl-backfill-limit"
                    >
                      <option value={10}>10</option>
                      <option value={30}>30</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                    </select>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="font-mono"
                    disabled={nrlPlayerStatsBackfillMutation.isPending}
                    onClick={() => nrlPlayerStatsBackfillMutation.mutate({ limit: nrlBackfillLimit, dryRun: false })}
                    data-testid="button-nrl-player-stats-backfill"
                  >
                    {nrlPlayerStatsBackfillMutation.isPending ? 'Starting…' : 'Run NRL Backfill'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="font-mono"
                    disabled={nrlPlayerStatsBackfillMutation.isPending}
                    onClick={() => nrlPlayerStatsBackfillMutation.mutate({ limit: nrlBackfillLimit, dryRun: true })}
                    data-testid="button-nrl-player-stats-backfill-dry"
                  >
                    Dry Run
                  </Button>
                </div>
                {nrlBackfillResult && (
                  <div className="text-xs font-mono p-2 rounded-md bg-muted space-y-0.5" data-testid="nrl-backfill-result">
                    <p className="text-green-600 dark:text-green-400 font-semibold">Backfill running in background</p>
                    <p>Limit: {nrlBackfillResult.limit} · Dry run: {nrlBackfillResult.dryRun ? 'yes' : 'no'}</p>
                    <p className="text-muted-foreground">{nrlBackfillResult.message}</p>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-4 pt-2 border-t border-border">
                <div className="space-y-0.5">
                  <p className="font-mono text-sm font-semibold">Generate Missing Predictions</p>
                  <p className="text-xs text-muted-foreground font-mono">
                    Pulls the latest schedule from ESPN, then generates predictions for games starting within 36h (NFL/NRL: 72h, AFL: 168h). Same window as the hourly cron.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="font-mono shrink-0"
                  disabled={generateMissingMutation.isPending}
                  onClick={() => generateMissingMutation.mutate()}
                  data-testid="button-generate-missing-predictions"
                >
                  {generateMissingMutation.isPending ? "Running…" : "Run Machine"}
                </Button>
              </div>
            </div>
          </div>

          <ErrorBoundary fallback={<div className="border border-border p-4 font-mono text-xs text-destructive">Audit log failed to load.</div>}>
            <AuditLogSection />
          </ErrorBoundary>

          {currentUserIsAdmin && (
            <ErrorBoundary fallback={<div className="border border-border p-4 font-mono text-xs text-destructive">Confidence training failed to load.</div>}>
              <ConfidenceTrainingSection />
            </ErrorBoundary>
          )}

          <ErrorBoundary fallback={<div className="border border-border p-4 font-mono text-xs text-destructive">Accuracy report failed to load.</div>}>
            <AccuracyReport />
          </ErrorBoundary>
        </>}

        {/* API TAB */}
        {activeAdminTab === 'api' && <>

          {/* Section 1: System Health */}
          <div className="mb-6">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">SYSTEM HEALTH</span>
              <Button size="sm" variant="outline" className="font-mono text-xs" onClick={() => refetchHealth()} data-testid="button-refresh-health">
                <RefreshCw className="w-3 h-3 mr-1" />
                Refresh
              </Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
              <div className="border border-border p-4">
                <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">STATUS</div>
                <div className="flex items-center gap-2">
                  {apiHealth?.status === 'operational'
                    ? <CheckCircle className="w-4 h-4 text-green-500" />
                    : <AlertCircle className="w-4 h-4 text-amber-500" />}
                  <span className="font-mono text-sm font-bold" data-testid="text-api-status">
                    {apiHealth?.status ?? '—'}
                  </span>
                </div>
              </div>
              <div className="border border-border p-4">
                <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">PREDICTIONS TODAY</div>
                <div className="text-2xl font-mono font-bold" data-testid="text-api-predictions-today">
                  {apiHealth?.pipeline.predictions_today ?? '—'}
                </div>
              </div>
              <div className="border border-border p-4">
                <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">CACHE HIT RATE</div>
                <div className="text-2xl font-mono font-bold" data-testid="text-api-cache-hit">
                  {apiHealth != null ? `${apiHealth.cache.hit_rate_pct}%` : '—'}
                </div>
              </div>
              <div className="border border-border p-4">
                <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">ERRORS (24H)</div>
                <div className={`text-2xl font-mono font-bold ${(apiHealth?.errors.last_24h ?? 0) > 10 ? 'text-destructive' : ''}`} data-testid="text-api-errors-24h">
                  {apiHealth?.errors.last_24h ?? '—'}
                </div>
              </div>
            </div>

            {apiHealth && (
              <div className="border border-border p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">LAST PREDICTION AT</div>
                    <div className="font-mono text-xs">{apiHealth.pipeline.last_prediction_at ? new Date(apiHealth.pipeline.last_prediction_at).toLocaleString() : 'Never'}</div>
                  </div>
                  <div>
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">LAST SPREAD PREDICTION AT</div>
                    <div className="font-mono text-xs">{apiHealth.pipeline.last_spread_prediction_at ? new Date(apiHealth.pipeline.last_spread_prediction_at).toLocaleString() : 'Never'}</div>
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">ACTIVE SPORTS</div>
                  <div className="flex flex-wrap gap-1">
                    {apiHealth.active_sports.length > 0
                      ? apiHealth.active_sports.map(s => <Badge key={s} variant="secondary" className="font-mono text-xs uppercase">{s}</Badge>)
                      : <span className="font-mono text-xs text-muted-foreground">None active</span>}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-0.5">STALE MODE</div>
                    <div className="font-mono text-xs text-muted-foreground">When on, all API responses serve from cache only. No DB queries.</div>
                  </div>
                  <Button
                    size="sm"
                    variant={apiHealth.stale_mode ? "default" : "outline"}
                    className="font-mono text-xs"
                    onClick={() => toggleStaleMutation.mutate(!apiHealth.stale_mode)}
                    disabled={toggleStaleMutation.isPending}
                    data-testid="button-stale-mode-health"
                  >
                    {apiHealth.stale_mode ? <Wifi className="w-3 h-3 mr-1" /> : <WifiOff className="w-3 h-3 mr-1" />}
                    {apiHealth.stale_mode ? 'STALE ON' : 'STALE OFF'}
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Section 2: API Keys */}
          <div className="mb-6">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
              <span className="font-mono text-[10px] tracking-widest text-muted-foreground">API KEYS</span>
              <Button
                size="sm"
                variant="outline"
                className="font-mono text-xs"
                onClick={() => setShowCreateKeyDialog(true)}
                data-testid="button-create-key"
              >
                + Create Key
              </Button>
            </div>

            {showCreateKeyDialog && (
              <div className="border border-border p-4 mb-3 space-y-3">
                <div className="font-mono text-[10px] tracking-widest text-muted-foreground">NEW API KEY</div>
                <div className="flex flex-wrap gap-2 items-end">
                  <div className="flex-1 min-w-40">
                    <div className="font-mono text-xs text-muted-foreground mb-1">Key Name (alphanumeric + underscores, 6–40 chars)</div>
                    <Input
                      className="font-mono text-xs"
                      placeholder="MY_APP_KEY_2026"
                      value={newKeyName}
                      onChange={e => setNewKeyName(e.target.value)}
                      data-testid="input-new-key-name"
                    />
                  </div>
                  <div>
                    <div className="font-mono text-xs text-muted-foreground mb-1">Tier</div>
                    <select
                      className="font-mono text-xs border border-border bg-background px-2 py-1.5 rounded-md"
                      value={newKeyTier}
                      onChange={e => setNewKeyTier(e.target.value as 'free' | 'pro')}
                      data-testid="select-new-key-tier"
                    >
                      <option value="free">Free</option>
                      <option value="pro">Pro</option>
                    </select>
                  </div>
                  <Button
                    size="sm"
                    variant="default"
                    className="font-mono text-xs"
                    onClick={() => createKeyMutation.mutate({ key: newKeyName, tier: newKeyTier })}
                    disabled={createKeyMutation.isPending || !newKeyName}
                    data-testid="button-submit-create-key"
                  >
                    {createKeyMutation.isPending ? "Creating..." : "Create"}
                  </Button>
                  <Button size="sm" variant="ghost" className="font-mono text-xs" onClick={() => setShowCreateKeyDialog(false)}>Cancel</Button>
                </div>
              </div>
            )}

            <div className="border border-border overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="border-b border-border bg-muted/30">
                    <th className="text-left px-3 py-2 text-muted-foreground tracking-widest text-[10px]">KEY</th>
                    <th className="text-left px-3 py-2 text-muted-foreground tracking-widest text-[10px]">OWNER</th>
                    <th className="text-left px-3 py-2 text-muted-foreground tracking-widest text-[10px]">TIER</th>
                    <th className="text-left px-3 py-2 text-muted-foreground tracking-widest text-[10px]">SPORTS</th>
                    <th className="text-right px-3 py-2 text-muted-foreground tracking-widest text-[10px]">TOTAL REQ</th>
                    <th className="text-right px-3 py-2 text-muted-foreground tracking-widest text-[10px]">WINDOW LEFT</th>
                    <th className="text-left px-3 py-2 text-muted-foreground tracking-widest text-[10px]">LAST SEEN</th>
                    <th className="text-right px-3 py-2 text-muted-foreground tracking-widest text-[10px]">ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {(apiKeys ?? []).map((k) => (
                    <tr key={k.key} className="border-b border-border last:border-0" data-testid={`row-api-key-${k.key}`}>
                      <td className="px-3 py-2 font-bold">{k.key}</td>
                      <td className="px-3 py-2" data-testid={`text-owner-${k.key}`}>
                        {k.owner ? (
                          <div>
                            <p className="font-semibold">{k.owner.username}</p>
                            <p className="text-muted-foreground text-[10px]">{k.owner.email}</p>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant={k.tier === 'pro' ? 'default' : 'secondary'} className="font-mono text-[10px] uppercase">
                          {k.tier}
                        </Badge>
                      </td>
                      <td className="px-3 py-2" data-testid={`text-sports-${k.key}`}>
                        {k.allowed_sports === null || k.allowed_sports === undefined ? (
                          <span className="text-muted-foreground text-[10px]">All</span>
                        ) : k.allowed_sports.length === 0 ? (
                          <span className="text-muted-foreground text-[10px]">None</span>
                        ) : (
                          <div className="flex flex-wrap gap-0.5">
                            {k.allowed_sports.map(s => {
                              const sportColors: Record<string, string> = {
                                nba: 'bg-blue-500/20 text-blue-400 border-blue-500/40',
                                epl: 'bg-purple-500/20 text-purple-400 border-purple-500/40',
                                nfl: 'bg-green-500/20 text-green-400 border-green-500/40',
                                afl: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/40',
                                mlb: 'bg-red-500/20 text-red-400 border-red-500/40',
                                nhl: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40',
                                nrl: 'bg-orange-500/20 text-orange-400 border-orange-500/40',
                              };
                              return (
                                <Badge key={s} variant="outline" className={`font-mono text-[9px] uppercase px-1 py-0 ${sportColors[s] ?? ''}`}>
                                  {s}
                                </Badge>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">{k.total_requests.toLocaleString()}</td>
                      <td className="px-3 py-2 text-right">{k.window_remaining}</td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {k.last_seen ? new Date(k.last_seen).toLocaleString() : 'Never'}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-end gap-1">
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                size="sm"
                                variant="outline"
                                className="font-mono text-[10px] h-7 px-2"
                                data-testid={`button-edit-sports-${k.key}`}
                                disabled={updateKeySportsMutation.isPending}
                              >
                                Sports
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent align="end" className="w-56 p-3">
                              <p className="font-semibold text-xs mb-2">Allowed sports</p>
                              <p className="text-[10px] text-muted-foreground mb-2">
                                0 = Free · 1 = $19 · 2–3 = $39 · 4–7 = $59
                              </p>
                              <div className="space-y-1.5">
                                {(['nba','nfl','mlb','nhl','epl','afl','nrl'] as const).map(sport => {
                                  const current = Array.isArray(k.allowed_sports) ? k.allowed_sports : [];
                                  const checked = current.includes(sport);
                                  const cbId = `cb-sport-${k.key}-${sport}`;
                                  return (
                                    <div key={sport} className="flex items-center gap-2">
                                      <Checkbox
                                        id={cbId}
                                        checked={checked}
                                        onCheckedChange={(v) => {
                                          const next = v
                                            ? Array.from(new Set([...current, sport]))
                                            : current.filter(s => s !== sport);
                                          updateKeySportsMutation.mutate({ key: k.key, allowedSports: next });
                                        }}
                                        data-testid={`checkbox-sport-${k.key}-${sport}`}
                                      />
                                      <Label htmlFor={cbId} className="font-mono text-[10px] uppercase cursor-pointer">{sport}</Label>
                                    </div>
                                  );
                                })}
                              </div>
                              <div className="mt-3 pt-2 border-t border-border flex flex-col gap-1">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="font-mono text-[10px] h-6 justify-start"
                                  onClick={() => updateKeySportsMutation.mutate({ key: k.key, allowedSports: ['nba','nfl','mlb','nhl','epl','afl','nrl'] })}
                                  data-testid={`button-select-all-sports-${k.key}`}
                                >
                                  Select all (Pro $59)
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="font-mono text-[10px] h-6 justify-start"
                                  onClick={() => updateKeySportsMutation.mutate({ key: k.key, allowedSports: [] })}
                                  data-testid={`button-clear-sports-${k.key}`}
                                >
                                  Clear (Free)
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="font-mono text-[10px] h-6 justify-start"
                                  onClick={() => updateKeySportsMutation.mutate({ key: k.key, allowedSports: null })}
                                  data-testid={`button-unrestricted-sports-${k.key}`}
                                >
                                  Unrestricted (legacy)
                                </Button>
                              </div>
                            </PopoverContent>
                          </Popover>
                          <Button
                            size="icon"
                            variant="ghost"
                            title="Reset quota"
                            onClick={() => resetQuotaMutation.mutate(k.key)}
                            disabled={resetQuotaMutation.isPending}
                            data-testid={`button-reset-quota-${k.key}`}
                          >
                            <RotateCcw className="w-3 h-3" />
                          </Button>
                          {revokeConfirmKey === k.key ? (
                            <div className="flex items-center gap-1">
                              <span className="text-destructive text-[10px]">Sure?</span>
                              <Button size="sm" variant="destructive" className="font-mono text-[10px] h-6 px-2" onClick={() => revokeKeyMutation.mutate(k.key)} disabled={revokeKeyMutation.isPending}>
                                Yes
                              </Button>
                              <Button size="sm" variant="ghost" className="font-mono text-[10px] h-6 px-2" onClick={() => setRevokeConfirmKey(null)}>No</Button>
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="font-mono text-[10px] text-destructive"
                              onClick={() => setRevokeConfirmKey(k.key)}
                              data-testid={`button-revoke-${k.key}`}
                            >
                              Revoke
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {(apiKeys ?? []).length === 0 && (
                    <tr><td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">No API keys registered.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 3: Usage & Metrics */}
          <div className="mb-6">
            <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-3">USAGE & METRICS</div>
            {apiMetrics ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                  <div className="border border-border p-4">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-2">ENDPOINT POPULARITY</div>
                    {Object.entries(apiMetrics.endpoint_popularity).length > 0
                      ? Object.entries(apiMetrics.endpoint_popularity).sort(([,a],[,b]) => b - a).map(([ep, cnt]) => (
                          <div key={ep} className="flex items-center justify-between py-1 border-b border-border last:border-0">
                            <span className="font-mono text-xs">{ep}</span>
                            <span className="font-mono text-xs font-bold">{cnt.toLocaleString()}</span>
                          </div>
                        ))
                      : <p className="font-mono text-xs text-muted-foreground">No requests yet.</p>}
                  </div>
                  <div className="border border-border p-4">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-2">SPORT POPULARITY</div>
                    {Object.entries(apiMetrics.sport_popularity).length > 0
                      ? Object.entries(apiMetrics.sport_popularity).sort(([,a],[,b]) => b - a).map(([sp, cnt]) => (
                          <div key={sp} className="flex items-center justify-between py-1 border-b border-border last:border-0">
                            <span className="font-mono text-xs uppercase">{sp}</span>
                            <span className="font-mono text-xs font-bold">{cnt.toLocaleString()}</span>
                          </div>
                        ))
                      : <p className="font-mono text-xs text-muted-foreground">No sport data yet.</p>}
                  </div>
                  <div className="border border-border p-4">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-2">TOP KEYS BY USAGE</div>
                    {apiMetrics.top_keys_by_usage.length > 0
                      ? apiMetrics.top_keys_by_usage.map((k) => (
                          <div key={k.key} className="flex items-center justify-between py-1 border-b border-border last:border-0">
                            <div className="flex items-center gap-1">
                              <span className="font-mono text-xs truncate max-w-24">{k.key}</span>
                              <Badge variant={k.tier === 'pro' ? 'default' : 'secondary'} className="font-mono text-[9px]">{k.tier}</Badge>
                            </div>
                            <span className="font-mono text-xs font-bold">{k.requests.toLocaleString()}</span>
                          </div>
                        ))
                      : <p className="font-mono text-xs text-muted-foreground">No usage yet.</p>}
                  </div>
                </div>

                <div className="border border-border p-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground">REVENUE ESTIMATE</div>
                    <Badge variant="secondary" className="font-mono text-[9px]">ESTIMATE ONLY</Badge>
                  </div>
                  <p className="font-mono text-xs text-muted-foreground mb-3 italic">{apiMetrics.revenue_estimate.note}</p>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-0.5">PRO KEYS</div>
                      <div className="font-mono text-xl font-bold">{apiMetrics.revenue_estimate.pro_keys}</div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-0.5">FREE KEYS</div>
                      <div className="font-mono text-xl font-bold">{apiMetrics.revenue_estimate.free_keys}</div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-0.5">EST. MRR</div>
                      <div className="font-mono text-xl font-bold">${apiMetrics.revenue_estimate.estimated_mrr}</div>
                    </div>
                  </div>
                  <p className="font-mono text-[10px] text-muted-foreground mt-2">Coming soon — Stripe integration required for real billing, churn tracking, and invoice history.</p>
                </div>
              </>
            ) : (
              <p className="font-mono text-xs text-muted-foreground">Loading metrics...</p>
            )}
          </div>

          {/* Section 4: Controls */}
          <div className="mb-6">
            <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-3">CONTROLS</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Cache Invalidation */}
              <div className="border border-border p-4">
                <div className="font-mono text-xs font-bold mb-1 flex items-center gap-2">
                  <Power className="w-3 h-3" />
                  Invalidate Cache
                </div>
                <p className="font-mono text-xs text-muted-foreground mb-3">Clears all cached responses. Next requests will hit the DB fresh.</p>
                <Button
                  size="sm"
                  variant="outline"
                  className="font-mono text-xs"
                  onClick={() => {
                    if (confirm("Clear the entire v1 API cache? All next requests will hit the database directly.")) {
                      invalidateCacheMutation.mutate();
                    }
                  }}
                  disabled={invalidateCacheMutation.isPending}
                  data-testid="button-invalidate-cache"
                >
                  {invalidateCacheMutation.isPending ? "Clearing..." : "Invalidate All Cache"}
                </Button>
              </div>

              {/* Stale Mode Toggle */}
              <div className="border border-border p-4">
                <div className="font-mono text-xs font-bold mb-1 flex items-center gap-2">
                  <WifiOff className="w-3 h-3" />
                  Stale Mode
                </div>
                <p className="font-mono text-xs text-muted-foreground mb-3">When enabled, all API responses are served from cache only. No DB queries. Use during outages.</p>
                <Button
                  size="sm"
                  variant={apiHealth?.stale_mode ? "default" : "outline"}
                  className="font-mono text-xs"
                  onClick={() => toggleStaleMutation.mutate(!(apiHealth?.stale_mode ?? false))}
                  disabled={toggleStaleMutation.isPending}
                  data-testid="toggle-stale-mode"
                >
                  {apiHealth?.stale_mode ? 'Disable Stale Mode' : 'Enable Stale Mode'}
                </Button>
              </div>
            </div>

            {/* Sport Toggles */}
            <div className="border border-border p-4 mt-3">
              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-3">SPORT TOGGLES</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(apiSports ?? []).map((sport) => (
                  <div key={sport.slug} className="flex items-center justify-between gap-2 border border-border px-3 py-2">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${sport.active ? 'bg-green-500' : 'bg-muted-foreground'}`} />
                      <span className="font-mono text-xs">{sport.name}</span>
                    </div>
                    <Button
                      size="sm"
                      variant={sport.active ? "default" : "outline"}
                      className="font-mono text-[10px] h-6 px-2"
                      onClick={() => toggleSportMutation.mutate({ slug: sport.slug, active: !sport.active })}
                      disabled={toggleSportMutation.isPending}
                      data-testid={`toggle-sport-${sport.slug}`}
                    >
                      {sport.active ? 'ON' : 'OFF'}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Section 5: Error Log */}
          {apiHealth && apiHealth.errors.last_24h > 0 && (
            <div className="mb-6">
              <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-3">RECENT ERRORS (LAST 24H)</div>
              <div className="border border-border overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead>
                    <tr className="border-b border-border bg-muted/30">
                      <th className="text-left px-3 py-2 text-muted-foreground tracking-widest text-[10px]">TIME</th>
                      <th className="text-left px-3 py-2 text-muted-foreground tracking-widest text-[10px]">ENDPOINT</th>
                      <th className="text-left px-3 py-2 text-muted-foreground tracking-widest text-[10px]">SPORT</th>
                      <th className="text-left px-3 py-2 text-muted-foreground tracking-widest text-[10px]">ERROR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(apiHealth.errors.recent ?? []).slice(0, 20).map((e, i) => (
                      <tr key={i} className="border-b border-border last:border-0">
                        <td className="px-3 py-1.5 text-muted-foreground whitespace-nowrap">{new Date(e.at).toLocaleString()}</td>
                        <td className="px-3 py-1.5">{e.endpoint}</td>
                        <td className="px-3 py-1.5 uppercase">{e.sport || '—'}</td>
                        <td className="px-3 py-1.5 text-destructive truncate max-w-xs">{e.error}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Section: Ingestion Health (last 24h) */}
          <div className="mt-6">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
              <div className="flex items-center gap-2">
                <Activity className="w-3 h-3 text-muted-foreground" />
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground">INGESTION HEALTH (LAST 24H)</span>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="font-mono text-xs"
                onClick={() => refetchIngestionHealth()}
                data-testid="button-refresh-ingestion-health"
              >
                <RefreshCw className="w-3 h-3 mr-1" />
                Refresh
              </Button>
            </div>

            {ingestionHealth ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
                  <div className="border border-border p-4">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">SOURCES TRACKED</div>
                    <div className="text-2xl font-mono font-bold" data-testid="text-ingestion-sources">
                      {ingestionHealth.summary.sourcesTracked}
                    </div>
                  </div>
                  <div className="border border-border p-4">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">TOTAL RUNS</div>
                    <div className="text-2xl font-mono font-bold" data-testid="text-ingestion-total">
                      {ingestionHealth.summary.totalRuns}
                    </div>
                  </div>
                  <div className="border border-border p-4">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">FAILURES</div>
                    <div className={`text-2xl font-mono font-bold ${ingestionHealth.summary.totalFailures > 0 ? 'text-destructive' : ''}`} data-testid="text-ingestion-failures">
                      {ingestionHealth.summary.totalFailures}
                    </div>
                  </div>
                  <div className="border border-border p-4">
                    <div className="font-mono text-[10px] tracking-widest text-muted-foreground mb-1">UPDATED</div>
                    <div className="font-mono text-xs" data-testid="text-ingestion-generated-at">
                      {new Date(ingestionHealth.generatedAt).toLocaleTimeString()}
                    </div>
                  </div>
                </div>

                {ingestionHealth.sources.length === 0 ? (
                  <div className="border border-border p-4 font-mono text-xs text-muted-foreground" data-testid="text-ingestion-empty">
                    No ingestion runs recorded in the last 24h. Sources opt in via <code>recordIngestionRun</code> or <code>wrapServiceCall(..., {`{ recordRun }`})</code>.
                  </div>
                ) : (
                  <div className="border border-border overflow-x-auto">
                    <table className="w-full font-mono text-xs">
                      <thead className="bg-muted/40">
                        <tr className="text-left">
                          <th className="px-3 py-2">SOURCE</th>
                          <th className="px-3 py-2 text-right">RUNS</th>
                          <th className="px-3 py-2 text-right">SUCCESS%</th>
                          <th className="px-3 py-2 text-right">FAILS</th>
                          <th className="px-3 py-2 text-right">ROWS OUT</th>
                          <th className="px-3 py-2 text-right">AVG MS</th>
                          <th className="px-3 py-2">LAST SUCCESS</th>
                          <th className="px-3 py-2">LAST FAILURE</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {ingestionHealth.sources.map((s) => {
                          const fmt = (iso: string | null) =>
                            iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
                          const rateClass =
                            s.successRate == null ? '' :
                            s.successRate >= 95 ? 'text-green-500' :
                            s.successRate >= 80 ? 'text-amber-500' : 'text-destructive';
                          return (
                            <tr key={s.source} data-testid={`row-ingestion-${s.source}`}>
                              <td className="px-3 py-1.5 font-semibold">{s.source}</td>
                              <td className="px-3 py-1.5 text-right">{s.total}</td>
                              <td className={`px-3 py-1.5 text-right font-bold ${rateClass}`} data-testid={`text-ingestion-rate-${s.source}`}>
                                {s.successRate == null ? '—' : `${s.successRate}%`}
                              </td>
                              <td className={`px-3 py-1.5 text-right ${s.failureCount > 0 ? 'text-destructive' : ''}`}>{s.failureCount}</td>
                              <td className="px-3 py-1.5 text-right">{s.totalRowsOut ?? '—'}</td>
                              <td className="px-3 py-1.5 text-right">{s.avgDurationMs ?? '—'}</td>
                              <td className="px-3 py-1.5 text-muted-foreground">{fmt(s.lastSuccessAt)}</td>
                              <td className="px-3 py-1.5 text-destructive" title={s.lastErrorMessage ?? undefined}>
                                {fmt(s.lastFailureAt)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : (
              <div className="border border-border p-4 font-mono text-xs text-muted-foreground" data-testid="text-ingestion-loading">
                Loading ingestion health...
              </div>
            )}
          </div>

        </>}

      </div>
    </div>

    {/* Arcade Score Clear Confirmation */}
    <AlertDialog open={!!arcadeConfirmUserId} onOpenChange={(open) => { if (!open) setArcadeConfirmUserId(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="font-mono">Clear Arcade Scores?</AlertDialogTitle>
          <AlertDialogDescription className="font-mono text-sm">
            This will permanently remove ALL arcade scores for this user from the leaderboard.
            This action cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="font-mono">Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="font-mono bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={() => {
              if (arcadeConfirmUserId) {
                removeArcadeScoresMutation.mutate(arcadeConfirmUserId);
                setArcadeConfirmUserId(null);
              }
            }}
            data-testid="button-confirm-clear-arcade"
          >
            Clear Scores
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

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
            <div key={u.id} className="border border-foreground/20 p-2 flex justify-between items-start gap-2" data-testid={`row-signup-${u.id}`}>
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
    </>
  );
}

function AuditLogSection() {
  const [page, setPage] = useState(1);
  const [actionFilter, setActionFilter] = useState("");
  const [staffFilter, setStaffFilter] = useState("");

  const { data: roleHierarchyData } = useQuery<{ staff: { id: string; username: string; role: UserRole }[] }>({
    queryKey: ["/api/admin/role-hierarchy"],
  });
  const staffList = roleHierarchyData?.staff ?? [];

  const ACTION_LABELS: Record<string, string> = {
    BAN_USER: "Ban User",
    UNBAN_USER: "Unban User",
    DELETE_USER: "Delete User",
    GRANT_PREMIUM: "Grant Premium",
    REVOKE_PREMIUM: "Revoke Premium",
    TOGGLE_MODERATOR: "Toggle Mod",
    TOGGLE_ANALYST: "Toggle Analyst",
    DELETE_CHAT_MESSAGE: "Delete Chat Msg",
    GENERATE_INVITE_CODE: "Gen Invite",
    REVOKE_INVITE_CODE: "Revoke Invite",
    REDEEM_INVITE_CODE: "Redeem Invite",
    ADJUST_STARS: "Adjust Stars",
    EDIT_USERNAME: "Edit Username",
    GRANT_ACHIEVEMENT: "Grant Achievement",
    REMOVE_LEADERBOARD_ENTRIES: "Remove Leaderboard",
    CLEAR_ARCADE_SCORES: "Clear Arcade",
    CREATE_MOD_TIP: "Create Tip",
    GRADE_MOD_TIP: "Grade Tip",
    DELETE_SOCIAL_POST: "Delete Post",
  };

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

  const { data, isLoading } = useQuery<{
    entries: AuditEntry[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>({
    queryKey: ["/api/admin/audit-log", page, actionFilter, staffFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), limit: "50" });
      if (actionFilter) params.set("actionType", actionFilter);
      if (staffFilter) params.set("performedBy", staffFilter);
      const res = await apiRequest("GET", `/api/admin/audit-log?${params}`);
      if (!res.ok) throw new Error("Failed to fetch audit log");
      return res.json();
    },
  });

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleString("en-GB", {
      day: "2-digit", month: "short", year: "2-digit",
      hour: "2-digit", minute: "2-digit",
    });
  }

  const entries = data?.entries ?? [];
  const pagination = data?.pagination;

  return (
    <div className="border border-border">
      <div className="border-b border-border px-4 py-3 flex items-center justify-between gap-2 flex-wrap">
        <div className="font-mono text-sm flex items-center gap-2" data-testid="text-audit-log-title">
            <Activity className="w-4 h-4" />
            <span className="font-mono text-[10px] tracking-widest text-muted-foreground">AUDIT LOG</span>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Select
              value={staffFilter || "all"}
              onValueChange={(v) => { setStaffFilter(v === "all" ? "" : v); setPage(1); }}
            >
              <SelectTrigger className="font-mono text-xs" data-testid="select-audit-staff">
                <SelectValue placeholder="All Staff" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Staff</SelectItem>
                {staffList.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.username}{isAdminRole(s.role) ? " (Admin)" : isAnalystRole(s.role) ? " (Analyst)" : " (Mod)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={actionFilter || "all"}
              onValueChange={(v) => { setActionFilter(v === "all" ? "" : v); setPage(1); }}
            >
              <SelectTrigger className="font-mono text-xs" data-testid="select-audit-filter">
                <SelectValue placeholder="All Actions" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Actions</SelectItem>
                {Object.entries(ACTION_LABELS).map(([k, v]) => (
                  <SelectItem key={k} value={k}>{v}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      <div>
        {isLoading ? (
          <div className="font-mono text-xs text-muted-foreground px-6 py-4">Loading...</div>
        ) : entries.length === 0 ? (
          <div className="font-mono text-xs text-muted-foreground px-6 py-4">No audit log entries yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full font-mono text-xs" data-testid="table-audit-log">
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
                {entries.map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b border-border/40"
                    data-testid={`row-audit-${entry.id}`}
                  >
                    <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">
                      {formatDate(entry.createdAt)}
                    </td>
                    <td className="px-4 py-2 font-semibold whitespace-nowrap">
                      {entry.performerUsername}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <Badge variant="outline" className="font-mono text-xs no-default-hover-elevate">
                        {ACTION_LABELS[entry.actionType] ?? entry.actionType}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">
                      {entry.targetUsername ?? "—"}
                    </td>
                    <td className="px-4 py-2 text-muted-foreground max-w-xs truncate">
                      {entry.detail ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pagination && pagination.totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-border flex-wrap gap-2">
            <span className="font-mono text-xs text-muted-foreground">
              {pagination.total} entries · page {pagination.page}/{pagination.totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                className="font-mono text-xs"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                data-testid="button-audit-prev"
              >
                Prev
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="font-mono text-xs"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                data-testid="button-audit-next"
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function BiasIndicator({ value }: { value: string | null }) {
  if (value === null) return <span className="text-muted-foreground font-mono text-xs">N/A</span>;
  const v = parseFloat(value);
  if (Math.abs(v) < 0.5) return (
    <span className="flex items-center gap-1 text-green-500 font-mono text-xs">
      <Minus className="w-3 h-3" />{value}
    </span>
  );
  if (v > 0) return (
    <span className="flex items-center gap-1 text-red-500 font-mono text-xs">
      <TrendingUp className="w-3 h-3" />+{value}
    </span>
  );
  return (
    <span className="flex items-center gap-1 text-blue-500 font-mono text-xs">
      <TrendingDown className="w-3 h-3" />{value}
    </span>
  );
}

// ============ Projection Knowledge Base ============

interface ProjectionKnowledgeBase {
  leagueStats: {
    league: string;
    n: number;
    maeTotal: number;
    avgTotalBias: number;
    maeHome: number;
    maeAway: number;
  }[];
  trendStats: {
    league: string;
    recent: { n: number; mae: number; bias: number };
    prior: { n: number; mae: number; bias: number };
  }[];
  teamBiasByLeague: Record<string, {
    underPredicted: { teamId: string; teamName: string; n: number; avgTotalBias: number; avgHomeBias: number | null; avgAwayBias: number | null }[];
    overPredicted: { teamId: string; teamName: string; n: number; avgTotalBias: number; avgHomeBias: number | null; avgAwayBias: number | null }[];
  }>;
  generatedAt: string;
}

function ProjectionKnowledgeBaseSection() {
  const [expanded, setExpanded] = useState(false);
  const [selectedLeague, setSelectedLeague] = useState<string>("NBA");
  const { data, isLoading } = useQuery<ProjectionKnowledgeBase>({
    queryKey: ['/api/admin/projection-knowledge-base'],
    enabled: expanded,
  });

  const biasColor = (bias: number) => {
    if (bias < -5) return "text-blue-400";
    if (bias > 5) return "text-red-400";
    return "text-muted-foreground";
  };

  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <p className="font-mono text-xs text-muted-foreground uppercase tracking-wider">Projection Knowledge Base</p>
        <Button size="sm" variant="outline" onClick={() => setExpanded(e => !e)} data-testid="button-toggle-knowledge-base">
          {expanded ? "Collapse" : "Expand"}
        </Button>
      </div>
      {expanded && (
        isLoading ? (
          <p className="font-mono text-xs text-muted-foreground">Loading...</p>
        ) : !data ? (
          <p className="font-mono text-xs text-muted-foreground">No graded data available yet.</p>
        ) : (
          <div className="space-y-4">
            {/* League-level summary */}
            <div>
              <p className="font-mono text-xs text-muted-foreground mb-1">League MAE + Directional Bias (all graded history)</p>
              <div className="overflow-x-auto">
                <table className="font-mono text-xs w-full">
                  <thead>
                    <tr className="text-muted-foreground border-b border-border">
                      <th className="text-left py-1 pr-3">League</th>
                      <th className="text-right py-1 pr-3">Graded</th>
                      <th className="text-right py-1 pr-3">MAE Total</th>
                      <th className="text-right py-1 pr-3">MAE Home</th>
                      <th className="text-right py-1 pr-3">MAE Away</th>
                      <th className="text-right py-1">Avg Bias</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.leagueStats.map(ls => (
                      <tr key={ls.league} className="border-b border-border/50">
                        <td className="py-1 pr-3 text-foreground font-semibold">{ls.league}</td>
                        <td className="py-1 pr-3 text-right">{ls.n}</td>
                        <td className="py-1 pr-3 text-right">{ls.maeTotal.toFixed(1)}</td>
                        <td className="py-1 pr-3 text-right">{ls.maeHome.toFixed(1)}</td>
                        <td className="py-1 pr-3 text-right">{ls.maeAway.toFixed(1)}</td>
                        <td className={`py-1 text-right ${biasColor(ls.avgTotalBias)}`}>
                          {ls.avgTotalBias > 0 ? "+" : ""}{ls.avgTotalBias.toFixed(1)}
                          <span className="text-muted-foreground ml-1 text-[10px]">
                            {ls.avgTotalBias < -2 ? "(under)" : ls.avgTotalBias > 2 ? "(over)" : ""}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 30-day trend */}
            {data.trendStats.length > 0 && (
              <div>
                <p className="font-mono text-xs text-muted-foreground mb-1">30-day trend vs prior 30 days</p>
                <div className="overflow-x-auto">
                  <table className="font-mono text-xs w-full">
                    <thead>
                      <tr className="text-muted-foreground border-b border-border">
                        <th className="text-left py-1 pr-3">League</th>
                        <th className="text-right py-1 pr-3">Recent n</th>
                        <th className="text-right py-1 pr-3">MAE (recent)</th>
                        <th className="text-right py-1 pr-3">Bias (recent)</th>
                        <th className="text-right py-1 pr-3">Prior n</th>
                        <th className="text-right py-1 pr-3">MAE (prior)</th>
                        <th className="text-right py-1">Trend</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.trendStats.map(ts => {
                        const improving = ts.prior.n >= 3 && ts.recent.n >= 3 && ts.recent.mae < ts.prior.mae;
                        return (
                          <tr key={ts.league} className="border-b border-border/50">
                            <td className="py-1 pr-3 text-foreground font-semibold">{ts.league}</td>
                            <td className="py-1 pr-3 text-right">{ts.recent.n}</td>
                            <td className="py-1 pr-3 text-right">{ts.recent.n > 0 ? ts.recent.mae.toFixed(1) : "—"}</td>
                            <td className={`py-1 pr-3 text-right ${biasColor(ts.recent.bias)}`}>
                              {ts.recent.n > 0 ? `${ts.recent.bias > 0 ? "+" : ""}${ts.recent.bias.toFixed(1)}` : "—"}
                            </td>
                            <td className="py-1 pr-3 text-right">{ts.prior.n}</td>
                            <td className="py-1 pr-3 text-right">{ts.prior.n > 0 ? ts.prior.mae.toFixed(1) : "—"}</td>
                            <td className="py-1 text-right">
                              {ts.prior.n >= 3 && ts.recent.n >= 3 ? (
                                <span className={improving ? "text-green-400" : "text-red-400"}>
                                  {improving ? "IMPROVING" : "DEGRADING"}
                                </span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Per-team bias — league selector */}
            <div>
              <div className="flex items-center gap-3 mb-2 flex-wrap">
                <p className="font-mono text-xs text-muted-foreground">Team projection bias (top-5 each direction)</p>
                <Select value={selectedLeague} onValueChange={setSelectedLeague}>
                  <SelectTrigger className="w-24 h-7 text-xs font-mono" data-testid="select-knowledge-league">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["NBA","EPL","NFL","MLB","AFL","NHL","NRL"].map(lg => <SelectItem key={lg} value={lg}>{lg}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {data.teamBiasByLeague[selectedLeague] ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <p className="font-mono text-[10px] text-blue-400 mb-1 uppercase">Under-predicted (we score them too low)</p>
                    <table className="font-mono text-xs w-full">
                      <thead>
                        <tr className="text-muted-foreground border-b border-border">
                          <th className="text-left py-1 pr-2">Team</th>
                          <th className="text-right py-1 pr-2">n</th>
                          <th className="text-right py-1 pr-2">Bias</th>
                          <th className="text-right py-1">MAE</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.teamBiasByLeague[selectedLeague].underPredicted.map(t => {
                          const mae = t.avgHomeBias !== null && t.avgAwayBias !== null
                            ? ((Math.abs(t.avgHomeBias) + Math.abs(t.avgAwayBias)) / 2)
                            : Math.abs(t.avgTotalBias / 2);
                          return (
                            <tr key={t.teamId} className="border-b border-border/50">
                              <td className="py-1 pr-2 text-foreground truncate max-w-[100px]">{t.teamName}</td>
                              <td className="py-1 pr-2 text-right text-muted-foreground">{t.n}</td>
                              <td className="py-1 pr-2 text-right text-blue-400">{t.avgTotalBias.toFixed(1)}</td>
                              <td className="py-1 text-right text-muted-foreground">{mae.toFixed(1)}</td>
                            </tr>
                          );
                        })}
                        {data.teamBiasByLeague[selectedLeague].underPredicted.length === 0 && (
                          <tr><td colSpan={4} className="py-2 text-muted-foreground text-center">No data</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] text-red-400 mb-1 uppercase">Over-predicted (we score them too high)</p>
                    <table className="font-mono text-xs w-full">
                      <thead>
                        <tr className="text-muted-foreground border-b border-border">
                          <th className="text-left py-1 pr-2">Team</th>
                          <th className="text-right py-1 pr-2">n</th>
                          <th className="text-right py-1 pr-2">Bias</th>
                          <th className="text-right py-1">MAE</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.teamBiasByLeague[selectedLeague].overPredicted.map(t => {
                          const mae = t.avgHomeBias !== null && t.avgAwayBias !== null
                            ? ((Math.abs(t.avgHomeBias) + Math.abs(t.avgAwayBias)) / 2)
                            : Math.abs(t.avgTotalBias / 2);
                          return (
                            <tr key={t.teamId} className="border-b border-border/50">
                              <td className="py-1 pr-2 text-foreground truncate max-w-[100px]">{t.teamName}</td>
                              <td className="py-1 pr-2 text-right text-muted-foreground">{t.n}</td>
                              <td className="py-1 pr-2 text-right text-red-400">+{t.avgTotalBias.toFixed(1)}</td>
                              <td className="py-1 text-right text-muted-foreground">{mae.toFixed(1)}</td>
                            </tr>
                          );
                        })}
                        {data.teamBiasByLeague[selectedLeague].overPredicted.length === 0 && (
                          <tr><td colSpan={4} className="py-2 text-muted-foreground text-center">No data</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <p className="font-mono text-xs text-muted-foreground">No team bias data for {selectedLeague}</p>
              )}
            </div>

            <p className="font-mono text-[10px] text-muted-foreground">
              Generated: {new Date(data.generatedAt).toLocaleString()} — positive bias = we over-predicted total score, negative = under-predicted.
              Bias correction uses this data to adjust future projections.
            </p>
          </div>
        )
      )}
    </div>
  );
}

interface ScoreProjectionMetrics {
  trend: {
    league: string;
    dateKey: string;
    maeHome: number | null;
    maeAway: number | null;
    maeSpread: number | null;
    maeTotal: number | null;
    avgTotalBias: number | null;
    sampleCount: number;
  }[];
  topBiasTeams: {
    teamId: string;
    teamName: string;
    league: string;
    avgTotalBias: string;
    avgDirectionalBias: string;
    mae: string;
    sampleCount: number;
    windowDays: number;
  }[];
  cacheLastUpdated: string | null;
}

function ConfidenceTrainingSection() {
  const { toast } = useToast();

  const { data, isLoading, refetch } = useQuery<{
    sampleCount: number;
    isTrained: boolean;
    calibrationPoints: number;
    accuracy: number | null;
    brierScore: number | null;
    minSamplesNeeded: number;
    confidencePublic: boolean;
    winRateByBucket: Array<{ bucket: string; total: number; wins: number; winRate: number }>;
    lastRetrainDate: string | null;
  }>({ queryKey: ['/api/admin/confidence-training/stats'] });

  const toggleMutation = useMutation({
    mutationFn: async (confidencePublic: boolean) => {
      const res = await apiRequest('PATCH', '/api/admin/confidence-training/settings', { confidencePublic });
      return res.json();
    },
    onSuccess: (d) => {
      refetch();
      queryClient.invalidateQueries({ queryKey: ['/api/system/confidence-public'] });
      toast({ title: d.confidencePublic ? 'Confidence display enabled for all users' : 'Confidence display hidden from public' });
    },
    onError: () => toast({ title: 'Failed to update setting', variant: 'destructive' }),
  });

  const retrainMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/admin/confidence-training/retrain', {});
      return res.json();
    },
    onSuccess: (d) => {
      refetch();
      toast({ title: d.trained ? 'Calibration model retrained successfully' : `Insufficient samples — need ${data?.minSamplesNeeded ?? 30}+ graded` });
    },
    onError: () => toast({ title: 'Retrain failed', variant: 'destructive' }),
  });

  if (isLoading) return (
    <div className="border border-border p-6">
      <div className="font-mono text-sm text-muted-foreground">Loading confidence training stats...</div>
    </div>
  );

  if (!data) return null;

  const pctFull = Math.min((data.sampleCount / Math.max(data.minSamplesNeeded, 1)) * 100, 100);

  return (
    <div className="border border-border" data-testid="card-confidence-training">
      <div className="border-b border-border px-4 py-3 flex flex-row items-center gap-3 flex-wrap justify-between">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-muted-foreground" />
          <span className="font-mono text-[10px] tracking-widest text-muted-foreground">CONFIDENCE TRAINING SYSTEM</span>
          <Badge variant="outline" className="font-mono text-xs">SUPER ADMIN</Badge>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="sm"
            variant="outline"
            className="font-mono text-xs"
            onClick={() => retrainMutation.mutate()}
            disabled={retrainMutation.isPending}
            data-testid="button-retrain-confidence"
          >
            {retrainMutation.isPending ? 'Retraining...' : 'Retrain Now'}
          </Button>
          <Button
            size="sm"
            variant={data.confidencePublic ? 'default' : 'secondary'}
            className="font-mono text-xs"
            onClick={() => toggleMutation.mutate(!data.confidencePublic)}
            disabled={toggleMutation.isPending}
            data-testid="button-toggle-confidence-public"
          >
            {data.confidencePublic ? 'Public: ON' : 'Public: OFF'}
          </Button>
        </div>
      </div>
      <div className="p-4 space-y-4">
        <p className="font-mono text-xs text-muted-foreground">
          The v3.0-analytics model uses ELO-derived win probabilities calibrated with isotonic regression. Once 30+ graded samples are collected and accuracy is acceptable, enable public display.
        </p>

        {/* Sample collection progress */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="font-mono text-xs text-muted-foreground">SAMPLE COLLECTION</span>
            <span className="font-mono text-xs font-bold" data-testid="text-sample-count">
              {data.sampleCount} / {data.minSamplesNeeded} needed
            </span>
          </div>
          <div className="h-2 w-full bg-muted overflow-hidden">
            <div
              className={`h-full transition-all ${pctFull >= 100 ? 'bg-foreground' : 'bg-muted-foreground/50'}`}
              style={{ width: `${pctFull}%` }}
              data-testid="progress-samples"
            />
          </div>
          {data.sampleCount >= data.minSamplesNeeded && (
            <p className="font-mono text-[10px] text-muted-foreground mt-1">Sufficient samples collected — calibration can be trained.</p>
          )}
        </div>

        {/* Training status grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="border border-border p-3">
            <div className="font-mono text-[10px] text-muted-foreground mb-1">TRAINED</div>
            <div className={`font-mono text-sm font-bold ${data.isTrained ? '' : 'text-muted-foreground'}`} data-testid="text-is-trained">
              {data.isTrained ? 'YES' : 'NO'}
            </div>
            <div className="font-mono text-[10px] text-muted-foreground mt-0.5">{data.calibrationPoints} cal pts</div>
          </div>
          <div className="border border-border p-3">
            <div className="font-mono text-[10px] text-muted-foreground mb-1">ACCURACY</div>
            <div className="font-mono text-sm font-bold" data-testid="text-accuracy">
              {data.accuracy != null ? `${data.accuracy}%` : '—'}
            </div>
            <div className="font-mono text-[10px] text-muted-foreground mt-0.5">correct picks</div>
          </div>
          <div className="border border-border p-3">
            <div className="font-mono text-[10px] text-muted-foreground mb-1">BRIER SCORE</div>
            <div className="font-mono text-sm font-bold" data-testid="text-brier">
              {data.brierScore != null ? data.brierScore : '—'}
            </div>
            <div className="font-mono text-[10px] text-muted-foreground mt-0.5">lower = better</div>
          </div>
          <div className="border border-border p-3">
            <div className="font-mono text-[10px] text-muted-foreground mb-1">PUBLIC</div>
            <div className={`font-mono text-sm font-bold ${data.confidencePublic ? '' : 'text-muted-foreground'}`} data-testid="text-confidence-public">
              {data.confidencePublic ? 'ENABLED' : 'HIDDEN'}
            </div>
            <div className="font-mono text-[10px] text-muted-foreground mt-0.5">visibility</div>
          </div>
        </div>

        {/* Win-rate by bucket table */}
        {data.winRateByBucket && data.winRateByBucket.length > 0 && (
          <div>
            <div className="font-mono text-[10px] text-muted-foreground mb-2 tracking-widest">WIN RATE BY CONFIDENCE BUCKET</div>
            <div className="border border-border overflow-hidden">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="border-b border-border bg-muted/30">
                    <th className="text-left px-3 py-2 text-muted-foreground">BUCKET</th>
                    <th className="text-right px-3 py-2 text-muted-foreground">SAMPLES</th>
                    <th className="text-right px-3 py-2 text-muted-foreground">WINS</th>
                    <th className="text-right px-3 py-2 text-muted-foreground">WIN RATE</th>
                  </tr>
                </thead>
                <tbody>
                  {data.winRateByBucket.map((row) => (
                    <tr key={row.bucket} className="border-b border-border last:border-0">
                      <td className="px-3 py-2">{row.bucket}</td>
                      <td className="px-3 py-2 text-right text-muted-foreground">{row.total}</td>
                      <td className="px-3 py-2 text-right text-muted-foreground">{row.wins}</td>
                      <td className="px-3 py-2 text-right font-bold">{row.winRate.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Last retrain date */}
        {data.lastRetrainDate && (
          <div className="font-mono text-[10px] text-muted-foreground">
            Last calibration retrain: <span className="text-foreground">{new Date(data.lastRetrainDate).toLocaleString()}</span>
          </div>
        )}

        <div className="border border-border p-3 bg-muted/20">
          <p className="font-mono text-[10px] text-muted-foreground">
            <span className="font-bold text-foreground">How it works:</span> When a prediction is generated, the analytics engine win probability (pRaw) is logged immediately. When the match is graded, the outcome (yActual) is resolved. The nightly cron (3 AM UTC) trains isotonic calibration once ≥30 graded samples exist. Enable public display once Brier Score &lt; 0.25 and Accuracy &gt; 55%.
          </p>
        </div>
      </div>
    </div>
  );
}

function ScoreProjectionSection() {
  const { data, isLoading, refetch } = useQuery<ScoreProjectionMetrics>({
    queryKey: ['/api/admin/score-projection-metrics'],
  });
  const { toast } = useToast();
  const triggerMutation = useMutation({
    mutationFn: () => apiRequest('POST', '/api/admin/trigger-score-projection-metrics'),
    onSuccess: () => {
      toast({ title: "Recomputed", description: "Score projection metrics updated." });
      refetch();
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to recompute metrics.", variant: "destructive" });
    },
  });

  if (isLoading) return (
    <div className="font-mono text-sm text-muted-foreground">Loading score projection metrics...</div>
  );

  if (!data || (data.trend.length === 0 && data.topBiasTeams.length === 0)) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <p className="font-mono text-xs text-muted-foreground uppercase tracking-wider">Score Projection Accuracy (14-day trend)</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => triggerMutation.mutate()}
            disabled={triggerMutation.isPending}
            data-testid="button-refresh-score-metrics-empty"
          >
            {triggerMutation.isPending ? "Computing..." : "Refresh Now"}
          </Button>
        </div>
        <p className="font-mono text-xs text-muted-foreground">No data yet — runs nightly once graded predictions exist. Use Refresh Now to compute manually.</p>
      </div>
    );
  }

  // Group trend by league
  const leagueGroups = data.trend.reduce((acc, row) => {
    if (!acc[row.league]) acc[row.league] = [];
    acc[row.league].push(row);
    return acc;
  }, {} as Record<string, typeof data.trend>);

  // Group top bias teams by league
  const biasGroups = data.topBiasTeams.reduce((acc, row) => {
    if (!acc[row.league]) acc[row.league] = [];
    acc[row.league].push(row);
    return acc;
  }, {} as Record<string, typeof data.topBiasTeams>);

  const allLeagues = Array.from(new Set([...Object.keys(leagueGroups), ...Object.keys(biasGroups)])).sort();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <p className="font-mono text-xs text-muted-foreground uppercase tracking-wider">Score Projection Accuracy (14-day trend)</p>
        <div className="flex items-center gap-3">
          {data.cacheLastUpdated && (
            <span className="font-mono text-xs text-muted-foreground">
              Cache: {new Date(data.cacheLastUpdated).toLocaleDateString()}
            </span>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => triggerMutation.mutate()}
            disabled={triggerMutation.isPending}
            data-testid="button-refresh-score-metrics"
          >
            {triggerMutation.isPending ? "Computing..." : "Refresh Now"}
          </Button>
        </div>
      </div>

      {allLeagues.map(league => (
        <div key={league} className="space-y-3">
          <p className="font-mono text-xs font-semibold">{league}</p>

          {/* 14-day MAE trend table */}
          {leagueGroups[league] && leagueGroups[league].length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full font-mono text-xs" data-testid={`table-score-trend-${league}`}>
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left py-1.5 pr-3 text-muted-foreground">Date</th>
                    <th className="text-right py-1.5 pr-3 text-muted-foreground">Games</th>
                    <th className="text-right py-1.5 pr-3 text-muted-foreground">MAE Home</th>
                    <th className="text-right py-1.5 pr-3 text-muted-foreground">MAE Away</th>
                    <th className="text-right py-1.5 pr-3 text-muted-foreground">MAE Spread</th>
                    <th className="text-right py-1.5 text-muted-foreground">MAE Total</th>
                  </tr>
                </thead>
                <tbody>
                  {leagueGroups[league].slice(0, 14).map(row => (
                    <tr key={row.dateKey} className="border-b border-border/40">
                      <td className="py-1.5 pr-3">{row.dateKey}</td>
                      <td className="py-1.5 pr-3 text-right text-muted-foreground">{row.sampleCount}</td>
                      <td className="py-1.5 pr-3 text-right">{row.maeHome ?? "—"}</td>
                      <td className="py-1.5 pr-3 text-right">{row.maeAway ?? "—"}</td>
                      <td className="py-1.5 pr-3 text-right">{row.maeSpread ?? "—"}</td>
                      <td className="py-1.5 text-right">{row.maeTotal ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Top-5 bias teams for this league */}
          {biasGroups[league] && biasGroups[league].length > 0 && (
            <div>
              <p className="font-mono text-xs text-muted-foreground mb-1">Top bias teams — last 7 days (highest uncorrected bias)</p>
              <div className="overflow-x-auto">
                <table className="w-full font-mono text-xs" data-testid={`table-bias-teams-${league}`}>
                  <thead>
                    <tr className="border-b border-border">
                      <th className="text-left py-1.5 pr-3 text-muted-foreground">Team</th>
                      <th className="text-right py-1.5 pr-3 text-muted-foreground">Games</th>
                      <th className="text-right py-1.5 pr-3 text-muted-foreground">Total Bias</th>
                      <th className="text-right py-1.5 pr-3 text-muted-foreground">Dir. Bias</th>
                      <th className="text-right py-1.5 text-muted-foreground">MAE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {biasGroups[league].map(row => (
                      <tr key={row.teamId} className="border-b border-border/40">
                        <td className="py-1.5 pr-3">{row.teamName}</td>
                        <td className="py-1.5 pr-3 text-right text-muted-foreground">{row.sampleCount}</td>
                        <td className="py-1.5 pr-3 text-right"><BiasIndicator value={row.avgTotalBias} /></td>
                        <td className="py-1.5 pr-3 text-right"><BiasIndicator value={row.avgDirectionalBias} /></td>
                        <td className="py-1.5 text-right text-muted-foreground">{row.mae}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ))}
      <p className="text-xs text-muted-foreground">MAE = mean absolute error in points. Bias &gt; 0 = we over-predicted. Trend and team bias cache updated nightly at 2 AM UTC.</p>
    </div>
  );
}

function AccuracyReport() {
  const { data, isLoading, error } = useQuery<{
    leagueMAE: { league: string; n: number; maeSpread: string | null; maeTotal: string | null; avgTotalBias: string | null; stddevSpread: string | null; stddevTotal: string | null }[];
    teamBias: { teamId: string; teamName: string; league: string; n: number; avgTotalBias: string | null; avgSpreadBias: string | null }[];
    confidenceCalibration: { confidenceBucket: string; n: number; wins: number; winRate: number }[];
    ouPerformance: { total: number; wins: number; winRate: number; maeTotal: string | null; within5: number; within10: number } | null;
  }>({ queryKey: ['/api/admin/prediction-accuracy-report'] });

  if (isLoading) return (
    <div className="border border-border p-6" data-testid="card-accuracy-loading">
      <div className="font-mono text-sm text-muted-foreground">Loading accuracy report...</div>
    </div>
  );

  if (error || !data) return null;

  const hasData = (data.leagueMAE ?? []).length > 0 || (data.confidenceCalibration ?? []).length > 0;

  return (
    <div className="border border-border" data-testid="card-prediction-accuracy">
      <div className="border-b border-border px-4 py-3 flex flex-row items-center gap-3 flex-wrap justify-between">
        <div className="flex items-center gap-2">
          <BarChart2 className="w-4 h-4 text-muted-foreground" />
          <span className="font-mono text-[10px] tracking-widest text-muted-foreground">PREDICTION ACCURACY REPORT</span>
        </div>
        {!hasData && (
          <Badge variant="secondary" className="font-mono text-xs">No graded data yet</Badge>
        )}
      </div>

      <div className="p-4 space-y-6">
          {/* Per-League MAE */}
          {hasData && (<>
          {(data.leagueMAE ?? []).length > 0 && (
            <div>
              <p className="font-mono text-xs text-muted-foreground uppercase tracking-wider mb-3">Score Prediction Error by League</p>
              <div className="overflow-x-auto">
                <table className="w-full font-mono text-xs" data-testid="table-league-mae">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="text-left py-2 pr-4 text-muted-foreground">League</th>
                      <th className="text-right py-2 pr-4 text-muted-foreground">Games</th>
                      <th className="text-right py-2 pr-4 text-muted-foreground">MAE Spread</th>
                      <th className="text-right py-2 pr-4 text-muted-foreground">MAE Total</th>
                      <th className="text-right py-2 pr-4 text-muted-foreground">Total Bias</th>
                      <th className="text-right py-2 text-muted-foreground">σ Spread</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.leagueMAE ?? []).map((row) => (
                      <tr key={row.league} className="border-b border-border/50" data-testid={`row-mae-${row.league}`}>
                        <td className="py-2 pr-4 font-semibold">{row.league}</td>
                        <td className="py-2 pr-4 text-right text-muted-foreground">{row.n}</td>
                        <td className="py-2 pr-4 text-right">{row.maeSpread ?? "—"}</td>
                        <td className="py-2 pr-4 text-right">{row.maeTotal ?? "—"}</td>
                        <td className="py-2 pr-4 text-right"><BiasIndicator value={row.avgTotalBias} /></td>
                        <td className="py-2 text-right text-muted-foreground">{row.stddevSpread ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground mt-2">MAE = mean absolute error in points/goals. Bias &gt; 0 = we over-predicted totals.</p>
            </div>
          )}

          {/* Confidence Calibration */}
          {(data.confidenceCalibration ?? []).length > 0 && (
            <div>
              <p className="font-mono text-xs text-muted-foreground uppercase tracking-wider mb-3">Machine Win Rate by Confidence Bracket</p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3" data-testid="grid-confidence-calibration">
                {(data.confidenceCalibration ?? []).map((row) => (
                  <div key={row.confidenceBucket} className="border border-border p-3 space-y-1" data-testid={`card-confidence-${row.confidenceBucket}`}>
                    <div className="text-xs text-muted-foreground font-mono">{row.confidenceBucket}</div>
                    <div className="text-2xl font-bold">{row.winRate}%</div>
                    <div className="text-xs text-muted-foreground">{row.wins}/{row.n} correct</div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-2">Well-calibrated model: 60% bucket should win ~60%. Large deviations indicate over/under-confidence.</p>
            </div>
          )}

          {/* O/U Performance */}
          {data.ouPerformance && data.ouPerformance.total > 0 && (
            <div>
              <p className="font-mono text-xs text-muted-foreground uppercase tracking-wider mb-3">Over/Under Performance</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="grid-ou-performance">
                <div className="border border-border p-3">
                  <div className="text-xs text-muted-foreground">Win Rate</div>
                  <div className="text-2xl font-bold">{data.ouPerformance.winRate}%</div>
                  <div className="text-xs text-muted-foreground">{data.ouPerformance.wins}/{data.ouPerformance.total}</div>
                </div>
                <div className="border border-border p-3">
                  <div className="text-xs text-muted-foreground">MAE Total</div>
                  <div className="text-2xl font-bold">{data.ouPerformance.maeTotal ?? "—"}</div>
                  <div className="text-xs text-muted-foreground">avg pts off</div>
                </div>
                <div className="border border-border p-3">
                  <div className="text-xs text-muted-foreground">Within 5 pts</div>
                  <div className="text-2xl font-bold">{data.ouPerformance.within5}</div>
                  <div className="text-xs text-muted-foreground">of {data.ouPerformance.total}</div>
                </div>
                <div className="border border-border p-3">
                  <div className="text-xs text-muted-foreground">Within 10 pts</div>
                  <div className="text-2xl font-bold">{data.ouPerformance.within10}</div>
                  <div className="text-xs text-muted-foreground">of {data.ouPerformance.total}</div>
                </div>
              </div>
            </div>
          )}

          {/* Team Bias */}
          {(data.teamBias ?? []).length > 0 && (
            <div>
              <p className="font-mono text-xs text-muted-foreground uppercase tracking-wider mb-3">Team Over/Under Bias — Top 10 (home + away, ≥3 samples)</p>
              <div className="overflow-x-auto">
                <table className="w-full font-mono text-xs" data-testid="table-team-bias">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="text-left py-2 pr-4 text-muted-foreground">Team</th>
                      <th className="text-left py-2 pr-4 text-muted-foreground">League</th>
                      <th className="text-right py-2 pr-4 text-muted-foreground">Games</th>
                      <th className="text-right py-2 pr-4 text-muted-foreground">Total Bias</th>
                      <th className="text-right py-2 text-muted-foreground">Spread Bias</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.teamBias ?? []).map((row) => (
                      <tr key={row.teamId} className="border-b border-border/50">
                        <td className="py-2 pr-4">{row.teamName}</td>
                        <td className="py-2 pr-4 text-muted-foreground">{row.league}</td>
                        <td className="py-2 pr-4 text-right text-muted-foreground">{row.n}</td>
                        <td className="py-2 pr-4 text-right"><BiasIndicator value={row.avgTotalBias} /></td>
                        <td className="py-2 text-right"><BiasIndicator value={row.avgSpreadBias} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground mt-2">Positive total bias = we over-predict scoring. Positive spread bias = we over-predict this team's winning margin. v1.5 bias correction targets these.</p>
            </div>
          )}

          </>)}

          {/* Score Projection Accuracy — 14-day trend + cached bias */}
          <div className="border-t border-border pt-4">
            <ScoreProjectionSection />
          </div>

          {/* Projection Knowledge Base — full graded-history analysis */}
          <ProjectionKnowledgeBaseSection />

          {!hasData && (
            <p className="font-mono text-sm text-muted-foreground text-center py-4">
              No graded spread predictions yet. Bias correction will activate once ≥3 games are graded per team.
            </p>
          )}
      </div>
    </div>
  );
}
