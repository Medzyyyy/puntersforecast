export const PREMIUM_LEAGUES: string[] = [];

export const SOCCER_ESPN_SLUGS: Record<string, string> = {};

export function isPremiumLeague(league: string): boolean {
  return PREMIUM_LEAGUES.includes(league);
}
