import { batchGeneratePredictions } from './prediction-engine';
import { storage } from './storage';

async function testPredictionGeneration() {
  console.log('=== TESTING PREDICTION GENERATION ===\n');
  
  // Get the first upcoming NBA match without a prediction
  const matches = await storage.getMatches();
  const now = new Date();
  const twelveHoursFromNow = new Date(now.getTime() + 12 * 60 * 60 * 1000);
  
  // Use specific match ID from SQL query
  const matchNeedingPrediction = matches.find(match => match.id === '7a8bc7df-bdf0-4e37-be3b-0b328b4a5424');
  
  if (!matchNeedingPrediction) {
    console.log('No upcoming matches found in next 12 hours');
    process.exit(0);
  }
  
  console.log(`Found match: ${matchNeedingPrediction.id}`);
  console.log(`Start time: ${matchNeedingPrediction.startTime}`);
  
  // Check if prediction already exists
  const existingPrediction = await storage.getPredictionByMatchId(matchNeedingPrediction.id);
  if (existingPrediction) {
    console.log('Prediction already exists for this match');
    process.exit(0);
  }
  
  console.log('\nGenerating prediction...\n');
  
  // Generate prediction
  await batchGeneratePredictions([matchNeedingPrediction.id]);
  
  console.log('\n=== PREDICTION GENERATED ===\n');
  
  // Fetch and display the prediction
  const prediction = await storage.getPredictionByMatchId(matchNeedingPrediction.id);
  if (prediction) {
    console.log('Pick:', prediction.machinePick);
    console.log('Confidence:', prediction.confidencePct + '%');
    console.log('\nAnalysis:');
    console.log(prediction.fullAnalysis);
  }
  
  process.exit(0);
}

testPredictionGeneration().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
