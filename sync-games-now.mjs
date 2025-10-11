import { syncNBAMatches } from './server/sports-api.js';

async function syncToday() {
  const today = new Date().toISOString().split('T')[0].replace(/-/g, '');
  console.log(`🔄 Syncing NBA games for ${today}...`);
  
  const count = await syncNBAMatches([today]);
  console.log(`✅ Synced ${count} NBA games`);
}

syncToday().catch(console.error);
