import https from 'https';

const BASKETBALL_API_KEY = process.env.API_SPORTS_BASKETBALL_KEY;
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const BASKETBALL_BASE_URL = 'v1.basketball.api-sports.io';

function makeBasketballRequest(endpoint) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: BASKETBALL_BASE_URL,
      path: endpoint,
      method: 'GET',
      headers: {
        'x-apisports-key': BASKETBALL_API_KEY
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);
    req.end();
  });
}

function makeGroqRequest(messages) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages: messages,
      temperature: 0.7,
      max_tokens: 2000
    });

    const options = {
      hostname: 'api.groq.com',
      path: '/openai/v1/chat/completions',
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${GROQ_API_KEY}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

async function generateAnalysis() {
  try {
    console.log('🏀 CLEVELAND CAVALIERS vs DETROIT PISTONS - AI POWERED ANALYSIS');
    console.log('='.repeat(80));
    console.log('\n📊 Fetching data from API-Sports Basketball...\n');

    // Get teams
    const clevelandSearch = await makeBasketballRequest('/teams?search=Cleveland');
    const cavaliers = clevelandSearch.response?.find(t => t.name.includes('Cavaliers'));
    
    const detroitSearch = await makeBasketballRequest('/teams?search=Detroit');
    const pistons = detroitSearch.response?.find(t => t.name.includes('Pistons'));

    if (!cavaliers || !pistons) {
      console.log('❌ Could not find teams');
      return;
    }

    // Get recent head-to-head
    const h2h = await makeBasketballRequest(`/games?h2h=${cavaliers.id}-${pistons.id}&last=5`);
    
    // Get recent games for both teams
    const cavGames = await makeBasketballRequest(`/games?team=${cavaliers.id}&season=2024-2025&last=5`);
    const pisGames = await makeBasketballRequest(`/games?team=${pistons.id}&season=2024-2025&last=5`);
    
    // Get team statistics
    const cavStats = await makeBasketballRequest(`/statistics?team=${cavaliers.id}&season=2024-2025`);
    const pisStats = await makeBasketballRequest(`/statistics?team=${pistons.id}&season=2024-2025`);

    // Try to get odds for latest game
    let oddsData = null;
    if (cavGames.response && cavGames.response.length > 0) {
      const latestGame = cavGames.response[0];
      const oddsResponse = await makeBasketballRequest(`/odds?game=${latestGame.id}`);
      if (oddsResponse.response && oddsResponse.response.length > 0) {
        oddsData = oddsResponse.response;
      }
    }

    // Prepare data summary for AI
    const dataForAI = {
      teams: {
        cavaliers: {
          name: cavaliers.name,
          logo: cavaliers.logo,
          stats: cavStats.response
        },
        pistons: {
          name: pistons.name,
          logo: pistons.logo,
          stats: pisStats.response
        }
      },
      headToHead: h2h.response?.slice(0, 5).map(g => ({
        date: g.date,
        homeTeam: g.teams.home.name,
        awayTeam: g.teams.away.name,
        homeScore: g.scores.home.total,
        awayScore: g.scores.away.total,
        status: g.status.long
      })),
      recentForm: {
        cavaliers: cavGames.response?.slice(0, 5).map(g => ({
          date: g.date,
          opponent: g.teams.home.id === cavaliers.id ? g.teams.away.name : g.teams.home.name,
          score: `${g.teams.home.id === cavaliers.id ? g.scores.home.total : g.scores.away.total} - ${g.teams.home.id === cavaliers.id ? g.scores.away.total : g.scores.home.total}`,
          result: (g.teams.home.id === cavaliers.id && g.scores.home.total > g.scores.away.total) || 
                  (g.teams.away.id === cavaliers.id && g.scores.away.total > g.scores.home.total) ? 'W' : 'L'
        })),
        pistons: pisGames.response?.slice(0, 5).map(g => ({
          date: g.date,
          opponent: g.teams.home.id === pistons.id ? g.teams.away.name : g.teams.home.name,
          score: `${g.teams.home.id === pistons.id ? g.scores.home.total : g.scores.away.total} - ${g.teams.home.id === pistons.id ? g.scores.away.total : g.scores.home.total}`,
          result: (g.teams.home.id === pistons.id && g.scores.home.total > g.scores.away.total) || 
                  (g.teams.away.id === pistons.id && g.scores.away.total > g.scores.home.total) ? 'W' : 'L'
        }))
      },
      odds: oddsData
    };

    console.log('✅ Data fetched successfully!\n');
    console.log('🤖 Generating AI-powered analysis with Groq...\n');
    console.log('='.repeat(80));

    // Create prompt for Groq
    const prompt = `You are a professional sports analyst. Analyze the following basketball matchup data between Cleveland Cavaliers and Detroit Pistons.

DATA:
${JSON.stringify(dataForAI, null, 2)}

Create a comprehensive game analysis in the style of ESPN or Bleacher Report. Include:

1. **GAME PREVIEW**: Brief overview of the matchup
2. **TEAM FORM ANALYSIS**: Analyze recent performance of both teams
3. **HEAD-TO-HEAD HISTORY**: Key insights from recent matchups
4. **KEY STATISTICS**: Important stats comparison
5. **INJURY REPORT**: Note that injury data is not available in the API, but mention this would be a key factor to watch
6. **BETTING INSIGHTS**: ${oddsData ? 'Analyze the odds data provided' : 'Note that odds data is not currently available for this matchup'}
7. **PREDICTION**: Your expert prediction with reasoning

Format the response with clear headers and professional sports journalism style. Be detailed and insightful.`;

    const groqResponse = await makeGroqRequest([
      {
        role: "system",
        content: "You are an expert basketball analyst providing professional game analysis and predictions."
      },
      {
        role: "user",
        content: prompt
      }
    ]);

    if (groqResponse.choices && groqResponse.choices[0]) {
      console.log('\n📝 AI ANALYSIS:\n');
      console.log(groqResponse.choices[0].message.content);
      console.log('\n' + '='.repeat(80));
      console.log('✅ Analysis complete!');
      console.log(`📊 Model used: ${groqResponse.model}`);
      console.log(`⚡ Tokens used: ${groqResponse.usage?.total_tokens || 'N/A'}`);
    } else {
      console.log('❌ No analysis generated');
    }

  } catch (error) {
    console.error('❌ Error:', error.message);
    if (error.stack) {
      console.error(error.stack);
    }
  }
}

generateAnalysis();
