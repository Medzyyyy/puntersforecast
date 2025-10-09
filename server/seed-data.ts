import { storage } from "./storage";
import type { InsertTeam, InsertMatch, InsertPrediction, InsertAchievement } from "@shared/schema";

export async function seedDatabase() {
  console.log("Seeding database...");

  const nbaTeams: InsertTeam[] = [
    { id: "BOS", name: "Boston Celtics", shortCode: "BOS", league: "NBA" },
    { id: "LAL", name: "Los Angeles Lakers", shortCode: "LAL", league: "NBA" },
    { id: "GSW", name: "Golden State Warriors", shortCode: "GSW", league: "NBA" },
    { id: "MIA", name: "Miami Heat", shortCode: "MIA", league: "NBA" },
    { id: "PHX", name: "Phoenix Suns", shortCode: "PHX", league: "NBA" },
    { id: "NYK", name: "New York Knicks", shortCode: "NYK", league: "NBA" },
  ];

  const eplTeams: InsertTeam[] = [
    { id: "MCI", name: "Manchester City", shortCode: "MCI", league: "EPL" },
    { id: "LIV", name: "Liverpool", shortCode: "LIV", league: "EPL" },
    { id: "ARS", name: "Arsenal", shortCode: "ARS", league: "EPL" },
    { id: "CHE", name: "Chelsea", shortCode: "CHE", league: "EPL" },
    { id: "MUN", name: "Manchester United", shortCode: "MUN", league: "EPL" },
    { id: "TOT", name: "Tottenham", shortCode: "TOT", league: "EPL" },
  ];

  for (const team of [...nbaTeams, ...eplTeams]) {
    try {
      await storage.createTeam(team);
    } catch (e) {
    }
  }

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(19, 0, 0, 0);

  const thread = await storage.createThread({ isDM: false });

  const match: InsertMatch = {
    sport: "nba",
    league: "NBA",
    homeTeamId: "BOS",
    awayTeamId: "LAL",
    startTime: tomorrow,
    status: "SCHEDULED",
    roomThreadId: thread.id,
  };

  const createdMatch = await storage.createMatch(match);

  const prediction: InsertPrediction = {
    matchId: createdMatch.id,
    machinePick: "HOME",
    confidencePct: 68,
    analysisAt: new Date(),
    modelVersion: "v1.0-mock",
    rationaleBullets: [
      "Home advantage: BOS 12-3 at home this season",
      "Recent form: BOS won 8 of last 10 games",
      "Head-to-head: BOS 3-1 vs LAL this season",
      "Injury report: LAL missing key rotation player",
    ],
    sources: [
      { title: "ESPN Game Preview", url: "https://espn.com", kind: "preview", capturedAt: new Date().toISOString() },
      { title: "NBA Injury Report", url: "https://nba.com", kind: "injury", capturedAt: new Date().toISOString() },
    ],
    contentHash: "mock-hash-123456",
  };

  await storage.createPrediction(prediction);

  await storage.updateCommunityCounter(createdMatch.id, {
    agreeCount: 0,
    disagreeCount: 0,
  });

  const goldDate = new Date();
  goldDate.setHours(0, 0, 0, 0);

  try {
    await storage.createDailyGold({
      goldDate,
      matchId: createdMatch.id,
      status: "PENDING",
    });
  } catch (e) {
  }

  const achievementsData: InsertAchievement[] = [
    {
      id: "first_pick",
      title: "[FIRST PICK]",
      description: "Made your first prediction",
      tier: "BRONZE",
      type: "ONESHOT",
    },
    {
      id: "win_streak_3",
      title: "[STREAK3]",
      description: "Win 3 predictions in a row",
      tier: "SILVER",
      type: "ONESHOT",
    },
    {
      id: "win_streak_10",
      title: "[STREAK10]",
      description: "Win 10 predictions in a row",
      tier: "GOLD",
      type: "ONESHOT",
    },
    {
      id: "gold_winner",
      title: "[GOLDx1]",
      description: "Win a gold prediction",
      tier: "SPECIAL",
      type: "PROGRESS",
      progressNeeded: 1,
    },
    {
      id: "reach_oracle",
      title: "[ORACLE]",
      description: "Reach Oracle rank",
      tier: "GOLD",
      type: "ONESHOT",
    },
  ];

  for (const achievement of achievementsData) {
    try {
      await storage.createAchievement(achievement);
    } catch (e) {
    }
  }

  console.log("Database seeded successfully!");
}
