import { useState } from "react";
import { Check, Copy, ChevronRight, Loader2, ExternalLink } from "lucide-react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CodeBlock } from "@/components/CodeBlock";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const QUICKSTART_CURL = `curl https://puntersforecast.com/v1/nba/probabilities \\
  -H "x-api-key: FREE_KEY"`;

const QUICKSTART_JS = `const res = await fetch('https://puntersforecast.com/v1/nba/probabilities', {
  headers: { 'x-api-key': 'FREE_KEY' }
});
const data = await res.json();`;

const STATUS_RESPONSE = `{
  "api": "PuntersForecast API",
  "version": "1.0.0",
  "status": "operational",
  "active_sports": [
    {
      "slug": "nba",
      "name": "NBA Basketball",
      "data_endpoints": [
        "/v1/nba/teams",
        "/v1/nba/schedule",
        "/v1/nba/live-scores",
        "/v1/nba/player-stats",
        "/v1/nba/injuries"
      ],
      "signal_endpoints": [
        "/v1/nba/probabilities",
        "/v1/nba/patterns",
        "/v1/nba/historical",
        "/v1/nba/value-bets",
        "/v1/nba/player-props",
        "/v1/nba/signals"
      ],
      "endpoints": [
        "/v1/nba/teams",
        "/v1/nba/schedule",
        "/v1/nba/live-scores",
        "/v1/nba/player-stats",
        "/v1/nba/injuries",
        "/v1/nba/probabilities",
        "/v1/nba/patterns",
        "/v1/nba/historical",
        "/v1/nba/value-bets",
        "/v1/nba/player-props",
        "/v1/nba/signals"
      ]
    }
  ],
  "cross_sport_endpoints": ["/v1/signals/today"],
  "tiers": {
    "free": {
      "requests_per_hour": 60,
      "endpoints": ["teams","schedule","live-scores","player-stats","probabilities","patterns","historical"]
    },
    "pro": {
      "requests_per_hour": 750,
      "endpoints": ["teams","schedule","live-scores","player-stats","injuries","probabilities","patterns","historical","value-bets","player-props","signals"]
    }
  },
  "docs_url": "https://puntersforecast.com/developer",
  "data_freshness": {
    "predictions": "hourly",
    "scores": "every 1 minute",
    "patterns": "daily 04:30 UTC"
  },
  "timestamp": "2026-04-10T18:00:00Z"
}`;

const PROBS_REQUEST = `GET /v1/nba/probabilities
x-api-key: FREE_KEY`;

const PROBS_RESPONSE = `[
  {
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "home_team": "Los Angeles Lakers",
    "away_team": "Golden State Warriors",
    "home_team_prob": 0.614,
    "away_team_prob": 0.386,
    "raw_home_prob": 0.614,
    "raw_away_prob": 0.386,
    "raw_draw_prob": null,
    "projected_home_score": 114.2,
    "projected_away_score": 108.7,
    "predicted_spread": -5.5,
    "predicted_total": 222.9,
    "spread_confidence": 71,
    "key_factors": [
      "Anthony Davis back from rest — strong recent pattern",
      "GSW 3-7 ATS on 1-day rest"
    ],
    "model_source": "spread_prediction_v1.7",
    "generated_at": "2026-04-10T18:00:00Z"
  }
]`;

const PATTERNS_REQUEST = `GET /v1/nba/patterns
x-api-key: FREE_KEY`;

const PATTERNS_RESPONSE = `[
  {
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "home_team": "Los Angeles Lakers",
    "away_team": "Golden State Warriors",
    "commence_time": "2026-04-10T23:00:00Z",
    "home_team_patterns": {
      "ats_record": { "wins": 28, "losses": 19, "pushes": 1, "win_pct": 0.596 },
      "last_10_results": ["W","W","L","W","W","L","W","W","L","W"],
      "score_pattern_confidence": 74,
      "rest_splits": { "one_day": 108.3, "two_three_day": 115.1, "four_plus": 118.7 },
      "elo_splits": { "vs_elite": 109.2, "vs_strong": 114.8, "vs_average": 118.4, "vs_weak": 122.1 }
    },
    "away_team_patterns": { "..." : "..." },
    "model_source": "v1.7"
  }
]`;

const PLAYERPROPS_REQUEST = `GET /v1/nba/player-props
x-api-key: PRO_KEY`;

const PLAYERPROPS_RESPONSE = `[
  {
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "home_team": "Los Angeles Lakers",
    "away_team": "Golden State Warriors",
    "commence_time": "2026-04-10T23:00:00Z",
    "props": [
      {
        "player_name": "LeBron James",
        "market": "points",
        "line": 24.5,
        "pick": "OVER",
        "confidence": 73,
        "recent_avg": 27.8,
        "rationale": "Averaging +18% at home vs elite defenses in last 8 games"
      },
      {
        "player_name": "Stephen Curry",
        "market": "threes",
        "line": 4.5,
        "pick": "UNDER",
        "confidence": 67,
        "recent_avg": 3.9,
        "rationale": "Back-to-back decline — averaging 3.4 threes on 1-day rest"
      }
    ]
  }
]`;

const VALUEBETS_POST_REQUEST = `POST /v1/nba/value-bets
x-api-key: PRO_KEY
Content-Type: application/json

[
  {
    "home_team": "Los Angeles Lakers",
    "away_team": "Golden State Warriors",
    "home_decimal_odds": 1.85,
    "away_decimal_odds": 2.10
  }
]`;

const VALUEBETS_RESPONSE = `[
  {
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "selection": "Los Angeles Lakers",
    "model_probability": 0.614,
    "implied_probability": 0.535,
    "book_odds": 1.87,
    "edge": 0.079,
    "confidence": "HIGH",
    "commence_time": "2026-04-10T23:00:00Z"
  }
]`;

const HISTORICAL_REQUEST = `GET /v1/nba/historical?limit=50&offset=0&season=2026
x-api-key: FREE_KEY`;

const HISTORICAL_RESPONSE = `[
  {
    "game": "Milwaukee Bucks vs Cleveland Cavaliers",
    "date": "2026-04-09",
    "season": 2026,
    "our_pick": "Milwaukee Bucks",
    "result": "WIN",
    "final_score": "118-104",
    "confidence_pct": 71,
    "raw_home_prob": 0.629,
    "raw_away_prob": 0.371,
    "raw_draw_prob": null,
    "brier_score_contribution": 0.137
  },
  {
    "game": "Denver Nuggets vs Phoenix Suns",
    "date": "2026-04-08",
    "season": 2026,
    "our_pick": "Denver Nuggets",
    "result": "WIN",
    "final_score": "121-109",
    "confidence_pct": 68,
    "raw_home_prob": 0.601,
    "raw_away_prob": 0.399,
    "raw_draw_prob": null,
    "brier_score_contribution": 0.159
  }
]`;

const VALUEBETS_GET_REQUEST = `GET /v1/nba/value-bets
x-api-key: PRO_KEY`;

const VALUEBETS_GET_RESPONSE = `[
  {
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "selection": "Los Angeles Lakers",
    "model_probability": 0.614,
    "implied_probability": null,
    "book_odds": null,
    "edge": 0.114,
    "confidence": "HIGH",
    "odds_source": "model_only",
    "fair_odds_decimal": 1.629,
    "kelly_fraction": 0.114,
    "commence_time": "2026-04-10T23:00:00Z",
    "minutes_to_start": 298,
    "is_live": false
  }
]`;

const SIGNALS_REQUEST = `GET /v1/nba/signals
x-api-key: PRO_KEY`;

const SIGNALS_RESPONSE = `[
  {
    "signal_id": "nba-lakers-warriors-20260410",
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "home_team": "Los Angeles Lakers",
    "away_team": "Golden State Warriors",
    "commence_time": "2026-04-10T23:00:00Z",
    "expires_at": "2026-04-10T23:00:00Z",
    "minutes_to_start": 298,
    "is_live": false,
    "pick": "HOME",
    "pick_name": "Los Angeles Lakers",
    "model_probability": 0.614,
    "confidence": 71,
    "fair_odds_decimal": 1.629,
    "edge_pct": 11.4,
    "kelly_fraction": 0.114,
    "signal_strength": 74,
    "projected_spread": -5.5,
    "projected_total": 222.9,
    "spread_confidence": 71,
    "ats_trend": "28-19-1",
    "top_prop": {
      "player_name": "LeBron James",
      "market": "points",
      "line": 24.5,
      "pick": "OVER",
      "confidence": 73
    },
    "key_factors": [
      "Anthony Davis back from rest — strong recent pattern",
      "GSW 3-7 ATS on 1-day rest"
    ],
    "raw_home_prob": 0.614,
    "raw_away_prob": 0.386,
    "raw_draw_prob": null,
    "signal_generated_at": "2026-04-10T18:00:00Z"
  }
]`;

const SIGNALS_TODAY_REQUEST = `GET /v1/signals/today
x-api-key: PRO_KEY`;

const SIGNALS_TODAY_RESPONSE = `{
  "sport": "cross-sport",
  "count": 3,
  "signals": [
    {
      "sport": "nba",
      "signal_id": "nba-lakers-warriors-20260410",
      "game": "Los Angeles Lakers vs Golden State Warriors",
      "pick_name": "Los Angeles Lakers",
      "edge_pct": 11.4,
      "signal_strength": 74,
      "kelly_fraction": 0.114,
      "raw_home_prob": 0.614,
      "raw_away_prob": 0.386,
      "raw_draw_prob": null,
      "minutes_to_start": 298,
      "commence_time": "2026-04-10T23:00:00Z"
    },
    {
      "sport": "epl",
      "signal_id": "epl-arsenal-chelsea-20260410",
      "game": "Arsenal vs Chelsea",
      "pick_name": "Arsenal",
      "edge_pct": 9.8,
      "signal_strength": 71,
      "kelly_fraction": 0.098,
      "raw_home_prob": 0.491,
      "raw_away_prob": 0.298,
      "raw_draw_prob": 0.211,
      "minutes_to_start": 144,
      "commence_time": "2026-04-10T20:00:00Z"
    }
  ],
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const BOT_EXAMPLE_JS = `// Trading Bot — PuntersForecast API
// Poll /signals every 15 min, filter high-confidence picks,
// size stakes with Kelly Criterion

const API_KEY = 'YOUR_PRO_KEY';
const SPORT   = 'nba';
const MIN_SIGNAL_STRENGTH = 70;
const BANKROLL = 1000;  // USD

async function pollSignals() {
  const res = await fetch(
    \`https://puntersforecast.com/v1/\${SPORT}/signals\`,
    { headers: { 'x-api-key': API_KEY } }
  );

  const remaining = res.headers.get('X-RateLimit-Remaining');
  const reset     = res.headers.get('X-RateLimit-Reset');
  console.log(\`Rate limit: \${remaining} remaining, resets at \${reset}\`);

  const signals = await res.json();

  const actionable = signals.filter(s =>
    s.signal_strength >= MIN_SIGNAL_STRENGTH &&
    s.minutes_to_start > 5 &&   // skip games about to start
    !s.is_live                   // pre-game only
  );

  for (const signal of actionable) {
    const stake = BANKROLL * signal.kelly_fraction;
    console.log(
      \`[\${signal.game}] Pick: \${signal.pick_name} | \` +
      \`Strength: \${signal.signal_strength} | \` +
      \`Edge: \${signal.edge_pct}% | \` +
      \`Kelly stake: $\${stake.toFixed(2)}\`
    );
  }
}

setInterval(pollSignals, 15 * 60 * 1000);  // every 15 min
pollSignals();`;

const AUTH_CODE = `x-api-key: YOUR_API_KEY`;

// ── Signals API samples ───────────────────────────────────────────────────────



interface CopyKeyButtonProps {
  value: string;
  testId: string;
}

function CopyKeyButton({ value, testId }: CopyKeyButtonProps) {
  const [copied, setCopied] = useState(false);
  function handleCopy() {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }
  return (
    <div className="flex items-center gap-2 bg-zinc-950 dark:bg-zinc-950 rounded-md px-3 py-2 font-mono text-sm text-zinc-200">
      <span className="flex-1 select-all">{value}</span>
      <Button
        size="icon"
        variant="ghost"
        onClick={handleCopy}
        data-testid={testId}
        className="h-6 w-6 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 shrink-0"
        aria-label="Copy API key"
      >
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      </Button>
    </div>
  );
}

const SPORTS = [
  {
    name: "NBA",
    slug: "nba",
    live: true,
    fullName: "NBA Basketball",
    region: "North America",
    color: "bg-blue-500/15 text-blue-400 border-blue-500/30",
    dot: "bg-blue-400",
    endpoints: ["probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
  {
    name: "EPL",
    slug: "epl",
    live: true,
    fullName: "English Premier League",
    region: "England",
    color: "bg-purple-500/15 text-purple-400 border-purple-500/30",
    dot: "bg-purple-400",
    endpoints: ["probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
  {
    name: "NFL",
    slug: "nfl",
    live: true,
    fullName: "NFL American Football",
    region: "North America",
    color: "bg-green-500/15 text-green-400 border-green-500/30",
    dot: "bg-green-400",
    endpoints: ["probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
  {
    name: "AFL",
    slug: "afl",
    live: true,
    fullName: "AFL Australian Rules",
    region: "Australia",
    color: "bg-yellow-500/15 text-yellow-400 border-yellow-500/30",
    dot: "bg-yellow-400",
    endpoints: ["probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
  {
    name: "MLB",
    slug: "mlb",
    live: true,
    fullName: "MLB Baseball",
    region: "North America",
    color: "bg-red-500/15 text-red-400 border-red-500/30",
    dot: "bg-red-400",
    endpoints: ["probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
  {
    name: "NHL",
    slug: "nhl",
    live: true,
    fullName: "NHL Ice Hockey",
    region: "North America",
    color: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30",
    dot: "bg-cyan-400",
    endpoints: ["probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
  {
    name: "NRL",
    slug: "nrl",
    live: true,
    fullName: "NRL Rugby League",
    region: "Australia & NZ",
    color: "bg-orange-500/15 text-orange-400 border-orange-500/30",
    dot: "bg-orange-400",
    endpoints: ["probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
];

const ERROR_CODES = [
  { status: "401", code: "MISSING_KEY", meaning: "No API key provided" },
  { status: "403", code: "INVALID_KEY", meaning: "Key not recognised" },
  { status: "403", code: "FORBIDDEN_TIER", meaning: "Endpoint requires Pro" },
  { status: "429", code: "RATE_LIMITED", meaning: "Too many requests" },
  { status: "404", code: "SPORT_NOT_FOUND", meaning: "Sport slug not recognised (check /v1/status for the 7 active slugs)" },
];

interface EndpointCardProps {
  method: string;
  path: string;
  description: string;
  tier: "PUBLIC" | "FREE + PRO" | "PRO ONLY";
  params?: { name: string; type: string; description: string }[];
  requestCode: string;
  responseCode: string;
  endpointKey: string;
  note?: string;
}

function EndpointCard({
  method,
  path,
  description,
  tier,
  params,
  requestCode,
  responseCode,
  endpointKey,
  note,
}: EndpointCardProps) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        <div className="grid grid-cols-1 lg:grid-cols-[30%_70%]">
          <div className="p-5 border-b lg:border-b-0 lg:border-r flex flex-col gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs bg-muted px-2 py-0.5 rounded-md text-muted-foreground">
                {method}
              </span>
              <Badge variant="secondary" className="text-xs">
                {tier}
              </Badge>
            </div>
            <p className="font-mono text-sm font-semibold break-all">{path}</p>
            <p className="text-sm text-muted-foreground">{description}</p>
            {note && (
              <p className="text-xs text-muted-foreground italic">{note}</p>
            )}
            {params && params.length > 0 && (
              <div className="mt-1">
                <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wide">
                  Parameters
                </p>
                <div className="space-y-1.5">
                  {params.map(p => (
                    <div key={p.name} className="text-xs">
                      <span className="font-mono text-foreground">{p.name}</span>
                      <span className="text-muted-foreground ml-1">({p.type})</span>
                      <span className="text-muted-foreground"> — {p.description}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="p-4">
            <Tabs defaultValue="request">
              <TabsList className="mb-3 h-8">
                <TabsTrigger
                  value="request"
                  className="text-xs"
                  data-testid={`tab-request-${endpointKey}`}
                >
                  Request
                </TabsTrigger>
                <TabsTrigger
                  value="response"
                  className="text-xs"
                  data-testid={`tab-response-${endpointKey}`}
                >
                  Response
                </TabsTrigger>
              </TabsList>
              <TabsContent value="request" className="mt-0">
                <CodeBlock code={requestCode} language="bash" />
              </TabsContent>
              <TabsContent value="response" className="mt-0">
                <CodeBlock code={responseCode} language="json" />
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}


const SPORT_OPTIONS = [
  { slug: 'nba', label: 'NBA', color: 'bg-blue-500/20 text-blue-400 border-blue-500/40' },
  { slug: 'epl', label: 'EPL', color: 'bg-purple-500/20 text-purple-400 border-purple-500/40' },
  { slug: 'nfl', label: 'NFL', color: 'bg-green-500/20 text-green-400 border-green-500/40' },
  { slug: 'afl', label: 'AFL', color: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/40' },
  { slug: 'mlb', label: 'MLB', color: 'bg-red-500/20 text-red-400 border-red-500/40' },
  { slug: 'nhl', label: 'NHL', color: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40' },
  { slug: 'nrl', label: 'NRL', color: 'bg-orange-500/20 text-orange-400 border-orange-500/40' },
];


const PRO_FEATURES = [
  "Everything in Free",
  "Signals — pick, edge %, Kelly fraction, ATS trend",
  "Player prop intelligence — OVER/UNDER with confidence",
  "Value-bet edges — POST your odds, get edge %",
  "Confidence ratings (HIGH / MEDIUM / LOW)",
  "750 requests / hour",
];

// Derive tier label/price purely from selection count
function tierFromCount(count: number): { name: string; price: number } {
  if (count <= 1) return { name: 'Starter', price: 19 };
  if (count <= 3) return { name: 'Growth', price: 39 };
  return { name: 'Pro', price: 59 };
}

function PricingSection({ scrollTo }: { scrollTo: (id: string) => void }) {
  const { isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();
  const { toast } = useToast();
  // Start with no sport selected so nothing is pre-assumed
  const [selected, setSelected] = useState<Set<string>>(new Set<string>());
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  function toggle(slug: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(slug)) { next.delete(slug); } else { next.add(slug); }
      return next;
    });
  }

  const selectedArr = [...selected];
  const count = selectedArr.length;
  const tier = tierFromCount(count);
  // Button enabled only when authenticated AND >=1 sport selected per spec
  const upgradeEnabled = isAuthenticated && count >= 1;

  async function handleUpgrade() {
    if (!isAuthenticated) {
      showLoginModal();
      return;
    }
    if (count === 0) return;
    setIsCheckingOut(true);
    try {
      // Always send exactly the user's current selection — no auto-fill or override
      const res = await apiRequest('POST', '/api/developer/checkout', { sports: selectedArr });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error(data.error ?? 'Checkout failed');
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Could not start checkout';
      toast({ title: 'Upgrade failed', description: message, variant: 'destructive' });
    } finally {
      setIsCheckingOut(false);
    }
  }

  return (
    <section id="pricing" data-testid="section-pricing">
      <h2 className="font-mono text-xl font-semibold mb-1">Pricing</h2>
      <p className="text-sm text-muted-foreground mb-3">
        Pay only for the sports you need. All paid plans include the full Pro feature set.
      </p>
      <p className="text-xs text-muted-foreground mb-6">
        Not sure yet?{" "}
        <Link href="/results" className="underline underline-offset-2 text-foreground hover:text-muted-foreground transition-colors" data-testid="link-track-record-pricing">
          See our full prediction history
        </Link>{" "}
        — every pick we have ever made, publicly graded.
      </p>

      {/* Free card */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <Card>
          <CardHeader className="pb-3">
            <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Free</p>
            <p className="font-mono text-3xl font-bold">$0</p>
            <p className="text-xs text-muted-foreground">/ month · all 7 sports</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <p className="text-xs font-mono text-muted-foreground mb-2">Demo key</p>
              <CopyKeyButton value="FREE_KEY" testId="button-copy-free-key" />
            </div>
            <ul className="space-y-1.5 text-xs">
              {[
                "Score projections (spread, O/U, win prob)",
                "Team betting patterns & historical results",
                "All 7 sports included",
                "60 req / hour",
              ].map(f => (
                <li key={f} className="flex items-start gap-2">
                  <Check className="h-3 w-3 text-muted-foreground shrink-0 mt-0.5" />
                  <span className="text-muted-foreground">{f}</span>
                </li>
              ))}
            </ul>
            <Button variant="outline" className="w-full" onClick={() => scrollTo("endpoints")}>
              Start Free
            </Button>
          </CardContent>
        </Card>

        {/* Pro features summary */}
        <Card>
          <CardHeader className="pb-3">
            <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Pro — all tiers</p>
            <p className="font-mono text-3xl font-bold">$19–$59</p>
            <p className="text-xs text-muted-foreground">/ month · price by sports selected</p>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1.5 text-xs mb-4">
              {PRO_FEATURES.map(f => (
                <li key={f} className="flex items-start gap-2">
                  <Check className="h-3 w-3 text-muted-foreground shrink-0 mt-0.5" />
                  <span className="text-muted-foreground">{f}</span>
                </li>
              ))}
            </ul>
            <div className="border-t pt-3 grid grid-cols-3 gap-2 text-center">
              {[
                { label: "Starter", price: "$19", scope: "1 sport", testId: "text-starter-price" },
                { label: "Growth", price: "$39", scope: "2–3 sports", testId: "text-growth-price" },
                { label: "Pro", price: "$59", scope: "4–7 sports", testId: "text-pro-price" },
              ].map(t => (
                <div key={t.label} className="bg-muted/40 rounded-md p-2">
                  <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-wide mb-0.5">{t.label}</p>
                  <p className="font-mono font-bold text-sm" data-testid={t.testId}>{t.price}</p>
                  <p className="text-[10px] text-muted-foreground">{t.scope}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Interactive picker + dynamic upgrade CTA */}
      <div className="mt-6 p-4 border border-border rounded-md bg-muted/20 space-y-4">
        <div>
          <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-2">
            Pick your sports — price updates live
          </p>
          <div className="flex flex-wrap gap-2" data-testid="sport-picker">
            {SPORT_OPTIONS.map(s => {
              const active = selected.has(s.slug);
              return (
                <button
                  key={s.slug}
                  type="button"
                  onClick={() => toggle(s.slug)}
                  data-testid={`toggle-sport-${s.slug}`}
                  className={[
                    'rounded-md border px-3 py-1.5 text-xs font-mono font-semibold transition-opacity',
                    active ? s.color : 'bg-muted/40 text-muted-foreground border-border opacity-50',
                  ].join(' ')}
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
              {count === 0
                ? 'Select at least 1 sport to continue'
                : `${count} sport${count === 1 ? '' : 's'} selected`}
            </p>
            {count > 0 && (
              <p className="font-mono font-bold text-lg mt-0.5" data-testid="text-live-price">
                {tier.name} — ${tier.price}/mo
              </p>
            )}
          </div>
          <Button
            disabled={!upgradeEnabled || isCheckingOut}
            data-testid="button-upgrade-pro"
            onClick={handleUpgrade}
          >
            {isCheckingOut
              ? <Loader2 className="h-4 w-4 animate-spin" />
              : count === 0
              ? 'Select a sport to upgrade'
              : isAuthenticated
              ? `Upgrade — ${tier.name} $${tier.price}/mo`
              : 'Sign in to upgrade'}
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">
          1 sport = $19/mo · 2–3 sports = $39/mo · 4–7 sports = $59/mo · billed monthly · cancel anytime
        </p>
      </div>
    </section>
  );
}

export default function Developer() {
  usePageMeta(
    "PuntersForecast Developer API — Structured Sports Prediction Data",
    "Structured sports prediction data via REST API. Elo ratings, win probabilities, edge%, value bet flags — all calculated and served. No scraping. No model building. NBA at 61.5% across 375 graded picks.",
    "/developer"
  );

  function scrollTo(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="min-h-screen">
      {/* Hero */}
      <section className="relative border-b bg-gradient-to-b from-muted/40 to-background">
        <div className="max-w-5xl mx-auto px-4 py-20 md:py-28">
          <div className="mb-4">
            <span className="font-mono text-xs tracking-widest uppercase text-muted-foreground">
              REST API · v1
            </span>
          </div>
          <h1 className="text-4xl md:text-5xl font-mono font-bold tracking-tight mb-4">
            PuntersForecast API
          </h1>
          <p className="text-lg md:text-xl text-muted-foreground mb-3 max-w-2xl">
            Structured sports prediction data via REST API. Elo ratings, win probabilities, edge%, value bet flags — all calculated and served.
          </p>
          <p className="text-base text-muted-foreground mb-8 max-w-2xl">
            No scraping. No model building. We've done the work — you call the endpoint.
          </p>

          {/* Proof-of-work callout — links to /results */}
          <Link href="/results">
            <div
              className="inline-flex items-center gap-3 border border-border bg-muted/40 rounded-md px-4 py-3 mb-8 hover-elevate cursor-pointer group max-w-xl"
              data-testid="link-track-record-hero"
            >
              <div className="flex flex-col gap-0.5">
                <span className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
                  Our track record — publicly graded
                </span>
                <span className="font-mono text-sm font-semibold">
                  NBA · 61.5% across 375 picks · 843 total graded predictions
                </span>
                <span className="text-xs text-muted-foreground">
                  See every prediction we have ever made before you buy →
                </span>
              </div>
              <ExternalLink className="h-4 w-4 text-muted-foreground shrink-0 ml-auto" />
            </div>
          </Link>

          {/* Built for + capabilities */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-8 max-w-2xl">
            {[
              { who: "Betting Apps", what: "Win probabilities and value-bet flags served fresh — no model to maintain." },
              { who: "Trading Bots", what: "Edge %, Kelly fraction, and signal strength in one call, built for automated systems." },
              { who: "Research Tools", what: "Full graded history with Brier scores and ATS records — ready for back-testing." },
            ].map(card => (
              <div key={card.who} className="border border-border rounded-md p-4 bg-muted/30">
                <p className="font-mono text-xs font-semibold text-foreground mb-1">{card.who}</p>
                <p className="text-xs text-muted-foreground leading-relaxed">{card.what}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 mb-10">
            <Button
              onClick={() => scrollTo("pricing")}
              data-testid="link-get-free-key"
            >
              Get Free API Key
              <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
            <Button
              variant="outline"
              onClick={() => scrollTo("endpoints")}
              data-testid="link-view-endpoints"
            >
              View Endpoints
            </Button>
          </div>
          <div className="flex flex-wrap gap-3">
            <div className="flex items-center gap-2 bg-muted/60 rounded-full px-4 py-1.5 text-sm font-mono">
              <span className="h-2 w-2 rounded-full bg-green-500 shrink-0 animate-pulse" />
              7 Sports · All Live
            </div>
            <div className="flex items-center bg-muted/60 rounded-full px-4 py-1.5 text-sm font-mono text-muted-foreground">
              REST · JSON
            </div>
            <div className="flex items-center bg-muted/60 rounded-full px-4 py-1.5 text-sm font-mono text-muted-foreground">
              Free + Pro
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 py-12 space-y-16">
        {/* Quickstart */}
        <section>
          <h2 className="font-mono text-xl font-semibold mb-1">Quickstart</h2>
          <p className="text-sm text-muted-foreground mb-6">
            Your first call in under 60 seconds.
          </p>
          <Tabs defaultValue="curl">
            <TabsList className="mb-3">
              <TabsTrigger value="curl" className="font-mono text-xs">curl</TabsTrigger>
              <TabsTrigger value="js" className="font-mono text-xs">JavaScript</TabsTrigger>
            </TabsList>
            <TabsContent value="curl" className="mt-0">
              <CodeBlock code={QUICKSTART_CURL} language="bash" />
            </TabsContent>
            <TabsContent value="js" className="mt-0">
              <CodeBlock code={QUICKSTART_JS} language="javascript" />
            </TabsContent>
          </Tabs>
          <p className="text-xs text-muted-foreground mt-3 font-mono">
            Replace <span className="text-foreground">nba</span> with any active sport slug.
          </p>
        </section>

        {/* URL Structure */}
        <section className="border-y py-8">
          <p className="font-mono text-sm font-semibold text-muted-foreground mb-4 uppercase tracking-widest text-xs">
            URL Structure
          </p>
          <p className="font-mono text-2xl font-bold mb-6">
            GET /v1/<span className="text-muted-foreground">{"{sport}"}</span>/<span className="text-muted-foreground">{"{endpoint}"}</span>
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <p className="font-mono text-sm font-semibold mb-1">
                <span className="text-muted-foreground">{"{sport}"}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                Sport slug: <span className="font-mono text-foreground">nba</span>,{" "}
                <span className="font-mono text-foreground">epl</span>,{" "}
                <span className="font-mono text-foreground">nfl</span>,{" "}
                <span className="font-mono text-foreground">afl</span>,{" "}
                <span className="font-mono text-foreground">mlb</span>,{" "}
                <span className="font-mono text-foreground">nhl</span>,{" "}
                <span className="font-mono text-foreground">nrl</span>
              </p>
            </div>
            <div>
              <p className="font-mono text-sm font-semibold mb-1">
                <span className="text-muted-foreground">{"{endpoint}"}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                <span className="font-mono text-foreground">probabilities</span>,{" "}
                <span className="font-mono text-foreground">patterns</span>,{" "}
                <span className="font-mono text-foreground">player-props</span>,{" "}
                <span className="font-mono text-foreground">value-bets</span>,{" "}
                <span className="font-mono text-foreground">historical</span>,{" "}
                <span className="font-mono text-foreground">signals</span>{" "}(Pro)
              </p>
            </div>
            <div>
              <p className="font-mono text-sm font-semibold mb-1">Add a sport?</p>
              <p className="text-sm text-muted-foreground">
                We update our config. Your integration stays the same.
              </p>
            </div>
          </div>
        </section>

        {/* Signals API Endpoints */}
        <section id="endpoints" data-testid="section-endpoints">
          <h2 className="font-mono text-xl font-semibold mb-1">Signals API</h2>
          <p className="text-sm text-muted-foreground mb-6">
            Pattern-driven predictions, value-bet edges, and trading signals. All responses are JSON. All endpoints return{" "}
            <span className="font-mono text-foreground">X-API-Version</span> headers.
          </p>
          <div className="space-y-4">
            <EndpointCard
              method="GET"
              path="/v1/{sport}/status"
              description="Pipeline health check for the given sport. Returns operational status and lists active endpoints. No authentication required."
              tier="PUBLIC"
              requestCode="GET /v1/nba/status"
              responseCode={STATUS_RESPONSE}
              endpointKey="status"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/probabilities"
              description="Pattern-driven score projections and win probabilities for today's games. Includes projected home/away scores, predicted spread, O/U line, confidence level, our model's win probabilities per side, and key factors."
              tier="FREE + PRO"
              requestCode={PROBS_REQUEST}
              responseCode={PROBS_RESPONSE}
              endpointKey="probabilities"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/patterns"
              description="Team betting pattern intelligence for today's matchups — ATS records, rest-day scoring splits, opponent-strength splits, and last-10 form data validated against historical results."
              tier="FREE + PRO"
              requestCode={PATTERNS_REQUEST}
              responseCode={PATTERNS_RESPONSE}
              endpointKey="patterns"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/historical"
              description="Past prediction results with graded outcomes. Includes our model's win probabilities per side and Brier score contribution per result. Use for back-testing, model calibration, and accuracy tracking."
              tier="FREE + PRO"
              params={[
                { name: "limit", type: "integer", description: "1–500, default 10" },
                { name: "offset", type: "integer", description: "Pagination offset, default 0" },
                { name: "season", type: "integer", description: "Filter by season year e.g. 2026" },
              ]}
              requestCode={HISTORICAL_REQUEST}
              responseCode={HISTORICAL_RESPONSE}
              endpointKey="historical"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/value-bets"
              description="Model-only high-confidence signals — games where our pattern intelligence produces a strong directional pick. No odds input required."
              tier="PRO ONLY"
              requestCode={VALUEBETS_GET_REQUEST}
              responseCode={VALUEBETS_GET_RESPONSE}
              endpointKey="value-bets-get"
            />
            <EndpointCard
              method="POST"
              path="/v1/{sport}/value-bets"
              description="POST your bookmaker's decimal odds to get value-bet edges. We compare our projected probabilities against the implied odds you supply and surface markets where the model has an edge."
              tier="PRO ONLY"
              note="Bring your own odds — POST decimal odds per game to unlock edge calculations against the market."
              requestCode={VALUEBETS_POST_REQUEST}
              responseCode={VALUEBETS_RESPONSE}
              endpointKey="value-bets-post"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/player-props"
              description="Validated OVER/UNDER player prop projections per player, per game — with confidence scores, recent-form context, and rationale for targeted markets."
              tier="PRO ONLY"
              requestCode={PLAYERPROPS_REQUEST}
              responseCode={PLAYERPROPS_RESPONSE}
              endpointKey="player-props"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/signals"
              description="Consolidated trading signal per game — one call returns pick, edge %, Kelly fraction, signal strength, ATS trend, top prop tip, and our model's win probabilities per side. Designed for automated betting systems."
              tier="PRO ONLY"
              requestCode={SIGNALS_REQUEST}
              responseCode={SIGNALS_RESPONSE}
              endpointKey="signals"
            />
            <EndpointCard
              method="GET"
              path="/v1/signals/today"
              description="Cross-sport best signals for today — aggregates all active sports, sorts by edge %, and returns the top 20. Each signal includes a sport field. Ideal for scanning every market in a single call."
              tier="PRO ONLY"
              note="No sport prefix required. Results are edge-sorted across all 7 active sports."
              requestCode={SIGNALS_TODAY_REQUEST}
              responseCode={SIGNALS_TODAY_RESPONSE}
              endpointKey="signals-today"
            />
          </div>
        </section>

        {/* Value Bets Explainer — compact callout */}
        <div className="border border-border rounded-md p-4 bg-muted/20 -mt-8">
          <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-3">How edge is calculated</p>
          <div className="flex flex-wrap gap-6 items-start">
            <div className="space-y-1 font-mono text-sm">
              <p className="text-foreground">edge = model_prob − implied_prob</p>
              <p className="text-muted-foreground text-xs">implied_prob = 1 / decimal_odds (after vig)</p>
            </div>
            <div className="flex gap-2 flex-wrap text-xs">
              {[
                { label: "HIGH", range: ">7%" },
                { label: "MEDIUM", range: "4–7%" },
                { label: "LOW", range: "<4%" },
              ].map(c => (
                <div key={c.label} className="flex items-center gap-1.5 bg-muted rounded-md px-2 py-1">
                  <span className="font-mono font-semibold text-foreground">{c.label}</span>
                  <span className="text-muted-foreground">{c.range}</span>
                </div>
              ))}
            </div>
            <div className="text-xs font-mono text-muted-foreground">
              <span className="text-foreground">e.g.</span> Model 61.4% · Market 53.5% → <span className="text-foreground">+7.9% HIGH</span>
            </div>
          </div>
        </div>

        {/* Trading Bot */}
        <section id="trading-bot" data-testid="section-trading-bot" className="border-y py-8">
          <h2 className="font-mono text-xl font-semibold mb-2">Building a Trading Bot</h2>
          <p className="text-sm text-muted-foreground mb-6 max-w-2xl">
            The <span className="font-mono text-foreground">/signals</span> endpoint consolidates every piece of intelligence into one response per game — pick, edge, Kelly stake size, ATS trend, and timing. Built for bots that poll on a schedule and act without human review.
          </p>
          <div className="border border-border rounded-md divide-y divide-border mb-6">
            {[
              { label: "signal_strength", desc: "0–100 composite. Filter ≥ 70 for high-conviction picks." },
              { label: "kelly_fraction", desc: "Multiply by bankroll → suggested stake. Capped at 25%." },
              { label: "minutes_to_start", desc: "Skip < 5 min or prioritise early markets." },
            ].map(f => (
              <div key={f.label} className="flex items-baseline gap-3 px-4 py-2.5">
                <span className="font-mono text-xs text-foreground shrink-0">{f.label}</span>
                <span className="text-xs text-muted-foreground">{f.desc}</span>
              </div>
            ))}
          </div>
          <Tabs defaultValue="bot-js">
            <TabsList className="mb-3">
              <TabsTrigger value="bot-js" className="font-mono text-xs">JavaScript</TabsTrigger>
            </TabsList>
            <TabsContent value="bot-js" className="mt-0">
              <CodeBlock code={BOT_EXAMPLE_JS} language="javascript" />
            </TabsContent>
          </Tabs>
          <div className="mt-4 border-t pt-4">
            <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-3">Rate limit headers on every response</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              {[
                { header: "X-RateLimit-Limit", desc: "Max requests per hour for your tier" },
                { header: "X-RateLimit-Remaining", desc: "Requests remaining in current window" },
                { header: "X-RateLimit-Reset", desc: "Unix epoch seconds when the current hour window resets" },
              ].map(h => (
                <div key={h.header} className="bg-muted/40 rounded-md p-3">
                  <p className="font-mono text-xs text-foreground mb-1">{h.header}</p>
                  <p className="text-xs text-muted-foreground">{h.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <PricingSection scrollTo={scrollTo} />

        {/* Authentication */}
        <section id="auth">
          <div className="border-t pt-10">
            <h2 className="font-mono text-xl font-semibold mb-1">Authentication</h2>
            <p className="text-sm text-muted-foreground mb-4">
              All requests require an{" "}
              <span className="font-mono text-foreground">x-api-key</span> header.
            </p>
            <CodeBlock code={AUTH_CODE} language="bash" className="mb-6 max-w-sm" />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 pr-4 font-mono text-xs text-muted-foreground uppercase tracking-wide">
                      Status
                    </th>
                    <th className="text-left py-2 pr-4 font-mono text-xs text-muted-foreground uppercase tracking-wide">
                      Code
                    </th>
                    <th className="text-left py-2 font-mono text-xs text-muted-foreground uppercase tracking-wide">
                      Meaning
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {ERROR_CODES.map(e => (
                    <tr key={e.code}>
                      <td className="py-2.5 pr-4 font-mono text-sm">{e.status}</td>
                      <td className="py-2.5 pr-4 font-mono text-sm text-muted-foreground">
                        {e.code}
                      </td>
                      <td className="py-2.5 text-muted-foreground">{e.meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Active Sports */}
        <section id="roadmap" data-testid="section-roadmap">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="font-mono text-xl font-semibold mb-1">Active Sports</h2>
              <p className="text-sm text-muted-foreground">
                All 7 leagues are live and fully covered — same endpoints, same auth, swap the slug.
              </p>
            </div>
            <div className="flex items-center gap-2 bg-green-500/10 border border-green-500/20 rounded-md px-3 py-1.5">
              <span className="h-2 w-2 rounded-full bg-green-500 shrink-0 animate-pulse" />
              <span className="text-xs font-mono text-green-400 font-semibold">7 / 7 live</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-8">
            {SPORTS.map(sport => (
              <div
                key={sport.slug}
                className={`border rounded-md p-4 ${sport.color}`}
                data-testid={`card-sport-${sport.slug}`}
              >
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className={`h-2 w-2 rounded-full shrink-0 ${sport.dot}`} />
                      <span className="font-mono font-bold text-sm">{sport.name}</span>
                      <Badge variant="outline" className="font-mono text-[9px] uppercase px-1.5 py-0 border-current opacity-60">
                        live
                      </Badge>
                    </div>
                    <p className="text-xs opacity-70 pl-4">{sport.fullName} · {sport.region}</p>
                  </div>
                  <code className="text-[10px] font-mono opacity-50 bg-background/30 rounded px-1.5 py-0.5 shrink-0">
                    /v1/{sport.slug}/…
                  </code>
                </div>
                <div className="flex flex-wrap gap-1">
                  {sport.endpoints.map(ep => (
                    <span
                      key={ep}
                      className="text-[9px] font-mono bg-background/25 rounded px-1.5 py-0.5 opacity-80"
                    >
                      {ep}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="border border-border rounded-md p-4 bg-muted/20">
            <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-3">Endpoint coverage — all 7 sports</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
              {[
                { ep: "probabilities", tier: "Free", desc: "Win prob, spread & over/under projections" },
                { ep: "patterns", tier: "Free", desc: "ATS trends, rest splits, strength splits" },
                { ep: "historical", tier: "Free", desc: "Past predictions and graded results" },
                { ep: "signals", tier: "Pro", desc: "Pick, edge %, Kelly fraction, signal strength" },
                { ep: "player-props", tier: "Pro", desc: "OVER/UNDER props with confidence score" },
                { ep: "value-bets", tier: "Pro", desc: "POST your odds → get edge % back" },
              ].map(({ ep, tier, desc }) => (
                <div key={ep} className="flex items-start gap-2">
                  <Badge
                    variant={tier === "Pro" ? "default" : "secondary"}
                    className="font-mono text-[9px] uppercase shrink-0 mt-0.5"
                  >
                    {tier}
                  </Badge>
                  <div>
                    <span className="font-mono text-xs text-foreground">{ep}</span>
                    <span className="text-xs text-muted-foreground"> — {desc}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Footer CTA */}
      <div className="bg-muted border-t mt-8">
        <div className="max-w-5xl mx-auto px-4 py-10 text-center">
          <p className="font-mono text-xl font-semibold mb-2">
            7 sports. One integration.
          </p>
          <p className="text-muted-foreground text-sm">
            Swap the sport slug. All signal endpoints share the same auth and URL pattern.
          </p>
        </div>
      </div>
    </div>
  );
}
