import { storage } from "./storage";
import type { InsertNotification } from "@shared/schema";

export async function notifyMatchStart(matchId: string) {
  try {
    const match = await storage.getMatch(matchId);
    if (!match) return;

    const homeTeam = await storage.getTeam(match.homeTeamId);
    const awayTeam = await storage.getTeam(match.awayTeamId);

    const picks = await storage.getPicksByMatch(matchId);
    const userIds = Array.from(new Set(picks.map(p => p.userId)));

    for (const userId of userIds) {
      const notification: InsertNotification = {
        userId,
        type: "match_start",
        title: "Match Starting!",
        message: `${homeTeam?.name} vs ${awayTeam?.name} is about to begin`,
        relatedMatchId: matchId,
      };

      await storage.createNotification(notification);
    }

    console.log(`[NOTIFICATIONS] Sent match start notifications for ${matchId} to ${userIds.length} users`);
  } catch (error) {
    console.error("[NOTIFICATIONS] Error sending match start notifications:", error);
  }
}

export async function notifyRankUp(userId: string, newRank: string, oldRank: string) {
  try {
    const notification: InsertNotification = {
      userId,
      type: "rank_up",
      title: "Rank Up!",
      message: `Congratulations! You've been promoted from ${oldRank} to ${newRank}`,
    };

    await storage.createNotification(notification);
    console.log(`[NOTIFICATIONS] Sent rank-up notification to user ${userId}: ${oldRank} → ${newRank}`);
  } catch (error) {
    console.error("[NOTIFICATIONS] Error sending rank-up notification:", error);
  }
}

export async function notifyFollowerActivity(followeeId: string, activityType: string, matchDetails?: { homeTeam: string; awayTeam: string; result: string }) {
  try {
    const followersResult = await storage.getFollowers(followeeId);
    
    let title = "";
    let message = "";

    if (activityType === "pick" && matchDetails) {
      title = "Followed User Made a Pick";
      message = `A user you follow picked ${matchDetails.result} for ${matchDetails.homeTeam} vs ${matchDetails.awayTeam}`;
    } else if (activityType === "rank_up") {
      const user = await storage.getUser(followeeId);
      title = "Followed User Ranked Up";
      message = `A user you follow reached ${user?.rank} rank!`;
    }

    for (const follower of followersResult) {
      const notification: InsertNotification = {
        userId: follower.followerId,
        type: "follower_activity",
        title,
        message,
        relatedUserId: followeeId,
      };

      await storage.createNotification(notification);
    }

    console.log(`[NOTIFICATIONS] Sent ${activityType} activity notifications to ${followersResult.length} followers of user ${followeeId}`);
  } catch (error) {
    console.error("[NOTIFICATIONS] Error sending follower activity notifications:", error);
  }
}

export async function notifyAchievementUnlocked(userId: string, achievementTitle: string, achievementDescription: string) {
  try {
    const notification: InsertNotification = {
      userId,
      type: "achievement",
      title: "Achievement Unlocked!",
      message: `${achievementTitle}: ${achievementDescription}`,
    };

    await storage.createNotification(notification);
    console.log(`[NOTIFICATIONS] Sent achievement notification to user ${userId}: ${achievementTitle}`);
  } catch (error) {
    console.error("[NOTIFICATIONS] Error sending achievement notification:", error);
  }
}

export async function notifyStarsEarned(userId: string, stars: number, matchDetails: { homeTeam: string; awayTeam: string }) {
  try {
    const notification: InsertNotification = {
      userId,
      type: "stars_earned",
      title: "Stars Earned!",
      message: `You earned ${stars} star${stars > 1 ? 's' : ''} for your correct prediction on ${matchDetails.homeTeam} vs ${matchDetails.awayTeam}`,
    };

    await storage.createNotification(notification);
    console.log(`[NOTIFICATIONS] Sent stars earned notification to user ${userId}: +${stars} stars`);
  } catch (error) {
    console.error("[NOTIFICATIONS] Error sending stars earned notification:", error);
  }
}

export async function notifyStarsLost(userId: string, matchDetails: { homeTeam: string; awayTeam: string }) {
  try {
    const notification: InsertNotification = {
      userId,
      type: "stars_lost",
      title: "Stars Lost",
      message: `You lost 1 star for your incorrect prediction on ${matchDetails.homeTeam} vs ${matchDetails.awayTeam}`,
    };

    await storage.createNotification(notification);
    console.log(`[NOTIFICATIONS] Sent stars lost notification to user ${userId}: -1 star`);
  } catch (error) {
    console.error("[NOTIFICATIONS] Error sending stars lost notification:", error);
  }
}

export async function notifyMatchEnded(matchId: string) {
  try {
    const match = await storage.getMatch(matchId);
    if (!match) return;

    const homeTeam = await storage.getTeam(match.homeTeamId);
    const awayTeam = await storage.getTeam(match.awayTeamId);

    const picks = await storage.getPicksByMatch(matchId);
    const userIds = Array.from(new Set(picks.map(p => p.userId)));

    for (const userId of userIds) {
      const notification: InsertNotification = {
        userId,
        type: "match_end",
        title: "Match Ended",
        message: `${homeTeam?.name} vs ${awayTeam?.name} has ended. Final: ${match.scoreHome}-${match.scoreAway}`,
        relatedMatchId: matchId,
      };

      await storage.createNotification(notification);
    }

    console.log(`[NOTIFICATIONS] Sent match end notifications for ${matchId} to ${userIds.length} users`);
  } catch (error) {
    console.error("[NOTIFICATIONS] Error sending match end notifications:", error);
  }
}

export async function notifyChallengeCompleted(
  userId: string, 
  challengeTitle: string, 
  bonusStars: number, 
  powerUpAwarded: string
) {
  try {
    // Format power-up name for display
    const powerUpDisplay = powerUpAwarded
      .split('_')
      .map(word => word.charAt(0) + word.slice(1).toLowerCase())
      .join(' ');
    
    const notification: InsertNotification = {
      userId,
      type: "achievement",
      title: "Daily Challenge Complete!",
      message: `${challengeTitle} completed! You earned ${bonusStars}★ and a ${powerUpDisplay} power-up.`,
    };

    await storage.createNotification(notification);
    console.log(`[NOTIFICATIONS] Sent challenge completion notification to user ${userId}: ${challengeTitle}`);
  } catch (error) {
    console.error("[NOTIFICATIONS] Error sending challenge completion notification:", error);
  }
}
