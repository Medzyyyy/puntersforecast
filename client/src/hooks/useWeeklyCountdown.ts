import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';

interface WeekInfo {
  startDate: string;
  endDate: string;
  weekNumber: number;
}

/**
 * Hook that returns a countdown to the end of the current competition week (Sunday 11:59:59 PM ET)
 * Updates every second and auto-resets when the week ends
 */
export function useWeeklyCountdown() {
  const [timeRemaining, setTimeRemaining] = useState<string>('');

  // Fetch current week boundaries from the server
  const { data: weekInfo } = useQuery<WeekInfo>({
    queryKey: ['/api/leaderboards/week-info'],
    refetchInterval: 60000, // Refetch every minute to ensure week boundary is current
  });

  useEffect(() => {
    if (!weekInfo) return;

    const updateCountdown = () => {
      const now = new Date();
      const endDate = new Date(weekInfo.endDate);
      
      // Calculate time remaining
      const diff = endDate.getTime() - now.getTime();
      
      if (diff <= 0) {
        // Week has ended, show zeros and trigger refetch
        setTimeRemaining('0d 0h 0m 0s');
        return;
      }
      
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);
      
      setTimeRemaining(`${days}d ${hours}h ${minutes}m ${seconds}s`);
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);

    return () => clearInterval(interval);
  }, [weekInfo]);

  return timeRemaining;
}
