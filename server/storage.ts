import {
  users,
  teams,
  matches,
  predictions,
  picks,
  grading,
  analyticsLearnings,
  teamPerformanceMemory,
  memoryValidationEvents,
  pointsLedger,
  achievements,
  userAchievements,
  cosmetics,
  userCosmetics,
  dailyGold,
  weeklyWinners,
  monthlyWinners,
  userSeenPredictions,
  communityCounter,
  machineStats,
  threads,
  threadParticipants,
  messages,
  playByPlayEvents,
  follows,
  notifications,
  passwordResetTokens,
  type User,
  type UpsertUser,
  type Team,
  type InsertTeam,
  type Match,
  type InsertMatch,
  type Prediction,
  type InsertPrediction,
  type Pick,
  type InsertPick,
  type Grading,
  type InsertGrading,
  type AnalyticsLearning,
  type InsertAnalyticsLearning,
  type TeamPerformanceMemory,
  type InsertTeamPerformanceMemory,
  type MemoryValidationEvent,
  type InsertMemoryValidationEvent,
  type PointsLedger,
  type InsertPointsLedger,
  type Achievement,
  type InsertAchievement,
  type UserAchievement,
  type InsertUserAchievement,
  type Cosmetic,
  type InsertCosmetic,
  type UserCosmetic,
  type InsertUserCosmetic,
  type DailyGold,
  type InsertDailyGold,
  type WeeklyWinner,
  type InsertWeeklyWinner,
  type MonthlyWinner,
  type InsertMonthlyWinner,
  type CommunityCounter,
  type InsertCommunityCounter,
  type MachineStats,
  type InsertMachineStats,
  type Thread,
  type InsertThread,
  type ThreadParticipant,
  type InsertThreadParticipant,
  type Message,
  type InsertMessage,
  type PlayByPlayEvent,
  type InsertPlayByPlayEvent,
  type Follow,
  type InsertFollow,
  type Notification,
  type InsertNotification,
  type PasswordResetToken,
  type InsertPasswordResetToken,
  valueBets,
  type ValueBet,
  type InsertValueBet,
  parlays,
  type Parlay,
  type InsertParlay,
  parlayLegs,
  type ParlayLeg,
  type InsertParlayLeg,
  bankrollHistory,
  type BankrollHistory,
  type InsertBankrollHistory,
  playerGameStats,
  type PlayerGameStats,
  type InsertPlayerGameStats,
  dailyChallenges,
  type DailyChallenge,
  type InsertDailyChallenge,
  userDailyChallengeProgress,
  type UserDailyChallengeProgress,
  type InsertUserDailyChallengeProgress,
  bounties,
  type Bounty,
  type InsertBounty,
  dailyBountyOffers,
  type DailyBountyOffer,
  type InsertDailyBountyOffer,
  userBounties,
  type UserBounty,
  type InsertUserBounty,
  userPowerUps,
  type UserPowerUp,
  type InsertUserPowerUp,
  powerUpInventory,
  type PowerUpInventory,
  type InsertPowerUpInventory,
  dayPassActivations,
  type DayPassActivation,
  type InsertDayPassActivation,
  matchPeekUsage,
  type MatchPeekUsage,
  type InsertMatchPeekUsage,
  powerUpActivations,
  type PowerUpActivation,
  type InsertPowerUpActivation,
  powerUpUsageLog,
  type PowerUpUsageLog,
  type InsertPowerUpUsageLog,
} from "@shared/schema";
import { db } from "./db";
import { eq, and, desc, asc, sql, ilike, or, gte, lte, isNotNull, isNull, inArray, lt, gt, sum } from "drizzle-orm";

// Custom error classes for domain-specific failures
export class PowerUpLimitExceededError extends Error {
  constructor(powerUpType: string) {
    super(`No ${powerUpType} available today`);
    this.name = 'PowerUpLimitExceededError';
  }
}

export class UserNotFoundError extends Error {
  constructor() {
    super("User not found");
    this.name = 'UserNotFoundError';
  }
}

export const POWER_UP_LIMITS = {
  SAFETY_NET: { weekly: 2, daily: 0, description: "Protected pick - converts loss to push (no stars lost)" },
  SECOND_CHANCE: { weekly: 0, daily: 1, description: "Undo one pick per day" },
} as const;

export type PowerUpType = keyof typeof POWER_UP_LIMITS;

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  upsertUser(user: UpsertUser): Promise<User>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  updateUser(id: string, data: Partial<User>): Promise<User | undefined>;
  searchUsers(query: string): Promise<User[]>;
  deleteUserAccount(userId: string): Promise<void>;
  exportUserData(userId: string): Promise<any>;
  
  getTeam(id: string): Promise<Team | undefined>;
  getTeamByName(name: string): Promise<Team | undefined>;
  createTeam(team: InsertTeam): Promise<Team>;
  
  getMatch(id: string): Promise<Match | undefined>;
  getMatchByExternalId(externalId: string): Promise<Match | undefined>;
  createMatch(match: InsertMatch): Promise<Match>;
  updateMatch(id: string, data: Partial<Match>): Promise<Match | undefined>;
  getMatches(filters?: any): Promise<Match[]>;
  getMatchesByTeams(homeTeamId: string, awayTeamId: string, sport: string, league: string): Promise<Match[]>;
  getNextScheduledMatch(): Promise<Match | undefined>;
  
  createPrediction(prediction: InsertPrediction): Promise<Prediction>;
  getPredictionByMatchId(matchId: string): Promise<Prediction | undefined>;
  deletePrediction(matchId: string): Promise<void>;
  getAllPredictionsForExport(): Promise<any[]>;
  
  createPick(pick: InsertPick): Promise<Pick>;
  getUserPickForMatch(userId: string, matchId: string): Promise<Pick | undefined>;
  getPicksByMatch(matchId: string): Promise<Pick[]>;
  deleteUserPick(userId: string, matchId: string): Promise<void>;
  undoPickWithTransaction(params: {
    userId: string;
    matchId: string;
    choice: "AGREE" | "DISAGREE";
  }): Promise<void>;
  createPickWithTransaction(params: {
    pick: InsertPick;
    choice: "AGREE" | "DISAGREE";
    ledgerEntries: InsertPointsLedger[];
  }): Promise<Pick>;
  
  getCommunityCounter(matchId: string): Promise<CommunityCounter | undefined>;
  updateCommunityCounter(matchId: string, data: Partial<CommunityCounter>): Promise<CommunityCounter>;
  decrementCommunityCounter(matchId: string, choice: "AGREE" | "DISAGREE"): Promise<void>;
  
  getDailyGold(date: Date): Promise<DailyGold | undefined>;
  createDailyGold(gold: InsertDailyGold): Promise<DailyGold>;
  updateDailyGold(date: Date, data: Partial<DailyGold>): Promise<DailyGold | undefined>;
  
  addSeenPrediction(userId: string, matchId: string, seenDate: Date): Promise<void>;
  getSeenPredictions(userId: string, seenDate: Date): Promise<string[]>;
  clearOldSeenPredictions(userId: string, beforeDate: Date): Promise<void>;
  
  createGrading(grading: InsertGrading): Promise<Grading>;
  getGradingByMatchId(matchId: string): Promise<Grading | undefined>;
  
  createAnalyticsLearning(learning: InsertAnalyticsLearning): Promise<AnalyticsLearning>;
  getRelevantLearnings(homeTeamId: string, awayTeamId: string, league: string): Promise<AnalyticsLearning[]>;
  
  createTeamPerformanceMemory(memory: InsertTeamPerformanceMemory): Promise<TeamPerformanceMemory>;
  getTeamMemories(teamId: string, limit?: number): Promise<TeamPerformanceMemory[]>;
  getTeamMemoriesByName(teamName: string): Promise<TeamPerformanceMemory[]>;
  getMemoryValidationEvents(memoryId: string): Promise<MemoryValidationEvent[]>;
  getTeamValidationEvents(teamName: string): Promise<MemoryValidationEvent[]>;
  getTeamGradedMatches(teamName: string, limit?: number): Promise<any[]>;
  incrementMemoryValidation(memoryId: string, isValidated: boolean): Promise<void>;
  incrementMemoryValidationWithContext(memoryId: string, matchId: string, isValidated: boolean, opponentTeamId: string, opponentStrengthScore: number, wasHome: boolean): Promise<void>;
  
  createPointsLedger(entry: InsertPointsLedger): Promise<PointsLedger>;
  getUserPointsHistory(userId: string): Promise<PointsLedger[]>;
  
  getAllAchievements(): Promise<Achievement[]>;
  createAchievement(achievement: InsertAchievement): Promise<Achievement>;
  getUserAchievements(userId: string): Promise<UserAchievement[]>;
  createUserAchievement(userAchievement: InsertUserAchievement): Promise<UserAchievement>;
  
  getAllCosmetics(): Promise<Cosmetic[]>;
  getUserCosmetics(userId: string): Promise<UserCosmetic[]>;
  getCosmeticOwnershipCounts(): Promise<Map<string, number>>;
  unlockCosmeticForUser(userId: string, cosmeticId: string): Promise<UserCosmetic>;
  unlockAllCosmeticsForUser(userId: string): Promise<void>;
  equipCosmetic(userId: string, cosmeticId: string): Promise<void>;
  unequipCosmetic(userId: string, cosmeticId: string): Promise<void>;
  applyMultipleCosmetics(userId: string, badgeId: string | null, titleId: string | null, colorId: string | null): Promise<void>;
  
  createWeeklyWinner(winner: InsertWeeklyWinner): Promise<WeeklyWinner>;
  getAllWeeklyWinners(): Promise<WeeklyWinner[]>;
  getWeeklyWinnerByWeek(weekEndDate: Date): Promise<WeeklyWinner | undefined>;
  getUserWeeklyWinCount(userId: string): Promise<number>;
  
  createMonthlyWinner(winner: InsertMonthlyWinner): Promise<MonthlyWinner>;
  getAllMonthlyWinners(): Promise<MonthlyWinner[]>;
  getMonthlyWinnerByMonth(monthEndDate: Date): Promise<MonthlyWinner | undefined>;
  getCurrentMonthBoundaries(): { start: Date; end: Date };
  
  createFollow(follow: InsertFollow): Promise<Follow>;
  deleteFollow(followerId: string, followeeId: string): Promise<void>;
  isFollowing(followerId: string, followeeId: string): Promise<boolean>;
  getFollowers(followeeId: string): Promise<Follow[]>;
  getFollowing(followerId: string): Promise<Follow[]>;
  
  createThread(thread: InsertThread): Promise<Thread>;
  getThread(id: string): Promise<Thread | undefined>;
  addThreadParticipant(participant: InsertThreadParticipant): Promise<void>;
  getThreadMessages(threadId: string): Promise<Message[]>;
  createMessage(message: InsertMessage): Promise<Message>;
  deleteOldMatchChatMessages(hoursOld: number): Promise<number>;
  clearOldMatchThreads(hoursOld: number): Promise<number>;
  getUserActiveMatchChats(userId: string): Promise<any[]>;
  findOrCreateDMThread(participantIds: string[]): Promise<Thread>;
  getUserDMThreads(userId: string): Promise<any[]>;
  getThreadParticipants(threadId: string): Promise<any[]>;
  
  createPlayByPlayEvent(event: InsertPlayByPlayEvent): Promise<PlayByPlayEvent>;
  getPlayByPlayEvents(matchId: string): Promise<PlayByPlayEvent[]>;
  
  createNotification(notification: InsertNotification): Promise<Notification>;
  getUserNotifications(userId: string): Promise<Notification[]>;
  markNotificationAsRead(id: string): Promise<void>;
  markAllNotificationsAsRead(userId: string): Promise<void>;
  getUnreadNotificationCount(userId: string): Promise<number>;
  
  getLeaderboard(period: string, board: string): Promise<any[]>;
  getUserLeaderboardPosition(userId: string, period: string, board: string): Promise<{
    position: number | null;
    stars: number;
    gapToFirst: number;
    topUserStars: number;
    totalUsers: number;
  } | null>;
  getUserStats(userId: string): Promise<{ totalPicks: number; correctPicks: number; winRate: number; }>;
  getUserRecentPicks(userId: string, limit?: number): Promise<any[]>;

  getMachineStats(): Promise<MachineStats>;
  updateMachineStats(data: Partial<MachineStats>): Promise<MachineStats>;

  createPasswordResetToken(token: InsertPasswordResetToken): Promise<PasswordResetToken>;
  getPasswordResetTokenById(id: string): Promise<PasswordResetToken | undefined>;
  deletePasswordResetTokenById(id: string): Promise<void>;
  deleteUserPasswordResetTokens(userId: string): Promise<void>;
  
  deleteMockPredictionsAndMatches(): Promise<{ predictionsDeleted: number; matchesDeleted: number; }>;
  
  // Betting Lab
  createValueBet(valueBet: InsertValueBet): Promise<string>;
  getValueBetsByMatchId(matchId: string): Promise<ValueBet[]>;
  getAllValueBets(): Promise<ValueBet[]>;
  updateValueBet(id: string, data: Partial<ValueBet>): Promise<ValueBet | undefined>;
  
  createParlay(parlay: InsertParlay): Promise<string>;
  getAllParlays(): Promise<Parlay[]>;
  updateParlay(id: string, data: Partial<Parlay>): Promise<Parlay | undefined>;
  
  createParlayLeg(parlayLeg: InsertParlayLeg): Promise<void>;
  getParlayLegs(parlayId: string): Promise<ParlayLeg[]>;
  updateParlayLeg(id: string, data: Partial<ParlayLeg>): Promise<void>;
  
  createBankrollHistory(entry: InsertBankrollHistory): Promise<void>;
  getBankrollHistory(limit?: number): Promise<BankrollHistory[]>;
  getCurrentBankroll(): Promise<number>;
  getTeamById(teamId: string): Promise<Team | undefined>;
  
  // Player Game Stats
  savePlayerGameStats(stats: any[]): Promise<void>;
  getPlayerGameStatsByMatch(matchId: string): Promise<any[]>;
  deletePlayerGameStats(matchId: string): Promise<void>;
  
  // Feature Audit (ML)
  createFeatureAudit(audit: { matchId: string; modelVersion: string; features: any; probRaw: number; probCalibrated: number; }): Promise<void>;
  getFeatureAuditByMatchId(matchId: string): Promise<any | undefined>;
  
  // Admin operations
  getAllUsers(params: { search?: string; limit: number; offset: number }): Promise<User[]>;
  getUserCount(search?: string): Promise<number>;
  getUserPickStats(userId: string): Promise<{ totalPicks: number; correctPicks: number; winRate: number; byLeague?: any }>;
  updateUserSubscription(userId: string, data: { subscriptionStatus: string; subscriptionTier: string | null; subscriptionExpiresAt: Date | null }): Promise<void>;
  banUser(userId: string, reason: string): Promise<void>;
  unbanUser(userId: string): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  getAdminStats(): Promise<{ totalUsers: number; activeSubscriptions: number; bannedUsers: number; picksToday: number; picksTotalGraded: number }>;
  
  // Daily Challenges
  getDailyChallenges(): Promise<DailyChallenge[]>;
  getUserDailyChallengeProgress(userId: string, date: Date): Promise<UserDailyChallengeProgress[]>;
  updateDailyChallengeProgress(userId: string, challengeId: string, progress: number, target: number, isCompleted: boolean): Promise<UserDailyChallengeProgress | undefined>;
  initializeDailyChallengesForUser(userId: string, date: Date): Promise<void>;
  
  // Bounties (Season 2 system)
  upsertBounty(bounty: Omit<Bounty, "createdAt">): Promise<Bounty>;
  getDailyBountyOffers(date: string): Promise<DailyBountyOffer[]>;
  createDailyBountyOffer(offer: Omit<InsertDailyBountyOffer, "id">): Promise<DailyBountyOffer>;
  getUserBountyForDate(userId: string, date: string, slot: number): Promise<UserBounty | undefined>;
  getUserActiveBounties(userId: string, date: string): Promise<UserBounty[]>;
  createUserBounty(userBounty: Omit<InsertUserBounty, "id">): Promise<UserBounty>;
  updateUserBounty(id: string, data: Partial<UserBounty>): Promise<UserBounty | undefined>;
  grantPowerUpToInventory(userId: string, powerUpType: string): Promise<void>;
  
  // Stripe operations
  updateStripeCustomerId(userId: string, stripeCustomerId: string | null): Promise<User | undefined>;
  updateStripeSubscriptionId(userId: string, stripeSubscriptionId: string | null): Promise<User | undefined>;
  updateStripeInfo(userId: string, data: { stripeCustomerId: string | null; stripeSubscriptionId: string | null }): Promise<User | undefined>;
  getUserByStripeCustomerId(stripeCustomerId: string): Promise<User | undefined>;
  
  // Power-ups (Premium)
  getUserPowerUps(userId: string, weekStart: Date): Promise<{ [key: string]: { available: number; max: number } }>;
  initializeUserPowerUps(userId: string, weekStart: Date): Promise<void>;
  getPowerUpActivations(userId: string, weekStart: Date, weekEnd: Date): Promise<PowerUpActivation[]>;
  activatePowerUp(activation: InsertPowerUpActivation): Promise<PowerUpActivation>;
  consumePowerUp(userId: string, powerUpType: PowerUpType, weekStart: Date): Promise<void>;
  resetWeeklyPowerUps(userId: string, weekStart: Date): Promise<void>;
  resetWeeklyPowerUpInventory(): Promise<void>;
  resetMonthlyPowerUps(userId: string, monthStart: Date): Promise<void>;
  getPowerUpActivation(pickId: string): Promise<PowerUpActivation | undefined>;
  
  // Power-up Inventory (Earned)
  earnPowerUp(userId: string, powerUpType: string, count?: number): Promise<void>;
  usePowerUp(userId: string, powerUpType: string, matchId?: string): Promise<void>;
  getPowerUpInventory(userId: string): Promise<{ [key: string]: number }>;
  activateDayPass(userId: string, powerUpType: string): Promise<void>;
  checkDayPassActive(userId: string, powerUpType: string): Promise<boolean>;
  cleanupExpiredDayPasses(): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    const [user] = await db
      .insert(users)
      .values(userData)
      .onConflictDoUpdate({
        target: users.id,
        set: {
          ...userData,
          updatedAt: new Date(),
        },
      })
      .returning();
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user;
  }

  async updateUser(id: string, data: Partial<User>): Promise<User | undefined> {
    const [user] = await db
      .update(users)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();
    return user;
  }

  async touchUserActivity(userId: string): Promise<void> {
    await db
      .update(users)
      .set({ lastActiveDate: new Date() })
      .where(eq(users.id, userId));
  }

  async searchUsers(query: string): Promise<User[]> {
    return await db
      .select()
      .from(users)
      .where(or(ilike(users.username, `%${query}%`), ilike(users.email, `%${query}%`)))
      .limit(20);
  }

  async deleteUserAccount(userId: string): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(notifications).where(eq(notifications.userId, userId));
      await tx.delete(follows).where(or(eq(follows.followerId, userId), eq(follows.followeeId, userId)));
      await tx.delete(userAchievements).where(eq(userAchievements.userId, userId));
      await tx.delete(pointsLedger).where(eq(pointsLedger.userId, userId));
      await tx.delete(picks).where(eq(picks.userId, userId));
      await tx.delete(userSeenPredictions).where(eq(userSeenPredictions.userId, userId));
      await tx.delete(messages).where(eq(messages.userId, userId));
      await tx.delete(threadParticipants).where(eq(threadParticipants.userId, userId));
      await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
      await tx.delete(users).where(eq(users.id, userId));
    });
  }

  async exportUserData(userId: string): Promise<any> {
    const user = await this.getUser(userId);
    const userPicks = await db.select().from(picks).where(eq(picks.userId, userId));
    const userPoints = await db.select().from(pointsLedger).where(eq(pointsLedger.userId, userId));
    const userAchievementsData = await db.select().from(userAchievements).where(eq(userAchievements.userId, userId));
    const userMessages = await db.select().from(messages).where(eq(messages.userId, userId));
    const userFollowers = await db.select().from(follows).where(eq(follows.followeeId, userId));
    const userFollowing = await db.select().from(follows).where(eq(follows.followerId, userId));
    const userNotifications = await db.select().from(notifications).where(eq(notifications.userId, userId));

    return {
      user,
      picks: userPicks,
      pointsHistory: userPoints,
      achievements: userAchievementsData,
      messages: userMessages,
      followers: userFollowers,
      following: userFollowing,
      notifications: userNotifications,
      exportDate: new Date().toISOString(),
    };
  }

  async getTeam(id: string): Promise<Team | undefined> {
    const [team] = await db.select().from(teams).where(eq(teams.id, id));
    return team;
  }

  async getTeamByName(name: string): Promise<Team | undefined> {
    const [team] = await db.select().from(teams).where(eq(teams.name, name));
    return team;
  }

  async createTeam(team: InsertTeam): Promise<Team> {
    const [newTeam] = await db.insert(teams).values(team).returning();
    return newTeam;
  }

  async getMatch(id: string): Promise<Match | undefined> {
    const [match] = await db.select().from(matches).where(eq(matches.id, id));
    return match;
  }

  async getMatchByExternalId(externalId: string): Promise<Match | undefined> {
    const [match] = await db.select().from(matches).where(eq(matches.externalId, externalId));
    return match;
  }

  async createMatch(match: InsertMatch): Promise<Match> {
    const [newMatch] = await db.insert(matches).values(match).returning();
    return newMatch;
  }

  async updateMatch(id: string, data: Partial<Match>): Promise<Match | undefined> {
    const [match] = await db
      .update(matches)
      .set(data)
      .where(eq(matches.id, id))
      .returning();
    return match;
  }

  async getMatches(filters?: any): Promise<Match[]> {
    return await db.select().from(matches).orderBy(desc(matches.startTime)).limit(50);
  }

  async getMatchesByTeams(homeTeamId: string, awayTeamId: string, sport: string, league: string): Promise<Match[]> {
    return await db.select()
      .from(matches)
      .where(
        and(
          eq(matches.sport, sport),
          eq(matches.league, league),
          or(
            and(eq(matches.homeTeamId, homeTeamId), eq(matches.awayTeamId, awayTeamId)),
            and(eq(matches.homeTeamId, awayTeamId), eq(matches.awayTeamId, homeTeamId))
          )
        )
      )
      .orderBy(desc(matches.startTime));
  }

  async getNextScheduledMatch(): Promise<Match | undefined> {
    const now = new Date();
    const [match] = await db.select()
      .from(matches)
      .where(
        and(
          eq(matches.status, 'SCHEDULED'),
          sql`${matches.startTime} > ${now}`
        )
      )
      .orderBy(asc(matches.startTime))
      .limit(1);
    return match;
  }

  async createPrediction(prediction: InsertPrediction): Promise<Prediction> {
    const [newPrediction] = await db.insert(predictions).values(prediction).returning();
    return newPrediction;
  }

  async getPredictionByMatchId(matchId: string): Promise<Prediction | undefined> {
    const [prediction] = await db.select().from(predictions).where(eq(predictions.matchId, matchId));
    return prediction;
  }

  async deletePrediction(matchId: string): Promise<void> {
    await db.delete(predictions).where(eq(predictions.matchId, matchId));
  }

  async getAllPredictionsForExport(): Promise<any[]> {
    // Get all predictions with their matches
    const allPredictions = await db
      .select()
      .from(predictions)
      .orderBy(desc(predictions.createdAt));
    
    const results = await Promise.all(
      allPredictions.map(async (pred) => {
        const match = await this.getMatch(pred.matchId);
        if (!match) return null;
        
        const homeTeam = await this.getTeam(match.homeTeamId);
        const awayTeam = await this.getTeam(match.awayTeamId);
        const gradingData = await this.getGradingByMatchId(pred.matchId);
        
        return {
          prediction: pred,
          match,
          homeTeam,
          awayTeam,
          grading: gradingData || null,
        };
      })
    );
    
    return results.filter(r => r !== null);
  }

  async createPick(pick: InsertPick): Promise<Pick> {
    const [newPick] = await db.insert(picks).values(pick).returning();
    return newPick;
  }

  async createPickWithTransaction(params: {
    pick: InsertPick;
    choice: "AGREE" | "DISAGREE";
    ledgerEntries: InsertPointsLedger[];
  }): Promise<Pick> {
    return await db.transaction(async (tx) => {
      // 1. Lock user row to prevent race conditions
      const [userLocked] = await tx
        .select()
        .from(users)
        .where(eq(users.id, params.pick.userId))
        .for('update');

      if (!userLocked) {
        throw new UserNotFoundError();
      }

      // 2. Create pick
      const [newPick] = await tx.insert(picks).values(params.pick).returning();

      // 3. Update user's last activity date (for rank decay system)
      await tx
        .update(users)
        .set({ lastActiveDate: new Date() })
        .where(eq(users.id, params.pick.userId));

      // 4. Upsert community counter (prevents race condition on initialization)
      const agreeIncrement = params.choice === "AGREE" ? 1 : 0;
      const disagreeIncrement = params.choice === "DISAGREE" ? 1 : 0;

      const [existingCounter] = await tx
        .select()
        .from(communityCounter)
        .where(eq(communityCounter.matchId, params.pick.matchId));

      if (existingCounter) {
        await tx
          .update(communityCounter)
          .set({
            agreeCount: sql`${communityCounter.agreeCount} + ${agreeIncrement}`,
            disagreeCount: sql`${communityCounter.disagreeCount} + ${disagreeIncrement}`,
          })
          .where(eq(communityCounter.matchId, params.pick.matchId));
      } else {
        // Insert new counter (race handled by unique constraint on matchId)
        try {
          await tx.insert(communityCounter).values({
            matchId: params.pick.matchId,
            agreeCount: params.choice === "AGREE" ? 1 : 0,
            disagreeCount: params.choice === "DISAGREE" ? 1 : 0,
          });
        } catch (error: any) {
          // If concurrent insert happened, update instead
          if (error.code === '23505') { // Unique violation
            await tx
              .update(communityCounter)
              .set({
                agreeCount: sql`${communityCounter.agreeCount} + ${agreeIncrement}`,
                disagreeCount: sql`${communityCounter.disagreeCount} + ${disagreeIncrement}`,
              })
              .where(eq(communityCounter.matchId, params.pick.matchId));
          } else {
            throw error;
          }
        }
      }

      // 5. Create power-up audit trail ledger entries
      if (params.ledgerEntries.length > 0) {
        await tx.insert(pointsLedger).values(params.ledgerEntries);
      }

      return newPick;
    });
  }

  async getUserPickForMatch(userId: string, matchId: string): Promise<Pick | undefined> {
    const [pick] = await db
      .select()
      .from(picks)
      .where(and(eq(picks.userId, userId), eq(picks.matchId, matchId)));
    return pick;
  }

  async getPicksByMatch(matchId: string): Promise<Pick[]> {
    return await db.select().from(picks).where(eq(picks.matchId, matchId));
  }

  async deleteUserPick(userId: string, matchId: string): Promise<void> {
    await db.delete(picks).where(and(eq(picks.userId, userId), eq(picks.matchId, matchId)));
  }

  async undoPickWithTransaction(params: {
    userId: string;
    matchId: string;
    choice: "AGREE" | "DISAGREE";
  }): Promise<void> {
    await db.transaction(async (tx) => {
      // 1. Delete the pick
      await tx.delete(picks).where(and(eq(picks.userId, params.userId), eq(picks.matchId, params.matchId)));

      // 2. Decrement community counter (with row-level lock to prevent race conditions)
      const agreeDecrement = params.choice === "AGREE" ? 1 : 0;
      const disagreeDecrement = params.choice === "DISAGREE" ? 1 : 0;

      const [existingCounter] = await tx
        .select()
        .from(communityCounter)
        .where(eq(communityCounter.matchId, params.matchId))
        .for('update'); // Row-level lock

      if (existingCounter) {
        await tx
          .update(communityCounter)
          .set({
            agreeCount: sql`GREATEST(0, ${communityCounter.agreeCount} - ${agreeDecrement})`,
            disagreeCount: sql`GREATEST(0, ${communityCounter.disagreeCount} - ${disagreeDecrement})`,
            updatedAt: new Date(),
          })
          .where(eq(communityCounter.matchId, params.matchId));
      }
      // If counter doesn't exist, it's OK - match may have been cleaned up
    });
  }

  async getCommunityCounter(matchId: string): Promise<CommunityCounter | undefined> {
    const [counter] = await db.select().from(communityCounter).where(eq(communityCounter.matchId, matchId));
    return counter;
  }

  async updateCommunityCounter(matchId: string, data: Partial<CommunityCounter>): Promise<CommunityCounter> {
    const [counter] = await db
      .insert(communityCounter)
      .values({ matchId, ...data, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: communityCounter.matchId,
        set: { ...data, updatedAt: new Date() },
      })
      .returning();
    return counter;
  }

  async decrementCommunityCounter(matchId: string, choice: "AGREE" | "DISAGREE"): Promise<void> {
    const agreeDecrement = choice === "AGREE" ? 1 : 0;
    const disagreeDecrement = choice === "DISAGREE" ? 1 : 0;

    await db
      .update(communityCounter)
      .set({
        agreeCount: sql`GREATEST(0, ${communityCounter.agreeCount} - ${agreeDecrement})`,
        disagreeCount: sql`GREATEST(0, ${communityCounter.disagreeCount} - ${disagreeDecrement})`,
        updatedAt: new Date(),
      })
      .where(eq(communityCounter.matchId, matchId));
  }

  async getDailyGold(date: Date): Promise<DailyGold | undefined> {
    const [gold] = await db.select().from(dailyGold).where(eq(dailyGold.goldDate, date));
    return gold;
  }

  async createDailyGold(gold: InsertDailyGold): Promise<DailyGold> {
    const [newGold] = await db.insert(dailyGold).values(gold).returning();
    return newGold;
  }

  async updateDailyGold(date: Date, data: Partial<DailyGold>): Promise<DailyGold | undefined> {
    const [gold] = await db
      .update(dailyGold)
      .set(data)
      .where(eq(dailyGold.goldDate, date))
      .returning();
    return gold;
  }

  async addSeenPrediction(userId: string, matchId: string, seenDate: Date): Promise<void> {
    const dateStr = seenDate.toISOString().split('T')[0]; // YYYY-MM-DD
    await db.insert(userSeenPredictions).values({ userId, matchId, seenDate: dateStr }).onConflictDoNothing();
  }

  async getSeenPredictions(userId: string, seenDate: Date): Promise<string[]> {
    const dateStr = seenDate.toISOString().split('T')[0]; // YYYY-MM-DD
    const results = await db
      .select({ matchId: userSeenPredictions.matchId })
      .from(userSeenPredictions)
      .where(and(
        eq(userSeenPredictions.userId, userId),
        eq(userSeenPredictions.seenDate, dateStr)
      ));
    return results.map(r => r.matchId);
  }

  async clearOldSeenPredictions(userId: string, beforeDate: Date): Promise<void> {
    const dateStr = beforeDate.toISOString().split('T')[0]; // YYYY-MM-DD
    await db.delete(userSeenPredictions).where(
      and(
        eq(userSeenPredictions.userId, userId),
        lt(userSeenPredictions.seenDate, dateStr)
      )
    );
  }

  async createGrading(gradingData: InsertGrading): Promise<Grading> {
    const [newGrading] = await db.insert(grading).values(gradingData).returning();
    return newGrading;
  }

  async getGradingByMatchId(matchId: string): Promise<Grading | undefined> {
    const [gradingResult] = await db.select().from(grading).where(eq(grading.matchId, matchId));
    return gradingResult;
  }

  async createAnalyticsLearning(learningData: InsertAnalyticsLearning): Promise<AnalyticsLearning> {
    const [newLearning] = await db.insert(analyticsLearnings).values(learningData).returning();
    return newLearning;
  }

  async getRelevantLearnings(homeTeamId: string, awayTeamId: string, league: string): Promise<AnalyticsLearning[]> {
    // Get learnings that are:
    // 1. Specific to home team OR
    // 2. Specific to away team OR
    // 3. League-wide (no team specified)
    
    const learnings = await db
      .select()
      .from(analyticsLearnings)
      .where(
        or(
          eq(analyticsLearnings.teamId, homeTeamId),
          eq(analyticsLearnings.teamId, awayTeamId),
          and(
            isNull(analyticsLearnings.teamId),
            eq(analyticsLearnings.league, league)
          )
        )
      )
      .orderBy(desc(analyticsLearnings.confidence), desc(analyticsLearnings.createdAt));
    
    return learnings;
  }

  async createTeamPerformanceMemory(memoryData: InsertTeamPerformanceMemory): Promise<TeamPerformanceMemory> {
    const [newMemory] = await db.insert(teamPerformanceMemory).values(memoryData).returning();
    return newMemory;
  }

  async getTeamMemories(teamId: string, limit: number = 20): Promise<TeamPerformanceMemory[]> {
    // Get the most recent and relevant memories for a team
    // Weight recent memories higher, and prefer validated patterns
    const memories = await db
      .select()
      .from(teamPerformanceMemory)
      .where(eq(teamPerformanceMemory.teamId, teamId))
      .orderBy(
        desc(teamPerformanceMemory.lastSeenAt),
        desc(sql`${teamPerformanceMemory.timesValidated} - ${teamPerformanceMemory.timesInvalidated}`)
      )
      .limit(limit);
    
    return memories;
  }

  async incrementMemoryValidation(memoryId: string, isValidated: boolean): Promise<void> {
    // Legacy method - kept for backward compatibility
    // Use incrementMemoryValidationWithContext for enhanced tracking
    const memory = await db
      .select()
      .from(teamPerformanceMemory)
      .where(eq(teamPerformanceMemory.id, memoryId))
      .limit(1);
    
    if (memory.length === 0) return;
    
    const currentMemory = memory[0];
    const totalTests = currentMemory.timesValidated + currentMemory.timesInvalidated + 1;
    const newValidated = isValidated ? currentMemory.timesValidated + 1 : currentMemory.timesValidated;
    const confidenceScore = newValidated / totalTests;
    
    if (isValidated) {
      await db
        .update(teamPerformanceMemory)
        .set({
          timesValidated: sql`${teamPerformanceMemory.timesValidated} + 1`,
          confidenceScore: confidenceScore,
          lastValidatedAt: new Date(),
          lastSeenAt: new Date(),
        })
        .where(eq(teamPerformanceMemory.id, memoryId));
    } else {
      await db
        .update(teamPerformanceMemory)
        .set({
          timesInvalidated: sql`${teamPerformanceMemory.timesInvalidated} + 1`,
          confidenceScore: confidenceScore,
          lastValidatedAt: new Date(),
          lastSeenAt: new Date(),
        })
        .where(eq(teamPerformanceMemory.id, memoryId));
    }
  }

  async incrementMemoryValidationWithContext(
    memoryId: string,
    matchId: string,
    isValidated: boolean,
    opponentTeamId: string,
    opponentStrengthScore: number,
    wasHome: boolean
  ): Promise<void> {
    // Enhanced validation tracking with full context
    const memory = await db
      .select()
      .from(teamPerformanceMemory)
      .where(eq(teamPerformanceMemory.id, memoryId))
      .limit(1);
    
    if (memory.length === 0) return;
    
    const currentMemory = memory[0];
    
    // Calculate new confidence score
    const totalTests = currentMemory.timesValidated + currentMemory.timesInvalidated + 1;
    const newValidated = isValidated ? currentMemory.timesValidated + 1 : currentMemory.timesValidated;
    const confidenceScore = newValidated / totalTests;
    
    // Get all previous validation events to recalculate average opponent strength
    const previousValidations = await db
      .select()
      .from(memoryValidationEvents)
      .where(eq(memoryValidationEvents.memoryId, memoryId));
    
    const totalStrength = previousValidations.reduce((sum, v) => sum + (v.opponentStrengthScore || 0.5), 0) + opponentStrengthScore;
    const avgOpponentStrength = totalStrength / (previousValidations.length + 1);
    
    // Log the validation event
    await db.insert(memoryValidationEvents).values({
      memoryId,
      matchId,
      wasValidated: isValidated,
      opponentTeamId,
      opponentStrengthScore,
      wasHome,
      confidenceAtTime: currentMemory.confidenceScore,
    });
    
    // Update the memory with new stats
    if (isValidated) {
      await db
        .update(teamPerformanceMemory)
        .set({
          timesValidated: sql`${teamPerformanceMemory.timesValidated} + 1`,
          confidenceScore,
          avgOpponentStrength,
          lastValidatedAt: new Date(),
          lastSeenAt: new Date(),
        })
        .where(eq(teamPerformanceMemory.id, memoryId));
    } else {
      await db
        .update(teamPerformanceMemory)
        .set({
          timesInvalidated: sql`${teamPerformanceMemory.timesInvalidated} + 1`,
          confidenceScore,
          avgOpponentStrength,
          lastValidatedAt: new Date(),
          lastSeenAt: new Date(),
        })
        .where(eq(teamPerformanceMemory.id, memoryId));
    }
  }

  async getTeamMemoriesByName(teamName: string): Promise<TeamPerformanceMemory[]> {
    const team = await this.getTeamByName(teamName);
    if (!team) return [];
    
    const memories = await db
      .select()
      .from(teamPerformanceMemory)
      .where(eq(teamPerformanceMemory.teamId, team.id))
      .orderBy(
        desc(sql`${teamPerformanceMemory.timesValidated} - ${teamPerformanceMemory.timesInvalidated}`),
        desc(teamPerformanceMemory.confidenceScore),
        desc(teamPerformanceMemory.lastSeenAt)
      );
    
    return memories;
  }

  async getMemoryValidationEvents(memoryId: string): Promise<MemoryValidationEvent[]> {
    const events = await db
      .select()
      .from(memoryValidationEvents)
      .where(eq(memoryValidationEvents.memoryId, memoryId))
      .orderBy(desc(memoryValidationEvents.validatedAt));
    
    return events;
  }

  async getTeamValidationEvents(teamName: string): Promise<MemoryValidationEvent[]> {
    const team = await this.getTeamByName(teamName);
    if (!team) return [];
    
    const memories = await db
      .select()
      .from(teamPerformanceMemory)
      .where(eq(teamPerformanceMemory.teamId, team.id));
    
    if (memories.length === 0) return [];
    
    const memoryIds = memories.map(m => m.id);
    const events = await db
      .select()
      .from(memoryValidationEvents)
      .where(inArray(memoryValidationEvents.memoryId, memoryIds))
      .orderBy(desc(memoryValidationEvents.validatedAt));
    
    return events;
  }

  async getTeamGradedMatches(teamName: string, limit: number = 20): Promise<any[]> {
    const team = await this.getTeamByName(teamName);
    if (!team) return [];
    
    const gradedMatchRecords = await db
      .select()
      .from(matches)
      .innerJoin(grading, eq(matches.id, grading.matchId))
      .where(
        or(
          eq(matches.homeTeamId, team.id),
          eq(matches.awayTeamId, team.id)
        )
      )
      .orderBy(desc(matches.startTime))
      .limit(limit);
    
    const results = [];
    for (const record of gradedMatchRecords) {
      const homeTeam = await this.getTeam(record.matches.homeTeamId);
      const awayTeam = await this.getTeam(record.matches.awayTeamId);
      const prediction = await this.getPredictionByMatchId(record.matches.id);
      
      results.push({
        match: record.matches,
        grading: record.grading,
        prediction,
        homeTeam: homeTeam?.name || 'Unknown',
        awayTeam: awayTeam?.name || 'Unknown',
      });
    }
    
    return results;
  }

  async createPointsLedger(entry: InsertPointsLedger): Promise<PointsLedger> {
    const [newEntry] = await db.insert(pointsLedger).values(entry).returning();
    
    // Update user's totalCareerStars for all-time leaderboard
    // Use COALESCE to handle any NULL values safely
    await db
      .update(users)
      .set({
        totalCareerStars: sql`COALESCE(${users.totalCareerStars}, 0) + ${entry.delta}`
      })
      .where(eq(users.id, entry.userId));
    
    return newEntry;
  }

  async getUserPointsHistory(userId: string): Promise<PointsLedger[]> {
    return await db
      .select()
      .from(pointsLedger)
      .where(eq(pointsLedger.userId, userId))
      .orderBy(desc(pointsLedger.createdAt));
  }

  async getAllAchievements(): Promise<Achievement[]> {
    return await db.select().from(achievements);
  }

  async createAchievement(achievement: InsertAchievement): Promise<Achievement> {
    const [newAchievement] = await db.insert(achievements).values(achievement).returning();
    return newAchievement;
  }

  async getUserAchievements(userId: string): Promise<UserAchievement[]> {
    return await db
      .select()
      .from(userAchievements)
      .where(eq(userAchievements.userId, userId));
  }

  async createUserAchievement(userAchievement: InsertUserAchievement): Promise<UserAchievement> {
    const [newUserAchievement] = await db
      .insert(userAchievements)
      .values(userAchievement)
      .returning();
    return newUserAchievement;
  }

  async getAllCosmetics(): Promise<Cosmetic[]> {
    return await db.select().from(cosmetics).where(eq(cosmetics.isActive, true));
  }

  async getUserCosmetics(userId: string): Promise<UserCosmetic[]> {
    // Filter out expired badges (where expiresAt is in the past)
    const allUserCosmetics = await db
      .select()
      .from(userCosmetics)
      .where(eq(userCosmetics.userId, userId));
    
    const now = new Date();
    return allUserCosmetics.filter(uc => {
      // Keep cosmetics that don't expire (expiresAt is null) or haven't expired yet
      return !uc.expiresAt || uc.expiresAt > now;
    });
  }

  async getCosmeticOwnershipCounts(): Promise<Map<string, number>> {
    const counts = await db
      .select({
        cosmeticId: userCosmetics.cosmeticId,
        count: sql<number>`count(*)::int`,
      })
      .from(userCosmetics)
      .groupBy(userCosmetics.cosmeticId);

    const countsMap = new Map<string, number>();
    for (const row of counts) {
      countsMap.set(row.cosmeticId, row.count);
    }
    return countsMap;
  }

  async unlockCosmeticForUser(userId: string, cosmeticId: string): Promise<UserCosmetic> {
    const existing = await db
      .select()
      .from(userCosmetics)
      .where(
        and(
          eq(userCosmetics.userId, userId),
          eq(userCosmetics.cosmeticId, cosmeticId)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return existing[0];
    }

    // Check if this is a badge (badges expire after 7 days, colors/titles are permanent)
    const [cosmetic] = await db
      .select()
      .from(cosmetics)
      .where(eq(cosmetics.id, cosmeticId))
      .limit(1);

    const isBadge = cosmetic?.type === "BADGE";
    const expiresAt = isBadge 
      ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 days from now
      : null; // Permanent for colors and titles

    const [newUserCosmetic] = await db
      .insert(userCosmetics)
      .values({
        userId,
        cosmeticId,
        unlockedAt: new Date(),
        isEquipped: false,
        expiresAt,
      })
      .returning();
    return newUserCosmetic;
  }

  async equipCosmetic(userId: string, cosmeticId: string): Promise<void> {
    const cosmetic = await db
      .select()
      .from(cosmetics)
      .where(eq(cosmetics.id, cosmeticId))
      .limit(1);

    if (cosmetic.length === 0) {
      throw new Error("Cosmetic not found");
    }

    const cosmeticType = cosmetic[0].type;

    await db
      .update(userCosmetics)
      .set({ isEquipped: false })
      .where(
        and(
          eq(userCosmetics.userId, userId),
          inArray(
            userCosmetics.cosmeticId,
            db
              .select({ id: cosmetics.id })
              .from(cosmetics)
              .where(eq(cosmetics.type, cosmeticType))
          )
        )
      );

    await db
      .update(userCosmetics)
      .set({ isEquipped: true })
      .where(
        and(
          eq(userCosmetics.userId, userId),
          eq(userCosmetics.cosmeticId, cosmeticId)
        )
      );
  }

  async unequipCosmetic(userId: string, cosmeticId: string): Promise<void> {
    await db
      .update(userCosmetics)
      .set({ isEquipped: false })
      .where(
        and(
          eq(userCosmetics.userId, userId),
          eq(userCosmetics.cosmeticId, cosmeticId)
        )
      );
  }

  async unlockAllCosmeticsForUser(userId: string): Promise<void> {
    const allCosmetics = await db.select().from(cosmetics);
    
    for (const cosmetic of allCosmetics) {
      await this.unlockCosmeticForUser(userId, cosmetic.id);
    }
  }

  async applyMultipleCosmetics(userId: string, badgeId: string | null, titleId: string | null, colorId: string | null): Promise<void> {
    const user = await db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (user.length === 0) {
      throw new Error("User not found");
    }

    const isAdmin = user[0].isAdmin;
    const userOwnedCosmetics = await this.getUserCosmetics(userId);
    const ownedIds = new Set(userOwnedCosmetics.map(uc => uc.cosmeticId));

    const verifyOwnership = async (cosmeticId: string | null) => {
      if (!cosmeticId) return;
      if (!isAdmin && !ownedIds.has(cosmeticId)) {
        throw new Error("Cosmetic not owned");
      }
    };

    await Promise.all([
      verifyOwnership(badgeId),
      verifyOwnership(titleId),
      verifyOwnership(colorId),
    ]);

    await db
      .update(userCosmetics)
      .set({ isEquipped: false })
      .where(eq(userCosmetics.userId, userId));

    const cosmeticsToEquip = [badgeId, titleId, colorId].filter(id => id !== null) as string[];

    for (const cosmeticId of cosmeticsToEquip) {
      if (!ownedIds.has(cosmeticId) && isAdmin) {
        await this.unlockCosmeticForUser(userId, cosmeticId);
      }
      await this.equipCosmetic(userId, cosmeticId);
    }
  }

  async createWeeklyWinner(winner: InsertWeeklyWinner): Promise<WeeklyWinner> {
    const [newWinner] = await db
      .insert(weeklyWinners)
      .values(winner)
      .returning();
    return newWinner;
  }

  async getAllWeeklyWinners(): Promise<WeeklyWinner[]> {
    return await db
      .select()
      .from(weeklyWinners)
      .orderBy(asc(weeklyWinners.weekEndDate));
  }

  async getWeeklyWinnerByWeek(weekEndDate: Date): Promise<WeeklyWinner | undefined> {
    const [winner] = await db
      .select()
      .from(weeklyWinners)
      .where(eq(weeklyWinners.weekEndDate, weekEndDate));
    return winner;
  }

  async getUserWeeklyWinCount(userId: string): Promise<number> {
    const wins = await db
      .select()
      .from(weeklyWinners)
      .where(eq(weeklyWinners.userId, userId));
    return wins.length;
  }

  async createMonthlyWinner(winner: InsertMonthlyWinner): Promise<MonthlyWinner> {
    const [newWinner] = await db
      .insert(monthlyWinners)
      .values(winner)
      .returning();
    return newWinner;
  }

  async getAllMonthlyWinners(): Promise<MonthlyWinner[]> {
    return await db
      .select()
      .from(monthlyWinners)
      .orderBy(desc(monthlyWinners.monthEndDate));
  }

  async getMonthlyWinnerByMonth(monthEndDate: Date): Promise<MonthlyWinner | undefined> {
    const [winner] = await db
      .select()
      .from(monthlyWinners)
      .where(eq(monthlyWinners.monthEndDate, monthEndDate));
    return winner;
  }

  getCurrentMonthBoundaries(): { start: Date; end: Date } {
    const now = new Date();
    
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    
    const parts = formatter.formatToParts(now);
    const currentYear = parseInt(parts.find(p => p.type === 'year')!.value);
    const currentMonth = parseInt(parts.find(p => p.type === 'month')!.value) - 1;
    
    const startOfMonth = new Date(Date.UTC(currentYear, currentMonth, 1, 0, 0, 0, 0));
    
    const endOfMonth = new Date(Date.UTC(currentYear, currentMonth + 1, 0, 23, 59, 59, 999));
    
    return { start: startOfMonth, end: endOfMonth };
  }

  async createFollow(follow: InsertFollow): Promise<Follow> {
    const [newFollow] = await db.insert(follows).values(follow).returning();
    return newFollow;
  }

  async deleteFollow(followerId: string, followeeId: string): Promise<void> {
    await db
      .delete(follows)
      .where(and(eq(follows.followerId, followerId), eq(follows.followeeId, followeeId)));
  }

  async isFollowing(followerId: string, followeeId: string): Promise<boolean> {
    const [result] = await db
      .select()
      .from(follows)
      .where(and(eq(follows.followerId, followerId), eq(follows.followeeId, followeeId)));
    return !!result;
  }

  async getFollowers(followeeId: string): Promise<Follow[]> {
    return await db
      .select()
      .from(follows)
      .where(eq(follows.followeeId, followeeId));
  }

  async getFollowing(followerId: string): Promise<Follow[]> {
    return await db
      .select()
      .from(follows)
      .where(eq(follows.followerId, followerId));
  }

  async createThread(thread: InsertThread): Promise<Thread> {
    const [newThread] = await db.insert(threads).values(thread).returning();
    return newThread;
  }

  async getThread(id: string): Promise<Thread | undefined> {
    const [thread] = await db.select().from(threads).where(eq(threads.id, id));
    return thread;
  }

  async addThreadParticipant(participant: InsertThreadParticipant): Promise<void> {
    await db.insert(threadParticipants).values(participant);
  }

  async getThreadMessages(threadId: string): Promise<Message[]> {
    return await db
      .select()
      .from(messages)
      .where(eq(messages.threadId, threadId))
      .orderBy(messages.createdAt);
  }

  async createMessage(message: InsertMessage): Promise<Message> {
    const [newMessage] = await db.insert(messages).values(message).returning();
    return newMessage;
  }

  async deleteOldMatchChatMessages(hoursOld: number): Promise<number> {
    const cutoffTime = new Date();
    cutoffTime.setHours(cutoffTime.getHours() - hoursOld);

    const matchThreads = await db
      .select({ threadId: matches.roomThreadId })
      .from(matches)
      .where(isNotNull(matches.roomThreadId));

    const threadIds = matchThreads.map(t => t.threadId).filter(Boolean) as string[];

    if (threadIds.length === 0) {
      return 0;
    }

    const result = await db
      .delete(messages)
      .where(
        and(
          inArray(messages.threadId, threadIds),
          lt(messages.createdAt, cutoffTime)
        )
      )
      .returning();

    return result.length;
  }

  async clearOldMatchThreads(hoursOld: number): Promise<number> {
    const cutoffTime = new Date();
    cutoffTime.setHours(cutoffTime.getHours() - hoursOld);

    const result = await db
      .update(matches)
      .set({ roomThreadId: null })
      .where(
        and(
          isNotNull(matches.roomThreadId),
          lt(matches.startTime, cutoffTime),
          inArray(matches.status, ['FINAL', 'PROVISIONAL'])
        )
      )
      .returning();

    return result.length;
  }

  async getUserActiveMatchChats(userId: string): Promise<any[]> {
    const now = new Date();
    const todayStart = new Date(Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      0, 0, 0, 0
    ));
    const todayEnd = new Date(Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      23, 59, 59, 999
    ));

    const result = await db
      .select({
        matchId: matches.id,
        threadId: matches.roomThreadId,
        homeTeam: teams.name,
        awayTeam: sql<string>`(SELECT name FROM ${teams} WHERE id = ${matches.awayTeamId})`,
        startTime: matches.startTime,
        status: matches.status,
        lastMessageTime: sql<Date>`(SELECT MAX(created_at) FROM ${messages} WHERE thread_id = ${matches.roomThreadId})`,
        unreadCount: sql<number>`(SELECT COUNT(*) FROM ${messages} WHERE thread_id = ${matches.roomThreadId} AND user_id != ${userId})`,
      })
      .from(picks)
      .innerJoin(matches, eq(picks.matchId, matches.id))
      .innerJoin(teams, eq(matches.homeTeamId, teams.id))
      .where(and(
        eq(picks.userId, userId),
        isNotNull(matches.roomThreadId),
        or(
          and(
            gte(matches.startTime, todayStart),
            lte(matches.startTime, todayEnd)
          ),
          inArray(matches.status, ['LIVE', 'SCHEDULED'])
        )
      ))
      .orderBy(desc(sql`(SELECT MAX(created_at) FROM ${messages} WHERE thread_id = ${matches.roomThreadId})`));
    
    return result;
  }

  async findOrCreateDMThread(participantIds: string[]): Promise<Thread> {
    const sortedIds = [...participantIds].sort();
    
    const existingThreads = await db
      .select({
        threadId: threadParticipants.threadId,
        thread: threads,
        participantCount: sql<number>`COUNT(*)`.as('participant_count'),
      })
      .from(threadParticipants)
      .innerJoin(threads, eq(threadParticipants.threadId, threads.id))
      .where(eq(threads.isDM, true))
      .groupBy(threadParticipants.threadId, threads.id, threads.isDM, threads.createdAt)
      .having(sql`COUNT(*) = ${sortedIds.length}`);
    
    for (const result of existingThreads) {
      const participants = await db
        .select({ userId: threadParticipants.userId })
        .from(threadParticipants)
        .where(eq(threadParticipants.threadId, result.threadId));
      
      const threadUserIds = participants.map(p => p.userId).sort();
      if (JSON.stringify(threadUserIds) === JSON.stringify(sortedIds)) {
        return result.thread;
      }
    }
    
    const [newThread] = await db.insert(threads).values({ isDM: true }).returning();
    
    for (const userId of participantIds) {
      await db.insert(threadParticipants).values({
        threadId: newThread.id,
        userId,
      });
    }
    
    return newThread;
  }

  async getUserDMThreads(userId: string): Promise<any[]> {
    const userThreads = await db
      .select({
        threadId: threadParticipants.threadId,
        thread: threads,
        lastViewedAt: threadParticipants.lastViewedAt,
      })
      .from(threadParticipants)
      .innerJoin(threads, eq(threadParticipants.threadId, threads.id))
      .where(and(
        eq(threadParticipants.userId, userId),
        eq(threads.isDM, true)
      ));
    
    const threadsWithParticipants = await Promise.all(
      userThreads.map(async ({ threadId, thread, lastViewedAt }) => {
        const participants = await db
          .select({
            userId: users.id,
            username: users.username,
            rank: users.rank,
            profileImageUrl: users.profileImageUrl,
          })
          .from(threadParticipants)
          .innerJoin(users, eq(threadParticipants.userId, users.id))
          .where(eq(threadParticipants.threadId, threadId));
        
        const lastMessage = await db
          .select()
          .from(messages)
          .where(eq(messages.threadId, threadId))
          .orderBy(desc(messages.createdAt))
          .limit(1);
        
        return {
          ...thread,
          participants,
          lastMessage: lastMessage[0] || null,
          lastViewedAt,
        };
      })
    );
    
    return threadsWithParticipants.sort((a, b) => {
      const aTime = a.lastMessage?.createdAt?.getTime() || 0;
      const bTime = b.lastMessage?.createdAt?.getTime() || 0;
      return bTime - aTime;
    });
  }

  async getThreadParticipants(threadId: string): Promise<any[]> {
    return await db
      .select({
        userId: users.id,
        username: users.username,
        rank: users.rank,
        profileImageUrl: users.profileImageUrl,
      })
      .from(threadParticipants)
      .innerJoin(users, eq(threadParticipants.userId, users.id))
      .where(eq(threadParticipants.threadId, threadId));
  }

  async markThreadAsViewed(threadId: string, userId: string): Promise<void> {
    await db
      .update(threadParticipants)
      .set({ lastViewedAt: new Date() })
      .where(
        and(
          eq(threadParticipants.threadId, threadId),
          eq(threadParticipants.userId, userId)
        )
      );
  }

  async createPlayByPlayEvent(event: InsertPlayByPlayEvent): Promise<PlayByPlayEvent> {
    const [newEvent] = await db.insert(playByPlayEvents).values(event).returning();
    return newEvent;
  }

  async getPlayByPlayEvents(matchId: string): Promise<PlayByPlayEvent[]> {
    return await db
      .select()
      .from(playByPlayEvents)
      .where(eq(playByPlayEvents.matchId, matchId))
      .orderBy(playByPlayEvents.eventTime);
  }

  async createNotification(notification: InsertNotification): Promise<Notification> {
    const [newNotification] = await db.insert(notifications).values(notification).returning();
    return newNotification;
  }

  async getUserNotifications(userId: string): Promise<Notification[]> {
    return await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
  }

  async markNotificationAsRead(id: string): Promise<void> {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.id, id));
  }

  async markAllNotificationsAsRead(userId: string): Promise<void> {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));
  }

  async getUnreadNotificationCount(userId: string): Promise<number> {
    const result = await db
      .select({ count: sql<number>`count(*)` })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));
    return result[0]?.count || 0;
  }

  // Helper to get UTC timestamp for midnight ET on a specific date (handles DST automatically)
  private getETMidnightUTC(year: number, month: number, day: number): Date {
    // Start with a UTC date at noon on the target day (safe middle point that won't cross day boundaries)
    const seedDate = new Date(Date.UTC(year, month, day, 12, 0, 0, 0));
    
    let offsetHours = null;
    
    // Try method 1: shortOffset format (e.g., "GMT-5")
    try {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        timeZoneName: 'shortOffset'
      });
      
      const parts = formatter.formatToParts(seedDate);
      const offsetPart = parts.find(p => p.type === 'timeZoneName');
      
      if (offsetPart) {
        // Normalize Unicode minus to ASCII hyphen
        const normalized = offsetPart.value.replace(/−/g, '-').replace(/\u2212/g, '-');
        
        // Match formats like: GMT-5, GMT-4, GMT+5:30, GMT-5:30
        const offsetMatch = normalized.match(/GMT([+-])(\d+)(?::(\d+))?/);
        if (offsetMatch) {
          const sign = offsetMatch[1] === '+' ? 1 : -1;
          const hours = parseInt(offsetMatch[2]);
          const minutes = offsetMatch[3] ? parseInt(offsetMatch[3]) : 0;
          offsetHours = sign * (hours + minutes / 60);
        }
      }
    } catch (e) {
      // shortOffset not supported, fall through to next method
    }
    
    // Method 2: Try short name format (e.g., "EDT", "EST")
    if (offsetHours === null) {
      try {
        const formatter = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/New_York',
          timeZoneName: 'short'
        });
        
        const parts = formatter.formatToParts(seedDate);
        const offsetPart = parts.find(p => p.type === 'timeZoneName');
        
        if (offsetPart) {
          const tzName = offsetPart.value;
          // Map known ET timezone abbreviations
          if (tzName === 'EDT') {
            offsetHours = -4; // Eastern Daylight Time
          } else if (tzName === 'EST') {
            offsetHours = -5; // Eastern Standard Time
          }
        }
      } catch (e) {
        // short name not available either
      }
    }
    
    // Method 3: Fallback - calculate offset by comparing UTC and ET representations
    if (offsetHours === null) {
      console.warn('[TIMEZONE] Could not determine ET offset via Intl, calculating manually');
      
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        hour12: false,
        hour: '2-digit'
      });
      
      const etHour = parseInt(formatter.format(seedDate));
      const utcHour = 12; // We used noon UTC as seed
      
      // Calculate offset: if UTC noon shows as 07:00 ET, offset is -5
      offsetHours = etHour - utcHour;
    }
    
    // Calculate midnight ET in UTC
    // If offset is -5 (EST), midnight ET = 05:00 UTC
    // If offset is -4 (EDT), midnight ET = 04:00 UTC
    const utcHour = -offsetHours;
    return new Date(Date.UTC(year, month, day, utcHour, 0, 0, 0));
  }

  // Get current calendar week boundaries (Monday-Sunday) in ET timezone
  getCurrentWeekBoundaries(): { start: Date; end: Date } {
    const now = new Date();
    
    // Get date components in ET timezone
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short'
    });
    
    const parts = formatter.formatToParts(now);
    const year = parseInt(parts.find(p => p.type === 'year')!.value);
    const month = parseInt(parts.find(p => p.type === 'month')!.value) - 1;
    const day = parseInt(parts.find(p => p.type === 'day')!.value);
    const weekday = parts.find(p => p.type === 'weekday')!.value;
    
    // Map weekday to day offset (Mon=0, Sun=6)
    const dayMap: { [key: string]: number } = { 'Mon': 0, 'Tue': 1, 'Wed': 2, 'Thu': 3, 'Fri': 4, 'Sat': 5, 'Sun': 6 };
    const currentDayOffset = dayMap[weekday];
    
    // Calculate Monday (start of week) in ET
    const mondayDate = new Date(year, month, day - currentDayOffset);
    const start = this.getETMidnightUTC(
      mondayDate.getFullYear(),
      mondayDate.getMonth(),
      mondayDate.getDate()
    );
    
    // Calculate Sunday (end of week) - use Monday of next week minus 1ms
    const nextMondayDate = new Date(year, month, day - currentDayOffset + 7);
    const nextMonday = this.getETMidnightUTC(
      nextMondayDate.getFullYear(),
      nextMondayDate.getMonth(),
      nextMondayDate.getDate()
    );
    const end = new Date(nextMonday.getTime() - 1);
    
    return { start, end };
  }

  async getLeaderboard(period: string, board: string): Promise<any[]> {
    const now = new Date();
    let dateFilter: Date | undefined;
    let endDateFilter: Date | undefined;

    if (period === "daily") {
      // Get today's date in ET timezone
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      });
      
      const parts = formatter.formatToParts(now);
      const year = parseInt(parts.find(p => p.type === 'year')!.value);
      const month = parseInt(parts.find(p => p.type === 'month')!.value) - 1;
      const day = parseInt(parts.find(p => p.type === 'day')!.value);
      
      // Create UTC date representing ET midnight (handles DST automatically)
      dateFilter = this.getETMidnightUTC(year, month, day);
    } else if (period === "weekly") {
      // Use calendar week (Monday-Sunday) in ET
      const { start } = this.getCurrentWeekBoundaries();
      dateFilter = start;
    } else if (period === "monthly") {
      // Use calendar month (1st - last day) in ET
      const { start, end } = this.getCurrentMonthBoundaries();
      dateFilter = start;
      endDateFilter = end;
    }

    if (board === "stars") {
      // Build date filter conditions (all periods use same logic now)
      const conditions = [];
      if (dateFilter) {
        conditions.push(gte(pointsLedger.createdAt, dateFilter));
      }
      if (endDateFilter) {
        conditions.push(lte(pointsLedger.createdAt, endDateFilter));
      }
      
      // For all periods (including "all"), calculate from transaction history
      const result = await db
        .select({
          userId: pointsLedger.userId,
          username: users.username,
          email: users.email,
          rank: users.rank,
          stars: sql<number>`SUM(${pointsLedger.delta})`.as("stars"),
        })
        .from(pointsLedger)
        .innerJoin(users, eq(pointsLedger.userId, users.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .groupBy(pointsLedger.userId, users.username, users.email, users.rank)
        .orderBy(desc(sql`SUM(${pointsLedger.delta})`))
        .limit(100);
      return result;
    } else if (board === "ai_slayers") {
      // Build date filter conditions
      const conditions = [];
      if (dateFilter) {
        conditions.push(gte(picks.createdAt, dateFilter));
      }
      if (endDateFilter) {
        conditions.push(lte(picks.createdAt, endDateFilter));
      }
      
      let query = db
        .select({
          userId: picks.userId,
          username: users.username,
          email: users.email,
          rank: users.rank,
          correctDisagrees: sql<number>`COUNT(CASE WHEN ${picks.choice} = 'DISAGREE' AND ${grading.isMachineCorrect} = false THEN 1 END)`.as("correctDisagrees"),
          totalDisagrees: sql<number>`COUNT(CASE WHEN ${picks.choice} = 'DISAGREE' THEN 1 END)`.as("totalDisagrees"),
        })
        .from(picks)
        .innerJoin(users, eq(picks.userId, users.id))
        .innerJoin(grading, eq(picks.matchId, grading.matchId))
        .$dynamic();

      if (conditions.length > 0) {
        query = query.where(and(...conditions));
      }

      const result = await query
        .groupBy(picks.userId, users.username, users.email, users.rank)
        .having(sql`COUNT(CASE WHEN ${picks.choice} = 'DISAGREE' THEN 1 END) > 0`)
        .orderBy(desc(sql`COUNT(CASE WHEN ${picks.choice} = 'DISAGREE' AND ${grading.isMachineCorrect} = false THEN 1 END)`))
        .limit(100);
      return result;
    } else if (board === "streak_kings") {
      if (period === "all") {
        const result = await db
          .select({
            userId: users.id,
            username: users.username,
            email: users.email,
            rank: users.rank,
            streak: users.bestStreak,
          })
          .from(users)
          .orderBy(desc(users.bestStreak))
          .limit(100);
        return result;
      } else {
        // For daily/weekly, calculate best streak within the period
        const allPicksInPeriod = await db
          .select({
            userId: picks.userId,
            username: users.username,
            email: users.email,
            rank: users.rank,
            pickId: picks.id,
            pickCreatedAt: picks.createdAt,
            pickChoice: picks.choice,
            machinePick: predictions.machinePick,
            isMachineCorrect: grading.isMachineCorrect,
          })
          .from(picks)
          .innerJoin(users, eq(picks.userId, users.id))
          .innerJoin(predictions, eq(picks.matchId, predictions.matchId))
          .innerJoin(grading, eq(picks.matchId, grading.matchId))
          .where(dateFilter ? gte(picks.createdAt, dateFilter) : undefined)
          .orderBy(picks.userId, picks.createdAt);

        // Calculate best streak per user
        const userStreaks = new Map<string, { username: string; email: string; rank: string; bestStreak: number }>();
        
        for (const pick of allPicksInPeriod) {
          const userAgreed = pick.pickChoice === "AGREE";
          const machineWasCorrect = pick.isMachineCorrect;
          const userCorrect = (userAgreed && machineWasCorrect) || (!userAgreed && !machineWasCorrect);
          
          if (!userStreaks.has(pick.userId)) {
            userStreaks.set(pick.userId, {
              username: pick.username || "Unknown",
              email: pick.email || "",
              rank: pick.rank || "Rookie",
              bestStreak: 0,
            });
          }
          
          const userData = userStreaks.get(pick.userId)!;
          
          if (userCorrect) {
            // Continue or start streak
            const currentStreak = (userData as any).currentStreak || 0;
            (userData as any).currentStreak = currentStreak + 1;
            userData.bestStreak = Math.max(userData.bestStreak, (userData as any).currentStreak);
          } else {
            // Reset streak
            (userData as any).currentStreak = 0;
          }
        }
        
        // Convert to array and sort by bestStreak
        const result = Array.from(userStreaks.entries())
          .map(([userId, data]) => ({
            userId,
            username: data.username,
            email: data.email,
            rank: data.rank,
            streak: data.bestStreak,
          }))
          .sort((a, b) => b.streak - a.streak)
          .slice(0, 100);
        
        return result;
      }
    } else if (board === "most_followed") {
      const result = await db
        .select({
          userId: follows.followeeId,
          username: users.username,
          email: users.email,
          rank: users.rank,
          followers: sql<number>`COUNT(*)`.as("followers"),
        })
        .from(follows)
        .innerJoin(users, eq(follows.followeeId, users.id))
        .groupBy(follows.followeeId, users.username, users.email, users.rank)
        .orderBy(desc(sql`COUNT(*)`))
        .limit(100);
      return result;
    }

    return [];
  }

  async getUserLeaderboardPosition(userId: string, period: string, board: string): Promise<{
    position: number | null;
    stars: number;
    gapToFirst: number;
    topUserStars: number;
    totalUsers: number;
  } | null> {
    try {
      console.log(`📊 Fetching ${period} position for user ${userId}`);

      const user = await this.getUser(userId);
      if (!user) {
        return null;
      }

      // For stars board only
      if (board === "stars") {
        // ALL-TIME: Calculate from transaction history (same as weekly/monthly)
        if (period === "all") {
          const allTimeLeaderboard = await db
            .select({
              userId: pointsLedger.userId,
              totalPoints: sum(pointsLedger.delta).mapWith(Number).as('totalPoints'),
            })
            .from(pointsLedger)
            .groupBy(pointsLedger.userId)
            .orderBy(desc(sum(pointsLedger.delta)));
          
          console.log(`📊 All-time leaderboard size: ${allTimeLeaderboard.length} users`);
          
          const userIndex = allTimeLeaderboard.findIndex(p => p.userId === userId);
          const userStars = userIndex >= 0 ? allTimeLeaderboard[userIndex].totalPoints : 0;
          const position = userIndex >= 0 ? userIndex + 1 : null;
          const topUserStars = allTimeLeaderboard[0]?.totalPoints || 0;
          
          console.log(`✅ Returning ${period} position: ${position}, stars: ${userStars}`);
          
          return {
            position,
            stars: userStars,
            gapToFirst: position === 1 ? 0 : topUserStars - userStars,
            topUserStars,
            totalUsers: allTimeLeaderboard.length
          };
        }
        
        // WEEKLY: Use same boundaries as getLeaderboard()
        if (period === "weekly") {
          const { start: weekStart, end: weekEnd } = this.getCurrentWeekBoundaries();
          console.log(`📅 Week boundaries: ${weekStart.toISOString()} to ${weekEnd.toISOString()}`);
          
          const weeklyLeaderboard = await db
            .select({
              userId: pointsLedger.userId,
              totalPoints: sum(pointsLedger.delta).mapWith(Number).as('totalPoints'),
            })
            .from(pointsLedger)
            .where(
              and(
                gte(pointsLedger.createdAt, weekStart),
                lte(pointsLedger.createdAt, weekEnd)
              )
            )
            .groupBy(pointsLedger.userId)
            .orderBy(desc(sum(pointsLedger.delta)));
          
          console.log(`📊 Weekly leaderboard size: ${weeklyLeaderboard.length} users`);
          
          const userIndex = weeklyLeaderboard.findIndex(p => p.userId === userId);
          const userStars = userIndex >= 0 ? weeklyLeaderboard[userIndex].totalPoints : 0;
          const position = userIndex >= 0 ? userIndex + 1 : null;
          const topUserStars = weeklyLeaderboard[0]?.totalPoints || 0;
          
          console.log(`✅ Returning ${period} position: ${position}, stars: ${userStars}`);
          
          return {
            position,
            stars: userStars,
            gapToFirst: position === 1 ? 0 : topUserStars - userStars,
            topUserStars,
            totalUsers: weeklyLeaderboard.length
          };
        }
        
        // MONTHLY: Use same boundaries as getLeaderboard()
        if (period === "monthly") {
          const { start: monthStart, end: monthEnd } = this.getCurrentMonthBoundaries();
          console.log(`📅 Month boundaries: ${monthStart.toISOString()} to ${monthEnd.toISOString()}`);
          
          const monthlyLeaderboard = await db
            .select({
              userId: pointsLedger.userId,
              totalPoints: sum(pointsLedger.delta).mapWith(Number).as('totalPoints'),
            })
            .from(pointsLedger)
            .where(
              and(
                gte(pointsLedger.createdAt, monthStart),
                lte(pointsLedger.createdAt, monthEnd)
              )
            )
            .groupBy(pointsLedger.userId)
            .orderBy(desc(sum(pointsLedger.delta)));
          
          console.log(`📊 Monthly leaderboard size: ${monthlyLeaderboard.length} users`);
          
          const userIndex = monthlyLeaderboard.findIndex(p => p.userId === userId);
          const userStars = userIndex >= 0 ? monthlyLeaderboard[userIndex].totalPoints : 0;
          const position = userIndex >= 0 ? userIndex + 1 : null;
          const topUserStars = monthlyLeaderboard[0]?.totalPoints || 0;
          
          console.log(`✅ Returning ${period} position: ${position}, stars: ${userStars}`);
          
          return {
            position,
            stars: userStars,
            gapToFirst: position === 1 ? 0 : topUserStars - userStars,
            topUserStars,
            totalUsers: monthlyLeaderboard.length
          };
        }
      }

      // For other boards, return a default response for now
      return {
        position: null,
        stars: 0,
        gapToFirst: 0,
        topUserStars: 0,
        totalUsers: 0,
      };
    } catch (error) {
      console.error("Error getting user leaderboard position:", error);
      return null;
    }
  }

  private getPeriodStartDate(period: string): Date {
    const now = new Date();
    
    if (period === "weekly") {
      // Start of current week (Sunday 00:00 UTC)
      const startOfWeek = new Date(now);
      startOfWeek.setUTCDate(now.getUTCDate() - now.getUTCDay());
      startOfWeek.setUTCHours(0, 0, 0, 0);
      return startOfWeek;
    }
    
    if (period === "monthly") {
      // Start of current month (1st day, 00:00 UTC)
      return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    }
    
    // Default to beginning of time
    return new Date(0);
  }

  async getUserStats(userId: string): Promise<{ totalPicks: number; correctPicks: number; winRate: number; }> {
    const allPicks = await db
      .select()
      .from(picks)
      .where(eq(picks.userId, userId));

    const totalPicks = allPicks.length;

    const gradedPicks = await db
      .select({
        pickChoice: picks.choice,
        machinePick: predictions.machinePick,
        isMachineCorrect: grading.isMachineCorrect,
      })
      .from(picks)
      .innerJoin(predictions, eq(picks.matchId, predictions.matchId))
      .innerJoin(grading, eq(picks.matchId, grading.matchId))
      .where(eq(picks.userId, userId));

    let correctPicks = 0;
    for (const pick of gradedPicks) {
      const userAgreed = pick.pickChoice === "AGREE";
      const machineWasCorrect = pick.isMachineCorrect;
      if ((userAgreed && machineWasCorrect) || (!userAgreed && !machineWasCorrect)) {
        correctPicks++;
      }
    }

    const resolvedPicks = gradedPicks.length;
    const winRate = resolvedPicks > 0 ? Math.round((correctPicks / resolvedPicks) * 100) : 0;

    return { totalPicks, correctPicks, winRate };
  }

  async getUserRecentPicks(userId: string, limit: number = 10, viewerId?: string): Promise<any[]> {
    const recentPicks = await db
      .select({
        pickId: picks.id,
        pickChoice: picks.choice,
        pickCreatedAt: picks.createdAt,
        confidenceLevel: picks.confidenceLevel,
        matchId: matches.id,
        homeTeamId: matches.homeTeamId,
        awayTeamId: matches.awayTeamId,
        matchStatus: matches.status,
        matchStartTime: matches.startTime,
        machinePick: predictions.machinePick,
        isMachineCorrect: grading.isMachineCorrect,
        starsDelta: pointsLedger.delta,
        goldMatchId: dailyGold.claimedMatchId,
      })
      .from(picks)
      .innerJoin(matches, eq(picks.matchId, matches.id))
      .leftJoin(predictions, eq(picks.matchId, predictions.matchId))
      .leftJoin(grading, eq(picks.matchId, grading.matchId))
      .leftJoin(pointsLedger, and(
        eq(pointsLedger.userId, userId),
        eq(pointsLedger.matchId, matches.id)
      ))
      .leftJoin(dailyGold, eq(dailyGold.claimedMatchId, matches.id))
      .where(eq(picks.userId, userId))
      .orderBy(desc(picks.createdAt))
      .limit(limit);

    // If there's a viewer, get their picks to check what they can see
    let viewerPicksByMatch: Map<string, boolean> = new Map();
    if (viewerId && viewerId !== userId) {
      const viewerPicks = await db
        .select({ matchId: picks.matchId })
        .from(picks)
        .where(eq(picks.userId, viewerId));
      viewerPicks.forEach(p => viewerPicksByMatch.set(p.matchId, true));
    }

    const picksWithTeams = await Promise.all(
      recentPicks.map(async (pick) => {
        const homeTeam = await this.getTeam(pick.homeTeamId);
        const awayTeam = await this.getTeam(pick.awayTeamId);

        let wasCorrect: boolean | null = null;
        if (pick.isMachineCorrect !== null) {
          const userAgreed = pick.pickChoice === "AGREE";
          const machineWasCorrect = pick.isMachineCorrect;
          wasCorrect = (userAgreed && machineWasCorrect) || (!userAgreed && !machineWasCorrect);
        }

        const isGold = pick.goldMatchId === pick.matchId;

        return {
          id: pick.pickId,
          choice: pick.pickChoice,
          matchId: pick.matchId,
          homeTeam: homeTeam?.name || "",
          awayTeam: awayTeam?.name || "",
          matchStatus: pick.matchStatus,
          machinePick: pick.machinePick,
          wasCorrect,
          createdAt: pick.pickCreatedAt,
          starsDelta: pick.starsDelta ?? null,
          isGold,
        };
      })
    );

    // Filter picks based on visibility rules
    if (viewerId && viewerId !== userId) {
      return picksWithTeams.filter(pick => {
        // Show picks for completed/live matches
        if (pick.matchStatus === 'LIVE' || pick.matchStatus === 'FINAL') {
          return true;
        }
        // For scheduled matches, only show if viewer has also picked
        if (pick.matchStatus === 'SCHEDULED') {
          return viewerPicksByMatch.has(pick.matchId);
        }
        return true;
      });
    }

    return picksWithTeams;
  }

  async getMachineStats(): Promise<MachineStats> {
    const [stats] = await db.select().from(machineStats).where(eq(machineStats.id, 'singleton'));
    if (!stats) {
      const [newStats] = await db
        .insert(machineStats)
        .values({ id: 'singleton' })
        .returning();
      return newStats;
    }
    return stats;
  }

  async updateMachineStats(data: Partial<MachineStats>): Promise<MachineStats> {
    const [updated] = await db
      .update(machineStats)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(machineStats.id, 'singleton'))
      .returning();
    return updated;
  }

  async createPasswordResetToken(tokenData: InsertPasswordResetToken): Promise<PasswordResetToken> {
    const [token] = await db
      .insert(passwordResetTokens)
      .values(tokenData)
      .returning();
    return token;
  }

  async getPasswordResetTokenById(id: string): Promise<PasswordResetToken | undefined> {
    const [resetToken] = await db
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.id, id));
    return resetToken;
  }

  async deletePasswordResetTokenById(id: string): Promise<void> {
    await db
      .delete(passwordResetTokens)
      .where(eq(passwordResetTokens.id, id));
  }

  async deleteUserPasswordResetTokens(userId: string): Promise<void> {
    await db
      .delete(passwordResetTokens)
      .where(eq(passwordResetTokens.userId, userId));
  }

  async deleteMockPredictionsAndMatches(): Promise<{ predictionsDeleted: number; matchesDeleted: number; }> {
    const mockPredictions = await db
      .select()
      .from(predictions)
      .where(eq(predictions.modelVersion, 'v1.0-mock'));
    
    const mockMatchIds = mockPredictions.map(p => p.matchId);
    
    let predictionsDeleted = 0;
    let matchesDeleted = 0;

    if (mockMatchIds.length > 0) {
      await db.transaction(async (tx) => {
        const matchesWithThreads = await tx
          .select({ roomThreadId: matches.roomThreadId })
          .from(matches)
          .where(inArray(matches.id, mockMatchIds));
        
        const threadIds = matchesWithThreads
          .map(m => m.roomThreadId)
          .filter((id): id is string => id !== null);
        
        if (threadIds.length > 0) {
          await tx.delete(messages).where(inArray(messages.threadId, threadIds));
          await tx.delete(threadParticipants).where(inArray(threadParticipants.threadId, threadIds));
          await tx.delete(threads).where(inArray(threads.id, threadIds));
        }
        
        await tx.delete(picks).where(inArray(picks.matchId, mockMatchIds));
        
        await tx.delete(grading).where(inArray(grading.matchId, mockMatchIds));
        
        await tx.delete(communityCounter).where(inArray(communityCounter.matchId, mockMatchIds));
        
        await tx.delete(userSeenPredictions).where(inArray(userSeenPredictions.matchId, mockMatchIds));
        
        await tx.delete(playByPlayEvents).where(inArray(playByPlayEvents.matchId, mockMatchIds));
        
        await tx.delete(notifications).where(inArray(notifications.relatedMatchId, mockMatchIds));
        
        await tx.delete(dailyGold).where(inArray(dailyGold.claimedMatchId, mockMatchIds));
        
        await tx.delete(pointsLedger).where(inArray(pointsLedger.matchId, mockMatchIds));
        
        const deletedPredictions = await tx
          .delete(predictions)
          .where(eq(predictions.modelVersion, 'v1.0-mock'))
          .returning();
        predictionsDeleted = deletedPredictions.length;

        const deletedMatches = await tx
          .delete(matches)
          .where(inArray(matches.id, mockMatchIds))
          .returning();
        matchesDeleted = deletedMatches.length;
      });
    }

    return { predictionsDeleted, matchesDeleted };
  }

  // Betting Lab methods
  async createValueBet(valueBet: InsertValueBet): Promise<string> {
    const [result] = await db
      .insert(valueBets)
      .values(valueBet)
      .returning({ id: valueBets.id });
    return result.id;
  }

  async getValueBetsByMatchId(matchId: string): Promise<ValueBet[]> {
    return await db
      .select()
      .from(valueBets)
      .where(eq(valueBets.matchId, matchId));
  }

  async getAllValueBets(): Promise<ValueBet[]> {
    return await db
      .select()
      .from(valueBets)
      .orderBy(desc(valueBets.createdAt));
  }

  async updateValueBet(id: string, data: Partial<ValueBet>): Promise<ValueBet | undefined> {
    const [updated] = await db
      .update(valueBets)
      .set(data)
      .where(eq(valueBets.id, id))
      .returning();
    return updated;
  }

  async createParlay(parlay: InsertParlay): Promise<string> {
    const [result] = await db
      .insert(parlays)
      .values(parlay)
      .returning({ id: parlays.id });
    return result.id;
  }

  async getAllParlays(): Promise<Parlay[]> {
    return await db
      .select()
      .from(parlays)
      .orderBy(desc(parlays.createdAt));
  }

  async updateParlay(id: string, data: Partial<Parlay>): Promise<Parlay | undefined> {
    const [updated] = await db
      .update(parlays)
      .set(data)
      .where(eq(parlays.id, id))
      .returning();
    return updated;
  }

  async createParlayLeg(parlayLeg: InsertParlayLeg): Promise<void> {
    await db.insert(parlayLegs).values(parlayLeg);
  }

  async getParlayLegs(parlayId: string): Promise<ParlayLeg[]> {
    return await db
      .select()
      .from(parlayLegs)
      .where(eq(parlayLegs.parlayId, parlayId));
  }

  async updateParlayLeg(id: string, data: Partial<ParlayLeg>): Promise<void> {
    await db
      .update(parlayLegs)
      .set(data)
      .where(eq(parlayLegs.id, id));
  }

  async createBankrollHistory(entry: InsertBankrollHistory): Promise<void> {
    await db.insert(bankrollHistory).values(entry);
  }

  async getBankrollHistory(limit?: number): Promise<BankrollHistory[]> {
    const query = db
      .select()
      .from(bankrollHistory)
      .orderBy(desc(bankrollHistory.createdAt));
    
    if (limit) {
      return await query.limit(limit);
    }
    return await query;
  }

  async getCurrentBankroll(): Promise<number> {
    const [latest] = await db
      .select()
      .from(bankrollHistory)
      .orderBy(desc(bankrollHistory.createdAt))
      .limit(1);
    
    return latest?.balance || 10000; // Default to $100.00 in cents
  }

  async getTeamById(teamId: string): Promise<Team | undefined> {
    return await this.getTeam(teamId);
  }

  async savePlayerGameStats(stats: any[]): Promise<void> {
    if (stats.length === 0) return;
    
    await db.insert(playerGameStats).values(stats);
  }

  async getPlayerGameStatsByMatch(matchId: string): Promise<any[]> {
    return await db
      .select()
      .from(playerGameStats)
      .where(eq(playerGameStats.matchId, matchId))
      .orderBy(
        desc(playerGameStats.isStarter), // Starters first
        desc(playerGameStats.points) // Then by points scored
      );
  }

  async deletePlayerGameStats(matchId: string): Promise<void> {
    await db
      .delete(playerGameStats)
      .where(eq(playerGameStats.matchId, matchId));
  }
  
  // Feature Audit (ML)
  async createFeatureAudit(audit: { matchId: string; modelVersion: string; features: any; probRaw: number; probCalibrated: number; }): Promise<void> {
    const { featureAudit } = await import("@shared/schema");
    
    await db.insert(featureAudit).values({
      matchId: audit.matchId,
      modelVersion: audit.modelVersion,
      features: audit.features,
      probRaw: audit.probRaw,
      probCalibrated: audit.probCalibrated,
    });
  }
  
  async getFeatureAuditByMatchId(matchId: string): Promise<any | undefined> {
    const { featureAudit } = await import("@shared/schema");
    
    const [result] = await db
      .select()
      .from(featureAudit)
      .where(eq(featureAudit.matchId, matchId))
      .limit(1);
    
    return result;
  }
  
  // Admin operations
  async getAllUsers(params: { search?: string; limit: number; offset: number }): Promise<User[]> {
    const { search, limit, offset } = params;
    
    let query = db.select().from(users);
    
    if (search && search.trim()) {
      const searchPattern = `%${search.trim()}%`;
      query = query.where(
        or(
          ilike(users.username, searchPattern),
          ilike(users.email, searchPattern)
        )
      ) as any;
    }
    
    return await query
      .orderBy(desc(users.createdAt))
      .limit(limit)
      .offset(offset);
  }
  
  async getUserCount(search?: string): Promise<number> {
    let query = db.select({ count: sql<number>`COUNT(*)` }).from(users);
    
    if (search && search.trim()) {
      const searchPattern = `%${search.trim()}%`;
      query = query.where(
        or(
          ilike(users.username, searchPattern),
          ilike(users.email, searchPattern)
        )
      ) as any;
    }
    
    const [result] = await query;
    return result?.count || 0;
  }
  
  async getUserPickStats(userId: string): Promise<{ totalPicks: number; correctPicks: number; winRate: number; byLeague?: any }> {
    return await this.getUserStats(userId);
  }
  
  async updateUserSubscription(
    userId: string, 
    data: { subscriptionStatus: string; subscriptionTier: string | null; subscriptionExpiresAt: Date | null }
  ): Promise<void> {
    await db
      .update(users)
      .set({
        subscriptionStatus: data.subscriptionStatus,
        subscriptionTier: data.subscriptionTier,
        subscriptionExpiresAt: data.subscriptionExpiresAt,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
  }
  
  async banUser(userId: string, reason: string): Promise<void> {
    await db
      .update(users)
      .set({
        isBanned: true,
        bannedReason: reason,
        bannedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
  }
  
  async unbanUser(userId: string): Promise<void> {
    await db
      .update(users)
      .set({
        isBanned: false,
        bannedReason: null,
        bannedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
  }
  
  async deleteUser(userId: string): Promise<void> {
    await db.transaction(async (tx) => {
      // Delete notifications
      await tx.delete(notifications).where(eq(notifications.userId, userId));
      
      // Delete follows (both as follower and followee)
      await tx.delete(follows).where(eq(follows.followerId, userId));
      await tx.delete(follows).where(eq(follows.followeeId, userId));
      
      // Delete user achievements
      await tx.delete(userAchievements).where(eq(userAchievements.userId, userId));
      
      // Delete points ledger
      await tx.delete(pointsLedger).where(eq(pointsLedger.userId, userId));
      
      // Delete picks
      await tx.delete(picks).where(eq(picks.userId, userId));
      
      // Delete seen predictions
      await tx.delete(userSeenPredictions).where(eq(userSeenPredictions.userId, userId));
      
      // Delete messages
      await tx.delete(messages).where(eq(messages.userId, userId));
      
      // Delete thread participants
      await tx.delete(threadParticipants).where(eq(threadParticipants.userId, userId));
      
      // Delete password reset tokens
      await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
      
      // Delete betting lab data (if these tables have userId columns)
      // Note: These tables might not have direct user references, skip if they don't exist
      
      // Finally, delete the user
      await tx.delete(users).where(eq(users.id, userId));
    });
  }
  
  async getAdminStats(): Promise<{ 
    totalUsers: number; 
    activeSubscriptions: number; 
    bannedUsers: number; 
    picksToday: number; 
    picksTotalGraded: number;
  }> {
    // Total users
    const [totalUsersResult] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(users);
    const totalUsers = totalUsersResult?.count || 0;
    
    // Active subscriptions (not expired and status is active)
    const now = new Date();
    const [activeSubsResult] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(users)
      .where(
        and(
          eq(users.subscriptionStatus, "active"),
          or(
            isNull(users.subscriptionExpiresAt),
            gte(users.subscriptionExpiresAt, now)
          )
        )
      );
    const activeSubscriptions = activeSubsResult?.count || 0;
    
    // Banned users
    const [bannedResult] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(users)
      .where(eq(users.isBanned, true));
    const bannedUsers = bannedResult?.count || 0;
    
    // Picks today (UTC normalized)
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const [picksTodayResult] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(picks)
      .where(gte(picks.createdAt, todayStart));
    const picksToday = picksTodayResult?.count || 0;
    
    // Total graded picks
    const [gradedResult] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(grading);
    const picksTotalGraded = gradedResult?.count || 0;
    
    return {
      totalUsers,
      activeSubscriptions,
      bannedUsers,
      picksToday,
      picksTotalGraded,
    };
  }
  
  async getDailyChallenges(): Promise<DailyChallenge[]> {
    const allChallenges = await db
      .select()
      .from(dailyChallenges)
      .where(eq(dailyChallenges.isActive, true))
      .orderBy(asc(dailyChallenges.sortOrder));
    
    // Deterministic rotation: select 4 challenges based on current ET date
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    
    const now = new Date();
    const parts = formatter.formatToParts(now);
    const year = parseInt(parts.find(p => p.type === 'year')!.value);
    const month = parseInt(parts.find(p => p.type === 'month')!.value);
    const day = parseInt(parts.find(p => p.type === 'day')!.value);
    
    // Create a deterministic seed from the date
    const seed = year * 10000 + month * 100 + day;
    
    // Seeded random number generator (simple LCG)
    let random = seed;
    const seededRandom = () => {
      random = (random * 1103515245 + 12345) & 0x7fffffff;
      return random / 0x7fffffff;
    };
    
    // Fisher-Yates shuffle with seeded random
    const shuffled = [...allChallenges];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(seededRandom() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    
    // Return first 4 challenges (or all if less than 4)
    return shuffled.slice(0, 4);
  }
  
  async getUserDailyChallengeProgress(userId: string, date: Date): Promise<UserDailyChallengeProgress[]> {
    const progress = await db
      .select()
      .from(userDailyChallengeProgress)
      .where(
        and(
          eq(userDailyChallengeProgress.userId, userId),
          eq(userDailyChallengeProgress.challengeDate, date)
        )
      );
    return progress;
  }
  
  async updateDailyChallengeProgress(
    userId: string,
    challengeId: string,
    progress: number,
    target: number,
    isCompleted: boolean
  ): Promise<UserDailyChallengeProgress & { powerUpGranted?: string } | undefined> {
    const challengeDate = new Date();
    challengeDate.setUTCHours(0, 0, 0, 0);
    
    const completedAt = isCompleted ? new Date() : null;
    const challenge = await db.select().from(dailyChallenges).where(eq(dailyChallenges.id, challengeId)).limit(1);
    const bonusStarsAwarded = isCompleted && challenge.length > 0 ? challenge[0].bonusStars : 0;
    
    // Randomly grant bonus power-up for completed challenges (all users can earn)
    let powerUpGranted: string | undefined;
    if (isCompleted && bonusStarsAwarded > 0) {
      const user = await this.getUser(userId);
      if (user) {
        const roll = Math.random();
        
        if (roll < 0.7) {
          const commonPowerUps = ['ANALYSIS_PEEK', 'CONSENSUS_PEEK', 'SECOND_CHANCE'];
          powerUpGranted = commonPowerUps[Math.floor(Math.random() * commonPowerUps.length)];
        } else {
          const rarePowerUps = ['ANALYSIS_DAY_PASS', 'CONSENSUS_DAY_PASS'];
          powerUpGranted = rarePowerUps[Math.floor(Math.random() * rarePowerUps.length)];
        }
        
        await this.earnPowerUp(userId, powerUpGranted, 1);
      }
    }
    
    const [updated] = await db
      .insert(userDailyChallengeProgress)
      .values({
        userId,
        challengeId,
        challengeDate,
        progress,
        target,
        isCompleted,
        completedAt,
        bonusStarsAwarded,
      })
      .onConflictDoUpdate({
        target: [
          userDailyChallengeProgress.userId,
          userDailyChallengeProgress.challengeId,
          userDailyChallengeProgress.challengeDate,
        ],
        set: {
          progress,
          target,
          isCompleted,
          completedAt,
          bonusStarsAwarded,
          updatedAt: new Date(),
        },
      })
      .returning();
    
    return { ...updated, powerUpGranted };
  }
  
  async initializeDailyChallengesForUser(userId: string, date: Date): Promise<void> {
    const challenges = await this.getDailyChallenges();
    
    for (const challenge of challenges) {
      const [existing] = await db
        .select()
        .from(userDailyChallengeProgress)
        .where(
          and(
            eq(userDailyChallengeProgress.userId, userId),
            eq(userDailyChallengeProgress.challengeId, challenge.id),
            eq(userDailyChallengeProgress.challengeDate, date)
          )
        )
        .limit(1);
      
      if (!existing) {
        await db.insert(userDailyChallengeProgress).values({
          userId,
          challengeId: challenge.id,
          challengeDate: date,
          progress: 0,
          target: 1,
          isCompleted: false,
          bonusStarsAwarded: 0,
        });
      }
    }
  }
  
  // Bounties (Season 2 system)
  async upsertBounty(bountyData: Omit<Bounty, "createdAt">): Promise<Bounty> {
    const [bounty] = await db
      .insert(bounties)
      .values(bountyData)
      .onConflictDoUpdate({
        target: bounties.id,
        set: {
          name: bountyData.name,
          description: bountyData.description,
          criteriaJson: bountyData.criteriaJson,
          difficulty: bountyData.difficulty,
          rewardType: bountyData.rewardType,
          isActive: bountyData.isActive,
          sortOrder: bountyData.sortOrder,
        },
      })
      .returning();
    return bounty;
  }

  async getDailyBountyOffers(date: string): Promise<DailyBountyOffer[]> {
    const offers = await db
      .select()
      .from(dailyBountyOffers)
      .where(eq(dailyBountyOffers.date, date))
      .orderBy(asc(dailyBountyOffers.slot));
    return offers;
  }

  async createDailyBountyOffer(offerData: Omit<InsertDailyBountyOffer, "id">): Promise<DailyBountyOffer> {
    const [offer] = await db
      .insert(dailyBountyOffers)
      .values(offerData)
      .returning();
    return offer;
  }

  async getUserBountyForDate(userId: string, date: string, slot: number): Promise<UserBounty | undefined> {
    const [bounty] = await db
      .select()
      .from(userBounties)
      .where(
        and(
          eq(userBounties.userId, userId),
          eq(userBounties.date, date),
          eq(userBounties.slot, slot)
        )
      )
      .limit(1);
    return bounty;
  }

  async getUserActiveBounties(userId: string, date: string): Promise<UserBounty[]> {
    const activeBounties = await db
      .select()
      .from(userBounties)
      .where(
        and(
          eq(userBounties.userId, userId),
          eq(userBounties.date, date),
          eq(userBounties.status, "PENDING")
        )
      );
    return activeBounties;
  }

  async createUserBounty(bountyData: Omit<InsertUserBounty, "id">): Promise<UserBounty> {
    const [bounty] = await db
      .insert(userBounties)
      .values(bountyData)
      .returning();
    return bounty;
  }

  async updateUserBounty(id: string, data: Partial<UserBounty>): Promise<UserBounty | undefined> {
    const [bounty] = await db
      .update(userBounties)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(userBounties.id, id))
      .returning();
    return bounty;
  }

  async grantPowerUpToInventory(userId: string, powerUpType: string): Promise<void> {
    // Use earnPowerUp which handles the weekly inventory system
    await this.earnPowerUp(userId, powerUpType, 1);
  }
  
  async updateStripeCustomerId(userId: string, stripeCustomerId: string | null): Promise<User | undefined> {
    const [user] = await db
      .update(users)
      .set({
        stripeCustomerId,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }
  
  async updateStripeSubscriptionId(userId: string, stripeSubscriptionId: string | null): Promise<User | undefined> {
    const [user] = await db
      .update(users)
      .set({
        stripeSubscriptionId,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }
  
  async updateStripeInfo(userId: string, data: { stripeCustomerId: string | null; stripeSubscriptionId: string | null }): Promise<User | undefined> {
    const [user] = await db
      .update(users)
      .set({
        stripeCustomerId: data.stripeCustomerId,
        stripeSubscriptionId: data.stripeSubscriptionId,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }
  
  async getUserByStripeCustomerId(stripeCustomerId: string): Promise<User | undefined> {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.stripeCustomerId, stripeCustomerId));
    return user;
  }

  async getUserPowerUps(userId: string, weekStart: Date): Promise<{ [key: string]: { available: number; max: number } }> {
    const records = await db
      .select()
      .from(userPowerUps)
      .where(
        and(
          eq(userPowerUps.userId, userId),
          eq(userPowerUps.weekStartDate, weekStart)
        )
      );

    const result: { [key: string]: { available: number; max: number } } = {};
    
    for (const record of records) {
      result[record.powerUpType] = {
        available: record.maxCount - record.usedCount,
        max: record.maxCount,
      };
    }
    
    return result;
  }

  async initializeUserPowerUps(userId: string, weekStart: Date): Promise<void> {
    const powerUpTypes = Object.keys(POWER_UP_LIMITS) as PowerUpType[];
    
    for (const powerUpType of powerUpTypes) {
      const limits = POWER_UP_LIMITS[powerUpType];
      const maxCount = limits.weekly;
      
      if (maxCount > 0) {
        await db
          .insert(userPowerUps)
          .values({
            userId,
            powerUpType,
            weekStartDate: weekStart,
            usedCount: 0,
            maxCount,
          })
          .onConflictDoNothing();
      }
    }
  }

  async getPowerUpActivations(userId: string, weekStart: Date, weekEnd: Date): Promise<PowerUpActivation[]> {
    const activations = await db
      .select()
      .from(powerUpActivations)
      .where(
        and(
          eq(powerUpActivations.userId, userId),
          gte(powerUpActivations.createdAt, weekStart),
          lte(powerUpActivations.createdAt, weekEnd)
        )
      )
      .orderBy(desc(powerUpActivations.createdAt));

    return activations;
  }

  async activatePowerUp(activation: InsertPowerUpActivation): Promise<PowerUpActivation> {
    const [newActivation] = await db
      .insert(powerUpActivations)
      .values(activation)
      .returning();
    return newActivation;
  }

  async consumePowerUp(userId: string, powerUpType: PowerUpType, weekStart: Date): Promise<void> {
    await db
      .update(userPowerUps)
      .set({
        usedCount: sql`${userPowerUps.usedCount} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(userPowerUps.userId, userId),
          eq(userPowerUps.powerUpType, powerUpType),
          eq(userPowerUps.weekStartDate, weekStart)
        )
      );
  }

  async resetWeeklyPowerUps(userId: string, weekStart: Date): Promise<void> {
    const weeklyPowerUps: PowerUpType[] = ['SAFETY_NET'];
    
    for (const powerUpType of weeklyPowerUps) {
      const limits = POWER_UP_LIMITS[powerUpType];
      
      await db
        .insert(userPowerUps)
        .values({
          userId,
          powerUpType,
          weekStartDate: weekStart,
          usedCount: 0,
          maxCount: limits.weekly,
        })
        .onConflictDoUpdate({
          target: [userPowerUps.userId, userPowerUps.powerUpType, userPowerUps.weekStartDate],
          set: {
            usedCount: 0,
            maxCount: limits.weekly,
            updatedAt: new Date(),
          },
        });
    }
  }
  
  async resetWeeklyPowerUpInventory(): Promise<void> {
    const currentWeekStart = this.getCurrentWeekBoundaries().start;
    
    await db.delete(powerUpInventory).where(
      eq(powerUpInventory.weekStartDate, currentWeekStart)
    );
  }

  async resetMonthlyPowerUps(userId: string, monthStart: Date): Promise<void> {
    // No monthly power-ups anymore (removed PERFECT_WEEK)
    // This method is kept for backwards compatibility but does nothing
    return;
  }

  async getPowerUpActivation(pickId: string): Promise<PowerUpActivation | undefined> {
    const [activation] = await db
      .select()
      .from(powerUpActivations)
      .where(eq(powerUpActivations.pickId, pickId));
    return activation;
  }
  
  async earnPowerUp(userId: string, powerUpType: string, count: number = 1): Promise<void> {
    const weekStart = this.getCurrentWeekBoundaries().start;
    
    await db
      .insert(powerUpInventory)
      .values({
        userId,
        powerUpType,
        weekStartDate: weekStart,
        count,
      })
      .onConflictDoUpdate({
        target: [powerUpInventory.userId, powerUpInventory.powerUpType, powerUpInventory.weekStartDate],
        set: {
          count: sql`${powerUpInventory.count} + ${count}`,
          updatedAt: new Date(),
        },
      });
  }
  
  async usePowerUp(userId: string, powerUpType: string, matchId: string): Promise<void> {
    const weekStart = this.getCurrentWeekBoundaries().start;
    
    if (matchId && (powerUpType === 'ANALYSIS_PEEK' || powerUpType === 'CONSENSUS_PEEK')) {
      const alreadyPeeked = await this.hasUserPeekedMatch(userId, matchId, powerUpType);
      if (alreadyPeeked) {
        throw new Error(`Already used ${powerUpType} on this match`);
      }
    }
    
    const [inventory] = await db
      .select()
      .from(powerUpInventory)
      .where(
        and(
          eq(powerUpInventory.userId, userId),
          eq(powerUpInventory.powerUpType, powerUpType),
          eq(powerUpInventory.weekStartDate, weekStart)
        )
      );
    
    if (!inventory || inventory.count <= 0) {
      throw new Error(`No ${powerUpType} available`);
    }
    
    await db
      .update(powerUpInventory)
      .set({
        count: sql`${powerUpInventory.count} - 1`,
        updatedAt: new Date(),
      })
      .where(eq(powerUpInventory.id, inventory.id));
    
    if (matchId && (powerUpType === 'ANALYSIS_PEEK' || powerUpType === 'CONSENSUS_PEEK')) {
      await db.insert(matchPeekUsage).values({
        userId,
        matchId,
        powerUpType,
      });
    }
  }
  
  async hasUserPeekedMatch(userId: string, matchId: string, powerUpType: string): Promise<boolean> {
    const [peek] = await db
      .select()
      .from(matchPeekUsage)
      .where(
        and(
          eq(matchPeekUsage.userId, userId),
          eq(matchPeekUsage.matchId, matchId),
          eq(matchPeekUsage.powerUpType, powerUpType)
        )
      )
      .limit(1);
    
    return !!peek;
  }
  
  async getUserPeekedMatches(userId: string): Promise<MatchPeekUsage[]> {
    return await db
      .select()
      .from(matchPeekUsage)
      .where(eq(matchPeekUsage.userId, userId));
  }
  
  async getPowerUpInventory(userId: string): Promise<{ [key: string]: number }> {
    const weekStart = this.getCurrentWeekBoundaries().start;
    
    const inventory = await db
      .select()
      .from(powerUpInventory)
      .where(
        and(
          eq(powerUpInventory.userId, userId),
          eq(powerUpInventory.weekStartDate, weekStart)
        )
      );
    
    const result: { [key: string]: number } = {};
    for (const item of inventory) {
      result[item.powerUpType] = item.count;
    }
    
    return result;
  }
  
  private getETEndOfDay(): Date {
    const now = new Date();
    
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    
    const parts = formatter.formatToParts(now);
    const year = parseInt(parts.find(p => p.type === 'year')!.value);
    const month = parseInt(parts.find(p => p.type === 'month')!.value) - 1;
    const day = parseInt(parts.find(p => p.type === 'day')!.value);
    
    const etMidnight = new Date(`${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}T23:59:59.999-05:00`);
    
    return etMidnight;
  }

  async activateDayPass(userId: string, powerUpType: string): Promise<void> {
    const now = new Date();
    const expiresAt = this.getETEndOfDay();
    
    await this.usePowerUp(userId, powerUpType, 'DAY_PASS_ACTIVATION');
    
    await db.insert(dayPassActivations).values({
      userId,
      powerUpType,
      activatedAt: now,
      expiresAt,
    });
  }
  
  async checkDayPassActive(userId: string, powerUpType: string): Promise<boolean> {
    const now = new Date();
    
    const [activation] = await db
      .select()
      .from(dayPassActivations)
      .where(
        and(
          eq(dayPassActivations.userId, userId),
          eq(dayPassActivations.powerUpType, powerUpType),
          gt(dayPassActivations.expiresAt, now)
        )
      )
      .orderBy(desc(dayPassActivations.createdAt))
      .limit(1);
    
    return !!activation;
  }
  
  async cleanupExpiredDayPasses(): Promise<void> {
    const now = new Date();
    
    await db
      .delete(dayPassActivations)
      .where(lt(dayPassActivations.expiresAt, now));
  }
  
  async getActiveDayPasses(userId: string): Promise<Array<{
    powerUpType: string;
    expiresAt: Date;
    timeRemainingMs: number;
  }>> {
    const now = new Date();
    
    const activePasses = await db
      .select()
      .from(dayPassActivations)
      .where(
        and(
          eq(dayPassActivations.userId, userId),
          gt(dayPassActivations.expiresAt, now)
        )
      )
      .orderBy(desc(dayPassActivations.createdAt));
    
    return activePasses.map(pass => ({
      powerUpType: pass.powerUpType,
      expiresAt: pass.expiresAt,
      timeRemainingMs: pass.expiresAt.getTime() - now.getTime(),
    }));
  }
  
  async getFullPowerUpInventory(userId: string): Promise<{
    premiumTactical: {
      safetyNet: { available: number; max: number; resetsAt: Date };
      secondChance: { available: number; resetsAt: Date };
    };
    earnedInventory: {
      analysisPeek: number;
      consensusPeek: number;
      secondChance: number;
      analysisDayPass: number;
      consensusDayPass: number;
      weekEndDate: Date;
    };
    activeDayPasses: Array<{
      powerUpType: string;
      expiresAt: Date;
      timeRemainingMs: number;
    }>;
  }> {
    const weekBoundaries = this.getCurrentWeekBoundaries();
    const now = new Date();
    
    // Get premium tactical power-ups
    const powerUps = await this.getUserPowerUps(userId, weekBoundaries.start);
    
    // Calculate next daily reset (midnight ET)
    const nextDailyReset = new Date();
    const etFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const etParts = etFormatter.formatToParts(now);
    const etYear = parseInt(etParts.find(p => p.type === 'year')!.value);
    const etMonth = parseInt(etParts.find(p => p.type === 'month')!.value) - 1;
    const etDay = parseInt(etParts.find(p => p.type === 'day')!.value);
    nextDailyReset.setFullYear(etYear, etMonth, etDay + 1);
    nextDailyReset.setHours(0, 0, 0, 0);
    
    // Get earned inventory
    const earnedInventory = await this.getPowerUpInventory(userId);
    
    // Get active day passes
    const activeDayPasses = await this.getActiveDayPasses(userId);
    
    return {
      premiumTactical: {
        safetyNet: {
          available: powerUps['SAFETY_NET']?.available || 0,
          max: powerUps['SAFETY_NET']?.max || 2,
          resetsAt: weekBoundaries.end,
        },
        secondChance: {
          available: 1, // Always 1 per day for all users
          resetsAt: nextDailyReset,
        },
      },
      earnedInventory: {
        analysisPeek: earnedInventory['ANALYSIS_PEEK'] || 0,
        consensusPeek: earnedInventory['CONSENSUS_PEEK'] || 0,
        secondChance: earnedInventory['SECOND_CHANCE'] || 0,
        analysisDayPass: earnedInventory['ANALYSIS_DAY_PASS'] || 0,
        consensusDayPass: earnedInventory['CONSENSUS_DAY_PASS'] || 0,
        weekEndDate: weekBoundaries.end,
      },
      activeDayPasses,
    };
  }

  /**
   * Check if premium user has used daily Second Chance today (ET timezone)
   */
  async hasUsedDailySecondChance(userId: string): Promise<boolean> {
    const now = new Date();
    
    // Get today's midnight ET using DST-aware helper
    const etFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const etParts = etFormatter.formatToParts(now);
    const etYear = parseInt(etParts.find(p => p.type === 'year')!.value);
    const etMonth = parseInt(etParts.find(p => p.type === 'month')!.value) - 1;
    const etDay = parseInt(etParts.find(p => p.type === 'day')!.value);
    
    const todayStart = this.getETMidnightUTC(etYear, etMonth, etDay);
    
    const [usage] = await db
      .select()
      .from(powerUpUsageLog)
      .where(
        and(
          eq(powerUpUsageLog.userId, userId),
          eq(powerUpUsageLog.powerUpType, 'SECOND_CHANCE'),
          gte(powerUpUsageLog.usedAt, todayStart)
        )
      )
      .limit(1);
    
    return !!usage;
  }

  /**
   * Use Second Chance to undo a pick
   * Handles both premium (1/day) and free users (earned inventory)
   */
  async useSecondChance(userId: string, matchId: string): Promise<{
    success: boolean;
    error?: string;
    remainingToday: number;
  }> {
    // 1. Check if user has a pick on this match
    const [userPick] = await db
      .select()
      .from(picks)
      .where(
        and(
          eq(picks.userId, userId),
          eq(picks.matchId, matchId)
        )
      )
      .limit(1);
    
    if (!userPick) {
      return {
        success: false,
        error: 'No pick found for this match',
        remainingToday: 0,
      };
    }
    
    // 2. Check if match has already started
    const [match] = await db
      .select()
      .from(matches)
      .where(eq(matches.id, matchId))
      .limit(1);
    
    if (!match) {
      return {
        success: false,
        error: 'Match not found',
        remainingToday: 0,
      };
    }
    
    const now = new Date();
    if (new Date(match.startTime) <= now) {
      return {
        success: false,
        error: 'Cannot undo pick after match has started',
        remainingToday: 0,
      };
    }
    
    // 3. Check if user is premium
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    
    if (!user) {
      return {
        success: false,
        error: 'User not found',
        remainingToday: 0,
      };
    }
    
    const isPremium = user.subscriptionStatus !== 'free';
    
    let hasSecondChance = false;
    let remainingAfterUse = 0;
    
    if (isPremium) {
      // Premium users: 1 per day (check if already used today)
      const hasUsedToday = await this.hasUsedDailySecondChance(userId);
      
      if (hasUsedToday) {
        return {
          success: false,
          error: 'Daily Second Chance already used today',
          remainingToday: 0,
        };
      }
      
      hasSecondChance = true;
      remainingAfterUse = 0; // Premium only gets 1/day
    } else {
      // Free users: Check earned inventory
      const weekStart = this.getCurrentWeekBoundaries().start;
      const [inventory] = await db
        .select()
        .from(powerUpInventory)
        .where(
          and(
            eq(powerUpInventory.userId, userId),
            eq(powerUpInventory.powerUpType, 'SECOND_CHANCE'),
            eq(powerUpInventory.weekStartDate, weekStart)
          )
        )
        .limit(1);
      
      if (!inventory || inventory.count <= 0) {
        return {
          success: false,
          error: 'No Second Chance power-ups available',
          remainingToday: 0,
        };
      }
      
      hasSecondChance = true;
      remainingAfterUse = inventory.count - 1;
      
      // Decrement inventory
      await db
        .update(powerUpInventory)
        .set({ 
          count: sql`${powerUpInventory.count} - 1`,
          updatedAt: new Date()
        })
        .where(eq(powerUpInventory.id, inventory.id));
    }
    
    if (!hasSecondChance) {
      return {
        success: false,
        error: 'No Second Chance available',
        remainingToday: 0,
      };
    }
    
    // 4. Delete the pick
    await db
      .delete(picks)
      .where(
        and(
          eq(picks.userId, userId),
          eq(picks.matchId, matchId)
        )
      );
    
    // 5. Log usage
    await db.insert(powerUpUsageLog).values({
      userId,
      powerUpType: 'SECOND_CHANCE',
      matchId,
      usedAt: new Date(),
    });
    
    console.log(`🔄 User ${userId} used Second Chance to undo pick on match ${matchId}`);
    
    return {
      success: true,
      remainingToday: remainingAfterUse,
    };
  }
}

export const storage = new DatabaseStorage();
