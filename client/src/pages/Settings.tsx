import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTheme } from "@/contexts/ThemeContext";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useState } from "react";
import { Link } from "wouter";
import {
  ExternalLink, Download, Trash2, Smartphone, Share,
  MoreVertical, Key, Monitor, Bell, Shield, User, ChevronDown, ChevronUp,
  Mail, CheckCircle2, CreditCard,
} from "lucide-react";
import { usePWAInstall } from "@/hooks/usePWAInstall";
import { useAuth } from "@/hooks/useAuth";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { User as UserType } from "@shared/schema";

type UserWithPreferences = UserType & {
  canChangePassword: boolean;
};

// ── Shared row components ─────────────────────────────────────────────────────

function PanelHeader({ icon: Icon, label }: { icon: React.ElementType; label: string }) {
  return (
    <div className="px-4 py-3 border-b-2 border-border bg-muted/30 flex items-center gap-2">
      <Icon className="w-3 h-3 text-muted-foreground" />
      <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground font-bold">{label}</span>
    </div>
  );
}

function SettingRow({
  htmlFor,
  label,
  description,
  children,
}: {
  htmlFor?: string;
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="px-4 py-4 flex items-center justify-between gap-6">
      <div className="min-w-0">
        <Label htmlFor={htmlFor} className="font-mono text-sm font-medium cursor-pointer">
          {label}
        </Label>
        {description && (
          <p className="font-mono text-[10px] text-muted-foreground mt-0.5 leading-relaxed">{description}</p>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

export default function Settings() {
  const { theme, setTheme } = useTheme();
  const { toast } = useToast();
  const { isPremium } = useAuth();
  const darkMode = theme === "dark";
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);

  const handleManageSubscription = async () => {
    setIsOpeningPortal(true);
    try {
      const res = await apiRequest("POST", "/api/subscribe/billing-portal");
      const data = await res.json();
      if (data?.url) {
        window.location.href = data.url;
      } else {
        throw new Error("No portal URL returned");
      }
    } catch (err: any) {
      toast({
        title: "Could not open billing portal",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
      setIsOpeningPortal(false);
    }
  };

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  const { data: userData } = useQuery<UserWithPreferences>({
    queryKey: ["/api/auth/user"],
  });

  const { data: pendingInviteData, refetch: refetchInvite } = useQuery<{
    invite: { id: string; role: string; expiresAt: string } | null;
  }>({
    queryKey: ["/api/user/pending-invite"],
    enabled: !!userData,
  });

  const redeemInviteMutation = useMutation({
    mutationFn: async (code: string) => {
      const res = await apiRequest("POST", "/api/user/redeem-invite", { code });
      return res.json();
    },
    onSuccess: (data) => {
      setInviteCodeInput("");
      refetchInvite();
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      toast({ title: "Role activated!", description: `You now have ${data.role} access.` });
    },
    onError: (e: any) => {
      toast({ title: "Invalid code", description: e?.message || "Code is invalid, expired, or already used.", variant: "destructive" });
    },
  });

  const resendVerificationMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/resend-verification");
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "Verification email sent",
        description: "Check your inbox for a 6-digit code, then enter it on the verify page.",
      });
    },
    onError: (e: any) => {
      toast({
        title: "Couldn't send email",
        description: e?.message || "Please try again in a moment.",
        variant: "destructive",
      });
    },
  });

  const updatePreferencesMutation = useMutation({
    mutationFn: async (updates: any) => apiRequest("PATCH", "/api/user/preferences", updates),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      toast({ title: "Saved", description: "Your preferences have been updated." });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update preferences. Please try again.", variant: "destructive" });
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: async (data: { currentPassword: string; newPassword: string }) =>
      apiRequest("POST", "/api/user/change-password", data),
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast({ title: "Password changed", description: "Your password has been updated successfully." });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to change password. Please check your current password.", variant: "destructive" });
    },
  });

  const deleteAccountMutation = useMutation({
    mutationFn: async () => apiRequest("DELETE", "/api/user/account"),
    onSuccess: () => {
      toast({ title: "Account deleted", description: "Your account has been permanently deleted." });
      window.location.href = "/";
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to delete account. Please try again.", variant: "destructive" });
    },
  });

  const exportDataMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/user/export-data", { method: "GET", headers: { "Content-Type": "application/json" } });
      if (!response.ok) throw new Error("Failed to export data");
      return response.json();
    },
    onSuccess: (data) => {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `puntersforecast-data-${new Date().toISOString().split("T")[0]}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast({ title: "Data exported", description: "Your data has been downloaded successfully." });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to export data. Please try again.", variant: "destructive" });
    },
  });

  const handlePasswordChange = () => {
    if (!currentPassword || !newPassword || !confirmPassword) {
      toast({ title: "Error", description: "Please fill in all password fields.", variant: "destructive" });
      return;
    }
    if (newPassword !== confirmPassword) {
      toast({ title: "Error", description: "New passwords do not match.", variant: "destructive" });
      return;
    }
    if (newPassword.length < 6) {
      toast({ title: "Error", description: "Password must be at least 6 characters.", variant: "destructive" });
      return;
    }
    changePasswordMutation.mutate({ currentPassword, newPassword });
  };

  const { canInstall, isInstalled, isIOS, isDesktop, isEdge, isChrome, promptInstall } = usePWAInstall();
  const canChangePassword = userData?.canChangePassword ?? false;
  const pendingInvite = pendingInviteData?.invite;

  const handleInstall = async () => {
    if (canInstall) {
      const accepted = await promptInstall();
      if (accepted) toast({ title: "App installed!", description: "PuntersForecast has been added to your home screen." });
    } else {
      setShowInstallGuide((prev) => !prev);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-5 space-y-3">

      {/* ── BREADCRUMB ─────────────────────────────────── */}
      <div className="flex items-center gap-2 flex-wrap mb-1">
        <span className="font-mono text-[9px] tracking-[0.3em] text-muted-foreground/50">PUNTERSFORECAST</span>
        <span className="text-muted-foreground/30 font-mono text-[9px]">·</span>
        <span className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground/50">SETTINGS</span>
      </div>

      <h1 className="font-mono font-black text-3xl leading-none" data-testid="text-page-title">
        Settings
      </h1>

      {/* ── ROLE INVITE (conditional) ──────────────────── */}
      {pendingInvite && (
        <div className="border-2 border-foreground" data-testid="role-invite-panel">
          <div className="px-4 py-3 border-b-2 border-foreground bg-foreground/5 flex items-center gap-2">
            <Key className="w-3 h-3" />
            <span className="font-mono text-[9px] tracking-[0.25em] font-bold">ROLE INVITATION PENDING</span>
          </div>
          <div className="px-4 py-4 space-y-3">
            <p className="font-mono text-xs text-muted-foreground leading-relaxed">
              You have been invited to become a <strong className="text-foreground">{pendingInvite.role}</strong>.
              Enter the code from the admin to activate it.
              Expires {new Date(pendingInvite.expiresAt).toLocaleDateString()}.
            </p>
            <div className="flex gap-2">
              <Input
                value={inviteCodeInput}
                onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                placeholder="ENTER CODE"
                className="font-mono tracking-[0.2em] uppercase"
                maxLength={8}
                data-testid="input-invite-code"
              />
              <Button
                className="font-mono shrink-0"
                disabled={redeemInviteMutation.isPending || inviteCodeInput.trim().length < 6}
                onClick={() => redeemInviteMutation.mutate(inviteCodeInput.trim())}
                data-testid="button-redeem-invite"
              >
                {redeemInviteMutation.isPending ? "Activating..." : "Activate"}
              </Button>
            </div>
            <p className="font-mono text-[10px] text-muted-foreground">Single-use code, locked to your account.</p>
          </div>
        </div>
      )}

      {/* ── SUBSCRIPTION ───────────────────────────────── */}
      <div className="border-2 border-border" data-testid="subscription-panel">
        <PanelHeader icon={CreditCard} label="SUBSCRIPTION" />
        <div className="divide-y divide-border">
          {isPremium ? (
            <>
              <SettingRow
                label="Pro Researcher"
                description="$9.99/month — full data centre access. Manage your card, view invoices, or cancel anytime via Stripe's secure billing portal."
              >
                <span
                  className="font-mono text-[9px] tracking-[0.25em] font-bold px-2 py-1 border-2 border-foreground"
                  data-testid="badge-subscription-active"
                >
                  ACTIVE
                </span>
              </SettingRow>
              <div className="px-4 py-4">
                <Button
                  className="w-full font-mono"
                  onClick={handleManageSubscription}
                  disabled={isOpeningPortal}
                  data-testid="button-manage-subscription"
                >
                  {isOpeningPortal ? "OPENING PORTAL..." : "MANAGE SUBSCRIPTION"}
                </Button>
                <p className="font-mono text-[10px] text-muted-foreground mt-2 leading-relaxed">
                  Opens Stripe's billing portal in this window. You'll be redirected back when you're done.
                </p>
              </div>
            </>
          ) : (
            <>
              <SettingRow
                label="Free Plan"
                description="Upgrade to Pro Researcher ($9.99/month) for full access to premium leagues, calibration analytics, and the complete data centre."
              >
                <span
                  className="font-mono text-[9px] tracking-[0.25em] text-muted-foreground"
                  data-testid="badge-subscription-free"
                >
                  FREE
                </span>
              </SettingRow>
              <div className="px-4 py-4">
                <Link href="/subscribe">
                  <Button className="w-full font-mono" data-testid="button-upgrade-subscription">
                    UPGRADE TO PRO RESEARCHER
                  </Button>
                </Link>
              </div>
            </>
          )}
        </div>
      </div>

      {/* ── APPEARANCE ─────────────────────────────────── */}
      <div className="border-2 border-border" data-testid="appearance-panel">
        <PanelHeader icon={Monitor} label="APPEARANCE" />
        <div className="divide-y divide-border">
          <SettingRow htmlFor="dark-mode" label="Dark Mode" description="Toggle between light and dark theme">
            <Switch
              id="dark-mode"
              checked={darkMode}
              onCheckedChange={(checked) => setTheme(checked ? "dark" : "light")}
              data-testid="switch-dark-mode"
            />
          </SettingRow>

          <SettingRow
            label="Install App"
            description={
              isInstalled
                ? "PuntersForecast is installed on this device"
                : canInstall
                ? "Add PuntersForecast to your home screen"
                : "Get the full app experience on your home screen"
            }
          >
            <Button
              size="sm"
              variant={isInstalled ? "secondary" : "default"}
              onClick={handleInstall}
              disabled={isInstalled}
              className="font-mono"
              data-testid="button-install-pwa"
            >
              {isInstalled ? (
                "Installed"
              ) : canInstall ? (
                <><Smartphone className="w-3.5 h-3.5 mr-1.5" />Install</>
              ) : (
                showInstallGuide ? <><ChevronUp className="w-3.5 h-3.5 mr-1.5" />Hide guide</> : <><ChevronDown className="w-3.5 h-3.5 mr-1.5" />How to install</>
              )}
            </Button>
          </SettingRow>

          {showInstallGuide && !isInstalled && (
            <div className="px-4 py-4 bg-muted/30 space-y-3">
              {isIOS ? (
                <>
                  <p className="font-mono text-xs font-semibold">Install on iPhone / iPad</p>
                  <ol className="space-y-2 font-mono text-xs text-muted-foreground">
                    <li className="flex items-start gap-2"><span className="font-bold text-foreground w-4 shrink-0">1.</span><span>Tap the <Share className="inline h-3.5 w-3.5 mx-0.5 text-foreground" /> Share button at the bottom of Safari</span></li>
                    <li className="flex items-start gap-2"><span className="font-bold text-foreground w-4 shrink-0">2.</span><span>Scroll down and tap <strong className="text-foreground">Add to Home Screen</strong></span></li>
                    <li className="flex items-start gap-2"><span className="font-bold text-foreground w-4 shrink-0">3.</span><span>Tap <strong className="text-foreground">Add</strong> in the top right</span></li>
                  </ol>
                  <p className="font-mono text-[10px] text-muted-foreground">Must be opened in Safari, not Chrome or another browser.</p>
                </>
              ) : isDesktop && isEdge ? (
                <>
                  <p className="font-mono text-xs font-semibold">Install on Desktop — Microsoft Edge</p>
                  <ol className="space-y-2 font-mono text-xs text-muted-foreground">
                    <li className="flex items-start gap-2"><span className="font-bold text-foreground w-4 shrink-0">1.</span><span>Look for the install icon <Download className="inline h-3.5 w-3.5 mx-0.5 text-foreground" /> in the address bar</span></li>
                    <li className="flex items-start gap-2"><span className="font-bold text-foreground w-4 shrink-0">2.</span><span>Or open the <MoreVertical className="inline h-3.5 w-3.5 mx-0.5 text-foreground" /> menu → <strong className="text-foreground">Apps</strong></span></li>
                    <li className="flex items-start gap-2"><span className="font-bold text-foreground w-4 shrink-0">3.</span><span>Click <strong className="text-foreground">Install this site as an app</strong> and confirm</span></li>
                  </ol>
                </>
              ) : isDesktop && isChrome ? (
                <>
                  <p className="font-mono text-xs font-semibold">Install on Desktop — Google Chrome</p>
                  <ol className="space-y-2 font-mono text-xs text-muted-foreground">
                    <li className="flex items-start gap-2"><span className="font-bold text-foreground w-4 shrink-0">1.</span><span>Look for the install icon <Download className="inline h-3.5 w-3.5 mx-0.5 text-foreground" /> in the address bar</span></li>
                    <li className="flex items-start gap-2"><span className="font-bold text-foreground w-4 shrink-0">2.</span><span>Or open the <MoreVertical className="inline h-3.5 w-3.5 mx-0.5 text-foreground" /> menu → <strong className="text-foreground">Install PuntersForecast</strong></span></li>
                    <li className="flex items-start gap-2"><span className="font-bold text-foreground w-4 shrink-0">3.</span><span>Click <strong className="text-foreground">Install</strong> to confirm</span></li>
                  </ol>
                </>
              ) : isDesktop ? (
                <>
                  <p className="font-mono text-xs font-semibold">Install not supported in this browser</p>
                  <p className="font-mono text-xs text-muted-foreground">Open in <strong className="text-foreground">Google Chrome</strong> or <strong className="text-foreground">Microsoft Edge</strong> to install as a desktop app.</p>
                </>
              ) : (
                <>
                  <p className="font-mono text-xs font-semibold">Install on Android</p>
                  <ol className="space-y-2 font-mono text-xs text-muted-foreground">
                    <li className="flex items-start gap-2"><span className="font-bold text-foreground w-4 shrink-0">1.</span><span>Tap the <MoreVertical className="inline h-3.5 w-3.5 mx-0.5 text-foreground" /> menu in Chrome (top-right)</span></li>
                    <li className="flex items-start gap-2"><span className="font-bold text-foreground w-4 shrink-0">2.</span><span>Tap <strong className="text-foreground">Add to Home screen</strong></span></li>
                    <li className="flex items-start gap-2"><span className="font-bold text-foreground w-4 shrink-0">3.</span><span>Tap <strong className="text-foreground">Add</strong> to confirm</span></li>
                  </ol>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── NOTIFICATIONS ──────────────────────────────── */}
      <div className="border-2 border-border" data-testid="notifications-panel">
        <PanelHeader icon={Bell} label="NOTIFICATIONS" />
        <div className="divide-y divide-border">
          <SettingRow
            htmlFor="email-notifications"
            label="Email Notifications"
            description="Receive email updates for important events"
          >
            <Switch
              id="email-notifications"
              checked={userData?.emailNotifications ?? true}
              onCheckedChange={(checked) => updatePreferencesMutation.mutate({ emailNotifications: checked })}
              data-testid="switch-email-notifications"
            />
          </SettingRow>
          <SettingRow
            htmlFor="notify-rank-up"
            label="Rank Up"
            description="Get notified when you reach a new rank"
          >
            <Switch
              id="notify-rank-up"
              checked={userData?.notifyRankUp ?? true}
              onCheckedChange={(checked) => updatePreferencesMutation.mutate({ notifyRankUp: checked })}
              data-testid="switch-notify-rank-up"
            />
          </SettingRow>
          <SettingRow
            htmlFor="notify-achievement"
            label="Achievements"
            description="Get notified when you unlock a new achievement"
          >
            <Switch
              id="notify-achievement"
              checked={userData?.notifyAchievement ?? true}
              onCheckedChange={(checked) => updatePreferencesMutation.mutate({ notifyAchievement: checked })}
              data-testid="switch-notify-achievement"
            />
          </SettingRow>
          <SettingRow
            htmlFor="notify-match-start"
            label="Match Start"
            description="Get notified 15 minutes before a match you've picked starts"
          >
            <Switch
              id="notify-match-start"
              checked={userData?.notifyMatchStart ?? true}
              onCheckedChange={(checked) => updatePreferencesMutation.mutate({ notifyMatchStart: checked })}
              data-testid="switch-notify-match-start"
            />
          </SettingRow>
          <SettingRow
            htmlFor="notify-follower-pick"
            label="Follower Picks"
            description="Get notified when someone you follow makes a pick"
          >
            <Switch
              id="notify-follower-pick"
              checked={userData?.notifyFollowerPick ?? true}
              onCheckedChange={(checked) => updatePreferencesMutation.mutate({ notifyFollowerPick: checked })}
              data-testid="switch-notify-follower-pick"
            />
          </SettingRow>
        </div>
      </div>

      {/* ── EMAIL ──────────────────────────────────────── */}
      <div className="border-2 border-border" data-testid="email-panel">
        <PanelHeader icon={Mail} label="EMAIL" />
        <div className="px-4 py-4 space-y-3">
          <div>
            <p className="font-mono text-sm font-medium" data-testid="text-account-email">
              {userData?.email ?? "—"}
            </p>
            {userData?.emailVerified ? (
              <div className="mt-1 flex items-center gap-1.5">
                <CheckCircle2 className="w-3 h-3 text-green-500" />
                <span className="font-mono text-[10px] text-muted-foreground" data-testid="text-email-verified">
                  Verified
                </span>
              </div>
            ) : (
              <p className="mt-1 font-mono text-[10px] text-muted-foreground" data-testid="text-email-unverified">
                Not verified — some features may be limited until you confirm your address.
              </p>
            )}
          </div>
          {!userData?.emailVerified && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                className="font-mono"
                onClick={() => resendVerificationMutation.mutate()}
                disabled={resendVerificationMutation.isPending}
                data-testid="button-resend-verification"
              >
                {resendVerificationMutation.isPending ? "Sending…" : "Resend verification email"}
              </Button>
              <Link href="/verify-email">
                <Button variant="ghost" size="sm" className="font-mono" data-testid="link-enter-verification-code">
                  I have a code
                </Button>
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* ── SECURITY ───────────────────────────────────── */}
      {canChangePassword && (
        <div className="border-2 border-border" data-testid="security-panel">
          <PanelHeader icon={Shield} label="SECURITY" />
          <div className="px-4 py-4 space-y-3">
            <SettingRow
              htmlFor="two-factor-toggle"
              label="Two-Factor Authentication"
              description="Require an email code each time you log in"
            >
              <Switch
                id="two-factor-toggle"
                checked={userData?.twoFactorEnabled ?? false}
                onCheckedChange={(checked) => updatePreferencesMutation.mutate({ twoFactorEnabled: checked })}
                data-testid="toggle-two-factor"
              />
            </SettingRow>
            <div className="space-y-1.5">
              <Label htmlFor="current-password" className="font-mono text-xs text-muted-foreground tracking-wider">CURRENT PASSWORD</Label>
              <Input
                id="current-password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                data-testid="input-current-password"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-password" className="font-mono text-xs text-muted-foreground tracking-wider">NEW PASSWORD</Label>
              <Input
                id="new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                data-testid="input-new-password"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-password" className="font-mono text-xs text-muted-foreground tracking-wider">CONFIRM NEW PASSWORD</Label>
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
          </div>
        </div>
      )}

      {/* ── ACCOUNT ────────────────────────────────────── */}
      <div className="border-2 border-border" data-testid="account-panel">
        <PanelHeader icon={User} label="ACCOUNT" />
        <div className="divide-y divide-border">

          {/* Download data */}
          <div className="px-4 py-4 flex items-center justify-between gap-4">
            <div>
              <p className="font-mono text-sm font-medium">Download My Data</p>
              <p className="font-mono text-[10px] text-muted-foreground mt-0.5">Export all your data as JSON (GDPR data portability)</p>
            </div>
            <Button
              onClick={() => exportDataMutation.mutate()}
              disabled={exportDataMutation.isPending}
              variant="outline"
              size="sm"
              className="font-mono shrink-0"
              data-testid="button-export-data"
            >
              <Download className="h-3.5 w-3.5 mr-1.5" />
              {exportDataMutation.isPending ? "Exporting..." : "Export"}
            </Button>
          </div>

          {/* Privacy Policy */}
          <div className="px-4 py-4 flex items-center justify-between gap-4">
            <div>
              <p className="font-mono text-sm font-medium">Privacy Policy</p>
              <p className="font-mono text-[10px] text-muted-foreground mt-0.5">How we collect and use your data</p>
            </div>
            <Link href="/privacy">
              <Button variant="outline" size="sm" className="font-mono shrink-0" data-testid="button-privacy-policy">
                <ExternalLink className="h-3.5 w-3.5 mr-1.5" />View
              </Button>
            </Link>
          </div>

          {/* Terms of Service */}
          <div className="px-4 py-4 flex items-center justify-between gap-4">
            <div>
              <p className="font-mono text-sm font-medium">Terms of Service</p>
              <p className="font-mono text-[10px] text-muted-foreground mt-0.5">Your rights and responsibilities using the platform</p>
            </div>
            <Link href="/terms">
              <Button variant="outline" size="sm" className="font-mono shrink-0" data-testid="button-terms-of-service">
                <ExternalLink className="h-3.5 w-3.5 mr-1.5" />View
              </Button>
            </Link>
          </div>

          {/* Whitepaper */}
          <div className="px-4 py-4 flex items-center justify-between gap-4">
            <div>
              <p className="font-mono text-sm font-medium">Technical Whitepaper</p>
              <p className="font-mono text-[10px] text-muted-foreground mt-0.5">How The Machine works — methodology, ML pipeline, and data</p>
            </div>
            <Link href="/whitepaper">
              <Button variant="outline" size="sm" className="font-mono shrink-0" data-testid="button-whitepaper">
                <ExternalLink className="h-3.5 w-3.5 mr-1.5" />View
              </Button>
            </Link>
          </div>

          {/* Delete account */}
          <div className="px-4 py-4 flex items-center justify-between gap-4">
            <div>
              <p className="font-mono text-sm font-medium text-destructive">Delete Account</p>
              <p className="font-mono text-[10px] text-muted-foreground mt-0.5">Permanently delete your account and all associated data</p>
            </div>
            <Button
              onClick={() => setShowDeleteDialog(true)}
              disabled={deleteAccountMutation.isPending}
              variant="destructive"
              size="sm"
              className="font-mono shrink-0"
              data-testid="button-delete-account"
            >
              <Trash2 className="h-3.5 w-3.5 mr-1.5" />Delete
            </Button>
          </div>
        </div>
      </div>

      {/* ── DELETE CONFIRM DIALOG ──────────────────────── */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-mono">Delete Account</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure? This cannot be undone. All your predictions, messages, achievements, and profile data will be permanently deleted within 30 days.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="font-mono" data-testid="button-cancel-delete">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { deleteAccountMutation.mutate(); setShowDeleteDialog(false); }}
              className="bg-destructive text-destructive-foreground font-mono"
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
