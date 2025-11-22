# PuntersForecast

### Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform that utilizes an AI system ("The Machine") to provide daily NBA and EPL match predictions. It aims to engage users through gamified features, including earning stars, building streaks, a rank-based progression system, real-time match chat, achievements, and leaderboards. The platform boasts a retro monochrome aesthetic and an analytics-driven AI engine for win probability based on multi-factor analysis, using betting odds only as a reference.

### User Preferences
Preferred communication style: Simple, everyday language.

### System Architecture

#### UI/UX Decisions
The platform features a retro monochrome, terminal-inspired design with monospace fonts and zero border radius, enforced by a custom design system built with Shadcn/ui and Radix UI primitives. It includes mobile viewport optimization.

#### Technical Implementations
**Frontend:** React 18, TypeScript, Vite, Wouter for routing, TanStack Query for server state management, WebSockets for real-time updates, and Tailwind CSS for styling.
**Backend:** Node.js, Express.js, and TypeScript. Drizzle ORM for type-safe PostgreSQL interactions. Authentication via Replit Auth (OIDC) and Passport.js with session storage. Implements a RESTful API and WebSocket server.
**AI System:** Utilizes Groq AI (Llama-3.3-70B-Versatile) for automated prediction generation and detailed analysis. It employs sport-specific prompts and an analytics engine that calculates win probability based on a weighted multi-factor model. Key components include:
-   **Elo Rating System:** Calculates team strength with sport-specific K-factors and home advantage.
-   **Non-linear Rest Curve:** Adjusts player performance based on recovery time.
-   **Bayesian Reliability Scoring:** Validates team memory and prevents small-sample overfitting.
-   **Isotonic Calibration:** Ensures predicted probabilities are well-calibrated.
-   **Logistic Regression:** Automatically learns optimal weights for prediction factors (Elo, team stats, injuries, H2H, rest, home advantage) with separate models for NBA and EPL.
-   **Enhanced Player-Stats Analytics (14-Feature Model):** Incorporates player-level performance data and additional team performance metrics (e.g., offensive/defensive rating differential, recent form, depth score) for improved accuracy, with a fallback to a 6-feature model if player stats are unavailable.
-   **Monte Carlo Uncertainty Quantification:** Provides confidence intervals and risk scores for predictions.
-   **Automated ML Pipeline:** Daily cron jobs orchestrate model training, calibration, Elo updates, and metrics tracking.

**Data Flow:** Raw AI confidence is calibrated, displayed, and logged for daily metric computation and model retraining.
**Database:** PostgreSQL, hosted on Neon, managed by Drizzle ORM. The schema supports users, teams, matches, predictions, user picks, gamification, chat, and various ML-specific tables.

#### Feature Specifications
*   **Gamification:** Star-earning for correct picks (no penalties for losses), streak building, rank-based progression, achievements, and leaderboards. Users only gain stars, never lose them.
*   **Prediction System:** AI-driven daily NBA and EPL match predictions with detailed analysis, post-mortem learning, and real-time generation.
*   **Competitions:**
    -   **Weekly Competition ($20 prize):** Highest stars in the current week (Sunday-Sunday, ET). Manual payout by admin. Winner captured automatically via cron job at 11:59 PM ET every Sunday.
    -   **Monthly Competition ($50 prize):** Highest cumulative stars in the current month (1st-last day, ET). Manual payout by admin. Winner captured automatically via cron job at 11:59 PM ET on last day of each month.
*   **Daily Challenges:** Four challenges available daily for all users (not tiered):
    -   **Perfect Day** (3 bonus stars): Go undefeated today
    -   **Streak Keeper** (2 bonus stars): Maintain any active streak today
    -   **Contrarian King** (3 bonus stars): Pick against >70% consensus and go 2/2+
    -   **AI Whisperer** (2 bonus stars): Match AI on all picks today and go 3/4+
*   **Power-Ups (Premium Only):** Weekly-limited power-ups for strategic gameplay:
    -   **Double Down** (2 per week): Earn 2x stars if correct, lose 2x if wrong
    -   **Safety Net** (2 per week): Protected pick - wrong = lose 0 stars
    -   **Oracle Mode** (1 per week): See AI's exact confidence before picking
    -   **Perfect Week Insurance** (1 per month): +5 bonus stars if going 20/20 or better
*   **Social Interaction:** Real-time public match chat, direct messaging, and a notification system.
*   **Data Management:** Automated cron jobs for data syncing, prediction generation, live score updates, notification triggers, weekly/monthly winner capture, and daily challenge resets.
*   **Betting Lab (Experimental):** A simulation system for tracking hypothetical betting performance.
*   **GDPR Compliance:** Includes Privacy Policy, Terms of Service, cookie banner, data export, and account deletion.
*   **ML Monitoring Dashboard:** Full-stack implementation with backend APIs and frontend visualizations for metrics trends, calibration curves, weight evolution, Elo rating trends, and uncertainty quantification.
*   **Team Profile Pages:** Individual team analytics pages displaying Elo-based power ratings, team memory patterns, and recent graded match history.
*   **CBS Sports-Inspired Power Rankings:** Featured on the Analytics page, displaying all NBA and EPL teams ranked by Elo rating with "Biggest Movers" highlights and filtering options.
*   **Player Statistics (NBA):** Detailed box scores for completed NBA games, fetched from ESPN, displaying player stats (minutes, points, rebounds, assists, shooting stats, plus/minus).
*   **Premium Tier System ("Pro Punter"):** $9.99/month subscription offering early access to AI analysis, full analytics dashboard, glossy blue verification badge, power-ups (Double Down, Safety Net, Oracle Mode), and weekly username changes. Includes admin capabilities for user and subscription management, and ML validation. Stripe is integrated for subscription processing with a two-step subscription flow: (1) Features landing page showcasing premium benefits, (2) Secure payment form after user opts in. Mobile-optimized with responsive header showing "PF" logo on small screens and prominent upgrade button for non-premium users.

### External Dependencies

#### Authentication
*   **Replit Auth:** OpenID Connect (OIDC) user authentication.

#### Real-Time Communication
*   **WebSocket Protocol:** Bidirectional messaging between client and server.

#### External Data Providers
*   **ESPN Hidden API:** Real-time NBA/EPL live scores, schedules, match data, team standings, team rosters, and EPL play-by-play events.
*   **BallDontLie GOAT Tier API:** NBA injuries, team statistics, and historical game data.
*   **Groq LLM API:** Automated prediction generation and AI post-mortem analysis (Llama-3.3-70B-Versatile).
*   **Odds API:** Betting odds and line movement analysis.
*   **Brave Search API:** Web search and news aggregation.
*   **ESPN Injury API:** Fallback for NBA injury data.
*   **Stripe:** Payment processing for subscriptions.

### Recent Changes

#### Complete Gamification System Implementation (November 13, 2025)

**Monthly Competition System - FULLY IMPLEMENTED:**
- Backend:
  - Storage methods: `getMonthlyLeaderboard()`, `captureMonthlyWinner()`, `getAllMonthlyWinners()`
  - API endpoints: `GET /api/monthly-competition/leaderboard`, `GET /api/monthly-competition/winners`
  - Cron job: Automated winner capture on last day of month at 11:59 PM ET
  - Database: `monthlyWinners` table with proper Eastern timezone date bounds
- Frontend:
  - Dedicated `/monthly-competition` page with live countdown timer
  - Current leaderboard display with top performers
  - Historical winners section with prize amounts ($50)
  - Mobile-responsive layout with proper test-id coverage
- Prize Structure: $50 per month for highest cumulative stars

**Daily Challenges System - FULLY IMPLEMENTED:**
- Backend:
  - Storage methods: `getCurrentDailyChallenges()`, `getUserChallengeProgress()`, `getChallengeHistory()`
  - API endpoints: `GET /api/challenges/current`, `GET /api/challenges/history`
  - Automatic challenge seeding on server startup
  - Eastern timezone date handling for consistent daily resets
- Frontend:
  - Homepage widget (`DailyChallengesWidget`) showing current progress
  - Dedicated `/challenges` page with 7-day history and detailed descriptions
  - Visual progress indicators with completion badges
  - Mobile-responsive layout
- Challenges Available (All users, all days):
  - Perfect Day (3 bonus stars): Go undefeated today
  - Streak Keeper (2 bonus stars): Maintain any active streak today
  - Contrarian King (3 bonus stars): Pick against >70% consensus and go 2/2+
  - AI Whisperer (2 bonus stars): Match AI on all picks today and go 3/4+

**Premium Power-Ups System - FULLY IMPLEMENTED:**
- Backend:
  - Storage methods: Full CRUD operations for power-ups and activations
  - API endpoints: Premium-gated with proper authentication checks
  - Automated reset cron jobs: Weekly (Sunday 11:59 PM ET), Monthly (last day 11:59 PM ET)
  - Power-up limits enforced server-side via `POWER_UP_LIMITS` constants
- Frontend:
  - Activation UI in `PredictionCard` with collapsible power-up selector
  - Oracle Mode confidence reveal (exact percentage displayed when activated)
  - Visual indicators for active power-ups on pick buttons
  - Loading states and premium user gating
  - Proper state management (collapsible closes after pick submission)
- Power-Ups:
  - Double Down (2/week): Earn 2x stars if correct, lose 2x if wrong
  - Safety Net (2/week): Protected pick - wrong = lose 0 stars
  - Oracle Mode (1/week): See AI's exact confidence before picking
  - Perfect Week Insurance (1/month): +5 bonus stars if going 20/20 or better
- Integration Status:
  - ✅ Activation flow (before pick submission)
  - ⏳ Grading flow (to be integrated in `server/sports-api.ts` auto-grading)
  - ⏳ Perfect Week Insurance processing (to be integrated in weekly cron)

**Victory Log Enhancement - FULLY IMPLEMENTED:**
- Added prominent Monthly Competition cross-promotion CTA
- Purple gradient card with Crown icon linking to `/monthly-competition`
- Clear separation of weekly ($20) vs monthly ($50) competitions
- Uses valid HTML with Button onClick navigation (wouter's `setLocation`)
- Maintains focus on weekly winners while promoting monthly competition

**Technical Notes:**
- All systems use Eastern timezone consistently for date boundaries
- Premium features properly gated with authentication checks
- Loading states and error handling implemented throughout
- Comprehensive test-id coverage for automated testing
- Cron jobs coordinated to avoid conflicts (winner capture before power-up resets)

**Integration Points Remaining:**
1. Power-up effects in pick grading flow (`server/sports-api.ts`)
2. Perfect Week Insurance bonus calculation in weekly cron job

#### Daily Bounty System Redesign (November 22, 2025)

**Simplified Bounty System - FULLY IMPLEMENTED:**
- Backend:
  - Replaced 12 daily challenges with single daily bounty
  - Added `lastBountyCompletionDate` (timestamp) and `lastBountyDateKey` (varchar) to users table
  - Storage methods: `hasCompletedTodaysBounty()`, `completeDailyBounty()`
  - API endpoints: `GET /api/bounty/daily`, `POST /api/bounty/complete`
  - Uses Luxon for DST-safe ET timezone handling (`.toISODate()` returns "YYYY-MM-DD")
  - Atomic completion enforcement via `UPDATE ... WHERE lastBountyDateKey IS DISTINCT FROM todayKey RETURNING *`
  - Single transaction: atomic update + reward grant (prevents all race conditions)
  - NULL-safe: IS DISTINCT FROM handles first-time users automatically
- Frontend:
  - Completely rewrote `client/src/pages/Challenges.tsx` for single daily bounty
  - Shows bounty availability status and completion state
  - Handles 409 conflicts with user-friendly "Already Completed" toast
  - Validates reward exists before success toast
  - Displays utility tier information alongside bounty
- Bounty Mechanics:
  - One bounty per day (always available if not completed today)
  - Resets at midnight Eastern Time
  - Reward probabilities: Common (60%), Rare (30%), Epic (10%)
  - Rewards power-ups via existing `bounty-rewards.ts` system

**Star Catch-Up Mechanism - CONFIRMED WORKING:**
- Implementation location: `server/rank-system.ts` → `updateUserStars()`
- Calls `storage.getStarBonusForUser(userId, 'weekly')` during pick grading
- Tier calculation: `server/storage.ts` → `getStarBonusForUser()`
- Tiers based on weekly leaderboard percentile:
  - Bottom 50% (Catch-Up): +1★ win bonus, +1★ loss reduction
  - Middle 40% (Standard): No bonuses
  - Top 10% (Leader): -1★ loss reduction (harsher penalties on losses)
- Applied automatically to all pick gradings
- Logged in pointsLedger with tier information

**Technical Notes:**
- ET timezone handling uses Luxon library for DST-safe date operations
- Atomic UPDATE prevents duplicate completions (concurrent requests, DST transitions)
- Single transaction ensures reward + DB update are atomic (no orphaned rewards)
- Frontend properly validates responses and handles all error states
- Star catch-up bonus system already integrated into existing pick grading flow