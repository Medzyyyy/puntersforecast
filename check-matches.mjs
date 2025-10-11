import fetch from 'node-fetch';

async function checkMatches() {
  const today = new Date();
  console.log('🔍 Checking for upcoming matches in next 7 days...\n');
  
  for (let i = 0; i < 7; i++) {
    const checkDate = new Date(today);
    checkDate.setDate(today.getDate() + i);
    const dateStr = checkDate.toISOString().split('T')[0].replace(/-/g, '');
    
    // Check NBA
    const nbaUrl = `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${dateStr}`;
    const nbaRes = await fetch(nbaUrl);
    const nbaData = await nbaRes.json();
    
    if (nbaData.events?.length > 0) {
      console.log(`📅 ${checkDate.toDateString()} - NBA (${nbaData.events.length} games):`);
      nbaData.events.slice(0, 5).forEach(e => {
        const eventDate = new Date(e.date);
        const hoursFromNow = (eventDate - new Date()) / (1000 * 60 * 60);
        console.log(`  • ${e.name}`);
        console.log(`    Time: ${eventDate.toLocaleString()} (${hoursFromNow.toFixed(1)}h from now)`);
      });
      console.log('');
    }
    
    // Check EPL
    const eplUrl = `https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates=${dateStr}`;
    const eplRes = await fetch(eplUrl);
    const eplData = await eplRes.json();
    
    if (eplData.events?.length > 0) {
      console.log(`📅 ${checkDate.toDateString()} - EPL (${eplData.events.length} games):`);
      eplData.events.slice(0, 5).forEach(e => {
        const eventDate = new Date(e.date);
        const hoursFromNow = (eventDate - new Date()) / (1000 * 60 * 60);
        console.log(`  • ${e.name}`);
        console.log(`    Time: ${eventDate.toLocaleString()} (${hoursFromNow.toFixed(1)}h from now)`);
      });
      console.log('');
    }
  }
  
  console.log('✅ Check complete!');
}

checkMatches().catch(console.error);
