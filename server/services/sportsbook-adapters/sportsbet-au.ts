// Sportsbet AU adapter — covers NRL + AFL.
//
// Sportsbet exposes a JSON API at
//   https://www.sportsbet.com.au/apigw/sportsbook-sports/Sportsbook/Sports/Events/{eventId}/SportCard
// but discovering the eventId for a given (homeTeam, awayTeam, startTime)
// requires walking competition listings. The endpoint shape is also tightly
// guarded by Cloudflare and bot detection on a Replit IP.
//
// Status: SCAFFOLDED — returns [] today. NRL/AFL prop tips will correctly
// abstain (no tip emitted) until this adapter is filled in. This is strictly
// better than the previous behavior, which was to emit tips against
// self-generated lines that didn't exist at any book.

import {
  type AdapterContext,
  type FetchedPropLine,
  type SportsbookAdapter,
} from "./types";

let warnedLeagues: Set<string> = new Set();

export const sportsbetAuAdapter: SportsbookAdapter = {
  name: "Sportsbet AU",

  supportsLeague(league: string): boolean {
    return league === "NRL" || league === "AFL";
  },

  async fetchLinesForMatch(ctx: AdapterContext): Promise<FetchedPropLine[]> {
    if (!warnedLeagues.has(ctx.league)) {
      warnedLeagues.add(ctx.league);
      console.log(`[SportsbetAU] adapter not yet implemented for ${ctx.league} — abstaining`);
    }
    return [];
  },
};
