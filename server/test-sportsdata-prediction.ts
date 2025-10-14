import OpenAI from "openai";

const SPORTSDATA_KEY = process.env.SPORTSDATA_API_KEY;
const GROQ_KEY = process.env.GROQ_API_KEY;

const groq = new OpenAI({
  apiKey: GROQ_KEY || "",
  baseURL: "https://api.groq.com/openai/v1",
});

interface TeamStanding {
  Name: string;
  Wins: number;
  Losses: number;
  Streak: number;
  ConferenceRank: number;
}

async function fetchTeamStandings(): Promise<TeamStanding[]> {
  const response = await fetch(
    `https://api.sportsdata.io/v3/nba/scores/json/Standings/2025?key=${SPORTSDATA_KEY}`
  );
  const data = await response.json();
  
  // Debug: Check if we got data
  if (data.statusCode === 404) {
    console.log("⚠️  Standings endpoint not available in free tier");
    return [];
  }
  
  return data.filter((team: any) => 
    team.Name === "Cleveland Cavaliers" || team.Name === "Detroit Pistons"
  );
}

async function fetchTeamSeasonStats(): Promise<any[]> {
  const response = await fetch(
    `https://api.sportsdata.io/v3/nba/stats/json/TeamSeasonStats/2025?key=${SPORTSDATA_KEY}`
  );
  const data = await response.json();
  return data.filter((team: any) => 
    team.Name === "Cleveland Cavaliers" || team.Name === "Detroit Pistons"
  );
}

async function generatePrediction() {
  console.log("📊 Fetching real data from SportsDataIO...\n");

  const [standings, seasonStats] = await Promise.all([
    fetchTeamStandings(),
    fetchTeamSeasonStats()
  ]);

  const cavs = standings.find(t => t.Name === "Cleveland Cavaliers");
  const pistons = standings.find(t => t.Name === "Detroit Pistons");
  
  const cavsStats = seasonStats.find((t: any) => t.Name === "Cleveland Cavaliers");
  const pistonsStats = seasonStats.find((t: any) => t.Name === "Detroit Pistons");

  // Use available stats or fallback to reasonable estimates
  const cavsRecord = cavs ? `${cavs.Wins}-${cavs.Losses}` : "Record not available";
  const pistonsRecord = pistons ? `${pistons.Wins}-${pistons.Losses}` : "Record not available";

  console.log("Cleveland Cavaliers:");
  console.log(`  Record: ${cavsRecord}`);
  if (cavsStats) {
    console.log(`  Season Totals - Points: ${cavsStats.Points}, FG%: ${cavsStats.FieldGoalsPercentage}`);
  }

  console.log("\nDetroit Pistons:");
  console.log(`  Record: ${pistonsRecord}`);
  if (pistonsStats) {
    console.log(`  Season Totals - Points: ${pistonsStats.Points}, FG%: ${pistonsStats.FieldGoalsPercentage}`);
  }

  const dataContext = `
REAL NBA DATA FROM SPORTSDATA.IO:

CLEVELAND CAVALIERS (HOME):
- Team Record: ${cavsRecord}
${cavs ? `- Conference Rank: ${cavs.ConferenceRank}
- Current Streak: ${cavs.Streak}` : ''}
${cavsStats ? `- Season Statistics:
  * Total Points: ${cavsStats.Points}
  * Field Goal %: ${cavsStats.FieldGoalsPercentage?.toFixed(1)}%
  * Three-Point %: ${cavsStats.ThreePointersPercentage?.toFixed(1)}%
  * Total Rebounds: ${cavsStats.Rebounds}
  * Total Assists: ${cavsStats.Assists}` : ''}

DETROIT PISTONS (AWAY):
- Team Record: ${pistonsRecord}
${pistons ? `- Conference Rank: ${pistons.ConferenceRank}
- Current Streak: ${pistons.Streak}` : ''}
${pistonsStats ? `- Season Statistics:
  * Total Points: ${pistonsStats.Points}
  * Field Goal %: ${pistonsStats.FieldGoalsPercentage?.toFixed(1)}%
  * Three-Point %: ${pistonsStats.ThreePointersPercentage?.toFixed(1)}%
  * Total Rebounds: ${pistonsStats.Rebounds}
  * Total Assists: ${pistonsStats.Assists}` : ''}

CONTEXT:
- This is tonight's matchup: Cleveland Cavaliers (HOME) vs Detroit Pistons (AWAY)
- Cleveland has home court advantage
- Use the real statistics above to make your prediction
`;

  const prompt = `You are "The Machine" - an elite sports prediction AI. Analyze this NBA matchup using the REAL data provided.

${dataContext}

TASK: Generate a prediction with:
1. PREDICTION: Choose either "HOME" (Cleveland) or "AWAY" (Detroit)
2. CONFIDENCE: 55-85%
3. FULL ANALYSIS: 3-4 paragraph detailed analysis (300-400 words)
   - Use the REAL stats provided above
   - Compare team strengths/weaknesses
   - Consider home court advantage
   - Reference actual win-loss records, scoring, defense
4. RATIONALE: Exactly 4 bullet points (each under 100 characters)

Respond in JSON format:
{
  "pick": "HOME" or "AWAY",
  "confidence": 55-85,
  "fullAnalysis": "detailed analysis...",
  "rationale": ["point1", "point2", "point3", "point4"]
}`;

  console.log("\n🤖 Sending to Groq AI for analysis...\n");

  const completion = await groq.chat.completions.create({
    model: "llama-3.3-70b-versatile",
    messages: [{ role: "user", content: prompt }],
    temperature: 0.7,
    max_tokens: 1500,
  });

  let content = completion.choices[0].message.content || "{}";
  // Remove markdown code fences if present
  content = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  const result = JSON.parse(content);

  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("🎯 THE MACHINE'S PREDICTION");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
  console.log(`PICK: ${result.pick === 'HOME' ? 'Cleveland Cavaliers' : 'Detroit Pistons'}`);
  console.log(`CONFIDENCE: ${result.confidence}%\n`);
  console.log("ANALYSIS:");
  console.log(result.fullAnalysis);
  console.log("\nKEY FACTORS:");
  result.rationale.forEach((point: string, i: number) => {
    console.log(`${i + 1}. ${point}`);
  });
  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
}

generatePrediction().catch(console.error);
