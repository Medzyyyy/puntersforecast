import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/useAuth";
import { Header } from "@/components/Header";
import { NavigationMenu } from "@/components/NavigationMenu";
import { useState, useEffect } from "react";
import { Sheet, SheetContent } from "@/components/ui/sheet";

import Landing from "@/pages/Landing";
import Home from "@/pages/Home";
import Leaderboards from "@/pages/Leaderboards";
import Completed from "@/pages/Completed";
import CompletedDetail from "@/pages/CompletedDetail";
import Profile from "@/pages/Profile";
import Achievements from "@/pages/Achievements";
import NotFound from "@/pages/not-found";

function Router() {
  const { isAuthenticated, isLoading } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="min-h-screen flex flex-col">
        {!isLoading && <Header />}
        <Switch>
          <Route path="/" component={Landing} />
          <Route component={NotFound} />
        </Switch>
      </div>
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
          <Route path="/" component={Home} />
          <Route path="/leaderboards" component={Leaderboards} />
          <Route path="/completed" component={Completed} />
          <Route path="/completed/:id" component={CompletedDetail} />
          <Route path="/profile/:id" component={Profile} />
          <Route path="/achievements" component={Achievements} />
          <Route component={NotFound} />
        </Switch>
      </main>
    </div>
  );
}

function App() {
  useEffect(() => {
    document.documentElement.classList.add("dark");
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Router />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
