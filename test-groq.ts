import { generatePrediction } from './server/prediction-engine';
import { storage } from './server/storage';

async function testGroq() {
  console.log('🧪 Testing Groq API with new key...');
  console.log('Generating prediction for Indiana Pacers vs Oklahoma City Thunder');
  
  const matchId = '0e453a1d-2e1a-483e-8197-46c9aeca1a6b';
  
  try {
    // Force regeneration even if prediction exists
    const match = await storage.getMatch(matchId);
    if (!match) {
      console.error('Match not found');
      process.exit(1);
    }
    
    console.log(`Match found: ${matchId}`);
    const result = await generatePrediction(matchId);
    
    console.log('✅ Groq test successful!');
    console.log(`   Pick: ${result.machinePick}`);
    console.log(`   Confidence: ${result.confidencePct}%`);
    console.log(`   Model: ${result.modelVersion}`);
    console.log(`   Analysis length: ${result.fullAnalysis?.length || 0} chars`);
    
    // Save to database
    await storage.createPrediction(result);
    console.log('   ✓ Saved to database');
  } catch (error) {
    console.error('❌ Groq test failed:', error);
    process.exit(1);
  }
  
  process.exit(0);
}

testGroq();
