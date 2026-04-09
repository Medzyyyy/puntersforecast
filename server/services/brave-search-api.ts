import fetch from 'node-fetch';

const BRAVE_SEARCH_API_KEY = process.env.BRAVE_SEARCH_API_KEY;
const BASE_URL = 'https://api.search.brave.com/res/v1/web/search';

export interface NewsArticle {
  title: string;
  link: string;
  snippet: string;
  source: string;
  date?: string;
}

// Simple in-memory cache with TTL
interface CacheEntry {
  data: NewsArticle[];
  timestamp: number;
  ttl: number;
}

const newsCache = new Map<string, CacheEntry>();

function getCachedNews(cacheKey: string): NewsArticle[] | null {
  const cached = newsCache.get(cacheKey);
  if (!cached) return null;
  
  const now = Date.now();
  if (now - cached.timestamp > cached.ttl) {
    newsCache.delete(cacheKey);
    return null;
  }
  
  return cached.data;
}

function setCachedNews(cacheKey: string, data: NewsArticle[], ttlMs: number): void {
  newsCache.set(cacheKey, {
    data,
    timestamp: Date.now(),
    ttl: ttlMs,
  });
}

export async function searchMatchNews(homeTeam: string, awayTeam: string, sport: 'NBA' | 'EPL' | 'NFL' | 'MLB'): Promise<NewsArticle[]> {
  if (!BRAVE_SEARCH_API_KEY) {
    console.error('[BRAVE-SEARCH] API key not configured');
    return [];
  }

  // Check cache first (2 hours TTL)
  const cacheKey = `match:${homeTeam}:${awayTeam}:${sport}`;
  const cached = getCachedNews(cacheKey);
  if (cached) {
    console.log(`[BRAVE-SEARCH] Cache hit for ${cacheKey}`);
    return cached;
  }

  try {
    const query = `${homeTeam} vs ${awayTeam} ${sport} preview prediction`;
    const url = `${BASE_URL}?${new URLSearchParams({
      q: query,
      count: '5',
      search_lang: 'en',
      freshness: 'pw' // Past week for fresh news
    })}`;
    
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': BRAVE_SEARCH_API_KEY,
      },
    });
    
    if (!response.ok) {
      console.error(`[BRAVE-SEARCH] Error: ${response.status} ${response.statusText}`);
      return [];
    }

    const data = await response.json() as any;
    
    if (!data.web?.results || data.web.results.length === 0) {
      return [];
    }

    const articles = data.web.results.slice(0, 5).map((result: any) => ({
      title: result.title || '',
      link: result.url || '',
      snippet: result.description || '',
      source: result.profile?.name || result.profile?.long_name || 'Unknown',
      date: result.age || undefined,
    }));

    // Cache for 2 hours
    setCachedNews(cacheKey, articles, 2 * 60 * 60 * 1000);
    console.log(`[BRAVE-SEARCH] Fetched and cached ${articles.length} match news articles`);
    
    return articles;
  } catch (error) {
    console.error('[BRAVE-SEARCH] Search error:', error);
    return [];
  }
}

export async function getInjuryNews(teamName: string, sport: 'NBA' | 'EPL' | 'NFL' | 'MLB'): Promise<NewsArticle[]> {
  if (!BRAVE_SEARCH_API_KEY) {
    console.error('[BRAVE-SEARCH] API key not configured');
    return [];
  }

  // Check cache first (1 hour TTL for injury news)
  const cacheKey = `injury:${teamName}:${sport}`;
  const cached = getCachedNews(cacheKey);
  if (cached) {
    console.log(`[BRAVE-SEARCH] Cache hit for ${cacheKey}`);
    return cached;
  }

  try {
    const query = `${teamName} ${sport} injury report latest`;
    const url = `${BASE_URL}?${new URLSearchParams({
      q: query,
      count: '3',
      search_lang: 'en',
      freshness: 'pd' // Past day for very fresh injury news
    })}`;
    
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': BRAVE_SEARCH_API_KEY,
      },
    });
    
    if (!response.ok) {
      return [];
    }

    const data = await response.json() as any;
    
    if (!data.web?.results || data.web.results.length === 0) {
      return [];
    }

    const articles = data.web.results.slice(0, 3).map((result: any) => ({
      title: result.title || '',
      link: result.url || '',
      snippet: result.description || '',
      source: result.profile?.name || result.profile?.long_name || 'Unknown',
      date: result.age || undefined,
    }));

    // Cache for 1 hour
    setCachedNews(cacheKey, articles, 60 * 60 * 1000);
    console.log(`[BRAVE-SEARCH] Fetched and cached ${articles.length} injury news articles`);
    
    return articles;
  } catch (error) {
    console.error('[BRAVE-SEARCH] Injury news error:', error);
    return [];
  }
}

// Search for news about a specific player (injury, form, performance)
export async function searchPlayerNews(playerName: string, teamName: string, sport: 'NBA' | 'EPL' | 'NFL' | 'MLB'): Promise<NewsArticle[]> {
  if (!BRAVE_SEARCH_API_KEY) {
    console.error('[BRAVE-SEARCH] API key not configured');
    return [];
  }

  // Check cache first (1 hour TTL for player news)
  const cacheKey = `player:${playerName}:${teamName}:${sport}`;
  const cached = getCachedNews(cacheKey);
  if (cached) {
    console.log(`[BRAVE-SEARCH] Cache hit for ${cacheKey}`);
    return cached;
  }

  try {
    const query = `${playerName} ${teamName} ${sport} injury form latest`;
    const url = `${BASE_URL}?${new URLSearchParams({
      q: query,
      count: '3',
      search_lang: 'en',
      freshness: 'pd' // Past day for fresh player news
    })}`;
    
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': BRAVE_SEARCH_API_KEY,
      },
    });
    
    if (!response.ok) {
      return [];
    }

    const data = await response.json() as any;
    
    if (!data.web?.results || data.web.results.length === 0) {
      return [];
    }

    const articles = data.web.results.slice(0, 3).map((result: any) => ({
      title: result.title || '',
      link: result.url || '',
      snippet: result.description || '',
      source: result.profile?.name || result.profile?.long_name || 'Unknown',
      date: result.age || undefined,
    }));

    // Cache for 1 hour
    setCachedNews(cacheKey, articles, 60 * 60 * 1000);
    console.log(`[BRAVE-SEARCH] Fetched and cached ${articles.length} player news articles for ${playerName}`);
    
    return articles;
  } catch (error) {
    console.error('[BRAVE-SEARCH] Player news error:', error);
    return [];
  }
}

// Search for recent team form and performance
export async function searchTeamForm(teamName: string, sport: 'NBA' | 'EPL' | 'NFL' | 'MLB'): Promise<NewsArticle[]> {
  if (!BRAVE_SEARCH_API_KEY) {
    console.error('[BRAVE-SEARCH] API key not configured');
    return [];
  }

  // Check cache first (2 hours TTL)
  const cacheKey = `form:${teamName}:${sport}`;
  const cached = getCachedNews(cacheKey);
  if (cached) {
    console.log(`[BRAVE-SEARCH] Cache hit for ${cacheKey}`);
    return cached;
  }

  try {
    const query = `${teamName} ${sport} recent form performance results`;
    const url = `${BASE_URL}?${new URLSearchParams({
      q: query,
      count: '3',
      search_lang: 'en',
      freshness: 'pw' // Past week
    })}`;
    
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': BRAVE_SEARCH_API_KEY,
      },
    });
    
    if (!response.ok) {
      return [];
    }

    const data = await response.json() as any;
    
    if (!data.web?.results || data.web.results.length === 0) {
      return [];
    }

    const articles = data.web.results.slice(0, 3).map((result: any) => ({
      title: result.title || '',
      link: result.url || '',
      snippet: result.description || '',
      source: result.profile?.name || result.profile?.long_name || 'Unknown',
      date: result.age || undefined,
    }));

    // Cache for 2 hours
    setCachedNews(cacheKey, articles, 2 * 60 * 60 * 1000);
    console.log(`[BRAVE-SEARCH] Fetched and cached ${articles.length} team form articles`);
    
    return articles;
  } catch (error) {
    console.error('[BRAVE-SEARCH] Team form error:', error);
    return [];
  }
}

// Search for breaking news within the last hour (for pre-game updates)
export async function searchBreakingNews(homeTeam: string, awayTeam: string, sport: 'NBA' | 'EPL' | 'NFL' | 'MLB'): Promise<NewsArticle[]> {
  if (!BRAVE_SEARCH_API_KEY) {
    console.error('[BRAVE-SEARCH] API key not configured');
    return [];
  }

  // No caching for breaking news - always fetch fresh
  try {
    const query = `${homeTeam} ${awayTeam} ${sport} breaking news lineup`;
    const url = `${BASE_URL}?${new URLSearchParams({
      q: query,
      count: '3',
      search_lang: 'en',
      freshness: 'ph' // Past hour for breaking news
    })}`;
    
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': BRAVE_SEARCH_API_KEY,
      },
    });
    
    if (!response.ok) {
      return [];
    }

    const data = await response.json() as any;
    
    if (!data.web?.results || data.web.results.length === 0) {
      return [];
    }

    const articles = data.web.results.slice(0, 3).map((result: any) => ({
      title: result.title || '',
      link: result.url || '',
      snippet: result.description || '',
      source: result.profile?.name || result.profile?.long_name || 'Unknown',
      date: result.age || undefined,
    }));

    console.log(`[BRAVE-SEARCH] Fetched ${articles.length} breaking news articles`);
    
    return articles;
  } catch (error) {
    console.error('[BRAVE-SEARCH] Breaking news error:', error);
    return [];
  }
}

// Search for post-game recap and analysis (for post-mortem)
export async function searchGameRecap(homeTeam: string, awayTeam: string, sport: 'NBA' | 'EPL' | 'NFL' | 'MLB' | 'AFL', gameDate?: string): Promise<NewsArticle[]> {
  if (!BRAVE_SEARCH_API_KEY) {
    console.error('[BRAVE-SEARCH] API key not configured');
    return [];
  }

  try {
    const dateStr = gameDate ? ` ${gameDate}` : '';
    const query = `${homeTeam} ${awayTeam} ${sport} game recap analysis${dateStr}`;
    const url = `${BASE_URL}?${new URLSearchParams({
      q: query,
      count: '5',
      search_lang: 'en',
      freshness: 'pd' // Past day for fresh recaps
    })}`;
    
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': BRAVE_SEARCH_API_KEY,
      },
    });
    
    if (!response.ok) {
      return [];
    }

    const data = await response.json() as any;
    
    if (!data.web?.results || data.web.results.length === 0) {
      return [];
    }

    const articles = data.web.results.slice(0, 5).map((result: any) => ({
      title: result.title || '',
      link: result.url || '',
      snippet: result.description || '',
      source: result.profile?.name || result.profile?.long_name || 'Unknown',
      date: result.age || undefined,
    }));

    console.log(`[BRAVE-SEARCH] Fetched ${articles.length} game recap articles`);
    
    return articles;
  } catch (error) {
    console.error('[BRAVE-SEARCH] Game recap error:', error);
    return [];
  }
}

export function summarizeNews(articles: NewsArticle[]): string {
  if (articles.length === 0) {
    return "No recent news available";
  }

  const snippets = articles
    .map(article => `${article.source}: ${article.snippet}`)
    .join(' | ');

  return snippets.substring(0, 500);
}
