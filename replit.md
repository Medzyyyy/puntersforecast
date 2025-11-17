# PuntersForecast

### Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform that provides daily NBA and EPL match predictions using an AI system ("The Machine"). Its core purpose is to engage users through gamified features such as star earning, streak building, an unlimited rank-based progression system with Prophet ranks (tier × 1000 stars formula: Prophet I=1000★, Prophet IV=4000★, Prophet X=10000★, unlimited tiers), rank decay for inactive users (5★ per 14 days, floor at Challenger I), real-time match chat, achievements, and leaderboards. Daily challenges offer bonus stars and randomly reward free users with bonus Second Chance or Consensus View power-up uses. The platform features a retro monochrome aesthetic and an analytics-driven AI engine that determines win probabilities based on multi-factor analysis, using betting odds only as a reference. The business vision is to create a compelling, gamified experience around sports predictions, leveraging advanced AI to deliver accurate and engaging content to users.

### User Preferences
Preferred communication style: Simple, everyday language.

### Recent Changes (November 17, 2025)
**All-Time Leaderboard Fix (Query-Based Solution - No Backfill Needed):**
- **Root Cause**: All-Time Stars leaderboard used `users.totalCareerStars` column which was never being updated
- **Better Solution**: Changed `getLeaderboard()` and `getUserLeaderboardPosition()` to calculate from `pointsLedger` transaction history using `SUM(pointsLedger.delta)` - matching the proven logic already used by Weekly/Monthly tabs
- **Result**: All-Time Stars leaderboard now shows accurate lifetime totals **instantly** without any backfill endpoint
- **Consistency**: All time periods (Daily/Weekly/Monthly/All-Time) now use identical query logic
- **Performance**: Minimal impact - aggregating 100 users from transaction history is fast enough
- **Files Changed**: `server/storage.ts` (getLeaderboard, getUserLeaderboardPosition functions)

**Balanced Rank Progression System:**
- **Problem**: Old system had ridiculous jumps - Sage III→IV only 2★, Sage IV→V only 2★, Sage V→Prophet I only 1★, while other jumps were 150★
- **New System**: Smooth, logical progression with minimum 15★ jumps between all tiers:
  - **Rookie (3 tiers)**: 0★, 15★, 35★ - Quick start (15-20★ jumps)
  - **Challenger (3 tiers)**: 60★, 90★, 125★ - Building skills (25-35★ jumps)
  - **Elite (4 tiers)**: 165★, 210★, 260★, 315★ - Steady climb (40-55★ jumps)
  - **Master (4 tiers)**: 375★, 440★, 510★, 585★ - Expert level (60-75★ jumps)
  - **Legend (5 tiers)**: 625★, 665★, 705★, 745★, 785★ - Legendary status (40★ jumps)
  - **Oracle (5 tiers)**: 804★, 823★, 842★, 861★, 880★ - Near perfection (19★ jumps)
  - **Sage (5 tiers)**: 899★, 918★, 937★, 956★, 975★ - Ultimate mastery (19★ jumps)
  - **Prophet I**: 1000★ (25★ jump from Sage V), then tier × 1000 formula continues (Prophet II=2000★, etc.)
- **Impact**: Higher ranks now feel **harder** instead of easier - no more 1-2 star gimmes
- **Existing Users**: Ranks will recalculate based on totalCareerStars - no one loses progress
- **Files Changed**: `shared/ranks.ts` (RANK_THRESHOLDS object, getNextRank, getPreviousRank, getStarsNeededForCurrentRank functions)

**Premium System Temporarily Hidden:**
- **Header Upgrade Button**: Commented out the "Upgrade" button in header for all non-premium users
- **PredictionCard Upgrade Prompts**: Commented out "Upgrade to Pro Punter..." messages in locked feature sections
- **Reason**: Premium subscription system not ready for production launch yet
- **Backend Intact**: All Stripe integration, premium logic, and power-up systems remain functional in code (just hidden from UI)
- **Easy Reactivation**: Simply uncomment marked sections when ready to launch premium features

### Recent Changes (November 16, 2025)
**Complete Daily Challenge System with DST-Aware Date Handling:**
- **Challenge Verification System**: Created `server/daily-challenges.ts` with all 12 challenge types (Perfect Day, Streak Keeper, Contrarian King, AI Whisperer, First Blood, Hot Hand, etc.)
- **DST-Aware Date Logic**: Implemented `getETMidnightUTC()` using Intl.DateTimeFormat to properly detect EST (UTC-5) vs EDT (UTC-4) offset at runtime, preventing midnight boundary bugs during spring forward/fall back transitions
- **Power-Up Reward Distribution**: Challenge completions award 70% common (Analysis Peek, Consensus Peek, Second Chance) and 30% rare (Analysis Day Pass, Consensus Day Pass) power-ups
- **Match Grading Integration**: Added `checkAndUpdateDailyChallenges()` call to `autoGradeMatch()` to verify challenges and award rewards when picks are graded
- **Notification System**: Created `notifyChallengeCompleted()` to inform users of bonus stars and power-up rewards earned
- **Leaderboard Position Fix**: Fixed getUserLeaderboardPosition() to use same ET timezone boundaries (Monday-Sunday weekly, 1st-last day monthly) as getLeaderboard()
- **Date Range Comparison**: Uses gte/lte instead of exact equality to avoid timestamp precision edge cases
- **Type Safety**: Structured return types with 1:1 challenge-to-power-up mapping prevent notification crashes

**Power-Up Inventory UI Implementation:**
- **Profile Page Integration**: Added PowerUpInventory component showing earned and premium tactical power-ups (owner-only view for privacy).
- **Real-Time Countdown Timers**: Displays time remaining until weekly reset (Sunday 11:59 PM ET) and daily reset (midnight ET).
- **Collapsible Design**: Minimalist expandable card showing power-up counts, active day passes, and expiration warnings.
- **Premium Benefits Display**: Free users see PremiumBenefits component explaining the "information advantage" model.
- **API Endpoint**: Added `/api/powerups/full-inventory` returning comprehensive power-up data with ET timezone calculations.
- **Privacy Implementation**: Power-up inventory only visible to profile owner (strategic information kept private).

**Power-Up Activation UI (PredictionCard.tsx):**
- **3-Tier Unlock System for AI Analysis**: Premium/unlocked users see analysis immediately → Free users with power-ups see unlock button → Free users without power-ups see upgrade prompt
- **3-Tier Unlock System for Consensus View**: Same progressive disclosure pattern ensuring fair information advantage
- **Second Chance Button**: Shows "Undo Pick" button when user has already made a pick (before match starts) with remaining Second Chance power-ups
- **Confirmation Dialogs**: Three AlertDialog modals confirm power-up usage (Analysis Peek, Consensus Peek, Second Chance) showing remaining counts
- **State Rehydration**: Fetches match-specific unlock state via `/api/powerups/match-unlocks/:matchId` so peeked matches stay unlocked after page reload
- **Day Pass Priority**: Active day passes automatically unlock content; per-match peeks persist independently
- **Backend Endpoint**: Added `GET /api/powerups/match-unlocks/:matchId` checking powerUpUsageLog for ANALYSIS_PEEK/CONSENSUS_PEEK usage
- **Conversion Loop**: Earn power-up → use it → see premium feature → want unlimited access → subscribe to Pro Punter

### Recent Changes (November 15, 2025)
**Power-Up System Redesign - Information Advantage Model:**
- **Oracle Mode Removed**: Exact AI confidence percentage removed as it provides no actionable value.
- **Premium Always-On Info**: Premium users now have unlimited AI analysis and consensus view access (no limits).
- **Premium Tactical Power-Ups**: Safety Net (2/week) and Second Chance (1/day) for premium users.
- **Earned Power-Up Inventory**: Free users earn power-ups through daily challenges with weekly reset (use it or lose it).
- **Power-Up Types**: Analysis Peek/Day Pass, Consensus Peek/Day Pass, Second Chance (earned via challenges).
- **Reward Distribution**: 70% common (single-match peeks), 30% rare (day passes).
- **Weekly Reset**: All earned power-ups reset Sunday 11:59 PM ET, preventing indefinite stacking.
- **Fair Competition**: All users have equal star-earning potential regardless of payment status.

### System Architecture

#### UI/UX Decisions
The platform uses a retro monochrome, terminal-inspired design with monospace fonts and zero border radius, enforced by a custom design system built with Shadcn/ui and Radix UI primitives. It is optimized for mobile viewports.

#### Technical Implementations
**Frontend:** React 18, TypeScript, Vite, Wouter for routing, TanStack Query for server state management, WebSockets for real-time updates, and Tailwind CSS for styling.
**Backend:** Node.js, Express.js, and TypeScript. Drizzle ORM for type-safe PostgreSQL interactions. Authentication uses Replit Auth (OIDC) and Passport.js with session storage, implementing a RESTful API and WebSocket server.
**AI System:** Utilizes Groq AI (Llama-3.3-70B-Versatile) for automated prediction and analysis. The analytics engine calculates win probability via a weighted multi-factor model, including an Elo Rating System, Non-linear Rest Curve, Bayesian Reliability Scoring, Isotonic Calibration, and Logistic Regression to learn optimal weights. It features an Enhanced Player-Stats Analytics (14-Feature Model) with a fallback, and Monte Carlo Uncertainty Quantification for confidence intervals. An automated ML pipeline orchestrates daily model training, calibration, and updates.
**Data Flow:** Raw AI confidence is calibrated, displayed, and logged for daily metrics and model retraining.
**Database:** PostgreSQL, hosted on Neon, managed by Drizzle ORM, supporting users, teams, matches, predictions, gamification, chat, and ML-specific tables.

#### Feature Specifications
*   **Gamification:** Star-earning for correct picks with confidence-based penalties, streak building, unlimited rank-based progression with Prophet ranks using tier × 1000 formula (Prophet I=1000★, Prophet IV=4000★, Prophet X=10000★, unlimited tiers), rank decay system (5★ lost per 14 days inactivity, floor at Challenger I), achievements, and leaderboards. 
    - **Rank Structure:** Rookie I-III (3 tiers), Challenger I-III (3 tiers), Elite I-IV (4 tiers), Master I-IV (4 tiers), Legend I-V (5 tiers), Oracle I-V (5 tiers), Sage I-V (5 tiers), Prophet I-∞ (unlimited tiers).
    - **Key Thresholds:** Rookie III (35★), Challenger III (125★), Elite IV (315★), Master IV (585★), Legend V (785★), Oracle V (880★), Sage V (975★), Prophet I+ (tier × 1000).
*   **Prediction System:** AI-driven daily NBA and EPL match predictions with detailed analysis, post-mortem learning, and real-time generation.
*   **Competitions:** Weekly ($20 prize) and Monthly ($50 prize) competitions for highest stars, with automatic winner capture via cron jobs at 11:59 PM ET.
*   **Daily Challenges:** Four daily challenges (Perfect Day, Streak Keeper, Contrarian King, AI Whisperer) offering bonus stars. Challenge completion randomly awards earned power-ups: 70% chance for common (Analysis Peek, Consensus Peek, Second Chance), 30% chance for rare (Analysis Day Pass, Consensus Day Pass).
*   **Confidence System:** All users can choose LOW (+1★/-0★), MEDIUM (+2★/-1★), or HIGH (+3★/-2★) confidence levels for free. No power-ups required.
*   **Power-Ups (Information Advantage Model):** 
    - **Premium Always-On:** Unlimited AI analysis + unlimited consensus view (never locked)
    - **Premium Tactical:** Safety Net (2/week - converts loss to push), Second Chance (1/day - undo one pick)
    - **Earned Power-Ups (Free Users):** Analysis Peek (single match), Analysis Day Pass (all matches today), Consensus Peek (single match), Consensus Day Pass (all matches today), Second Chance (single use)
    - **Weekly Reset:** All earned power-ups reset Sunday 11:59 PM ET (use it or lose it)
    - **Day Pass Expiration:** Day passes expire at 11:59 PM ET on activation day
*   **Social Interaction:** Real-time public match chat, direct messaging, and a notification system.
*   **Data Management:** Automated cron jobs for data syncing, prediction generation, live score updates, and gamification resets.
*   **ML Monitoring Dashboard:** Full-stack implementation for visualizing metrics trends, calibration curves, and Elo rating trends.
*   **Team Profile Pages:** Individual team analytics displaying Elo-based power ratings and match history.
*   **CBS Sports-Inspired Power Rankings:** Displaying NBA and EPL teams ranked by Elo rating.
*   **Player Statistics (NBA):** Detailed box scores for completed NBA games.
*   **Premium Tier System ("Pro Punter"):** A $9.99/month subscription positioned as "information advantage" model - offering unlimited AI analysis access, unlimited consensus view, full analytics dashboard, and tactical power-ups (Safety Net 2/week, Second Chance 1/day). Premium users get better tools and information, NOT more stars. Stripe is integrated for subscription processing.
*   **Star Rewards/Penalties System:** All confidence levels free for all users. LOW (+1★/-0★), MEDIUM (+2★/-1★), HIGH (+3★/-2★). Fair competition ensured.

### External Dependencies

#### Authentication
*   **Replit Auth:** OpenID Connect (OIDC) user authentication.

#### Real-Time Communication
*   **WebSocket Protocol:** Bidirectional messaging.

#### External Data Providers
*   **ESPN Hidden API:** Real-time NBA/EPL live scores, schedules, match data, team standings, rosters, and EPL play-by-play.
*   **BallDontLie GOAT Tier API:** NBA injuries, team statistics, and historical game data.
*   **Groq LLM API:** Automated prediction generation and AI post-mortem analysis (Llama-3.3-70B-Versatile).
*   **Odds API:** Betting odds and line movement analysis.
*   **Brave Search API:** Web search and news aggregation.
*   **Stripe:** Payment processing for subscriptions.