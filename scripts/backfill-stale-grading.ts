import { autoGradeMatch } from "../server/sports-api";
import { storage } from "../server/storage";

const TARGETS = [
  { id: "ab7c24da-862c-4700-8142-aa952ec696aa", label: "NBA Raptors vs Cavaliers (2026-04-26)" },
  { id: "c904fa82-67f5-46cc-b7d1-7607a3a4fdca", label: "MLB Reds vs Tigers (2026-04-26)" },
  { id: "c1a30d16-f017-474b-99a7-88d95b03cd1f", label: "NRL Sea Eagles vs Eels (2026-04-26)" },
];

async function main() {
  for (const { id, label } of TARGETS) {
    console.log(`\n[BACKFILL] ${label} (${id})`);
    const match = await storage.getMatch(id);
    if (!match) {
      console.log(`[BACKFILL] Match not found.`);
      continue;
    }
    console.log(
      `[BACKFILL] before: scores=${match.scoreHome}-${match.scoreAway} ` +
      `officialResult=${match.officialResult ?? "null"}`,
    );
    await autoGradeMatch(id);
    const after = await storage.getMatch(id);
    const grading = await storage.getGradingByMatchId(id);
    console.log(
      `[BACKFILL] after:  scores=${after?.scoreHome}-${after?.scoreAway} ` +
      `officialResult=${after?.officialResult ?? "null"} ` +
      `isMachineCorrect=${grading?.isMachineCorrect ?? "null"}`,
    );
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
