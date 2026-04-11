export interface SportConfig {
  id: string;
  slug: string;
  name: string;
  oddsApiKey: string;
  drawPossible: boolean;
  modelType: 'spread_prediction' | 'confidence_pct' | 'elo_only';
  scoreScale: number;
  active: boolean;
}

export const SPORTS: SportConfig[] = [
  { id: 'NBA',        slug: 'nba',        name: 'NBA Basketball',          oddsApiKey: 'basketball_nba',              drawPossible: false, modelType: 'spread_prediction', scoreScale: 10,  active: true  },
  { id: 'EPL',        slug: 'epl',        name: 'English Premier League',  oddsApiKey: 'soccer_epl',                  drawPossible: true,  modelType: 'confidence_pct',    scoreScale: 1.5, active: true  },
  { id: 'NFL',        slug: 'nfl',        name: 'NFL American Football',   oddsApiKey: 'americanfootball_nfl',        drawPossible: false, modelType: 'spread_prediction', scoreScale: 7,   active: true  },
  { id: 'AFL',        slug: 'afl',        name: 'AFL Australian Football', oddsApiKey: 'aussierules_afl',             drawPossible: false, modelType: 'confidence_pct',    scoreScale: 15,  active: true  },
  { id: 'MLB',        slug: 'mlb',        name: 'MLB Baseball',            oddsApiKey: 'baseball_mlb',                drawPossible: false, modelType: 'confidence_pct',    scoreScale: 1.2, active: true  },
  { id: 'NHL',        slug: 'nhl',        name: 'NHL Hockey',              oddsApiKey: 'icehockey_nhl',               drawPossible: false, modelType: 'confidence_pct',    scoreScale: 1.0, active: true  },
  { id: 'NRL',        slug: 'nrl',        name: 'NRL Rugby League',        oddsApiKey: 'rugbyleague_nrl',             drawPossible: false, modelType: 'confidence_pct',    scoreScale: 8,   active: true  },
];

export function getSportBySlug(slug: string): SportConfig | undefined {
  return SPORTS.find(s => s.slug === slug && s.active);
}

export function getActiveSports(): SportConfig[] {
  return SPORTS.filter(s => s.active);
}

export function getSportById(id: string): SportConfig | undefined {
  return SPORTS.find(s => s.id === id);
}

export function getSportBySlugAny(slug: string): SportConfig | undefined {
  return SPORTS.find(s => s.slug === slug);
}

export function toggleSport(slug: string, active: boolean): boolean {
  const sport = SPORTS.find(s => s.slug === slug);
  if (!sport) return false;
  sport.active = active;
  return true;
}

export function getAllSports(): SportConfig[] {
  return SPORTS;
}
