import { db } from "../db";
import { predictions } from "@shared/schema";
import { eq } from "drizzle-orm";
import { storage } from "../storage";
import { generatePrediction } from "../prediction-engine";

async function main() {
  const ids = ["81f1f4a0-6869-4b55-bf86-9494beb6e1ba"];
  for (const id of ids) {
    const [row] = await db.select().from(predictions).where(eq(predictions.id, id));
    if (!row) { console.log("not found", id); continue; }
    await storage.deletePrediction(row.matchId);
    const fresh = await generatePrediction(row.matchId);
    await storage.createPrediction(fresh);
    console.log(`OK regenerated for match ${row.matchId}`);
  }
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
