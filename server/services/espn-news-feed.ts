import fetch from 'node-fetch';

export interface NewsArticle {
  title: string;
  link: string;
  snippet: string;
  source: string;
  date?: string;
}

export type NewsSport = 'NBA' | 'EPL' | 'NFL' | 'MLB' | 'NHL' | 'AFL';

const ESPN_LEAGUE_PATH: Record<NewsSport, string | null> = {
  NBA: 'basketball/nba',
  EPL: 'soccer/eng.1',
  NFL: 'football/nfl',
  MLB: 'baseball/mlb',
  NHL: 'hockey/nhl',
  AFL: 'australian-football/afl',
};

interface RawArticle {
  headline?: string;
  description?: string;
  published?: string;
  lastModified?: string;
  links?: { web?: { href?: string } };
  categories?: Array<{
    type?: string;
    description?: string;
    team?: { description?: string };
    athlete?: { description?: string };
  }>;
}

interface LeagueFeedEntry {
  articles: RawArticle[];
  fetchedAt: number;
}

const LEAGUE_FEED_TTL_MS = 15 * 60 * 1000;
const leagueFeedCache = new Map<NewsSport, LeagueFeedEntry>();

async function fetchLeagueFeed(sport: NewsSport): Promise<RawArticle[]> {
  const path = ESPN_LEAGUE_PATH[sport];
  if (!path) return [];

  const cached = leagueFeedCache.get(sport);
  const now = Date.now();
  if (cached && now - cached.fetchedAt < LEAGUE_FEED_TTL_MS) {
    return cached.articles;
  }

  try {
    const url = `https://site.api.espn.com/apis/site/v2/sports/${path}/news?limit=50`;
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) {
      console.error(`[ESPN-NEWS] ${sport} feed error: ${response.status} ${response.statusText}`);
      return cached?.articles ?? [];
    }
    const data = (await response.json()) as { articles?: RawArticle[] };
    const articles = data.articles ?? [];
    leagueFeedCache.set(sport, { articles, fetchedAt: now });
    console.log(`[ESPN-NEWS] Fetched ${articles.length} ${sport} articles (cache 15m)`);
    return articles;
  } catch (error) {
    console.error(`[ESPN-NEWS] ${sport} feed exception:`, error);
    return cached?.articles ?? [];
  }
}

function toArticle(raw: RawArticle): NewsArticle {
  const dateStr = raw.published ?? raw.lastModified;
  return {
    title: raw.headline ?? '',
    link: raw.links?.web?.href ?? '',
    snippet: raw.description ?? '',
    source: 'ESPN',
    date: dateStr,
  };
}

function normalize(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function nameTokens(name: string): string[] {
  return normalize(name).split(' ').filter(t => t.length >= 3);
}

function articleMatchesTeam(raw: RawArticle, teamName: string): boolean {
  const target = normalize(teamName);
  const targetTokens = nameTokens(teamName);
  if (!target) return false;
  const cats = raw.categories ?? [];

  for (const cat of cats) {
    if (cat.type !== 'team') continue;
    const candidates = [cat.team?.description, cat.description].filter(Boolean) as string[];
    for (const c of candidates) {
      const n = normalize(c);
      if (!n) continue;
      if (n === target) return true;
      if (targetTokens.length >= 2 && targetTokens.every(t => n.includes(t))) return true;
    }
  }

  const haystack = `${normalize(raw.headline ?? '')} ${normalize(raw.description ?? '')}`;
  if (haystack.includes(target)) return true;
  return false;
}

function articleMatchesPlayer(raw: RawArticle, playerName: string): boolean {
  const target = normalize(playerName);
  if (!target) return false;
  const cats = raw.categories ?? [];
  for (const cat of cats) {
    if (cat.athlete?.description && normalize(cat.athlete.description) === target) return true;
  }
  const haystack = `${normalize(raw.headline ?? '')} ${normalize(raw.description ?? '')}`;
  return haystack.includes(target);
}

function isFreshWithin(raw: RawArticle, hours: number): boolean {
  const dateStr = raw.published ?? raw.lastModified;
  if (!dateStr) return true;
  const ageMs = Date.now() - new Date(dateStr).getTime();
  return ageMs <= hours * 60 * 60 * 1000;
}

function dedupeAndSort(articles: RawArticle[]): RawArticle[] {
  const seen = new Set<string>();
  const out: RawArticle[] = [];
  for (const a of articles) {
    const key = a.headline ?? a.links?.web?.href ?? '';
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  out.sort((a, b) => {
    const aT = new Date(a.published ?? a.lastModified ?? 0).getTime();
    const bT = new Date(b.published ?? b.lastModified ?? 0).getTime();
    return bT - aT;
  });
  return out;
}

export async function searchMatchNews(
  homeTeam: string,
  awayTeam: string,
  sport: NewsSport,
): Promise<NewsArticle[]> {
  const feed = await fetchLeagueFeed(sport);
  const matched = feed.filter(
    a => isFreshWithin(a, 24 * 7) && (articleMatchesTeam(a, homeTeam) || articleMatchesTeam(a, awayTeam)),
  );
  return dedupeAndSort(matched).slice(0, 5).map(toArticle);
}

export async function getInjuryNews(teamName: string, sport: NewsSport): Promise<NewsArticle[]> {
  const feed = await fetchLeagueFeed(sport);
  const matched = feed.filter(a => {
    if (!isFreshWithin(a, 48)) return false;
    if (!articleMatchesTeam(a, teamName)) return false;
    const text = `${a.headline ?? ''} ${a.description ?? ''}`.toLowerCase();
    return /\b(injur\w*|questionable|doubtful|sidelined|out for|day-to-day|placed on (?:the )?(?:il|injured)|knee|ankle|hamstring|concussion|illness|return(?:s|ing)? from)\b/i.test(text);
  });
  return dedupeAndSort(matched).slice(0, 3).map(toArticle);
}

export async function searchPlayerNews(
  playerName: string,
  _teamName: string,
  sport: NewsSport,
): Promise<NewsArticle[]> {
  const feed = await fetchLeagueFeed(sport);
  const matched = feed.filter(a => isFreshWithin(a, 72) && articleMatchesPlayer(a, playerName));
  return dedupeAndSort(matched).slice(0, 3).map(toArticle);
}

export async function searchTeamForm(teamName: string, sport: NewsSport): Promise<NewsArticle[]> {
  const feed = await fetchLeagueFeed(sport);
  const matched = feed.filter(a => isFreshWithin(a, 24 * 7) && articleMatchesTeam(a, teamName));
  return dedupeAndSort(matched).slice(0, 3).map(toArticle);
}

export async function searchBreakingNews(
  homeTeam: string,
  awayTeam: string,
  sport: NewsSport,
): Promise<NewsArticle[]> {
  const feed = await fetchLeagueFeed(sport);
  const matched = feed.filter(
    a => isFreshWithin(a, 6) && (articleMatchesTeam(a, homeTeam) || articleMatchesTeam(a, awayTeam)),
  );
  return dedupeAndSort(matched).slice(0, 3).map(toArticle);
}

export async function searchGameRecap(
  homeTeam: string,
  awayTeam: string,
  sport: NewsSport,
  _gameDate?: string,
): Promise<NewsArticle[]> {
  const feed = await fetchLeagueFeed(sport);
  const matched = feed.filter(a => {
    if (!isFreshWithin(a, 72)) return false;
    if (!(articleMatchesTeam(a, homeTeam) && articleMatchesTeam(a, awayTeam))) {
      if (!(articleMatchesTeam(a, homeTeam) || articleMatchesTeam(a, awayTeam))) return false;
    }
    const text = `${a.headline ?? ''} ${a.description ?? ''}`.toLowerCase();
    return /recap|win|loss|defeat|beat|lead|score|highlights|final|wrap/i.test(text);
  });
  return dedupeAndSort(matched).slice(0, 5).map(toArticle);
}

export async function getTeamRawArticles(
  teamName: string,
  sport: NewsSport,
  hoursBack: number = 48,
): Promise<RawArticleForSignal[]> {
  const feed = await fetchLeagueFeed(sport);
  return feed
    .filter(a => isFreshWithin(a, hoursBack) && articleMatchesTeam(a, teamName))
    .map(a => ({
      headline: a.headline ?? '',
      description: a.description ?? '',
      published: a.published ?? a.lastModified ?? null,
      hasAthleteTag: (a.categories ?? []).some(c => c.type === 'athlete'),
    }));
}

export interface RawArticleForSignal {
  headline: string;
  description: string;
  published: string | null;
  hasAthleteTag: boolean;
}

export function summarizeNews(articles: NewsArticle[]): string {
  if (articles.length === 0) return 'No recent news available';
  return articles
    .map(a => `${a.source}: ${a.snippet}`)
    .join(' | ')
    .substring(0, 500);
}
