import { storage } from "./storage";
import { notifyRankUp, notifyFollowerActivity, notifyAchievementUnlocked, notifyStarsEarned, notifyStarsLost } from "./notifications";
import type { User } from "@shared/schema";

const RANK_THRESHOLDS = {
  Rookie: 0,
  Challenger: 15,
  Elite: 35,
  Master: 80,
  Legend: 150,
  Oracle: 300,
  Sage: 500,
  Prophet: 1000,
};

function normalizeRank(rank: string): string {
  // Only apply legacy mapping for uppercase rank names (old system)
  // Current system uses properly cased rank names
  const legacyMap: Record<string, string> = {
    ROOKIE: "Rookie",
    APPRENTICE: "Challenger",
    CHALLENGER: "Elite",
    MASTER: "Master",
    SLAYER: "Legend",
    ORACLE: "Oracle",
  };
  
  // If rank is already properly cased (current system), return as-is
  if (rank && rank[0] === rank[0].toUpperCase() && rank.slice(1) === rank.slice(1).toLowerCase()) {
    return rank;
  }
  
  // Otherwise apply legacy mapping
  return legacyMap[rank] || rank;
}

export async function updateUserStars(
  userId: string,
  isCorrect: boolean,
  isGold: boolean,
  matchDetails?: { matchId: string; homeTeam: string; awayTeam: string },
  pickChoice?: "AGREE" | "DISAGREE"
): Promise<{
  user: User;
  starsDelta: number;
  oldRank: string;
  newRank: string;
  newStreak: number;
  streakBonus: number;
}> {
  const user = await storage.getUser(userId);
  if (!user) throw new Error("User not found");

  const oldRank = normalizeRank(user.rank);
  let starsDelta = 0;
  let streakBonus = 0;
  let newStreak = user.currentStreak;
  let newLosingStreak = user.losingStreak || 0;

  if (isCorrect) {
    newStreak = user.currentStreak + 1;
    newLosingStreak = 0; // Reset losing streak on win
    
    // Gold picks give 3 stars
    // DISAGREE picks give 2 stars
    // Regular AGREE picks give 1 star
    if (isGold) {
      starsDelta = 3;
    } else if (pickChoice === "DISAGREE") {
      starsDelta = 2;
    } else {
      starsDelta = 1;
    }

    if (newStreak % 6 === 0) {
      // Streak bonus: +1 for regular picks, +2 for gold picks
      streakBonus = isGold ? 2 : 1;
      starsDelta += streakBonus;
    }
  } else {
    newStreak = 0; // Reset winning streak on loss
    newLosingStreak = (user.losingStreak || 0) + 1;
    
    const normalizedRank = normalizeRank(user.rank);
    const canLoseStars = !["Rookie", "Challenger"].includes(normalizedRank);
    
    if (canLoseStars) {
      // Calculate total stars lost during current losing streak  
      // Important: losing streak has already been incremented (newLosingStreak)
      // but ledger doesn't have current loss entry yet
      
      if (newLosingStreak > 1) {
        // Not first loss - check how much has been lost so far
        const { db } = await import("./db");
        const { pointsLedger } = await import("@shared/schema");
        const { eq, desc, and } = await import("drizzle-orm");
        
        // Query recent ledger entries, filtering for only LOSS-related entries
        // This prevents achievement/bonus entries from interfering with cap calculation
        const recentLedger = await db.select()
          .from(pointsLedger)
          .where(
            and(
              eq(pointsLedger.userId, userId),
              eq(pointsLedger.reason, "LOSS")
            )
          )
          .orderBy(desc(pointsLedger.createdAt))
          .limit(newLosingStreak - 1);
        
        // Sum all losses from previous entries in this streak
        let totalLostInStreak = 0;
        for (const entry of recentLedger) {
          // Sum absolute value of all loss deltas (including zero-delta capped losses)
          totalLostInStreak += Math.abs(entry.delta);
        }
        
        // Cap total loss during losing streak at 5 stars
        const remainingLossAllowed = Math.max(0, 5 - totalLostInStreak);
        
        if (remainingLossAllowed > 0) {
          starsDelta = -Math.min(1, remainingLossAllowed);
        } else {
          starsDelta = 0; // Already lost 5 stars in this losing streak
        }
      } else {
        // First loss in this streak, allow -1
        starsDelta = -1;
      }
    }
  }

  const newStars = Math.max(0, user.stars + starsDelta);
  const newRank = calculateRank(newStars);
  const newBestStreak = Math.max(user.bestStreak, newStreak);

  const updatedUser = await storage.updateUser(userId, {
    stars: newStars,
    currentStreak: newStreak,
    bestStreak: newBestStreak,
    losingStreak: newLosingStreak,
    rank: newRank,
  });

  if (!updatedUser) throw new Error("Failed to update user");

  await storage.createPointsLedger({
    userId,
    matchId: matchDetails?.matchId || null,
    delta: starsDelta,
    reason: isCorrect ? (isGold ? "GOLD_WIN" : "WIN") : "LOSS",
  });

  if (matchDetails) {
    if (isCorrect && starsDelta > 0) {
      await notifyStarsEarned(userId, starsDelta, { homeTeam: matchDetails.homeTeam, awayTeam: matchDetails.awayTeam });
    } else if (!isCorrect && starsDelta < 0) {
      await notifyStarsLost(userId, { homeTeam: matchDetails.homeTeam, awayTeam: matchDetails.awayTeam });
    }
  }

  if (newRank !== oldRank) {
    await notifyRankUp(userId, newRank, oldRank);
    await notifyFollowerActivity(userId, "rank_up");
  }

  if (newStreak === 3 || newStreak === 10) {
    const achievementId = newStreak === 3 ? "win_streak_3" : "win_streak_10";
    const achievements = await storage.getAllAchievements();
    const achievement = achievements.find(a => a.id === achievementId);
    
    if (achievement) {
      const existingAchievement = await storage.getUserAchievements(userId);
      const hasAchievement = existingAchievement.some(ua => ua.achievementId === achievementId);
      
      if (!hasAchievement) {
        await storage.createUserAchievement({
          userId,
          achievementId,
          progress: newStreak,
        });
        await notifyAchievementUnlocked(userId, achievement.title, achievement.description);
      }
    }
  }

  return {
    user: updatedUser,
    starsDelta,
    oldRank,
    newRank,
    newStreak,
    streakBonus,
  };
}

function calculateRank(stars: number): string {
  if (stars >= RANK_THRESHOLDS.Prophet) return "Prophet";
  if (stars >= RANK_THRESHOLDS.Sage) return "Sage";
  if (stars >= RANK_THRESHOLDS.Oracle) return "Oracle";
  if (stars >= RANK_THRESHOLDS.Legend) return "Legend";
  if (stars >= RANK_THRESHOLDS.Master) return "Master";
  if (stars >= RANK_THRESHOLDS.Elite) return "Elite";
  if (stars >= RANK_THRESHOLDS.Challenger) return "Challenger";
  return "Rookie";
}

// Helper functions for achievement checking
async function getUserStatsForAchievements(userId: string) {
  const user = await storage.getUser(userId);
  if (!user) throw new Error("User not found");

  // Get all user's picks directly
  const { db } = await import("./db");
  const { picks, grading, predictions } = await import("@shared/schema");
  const { eq } = await import("drizzle-orm");
  
  const allPicks = await db.select().from(picks).where(eq(picks.userId, userId));
  const gradedPicks = [];
  
  for (const pick of allPicks) {
    const gradingData = await storage.getGradingByMatchId(pick.matchId);
    if (gradingData) {
      // Get prediction to access machine's pick
      const prediction = await storage.getPredictionByMatchId(pick.matchId);
      if (prediction) {
        gradedPicks.push({ pick, grading: gradingData, prediction });
      }
    }
  }

  const totalPicks = gradedPicks.length;
  
  // Calculate correct picks
  const correctPicks = gradedPicks.filter(p => {
    // User is correct if: machine was correct and user matched machine's pick, OR machine was wrong and user did NOT match machine's pick
    const userMatchedMachine = p.pick.choice === p.prediction.machinePick;
    const userWasCorrect = p.grading.isMachineCorrect ? userMatchedMachine : !userMatchedMachine;
    return userWasCorrect;
  }).length;

  // Wins vs Machine = times user was correct AND machine was wrong
  const winsVsMachine = gradedPicks.filter(p => {
    const userMatchedMachine = p.pick.choice === p.prediction.machinePick;
    const userWasCorrect = p.grading.isMachineCorrect ? userMatchedMachine : !userMatchedMachine;
    const machineWasWrong = !p.grading.isMachineCorrect;
    return userWasCorrect && machineWasWrong;
  }).length;

  const accuracy = totalPicks > 0 ? (correctPicks / totalPicks) * 100 : 0;

  // Get follower count
  const followers = await storage.getFollowers(userId);
  const followerCount = followers.length;

  return {
    user,
    totalPicks,
    correctPicks,
    winsVsMachine,
    accuracy,
    followerCount,
    stars: user.stars,
    currentStreak: user.currentStreak,
    rank: normalizeRank(user.rank),
  };
}

export async function checkAllAchievements(userId: string) {
  const stats = await getUserStatsForAchievements(userId);
  
  // Cache achievements and user achievements to avoid redundant queries
  const allAchievements = await storage.getAllAchievements();
  const userAchievements = await storage.getUserAchievements(userId);
  const unlockedIds = new Set(userAchievements.map(ua => ua.achievementId));
  
  const awardIfNeeded = async (achievementId: string) => {
    if (unlockedIds.has(achievementId)) return;
    
    const achievement = allAchievements.find(a => a.id === achievementId);
    if (!achievement) return;
    
    await storage.createUserAchievement({
      userId,
      achievementId,
    });
    await notifyAchievementUnlocked(userId, achievement.title, achievement.description);
    unlockedIds.add(achievementId); // Mark as unlocked in cache
  };

  // First pick achievement
  if (stats.totalPicks >= 1) await awardIfNeeded("first_pick");

  // Pick milestones
  if (stats.totalPicks >= 50) await awardIfNeeded("picks_50");
  if (stats.totalPicks >= 250) await awardIfNeeded("picks_250");
  if (stats.totalPicks >= 500) await awardIfNeeded("picks_500");
  if (stats.totalPicks >= 1250) await awardIfNeeded("picks_1250");

  // Star milestones
  if (stats.stars >= 100) await awardIfNeeded("stars_100");
  if (stats.stars >= 250) await awardIfNeeded("stars_250");
  if (stats.stars >= 500) await awardIfNeeded("stars_500");
  if (stats.stars >= 1000) await awardIfNeeded("stars_1000");

  // Streak achievements - use bestStreak for historical achievement unlocking
  const bestStreak = stats.user.bestStreak;
  if (bestStreak >= 3) await awardIfNeeded("win_streak_3");
  if (bestStreak >= 5) await awardIfNeeded("win_streak_5");
  if (bestStreak >= 10) await awardIfNeeded("win_streak_10");
  if (bestStreak >= 15) await awardIfNeeded("win_streak_15");
  if (bestStreak >= 20) await awardIfNeeded("win_streak_20");

  // Wins vs Machine achievements
  if (stats.winsVsMachine >= 25) await awardIfNeeded("slayer_25");
  if (stats.winsVsMachine >= 50) await awardIfNeeded("slayer_50");
  if (stats.winsVsMachine >= 125) await awardIfNeeded("slayer_125");

  // Accuracy achievements (minimum 20 picks)
  if (stats.totalPicks >= 20) {
    if (stats.accuracy >= 75) await awardIfNeeded("accuracy_75");
    if (stats.accuracy >= 80) await awardIfNeeded("accuracy_80");
    if (stats.accuracy >= 90) await awardIfNeeded("accuracy_90");
  }

  // Social achievements
  if (stats.followerCount >= 25) await awardIfNeeded("social_25");
  if (stats.followerCount >= 50) await awardIfNeeded("social_50");
  if (stats.followerCount >= 125) await awardIfNeeded("social_125");

  // Rank achievement
  if (stats.rank === "Oracle" || stats.rank === "Sage" || stats.rank === "Prophet") {
    await awardIfNeeded("reach_oracle");
  }
}
