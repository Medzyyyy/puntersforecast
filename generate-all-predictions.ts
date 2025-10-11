import { batchGeneratePredictions } from './server/prediction-engine';

async function generateAll() {
  console.log('🎯 Generating predictions for all 3 NBA games...\n');
  
  const matchIds = [
    '0e453a1d-2e1a-483e-8197-46c9aeca1a6b',  // Indiana Pacers vs Oklahoma City Thunder
    'decc4b06-723e-427f-806c-7d4a9e708018',  // Dallas Mavericks vs Detroit Pistons  
    '55a2b041-89b7-4125-8ec3-a82fb805533f',  // Memphis Grizzlies vs Cleveland Cavaliers
  ];
  
  try {
    await batchGeneratePredictions(matchIds);
    console.log('\n✅ All predictions generated successfully!');
  } catch (error) {
    console.error('❌ Failed to generate predictions:', error);
    process.exit(1);
  }
  
  process.exit(0);
}

generateAll();
