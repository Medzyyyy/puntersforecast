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
import CompetitionModal from "@/components/CompetitionModal";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { AuthModalProvider } from "@/contexts/AuthModalContext";
import { useState, useEffect } from "react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { initializeAnalytics, trackPageView } from "@/lib/analytics";

import Home from "@/pages/Home";
import Signup from "@/pages/Signup";
import ForgotPassword from "@/pages/ForgotPassword";
import ResetPassword from "@/pages/ResetPassword";
import Leaderboards from "@/pages/Leaderboards";
import VictoryLog from "@/pages/VictoryLog";
import MonthlyCompetition from "@/pages/MonthlyCompetition";
import Challenges from "@/pages/Challenges";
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
import BettingLab from "@/pages/BettingLab";
import TeamDetail from "@/pages/TeamDetail";
import Admin from "@/pages/Admin";
import Maintenance from "@/pages/Maintenance";
import NotFound from "@/pages/not-found";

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
  
  // Hidden pages - no header, no navigation
  const isHiddenFeed = location === "/m7k9p2x8q4n6w3j5";
  const isBettingLab = location === "/betting-lab-9k7m4x2p8q6n3j5r1v0c8z";

  if (isHiddenFeed) {
    return <MachineFeed />;
  }

  if (isBettingLab) {
    return <BettingLab />;
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Header onMenuClick={() => setMenuOpen(true)} />
      
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-64 p-0 flex flex-col">
          <div className="flex-1 overflow-y-auto py-6">
            <NavigationMenu onNavigate={() => setMenuOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <main className="flex-1">
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/signup" component={Signup} />
          <Route path="/forgot-password" component={ForgotPassword} />
          <Route path="/reset-password/:token" component={ResetPassword} />
          <Route path="/leaderboards" component={Leaderboards} />
          <Route path="/victory-log" component={VictoryLog} />
          <Route path="/monthly-competition" component={MonthlyCompetition} />
          <Route path="/challenges" component={Challenges} />
          <Route path="/completed" component={Completed} />
          <Route path="/completed/:id" component={CompletedDetail} />
          <Route path="/profile/:id" component={Profile} />
          <Route path="/achievements" component={Achievements} />
          <Route path="/messages" component={Messages} />
          <Route path="/messages/:threadId" component={DMThread} />
          <Route path="/settings" component={Settings} />
          <Route path="/match-chat/:matchId" component={MatchChat} />
          <Route path="/privacy" component={Privacy} />
          <Route path="/terms" component={Terms} />
          <Route path="/analytics" component={Analytics} />
          <Route path="/analytics/team/:teamId" component={TeamDetail} />
          <Route path="/admin" component={Admin} />
          <Route component={NotFound} />
        </Switch>
      </main>
      
      <CookieBanner />
      <LoginModal />
      <CompetitionModal />
    </div>
  );
}

function App() {
  // Initialize Google Analytics on app mount
  useEffect(() => {
    initializeAnalytics();
  }, []);

  // Maintenance mode: Block access until December 1st, 2025
  const isUnderMaintenance = () => {
    const now = new Date();
    const launchDate = new Date('2025-12-01T00:00:00-05:00'); // December 1st, 2025 at midnight ET
    return now < launchDate;
  };

  if (isUnderMaintenance()) {
    return (
      <ThemeProvider>
        <Maintenance />
      </ThemeProvider>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthModalProvider>
          <TooltipProvider>
            <Toaster />
            <Router />
          </TooltipProvider>
        </AuthModalProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
