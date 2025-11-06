## Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform featuring an AI system ("The Machine") that provides daily NBA and EPL match predictions. It aims to engage users through gamified sports predictions, offering features like earning stars for correct picks, building streaks, a rank-based progression system, real-time match chat, achievements, and leaderboards. The platform presents a retro monochrome aesthetic. The AI uses an analytics-driven engine for win probability, considering multi-factor analysis (team stats, injury impact, head-to-head history, rest advantage, home advantage), with betting odds used only as reference.

## User Preferences
Preferred communication style: Simple, everyday language.

## System Architecture

### UI/UX Decisions
The platform features a retro monochrome, terminal-inspired design with monospace fonts and zero border radius. A custom design system built with Shadcn/ui and Radix UI primitives enforces these strict aesthetic constraints. Mobile viewport optimization ensures a desktop-like experience on mobile with a zoomed-out view and disabled user zooming.

### Technical Implementations
**Frontend:** React 18, TypeScript, Vite, Wouter for routing, TanStack Query for server state management, WebSockets for real-time updates, and Tailwind CSS for styling.
**Backend:** Node.js, Express.js, and TypeScript. Drizzle ORM for type-safe PostgreSQL interactions. Authentication via Replit Auth (OIDC) and Passport.js with session storage. A RESTful API and WebSocket server.
**AI System:** Utilizes Groq AI (Llama-3.3-70B-Versatile) for automated prediction generation and detailed analysis. It employs sport-specific prompts and an analytics engine that calculates win probability based on multi-factor weights. A Team-Specific Learning System generates post-mortem analyses, storing insights as team-specific memories which influence analytics and prediction confidence through a Team Memory Resilience system. A Memory Backfill Service allows retroactively seeding historical team memories. The system includes a sophisticated weighted team power ranking algorithm that prioritizes recent performance, opponent quality, and pattern reliability. **Analytics-Enhanced Predictions:** Team power rankings from the analytics dashboard are now integrated directly into AI prediction prompts, providing the Machine with memory-validated team performance data (rank, net strength, edge score, and signal) to improve prediction quality and confidence.

**ML Enhancements (Phase 1 - COMPLETED):** The system now includes production-ready machine learning improvements:

**(1) Non-linear Rest Curve** - Replaces linear rest calculation with a physiologically-grounded curve: back-to-back games incur -6 penalty (fatigue), optimal recovery at 2-3 days (0 adjustment), and rust factor for 6+ days off (diminishing returns). Implemented in `server/services/ml/rest-curve.ts` and integrated into analytics engine.

**(2) Bayesian Reliability Scoring** - Team memory validation uses Bayesian smoothing (α=2, β=2 prior) to prevent small-sample overfitting. Calculates reliability as `(validated + α) / (validated + invalidated + α + β)`, providing conservative reliability estimates for memories with limited validation history. Persisted in `team_performance_memory` table and integrated into memory validation workflows.

**(3) Isotonic Calibration** - Implements Pool Adjacent Violators (PAV) algorithm to ensure predicted probabilities are well-calibrated (e.g., 70% predictions should win ~70% of the time). The system:
- Stores both raw (pre-calibration) and calibrated probabilities separately
- Raw probabilities used for ML training, calibrated shown to users
- Trains isotonic calibration daily when 200+ samples available
- Applies calibration mapping during prediction generation
- Implemented in `server/services/ml/calibration.ts`

**(4) Performance Metrics Tracking** - Comprehensive metrics system logs Brier Score and Log Loss daily for continuous model evaluation:
- Predictions logged to `model_predictions_raw` table with raw probabilities
- Daily aggregation computes season and overall performance metrics
- Metrics stored in `model_metrics_daily` table
- All predictions use unified model version "v2.0" for consistent tracking
- Implemented in `server/services/ml/metrics.ts`

**(5) Automated ML Pipeline** - Daily cron job (3:00 AM UTC) orchestrates:
- Computation of daily metrics (Brier Score, Log Loss)
- Training of isotonic calibration (when sufficient samples exist)
- Storage of calibration mappings for next day's predictions
- Scheduled in `server/cron-jobs.ts`

**ML Enhancements (Phase 2 - COMPLETED):** Elo Rating System integration for superior team strength modeling:

**(1) Elo Calculation Engine** - Standard Elo formula with sport-specific K-factors and home advantage modeling:
- K-factors: NBA=32 (higher volatility), EPL=20 (more stable)
- Home advantage: +100 Elo points for home team in expected score calculation
- Season carryover: 75% of previous season's final rating + 25% regression to league mean (1500)
- Implemented in `server/services/ml/elo-engine.ts`

**(2) Daily Elo Updates** - Automated cron job (4:00 AM UTC) processes completed matches:
- Updates Elo ratings for both teams based on actual outcomes
- Handles wins, losses, and draws correctly
- Persists daily snapshots with pre-game and post-game ratings
- Critical bug fixes ensure ratings update properly for all outcomes
- Scheduled in `server/cron-jobs.ts`

**(3) Analytics Integration** - Elo is now the primary prediction factor with rebalanced weights:
- **Elo: 40%** (strongest predictor, captures team strength and momentum)
- Team Stats: 25% (offensive/defensive ratings)
- Injuries: 20% (roster impact with memory validation)
- H2H: 5% (minimized in favor of Elo)
- Rest: 5% (non-linear curve)
- Home: 5% (reduced due to Elo's home advantage modeling)
- Elo ratings fetched from historical snapshots for accurate time-based lookups
- Integrated in `server/analytics-engine.ts`

**(4) Historical Tracking** - Complete Elo history via `team_elo_daily` table:
- Stores daily snapshots with pre/post-game ratings
- Season-aware tracking with proper initialization
- Date-constrained queries for accurate historical analysis
- Enables future Elo-based analytics dashboards

**Data Flow:** AI generates raw confidence → Isotonic calibration applied → Users see calibrated probability → Match graded → Raw probability logged → Daily cron computes metrics and trains calibration → Elo ratings updated → Improved predictions next cycle.
**Database:** PostgreSQL, hosted on Neon, managed by Drizzle ORM. The schema supports users, teams, matches, predictions (with separate raw and calibrated confidence fields), user picks, grading, gamification elements, chat, follows, notifications, and ML system tables:
- `model_predictions_raw`: Raw prediction logging for calibration training
- `calibration_isotonic`: Isotonic calibration mappings (PAV algorithm output)
- `model_metrics_daily`: Daily Brier Score and Log Loss tracking
- `team_performance_memory`: Extended with Bayesian reliability fields (bayesianReliability, reliabilityAlpha, reliabilityBeta)
- `team_elo_daily`: Daily Elo rating snapshots with pre/post-game ratings (Phase 2)
- `feature_audit`, `model_coeffs`: Reserved for future ML phases
Drizzle Kit manages migrations via `npm run db:push`.

### Feature Specifications
*   **Gamification:** Users earn stars for correct picks, build streaks, and advance through a rank-based system (Rookie → Prophet). Includes achievements and leaderboards.
*   **Prediction System:** The AI ("The Machine") provides daily NBA and EPL match predictions with detailed analysis, integrating advanced analytics. Predictions are generated only for scheduled matches. An enhanced post-mortem analysis system learns from both correct and incorrect predictions.
*   **Social Interaction:** Features real-time match chat (publicly accessible with shareable links and guest participation), direct messaging, and a comprehensive notification system. Guest usernames are validated for content (e.g., no emojis) and stored in localStorage.
*   **Data Management:** Automated cron jobs handle data syncing, prediction generation, live score updates, and notification triggers.
*   **Betting Lab (Experimental):** A comprehensive betting simulation system tracks hypothetical performance, automatically placing flat bets on high-confidence predictions, and building parlays. It includes auto-grading and a dashboard displaying bankroll, profit, and win rates.
*   **GDPR Compliance:** Includes Privacy Policy, Terms of Service, a cookie banner, and user options for data export and account deletion.

## External Dependencies

### Authentication
*   **Replit Auth:** Used for OpenID Connect (OIDC) user authentication.

### Real-Time Communication
*   **WebSocket Protocol:** Utilized for bidirectional messaging between client and server.

### External Data Providers
*   **ESPN Hidden API:** Provides real-time NBA/EPL live scores, schedules, match data, and team standings.
*   **BallDontLie GOAT Tier API:** Premium tier providing NBA injuries, team statistics, and historical game data.
*   **API-Sports Basketball & Football:** Fetches current NBA and EPL team rosters, EPL play-by-play events, and EPL injury data.
*   **Groq LLM API:** Powers automated prediction generation and AI post-mortem analysis using Llama-3.3-70B-Versatile.
*   **Odds API:** Provides betting odds and line movement analysis.
*   **Brave Search API:** Used for web search and news aggregation.
*   **ESPN Injury API:** Provides NBA injury data as a fallback.