import https from 'https';

const BASKETBALL_API_KEY = process.env.API_SPORTS_BASKETBALL_KEY;
const GROQ_API_KEY = process.env.GROQ_API_KEY;

function makeBasketballRequest(endpoint) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'v1.basketball.api-sports.io',
      path: endpoint,
      method: 'GET',
      headers: { 'x-apisports-key': BASKETBALL_API_KEY }
    };
    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch (e) { reject(e); }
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
      temperature: 0.8,
      max_tokens: 3000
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
        try { resolve(JSON.parse(data)); }
        catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

async function generateEnhancedAnalysis() {
  try {
    console.log('🏀 CLEVELAND CAVALIERS vs DETROIT PISTONS');
    console.log('📰 PROFESSIONAL GAME ANALYSIS - POWERED BY GROQ AI');
    console.log('='.repeat(90));
    console.log('\n📊 Collecting comprehensive data...\n');

    // Get teams
    const clevelandSearch = await makeBasketballRequest('/teams?search=Cleveland');
    const cavaliers = clevelandSearch.response?.find(t => t.name.includes('Cavaliers'));
    
    const detroitSearch = await makeBasketballRequest('/teams?search=Detroit');
    const pistons = detroitSearch.response?.find(t => t.name.includes('Pistons'));

    // Get H2H and recent games
    const h2h = await makeBasketballRequest(`/games?h2h=${cavaliers.id}-${pistons.id}&last=10`);
    const cavGames = await makeBasketballRequest(`/games?team=${cavaliers.id}&season=2024-2025&last=10`);
    const pisGames = await makeBasketballRequest(`/games?team=${pistons.id}&season=2024-2025&last=10`);

    // Build structured data
    const h2hGames = h2h.response?.slice(0, 5).map(g => {
      const date = new Date(g.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      return {
        date,
        matchup: `${g.teams.away.name} @ ${g.teams.home.name}`,
        score: `${g.scores.away.total}-${g.scores.home.total}`,
        winner: g.scores.home.total > g.scores.away.total ? g.teams.home.name : g.teams.away.name
      };
    }) || [];

    const cavForm = cavGames.response?.slice(0, 5).map(g => {
      const isCavHome = g.teams.home.id === cavaliers.id;
      const cavScore = isCavHome ? g.scores.home.total : g.scores.away.total;
      const oppScore = isCavHome ? g.scores.away.total : g.scores.home.total;
      const opponent = isCavHome ? g.teams.away.name : g.teams.home.name;
      const won = cavScore > oppScore;
      return {
        opponent,
        score: `${cavScore}-${oppScore}`,
        result: won ? 'W' : 'L',
        margin: Math.abs(cavScore - oppScore)
      };
    }) || [];

    const pisForm = pisGames.response?.slice(0, 5).map(g => {
      const isPisHome = g.teams.home.id === pistons.id;
      const pisScore = isPisHome ? g.scores.home.total : g.scores.away.total;
      const oppScore = isPisHome ? g.scores.away.total : g.scores.home.total;
      const opponent = isPisHome ? g.teams.away.name : g.teams.home.name;
      const won = pisScore > oppScore;
      return {
        opponent,
        score: `${pisScore}-${oppScore}`,
        result: won ? 'W' : 'L',
        margin: Math.abs(pisScore - oppScore)
      };
    }) || [];

    // Check for latest game odds
    let oddsInfo = "No betting odds available for recent matchups in the API.";
    if (cavGames.response?.[0]) {
      const oddsCheck = await makeBasketballRequest(`/odds?game=${cavGames.response[0].id}`);
      if (oddsCheck.response?.length > 0) {
        oddsInfo = JSON.stringify(oddsCheck.response[0], null, 2);
      }
    }

    console.log('✅ Data collected!\n🤖 Generating professional analysis with Groq AI...\n');
    console.log('='.repeat(90));

    const analysisPrompt = `You are a senior NBA analyst for ESPN. Write a comprehensive pre-game analysis for Cleveland Cavaliers vs Detroit Pistons.

**HEAD-TO-HEAD HISTORY (Last 5 games):**
${h2hGames.map(g => `${g.date}: ${g.matchup} - Final: ${g.score} (${g.winner} won)`).join('\n')}

**CLEVELAND CAVALIERS - RECENT FORM (Last 5 games):**
${cavForm.map((g, i) => `${i + 1}. ${g.result} vs ${g.opponent} (${g.score}) - ${g.result === 'W' ? 'Won' : 'Lost'} by ${g.margin}`).join('\n')}

**DETROIT PISTONS - RECENT FORM (Last 5 games):**
${pisForm.map((g, i) => `${i + 1}. ${g.result} vs ${g.opponent} (${g.score}) - ${g.result === 'W' ? 'Won' : 'Lost'} by ${g.margin}`).join('\n')}

**BETTING ODDS:**
${oddsInfo}

Write a detailed analysis with these sections:

## 🏀 GAME PREVIEW
Brief overview of matchup significance

## 📊 TEAM FORM ANALYSIS
- Cavaliers current momentum and key trends
- Pistons current momentum and key trends
- Statistical insights

## 🔄 HEAD-TO-HEAD BREAKDOWN
Key takeaways from recent matchups between these teams

## 🏥 INJURY REPORT
*Note: The Basketball API does not provide injury data. In a real analysis, this section would include:*
- List of injured players for both teams
- Impact assessment of missing players
- Expected lineup changes
**For this analysis, assume both teams are at full strength unless you have general NBA knowledge suggesting otherwise.**

## 💰 BETTING INSIGHTS & ODDS ANALYSIS
${oddsInfo.includes('No betting') ? 
  'Odds data not available from the API. Typically would analyze: spread, moneyline, over/under, and value picks.' : 
  'Analyze the odds data provided and give betting recommendations'}

## 🎯 EXPERT PREDICTION
Your detailed prediction with:
- Final score prediction
- Key factors that will decide the game
- X-factors and players to watch

Use a professional, engaging tone like you're writing for ESPN or The Athletic. Be specific with insights.`;

    const groqResponse = await makeGroqRequest([
      { role: "system", content: "You are a professional NBA analyst providing expert game analysis for major sports networks." },
      { role: "user", content: analysisPrompt }
    ]);

    if (groqResponse.choices?.[0]) {
      console.log('\n' + groqResponse.choices[0].message.content);
      console.log('\n' + '='.repeat(90));
      console.log(`\n✅ Analysis Complete | Model: ${groqResponse.model} | Tokens: ${groqResponse.usage?.total_tokens}`);
      console.log('='.repeat(90));
    }

  } catch (error) {
    console.error('❌ Error:', error.message);
  }
}

generateEnhancedAnalysis();
