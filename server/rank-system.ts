import { storage } from "./storage";
import { notifyRankUp, notifyFollowerActivity, notifyAchievementUnlocked, notifyStarsEarned } from "./notifications";
import type { User } from "@shared/schema";
import {
  RANK_THRESHOLDS,
  normalizeRank,
  calculateRank,
  getBaseRank,
  getRankTier,
  getStarsToNextRank,
  type TieredRank,
} from "@shared/ranks";

export async function updateUserStars(
  userId: string,
  isCorrect: boolean,
  choice: "AGREE" | "DISAGREE",
  matchDetails?: { matchId: string; homeTeam: string; awayTeam: string },
  usedStreakProtection: boolean = false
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
  let baseStars = 0;
  let newStreak = user.currentStreak;
  let newLosingStreak = user.losingStreak || 0;

  // Phase 1: Simplified scoring
  // AGREE: +1★ correct, -0★ wrong
  // DISAGREE: +2★ correct, -1★ wrong (risk/reward)
  if (isCorrect) {
    newStreak = user.currentStreak + 1;
    newLosingStreak = 0;
    
    // Base star rewards (before multipliers)
    baseStars = choice === "AGREE" ? 1 : 2;
    
    // Streak Protection caps DISAGREE win at +1★ (prevents abuse)
    if (usedStreakProtection && choice === "DISAGREE") {
      baseStars = 1;
    }
  } else {
    // Wrong picks: AGREE = 0★, DISAGREE = -1★
    if (usedStreakProtection) {
      baseStars = 0; // Protection prevents any loss
    } else {
      baseStars = choice === "AGREE" ? 0 : -1;
      newStreak = 0; // Reset winning streak on loss
      newLosingStreak = (user.losingStreak || 0) + 1;
    }
  }

  // Phase 1: Apply rank-based catch-up multipliers (fetch frozen multiplier)
  // Use max(weekly, monthly) to prevent stacking, apply to DISAGREE wins only
  // AGREE is always flat 1★ (safe choice), DISAGREE gets multipliers (risky choice)
  // Use Math.ceil to ensure boosts actually award extra stars (1.08x → +1★, not +0★)
  let multiplier = 1.0;
  if (isCorrect && baseStars > 0 && choice === "DISAGREE") {
    const weeklyMult = await getUserMultiplier(userId, "weekly");
    const monthlyMult = await getUserMultiplier(userId, "monthly");
    multiplier = Math.max(weeklyMult, monthlyMult);
  }
  const starsDelta = multiplier > 1.0 ? Math.ceil(baseStars * multiplier) : baseStars;

  // Update stars (single source of truth)
  // Clamp to 0 minimum - users can't go negative
  const newStars = Math.max(0, user.stars + starsDelta);
  
  // Calculate actual delta after clamping for ledger transparency
  const actualStarsDelta = newStars - user.stars;
  const preventedLoss = starsDelta < 0 && actualStarsDelta === 0 ? starsDelta : 0;
  
  // Calculate rank from same stars value users see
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
    delta: actualStarsDelta,
    reason: isCorrect 
      ? `${choice}_WIN` 
      : `${choice}_LOSS${usedStreakProtection ? '_PROTECTED' : ''}`,
    metadata: { 
      baseStars, 
      multiplier, 
      choice, 
      attemptedDelta: starsDelta,
      actualDelta: actualStarsDelta,
      preventedLoss: preventedLoss !== 0 ? preventedLoss : undefined
    },
  });

  console.log(`⭐ User ${userId}: ${choice} ${isCorrect ? 'WIN' : 'LOSS'} = ${actualStarsDelta}★ (base: ${baseStars}, mult: ${multiplier}x)`);
  if (matchDetails) {
    if (actualStarsDelta > 0) {
      await notifyStarsEarned(userId, actualStarsDelta, { homeTeam: matchDetails.homeTeam, awayTeam: matchDetails.awayTeam });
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
    starsDelta: actualStarsDelta,
    oldRank,
    newRank,
    newStreak,
    streakBonus: 0, // Always 0 - no streak bonuses in fair system
  };
}

// Re-export helpers from shared module for convenience
export { getBaseRank, getRankTier, getStarsToNextRank } from "@shared/ranks";

/**
 * Phase 2: Calculate percentile from rank and total users
 * @param rank - User's rank (1 = first place, 2 = second, etc.)
 * @param totalUsers - Total number of users in the competition
 * @returns Percentile (0.0 = top, 1.0 = bottom)
 */
export function calculatePercentile(rank: number, totalUsers: number): number {
  if (totalUsers <= 1) return 0.0;
  // Percentile = (rank - 1) / (totalUsers - 1)
  // Top player (rank 1) = 0.0, last player = 1.0
  return (rank - 1) / (totalUsers - 1);
}

/**
 * Phase 2: Linear Decay multiplier curve
 * Smooth progression from 1.0x (top) to 1.5x (bottom)
 * @param percentile - User's percentile (0.0 = top, 1.0 = bottom)
 * @returns Multiplier between 1.0x and 1.5x
 */
export function calculateLinearMultiplier(percentile: number): number {
  // Linear formula: multiplier = 1.0 + (percentile * 0.5)
  // Top 10% (0.0-0.1): 1.0x - 1.05x
  // Mid 50% (0.25-0.75): 1.125x - 1.375x
  // Bottom 25% (0.75-1.0): 1.375x - 1.5x
  return 1.0 + (percentile * 0.5);
}

/**
 * Calculate rank-based catch-up multiplier
 * Phase 1 (<25 users): Step function (1.0x/1.15x/1.30x)
 * Phase 2 (25+ users): Linear decay curve (1.0x-1.5x)
 * 
 * @param rank - User's current rank in the period (1 = 1st place, 2 = 2nd place, etc.)
 * @param totalUsers - Total number of active users in the period
 * @param period - "weekly" or "monthly"
 * @returns Multiplier
 */
export function calculateRankMultiplier(rank: number, totalUsers: number, period: "weekly" | "monthly"): number {
  // Phase 2: Use smooth percentile-based curve for 25+ users
  if (totalUsers >= 25) {
    const percentile = calculatePercentile(rank, totalUsers);
    return calculateLinearMultiplier(percentile);
  }
  
  // Phase 1: Use step function for <25 users
  // Top 3 = no boost, Ranks 4-7 = 15% boost, Rank 8+ = 30% boost
  if (rank <= 3) return 1.0;
  if (rank <= 7) return 1.15;
  return 1.30;
}

/**
 * Get user's frozen multiplier for the current date
 * Falls back to 1.0x if no frozen multiplier exists
 */
export async function getUserMultiplier(userId: string, period: "weekly" | "monthly"): Promise<number> {
  const { db } = await import("./db");
  const { userPeriodMultipliers } = await import("@shared/schema");
  const { eq, and, desc } = await import("drizzle-orm");
  
  // Get today's ET date at midnight
  const now = new Date();
  const etMidnight = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  etMidnight.setHours(0, 0, 0, 0);
  
  // Find the most recent frozen multiplier for this user/period
  const frozen = await db
    .select()
    .from(userPeriodMultipliers)
    .where(and(
      eq(userPeriodMultipliers.userId, userId),
      eq(userPeriodMultipliers.period, period)
    ))
    .orderBy(desc(userPeriodMultipliers.effectiveDate))
    .limit(1);
  
  if (frozen.length > 0) {
    return frozen[0].multiplier;
  }
  
  // Default to 1.0x if no frozen multiplier exists yet
  return 1.0;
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

  // Rank achievement - check base rank (without tier)
  const baseRank = getBaseRank(stats.rank);
  if (baseRank === "Oracle" || baseRank === "Sage" || baseRank === "Prophet") {
    await awardIfNeeded("reach_oracle");
  }
}
