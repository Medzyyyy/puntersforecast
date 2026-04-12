import { useState } from "react";
import { Check, Copy, ChevronRight, Loader2 } from "lucide-react";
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

const QUICKSTART_CURL = `curl https://puntersforecast.com/v1/nba/probabilities \\
  -H "x-api-key: FREE_KEY"`;

const QUICKSTART_JS = `const res = await fetch('https://puntersforecast.com/v1/nba/probabilities', {
  headers: { 'x-api-key': 'FREE_KEY' }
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
      "data_endpoints": [
        "/v1/nba/teams",
        "/v1/nba/schedule",
        "/v1/nba/live-scores",
        "/v1/nba/player-stats",
        "/v1/nba/injuries"
      ],
      "signal_endpoints": [
        "/v1/nba/probabilities",
        "/v1/nba/patterns",
        "/v1/nba/historical",
        "/v1/nba/value-bets",
        "/v1/nba/player-props",
        "/v1/nba/signals"
      ]
    }
  ],
  "tiers": {
    "free": { "requests_per_hour": 20, "endpoints": ["teams","schedule","live-scores","player-stats","probabilities","patterns","historical"] },
    "pro": { "requests_per_hour": 500, "endpoints": ["teams","schedule","live-scores","player-stats","injuries","probabilities","patterns","historical","value-bets","player-props","signals"] }
  },
  "timestamp": "2026-04-10T18:00:00Z"
}`;

const PROBS_REQUEST = `GET /v1/nba/probabilities
x-api-key: FREE_KEY`;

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
x-api-key: FREE_KEY`;

const PATTERNS_RESPONSE = `[
  {
    "game": "Los Angeles Lakers vs Golden State Warriors",
    "home_team": "Los Angeles Lakers",
    "away_team": "Golden State Warriors",
    "commence_time": "2026-04-10T23:00:00Z",
    "home_team_patterns": {
      "ats_record": { "wins": 28, "losses": 19, "pushes": 1, "win_pct": 0.596 },
      "last_10_results": ["W","W","L","W","W","L","W","W","L","W"],
      "last_10_scored": [118,104,99,121,115,108,122,109,97,119],
      "score_pattern_confidence": 74,
      "rest_splits": { "one_day": 108.3, "two_three_day": 115.1, "four_plus": 118.7 },
      "elo_splits": { "vs_elite": 109.2, "vs_strong": 114.8, "vs_average": 118.4, "vs_weak": 122.1 },
      "injury_splits": { "full_roster": 117.3, "key_player_out": 105.8 }
    },
    "away_team_patterns": { "..." : "..." },
    "model_source": "v1.7"
  }
]`;

const PLAYERPROPS_REQUEST = `GET /v1/nba/player-props
x-api-key: PRO_KEY`;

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
        "rationale": "Averaging +18% at home vs elite defenses in last 8 games"
      },
      {
        "player_name": "Stephen Curry",
        "market": "threes",
        "line": 4.5,
        "pick": "UNDER",
        "confidence": 67,
        "recent_avg": 3.9,
        "rationale": "Back-to-back decline — averaging 3.4 threes on 1-day rest"
      }
    ]
  }
]`;

const VALUEBETS_POST_REQUEST = `POST /v1/nba/value-bets
x-api-key: PRO_KEY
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
x-api-key: FREE_KEY`;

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
x-api-key: PRO_KEY`;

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
x-api-key: PRO_KEY`;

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
x-api-key: PRO_KEY`;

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

const BOT_EXAMPLE_JS = `// Trading Bot — PuntersForecast API
// Poll /signals every 15 min, filter high-confidence picks,
// size stakes with Kelly Criterion

const API_KEY = 'YOUR_PRO_KEY';
const SPORT   = 'nba';
const MIN_SIGNAL_STRENGTH = 70;
const BANKROLL = 1000;  // USD

async function pollSignals() {
  const res = await fetch(
    \`https://puntersforecast.com/v1/\${SPORT}/signals\`,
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

const AUTH_CODE = `x-api-key: YOUR_API_KEY`;

// ── Data API samples ──────────────────────────────────────────────────────────

const TEAMS_REQUEST = `# All 7 sports — same structure, swap the slug

GET /v1/nba/teams   x-api-key: FREE_KEY   // NBA Basketball
GET /v1/nfl/teams   x-api-key: FREE_KEY   // NFL American Football
GET /v1/epl/teams   x-api-key: FREE_KEY   // EPL Soccer
GET /v1/afl/teams   x-api-key: FREE_KEY   // AFL Australian Rules
GET /v1/nrl/teams   x-api-key: FREE_KEY   // NRL Rugby League
GET /v1/nhl/teams   x-api-key: FREE_KEY   // NHL Ice Hockey
GET /v1/mlb/teams   x-api-key: FREE_KEY   // MLB Baseball`;

const TEAMS_RESPONSE = `{
  "sport": "nrl",
  "count": 16,
  "teams": [
    {
      "team_id": "7e68718a-5bbb-4c90-8215-7180dcd70816",
      "external_id": "31",
      "name": "North Queensland Cowboys",
      "abbreviation": "NQC",
      "short_code": "Cowboys",
      "logo_url": "https://a.espncdn.com/i/teamlogos/nrl/500/nqc.png"
    },
    {
      "team_id": "daa48049-9164-47a1-a6f0-38cf35a87240",
      "external_id": "27",
      "name": "Canterbury-Bankstown Bulldogs",
      "abbreviation": "CBY",
      "short_code": "Bulldogs",
      "logo_url": "https://a.espncdn.com/i/teamlogos/nrl/500/cby.png"
    }
  ],
  "generated_at": "2026-04-12T15:00:00Z"
}`;

const SCHEDULE_REQUEST = `# All 7 sports — same structure, swap the slug

GET /v1/nba/schedule?limit=5   x-api-key: FREE_KEY   // NBA
GET /v1/nfl/schedule?limit=5   x-api-key: FREE_KEY   // NFL
GET /v1/epl/schedule?limit=5   x-api-key: FREE_KEY   // EPL
GET /v1/afl/schedule?limit=5   x-api-key: FREE_KEY   // AFL
GET /v1/nrl/schedule?limit=5   x-api-key: FREE_KEY   // NRL
GET /v1/nhl/schedule?limit=5   x-api-key: FREE_KEY   // NHL
GET /v1/mlb/schedule?limit=5   x-api-key: FREE_KEY   // MLB

# With date filter:
GET /v1/afl/schedule?date=2026-04-13&limit=5   x-api-key: FREE_KEY`;

const SCHEDULE_RESPONSE = `{
  "sport": "afl",
  "count": 5,
  "schedule": [
    {
      "match_id": "abc123",
      "game": "Melbourne vs Collingwood",
      "home_team": "Melbourne",
      "away_team": "Collingwood",
      "home_team_id": "3f1a...",
      "away_team_id": "9b2c...",
      "start_time": "2026-04-13T09:30:00.000Z",
      "venue": "MCG",
      "status": "SCHEDULED"
    }
  ],
  "generated_at": "2026-04-12T15:00:00Z"
}`;

const LIVESCORES_REQUEST = `# All 7 sports — same structure, swap the slug

GET /v1/nba/live-scores   x-api-key: FREE_KEY   // NBA
GET /v1/nfl/live-scores   x-api-key: FREE_KEY   // NFL
GET /v1/epl/live-scores   x-api-key: FREE_KEY   // EPL
GET /v1/afl/live-scores   x-api-key: FREE_KEY   // AFL
GET /v1/nrl/live-scores   x-api-key: FREE_KEY   // NRL
GET /v1/nhl/live-scores   x-api-key: FREE_KEY   // NHL
GET /v1/mlb/live-scores   x-api-key: FREE_KEY   // MLB`;

const LIVESCORES_RESPONSE = `{
  "sport": "nba",
  "count": 3,
  "live_scores": [
    {
      "match_id": "def456",
      "game": "Los Angeles Lakers vs Golden State Warriors",
      "home_team": "Los Angeles Lakers",
      "away_team": "Golden State Warriors",
      "home_team_id": "lal-id",
      "away_team_id": "gsw-id",
      "score_home": 87,
      "score_away": 82,
      "clock": "3:42 Q3",
      "status": "IN_PROGRESS",
      "start_time": "2026-04-12T19:30:00.000Z",
      "is_final": false
    },
    {
      "match_id": "ghi789",
      "game": "Milwaukee Bucks vs Cleveland Cavaliers",
      "home_team": "Milwaukee Bucks",
      "away_team": "Cleveland Cavaliers",
      "score_home": 118,
      "score_away": 104,
      "clock": null,
      "status": "FINAL",
      "start_time": "2026-04-12T17:00:00.000Z",
      "is_final": true
    }
  ],
  "generated_at": "2026-04-12T15:00:00Z"
}`;

const PLAYERSTATS_REQUEST = `# Fields vary by sport — see sport-specific reference below

GET /v1/nba/player-stats?limit=3   x-api-key: FREE_KEY   // pts/reb/ast/stl/blk/fg/3p/ft/+−
GET /v1/epl/player-stats?limit=3   x-api-key: FREE_KEY   // goals/assists/shots/passes/tackles/cards
GET /v1/nhl/player-stats?limit=3   x-api-key: FREE_KEY   // goals/assists/shots/saves/+−
GET /v1/afl/player-stats?limit=3   x-api-key: FREE_KEY   // goals/behinds/disposals/tackles
GET /v1/nrl/player-stats?limit=3   x-api-key: FREE_KEY   // tries/try_assists/tackles/passes/points
GET /v1/nfl/player-stats?limit=3   x-api-key: FREE_KEY   // points/touchdowns/passing_yards/rushing_yards/receiving_yards/tackles/sacks/interceptions
GET /v1/mlb/player-stats?limit=3   x-api-key: FREE_KEY   // hits/home_runs/rbi/at_bats/walks/strikeouts/innings_pitched/earned_runs/saves

# Filter examples:
GET /v1/nba/player-stats?date=2026-04-10   x-api-key: FREE_KEY
GET /v1/nrl/player-stats?teamId=<UUID>     x-api-key: FREE_KEY`;

const PLAYERSTATS_RESPONSE = `{
  "sport": "nrl",
  "count": 3,
  "player_stats": [
    {
      "player_name": "Tom Dearden",
      "player_id": null,
      "team": "North Queensland Cowboys",
      "team_id": "7e68718a-...",
      "match_id": "fd530ab5-...",
      "date": "2026-04-07",
      "minutes": "80",
      "is_starter": true,
      "position": "HB",
      "tries": 0,
      "try_assists": 2,
      "tackles": 31,
      "passes": 52,
      "points": 0
    },
    {
      "player_name": "Jake Clifford",
      "team": "North Queensland Cowboys",
      "date": "2026-04-07",
      "tries": 1,
      "try_assists": 3,
      "tackles": 27,
      "passes": 61,
      "points": 4
    }
  ],
  "generated_at": "2026-04-12T15:00:00Z"
}`;

// Per-sport player-stats sample responses
const PLAYERSTATS_NBA = `GET /v1/nba/player-stats?limit=1
x-api-key: FREE_KEY

// Response — NBA: pts/reb/ast/stl/blk/turnovers/fouls/fg/3p/ft/+−
{
  "player_name": "LeBron James",
  "team": "Los Angeles Lakers",
  "date": "2026-04-10",
  "minutes": "35",
  "is_starter": true,
  "position": "SF",
  "points": 27,
  "rebounds": 8,
  "assists": 9,
  "steals": 1,
  "blocks": 1,
  "turnovers": 3,
  "fouls": 2,
  "field_goals_made": 11,
  "field_goals_attempted": 19,
  "three_pointers_made": 3,
  "three_pointers_attempted": 6,
  "free_throws_made": 2,
  "free_throws_attempted": 2,
  "plus_minus": 12
}`;

const PLAYERSTATS_EPL = `GET /v1/epl/player-stats?limit=1
x-api-key: FREE_KEY

// Response — EPL: goals/assists/shots/shots_on_target/passes/tackles/cards/saves
{
  "player_name": "Mohamed Salah",
  "team": "Liverpool",
  "date": "2026-04-12",
  "minutes": "90",
  "is_starter": true,
  "position": "RW",
  "goals": 2,
  "assists": 1,
  "shots": 5,
  "shots_on_target": 3,
  "passes": 42,
  "passes_completed": 37,
  "tackles": 1,
  "interceptions": 0,
  "yellow_cards": 0,
  "red_cards": 0,
  "saves": null
}`;

const PLAYERSTATS_NHL = `GET /v1/nhl/player-stats?limit=1
x-api-key: FREE_KEY

// Response — NHL: goals/assists/shots/saves/+−
{
  "player_name": "Nathan MacKinnon",
  "team": "Colorado Avalanche",
  "date": "2026-04-09",
  "minutes": "21",
  "is_starter": true,
  "position": "C",
  "goals": 1,
  "assists": 2,
  "shots": 4,
  "saves": null,
  "plus_minus": 3
}`;

const PLAYERSTATS_AFL = `GET /v1/afl/player-stats?limit=1
x-api-key: FREE_KEY

// Response — AFL: goals/behinds/disposals/kicks/handballs/marks/tackles/clearances
{
  "player_name": "Clayton Oliver",
  "team": "Melbourne",
  "date": "2026-04-13",
  "minutes": "120",
  "is_starter": true,
  "position": "MID",
  "goals": 1,
  "behinds": 0,
  "disposals": 38,
  "kicks": 22,
  "handballs": 16,
  "marks": 5,
  "tackles": 7,
  "clearances": 9
}`;

const PLAYERSTATS_NFL = `GET /v1/nfl/player-stats?limit=1
x-api-key: FREE_KEY

// Response — NFL: points/touchdowns/passing_yards/rushing_yards/receiving_yards/tackles/sacks/interceptions
{
  "player_name": "Patrick Mahomes",
  "team": "Kansas City Chiefs",
  "date": "2026-02-09",
  "minutes": "60",
  "is_starter": true,
  "position": "QB",
  "points": 21,
  "touchdowns": 3,
  "passing_yards": 328,
  "completions": 22,
  "rushing_yards": 14,
  "receiving_yards": null,
  "tackles": 0,
  "sacks": null,
  "interceptions": 1,
  "forced_fumbles": 0,
  "plus_minus": null
}`;

const PLAYERSTATS_MLB = `GET /v1/mlb/player-stats?limit=1
x-api-key: FREE_KEY

// Response — MLB: batting (hits/home_runs/rbi/at_bats/walks) + pitching (strikeouts/innings_pitched/earned_runs/saves)
{
  "player_name": "Freddie Freeman",
  "team": "Los Angeles Dodgers",
  "date": "2026-04-11",
  "minutes": null,
  "is_starter": true,
  "position": "1B",
  "hits": 2,
  "home_runs": 1,
  "rbi": 3,
  "at_bats": 4,
  "walks": 1,
  "strikeouts": 1,
  "innings_pitched": null,
  "earned_runs": null,
  "saves": null,
  "plus_minus": null
}`;

const INJURIES_REQUEST = `# All 7 sports — same structure, swap the slug (PRO key required)

GET /v1/nba/injuries   x-api-key: PRO_KEY   // NBA player availability
GET /v1/nfl/injuries   x-api-key: PRO_KEY   // NFL injury reports
GET /v1/epl/injuries   x-api-key: PRO_KEY   // EPL fitness status
GET /v1/afl/injuries   x-api-key: PRO_KEY   // AFL availability
GET /v1/nrl/injuries   x-api-key: PRO_KEY   // NRL injuries
GET /v1/nhl/injuries   x-api-key: PRO_KEY   // NHL injury reports
GET /v1/mlb/injuries   x-api-key: PRO_KEY   // MLB IL status

# Include active players too:
GET /v1/nfl/injuries?all=true   x-api-key: PRO_KEY`;

const INJURIES_RESPONSE = `{
  "sport": "nfl",
  "count": 12,
  "injuries": [
    {
      "player_name": "Patrick Mahomes",
      "team": "Kansas City Chiefs",
      "team_id": "kc-id",
      "position": "QB",
      "status": "QUESTIONABLE",
      "injury_description": "Ankle — limited in practice Wed/Thu, full Fri",
      "game_date": "2026-04-13",
      "projected_minutes": 55,
      "impact_rating": 10
    },
    {
      "player_name": "Jared Verse",
      "team": "Los Angeles Rams",
      "team_id": "lar-id",
      "position": "DE",
      "status": "OUT",
      "injury_description": "Hamstring — ruled out",
      "game_date": "2026-04-13",
      "projected_minutes": 0,
      "impact_rating": 7
    }
  ],
  "note": "Non-ACTIVE players only. Pass ?all=true for full roster availability.",
  "generated_at": "2026-04-12T15:00:00Z"
}`;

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
    endpoints: ["teams", "schedule", "live-scores", "player-stats", "injuries", "probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
  {
    name: "EPL",
    slug: "epl",
    live: true,
    fullName: "English Premier League",
    region: "England",
    color: "bg-purple-500/15 text-purple-400 border-purple-500/30",
    dot: "bg-purple-400",
    endpoints: ["teams", "schedule", "live-scores", "player-stats", "injuries", "probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
  {
    name: "NFL",
    slug: "nfl",
    live: true,
    fullName: "NFL American Football",
    region: "North America",
    color: "bg-green-500/15 text-green-400 border-green-500/30",
    dot: "bg-green-400",
    endpoints: ["teams", "schedule", "live-scores", "player-stats", "injuries", "probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
  {
    name: "AFL",
    slug: "afl",
    live: true,
    fullName: "AFL Australian Rules",
    region: "Australia",
    color: "bg-yellow-500/15 text-yellow-400 border-yellow-500/30",
    dot: "bg-yellow-400",
    endpoints: ["teams", "schedule", "live-scores", "player-stats", "injuries", "probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
  {
    name: "MLB",
    slug: "mlb",
    live: true,
    fullName: "MLB Baseball",
    region: "North America",
    color: "bg-red-500/15 text-red-400 border-red-500/30",
    dot: "bg-red-400",
    endpoints: ["teams", "schedule", "live-scores", "player-stats", "injuries", "probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
  {
    name: "NHL",
    slug: "nhl",
    live: true,
    fullName: "NHL Ice Hockey",
    region: "North America",
    color: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30",
    dot: "bg-cyan-400",
    endpoints: ["teams", "schedule", "live-scores", "player-stats", "injuries", "probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
  {
    name: "NRL",
    slug: "nrl",
    live: true,
    fullName: "NRL Rugby League",
    region: "Australia & NZ",
    color: "bg-orange-500/15 text-orange-400 border-orange-500/30",
    dot: "bg-orange-400",
    endpoints: ["teams", "schedule", "live-scores", "player-stats", "injuries", "probabilities", "patterns", "player-props", "value-bets", "signals", "historical"],
  },
];

const ERROR_CODES = [
  { status: "401", code: "MISSING_KEY", meaning: "No API key provided" },
  { status: "403", code: "INVALID_KEY", meaning: "Key not recognised" },
  { status: "403", code: "FORBIDDEN_TIER", meaning: "Endpoint requires Pro" },
  { status: "429", code: "RATE_LIMITED", meaning: "Too many requests" },
  { status: "404", code: "SPORT_NOT_FOUND", meaning: "Sport slug not recognised (check /v1/status for the 7 active slugs)" },
];

interface EndpointCardProps {
  method: string;
  path: string;
  description: string;
  tier: "PUBLIC" | "FREE + PRO" | "PRO ONLY";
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

function SportStatsSample({
  sport,
  color,
  fields,
  sample,
}: {
  sport: string;
  color: string;
  fields: string[];
  sample: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border rounded-md overflow-hidden">
      <button
        type="button"
        className="w-full flex items-center justify-between px-4 py-3 hover-elevate active-elevate-2 text-left"
        onClick={() => setOpen(o => !o)}
        data-testid={`toggle-sport-stats-${sport.toLowerCase()}`}
      >
        <div className="flex items-center gap-2">
          <span className={`font-mono text-xs px-2 py-0.5 rounded-md ${color}`}>{sport}</span>
          <span className="text-xs text-muted-foreground font-mono">{fields.join(" · ")}</span>
        </div>
        <ChevronRight className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <div className="border-t">
          <pre className="bg-zinc-950 text-zinc-300 text-xs font-mono p-4 overflow-x-auto whitespace-pre-wrap leading-relaxed">
            {sample}
          </pre>
        </div>
      )}
    </div>
  );
}

const SPORT_OPTIONS = [
  { slug: 'nba', label: 'NBA', color: 'bg-blue-500/20 text-blue-400 border-blue-500/40' },
  { slug: 'epl', label: 'EPL', color: 'bg-purple-500/20 text-purple-400 border-purple-500/40' },
  { slug: 'nfl', label: 'NFL', color: 'bg-green-500/20 text-green-400 border-green-500/40' },
  { slug: 'afl', label: 'AFL', color: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/40' },
  { slug: 'mlb', label: 'MLB', color: 'bg-red-500/20 text-red-400 border-red-500/40' },
  { slug: 'nhl', label: 'NHL', color: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40' },
  { slug: 'nrl', label: 'NRL', color: 'bg-orange-500/20 text-orange-400 border-orange-500/40' },
];


const PRO_FEATURES = [
  "Everything in Free",
  "Injury & availability reports",
  "Signals — pick, edge %, Kelly fraction, ATS trend",
  "Player prop intelligence — OVER/UNDER with confidence",
  "Value-bet edges — POST your odds, get edge %",
  "Confidence ratings (HIGH / MEDIUM / LOW)",
  "500 requests / hour",
];

// Derive tier label/price purely from selection count
function tierFromCount(count: number): { name: string; price: number } {
  if (count <= 1) return { name: 'Starter', price: 19 };
  if (count <= 3) return { name: 'Growth', price: 39 };
  return { name: 'Pro', price: 59 };
}

function PricingSection({ scrollTo }: { scrollTo: (id: string) => void }) {
  const { isAuthenticated } = useAuth();
  const { showLoginModal } = useAuthModal();
  const { toast } = useToast();
  // Start with no sport selected so nothing is pre-assumed
  const [selected, setSelected] = useState<Set<string>>(new Set<string>());
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  function toggle(slug: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(slug)) { next.delete(slug); } else { next.add(slug); }
      return next;
    });
  }

  const selectedArr = [...selected];
  const count = selectedArr.length;
  const tier = tierFromCount(count);
  // Button enabled only when authenticated AND >=1 sport selected per spec
  const upgradeEnabled = isAuthenticated && count >= 1;

  async function handleUpgrade() {
    if (!isAuthenticated) {
      showLoginModal();
      return;
    }
    if (count === 0) return;
    setIsCheckingOut(true);
    try {
      // Always send exactly the user's current selection — no auto-fill or override
      const res = await apiRequest('POST', '/api/developer/checkout', { sports: selectedArr });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error(data.error ?? 'Checkout failed');
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Could not start checkout';
      toast({ title: 'Upgrade failed', description: message, variant: 'destructive' });
    } finally {
      setIsCheckingOut(false);
    }
  }

  return (
    <section id="pricing" data-testid="section-pricing">
      <h2 className="font-mono text-xl font-semibold mb-1">Pricing</h2>
      <p className="text-sm text-muted-foreground mb-6">
        Pay only for the sports you need. All paid plans include the full Pro feature set.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Free card */}
        <Card>
          <CardHeader className="pb-3">
            <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Free</p>
            <p className="font-mono text-3xl font-bold">$0</p>
            <p className="text-xs text-muted-foreground">/ month · all 7 sports</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <p className="text-xs font-mono text-muted-foreground mb-2">Demo key</p>
              <CopyKeyButton value="FREE_KEY" testId="button-copy-free-key" />
            </div>
            <ul className="space-y-1.5 text-xs">
              {[
                "Teams, schedules & live scores",
                "Player boxscores — all 7 sports",
                "Score projections (spread, O/U, win prob)",
                "Team betting patterns",
                "Historical results",
                "20 req / hour",
              ].map(f => (
                <li key={f} className="flex items-start gap-2">
                  <Check className="h-3 w-3 text-muted-foreground shrink-0 mt-0.5" />
                  <span className="text-muted-foreground">{f}</span>
                </li>
              ))}
            </ul>
            <Button variant="outline" className="w-full" onClick={() => scrollTo("data-api")}>
              Start Free
            </Button>
          </CardContent>
        </Card>

        {/* Starter reference card */}
        <Card className="opacity-90">
          <CardHeader className="pb-3">
            <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Starter</p>
            <p className="font-mono text-3xl font-bold" data-testid="text-starter-price">$19</p>
            <p className="text-xs text-muted-foreground">/ month · 1 sport</p>
          </CardHeader>
          <CardContent className="space-y-1.5">
            <ul className="space-y-1.5 text-xs">
              {PRO_FEATURES.map(f => (
                <li key={f} className="flex items-start gap-2">
                  <Check className="h-3 w-3 text-muted-foreground shrink-0 mt-0.5" />
                  <span className="text-muted-foreground">{f}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        {/* Growth reference card */}
        <Card className="opacity-90">
          <CardHeader className="pb-3">
            <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Growth</p>
            <p className="font-mono text-3xl font-bold" data-testid="text-growth-price">$39</p>
            <p className="text-xs text-muted-foreground">/ month · up to 3 sports</p>
          </CardHeader>
          <CardContent className="space-y-1.5">
            <ul className="space-y-1.5 text-xs">
              {PRO_FEATURES.map(f => (
                <li key={f} className="flex items-start gap-2">
                  <Check className="h-3 w-3 text-muted-foreground shrink-0 mt-0.5" />
                  <span className="text-muted-foreground">{f}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      {/* Pro full-width reference card */}
      <Card className="mt-4 opacity-90">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Pro</p>
              <p className="font-mono text-3xl font-bold" data-testid="text-pro-price">$59</p>
              <p className="text-xs text-muted-foreground">/ month · all 7 active sports</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SPORT_OPTIONS.map(s => (
                <Badge key={s.slug} variant="outline" className={`font-mono text-[9px] uppercase ${s.color}`}>
                  {s.label}
                </Badge>
              ))}
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* Interactive picker + dynamic upgrade CTA */}
      <div className="mt-6 p-4 border border-border rounded-md bg-muted/20 space-y-4">
        <div>
          <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-2">
            Pick your sports — price updates live
          </p>
          <div className="flex flex-wrap gap-2" data-testid="sport-picker">
            {SPORT_OPTIONS.map(s => {
              const active = selected.has(s.slug);
              return (
                <button
                  key={s.slug}
                  type="button"
                  onClick={() => toggle(s.slug)}
                  data-testid={`toggle-sport-${s.slug}`}
                  className={[
                    'rounded-md border px-3 py-1.5 text-xs font-mono font-semibold transition-opacity',
                    active ? s.color : 'bg-muted/40 text-muted-foreground border-border opacity-50',
                  ].join(' ')}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs text-muted-foreground" data-testid="text-sport-count">
              {count === 0
                ? 'Select at least 1 sport to continue'
                : `${count} sport${count === 1 ? '' : 's'} selected`}
            </p>
            {count > 0 && (
              <p className="font-mono font-bold text-lg mt-0.5" data-testid="text-live-price">
                {tier.name} — ${tier.price}/mo
              </p>
            )}
          </div>
          <Button
            disabled={!upgradeEnabled || isCheckingOut}
            data-testid="button-upgrade-pro"
            onClick={handleUpgrade}
          >
            {isCheckingOut
              ? <Loader2 className="h-4 w-4 animate-spin" />
              : count === 0
              ? 'Select a sport to upgrade'
              : isAuthenticated
              ? `Upgrade — ${tier.name} $${tier.price}/mo`
              : 'Sign in to upgrade'}
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">
          1 sport = $19/mo · 2–3 sports = $39/mo · 4–7 sports = $59/mo · billed monthly · cancel anytime
        </p>
      </div>
    </section>
  );
}

export default function Developer() {
  usePageMeta(
    "PuntersForecast Developer API — Raw Sports Data & Betting Signals",
    "Raw sports data and AI-driven betting signals for NBA, NFL, AFL, NRL, EPL, NHL, and MLB. Teams, schedules, live scores, player stats, injuries, and pattern-driven signal endpoints. Free and Pro tiers.",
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
          <p className="text-lg md:text-xl text-muted-foreground mb-6 max-w-2xl">
            Two product lines in one integration — the <strong className="text-foreground">Data API</strong> for raw teams, schedules, live scores, player stats and injuries, plus the <strong className="text-foreground">Signals API</strong> for validated patterns, value-bet edges and AI-generated picks across all 7 sports.
          </p>

          {/* Who is this for + what it provides */}
          <div className="bg-muted/40 border border-border rounded-md p-5 mb-8 max-w-2xl space-y-3">
            <p className="font-mono text-[10px] tracking-[0.25em] text-muted-foreground font-bold">WHO IS THIS FOR</p>
            <p className="text-sm text-muted-foreground leading-relaxed">
              The PuntersForecast API is built for <span className="text-foreground font-medium">developers, quants, and betting data platforms</span> who want to plug pre-built predictive intelligence directly into their own apps, models, or dashboards — without running their own sports models.
            </p>
            <p className="text-sm text-muted-foreground leading-relaxed">
              It is ideal for <span className="text-foreground font-medium">sports betting apps</span> that want validated team and player patterns, <span className="text-foreground font-medium">trading bots</span> that need pattern-driven projected lines, and <span className="text-foreground font-medium">research tools</span> tracking historical prediction accuracy across leagues.
            </p>
            <div className="border-t border-border pt-3">
              <p className="font-mono text-[10px] tracking-[0.25em] text-muted-foreground font-bold mb-2">WHAT THE API PROVIDES</p>
              <ul className="text-sm text-muted-foreground space-y-1">
                <li className="flex gap-2"><span className="text-foreground shrink-0">·</span> Pattern-driven score projections — projected home &amp; away scores, predicted spread, and O/U line generated from validated team scoring patterns</li>
                <li className="flex gap-2"><span className="text-foreground shrink-0">·</span> Team betting patterns — ATS records, rest-day splits, opponent-strength splits, and last-10 scoring trends validated against real results</li>
                <li className="flex gap-2"><span className="text-foreground shrink-0">·</span> Trading signals (Pro) — one call per game with pick, confidence, edge %, Kelly fraction, signal strength, ATS trend, and timing data for bots</li>
                <li className="flex gap-2"><span className="text-foreground shrink-0">·</span> Player prop intelligence (Pro) — validated OVER/UNDER projections per player, per game, with confidence and recent-form context</li>
                <li className="flex gap-2"><span className="text-foreground shrink-0">·</span> Value-bet edges (Pro) — POST your bookmaker's decimal odds; we return edge %, Kelly fraction, and line movement detection</li>
                <li className="flex gap-2"><span className="text-foreground shrink-0">·</span> Historical accuracy — back-test and calibrate against our full graded prediction record</li>
              </ul>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 mb-10">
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
          <div className="flex flex-wrap gap-3">
            <div className="flex items-center gap-2 bg-muted/60 rounded-full px-4 py-1.5 text-sm font-mono">
              <span className="h-2 w-2 rounded-full bg-green-500 shrink-0" />
              NBA Live
            </div>
            <div className="flex items-center gap-2 bg-muted/60 rounded-full px-4 py-1.5 text-sm font-mono">
              <span className="h-2 w-2 rounded-full bg-green-500 shrink-0" />
              7 Active Sports
            </div>
            <div className="flex items-center bg-muted/60 rounded-full px-4 py-1.5 text-sm font-mono text-muted-foreground">
              REST · JSON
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
                <span className="font-mono text-foreground">schedule</span>,{" "}
                <span className="font-mono text-foreground">live-scores</span>,{" "}
                <span className="font-mono text-foreground">player-stats</span>,{" "}
                <span className="font-mono text-foreground">injuries</span>{" "}(Pro),{" "}
                <span className="font-mono text-foreground">probabilities</span>,{" "}
                <span className="font-mono text-foreground">patterns</span>,{" "}
                <span className="font-mono text-foreground">player-props</span>,{" "}
                <span className="font-mono text-foreground">value-bets</span>,{" "}
                <span className="font-mono text-foreground">historical</span>,{" "}
                <span className="font-mono text-foreground">signals</span>{" "}(Pro)
              </p>
            </div>
            <div>
              <p className="font-mono text-sm font-semibold mb-1">Add a sport?</p>
              <p className="text-sm text-muted-foreground">
                We update our config. Your integration stays the same.
              </p>
            </div>
          </div>
        </section>

        {/* Data API Endpoints */}
        <section id="data-api" data-testid="section-data-api">
          <h2 className="font-mono text-xl font-semibold mb-1">Data API</h2>
          <p className="text-sm text-muted-foreground mb-2">
            Raw sports data across all 7 leagues — teams, schedules, live scores, player boxscores, and injury reports.
            Ideal for fantasy tools, model trainers, and analytics dashboards.
          </p>
          <div className="flex flex-wrap gap-1.5 mb-6">
            {[
              { label: "NBA", color: "bg-blue-500/15 text-blue-400" },
              { label: "EPL", color: "bg-purple-500/15 text-purple-400" },
              { label: "NFL", color: "bg-red-500/15 text-red-400" },
              { label: "AFL", color: "bg-amber-500/15 text-amber-400" },
              { label: "MLB", color: "bg-green-500/15 text-green-400" },
              { label: "NHL", color: "bg-cyan-500/15 text-cyan-400" },
              { label: "NRL", color: "bg-orange-500/15 text-orange-400" },
            ].map(s => (
              <span key={s.label} className={`font-mono text-xs px-2 py-0.5 rounded-md ${s.color}`}>
                {s.label}
              </span>
            ))}
          </div>
          <div className="space-y-4">
            <EndpointCard
              method="GET"
              path="/v1/{sport}/teams"
              description="Full team list for the sport — team_id (internal UUID), external_id (ESPN/sport-authority ID), name, abbreviation, short code, and logo URL. Use team_id to filter player-stats and injuries endpoints."
              tier="FREE + PRO"
              requestCode={TEAMS_REQUEST}
              responseCode={TEAMS_RESPONSE}
              endpointKey="teams"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/schedule"
              description="Upcoming scheduled matches with venue and kick-off time. Supports optional ?date=YYYY-MM-DD filter and ?limit= (max 100)."
              tier="FREE + PRO"
              params={[
                { name: "date", type: "string", description: "Filter by date YYYY-MM-DD (UTC). Omit for all upcoming." },
                { name: "limit", type: "integer", description: "1–100, default 20" },
              ]}
              requestCode={SCHEDULE_REQUEST}
              responseCode={SCHEDULE_RESPONSE}
              endpointKey="schedule"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/live-scores"
              description="Live and recently completed matches (last 48 hours) with current scores, clock, and status. Refreshes every minute via our live feed."
              tier="FREE + PRO"
              requestCode={LIVESCORES_REQUEST}
              responseCode={LIVESCORES_RESPONSE}
              endpointKey="live-scores"
            />
            <EndpointCard
              method="GET"
              path="/v1/{sport}/player-stats"
              description="Per-game player boxscores from completed matches. Fields are sport-specific: NBA returns pts/reb/ast/stl/blk/fg%; NRL returns tries/try_assists/tackles/passes/points; EPL returns goals/shots/passes/tackles/cards; AFL returns goals/behinds/disposals/tackles; NHL returns goals/assists/shots/saves/+−; NFL returns pts/passing_yards/tackles."
              tier="FREE + PRO"
              params={[
                { name: "matchId", type: "string", description: "Filter to a single match" },
                { name: "teamId", type: "string", description: "Filter to a single team (use ID from /teams)" },
                { name: "date", type: "string", description: "Filter by match date YYYY-MM-DD" },
                { name: "limit", type: "integer", description: "1–200, default 50" },
              ]}
              requestCode={PLAYERSTATS_REQUEST}
              responseCode={PLAYERSTATS_RESPONSE}
              endpointKey="player-stats"
            />
            {/* Per-sport player-stats field reference */}
            <Card data-testid="card-player-stats-sport-reference">
              <CardContent className="p-5">
                <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-4">Sport-specific response fields — Player Stats</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[
                    {
                      sport: "NBA",
                      color: "bg-blue-500/10 text-blue-400",
                      fields: ["points", "rebounds", "assists", "steals", "blocks", "turnovers", "fouls", "field_goals_made", "field_goals_attempted", "three_pointers_made", "three_pointers_attempted", "free_throws_made", "free_throws_attempted", "plus_minus"],
                      sample: PLAYERSTATS_NBA,
                    },
                    {
                      sport: "EPL",
                      color: "bg-purple-500/10 text-purple-400",
                      fields: ["goals", "assists", "shots", "shots_on_target", "passes", "passes_completed", "tackles", "interceptions", "yellow_cards", "red_cards", "saves"],
                      sample: PLAYERSTATS_EPL,
                    },
                    {
                      sport: "NHL",
                      color: "bg-cyan-500/10 text-cyan-400",
                      fields: ["goals", "assists", "shots", "saves", "plus_minus"],
                      sample: PLAYERSTATS_NHL,
                    },
                    {
                      sport: "AFL",
                      color: "bg-amber-500/10 text-amber-400",
                      fields: ["goals", "behinds", "disposals", "kicks", "handballs", "marks", "tackles", "clearances"],
                      sample: PLAYERSTATS_AFL,
                    },
                    {
                      sport: "NRL",
                      color: "bg-orange-500/10 text-orange-400",
                      fields: ["tries", "try_assists", "tackles", "passes", "points", "line_breaks", "errors"],
                      sample: PLAYERSTATS_RESPONSE,
                    },
                    {
                      sport: "NFL",
                      color: "bg-red-500/10 text-red-400",
                      fields: ["points", "touchdowns", "passing_yards", "completions", "rushing_yards", "receiving_yards", "tackles", "sacks", "interceptions", "forced_fumbles"],
                      sample: PLAYERSTATS_NFL,
                    },
                    {
                      sport: "MLB",
                      color: "bg-green-500/10 text-green-400",
                      fields: ["hits", "home_runs", "rbi", "at_bats", "walks", "strikeouts", "innings_pitched", "earned_runs", "saves"],
                      sample: PLAYERSTATS_MLB,
                    },
                  ].map(({ sport, color, fields, sample }) => (
                    <SportStatsSample key={sport} sport={sport} color={color} fields={fields} sample={sample} />
                  ))}
                </div>
              </CardContent>
            </Card>
            <EndpointCard
              method="GET"
              path="/v1/{sport}/injuries"
              description="Player injury and availability reports — status (ACTIVE / QUESTIONABLE / DOUBTFUL / OUT), injury description, projected minutes, and impact rating (1–10). By default returns only non-ACTIVE players (injured/questionable/doubtful/out). Pass ?all=true to include fully active players. The rarest data point for NFL and NHL where injury info is commercially licensed by most providers."
              tier="PRO ONLY"
              params={[
                { name: "all", type: "boolean", description: "Default false — returns non-ACTIVE players only (injured/doubtful/out). Pass ?all=true to include all players regardless of availability status." },
              ]}
              note="Pro tier only. Returns the most-recent availability record per player per team. NFL and NHL injury data is the highest-value endpoint — most commercial providers charge $200+/mo for equivalent coverage."
              requestCode={INJURIES_REQUEST}
              responseCode={INJURIES_RESPONSE}
              endpointKey="injuries"
            />
          </div>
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
              description="Pattern-driven score projections and win probabilities for today's games. Includes projected home/away scores, predicted spread, O/U line, confidence level, raw model win probabilities (raw_home_prob, raw_away_prob, raw_draw_prob), and key factors."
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
              description="Past prediction results with graded outcomes. Includes raw model win probabilities and Brier score contribution per result. Use for back-testing, model calibration, and accuracy tracking."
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
              path="/v1/{sport}/signals"
              description="Consolidated trading signal per game — one call returns pick, edge %, Kelly fraction, signal strength, ATS trend, top prop tip, and raw model win probabilities. Designed for automated betting systems."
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

        {/* Value Bets Explainer */}
        <section className="border-y py-8">
          <h2 className="font-mono text-xl font-semibold mb-6">How Value Bets Work</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div>
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-3">
                Formula
              </p>
              <div className="space-y-2 font-mono text-sm">
                <p className="text-foreground">
                  edge = model_probability − implied_probability
                </p>
                <p className="text-muted-foreground">
                  implied_probability = 1 / decimal_odds{" "}
                  <span className="text-xs">(after vig removal)</span>
                </p>
              </div>
              <div className="mt-4 space-y-1.5 text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs bg-muted px-2 py-0.5 rounded-md">HIGH</span>
                  <span className="text-muted-foreground">&gt;7% edge</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs bg-muted px-2 py-0.5 rounded-md">MEDIUM</span>
                  <span className="text-muted-foreground">4–7% edge</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs bg-muted px-2 py-0.5 rounded-md">LOW</span>
                  <span className="text-muted-foreground">&lt;4% edge</span>
                </div>
              </div>
            </div>
            <div>
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-3">
                Example
              </p>
              <CodeBlock
                code={`Model says:   61.4% Lakers win\nMarket says:  53.5% (odds 1.87 after vig)\nEdge:        +7.9% → HIGH confidence`}
                language="bash"
              />
            </div>
          </div>
        </section>

        {/* Trading Bot */}
        <section id="trading-bot" data-testid="section-trading-bot" className="border-y py-8">
          <h2 className="font-mono text-xl font-semibold mb-2">Building a Trading Bot</h2>
          <p className="text-sm text-muted-foreground mb-6 max-w-2xl">
            The <span className="font-mono text-foreground">/signals</span> endpoint consolidates every piece of intelligence into one response per game — pick, edge, Kelly stake size, ATS trend, and timing. Built for bots that poll on a schedule and act without human review.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            {[
              { label: "signal_strength", desc: "0–100 composite score (spread confidence + model prob + ATS win rate). Filter above 70 for high-conviction picks." },
              { label: "kelly_fraction", desc: "Pre-calculated Kelly stake input. Multiply by your bankroll to get a suggested stake size. Capped at 0.25 (25%)." },
              { label: "minutes_to_start", desc: "Time to game start in minutes. Use to skip games that start in under 5 min or to prioritise early markets." },
            ].map(f => (
              <div key={f.label} className="bg-muted/40 rounded-md p-4">
                <p className="font-mono text-sm font-semibold mb-1">{f.label}</p>
                <p className="text-sm text-muted-foreground">{f.desc}</p>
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
              All requests require an{" "}
              <span className="font-mono text-foreground">x-api-key</span> header.
            </p>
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
                { ep: "teams", tier: "Free", desc: "Rosters, standings, team metadata" },
                { ep: "schedule", tier: "Free", desc: "Fixtures, results, match metadata" },
                { ep: "live-scores", tier: "Free", desc: "In-game scores and period data" },
                { ep: "player-stats", tier: "Free", desc: "Boxscores, shot charts, advanced metrics" },
                { ep: "probabilities", tier: "Free", desc: "Win prob, spread & over/under projections" },
                { ep: "patterns", tier: "Free", desc: "ATS trends, rest splits, strength splits" },
                { ep: "historical", tier: "Free", desc: "Past predictions and graded results" },
                { ep: "injuries", tier: "Pro", desc: "Status, description, impact rating (1–10)" },
                { ep: "signals", tier: "Pro", desc: "Pick, edge %, Kelly fraction, signal strength" },
                { ep: "player-props", tier: "Pro", desc: "OVER/UNDER props with confidence score" },
                { ep: "value-bets", tier: "Pro", desc: "POST your odds → get edge % back" },
              ].map(({ ep, tier, desc }) => (
                <div key={ep} className="flex items-start gap-2">
                  <Badge
                    variant={tier === "Pro" ? "default" : "secondary"}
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
            7 sports. Two APIs. One integration.
          </p>
          <p className="text-muted-foreground text-sm">
            Swap the sport slug. Data API and Signals API share the same auth and URL pattern.
          </p>
        </div>
      </div>
    </div>
  );
}
