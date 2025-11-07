# Enhanced Prediction Features Using Player Statistics

## Overview
This document outlines new prediction factors derived from player-level box score data to improve win probability predictions.

## Current System (6 factors)
1. **eloDiff** (40%) - Team strength differential
2. **teamStatsDiff** (25%) - Off/Def rating differential  
3. **injuryDiff** (20%) - Injury impact differential
4. **h2hDiff** (5%) - Head-to-head record differential
5. **restDiff** (5%) - Rest advantage differential
6. **homeDiff** (5%) - Home court advantage

## New Player-Stats-Based Factors (8 additional factors)

### 1. **recentFormDiff** - Short-term performance trend
**What it measures**: Team performance over last 5-10 games vs season average
**Calculation**: 
- Calculate net rating (points scored - allowed per 100 possessions) for last 5 games
- Compare to season average net rating
- Differential: home_recent_form - away_recent_form
**Range**: -30 to +30
**Why it matters**: Teams on hot/cold streaks perform differently than their season averages suggest

### 2. **offensiveEfficiencyDiff** - Scoring efficiency differential
**What it measures**: Points per 100 possessions differential
**Calculation**: 
- ORtg = (Total Points / Total Possessions) * 100
- Use last 10 games for recent window
- Differential: home_ORtg - away_ORtg
**Range**: -20 to +20
**Why it matters**: Direct measure of offensive firepower

### 3. **defensiveEfficiencyDiff** - Defensive strength differential
**What it measures**: Points allowed per 100 possessions differential
**Calculation**: 
- DRtg = (Opponent Points / Total Possessions) * 100
- Use last 10 games for recent window
- Differential: away_DRtg - home_DRtg (inverted, lower is better)
**Range**: -20 to +20
**Why it matters**: Defense wins championships - quantifies defensive impact

### 4. **depthScoreDiff** - Bench production differential
**What it measures**: Bench contribution vs starters
**Calculation**: 
- Bench Points % = (Bench Points / Total Points)
- Bench Minutes % = (Bench Minutes / Total Minutes)
- Depth Score = (Bench Points % + Bench Minutes %) / 2
- Differential: home_depth - away_depth
**Range**: -0.3 to +0.3
**Why it matters**: Deep teams handle injuries and fatigue better

### 5. **shootingEfficiencyDiff** - True shooting percentage differential
**What it measures**: Overall shooting efficiency including FG, 3PT, FT
**Calculation**: 
- TS% = Points / (2 * (FGA + 0.44 * FTA))
- Use last 10 games
- Differential: home_TS% - away_TS%
**Range**: -0.15 to +0.15
**Why it matters**: Efficient scoring predicts wins better than volume

### 6. **reboundingDiff** - Rebounding rate differential
**What it measures**: Offensive and defensive rebounding dominance
**Calculation**: 
- ORB% = Off Rebounds / (Off Rebounds + Opp Def Rebounds)
- DRB% = Def Rebounds / (Def Rebounds + Opp Off Rebounds)
- Rebound Score = (ORB% + DRB%) / 2
- Differential: home_rebound - away_rebound
**Range**: -0.2 to +0.2
**Why it matters**: Second-chance points and limiting opponent possessions

### 7. **turnoverRateDiff** - Ball security differential
**What it measures**: Turnovers per 100 possessions
**Calculation**: 
- TO Rate = (Turnovers / Possessions) * 100
- Use last 10 games
- Differential: away_TO_rate - home_TO_rate (inverted, lower is better)
**Range**: -5 to +5
**Why it matters**: Fewer turnovers = more scoring opportunities

### 8. **clutchPerformanceDiff** - Performance in close games
**What it measures**: Plus/minus in games decided by 5 points or less
**Calculation**: 
- Identify close games in last 15 games
- Average team plus/minus in those games
- Differential: home_clutch - away_clutch
**Range**: -10 to +10
**Why it matters**: Some teams perform better under pressure

## Implementation Strategy

### Phase 1: Data Aggregation Service
Create `player-stats-aggregator.ts` that:
- Calculates rolling averages (5, 10, 15 game windows)
- Computes advanced metrics (ORtg, DRtg, TS%, rebound rates)
- Separates starter vs bench production
- Identifies clutch game performance
- Caches results for performance

### Phase 2: Feature Extraction
Update `feature-extraction.ts` to:
- Add new feature interfaces
- Calculate differentials for new factors
- Normalize values to comparable ranges
- Include in `PredictionFeatures` interface

### Phase 3: Model Retraining
Update `logistic-regression.ts` to:
- Accept 14 features instead of 6
- Maintain backward compatibility with old data
- Handle missing player stats gracefully (fallback to current system)

### Phase 4: Weight Learning
- Let the model learn optimal weights for all 14 factors
- Expected weight distribution:
  - Elo: 25-30% (down from 40%, still important)
  - Player-based factors: 40-50% combined
  - Other factors: 20-30%

## Data Requirements

### Minimum Data Needed
- At least 10 completed games per team with player stats
- Fallback to current system if insufficient player data

### Storage
- Cache aggregated metrics in new `team_performance_metrics` table
- Update daily via cron job
- Store 30-day rolling window

## Expected Impact

### Prediction Accuracy Improvement
- Current baseline: ~60-65% accuracy
- Target with enhanced features: ~68-72% accuracy
- Biggest gains on:
  - Teams with recent momentum shifts
  - Matchups where depth matters (back-to-backs)
  - Games with key injuries (better quantification)

### Confidence Intervals
- Monte Carlo uncertainty will be more precise
- Better calibration for high/low confidence picks
- Reduced overconfidence on close matchups

## Next Steps
1. Build player stats aggregation service
2. Create database schema for cached metrics
3. Update feature extraction with new factors
4. Retrain model on historical data
5. A/B test against current system
6. Gradual rollout with monitoring
