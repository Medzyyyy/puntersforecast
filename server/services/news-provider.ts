import * as espn from './espn-news-feed';
import * as brave from './brave-search-api';

export type { NewsArticle } from './espn-news-feed';

const PROVIDER = (process.env.NEWS_PROVIDER ?? 'espn').toLowerCase();
const useBrave = PROVIDER === 'brave';

if (useBrave) {
  console.log('[NEWS] Using Brave Search provider (NEWS_PROVIDER=brave)');
} else {
  console.log('[NEWS] Using ESPN News provider (free, default)');
}

export const searchMatchNews = useBrave ? brave.searchMatchNews : espn.searchMatchNews;
export const getInjuryNews = useBrave ? brave.getInjuryNews : espn.getInjuryNews;
export const searchPlayerNews = useBrave ? brave.searchPlayerNews : espn.searchPlayerNews;
export const searchTeamForm = useBrave ? brave.searchTeamForm : espn.searchTeamForm;
export const searchBreakingNews = useBrave ? brave.searchBreakingNews : espn.searchBreakingNews;
export const searchGameRecap = useBrave ? brave.searchGameRecap : espn.searchGameRecap;
export const summarizeNews = useBrave ? brave.summarizeNews : espn.summarizeNews;
