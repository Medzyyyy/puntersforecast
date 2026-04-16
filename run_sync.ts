import { nightlyDataSync } from "./server/cron-jobs";
async function main() {
  console.log("Starting manual nightly sync at", new Date().toISOString());
  await nightlyDataSync();
  console.log("Done at", new Date().toISOString());
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
