import { Pool, neonConfig } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import ws from "ws";
import * as schema from "@shared/schema";

neonConfig.webSocketConstructor = ws;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });
export const db = drizzle({ client: pool, schema });

// Absorb idle client errors (e.g. Neon scale-to-zero / admin termination)
// so they don't become uncaught exceptions and crash the server.
pool.on('error', (err: Error) => {
  console.error('[DB POOL] Idle client error (non-fatal):', err.message);
});
