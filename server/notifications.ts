import { storage } from "./storage";
import type { InsertNotification } from "@shared/schema";
import { sendLineupChangeEmail, sendOddsReadyEmail } from "./email-service";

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

export async function notifyLineupChange(
  matchId: string,
  changedPlayers: { name: string; team: string; newStatus: string }[],
  revoteUntil: Date
) {
  try {
    const match = await storage.getMatch(matchId);
    if (!match) return;

    const homeTeam = await storage.getTeam(match.homeTeamId);
    const awayTeam = await storage.getTeam(match.awayTeamId);
    const homeTeamName = homeTeam?.name ?? 'Home';
    const awayTeamName = awayTeam?.name ?? 'Away';

    const playerSummary = changedPlayers.map(p => `${p.name} (${p.newStatus})`).join(', ');
    const deadline = revoteUntil.toLocaleString('en-AU', {
      month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit',
      timeZone: 'UTC', timeZoneName: 'short',
    });

    const matchPicks = await storage.getPicksByMatch(matchId);
    // Only notify authenticated users (userId not null / not a guest placeholder)
    const pickerUserIds = Array.from(new Set(matchPicks.map(p => p.userId).filter(Boolean)));

    let notified = 0;
    for (const userId of pickerUserIds) {
      await storage.createNotification({
        userId,
        type: "lineup_change",
        title: "Prediction Updated",
        message: `${playerSummary} — ${homeTeamName} vs ${awayTeamName} prediction refreshed. Re-pick available until ${deadline}.`,
        relatedMatchId: matchId,
      } as InsertNotification);

      // Send email if user has emailNotifications enabled
      try {
        const user = await storage.getUser(userId);
        if (user?.email && user.emailNotifications && user.emailVerified) {
          await sendLineupChangeEmail(
            user.email,
            user.username ?? user.firstName ?? 'Forecaster',
            homeTeamName,
            awayTeamName,
            matchId,
            changedPlayers,
            revoteUntil
          );
        }
      } catch (emailErr) {
        console.error(`[NOTIFICATIONS] Failed to send lineup change email to user ${userId}:`, emailErr);
      }

      notified++;
    }

    console.log(`[NOTIFICATIONS] Lineup change: notified ${notified} pickers for ${homeTeamName} vs ${awayTeamName} (${changedPlayers.length} player(s) affected)`);
  } catch (error) {
    console.error("[NOTIFICATIONS] Error sending lineup change notifications:", error);
  }
}

export async function notifyPremiumOddsReady(matchId: string) {
  try {
    const match = await storage.getMatch(matchId);
    if (!match) return;

    const homeTeam = await storage.getTeam(match.homeTeamId);
    const awayTeam = await storage.getTeam(match.awayTeamId);
    const homeTeamName = homeTeam?.name ?? 'Home';
    const awayTeamName = awayTeam?.name ?? 'Away';

    const premiumUsers = await storage.getPremiumUsers();

    let notified = 0;
    for (const user of premiumUsers) {
      await storage.createNotification({
        userId: user.id,
        type: "odds_ready",
        title: "Signal Live",
        message: `Odds are now available for ${homeTeamName} vs ${awayTeamName} — your betting signal is ready.`,
        relatedMatchId: matchId,
      } as InsertNotification);

      try {
        await sendOddsReadyEmail(
          user.email,
          user.username ?? 'Forecaster',
          homeTeamName,
          awayTeamName,
          matchId,
          match.league
        );
      } catch (emailErr) {
        console.error(`[NOTIFICATIONS] Failed to send odds-ready email to user ${user.id}:`, emailErr);
      }

      notified++;
    }

    console.log(`[ODDS-NOTIFY] Notified ${notified} premium users for ${homeTeamName} vs ${awayTeamName}`);
  } catch (error) {
    console.error("[NOTIFICATIONS] Error sending odds-ready notifications:", error);
  }
}
