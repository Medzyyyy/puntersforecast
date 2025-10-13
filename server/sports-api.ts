import { storage } from "./storage";
import type { InsertMatch, InsertTeam } from "@shared/schema";
import { notifyMatchEnded } from "./notifications";

const ESPN_BASE_URL = "https://site.api.espn.com/apis/site/v2/sports";

interface ESPNEvent {
  id: string;
  name: string;
  date: string;
  competitions: Array<{
    id: string;
    competitors: Array<{
      id: string;
      team: {
        id: string;
        displayName: string;
        abbreviation: string;
        logo?: string;
      };
      homeAway: "home" | "away";
      score?: string;
    }>;
    status: {
      type: {
        state: string;
        completed: boolean;
      };
    };
  }>;
}

interface ESPNScoreboardResponse {
  events: ESPNEvent[];
}

export async function fetchNBAScoreboard(date?: string): Promise<ESPNEvent[]> {
  try {
    const url = date
      ? `${ESPN_BASE_URL}/basketball/nba/scoreboard?dates=${date}`
      : `${ESPN_BASE_URL}/basketball/nba/scoreboard`;

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`ESPN API error: ${response.status}`);
    }

    const data: ESPNScoreboardResponse = await response.json();
    return data.events || [];
  } catch (error) {
    console.error("[ESPN API] Error fetching NBA scoreboard:", error);
    return [];
  }
}

export async function fetchEPLScoreboard(date?: string): Promise<ESPNEvent[]> {
  try {
    const url = date
      ? `${ESPN_BASE_URL}/soccer/eng.1/scoreboard?dates=${date}`
      : `${ESPN_BASE_URL}/soccer/eng.1/scoreboard`;

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`ESPN API error: ${response.status}`);
    }

    const data: ESPNScoreboardResponse = await response.json();
    return data.events || [];
  } catch (error) {
    console.error("[ESPN API] Error fetching EPL scoreboard:", error);
    return [];
  }
}

export async function syncNBAMatches(dates?: string[]): Promise<number> {
  console.log(`[SYNC] Syncing NBA matches for ${dates ? dates.join(', ') : "today"}...`);

  // Fetch all dates
  const allEvents: ESPNEvent[] = [];
  if (dates && dates.length > 0) {
    for (const date of dates) {
      const events = await fetchNBAScoreboard(date);
      allEvents.push(...events);
    }
  } else {
    allEvents.push(...await fetchNBAScoreboard());
  }
  
  const events = allEvents;
  let synced = 0;

  for (const event of events) {
    try {
      const competition = event.competitions[0];
      if (!competition) continue;

      const homeCompetitor = competition.competitors.find((c) => c.homeAway === "home");
      const awayCompetitor = competition.competitors.find((c) => c.homeAway === "away");

      if (!homeCompetitor || !awayCompetitor) continue;

      let homeTeam = await storage.getTeamByName(homeCompetitor.team.displayName);
      if (!homeTeam) {
        const teamData: InsertTeam = {
          name: homeCompetitor.team.displayName,
          shortCode: homeCompetitor.team.abbreviation,
          abbreviation: homeCompetitor.team.abbreviation,
          logo: homeCompetitor.team.logo || "",
          league: "NBA",
        };
        await storage.createTeam(teamData);
        homeTeam = await storage.getTeamByName(homeCompetitor.team.displayName);
      }

      let awayTeam = await storage.getTeamByName(awayCompetitor.team.displayName);
      if (!awayTeam) {
        const teamData: InsertTeam = {
          name: awayCompetitor.team.displayName,
          shortCode: awayCompetitor.team.abbreviation,
          abbreviation: awayCompetitor.team.abbreviation,
          logo: awayCompetitor.team.logo || "",
          league: "NBA",
        };
        await storage.createTeam(teamData);
        awayTeam = await storage.getTeamByName(awayCompetitor.team.displayName);
      }

      if (!homeTeam || !awayTeam) continue;

      const existingMatch = await storage.getMatchByExternalId(event.id);
      
      const matchStatus = competition.status.type.completed
        ? "FINAL"
        : competition.status.type.state === "in"
        ? "LIVE"
        : "SCHEDULED";

      const matchData: InsertMatch = {
        externalId: event.id,
        sport: "BASKETBALL",
        league: "NBA",
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        startTime: new Date(event.date),
        status: matchStatus,
        scoreHome: homeCompetitor.score ? parseInt(homeCompetitor.score) : 0,
        scoreAway: awayCompetitor.score ? parseInt(awayCompetitor.score) : 0,
      };

      if (existingMatch) {
        await storage.updateMatch(existingMatch.id, matchData);
        
        // Check if FINAL match needs grading (retroactive grading for matches that finished before auto-grade was implemented)
        if (matchStatus === 'FINAL') {
          const existingGrading = await storage.getGradingByMatchId(existingMatch.id);
          if (!existingGrading) {
            console.log(`[SYNC] Found ungraded FINAL match: ${awayCompetitor.team.abbreviation} @ ${homeCompetitor.team.abbreviation} - Triggering auto-grade`);
            await autoGradeMatch(existingMatch.id);
          }
        }
      } else {
        await storage.createMatch(matchData);
      }

      synced++;
    } catch (error) {
      console.error(`[SYNC] Error syncing NBA match ${event.id}:`, error);
    }
  }

  console.log(`[SYNC] Successfully synced ${synced} NBA matches`);
  return synced;
}

export async function syncEPLMatches(dates?: string[]): Promise<number> {
  console.log(`[SYNC] Syncing EPL matches for ${dates ? dates.join(', ') : "today"}...`);

  // Fetch all dates
  const allEvents: ESPNEvent[] = [];
  if (dates && dates.length > 0) {
    for (const date of dates) {
      const events = await fetchEPLScoreboard(date);
      allEvents.push(...events);
    }
  } else {
    allEvents.push(...await fetchEPLScoreboard());
  }
  
  const events = allEvents;
  let synced = 0;

  for (const event of events) {
    try {
      const competition = event.competitions[0];
      if (!competition) continue;

      const homeCompetitor = competition.competitors.find((c) => c.homeAway === "home");
      const awayCompetitor = competition.competitors.find((c) => c.homeAway === "away");

      if (!homeCompetitor || !awayCompetitor) continue;

      let homeTeam = await storage.getTeamByName(homeCompetitor.team.displayName);
      if (!homeTeam) {
        const teamData: InsertTeam = {
          name: homeCompetitor.team.displayName,
          shortCode: homeCompetitor.team.abbreviation,
          abbreviation: homeCompetitor.team.abbreviation,
          logo: homeCompetitor.team.logo || "",
          league: "EPL",
        };
        await storage.createTeam(teamData);
        homeTeam = await storage.getTeamByName(homeCompetitor.team.displayName);
      }

      let awayTeam = await storage.getTeamByName(awayCompetitor.team.displayName);
      if (!awayTeam) {
        const teamData: InsertTeam = {
          name: awayCompetitor.team.displayName,
          shortCode: awayCompetitor.team.abbreviation,
          abbreviation: awayCompetitor.team.abbreviation,
          logo: awayCompetitor.team.logo || "",
          league: "EPL",
        };
        await storage.createTeam(teamData);
        awayTeam = await storage.getTeamByName(awayCompetitor.team.displayName);
      }

      if (!homeTeam || !awayTeam) continue;

      const existingMatch = await storage.getMatchByExternalId(event.id);
      
      const matchStatus = competition.status.type.completed
        ? "FINAL"
        : competition.status.type.state === "in"
        ? "LIVE"
        : "SCHEDULED";

      const matchData: InsertMatch = {
        externalId: event.id,
        sport: "SOCCER",
        league: "EPL",
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        startTime: new Date(event.date),
        status: matchStatus,
        scoreHome: homeCompetitor.score ? parseInt(homeCompetitor.score) : 0,
        scoreAway: awayCompetitor.score ? parseInt(awayCompetitor.score) : 0,
      };

      if (existingMatch) {
        const oldStatus = existingMatch.status;
        const oldScoreHome = existingMatch.scoreHome;
        const oldScoreAway = existingMatch.scoreAway;
        
        await storage.updateMatch(existingMatch.id, matchData);
        
        // Broadcast score update if score changed
        const { broadcastScoreUpdate } = await import('./routes');
        if (oldScoreHome !== matchData.scoreHome || oldScoreAway !== matchData.scoreAway) {
          broadcastScoreUpdate(existingMatch.id);
        }
        
        // Auto-grade match if it just became FINAL
        if (oldStatus !== 'FINAL' && matchStatus === 'FINAL') {
          console.log(`[SYNC] EPL match completed: ${awayCompetitor.team.abbreviation} @ ${homeCompetitor.team.abbreviation} - Triggering auto-grade`);
          await autoGradeMatch(existingMatch.id);
        }
        
        // Check if FINAL match needs grading (retroactive grading for matches that finished before auto-grade was implemented)
        if (matchStatus === 'FINAL') {
          const existingGrading = await storage.getGradingByMatchId(existingMatch.id);
          if (!existingGrading) {
            console.log(`[SYNC] Found ungraded FINAL match: ${awayCompetitor.team.abbreviation} @ ${homeCompetitor.team.abbreviation} - Triggering auto-grade`);
            await autoGradeMatch(existingMatch.id);
          }
        }
      } else {
        await storage.createMatch(matchData);
      }

      synced++;
    } catch (error) {
      console.error(`[SYNC] Error syncing EPL match ${event.id}:`, error);
    }
  }

  console.log(`[SYNC] Successfully synced ${synced} EPL matches`);
  return synced;
}

export async function updateLiveScores(): Promise<void> {
  console.log("[SYNC] Updating live scores with BALLDONTLIE...");

  try {
    // Import here to avoid circular dependencies
    const { getNBAGames, parseBalldontlieStatus } = await import('./balldontlie-api');
    const { broadcastScoreUpdate } = await import('./routes');
    
    // Get today's games from BALLDONTLIE
    const today = new Date().toISOString().split('T')[0];
    const balldontlieGames = await getNBAGames([today]);
    
    console.log(`[SYNC] Retrieved ${balldontlieGames.length} NBA games from BALLDONTLIE`);
    
    // Update each game in our database
    for (const game of balldontlieGames) {
      try {
        // Find matching teams by name (BALLDONTLIE uses full_name which matches our team names)
        const homeTeam = await storage.getTeamByName(game.home_team.full_name);
        const awayTeam = await storage.getTeamByName(game.visitor_team.full_name);
        
        if (!homeTeam || !awayTeam) {
          console.log(`[SYNC] Skipping game - teams not found: ${game.home_team.abbreviation} vs ${game.visitor_team.abbreviation}`);
          continue;
        }
        
        // Find existing match by teams and date
        const allMatches = await storage.getMatches();
        const existingMatch = allMatches.find(m => 
          m.homeTeamId === homeTeam.id && 
          m.awayTeamId === awayTeam.id &&
          new Date(m.startTime).toDateString() === new Date(game.date).toDateString()
        );
        
        if (existingMatch) {
          const status = parseBalldontlieStatus(game);
          const oldStatus = existingMatch.status;
          const oldScoreHome = existingMatch.scoreHome;
          const oldScoreAway = existingMatch.scoreAway;
          const newScoreHome = game.home_team_score;
          const newScoreAway = game.visitor_team_score;
          
          await storage.updateMatch(existingMatch.id, {
            status,
            scoreHome: newScoreHome,
            scoreAway: newScoreAway,
          });
          
          // Broadcast score update if score changed
          if (oldScoreHome !== newScoreHome || oldScoreAway !== newScoreAway) {
            broadcastScoreUpdate(existingMatch.id);
          }
          
          // Auto-grade match if it just became FINAL
          if (oldStatus !== 'FINAL' && status === 'FINAL') {
            console.log(`[SYNC] Match completed: ${game.visitor_team.abbreviation} @ ${game.home_team.abbreviation} - Triggering auto-grade`);
            await autoGradeMatch(existingMatch.id);
          }
          
          // Check if FINAL match needs grading (retroactive grading for matches that finished before auto-grade was implemented)
          if (status === 'FINAL') {
            const existingGrading = await storage.getGradingByMatchId(existingMatch.id);
            if (!existingGrading) {
              console.log(`[SYNC] Found ungraded FINAL match: ${game.visitor_team.abbreviation} @ ${game.home_team.abbreviation} - Triggering auto-grade`);
              await autoGradeMatch(existingMatch.id);
            }
          }
          
          if (status === 'LIVE') {
            console.log(`[SYNC] Updated LIVE: ${game.visitor_team.abbreviation} @ ${game.home_team.abbreviation} - ${game.visitor_team_score}-${game.home_team_score} (${game.status})`);
          }
        }
      } catch (error) {
        console.error(`[SYNC] Error updating game ${game.id}:`, error);
      }
    }
    
    // Also sync EPL from ESPN (BALLDONTLIE EPL requires different tier)
    await syncEPLMatches();
  } catch (error) {
    console.error("[SYNC] Error updating live scores:", error);
  }
}

interface ESPNPlay {
  id: string;
  text: string;
  period: { number: number };
  clock?: { displayValue: string };
  scoreValue?: number;
  homeScore?: number;
  awayScore?: number;
  wallclock?: string;
  type?: { text: string };
}

interface ESPNSummary {
  plays?: ESPNPlay[];
  scoringPlays?: ESPNPlay[];
  header?: {
    competitions?: Array<{
      status?: {
        type?: {
          state?: string;
          completed?: boolean;
          description?: string;
        };
      };
    }>;
  };
}

export async function fetchNBAPlayByPlay(eventId: string): Promise<any[]> {
  try {
    const url = `${ESPN_BASE_URL}/basketball/nba/summary?event=${eventId}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      throw new Error(`ESPN API error: ${response.status}`);
    }

    const data: ESPNSummary = await response.json();
    const events: any[] = [];

    if (data.plays && data.plays.length > 0) {
      for (const play of data.plays) {
        const playType = play.type?.text || "";
        const eventTime = play.wallclock ? new Date(play.wallclock) : new Date();
        
        let eventType = "PLAY";
        if (playType.toLowerCase().includes("score") || playType.toLowerCase().includes("made")) {
          eventType = "SCORE";
        } else if (playType.toLowerCase().includes("end")) {
          eventType = "PERIOD_END";
        } else if (playType.toLowerCase().includes("timeout")) {
          eventType = "TIMEOUT";
        } else if (playType.toLowerCase().includes("run")) {
          eventType = "RUN";
        }

        events.push({
          espnId: play.id,
          eventType,
          description: play.text,
          period: play.period?.number,
          clock: play.clock?.displayValue,
          scoreHome: play.homeScore,
          scoreAway: play.awayScore,
          eventTime,
        });
      }
    } else if (data.scoringPlays) {
      for (const play of data.scoringPlays) {
        const eventTime = play.wallclock ? new Date(play.wallclock) : new Date();
        events.push({
          espnId: play.id,
          eventType: "SCORE",
          description: play.text,
          period: play.period?.number,
          clock: play.clock?.displayValue,
          scoreHome: play.homeScore,
          scoreAway: play.awayScore,
          eventTime,
        });
      }
    }

    const status = data.header?.competitions?.[0]?.status;
    if (status?.type?.completed) {
      events.push({
        espnId: `final-${eventId}`,
        eventType: "FINAL",
        description: `FINAL: ${status.type.description || "Game Complete"}`,
        period: 4,
        clock: "0:00",
        eventTime: new Date(),
      });
    }

    return events;
  } catch (error) {
    console.error(`[ESPN API] Error fetching NBA play-by-play for ${eventId}:`, error);
    return [];
  }
}

export async function fetchEPLPlayByPlay(eventId: string): Promise<any[]> {
  try {
    const url = `${ESPN_BASE_URL}/soccer/eng.1/summary?event=${eventId}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      throw new Error(`ESPN API error: ${response.status}`);
    }

    const data: ESPNSummary = await response.json();
    const events: any[] = [];

    if (data.plays && data.plays.length > 0) {
      for (const play of data.plays) {
        const playType = play.type?.text || "";
        const eventTime = play.wallclock ? new Date(play.wallclock) : new Date();
        
        let eventType = "PLAY";
        if (playType.toLowerCase().includes("goal")) {
          eventType = "SCORE";
        } else if (playType.toLowerCase().includes("half") || playType.toLowerCase().includes("end")) {
          eventType = "PERIOD_END";
        } else if (playType.toLowerCase().includes("card")) {
          eventType = "CARD";
        } else if (playType.toLowerCase().includes("substitution")) {
          eventType = "SUBSTITUTION";
        }

        events.push({
          espnId: play.id,
          eventType,
          description: play.text,
          period: play.period?.number,
          clock: play.clock?.displayValue,
          scoreHome: play.homeScore,
          scoreAway: play.awayScore,
          eventTime,
        });
      }
    } else if (data.scoringPlays) {
      for (const play of data.scoringPlays) {
        const eventTime = play.wallclock ? new Date(play.wallclock) : new Date();
        events.push({
          espnId: play.id,
          eventType: "SCORE",
          description: play.text,
          period: play.period?.number,
          clock: play.clock?.displayValue,
          scoreHome: play.homeScore,
          scoreAway: play.awayScore,
          eventTime,
        });
      }
    }

    const status = data.header?.competitions?.[0]?.status;
    if (status?.type?.completed) {
      events.push({
        espnId: `final-${eventId}`,
        eventType: "FINAL",
        description: `FINAL: ${status.type.description || "Match Complete"}`,
        period: 2,
        clock: "90:00",
        eventTime: new Date(),
      });
    }

    return events;
  } catch (error) {
    console.error(`[ESPN API] Error fetching EPL play-by-play for ${eventId}:`, error);
    return [];
  }
}

// Automatic grading function for completed matches
export async function autoGradeMatch(matchId: string): Promise<void> {
  try {
    const match = await storage.getMatch(matchId);
    if (!match) {
      console.log(`[AUTO-GRADE] Match ${matchId} not found`);
      return;
    }

    // Check if already graded
    const existingGrading = await storage.getGradingByMatchId(matchId);
    if (existingGrading) {
      console.log(`[AUTO-GRADE] Match ${matchId} already graded`);
      return;
    }

    // Determine winner from scores
    let officialResult: "HOME" | "AWAY" | "DRAW";
    if (match.scoreHome > match.scoreAway) {
      officialResult = "HOME";
    } else if (match.scoreAway > match.scoreHome) {
      officialResult = "AWAY";
    } else {
      officialResult = "DRAW";
    }

    // Update match with official result
    await storage.updateMatch(matchId, { officialResult });

    // Get prediction
    const prediction = await storage.getPredictionByMatchId(matchId);
    if (!prediction) {
      console.log(`[AUTO-GRADE] No prediction found for match ${matchId}`);
      return;
    }

    // Calculate if machine was correct
    const isMachineCorrect = 
      (prediction.machinePick === "HOME" && officialResult === "HOME") ||
      (prediction.machinePick === "AWAY" && officialResult === "AWAY") ||
      (prediction.machinePick === "DRAW" && officialResult === "DRAW");

    // Get teams for post-mortem
    const homeTeam = await storage.getTeam(match.homeTeamId);
    const awayTeam = await storage.getTeam(match.awayTeamId);

    // Generate post-mortem if Machine was wrong
    let postMortemAnalysis: string | undefined;
    if (!isMachineCorrect && homeTeam && awayTeam) {
      try {
        const { generatePostMortemAnalysis } = await import("./post-mortem-generator");
        postMortemAnalysis = await generatePostMortemAnalysis({
          match,
          prediction,
          homeTeamName: homeTeam.name,
          awayTeamName: awayTeam.name,
          actualWinner: officialResult,
        });
      } catch (error) {
        console.error("[AUTO-GRADE] Failed to generate post-mortem:", error);
        postMortemAnalysis = "The Machine's analysis system encountered an error while processing this result.";
      }
    }

    // Create grading record
    await storage.createGrading({
      matchId,
      isMachineCorrect,
      postMortemAnalysis,
      finalizedAt: new Date(),
    });

    // Update machine stats (streak tracking)
    const machineStats = await storage.getMachineStats();
    if (isMachineCorrect) {
      const newCurrentStreak = machineStats.currentStreak + 1;
      const newBestStreak = Math.max(newCurrentStreak, machineStats.bestStreak);
      await storage.updateMachineStats({
        currentStreak: newCurrentStreak,
        bestStreak: newBestStreak,
        totalCorrect: machineStats.totalCorrect + 1,
        totalGraded: machineStats.totalGraded + 1,
      });
    } else {
      await storage.updateMachineStats({
        currentStreak: 0,
        totalGraded: machineStats.totalGraded + 1,
      });
    }

    // Process user picks and award stars
    const picks = await storage.getPicksByMatch(matchId);
    
    const matchDate = new Date(match.startTime);
    const goldDate = new Date(Date.UTC(
      matchDate.getUTCFullYear(),
      matchDate.getUTCMonth(),
      matchDate.getUTCDate(),
      0, 0, 0, 0
    ));
    const dailyGold = await storage.getDailyGold(goldDate);

    // Import updateUserStars from rank-system
    const { updateUserStars } = await import("./rank-system");

    for (const pick of picks) {
      const userWasCorrect = 
        (pick.choice === "AGREE" && isMachineCorrect) ||
        (pick.choice === "DISAGREE" && !isMachineCorrect);

      const isGoldWinner = dailyGold?.winnerId === pick.userId && dailyGold?.claimedMatchId === matchId;
      await updateUserStars(pick.userId, userWasCorrect, isGoldWinner, {
        matchId,
        homeTeam: homeTeam?.name || "",
        awayTeam: awayTeam?.name || "",
      });
    }

    // Send notifications
    await notifyMatchEnded(matchId);

    console.log(`[AUTO-GRADE] Successfully graded match ${matchId}: ${officialResult} (Machine: ${isMachineCorrect ? "✓" : "✗"})`);
  } catch (error) {
    console.error(`[AUTO-GRADE] Error grading match ${matchId}:`, error);
  }
}
