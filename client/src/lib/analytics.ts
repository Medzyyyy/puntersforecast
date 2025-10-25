import ReactGA from 'react-ga4';

const MEASUREMENT_ID = 'G-961CWJN1GN';

let isInitialized = false;

export function initializeAnalytics() {
  if (isInitialized) return;
  
  try {
    ReactGA.initialize(MEASUREMENT_ID, {
      gtagOptions: {
        send_page_view: false,
      },
    });
    isInitialized = true;
    
    // Send initial page view immediately after initialization
    const initialPath = window.location.pathname;
    ReactGA.send({ hitType: 'pageview', page: initialPath });
    
    console.log('[Analytics] Google Analytics initialized');
  } catch (error) {
    console.error('[Analytics] Failed to initialize:', error);
  }
}

export function trackPageView(path: string) {
  if (!isInitialized) return;
  
  try {
    ReactGA.send({ hitType: 'pageview', page: path });
  } catch (error) {
    console.error('[Analytics] Failed to track page view:', error);
  }
}

export function trackEvent(
  category: string,
  action: string,
  label?: string,
  value?: number
) {
  if (!isInitialized) return;
  
  try {
    ReactGA.event({
      category,
      action,
      label,
      value,
    });
  } catch (error) {
    console.error('[Analytics] Failed to track event:', error);
  }
}

export const analytics = {
  prediction: {
    view: (matchId: string, league: 'NBA' | 'EPL') => {
      trackEvent('Prediction', 'View', `${league}:${matchId}`);
    },
    pick: (matchId: string, league: 'NBA' | 'EPL', team: 'home' | 'away') => {
      trackEvent('Prediction', 'Pick Made', `${league}:${matchId}:${team}`);
    },
    share: (matchId: string, league: 'NBA' | 'EPL') => {
      trackEvent('Prediction', 'Share Click', `${league}:${matchId}`);
    },
  },
  chat: {
    message: (matchId: string, isGuest: boolean) => {
      trackEvent('Chat', 'Message Sent', matchId, isGuest ? 0 : 1);
    },
    join: (matchId: string, isGuest: boolean) => {
      trackEvent('Chat', 'Joined', matchId, isGuest ? 0 : 1);
    },
    share: (matchId: string) => {
      trackEvent('Chat', 'Share Click', matchId);
    },
  },
  user: {
    guestUsername: () => {
      trackEvent('User', 'Guest Username Set');
    },
    register: () => {
      trackEvent('User', 'Registered');
    },
    login: () => {
      trackEvent('User', 'Logged In');
    },
  },
  streak: {
    milestone: (streakLength: number) => {
      trackEvent('Streak', 'Milestone', `${streakLength}-game`, streakLength);
    },
  },
  engagement: {
    leagueView: (league: 'NBA' | 'EPL') => {
      trackEvent('Engagement', 'League Selected', league);
    },
    leaderboardView: () => {
      trackEvent('Engagement', 'Leaderboard Viewed');
    },
    achievementsView: () => {
      trackEvent('Engagement', 'Achievements Viewed');
    },
  },
};
