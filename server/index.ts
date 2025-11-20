import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { storage } from "./storage";
import { seedDatabase, seedAchievements, seedCosmetics, seedBounties, awardEarlyAdopterAchievements } from "./seed-data";
import { recalculateAllRanks } from "./scripts/recalculate-ranks";
import { logFeatureFlags, featureFlags } from "./config/feature-flags";
import { rotateDailyBounties } from "./bounty-system";

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  // Log feature flags on startup
  logFeatureFlags();

  // Auto-seed/update achievements
  try {
    await seedAchievements();
  } catch (error) {
    console.error("[STARTUP] Error seeding achievements:", error);
  }

  // Auto-seed/update cosmetics
  try {
    await seedCosmetics();
  } catch (error) {
    console.error("[STARTUP] Error seeding cosmetics:", error);
  }

  // Auto-seed/update bounties (must happen BEFORE bounty rotation)
  if (featureFlags.ENABLE_BOUNTIES) {
    try {
      await seedBounties();
    } catch (error) {
      console.error("[STARTUP] Error seeding bounties:", error);
    }
  }

  // Daily challenges removed - replaced by bounty system in Season 2
  // Seed daily bounties if they don't exist for today
  if (featureFlags.ENABLE_BOUNTIES) {
    try {
      const now = new Date();
      const dateET = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }))
        .toISOString()
        .split("T")[0];
      
      const existing = await storage.getDailyBountyOffers(dateET);
      if (existing.length === 0) {
        console.log(`[STARTUP] No bounties for ${dateET}, seeding initial bounties...`);
        await rotateDailyBounties(dateET);
      } else {
        console.log(`[STARTUP] Bounties already exist for ${dateET} (${existing.length} bounties)`);
      }
    } catch (error) {
      console.error("[STARTUP] Error seeding initial bounties:", error);
    }
  }

  // Award early adopter achievements retroactively
  try {
    await awardEarlyAdopterAchievements();
  } catch (error) {
    console.error("[STARTUP] Error awarding early adopter achievements:", error);
  }

  // Recalculate all user ranks based on new progression system (development only)
  // In production, run migrations manually using: npx tsx server/scripts/run-rank-migration.ts
  if (process.env.NODE_ENV === "development") {
    try {
      await recalculateAllRanks();
    } catch (error) {
      console.error("[STARTUP] Error recalculating user ranks:", error);
    }
  }

  // Clean up mock data in production
  if (process.env.NODE_ENV === "production") {
    try {
      const result = await storage.deleteMockPredictionsAndMatches();
      if (result.predictionsDeleted > 0 || result.matchesDeleted > 0) {
        console.log(`[CLEANUP] Removed ${result.predictionsDeleted} mock predictions and ${result.matchesDeleted} mock matches from production`);
      }
    } catch (error) {
      console.error("[CLEANUP] Error removing mock data:", error);
    }
  }

  const server = await registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true,
  }, () => {
    log(`serving on port ${port}`);
  });
})();
