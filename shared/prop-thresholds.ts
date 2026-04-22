// Per-prop "no edge" thresholds (in stat units).
// Used by both the server-side prop selection engine (to abstain when the
// projection is too close to the bookmaker line) and the client-side
// PropBookLineEvaluator (to show PASS when the user's pasted line is inside
// the noise band).
// Stat keys mirror StatType in server/services/ml/player-prop-patterns.ts.

export const PROP_EDGE_THRESHOLDS: Record<string, number> = {
  // NBA
  points: 1.5,
  rebounds: 1.0,
  assists: 1.0,
  threes: 0.5,
  // Soccer / NHL / NRL / AFL / MLB shared
  goals: 0.5,
  shots: 1.0,
  // AFL touch volume + defensive
  disposals: 3.0,
  tackles: 1.5,
  // NFL passing-yards proxy column (high-magnitude)
  passes: 10.0,
  // NHL goals + assists
  hockeyPts: 0.5,
};

export const DEFAULT_EDGE_THRESHOLD = 1.0;

export function getEdgeThreshold(market: string): number {
  return PROP_EDGE_THRESHOLDS[market] ?? DEFAULT_EDGE_THRESHOLD;
}

// Player name normalization shared by the sportsbook adapters and the
// selection engine. We strip everything except a-z and lowercase so that
// "Luka Dončić", "luka doncic", and "Doncic, Luka" all collide.
export function normalizePlayerName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // strip diacritics
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}
