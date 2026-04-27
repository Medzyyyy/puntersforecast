import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Check, Copy, Eye, EyeOff, Key, Zap, ExternalLink, ChevronDown, Database, Sparkles, FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useLocation, useSearch } from "wouter";

const SPORT_OPTIONS = [
  { slug: "nba", label: "NBA", color: "bg-blue-500/20 text-blue-400 border-blue-500/40" },
  { slug: "epl", label: "EPL", color: "bg-purple-500/20 text-purple-400 border-purple-500/40" },
  { slug: "nfl", label: "NFL", color: "bg-green-500/20 text-green-400 border-green-500/40" },
  { slug: "afl", label: "AFL", color: "bg-yellow-500/20 text-yellow-400 border-yellow-500/40" },
  { slug: "mlb", label: "MLB", color: "bg-red-500/20 text-red-400 border-red-500/40" },
  { slug: "nhl", label: "NHL", color: "bg-cyan-500/20 text-cyan-400 border-cyan-500/40" },
  { slug: "nrl", label: "NRL", color: "bg-orange-500/20 text-orange-400 border-orange-500/40" },
];

function tierFromCount(n: number): { name: string; price: number } {
  if (n <= 1) return { name: "Starter", price: 19 };
  if (n <= 3) return { name: "Growth", price: 39 };
  return { name: "Pro", price: 59 };
}

interface MyKeyResponse {
  hasKey: boolean;
  key?: string;
  tier?: string;
  createdAt?: string;
  rateLimit?: number;
  requestsThisHour?: number;
  requestsToday?: number;
  windowResetAt?: string;
  hasStripeSubscription?: boolean;
  trialEndsAt?: string | null;
  isInTrial?: boolean;
  trialDaysRemaining?: number;
}

function MaskedKey({ apiKey }: { apiKey: string }) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    navigator.clipboard.writeText(apiKey).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  const display = revealed
    ? apiKey
    : apiKey.slice(0, 7) + "•".repeat(Math.max(0, apiKey.length - 7));

  return (
    <div
      className="flex items-center gap-2 bg-zinc-950 dark:bg-zinc-950 rounded-md px-3 py-2 font-mono text-sm text-zinc-200"
      data-testid="container-api-key"
    >
      <span className="flex-1 select-all truncate" data-testid="text-api-key">
        {display}
      </span>
      <Button
        size="icon"
        variant="ghost"
        onClick={() => setRevealed(!revealed)}
        data-testid="button-toggle-reveal"
        className="text-zinc-400 hover:text-zinc-200 shrink-0"
        aria-label={revealed ? "Hide key" : "Reveal key"}
      >
        {revealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </Button>
      <Button
        size="icon"
        variant="ghost"
        onClick={handleCopy}
        data-testid="button-copy-key"
        className="text-zinc-400 hover:text-zinc-200 shrink-0"
        aria-label="Copy API key"
      >
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      </Button>
    </div>
  );
}

function UsageBar({ used, limit, label }: { used: number; limit: number; label: string }) {
  const pct = Math.min(100, Math.round((used / limit) * 100));
  const color = pct >= 90 ? "bg-destructive" : pct >= 70 ? "bg-amber-500" : "bg-green-500";

  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span data-testid={`text-usage-${label.toLowerCase().replace(/\s/g, "-")}`}>
          {used} / {limit}
        </span>
      </div>
      <div className="h-2 bg-muted rounded-full overflow-hidden">
        <div
          className={`h-full ${color} rounded-full transition-all`}
          style={{ width: `${pct}%` }}
          data-testid={`bar-usage-${label.toLowerCase().replace(/\s/g, "-")}`}
        />
      </div>
    </div>
  );
}

const ENDPOINT_REFERENCE = [
  { method: "GET", path: "/v1/{sport}/status", tier: "PUBLIC" },
  { method: "GET", path: "/v1/{sport}/probabilities", tier: "FREE + PRO" },
  { method: "GET", path: "/v1/{sport}/historical", tier: "FREE + PRO" },
  { method: "GET", path: "/v1/{sport}/value-bets", tier: "PRO ONLY" },
];

export default function MyApiKey() {
  const { isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const justUpgraded = new URLSearchParams(search).get("upgraded") === "1";
  const [selected, setSelected] = useState<Set<string>>(new Set<string>());
  const [includedExpanded, setIncludedExpanded] = useState(false);

  function toggleSport(slug: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(slug)) { next.delete(slug); } else { next.add(slug); }
      return next;
    });
  }

  const selectedArr = [...selected];
  const sportCount = selectedArr.length;
  const tier = tierFromCount(sportCount);

  usePageMeta(
    "My API Key — PuntersForecast",
    "Manage your PuntersForecast developer API key. View usage stats and upgrade to Pro.",
    "/my-api"
  );

  const { data, isLoading } = useQuery<MyKeyResponse>({
    queryKey: ["/api/developer/my-key"],
    enabled: isAuthenticated,
  });

  const requestKeyMutation = useMutation({
    mutationFn: async () => {
      return await apiRequest("POST", "/api/developer/request-free-key", {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/developer/my-key"] });
      toast({ title: "API key created", description: "Your free API key is ready to use." });
    },
    onError: (err: any) => {
      toast({
        title: "Failed to create key",
        description: err?.message || "Something went wrong",
        variant: "destructive",
      });
    },
  });

  const upgradeMutation = useMutation({
    mutationFn: async (sports: string[]) => {
      const res = await apiRequest("POST", "/api/developer/checkout", { sports });
      const data = await res.json();
      return data as { url: string };
    },
    onSuccess: (data) => {
      if (data.url) {
        window.location.href = data.url;
      }
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : "Could not start checkout";
      toast({
        title: "Upgrade failed",
        description: message,
        variant: "destructive",
      });
    },
  });

  const billingPortalMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/developer/billing-portal", {});
      const json = await res.json();
      return json as { url: string };
    },
    onSuccess: (data) => {
      window.location.href = data.url;
    },
    onError: (err: any) => {
      toast({
        title: "Could not open billing portal",
        description: err?.message || "Something went wrong",
        variant: "destructive",
      });
    },
  });

  if (!isAuthenticated) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-20 text-center space-y-6">
        <Key className="h-10 w-10 mx-auto text-muted-foreground" />
        <div className="space-y-2">
          <h1 className="text-2xl font-mono font-bold">My API Key</h1>
          <p className="text-muted-foreground font-mono text-sm">
            Sign in or create a free account to get your developer API key.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Button
            onClick={() => setLocation("/signup")}
            className="font-mono"
            data-testid="button-create-account-api"
          >
            Create an Account
          </Button>
          <Button
            variant="outline"
            onClick={showLoginModal}
            className="font-mono"
            data-testid="button-sign-in-for-api"
          >
            Sign In
          </Button>
        </div>
        <div className="rounded-md border bg-muted/30 p-4 space-y-2 text-left max-w-sm mx-auto">
          <p className="font-mono text-xs font-semibold text-muted-foreground uppercase tracking-widest">Free tier includes</p>
          {[
            "100 requests/hour",
            "Win probability across 7 leagues",
            "Historical match data",
          ].map((item) => (
            <div key={item} className="flex items-center gap-2">
              <Zap className="w-3 h-3 shrink-0 text-muted-foreground/60" />
              <span className="font-mono text-xs text-muted-foreground">{item}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-20 text-center">
        <div className="h-8 w-8 border-2 border-foreground border-t-transparent rounded-full animate-spin mx-auto" />
      </div>
    );
  }

  const hasKey = data?.hasKey;
  const isPro = data?.tier === "pro";
  const isPaid = data?.tier === "pro" || data?.tier === "data";
  // Only show the Stripe portal card when the key is actually billed through
  // Stripe — admin-granted keys (no stripeCustomerId) have nothing to manage.
  const canManageBilling = isPaid && !!data?.hasStripeSubscription;

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 space-y-8">
      {justUpgraded && (
        <div
          className="rounded-md border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm text-green-600 dark:text-green-400"
          data-testid="banner-upgraded"
        >
          {data?.isInTrial
            ? <>Your <strong>14-day free trial</strong> is active — full access unlocked, no charge until {data?.trialEndsAt ? new Date(data.trialEndsAt).toLocaleDateString() : "trial end"}.</>
            : <>You're now on Pro — your API key is active and ready to use.</>
          }
        </div>
      )}

      {data?.isInTrial && data?.trialEndsAt && (
        <div
          className="rounded-md border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-sm text-blue-700 dark:text-blue-400"
          data-testid="banner-trial-active"
        >
          <p className="font-mono font-semibold">
            Free trial — {data.trialDaysRemaining} day{data.trialDaysRemaining === 1 ? "" : "s"} remaining
          </p>
          <p className="text-xs mt-1 text-blue-700/80 dark:text-blue-400/80">
            First charge on <strong>{new Date(data.trialEndsAt).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</strong>. Cancel anytime before then to avoid being charged — full refund not needed because we don't bill until the trial ends.
          </p>
        </div>
      )}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <h1 className="text-2xl font-mono font-bold">My API Key</h1>
          {hasKey && (
            <>
              <Badge
                variant={isPaid ? "default" : "secondary"}
                data-testid="badge-tier"
              >
                {data?.tier === "pro" ? "PRO" : data?.tier === "data" ? "DATA" : "FREE"}
              </Badge>
              {data?.isInTrial && (
                <Badge variant="outline" data-testid="badge-trial">
                  TRIAL
                </Badge>
              )}
            </>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          Your personal access key for the PuntersForecast API.
        </p>
      </div>

      {!hasKey ? (
        <Card>
          <CardContent className="py-10 text-center space-y-4">
            <Key className="h-10 w-10 mx-auto text-muted-foreground" />
            <div>
              <p className="font-semibold text-lg mb-1">Get your free API key</p>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                100 requests/hour. Score projections, team betting patterns, and historical accuracy across all 7 sports.
              </p>
            </div>
            <Button
              onClick={() => requestKeyMutation.mutate()}
              disabled={requestKeyMutation.isPending}
              data-testid="button-get-free-key"
            >
              {requestKeyMutation.isPending ? "Creating…" : "Get My Free API Key"}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="pb-3">
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest">
                Your API Key
              </p>
            </CardHeader>
            <CardContent className="space-y-5">
              <MaskedKey apiKey={data!.key!} />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Tier</p>
                  <p className="font-mono font-semibold text-sm" data-testid="text-tier">
                    {data?.tier === "pro" ? "Pro" : data?.tier === "data" ? "Data" : "Free"} — {data!.rateLimit} req/hr
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Created</p>
                  <p className="text-sm" data-testid="text-created-at">
                    {data?.createdAt
                      ? new Date(data.createdAt).toLocaleDateString()
                      : "—"}
                  </p>
                </div>
              </div>

              <div className="space-y-4 pt-1">
                <UsageBar
                  used={data!.requestsThisHour ?? 0}
                  limit={data!.rateLimit ?? 100}
                  label="Requests this hour"
                />
                <UsageBar
                  used={data!.requestsToday ?? 0}
                  limit={data!.rateLimit! * 24}
                  label="Requests today"
                />
              </div>

              {data?.windowResetAt && (
                <p className="text-xs text-muted-foreground">
                  Hourly quota resets at{" "}
                  {new Date(data.windowResetAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              )}
            </CardContent>
          </Card>

          {!isPro && (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-foreground shrink-0" />
                  <p className="font-semibold">Upgrade to Pro</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  Pick the sports you want — price updates as you select.
                  Up to 2,000 req/hour, signals, player props, and value-bet edges.
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-2">
                    Select your sports
                  </p>
                  <div className="flex flex-wrap gap-2" data-testid="sport-picker">
                    {SPORT_OPTIONS.map(s => {
                      const active = selected.has(s.slug);
                      return (
                        <button
                          key={s.slug}
                          type="button"
                          onClick={() => toggleSport(s.slug)}
                          data-testid={`toggle-sport-${s.slug}`}
                          className={[
                            "rounded-md border px-3 py-1.5 text-xs font-mono font-semibold transition-opacity",
                            active
                              ? s.color
                              : "bg-muted/40 text-muted-foreground border-border opacity-50",
                          ].join(" ")}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-muted-foreground" data-testid="text-sport-count">
                      {sportCount === 0
                        ? "Select at least 1 sport to continue"
                        : `${sportCount} sport${sportCount === 1 ? "" : "s"} selected`}
                    </p>
                    {sportCount > 0 && (
                      <p className="font-mono font-bold text-lg mt-0.5" data-testid="text-live-price">
                        {tier.name} — ${tier.price}/mo
                      </p>
                    )}
                  </div>
                  <Button
                    onClick={() => upgradeMutation.mutate(selectedArr)}
                    disabled={upgradeMutation.isPending || sportCount === 0}
                    data-testid="button-upgrade-pro"
                  >
                    {upgradeMutation.isPending
                      ? "Redirecting…"
                      : sportCount === 0
                      ? "Select a sport to upgrade"
                      : `Upgrade — ${tier.name} $${tier.price}/mo`}
                  </Button>
                </div>

                <p className="text-xs text-muted-foreground">
                  1 sport = $19/mo · 2–3 sports = $39/mo · 4–7 sports = $59/mo · billed monthly · cancel anytime
                </p>

                {/* What's included — expandable */}
                <div className="border border-border rounded-md overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setIncludedExpanded(v => !v)}
                    aria-expanded={includedExpanded}
                    aria-controls="included-panel"
                    className="w-full flex items-center justify-between px-4 py-3 text-left hover-elevate"
                    data-testid="button-toggle-included"
                  >
                    <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                      What's included in your subscription
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-muted-foreground transition-transform ${includedExpanded ? "rotate-180" : ""}`}
                    />
                  </button>

                  {includedExpanded && (
                    <div
                      id="included-panel"
                      className="border-t border-border px-4 py-4 space-y-5"
                      data-testid="panel-included"
                    >
                      {/* Reference sports data */}
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <Database className="h-3.5 w-3.5 text-muted-foreground" />
                          <p className="font-mono text-xs uppercase tracking-widest text-foreground">
                            Reference sports data
                          </p>
                        </div>
                        <p className="text-xs text-muted-foreground mb-2.5">
                          Publicly available factual sports information, aggregated and normalised into a consistent JSON schema so you don't have to wrangle different formats across leagues.
                        </p>
                        <ul className="space-y-1.5 text-xs text-muted-foreground">
                          {[
                            "Team and roster reference (names, abbreviations)",
                            "Match schedules and fixture lists",
                            "Player rosters and positions",
                            "Per-game player performance statistics",
                            "Player availability and status indicators",
                            "Match results and final scores",
                          ].map(item => (
                            <li key={item} className="flex items-start gap-2">
                              <Check className="h-3 w-3 text-foreground shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {/* PuntersForecast original analytics */}
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <Sparkles className="h-3.5 w-3.5 text-foreground" />
                          <p className="font-mono text-xs uppercase tracking-widest text-foreground">
                            PuntersForecast original analytics
                          </p>
                        </div>
                        <p className="text-xs text-muted-foreground mb-2.5">
                          Our proprietary models — calculated and served by us. You won't find these numbers anywhere else.
                        </p>
                        <ul className="space-y-1.5 text-xs text-muted-foreground">
                          {[
                            "Win probabilities & model confidence (probabilities)",
                            "Edge % vs market odds (value-bets — Pro)",
                            "Trading signals with Kelly fraction (signals — Pro)",
                            "Player prop predictions OVER/UNDER (player-props — Pro)",
                            "Team betting patterns & ATS trends (patterns)",
                            "Historical model accuracy & Brier scores (accuracy)",
                            "Full WIN/LOSS/PENDING track record (track-record — Pro)",
                          ].map(item => (
                            <li key={item} className="flex items-start gap-2">
                              <Check className="h-3 w-3 text-foreground shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {/* Sport coverage */}
                      <div className="bg-muted/30 rounded-md p-3">
                        <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-2">
                          Available across
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {SPORT_OPTIONS.map(s => (
                            <span
                              key={s.slug}
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-mono font-semibold ${s.color}`}
                              data-testid={`badge-included-sport-${s.slug}`}
                            >
                              {s.label}
                            </span>
                          ))}
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-2">
                          You only pay for the sports you select above. Free tier endpoints work across all 7 sports automatically.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {canManageBilling && (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-foreground shrink-0" />
                  <p className="font-semibold">Manage or Cancel Subscription</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  Change sports, update payment details, or cancel anytime — all from the Stripe billing portal. Cancellation takes effect at the end of your current billing period.
                </p>
              </CardHeader>
              <CardContent>
                <Button
                  variant="outline"
                  onClick={() => billingPortalMutation.mutate()}
                  disabled={billingPortalMutation.isPending}
                  data-testid="button-manage-subscription"
                >
                  {billingPortalMutation.isPending ? "Opening…" : "Manage or Cancel Subscription"}
                </Button>
              </CardContent>
            </Card>
          )}
          {isPaid && !canManageBilling && (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-foreground shrink-0" />
                  <p className="font-semibold">Complimentary access</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  This API key was granted directly by an admin and isn't billed through Stripe — there's nothing to manage or cancel here.
                </p>
              </CardHeader>
            </Card>
          )}
        </>
      )}

      <Card>
        <CardHeader className="pb-3">
          <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest">
            API Endpoints
          </p>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {ENDPOINT_REFERENCE.map((ep) => (
              <div
                key={ep.path}
                className="flex items-center gap-3 text-sm py-2 border-b last:border-b-0"
                data-testid={`row-endpoint-${ep.path.split("/").pop()}`}
              >
                <span className="font-mono text-xs bg-muted px-2 py-0.5 rounded-md text-muted-foreground shrink-0">
                  {ep.method}
                </span>
                <span className="font-mono text-xs flex-1 truncate">{ep.path}</span>
                <Badge variant="secondary" className="text-xs shrink-0">
                  {ep.tier}
                </Badge>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setLocation("/developer")}
              data-testid="link-full-api-docs"
            >
              Full API Docs
              <ExternalLink className="h-3 w-3 ml-1.5" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setLocation("/whitepaper")}
              data-testid="link-how-it-works"
            >
              <FileText className="h-3 w-3 mr-1.5" />
              How It Works
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
