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
import { ExternalLink } from "lucide-react";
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

  const { data: userData } = useQuery<UserWithPreferences>({
    queryKey: ['/api/auth/user'],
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
            <CardTitle className="font-mono">Privacy & Data</CardTitle>
            <CardDescription>Manage your personal data and privacy</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-3">
              <div>
                <h3 className="font-mono font-semibold mb-2">Download Your Data</h3>
                <p className="text-sm text-muted-foreground mb-3">
                  Export all your data including profile, predictions, achievements, and chat messages in JSON format.
                </p>
                <Button
                  onClick={async () => {
                    try {
                      const response = await fetch('/api/auth/user/export', {
                        credentials: 'include',
                      });
                      if (!response.ok) throw new Error('Export failed');
                      
                      const blob = await response.blob();
                      const url = window.URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `puntersforecast-data-${Date.now()}.json`;
                      document.body.appendChild(a);
                      a.click();
                      window.URL.revokeObjectURL(url);
                      document.body.removeChild(a);
                      
                      toast({
                        title: "Data exported",
                        description: "Your data has been downloaded successfully.",
                      });
                    } catch (error) {
                      toast({
                        title: "Error",
                        description: "Failed to export data. Please try again.",
                        variant: "destructive",
                      });
                    }
                  }}
                  variant="outline"
                  data-testid="button-download-data"
                >
                  Download My Data
                </Button>
              </div>
              
              <Separator />
              
              <div>
                <h3 className="font-mono font-semibold mb-2 text-destructive">Delete Account</h3>
                <p className="text-sm text-muted-foreground mb-3">
                  Permanently delete your account and all associated data. This action cannot be undone.
                </p>
                <Button
                  onClick={async () => {
                    const confirmed = window.confirm(
                      "Are you sure you want to delete your account? This will permanently remove all your data including predictions, achievements, and chat history. This action cannot be undone."
                    );
                    
                    if (!confirmed) return;
                    
                    const doubleConfirm = window.confirm(
                      "This is your last chance. Type 'DELETE' and click OK to permanently delete your account."
                    );
                    
                    if (!doubleConfirm) return;
                    
                    try {
                      await apiRequest('DELETE', '/api/auth/user/delete', {});
                      toast({
                        title: "Account deleted",
                        description: "Your account has been permanently deleted.",
                      });
                      // Redirect to home page after deletion
                      setTimeout(() => {
                        window.location.href = '/';
                      }, 2000);
                    } catch (error: any) {
                      toast({
                        title: "Error",
                        description: error.message || "Failed to delete account. Please try again.",
                        variant: "destructive",
                      });
                    }
                  }}
                  variant="destructive"
                  data-testid="button-delete-account"
                >
                  Delete My Account
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-mono">Legal</CardTitle>
            <CardDescription>Review our legal policies and terms</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Link href="/privacy">
              <a className="flex items-center justify-between p-3 hover-elevate active-elevate-2 rounded-md border" data-testid="link-privacy-policy">
                <div>
                  <div className="font-mono font-semibold">Privacy Policy</div>
                  <div className="text-sm text-muted-foreground">
                    Learn how we collect and use your data
                  </div>
                </div>
                <ExternalLink className="h-4 w-4 text-muted-foreground" />
              </a>
            </Link>
            
            <Link href="/terms">
              <a className="flex items-center justify-between p-3 hover-elevate active-elevate-2 rounded-md border" data-testid="link-terms-of-service">
                <div>
                  <div className="font-mono font-semibold">Terms of Service</div>
                  <div className="text-sm text-muted-foreground">
                    Read our terms and acceptable use policy
                  </div>
                </div>
                <ExternalLink className="h-4 w-4 text-muted-foreground" />
              </a>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
