import { storage } from "./storage";
import { notifyRankUp, notifyFollowerActivity, notifyAchievementUnlocked, notifyStarsEarned } from "./notifications";
import type { User } from "@shared/schema";
import { featureFlags } from "./config/feature-flags";
import {
  RANK_THRESHOLDS,
  normalizeRank,
  calculateRank,
  getBaseRank,
  getRankTier,
  getStarsToNextRank,
  applyStarDelta,
  getStarsNeededForCurrentRank,
  type TieredRank,
} from "@shared/ranks";

export async function updateUserStars(
  userId: string,
  isCorrect: boolean,
  confidenceLevel: "LOW" | "MEDIUM" | "HIGH",
  matchDetails?: { matchId: string; homeTeam: string; awayTeam: string },
  choice?: "AGREE" | "DISAGREE",
  machinePick?: string,
  hasSafetyNet?: boolean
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

  if (featureFlags.ENABLE_V2_SCORING && choice) {
    // Season 2 scoring: AGREE = +1/0★, DISAGREE = +2/-1★ (higher risk, higher reward)
    if (isCorrect) {
      newStreak = user.currentStreak + 1;
      newLosingStreak = 0;
      
      // DISAGREE picks are worth more because they're contrarian (higher risk)
      starsDelta = choice === "DISAGREE" ? 2 : 1;
      
      // No streak bonuses in v2 scoring
    } else {
      // Wrong pick - AGREE gets 0★, DISAGREE gets -1★ penalty
      if (choice === "DISAGREE") {
        // DISAGREE wrong: -1★ penalty (higher risk = higher penalty)
        if (hasSafetyNet) {
          // Safety Net in v2: Converts -1★ penalty to 0★ and protects streaks
          starsDelta = 0;
          console.log(`[SAFETY NET] Protected user ${userId} from -1★ penalty on DISAGREE loss`);
          // Keep both streaks unchanged with Safety Net
        } else {
          // Normal DISAGREE loss: -1★ penalty
          starsDelta = -1;
          newStreak = 0;
          newLosingStreak = (user.losingStreak || 0) + 1;
        }
      } else {
        // AGREE wrong: 0★ (no penalty)
        starsDelta = 0;
        newStreak = 0;
        newLosingStreak = (user.losingStreak || 0) + 1;
      }
    }
  } else {
    // Legacy Season 1 scoring: Confidence-based star rewards/penalties with streak bonuses
    const confidenceMultipliers = {
      LOW: { correct: 1, incorrect: 0 },
      MEDIUM: { correct: 2, incorrect: -1 },
      HIGH: { correct: 3, incorrect: -2 },
    };

    const multiplier = confidenceMultipliers[confidenceLevel];

    if (isCorrect) {
      newStreak = user.currentStreak + 1;
      newLosingStreak = 0;
      
      // Apply confidence multiplier
      starsDelta = multiplier.correct;

      // Streak bonus every 6 wins (legacy only)
      if (newStreak % 6 === 0) {
        streakBonus = confidenceLevel === "HIGH" ? 2 : 1;
        starsDelta += streakBonus;
      }
    } else {
      // Wrong pick in legacy scoring
      if (hasSafetyNet && multiplier.incorrect < 0) {
        // Safety Net in legacy: Converts penalty to push (0 stars)
        starsDelta = 0;
        console.log(`[SAFETY NET] Protected user ${userId} from ${multiplier.incorrect}★ penalty`);
        // Streak is still reset even with Safety Net in legacy mode
        newStreak = 0;
      } else {
        // Normal legacy loss: Apply penalty and reset streak
        starsDelta = multiplier.incorrect;
        newStreak = 0;
      }
      
      newLosingStreak = (user.losingStreak || 0) + 1;
    }
  }

  // Apply star delta with automatic rank promotion/demotion
  const currentRank = normalizeRank(user.rank);
  const currentStars = user.stars || 0;
  const rankResult = applyStarDelta(currentRank, currentStars, starsDelta);
  
  // Update career totals (only accumulate positive gains, never subtract)
  const newEarnedStars = (user.earnedStars || 0) + Math.max(0, starsDelta);
  const newTotalCareerStars = (user.totalCareerStars || user.stars || 0) + Math.max(0, starsDelta);
  const newBestStreak = Math.max(user.bestStreak, newStreak);

  const updatedUser = await storage.updateUser(userId, {
    stars: rankResult.stars,
    earnedStars: newEarnedStars,
    totalCareerStars: newTotalCareerStars,
    currentStreak: newStreak,
    bestStreak: newBestStreak,
    losingStreak: newLosingStreak,
    rank: rankResult.rank,
  });

  if (!updatedUser) throw new Error("Failed to update user");

  // Create points ledger entry with appropriate reason
  let reason: string;
  if (featureFlags.ENABLE_V2_SCORING && choice) {
    // V2 scoring reasons
    reason = isCorrect 
      ? `WIN_${choice}` // WIN_AGREE or WIN_DISAGREE
      : `LOSS_${choice}`; // LOSS_AGREE or LOSS_DISAGREE (both 0★)
  } else {
    // Legacy confidence-based reasons
    reason = isCorrect 
      ? `WIN_${confidenceLevel}` 
      : `LOSS_${confidenceLevel}`;
  }

  await storage.createPointsLedger({
    userId,
    matchId: matchDetails?.matchId || null,
    delta: starsDelta,
    reason,
  });

  if (matchDetails) {
    if (starsDelta > 0) {
      await notifyStarsEarned(userId, starsDelta, { homeTeam: matchDetails.homeTeam, awayTeam: matchDetails.awayTeam });
    }
    // Star losses from MEDIUM/HIGH confidence are now possible
  }

  // Only notify for promotions (not demotions)
  if (rankResult.rankChanged && rankResult.direction === "promotion") {
    await notifyRankUp(userId, rankResult.rank, oldRank);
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
    newRank: rankResult.rank,
    newStreak,
    streakBonus,
  };
}

// Re-export helpers from shared module for convenience
export { getBaseRank, getRankTier, getStarsToNextRank } from "@shared/ranks";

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
    stars: user.stars, // Stars within current tier
    totalCareerStars: user.totalCareerStars || user.stars || 0, // Total lifetime stars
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

  // Star milestones (use totalCareerStars for cumulative achievements)
  if (stats.totalCareerStars >= 100) await awardIfNeeded("stars_100");
  if (stats.totalCareerStars >= 250) await awardIfNeeded("stars_250");
  if (stats.totalCareerStars >= 500) await awardIfNeeded("stars_500");
  if (stats.totalCareerStars >= 1000) await awardIfNeeded("stars_1000");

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
