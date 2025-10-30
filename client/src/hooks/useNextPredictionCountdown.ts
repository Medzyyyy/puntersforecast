import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';

interface Match {
  id: string;
  startTime: string;
  sport: string;
  league: string;
}

/**
 * Hook that returns a countdown to when the next prediction will be available
 * Predictions are available 12 hours before a match starts
 * Updates every second
 */
export function useNextPredictionCountdown() {
  const [timeRemaining, setTimeRemaining] = useState<string>('');

  // Fetch the next scheduled match
  const { data: nextMatch } = useQuery<Match | null>({
    queryKey: ['/api/matches/next-scheduled'],
    refetchInterval: 60000, // Refetch every minute
  });

  useEffect(() => {
    if (!nextMatch?.startTime) {
      setTimeRemaining('--:--');
      return;
    }

    const updateCountdown = () => {
      const matchStartTime = new Date(nextMatch.startTime);
      const predictionAvailableTime = new Date(matchStartTime.getTime() - (12 * 60 * 60 * 1000)); // 12 hours before
      const now = new Date();
      
      const diff = predictionAvailableTime.getTime() - now.getTime();
      
      // If prediction is already available or past
      if (diff <= 0) {
        setTimeRemaining('Soon');
        return;
      }
      
      // Calculate days, hours, minutes, seconds
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((diff / (1000 * 60)) % 60);
      const seconds = Math.floor((diff / 1000) % 60);
      
      // Format based on time remaining
      if (days > 0) {
        setTimeRemaining(`${days}d ${hours}h ${minutes}m`);
      } else if (hours > 0) {
        setTimeRemaining(`${hours}h ${minutes}m ${seconds}s`);
      } else {
        setTimeRemaining(`${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`);
      }
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);

    return () => clearInterval(interval);
  }, [nextMatch]);

  return timeRemaining;
}
