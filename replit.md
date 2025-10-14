# PuntersForecast

## Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform where an AI system ("The Machine") provides daily NBA and EPL match predictions. Users can interact with predictions, earn stars for correct picks, build streaks, and progress through a rank-based system. The platform features real-time match chat, achievements, leaderboards, and adheres to a retro monochrome aesthetic with strict design constraints. Its core purpose is to engage users through gamified sports predictions and social interaction within a unique, nostalgic interface.

**Launch Date:** October 13, 2025

## Recent Changes & Fixes
- **2025-10-13 (LAUNCH DAY):** Removed all mock/seed data from production - Application now displays only real NBA and EPL matches from ESPN API with authentic AI-generated predictions. Mock data seeding functions removed from server startup and routes to ensure clean production launch.
- **2025-10-13:** Early adopter achievement system confirmed working - System automatically detects launch date from first user signup and awards [PIONEER] (first week), [EARLYBIRD] (first month), and [FOUNDERMEMBER] (first year) badges retroactively on each server startup.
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

## GDPR Compliance & Privacy Features
- **2025-10-14:** Implemented comprehensive GDPR compliance system to address data privacy requirements for EU users and demonstrate commitment to user privacy globally.

### Privacy Infrastructure
- **Consent System:** Users must accept Privacy Policy and Terms of Service before using the platform. ConsentDialog appears on first login, records consentedAt timestamp in user schema, and blocks app access until consent is given.
- **Legal Pages:** Created dedicated /privacy and /terms pages with comprehensive GDPR-compliant policies explaining data collection, usage, legal basis, user rights, and contact information.

### User Data Rights (GDPR Article 15-20)
- **Right to Access (Article 15):** GET /api/auth/user/export endpoint provides complete data export in JSON format including profile, all picks, achievements, followers/following, notifications, and chat messages. Downloadable via "Download My Data" button in Settings → Privacy & Data.
- **Right to Erasure (Article 17):** DELETE /api/auth/user/delete endpoint performs cascading deletion of all user data: picks, achievements, follows, notifications, messages, thread participants, points ledger, seen predictions, password reset tokens, and user record. Includes double confirmation UI to prevent accidental deletion. Accessible via "Delete My Account" button in Settings → Privacy & Data.
- **Right to Rectification (Article 16):** Users can update their profile information (name, username, email, country) through Settings page.
- **Right to Data Portability (Article 20):** Export feature provides machine-readable JSON format for easy data transfer.

### Database Schema Changes
- Added `consentedAt` timestamp field to users table to track when users accepted privacy policy and terms
- Field is nullable to support existing users (legacy users without consent timestamp are prompted on next login)

### Privacy Policy Highlights
- Explains data collection: account info (email, name), activity data (picks, chat), technical data (sessions, IP)
- Describes data usage: service operation, social features, AI improvement, security
- States legal basis: consent, contract fulfillment, legitimate interests
- No data selling to third parties
- Minimum age: 16 years
- Data retention: active account duration + legal compliance period
- International transfers with GDPR safeguards
- Contact: privacy@puntersforecast.com, DPO: dpo@puntersforecast.com

### Terms of Service Highlights
- User eligibility (16+ years), account security responsibilities
- Service description with disclaimers (predictions for entertainment only, no gambling services)
- Acceptable use policy (no harassment, spam, cheating, illegal activity)
- Content ownership (users retain ownership, grant platform license to operate)
- AI predictions disclaimer (no accuracy guarantees, not financial advice)
- Termination rights for violations, account deletion option
- Limitation of liability, indemnification clauses
- Dispute resolution and governing law provisions

### Implementation Details
- Consent flow integrated into App.tsx with useEffect hook checking consentedAt field
- Export endpoint retrieves all user data without pagination limits for complete GDPR compliance
- Delete endpoint uses correct foreign key deletion order to prevent constraint violations
- Privacy settings integrated into existing Settings page as new "Privacy & Data" card
- All endpoints require authentication via session middleware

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