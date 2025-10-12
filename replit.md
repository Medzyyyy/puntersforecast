# PuntersForecast

## Overview
PuntersForecast is a minimalist, terminal-inspired sports prediction platform where an AI system ("The Machine") provides daily NBA and EPL match predictions. Users can interact with predictions, earn stars for correct picks, build streaks, and progress through a rank-based system. The platform features real-time match chat, achievements, leaderboards, and adheres to a retro monochrome aesthetic with strict design constraints. Its core purpose is to engage users through gamified sports predictions and social interaction within a unique, nostalgic interface.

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