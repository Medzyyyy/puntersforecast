// FanDuel adapter — secondary US line-shopping source for NBA/NFL/NHL/MLB.
//
// FanDuel exposes per-event JSON at
//   https://sbapi.{state}.sportsbook.fanduel.com/api/event-page?eventId={id}
// with required headers (User-Agent, X-Geo, _ak query param). Discovering the
// eventId requires walking competition pages. The endpoint is also tightly
// gated by Akamai bot-detection from non-US datacenter IPs.
//
// Status: SCAFFOLDED — returns []. DK already covers our US sports for the
// "real line" requirement; FanDuel is purely for line-shopping (picking the
// shortest odds across two books). Until this is filled in, the orchestrator
// just uses DK lines, which is still a strict improvement over self-generated.

import {
  type AdapterContext,
  type FetchedPropLine,
  type SportsbookAdapter,
} from "./types";

let warned = false;

export const fanDuelAdapter: SportsbookAdapter = {
  name: "FanDuel",

  supportsLeague(league: string): boolean {
    return ["NBA", "NFL", "NHL", "MLB"].includes(league);
  },

  async fetchLinesForMatch(_ctx: AdapterContext): Promise<FetchedPropLine[]> {
    if (!warned) {
      warned = true;
      console.log("[FanDuel] adapter not yet implemented — line shopping uses DK only");
    }
    return [];
  },
};
