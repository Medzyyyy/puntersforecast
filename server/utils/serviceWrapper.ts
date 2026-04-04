/**
 * Service call error normalization utility.
 *
 * All external API service calls (ESPN, odds-api, api-sports, etc.) should use
 * this wrapper so that:
 * 1. Full error details are logged server-side.
 * 2. The caller receives only a safe fallback value (null / []).
 * 3. No provider-specific error detail propagates up the stack to an HTTP response.
 *
 * Usage:
 *   const result = await wrapServiceCall("[ESPN]", () => fetchNBAGame(matchId), null);
 *   const items  = await wrapServiceCall("[ODDS-API]", () => getOdds(gameId), []);
 */
export async function wrapServiceCall<T>(
  tag: string,
  fn: () => Promise<T>,
  fallback: T
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    console.error(`${tag} Service call failed:`, error);
    return fallback;
  }
}
