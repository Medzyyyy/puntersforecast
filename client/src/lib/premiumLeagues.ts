export const PREMIUM_LEAGUES: string[] = [];

export const PREMIUM_LEAGUE_DISPLAY: Record<string, string> = {
  NHL: 'NHL',
  NRL: 'NRL',
};

export function isPremiumLeague(league: string): boolean {
  return PREMIUM_LEAGUES.includes(league);
}
