## Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform where an AI system ("The Machine") provides daily NBA and EPL match predictions. Users can interact with predictions, earn stars for correct picks, build streaks, and progress through a rank-based system. The platform features real-time match chat, achievements, leaderboards, and adheres to a retro monochrome aesthetic with strict design constraints. Its core purpose is to engage users through gamified sports predictions and social interaction within a unique, nostalgic interface.

## Recent Changes & Fixes
*   **2025-10-20:** Enhanced prediction engine with comprehensive ESPN data - Added ESPN News, Team Info, and Game Summary services to supplement prediction data. Prediction engine now fetches ESPN news headlines (30min cache), team standings and records (1hr cache) for both NBA and EPL. This provides free, high-quality news and current team performance data alongside existing Brave Search, reducing API costs while improving prediction accuracy. ESPN endpoints added: `/basketball/nba/news`, `/basketball/nba/teams/{team}`, `/soccer/eng.1/news`, `/soccer/eng.1/teams/{team}`, and game summary endpoints. All ESPN data cached and integrated into AI prediction prompts with proper availability tracking.
*   **2025-10-18 (Late Evening):** Implemented EPL play-by-play using API-Sports Football - User confirmed ESPN doesn't have detailed play-by-play for soccer. Switched to API-Sports Football (same key as Basketball) for EPL match events. Added api_sports_fixture_id column to matches table. Updated syncEPLMatches to automatically find and store API-Sports fixture IDs by matching team names and dates. fetchEPLPlayByPlay now uses API-Sports getFixtureEvents() to retrieve goals, cards, and substitutions with timestamps, player names, and assists. Cron job updated to pass match ID (not ESPN ID) for database lookup. Tested successfully: API-Sports fixture 1379041 returned 2 goals and 2 yellow cards for live match. EPL play-by-play now has same reliability as NBA using real API data.
*   **2025-10-18 (Evening):** Replaced broken RapidAPI NBA Injuries with ESPN Injury API - RapidAPI was failing with 429 rate limit errors and 404 responses. ESPN provides free, public injury data with no authentication required. Created new espn-injuries.ts service that fetches team-specific injury reports with player names, status (Out/Day-To-Day/Questionable), detailed descriptions, and dates. Supports all 30 NBA teams with automatic abbreviation mapping. Cached with 1-hour TTL. Tested and verified: Successfully retrieved 11 injuries for Warriors vs Lakers including critical players like LeBron James (OUT - nerve issue) and Jonathan Kuminga (Day-To-Day - ankle). ESPN data is more reliable, always available, and updates regularly.
*   **2025-10-18:** Enhanced Brave Search API integration for maximum prediction accuracy - Added 4 new specialized search functions (searchPlayerNews, searchTeamForm, searchBreakingNews, searchGameRecap) with intelligent caching (2hr for general news, 1hr for player-specific, no cache for breaking news). Prediction engine now gathers comprehensive intelligence: match previews, team form analysis, player-specific news for top 3 players per team, and breaking news within 2 hours of game time. Post-mortem generator upgraded to use targeted game recaps with date-based searching. Total query usage: ~10-13 per prediction, ~6,600/month (well within 15,000 limit from $5 Brave plan). Tested and verified all features working with caching operational.
*   **2025-10-17 (Evening):** Replaced SerpAPI with Brave Search API for news aggregation - SerpAPI was experiencing frequent 429 rate limit errors. Brave Search API offers 2,000 free queries/month (vs SerpAPI's 100), 5x cheaper pricing ($3/1K vs $15/1K), faster direct index access, and no rate limits. Created new brave-search-api.ts service with support for fresh news (past week filter) and injury news (past day filter). Updated prediction engine and post-mortem generator to use new API. Removed old SerpAPI service.
*   **2025-10-17:** Fixed AI hallucination prevention system - Added comprehensive anti-hallucination safeguards to prediction engine after diagnosing API failures causing fabricated predictions. Created DATA AVAILABILITY SUMMARY section in AI prompts explicitly listing which data sources are available (Odds, Stats, Injuries, Rosters, News) with CRITICAL INSTRUCTION forcing AI to acknowledge missing data instead of inventing plausible-sounding statistics. API error handling: Injuries service handles 404 errors gracefully with caching, all failures logged with fallback to available data sources. Added comprehensive logging tracking hasOdds/hasHomeStats/hasAwayStats/hasInjuryData/hasRoster/hasNews flags. Tested system: AI now correctly states "While betting odds are unavailable for this matchup" and "without specific stats or injury reports, it's difficult to assess" when APIs fail, preventing fabrication of fake odds (+150/-120) and player stats. Added team name normalization (LA Clippers → Los Angeles Clippers) to fix API lookup failures. Current API status documented in External Data Providers section below.

## User Preferences
Preferred communication style: Simple, everyday language.

## System Architecture

### UI/UX Decisions
The platform features a retro monochrome aesthetic with a terminal-inspired design. It utilizes monospace fonts and zero border radius. A custom design system leverages Shadcn/ui and Radix UI primitives to enforce strict design constraints, creating a unique and nostalgic interface.

### Technical Implementations
**Frontend:** Built with React 18, TypeScript, Vite, and Wouter for routing. It uses TanStack Query for server state management and Tailwind CSS for styling. State management combines TanStack Query for server data with WebSockets for real-time updates.
**Backend:** Uses Node.js with Express.js and TypeScript. Drizzle ORM handles type-safe database interactions. Authentication is managed via Replit Auth (OIDC) and Passport.js with PostgreSQL-backed session storage. A RESTful API provides access to data, while a WebSocket server enables real-time communication.
**AI System:** Utilizes Groq AI (Llama-3.3-70B-Versatile) for automated prediction generation, detailed analysis, and post-mortem learning from incorrect predictions to enhance future accuracy. It is designed to acknowledge missing data rather than fabricating information.
**Database:** PostgreSQL, hosted on Neon, is the primary database, accessed via Drizzle ORM. The schema includes tables for users, teams, matches, predictions, user picks, grading, points ledger, achievements, daily gold picks, community counters, a full chat system, follows, and notifications. Drizzle Kit manages schema migrations.

### Feature Specifications
*   **Gamification:** Users earn stars for correct picks, build streaks, and progress through a rank-based system (Rookie, Challenger, Elite, Master, Legend, Oracle). Includes achievements (e.g., [PIONEER], [FIRST PICK]) and leaderboards.
*   **Prediction System:** AI ("The Machine") provides daily NBA and EPL match predictions with detailed analysis, including betting odds, player stats, injury details, team form, and head-to-head stats. Predictions are only available for scheduled matches to prevent late predictions.
*   **Social Interaction:** Real-time match chat, direct messaging with group chat support, and a comprehensive notification system.
*   **Data Management:** Automated cron jobs handle daily data syncing, prediction generation, gold pick reveals, live score updates, and notification triggers. An automatic cleanup system removes mock data in production.
*   **GDPR Compliance:** Includes Privacy Policy and Terms of Service pages, a cookie banner, and user options for data export and account deletion.

## External Dependencies

### Authentication
*   **Replit Auth:** Used for OpenID Connect (OIDC) user authentication.

### Real-Time Communication
*   **WebSocket Protocol:** Utilized for bidirectional messaging between client and server.

### External Data Providers
*   **ESPN Hidden API:** Provides real-time NBA/EPL live scores, schedules, match data, play-by-play events, news headlines, team standings/records, and game summaries. ✅ **Status: Working** - Used for NBA play-by-play updates, latest news headlines (both leagues), team standings/records for prediction analysis, and detailed game statistics. Free API endpoints include:
    - `/basketball/nba/scoreboard` - Live scores and schedules
    - `/basketball/nba/news` - Latest NBA news headlines (30min cache)
    - `/basketball/nba/teams/{team}` - Team info, standings, records (1hr cache)
    - `/basketball/nba/summary?event={id}` - Detailed game statistics
    - `/soccer/eng.1/scoreboard` - EPL live scores and schedules
    - `/soccer/eng.1/news` - Latest EPL news headlines (30min cache)
    - `/soccer/eng.1/teams/{team}` - Team info, standings, records (1hr cache)
    - `/soccer/eng.1/summary?event={id}` - Detailed match statistics
*   **API-Sports Basketball & Football:** Fetches current NBA and EPL team rosters for accurate player-team associations. Also provides EPL play-by-play events (goals, cards, substitutions). ✅ **Status: Working** - Uses direct api-sports.io (NOT RapidAPI). Same API key works for both basketball and football. findFixtureId() automatically maps ESPN events to API-Sports fixtures. getFixtureEvents() fetches detailed match events with player names, assists, and timestamps. Used for EPL play-by-play updates every 2 minutes.
*   **Groq LLM API:** Powers automated prediction generation and AI post-mortem analysis using Llama-3.3-70B-Versatile. ✅ **Status: Working**
*   **Odds API:** Provides betting odds and line movement analysis. ✅ **Status: Working** - New key configured 2025-10-18. Currently tracking 42 NBA games and 20 EPL games with 8+ bookmakers per match.
*   **SportsDB API:** Supplies team statistics and historical data. ✅ **Status: Working**
*   **BallsDontLie API:** Fetches NBA team form and recent results for prediction analysis. ✅ **Status: Working**
*   **Brave Search API:** Used for web search and news aggregation with freshness filters (past week for match news, past day for injury news). ✅ **Status: Working** - Provides 2,000 free queries/month, 5x cheaper than SerpAPI, and no rate limits.
*   **ESPN Injury API:** Provides real-time NBA injury reports with player names, status (Out/Day-To-Day/Questionable), detailed descriptions, and update dates. ✅ **Status: Working** - Free public API, no authentication required, 1-hour cache, supports all 30 NBA teams. Replaced broken RapidAPI on 2025-10-18.