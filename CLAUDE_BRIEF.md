# PuntersForecast — System Brief for Claude

## What Is This

PuntersForecast is a sports prediction PWA. Users pick winners across NBA, EPL, NFL, MLB, and AFL. A machine learning prediction engine (called "The Machine") makes its own picks alongside users. The app grades all picks after matches complete, tracks accuracy streaks, ranks users on leaderboards, and provides deep post-game analysis.

---

## Current ML Prediction Pipeline

The Machine generates a winner pick (HOME / AWAY / DRAW) and confidence level for every upcoming match. Here is what it uses:

### Feature vector (per prediction)
All features are computed as differentials: home team value minus away team value.

| Feature | Source | Notes |
|---|---|---|
| `eloDiff` | Calculated Elo ratings per team, updated after every result | Elo history stored in `team_elo_daily` table |
| `teamStatsDiff` | Offensive + defensive ratings from ESPN stats API | Falls back to win/loss record |
| `injuryDiff` | Injury reports from ESPN + player impact scores | **NBA only** — real box-score-derived data. EPL/NFL/MLB/AFL = empty/zero |
| `h2hDiff` | Historical H2H results from match history | Last 5–10 matchups |
| `restDiff` | Days rest since last game | Calculated from match schedule |
| `homeDiff` | Home court/field advantage constant | League-specific value |
| `recentFormDiff` | Last 5 game scoring trend | **NBA only** from `player_game_stats` box scores |
| `offensiveEfficiencyDiff` | Points per possession | **NBA only** |
| `defensiveEfficiencyDiff` | Opponent points per possession | **NBA only** |
| `depthScoreDiff` | Bench player contribution | **NBA only** |
| `shootingEfficiencyDiff` | True shooting % | **NBA only** |
| `reboundingDiff` | Rebounding rate | **NBA only** |
| `turnoverRateDiff` | Turnover rate | **NBA only** |
| `clutchPerformanceDiff` | 4th quarter / close-game +/- | **NBA only** |

### Model
- Logistic regression trained on historical match data
- Per-league coefficients stored in `model_coeffs` table
- Retrained weekly via `trainer.ts`
- Calibrated using isotonic regression (`calibration_isotonic` table)
- Bayesian reliability weighting adjusts confidence based on recent accuracy

### What gets predicted
1. **Winner pick** — HOME / AWAY / DRAW (EPL only)
2. **Spread prediction** — predicted margin vs market spread line
3. **Over/Under prediction** — predicted total vs market O/U line
4. **Player props** — specific player performance targets (NBA only currently)
5. **Rationale** — AI-generated bullet-point explanation of key factors

---

## Current Data Sources Per Sport

### NBA
- **ESPN API** — team stats, roster, injuries, game summaries
- **ESPN box scores** — per-player stats per game (points, rebounds, assists, steals, blocks, minutes, +/-), stored in `player_game_stats` table
- **Ball Don't Lie API** — historical game data
- Result: Full player-level impact data, all ML features populated

### EPL
- **ESPN API** — roster (name, position, jersey), injuries (status, type), match events (goals/assists from commentary)
- **Understat** — xG, shot data per team
- **Football-JSON** — historical results
- Result: Team-level data only. No per-game player stat storage. `injuryDiff` = 0, enhanced features = null

### NFL
- **ESPN API** — roster (name, position, age), injuries (status, description, timeline)
- Result: Team-level data only. No per-game player stats. `injuryDiff` ≈ 0

### MLB
- **MLB Stats API (statsapi.mlb.com)** — roster, injuries, probable pitchers per game, pitcher season stats (ERA, WHIP, K's), team batting/pitching season stats
- Result: Rich pitcher data available but not yet integrated into ML features. `injuryDiff` = 0

### AFL
- **Squiggle API** — team scores, standings, goals/behinds, H2H, crowd-sourced model tips
- Result: Team-level data only. No player data at all.

---

## The Problem Being Solved

For EPL, NFL, MLB, and AFL:
- `injuryDiff` = 0 for every prediction (no player data)
- Enhanced features (form, depth, efficiency) = null
- The model has less signal for these sports
- Predictions rely almost entirely on Elo + team stats + H2H + rest

The external APIs cannot fill this gap cheaply or reliably. The solution is a **moderator-curated player data workflow** where human operators maintain player rosters and enter pre/post-match data that feeds the ML pipeline.

---

## The New Moderator Workflow System

### Architecture
A dedicated staff-only page at `/player-impact` (accessible via Admin and Moderator dashboards only).

### Two job types auto-created by the system

#### 1. PRE-GAME JOBS
- Created automatically **24 hours before kickoff** for every non-NBA scheduled match
- One job per match (not per team)
- Moderator enters:
  - **Spread line** — the current market spread (e.g. -3.5 home favourite)
  - **Over/Under line** — the market total (e.g. 224.5)
  - **Key injury updates** — for both teams, who is Out/Doubtful going into this game
  - **Notes** — any relevant context (back-to-back, venue, weather for outdoor sports)
- Saved to `matches.manualSpreadLine` and `matches.manualOverUnderLine`
- Used by spread/OU prediction engine when no API odds are available
- Reduces dependency on odds API for EPL/NFL/MLB/AFL

#### 2. POST-MATCH JOBS
- Created automatically **when a match goes FINAL** for every non-NBA match
- Two jobs per match (one per team)
- Moderator reviews the team's player roster and updates:
  - **Status** — Active / Out / Questionable / Doubtful
  - **Impact Rating** — 1 to 10 (1 = fringe player, 5 = average starter, 10 = franchise player)
  - **Minutes Per Game** — average time on field/court this match period
  - **Injury Notes** — what exactly is wrong and expected timeline
- New players can be added to the roster during a job (name + position entered once, never again)
- Jobs can be marked Complete — records who completed it and when

### Player roster persistence
- Each player has exactly **one row** in the `player_impact` table per team (unique constraint)
- Players are never duplicated — entered once, updated going forward
- `gameDate` refreshes to today on every update — prediction engine always reads the freshest data
- A player's history is implicit (the record reflects their current state)

### Audit trail
- Every update to a player record creates a `player_impact_audit` entry: who, when, what changed
- Every job completion is logged
- Moderators can see the history of changes on each job

---

## How Entered Data Feeds Into Predictions

### Player impact → `injuryDiff` feature
```
For non-NBA leagues, when computing predictions:

homeImpactScore = sum of (impactNetPer100 × projectedMinutes/90) 
                 for all players on home team with status != 'ACTIVE'
awayImpactScore = same for away team

injuryDiff = homeImpactScore - awayImpactScore
```

The `impactNetPer100` is derived from the moderator's 1–10 rating:
- Rating 1 → −4.0 (player significantly hurts team when playing)
- Rating 5 → 0.0 (average, neutral impact)
- Rating 10 → +5.0 (franchise player, huge positive impact)
- Linear interpolation between these anchors

When a player is marked OUT, their full positive impact becomes a negative for the team.
When DOUBTFUL: 80% of impact applied. QUESTIONABLE: 50%. PROBABLE: 20%.

### Spread line → spread prediction
```
If match.manualSpreadLine is set AND no API odds available:
  use manualSpreadLine as the market line for spread prediction
  use manualOverUnderLine as the market total for O/U prediction
```

### ML training
- Completed matches with moderator-entered player data will have populated `injuryDiff` values
- These records become training examples with richer feature vectors
- Over time, the model learns per-sport player impact weights from real moderator-validated data

---

## Player Pattern Validation

Player patterns currently work for NBA only (reads `player_game_stats` box scores).

For non-NBA sports after this system:
- The `player_impact` table contains moderator-entered per-player ratings and statuses
- A simplified "player patterns" view can be constructed from this data:
  - Players sorted by impact rating (descending) = effective "importance" ranking
  - Status field = availability signal
  - Position = role signal
- The team profile page's "Player Impact" section will display this data for EPL/NFL/MLB/AFL teams

The moderator-entered data IS the player pattern data for non-NBA. It's curated rather than computed but feeds the same downstream consumers.

---

## Database Tables Involved

### Existing tables (read/written)
| Table | Purpose |
|---|---|
| `matches` | Add `manualSpreadLine`, `manualOverUnderLine` columns |
| `player_impact` | One row per player per team, unique(teamId, playerName) |
| `player_game_stats` | NBA box scores — not changed |
| `predictions` | Stores ML picks — enhanced by better `injuryDiff` |
| `grading` | Post-match grading of predictions |
| `team_elo_daily` | Elo history |
| `model_coeffs` | ML model weights |

### New tables
| Table | Purpose |
|---|---|
| `player_impact_jobs` | Job queue (PRE_GAME + POST_MATCH jobs with status/completion) |
| `player_impact_audit` | Audit log of all moderator actions |

---

## API Independence Progress

With this system fully operational:

| Signal | Before | After |
|---|---|---|
| Player availability (EPL/NFL/MLB/AFL) | API or nothing | Moderator-entered, always fresh |
| Player impact scores (EPL/NFL/MLB/AFL) | Zero / empty | Moderator-curated 1–10 ratings |
| Spread line | Odds API required | Manual fallback available |
| Over/Under line | Odds API required | Manual fallback available |
| Injury context | API injury status only | Moderator notes + severity |
| Player patterns (non-NBA) | Not available | Derived from impact table |

The platform becomes progressively API-independent for these signals. The Odds API and injury APIs remain useful for speed, but the system degrades gracefully if they fail — falling back to moderator-entered data rather than zeros.

---

## Key Files

| File | Role |
|---|---|
| `shared/schema.ts` | Database schema — all tables |
| `server/analytics-engine.ts` | Computes TeamAnalytics (injuryImpact, offensiveRating, etc.) |
| `server/services/ml/feature-extraction.ts` | Converts analytics to ML feature vectors |
| `server/services/ml/trainer.ts` | Weekly model retraining |
| `server/services/ml/player-impact-calculator.ts` | NBA player impact from box scores |
| `server/services/ml/player-stats-aggregator.ts` | NBA enhanced features from box scores |
| `server/cron-jobs.ts` | Scheduled tasks — grading, syncing, job creation |
| `server/prediction-engine.ts` | Orchestrates full prediction generation |
| `server/routes.ts` | All API endpoints |
| `client/src/pages/PlayerImpactEditor.tsx` | NEW: Staff-only workflow page |
| `client/src/pages/Admin.tsx` | Admin dashboard — gets link card |
| `client/src/pages/Moderator.tsx` | Moderator dashboard — gets link card |

---

## Summary

PuntersForecast is building a human-in-the-loop data pipeline where moderators curate the player and odds data that the ML engine needs but external APIs cannot reliably provide for non-NBA sports. Pre-game jobs ensure spread/O-U lines and injury updates are captured before every match. Post-match jobs ensure player ratings and performance context are updated after every result. The accumulated moderator data progressively enriches the feature vectors feeding the logistic regression model — improving prediction accuracy across EPL, NFL, MLB, and AFL while reducing API dependency.
