export const PREMIUM_LEAGUES: string[] = ['NHL', 'LA_LIGA', 'BUNDESLIGA', 'UCL', 'MLS', 'NRL'];

export const SOCCER_ESPN_SLUGS: Record<string, string> = {
  LA_LIGA: 'soccer/esp.1',
  BUNDESLIGA: 'soccer/ger.1',
  UCL: 'soccer/uefa.champions',
  MLS: 'soccer/usa.1',
};

export function isPremiumLeague(league: string): boolean {
  return PREMIUM_LEAGUES.includes(league);
}
