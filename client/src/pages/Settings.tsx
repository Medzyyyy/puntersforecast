import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTheme } from "@/contexts/ThemeContext";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useState } from "react";
import { Separator } from "@/components/ui/separator";
import { Link } from "wouter";
import { ExternalLink, Download, Trash2, Smartphone, Share, MoreVertical, Key } from "lucide-react";
import { usePWAInstall } from "@/hooks/usePWAInstall";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { User } from "@shared/schema";

type UserWithPreferences = User & {
  canChangePassword: boolean;
};

export default function Settings() {
  const { theme, setTheme } = useTheme();
  const { toast } = useToast();
  const darkMode = theme === "dark";

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState("");

  const { data: userData } = useQuery<UserWithPreferences>({
    queryKey: ['/api/auth/user'],
  });

  const { data: pendingInviteData, refetch: refetchInvite } = useQuery<{ invite: { id: string; role: string; expiresAt: string } | null }>({
    queryKey: ['/api/user/pending-invite'],
    enabled: !!userData,
  });

  const redeemInviteMutation = useMutation({
    mutationFn: async (code: string) => {
      const res = await apiRequest('POST', '/api/user/redeem-invite', { code });
      return res.json();
    },
    onSuccess: (data) => {
      setInviteCodeInput("");
      refetchInvite();
      queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
      toast({
        title: "Role activated!",
        description: `You now have ${data.role} access.`,
      });
    },
    onError: (e: any) => {
      toast({
        title: "Invalid code",
        description: e?.message || "Code is invalid, expired, or already used.",
        variant: "destructive",
      });
    },
  });

  const updatePreferencesMutation = useMutation({
    mutationFn: async (updates: any) => {
      return apiRequest('PATCH', '/api/user/preferences', updates);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
      toast({
        title: "Preferences updated",
        description: "Your preferences have been saved successfully.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to update preferences. Please try again.",
        variant: "destructive",
      });
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: async (data: { currentPassword: string; newPassword: string }) => {
      return apiRequest('POST', '/api/user/change-password', data);
    },
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast({
        title: "Password changed",
        description: "Your password has been updated successfully.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to change password. Please check your current password.",
        variant: "destructive",
      });
    },
  });

  const deleteAccountMutation = useMutation({
    mutationFn: async () => {
      return apiRequest('DELETE', '/api/user/account');
    },
    onSuccess: () => {
      toast({
        title: "Account deleted",
        description: "Your account has been permanently deleted.",
      });
      window.location.href = '/';
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to delete account. Please try again.",
        variant: "destructive",
      });
    },
  });

  const exportDataMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch('/api/user/export-data', {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (!response.ok) {
        throw new Error('Failed to export data');
      }
      return response.json();
    },
    onSuccess: (data) => {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `puntersforecast-data-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      
      toast({
        title: "Data exported",
        description: "Your data has been downloaded successfully.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to export data. Please try again.",
        variant: "destructive",
      });
    },
  });

  const handlePasswordChange = () => {
    if (!currentPassword || !newPassword || !confirmPassword) {
      toast({
        title: "Error",
        description: "Please fill in all password fields.",
        variant: "destructive",
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      toast({
        title: "Error",
        description: "New passwords do not match.",
        variant: "destructive",
      });
      return;
    }

    if (newPassword.length < 6) {
      toast({
        title: "Error",
        description: "Password must be at least 6 characters.",
        variant: "destructive",
      });
      return;
    }

    changePasswordMutation.mutate({ currentPassword, newPassword });
  };

  const canChangePassword = userData?.canChangePassword ?? false;
  const { canInstall, isInstalled, isIOS, isDesktop, isEdge, isChrome, promptInstall } = usePWAInstall();
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  const handleInstall = async () => {
    if (canInstall) {
      const accepted = await promptInstall();
      if (accepted) {
        toast({
          title: "App installed!",
          description: "PuntersForecast has been added to your home screen.",
        });
      }
    } else {
      setShowInstallGuide(prev => !prev);
    }
  };

  const pendingInvite = pendingInviteData?.invite;

  return (
    <div className="container mx-auto py-8 px-4 max-w-2xl">
      <h1 className="text-3xl font-mono font-bold mb-6" data-testid="text-page-title">
        Settings
      </h1>

      <div className="space-y-6">

        {/* Pending Role Invite */}
        {pendingInvite && (
          <Card className="border-2 border-foreground">
            <CardHeader className="pb-3">
              <CardTitle className="font-mono flex items-center gap-2">
                <Key className="w-5 h-5" />
                Role Invitation Pending
              </CardTitle>
              <CardDescription>
                You have been invited to become a <strong>{pendingInvite.role}</strong>.
                Enter the code you received from the admin to activate it.
                Expires: {new Date(pendingInvite.expiresAt).toLocaleDateString()}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2">
                <Input
                  value={inviteCodeInput}
                  onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                  placeholder="Enter your invite code"
                  className="font-mono tracking-widest uppercase"
                  maxLength={8}
                  data-testid="input-invite-code"
                />
                <Button
                  className="font-mono shrink-0"
                  disabled={redeemInviteMutation.isPending || inviteCodeInput.trim().length < 6}
                  onClick={() => redeemInviteMutation.mutate(inviteCodeInput.trim())}
                  data-testid="button-redeem-invite"
                >
                  {redeemInviteMutation.isPending ? "Activating..." : "Activate Role"}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground font-mono">
                This code is single-use and locked to your account.
              </p>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="font-mono">Appearance</CardTitle>
            <CardDescription>Customize how PuntersForecast looks</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="dark-mode" className="font-mono">
                  Dark Mode
                </Label>
                <div className="text-sm text-muted-foreground">
                  Toggle between light and dark theme
                </div>
              </div>
              <Switch
                id="dark-mode"
                checked={darkMode}
                onCheckedChange={(checked) => setTheme(checked ? "dark" : "light")}
                data-testid="switch-dark-mode"
              />
            </div>

            <>
              <Separator />
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <Label className="font-mono flex items-center gap-2">
                      <Smartphone className="h-4 w-4" />
                      Install App
                    </Label>
                    <div className="text-sm text-muted-foreground">
                      {isInstalled
                        ? "PuntersForecast is installed on this device"
                        : canInstall
                        ? "Add PuntersForecast to your home screen"
                        : "Get the full app experience on your home screen"}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={isInstalled ? "secondary" : "destructive"}
                    onClick={handleInstall}
                    disabled={isInstalled}
                    className="font-mono shrink-0"
                    data-testid="button-install-pwa"
                  >
                    {isInstalled ? "Installed" : canInstall ? "Install" : "How to Install"}
                  </Button>
                </div>

                {showInstallGuide && !isInstalled && (
                  <div className="rounded-md border p-4 space-y-3 bg-muted/40">
                    {isIOS ? (
                      <>
                        <p className="text-sm font-mono font-semibold">Install on iPhone / iPad</p>
                        <ol className="space-y-2 text-sm text-muted-foreground">
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">1.</span>
                            <span>Tap the <Share className="inline h-4 w-4 mx-0.5 text-foreground" /> Share button at the bottom of Safari</span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">2.</span>
                            <span>Scroll down and tap <strong className="text-foreground">Add to Home Screen</strong></span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">3.</span>
                            <span>Tap <strong className="text-foreground">Add</strong> in the top right</span>
                          </li>
                        </ol>
                        <p className="text-xs text-muted-foreground">Must be opened in Safari, not Chrome or another browser.</p>
                      </>
                    ) : isDesktop && isEdge ? (
                      <>
                        <p className="text-sm font-mono font-semibold">Install on Desktop — Microsoft Edge</p>
                        <ol className="space-y-2 text-sm text-muted-foreground">
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">1.</span>
                            <span>Look for the install icon <Download className="inline h-4 w-4 mx-0.5 text-foreground" /> in the address bar (right side)</span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">2.</span>
                            <span>Or open the <MoreVertical className="inline h-4 w-4 mx-0.5 text-foreground" /> menu (top-right), go to <strong className="text-foreground">Apps</strong></span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">3.</span>
                            <span>Click <strong className="text-foreground">Install this site as an app</strong> and confirm</span>
                          </li>
                        </ol>
                        <p className="text-xs text-muted-foreground">The install icon appears automatically when the app is ready to install.</p>
                      </>
                    ) : isDesktop && isChrome ? (
                      <>
                        <p className="text-sm font-mono font-semibold">Install on Desktop — Google Chrome</p>
                        <ol className="space-y-2 text-sm text-muted-foreground">
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">1.</span>
                            <span>Look for the install icon <Download className="inline h-4 w-4 mx-0.5 text-foreground" /> in the address bar (right side)</span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">2.</span>
                            <span>Or open the <MoreVertical className="inline h-4 w-4 mx-0.5 text-foreground" /> menu (top-right) and click <strong className="text-foreground">Install PuntersForecast</strong></span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">3.</span>
                            <span>Click <strong className="text-foreground">Install</strong> in the confirmation dialog</span>
                          </li>
                        </ol>
                        <p className="text-xs text-muted-foreground">The install icon appears automatically when the app is ready to install.</p>
                      </>
                    ) : isDesktop ? (
                      <>
                        <p className="text-sm font-mono font-semibold">Install on Desktop</p>
                        <ol className="space-y-2 text-sm text-muted-foreground">
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">1.</span>
                            <span>Look for the install icon <Download className="inline h-4 w-4 mx-0.5 text-foreground" /> in the address bar</span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">2.</span>
                            <span>Or check your browser's <MoreVertical className="inline h-4 w-4 mx-0.5 text-foreground" /> menu for an "Install" option</span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">3.</span>
                            <span>Click <strong className="text-foreground">Install</strong> to confirm</span>
                          </li>
                        </ol>
                        <p className="text-xs text-muted-foreground">PWA install is best supported in Chrome and Edge on desktop.</p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-mono font-semibold">Install on Android</p>
                        <ol className="space-y-2 text-sm text-muted-foreground">
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">1.</span>
                            <span>Tap the <MoreVertical className="inline h-4 w-4 mx-0.5 text-foreground" /> menu in the top-right of Chrome</span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">2.</span>
                            <span>Tap <strong className="text-foreground">Add to Home screen</strong></span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="font-mono font-bold text-foreground">3.</span>
                            <span>Tap <strong className="text-foreground">Add</strong> to confirm</span>
                          </li>
                        </ol>
                        <p className="text-xs text-muted-foreground">If the install prompt doesn't appear automatically, use the menu steps above.</p>
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          </CardContent>
        </Card>

        {canChangePassword && (
          <Card>
            <CardHeader>
              <CardTitle className="font-mono">Security</CardTitle>
              <CardDescription>Manage your account security settings</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="current-password" className="font-mono">
                  Current Password
                </Label>
                <Input
                  id="current-password"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  data-testid="input-current-password"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-password" className="font-mono">
                  New Password
                </Label>
                <Input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  data-testid="input-new-password"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm-password" className="font-mono">
                  Confirm New Password
                </Label>
                <Input
                  id="confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  data-testid="input-confirm-password"
                />
              </div>
              <Button 
                onClick={handlePasswordChange}
                disabled={changePasswordMutation.isPending}
                className="font-mono"
                data-testid="button-change-password"
              >
                {changePasswordMutation.isPending ? "Changing..." : "Change Password"}
              </Button>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="font-mono">Email Preferences</CardTitle>
            <CardDescription>Control when you receive email notifications</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="email-notifications" className="font-mono">
                  Email Notifications
                </Label>
                <div className="text-sm text-muted-foreground">
                  Receive email updates for important events
                </div>
              </div>
              <Switch
                id="email-notifications"
                checked={userData?.emailNotifications ?? true}
                onCheckedChange={(checked) => 
                  updatePreferencesMutation.mutate({ emailNotifications: checked })
                }
                data-testid="switch-email-notifications"
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-mono">Notification Preferences</CardTitle>
            <CardDescription>Choose which in-app notifications you want to receive</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="notify-rank-up" className="font-mono">
                  Rank Up Notifications
                </Label>
                <div className="text-sm text-muted-foreground">
                  Get notified when you reach a new rank
                </div>
              </div>
              <Switch
                id="notify-rank-up"
                checked={userData?.notifyRankUp ?? true}
                onCheckedChange={(checked) => 
                  updatePreferencesMutation.mutate({ notifyRankUp: checked })
                }
                data-testid="switch-notify-rank-up"
              />
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="notify-achievement" className="font-mono">
                  Achievement Notifications
                </Label>
                <div className="text-sm text-muted-foreground">
                  Get notified when you unlock achievements
                </div>
              </div>
              <Switch
                id="notify-achievement"
                checked={userData?.notifyAchievement ?? true}
                onCheckedChange={(checked) => 
                  updatePreferencesMutation.mutate({ notifyAchievement: checked })
                }
                data-testid="switch-notify-achievement"
              />
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="notify-match-start" className="font-mono">
                  Match Start Notifications
                </Label>
                <div className="text-sm text-muted-foreground">
                  Get notified 15 minutes before a match starts
                </div>
              </div>
              <Switch
                id="notify-match-start"
                checked={userData?.notifyMatchStart ?? true}
                onCheckedChange={(checked) => 
                  updatePreferencesMutation.mutate({ notifyMatchStart: checked })
                }
                data-testid="switch-notify-match-start"
              />
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="notify-follower-pick" className="font-mono">
                  Follower Pick Notifications
                </Label>
                <div className="text-sm text-muted-foreground">
                  Get notified when someone you follow makes a pick
                </div>
              </div>
              <Switch
                id="notify-follower-pick"
                checked={userData?.notifyFollowerPick ?? true}
                onCheckedChange={(checked) => 
                  updatePreferencesMutation.mutate({ notifyFollowerPick: checked })
                }
                data-testid="switch-notify-follower-pick"
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-mono">Privacy & Legal</CardTitle>
            <CardDescription>View our privacy policy and terms of service</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Link href="/privacy">
              <Button 
                variant="outline" 
                className="w-full justify-between font-mono"
                data-testid="button-privacy-policy"
              >
                Privacy Policy
                <ExternalLink className="h-4 w-4" />
              </Button>
            </Link>
            <Link href="/terms">
              <Button 
                variant="outline" 
                className="w-full justify-between font-mono"
                data-testid="button-terms-of-service"
              >
                Terms of Service
                <ExternalLink className="h-4 w-4" />
              </Button>
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-mono">Data & Privacy</CardTitle>
            <CardDescription>Manage your personal data and account</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Button
                onClick={() => exportDataMutation.mutate()}
                disabled={exportDataMutation.isPending}
                variant="outline"
                className="w-full justify-between font-mono"
                data-testid="button-export-data"
              >
                <span className="flex items-center gap-2">
                  <Download className="h-4 w-4" />
                  Download My Data
                </span>
                {exportDataMutation.isPending && "..."}
              </Button>
              <p className="text-xs text-muted-foreground mt-2">
                Export all your personal data in JSON format (GDPR data portability)
              </p>
            </div>
            
            <Separator />
            
            <div>
              <Button
                onClick={() => setShowDeleteDialog(true)}
                disabled={deleteAccountMutation.isPending}
                variant="destructive"
                className="w-full justify-between font-mono"
                data-testid="button-delete-account"
              >
                <span className="flex items-center gap-2">
                  <Trash2 className="h-4 w-4" />
                  Delete Account
                </span>
              </Button>
              <p className="text-xs text-muted-foreground mt-2">
                Permanently delete your account and all associated data
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-mono">Delete Account</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete your account? This action cannot be undone. All your data including predictions, messages, achievements, and profile information will be permanently deleted within 30 days.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="font-mono" data-testid="button-cancel-delete">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                deleteAccountMutation.mutate();
                setShowDeleteDialog(false);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 font-mono"
              data-testid="button-confirm-delete"
            >
              Delete Permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}
