# PuntersForecast

## Overview

PuntersForecast is a minimalist, terminal-inspired sports prediction platform where "The Machine" (an AI system) posts daily predictions for NBA and EPL matches. Users can agree or disagree with predictions, earn stars for correct picks, build streaks, and climb through a rank-based progression system from Rookie to Oracle. The application features real-time chat for each match, achievements, leaderboards, and a retro monochrome aesthetic with strict design constraints.

## User Preferences

Preferred communication style: Simple, everyday language.

## Recent Fixes (October 2025)

**Prediction Caching Issue (Oct 11, 2025):**
- Fixed critical bug where unauthenticated users saw "That's all for today!" due to aggressive caching
- Root cause: TanStack Query `staleTime: Infinity` + HTTP 304 Not Modified responses
- Solution: Override `staleTime: 0` for predictions query + add `Cache-Control: no-store` headers
- Predictions now always fetch fresh data for both authenticated and unauthenticated users

**Prediction Display Improvements (Oct 12, 2025):**
- Fixed locked state bug: Unauthenticated users were incorrectly seeing "Your prediction is locked"
- Changed prediction display to show actual team names (e.g., "Memphis Grizzlies") instead of "HOME" or "AWAY"
- Unauthenticated users now correctly see "Sign up to beat the machine" button

**Prediction Tracking System Overhaul (Oct 12, 2025):**
- **Critical Bug Fixed:** Removed incorrect "seen predictions" tracking that affected both authenticated and unauthenticated users
- **Unauthenticated users:** Can now refresh infinitely to see random predictions (no tracking whatsoever)
- **Logged-in users:** Only excluded from predictions they've actually MADE PICKS on (not just viewed)
- Result: Users can browse all predictions freely; only see "That's all for today!" after making picks on all available predictions

**Play-by-Play Display Added (Oct 12, 2025):**
- Added live play-by-play events to ChatDrawer component
- LIVE matches now show last 5 play-by-play events at top of chat drawer
- Events refresh every 3 seconds with quarter, clock, description, and score
- Format: "Q1 12:00 Player action Score" in monospace terminal style

**Live Score Header Display (Oct 12, 2025):**
- Added live score display to match chat headers (both ChatDrawer and MatchChat page)
- LIVE matches now show real-time score using team abbreviations instead of "Live Play-by-Play" text
- Format: "OKC 70 - 84 IND" (away score - home score with team abbreviations)
- Auto-refreshes every 3 seconds with cache-control headers to prevent stale data
- New GET /api/matches/:matchId endpoint returns match with team abbreviations and current scores

**Chat Rank Display Fix (Oct 12, 2025):**
- Fixed bug where chat messages showed empty brackets "[]" instead of user rank
- Root cause: Backend sends `rank` field but frontend was looking for `userRank`
- Updated MatchChat.tsx interface and display to use correct `rank` field
- Messages now display properly: "[ROOKIE] username: message text"

**Messaging Search Fix (Oct 12, 2025):**
- Fixed bug where messaging search showed no results even for followed users
- Root cause: Backend wasn't including `following` array in /api/users/:userId/summary response
- Frontend needs this array to filter search results to only show followed users
- Added `following` to API response - users can now search and message people they follow

**Auto-Grading System Implementation (Oct 12, 2025):**
- **Problem:** Grading table was empty because auto-grading code was added AFTER existing matches finished
- **Solution:** Added retroactive grading check to all sync functions (NBA/EPL/BALLDONTLIE)
- **Cron Job:** New 5-minute cron job checks for ungraded FINAL matches and triggers auto-grading
- **Results:** Successfully graded 18 historical FINAL matches on first run
- **Completed Tab:** Now displays ✓/✗ indicators for Machine and User picks based on grading records
- **Limitations:** Matches without predictions skip grading (old test data, not user-facing issue)

## System Architecture

### Frontend Architecture

**Core Technology Stack:**
- React 18 with TypeScript for type safety
- Vite as the build tool and development server
- Wouter for lightweight client-side routing
- TanStack Query (React Query) for server state management and caching
- Tailwind CSS for utility-first styling with custom configuration

**Design System:**
- Shadcn/ui component library with Radix UI primitives
- Custom monochrome color palette enforced through CSS variables
- Terminal aesthetic with monospace fonts (JetBrains Mono, IBM Plex Mono, Inter Mono)
- Zero border radius, no gradients or shadows, ASCII-style visual elements
- Custom rank system with color-coded tags and specific typography rules

**State Management:**
- Server state managed via TanStack Query with aggressive caching (staleTime: Infinity)
- Real-time updates via WebSocket integration for chat and match status
- Custom hooks for authentication (useAuth) and WebSocket connections (useWebSocket)
- Query client configured to handle 401 errors with two behaviors: returnNull or throw

**Key Features:**
- Authentication-gated content with automatic redirect to login
- Real-time chat rooms per match using WebSocket connections
- Dynamic prediction cards with user interaction (Agree/Disagree)
- Profile pages with user stats, achievements, and recent picks
- Leaderboard system with multiple views (daily, weekly, all-time)
- Search functionality for users (fixed query parameter bug in October 2025)
- Notifications panel with unread count and mark as read functionality
- Comprehensive settings page with password management, email preferences, and notification controls
- DM system with group chat support and user search for messaging
- Clickable followers/following lists with Sheet dialogs
- Unfollow and remove follower functionality

### Backend Architecture

**Core Technology Stack:**
- Node.js with Express.js framework
- TypeScript for type safety across the stack
- Drizzle ORM for type-safe database operations
- WebSocket (ws) for real-time bidirectional communication

**Authentication & Session Management:**
- Replit Auth integration using OpenID Connect (OIDC)
- Passport.js strategy for authentication flow
- PostgreSQL-backed session storage using connect-pg-simple
- Session-based authentication with httpOnly cookies
- Custom middleware (isAuthenticated) for protected routes

**API Design:**
- RESTful endpoints under /api namespace
- Authentication required for all user-specific operations
- Query parameter support for filtering (leaderboards, search)
- Structured error handling with consistent status codes
- Request/response logging middleware with duration tracking

**Real-Time Features:**
- WebSocket server running alongside HTTP server
- Separate message types for chat and match updates
- Automatic reconnection logic on client disconnection
- Broadcasting system for real-time updates across connected clients
- Consistent chat message format: [RANK]username: message (used in both match chat and DMs)
- Group chat logic: converting 2-person DM to group creates new thread instead of modifying original

**Business Logic:**
- Rank progression system with star accumulation thresholds
- Streak tracking with bonus stars every 3 correct picks
- Daily gold pick system for bonus stars
- Achievement system with bronze/silver/gold/special tiers
- Community statistics aggregation for prediction consensus

**AI Learning System:**
- Post-mortem analysis: When Machine predictions are incorrect, Groq AI generates analysis explaining why the prediction failed
- Historical matchup lookup: Fetches past predictions and outcomes for same team pairings (filtered by sport/league)
- Prediction enhancement: AI reviews past failures and post-mortem analyses when making new predictions for repeat matchups
- Learning directive: AI is explicitly instructed to identify patterns in past mistakes and adjust analysis accordingly
- Completed match pages display post-mortem analysis in "Why The Machine Got This Wrong" section

**Automated Cron Jobs (UTC timezone):**
- **Daily 00:00 UTC:** Sync ESPN API data, generate predictions for today's matches, select daily gold pick
- **Daily 01:00 UTC:** Delete match chat messages older than 24 hours (daily cleanup)
- **Daily 18:00 UTC:** Auto-reveal gold pick results and award bonus stars
- **Every 2 minutes:** Update live scores from ESPN API for ongoing matches
- **Every 15 minutes:** Check for matches starting soon and send notifications

**Notification System:**
- Rank-ups triggered automatically when user reaches new star thresholds
- Achievement unlocks notified immediately upon completion
- Match start notifications sent 15 minutes before scheduled time
- Follower activity notifications for picks made by followed users
- All notifications stored in database with read/unread status
- Mark individual notifications as read via PATCH endpoint
- Mark all notifications as read with single API call
- Unread count badge displayed in header
- User preferences control which notifications are sent (rank-up, achievement, match start, follower picks)

### Data Storage

**Database:**
- PostgreSQL via Neon serverless platform
- Drizzle ORM with schema-first approach
- Type-safe queries using drizzle-zod for validation

**Schema Design:**
- Users table with rank, stars, streak tracking, email verification
- Teams table supporting multiple leagues (NBA, EPL)
- Matches table with status progression (SCHEDULED → LIVE → PROVISIONAL → FINAL)
- Predictions table with machine picks, confidence, rationale, and sources
- Picks table for user choices linked to matches
- Grading table for result verification and star calculation
- Points ledger for transaction history
- Achievements and user_achievements for gamification
- Daily gold table for special highlighted matches
- Community counter for aggregate statistics
- Threads, messages, and thread_participants for chat system
- Follows table for social features
- Notifications table for user alerts
- Sessions table for authentication state

**Data Relationships:**
- One-to-many: Users to Picks, Matches to Predictions
- Many-to-many: Users to Achievements (via user_achievements)
- Thread-based messaging with participant tracking
- Follow system for user-to-user relationships

**Migration Strategy:**
- Drizzle Kit for schema migrations
- Migration files stored in /migrations directory
- Schema defined in shared/schema.ts for client/server sharing

### External Dependencies

**Authentication:**
- Replit Auth (OIDC provider) for user authentication
- Google OAuth integration (configured but not implemented in MVP)
- Email verification system (SMTP configuration required)

**Real-Time Communication:**
- WebSocket protocol for bidirectional messaging
- Socket.io client/server compatibility layer (imported but using native ws)

**External Data Providers:**
- **ESPN Hidden API (ACTIVE):** Free, no-auth REST API for NBA and EPL live scores, schedules, and match data
  - NBA endpoint: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard`
  - EPL endpoint: `https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard`
  - Synced daily at 00:00 UTC and every 2 minutes for live score updates
  - Auto-creates teams and matches with external IDs for deduplication
- **Groq LLM API (ACTIVE):** Ultra-fast AI inference for automated prediction generation
  - Model: Llama-3.3-70B-Versatile (general-purpose, high-quality reasoning)
  - Generates match predictions with enhanced analysis using real sports data
  - OpenAI-compatible API with Groq's LPU hardware acceleration
  - Used in daily 00:00 UTC cron job and manual admin endpoint
- **Odds API (ACTIVE):** Betting odds and line movement analysis
  - Free tier: 500 credits/month, current odds snapshots only
  - Paid tier: Historical odds with multiple timestamps for line movement tracking
  - Provides American odds format for home/away teams
  - Used in prediction engine to enhance AI analysis with betting context
- **SportsDB API (ACTIVE):** Team statistics and historical data
  - Free tier available for basic team/league information
  - Provides head-to-head records, recent form, and team stats
  - Used to enrich AI predictions with historical context
- **SerpAPI (ACTIVE):** Web search and news aggregation
  - 100 free searches/month for news analysis
  - Used to fetch recent team news, injuries, and expert analysis
  - Provides real-time context for prediction reasoning

**Development Tools:**
- Replit-specific plugins for development (cartographer, dev banner, runtime error overlay)
- TSX for TypeScript execution in development
- ESBuild for production bundling

**UI Component Libraries:**
- Radix UI primitives for accessible components
- Class Variance Authority (CVA) for component variants
- CMDK for command menu functionality
- Date-fns for date formatting
- Vaul for drawer components

**Validation & Forms:**
- Zod for schema validation
- React Hook Form with Hookform Resolvers for form management
- Drizzle-zod for database schema validation