// Test script to generate prediction with enhanced prompt
import { batchGeneratePredictions } from "./server/prediction-engine";

const matchId = "7ff5ae82-b501-4ce1-86c1-d17a3526dd8a"; // Atlanta Hawks vs Houston Rockets

console.log("Testing enhanced prediction generation...");
console.log(`Match ID: ${matchId}`);

batchGeneratePredictions([matchId])
  .then(() => {
    console.log("Prediction generation complete!");
    process.exit(0);
  })
  .catch((error) => {
    console.error("Error:", error);
    process.exit(1);
  });
