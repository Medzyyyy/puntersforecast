import https from 'https';

const API_KEY = process.env.API_SPORTS_BASKETBALL_KEY;
const BASE_URL = 'v1.basketball.api-sports.io';

function makeRequest(endpoint) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: BASE_URL,
      path: endpoint,
      method: 'GET',
      headers: {
        'x-apisports-key': API_KEY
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

async function fetchAnalysis() {
  try {
    console.log('🏀 Fetching Cleveland Cavaliers vs Detroit Pistons Analysis...\n');

    // Find Cleveland Cavaliers
    console.log('📊 Searching for Cleveland Cavaliers...');
    const clevelandSearch = await makeRequest('/teams?search=Cleveland');
    const cavaliers = clevelandSearch.response?.find(t => t.name.includes('Cavaliers'));
    
    if (!cavaliers) {
      console.log('❌ Cleveland Cavaliers not found');
      return;
    }
    console.log(`✅ Found: ${cavaliers.name} (ID: ${cavaliers.id})`);

    // Find Detroit Pistons
    console.log('📊 Searching for Detroit Pistons...');
    const detroitSearch = await makeRequest('/teams?search=Detroit');
    const pistons = detroitSearch.response?.find(t => t.name.includes('Pistons'));
    
    if (!pistons) {
      console.log('❌ Detroit Pistons not found');
      return;
    }
    console.log(`✅ Found: ${pistons.name} (ID: ${pistons.id})\n`);

    // Get head-to-head games
    console.log('🔄 Fetching head-to-head matchups...');
    const h2h = await makeRequest(`/games?h2h=${cavaliers.id}-${pistons.id}`);
    
    if (h2h.response && h2h.response.length > 0) {
      console.log(`\n📅 RECENT HEAD-TO-HEAD GAMES (${h2h.response.length} games found):`);
      console.log('='.repeat(80));
      
      h2h.response.slice(0, 5).forEach((game, idx) => {
        const date = new Date(game.date).toLocaleDateString();
        const homeTeam = game.teams.home.name;
        const awayTeam = game.teams.away.name;
        const homeScore = game.scores.home.total;
        const awayScore = game.scores.away.total;
        const status = game.status.long;
        
        console.log(`\nGame ${idx + 1} - ${date} (${status})`);
        console.log(`  ${awayTeam}: ${awayScore || 'N/A'}`);
        console.log(`  ${homeTeam}: ${homeScore || 'N/A'}`);
        
        if (homeScore !== null && awayScore !== null) {
          const winner = homeScore > awayScore ? homeTeam : awayTeam;
          console.log(`  🏆 Winner: ${winner}`);
        }
      });
    } else {
      console.log('\n❌ No head-to-head games found');
    }

    // Get recent games for both teams
    console.log('\n\n📊 RECENT GAMES:');
    console.log('='.repeat(80));
    
    console.log(`\n${cavaliers.name}:`);
    const cavGames = await makeRequest(`/games?team=${cavaliers.id}&season=2024-2025`);
    if (cavGames.response && cavGames.response.length > 0) {
      cavGames.response.slice(0, 3).forEach((game, idx) => {
        const date = new Date(game.date).toLocaleDateString();
        const opponent = game.teams.home.id === cavaliers.id ? game.teams.away.name : game.teams.home.name;
        const cavScore = game.teams.home.id === cavaliers.id ? game.scores.home.total : game.scores.away.total;
        const oppScore = game.teams.home.id === cavaliers.id ? game.scores.away.total : game.scores.home.total;
        console.log(`  ${idx + 1}. ${date} vs ${opponent}: ${cavScore || 'N/A'} - ${oppScore || 'N/A'}`);
      });
    }

    console.log(`\n${pistons.name}:`);
    const pisGames = await makeRequest(`/games?team=${pistons.id}&season=2024-2025`);
    if (pisGames.response && pisGames.response.length > 0) {
      pisGames.response.slice(0, 3).forEach((game, idx) => {
        const date = new Date(game.date).toLocaleDateString();
        const opponent = game.teams.home.id === pistons.id ? game.teams.away.name : game.teams.home.name;
        const pisScore = game.teams.home.id === pistons.id ? game.scores.home.total : game.scores.away.total;
        const oppScore = game.teams.home.id === pistons.id ? game.scores.away.total : game.scores.home.total;
        console.log(`  ${idx + 1}. ${date} vs ${opponent}: ${pisScore || 'N/A'} - ${oppScore || 'N/A'}`);
      });
    }

    // Get team statistics
    console.log('\n\n📈 TEAM STATISTICS:');
    console.log('='.repeat(80));
    
    const cavStats = await makeRequest(`/statistics?team=${cavaliers.id}&season=2024-2025`);
    if (cavStats.response && cavStats.response.games) {
      console.log(`\n${cavaliers.name}:`);
      console.log(`  Games Played: ${cavStats.response.games.played.total || 'N/A'}`);
      console.log(`  Wins: ${cavStats.response.games.wins.total || 'N/A'}`);
      console.log(`  Losses: ${cavStats.response.games.loses.total || 'N/A'}`);
    }

    const pisStats = await makeRequest(`/statistics?team=${pistons.id}&season=2024-2025`);
    if (pisStats.response && pisStats.response.games) {
      console.log(`\n${pistons.name}:`);
      console.log(`  Games Played: ${pisStats.response.games.played.total || 'N/A'}`);
      console.log(`  Wins: ${pisStats.response.games.wins.total || 'N/A'}`);
      console.log(`  Losses: ${pisStats.response.games.loses.total || 'N/A'}`);
    }

    console.log('\n\n✅ Analysis complete!');
    console.log('='.repeat(80));

  } catch (error) {
    console.error('❌ Error:', error.message);
    if (error.response) {
      console.error('Response:', error.response);
    }
  }
}

fetchAnalysis();
