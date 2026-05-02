import { usePageMeta } from "@/hooks/usePageMeta";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Brain,
  Target,
  TrendingUp,
  Shield,
  Zap,
  BarChart3,
  Users,
  Trophy,
  Cpu,
  Database,
  LineChart,
  Activity,
  FlaskConical,
  GitBranch,
  Globe,
  Layers,
  Lock,
  Map,
  Radio,
  Repeat,
  Star,
  ChevronRight,
  Sigma,
  Code2,
} from "lucide-react";

const TOC = [
  { id: "executive-summary", label: "Executive Summary" },
  { id: "the-machine", label: "The Machine" },
  { id: "ml-pipeline", label: "ML Pipeline" },
  { id: "player-props", label: "Player Prop Engine" },
  { id: "data-pipeline", label: "Data Pipeline" },
  { id: "leagues", label: "Leagues & Coverage" },
  { id: "calibration", label: "Calibration & Accuracy" },
  { id: "platform", label: "Platform Features" },
  { id: "community", label: "Community & Gamification" },
  { id: "roadmap", label: "Roadmap" },
  { id: "architecture", label: "Technical Architecture" },
  { id: "philosophy", label: "Philosophy & Ethics" },
];

function SectionHeader({ id, icon: Icon, title, subtitle }: { id: string; icon: any; title: string; subtitle?: string }) {
  return (
    <div id={id} className="scroll-mt-20 space-y-1 pt-2">
      <div className="flex items-center gap-3">
        <div className="flex items-center justify-center w-9 h-9 rounded-md bg-primary/10 text-primary shrink-0">
          <Icon className="w-4 h-4" />
        </div>
        <h2 className="text-xl font-mono font-bold tracking-tight">{title}</h2>
      </div>
      {subtitle && <p className="text-sm text-muted-foreground font-mono ml-12">{subtitle}</p>}
    </div>
  );
}

function FactorCard({ icon: Icon, title, body }: { icon: any; title: string; body: string }) {
  return (
    <div className="flex gap-4 p-4 rounded-md border bg-card">
      <div className="shrink-0 mt-0.5">
        <Icon className="w-4 h-4 text-muted-foreground" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-mono font-semibold">{title}</p>
        <p className="text-xs font-mono text-muted-foreground leading-relaxed">{body}</p>
      </div>
    </div>
  );
}

function DataBadge({ label, color }: { label: string; color: string }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-mono font-semibold ${color}`}>
      {label}
    </span>
  );
}

function RoadmapItem({ phase, title, items, active, done }: { phase: string; title: string; items: string[]; active?: boolean; done?: boolean }) {
  return (
    <div className={`relative pl-6 pb-8 border-l-2 last:pb-0 last:border-l-transparent ${active ? "border-primary" : done ? "border-primary/40" : "border-border"}`}>
      <div className={`absolute -left-[9px] top-0 w-4 h-4 rounded-full border-2 ${active ? "bg-primary border-primary" : done ? "bg-primary/30 border-primary/40" : "bg-background border-border"}`} />
      <div className="space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant={active ? "default" : "outline"} className="font-mono text-xs">{phase}</Badge>
          <span className="font-mono font-semibold text-sm">{title}</span>
        </div>
        <ul className="space-y-1">
          {items.map((item, i) => (
            <li key={i} className="flex items-start gap-2 text-xs font-mono text-muted-foreground">
              <ChevronRight className="w-3 h-3 mt-0.5 shrink-0 text-muted-foreground/50" />
              {item}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function Whitepaper() {
  usePageMeta(
    "Technical Whitepaper",
    "How The Machine works. Methodology, ML pipeline, player prop engine, and data architecture behind PuntersForecast.",
    "/whitepaper"
  );
  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-5xl mx-auto px-4 py-10 lg:flex lg:gap-12">

        <aside className="hidden lg:block w-52 shrink-0">
          <div className="sticky top-6 space-y-1">
            <p className="text-xs font-mono font-semibold text-muted-foreground uppercase tracking-widest mb-3 px-2">Contents</p>
            {TOC.map((item) => (
              <button
                key={item.id}
                onClick={() => scrollTo(item.id)}
                className="w-full text-left px-2 py-1.5 rounded text-xs font-mono text-muted-foreground hover-elevate transition-colors"
              >
                {item.label}
              </button>
            ))}
          </div>
        </aside>

        <main className="flex-1 min-w-0 space-y-12">

          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline" className="font-mono text-xs">Technical Whitepaper v2.2</Badge>
              <Badge variant="outline" className="font-mono text-xs">May 2026</Badge>
            </div>
            <h1 className="text-4xl font-mono font-bold tracking-tight">PuntersForecast</h1>
            <p className="text-lg font-mono text-muted-foreground">
              AI-Powered Sports Prediction Platform
            </p>
            <p className="text-sm font-mono text-muted-foreground border rounded-md p-3 bg-muted/30">
              This document describes the methodology, architecture, and philosophy behind the PuntersForecast prediction engine.
              It is intended for users, partners, and developers seeking to understand how The Machine works.
            </p>
          </div>

          <Separator />

          {/* EXECUTIVE SUMMARY */}
          <section className="space-y-5">
            <SectionHeader id="executive-summary" icon={Brain} title="Executive Summary" />
            <div className="font-mono text-sm leading-relaxed space-y-4 text-foreground/80">
              <p>
                PuntersForecast is an advanced sports prediction platform that combines proprietary machine learning models,
                statistical pattern recognition, and real-time analytics to generate daily match predictions across
                seven professional leagues — NBA, EPL, NFL, MLB, AFL, NHL, and NRL.
              </p>
              <p>
                At its core is <strong className="text-foreground">The Machine</strong> — a multi-factor prediction engine that synthesises Elo ratings,
                rest differentials, injury impact scores, travel fatigue, head-to-head history, and form streaks
                into a single calibrated win probability. Every prediction is accompanied by an AI-generated rationale
                that explains the key drivers in plain language.
              </p>
              <p>
                The Machine also powers a player prop prediction layer: for each upcoming match, it selects the
                highest-confidence player prop bets by analysing historical performance patterns, matchup-specific
                tendencies, and statistical significance thresholds — all calibrated per league and per sport.
              </p>
              <p>
                Unlike traditional sports analysis tools, PuntersForecast is built around the concept of
                <em> intelligence derived from data</em> — the platform owns the models, the pattern signals,
                the Elo ratings, and the calibrated predictions it generates. These are not raw data
                redistributed from third parties; they are original analytical outputs trained on years of
                historical results.
              </p>
              <p>
                The platform is also a community. Users engage with The Machine by agreeing or disagreeing
                with its picks, building accuracy track records, climbing leaderboards, and competing in
                monthly prediction challenges.
              </p>
            </div>
          </section>

          <Separator />

          {/* THE MACHINE */}
          <section className="space-y-5">
            <SectionHeader
              id="the-machine"
              icon={Cpu}
              title="The Machine"
              subtitle="A multi-factor predictive intelligence engine"
            />
            <div className="font-mono text-sm leading-relaxed text-foreground/80 space-y-4">
              <p>
                The Machine is the name given to the end-to-end prediction pipeline. It runs once per day
                for every upcoming match and produces a winner prediction, a confidence percentage, a projected
                final score, spread estimate, and over/under total — all from a unified model.
              </p>
              <p>
                The Machine generates its rationale using a large language model, summarising the key data
                signals into bullet-point reasoning that is visible directly on the match detail page.
                The entire pipeline from raw data ingestion to published prediction is automated.
              </p>
              <p>
                Each of the seven active leagues runs through its own trained model instance with
                sport-specific feature engineering, K-factor tuning, and minimum sample thresholds
                calibrated to that league's season length and data availability.
              </p>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <FactorCard
                icon={TrendingUp}
                title="Elo Rating System"
                body="Proprietary Elo implementation with sport-specific K-factors and home-court/field adjustments. Updated after every match result. Serves as the foundational team strength signal across all seven leagues."
              />
              <FactorCard
                icon={Activity}
                title="Rest Curve Analysis"
                body="Non-linear rest modeling that captures both back-to-back fatigue and diminishing returns from extended rest. Each sport has individually calibrated rest curves."
              />
              <FactorCard
                icon={Zap}
                title="Travel Fatigue Factor"
                body="Quantifies performance degradation from consecutive away games, incorporating time zone crossings and total kilometres travelled across road trips."
              />
              <FactorCard
                icon={Shield}
                title="Injury Impact Scoring"
                body="Player Plus/Minus Impact system that estimates a team's win probability shift when key players are injured, doubtful, or rested — derived from historical lineup data."
              />
              <FactorCard
                icon={Repeat}
                title="Head-to-Head Edge"
                body="Weighted historical matchup records with recency bias applied. Venue-specific H2H outcomes are tracked separately from neutral-site results."
              />
              <FactorCard
                icon={Radio}
                title="Form Streak Signals"
                body="Recent form is extracted from the last 5–10 games with exponential decay weighting. Momentum signals are integrated as a modifier on the base prediction."
              />
            </div>
          </section>

          <Separator />

          {/* ML PIPELINE */}
          <section className="space-y-5">
            <SectionHeader
              id="ml-pipeline"
              icon={FlaskConical}
              title="ML Pipeline"
              subtitle="From raw signals to calibrated confidence"
            />
            <div className="font-mono text-sm leading-relaxed text-foreground/80 space-y-4">
              <p>
                Each factor above is computed as a differential — the home team's value minus the away team's value.
                These differentials are the feature vector fed into the ML model. All features are normalised
                before training. Model coefficients are stored and retrieved per league, ensuring that no league's
                training data contaminates another's learned weights.
              </p>
            </div>
            <div className="space-y-3">
              {[
                {
                  step: "01",
                  title: "Feature Extraction",
                  body: "Elo delta, rest differential, injury impact delta, travel fatigue delta, H2H edge, form differential, and venue-specific home advantage are computed per match. Each league's feature set is independently normalised.",
                },
                {
                  step: "02",
                  title: "Per-League Logistic Regression",
                  body: "A trained logistic regression classifier takes the normalised feature vector and outputs a raw win probability. Model coefficients are stored per league and per season — meaning the NBA model never influences the AFL model's weights, and season transitions begin with appropriately high uncertainty.",
                },
                {
                  step: "03",
                  title: "Bayesian Reliability Weighting",
                  body: "The raw probability is adjusted by a league-specific reliability score — a Bayesian estimate of how well the model has been performing in that sport recently. New seasons start with higher uncertainty and wider credible intervals.",
                },
                {
                  step: "04",
                  title: "Isotonic Calibration",
                  body: "Post-processing calibration using isotonic regression ensures the output confidence percentages are meaningful — a 70% confidence should resolve correctly ~70% of the time over large sample sizes.",
                },
                {
                  step: "05",
                  title: "Monte Carlo Score Projection",
                  body: "10,000 simulated game outcomes generate a score distribution. The median projected score and confidence interval are surfaced to users. Spread and over/under estimates are derived from this distribution.",
                },
                {
                  step: "06",
                  title: "Player Prop Pattern Integration",
                  body: "Statistically significant player performance patterns — detected via chi-square testing against historical baselines — are fed into the prop selection engine as confidence modifiers. Patterns with p < 0.05 and a minimum sample of games contribute a net differential adjustment (capped at ±3 points) to the player's prop projection.",
                },
                {
                  step: "07",
                  title: "LLM Rationale Generation",
                  body: "A large language model (Llama-3.3-70B via Groq) synthesises the data signals, injury context, and news into a concise, readable explanation of why The Machine made its pick.",
                },
              ].map(({ step, title, body }) => (
                <div key={step} className="flex gap-4 p-4 rounded-md border bg-card">
                  <div className="font-mono text-xs font-bold text-muted-foreground/50 pt-0.5 shrink-0 w-6">{step}</div>
                  <div className="space-y-1">
                    <p className="text-sm font-mono font-semibold">{title}</p>
                    <p className="text-xs font-mono text-muted-foreground leading-relaxed">{body}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <Separator />

          {/* PLAYER PROP ENGINE */}
          <section className="space-y-5">
            <SectionHeader
              id="player-props"
              icon={Sigma}
              title="Player Prop Engine"
              subtitle="Statistical pattern detection across all seven sports"
            />
            <div className="font-mono text-sm leading-relaxed text-foreground/80 space-y-4">
              <p>
                The player prop engine analyses every eligible player in an upcoming match and selects the
                highest-confidence prop bets based on detected statistical patterns. Each sport has its own
                set of tracked stat types, significance thresholds, and minimum context game requirements.
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <FactorCard
                icon={FlaskConical}
                title="Pattern Detection"
                body="Chi-square tests measure whether a player's performance in specific matchup contexts (home/away, rest days, opponent defensive rank) deviates significantly from their season baseline. Only patterns reaching p < 0.05 with sufficient sample size are promoted."
              />
              <FactorCard
                icon={BarChart3}
                title="Sport-Specific Stat Types"
                body="NBA: points, rebounds, assists, threes. Soccer: goals, shots, passes. AFL: disposals, tackles. NHL: hockey points. NRL: tackles. Each sport tracks the stats available in the player game log schema."
              />
              <FactorCard
                icon={Target}
                title="Prop Line Selection"
                body="The system selects the statistic with the strongest detected pattern as the primary prop, with a secondary stat considered for sports with multi-stat patterns (e.g., AFL tackles alongside disposals). Prop lines are set at the player's rolling season average."
              />
              <FactorCard
                icon={TrendingUp}
                title="Confidence Scoring"
                body="Each prop is scored from 0–100 based on pattern strength, sample size, recency of the pattern, and home/away split. The top props by confidence are surfaced on the match detail page."
              />
              <FactorCard
                icon={Layers}
                title="Net Differential Adjustment"
                body="Pattern signals adjust the raw prop projection by up to ±3 points (tiered: strong ≥ 0.30 → ±1.5, medium ≥ 0.20 → ±1.0, weak ≥ 0.12 → ±0.5). This keeps projections anchored to reality while reflecting genuine matchup edges."
              />
              <FactorCard
                icon={Activity}
                title="Team Pattern Analysis"
                body="Beyond individual players, the engine analyses team-level tendencies — how a given opponent's defensive style consistently elevates or suppresses specific stat categories — and incorporates this as a context signal for prop selection."
              />
            </div>
          </section>

          <Separator />

          {/* DATA PIPELINE */}
          <section className="space-y-5">
            <SectionHeader
              id="data-pipeline"
              icon={Database}
              title="Data Pipeline"
              subtitle="How raw information becomes prediction inputs"
            />
            <div className="font-mono text-sm leading-relaxed text-foreground/80 space-y-4">
              <p>
                PuntersForecast ingests data from multiple sports data providers and statistical databases
                across all supported leagues. All raw data is stored internally and processed through the
                feature extraction layer — no raw third-party data is exposed to users directly.
              </p>
              <p>
                The following categories of data are ingested and processed:
              </p>
            </div>
            <div className="space-y-2">
              {[
                {
                  badge: { label: "LIVE", color: "bg-green-500/10 text-green-600 dark:text-green-400" },
                  title: "Real-Time Score & Play-by-Play Feeds",
                  body: "Live scores, game status, and play-by-play events updated every minute during active matches. Used to update Elo ratings and trigger post-mortem analysis when a game concludes.",
                },
                {
                  badge: { label: "HISTORICAL", color: "bg-blue-500/10 text-blue-600 dark:text-blue-400" },
                  title: "Multi-Season Historical Results",
                  body: "Multiple seasons of match results, venue data, team records, and head-to-head history per league. This corpus is the foundation for model training and Elo initialisation across all seven leagues.",
                },
                {
                  badge: { label: "ROSTER", color: "bg-purple-500/10 text-purple-600 dark:text-purple-400" },
                  title: "Player & Injury Data",
                  body: "Active roster composition, injury status (Out / Doubtful / Questionable), and historical player impact scores. Automated for NBA; curated for other leagues by the platform's moderation team.",
                },
                {
                  badge: { label: "STATS", color: "bg-orange-500/10 text-orange-600 dark:text-orange-400" },
                  title: "Advanced Team & Player Statistics",
                  body: "Offensive and defensive ratings, efficiency metrics, shot-zone data, and pace of play statistics. Player game logs are stored per match for prop pattern analysis across all sports.",
                },
                {
                  badge: { label: "CONTEXT", color: "bg-muted text-muted-foreground" },
                  title: "News & Contextual Intelligence",
                  body: "Real-time news search integration for breaking lineup changes, travel disruptions, and off-field factors. This context is fed to the LLM rationale generator.",
                },
                {
                  badge: { label: "VERIFIED", color: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
                  title: "Verified Player Pool",
                  body: "Box-score-confirmed rosters are pulled from per-league player game logs (NBA, NFL, MLB, NHL, AFL, NRL) and injected into every prediction prompt. The model is constrained to reason only about players who have actually appeared for the team in the recent past — eliminating cross-team player hallucinations entirely. NHL and MLB run an idempotent backfill on every deployment so the pool is populated immediately, not eventually.",
                },
                {
                  badge: { label: "TELEMETRY", color: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400" },
                  title: "Ingestion Observability",
                  body: "Every external data feed records each run to an internal ingestion-runs table — source, status, row count, duration, error message. An admin-only health dashboard surfaces last-24h success rate per source with green/amber/red status, so a silently-broken feed is visible within minutes instead of weeks.",
                },
              ].map(({ badge, title, body }, i) => (
                <div key={i} className="flex gap-4 p-4 rounded-md border bg-card">
                  <div className="shrink-0 pt-0.5">
                    <DataBadge label={badge.label} color={badge.color} />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-mono font-semibold">{title}</p>
                    <p className="text-xs font-mono text-muted-foreground leading-relaxed">{body}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <Separator />

          {/* LEAGUES */}
          <section className="space-y-5">
            <SectionHeader
              id="leagues"
              icon={Globe}
              title="Leagues & Coverage"
              subtitle="Current sports coverage and data depth"
            />
            <div className="space-y-2">
              {[
                { league: "NBA", sport: "Basketball", note: "Player props, injury automation, advanced box scores, shot zones, four-factor analysis, per-league ML coefficients" },
                { league: "EPL", sport: "Football", note: "xG data, team form, injury tracking, H2H history, Elo ratings, soccer-specific prop patterns (goals, shots, passes)" },
                { league: "NFL", sport: "American Football", note: "Team stats, injury reports, venue-specific home advantage, rest curves, per-league model instance" },
                { league: "MLB", sport: "Baseball", note: "Team stats, pitcher-specific impact, barrel rate and K-BB% analysis, per-league ML coefficients" },
                { league: "AFL", sport: "Australian Football", note: "Squiggle-informed tips, venue travel barriers, quarter-by-quarter analysis, disposal and tackle prop patterns" },
                { league: "NHL", sport: "Ice Hockey", note: "Team stats, Elo ratings, hockey points prop patterns, per-league ML model instance" },
                { league: "NRL", sport: "Rugby League", note: "National Rugby League — team stats, Elo ratings, tackle and try prop patterns, per-league ML model instance" },
              ].map(({ league, sport, note }) => (
                <div key={league} className="flex items-start gap-4 p-3 rounded-md border bg-card">
                  <div className="w-20 shrink-0">
                    <Badge variant="default" className="font-mono text-xs w-full justify-center">
                      {league}
                    </Badge>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-0.5">
                      <span className="text-sm font-mono font-semibold">{sport}</span>
                      <span className="text-xs font-mono text-green-600 dark:text-green-400">Live</span>
                    </div>
                    <p className="text-xs font-mono text-muted-foreground">{note}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <Separator />

          {/* CALIBRATION */}
          <section className="space-y-5">
            <SectionHeader
              id="calibration"
              icon={LineChart}
              title="Calibration & Accuracy"
              subtitle="Statistical rigour behind the confidence scores"
            />
            <div className="grid gap-3 md:grid-cols-2">
              <FactorCard
                icon={Target}
                title="Calibration Goal"
                body="A prediction at 65% confidence should win approximately 65% of the time across a large sample. Calibration is validated continuously as results come in across all seven leagues."
              />
              <FactorCard
                icon={FlaskConical}
                title="Isotonic Regression"
                body="Post-hoc calibration maps raw model probabilities to empirically correct frequencies, removing systematic over- or under-confidence."
              />
              <FactorCard
                icon={Layers}
                title="Per-League Bayesian Reliability"
                body="Each league maintains its own reliability score. A model performing well in the NBA does not inflate confidence in a lower-data league like NRL. Early season predictions carry appropriate uncertainty."
              />
              <FactorCard
                icon={BarChart3}
                title="Track Record Transparency"
                body="All historical predictions and outcomes are stored and visible. Accuracy by league, market, and confidence band is tracked continuously and published to users."
              />
            </div>
          </section>

          <Separator />

          {/* PLATFORM FEATURES */}
          <section className="space-y-5">
            <SectionHeader
              id="platform"
              icon={Layers}
              title="Platform Features"
              subtitle="What PuntersForecast offers users"
            />
            <div className="grid gap-4 md:grid-cols-2">
              {[
                {
                  icon: Brain,
                  title: "Daily AI Predictions",
                  items: ["Winner pick with confidence score", "Projected final score", "Spread estimate", "Over/under total", "AI-written rationale", "Coverage across 7 leagues"],
                },
                {
                  icon: Sigma,
                  title: "Player Prop Predictions",
                  items: ["High-confidence player prop picks", "Pattern-backed reasoning per prop", "Primary and secondary stat analysis", "Matchup-specific context factors", "Available for all seven sports"],
                },
                {
                  icon: Target,
                  title: "Agree / Disagree System",
                  items: ["React to The Machine's pick", "Track your personal accuracy", "See community consensus post-pick", "Build your prediction history"],
                },
                {
                  icon: BarChart3,
                  title: "Analytics & Power Rankings",
                  items: ["Elo-based team power rankings", "Team detail pages with stats", "Prediction accuracy by league", "Factor weight transparency"],
                },
                {
                  icon: Radio,
                  title: "Live Match Features",
                  items: ["Real-time score updates", "Play-by-play integration", "Live match chat rooms", "Post-mortem analysis after final whistle"],
                },
                {
                  icon: Globe,
                  title: "Multi-Sport Coverage",
                  items: ["7 leagues, 7 sports", "NBA, NFL, MLB, NHL", "EPL, AFL, NRL"],
                },
                {
                  icon: Code2,
                  title: "Developer API",
                  items: ["REST API — probabilities, patterns, signals, props", "Value-bet endpoint with Kelly fraction output", "Trading bot signals with line movement detection", "Free tier (100 req/hr) · Paid plans from $19/mo (1 sport), $39 (2–3 sports), $59 (4–7 sports, 2,000 req/hr) — every paid plan includes a 14-day free trial, $0 charged until day 14, cancel anytime", "Rate-limit headers on every response"],
                },
              ].map(({ icon: Icon, title, items }) => (
                <div key={title} className="p-4 rounded-md border bg-card space-y-3">
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-muted-foreground" />
                    <span className="font-mono font-semibold text-sm">{title}</span>
                  </div>
                  <ul className="space-y-1">
                    {items.map((item, i) => (
                      <li key={i} className="flex items-start gap-2 text-xs font-mono text-muted-foreground">
                        <ChevronRight className="w-3 h-3 mt-0.5 shrink-0 text-muted-foreground/40" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          <Separator />

          {/* COMMUNITY */}
          <section className="space-y-5">
            <SectionHeader
              id="community"
              icon={Users}
              title="Community & Gamification"
              subtitle="Turning prediction into a competitive sport"
            />
            <div className="font-mono text-sm leading-relaxed text-foreground/80 space-y-4">
              <p>
                PuntersForecast treats prediction as a skill to be developed, tracked, and rewarded. The platform's
                gamification layer turns daily sports picks into a progression journey with real stakes.
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {[
                { icon: Star, title: "Star System", body: "Earn stars for correct predictions. Lose stars for wrong ones. Your star count determines your rank." },
                { icon: Trophy, title: "Rank Tiers", body: "Progress from Rookie to Prophet through 10+ rank tiers, each with a unique badge and status." },
                { icon: Map, title: "Monthly Competitions", body: "Compete globally each month. Top predictors claim prizes and permanent recognition in the Victory Log." },
                { icon: GitBranch, title: "Streak Tracking", body: "Win streaks unlock bonus stars and achievement badges. Streak protection is available for premium subscribers." },
                { icon: Users, title: "Social Layer", body: "Follow other predictors, view their pick history, send direct messages, and compare accuracy on leaderboards." },
                { icon: Radio, title: "Match Chats", body: "Every match has a live chat room. Discuss picks, react to plays, and celebrate or commiserate in real time." },
              ].map(({ icon: Icon, title, body }) => (
                <div key={title} className="p-4 rounded-md border bg-card space-y-2">
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-muted-foreground" />
                    <span className="font-mono font-semibold text-sm">{title}</span>
                  </div>
                  <p className="text-xs font-mono text-muted-foreground leading-relaxed">{body}</p>
                </div>
              ))}
            </div>
          </section>

          <Separator />

          {/* ROADMAP */}
          <section className="space-y-6">
            <SectionHeader
              id="roadmap"
              icon={Map}
              title="Roadmap"
              subtitle="Where PuntersForecast is headed"
            />
            <div className="pl-4">
              <RoadmapItem
                phase="Stage 1 — Complete"
                title="Platform & Full League Coverage"
                done
                items={[
                  "Daily predictions across all 7 leagues: NBA, EPL, NFL, MLB, AFL, NHL, NRL",
                  "Per-league ML model instances with isolated coefficient storage",
                  "Player prop engine with sport-specific pattern detection",
                  "Community features: star system, rank tiers, leaderboards, match chat",
                  "Agree/Disagree system with personal accuracy tracking",
                ]}
              />
              <RoadmapItem
                phase="Stage 2 — Complete"
                title="Accuracy Validation & API Launch"
                done
                items={[
                  "Premium subscription with deep analysis and betting projections",
                  "Public accuracy track record — 6-month rolling report per league",
                  "Player props expanded: broader sport coverage and more stat types",
                  "Mobile app (Android / iOS via PWA and Capacitor)",
                  "PuntersForecast API launched — Free (100 req/hr) · Pro from $19/mo (tiered by sport count)",
                  "Developer portal with full endpoint documentation and trading bot examples",
                ]}
              />
              <RoadmapItem
                phase="Stage 3 — Now"
                title="Data Depth, Verified Rosters & Observability"
                active
                items={[
                  "Verified Player Pool grounding for every league with box-score data (NBA, NFL, MLB, NHL, AFL, NRL) — eliminates cross-team player hallucinations",
                  "Idempotent NHL & MLB player-stat backfill on every deployment, plus nightly top-up cron",
                  "Ingestion observability layer: per-feed success rate, last-error, and 24h health dashboard for staff",
                  "Webhook support for real-time prediction and result delivery",
                  "Player prop API endpoints with pattern signal detail",
                  "API tiers for media, fantasy, and institutional customers",
                ]}
              />
              <RoadmapItem
                phase="Stage 4 — Next"
                title="Cross-Sport Market Coverage & Late-Binding Lineups"
                items={[
                  "Spreads/totals + line-movement snapshots for all 7 leagues (currently moneyline-only outside NBA/EPL)",
                  "T-45min confirmed-lineup feeds with single-shot prediction refresh on lineup divergence",
                  "Per-sport referee / umpire bias features (home foul rate, strike-zone size, card frequency)",
                  "Static venue feature table wired into ML feature extraction (altitude, surface, dome, dimensions)",
                ]}
              />
              <RoadmapItem
                phase="Stage 5 — 2027"
                title="Partnerships & Global Expansion"
                items={[
                  "Additional leagues and global rugby/cricket coverage",
                  "White-label prediction feed for media partners",
                  "Advanced ML model publication (methodology paper)",
                  "Institutional data partnerships and B2B API licensing",
                ]}
              />
            </div>
          </section>

          <Separator />

          {/* ARCHITECTURE */}
          <section className="space-y-5">
            <SectionHeader
              id="architecture"
              icon={GitBranch}
              title="Technical Architecture"
            />
            <div className="rounded-md border bg-card overflow-hidden">
              {[
                { label: "Frontend", value: "React 18 + TypeScript + Vite" },
                { label: "Backend", value: "Node.js + Express.js" },
                { label: "Database", value: "PostgreSQL + Drizzle ORM" },
                { label: "AI Rationale", value: "Groq (Llama-3.3-70B)" },
                { label: "ML Models", value: "Per-league Logistic Regression + Isotonic Calibration + Monte Carlo (7 model instances)" },
                { label: "Player Props", value: "Chi-square pattern detection + prop selection engine with league-specific config" },
                { label: "Real-Time", value: "WebSocket Protocol" },
                { label: "Authentication", value: "Session-based with OIDC support" },
                { label: "Mobile", value: "Progressive Web App + Capacitor (Android / iOS)" },
                { label: "Infrastructure", value: "Autoscaling cloud deployment, global CDN" },
              ].map(({ label, value }, i, arr) => (
                <div
                  key={label}
                  className={`flex items-start justify-between gap-4 px-4 py-3 font-mono text-sm ${i < arr.length - 1 ? "border-b" : ""}`}
                >
                  <span className="text-muted-foreground text-xs shrink-0">{label}</span>
                  <span className="text-right text-xs">{value}</span>
                </div>
              ))}
            </div>
          </section>

          <Separator />

          {/* PHILOSOPHY */}
          <section className="space-y-5">
            <SectionHeader
              id="philosophy"
              icon={Lock}
              title="Philosophy & Ethics"
            />
            <div className="p-4 rounded-md border bg-muted/30">
              <p className="font-mono text-sm italic text-foreground/70 leading-relaxed">
                "The Machine predicts outcomes based on data and probability — not certainty.
                Sports are inherently unpredictable, and that's what makes them exciting.
                Our job is to quantify the edge, not eliminate the drama."
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <FactorCard
                icon={Shield}
                title="Transparency First"
                body="Factor weights and prediction methodology are visible to users. No black-box outputs — every pick includes a clear, readable rationale for why The Machine chose it."
              />
              <FactorCard
                icon={Users}
                title="Skill Over Luck"
                body="Progression is based entirely on prediction accuracy. There is no pay-to-win mechanic. Free users and premium users compete on the same leaderboard."
              />
              <FactorCard
                icon={Brain}
                title="Intelligence, Not Data"
                body="PuntersForecast owns the models, the Elo ratings, the calibrated predictions, and the pattern signals it generates. This is original analytical work, not data redistribution."
              />
              <FactorCard
                icon={Lock}
                title="Responsible Engagement"
                body="PuntersForecast is an entertainment and analytics platform. Predictions are for informational purposes only and should not be treated as financial or betting advice."
              />
            </div>
          </section>

          <Separator />

          <div className="text-center py-8 space-y-2">
            <p className="font-mono text-sm text-muted-foreground">PuntersForecast Whitepaper v2.2 — May 2026</p>
            <p className="font-mono text-xs text-muted-foreground">
              For inquiries, visit{" "}
              <a href="https://www.puntersforecast.com" className="underline hover:text-foreground transition-colors">
                www.puntersforecast.com
              </a>
            </p>
          </div>

        </main>
      </div>
    </div>
  );
}
