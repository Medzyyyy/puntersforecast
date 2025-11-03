## Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform. It features an AI system ("The Machine") that provides daily NBA and EPL match predictions. Users can interact with predictions, earn stars for correct picks, build streaks, and progress through a rank-based system. The platform includes real-time match chat, achievements, and leaderboards, all presented within a retro monochrome aesthetic. Its purpose is to engage users through gamified sports predictions and social interaction. The AI uses an analytics-driven engine for win probability, considering multi-factor analysis (team stats, injury impact, head-to-head history, rest advantage, home advantage), with betting odds used as a reference, not a decision-making factor.

## Recent Changes (November 3, 2025)
**Betting Analytics Dashboard Redesign:** Completely redesigned the secret analytics dashboard at `/analytics-9k7m4x2p8q6n3j5r1v0c8z` from a betting audience perspective with profitability metrics bettors care about. The dashboard now features 5 key sections: (1) Profitability Center displaying ROI, net units, bankroll simulation (100U starting), and high-confidence picks (70%+ threshold), (2) League Performance with filterable cards for NBA/EPL showing record/units/ROI per league, (3) Team Memory Insights displaying top 20 validated patterns (3+ validations) with reliability scores, (4) Betting Edges showing current streak, best/worst days/leagues, and day-of-week win rate analysis, (5) Track Record with monthly performance breakdown and last 10 picks log. Expanded `/api/analytics` endpoint with betting-focused calculations using standard -110 American odds (wins = +1.00 units, losses = -1.10 units) for accurate ROI computation, situational splits, monthly aggregations, and team memory pattern aggregation. Terminal aesthetic strictly enforced throughout: zero border radius (`rounded-none`) on all Cards/buttons/containers, monospace fonts, 2px borders, ASCII dividers (═══) between sections. Future-proof design dynamically generates league filters from data - adding NFL/MLB/NHL requires only new data rows, no code changes. Successfully tested end-to-end with all metrics displaying correctly, filtering working, and terminal styling verified.

## Recent Changes (November 2, 2025)
**Post-Mortem Analysis Enhancement - Learning from Success and Failure:** Enhanced the AI's post-mortem analysis system to generate insights for ALL graded matches (both correct and incorrect predictions), enabling comprehensive learning from both successes and failures. When predictions are CORRECT, the system performs "Success Analysis" validating which factors proved accurate and reinforcing successful pattern recognition. When predictions are WRONG, the system performs "Failure Analysis" identifying missed or overestimated factors to improve future predictions. Implemented intelligent pattern validation: when predictions are correct, the system compares extracted insights against existing team memories, incrementing `timesValidated` counters for matching patterns rather than creating duplicates. Added `incrementMemoryValidation` storage method to track pattern reliability. Updated AI prompts to provide different analysis frameworks based on prediction accuracy. Modified team memory extraction regex to handle both old and new heading formats. This creates a bidirectional learning loop that strengthens reliable patterns while identifying gaps in the analytics engine.

## Recent Changes (October 31, 2025)
**Mobile Viewport Optimization:** Configured mobile interface to display more content with a zoomed-out view and disabled user zooming. Set viewport `initial-scale=0.85` with locked min/max scales and `user-scalable=no` to provide a desktop-like experience on mobile devices. Applied `overflow-x: clip` to body element to prevent horizontal scrolling without creating a containing block that clips portal-rendered dropdowns. Added `width: 100%` to html, body, and #root elements. Constrained media elements (img, video, iframe) with `max-width: 100%` and `height: auto` to ensure assets don't exceed viewport width. These changes create a more information-dense mobile interface while allowing Radix UI dropdowns (user menu, notifications, etc.) to render properly.

**Username Emoji Validation:** Implemented comprehensive emoji blocking for all username entry points to prevent emoji-containing usernames. Added `emoji-regex` npm package (industry-standard library for accurate emoji detection) to detect all emoji types including multi-codepoint sequences, ZWJ sequences, variation selectors, flags, and other emoji Unicode blocks without false positives on legitimate characters (numbers, #, *, ©, ®). Created `containsEmoji()` helper function using emoji-regex in three locations: (1) custom-auth.ts signup validation, (2) Signup.tsx client-side form validation, (3) routes.ts guest username validation. Usernames containing any emoji are rejected with clear error messages: "Username cannot contain emojis" (signup) and "Guest username cannot contain emojis" (guest chat). Instantiating regex per call avoids lastIndex state issues and ensures reliable detection across all entry points.

## User Preferences
Preferred communication style: Simple, everyday language.

## System Architecture

### UI/UX Decisions
The platform features a retro monochrome, terminal-inspired design with monospace fonts and zero border radius. A custom design system built with Shadcn/ui and Radix UI primitives enforces these strict aesthetic constraints.

### Technical Implementations
**Frontend:** Developed with React 18, TypeScript, Vite, Wouter for routing, TanStack Query for server state management, WebSockets for real-time updates, and Tailwind CSS for styling.
**Backend:** Built with Node.js, Express.js, and TypeScript. Drizzle ORM handles type-safe PostgreSQL database interactions. Authentication is managed via Replit Auth (OIDC) and Passport.js with session storage. A RESTful API and WebSocket server provide data access and real-time communication.
**AI System:** Utilizes Groq AI (Llama-3.3-70B-Versatile) for automated prediction generation and detailed analysis. It employs sport-specific prompts and an analytics engine that calculates win probability based on multi-factor weights (35% team performance, 25% injury impact, 20% H2H history, 10% rest advantage, 10% home advantage), with betting odds receiving 0% weight. A Team-Specific Learning System generates post-mortem analyses, storing insights as team-specific memories. These memories are integrated into AI prompts and influence analytics calculations through a Team Memory Resilience system that mitigates injury penalties based on proven recent performance. A Memory Backfill Service allows retroactively seeding historical team memories.
**Database:** PostgreSQL, hosted on Neon, is the primary database, managed by Drizzle ORM. The schema supports users, teams, matches, predictions, user picks, grading, gamification elements, chat, follows, and notifications. Drizzle Kit manages migrations.

### Feature Specifications
*   **Gamification:** Users earn stars for correct picks, build streaks, and advance through a rank-based system (Rookie → Challenger → Elite → Master → Legend → Oracle → Sage → Prophet). Includes achievements and leaderboards.
*   **Prediction System:** The AI ("The Machine") provides daily NBA and EPL match predictions with detailed analysis, integrating advanced analytics (e.g., Four Factors, shot zone quality, lineup impact modeling, rest/pace projections). Predictions are generated only for scheduled matches.
*   **Social Interaction:** Features real-time match chat (publicly accessible with shareable links and guest participation), direct messaging, and a comprehensive notification system. Guest usernames are validated for content (e.g., no emojis) and stored in localStorage.
*   **Data Management:** Automated cron jobs handle data syncing, prediction generation, live score updates, and notification triggers.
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