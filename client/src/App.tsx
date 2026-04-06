import { Switch, Route, useLocation } from "wouter";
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
import { ThemeProvider } from "@/contexts/ThemeContext";
import { AuthModalProvider } from "@/contexts/AuthModalContext";
import { RoleProvider } from "@/contexts/RoleContext";
import { useState, useEffect } from "react";
import { useCapacitorInstall } from "@/hooks/useCapacitorInstall";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { initializeAnalytics, trackPageView } from "@/lib/analytics";

import Home from "@/pages/Home";
import Signup from "@/pages/Signup";
import ForgotPassword from "@/pages/ForgotPassword";
import ResetPassword from "@/pages/ResetPassword";
import Leaderboards from "@/pages/Leaderboards";
import VictoryLog from "@/pages/VictoryLog";
import MonthlyCompetition from "@/pages/MonthlyCompetition";
import Completed from "@/pages/Completed";
import CompletedDetail from "@/pages/CompletedDetail";
import Profile from "@/pages/Profile";
import Achievements from "@/pages/Achievements";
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
import Admin from "@/pages/Admin";
import Moderator from "@/pages/Moderator";
import StaffDataManager from "@/pages/StaffDataManager";
import PlayerImpactEditor from "@/pages/PlayerImpactEditor";
import Analyst from "@/pages/Analyst";
import Socials from "@/pages/Socials";
import CommunityBoard from "@/pages/CommunityBoard";
import Chats from "@/pages/Chats";
import Play from "@/pages/Play";
import MatchDetail from "@/pages/MatchDetail";
import { ArcadeInviteListener } from "@/components/ArcadeInviteListener";
import NotFound from "@/pages/not-found";

function StaffOnlyRoute({ component: Component }: { component: React.ComponentType }) {
  const { user, isAdmin, isModerator, isSuperAdmin, isAnalyst } = useAuth();
  const canAccess = isAdmin || isModerator || isSuperAdmin || isAnalyst;
  if (!user) return null;
  if (!canAccess) return <NotFound />;
  return <Component />;
}

function Router() {
  const { isAuthenticated, isLoading } = useAuth();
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

  return (
    <div className="flex flex-col overflow-hidden" style={{ height: 'var(--app-height, 100dvh)' }}>
      <AnnouncementBanner />
      <Header onMenuClick={() => setMenuOpen(true)} />
      
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-64 p-0 flex flex-col">
          <div className="flex-1 overflow-y-auto py-6">
            <NavigationMenu onNavigate={() => setMenuOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <main className="flex-1 overflow-y-auto">
        <ErrorBoundary>
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/signup" component={Signup} />
          <Route path="/forgot-password" component={ForgotPassword} />
          <Route path="/reset-password/:token" component={ResetPassword} />
          <Route path="/leaderboards" component={Leaderboards} />
          <Route path="/victory-log" component={VictoryLog} />
          <Route path="/monthly-competition" component={VictoryLog} />
          <Route path="/completed" component={Completed} />
          <Route path="/completed/:id" component={CompletedDetail} />
          <Route path="/profile/:id" component={Profile} />
          <Route path="/achievements" component={Achievements} />
          <Route path="/messages" component={Messages} />
          <Route path="/messages/:threadId" component={DMThread} />
          <Route path="/settings" component={Settings} />
          <Route path="/match-chat/:matchId" component={MatchChat} />
          <Route path="/match/:matchId" component={MatchDetail} />
          <Route path="/privacy" component={Privacy} />
          <Route path="/terms" component={Terms} />
          <Route path="/analytics" component={Analytics} />
          <Route path="/analytics/team/:teamId" component={TeamDetail} />
          <Route path="/admin" component={Admin} />
          <Route path="/moderator" component={Moderator} />
          <Route path="/staff/data" component={StaffDataManager} />
          <Route path="/player-impact">{() => <StaffOnlyRoute component={PlayerImpactEditor} />}</Route>
          <Route path="/analyst" component={Analyst} />
          <Route path="/socials" component={Socials} />
          <Route path="/community-board" component={CommunityBoard} />
          <Route path="/community" component={CommunityBoard} />
          <Route path="/chats" component={Chats} />
          <Route path="/play" component={Play} />
          <Route path="/whitepaper" component={Whitepaper} />
          <Route component={NotFound} />
        </Switch>
        </ErrorBoundary>
      </main>
      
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

  // Detect country client-side (once per session) and report to server
  useEffect(() => {
    if (sessionStorage.getItem('_geo_done')) return;
    sessionStorage.setItem('_geo_done', '1');
    fetch('https://ipwho.is/', { signal: AbortSignal.timeout(5000) })
      .then(r => r.json())
      .then((data: any) => {
        const code = data?.country_code;
        if (code && /^[A-Z]{2}$/.test(code)) {
          fetch('/api/visitor/country', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ country: code }),
          }).catch(() => {});
        }
      })
      .catch(() => {});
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
