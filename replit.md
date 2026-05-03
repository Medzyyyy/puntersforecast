# PuntersForecast

### Overview
PuntersForecast is a sports analytics data centre — published model forecasts (NBA, EPL, NFL, MLB, AFL, NHL, NRL) framed as research outputs, not betting tips. Every forecast is graded after the final whistle, the model retrains daily on the wins and losses, and the calibration of the model is published openly at /calibration so users can see how confident the model has been versus how often it has been right. A gamified leaderboard layer (stars, streaks, weekly/monthly competitions) lets users compete by making their own forecasts alongside the model — independent forecasting, not following picks. Retro monochrome terminal aesthetic; multi-factor analytics engine combining Elo, isotonic calibration, logistic regression, Monte Carlo uncertainty, and player-impact adjustments.

### User Preferences
Preferred communication style: Simple, everyday language.

### System Architecture

#### Public Access Design
The platform allows complete browsing without login for viewing predictions, analysis, leaderboards, team profiles, analytics, and user profiles. Login is required for actions like making picks, following users, sending messages, match chat, claiming daily bounties, accessing notifications, and changing settings.

#### UI/UX Decisions
The platform features a retro monochrome, terminal-inspired design using monospace fonts and zero border radius. It's built with a custom design system based on Shadcn/ui and Radix UI primitives, optimized for mobile viewports. The deep dive pages utilize border-2 section panels with icon headers and sport-specific color coding. Verdict cards present structured edge breakdowns and player panels with pixel-style rating bars, while analysis renders in a terminal line-numbered style.

#### Technical Implementations
**Frontend:** React 18, TypeScript, Vite, Wouter for routing, TanStack Query for server state management, WebSockets for real-time updates, and Tailwind CSS.
**Backend:** Node.js, Express.js, TypeScript, and Drizzle ORM for type-safe PostgreSQL interactions. Authentication uses Replit Auth (OIDC) and Passport.js with session storage. It implements a RESTful API and WebSocket server.
**AI System:** Leverages Groq AI (Llama-3.3-70B-Versatile) for automated prediction and analysis. The analytics engine uses a weighted multi-factor model including Elo Rating System, Non-linear Rest Curve, Travel Fatigue Factor, Bayesian Reliability Scoring, Isotonic Calibration, Logistic Regression, Enhanced Player-Stats Analytics, and Monte Carlo Uncertainty Quantification. It includes an Automated ML Pipeline for daily model training, a Player Plus/Minus Impact System for injury adjustments, and Live Factor Weights Display.
**Data Flow:** Calibrated AI confidence is displayed and logged for metric computation and model retraining.
**Database:** PostgreSQL, hosted on Neon, managed by Drizzle ORM, supporting users, teams, matches, predictions, user picks, gamification, chat, and ML-specific data.

#### Feature Specifications
*   **Gamification:** A flat and fair star system for correct picks, with no multipliers, streak protection, or power-ups.
*   **Prediction System:** AI-driven daily match predictions for NBA, EPL, NFL, MLB, AFL, NHL, NRL with sport-specific analysis, projected scores, and tailored AI prompts. MLS, Bundesliga, La Liga, and UCL have been removed from the platform (no usable data feeds). NHL now uses the official NHL API (api-web.nhle.com) for match sync, live scores, and team stats instead of ESPN.
*   **Data-Integrity Cleanups (May 2026):** (a) Deleted 4 unsupported leagues (MLS / Bundesliga / La Liga / UCL) from code paths — non-EPL team-name maps stripped from `understat.ts` and `fbref.ts`; comments updated in `player-impact-calculator.ts`, `match-context.ts`, `score-calibration.ts`, `sports-api.ts`, `v1/services/sportsApiService.ts`. No DB rows existed for these leagues. (b) AFL ingestion guards numeric-only/single-character `nameRaw` cells at `afltables.ts:524`, preventing junk player rows like "211" or "33" from being persisted when afltables.com cell layouts shift; DB had 0 such rows. (c) Deleted phantom NBA team rows `Magic/Hornets` and `Nuggets/Timberwolves` (0 matches, 0 player_game_stats, 0 player_impact references — pure orphans). (d) Utah Hockey Club row already merged into Utah Mammoth (no action needed). (e) Tottenham EPL coverage verified — 7 games of stats, in-line with other top-6 clubs (Newcastle 7, Man City 7, Liverpool 6, Man Utd 5); not a gap. (f) Validator already strips fabricated player references via sentence-dropping (`player-name-validator.ts` lines 760-924) — no "a key player" / "Opposing team" placeholder text leaks into rendered analysis.
*   **Competitions:** Weekly and Monthly competitions with automated winner capture and leaderboard tracking.
*   **Daily Bounty:** A single daily task offering bonus stars.
*   **Social Interaction:** Real-time public match chat, direct messaging, notifications, and a public social feed with anonymous posting, threaded discussions, voting, and moderation.
*   **Data Management:** Automated cron jobs for data syncing, prediction generation, live score updates, and system resets.
*   **Betting Lab:** Experimental simulation for tracking hypothetical betting performance.
*   **GDPR Compliance:** Includes privacy policy, terms of service, cookie banner, data export, and account deletion.
*   **ML Monitoring Dashboard:** Full-stack dashboard for metrics trends, calibration curves, Elo rating trends, and an admin accuracy report (MAE, bias, margin calibration, O/U performance). Includes a score projection accuracy feedback loop.
*   **Admin/Moderator Dashboards (v2):** Redesigned with flat terminal-style UIs for managing users, staff, power tools, social posts, match chat, reports, and user search.
*   **Team Profile Pages:** Display Elo-based power ratings, match history, and Player Impact sections with importance ratings and injury alerts.
*   **CBS Sports-Inspired Power Rankings:** Displayed on the Analytics page with Elo ratings and "Biggest Movers".
*   **Live Injury Report:** Shows upcoming injuries for NBA/EPL/NFL/MLB, enriched with player importance ratings, and flagged for high impact absences.
*   **Explicit Injury Adjustments:** Predictions explicitly state estimated point deductions due to injured players.
*   **Player Statistics (NBA):** Detailed box scores for completed NBA games.
*   **Utility Assistance System:** Provides dynamic assistance to struggling users.
*   **NBA Prop Tips Feature:** Offers player prop tips with confidence percentages and rationale.
*   **Free AI Analysis:** Accessible to all visitors without login or subscription.
*   **Lineup Change Detection & Re-vote Window (Task #163):** A 30-minute cron job monitors injury feeds (ESPN) for NBA, NFL, NHL, MLB, EPL matches within 48h that already have picks. When a key player is newly ruled OUT/DOUBTFUL, the prediction is force-regenerated, a re-vote window is opened (closing 1h before game start), and all pickers receive in-app + email notifications. A banner in the Match Detail page lets users switch their pick during the open window. AFL/NRL excluded (no ESPN injury feed).
*   **Moderator Tips System:** Manual betting tips created and tracked by moderators, with performance stats and various tip types.
*   **Prize Claim Flow:** Winners are displayed on the Victory Log page, with manual prize collection via admin.
*   **Community Board:** A public suggestions/feedback board with optional anonymity and moderation.
*   **Arcade — Hoop Shot:** A canvas-based basketball mini-game with solo and multiplayer free-play rooms, real-time updates, and leaderboards.
*   **Admin Role System:** Four-tier hierarchy: Super Admin, Admin, Analyst, Moderator, User, managed via invite codes and DB flags.
*   **Analyst Role:** Access to Staff Data Manager, Analyst Dashboard, and ML pipeline endpoints.
*   **Admin Power Tools:** Super admins can adjust stars, edit usernames, remove from leaderboards, clear arcade scores, and grant achievements.
*   **Content Report System:** Authenticated users can flag content, with reports managed in the Moderator dashboard.
*   **Staff Data Management System:** (Admin + Analyst access) for managing pre-match intel, completed games data, and audit logs across sports.
*   **Player Impact Workflow System:** (Moderators + Admins) for managing player rosters, impact ratings, and injury information, with full audit trail.
*   **Public Calibration Page (`/calibration`):** Reliability diagrams, Brier scores, and bin-level accuracy disclosure per league — the "data centre" transparency artifact. Surfaces honest miscalibration (e.g. NBA 75-80% confidence band actually hits ~47%). Powered by `/api/analytics/calibration` and `/api/analytics/league-accuracy`, both gated by `canAccessPremiumLeagues` and cached in-memory for 5 minutes.
*   **Match Detail Reframe:** Verdict block uses "MODEL FORECAST / MODEL PICK / TEAM TRACK RECORD" labels with a per-league model-accuracy badge ("MODEL · NBA 61.4% over 603 graded") linking to `/calibration`. Permanent "RESEARCH OUTPUT · NOT BETTING ADVICE" disclaimer below every forecast.
*   **Deep Dive Cards (deterministic, sourced):** Per-sport data cards on the match detail page that replace LLM-narrative with hard ESPN/feed data. MLB DEEP DIVE (pitching matchup + season record + projected total), AFL DEEP DIVE (ladder + tips consensus + H2H), and NBA DEEP DIVE (conference standings, home/road splits, PPG/OppPPG/Net Rtg, H2H with last meeting scoreboard, last-5 form). Pulled live in `/api/matches/:id/overview` from `getNBATeamSeasonStats`, `getNBAH2H`, `getNBARecentMatches`. Each section degrades to hidden when its source feed fails.
*   **Pro Researcher Subscription (Monthly $9.99/mo or Annual $79/yr via Stripe Checkout):** Consumer subscription tier for full data centre access. Two cadences on the same Stripe product: `PRO_RESEARCHER_PRICE_ID = price_1TSOVZFTkjcuVDFkVhj92NaO` ($9.99/mo) and `PRO_RESEARCHER_ANNUAL_PRICE_ID = price_1TT3LhFTkjcuVDFkBpNVVJgb` ($79/yr ≈ $6.58/mo, 34% off). Uses redirect-based Stripe Checkout (mirrors developer plan pattern — no inline PaymentElement). Wired via `POST /api/subscribe/checkout` which accepts `{ plan: 'monthly' | 'annual', promo?: 'intro' }` (creates Stripe customer if needed, picks the right price id, attaches `metadata.kind='consumer' + cadence`). When `promo === 'intro'` the server attaches the 50%-off-first-payment coupon `PRO_RESEARCHER_INTRO_COUPON_ID = YXqIDXl2` via `discounts: [{ coupon }]`; otherwise checkout passes `allow_promotion_codes: true` so users can type any active Stripe promo code. Billing managed via `POST /api/subscribe/billing-portal` (Stripe Customer Portal for cancellation / card updates / plan switching). The webhook (`handleStripeDeveloperWebhook`) processes consumer events: `checkout.session.completed` is routed by `metadata.kind === 'consumer'`, while `customer.subscription.updated/deleted` are routed by `PRO_RESEARCHER_PRICE_IDS.has(subscription.items[0].price.id)` — the price-id Set gate is the safe discriminator because both consumer and developer flows write to `users.stripeSubscriptionId`. Webhook updates `users.subscriptionStatus` (active/trialing/free) and `subscriptionTier` so `isPremium` flips correctly. Subscribe page (`client/src/pages/Subscribe.tsx`) shows a Monthly/Annual toggle with a "SAVE 34%" badge on annual, plus a secondary "TRY FIRST MONTH/YEAR 50% OFF" button that posts `{ promo: 'intro' }`. Subscribe success page (`/subscribe/success`) is the Stripe return URL. Known follow-ups (deferred): persist processed `event.id` for full event-order idempotency; consider separating `consumerStripeSubscriptionId` from the developer subscription id field to avoid the shared-slot overload.
*   **WHY THE MACHINE PICKED THIS — universal reasoning layers (no LLM, all sports):** Three nested panels rendered in MatchDetail above the auth-gated full analysis. (1) **THE READ** — rule-based synthesis headline via `buildSynthesis()` with 5 tones (consensus / tension / contrarian / coinflip / thin) that reference concrete signals (rating gap, season records, recent form, H2H, machine track record). (2) **WHY X% CONFIDENCE** — per-feature attribution via `buildAttribution()` showing learned per-league weights (ELO, TEAM STATS, INJURIES, H2H + HOME) sorted by weight desc, each row a directional bar colored by which side it favors with a short data note. LEARNED badge appears when weights came from the live weight-manager table. (3) **SIGNALS** — the existing factor list (renamed). Both new layers read from `prediction.factorWeights` exposed by `/api/matches/:matchId/overview` (added alongside the existing `/api/predictions/by-match/:matchId`) via `getFactorWeightsForMatch`. Zero hallucination risk — every claim traces back to either factor signals or the learned weights table.

### External Dependencies

#### Authentication
*   **Replit Auth:** OpenID Connect (OIDC) for user authentication.

#### Real-Time Communication
*   **WebSocket Protocol:** For bidirectional messaging.

#### External Data Providers
*   **ESPN Hidden API:** Real-time NBA/EPL/NFL live scores, schedules, match data, team standings, rosters, and play-by-play events.
*   **ESPN Schedule API:** NBA/NFL team stats, recent match history, head-to-head records, and win/loss form.
*   **MLB Stats API:** Official MLB data for injuries, rosters, and game data.
*   **Groq LLM API:** Automated prediction generation and AI post-mortem analysis (Llama-3.3-70B-Versatile).
*   **Odds API:** Betting odds and line movement analysis for NBA and EPL.
*   **ESPN News API:** Free league-wide news feed (NBA/EPL/NFL/MLB/NHL/AFL) used by the prediction prompt builder and post-mortem generator. One cached fetch per league per 15 min, filtered by team/player tags. Replaces the prior paid Brave Search dependency.
*   **News Signal Extraction (Phase 8):** `server/services/news-signals.ts` mines the cached ESPN feed for structured per-team signals — injury article count (athlete-tagged), suspension flag, lineup-out flag, breaking-news count (<6h), positive-return count — and rolls them into a `signalScore` in [-5, +5]. Wired into `analytics-engine.ts` as a capped ±2-point net-differential nudge and into `feature-extraction.ts` as `newsSignalsDiff` for ML training.
*   **ESPN Injury API:** Fallback for NBA injuries, primary for NFL injuries.
*   **Stripe:** Payment processing.
*   **Squiggle AFL API (api.squiggle.com.au):** Official AFL data for game results, ladder standings, team info, and multi-model tipping predictions.
*   **OpenFootball football.json:** Historical EPL match data for enhanced head-to-head analysis.
*   **FBref (fbref.com):** EPL-only advanced soccer stats (npxG, PPDA, progressive carries/passes, shooting quality, pressing success rate). Scraped with 3.2s rate-limit delay; persisted to `fbref_team_stats` table; refreshed daily.
*   **Transfermarkt Datasets CDN (dcaribou/transfermarkt-datasets):** Pre-scraped EPL squad valuations, player market values, and recent transfer data (CSV.gz). Parsed in-memory; persisted to `soccer_transfer_context` table; refreshed weekly on Mondays.
*   **Bovada (bovada.lv) — primary prop line source:** Public sportsbook JSON used by the prop selection engine. Real two-sided American odds for player props (NBA/NFL/NHL/MLB/Soccer). Queried per match (`server/services/sportsbook-adapters/bovada.ts`); 5-min in-memory cache for league listings and event details.
*   **Underdog Fantasy (api.underdogfantasy.com) — secondary prop line source:** Fixed-line fantasy O/U feed covering NBA/NFL/NHL/MLB/AFL/NRL when in season. Single global feed cached for 10 min (`server/services/sportsbook-adapters/underdog.ts`). Used as fallback for AFL/NRL and any prop Bovada doesn't list.
*   **PrizePicks (api.prizepicks.com) — tertiary fallback:** Currently Cloudflare-blocked from Replit IPs; adapter retained behind a 1-hour circuit breaker so it auto-resumes if the gate lifts.

#### Mobile App
*   **Capacitor (Android):** Wraps the web app into a native Android application.