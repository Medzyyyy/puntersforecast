import { storage } from "./storage";
import { db } from "./db";
import { achievements, users } from "@shared/schema";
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

  // Create multiple matches for testing
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(19, 0, 0, 0);

  const twoDaysOut = new Date(now);
  twoDaysOut.setDate(twoDaysOut.getDate() + 2);
  twoDaysOut.setHours(18, 0, 0, 0);

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  yesterday.setHours(20, 0, 0, 0);

  // Match 1: Scheduled NBA game
  const thread1 = await storage.createThread({ isDM: false });
  const match1: InsertMatch = {
    sport: "nba",
    league: "NBA",
    homeTeamId: "BOS",
    awayTeamId: "LAL",
    startTime: tomorrow,
    status: "SCHEDULED",
    roomThreadId: thread1.id,
  };
  const createdMatch1 = await storage.createMatch(match1);
  const prediction1: InsertPrediction = {
    matchId: createdMatch1.id,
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
    ],
    contentHash: "mock-hash-1",
  };
  await storage.createPrediction(prediction1);
  await storage.updateCommunityCounter(createdMatch1.id, { agreeCount: 0, disagreeCount: 0 });

  // Match 2: Scheduled EPL game
  const thread2 = await storage.createThread({ isDM: false });
  const match2: InsertMatch = {
    sport: "soccer",
    league: "EPL",
    homeTeamId: "MCI",
    awayTeamId: "LIV",
    startTime: twoDaysOut,
    status: "SCHEDULED",
    roomThreadId: thread2.id,
  };
  const createdMatch2 = await storage.createMatch(match2);
  const prediction2: InsertPrediction = {
    matchId: createdMatch2.id,
    machinePick: "HOME",
    confidencePct: 72,
    analysisAt: new Date(),
    modelVersion: "v1.0-mock",
    rationaleBullets: [
      "MCI unbeaten at home in last 15 matches",
      "Strong attacking form with 3+ goals in 5 straight",
      "LIV defensive injuries affecting stability",
      "Historical dominance: MCI 7-2 vs LIV at home",
    ],
    sources: [
      { title: "Premier League Preview", url: "https://premierleague.com", kind: "preview", capturedAt: new Date().toISOString() },
    ],
    contentHash: "mock-hash-2",
  };
  await storage.createPrediction(prediction2);
  await storage.updateCommunityCounter(createdMatch2.id, { agreeCount: 0, disagreeCount: 0 });

  // Match 3: Another scheduled NBA game
  const thread3 = await storage.createThread({ isDM: false });
  const match3: InsertMatch = {
    sport: "nba",
    league: "NBA",
    homeTeamId: "GSW",
    awayTeamId: "PHX",
    startTime: tomorrow,
    status: "SCHEDULED",
    roomThreadId: thread3.id,
  };
  const createdMatch3 = await storage.createMatch(match3);
  const prediction3: InsertPrediction = {
    matchId: createdMatch3.id,
    machinePick: "AWAY",
    confidencePct: 61,
    analysisAt: new Date(),
    modelVersion: "v1.0-mock",
    rationaleBullets: [
      "PHX riding 6-game winning streak",
      "GSW injury concerns in frontcourt",
      "PHX averaging 118 PPG in last 5 games",
      "Road warriors: PHX 8-2 away this month",
    ],
    sources: [
      { title: "NBA Stats", url: "https://nba.com", kind: "stats", capturedAt: new Date().toISOString() },
    ],
    contentHash: "mock-hash-3",
  };
  await storage.createPrediction(prediction3);
  await storage.updateCommunityCounter(createdMatch3.id, { agreeCount: 0, disagreeCount: 0 });

  // Match 4: Completed match (for testing completed tab)
  const thread4 = await storage.createThread({ isDM: false });
  const match4: InsertMatch = {
    sport: "nba",
    league: "NBA",
    homeTeamId: "MIA",
    awayTeamId: "NYK",
    startTime: yesterday,
    status: "FINAL",
    scoreHome: 108,
    scoreAway: 102,
    officialResult: "HOME",
    roomThreadId: thread4.id,
  };
  const createdMatch4 = await storage.createMatch(match4);
  const prediction4: InsertPrediction = {
    matchId: createdMatch4.id,
    machinePick: "HOME",
    confidencePct: 65,
    analysisAt: new Date(),
    modelVersion: "v1.0-mock",
    rationaleBullets: [
      "MIA strong home record this season",
      "NYK struggle on back-to-back games",
      "MIA's defense ranks top 5 in league",
      "Key matchup advantage in the paint",
    ],
    sources: [
      { title: "Game Analysis", url: "https://espn.com", kind: "preview", capturedAt: new Date().toISOString() },
    ],
    contentHash: "mock-hash-4",
  };
  await storage.createPrediction(prediction4);
  await storage.updateCommunityCounter(createdMatch4.id, { agreeCount: 0, disagreeCount: 0 });
  
  // Grade the completed match
  await storage.createGrading({
    matchId: createdMatch4.id,
    isMachineCorrect: true,
    finalizedAt: new Date(),
  });

  const goldDate = new Date();
  goldDate.setHours(0, 0, 0, 0);

  try {
    await storage.createDailyGold({
      goldDate,
      matchId: createdMatch1.id,
      status: "PENDING",
    });
  } catch (e) {
  }

  const achievementsData: InsertAchievement[] = [
    // Bronze tier - Starter achievements
    {
      id: "first_pick",
      title: "[FIRST PICK]",
      description: "Made your first prediction",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Win streaks
    {
      id: "win_streak_3",
      title: "[STREAK3]",
      description: "Win 3 predictions in a row",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "win_streak_5",
      title: "[STREAK5]",
      description: "Win 5 predictions in a row",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Win streaks
    {
      id: "win_streak_10",
      title: "[STREAK10]",
      description: "Win 10 predictions in a row",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "win_streak_15",
      title: "[STREAK15]",
      description: "Win 15 predictions in a row",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "win_streak_20",
      title: "[STREAK20]",
      description: "Win 20 predictions in a row",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Bronze tier - Star milestones
    {
      id: "stars_50",
      title: "[STARS50]",
      description: "Earn 50 stars",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Star milestones
    {
      id: "stars_100",
      title: "[STARS100]",
      description: "Earn 100 stars",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Star milestones
    {
      id: "stars_500",
      title: "[STARS500]",
      description: "Earn 500 stars",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Accuracy achievements (min 20 picks)
    {
      id: "accuracy_75",
      title: "[ACC75]",
      description: "Reach 75% accuracy (min 20 picks)",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Accuracy achievements
    {
      id: "accuracy_80",
      title: "[ACC80]",
      description: "Reach 80% accuracy (min 20 picks)",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "accuracy_90",
      title: "[ACC90]",
      description: "Reach 90% accuracy (min 20 picks)",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Bronze tier - Pick milestones
    {
      id: "picks_10",
      title: "[PICKS10]",
      description: "Make 10 predictions",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Pick milestones
    {
      id: "picks_50",
      title: "[PICKS50]",
      description: "Make 50 predictions",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Pick milestones
    {
      id: "picks_100",
      title: "[PICKS100]",
      description: "Make 100 predictions",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - AI Legend achievements
    {
      id: "slayer_5",
      title: "[LEGEND5]",
      description: "Beat The Machine 5 times",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - AI Legend achievements
    {
      id: "slayer_10",
      title: "[LEGEND10]",
      description: "Beat The Machine 10 times",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "slayer_25",
      title: "[LEGEND25]",
      description: "Beat The Machine 25 times",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Bronze tier - Social achievements
    {
      id: "social_5",
      title: "[SOCIAL5]",
      description: "Get 5 followers",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Social achievements
    {
      id: "social_10",
      title: "[SOCIAL10]",
      description: "Get 10 followers",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Social achievements
    {
      id: "social_25",
      title: "[SOCIAL25]",
      description: "Get 25 followers",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Rank achievement
    {
      id: "reach_oracle",
      title: "[ORACLE]",
      description: "Reach Oracle rank",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Additional milestones
    {
      id: "stars_1000",
      title: "[STARS1K]",
      description: "Earn 1000 stars",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "picks_250",
      title: "[PICKS250]",
      description: "Make 250 predictions",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Early Adopter achievements
    {
      id: "early_pioneer",
      title: "[PIONEER]",
      description: "Joined in the first week",
      tier: "PLATINUM",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "early_bird",
      title: "[EARLYBIRD]",
      description: "Joined in the first month",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "founder_member",
      title: "[FOUNDERMEMBER]",
      description: "Joined in the first year",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // SECRET - Special tier - Gold prediction
    {
      id: "gold_winner",
      title: "[GOLDx1]",
      description: "Win a gold prediction",
      tier: "SPECIAL",
      type: "PROGRESS",
      progressNeeded: 1,
      isSecret: true,
    },
  ];

  for (const achievement of achievementsData) {
    try {
      await db
        .insert(achievements)
        .values(achievement)
        .onConflictDoUpdate({
          target: achievements.id,
          set: {
            title: achievement.title,
            description: achievement.description,
            tier: achievement.tier,
            type: achievement.type,
            progressNeeded: achievement.progressNeeded,
            isSecret: achievement.isSecret,
          },
        });
    } catch (e) {
      console.error(`Error seeding achievement ${achievement.id}:`, e);
    }
  }

  console.log("Database seeded successfully!");
}

export async function seedAchievements() {
  const achievementsData: InsertAchievement[] = [
    // Bronze tier - Starter achievements
    {
      id: "first_pick",
      title: "[FIRST PICK]",
      description: "Made your first prediction",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Win streaks
    {
      id: "win_streak_3",
      title: "[STREAK3]",
      description: "Win 3 predictions in a row",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "win_streak_5",
      title: "[STREAK5]",
      description: "Win 5 predictions in a row",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Win streaks
    {
      id: "win_streak_10",
      title: "[STREAK10]",
      description: "Win 10 predictions in a row",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "win_streak_15",
      title: "[STREAK15]",
      description: "Win 15 predictions in a row",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "win_streak_20",
      title: "[STREAK20]",
      description: "Win 20 predictions in a row",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Bronze tier - Star milestones
    {
      id: "stars_50",
      title: "[STARS50]",
      description: "Earn 50 stars",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Star milestones
    {
      id: "stars_100",
      title: "[STARS100]",
      description: "Earn 100 stars",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Star milestones
    {
      id: "stars_500",
      title: "[STARS500]",
      description: "Earn 500 stars",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Accuracy achievements (min 20 picks)
    {
      id: "accuracy_75",
      title: "[ACC75]",
      description: "Reach 75% accuracy (min 20 picks)",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Accuracy achievements
    {
      id: "accuracy_80",
      title: "[ACC80]",
      description: "Reach 80% accuracy (min 20 picks)",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "accuracy_90",
      title: "[ACC90]",
      description: "Reach 90% accuracy (min 20 picks)",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Bronze tier - Pick milestones
    {
      id: "picks_10",
      title: "[PICKS10]",
      description: "Make 10 predictions",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Pick milestones
    {
      id: "picks_50",
      title: "[PICKS50]",
      description: "Make 50 predictions",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Pick milestones
    {
      id: "picks_100",
      title: "[PICKS100]",
      description: "Make 100 predictions",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - AI Legend achievements
    {
      id: "slayer_5",
      title: "[LEGEND5]",
      description: "Beat The Machine 5 times",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - AI Legend achievements
    {
      id: "slayer_10",
      title: "[LEGEND10]",
      description: "Beat The Machine 10 times",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "slayer_25",
      title: "[LEGEND25]",
      description: "Beat The Machine 25 times",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Bronze tier - Social achievements
    {
      id: "social_5",
      title: "[SOCIAL5]",
      description: "Get 5 followers",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Social achievements
    {
      id: "social_10",
      title: "[SOCIAL10]",
      description: "Get 10 followers",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Social achievements
    {
      id: "social_25",
      title: "[SOCIAL25]",
      description: "Get 25 followers",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Rank achievement
    {
      id: "reach_oracle",
      title: "[ORACLE]",
      description: "Reach Oracle rank",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Additional milestones
    {
      id: "stars_1000",
      title: "[STARS1K]",
      description: "Earn 1000 stars",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "picks_250",
      title: "[PICKS250]",
      description: "Make 250 predictions",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Early Adopter achievements
    {
      id: "early_pioneer",
      title: "[PIONEER]",
      description: "Joined in the first week",
      tier: "PLATINUM",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "early_bird",
      title: "[EARLYBIRD]",
      description: "Joined in the first month",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "founder_member",
      title: "[FOUNDERMEMBER]",
      description: "Joined in the first year",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // SECRET - Special tier - Gold prediction
    {
      id: "gold_winner",
      title: "[GOLDx1]",
      description: "Win a gold prediction",
      tier: "SPECIAL",
      type: "PROGRESS",
      progressNeeded: 1,
      isSecret: true,
    },
  ];

  for (const achievement of achievementsData) {
    try {
      await db
        .insert(achievements)
        .values(achievement)
        .onConflictDoUpdate({
          target: achievements.id,
          set: {
            title: achievement.title,
            description: achievement.description,
            tier: achievement.tier,
            type: achievement.type,
            progressNeeded: achievement.progressNeeded,
            isSecret: achievement.isSecret,
          },
        });
    } catch (e) {
      console.error(`Error seeding achievement ${achievement.id}:`, e);
    }
  }
  
  console.log("[STARTUP] Achievements seeded/updated successfully");
}

export async function awardEarlyAdopterAchievements() {
  try {
    console.log("[EARLY ADOPTER] Checking for early adopter achievements...");
    
    const allUsers = await db.select().from(users);
    if (allUsers.length === 0) {
      console.log("[EARLY ADOPTER] No users found, skipping");
      return;
    }

    const sortedUsers = allUsers
      .filter((u: any) => u.createdAt)
      .sort((a: any, b: any) => new Date(a.createdAt!).getTime() - new Date(b.createdAt!).getTime());
    
    if (sortedUsers.length === 0) {
      console.log("[EARLY ADOPTER] No users with createdAt found, skipping");
      return;
    }

    const launchDate = new Date(sortedUsers[0].createdAt!);
    const oneWeekAfterLaunch = new Date(launchDate);
    oneWeekAfterLaunch.setDate(oneWeekAfterLaunch.getDate() + 7);
    
    const oneMonthAfterLaunch = new Date(launchDate);
    oneMonthAfterLaunch.setMonth(oneMonthAfterLaunch.getMonth() + 1);
    
    const oneYearAfterLaunch = new Date(launchDate);
    oneYearAfterLaunch.setFullYear(oneYearAfterLaunch.getFullYear() + 1);

    console.log(`[EARLY ADOPTER] Launch date: ${launchDate.toISOString()}`);
    console.log(`[EARLY ADOPTER] First week cutoff: ${oneWeekAfterLaunch.toISOString()}`);
    console.log(`[EARLY ADOPTER] First month cutoff: ${oneMonthAfterLaunch.toISOString()}`);
    console.log(`[EARLY ADOPTER] First year cutoff: ${oneYearAfterLaunch.toISOString()}`);

    let pioneersAwarded = 0;
    let earlyBirdsAwarded = 0;
    let foundersAwarded = 0;

    for (const user of sortedUsers) {
      const userSignupDate = new Date(user.createdAt!);
      const existingAchievements = await storage.getUserAchievements(user.id);
      const achievementIds = existingAchievements.map(a => a.achievementId);

      if (userSignupDate <= oneWeekAfterLaunch && !achievementIds.includes('early_pioneer')) {
        await storage.createUserAchievement({
          userId: user.id,
          achievementId: 'early_pioneer',
          progress: 1,
        });
        pioneersAwarded++;
      }

      if (userSignupDate <= oneMonthAfterLaunch && !achievementIds.includes('early_bird')) {
        await storage.createUserAchievement({
          userId: user.id,
          achievementId: 'early_bird',
          progress: 1,
        });
        earlyBirdsAwarded++;
      }

      if (userSignupDate <= oneYearAfterLaunch && !achievementIds.includes('founder_member')) {
        await storage.createUserAchievement({
          userId: user.id,
          achievementId: 'founder_member',
          progress: 1,
        });
        foundersAwarded++;
      }
    }

    console.log(`[EARLY ADOPTER] Awarded ${pioneersAwarded} PIONEER achievements`);
    console.log(`[EARLY ADOPTER] Awarded ${earlyBirdsAwarded} EARLYBIRD achievements`);
    console.log(`[EARLY ADOPTER] Awarded ${foundersAwarded} FOUNDERMEMBER achievements`);
  } catch (error) {
    console.error("[EARLY ADOPTER] Error awarding early adopter achievements:", error);
  }
}
