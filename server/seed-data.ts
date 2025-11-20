import { storage } from "./storage";
import { db } from "./db";
import { achievements, users, dailyChallenges, cosmetics, bounties } from "@shared/schema";
import type { InsertTeam, InsertMatch, InsertPrediction, InsertAchievement, InsertDailyChallenge, InsertCosmetic, InsertBounty } from "@shared/schema";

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

  // Note: Daily gold would be created by the gold selection system
  // Not seeded in development as it requires an actual winner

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
      id: "stars_100",
      title: "[STARS100]",
      description: "Earn 100 stars",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Star milestones
    {
      id: "stars_250",
      title: "[STARS250]",
      description: "Earn 250 stars",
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
      id: "picks_50",
      title: "[PICKS50]",
      description: "Make 50 predictions",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Pick milestones
    {
      id: "picks_250",
      title: "[PICKS250]",
      description: "Make 250 predictions",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Pick milestones
    {
      id: "picks_500",
      title: "[PICKS500]",
      description: "Make 500 predictions",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - AI Legend achievements
    {
      id: "slayer_25",
      title: "[LEGEND25]",
      description: "Beat The Machine 25 times",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - AI Legend achievements
    {
      id: "slayer_50",
      title: "[LEGEND50]",
      description: "Beat The Machine 50 times",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "slayer_125",
      title: "[LEGEND125]",
      description: "Beat The Machine 125 times",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Bronze tier - Social achievements
    {
      id: "social_25",
      title: "[SOCIAL25]",
      description: "Get 25 followers",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Social achievements
    {
      id: "social_50",
      title: "[SOCIAL50]",
      description: "Get 50 followers",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Social achievements
    {
      id: "social_125",
      title: "[SOCIAL125]",
      description: "Get 125 followers",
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
      title: "[STARS1000]",
      description: "Earn 1000 stars",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "picks_1250",
      title: "[PICKS1250]",
      description: "Make 1250 predictions",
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
      title: "[FOUNDING MEMBER]",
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
    
    // Season 2 - AGREE/DISAGREE scoring achievements
    {
      id: "balanced_player_v2",
      title: "[BALANCED v2]",
      description: "Win at least one AGREE and one DISAGREE pick in the same day",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
      isLegacy: false,
      season: 2,
    },
    {
      id: "disagree_streak_5",
      title: "[BOLD STREAK]",
      description: "Win 5 DISAGREE picks in a row",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
      isLegacy: false,
      season: 2,
    },
    {
      id: "agree_streak_10",
      title: "[STEADY WINS]",
      description: "Win 10 AGREE picks in a row",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
      isLegacy: false,
      season: 2,
    },
    {
      id: "disagree_wins_10",
      title: "[RISK TAKER v2]",
      description: "Win 10 DISAGREE picks total",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
      isLegacy: false,
      season: 2,
    },
    {
      id: "rebel",
      title: "[REBEL]",
      description: "Make 20 DISAGREE picks within a single week",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
      isLegacy: false,
      season: 2,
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
            isLegacy: achievement.isLegacy ?? false,
            season: achievement.season ?? 1,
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
      id: "stars_100",
      title: "[STARS100]",
      description: "Earn 100 stars",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Star milestones
    {
      id: "stars_250",
      title: "[STARS250]",
      description: "Earn 250 stars",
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
      id: "picks_50",
      title: "[PICKS50]",
      description: "Make 50 predictions",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Pick milestones
    {
      id: "picks_250",
      title: "[PICKS250]",
      description: "Make 250 predictions",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Pick milestones
    {
      id: "picks_500",
      title: "[PICKS500]",
      description: "Make 500 predictions",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - AI Legend achievements
    {
      id: "slayer_25",
      title: "[LEGEND25]",
      description: "Beat The Machine 25 times",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - AI Legend achievements
    {
      id: "slayer_50",
      title: "[LEGEND50]",
      description: "Beat The Machine 50 times",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "slayer_125",
      title: "[LEGEND125]",
      description: "Beat The Machine 125 times",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Bronze tier - Social achievements
    {
      id: "social_25",
      title: "[SOCIAL25]",
      description: "Get 25 followers",
      tier: "BRONZE",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Silver tier - Social achievements
    {
      id: "social_50",
      title: "[SOCIAL50]",
      description: "Get 50 followers",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
    },
    
    // Gold tier - Social achievements
    {
      id: "social_125",
      title: "[SOCIAL125]",
      description: "Get 125 followers",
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
      title: "[STARS1000]",
      description: "Earn 1000 stars",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
    },
    {
      id: "picks_1250",
      title: "[PICKS1250]",
      description: "Make 1250 predictions",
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
      title: "[FOUNDING MEMBER]",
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
    
    // Season 2 - AGREE/DISAGREE scoring achievements
    {
      id: "balanced_player_v2",
      title: "[BALANCED v2]",
      description: "Win at least one AGREE and one DISAGREE pick in the same day",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
      isLegacy: false,
      season: 2,
    },
    {
      id: "disagree_streak_5",
      title: "[BOLD STREAK]",
      description: "Win 5 DISAGREE picks in a row",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
      isLegacy: false,
      season: 2,
    },
    {
      id: "agree_streak_10",
      title: "[STEADY WINS]",
      description: "Win 10 AGREE picks in a row",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
      isLegacy: false,
      season: 2,
    },
    {
      id: "disagree_wins_10",
      title: "[RISK TAKER v2]",
      description: "Win 10 DISAGREE picks total",
      tier: "SILVER",
      type: "ONESHOT",
      isSecret: false,
      isLegacy: false,
      season: 2,
    },
    {
      id: "rebel",
      title: "[REBEL]",
      description: "Make 20 DISAGREE picks within a single week",
      tier: "GOLD",
      type: "ONESHOT",
      isSecret: false,
      isLegacy: false,
      season: 2,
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
            isLegacy: achievement.isLegacy ?? false,
            season: achievement.season ?? 1,
          },
        });
    } catch (e) {
      console.error(`Error seeding achievement ${achievement.id}:`, e);
    }
  }
  
  console.log("[STARTUP] Achievements seeded/updated successfully");
}

export async function seedCosmetics() {
  const cosmeticsData: InsertCosmetic[] = [
    // Badges - Common (from bounties)
    {
      id: "badge_bounty_hunter",
      type: "BADGE",
      name: "Bounty Hunter",
      description: "Completed your first bounty",
      rarity: "COMMON",
      unlockMethod: "BOUNTY",
      cssData: { icon: "🎯", color: "green" },
    },
    {
      id: "badge_streak_master",
      type: "BADGE",
      name: "Streak Master",
      description: "Built a 10-day login streak",
      rarity: "COMMON",
      unlockMethod: "BOUNTY",
      cssData: { icon: "🔥", color: "orange" },
    },
    
    // Badges - Rare (from bounties)
    {
      id: "badge_contrarian",
      type: "BADGE",
      name: "The Contrarian",
      description: "Won 100 DISAGREE picks",
      rarity: "RARE",
      unlockMethod: "BOUNTY",
      cssData: { icon: "⚡", color: "cyan" },
    },
    {
      id: "badge_oracle",
      type: "BADGE",
      name: "Oracle Vision",
      description: "Reached Oracle rank",
      rarity: "RARE",
      unlockMethod: "ACHIEVEMENT",
      cssData: { icon: "👁", color: "purple" },
    },
    
    // Badges - Legendary (premium/special)
    {
      id: "badge_founder",
      type: "BADGE",
      name: "Founder",
      description: "Early supporter of PuntersForecast",
      rarity: "LEGENDARY",
      unlockMethod: "PREMIUM",
      cssData: { icon: "⭐", color: "gold" },
    },
    {
      id: "badge_prophet",
      type: "BADGE",
      name: "Prophet",
      description: "Reached Prophet rank",
      rarity: "LEGENDARY",
      unlockMethod: "ACHIEVEMENT",
      cssData: { icon: "🔮", color: "violet" },
    },
    
    // Name Colors - Common
    {
      id: "color_terminal_green",
      type: "COLOR",
      name: "Terminal Green",
      description: "Classic terminal green text",
      rarity: "COMMON",
      unlockMethod: "BOUNTY",
      cssData: { textColor: "#00ff00" },
    },
    {
      id: "color_amber",
      type: "COLOR",
      name: "Amber Alert",
      description: "Retro amber monitor glow",
      rarity: "COMMON",
      unlockMethod: "BOUNTY",
      cssData: { textColor: "#ffbf00" },
    },
    
    // Name Colors - Rare
    {
      id: "color_cyan",
      type: "COLOR",
      name: "Cyan Vision",
      description: "Electric cyan text",
      rarity: "RARE",
      unlockMethod: "BOUNTY",
      cssData: { textColor: "#00ffff" },
    },
    {
      id: "color_magenta",
      type: "COLOR",
      name: "Magenta Prophecy",
      description: "Bold magenta text",
      rarity: "RARE",
      unlockMethod: "BOUNTY",
      cssData: { textColor: "#ff00ff" },
    },
    
    // Titles - Common
    {
      id: "title_the_predictor",
      type: "TITLE",
      name: "The Predictor",
      description: "Simple and effective",
      rarity: "COMMON",
      unlockMethod: "BOUNTY",
      cssData: { display: "The Predictor" },
    },
    {
      id: "title_bounty_hunter",
      type: "TITLE",
      name: "Bounty Hunter",
      description: "Completed 50 bounties",
      rarity: "COMMON",
      unlockMethod: "BOUNTY",
      cssData: { display: "Bounty Hunter" },
    },
    
    // Titles - Rare
    {
      id: "title_underdog_champion",
      type: "TITLE",
      name: "Underdog Champion",
      description: "Master of DISAGREE picks",
      rarity: "RARE",
      unlockMethod: "BOUNTY",
      cssData: { display: "Underdog Champion" },
    },
    {
      id: "title_oracle",
      type: "TITLE",
      name: "Oracle",
      description: "Reached Oracle rank",
      rarity: "RARE",
      unlockMethod: "ACHIEVEMENT",
      cssData: { display: "Oracle" },
    },
    
    // Titles - Legendary
    {
      id: "title_the_prophet",
      type: "TITLE",
      name: "The Prophet",
      description: "Reached Prophet rank",
      rarity: "LEGENDARY",
      unlockMethod: "ACHIEVEMENT",
      cssData: { display: "The Prophet" },
    },
    {
      id: "title_machine_killer",
      type: "TITLE",
      name: "Machine Killer",
      description: "Beat The Machine 1000 times",
      rarity: "LEGENDARY",
      unlockMethod: "ACHIEVEMENT",
      cssData: { display: "Machine Killer" },
    },
  ];

  for (const cosmetic of cosmeticsData) {
    try {
      await db.insert(cosmetics).values(cosmetic).onConflictDoUpdate({
        target: cosmetics.id,
        set: {
          name: cosmetic.name,
          description: cosmetic.description,
          rarity: cosmetic.rarity,
          unlockMethod: cosmetic.unlockMethod,
          cssData: cosmetic.cssData,
          isActive: cosmetic.isActive ?? true,
        },
      });
    } catch (error) {
      console.error(`Error seeding cosmetic ${cosmetic.id}:`, error);
    }
  }
  
  console.log("[STARTUP] Cosmetics seeded/updated successfully");
}

export async function seedBounties() {
  const { BOUNTY_POOL } = await import('./bounty-system');
  
  for (const bounty of BOUNTY_POOL) {
    try {
      await db.insert(bounties).values({
        ...bounty,
        createdAt: new Date(),
      }).onConflictDoUpdate({
        target: bounties.id,
        set: {
          name: bounty.name,
          description: bounty.description,
          criteriaJson: bounty.criteriaJson,
          difficulty: bounty.difficulty,
          rewardType: bounty.rewardType,
          isActive: bounty.isActive,
          sortOrder: bounty.sortOrder,
        },
      });
    } catch (error) {
      console.error(`Error seeding bounty ${bounty.id}:`, error);
    }
  }
  
  console.log("[STARTUP] Bounties seeded/updated successfully");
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

export async function seedDailyChallenges() {
  const challengesData: InsertDailyChallenge[] = [
    {
      id: "perfect_day",
      title: "Perfect Day",
      description: "Go undefeated today (3/3, 4/4, etc.)",
      bonusStars: 3,
      sortOrder: 1,
      isActive: true,
    },
    {
      id: "streak_keeper",
      title: "Streak Keeper",
      description: "Maintain any active streak today",
      bonusStars: 2,
      sortOrder: 2,
      isActive: true,
    },
    {
      id: "contrarian_king",
      title: "Contrarian King",
      description: "Pick against >70% consensus and go 2/2+",
      bonusStars: 3,
      sortOrder: 3,
      isActive: true,
    },
    {
      id: "ai_whisperer",
      title: "AI Whisperer",
      description: "Match AI on all picks today and go 3/4+",
      bonusStars: 2,
      sortOrder: 4,
      isActive: true,
    },
    {
      id: "high_roller",
      title: "High Roller",
      description: "Win 2+ HIGH confidence picks today",
      bonusStars: 4,
      sortOrder: 5,
      isActive: true,
      isLegacy: true,
      season: 1,
    },
    {
      id: "risk_taker",
      title: "Risk Taker",
      description: "Make 3+ HIGH confidence picks and go 2/3+",
      bonusStars: 3,
      sortOrder: 6,
      isActive: true,
      isLegacy: true,
      season: 1,
    },
    {
      id: "mixed_bag",
      title: "Mixed Bag",
      description: "Win picks at all 3 confidence levels (LOW, MED, HIGH)",
      bonusStars: 3,
      sortOrder: 7,
      isActive: true,
      isLegacy: true,
      season: 1,
    },
    {
      id: "power_picker",
      title: "Power Picker",
      description: "Use Triple Threat and win",
      bonusStars: 2,
      sortOrder: 8,
      isActive: true,
    },
    {
      id: "safe_bet",
      title: "Safe Bet",
      description: "Win 3+ LOW confidence picks (perfect accuracy)",
      bonusStars: 2,
      sortOrder: 9,
      isActive: true,
      isLegacy: true,
      season: 1,
    },
    {
      id: "underdog_hunter",
      title: "Underdog Hunter",
      description: "Pick 3+ underdogs (AI disagrees) and go 2/3+",
      bonusStars: 3,
      sortOrder: 10,
      isActive: true,
    },
    {
      id: "volume_shooter",
      title: "Volume Shooter",
      description: "Make 5+ picks today with 60%+ win rate",
      bonusStars: 2,
      sortOrder: 11,
      isActive: true,
    },
    {
      id: "early_bird",
      title: "Early Bird",
      description: "Make 3+ picks before noon ET and go 2/3+",
      bonusStars: 2,
      sortOrder: 12,
      isActive: true,
    },
  ];

  for (const challenge of challengesData) {
    try {
      await db
        .insert(dailyChallenges)
        .values(challenge)
        .onConflictDoUpdate({
          target: dailyChallenges.id,
          set: {
            title: challenge.title,
            description: challenge.description,
            bonusStars: challenge.bonusStars,
            sortOrder: challenge.sortOrder,
            isActive: challenge.isActive,
            isLegacy: challenge.isLegacy ?? false,
            season: challenge.season ?? 2,
          },
        });
    } catch (e) {
      console.error(`Error seeding daily challenge ${challenge.id}:`, e);
    }
  }

  console.log("[DAILY CHALLENGES] Seeded 12 challenges successfully!");
}
