# PuntersForecast

### Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform that uses an AI system ("The Machine") to provide daily NBA and EPL match predictions. Its core purpose is to engage users through gamified features such as earning stars, building streaks, a rank-based progression system, real-time match chat, achievements, and leaderboards. The platform features a retro monochrome aesthetic and an analytics-driven AI engine that calculates win probabilities based on multi-factor analysis, using betting odds only as a reference.

### Recent Updates (December 6, 2025)

**Analytics Page Streamlining (December 6, 2025):**
- Removed Tournament Standings section from Analytics page (redundant with Leaderboards page)
- Updated page description from "Deep Analytics to Dominate the $20 Weekly Competition" to "Deep Analytics for Maximum Betting Edge"
- Removed all references to prize money ($20 weekly, $50 monthly) - competitions remain active for leaderboard ranking only
- Simplified Analytics page layout: now starts directly with Betting Tips section after page header

**NBA Prop Tips Feature (December 4, 2025):**
- Added player prop tips for NBA matchups - one prop tip per game
- Prop tips display player name, stat type (points/rebounds/assists/threes), line, and OVER/UNDER pick
- AI selects best prop based on odds value and player recent performance
- Integrated with The Odds API player props endpoint (conserves free tier at 500 req/month)
- UI displays in terminal-style card below main prediction with confidence % and rationale
- Falls back to odds-only evaluation when historical player stats unavailable
- Stored in prop_tips table with grading support for result tracking

**Free AI Analysis for All (December 4, 2025):**
- AI analysis is now completely free and accessible to all visitors - no login or subscription required
- Removed premium subscription UI elements and Subscribe page from navigation
- Removed PremiumBadge display from user profiles, leaderboards, and victory logs
- Removed Insight Peek power-up gating from PredictionCard (analysis always visible)
- Analytics page now accessible to all users without authentication
- Power-up system simplified: remaining active power-ups are streak_protection, second_chance, consensus_peek

**Social Feed Sorting Feature (November 30, 2025):**
- Added three sorting options to social feed: Newest, Oldest, and Most Liked Today
- UI includes toggle buttons above the feed to switch between sort modes
- "Most Liked Today" filters posts to current day only (createdAt >= midnight), preventing stale content from dominating
- Backend API accepts `?sort=newest|oldest|most_liked` query parameter with validation
- Storage layer implements efficient sorting with proper date filtering for most_liked mode
- TanStack Query cache properly invalidates across all sort modes after mutations (vote, reply, delete, create)
- Sort selection persists during session but resets to "Newest" on page reload

**Anonymous Posting Feature (November 30, 2025):**
- Added optional anonymous posting for authenticated users on social feed
- Users can check "Post anonymously" checkbox when creating posts or replies
- When enabled, posts display "Anonymous" username while preserving authorId for admin tracking
- Schema includes `isAnonymous` boolean field in social_posts table
- Backend forces username to "Anonymous" when isAnonymous=true
- Frontend checkbox visible only for authenticated users
- Guest users continue to always post anonymously (no checkbox needed)

**Rank System Fixes (December 2, 2025):**
- Fixed rank color system: Renamed CSS variables from old rank names (apprentice, slayer) to new rank names (challenger, elite, legend)
- Updated all color mappings to ensure Challenger displays in purple (hue 280), Elite in orange (hue 25), and Legend in pink (hue 350)
- Implemented dynamic rank recalculation from lifetime stars across **11 user-facing endpoints** to ensure consistency:
  - Profile summary (`/api/users/:userId/summary`)
  - Main leaderboard (`/api/leaderboards` with period=all, board=stars)
  - Streak Kings leaderboard (`/api/leaderboards` with period=all, board=streak_kings)
  - Most Followed leaderboard (`/api/leaderboards` with board=most_followed)
  - My position endpoint (`/api/leaderboards/my-position`)
  - Monthly leaderboard (`/api/leaderboards/monthly`)
  - Monthly history (`/api/competition/monthly/history`)
  - Victory log (`/api/competition/weekly/winners`)
  - Social posts (`/api/socials/posts`) - author ranks
  - Social post replies (`/api/socials/posts/:id/replies`) - author ranks
- All endpoints now use `calculateRank(user.stars)` instead of trusting stale database rank values
- **Bug Fix**: Social feed was showing stale ranks from database - now recalculating consistently

**Authentication System:**
- Dual authentication: Email/Password (via Passport.js) + Replit OAuth
- Email/Password: Users can sign up and log in with email/password (stored with bcrypt hashing)
- Replit OAuth: Alternative login via `/api/login` endpoint supporting Google, GitHub, Apple
- Session-based authentication using express-session with PostgreSQL storage
- Users created via Replit OAuth don't have passwords (must use OAuth to log in)

### User Preferences
Preferred communication style: Simple, everyday language.

### System Architecture

#### Public Access Design
**Logged-Out User Experience:** The platform is designed to allow complete browsing access without requiring login. Logged-out users can view all predictions, analysis, leaderboards, team profiles, analytics, and user profiles. Login is only required when users attempt to perform actions:
- **Public (No Login Required):** View predictions, AI analysis, leaderboards, team profiles, power rankings, player stats, user profiles, achievements, victory logs, monthly leaderboards, analytics page
- **Requires Login:** Making picks (AGREE/DISAGREE), following users, sending messages, match chat, claiming daily bounties, accessing notifications, changing settings

All backend APIs for public content (predictions, leaderboards, profiles) are accessible without authentication. The frontend prompts users to log in only when they attempt protected actions.

#### UI/UX Decisions
The platform utilizes a retro monochrome, terminal-inspired design with monospace fonts and zero border radius, implemented with a custom design system built with Shadcn/ui and Radix UI primitives. It includes mobile viewport optimization.

#### Technical Implementations
**Frontend:** React 18, TypeScript, Vite, Wouter for routing, TanStack Query for server state management, WebSockets for real-time updates, and Tailwind CSS for styling.
**Backend:** Node.js, Express.js, and TypeScript. Drizzle ORM for type-safe PostgreSQL interactions. Authentication via Replit Auth (OIDC) and Passport.js with session storage. Implements a RESTful API and WebSocket server.
**AI System:** Utilizes Groq AI (Llama-3.3-70B-Versatile) for automated prediction generation and detailed analysis. It incorporates an analytics engine that calculates win probability using a weighted multi-factor model, including:
-   Elo Rating System with sport-specific K-factors and home advantage.
-   Non-linear Rest Curve for player performance adjustment.
-   Bayesian Reliability Scoring to prevent small-sample overfitting.
-   Isotonic Calibration for well-calibrated probabilities.
-   Logistic Regression to learn optimal weights for prediction factors (Elo, team stats, injuries, H2H, rest, home advantage) with separate models for NBA and EPL.
-   Enhanced Player-Stats Analytics (14-Feature Model) with a fallback to a 6-feature model.
-   Monte Carlo Uncertainty Quantification for confidence intervals and risk scores.
-   Automated ML Pipeline with daily cron jobs for model training, calibration, and updates.
-   **Player Plus/Minus Impact System (December 4, 2025):** Enhanced injury impact calculation using individual player box score data:
    -   Calculates rolling +/- average per player over last 15 games
    -   Weights player impact by minutes played (per-36 normalization)
    -   When a player is injured, uses their historical +/- to quantify expected team performance loss
    -   Status-based multipliers: Out (100%), Doubtful (80%), Questionable (50%), Day-to-Day (25%)
    -   Falls back to simple roster-based calculation when player stats are unavailable
    -   Currently active for NBA; EPL uses simpler calculation
**Data Flow:** Calibrated AI confidence is displayed and logged for daily metric computation and model retraining.
**Database:** PostgreSQL, hosted on Neon, managed by Drizzle ORM. The schema supports users, teams, matches, predictions, user picks, gamification, chat, and ML-specific tables.

#### Feature Specifications
*   **Gamification:** Simple, fair star-earning system with adaptive rank-based catch-up mechanics:
    -   **Binary Choice System:** Users choose AGREE (with The Machine) or DISAGREE (against The Machine). No complex confidence levels.
    -   **Base Earning (All Users):**
        -   AGREE correct: +1★, AGREE wrong: -0★ (safe choice)
        -   DISAGREE correct: +2★, DISAGREE wrong: -1★ (risk/reward)
    -   **Rank-Based Multipliers (Applied to DISAGREE Wins Only):**
        -   **AGREE picks always give flat +1★** (safe, stable choice - no multipliers)
        -   **DISAGREE wins get multiplied** (risky choice where catch-up mechanics apply)
        -   **Phase 1 (<25 qualified users):** Step function
            -   Top 3: 1.0x (no boost)
            -   Ranks 4-7: 1.15x (+15% boost)
            -   Rank 8+: 1.30x (+30% boost)
        -   **Phase 2 (25+ qualified users):** Linear Decay percentile-based curve
            -   Top 10% (0.0-0.1 percentile): 1.0x - 1.05x
            -   Mid 50% (0.25-0.75 percentile): 1.125x - 1.375x
            -   Bottom 25% (0.75-1.0 percentile): 1.375x - 1.5x
            -   Formula: multiplier = 1.0 + (percentile × 0.5)
        -   **System automatically switches** between Phase 1 and Phase 2 based on daily qualified user count
        -   Multipliers frozen nightly at 00:05 ET using previous day's rankings
        -   Applied per-pick for instant feedback
        -   Requires minimum 5 picks (weekly) or 15 picks (monthly) to qualify
        -   Max(weekly, monthly) used to prevent stacking
        -   Losses never multiplied (flat penalty)
    -   **Streak Protection Power-Up:** Utility power-up that prevents star loss and streak breaks. Caps DISAGREE wins at +1★ to prevent abuse.
    -   **Single Source of Truth:** Users have one `stars` field for display, rank calculation, and leaderboard ranking.
    -   **Weekly/Monthly Competitions:** Fair competitions that reset to 0★ at period start.
    -   **No Pay-to-Win:** Zero premium gates on gameplay. All users earn stars based on choice, performance, and rank multiplier only.
    -   **Audit Trail:** Points ledger stores base stars, multiplier, choice metadata for complete transparency.
*   **Prediction System:** AI-driven daily NBA and EPL match predictions with detailed analysis. Users can filter predictions by sport (NBA only, EPL only, or all sports) using a toggle control on the home page. The "Next Prediction" button respects the current filter and fetches random predictions from the selected sport(s).
*   **Competitions:** Weekly and Monthly competitions with automated winner capture and leaderboard tracking.
*   **Daily Bounty:** A single daily task offering random power-up rewards (Common 60%, Rare 30%, Epic 10%), resetting daily at midnight ET.
*   **Social Interaction:** Real-time public match chat, direct messaging, notifications, and a public social feed ("Socials") where users can post anonymously with threaded discussions, voting, and admin moderation capabilities. Authenticated users have the option to post anonymously via checkbox while maintaining authorId for oversight.
*   **Data Management:** Automated cron jobs for data syncing, prediction generation, live score updates, and system resets.
*   **Betting Lab:** An experimental simulation system for tracking hypothetical betting performance.
*   **GDPR Compliance:** Includes privacy policy, terms of service, cookie banner, data export, and account deletion.
*   **ML Monitoring Dashboard:** Full-stack dashboard for metrics trends, calibration curves, and Elo rating trends.
*   **Team Profile Pages:** Individual team analytics displaying Elo-based power ratings and match history.
*   **CBS Sports-Inspired Power Rankings:** Displayed on the Analytics page with Elo ratings and "Biggest Movers".
*   **Player Statistics (NBA):** Detailed box scores for completed NBA games, including player-level stats.
*   **Utility Assistance System:** Fair, dynamic assistance for struggling players, providing extra information tools to the bottom 50% of users, recalculating weekly.

### External Dependencies

#### Authentication
*   **Replit Auth:** OpenID Connect (OIDC) user authentication.

#### Real-Time Communication
*   **WebSocket Protocol:** Bidirectional messaging between client and server.

#### External Data Providers
*   **ESPN Hidden API:** Real-time NBA/EPL live scores, schedules, match data, team standings, rosters, and EPL play-by-play events.
*   **BallDontLie GOAT Tier API:** NBA injuries, team statistics, and historical game data.
*   **Groq LLM API:** Automated prediction generation and AI post-mortem analysis (Llama-3.3-70B-Versatile).
*   **Odds API:** Betting odds and line movement analysis.
*   **Brave Search API:** Web search and news aggregation.
*   **ESPN Injury API:** Fallback for NBA injury data.
*   **Stripe:** Payment processing for subscriptions.