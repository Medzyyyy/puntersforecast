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
import { ExternalLink, Download, Trash2, Copy, Share2, Smartphone } from "lucide-react";
import { usePWAInstall } from "@/hooks/usePWAInstall";
import { SiX, SiWhatsapp, SiFacebook } from "react-icons/si";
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

  const { data: userData } = useQuery<UserWithPreferences>({
    queryKey: ['/api/auth/user'],
  });

  const { data: referralData } = useQuery<{
    referralCode: string;
    stats: { pending: number; completed: number; total: number };
    shareUrl: string;
  }>({
    queryKey: ['/api/referrals/me'],
    enabled: !!userData,
  });

  const copyReferralCode = () => {
    if (referralData?.referralCode) {
      navigator.clipboard.writeText(referralData.referralCode);
      toast({
        title: "Copied!",
        description: "Referral code copied to clipboard",
      });
    }
  };

  const copyShareLink = () => {
    if (referralData?.shareUrl) {
      navigator.clipboard.writeText(referralData.shareUrl);
      toast({
        title: "Copied!",
        description: "Share link copied to clipboard",
      });
    }
  };

  const shareMessage = referralData?.referralCode
    ? `Join me on PuntersForecast and we both get a bonus star! Use code: ${referralData.referralCode} - Free sports predictions with real cash prizes launching April 1: ${referralData.shareUrl}`
    : '';

  const shareToTwitter = () => {
    window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareMessage)}`, '_blank');
  };

  const shareToWhatsApp = () => {
    window.open(`https://wa.me/?text=${encodeURIComponent(shareMessage)}`, '_blank');
  };

  const shareToFacebook = () => {
    window.open(`https://www.facebook.com/sharer/sharer.php?quote=${encodeURIComponent(shareMessage)}&u=${encodeURIComponent(referralData?.shareUrl || '')}`, '_blank');
  };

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
  const { canInstall, isInstalled, promptInstall } = usePWAInstall();

  const handleInstall = async () => {
    const accepted = await promptInstall();
    if (accepted) {
      toast({
        title: "App installed!",
        description: "PuntersForecast has been added to your home screen.",
      });
    }
  };

  return (
    <div className="container mx-auto py-8 px-4 max-w-2xl">
      <h1 className="text-3xl font-mono font-bold mb-6" data-testid="text-page-title">
        Settings
      </h1>

      <div className="space-y-6">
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

            {(canInstall || isInstalled) && (
              <>
                <Separator />
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="font-mono flex items-center gap-2">
                      <Smartphone className="h-4 w-4" />
                      Install App
                    </Label>
                    <div className="text-sm text-muted-foreground">
                      {isInstalled
                        ? "PuntersForecast is installed on this device"
                        : "Add PuntersForecast to your home screen"}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleInstall}
                    disabled={isInstalled}
                    className="font-mono shrink-0"
                    data-testid="button-install-pwa"
                  >
                    {isInstalled ? "Installed" : "Install"}
                  </Button>
                </div>
              </>
            )}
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
            <CardTitle className="font-mono">Referral Program</CardTitle>
            <CardDescription>Invite friends and earn bonus stars</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label className="font-mono">Your Referral Code</Label>
              <div className="flex gap-2">
                <div className="flex-1 bg-muted p-3 font-mono text-lg font-bold tracking-widest text-center" data-testid="text-referral-code">
                  {referralData?.referralCode || '------'}
                </div>
                <Button 
                  size="icon" 
                  variant="outline" 
                  onClick={copyReferralCode}
                  data-testid="button-copy-referral-code"
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>
            
            <div className="space-y-2">
              <Label className="font-mono">Share Link</Label>
              <div className="flex gap-2">
                <Input 
                  value={referralData?.shareUrl || ''} 
                  readOnly 
                  className="font-mono text-xs"
                  data-testid="input-share-link"
                />
                <Button 
                  size="icon" 
                  variant="outline" 
                  onClick={copyShareLink}
                  data-testid="button-copy-share-link"
                >
                  <Share2 className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="font-mono">Share on Social</Label>
              <div className="flex gap-2">
                <Button 
                  variant="outline" 
                  size="sm"
                  onClick={shareToTwitter}
                  className="flex-1"
                  data-testid="button-share-twitter"
                >
                  <SiX className="h-4 w-4 mr-2" />
                  X/Twitter
                </Button>
                <Button 
                  variant="outline" 
                  size="sm"
                  onClick={shareToWhatsApp}
                  className="flex-1"
                  data-testid="button-share-whatsapp"
                >
                  <SiWhatsapp className="h-4 w-4 mr-2" />
                  WhatsApp
                </Button>
                <Button 
                  variant="outline" 
                  size="sm"
                  onClick={shareToFacebook}
                  className="flex-1"
                  data-testid="button-share-facebook"
                >
                  <SiFacebook className="h-4 w-4 mr-2" />
                  Facebook
                </Button>
              </div>
            </div>

            <Separator />

            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <div className="text-2xl font-mono font-bold" data-testid="text-referral-total">{referralData?.stats?.total || 0}</div>
                <div className="text-xs text-muted-foreground font-mono">Total Referrals</div>
              </div>
              <div>
                <div className="text-2xl font-mono font-bold text-amber-500" data-testid="text-referral-pending">{referralData?.stats?.pending || 0}</div>
                <div className="text-xs text-muted-foreground font-mono">Pending</div>
              </div>
              <div>
                <div className="text-2xl font-mono font-bold text-green-500" data-testid="text-referral-completed">{referralData?.stats?.completed || 0}</div>
                <div className="text-xs text-muted-foreground font-mono">Completed</div>
              </div>
            </div>

            <div className="text-xs text-muted-foreground font-mono p-3 bg-muted/50">
              <p className="font-semibold mb-1">How it works:</p>
              <ul className="list-disc list-inside space-y-1">
                <li>New user gets 1 star when they sign up with your code</li>
                <li>You get 1 star when they make 5+ predictions (after 7 days)</li>
                <li>Maximum 10 successful referrals per month</li>
              </ul>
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
