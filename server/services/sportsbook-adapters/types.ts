// Shared types for sportsbook adapters. Each adapter takes a Match and returns
// the player prop lines it could fetch. We deliberately keep the surface tiny:
// (player, market, line, over_odds, under_odds). Side-by-side line shopping is
// done by the orchestrator.

export type StatMarket =
  | "points"
  | "rebounds"
  | "assists"
  | "threes"
  | "goals"
  | "shots"
  | "disposals"
  | "tackles"
  | "passes"
  | "hockeyPts";

export interface FetchedPropLine {
  playerNameDisplay: string;
  playerNameNormalized: string;
  market: StatMarket;
  line: number;
  overOdds: number;  // American odds
  underOdds: number; // American odds
}

export interface AdapterContext {
  matchId: string;
  league: string; // NBA, NFL, NHL, MLB, NRL, AFL, Soccer
  homeTeamName: string;
  awayTeamName: string;
  startTime: Date;
}

export interface SportsbookAdapter {
  name: string;
  supportsLeague(league: string): boolean;
  fetchLinesForMatch(ctx: AdapterContext): Promise<FetchedPropLine[]>;
}

// Convert decimal odds to American odds
export function decimalToAmerican(decimal: number): number {
  if (!Number.isFinite(decimal) || decimal <= 1) return -110;
  if (decimal >= 2) return Math.round((decimal - 1) * 100);
  return Math.round(-100 / (decimal - 1));
}
