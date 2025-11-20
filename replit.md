### Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform that provides daily NBA and EPL match predictions using an AI system ("The Machine"). Its core purpose is to engage users through gamified features such as star earning, streak building, an unlimited rank-based progression system with Prophet ranks, rank decay for inactive users, real-time match chat, achievements, and leaderboards. The platform features a retro monochrome aesthetic and an analytics-driven AI engine that determines win probabilities based on multi-factor analysis, using betting odds only as a reference. The business vision is to create a compelling, gamified experience around sports predictions, leveraging advanced AI to deliver accurate and engaging content to users.

**Current System:** The platform uses V2 scoring (simple AGREE/DISAGREE picks) and a bounty system where users select from 4 daily rotating bounties to earn power-up rewards. Premium users can earn cosmetic rewards from bounties.

**Recent Updates (Nov 2025):**
- Updated V2 scoring: DISAGREE now has -1★ penalty for wrong picks (was 0★) to balance risk/reward
- Added consensus percentage display on AGREE/DISAGREE buttons for premium users
- Enhanced PowerUpInventory to clearly show premium always-on benefits vs tactical power-ups
- Updated bounty reward text to differentiate free (100% power-ups) vs premium (60% power-ups, 40% cosmetics)
- Implemented 7-day expiration system for badges to create scarcity (colors/titles remain permanent)
- Added expiration countdown display in cosmetics modal showing time remaining for badges
- Added automated cron job for daily badge expiration cleanup at midnight ET
- Fixed cosmetics display bug using Cache-Control headers and correct CSS property mapping
- Added cosmetics system for premium user rewards (badges, name colors, titles)
- Fixed admin dashboard to support server-side search across all users
- Removed season branding from user-facing UI
- Implemented automatic bounty seeding on server startup
- Hidden premium upgrade CTAs until Stripe integration is fully configured

### User Preferences
Preferred communication style: Simple, everyday language.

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
*   **Gamification:** Star-earning for correct picks, streak building, unlimited rank-based progression with Prophet ranks using tier × 3000 formula (Prophet I=3000★, Prophet IV=12000★, Prophet X=30000★, unlimited tiers), rank decay system (5★ lost per 14 days inactivity, floor at Challenger I), achievements, and leaderboards. 
    - **Rank Structure:** Rookie I-III (3 tiers), Challenger I-III (3 tiers), Elite I-IV (4 tiers), Master I-IV (4 tiers), Legend I-V (5 tiers), Oracle I-V (5 tiers), Sage I-V (5 tiers), Prophet I-∞ (unlimited tiers).
    - **Key Thresholds:** Rookie III (45★), Challenger III (150★), Elite IV (360★), Master IV (650★), Legend V (1125★), Oracle V (1725★), Sage V (2450★), Prophet I+ (tier × 3000).
*   **Prediction System:** AI-driven daily NBA and EPL match predictions with detailed analysis, post-mortem learning, and real-time generation.
*   **Competitions:** Weekly ($20 prize) and Monthly ($50 prize) competitions for highest stars, with automatic winner capture via cron jobs.
*   **Bounty System:** User-choice bounty system where 4 daily bounties are randomly selected and displayed to all users. Free users can select 1 bounty slot, premium users get 2 slots. Upon completion:
    - Free users receive power-up rewards: 70% common (Analysis Peek, Consensus Peek, Second Chance), 30% rare (Analysis Day Pass, Consensus Day Pass)
    - Premium users receive: 60% power-up, 40% cosmetic reward
    - Bounties rotate daily at midnight ET. Replaces the old fixed daily challenges system.
*   **Cosmetics System:** Premium users can unlock and equip cosmetic items (badges, name colors, titles) earned from bounty completions (40% chance). Cosmetics are publicly visible in profiles, leaderboards, and chat for social proof. Rarity tiers: COMMON, RARE, LEGENDARY.
    - **Badge Expiration:** Badges are temporary and expire 7 days after unlock to create scarcity and prestige. Expiration countdown is visible in the cosmetics modal. Colors and titles are permanent once unlocked.
    - **Automated Cleanup:** Daily cron job at midnight ET automatically removes expired badges from user inventories.
*   **V2 Scoring:** Simple AGREE/DISAGREE picks replace the old confidence-based system (LOW/MEDIUM/HIGH). AGREE: +1★ correct / 0★ wrong (no penalty). DISAGREE: +2★ correct / -1★ wrong (higher risk, higher reward/penalty).
*   **Power-Ups (Information Advantage Model):**
    *   **Premium Always-On:** Unlimited AI analysis + unlimited consensus view.
    *   **Premium Tactical:** Safety Net (2/week), Second Chance (1/day).
    *   **Earned Power-Ups (Free Users):** Analysis Peek (single match), Analysis Day Pass (all matches today), Consensus Peek (single match), Consensus Day Pass (all matches today), Second Chance (single use).
    *   **Weekly Reset:** All earned power-ups reset Sunday 11:59 PM ET.
*   **Social Interaction:** Real-time public match chat, direct messaging, and a notification system.
*   **Data Management:** Automated cron jobs for data syncing, prediction generation, live score updates, and gamification resets.
*   **ML Monitoring Dashboard:** Full-stack implementation for visualizing metrics trends, calibration curves, and Elo rating trends.
*   **Team Profile Pages:** Individual team analytics displaying Elo-based power ratings and match history.
*   **CBS Sports-Inspired Power Rankings:** Displaying NBA and EPL teams ranked by Elo rating.
*   **Player Statistics (NBA):** Detailed box scores for completed NBA games.
*   **Premium Tier System ("Pro Punter"):** A $9.99/month subscription offering unlimited AI analysis access, unlimited consensus view, full analytics dashboard, and tactical power-ups (Safety Net 2/week, Second Chance 1/day).

### Deployment & Operations

#### Health Checks
The server provides health check endpoints for deployment monitoring:
- `/health` - Simple health check endpoint returning 200 OK
- `/api/health` - API health check endpoint returning 200 OK

#### Rank Migration
After updating the rank progression system (Prophet I at 3000★), a migration script recalculates all user ranks:
- **Development:** Runs automatically on server startup
- **Production:** Run manually after deployment using: `npx tsx server/scripts/run-rank-migration.ts`

The migration safely recalculates each user's rank and stars-within-tier based on their totalCareerStars using the new progression thresholds.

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