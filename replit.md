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

**ML Enhancements (Phase 3 - COMPLETED):** Logistic Regression for Auto-Learning Optimal Weights:

**(1) Feature Extraction** - Differential feature vectors for binary classification:
- Extracts home-away differences: Elo diff, stats diff, injury diff, H2H diff, rest diff, home advantage
- Normalized vectors (e.g., 100 Elo points = 1.0) for stable gradient descent
- Metadata tracking (league, team IDs, season) for analysis
- Implemented in `server/services/ml/feature-extraction.ts`

**(2) Logistic Regression Trainer** - Binary classification with gradient descent:
- Sigmoid activation: P(home win) = 1 / (1 + exp(-z))
- Full-batch gradient descent with learning rate decay (0.1 → 0.001)
- L2 regularization (λ=0.01) prevents overfitting
- Early stopping on convergence (threshold=1e-6)
- Converts coefficients to normalized weights (sum to 1.0)
- Implemented in `server/services/ml/logistic-regression.ts`

**(3) Weight Manager** - Season-aware weight storage and retrieval:
- Stores learned weights in `model_coeffs` table with season scoping
- Automatic fallback to default weights if <100 samples available
- Weight smoothing: 70% learned + 30% default to prevent overfitting
- Season calculation from match dates (Oct-Jun cycle)
- Implemented in `server/services/ml/weight-manager.ts`

**(4) Model Trainer** - Automated training pipeline:
- Orchestrates: fetch matches → extract features → train model → save weights
- Separate models per league (NBA vs EPL have different dynamics)
- Minimum 100 completed matches required for statistical validity
- Reconstructs analytics from historical matches for feature consistency
- Dataset balance tracking (home wins vs away wins)
- Implemented in `server/services/ml/trainer.ts`

**(5) Analytics Integration** - Learned weights as prediction foundation:
- Fetches season-specific learned weights for each prediction
- Uses learned weights as base, then applies historical learning adjustments (±10%)
- Seamless fallback to Phase 2 defaults if learned weights unavailable
- Maintains compatibility with point-based factors (H2H, rest, home)
- Updated in `server/analytics-engine.ts`

**(6) Daily Automation** - Automated cron job (5:00 AM UTC) trains models:
- Runs after Elo updates (4:00 AM UTC) to use latest ratings
- Trains separate models for NBA and EPL
- Stores learned weights with sample count metadata
- Scheduled in `server/cron-jobs.ts`

**Current Weights:** Default Phase 2 weights (Elo 40%, teamStats 25%, injuries 20%, h2h 5%, rest 5%, home 5%) will be automatically replaced by learned weights once 100+ graded matches are available per league.

**Data Flow:** AI generates raw confidence → Isotonic calibration applied → Users see calibrated probability → Match graded → Raw probability logged → Daily cron computes metrics and trains calibration → Elo ratings updated → Model weights retrained → Improved predictions next cycle.
**Database:** PostgreSQL, hosted on Neon, managed by Drizzle ORM. The schema supports users, teams, matches, predictions (with separate raw and calibrated confidence fields), user picks, grading, gamification elements, chat, follows, notifications, and ML system tables:
- `model_predictions_raw`: Raw prediction logging for calibration training
- `calibration_isotonic`: Isotonic calibration mappings (PAV algorithm output)
- `model_metrics_daily`: Daily Brier Score and Log Loss tracking
- `team_performance_memory`: Extended with Bayesian reliability fields (bayesianReliability, reliabilityAlpha, reliabilityBeta)
- `team_elo_daily`: Daily Elo rating snapshots with pre/post-game ratings (Phase 2)
- `model_coeffs`: Learned weight coefficients from logistic regression (Phase 3)
- `feature_audit`: Reserved for future ML phases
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