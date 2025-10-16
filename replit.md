# PuntersForecast

## Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform where an AI system ("The Machine") provides daily NBA and EPL match predictions. Users can interact with predictions, earn stars for correct picks, build streaks, and progress through a rank-based system. The platform features real-time match chat, achievements, leaderboards, and adheres to a retro monochrome aesthetic with strict design constraints. Its core purpose is to engage users through gamified sports predictions and social interaction within a unique, nostalgic interface.

## Recent Changes & Fixes
- **2025-10-16:** Enhanced prediction specificity with detailed AI analysis - Updated Groq AI prompt to mandate specific details in all predictions: exact betting odds with +/- symbols (e.g., "Lakers -150, Warriors +130"), player names with concrete stats (e.g., "Trae Young averaging 26.5 PPG and 9.8 APG"), injury details with status and body parts (e.g., "Kevin Porter Jr. OUT - thigh bruise"), specific team form numbers (e.g., "4-1 last 5 games allowing 54.2 PPG in paint"), and head-to-head stats with exact margins (e.g., "won 6 of last 10 with 7.2 point average margin"). Added transparency rules requiring AI to acknowledge missing data honestly and work with available information instead of fabricating numbers. Example analysis now reads: "Trae Young has been instrumental for the Hawks, averaging 26.5 PPG and 9.8 APG, while Clint Capela has been a force in the paint with 12.1 PPG and 12.5 RPG" instead of generic "star player performing well."
- **2025-10-16:** Removed weekly competition promotional banners - Deleted WeeklyCompetitionBanner component and week info display from leaderboards page while preserving weekly reset functionality. Weekly leaderboard continues to auto-reset every Monday at 00:00 UTC using calendar week boundaries (Monday-Sunday). Admin export endpoint remains operational via GET /api/admin/weekly-winners requiring ADMIN_USER_ID environment variable.
- **2025-10-14:** Fixed orphaned match cleanup - Removed 15 FINAL matches without predictions (5 old EPL matches from Oct 5, 10 NBA preseason games) that were causing infinite "[AUTO-GRADE] No prediction found" error spam in logs every 5 minutes. Cascaded deletion of 2,672 related play-by-play events. System now stable with clean logs and proper auto-grading of only matches with predictions.
- **2025-10-14:** Integrated NBA injury data via RapidAPI - Created server/services/injuries.ts to fetch league-wide injury reports (updated 3x daily) with 1-hour caching. Enhanced AI prediction engine and post-mortem analysis to include injury context in prompts, significantly improving prediction accuracy by accounting for player availability. Added leagueInjuries field to predictions schema storing league-wide injury data. Frontend displays "NBA INJURY CONTEXT" panel showing Out/Questionable players across the league. Note: RapidAPI nichustm/nba-injuries-reports returns league-wide data without team associations, so AI contextualizes relevant injuries during prediction analysis.
- **2025-10-14:** Removed footer for cleaner terminal aesthetic - Legal links (Privacy Policy, Terms) remain accessible via Settings page, maintaining GDPR compliance.
- **2025-10-14:** Implemented complete GDPR compliance system - Added Privacy Policy (/privacy) and Terms of Service (/terms) pages with GDPR-compliant content and admin@puntersforecast.com contact. Created CookieBanner component explaining essential cookies only (no tracking), stored in localStorage. Enhanced Settings with Privacy & Legal section and Data & Privacy section featuring data export (JSON download of all user data) and account deletion (cascades through all user data with transaction safety). Routes: GET /api/user/export-data and DELETE /api/user/account with proper authentication and session cleanup.
- **2025-10-14:** Fixed production mock data issue - Added automatic cleanup system that removes all mock predictions and matches (modelVersion = 'v1.0-mock') on server startup in production environments. Uses database transaction to safely delete all dependent data (threads, messages, picks, grading, points ledger, etc.) before removing predictions and matches. Resolves issue where Golden State vs Suns and Boston vs Lakers mock matches appeared in production.
- **2025-10-14:** Fixed CompletedDetail display - The Machine's pick now shows actual team names (e.g., "Lakers") instead of "HOME" or "AWAY", matching the display format used in the completed matches list.
- **2025-10-13:** Updated achievement styling - Changed PLATINUM tier color to hot pink (bg-pink-500) for [PIONEER] achievement. Added color-coded achievement badges in profile page - now displays bronze/silver/gold/platinum badges with their respective tier colors instead of generic secondary styling.
- **2025-10-13:** Fixed [FIRST PICK] achievement bug - Changed from checking achievements.length === 0 to checking specifically for first_pick achievement, fixing issue where users with early adopter badges couldn't earn [FIRST PICK].
- **2025-10-13:** Added early adopter achievements - Created 3 new time-based achievements: [PIONEER] (PLATINUM tier, joined in first week), [EARLYBIRD] (SILVER tier, joined in first month), [FOUNDERMEMBER] (BRONZE tier, joined in first year). Server startup automatically awards these retroactively to qualifying users based on createdAt timestamp, ensuring both dev and production users receive appropriate badges.
- **2025-10-13:** Updated rank system naming - Changed from ROOKIE/APPRENTICE/CHALLENGER/MASTER/SLAYER/ORACLE to Rookie/Challenger/Elite/Master/Legend/Oracle with 3-letter abbreviations (RKE/CHL/ELT/MTR/LGD/ORC) to fix leaderboard overflow. Added normalization layer for backwards compatibility with legacy uppercase rank values.
- **2025-10-13:** Fixed critical cheating vulnerability - LIVE matches now completely hidden from hero page, users can only predict on SCHEDULED matches before kickoff. Implemented strict time-based validation on both frontend (random/spotlight endpoints) and backend (/api/picks) to prevent late predictions even if status updates lag.
- **2025-10-13:** Fixed auto-advance UX - Removed 1.5s delay, predictions now advance instantly after successful pick. Eliminated "Failed to record prediction" errors by awaiting cache invalidation before refresh, ensuring smooth flow without race conditions.
- **2025-10-13:** Added automatic achievement seeding on server startup - System checks if achievements exist and seeds them if empty, ensuring both production and development have achievements without manual intervention (24 visible + 1 secret achievement).
- **2025-10-13:** Removed participation requirement - All predictions and analysis now visible to everyone (even if they didn't participate), encouraging user engagement by showing what they missed.
- **2025-10-13:** Created Machine stats tracking system - Tracks The Machine's current streak and best-ever streak in singleton machine_stats table, updates automatically on every match grading.
- **2025-10-13:** Added Machine stats display to header - Shows current/best streak in large number format matching user profile styling (e.g., "3/5" with label below), updates every minute.
- **2025-10-12:** Fixed production deployment authentication - Updated session middleware to properly handle cookies in production (secure flag environment-aware, added sameSite: 'lax'), resolving 401/500 errors on published app.
- **2025-10-12:** Fixed prediction generation cron job - Changed from narrow 12-13 hour window to full 0-12 hour window, ensuring all upcoming matches get predictions (no more missed games).
- **2025-10-12:** Fixed leaderboard TanStack Query bug - Changed from object parameter to proper query string format, fixing malformed `/api/leaderboards/[object Object]` requests.
- **2025-10-12:** Fixed streak bonus calculation - Regular 3-streak now awards 4 stars (1+3), Gold 3-streak awards 9 stars (5+4), removed duplicate ledger entries.
- **2025-10-12:** Enhanced profile page - Machine's pick now underlined, shows ✓/✗ for graded picks.
- **2025-10-12:** Fixed leaderboard - Added position numbers and achievements display, optimized to prevent N+1 queries.
- **2025-10-12:** Added scrolling to notifications panel (max-height 500px with overflow-y-auto).

## User Preferences
Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend Architecture
The frontend is built with React 18, TypeScript, Vite, and Wouter for routing. It uses TanStack Query for server state management and Tailwind CSS for styling. A custom design system leverages Shadcn/ui and Radix UI primitives to enforce a terminal-inspired, monochrome aesthetic with monospace fonts and zero border radius. State management combines TanStack Query for server data with WebSockets for real-time updates. Key features include authentication, real-time match chat, dynamic prediction cards, user profiles, leaderboards, a comprehensive notification system, and direct messaging with group chat support.

### Backend Architecture
The backend uses Node.js with Express.js and TypeScript. Drizzle ORM handles type-safe database interactions. Authentication is managed via Replit Auth (OIDC) and Passport.js with PostgreSQL-backed session storage. A RESTful API under `/api` provides access to data, while a WebSocket server enables real-time communication for chat and match updates. The system incorporates business logic for rank progression, streak tracking, a daily gold pick, and an achievement system. An AI learning system utilizes Groq AI for post-mortem analysis of incorrect predictions and to enhance future prediction accuracy by learning from past mistakes. Automated cron jobs handle daily data syncing, prediction generation, gold pick reveals, live score updates, and notification triggers.

### Data Storage
PostgreSQL, hosted on Neon, serves as the primary database, accessed via Drizzle ORM. The schema is designed with tables for users, teams, matches, predictions, user picks, grading, points ledger, achievements, daily gold picks, community counters, a full chat system (threads, messages, participants), follows, and notifications. Relationships are defined to support complex interactions such as one-to-many and many-to-many relationships. Drizzle Kit manages schema migrations.

## External Dependencies

### Authentication
- **Replit Auth:** Used for OpenID Connect (OIDC) user authentication.

### Real-Time Communication
- **WebSocket Protocol:** Utilized for bidirectional messaging between client and server.

### External Data Providers
- **ESPN Hidden API:** Provides real-time NBA and EPL live scores, schedules, and match data.
- **Groq LLM API:** Powers automated prediction generation and AI post-mortem analysis using Llama-3.3-70B-Versatile.
- **Odds API:** Provides betting odds and line movement analysis to enhance AI predictions.
- **SportsDB API:** Supplies team statistics and historical data for richer AI analysis.
- **SerpAPI:** Used for web search and news aggregation to fetch real-time context for prediction reasoning.
- **RapidAPI NBA Injuries:** Provides league-wide NBA injury reports (Out/Questionable/Doubtful status) updated 3x daily at 11 AM, 3 PM, 5 PM ET. Integrated via nichustm/nba-injuries-reports endpoint with 1-hour caching to minimize API calls.