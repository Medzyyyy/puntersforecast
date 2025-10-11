import { batchGeneratePredictions } from './server/prediction-engine.js';

const matchIds = [
  '0e453a1d-2e1a-483e-8197-46c9aeca1a6b', // Indiana Pacers vs Oklahoma City Thunder
  'decc4b06-723e-427f-806c-7d4a9e708018', // Memphis Grizzlies vs Atlanta Hawks
  '55a2b041-89b7-4125-8ec3-a82fb805533f'  // Dallas Mavericks vs Charlotte Hornets
];

console.log('🤖 Generating AI predictions for 3 NBA games...');
await batchGeneratePredictions(matchIds);
console.log('✅ Predictions generated!');
