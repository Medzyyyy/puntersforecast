export const PREMIUM_LEAGUES: string[] = ['NHL', 'LA_LIGA', 'BUNDESLIGA', 'UCL', 'MLS', 'NRL'];

export const PREMIUM_LEAGUE_DISPLAY: Record<string, string> = {
  NHL: 'NHL',
  LA_LIGA: 'La Liga',
  BUNDESLIGA: 'Bundesliga',
  UCL: 'UCL',
  MLS: 'MLS',
  NRL: 'NRL',
};

export function isPremiumLeague(league: string): boolean {
  return PREMIUM_LEAGUES.includes(league);
}
