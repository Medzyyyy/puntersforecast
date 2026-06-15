import { Switch, Route, useLocation, Redirect } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/useAuth";
import { Header } from "@/components/Header";
import { NavigationMenu } from "@/components/NavigationMenu";
import { CookieBanner } from "@/components/CookieBanner";
import { LoginModal } from "@/components/LoginModal";
import { SignupModal } from "@/components/SignupModal";
import CompetitionModal from "@/components/CompetitionModal";
import AnnouncementBanner from "@/components/AnnouncementBanner";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { TrackRecordStrip } from "@/components/TrackRecordStrip";
import { BottomTabBar } from "@/components/BottomTabBar";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { AuthModalProvider } from "@/contexts/AuthModalContext";
import { RoleProvider } from "@/contexts/RoleContext";
import { useState, useEffect } from "react";
import { useCapacitorInstall } from "@/hooks/useCapacitorInstall";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { initializeAnalytics, trackPageView } from "@/lib/analytics";

import Home from "@/pages/Home";
import Landing from "@/pages/Landing";
import Machine from "@/pages/Machine";
import Signup from "@/pages/Signup";
import ForgotPassword from "@/pages/ForgotPassword";
import ResetPassword from "@/pages/ResetPassword";
import Profile from "@/pages/Profile";
import Messages from "@/pages/Messages";
import DMThread from "@/pages/DMThread";
import Settings from "@/pages/Settings";
import MatchChat from "@/pages/MatchChat";
import Privacy from "@/pages/Privacy";
import Terms from "@/pages/Terms";
import MachineFeed from "@/pages/MachineFeed";
import Analytics from "@/pages/Analytics";
import TeamDetail from "@/pages/TeamDetail";
import Whitepaper from "@/pages/Whitepaper";
import Calibration from "@/pages/Calibration";
import Developer from "@/pages/Developer";
import MyApiKey from "@/pages/MyApiKey";
import Admin from "@/pages/Admin";
import Moderator from "@/pages/Moderator";
import Subscribe from "@/pages/Subscribe";
import SubscribeSuccess from "@/pages/SubscribeSuccess";

import Results from "@/pages/Results";
import Completed from "@/pages/Completed";
import CompletedDetail from "@/pages/CompletedDetail";
import Analyst from "@/pages/Analyst";
import Compete from "@/pages/Compete";
import Community from "@/pages/Community";
import CommunityBoard from "@/pages/CommunityBoard";
import MatchDetail from "@/pages/MatchDetail";
import { ArcadeInviteListener } from "@/components/ArcadeInviteListener";
import { PremiumGuard } from "@/components/PremiumGuard";
import NotFound from "@/pages/not-found";
import VerifyEmail from "@/pages/VerifyEmail";

function StaffOnlyRoute({ component: Component }: { component: React.ComponentType }) {
  const { user, isAdmin, isModerator, isSuperAdmin, isAnalyst } = useAuth();
  const canAccess = isAdmin || isModerator || isSuperAdmin || isAnalyst;
  if (!user) return null;
  if (!canAccess) return <NotFound />;
  return <Component />;
}

function PremiumOnlyRoute({ component: Component }: { component: React.ComponentType }) {
  return (
    <PremiumGuard>
      <Component />
    </PremiumGuard>
  );
}

function EmailVerificationBanner() {
  const { user, isAuthenticated } = useAuth();
  const [dismissed, setDismissed] = useState(false);
  const [location] = useLocation();

  const hiddenPaths = ["/verify-email", "/forgot-password", "/reset-password", "/signup"];
  const isHidden = hiddenPaths.some(p => location === p || location.startsWith("/reset-password/"));

  if (!isAuthenticated || !user || user.emailVerified || dismissed || isHidden) return null;

  return (
    <div className="bg-muted/60 border-b border-border px-4 py-2 flex items-center justify-between gap-3 text-xs font-mono" data-testid="banner-verify-email">
      <span className="text-muted-foreground">
        Check your inbox to verify your email — it keeps your account secure.
      </span>
      <div className="flex items-center gap-3 shrink-0">
        <a href="/verify-email" className="text-foreground underline underline-offset-2 hover:no-underline" data-testid="link-verify-email">
          Verify now
        </a>
        <button
          onClick={() => setDismissed(true)}
          className="text-muted-foreground hover:text-foreground"
          aria-label="Dismiss"
          data-testid="button-dismiss-verify-banner"
        >
          ✕
        </button>
      </div>
    </div>
  );
}

function Router() {
  const { isAuthenticated, isLoading, user, isAdmin } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [location] = useLocation();
  const [previousLocation, setPreviousLocation] = useState(location);

  // Track page views on route change (skip initial render since initializeAnalytics handles it)
  useEffect(() => {
    if (location !== previousLocation) {
      trackPageView(location);
      setPreviousLocation(location);
    }
  }, [location, previousLocation]);

  // Set --app-height to window.innerHeight so the layout uses the true available
  // height in every context: mobile browser (URL bar excluded), Capacitor app
  // (no browser chrome at all), and desktop. Falls back to 100dvh via CSS.
  useEffect(() => {
    const setAppHeight = () => {
      document.documentElement.style.setProperty('--app-height', `${window.innerHeight}px`);
    };
    setAppHeight();
    window.addEventListener('resize', setAppHeight);
    return () => window.removeEventListener('resize', setAppHeight);
  }, []);

  // Hidden pages - no header, no navigation
  const isHiddenFeed = location === "/m7k9p2x8q4n6w3j5";

  if (isHiddenFeed) {
    return <MachineFeed />;
  }

  // Bottom tab bar adds spacing at the bottom on mobile so content doesn't get covered.
  // We pad the main scroll container instead of body so it scrolls correctly.
  return (
    <div className="flex flex-col overflow-hidden" style={{ height: 'var(--app-height, 100dvh)' }}>
      <EmailVerificationBanner />
      <AnnouncementBanner />
      <Header onMenuClick={() => setMenuOpen(true)} />
      <TrackRecordStrip />

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-64 p-0 flex flex-col">
          <div className="flex-1 overflow-y-auto py-6">
            <NavigationMenu onNavigate={() => setMenuOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <main className="flex-1 overflow-y-auto pb-14 md:pb-0">
        <ErrorBoundary>
        <Switch>
          <Route path="/">{() => !isAuthenticated && !isLoading ? <Landing /> : <Home />}</Route>
          <Route path="/slate" component={Home} />
          <Route path="/machine" component={Machine} />
          <Route path="/verify-email" component={VerifyEmail} />
          <Route path="/signup" component={Signup} />
          <Route path="/forgot-password" component={ForgotPassword} />
          <Route path="/reset-password/:token" component={ResetPassword} />

          {/* Compete shell + redirects from old routes */}
          <Route path="/compete" component={Compete} />
          <Route path="/leaderboards">{() => <Redirect to="/compete?tab=leaderboards" />}</Route>
          <Route path="/victory-log">{() => <Redirect to="/compete?tab=victory-log" />}</Route>
          <Route path="/monthly-competition">{() => <Redirect to="/compete?tab=monthly" />}</Route>
          <Route path="/achievements">{() => <Redirect to="/compete?tab=achievements" />}</Route>
          <Route path="/play">{() => <Redirect to="/compete?tab=arcade" />}</Route>

          {/* Community shell + redirects from old routes */}
          <Route path="/community" component={Community} />
          <Route path="/socials">{() => <Redirect to="/community?tab=feed" />}</Route>
          <Route path="/chats">{() => <Redirect to="/community?tab=chats" />}</Route>
          <Route path="/community-board" component={CommunityBoard} />

          {/* Track Record (model accuracy stats) and Results (completed match outcomes) */}
          <Route path="/track-record" component={Results} />
          <Route path="/results" component={Completed} />
          <Route path="/completed">{() => <Redirect to="/results" />}</Route>
          <Route path="/completed/:id" component={CompletedDetail} />

          {/* Intel / Analytics */}
          <Route path="/analytics" component={Analytics} />
          <Route path="/analytics/team/:league/:teamId">
            <PremiumOnlyRoute component={TeamDetail} />
          </Route>

          {/* Direct deep-links into Community sub-views (kept routable) */}
          <Route path="/messages">{() => <Redirect to="/community?tab=messages" />}</Route>
          <Route path="/messages/:threadId" component={DMThread} />
          <Route path="/match-chat/:matchId" component={MatchChat} />

          {/* Match Detail */}
          <Route path="/match/:matchId" component={MatchDetail} />

          {/* Account */}
          <Route path="/profile/:id" component={Profile} />
          <Route path="/settings" component={Settings} />
          <Route path="/subscribe" component={Subscribe} />
          <Route path="/subscribe/success" component={SubscribeSuccess} />

          {/* Marketing & API */}
          <Route path="/whitepaper" component={Whitepaper} />
          <Route path="/calibration" component={Calibration} />
          <Route path="/developer" component={Developer} />
          <Route path="/my-api" component={MyApiKey} />

          {/* Privacy / Terms */}
          <Route path="/privacy" component={Privacy} />
          <Route path="/terms" component={Terms} />

          {/* Staff */}
          <Route path="/admin" component={Admin} />
          <Route path="/moderator" component={Moderator} />
          <Route path="/analyst" component={Analyst} />

          <Route component={NotFound} />
        </Switch>
        </ErrorBoundary>
      </main>

      <BottomTabBar />

      <CookieBanner />
      <LoginModal />
      <ErrorBoundary fallback={<></>}>
        <SignupModal />
      </ErrorBoundary>
      <CompetitionModal />
      <ArcadeInviteListener />
    </div>
  );
}

function App() {
  // Initialize Google Analytics on app mount
  useEffect(() => {
    initializeAnalytics();
  }, []);

  // Detect Capacitor native app and record a one-time install ping
  useCapacitorInstall();

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthModalProvider>
          <RoleProvider>
            <TooltipProvider>
              <Toaster />
              <Router />
            </TooltipProvider>
          </RoleProvider>
        </AuthModalProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
