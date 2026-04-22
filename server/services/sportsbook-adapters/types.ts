// Shared types for sportsbook adapters. Each adapter takes a Match and returns
// the player prop lines it could fetch. We deliberately keep the surface tiny:
// (player, market, line, over_odds, under_odds). Side-by-side line shopping is
// done by the orchestrator.

import type { StatType } from "../ml/player-prop-patterns";

// StatMarket is the canonical market identifier and is intentionally aliased to
// the pattern engine's StatType so the two stay in lock-step at the type level.
export type StatMarket = StatType;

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
