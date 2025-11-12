### Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform that utilizes an AI system ("The Machine") to provide daily NBA and EPL match predictions. It aims to engage users through gamified features such as earning stars, building streaks, a rank-based progression system, real-time match chat, achievements, and leaderboards. The platform boasts a retro monochrome aesthetic. The AI system uses an analytics-driven engine for win probability based on multi-factor analysis (team stats, injury impact, head-to-head history, rest advantage, home advantage), using betting odds only as a reference.

### User Preferences
Preferred communication style: Simple, everyday language.

### Premium Tier System

**Implementation Status:** ✅ Complete (Full Stack Implementation)

**Premium Features** ("Pro Punter" - $9.99/mo):
- ✅ Early Access to AI Analysis - Full pre-match breakdown (free users see locked content with upgrade prompt)
- ✅ Full Analytics Dashboard - ML metrics, power rankings, Elo trends (free users see paywall overlay)
- Blue Verified Badge - Visual status on leaderboards and chat
- Daily Streak Protection - Shield one pick/day from breaking streaks
- Prediction Changes - Modify one pick/day before match starts
- Live Consensus Meter - Real-time AGREE/DISAGREE percentages
- Top Punter Tracker - See top 10 leaderboard users' picks
- Weekly Username Changes - Rebrand between competitions

**Admin Capabilities:**
- ✅ Admins automatically receive all premium features
- ✅ Can grant premium with expiration date or lifetime access via Admin Dashboard
- ✅ User management (ban/unban, delete accounts for GDPR) through Admin UI
- ✅ System statistics dashboard showing total users, premium users, banned users, and predictions
- ✅ ML validation button on Analytics page - manually triggers metrics calculation for all historical predictions across all model versions and seasons

**Database Schema:**
- `isAdmin` - Boolean flag for admin privileges
- `subscriptionStatus` - "free", "active", "cancelled", "past_due"
- `subscriptionTier` - null, "pro", "premium" (any tier with active status is premium)
- `subscriptionExpiresAt` - Date or null for lifetime access
- `isBanned`, `bannedReason`, `bannedAt` - Moderation fields

**Backend Implementation:**
- Premium utility functions in `server/utils/premium.ts` - `isPremiumUser()` checks admin status OR active subscription with valid expiration
- Middleware protection in `server/middleware/premium.ts` - `requirePremium()` and `requireAdmin()` guards
- RESTful Admin API routes in `server/admin-routes.ts`:
  - GET `/api/admin/users` - List users with pagination and search
  - POST `/api/admin/users/:id/grant-premium` - Grant premium access with expiration
  - POST `/api/admin/users/:id/revoke-premium` - Remove premium access
  - POST `/api/admin/users/:id/ban` - Ban user with reason
  - POST `/api/admin/users/:id/unban` - Lift user ban
  - DELETE `/api/admin/users/:id` - Delete user account (GDPR)
  - GET `/api/admin/stats` - System statistics
- Storage methods for user management in `server/storage.ts`
- Premium gating on prediction endpoints - `/api/predictions/random/:index` and `/api/predictions/spotlight` return `isPremium` flag and conditionally include `fullAnalysis`

**Frontend Implementation:**
- `useAuth` hook provides `isPremium` computed property matching backend logic
- PredictionCard component shows locked AI analysis for free users before match starts, with upgrade CTA button
- Analytics page (`/analytics`) displays full paywall overlay for non-premium users with feature list and upgrade button
- Admin Dashboard (`/admin`) with user list, search, grant/revoke premium, ban/unban, and delete functionality
- Access control: Admin page shows "ACCESS DENIED" for non-admin users

### System Architecture

#### UI/UX Decisions
The platform features a retro monochrome, terminal-inspired design with monospace fonts and zero border radius, enforced by a custom design system built with Shadcn/ui and Radix UI primitives. It includes mobile viewport optimization for a consistent experience across devices.

#### Technical Implementations
**Frontend:** React 18, TypeScript, Vite, Wouter for routing, TanStack Query for server state management, WebSockets for real-time updates, and Tailwind CSS for styling.
**Backend:** Node.js, Express.js, and TypeScript. Drizzle ORM for type-safe PostgreSQL interactions. Authentication via Replit Auth (OIDC) and Passport.js with session storage. Implements a RESTful API and WebSocket server.
**AI System:** Utilizes Groq AI (Llama-3.3-70B-Versatile) for automated prediction generation and detailed analysis. It employs sport-specific prompts and an analytics engine that calculates win probability based on a weighted multi-factor model. The system includes a Team-Specific Learning System for post-mortem analysis and a Team Memory Resilience system that influences prediction confidence. A Memory Backfill Service allows seeding historical team memories. The core of the prediction system integrates:
-   **Elo Rating System:** Calculates team strength with sport-specific K-factors (NBA: 32, EPL: 20) and home advantage (+100 Elo points). All teams start at 1500 Elo at season start (Oct 10, 2025). Includes admin recalculation endpoint (`/api/admin/recalculate-elo`) to rebuild all ratings from historical matches chronologically. Critical fix: Correctly maps `updateEloRatings()` return values `[newWinnerElo, newLoserElo]` to home/away teams based on match outcome to prevent rating inversion.
-   **Non-linear Rest Curve:** Adjusts player performance based on recovery time, replacing linear calculations.
-   **Bayesian Reliability Scoring:** Validates team memory and prevents small-sample overfitting using Bayesian smoothing.
-   **Isotonic Calibration:** Ensures predicted probabilities are well-calibrated using the Pool Adjacent Violators (PAV) algorithm.
-   **Logistic Regression:** Automatically learns optimal weights for prediction factors (Elo, team stats, injuries, H2H, rest, home advantage) through a gradient descent-based trainer, with separate models for NBA and EPL.
-   **Enhanced Player-Stats Analytics (14-Feature Model):** Advanced prediction system that incorporates player-level performance data to improve accuracy. Extracts 8 additional features from team performance metrics: offensive rating differential, defensive rating differential, recent form differential (7-day win percentage), depth score differential (rotation strength), clutch performance differential (4Q efficiency), shooting efficiency differential (eFG%), pace differential, and net rating differential (rebounding minus turnovers). Feature engineering calculates 14-day rolling averages from individual player game statistics stored in `player_game_stats` table. System maintains backward compatibility with 6-feature baseline model when player stats are unavailable. Trainer uses 20% threshold: trains with 14 features if ≥20% of historical matches have player stats, otherwise falls back to 6-feature model. Feature audit logging tracks model version, raw feature vectors, and pre/post-calibration probabilities for continuous model improvement. Historical backfill service populates player statistics via secured admin endpoints (`/api/admin/backfill-player-stats`) with ESPN API rate limiting (500ms delays) for training on past data.
-   **Monte Carlo Uncertainty Quantification:** Provides 95% confidence intervals and risk scores for predictions through bootstrap resampling.
-   **Automated ML Pipeline:** Daily cron jobs orchestrate model training, calibration, Elo updates, and metrics tracking.

**Data Flow:** Raw AI confidence is calibrated, displayed to users, and logged for daily metric computation and model retraining, leading to improved predictions and quantified uncertainty.
**Database:** PostgreSQL, hosted on Neon, managed by Drizzle ORM. The schema supports users, teams, matches, predictions, user picks, gamification, chat, and various ML-specific tables for storing raw predictions, calibration mappings, daily metrics, Elo ratings, and learned model coefficients.

#### Feature Specifications
*   **Gamification:** Star-earning for correct picks, streak building, rank-based progression (Rookie → Prophet), achievements, and leaderboards.
    *   **Star Reward System:**
        *   AGREE picks (matching The Machine): +1★ base reward
        *   DISAGREE picks (going against The Machine): +2★ base reward  
        *   GOLD picks (daily featured match): +3★ base reward
        *   Streak Bonus: Every 6 consecutive correct picks earns +1★ bonus (or +2★ for gold picks)
        *   Losing Protection: Rookie and Challenger ranks don't lose stars on wrong picks
        *   Losing Streak Cap: Elite+ ranks can only lose a maximum of 5 stars total during a losing streak (consecutive wrong picks), then further wrong picks don't deduct additional stars until a win resets the streak
*   **Prediction System:** AI-driven daily NBA and EPL match predictions with detailed analysis, post-mortem learning, and real-time generation for scheduled matches.
*   **Social Interaction:** Real-time public match chat (with shareable links and guest participation), direct messaging, and a notification system.
*   **Data Management:** Automated cron jobs for data syncing, prediction generation, live score updates, and notification triggers.
*   **Betting Lab (Experimental):** A simulation system for tracking hypothetical betting performance, including auto-placement of flat bets on high-confidence predictions, parlay building, auto-grading, and a dashboard for bankroll, profit, and win rates.
*   **GDPR Compliance:** Includes Privacy Policy, Terms of Service, cookie banner, and options for data export and account deletion.
*   **ML Monitoring Dashboard (Full Stack):** Complete implementation with backend APIs and frontend visualizations on Analytics page. Backend provides endpoints for metrics trends (Brier Score, Log Loss), calibration curves (isotonic regression), weight evolution (learned factors over time), and Elo rating trends (top teams). Frontend features 5 interactive tabs with Recharts visualizations: METRICS (line chart), CALIBRATION (scatter plot with diagonal reference), WEIGHTS (multi-line evolution), ELO (time-series for top 5 teams), and UNCERTAINTY (Monte Carlo bootstrap confidence intervals with visual bars). Mobile-responsive with touch-friendly navigation, terminal aesthetic (monospace fonts, zero border radius), and graceful fallbacks for insufficient data.
*   **Team Profile Pages:** Individual team analytics pages accessible from the Analytics dashboard. Display Elo-based power ratings including current rating, league rank, and 7-day trend with visual indicators. Features mobile-responsive grid layouts (1-column mobile, 3-column desktop), team memory patterns (strengths/weaknesses), and recent graded match history with horizontal scroll on mobile. Maintains terminal aesthetic with monospace fonts and 2px borders.
*   **CBS Sports-Inspired Power Rankings:** Featured on the Analytics page (/analytics), displays all NBA and EPL teams ranked by Elo rating with CBS Sports-style presentation. Includes "Biggest Movers" banner highlighting the top riser and biggest faller over the past 7 days with green/red color coding. Main power rankings table shows: RK (rank), TEAM (name and league), CHG (7-day Elo change with directional arrows ▲▼), RCRD (Win-Loss record from graded matches), and ELO (current rating). Features sport filter buttons (ALL/NBA/EPL) for league-specific views, color-coded trend indicators (green for positive, red for negative changes), clickable team links to detail pages, and mobile-responsive horizontal scroll. Fully integrated with the Elo rating system and team database with real-time W-L records from completed matches.
*   **Player Statistics (NBA):** Detailed box scores for completed NBA games displayed on the CompletedDetail page (/completed/:matchId). Automatically fetched from ESPN's boxscore API during match grading via cron job. Features collapsible "Player Statistics" section with tables for both teams showing: player name (with position), minutes played, points, rebounds, assists, shooting stats (FG/3PT/FT with percentages), and plus/minus. Starters visually distinguished with semibold font. Uses monospace fonts and terminal aesthetic. Backend stores comprehensive player stats including field goals made/attempted, three-pointers, free throws, steals, blocks, turnovers, and fouls in `player_game_stats` table. API endpoint `/api/matches/:matchId/player-stats` returns stats grouped by home/away teams with proper ESPN team ID mapping.

### External Dependencies

#### Authentication
*   **Replit Auth:** OpenID Connect (OIDC) user authentication.

#### Real-Time Communication
*   **WebSocket Protocol:** Bidirectional messaging between client and server.

#### External Data Providers
*   **ESPN Hidden API:** Real-time NBA/EPL live scores, schedules, match data, team standings, team rosters, and EPL play-by-play events. No API key required.
*   **BallDontLie GOAT Tier API:** NBA injuries, team statistics, and historical game data.
*   **Groq LLM API:** Automated prediction generation and AI post-mortem analysis (Llama-3.3-70B-Versatile).
*   **Odds API:** Betting odds and line movement analysis.
*   **Brave Search API:** Web search and news aggregation.
*   **ESPN Injury API:** Fallback for NBA injury data.

**Note:** API-Sports Basketball & Football services were replaced with ESPN Hidden API on 2025-11-09 due to API key expiration. ESPN provides equivalent roster and play-by-play data without requiring authentication.