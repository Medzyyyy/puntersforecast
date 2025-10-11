import { batchGeneratePredictions } from './server/prediction-engine.js';

console.log('🤖 Generating prediction for Dallas Mavericks vs Charlotte Hornets...');
await batchGeneratePredictions(['55a2b041-89b7-4125-8ec3-a82fb805533f']);
console.log('✅ Prediction generated with updated Groq model!');
