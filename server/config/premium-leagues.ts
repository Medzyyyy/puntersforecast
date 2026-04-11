export const PREMIUM_LEAGUES: string[] = [];

export const SOCCER_ESPN_SLUGS: Record<string, string> = {
  UCL: 'soccer/uefa.champions',
};

export function isPremiumLeague(league: string): boolean {
  return PREMIUM_LEAGUES.includes(league);
}
