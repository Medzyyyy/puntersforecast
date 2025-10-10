import fetch from 'node-fetch';

const SERP_API_KEY = process.env.SERP_API_KEY;
const BASE_URL = 'https://serpapi.com/search';

export interface NewsArticle {
  title: string;
  link: string;
  snippet: string;
  source: string;
  date?: string;
}

export async function searchMatchNews(homeTeam: string, awayTeam: string, sport: 'NBA' | 'EPL'): Promise<NewsArticle[]> {
  if (!SERP_API_KEY) {
    console.error('[SERP-API] API key not configured');
    return [];
  }

  try {
    const query = `${homeTeam} vs ${awayTeam} ${sport} preview prediction`;
    const url = `${BASE_URL}?q=${encodeURIComponent(query)}&api_key=${SERP_API_KEY}&engine=google&num=5`;
    
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`[SERP-API] Error: ${response.status} ${response.statusText}`);
      return [];
    }

    const data = await response.json() as any;
    
    if (!data.organic_results || data.organic_results.length === 0) {
      return [];
    }

    return data.organic_results.slice(0, 5).map((result: any) => ({
      title: result.title || '',
      link: result.link || '',
      snippet: result.snippet || '',
      source: result.source || result.displayed_link || 'Unknown',
      date: result.date || undefined,
    }));
  } catch (error) {
    console.error('[SERP-API] Search error:', error);
    return [];
  }
}

export async function getInjuryNews(teamName: string, sport: 'NBA' | 'EPL'): Promise<NewsArticle[]> {
  if (!SERP_API_KEY) {
    console.error('[SERP-API] API key not configured');
    return [];
  }

  try {
    const query = `${teamName} ${sport} injury report latest`;
    const url = `${BASE_URL}?q=${encodeURIComponent(query)}&api_key=${SERP_API_KEY}&engine=google&num=3`;
    
    const response = await fetch(url);
    
    if (!response.ok) {
      return [];
    }

    const data = await response.json() as any;
    
    if (!data.organic_results || data.organic_results.length === 0) {
      return [];
    }

    return data.organic_results.slice(0, 3).map((result: any) => ({
      title: result.title || '',
      link: result.link || '',
      snippet: result.snippet || '',
      source: result.source || result.displayed_link || 'Unknown',
      date: result.date || undefined,
    }));
  } catch (error) {
    console.error('[SERP-API] Injury news error:', error);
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
