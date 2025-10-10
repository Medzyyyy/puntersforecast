import fetch from 'node-fetch';

const SPORTSDB_API_KEY = process.env.SPORTSDB_API_KEY || '3';
const BASE_URL = 'https://www.thesportsdb.com/api/v1/json';

export interface TeamStats {
  teamId: string;
  teamName: string;
  formed: string;
  league: string;
  description: string;
  badge: string;
  recentForm?: string[];
}

export interface PlayerInfo {
  playerId: string;
  playerName: string;
  position: string;
  thumbnail: string;
}

export async function getTeamInfo(teamName: string, league: 'NBA' | 'English Premier League'): Promise<TeamStats | null> {
  try {
    const url = `${BASE_URL}/${SPORTSDB_API_KEY}/searchteams.php?t=${encodeURIComponent(teamName)}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`[SPORTSDB-API] Error: ${response.status} ${response.statusText}`);
      return null;
    }

    const data = await response.json() as any;
    
    if (!data.teams || data.teams.length === 0) {
      return null;
    }

    const team = data.teams.find((t: any) => t.strLeague === league) || data.teams[0];
    
    return {
      teamId: team.idTeam,
      teamName: team.strTeam,
      formed: team.intFormedYear,
      league: team.strLeague,
      description: team.strDescriptionEN || '',
      badge: team.strBadge || '',
    };
  } catch (error) {
    console.error('[SPORTSDB-API] Team info error:', error);
    return null;
  }
}

export async function getTeamLastResults(teamId: string, count: number = 5): Promise<string[]> {
  try {
    const url = `${BASE_URL}/${SPORTSDB_API_KEY}/eventslast.php?id=${teamId}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      return [];
    }

    const data = await response.json() as any;
    
    if (!data.results || data.results.length === 0) {
      return [];
    }

    return data.results.slice(0, count).map((event: any) => {
      const homeScore = parseInt(event.intHomeScore);
      const awayScore = parseInt(event.intAwayScore);
      const isHome = event.idHomeTeam === teamId;
      
      if (isNaN(homeScore) || isNaN(awayScore)) {
        return 'N/A';
      }

      if (isHome) {
        return homeScore > awayScore ? 'W' : homeScore < awayScore ? 'L' : 'D';
      } else {
        return awayScore > homeScore ? 'W' : awayScore < homeScore ? 'L' : 'D';
      }
    });
  } catch (error) {
    console.error('[SPORTSDB-API] Team results error:', error);
    return [];
  }
}

export async function getTeamPlayers(teamName: string): Promise<PlayerInfo[]> {
  try {
    const url = `${BASE_URL}/${SPORTSDB_API_KEY}/searchplayers.php?t=${encodeURIComponent(teamName)}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      return [];
    }

    const data = await response.json() as any;
    
    if (!data.player || data.player.length === 0) {
      return [];
    }

    return data.player.slice(0, 5).map((player: any) => ({
      playerId: player.idPlayer,
      playerName: player.strPlayer,
      position: player.strPosition || 'Unknown',
      thumbnail: player.strThumb || '',
    }));
  } catch (error) {
    console.error('[SPORTSDB-API] Team players error:', error);
    return [];
  }
}
