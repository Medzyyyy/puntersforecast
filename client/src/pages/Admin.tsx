import { useQuery, useMutation } from "@tanstack/react-query";
import { Shield, Search, Calendar, Crown, Ban, Trash2, X, RefreshCw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useState, useEffect } from "react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface AdminUser {
  id: string;
  replitUserId: string;
  username: string;
  email: string;
  displayName: string | null;
  isAdmin: boolean;
  subscriptionStatus: string;
  subscriptionTier: string | null;
  subscriptionExpiresAt: string | null;
  isBanned: boolean;
  bannedReason: string | null;
  createdAt: string;
  totalStars: number;
  rank: string;
}

interface SystemStats {
  totalUsers: number;
  premiumUsers: number;
  bannedUsers: number;
  totalPredictions: number;
}

export default function Admin() {
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [premiumMonths, setPremiumMonths] = useState("1");
  const [banReason, setBanReason] = useState("");
  const { toast } = useToast();
  const { user: currentUser } = useAuth();

  // Debounce search term to avoid too many API calls
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Server-side search - includes search parameter in queryKey
  const { data: usersResponse, isLoading } = useQuery<{ users: AdminUser[]; pagination: any }>({
    queryKey: ['/api/admin/users', debouncedSearch ? { search: debouncedSearch } : {}],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (debouncedSearch) {
        params.append('search', debouncedSearch);
      }
      const url = `/api/admin/users${params.toString() ? `?${params.toString()}` : ''}`;
      const response = await fetch(url, {
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Failed to fetch users');
      return response.json();
    },
  });
  
  const users = usersResponse?.users;

  const { data: stats } = useQuery<SystemStats>({
    queryKey: ['/api/admin/stats'],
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
        description: "User has been upgraded to Pro Punter",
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

  const recalculateRanksMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest('POST', '/api/admin/recalculate-ranks', {});
      return await response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] });
      toast({
        title: "Ranks Recalculated",
        description: `Successfully updated ${data.updated} user ranks based on career stars`,
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to recalculate ranks",
        variant: "destructive",
      });
    },
  });

  const unlockAllCosmeticsMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch('/api/admin/cosmetics/unlock-all', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to unlock cosmetics');
      }
      return await response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/cosmetics'] });
      toast({
        title: "Cosmetics Unlocked",
        description: "All cosmetics have been unlocked for your admin account",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to unlock cosmetics",
        variant: "destructive",
      });
    },
  });

  // Check if current user is admin
  if (!currentUser || !currentUser.isAdmin) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-7xl mx-auto">
          <Card className="max-w-md mx-auto mt-20">
            <CardHeader>
              <div className="flex items-center justify-center mb-4">
                <Shield className="w-12 h-12 text-red-500" />
              </div>
              <CardTitle className="text-center font-mono text-xl">
                ACCESS DENIED
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="font-mono text-sm text-muted-foreground text-center">
                You do not have administrative privileges to access this page.
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (isLoading) {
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
    <div className="min-h-screen bg-background p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="border-2 border-foreground rounded-none p-6 bg-background">
          <div className="flex items-center gap-4">
            <Shield className="w-8 h-8 text-red-500" />
            <div>
              <h1 className="text-3xl font-mono font-bold" data-testid="text-page-title">
                ADMIN DASHBOARD
              </h1>
              <p className="font-mono text-sm text-muted-foreground mt-1">
                User Management & System Administration
              </p>
            </div>
          </div>
        </div>

        {/* System Stats */}
        {stats && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">TOTAL USERS</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-mono font-bold" data-testid="text-total-users">
                  {stats.totalUsers}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">PRO PUNTERS</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-mono font-bold text-yellow-500" data-testid="text-premium-users">
                  {stats.premiumUsers}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">BANNED</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-mono font-bold text-red-500" data-testid="text-banned-users">
                  {stats.bannedUsers}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-muted-foreground">PREDICTIONS</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-mono font-bold" data-testid="text-total-predictions">
                  {stats.totalPredictions}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* System Maintenance */}
        <Card className="border-yellow-500/50">
          <CardHeader>
            <CardTitle className="font-mono flex items-center gap-2 text-yellow-500">
              <RefreshCw className="w-5 h-5" />
              SYSTEM MAINTENANCE
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-mono font-bold">Recalculate User Ranks</div>
                  <div className="font-mono text-sm text-muted-foreground">
                    Fixes rank/stars sync issues by recalculating all user ranks from points ledger
                  </div>
                </div>
                <Button
                  variant="outline"
                  className="font-mono hover-elevate active-elevate-2"
                  onClick={() => recalculateRanksMutation.mutate()}
                  disabled={recalculateRanksMutation.isPending}
                  data-testid="button-fix-ranks"
                >
                  <RefreshCw className={`w-4 h-4 mr-2 ${recalculateRanksMutation.isPending ? 'animate-spin' : ''}`} />
                  {recalculateRanksMutation.isPending ? "Fixing..." : "Fix Ranks"}
                </Button>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-border pt-4">
                <div className="space-y-1">
                  <div className="font-mono font-bold">Unlock All Cosmetics</div>
                  <div className="font-mono text-sm text-muted-foreground">
                    Unlock all cosmetic items for admin account (badges, titles, colors)
                  </div>
                </div>
                <Button
                  variant="outline"
                  className="font-mono hover-elevate active-elevate-2"
                  onClick={() => unlockAllCosmeticsMutation.mutate()}
                  disabled={unlockAllCosmeticsMutation.isPending}
                  data-testid="button-unlock-cosmetics"
                >
                  <Crown className="w-4 h-4 mr-2" />
                  {unlockAllCosmeticsMutation.isPending ? "Unlocking..." : "Unlock All"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Search */}
        <Card>
          <CardHeader>
            <CardTitle className="font-mono flex items-center gap-2">
              <Search className="w-5 h-5" />
              SEARCH USERS
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Input
              placeholder="Search by username, email, or display name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="font-mono"
              data-testid="input-search-users"
            />
          </CardContent>
        </Card>

        {/* User List */}
        <Card>
          <CardHeader>
            <CardTitle className="font-mono">USER LIST ({users?.length || 0})</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {users?.map((user: AdminUser) => (
                <div
                  key={user.id}
                  className="border-2 border-border rounded-none p-4 hover-elevate"
                  data-testid={`user-card-${user.id}`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex-1 space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="font-mono font-bold" data-testid={`text-username-${user.id}`}>
                          {user.username}
                        </div>
                        {user.isAdmin && (
                          <Badge className="bg-red-500 text-white font-mono" data-testid={`badge-admin-${user.id}`}>
                            ADMIN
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
                      <div className="font-mono text-sm text-muted-foreground">
                        {user.email}
                      </div>
                      <div className="font-mono text-xs text-muted-foreground">
                        {user.totalStars}★ • {user.rank} • Joined {new Date(user.createdAt).toLocaleDateString()}
                      </div>
                      {user.subscriptionExpiresAt && (
                        <div className="font-mono text-xs text-yellow-500">
                          Premium expires: {new Date(user.subscriptionExpiresAt).toLocaleDateString()}
                        </div>
                      )}
                      {user.isBanned && user.bannedReason && (
                        <div className="font-mono text-xs text-red-500">
                          Ban reason: {user.bannedReason}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {!user.isAdmin && (
                        <>
                          {!(user.subscriptionStatus === "active" && user.subscriptionTier) ? (
                            <Dialog>
                              <DialogTrigger asChild>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="font-mono hover-elevate active-elevate-2"
                                  data-testid={`button-grant-premium-${user.id}`}
                                  onClick={() => setSelectedUserId(user.id)}
                                >
                                  <Crown className="w-4 h-4 mr-1" />
                                  Grant Premium
                                </Button>
                              </DialogTrigger>
                              <DialogContent>
                                <DialogHeader>
                                  <DialogTitle className="font-mono">Grant Premium Access</DialogTitle>
                                </DialogHeader>
                                <div className="space-y-4">
                                  <div className="space-y-2">
                                    <Label htmlFor="months" className="font-mono">Duration</Label>
                                    <Select value={premiumMonths} onValueChange={setPremiumMonths}>
                                      <SelectTrigger id="months" data-testid="select-premium-months">
                                        <SelectValue />
                                      </SelectTrigger>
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
                                  <Button
                                    onClick={() => {
                                      if (selectedUserId) {
                                        grantPremiumMutation.mutate({
                                          userId: selectedUserId,
                                          months: premiumMonths === "lifetime" ? -1 : parseInt(premiumMonths),
                                        });
                                      }
                                    }}
                                    disabled={grantPremiumMutation.isPending}
                                    className="font-mono"
                                    data-testid="button-confirm-grant-premium"
                                  >
                                    {grantPremiumMutation.isPending ? "Granting..." : "Grant Premium"}
                                  </Button>
                                </DialogFooter>
                              </DialogContent>
                            </Dialog>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="font-mono hover-elevate active-elevate-2"
                              onClick={() => revokePremiumMutation.mutate(user.id)}
                              disabled={revokePremiumMutation.isPending}
                              data-testid={`button-revoke-premium-${user.id}`}
                            >
                              <X className="w-4 h-4 mr-1" />
                              Revoke Premium
                            </Button>
                          )}

                          {!user.isBanned ? (
                            <Dialog>
                              <DialogTrigger asChild>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  className="font-mono hover-elevate active-elevate-2"
                                  data-testid={`button-ban-${user.id}`}
                                  onClick={() => setSelectedUserId(user.id)}
                                >
                                  <Ban className="w-4 h-4 mr-1" />
                                  Ban User
                                </Button>
                              </DialogTrigger>
                              <DialogContent>
                                <DialogHeader>
                                  <DialogTitle className="font-mono">Ban User</DialogTitle>
                                </DialogHeader>
                                <div className="space-y-4">
                                  <div className="space-y-2">
                                    <Label htmlFor="reason" className="font-mono">Reason</Label>
                                    <Input
                                      id="reason"
                                      placeholder="Violation of terms, spam, etc."
                                      value={banReason}
                                      onChange={(e) => setBanReason(e.target.value)}
                                      className="font-mono"
                                      data-testid="input-ban-reason"
                                    />
                                  </div>
                                </div>
                                <DialogFooter>
                                  <Button
                                    onClick={() => {
                                      if (selectedUserId && banReason.trim()) {
                                        banUserMutation.mutate({
                                          userId: selectedUserId,
                                          reason: banReason,
                                        });
                                      }
                                    }}
                                    disabled={banUserMutation.isPending || !banReason.trim()}
                                    className="font-mono"
                                    variant="destructive"
                                    data-testid="button-confirm-ban"
                                  >
                                    {banUserMutation.isPending ? "Banning..." : "Ban User"}
                                  </Button>
                                </DialogFooter>
                              </DialogContent>
                            </Dialog>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="font-mono hover-elevate active-elevate-2"
                              onClick={() => unbanUserMutation.mutate(user.id)}
                              disabled={unbanUserMutation.isPending}
                              data-testid={`button-unban-${user.id}`}
                            >
                              Unban
                            </Button>
                          )}

                          <Dialog>
                            <DialogTrigger asChild>
                              <Button
                                size="sm"
                                variant="destructive"
                                className="font-mono hover-elevate active-elevate-2"
                                data-testid={`button-delete-${user.id}`}
                                onClick={() => setSelectedUserId(user.id)}
                              >
                                <Trash2 className="w-4 h-4 mr-1" />
                                Delete
                              </Button>
                            </DialogTrigger>
                            <DialogContent>
                              <DialogHeader>
                                <DialogTitle className="font-mono text-red-500">DANGER: Delete User</DialogTitle>
                              </DialogHeader>
                              <div className="space-y-4">
                                <div className="font-mono text-sm text-muted-foreground">
                                  This action is IRREVERSIBLE. All user data including picks, stars, achievements, and messages will be permanently deleted (GDPR compliance).
                                </div>
                                <div className="font-mono text-sm font-bold">
                                  User: {user.username} ({user.email})
                                </div>
                              </div>
                              <DialogFooter>
                                <Button
                                  onClick={() => {
                                    if (selectedUserId) {
                                      deleteUserMutation.mutate(selectedUserId);
                                    }
                                  }}
                                  disabled={deleteUserMutation.isPending}
                                  className="font-mono"
                                  variant="destructive"
                                  data-testid="button-confirm-delete"
                                >
                                  {deleteUserMutation.isPending ? "Deleting..." : "PERMANENTLY DELETE"}
                                </Button>
                              </DialogFooter>
                            </DialogContent>
                          </Dialog>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}

              {(!users || users.length === 0) && (
                <div className="text-center py-8 font-mono text-muted-foreground" data-testid="text-no-users">
                  No users found
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
