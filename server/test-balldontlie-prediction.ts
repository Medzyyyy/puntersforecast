import OpenAI from "openai";

const BALLDONTLIE_KEY = process.env.BALLDONTLIE_API_KEY;
const GROQ_API_KEY = process.env.GROQ_API_KEY;

if (!BALLDONTLIE_KEY) {
  console.error("❌ BALLDONTLIE_API_KEY not found");
  process.exit(1);
}

interface Team {
  id: number;
  name: string;
  full_name: string;
  abbreviation: string;
}

interface Game {
  id: number;
  date: string;
  home_team: Team;
  visitor_team: Team;
  home_team_score: number;
  visitor_team_score: number;
  status: string;
}

interface PlayerStats {
  player: {
    id: number;
    first_name: string;
    last_name: string;
  };
  pts: number;
  reb: number;
  ast: number;
  min: string;
}

interface Injury {
  player: {
    id: number;
    first_name: string;
    last_name: string;
  };
  return_date: string | null;
  description: string;
  status: string;
}

const headers = {
  'Authorization': BALLDONTLIE_KEY
};

async function searchTeam(teamName: string): Promise<Team | null> {
  try {
    const url = `https://api.balldontlie.io/v1/teams?search=${encodeURIComponent(teamName)}`;
    const response = await fetch(url, { headers });
    const data = await response.json();
    
    if (data.data && data.data.length > 0) {
      return data.data[0];
    }
    return null;
  } catch (error) {
    console.error('Team search error:', error);
    return null;
  }
}

async function getRecentGames(teamId: number, count: number = 5): Promise<Game[]> {
  try {
    const url = `https://api.balldontlie.io/v1/games?seasons[]=2024&team_ids[]=${teamId}&per_page=${count}`;
    const response = await fetch(url, { headers });
    const data = await response.json();
    
    return data.data || [];
  } catch (error) {
    console.error('Recent games error:', error);
    return [];
  }
}

async function getTeamInjuries(teamId: number): Promise<Injury[]> {
  try {
    const url = `https://api.balldontlie.io/v1/player_injuries?team_ids[]=${teamId}`;
    const response = await fetch(url, { headers });
    const data = await response.json();
    
    return data.data || [];
  } catch (error) {
    console.error('Injuries error:', error);
    return [];
  }
}

function calculateForm(games: Game[], teamId: number): { record: string; streak: string; avgPpg: number; avgOppPpg: number } {
  if (games.length === 0) return { record: 'N/A', streak: 'N/A', avgPpg: 0, avgOppPpg: 0 };
  
  let wins = 0;
  let losses = 0;
  let totalPoints = 0;
  let totalOppPoints = 0;
  let currentStreak = 0;
  let streakType = '';
  
  games.forEach((game, idx) => {
    const isHome = game.home_team.id === teamId;
    const teamScore = isHome ? game.home_team_score : game.visitor_team_score;
    const oppScore = isHome ? game.visitor_team_score : game.home_team_score;
    const won = teamScore > oppScore;
    
    totalPoints += teamScore;
    totalOppPoints += oppScore;
    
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
    streak: currentStreak > 0 ? `${currentStreak}${streakType}` : 'N/A',
    avgPpg: totalPoints / games.length,
    avgOppPpg: totalOppPoints / games.length
  };
}

async function generatePrediction() {
  console.log("🏀 Fetching NBA data from BALLDONTLIE...\n");
  
  const [cavsTeam, pistonsTeam] = await Promise.all([
    searchTeam("Cleveland Cavaliers"),
    searchTeam("Detroit Pistons")
  ]);
  
  if (!cavsTeam || !pistonsTeam) {
    console.error("❌ Could not find teams");
    process.exit(1);
  }
  
  console.log(`✅ Found teams: ${cavsTeam.full_name} (ID: ${cavsTeam.id}), ${pistonsTeam.full_name} (ID: ${pistonsTeam.id})`);
  
  const [cavsGames, pistonsGames, cavsInjuries, pistonsInjuries] = await Promise.all([
    getRecentGames(cavsTeam.id, 5),
    getRecentGames(pistonsTeam.id, 5),
    getTeamInjuries(cavsTeam.id),
    getTeamInjuries(pistonsTeam.id)
  ]);
  
  const cavsForm = calculateForm(cavsGames, cavsTeam.id);
  const pistonsForm = calculateForm(pistonsGames, pistonsTeam.id);
  
  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("📊 CLEVELAND CAVALIERS (HOME)");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`Recent Form (Last 5): ${cavsForm.record} (${cavsForm.streak} streak)`);
  console.log(`Avg PPG (Last 5): ${cavsForm.avgPpg.toFixed(1)} | Opp PPG: ${cavsForm.avgOppPpg.toFixed(1)}`);
  console.log(`\n🏥 Injuries (${cavsInjuries.length}):`);
  if (cavsInjuries.length === 0) {
    console.log("  ✅ No reported injuries");
  } else {
    cavsInjuries.forEach(inj => {
      console.log(`  - ${inj.player.first_name} ${inj.player.last_name}: ${inj.status} (${inj.description})`);
    });
  }
  
  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("📊 DETROIT PISTONS (AWAY)");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`Recent Form (Last 5): ${pistonsForm.record} (${pistonsForm.streak} streak)`);
  console.log(`Avg PPG (Last 5): ${pistonsForm.avgPpg.toFixed(1)} | Opp PPG: ${pistonsForm.avgOppPpg.toFixed(1)}`);
  console.log(`\n🏥 Injuries (${pistonsInjuries.length}):`);
  if (pistonsInjuries.length === 0) {
    console.log("  ✅ No reported injuries");
  } else {
    pistonsInjuries.forEach(inj => {
      console.log(`  - ${inj.player.first_name} ${inj.player.last_name}: ${inj.status} (${inj.description})`);
    });
  }
  
  const dataContext = `
REAL NBA DATA FROM BALLDONTLIE:

CLEVELAND CAVALIERS (HOME):
- Recent Form: ${cavsForm.record} in last 5 games (${cavsForm.streak} streak)
- Avg Points Per Game (Last 5): ${cavsForm.avgPpg.toFixed(1)}
- Avg Opponent Points (Last 5): ${cavsForm.avgOppPpg.toFixed(1)}
- Injuries: ${cavsInjuries.length === 0 ? 'None - Full strength roster' : cavsInjuries.map(i => `${i.player.first_name} ${i.player.last_name} (${i.status})`).join(', ')}

DETROIT PISTONS (AWAY):
- Recent Form: ${pistonsForm.record} in last 5 games (${pistonsForm.streak} streak)
- Avg Points Per Game (Last 5): ${pistonsForm.avgPpg.toFixed(1)}
- Avg Opponent Points (Last 5): ${pistonsForm.avgOppPpg.toFixed(1)}
- Injuries: ${pistonsInjuries.length === 0 ? 'None - Full strength roster' : pistonsInjuries.map(i => `${i.player.first_name} ${i.player.last_name} (${i.status})`).join(', ')}

CONTEXT:
- Cleveland has home court advantage
- Recent form (last 5 games) is a strong indicator of current team performance
- Injuries significantly impact team performance
- Use this real data to make your prediction
`;

  const prompt = `You are "The Machine" - an elite sports prediction AI for PuntersForecast. Analyze this NBA matchup using REAL data from BALLDONTLIE.

${dataContext}

Provide your prediction in this EXACT format:

PICK: [Team Name]
CONFIDENCE: [60-95]%

ANALYSIS:
[2-3 paragraphs explaining your reasoning. Focus on recent form, key injuries, offensive/defensive trends, and home court advantage. Be analytical and decisive.]

KEY FACTORS:
1. [Factor 1]
2. [Factor 2]
3. [Factor 3]
4. [Factor 4]

Be confident and data-driven. This prediction will be shown to real users.`;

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
  console.log("🎯 THE MACHINE'S PREDICTION (BALLDONTLIE DATA)");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
  console.log(prediction);
  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
}

generatePrediction().catch(console.error);
