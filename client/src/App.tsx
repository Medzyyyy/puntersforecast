import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/useAuth";
import { Header } from "@/components/Header";
import { NavigationMenu } from "@/components/NavigationMenu";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { useState } from "react";
import { Sheet, SheetContent } from "@/components/ui/sheet";

import Landing from "@/pages/Landing";
import Play from "@/pages/Play";
import Leaderboards from "@/pages/Leaderboards";
import Completed from "@/pages/Completed";
import CompletedDetail from "@/pages/CompletedDetail";
import Profile from "@/pages/Profile";
import Achievements from "@/pages/Achievements";
import Messages from "@/pages/Messages";
import DMThread from "@/pages/DMThread";
import Settings from "@/pages/Settings";
import MatchChat from "@/pages/MatchChat";
import NotFound from "@/pages/not-found";

function Router() {
  const { isAuthenticated, isLoading } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-muted-foreground font-mono">Loading...</div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <Switch>
        <Route path="/" component={Landing} />
        <Route path="/play" component={Play} />
        <Route component={Landing} />
      </Switch>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Header onMenuClick={() => setMenuOpen(true)} />
      
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-64 p-0">
          <div className="py-6">
            <NavigationMenu onNavigate={() => setMenuOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <main className="flex-1">
        <Switch>
          <Route path="/" component={Play} />
          <Route path="/play" component={Play} />
          <Route path="/leaderboards" component={Leaderboards} />
          <Route path="/completed" component={Completed} />
          <Route path="/completed/:id" component={CompletedDetail} />
          <Route path="/profile/:id" component={Profile} />
          <Route path="/achievements" component={Achievements} />
          <Route path="/messages" component={Messages} />
          <Route path="/messages/:threadId" component={DMThread} />
          <Route path="/settings" component={Settings} />
          <Route path="/match-chat/:matchId" component={MatchChat} />
          <Route component={NotFound} />
        </Switch>
      </main>
    </div>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
