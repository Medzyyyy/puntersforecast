# Advanced Analytics Integration Guide

This document explains how to integrate the new Four Factors, shot zones, lineup impact, and rest/pace analytics into the prediction engine.

## Overview

The advanced analytics system consists of:

1. **Four Factors Calculator** (`server/services/four-factors-calculator.ts`)
   - Calculates eFG%, TOV%, ORB%, FTr using Dean Oliver's formula
   - Provides possession-based normalization (per 100 possessions)
   - Compares offensive/defensive efficiency between teams

2. **Shot Zone Analyzer** (`server/services/shot-zone-analyzer.ts`)
   - Tracks shot distribution by court zone (rim, mid, 3PT)
   - Calculates expected eFG% based on shot selection
   - Identifies play style (modern analytics vs traditional)

3. **Lineup Impact Engine** (`server/services/lineup-impact-engine.ts`)
   - Models injury impact with replacement value
   - Calculates cluster penalties for multiple absences
   - Projects lineup strength and depth score

4. **Rest & Pace Calculator** (`server/services/rest-pace-calculator.ts`)
   - Analyzes schedule congestion (B2B, 3-in-4, 4-in-6)
   - Projects game pace based on team tendencies + fatigue
   - Calculates rest advantage differential

5. **Enhanced Analytics Module** (`server/enhanced-analytics.ts`)
   - Wraps all modules with existing weight compatibility
   - Maintains 35% team, 25% injuries, 20% H2H, 10% rest, 10% home structure
   - Provides more accurate calculations within same framework

## Database Schema

New tables in `shared/schema.ts`:

- `teamGameStats` - Rolling Four Factors and shot zone stats
- `playerImpact` - Player availability and impact metrics

## Integration Steps

### Step 1: Gather Enhanced Metrics in Prediction Engine

In `server/prediction-engine.ts`, after calculating basic analytics (line ~190), add:

```typescript
// Import enhanced analytics
import { 
  buildEnhancedMatchupInsights,
  generateAnalyticsSummary,
  type EnhancedMatchupInsights 
} from "./enhanced-analytics";
import { calculateFourFactors, estimateShotZones } from "./services/four-factors-calculator";
import { calculateRestSituation } from "./services/rest-pace-calculator";

// After basic analytics calculation, build enhanced insights
const enhancedInsights = await buildEnhancedMatchupInsights({
  // Home team
  homeFourFactors: calculateFourFactors(homeBoxScoreData),
  homeShotZones: estimateShotZones(homeBoxScoreData.fga, homeBoxScoreData.threePA, homeBoxScoreData.fgPct, homeBoxScoreData.threePct),
  homeLineupPlayers: homeRosterPlayers, // Convert from injury/roster data
  homeRestSituation: calculateRestSituation(match.startTime, homeRecentGames),
  homeBasePace: espnHomeTeamInfo?.pace || 99,
  
  // Away team
  awayFourFactors: calculateFourFactors(awayBoxScoreData),
  awayShotZones: estimateShotZones(awayBoxScoreData.fga, awayBoxScoreData.threePA, awayBoxScoreData.fgPct, awayBoxScoreData.threePct),
  awayLineupPlayers: awayRosterPlayers,
  awayRestSituation: calculateRestSituation(match.startTime, awayRecentGames),
  awayBasePace: espnAwayTeamInfo?.pace || 99,
});

// Generate summary for LLM prompt
const enhancedAnalyticsSummary = generateAnalyticsSummary(enhancedInsights);
```

### Step 2: Add to Groq Prompt

In the prompt construction (after line 358), add enhanced analytics section:

```typescript
const enhancedAnalyticsSection = `

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 ADVANCED ANALYTICS BREAKDOWN (Four Factors & Deep Metrics):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

${enhancedAnalyticsSummary}

USE THIS DATA: Reference specific metrics in your analysis (eFG% differentials,
shot quality indices, lineup impact numbers, fatigue scores) to support your pick.
The Machine uses these advanced metrics to calculate the probabilities above.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`;

// Then in the prompt construction, insert after analyticsGuidance:
const prompt = `You are "The Machine"...
${dataAvailability}${analyticsGuidance}${enhancedAnalyticsSection}${oddsContextEducation}
...`;
```

### Step 3: Update Analytics Engine to Use Enhanced Calculations

In `server/analytics-engine.ts`, replace basic calculations with enhanced ones:

```typescript
// Import enhanced calculation functions
import {
  calculateEnhancedOffensiveRating,
  calculateEnhancedDefensiveRating,
  calculateEnhancedInjuryImpact,
  calculateEnhancedRestAdvantage,
} from "./enhanced-analytics";

// In calculateWinProbability function, replace:
// OLD: offensiveRating: calculateOffensiveRating(homeTeamInfo, homeRecentResults, match.league)
// NEW: offensiveRating: calculateEnhancedOffensiveRating(homeFourFactors)

// This maintains the same 0-100 scale and weight structure,
// but uses Four Factors instead of basic points-based ratings
```

## Why This Approach Works

1. **Maintains Weight Structure**: Enhanced calculations return same 0-100 scales, so learning system continues working
2. **Increases Accuracy**: Four Factors and shot zones are proven NBA metrics vs basic averages
3. **Detailed Explanations**: LLM can reference specific metrics (eFG% +5.2, cluster penalty -8) instead of generic "good offense"
4. **Post-Mortem Compatible**: Learnings can reference advanced metrics (e.g., "Underweighted eFG% differential")

## Data Sources

The system needs these inputs (already available from existing APIs):

- **Box Score Stats**: ESPN API provides FGM/FGA/3PM/3PA/FTM/FTA/ORB/DRB/TOV
- **Injury Reports**: ESPN Injuries API (NBA) + API-Sports (EPL)
- **Schedule Data**: Can be derived from existing match history in database
- **Pace/Tempo**: ESPN team info includes pace (or calculate from possessions formula)

## Next Steps

1. Wire up ESPN box score parsing to extract Four Factors inputs
2. Build injury → lineup player converter (map injury reports to LineupPlayer format)
3. Test enhanced analytics on historical games to verify accuracy improvements
4. Update post-mortem prompt to analyze advanced metrics

## Example Enhanced Analysis Output

```
**The Machine's analytics favor Boston (68% win probability) based on elite 
shooting efficiency (eFG% 58.3% vs 51.2%), dominant rebounding (ORB% 32.1%), 
and Milwaukee's depleted lineup (cluster penalty -8.2 per 100, missing Giannis 
and Middleton).**

Boston's modern shot profile (22% rim, 45% 3PT) exploits Milwaukee's perimeter 
defense weakness (corner-3 FG% allowed: 42.1%). The Bucks' back-to-back fatigue 
(fatigue index 7/10) compounds their rotation issues.

**Analytics strongly favor Boston: superior Four Factors across the board, 
significant health advantage (98/100 vs 62/100), and Milwaukee's schedule congestion.**
```

## Compatibility Notes

- Enhanced analytics are **drop-in replacements** for existing calculations
- All return values use same scales (0-100, -10 to +10, etc.)
- Post-mortem learning system works unchanged
- Weight structure (35% team, 25% injuries, etc.) preserved
- Groq prompt structure compatible - just adds detail section
