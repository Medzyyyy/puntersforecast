import { useState } from "react";
import { Check, Copy, ChevronRight, Loader2, ExternalLink } from "lucide-react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CodeBlock } from "@/components/CodeBlock";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useAuth } from "@/hooks/useAuth";
import { useAuthModal } from "@/contexts/AuthModalContext";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const QUICKSTART_CURL = `curl https://www.puntersforecast.com/v1/nba/probabilities \\
  -H "x-api-key: YOUR_API_KEY"`;

const QUICKSTART_JS = `const res = await fetch('https://www.puntersforecast.com/v1/nba/probabilities', {
  headers: { 'x-api-key': 'YOUR_API_KEY' }
});
const data = await res.json();`;

const STATUS_RESPONSE = `{
  "api": "PuntersForecast API",
  "version": "1.0.0",
  "status": "operational",
  "active_sports": [
    {
      "slug": "nba",
      "name": "NBA Basketball",
      "free_endpoints": [
        "/v1/nba/teams",
        "/v1/nba/players",
        "/v1/nba/schedule",
        "/v1/nba/probabilities",
        "/v1/nba/patterns",
        "/v1/nba/historical"
      ],
      "data_endpoints": [
        "/v1/nba/teams",
        "/v1/nba/players",
        "/v1/nba/schedule",
        "/v1/nba/player-stats",
        "/v1/nba/injuries",
        "/v1/nba/probabilities",
        "/v1/nba/patterns",
        "/v1/nba/historical"
      ],
      "pro_endpoints": [
        "/v1/nba/teams",
        "/v1/nba/players",
        "/v1/nba/schedule",
        "/v1/nba/player-stats",
        "/v1/nba/injuries",
        "/v1/nba/probabilities",
        "/v1/nba/patterns",
        "/v1/nba/historical",
        "/v1/nba/value-bets",
        "/v1/nba/player-props",
        "/v1/nba/projections",
        "/v1/nba/player-signals",
        "/v1/nba/signals"
      ]
    }
  ],
  "cross_sport_endpoints": [
    { "path": "/v1/accuracy", "tier": "free" },
    { "path": "/v1/track-record", "tier": "pro" },
    { "path": "/v1/signals/today", "tier": "pro" }
  ],
  "tiers": {
    "free": {
      "requests_per_hour": 60,
      "endpoints": ["teams","players","schedule","probabilities","patterns","historical","accuracy"]
    },
    "data": {
      "requests_per_hour": 250,
      "endpoints": ["teams","players","schedule","player-stats","injuries","probabilities","patterns","historical","accuracy"]
    },
    "pro": {
      "requests_per_hour": 750,
      "endpoints": ["teams","players","schedule","player-stats","injuries","probabilities","patterns","historical","accuracy","track-record","value-bets","player-props","projections","player-signals","signals"]
    }
  },
  "docs_url": "https://www.puntersforecast.com/developer",
  "data_freshness": {
    "predictions": "hourly",
    "schedules": "every 15 minutes",
    "patterns": "daily 04:30 UTC"
  },
  "timestamp": "2026-04-10T18:00:00Z"
}`;

const PROBS_REQUEST = `GET /v1/nba/probabilities
x-api-key: YOUR_API_KEY`;

const PROBS_RESPONSE = `[
  {
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "home_team": "Los Angeles Lakers",
    "away_team": "Golden State Warriors",
    "home_team_prob": 0.614,
    "away_team_prob": 0.386,
    "raw_home_prob": 0.614,
    "raw_away_prob": 0.386,
    "raw_draw_prob": null,
    "projected_home_score": 114.2,
    "projected_away_score": 108.7,
    "predicted_spread": -5.5,
    "predicted_total": 222.9,
    "spread_confidence": 71,
    "key_factors": [
      "Anthony Davis back from rest — strong recent pattern",
      "GSW 3-7 ATS on 1-day rest"
    ],
    "model_source": "spread_prediction_v1.7",
    "generated_at": "2026-04-10T18:00:00Z"
  }
]`;

const PATTERNS_REQUEST = `GET /v1/nba/patterns
x-api-key: YOUR_API_KEY`;

const PATTERNS_RESPONSE = `[
  {
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "home_team": "Los Angeles Lakers",
    "away_team": "Golden State Warriors",
    "commence_time": "2026-04-10T23:00:00Z",
    "home_team_patterns": {
      "ats_record": { "wins": 28, "losses": 19, "pushes": 1, "win_pct": 0.596 },
      "last_10_results": ["W","W","L","W","W","L","W","W","L","W"],
      "score_pattern_confidence": 74,
      "rest_splits": { "one_day": 108.3, "two_three_day": 115.1, "four_plus": 118.7 },
      "elo_splits": { "vs_elite": 109.2, "vs_strong": 114.8, "vs_average": 118.4, "vs_weak": 122.1 }
    },
    "away_team_patterns": { "..." : "..." },
    "model_source": "v1.7"
  }
]`;

const PLAYERPROPS_REQUEST = `GET /v1/nba/player-props
x-api-key: YOUR_API_KEY`;

const PLAYERPROPS_RESPONSE = `[
  {
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "home_team": "Los Angeles Lakers",
    "away_team": "Golden State Warriors",
    "commence_time": "2026-04-10T23:00:00Z",
    "props": [
      {
        "player_name": "LeBron James",
        "market": "points",
        "line": 24.5,
        "pick": "OVER",
        "confidence": 73,
        "recent_avg": 27.8,
        "rationale": "Averaging +18% at home vs elite defenses in last 8 games",
        "bookmaker": "draftkings",
        "book_odds": -110,
        "edge": 3.3,
        "raw_confidence": 65,
        "calibrated_confidence": 73,
        "calibration_scope": "league"
      },
      {
        "player_name": "Stephen Curry",
        "market": "threes",
        "line": 4.5,
        "pick": "UNDER",
        "confidence": 67,
        "recent_avg": 3.9,
        "rationale": "Back-to-back decline — averaging 3.4 threes on 1-day rest",
        "bookmaker": "fanduel",
        "book_odds": -115,
        "edge": -0.6,
        "raw_confidence": 65,
        "calibrated_confidence": 67,
        "calibration_scope": "global"
      }
    ]
  }
]`;

const PROJECTIONS_REQUEST = `GET /v1/nba/projections
x-api-key: YOUR_API_KEY`;

const PROJECTIONS_RESPONSE = `{
  "sport": "nba",
  "count": 2,
  "projections": [
    {
      "match_id": "401774321",
      "game": "Los Angeles Lakers vs Golden State Warriors",
      "home_team": "Los Angeles Lakers",
      "away_team": "Golden State Warriors",
      "commence_time": "2026-04-10T23:00:00Z",
      "player_name": "LeBron James",
      "player_name_normalized": "lebronjames",
      "team": "home",
      "team_name": "Los Angeles Lakers",
      "market": "points",
      "projected_value": 27.8,
      "recent_avg": 27.8,
      "season_avg": 24.5,
      "sample_size": 10,
      "signal_summary": "running hot — 27.8 pts last 10 vs 24.5 season avg (+13%) · TONIGHT: rested"
    }
  ],
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const PLAYERSIGNALS_REQUEST = `GET /v1/nba/player-signals
x-api-key: YOUR_API_KEY`;

const PLAYERSIGNALS_RESPONSE = `{
  "sport": "nba",
  "count": 1,
  "players": [
    {
      "match_id": "401774321",
      "game": "Los Angeles Lakers vs Golden State Warriors",
      "commence_time": "2026-04-10T23:00:00Z",
      "player_name": "LeBron James",
      "player_name_normalized": "lebronjames",
      "team": "home",
      "team_name": "Los Angeles Lakers",
      "signals": [
        {
          "type": "hot",
          "market": "points",
          "strength": 0.135,
          "direction": "helps_home",
          "sample_size": 10,
          "season_avg": 24.5,
          "context_avg": 27.8,
          "pct_change": 0.135,
          "evidence_summary": "running hot — 27.8 pts last 10 vs 24.5 season avg (+13%)"
        }
      ]
    }
  ],
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const VALUEBETS_POST_REQUEST = `POST /v1/nba/value-bets
x-api-key: YOUR_API_KEY
Content-Type: application/json

[
  {
    "home_team": "Los Angeles Lakers",
    "away_team": "Golden State Warriors",
    "home_decimal_odds": 1.85,
    "away_decimal_odds": 2.10
  }
]`;

const VALUEBETS_RESPONSE = `[
  {
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "selection": "Los Angeles Lakers",
    "model_probability": 0.614,
    "implied_probability": 0.535,
    "book_odds": 1.87,
    "edge": 0.079,
    "confidence": "HIGH",
    "commence_time": "2026-04-10T23:00:00Z"
  }
]`;

const HISTORICAL_REQUEST = `GET /v1/nba/historical?limit=50&offset=0&season=2026
x-api-key: YOUR_API_KEY`;

const HISTORICAL_RESPONSE = `[
  {
    "game": "Milwaukee Bucks vs Cleveland Cavaliers",
    "date": "2026-04-09",
    "season": 2026,
    "our_pick": "Milwaukee Bucks",
    "result": "WIN",
    "final_score": "118-104",
    "confidence_pct": 71,
    "raw_home_prob": 0.629,
    "raw_away_prob": 0.371,
    "raw_draw_prob": null,
    "brier_score_contribution": 0.137
  },
  {
    "game": "Denver Nuggets vs Phoenix Suns",
    "date": "2026-04-08",
    "season": 2026,
    "our_pick": "Denver Nuggets",
    "result": "WIN",
    "final_score": "121-109",
    "confidence_pct": 68,
    "raw_home_prob": 0.601,
    "raw_away_prob": 0.399,
    "raw_draw_prob": null,
    "brier_score_contribution": 0.159
  }
]`;

const VALUEBETS_GET_REQUEST = `GET /v1/nba/value-bets
x-api-key: YOUR_API_KEY`;

const VALUEBETS_GET_RESPONSE = `[
  {
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "selection": "Los Angeles Lakers",
    "model_probability": 0.614,
    "implied_probability": null,
    "book_odds": null,
    "edge": 0.114,
    "confidence": "HIGH",
    "odds_source": "model_only",
    "fair_odds_decimal": 1.629,
    "kelly_fraction": 0.114,
    "commence_time": "2026-04-10T23:00:00Z",
    "minutes_to_start": 298,
    "is_live": false
  }
]`;

const SIGNALS_REQUEST = `GET /v1/nba/signals
x-api-key: YOUR_API_KEY`;

const SIGNALS_RESPONSE = `[
  {
    "signal_id": "nba-lakers-warriors-20260410",
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "home_team": "Los Angeles Lakers",
    "away_team": "Golden State Warriors",
    "commence_time": "2026-04-10T23:00:00Z",
    "expires_at": "2026-04-10T23:00:00Z",
    "minutes_to_start": 298,
    "is_live": false,
    "pick": "HOME",
    "pick_name": "Los Angeles Lakers",
    "model_probability": 0.614,
    "confidence": 71,
    "fair_odds_decimal": 1.629,
    "edge_pct": 11.4,
    "kelly_fraction": 0.114,
    "signal_strength": 74,
    "projected_spread": -5.5,
    "projected_total": 222.9,
    "spread_confidence": 71,
    "ats_trend": "28-19-1",
    "top_prop": {
      "player_name": "LeBron James",
      "market": "points",
      "line": 24.5,
      "pick": "OVER",
      "confidence": 73
    },
    "key_factors": [
      "Anthony Davis back from rest — strong recent pattern",
      "GSW 3-7 ATS on 1-day rest"
    ],
    "raw_home_prob": 0.614,
    "raw_away_prob": 0.386,
    "raw_draw_prob": null,
    "signal_generated_at": "2026-04-10T18:00:00Z"
  }
]`;

const SIGNALS_TODAY_REQUEST = `GET /v1/signals/today
x-api-key: YOUR_API_KEY`;

const SIGNALS_TODAY_RESPONSE = `{
  "sport": "cross-sport",
  "count": 3,
  "signals": [
    {
      "sport": "nba",
      "signal_id": "nba-lakers-warriors-20260410",
      "game": "Los Angeles Lakers vs Golden State Warriors",
      "pick_name": "Los Angeles Lakers",
      "edge_pct": 11.4,
      "signal_strength": 74,
      "kelly_fraction": 0.114,
      "raw_home_prob": 0.614,
      "raw_away_prob": 0.386,
      "raw_draw_prob": null,
      "minutes_to_start": 298,
      "commence_time": "2026-04-10T23:00:00Z"
    },
    {
      "sport": "epl",
      "signal_id": "epl-arsenal-chelsea-20260410",
      "game": "Arsenal vs Chelsea",
      "pick_name": "Arsenal",
      "edge_pct": 9.8,
      "signal_strength": 71,
      "kelly_fraction": 0.098,
      "raw_home_prob": 0.491,
      "raw_away_prob": 0.298,
      "raw_draw_prob": 0.211,
      "minutes_to_start": 144,
      "commence_time": "2026-04-10T20:00:00Z"
    }
  ],
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const TEAMS_REQUEST = `GET /v1/nba/teams
x-api-key: YOUR_API_KEY`;

const TEAMS_RESPONSE = `{
  "sport": "nba",
  "count": 30,
  "teams": [
    {
      "team_id": "1610612747",
      "external_id": "LAL",
      "name": "Los Angeles Lakers",
      "abbreviation": "LAL",
      "short_code": "LAL",
      "league": "NBA"
    },
    {
      "team_id": "1610612744",
      "external_id": "GSW",
      "name": "Golden State Warriors",
      "abbreviation": "GSW",
      "short_code": "GSW",
      "league": "NBA"
    }
  ],
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const PLAYERS_REQUEST = `GET /v1/nba/players
x-api-key: YOUR_API_KEY`;

const PLAYERS_RESPONSE = `{
  "sport": "nba",
  "count": 450,
  "players": [
    {
      "player_name": "LeBron James",
      "team_id": "1610612747",
      "team": "Los Angeles Lakers",
      "position": "SF",
      "status": "ACTIVE",
      "injury_description": null,
      "as_of": "2026-04-09"
    },
    {
      "player_name": "Anthony Davis",
      "team_id": "1610612747",
      "team": "Los Angeles Lakers",
      "position": "PF",
      "status": "QUESTIONABLE",
      "injury_description": "Left knee soreness",
      "as_of": "2026-04-09"
    }
  ],
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const SCHEDULE_REQUEST = `GET /v1/nba/schedule
x-api-key: YOUR_API_KEY`;

const SCHEDULE_RESPONSE = `{
  "sport": "nba",
  "count": 12,
  "schedule": [
    {
      "match_id": "401774321",
      "home_team": "Los Angeles Lakers",
      "away_team": "Golden State Warriors",
      "status": "FINAL",
      "start_time": "2026-04-09T23:00:00.000Z",
      "venue": "Crypto.com Arena",
      "score_home": 118,
      "score_away": 104,
      "final_score": "118-104"
    },
    {
      "match_id": "401774398",
      "home_team": "Boston Celtics",
      "away_team": "Miami Heat",
      "status": "SCHEDULED",
      "start_time": "2026-04-11T23:30:00.000Z",
      "venue": "TD Garden",
      "score_home": null,
      "score_away": null,
      "final_score": null
    }
  ],
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const PLAYERSTATS_REQUEST = `GET /v1/nba/player-stats?limit=10
x-api-key: YOUR_API_KEY`;

const PLAYERSTATS_RESPONSE = `{
  "sport": "nba",
  "count": 10,
  "player_stats": [
    {
      "player_name": "LeBron James",
      "team": "Los Angeles Lakers",
      "date": "2026-04-09",
      "points": 32,
      "rebounds": 9,
      "assists": 7,
      "minutes": 37,
      "field_goals_made": 12,
      "field_goals_attempted": 21,
      "field_goal_pct": 0.571,
      "three_pointers_made": 2,
      "steals": 1,
      "blocks": 1,
      "turnovers": 3,
      "plus_minus": 14
    }
  ],
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const PLAYERSTATS_EPL_REQUEST = `GET /v1/epl/player-stats?limit=10
x-api-key: YOUR_API_KEY`;

const PLAYERSTATS_EPL_RESPONSE = `{
  "sport": "epl",
  "count": 10,
  "player_stats": [
    {
      "player_name": "Bukayo Saka",
      "team": "Arsenal",
      "date": "2026-04-09",
      "goals": 1,
      "assists": 2,
      "shots": 4,
      "shots_on_target": 3,
      "passes": 58,
      "pass_accuracy_pct": 0.879,
      "tackles": 3,
      "interceptions": 1,
      "yellow_cards": 0,
      "red_cards": 0,
      "minutes": 87,
      "xG": 0.42,
      "xA": 0.31
    }
  ],
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const INJURIES_REQUEST = `GET /v1/nba/injuries
x-api-key: YOUR_API_KEY

# Filter by status:
GET /v1/nba/injuries?status=OUT`;

const INJURIES_RESPONSE = `{
  "sport": "nba",
  "count": 85,
  "availability": [
    {
      "player_name": "Anthony Davis",
      "team": "Los Angeles Lakers",
      "team_id": "1610612747",
      "position": "PF",
      "status": "QUESTIONABLE",
      "injury_description": "Left knee soreness",
      "game_date": "2026-04-09",
      "projected_minutes": 28
    },
    {
      "player_name": "LeBron James",
      "team": "Los Angeles Lakers",
      "team_id": "1610612747",
      "position": "SF",
      "status": "ACTIVE",
      "injury_description": null,
      "game_date": "2026-04-09",
      "projected_minutes": 36
    }
  ],
  "note": "All players returned (ACTIVE + injured). Pass ?status=OUT to filter by availability status.",
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const AFL_PLAYERS_REQUEST = `GET /v1/afl/players
x-api-key: YOUR_API_KEY`;

const AFL_PLAYERS_RESPONSE = `{
  "sport": "afl",
  "count": 380,
  "players": [
    {
      "player_name": "Patrick Cripps",
      "team_id": "3001",
      "team": "Carlton FC",
      "position": "Midfielder",
      "status": "ACTIVE",
      "injury_description": null,
      "game_date": "2026-04-12"
    },
    {
      "player_name": "Toby Nankervis",
      "team_id": "3005",
      "team": "Richmond Tigers",
      "position": "Ruckman",
      "status": "QUESTIONABLE",
      "injury_description": "Hamstring tightness",
      "game_date": "2026-04-12"
    }
  ],
  "note": "AFL roster data is not commercially available from any major data provider — PuntersForecast collects this directly.",
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const ACCURACY_REQUEST = `GET /v1/accuracy
x-api-key: YOUR_API_KEY`;

const ACCURACY_RESPONSE = `{
  "total_graded": 843,
  "total_correct": 518,
  "overall_win_rate_pct": 61.5,
  "avg_confidence_pct": 68.3,
  "brier_score": 0.2192,
  "last_7_days_win_rate_pct": 63.2,
  "last_7_days_graded": 57,
  "best_winning_streak": 12,
  "by_league": [
    {
      "league": "NBA",
      "graded": 375,
      "correct": 231,
      "win_rate_pct": 61.6,
      "avg_confidence_pct": 70.1,
      "brier_score": 0.2143
    },
    {
      "league": "EPL",
      "graded": 234,
      "correct": 141,
      "win_rate_pct": 60.3,
      "avg_confidence_pct": 66.8,
      "brier_score": 0.2287
    }
  ],
  "by_market": [
    {
      "league": "NBA",
      "market": "points",
      "graded": 142,
      "wins": 87,
      "win_rate_pct": 61.3
    },
    {
      "league": "NBA",
      "market": "rebounds",
      "graded": 18,
      "wins": 11,
      "win_rate_pct": 61.1,
      "sample_size_warning": true
    }
  ],
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const TRACKRECORD_REQUEST = `GET /v1/track-record?limit=5&league=NBA
x-api-key: YOUR_API_KEY`;

const TRACKRECORD_RESPONSE = `{
  "count": 5,
  "offset": 0,
  "limit": 5,
  "track_record": [
    {
      "match_id": "401774321",
      "league": "NBA",
      "game": "Los Angeles Lakers vs Golden State Warriors",
      "home_team": "Los Angeles Lakers",
      "away_team": "Golden State Warriors",
      "date": "2026-04-09",
      "start_time": "2026-04-09T23:00:00.000Z",
      "match_status": "FINAL",
      "our_pick": "Los Angeles Lakers",
      "result": "WIN",
      "is_machine_correct": true,
      "confidence_pct": 71,
      "analytics_win_prob": 0.614,
      "model_version": "v1.7",
      "final_score": "118-104",
      "finalized_at": "2026-04-10T02:30:00.000Z",
      "prop_tip": {
        "player_name": "LeBron James",
        "market": "points",
        "line": 24.5,
        "pick": "OVER",
        "bookmaker": "draftkings",
        "book_odds": -110,
        "edge": 3.3,
        "calibrated_confidence_at_time_of_pick": 73,
        "raw_confidence_at_time_of_pick": 65,
        "calibration_scope": "league",
        "confidence_at_time_of_pick": 73,
        "result": "WIN"
      }
    },
    {
      "match_id": "401774398",
      "league": "NBA",
      "game": "Boston Celtics vs Miami Heat",
      "home_team": "Boston Celtics",
      "away_team": "Miami Heat",
      "date": "2026-04-11",
      "start_time": "2026-04-11T23:30:00.000Z",
      "match_status": "SCHEDULED",
      "our_pick": "Boston Celtics",
      "result": "PENDING",
      "is_machine_correct": null,
      "confidence_pct": 68,
      "analytics_win_prob": 0.601,
      "model_version": "v1.7",
      "final_score": null,
      "finalized_at": null
    }
  ],
  "generated_at": "2026-04-10T18:00:00Z"
}`;

const BOT_EXAMPLE_JS = `// Trading Bot — PuntersForecast API
// Poll /signals every 15 min, filter high-confidence picks,
// size stakes with Kelly Criterion

const API_KEY = 'YOUR_API_KEY';
const SPORT   = 'nba';
const MIN_SIGNAL_STRENGTH = 70;
const BANKROLL = 1000;  // USD

async function pollSignals() {
  const res = await fetch(
    \`https://www.puntersforecast.com/v1/\${SPORT}/signals\`,
    { headers: { 'x-api-key': API_KEY } }
  );

  const remaining = res.headers.get('X-RateLimit-Remaining');
  const reset     = res.headers.get('X-RateLimit-Reset');
  console.log(\`Rate limit: \${remaining} remaining, resets at \${reset}\`);

  const signals = await res.json();

  const actionable = signals.filter(s =>
    s.signal_strength >= MIN_SIGNAL_STRENGTH &&
    s.minutes_to_start > 5 &&   // skip games about to start
    !s.is_live                   // pre-game only
  );

  for (const signal of actionable) {
    const stake = BANKROLL * signal.kelly_fraction;
    console.log(
      \`[\${signal.game}] Pick: \${signal.pick_name} | \` +
      \`Strength: \${signal.signal_strength} | \` +
      \`Edge: \${signal.edge_pct}% | \` +
      \`Kelly stake: $\${stake.toFixed(2)}\`
    );
  }
}

setInterval(pollSignals, 15 * 60 * 1000);  // every 15 min
pollSignals();`;

const AUTH_CODE = `curl https://www.puntersforecast.com/v1/nba/teams \\
  -H "x-api-key: YOUR_API_KEY"`;

// ── Signals API samples ───────────────────────────────────────────────────────



interface CopyKeyButtonProps {
  value: string;
  testId: string;
}

function CopyKeyButton({ value, testId }: CopyKeyButtonProps) {
  const [copied, setCopied] = useState(false);
  function handleCopy() {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }
  return (
    <div className="flex items-center gap-2 bg-zinc-950 dark:bg-zinc-950 rounded-md px-3 py-2 font-mono text-sm text-zinc-200">
      <span className="flex-1 select-all">{value}</span>
      <Button
        size="icon"
        variant="ghost"
        onClick={handleCopy}
        data-testid={testId}
        className="h-6 w-6 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 shrink-0"
        aria-label="Copy API key"
      >
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      </Button>
    </div>
  );
}

const SPORTS = [
  {
    name: "NBA",
    slug: "nba",
    live: true,
    fullName: "NBA Basketball",
    region: "North America",
    color: "bg-blue-500/15 text-blue-400 border-blue-500/30",
    dot: "bg-blue-400",
    endpoints: ["teams", "players", "schedule", "probabilities", "patterns", "historical", "player-stats", "injuries", "signals"],
  },
  {
    name: "EPL",
    slug: "epl",
    live: true,
    fullName: "English Premier League",
    region: "England",
    color: "bg-purple-500/15 text-purple-400 border-purple-500/30",
    dot: "bg-purple-400",
    endpoints: ["teams", "players", "schedule", "probabilities", "patterns", "historical", "player-stats", "injuries", "signals"],
  },
  {
    name: "NFL",
    slug: "nfl",
    live: true,
    fullName: "NFL American Football",
    region: "North America",
    color: "bg-green-500/15 text-green-400 border-green-500/30",
    dot: "bg-green-400",
    endpoints: ["teams", "players", "schedule", "probabilities", "patterns", "historical", "player-stats", "injuries", "signals"],
  },
  {
    name: "AFL",
    slug: "afl",
    live: true,
    fullName: "AFL Australian Rules",
    region: "Australia",
    color: "bg-yellow-500/15 text-yellow-400 border-yellow-500/30",
    dot: "bg-yellow-400",
    endpoints: ["teams", "players", "schedule", "probabilities", "patterns", "historical", "player-stats", "injuries", "signals"],
  },
  {
    name: "MLB",
    slug: "mlb",
    live: true,
    fullName: "MLB Baseball",
    region: "North America",
    color: "bg-red-500/15 text-red-400 border-red-500/30",
    dot: "bg-red-400",
    endpoints: ["teams", "players", "schedule", "probabilities", "patterns", "historical", "player-stats", "injuries", "signals"],
  },
  {
    name: "NHL",
    slug: "nhl",
    live: true,
    fullName: "NHL Ice Hockey",
    region: "North America",
    color: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30",
    dot: "bg-cyan-400",
    endpoints: ["teams", "players", "schedule", "probabilities", "patterns", "historical", "player-stats", "injuries", "signals"],
  },
  {
    name: "NRL",
    slug: "nrl",
    live: true,
    fullName: "NRL Rugby League",
    region: "Australia & NZ",
    color: "bg-orange-500/15 text-orange-400 border-orange-500/30",
    dot: "bg-orange-400",
    endpoints: ["teams", "players", "schedule", "probabilities", "patterns", "historical", "player-stats", "injuries", "signals"],
  },
];

const ERROR_CODES = [
  { status: "401", code: "MISSING_KEY", meaning: "No API key provided" },
  { status: "403", code: "INVALID_KEY", meaning: "Key not recognised" },
  { status: "403", code: "FORBIDDEN_TIER", meaning: "Endpoint requires a higher tier (Data or Pro)" },
  { status: "429", code: "RATE_LIMITED", meaning: "Too many requests — rate limit is per hour (60 / 250 / 750)" },
  { status: "404", code: "SPORT_NOT_FOUND", meaning: "Sport slug not recognised (check /v1/status for the 7 active slugs)" },
  { status: "404", code: "ENDPOINT_UNAVAILABLE", meaning: "Endpoint not available in this API product (e.g. live-scores)" },
];

interface EndpointCardProps {
  method: string;
  path: string;
  description: string;
  tier: "PUBLIC" | "FREE" | "FREE + PRO" | "DATA + PRO" | "DATA ONLY" | "PRO ONLY";
  params?: { name: string; type: string; description: string }[];
  requestCode: string;
  responseCode: string;
  endpointKey: string;
  note?: string;
}

function EndpointCard({
  method,
  path,
  description,
  tier,
  params,
  requestCode,
  responseCode,
  endpointKey,
  note,
}: EndpointCardProps) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        <div className="grid grid-cols-1 lg:grid-cols-[30%_70%]">
          <div className="p-5 border-b lg:border-b-0 lg:border-r flex flex-col gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs bg-muted px-2 py-0.5 rounded-md text-muted-foreground">
                {method}
              </span>
              <Badge variant="secondary" className="text-xs">
                {tier}
              </Badge>
            </div>
            <p className="font-mono text-sm font-semibold break-all">{path}</p>
            <p className="text-sm text-muted-foreground">{description}</p>
            {note && (
              <p className="text-xs text-muted-foreground italic">{note}</p>
            )}
            {params && params.length > 0 && (
              <div className="mt-1">
                <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wide">
                  Parameters
                </p>
                <div className="space-y-1.5">
                  {params.map(p => (
                    <div key={p.name} className="text-xs">
                      <span className="font-mono text-foreground">{p.name}</span>
                      <span className="text-muted-foreground ml-1">({p.type})</span>
                      <span className="text-muted-foreground"> — {p.description}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="p-4">
            <Tabs defaultValue="request">
              <TabsList className="mb-3 h-8">
                <TabsTrigger
                  value="request"
                  className="text-xs"
                  data-testid={`tab-request-${endpointKey}`}
                >
                  Request
                </TabsTrigger>
                <TabsTrigger
                  value="response"
                  className="text-xs"
                  data-testid={`tab-response-${endpointKey}`}
                >
                  Response
                </TabsTrigger>
              </TabsList>
              <TabsContent value="request" className="mt-0">
                <CodeBlock code={requestCode} language="bash" />
              </TabsContent>
              <TabsContent value="response" className="mt-0">
                <CodeBlock code={responseCode} language="json" />
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}


const ALL_SPORT_SLUGS = ['nba', 'epl', 'nfl', 'afl', 'mlb', 'nhl', 'nrl'];
const SPORT_LABELS: Record<string, string> = {
  nba: 'NBA', epl: 'EPL', nfl: 'NFL', afl: 'AFL', mlb: 'MLB', nhl: 'NHL', nrl: 'NRL',
};

const PLANS = [
  {
    key: 'single',
    label: '1 Sport',
    price: '$19',
    maxSports: 1,
    rateLimit: '500 req / hour',
    testId: 'card-tier-single',
    features: [
      'All free endpoints',
      '/player-stats — per-game boxscores',
      '/injuries — full availability roster',
      '500 req / hour',
    ],
  },
  {
    key: 'bundle',
    label: '2–3 Sports',
    price: '$39',
    maxSports: 3,
    rateLimit: '500 req / hour',
    testId: 'card-tier-bundle',
    features: [
      'All free endpoints',
      '/player-stats — per-game boxscores',
      '/injuries — full availability roster',
      '500 req / hour',
    ],
  },
  {
    key: 'all',
    label: 'All 7 Sports',
    price: '$59',
    maxSports: 7,
    rateLimit: '2,000 req / hour',
    testId: 'card-tier-all',
    features: [
      'All Data endpoints',
      '/signals — pick, edge %, Kelly fraction',
      '/player-props — OVER/UNDER with confidence',
      '/value-bets — POST your odds → get edge %',
      '/track-record — full WIN/LOSS/PENDING history',
      '2,000 req / hour',
    ],
  },
];

function PricingSection({ scrollTo }: { scrollTo: (id: string) => void }) {
  const { isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();
  const { toast } = useToast();
  const [activePlan, setActivePlan] = useState<string | null>(null);
  const [selectedSports, setSelectedSports] = useState<string[]>([]);
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  function toggleSport(slug: string, maxSports: number) {
    setSelectedSports(prev => {
      if (prev.includes(slug)) return prev.filter(s => s !== slug);
      if (prev.length >= maxSports) return prev; // cap at max
      return [...prev, slug];
    });
  }

  function handleSelectPlan(planKey: string) {
    if (!isAuthenticated) { showLoginModal(); return; }
    if (planKey === 'all') {
      setSelectedSports(ALL_SPORT_SLUGS);
    } else {
      setSelectedSports([]);
    }
    setActivePlan(planKey);
  }

  async function handleCheckout() {
    if (!isAuthenticated) { showLoginModal(); return; }
    if (selectedSports.length === 0) {
      toast({ title: 'Select at least one sport', variant: 'destructive' });
      return;
    }
    setIsCheckingOut(true);
    try {
      const res = await apiRequest('POST', '/api/developer/checkout', { sports: selectedSports });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error(data.error ?? 'Checkout failed');
      }
    } catch (err: unknown) {
      toast({ title: 'Checkout failed', description: err instanceof Error ? err.message : 'Please try again', variant: 'destructive' });
    } finally {
      setIsCheckingOut(false);
    }
  }

  const currentPlan = PLANS.find(p => p.key === activePlan);

  return (
    <section id="pricing" data-testid="section-pricing">
      <h2 className="font-mono text-xl font-semibold mb-1">Pricing</h2>
      <p className="text-sm text-muted-foreground mb-3">
        Pay only for the sports you need.
      </p>

      {/* Trial highlight banner — make sure no one misses it */}
      <div
        className="mb-4 rounded-md border-2 border-green-500/40 bg-green-500/10 px-4 py-3"
        data-testid="banner-trial-promo"
      >
        <p className="font-mono text-sm font-bold text-green-700 dark:text-green-400">
          14-DAY FREE TRIAL ON EVERY PAID PLAN
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          Start any paid plan, get full access for 14 days, and we don't charge your card until day 14. Cancel anytime before then with one click — <strong>$0 charged</strong>. No tricks, no first-month fees, no &ldquo;refund process.&rdquo;
        </p>
      </div>

      <p className="text-xs text-muted-foreground mb-6">
        Not sure yet?{" "}
        <Link href="/track-record" className="underline underline-offset-2 text-foreground hover:text-muted-foreground transition-colors" data-testid="link-track-record-pricing">
          See our full prediction history
        </Link>{" "}
        — every pick we have ever made, publicly graded.
      </p>

      {/* Plan cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        {/* Free plan */}
        <Card data-testid="card-tier-free">
          <CardHeader className="pb-3">
            <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Free</p>
            <p className="font-mono text-3xl font-bold" data-testid="text-price-free">$0</p>
            <p className="text-xs text-muted-foreground">/ month · all 7 sports</p>
            <p className="text-xs font-mono text-muted-foreground">100 req / hour</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="space-y-1.5 text-xs">
              {['teams, players, schedule', 'probabilities, patterns', 'historical, accuracy'].map(f => (
                <li key={f} className="flex items-start gap-2">
                  <Check className="h-3 w-3 text-muted-foreground shrink-0 mt-0.5" />
                  <span className="text-muted-foreground">{f}</span>
                </li>
              ))}
            </ul>
            <Button variant="outline" className="w-full" onClick={() => scrollTo("data-api-endpoints")}>
              Start Free
            </Button>
          </CardContent>
        </Card>

        {PLANS.map(plan => (
          <Card key={plan.key} data-testid={plan.testId} className={activePlan === plan.key ? 'ring-1 ring-foreground/20' : ''}>
            <CardHeader className="pb-3">
              <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">{plan.label}</p>
              <p className="font-mono text-3xl font-bold" data-testid={`text-price-${plan.key}`}>{plan.price}</p>
              <p className="text-xs text-muted-foreground">/ month after trial</p>
              <p className="text-xs font-mono text-muted-foreground">{plan.rateLimit}</p>
              <p className="mt-1 text-[10px] font-mono font-bold text-green-600 dark:text-green-400 uppercase tracking-wider">
                14 days free
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <ul className="space-y-1.5 text-xs">
                {plan.features.map(f => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="h-3 w-3 text-muted-foreground shrink-0 mt-0.5" />
                    <span className="text-muted-foreground">{f}</span>
                  </li>
                ))}
              </ul>
              <Button
                className="w-full"
                variant={activePlan === plan.key ? 'default' : 'outline'}
                data-testid={`button-select-${plan.key}`}
                onClick={() => handleSelectPlan(plan.key)}
              >
                {isAuthenticated ? `Select ${plan.label}` : 'Sign in to upgrade'}
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Sport picker — shown when a paid plan is selected */}
      {activePlan && currentPlan && (
        <Card className="mb-4" data-testid="card-sport-picker">
          <CardHeader className="pb-3">
            <p className="font-mono text-sm font-semibold">
              Choose your sport{currentPlan.maxSports > 1 ? 's' : ''}{' '}
              <span className="text-muted-foreground font-normal">
                ({currentPlan.key === 'all' ? 'all 7 included' : `pick up to ${currentPlan.maxSports}`})
              </span>
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {ALL_SPORT_SLUGS.map(slug => {
                const checked = selectedSports.includes(slug);
                const disabled = currentPlan.key === 'all' || (!checked && selectedSports.length >= currentPlan.maxSports);
                return (
                  <button
                    key={slug}
                    data-testid={`button-sport-${slug}`}
                    disabled={disabled}
                    onClick={() => toggleSport(slug, currentPlan.maxSports)}
                    className={[
                      'font-mono text-xs px-3 py-1.5 rounded-md border transition-colors',
                      checked
                        ? 'bg-foreground text-background border-foreground'
                        : 'bg-background text-muted-foreground border-border',
                      disabled && !checked ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover-elevate',
                    ].join(' ')}
                  >
                    {SPORT_LABELS[slug]}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-4 flex-wrap">
              <p className="text-xs text-muted-foreground">
                {selectedSports.length === 0
                  ? 'No sports selected'
                  : `${selectedSports.map(s => SPORT_LABELS[s]).join(', ')} · ${currentPlan.price}/mo`}
              </p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setActivePlan(null)} data-testid="button-cancel-sport-picker">
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={selectedSports.length === 0 || isCheckingOut}
                  onClick={handleCheckout}
                  data-testid="button-checkout"
                >
                  {isCheckingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : `Subscribe · ${currentPlan.price}/mo`}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="mt-2 space-y-1">
        <p className="text-xs text-muted-foreground">
          14-day free trial on every paid plan · billed monthly · cancel anytime · 1 sport $19 · 2–3 sports $39 · all 7 sports $59
        </p>
        <p className="text-xs text-muted-foreground">
          Historical data only — no live score streaming · No player photos · No odds data
        </p>
      </div>
    </section>
  );
}

export default function Developer() {
  usePageMeta(
    "PuntersForecast Developer API — Structured Sports Prediction Data",
    "Structured sports prediction data via REST API. Elo ratings, win probabilities, edge%, value bet flags — all calculated and served. No scraping. No model building. NBA at 61.5% across 375 graded picks.",
    "/developer"
  );

  function scrollTo(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="min-h-screen">
      {/* Hero */}
      <section className="relative border-b bg-gradient-to-b from-muted/40 to-background">
        <div className="max-w-5xl mx-auto px-4 py-20 md:py-28">
          <div className="mb-4">
            <span className="font-mono text-xs tracking-widest uppercase text-muted-foreground">
              REST API · v1
            </span>
          </div>
          <h1 className="text-4xl md:text-5xl font-mono font-bold tracking-tight mb-4">
            PuntersForecast API
          </h1>
          <p className="text-lg md:text-xl text-muted-foreground mb-3 max-w-2xl">
            Structured sports prediction data via REST API. Elo ratings, win probabilities, edge%, value bet flags — all calculated and served.
          </p>
          <p className="text-base text-muted-foreground mb-8 max-w-2xl">
            No scraping. No model building. We've done the work — you call the endpoint.
          </p>

          {/* Proof-of-work callout — links to /track-record */}
          <Link href="/track-record">
            <div
              className="inline-flex items-center gap-3 border border-border bg-muted/40 rounded-md px-4 py-3 mb-8 hover-elevate cursor-pointer group max-w-xl"
              data-testid="link-track-record-hero"
            >
              <div className="flex flex-col gap-0.5">
                <span className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
                  Our track record — publicly graded
                </span>
                <span className="font-mono text-sm font-semibold">
                  NBA · 61.5% across 375 picks · 843 total graded predictions
                </span>
                <span className="text-xs text-muted-foreground">
                  See every prediction we have ever made before you buy →
                </span>
              </div>
              <ExternalLink className="h-4 w-4 text-muted-foreground shrink-0 ml-auto" />
            </div>
          </Link>

          {/* Built for + capabilities */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-8 max-w-2xl">
            {[
              { who: "Betting Apps", what: "Win probabilities and value-bet flags served fresh — no model to maintain." },
              { who: "Trading Bots", what: "Edge %, Kelly fraction, and signal strength in one call, built for automated systems." },
              { who: "Research Tools", what: "Full graded history with Brier scores and ATS records — ready for back-testing." },
            ].map(card => (
              <div key={card.who} className="border border-border rounded-md p-4 bg-muted/30">
                <p className="font-mono text-xs font-semibold text-foreground mb-1">{card.who}</p>
                <p className="text-xs text-muted-foreground leading-relaxed">{card.what}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 mb-3">
            <Button
              onClick={() => scrollTo("pricing")}
              data-testid="link-get-free-key"
            >
              Get Free API Key
              <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
            <Button
              variant="outline"
              onClick={() => scrollTo("endpoints")}
              data-testid="link-view-endpoints"
            >
              View Endpoints
            </Button>
          </div>
          <p className="text-xs font-mono text-green-600 dark:text-green-400 mb-10" data-testid="text-trial-callout-hero">
            ▶ Every paid plan includes a <strong>14-day free trial</strong> — full access, $0 charged until day 14, cancel anytime.
          </p>
          <div className="flex flex-wrap gap-3">
            <div className="flex items-center gap-2 bg-muted/60 rounded-full px-4 py-1.5 text-sm font-mono">
              <span className="h-2 w-2 rounded-full bg-green-500 shrink-0 animate-pulse" />
              7 Sports · All Live
            </div>
            <div className="flex items-center bg-muted/60 rounded-full px-4 py-1.5 text-sm font-mono text-muted-foreground">
              REST · JSON
            </div>
            <div className="flex items-center bg-muted/60 rounded-full px-4 py-1.5 text-sm font-mono text-muted-foreground">
              Free + Data + Pro
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 py-12 space-y-16">
        {/* Quickstart */}
        <section>
          <h2 className="font-mono text-xl font-semibold mb-1">Quickstart</h2>
          <p className="text-sm text-muted-foreground mb-6">
            Your first call in under 60 seconds.
          </p>
          <Tabs defaultValue="curl">
            <TabsList className="mb-3">
              <TabsTrigger value="curl" className="font-mono text-xs">curl</TabsTrigger>
              <TabsTrigger value="js" className="font-mono text-xs">JavaScript</TabsTrigger>
            </TabsList>
            <TabsContent value="curl" className="mt-0">
              <CodeBlock code={QUICKSTART_CURL} language="bash" />
            </TabsContent>
            <TabsContent value="js" className="mt-0">
              <CodeBlock code={QUICKSTART_JS} language="javascript" />
            </TabsContent>
          </Tabs>
          <p className="text-xs text-muted-foreground mt-3 font-mono">
            Replace <span className="text-foreground">nba</span> with any active sport slug.
          </p>
        </section>

        {/* URL Structure */}
        <section className="border-y py-8">
          <p className="font-mono text-sm font-semibold text-muted-foreground mb-4 uppercase tracking-widest text-xs">
            URL Structure
          </p>
          <div className="bg-muted/30 border border-border rounded-md px-4 py-3 mb-6 flex flex-col gap-1">
            <p className="font-mono text-xs text-muted-foreground">Base URL</p>
            <p className="font-mono text-sm font-bold text-foreground select-all">https://www.puntersforecast.com</p>
            <p className="font-mono text-[10px] text-muted-foreground mt-1">
              CORS enabled · browser <span className="text-foreground">fetch()</span> supported · no proxy required ·{" "}
              <a href="/v1/status" target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground transition-colors">
                /v1/status
              </a>{" "}
              returns machine-readable JSON spec
            </p>
          </div>
          <p className="font-mono text-2xl font-bold mb-6">
            GET /v1/<span className="text-muted-foreground">{"{sport}"}</span>/<span className="text-muted-foreground">{"{endpoint}"}</span>
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <p className="font-mono text-sm font-semibold mb-1">
                <span className="text-muted-foreground">{"{sport}"}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                Sport slug: <span className="font-mono text-foreground">nba</span>,{" "}
                <span className="font-mono text-foreground">epl</span>,{" "}
                <span className="font-mono text-foreground">nfl</span>,{" "}
                <span className="font-mono text-foreground">afl</span>,{" "}
                <span className="font-mono text-foreground">mlb</span>,{" "}
                <span className="font-mono text-foreground">nhl</span>,{" "}
                <span className="font-mono text-foreground">nrl</span>
              </p>
            </div>
            <div>
              <p className="font-mono text-sm font-semibold mb-1">
                <span className="text-muted-foreground">{"{endpoint}"}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                <span className="font-mono text-foreground">teams</span>,{" "}
                <span className="font-mono text-foreground">players</span>,{" "}
                <span className="font-mono text-foreground">schedule</span>,{" "}
                <span className="font-mono text-foreground">probabilities</span>,{" "}
                <span className="font-mono text-foreground">patterns</span>,{" "}
                <span className="font-mono text-foreground">historical</span>{" "}(Free) ·{" "}
                <span className="font-mono text-foreground">player-stats</span>,{" "}
                <span className="font-mono text-foreground">injuries</span>{" "}(Data) ·{" "}
                <span className="font-mono text-foreground">signals</span>,{" "}
                <span className="font-mono text-foreground">value-bets</span>,{" "}
                <span className="font-mono text-foreground">player-props</span>{" "}(Pro)
              </p>
            </div>
            <div>
              <p className="font-mono text-sm font-semibold mb-1">Add a sport?</p>
              <p className="text-sm text-muted-foreground">
                We update our config. Your integration stays the same.
              </p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-4 font-mono">
            All JSON responses use <span className="text-foreground">snake_case</span> field names (e.g. <span className="text-foreground">player_name</span>, <span className="text-foreground">match_id</span>, <span className="text-foreground">analytics_win_prob</span>). All timestamps are ISO 8601 UTC.
          </p>
        </section>

        {/* Signals API Endpoints */}
        <section id="endpoints" data-testid="section-endpoints">
          <h2 className="font-mono text-xl font-semibold mb-1">Signals API</h2>
          <p className="text-sm text-muted-foreground mb-6">
            Pattern-driven predictions, value-bet edges, and trading signals. All responses are JSON. All endpoints return{" "}
            <span className="font-mono text-foreground">X-API-Version</span> headers.
          </p>
          <div className="space-y-4">
            <EndpointCard
              method="GET"
              path="/v1/{sport}/status"
              description="Pipeline health check for the given sport. Returns operational status and lists active endpoints. No authentication required."
              tier="PUBLIC"
              requestCode="GET /v1/nba/status"
              responseCode={STATUS_RESPONSE}
              endpointKey="status"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/probabilities"
              description="Pattern-driven score projections and win probabilities for today's games. Includes projected home/away scores, predicted spread, O/U line, confidence level, our model's win probabilities per side, and key factors."
              tier="FREE + PRO"
              requestCode={PROBS_REQUEST}
              responseCode={PROBS_RESPONSE}
              endpointKey="probabilities"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/patterns"
              description="Team betting pattern intelligence for today's matchups — ATS records, rest-day scoring splits, opponent-strength splits, and last-10 form data validated against historical results."
              tier="FREE + PRO"
              requestCode={PATTERNS_REQUEST}
              responseCode={PATTERNS_RESPONSE}
              endpointKey="patterns"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/historical"
              description="Past prediction results with graded outcomes. Includes our model's win probabilities per side and Brier score contribution per result. Use for back-testing, model calibration, and accuracy tracking."
              tier="FREE + PRO"
              params={[
                { name: "limit", type: "integer", description: "1–500, default 10" },
                { name: "offset", type: "integer", description: "Pagination offset, default 0" },
                { name: "season", type: "integer", description: "Filter by season year e.g. 2026" },
              ]}
              requestCode={HISTORICAL_REQUEST}
              responseCode={HISTORICAL_RESPONSE}
              endpointKey="historical"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/value-bets"
              description="Model-only high-confidence signals — games where our pattern intelligence produces a strong directional pick. No odds input required."
              tier="PRO ONLY"
              requestCode={VALUEBETS_GET_REQUEST}
              responseCode={VALUEBETS_GET_RESPONSE}
              endpointKey="value-bets-get"
            />
            <EndpointCard
              method="POST"
              path="/v1/{sport}/value-bets"
              description="POST your bookmaker's decimal odds to get value-bet edges. We compare our projected probabilities against the implied odds you supply and surface markets where the model has an edge."
              tier="PRO ONLY"
              note="Bring your own odds — POST decimal odds per game to unlock edge calculations against the market."
              requestCode={VALUEBETS_POST_REQUEST}
              responseCode={VALUEBETS_RESPONSE}
              endpointKey="value-bets-post"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/player-props"
              description="Validated OVER/UNDER player prop projections per player, per game — with confidence scores, recent-form context, and rationale for targeted markets."
              tier="PRO ONLY"
              requestCode={PLAYERPROPS_REQUEST}
              responseCode={PLAYERPROPS_RESPONSE}
              endpointKey="player-props"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/projections"
              description="Raw per-player projected stat values (points / rebounds / etc.) for upcoming and live matches — no directional pick. Compare our number against your own line. Includes the recent-form sample, season average, and a one-line signal summary."
              tier="PRO ONLY"
              requestCode={PROJECTIONS_REQUEST}
              responseCode={PROJECTIONS_RESPONSE}
              endpointKey="projections"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/player-signals"
              description="Flattened per-player pattern signals (hot / cold / back-to-back / home-away splits) with strength, direction, sample size, and a human-readable evidence summary. Same source we use to build our own picks — bring your own composite scoring."
              tier="PRO ONLY"
              requestCode={PLAYERSIGNALS_REQUEST}
              responseCode={PLAYERSIGNALS_RESPONSE}
              endpointKey="player-signals"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/signals"
              description="Consolidated trading signal per game — one call returns pick, edge %, Kelly fraction, signal strength, ATS trend, top prop tip, and our model's win probabilities per side. Designed for automated betting systems."
              tier="PRO ONLY"
              requestCode={SIGNALS_REQUEST}
              responseCode={SIGNALS_RESPONSE}
              endpointKey="signals"
            />
            <EndpointCard
              method="GET"
              path="/v1/signals/today"
              description="Cross-sport best signals for today — aggregates all active sports, sorts by edge %, and returns the top 20. Each signal includes a sport field. Ideal for scanning every market in a single call."
              tier="PRO ONLY"
              note="No sport prefix required. Results are edge-sorted across all 7 active sports."
              requestCode={SIGNALS_TODAY_REQUEST}
              responseCode={SIGNALS_TODAY_RESPONSE}
              endpointKey="signals-today"
            />
          </div>
        </section>

        {/* Data API Endpoints */}
        <section id="data-api-endpoints" data-testid="section-data-api-endpoints">
          <h2 className="font-mono text-xl font-semibold mb-1">Data API</h2>
          <p className="text-sm text-muted-foreground mb-3">
            Structured roster, schedule, and player data. Every request requires <span className="font-mono text-foreground">x-api-key: YOUR_API_KEY</span> — sign up and generate a key from your account API Keys page (Free tier 100 req/hr available immediately).
          </p>
          <div className="flex flex-wrap gap-3 mb-6 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5 bg-muted/60 rounded-md px-2.5 py-1.5 font-mono">
              Historical data only — no live score streaming
            </span>
            <span className="flex items-center gap-1.5 bg-muted/60 rounded-md px-2.5 py-1.5 font-mono">
              No player photos
            </span>
            <span className="flex items-center gap-1.5 bg-muted/60 rounded-md px-2.5 py-1.5 font-mono">
              No odds data
            </span>
          </div>
          <div className="space-y-4">
            <EndpointCard
              method="GET"
              path="/v1/{sport}/teams"
              description="All teams in the league. Returns team name, abbreviation, short code, and league. Use team_id to cross-reference player and schedule responses."
              tier="FREE"
              requestCode={TEAMS_REQUEST}
              responseCode={TEAMS_RESPONSE}
              endpointKey="teams"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/players"
              description="Current roster for all teams in the league. Returns player name, team, position, availability status, and injury description. ACTIVE players are included alongside injured players. No player photos."
              tier="FREE"
              note="AFL and NRL player rosters are not commercially available from any major data provider — PuntersForecast collects this data directly. See the AFL example below."
              params={[
                { name: "teamId", type: "string", description: "Filter to a single team's roster (use team id from /teams response)" },
              ]}
              requestCode={PLAYERS_REQUEST}
              responseCode={PLAYERS_RESPONSE}
              endpointKey="players"
            />
            <EndpointCard
              method="GET"
              path="/v1/afl/players"
              description="AFL example — same structure as all other sports. AFL and NRL roster data is rarely available commercially; most providers only cover NBA, EPL, NFL. PuntersForecast covers all 7."
              tier="FREE"
              note="Commercially rare — AFL and NRL player-level data is not available from major sports data providers."
              requestCode={AFL_PLAYERS_REQUEST}
              responseCode={AFL_PLAYERS_RESPONSE}
              endpointKey="players-afl"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/schedule"
              description="Upcoming scheduled games plus completed results from the past 48 hours, including final scores and venue. Use ?date=YYYY-MM-DD to filter to a specific day. Filter by ?status=FINAL or ?status=SCHEDULED."
              tier="FREE"
              params={[
                { name: "date", type: "ISO date", description: "Filter to a specific day (e.g. 2026-04-10) — returns all matches on that date" },
                { name: "status", type: "string", description: "FINAL or SCHEDULED — filters by match status" },
                { name: "limit", type: "integer", description: "Max results, default 50, max 200" },
              ]}
              requestCode={SCHEDULE_REQUEST}
              responseCode={SCHEDULE_RESPONSE}
              endpointKey="schedule"
            />
            <EndpointCard
              method="GET"
              path="/v1/accuracy"
              description="Aggregate model accuracy across all sports. Returns overall win rate, Brier score (lower is better), last-7-day rate, best winning streak, and a per-league breakdown."
              tier="FREE"
              note="No sport prefix. Cross-sport endpoint."
              requestCode={ACCURACY_REQUEST}
              responseCode={ACCURACY_RESPONSE}
              endpointKey="accuracy"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/player-stats"
              description="Per-game player boxscores — sport-aware fields. NBA: points, rebounds, assists, fg%, 3pt, steals, blocks, plus/minus. EPL: goals, shots, passes, tackles, interceptions, xG, cards. Sorted by most recent game date. Requires Data or Pro tier key."
              tier="DATA + PRO"
              params={[
                { name: "limit", type: "integer", description: "1–200, default 50" },
                { name: "match_id", type: "string", description: "Filter to a single match's stats (use match_id from /schedule)" },
                { name: "player_name", type: "string", description: "Filter by player name (partial match)" },
                { name: "date_from", type: "ISO date", description: "Start of date range (e.g. 2026-04-01)" },
                { name: "date_to", type: "ISO date", description: "End of date range (e.g. 2026-04-30)" },
              ]}
              requestCode={PLAYERSTATS_REQUEST}
              responseCode={PLAYERSTATS_RESPONSE}
              endpointKey="player-stats"
            />
            <EndpointCard
              method="GET"
              path="/v1/epl/player-stats"
              description="EPL example — sport-aware fields differ from NBA. Soccer stats include goals, assists, shots, passes, tackles, interceptions, cards, xG, xA. Same endpoint, same auth — different fields per sport."
              tier="DATA + PRO"
              note="Each sport returns fields that are native to that sport. See the field coverage table below."
              requestCode={PLAYERSTATS_EPL_REQUEST}
              responseCode={PLAYERSTATS_EPL_RESPONSE}
              endpointKey="player-stats-epl"
            />
            {/* Per-sport player-stats field breakdown */}
            <div className="border border-border rounded-md p-4 bg-muted/20">
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-3">
                Player-stats field coverage by sport
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b">
                      {["Field", "NBA", "EPL", "NFL", "AFL ★", "MLB", "NHL", "NRL ★"].map(h => (
                        <th key={h} className="text-left py-2 pr-3 font-mono text-muted-foreground uppercase tracking-wide whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {[
                      { field: "points / goals",   nba: true,  epl: true,  nfl: true,  afl: true,  mlb: true,  nhl: true,  nrl: true  },
                      { field: "rebounds / tackles",nba: true,  epl: true,  nfl: true,  afl: true,  mlb: false, nhl: false, nrl: true  },
                      { field: "assists / passes",  nba: true,  epl: true,  nfl: true,  afl: true,  mlb: false, nhl: true,  nrl: true  },
                      { field: "steals / intercept",nba: true,  epl: true,  nfl: false, afl: false, mlb: false, nhl: false, nrl: false },
                      { field: "blocks / saves",    nba: true,  epl: true,  nfl: true,  afl: false, mlb: true,  nhl: true,  nrl: false },
                      { field: "field_goal % / xG", nba: true,  epl: true,  nfl: true,  afl: false, mlb: false, nhl: true,  nrl: false },
                      { field: "three_pointers",    nba: true,  epl: false, nfl: false, afl: false, mlb: false, nhl: false, nrl: false },
                      { field: "minutes / time on", nba: true,  epl: true,  nfl: true,  afl: true,  mlb: true,  nhl: true,  nrl: true  },
                      { field: "plus_minus",        nba: true,  epl: false, nfl: false, afl: false, mlb: false, nhl: true,  nrl: false },
                      { field: "disposals / yards", nba: false, epl: false, nfl: true,  afl: true,  mlb: true,  nhl: false, nrl: true  },
                    ].map(row => (
                      <tr key={row.field}>
                        <td className="py-2 pr-3 font-mono text-foreground whitespace-nowrap">{row.field}</td>
                        {(["nba","epl","nfl","afl","mlb","nhl","nrl"] as const).map(sport => (
                          <td key={sport} className="py-2 pr-3">
                            {row[sport]
                              ? <span className="text-green-500 font-mono">✓</span>
                              : <span className="text-muted-foreground/30 font-mono">—</span>
                            }
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[10px] text-muted-foreground mt-3 italic">
                ★ AFL and NRL player-level boxscores are not commercially available from any major data provider. PuntersForecast collects this data directly.
              </p>
            </div>

            <EndpointCard
              method="GET"
              path="/v1/{sport}/injuries"
              description="Full player availability roster — returns ACTIVE players alongside injured players by default. Use ?status= to filter to a specific availability status. Response key is 'availability'. Requires Data or Pro tier key."
              tier="DATA + PRO"
              params={[
                { name: "status", type: "string", description: "ACTIVE | OUT | QUESTIONABLE | DOUBTFUL — filter by status" },
              ]}
              requestCode={INJURIES_REQUEST}
              responseCode={INJURIES_RESPONSE}
              endpointKey="injuries"
            />
            <EndpointCard
              method="GET"
              path="/v1/track-record"
              description="PuntersForecast IP — not available anywhere else. Full paginated prediction history across all sports. Graded predictions show WIN or LOSS with is_machine_correct=true/false. Ungraded upcoming games show PENDING with is_machine_correct=null. Includes analytics_win_prob and model_version. Requires Pro tier key."
              tier="PRO ONLY"
              note="Exclusive data — this graded machine-pick dataset is not available from any other provider. No sport prefix. Cross-sport endpoint. Filter by ?league=NBA."
              params={[
                { name: "limit", type: "integer", description: "1–200, default 50" },
                { name: "offset", type: "integer", description: "Pagination offset, default 0" },
                { name: "league", type: "string", description: "Filter by league slug e.g. NBA, EPL" },
              ]}
              requestCode={TRACKRECORD_REQUEST}
              responseCode={TRACKRECORD_RESPONSE}
              endpointKey="track-record"
            />
          </div>
        </section>

        {/* Value Bets Explainer — compact callout */}
        <div className="border border-border rounded-md p-4 bg-muted/20 -mt-8">
          <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-3">How edge is calculated</p>
          <div className="flex flex-wrap gap-6 items-start">
            <div className="space-y-1 font-mono text-sm">
              <p className="text-foreground">edge = model_prob − implied_prob</p>
              <p className="text-muted-foreground text-xs">implied_prob = 1 / decimal_odds (after vig)</p>
            </div>
            <div className="flex gap-2 flex-wrap text-xs">
              {[
                { label: "HIGH", range: ">7%" },
                { label: "MEDIUM", range: "4–7%" },
                { label: "LOW", range: "<4%" },
              ].map(c => (
                <div key={c.label} className="flex items-center gap-1.5 bg-muted rounded-md px-2 py-1">
                  <span className="font-mono font-semibold text-foreground">{c.label}</span>
                  <span className="text-muted-foreground">{c.range}</span>
                </div>
              ))}
            </div>
            <div className="text-xs font-mono text-muted-foreground">
              <span className="text-foreground">e.g.</span> Model 61.4% · Market 53.5% → <span className="text-foreground">+7.9% HIGH</span>
            </div>
          </div>
        </div>

        {/* Trading Bot */}
        <section id="trading-bot" data-testid="section-trading-bot" className="border-y py-8">
          <h2 className="font-mono text-xl font-semibold mb-2">Building a Trading Bot</h2>
          <p className="text-sm text-muted-foreground mb-6 max-w-2xl">
            The <span className="font-mono text-foreground">/signals</span> endpoint consolidates every piece of intelligence into one response per game — pick, edge, Kelly stake size, ATS trend, and timing. Built for bots that poll on a schedule and act without human review.
          </p>
          <div className="border border-border rounded-md divide-y divide-border mb-6">
            {[
              { label: "signal_strength", desc: "0–100 composite. Filter ≥ 70 for high-conviction picks." },
              { label: "kelly_fraction", desc: "Multiply by bankroll → suggested stake. Capped at 25%." },
              { label: "minutes_to_start", desc: "Skip < 5 min or prioritise early markets." },
            ].map(f => (
              <div key={f.label} className="flex items-baseline gap-3 px-4 py-2.5">
                <span className="font-mono text-xs text-foreground shrink-0">{f.label}</span>
                <span className="text-xs text-muted-foreground">{f.desc}</span>
              </div>
            ))}
          </div>
          <Tabs defaultValue="bot-js">
            <TabsList className="mb-3">
              <TabsTrigger value="bot-js" className="font-mono text-xs">JavaScript</TabsTrigger>
            </TabsList>
            <TabsContent value="bot-js" className="mt-0">
              <CodeBlock code={BOT_EXAMPLE_JS} language="javascript" />
            </TabsContent>
          </Tabs>
          <div className="mt-4 border-t pt-4">
            <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-3">Rate limit headers on every response</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              {[
                { header: "X-RateLimit-Limit", desc: "Max requests per hour for your tier" },
                { header: "X-RateLimit-Remaining", desc: "Requests remaining in current window" },
                { header: "X-RateLimit-Reset", desc: "Unix epoch seconds when the current hour window resets" },
              ].map(h => (
                <div key={h.header} className="bg-muted/40 rounded-md p-3">
                  <p className="font-mono text-xs text-foreground mb-1">{h.header}</p>
                  <p className="text-xs text-muted-foreground">{h.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <PricingSection scrollTo={scrollTo} />

        {/* Authentication */}
        <section id="auth">
          <div className="border-t pt-10">
            <h2 className="font-mono text-xl font-semibold mb-1">Authentication</h2>
            <p className="text-sm text-muted-foreground mb-4">
              Every request must include an{" "}
              <span className="font-mono text-foreground">x-api-key</span> header.
              Sign up and generate a personal key from your account API Keys page — the Free tier (100 req/hr) is available immediately.
            </p>
            <div className="bg-muted/30 border border-border rounded-md px-4 py-3 mb-4 flex flex-col gap-2">
              <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Get your API key</p>
              <p className="text-xs text-muted-foreground">
                Personal keys are issued from your account. Each key tracks its own usage and rate limit, so your traffic is never affected by other developers.
              </p>
              <Link href="/my-api" data-testid="link-create-api-key">
                <Button size="sm" variant="default" className="w-fit">
                  Create your API key
                  <ChevronRight className="ml-1 h-3 w-3" />
                </Button>
              </Link>
            </div>
            <CodeBlock code={AUTH_CODE} language="bash" className="mb-6 max-w-sm" />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 pr-4 font-mono text-xs text-muted-foreground uppercase tracking-wide">
                      Status
                    </th>
                    <th className="text-left py-2 pr-4 font-mono text-xs text-muted-foreground uppercase tracking-wide">
                      Code
                    </th>
                    <th className="text-left py-2 font-mono text-xs text-muted-foreground uppercase tracking-wide">
                      Meaning
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {ERROR_CODES.map(e => (
                    <tr key={e.code}>
                      <td className="py-2.5 pr-4 font-mono text-sm">{e.status}</td>
                      <td className="py-2.5 pr-4 font-mono text-sm text-muted-foreground">
                        {e.code}
                      </td>
                      <td className="py-2.5 text-muted-foreground">{e.meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Active Sports */}
        <section id="roadmap" data-testid="section-roadmap">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="font-mono text-xl font-semibold mb-1">Active Sports</h2>
              <p className="text-sm text-muted-foreground">
                All 7 leagues are live and fully covered — same endpoints, same auth, swap the slug.
              </p>
            </div>
            <div className="flex items-center gap-2 bg-green-500/10 border border-green-500/20 rounded-md px-3 py-1.5">
              <span className="h-2 w-2 rounded-full bg-green-500 shrink-0 animate-pulse" />
              <span className="text-xs font-mono text-green-400 font-semibold">7 / 7 live</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-8">
            {SPORTS.map(sport => (
              <div
                key={sport.slug}
                className={`border rounded-md p-4 ${sport.color}`}
                data-testid={`card-sport-${sport.slug}`}
              >
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className={`h-2 w-2 rounded-full shrink-0 ${sport.dot}`} />
                      <span className="font-mono font-bold text-sm">{sport.name}</span>
                      <Badge variant="outline" className="font-mono text-[9px] uppercase px-1.5 py-0 border-current opacity-60">
                        live
                      </Badge>
                    </div>
                    <p className="text-xs opacity-70 pl-4">{sport.fullName} · {sport.region}</p>
                  </div>
                  <code className="text-[10px] font-mono opacity-50 bg-background/30 rounded px-1.5 py-0.5 shrink-0">
                    /v1/{sport.slug}/…
                  </code>
                </div>
                <div className="flex flex-wrap gap-1">
                  {sport.endpoints.map(ep => (
                    <span
                      key={ep}
                      className="text-[9px] font-mono bg-background/25 rounded px-1.5 py-0.5 opacity-80"
                    >
                      {ep}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="border border-border rounded-md p-4 bg-muted/20">
            <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-3">Endpoint coverage — all 7 sports</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
              {[
                { ep: "teams", tier: "Free", desc: "Team list — name, abbreviation, league" },
                { ep: "players", tier: "Free", desc: "Full roster with availability status" },
                { ep: "schedule", tier: "Free", desc: "Upcoming + completed scores (48h)" },
                { ep: "probabilities", tier: "Free", desc: "Win prob, spread & over/under projections" },
                { ep: "patterns", tier: "Free", desc: "ATS trends, rest splits, strength splits" },
                { ep: "historical", tier: "Free", desc: "Past predictions and graded results" },
                { ep: "player-stats", tier: "Data", desc: "Per-game boxscores — pts, reb, ast, splits" },
                { ep: "injuries", tier: "Data", desc: "Full availability — ACTIVE + injured players" },
                { ep: "signals", tier: "Pro", desc: "Pick, edge %, Kelly fraction, signal strength" },
                { ep: "player-props", tier: "Pro", desc: "OVER/UNDER props with confidence score" },
                { ep: "value-bets", tier: "Pro", desc: "POST your odds → get edge % back" },
                { ep: "track-record", tier: "Pro", desc: "Full WIN/LOSS/PENDING prediction history" },
              ].map(({ ep, tier, desc }) => (
                <div key={ep} className="flex items-start gap-2">
                  <Badge
                    variant={tier === "Pro" ? "default" : tier === "Data" ? "outline" : "secondary"}
                    className="font-mono text-[9px] uppercase shrink-0 mt-0.5"
                  >
                    {tier}
                  </Badge>
                  <div>
                    <span className="font-mono text-xs text-foreground">{ep}</span>
                    <span className="text-xs text-muted-foreground"> — {desc}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Footer CTA */}
      <div className="bg-muted border-t mt-8">
        <div className="max-w-5xl mx-auto px-4 py-10 text-center">
          <p className="font-mono text-xl font-semibold mb-2">
            7 sports. One integration.
          </p>
          <p className="text-muted-foreground text-sm">
            Swap the sport slug. All signal endpoints share the same auth and URL pattern.
          </p>
        </div>
      </div>
    </div>
  );
}
