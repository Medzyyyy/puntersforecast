import { storage } from "./storage";
import { generatePrediction } from "./prediction-engine";

async function regenerateTomorrowsPredictions() {
  console.log("[ADMIN] Starting regeneration of tomorrow's predictions...");
  
  try {
    // Get Melbourne timezone date for tomorrow
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    
    // Get all matches for tomorrow
    const allMatches = await storage.getMatches();
    const tomorrowMatches = allMatches.filter(m => {
      const matchDate = new Date(m.startTime);
      const matchMelbourneDate = new Intl.DateTimeFormat('en-AU', {
        timeZone: 'Australia/Melbourne',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(matchDate);
      
      const tomorrowMelbourneDate = new Intl.DateTimeFormat('en-AU', {
        timeZone: 'Australia/Melbourne',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(tomorrow);
      
      return matchMelbourneDate === tomorrowMelbourneDate && m.status === 'SCHEDULED';
    });
    
    console.log(`[ADMIN] Found ${tomorrowMatches.length} scheduled matches for tomorrow`);
    
    if (tomorrowMatches.length === 0) {
      console.log("[ADMIN] No matches scheduled for tomorrow");
      process.exit(0);
    }
    
    // Delete existing predictions and regenerate
    let successCount = 0;
    let failCount = 0;
    
    for (const match of tomorrowMatches) {
      try {
        const homeTeam = await storage.getTeam(match.homeTeamId);
        const awayTeam = await storage.getTeam(match.awayTeamId);
        const matchName = `${homeTeam?.name} vs ${awayTeam?.name}`;
        
        // Delete existing prediction if it exists
        const existingPrediction = await storage.getPredictionByMatchId(match.id);
        if (existingPrediction) {
          await storage.deletePrediction(match.id);
          console.log(`[ADMIN] Deleted existing prediction for ${matchName}`);
        }
        
        // Regenerate prediction
        console.log(`[ADMIN] Generating prediction for ${matchName}...`);
        const prediction = await generatePrediction(match.id);
        await storage.createPrediction(prediction);
        
        // Reset community counter
        await storage.updateCommunityCounter(match.id, {
          agreeCount: 0,
          disagreeCount: 0,
        });
        
        console.log(`[ADMIN] ✓ ${matchName} - ${prediction.machinePick} (${prediction.confidencePct}%)`);
        successCount++;
        
        // Add small delay to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 1000));
      } catch (error: any) {
        const homeTeam = await storage.getTeam(match.homeTeamId);
        const awayTeam = await storage.getTeam(match.awayTeamId);
        console.error(`[ADMIN] ✗ Failed to regenerate ${homeTeam?.name} vs ${awayTeam?.name}:`, error.message);
        failCount++;
      }
    }
    
    console.log(`\n[ADMIN] Regeneration complete: ${successCount} successful, ${failCount} failed`);
    process.exit(0);
  } catch (error) {
    console.error("[ADMIN] Error regenerating tomorrow's predictions:", error);
    process.exit(1);
  }
}

regenerateTomorrowsPredictions();
