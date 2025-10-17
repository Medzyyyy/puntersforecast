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

export async function searchMatchNews(homeTeam: string, awayTeam: string, sport: 'NBA' | 'EPL'): Promise<NewsArticle[]> {
  if (!BRAVE_SEARCH_API_KEY) {
    console.error('[BRAVE-SEARCH] API key not configured');
    return [];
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

    return data.web.results.slice(0, 5).map((result: any) => ({
      title: result.title || '',
      link: result.url || '',
      snippet: result.description || '',
      source: result.profile?.name || result.profile?.long_name || 'Unknown',
      date: result.age || undefined,
    }));
  } catch (error) {
    console.error('[BRAVE-SEARCH] Search error:', error);
    return [];
  }
}

export async function getInjuryNews(teamName: string, sport: 'NBA' | 'EPL'): Promise<NewsArticle[]> {
  if (!BRAVE_SEARCH_API_KEY) {
    console.error('[BRAVE-SEARCH] API key not configured');
    return [];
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

    return data.web.results.slice(0, 3).map((result: any) => ({
      title: result.title || '',
      link: result.url || '',
      snippet: result.description || '',
      source: result.profile?.name || result.profile?.long_name || 'Unknown',
      date: result.age || undefined,
    }));
  } catch (error) {
    console.error('[BRAVE-SEARCH] Injury news error:', error);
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
