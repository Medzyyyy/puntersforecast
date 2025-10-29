## Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform where an AI system ("The Machine") provides daily NBA and EPL match predictions. Users can interact with predictions, earn stars for correct picks, build streaks, and progress through a rank-based system. The platform features real-time match chat, achievements, and leaderboards, all within a retro monochrome aesthetic. Its core purpose is to engage users through gamified sports predictions and social interaction. The AI system uses an analytics-driven prediction engine that independently calculates win probability using multi-factor analysis (team stats, injury impact, head-to-head history, rest advantage, home advantage) and uses odds as a reference, not a decision-maker.

## Recent Changes (October 29, 2025)
**Achievement System Overhaul:** Fixed critical bug where most achievements weren't unlocking (only streak achievements were being checked). Implemented comprehensive achievement checking system in `rank-system.ts` that runs after every graded pick, checking all achievement types: picks, stars, streaks, wins vs Machine, accuracy, social, and rank. Increased difficulty thresholds 5x for competitive balance: picks (50/250/500/1250), stars (100/250/500/1000), slayer wins (25/50/125), social followers (25/50/125). Streaks and accuracy thresholds unchanged. Created admin backfill endpoint `/api/admin/backfill-achievements` (admin-only) to retroactively award missing achievements to existing users. System uses `bestStreak` for historical achievement unlocking and caches data efficiently to prevent redundant queries. Renamed "FOUNDERMEMBER" → "FOUNDING MEMBER" and fixed achievement page ordering to display BRONZE → SILVER → GOLD → PLATINUM → SPECIAL (easiest to hardest).

**Countdown Timer:** Added countdown timer to home page empty state showing "Next predictions in: XX:XX" when no predictions available, reassuring users that predictions are generated hourly.

## User Preferences
Preferred communication style: Simple, everyday language.

## System Architecture

### UI/UX Decisions
The platform features a retro monochrome, terminal-inspired design with monospace fonts and zero border radius. A custom design system built with Shadcn/ui and Radix UI primitives enforces these strict aesthetic constraints.

### Technical Implementations
**Frontend:** Developed with React 18, TypeScript, Vite, and Wouter for routing. It uses TanStack Query for server state management, WebSockets for real-time updates, and Tailwind CSS for styling.
**Backend:** Built with Node.js, Express.js, and TypeScript. Drizzle ORM handles type-safe PostgreSQL database interactions (hosted on Neon). Authentication is managed via Replit Auth (OIDC) and Passport.js with session storage. A RESTful API and WebSocket server provide data access and real-time communication.
**AI System:** Utilizes Groq AI (Llama-3.3-70B-Versatile) for automated prediction generation, detailed analysis, and team-specific learning. The system employs sport-specific prompts with dedicated analytics terminology: NBA uses advanced basketball analytics (Four Factors via Dean Oliver's framework: eFG%, TOV%, ORB%, FTr; shot quality zones with rim/mid-range/3PT distribution; lineup impact modeling); EPL uses football-specific analysis (goals scored/conceded, possession, shots on target, clean sheets, squad depth, fixture congestion). The prediction engine calculates win probability independently using multi-factor weights: 35% team performance, 25% injury impact, 20% H2H history, 10% rest advantage, 10% home advantage. Betting odds receive 0% weight in calculations and serve only as market reference. **Team-Specific Learning System:** After each match, the system generates dual-team post-mortem analysis that independently evaluates both teams' performance (strengths demonstrated by winner, weaknesses exposed by loser; for draws, both strengths and weaknesses for each team). These insights are stored as team-specific memories (categorized by offense, defense, injuries, rest, situational, tactical) with validation tracking and recency scoring. When generating predictions, the system fetches and applies relevant memories for both teams in two ways: (1) **AI Prompt Integration**: Memories are included in the prediction prompt for contextual analysis, and (2) **Analytics Engine Integration**: Team memories directly influence the analytics calculation through a **Team Memory Resilience** system—offensive/tactical strength memories provide injury mitigation (+5% per memory, max +20%), allowing strong teams to overcome injury penalties based on proven recent performance. This prevents the system from undervaluing dominant teams with minor injuries. **Memory Backfill Service**: Admin endpoint `/api/admin/backfill-memories` seeds historical team memories by analyzing completed season games, allowing the system to learn from past performances retroactively. The system is designed to acknowledge missing data and prevent hallucination by requiring explicit data availability.
**Database:** PostgreSQL, hosted on Neon, is the primary database, managed by Drizzle ORM. The schema supports users, teams, matches, predictions, user picks, grading, gamification elements, chat, follows, and notifications. Drizzle Kit manages migrations.

### Feature Specifications
*   **Gamification:** Users earn stars for correct picks, build streaks, and advance through a rank-based system (Rookie → Challenger → Elite → Master → Legend → Oracle → Sage → Prophet). Includes achievements and leaderboards. Rank progression: Rookie (0 stars), Challenger (15), Elite (35), Master (80), Legend (150), Oracle (300), Sage (500), Prophet (1000).
*   **Prediction System:** The AI ("The Machine") provides daily NBA and EPL match predictions with detailed analysis, integrating advanced analytics, betting odds, player stats, injury details, team form, and head-to-head stats. The system uses Four Factors analysis (eFG%, TOV%, ORB%, FTr), shot zone quality metrics (rim/mid-range/3PT distribution), lineup impact modeling (replacement value, cluster penalties, depth scoring), and rest/pace projections (B2B fatigue, expected pace). Predictions are generated only for scheduled matches. Betting odds are mentioned in the analysis for transparency but not used as a calculation factor (0% weight in metrics).
*   **Social Interaction:** Features real-time match chat (publicly accessible with shareable links and guest participation), direct messaging (including group chat), and a comprehensive notification system. Match chats support three user levels: (1) Guests can chat after providing a username (no voting, following, or viewing others' recent picks), (2) Logged-in users without picks can view but not chat, (3) Logged-in users with picks have full participation. Share buttons on prediction cards and chat pages enable viral distribution. Guest usernames are validated server-side (2-20 characters, alphanumeric with dashes/underscores) and stored in localStorage for seamless re-entry.
*   **Data Management:** Automated cron jobs handle data syncing, prediction generation, live score updates, and notification triggers. An automatic cleanup system removes mock data in production.
*   **GDPR Compliance:** Includes Privacy Policy, Terms of Service, a cookie banner, and user options for data export and account deletion.

## External Dependencies

### Authentication
*   **Replit Auth:** Used for OpenID Connect (OIDC) user authentication.

### Real-Time Communication
*   **WebSocket Protocol:** Utilized for bidirectional messaging between client and server.

### External Data Providers
*   **ESPN Hidden API:** Provides real-time NBA/EPL live scores, schedules, match data, play-by-play events, news headlines, team standings/records, and game summaries.
*   **BallDontLie GOAT Tier API:** Premium tier providing NBA injuries (primary source), team statistics, historical game data, and recent results. Comprehensive 1946-present coverage with real-time updates.
*   **API-Sports Basketball & Football:** Fetches current NBA and EPL team rosters and provides EPL play-by-play events (goals, cards, substitutions). Also provides EPL injury data.
*   **Groq LLM API:** Powers automated prediction generation and AI post-mortem analysis using Llama-3.3-70B-Versatile.
*   **Odds API:** Provides betting odds and line movement analysis.
*   **Brave Search API:** Used for web search and news aggregation with freshness filters.
*   **ESPN Injury API:** Provides NBA injury data as fallback when BallDontLie returns no injuries.