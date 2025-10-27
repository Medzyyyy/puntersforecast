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
  matchDetails?: { matchId: string; homeTeam: string; awayTeam: string }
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

  if (isCorrect) {
    newStreak = user.currentStreak + 1;
    
    // Gold picks give 5 stars, regular picks give 1 star
    starsDelta = isGold ? 5 : 1;

    if (newStreak % 3 === 0) {
      // Streak bonus: +1 for regular picks, +2 for gold picks
      streakBonus = isGold ? 2 : 1;
      starsDelta += streakBonus;
    }
  } else {
    newStreak = 0;
    const normalizedRank = normalizeRank(user.rank);
    const canLoseStars = !["Rookie", "Challenger"].includes(normalizedRank);
    if (canLoseStars) {
      starsDelta = -1;
    }
  }

  const newStars = Math.max(0, user.stars + starsDelta);
  const newRank = calculateRank(newStars);
  const newBestStreak = Math.max(user.bestStreak, newStreak);

  const updatedUser = await storage.updateUser(userId, {
    stars: newStars,
    currentStreak: newStreak,
    bestStreak: newBestStreak,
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
