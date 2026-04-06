# PuntersForecast

### Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform that uses an AI system ("The Machine") to provide daily predictions for NBA, EPL, NFL, MLB, and Australian AFL matches. Its core purpose is to engage users through gamified features such as earning stars, building streaks, a rank-based progression system, real-time match chat, achievements, and leaderboards. The platform features a retro monochrome aesthetic and an analytics-driven AI engine that calculates win probabilities based on multi-factor analysis, using betting odds only as a reference.

### User Preferences
Preferred communication style: Simple, everyday language.

### System Architecture

#### Public Access Design
The platform is designed to allow complete browsing access without requiring login for viewing predictions, analysis, leaderboards, team profiles, analytics, and user profiles. Login is only required for actions such as making picks, following users, sending messages, match chat, claiming daily bounties, accessing notifications, and changing settings.

#### UI/UX Decisions
The platform utilizes a retro monochrome, terminal-inspired design with monospace fonts and zero border radius, implemented with a custom design system built with Shadcn/ui and Radix UI primitives. It includes mobile viewport optimization.

#### Technical Implementations
**Frontend:** React 18, TypeScript, Vite, Wouter for routing, TanStack Query for server state management, WebSockets for real-time updates, and Tailwind CSS for styling.
**Backend:** Node.js, Express.js, and TypeScript. Drizzle ORM for type-safe PostgreSQL interactions. Authentication via Replit Auth (OIDC) and Passport.js with session storage. Implements a RESTful API and WebSocket server.
**AI System:** Utilizes Groq AI (Llama-3.3-70B-Versatile) for automated prediction generation and detailed analysis. It incorporates an analytics engine that calculates win probability using a weighted multi-factor model, including Elo Rating System, Non-linear Rest Curve, Travel Fatigue Factor (penalizes teams on consecutive away games), Bayesian Reliability Scoring, Isotonic Calibration, and Logistic Regression. It also features an Enhanced Player-Stats Analytics model and Monte Carlo Uncertainty Quantification. The system includes an Automated ML Pipeline for daily model training and updates, a Player Plus/Minus Impact System for injury adjustments, and Live Factor Weights Display showing ML-trained weight percentages when available.
**Data Flow:** Calibrated AI confidence is displayed and logged for daily metric computation and model retraining.
**Database:** PostgreSQL, hosted on Neon, managed by Drizzle ORM. The schema supports users, teams, matches, predictions, user picks, gamification, chat, and ML-specific tables.

#### Feature Specifications
*   **Gamification:** Fully flat and fair star system. Correct pick = +1★, wrong pick = 0★ — identical for all users, no exceptions. No rank multipliers, no streak protection, no power-up inventory. If a user falls behind, they catch up in the next competition on equal footing.
*   **Prediction System:** AI-driven daily match predictions for NBA, EPL, NFL, MLB, and Australian AFL with sport-specific analysis. Users can filter predictions by sport. Projected scores are calculated using sport-specific defaults and injury adjustments. Each sport has tailored AI prompts with appropriate terminology.
*   **Competitions:** Weekly and Monthly competitions with automated winner capture and leaderboard tracking.
*   **Daily Bounty:** A single daily task rewarding 1-3 bonus stars on completion. No power-ups.
*   **Social Interaction:** Real-time public match chat, direct messaging, notifications, and a public social feed ("Socials") with anonymous posting, threaded discussions, voting, and admin moderation. The social feed supports sorting by Newest, Oldest, and Most Liked Today.
*   **Data Management:** Automated cron jobs for data syncing, prediction generation, live score updates, and system resets.
*   **Betting Lab:** An experimental simulation system for tracking hypothetical betting performance.
*   **GDPR Compliance:** Includes privacy policy, terms of service, cookie banner, data export, and account deletion.
*   **ML Monitoring Dashboard:** Full-stack dashboard for metrics trends, calibration curves, and Elo rating trends. Admin accuracy report (v1.5) shows per-league MAE, per-team bias, margin calibration, and O/U performance. Score Projection Accuracy feedback loop (v1.6): nightly cron at 2 AM UTC populates `team_score_bias` (per-team cached bias from 60-day window, ≥5 samples) and `score_projection_metrics_daily` (per-league MAE home/away/spread/total). `getTeamBiasCorrection()` reads from cache first, falls back to raw SQL. Admin page "Prediction Accuracy Report" section shows 14-day trend tables and top-5 bias teams per league, with a "Refresh Now" button for on-demand recomputation.
*   **Admin Dashboard (v2):** Full redesign with 4-tab navigation (OVERVIEW, USERS, STAFF, POWER TOOLS) using flat terminal-style border tabs. All Card wrappers replaced with flat `border border-border` boxes, `font-mono text-[10px] tracking-widest` section labels. POWER TOOLS tab includes Maintenance, Audit Log, Confidence Training System, and Prediction Accuracy Report.
*   **Moderator Dashboard (v2):** Full redesign with flat border horizontal tab bar (SOCIAL POSTS, MATCH CHAT, REPORTS, USER SEARCH, REQUESTS, ACTION LOG). All 6 content sections converted from Card to flat `border border-border` styling. Active tab uses `bg-foreground text-background` highlight.
*   **Team Profile Pages:** Individual team analytics displaying Elo-based power ratings, match history, and a Player Impact section with Importance Ratings (1-10 scale) per player. Injured players are highlighted with an injury alert banner showing expected impact on predictions.
*   **CBS Sports-Inspired Power Rankings:** Displayed on the Analytics page with Elo ratings and "Biggest Movers".
*   **Live Injury Report:** Displayed on the Analytics page, showing injuries for all upcoming games (next 48 hours) across NBA/EPL/NFL/MLB. Each injury is enriched with the player's Importance Rating from the playerImpact table. HIGH IMPACT absences (rated 7+, status Out/Doubtful) are prominently flagged. Filterable by league.
*   **Explicit Injury Adjustments in Predictions:** When The Machine adjusts a score projection for an injured player, the key factors now explicitly state the estimated point deduction (e.g., "LeBron James out [KEY IMPACT → est. -4.8 pts applied]").
*   **Player Statistics (NBA):** Detailed box scores for completed NBA games, including player-level stats.
*   **Utility Assistance System:** Fair, dynamic assistance for struggling players, providing extra information tools to the bottom 50% of users.
*   **NBA Prop Tips Feature:** Player prop tips for NBA matchups, displaying player name, stat type, line, and OVER/UNDER pick, with confidence % and rationale.
*   **Free AI Analysis:** AI analysis is completely free and accessible to all visitors without login or subscription.
*   **Moderator Tips System:** Manual betting tips created and tracked by moderators with units profit/loss tracking. Supports multiple tip types (moneyline, spread, totals, props, parlays) across all leagues. Features include performance stats banner (W-L-P record, win rate, units P/L), pending tips display, recent results table, and moderator controls for creating and grading tips (won/lost/push/void).
*   **Prize Claim Flow:** Winners are displayed on the Victory Log page with a message to contact the admin to collect prizes. Prizes are paid via PayPal only. The `prize_claims` table exists in the DB but is no longer used in the UI — admin handles payouts manually. First-time visitor onboarding banner explains the AGREE/DISAGREE → stars → prizes loop and is dismissable via localStorage.
*   **Community Board:** A public suggestions/feedback board at `/community` with optional anonymity and admin/moderator moderation. Uses the `community_posts` table. Replaces the former Achievements nav item. Posts visible to all; submission requires login; admins/mods can delete posts.
*   **Arcade — Hoop Shot:** A canvas-based basketball mini-game at `/play`. Features: swipe-to-shoot physics (no arc guide), gravity + rim/backboard collision, streak-triggered moving hoop, 3-miss game over, retro monochrome theme. Includes solo play (anyone can play) and multiplayer free-play rooms (login required). Rooms: 6-player max, 6-char room code, shareable link `puntersforecast.com/play?room=CODE`. WebSocket delivers real-time room updates and arcade invites. Leaderboard shows All Time and Today best scores. DB tables: `arcade_scores`, `arcade_rooms`, `arcade_room_entries`. API routes: GET /api/arcade/leaderboard, GET/POST /api/arcade/room, POST /api/arcade/invite, POST /api/arcade/score.
*   **Admin Role System:** Four-tier role hierarchy — Super Admin → Admin → Analyst → Moderator → User. Super Admin (`isSuperAdmin` DB flag + optional `SUPER_ADMIN_USER_ID` env var) is the original owner. Admins are promoted via invite code. Analysts (`isAnalyst` DB flag) are data collection staff assigned by admins via toggle (no invite code needed). Moderators (`isModerator`) are assigned by super admin via invite code. DB table: `role_invite_codes`. `computeRole()` in `server/utils/sanitize.ts` computes the role string from flags.
*   **Analyst Role:** New role between Admin and Moderator. Analysts can access the Staff Data Manager (`/staff/data`), Analyst Dashboard (`/analyst`), and ML pipeline endpoints (validate-ml, run-value-bet-analysis, backfill-historical, rebuild-elo). Toggle endpoint: `PATCH /api/admin/users/:id/toggle-analyst` (admin-only). Analyst badge: amber/orange color scheme.
*   **Admin Power Tools:** Super admin has extra power tools per user in Admin dashboard: adjust stars (adds ledger entry + recalculates), edit username (uniqueness checked), remove from weekly/monthly leaderboard (deletes period's ledger entries + recalculates), clear arcade scores, grant achievements.
*   **Content Report System:** Authenticated users can flag social posts, community posts, and match chat messages via a Flag button. Reports go into the `content_reports` table with unique constraint per (reporter, contentType, contentId). Moderator dashboard has a dedicated "Reports" tab with status filtering (pending/reviewed/dismissed) and one-click review/dismiss actions. Report API: POST /api/reports (any authenticated user), GET /api/admin/reports (mod/admin), PATCH /api/admin/reports/:id (mod/admin).
*   **Moderator Dashboard Upgrades:** Moderators can now ban/unban regular users (guard prevents banning other admins/mods). Match Chat tab shows only today's matches (2-hour UTC lookback). New "User Search" tab lets mods search by username/email and ban/unban directly. New "Reports" bulletin board tab for reviewing flagged content.
*   **Staff Data Management System:** At `/staff/data` (admin + analyst only). Three tabs: Pre-Match Intel (72h window, injury status, lineup, notes per sport), Completed Games (last 7 days, excludes NBA which is automated, player stats per sport), Audit Log. Three DB tables: `staff_match_intel`, `staff_player_stats`, `staff_audit_log`. 8 API routes under `/api/staff/`. Sport-specific stat fields: AFL (disposals/goals/behinds/tackles/TOG%), NFL (passing/rushing/receiving/TDs/snaps), MLB (atBats/hits/HRs/RBI/ERA), EPL (goals/assists/shots/cards/minutes). Sourcing guide modal with official source links per sport. Routes registered in `server/staff-routes.ts`.

### External Dependencies

#### Authentication
*   **Replit Auth:** OpenID Connect (OIDC) user authentication.

#### Real-Time Communication
*   **WebSocket Protocol:** Bidirectional messaging between client and server.

#### External Data Providers
*   **ESPN Hidden API:** Real-time NBA/EPL/NFL live scores, schedules, match data, team standings, rosters, and play-by-play events.
*   **ESPN Schedule API (extended):** NBA/NFL team stats, recent match history, head-to-head records, and win/loss form — replacing the former BallDontLie dependency. NFL predictions use a 72-hour window due to weekly game schedules.
*   **MLB Stats API:** Official MLB data including injuries, rosters, and game data.
*   **Groq LLM API:** Automated prediction generation and AI post-mortem analysis (Llama-3.3-70B-Versatile).
*   **Odds API:** Betting odds and line movement analysis for NBA and EPL.
*   **Brave Search API:** Web search and news aggregation for all four sports.
*   **ESPN Injury API:** Fallback for NBA injury data, primary for NFL injuries.
*   **Stripe:** Payment processing for subscriptions.
*   **Squiggle AFL API (api.squiggle.com.au):** Official AFL data source providing Australian football game results, ladder standings, team info, and multi-model tipping predictions. Used for syncing AFL 2026 season games, enriching match detail pages with ladder standings, H2H records (3-season lookback), and consensus win confidence from 10+ predictive models. AFL scoring uses goals × 6 + behinds format. Home advantage set at 5 points. Average team score default: 88 points.
*   **OpenFootball football.json:** Historical EPL match data from openfootball/football.json GitHub repo. Provides 15 seasons (2010-2025) of EPL results for enhanced head-to-head analysis. Data synced via admin endpoint and stored in `historical_matches` table. Prediction engine blends current season (60%) with historical data (40%) for EPL score projections.

#### Mobile App
*   **Capacitor (Android):** The web app is wrapped with Capacitor to produce a native Android app publishable to Google Play. The `android/` folder contains the ready-to-build Android Studio project. Run `bash build-mobile.sh` to rebuild web assets and sync them into the Android project. The API base URL is configured at build time via `VITE_API_BASE_URL`. CORS is configured in the Express server to allow Capacitor WebView origins (`capacitor://localhost`, `http://localhost`). Detailed build and publishing instructions are in `CAPACITOR_SETUP.md`.