import { getTeamTopPlayers } from './services/api-sports-basketball';

async function testRosterAPI() {
  console.log('=== TESTING ROSTER API ===\n');
  
  console.log('Testing: Golden State Warriors');
  const warriorsRoster = await getTeamTopPlayers('Golden State Warriors', '12', 5);
  console.log('Warriors roster:', warriorsRoster);
  console.log('');
  
  console.log('Testing: LA Clippers');
  const clippersRoster = await getTeamTopPlayers('LA Clippers', '12', 5);
  console.log('Clippers roster:', clippersRoster);
  console.log('');
  
  console.log('Testing: Los Angeles Clippers');
  const clippersRoster2 = await getTeamTopPlayers('Los Angeles Clippers', '12', 5);
  console.log('Clippers roster (full name):', clippersRoster2);
  
  process.exit(0);
}

testRosterAPI().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
