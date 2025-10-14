import OpenAI from "openai";

const API_SPORTS_KEY = process.env.API_SPORTS_BASKETBALL_KEY;
const GROQ_API_KEY = process.env.GROQ_API_KEY;

if (!API_SPORTS_KEY) {
  console.error("❌ API_SPORTS_BASKETBALL_KEY not found in environment");
  process.exit(1);
}

interface TeamData {
  id: number;
  name: string;
  logo: string;
}

interface InjuryData {
  player: {
    id: number;
    name: string;
  };
  type: string;
  reason: string;
}

interface GameData {
  id: number;
  date: string;
  scores: {
    home: { total: number };
    away: { total: number };
  };
  teams: {
    home: TeamData;
    away: TeamData;
  };
}

interface TeamStats {
  games: number;
  wins: number;
  losses: number;
  points: { for: number; against: number };
}

const rapidApiHeaders = {
  'x-rapidapi-host': 'api-basketball.p.rapidapi.com',
  'x-rapidapi-key': API_SPORTS_KEY
};

async function searchTeam(teamName: string): Promise<TeamData | null> {
  try {
    const url = `https://api-basketball.p.rapidapi.com/teams?search=${encodeURIComponent(teamName)}`;
    const response = await fetch(url, { headers: rapidApiHeaders });
    const data = await response.json();
    
    console.log(`[DEBUG] Searching for "${teamName}":`, JSON.stringify(data, null, 2));
    
    if (data.response && data.response.length > 0) {
      return data.response[0];
    }
    return null;
  } catch (error) {
    console.error('Team search error:', error);
    return null;
  }
}

async function getTeamInjuries(teamId: number, season: string = '2024-2025'): Promise<InjuryData[]> {
  try {
    const url = `https://api-basketball.p.rapidapi.com/injuries?team=${teamId}&season=${season}`;
    const response = await fetch(url, { headers: rapidApiHeaders });
    const data = await response.json();
    
    return data.response || [];
  } catch (error) {
    console.error('Injuries error:', error);
    return [];
  }
}

async function getRecentGames(teamId: number, last: number = 5): Promise<GameData[]> {
  try {
    const url = `https://api-basketball.p.rapidapi.com/games?team=${teamId}&season=2024-2025&last=${last}`;
    const response = await fetch(url, { headers: rapidApiHeaders });
    const data = await response.json();
    
    return data.response || [];
  } catch (error) {
    console.error('Recent games error:', error);
    return [];
  }
}

async function getTeamStatistics(teamId: number, season: string = '2024-2025'): Promise<TeamStats | null> {
  try {
    const url = `https://api-basketball.p.rapidapi.com/teams/statistics?id=${teamId}&season=${season}`;
    const response = await fetch(url, { headers: rapidApiHeaders });
    const data = await response.json();
    
    if (data.response) {
      return data.response;
    }
    return null;
  } catch (error) {
    console.error('Team stats error:', error);
    return null;
  }
}

function calculateRecentForm(games: GameData[], teamId: number): { record: string; streak: string } {
  if (games.length === 0) return { record: 'N/A', streak: 'N/A' };
  
  let wins = 0;
  let losses = 0;
  let currentStreak = 0;
  let streakType = '';
  
  games.forEach((game, idx) => {
    const isHome = game.teams.home.id === teamId;
    const teamScore = isHome ? game.scores.home.total : game.scores.away.total;
    const oppScore = isHome ? game.scores.away.total : game.scores.home.total;
    const won = teamScore > oppScore;
    
    if (won) {
      wins++;
      if (idx === 0) {
        streakType = 'W';
        currentStreak = 1;
      } else if (streakType === 'W') {
        currentStreak++;
      }
    } else {
      losses++;
      if (idx === 0) {
        streakType = 'L';
        currentStreak = 1;
      } else if (streakType === 'L') {
        currentStreak++;
      }
    }
  });
  
  return {
    record: `${wins}-${losses}`,
    streak: currentStreak > 0 ? `${currentStreak}${streakType}` : 'N/A'
  };
}

async function generatePrediction() {
  console.log("🏀 Fetching real NBA data from API-Sports Basketball...\n");
  
  // Search for teams
  const [cavsTeam, pistonsTeam] = await Promise.all([
    searchTeam("Cleveland Cavaliers"),
    searchTeam("Detroit Pistons")
  ]);
  
  if (!cavsTeam || !pistonsTeam) {
    console.error("❌ Could not find teams");
    process.exit(1);
  }
  
  console.log(`✅ Found teams: ${cavsTeam.name} (ID: ${cavsTeam.id}), ${pistonsTeam.name} (ID: ${pistonsTeam.id})`);
  
  // Fetch all data in parallel
  const [
    cavsInjuries,
    pistonsInjuries,
    cavsRecentGames,
    pistonsRecentGames,
    cavsStats,
    pistonsStats
  ] = await Promise.all([
    getTeamInjuries(cavsTeam.id),
    getTeamInjuries(pistonsTeam.id),
    getRecentGames(cavsTeam.id, 5),
    getRecentGames(pistonsTeam.id, 5),
    getTeamStatistics(cavsTeam.id),
    getTeamStatistics(pistonsTeam.id)
  ]);
  
  const cavsForm = calculateRecentForm(cavsRecentGames, cavsTeam.id);
  const pistonsForm = calculateRecentForm(pistonsRecentGames, pistonsTeam.id);
  
  // Display the data
  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("📊 CLEVELAND CAVALIERS (HOME)");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`Recent Form (Last 5): ${cavsForm.record} (${cavsForm.streak} streak)`);
  if (cavsStats) {
    console.log(`Season: ${cavsStats.games} games, ${cavsStats.wins}W-${cavsStats.losses}L`);
    console.log(`PPG: ${(cavsStats.points.for / cavsStats.games).toFixed(1)} | Opp PPG: ${(cavsStats.points.against / cavsStats.games).toFixed(1)}`);
  }
  console.log(`\n🏥 Injuries (${cavsInjuries.length}):`);
  if (cavsInjuries.length === 0) {
    console.log("  ✅ No reported injuries");
  } else {
    cavsInjuries.forEach(inj => {
      console.log(`  - ${inj.player.name}: ${inj.type} (${inj.reason})`);
    });
  }
  
  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("📊 DETROIT PISTONS (AWAY)");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`Recent Form (Last 5): ${pistonsForm.record} (${pistonsForm.streak} streak)`);
  if (pistonsStats) {
    console.log(`Season: ${pistonsStats.games} games, ${pistonsStats.wins}W-${pistonsStats.losses}L`);
    console.log(`PPG: ${(pistonsStats.points.for / pistonsStats.games).toFixed(1)} | Opp PPG: ${(pistonsStats.points.against / pistonsStats.games).toFixed(1)}`);
  }
  console.log(`\n🏥 Injuries (${pistonsInjuries.length}):`);
  if (pistonsInjuries.length === 0) {
    console.log("  ✅ No reported injuries");
  } else {
    pistonsInjuries.forEach(inj => {
      console.log(`  - ${inj.player.name}: ${inj.type} (${inj.reason})`);
    });
  }
  
  // Build context for AI
  const dataContext = `
REAL NBA DATA FROM API-SPORTS BASKETBALL:

CLEVELAND CAVALIERS (HOME):
- Recent Form: ${cavsForm.record} in last 5 games (${cavsForm.streak} streak)
${cavsStats ? `- Season Record: ${cavsStats.wins}W-${cavsStats.losses}L (${cavsStats.games} games)
- Points Per Game: ${(cavsStats.points.for / cavsStats.games).toFixed(1)}
- Opponent Points Per Game: ${(cavsStats.points.against / cavsStats.games).toFixed(1)}` : ''}
- Injuries: ${cavsInjuries.length === 0 ? 'None reported (full strength)' : cavsInjuries.map(i => `${i.player.name} (${i.type})`).join(', ')}

DETROIT PISTONS (AWAY):
- Recent Form: ${pistonsForm.record} in last 5 games (${pistonsForm.streak} streak)
${pistonsStats ? `- Season Record: ${pistonsStats.wins}W-${pistonsStats.losses}L (${pistonsStats.games} games)
- Points Per Game: ${(pistonsStats.points.for / pistonsStats.games).toFixed(1)}
- Opponent Points Per Game: ${(pistonsStats.points.against / pistonsStats.games).toFixed(1)}` : ''}
- Injuries: ${pistonsInjuries.length === 0 ? 'None reported (full strength)' : pistonsInjuries.map(i => `${i.player.name} (${i.type})`).join(', ')}

CONTEXT:
- Cleveland has home court advantage
- Recent form and injuries are critical factors
- Use the real statistics above to make your prediction
`;
  
  const prompt = `You are "The Machine" - an elite sports prediction AI. Analyze this NBA matchup using the REAL data provided.

${dataContext}

Provide your prediction in this EXACT format:

PICK: [Team Name]
CONFIDENCE: [60-95]%

ANALYSIS:
[2-3 paragraphs explaining your reasoning, focusing on recent form, injuries, and key matchup factors]

KEY FACTORS:
1. [Factor 1]
2. [Factor 2]
3. [Factor 3]
4. [Factor 4]

Be decisive and analytical. Focus on what the data tells you.`;

  console.log("\n🤖 Sending to Groq AI for analysis...\n");
  
  if (!GROQ_API_KEY) {
    console.error("❌ GROQ_API_KEY not found");
    return;
  }
  
  const groq = new OpenAI({
    apiKey: GROQ_API_KEY,
    baseURL: "https://api.groq.com/openai/v1",
  });
  
  const completion = await groq.chat.completions.create({
    messages: [{ role: "user", content: prompt }],
    model: "llama-3.3-70b-versatile",
    temperature: 0.7,
    max_tokens: 1000,
  });
  
  const prediction = completion.choices[0]?.message?.content || "No prediction generated";
  
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("🎯 THE MACHINE'S PREDICTION (API-SPORTS DATA)");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
  console.log(prediction);
  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
}

generatePrediction().catch(console.error);
