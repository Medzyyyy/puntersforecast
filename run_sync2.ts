import { syncRostersAndInjuriesForSports } from "./server/services/roster-injury-sync";
import { generatePropProjectionsForSports } from "./server/services/prop-projector";
import {
  backfillEPLPlayerStats,
  backfillNFLPlayerStats,
  backfillAFLPlayerStats,
  backfillMLBPlayerStats,
} from "./server/services/player-stats-backfill";

async function main() {
  console.log("=== STEP 1: Backfill stats for 4 new sports (limit 30 each) ===");
  const t0 = Date.now();
  await Promise.allSettled([
    backfillEPLPlayerStats(30).then(r=>console.log("EPL:", JSON.stringify(r))),
    backfillNFLPlayerStats(30).then(r=>console.log("NFL:", JSON.stringify(r))),
    backfillAFLPlayerStats(30).then(r=>console.log("AFL:", JSON.stringify(r))),
    backfillMLBPlayerStats(30).then(r=>console.log("MLB:", JSON.stringify(r))),
  ]);
  console.log(`Step 1 done in ${((Date.now()-t0)/1000).toFixed(1)}s`);

  console.log("\n=== STEP 2: Roster + injury sync for new sports ===");
  const t1 = Date.now();
  const r = await syncRostersAndInjuriesForSports(["EPL","NFL","AFL","MLB"]);
  console.log(JSON.stringify(r, null, 2));
  console.log(`Step 2 done in ${((Date.now()-t1)/1000).toFixed(1)}s`);

  console.log("\n=== STEP 3: Prop projections for new sports ===");
  const t2 = Date.now();
  const r2 = await generatePropProjectionsForSports(["EPL","NFL","AFL","MLB"]);
  console.log(JSON.stringify(r2, null, 2));
  console.log(`Step 3 done in ${((Date.now()-t2)/1000).toFixed(1)}s`);

  console.log("\nALL DONE.");
  process.exit(0);
}
main().catch(e=>{console.error("FATAL:",e);process.exit(1);});
