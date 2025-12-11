import { useState, useEffect, useRef } from 'react';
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
 * 
 * @param league - Optional league filter ('NBA', 'EPL', 'NFL', 'MLB', or 'ALL' for all sports)
 */
export function useNextPredictionCountdown(league: 'ALL' | 'NBA' | 'EPL' | 'NFL' | 'MLB' = 'ALL') {
  const [timeRemaining, setTimeRemaining] = useState<string>('');
  const prevLeagueRef = useRef(league);

  // Fetch all upcoming scheduled matches to find the next one with predictions not yet available
  const { data: allMatches } = useQuery<Match[]>({
    queryKey: ['/api/matches?status=SCHEDULED'],
    refetchInterval: 60000, // Refetch every minute
  });

  // Reset state immediately when league changes
  useEffect(() => {
    if (prevLeagueRef.current !== league) {
      setTimeRemaining('');
      prevLeagueRef.current = league;
    }
  }, [league]);

  useEffect(() => {
    if (!allMatches || allMatches.length === 0) {
      setTimeRemaining('No games scheduled');
      return;
    }

    const updateCountdown = () => {
      const now = new Date();
      
      // Filter matches by league if specified
      let filteredMatches = allMatches;
      if (league !== 'ALL') {
        filteredMatches = allMatches.filter(match => match.league === league);
      }
      
      if (filteredMatches.length === 0) {
        setTimeRemaining(`No ${league} games scheduled`);
        return;
      }
      
      // Find the next match where predictions aren't available yet (more than 12 hours away)
      // Sort by start time
      const sortedMatches = [...filteredMatches].sort(
        (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
      );
      
      // Find the first match where the prediction window hasn't opened yet
      let targetMatch = sortedMatches.find(match => {
        const matchStartTime = new Date(match.startTime);
        const predictionAvailableTime = new Date(matchStartTime.getTime() - (12 * 60 * 60 * 1000));
        return predictionAvailableTime.getTime() > now.getTime();
      });
      
      // If no match found (all prediction windows are open), show the next scheduled match
      if (!targetMatch && sortedMatches.length > 0) {
        targetMatch = sortedMatches[0];
      }
      
      if (!targetMatch) {
        setTimeRemaining('--:--');
        return;
      }
      
      const matchStartTime = new Date(targetMatch.startTime);
      const predictionAvailableTime = new Date(matchStartTime.getTime() - (12 * 60 * 60 * 1000));
      const diff = predictionAvailableTime.getTime() - now.getTime();
      
      // If prediction window has passed, check if match has started
      if (diff <= 0) {
        // Check if match has started
        if (now.getTime() < matchStartTime.getTime()) {
          setTimeRemaining('Soon'); // Predictions should be available
        } else {
          setTimeRemaining('--:--'); // Match has started
        }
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
  }, [allMatches, league]);

  return timeRemaining;
}
