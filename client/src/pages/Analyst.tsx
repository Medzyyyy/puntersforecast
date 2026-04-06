import { useAuth } from "@/hooks/useAuth";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { ClipboardList, TrendingUp, BookOpen, Activity, ShieldCheck } from "lucide-react";
import { Link } from "wouter";

export default function Analyst() {
  const { isAdmin, isAnalyst, user, isLoading } = useAuth();
  const [, navigate] = useLocation();

  const canAccess = isAdmin || isAnalyst;

  if (isLoading) {
    return <div className="p-8 text-center font-mono text-muted-foreground">Loading...</div>;
  }

  if (!canAccess) {
    return (
      <div className="max-w-2xl mx-auto p-8 text-center space-y-4">
        <ShieldCheck className="w-12 h-12 mx-auto text-muted-foreground" />
        <div className="font-mono text-lg font-bold">Analyst Access Required</div>
        <div className="font-mono text-sm text-muted-foreground">
          This area is only accessible to admin and analyst accounts.
        </div>
        <Button onClick={() => navigate("/")} variant="outline" data-testid="button-go-home">Go Home</Button>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto p-4 space-y-6">
      {/* Header */}
      <div className="border border-border">
        <div className="border-b border-border px-4 py-4">
          <div className="flex items-center gap-3">
            <TrendingUp className="w-5 h-5 text-muted-foreground" />
            <div>
              <div className="font-mono font-bold">Analyst Dashboard</div>
              <div className="font-mono text-xs text-muted-foreground">
                Data collection team portal — {user?.username}
              </div>
            </div>
          </div>
        </div>

        <div className="p-4 space-y-4">
          <div className="font-mono text-xs text-muted-foreground">
            Welcome to the Analyst portal. Your role is to collect and enter pre-match intelligence and post-game player statistics
            that improve the accuracy of our ML prediction models.
          </div>

          {/* Quick Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Link href="/staff/data">
              <div
                className="border border-border rounded-md p-4 space-y-2 hover-elevate cursor-pointer"
                data-testid="card-staff-data-manager"
              >
                <div className="flex items-center gap-2">
                  <ClipboardList className="w-5 h-5 text-muted-foreground" />
                  <div className="font-mono text-sm font-semibold">Staff Data Manager</div>
                </div>
                <div className="font-mono text-xs text-muted-foreground">
                  Enter pre-match injury reports, lineup data, and completed game player statistics.
                </div>
              </div>
            </Link>

            <div
              className="border border-border rounded-md p-4 space-y-2 hover-elevate cursor-pointer"
              onClick={() => navigate("/staff/data?tab=audit")}
              data-testid="card-audit-log"
            >
              <div className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-muted-foreground" />
                <div className="font-mono text-sm font-semibold">Submission History</div>
              </div>
              <div className="font-mono text-xs text-muted-foreground">
                View your recent data submissions and audit trail.
              </div>
            </div>
          </div>

          {/* Responsibilities */}
          <div className="border border-border rounded-md p-4 space-y-3">
            <div className="font-mono text-xs tracking-widest text-muted-foreground uppercase">Your Responsibilities</div>
            <ul className="space-y-2">
              {[
                "Enter injury report data before each match (injury status + avg MPG where applicable)",
                "Enter starting lineups for EPL, NFL, AFL, NBA where available",
                "Enter post-game player statistics for AFL, NFL, MLB, and EPL",
                "Use official sources first — see the Sourcing Guide for links per sport",
                "Mark unknown players as Active — never guess on injury status",
              ].map((item, i) => (
                <li key={i} className="flex items-start gap-2 font-mono text-xs text-muted-foreground">
                  <span className="text-foreground font-bold shrink-0">→</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Sourcing Guide Link */}
          <div className="border border-border rounded-md p-4">
            <div className="flex items-center gap-3">
              <BookOpen className="w-5 h-5 text-muted-foreground shrink-0" />
              <div className="flex-1">
                <div className="font-mono text-sm font-semibold">Sourcing Guide</div>
                <div className="font-mono text-xs text-muted-foreground">
                  Official source links and status definitions for NBA, EPL, NFL, MLB, and AFL.
                  Available inside the Staff Data Manager.
                </div>
              </div>
              <Link href="/staff/data">
                <Button size="sm" variant="outline" data-testid="button-open-data-manager">
                  Open
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
