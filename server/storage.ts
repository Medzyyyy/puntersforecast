import {
  users,
  teams,
  matches,
  predictions,
  propTips,
  playerPropLines,
  propLineFetchRuns,
  picks,
  grading,
  analyticsLearnings,
  teamPerformanceMemory,
  memoryValidationEvents,
  pointsLedger,
  achievements,
  userAchievements,
  dailyGold,
  weeklyWinners,
  monthlyWinners,
  prizeClaims,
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
  apiKeys,
  type ApiKey,
  type InsertApiKey,
  type User,
  type UpsertUser,
  type Team,
  type InsertTeam,
  type Match,
  type InsertMatch,
  type Prediction,
  type InsertPrediction,
  type PropTip,
  type InsertPropTip,
  type PlayerPropLine,
  type InsertPlayerPropLine,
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
  type DailyGold,
  type InsertDailyGold,
  type WeeklyWinner,
  type InsertWeeklyWinner,
  type MonthlyWinner,
  type InsertMonthlyWinner,
  type PrizeClaim,
  type InsertPrizeClaim,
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
  userPowerUps,
  type UserPowerUp,
  type InsertUserPowerUp,
  powerUpActivations,
  type PowerUpActivation,
  type InsertPowerUpActivation,
  powerUpInventory,
  type PowerUpInventory,
  type InsertPowerUpInventory,
  userUtilityTiers,
  type UserUtilityTier,
  type InsertUserUtilityTier,
  socialPosts,
  type SocialPost,
  type InsertSocialPost,
  socialPostVotes,
  type SocialPostVote,
  type InsertSocialPostVote,
  moderatorTips,
  type ModeratorTip,
  type InsertModeratorTip,
  historicalMatches,
  type HistoricalMatch,
  type InsertHistoricalMatch,
  referrals,
  type Referral,
  type InsertReferral,
  referralFlags,
  type ReferralFlag,
  type InsertReferralFlag,
  communityPosts,
  type CommunityPost,
  appInstallPings,
  roleInviteCodes,
  type RoleInviteCode,
  arcadeRooms,
  arcadeRoomEntries,
  arcadeScores,
  userPeriodMultipliers,
  adminActionLog,
  type AdminActionLog,
  type InsertAdminActionLog,
  contentReports,
  type ContentReport,
  playerImpact,
  type PlayerImpact,
  oddsLog,
  type OddsLogEntry,
  backtestRuns,
  type BacktestRun,
  type InsertBacktestRun,
  leagueStats,
  type LeagueStat,
  type InsertLeagueStat,
} from "@shared/schema";
import { db, pool } from "./db";
import { eq, and, desc, asc, sql, ilike, or, ne, gte, lte, isNotNull, isNull, inArray, lt, gt, type SQL, getTableColumns, aliasedTable } from "drizzle-orm";
import { calculateRank } from "@shared/ranks";

// ── In-memory team cache (teams rarely change; TTL = 5 min) ──────────────────
const _teamCache = new Map<string, { team: Team; expiresAt: number }>();
const TEAM_CACHE_TTL_MS = 5 * 60 * 1000;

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

export interface SportChampionRow {
  league: string;
  userId: string | null;
  username: string | null;
  rank: string | null;
  stars: number;
  isPremium: boolean;
}

export const POWER_UP_LIMITS = {
  DOUBLE_DOWN: { weekly: 2, monthly: 0, description: "2x stars if correct, lose 2x if wrong" },
  SAFETY_NET: { weekly: 2, monthly: 0, description: "Protected pick - wrong = lose 0 stars" },
  ORACLE_MODE: { weekly: 1, monthly: 0, description: "See AI exact confidence before picking" },
  PERFECT_WEEK: { weekly: 0, monthly: 1, description: "+5 bonus stars if going 20/20 or better in a week" },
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
  getTeamByNameAndLeague(name: string, league: string): Promise<Team | undefined>;
  getAllTeams(): Promise<Team[]>;
  createTeam(team: InsertTeam): Promise<Team>;
  updateTeamEspnId(teamId: string, espnTeamId: string): Promise<void>;
  
  getMatch(id: string): Promise<Match | undefined>;
  getMatchByExternalId(externalId: string): Promise<Match | undefined>;
  createMatch(match: InsertMatch): Promise<Match>;
  updateMatch(id: string, data: Partial<Match>): Promise<Match | undefined>;
  getMatches(filters?: any): Promise<Match[]>;
  getActiveMatchesForHero(now: Date, league?: string): Promise<Match[]>;
  getUserPicksForMatches(userId: string, matchIds: string[]): Promise<Map<string, Pick>>;
  getMatchesByTeams(homeTeamId: string, awayTeamId: string, sport: string, league: string): Promise<Match[]>;
  getNextScheduledMatch(): Promise<Match | undefined>;
  
  createPrediction(prediction: InsertPrediction): Promise<Prediction>;
  getPredictionByMatchId(matchId: string): Promise<Prediction | undefined>;
  deletePrediction(matchId: string): Promise<void>;
  getAllPredictionsForExport(): Promise<any[]>;
  
  createPropTip(propTip: InsertPropTip): Promise<PropTip>;
  getPropTipByMatchId(matchId: string): Promise<PropTip | undefined>;
  gradePropTip(matchId: string, result: string, actualValue: number): Promise<PropTip | undefined>;

  // Player prop bookmaker lines (real lines fetched from sportsbook public APIs)
  upsertPlayerPropLines(lines: InsertPlayerPropLine[]): Promise<void>;
  getPlayerPropLines(matchId: string, maxAgeMinutes?: number): Promise<PlayerPropLine[]>;
  cleanupOldPlayerPropLines(olderThanDays: number): Promise<number>;
  recordPropLineFetchRun(matchId: string, bookmaker: string, linesReturned: number, windowLabel?: string): Promise<void>;
  countPropLineFetchRunsToday(matchId: string, bookmaker: string): Promise<number>;
  cleanupOldPropLineFetchRuns(olderThanDays: number): Promise<number>;
  
  createPick(pick: InsertPick): Promise<Pick>;
  getUserPickForMatch(userId: string, matchId: string): Promise<Pick | undefined>;
  getPicksByMatch(matchId: string): Promise<Pick[]>;
  updatePickChoice(matchId: string, userId: string, newChoice: string): Promise<Pick | undefined>;
  updateMatchLineupSnapshot(matchId: string, snapshot: string): Promise<void>;
  openPickChangeWindow(matchId: string, until: Date): Promise<void>;
  getPremiumUsers(): Promise<{ id: string; email: string; username: string }[]>;
  markMatchOddsNotified(matchId: string): Promise<void>;
  getPlayerImpactRecord(teamId: string, playerName: string): Promise<PlayerImpact | undefined>;
  createPickWithTransaction(params: {
    pick: InsertPick;
    powerUpValidation: {
      usedTripleThreat: boolean;
      usedStreakProtection: boolean;
      tripleThreatLimit: number;
      streakProtectionLimit: number;
      lastResetDate: Date | null;
    };
    choice: "AGREE" | "DISAGREE";
    ledgerEntries: InsertPointsLedger[];
  }): Promise<Pick>;
  
  getCommunityCounter(matchId: string): Promise<CommunityCounter | undefined>;
  updateCommunityCounter(matchId: string, data: Partial<CommunityCounter>): Promise<CommunityCounter>;
  
  getDailyGold(date: Date): Promise<DailyGold | undefined>;
  createDailyGold(gold: InsertDailyGold): Promise<DailyGold>;
  updateDailyGold(date: Date, data: Partial<DailyGold>): Promise<DailyGold | undefined>;
  
  addSeenPrediction(userId: string, matchId: string, seenDate: Date): Promise<void>;
  getSeenPredictions(userId: string, seenDate: Date): Promise<string[]>;
  clearOldSeenPredictions(userId: string, beforeDate: Date): Promise<void>;
  
  createGrading(grading: InsertGrading): Promise<Grading>;
  getGradingByMatchId(matchId: string): Promise<Grading | undefined>;
  // Used by score-correction reconciliation when scores update after a match
  // was already graded — re-derives winner, machine-correct flag, and
  // post-mortem narrative against the corrected scores.
  updateGrading(id: string, updates: Partial<InsertGrading>): Promise<Grading | undefined>;
  
  createAnalyticsLearning(learning: InsertAnalyticsLearning): Promise<AnalyticsLearning>;
  // Idempotent variant: no-op when an identical (matchId, teamId, factorType,
  // pattern) row already exists. Used by the player-name hallucination guard.
  createAnalyticsLearningIfNew(learning: InsertAnalyticsLearning): Promise<AnalyticsLearning | null>;
  getRelevantLearnings(homeTeamId: string, awayTeamId: string, league: string): Promise<AnalyticsLearning[]>;
  
  createTeamPerformanceMemory(memory: InsertTeamPerformanceMemory): Promise<TeamPerformanceMemory>;
  getTeamMemories(teamId: string, limit?: number): Promise<TeamPerformanceMemory[]>;
  getTeamMemoriesByName(teamName: string, league?: string): Promise<TeamPerformanceMemory[]>;
  getMemoryValidationEvents(memoryId: string): Promise<MemoryValidationEvent[]>;
  getTeamValidationEvents(teamName: string, league?: string): Promise<MemoryValidationEvent[]>;
  getTeamGradedMatches(teamName: string, limit?: number, league?: string): Promise<any[]>;
  incrementMemoryValidation(memoryId: string, isValidated: boolean): Promise<void>;
  incrementMemoryValidationWithContext(memoryId: string, matchId: string, isValidated: boolean, opponentTeamId: string, opponentStrengthScore: number, wasHome: boolean): Promise<void>;
  
  createPointsLedger(entry: InsertPointsLedger): Promise<PointsLedger>;
  getUserPointsHistory(userId: string): Promise<PointsLedger[]>;
  
  getAllAchievements(): Promise<Achievement[]>;
  createAchievement(achievement: InsertAchievement): Promise<Achievement>;
  getUserAchievements(userId: string): Promise<UserAchievement[]>;
  createUserAchievement(userAchievement: InsertUserAchievement): Promise<UserAchievement>;
  
  createWeeklyWinner(winner: InsertWeeklyWinner): Promise<WeeklyWinner>;
  getAllWeeklyWinners(): Promise<WeeklyWinner[]>;
  getWeeklyWinnerByWeek(weekEndDate: Date): Promise<WeeklyWinner | undefined>;
  getUserWeeklyWinCount(userId: string): Promise<number>;
  
  createMonthlyWinner(winner: InsertMonthlyWinner): Promise<MonthlyWinner>;
  getAllMonthlyWinners(): Promise<MonthlyWinner[]>;
  getMonthlyWinnerByMonth(monthEndDate: Date): Promise<MonthlyWinner | undefined>;
  getCurrentMonthBoundaries(): { start: Date; end: Date };

  createPrizeClaim(claim: InsertPrizeClaim): Promise<PrizeClaim>;
  getPrizeClaimByCompetitionId(competitionId: string): Promise<PrizeClaim | undefined>;
  getPrizeClaimsByUserId(userId: string): Promise<PrizeClaim[]>;
  getAllPrizeClaims(): Promise<PrizeClaim[]>;
  updatePrizeClaimStatus(id: string, status: string, adminNote?: string): Promise<PrizeClaim>;
  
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
  
  getLeaderboard(period: string, board: string, league?: string): Promise<any[]>;
  getSportChampions(): Promise<SportChampionRow[]>;
  getActiveUsers(days: number): Promise<any[]>;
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
  getAdminStats(): Promise<{ totalUsers: number; activeSubscriptions: number; bannedUsers: number; picksToday: number; picksTotalGraded: number; newUsersToday: number; newUsersThisWeek: number; newUsersThisMonth: number }>;
  recordAppInstall(type: string): Promise<void>;
  getAppInstallStats(): Promise<{ pwa: number; android: number; total: number }>;
  
  // Daily Challenges
  getDailyChallenges(): Promise<DailyChallenge[]>;
  getUserDailyChallengeProgress(userId: string, date: Date): Promise<UserDailyChallengeProgress[]>;
  updateDailyChallengeProgress(userId: string, challengeId: string, progress: number, target: number, isCompleted: boolean): Promise<UserDailyChallengeProgress | undefined>;
  initializeDailyChallengesForUser(userId: string, date: Date): Promise<void>;
  
  // Stripe operations
  updateStripeCustomerId(userId: string, stripeCustomerId: string | null): Promise<User | undefined>;
  updateStripeSubscriptionId(userId: string, stripeSubscriptionId: string | null): Promise<User | undefined>;
  updateStripeInfo(userId: string, data: { stripeCustomerId: string | null; stripeSubscriptionId: string | null }): Promise<User | undefined>;
  getUserByStripeCustomerId(stripeCustomerId: string): Promise<User | undefined>;
  
  // Power-ups
  getUserPowerUps(userId: string, weekStart: Date): Promise<{ [key: string]: { available: number; max: number } }>;
  initializeUserPowerUps(userId: string, weekStart: Date): Promise<void>;
  getPowerUpActivations(userId: string, weekStart: Date, weekEnd: Date): Promise<PowerUpActivation[]>;
  activatePowerUp(activation: InsertPowerUpActivation): Promise<PowerUpActivation>;
  consumePowerUp(userId: string, powerUpType: PowerUpType, weekStart: Date): Promise<void>;
  resetWeeklyPowerUps(userId: string, weekStart: Date): Promise<void>;
  resetMonthlyPowerUps(userId: string, monthStart: Date): Promise<void>;
  getPowerUpActivation(pickId: string): Promise<PowerUpActivation | undefined>;
  
  // Social Posts
  createSocialPost(data: { authorId: string | null, username: string, content: string, parentId?: string | null, matchId?: string | null, isAnonymous: boolean, postAsRole?: string | null }): Promise<SocialPost>;
  getSocialPosts(options: { limit?: number, offset?: number, parentId?: string | null, sort?: 'newest' | 'oldest' | 'most_liked' }): Promise<SocialPost[]>;
  getMatchComments(matchId: string, options?: { limit?: number, offset?: number }): Promise<SocialPost[]>;
  getSocialPostReplies(postId: string): Promise<SocialPost[]>;
  voteSocialPost(data: { postId: string, userId: string | null, sessionId: string | null, voteType: 'up' | 'down' }): Promise<void>;
  getUserVote(postId: string, userId: string | null, sessionId: string | null): Promise<'up' | 'down' | null>;
  deleteSocialPost(postId: string, adminId: string, reason?: string): Promise<void>;
  
  // Moderator Tips
  createModeratorTip(tip: InsertModeratorTip): Promise<ModeratorTip>;
  getModeratorTips(options?: { status?: string; limit?: number; offset?: number }): Promise<ModeratorTip[]>;
  getModeratorTipById(id: string): Promise<ModeratorTip | undefined>;
  updateModeratorTip(id: string, data: Partial<ModeratorTip>): Promise<ModeratorTip | undefined>;
  gradeModeratorTip(id: string, status: 'won' | 'lost' | 'push' | 'void', gradedBy: string): Promise<ModeratorTip | undefined>;
  getModeratorTipStats(): Promise<{ totalTips: number; won: number; lost: number; push: number; pending: number; winRate: number; unitsProfitLoss: number }>;
  deleteModeratorTip(id: string): Promise<void>;
  
  // Historical Matches (football.json)
  upsertHistoricalMatch(match: InsertHistoricalMatch): Promise<HistoricalMatch>;
  getHistoricalHeadToHead(team1: string, team2: string, limit?: number): Promise<HistoricalMatch[]>;
  getTeamHistoricalMatches(teamName: string, limit?: number): Promise<HistoricalMatch[]>;
  getHistoricalMatchCount(): Promise<number>;
  
  // Referrals
  generateReferralCode(): string;
  getUserByReferralCode(code: string): Promise<User | undefined>;
  createReferral(referral: InsertReferral): Promise<Referral>;
  getReferralByReferredUserId(userId: string): Promise<Referral | undefined>;
  getReferralsByReferrerId(referrerId: string): Promise<Referral[]>;
  updateReferral(id: string, data: Partial<Referral>): Promise<Referral | undefined>;
  getReferrerMonthlyCompletedCount(referrerId: string): Promise<number>;
  getSignupsFromIP(ipAddress: string, hoursAgo: number): Promise<number>;
  createReferralFlag(flag: InsertReferralFlag): Promise<ReferralFlag>;
  getReferralFlags(options?: { isResolved?: boolean; limit?: number }): Promise<ReferralFlag[]>;
  updateReferralFlag(id: string, data: Partial<ReferralFlag>): Promise<ReferralFlag | undefined>;
  getReferralStats(userId: string): Promise<{ pending: number; completed: number; total: number }>;
  backfillReferralCodes(): Promise<number>;
  tryCompleteReferral(referralId: string, referrerId: string): Promise<{ completed: boolean; reason?: string }>;

  // Community Board
  createCommunityPost(data: { authorId: string | null; content: string; isAnonymous: boolean; postAsRole?: string | null; category?: string }): Promise<CommunityPost>;
  getCommunityPosts(options?: { limit?: number; offset?: number; status?: string; excludeResolved?: boolean }): Promise<CommunityPost[]>;
  updateCommunityPostStatus(postId: string, status: string, resolvedByUserId?: string): Promise<CommunityPost>;
  deleteCommunityPost(postId: string): Promise<void>;

  // Arcade
  createArcadeRoom(data: { creatorId: string; roomCode: string; maxPlayers?: number; gameMode?: string }): Promise<any>;
  getArcadeRoom(roomCode: string): Promise<any | undefined>;
  getArcadeRoomById(id: string): Promise<any | undefined>;
  joinArcadeRoom(roomId: string, userId: string): Promise<void>;
  getArcadeRoomEntries(roomId: string): Promise<any[]>;
  submitArcadeScore(data: { userId: string; score: number; mode: string; roomId?: string }): Promise<void>;
  getArcadeLeaderboard(tab: 'alltime' | 'today', mode?: 'classic' | 'timed'): Promise<any[]>;
  getArcadePersonalBest(userId: string, mode?: 'classic' | 'timed'): Promise<number>;
  startArcadeRoom(roomId: string): Promise<void>;
  completeArcadeRoom(roomId: string): Promise<void>;
  resetArcadeRoom(roomId: string): Promise<void>;

  // Role invite codes
  createRoleInviteCode(data: { code: string; role: string; assignedToUserId: string; createdBy: string; expiresAt: Date }): Promise<RoleInviteCode>;
  getRoleInviteCodeByUser(userId: string): Promise<RoleInviteCode | null>;
  getRoleInviteCodeById(id: string): Promise<RoleInviteCode | undefined>;
  revokeRoleInviteCode(id: string): Promise<void>;
  redeemRoleInviteCode(code: string, userId: string): Promise<{ success: boolean; role: string }>;

  // Admin power tools
  adminAdjustStars(userId: string, delta: number, reason: string, adminId: string): Promise<void>;
  adminGrantAchievement(userId: string, achievementId: string): Promise<boolean>;
  adminRemoveLeaderboardEntries(userId: string, period: 'weekly' | 'monthly'): Promise<number>;
  adminRemoveArcadeScores(userId: string): Promise<number>;

  // Audit log
  insertAdminActionLog(entry: InsertAdminActionLog): Promise<void>;
  getAdminActionLog(opts: { limit: number; offset: number; performedBy?: string; actionType?: string }): Promise<{ entries: AdminActionLog[]; total: number }>;

  // Content reports
  createContentReport(data: { reporterId: string; contentType: string; contentId: string; matchId?: string; reason: string }): Promise<ContentReport>;
  hasUserReported(reporterId: string, contentType: string, contentId: string): Promise<boolean>;
  getContentReports(opts: { status?: string; limit?: number; offset?: number }): Promise<{ reports: ContentReport[]; total: number }>;
  updateContentReport(id: string, data: { status: string; reviewedBy: string }): Promise<ContentReport | undefined>;

  // API Keys
  getApiKeyByUserId(userId: string): Promise<ApiKey | undefined>;
  getApiKeyByKey(key: string): Promise<ApiKey | undefined>;
  getAllActiveApiKeys(): Promise<ApiKey[]>;
  createApiKeyRecord(data: { userId?: string | null; key: string; tier: 'free' | 'pro' }): Promise<ApiKey>;
  upgradeApiKeyTier(key: string, tier: 'free' | 'data' | 'pro', stripeSubscriptionId?: string): Promise<ApiKey | undefined>;
  updateApiKeyAllowedSports(key: string, sports: string[] | null): Promise<ApiKey | undefined>;
  updateApiKeyTrialEndsAt(key: string, trialEndsAt: Date | null): Promise<ApiKey | undefined>;
  markApiKeyTrialReminderSent(key: string, which: '3day' | '1day'): Promise<void>;
  getApiKeysWithTrialEndingBetween(fromMs: number, toMs: number): Promise<ApiKey[]>;
  revokeApiKeyRecord(key: string): Promise<void>;

  // Odds Log
  getLatestOddsLog(homeTeam: string, awayTeam: string, opts?: { league?: string; matchId?: string }): Promise<{ fetchedAt: Date; homeMoneyline: number | null; awayMoneyline: number | null } | null>;
  resolveOddsLogMatchId(homeTeam: string, awayTeam: string, matchId: string): Promise<void>;

  // Backtest Runs
  createBacktestRun(data: InsertBacktestRun): Promise<BacktestRun>;
  getBacktestHistory(limit?: number): Promise<BacktestRun[]>;

  // League Stats
  upsertLeagueStat(data: InsertLeagueStat): Promise<LeagueStat>;
  getLeagueStats(): Promise<Array<Omit<LeagueStat, 'lastUpdated'> & { lastUpdated: string }>>;
}

// Collapse duplicate fixture rows that share the same (league, home, away,
// kickoff). Real cause is double-ingestion (e.g. AFL Squiggle + AFL API both
// inserting the same fixture under different external IDs). We prefer the row
// with the highest score (live/final beats 0-0 zombie), tie-breaking on the
// most recently created row. Keeps the UI clean without touching the data.
export function dedupeFixtures<T extends {
  league: string;
  homeTeamId: string;
  awayTeamId: string;
  startTime: Date | string;
  scoreHome: number | null;
  scoreAway: number | null;
  createdAt?: Date | string | null;
}>(rows: T[]): T[] {
  const winners = new Map<string, T>();
  for (const r of rows) {
    const ts = (r.startTime instanceof Date ? r.startTime : new Date(r.startTime)).getTime();
    const key = `${r.league}|${r.homeTeamId}|${r.awayTeamId}|${ts}`;
    const existing = winners.get(key);
    if (!existing) { winners.set(key, r); continue; }
    const rScore = (r.scoreHome ?? 0) + (r.scoreAway ?? 0);
    const eScore = (existing.scoreHome ?? 0) + (existing.scoreAway ?? 0);
    if (rScore > eScore) { winners.set(key, r); continue; }
    if (rScore < eScore) continue;
    const rCreated = r.createdAt ? new Date(r.createdAt).getTime() : 0;
    const eCreated = existing.createdAt ? new Date(existing.createdAt).getTime() : 0;
    if (rCreated > eCreated) winners.set(key, r);
  }
  return Array.from(winners.values());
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
    const cached = _teamCache.get(id);
    if (cached && Date.now() < cached.expiresAt) return cached.team;
    const [team] = await db.select().from(teams).where(eq(teams.id, id));
    if (team) _teamCache.set(id, { team, expiresAt: Date.now() + TEAM_CACHE_TTL_MS });
    return team;
  }

  async getTeamByName(name: string): Promise<Team | undefined> {
    const [team] = await db.select().from(teams).where(eq(teams.name, name));
    return team;
  }

  async getTeamByNameAndLeague(name: string, league: string): Promise<Team | undefined> {
    const [team] = await db.select().from(teams).where(
      and(eq(teams.name, name), eq(teams.league, league))
    );
    return team;
  }

  async getAllTeams(): Promise<Team[]> {
    return db.select().from(teams);
  }

  async createTeam(team: InsertTeam): Promise<Team> {
    const [newTeam] = await db.insert(teams).values(team).returning();
    _teamCache.delete(newTeam.id);
    return newTeam;
  }

  async updateTeamEspnId(teamId: string, espnTeamId: string): Promise<void> {
    await db.update(teams).set({ espnTeamId }).where(eq(teams.id, teamId));
    _teamCache.delete(teamId);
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
    // Return all matches sorted by start time ascending (soonest first)
    // The API layer handles status filtering
    const rows = await db.select().from(matches).orderBy(asc(matches.startTime));
    return dedupeFixtures(rows);
  }

  /**
   * Batch-fetches all matches with their related team, prediction, and grading data
   * in a single LEFT JOIN query (replaces the N+1 loop that was firing 5 queries per match).
   * The caller should batch-fetch user picks separately with getUserPicksForMatches().
   */
  async getMatchesEnriched(status?: string): Promise<Array<Match & {
    homeTeamName: string | null;
    homeTeamAbbreviation: string | null;
    homeTeamLogo: string | null;
    awayTeamName: string | null;
    awayTeamAbbreviation: string | null;
    awayTeamLogo: string | null;
    predMachinePick: string | null;
    predConfidencePct: number | null;
    predFullAnalysis: string | null;
    predRationaleBullets: unknown;
    predSources: unknown;
    gradIsMachineCorrect: boolean | null;
  }>> {
    const homeTeams = aliasedTable(teams, 'home_teams');
    const awayTeams = aliasedTable(teams, 'away_teams');

    const baseQ = db
      .select({
        ...getTableColumns(matches),
        homeTeamName: homeTeams.name,
        homeTeamAbbreviation: homeTeams.abbreviation,
        homeTeamLogo: homeTeams.logo,
        awayTeamName: awayTeams.name,
        awayTeamAbbreviation: awayTeams.abbreviation,
        awayTeamLogo: awayTeams.logo,
        predMachinePick: predictions.machinePick,
        predConfidencePct: predictions.confidencePct,
        predFullAnalysis: predictions.fullAnalysis,
        predRationaleBullets: predictions.rationaleBullets,
        predSources: predictions.sources,
        gradIsMachineCorrect: grading.isMachineCorrect,
      })
      .from(matches)
      .leftJoin(homeTeams, eq(homeTeams.id, matches.homeTeamId))
      .leftJoin(awayTeams, eq(awayTeams.id, matches.awayTeamId))
      .leftJoin(predictions, eq(predictions.matchId, matches.id))
      .leftJoin(grading, eq(grading.matchId, matches.id));

    const rows = status
      ? await baseQ.where(eq(matches.status, status)).orderBy(asc(matches.startTime))
      : await baseQ.orderBy(asc(matches.startTime));
    return dedupeFixtures(rows);
  }

  /**
   * Efficiently fetches scheduled matches that:
   *  - have status = 'SCHEDULED'
   *  - fall within the display window for their league (see constants below)
   *  - already have a prediction row (INNER JOIN — eliminates the N+1 prediction check)
   *  - optionally filtered by league
   *
   * Display windows are intentionally shorter than prediction-generation windows so that
   * daily-schedule sports (NBA, MLB, EPL, NHL) don't flood the pick deck with games that
   * are a day-plus away, while weekly-schedule sports (NFL, NRL, AFL) can reasonably show
   * tomorrow's or next-day's fixtures.
   *
   * Returns Match rows only (prediction details fetched separately for the chosen match).
   */
  async getActiveMatchesForHero(now: Date, league?: string): Promise<Match[]> {
    // Per-league display windows (separate from the larger generation windows in cron-jobs.ts)
    const DISPLAY_WINDOW_HOURS: Record<string, number> = {
      NFL: 48,   // weekly schedule — show up to 2 days ahead
      NRL: 48,   // weekly rounds
      AFL: 48,   // weekly rounds
    };
    const DEFAULT_DISPLAY_HOURS = 12; // NBA, MLB, EPL, NHL — daily/frequent; show 12h before game time

    const nowMs = now.getTime();

    const allMatches = await db
      .select(getTableColumns(matches))
      .from(matches)
      .innerJoin(predictions, eq(predictions.matchId, matches.id))
      .where(
        and(
          eq(matches.status, 'SCHEDULED'),
          gte(matches.startTime, now),
          // Use a broad outer bound (48h) and then filter per-league in JS
          lte(matches.startTime, new Date(nowMs + 48 * 60 * 60 * 1000)),
          league && league !== 'BOTH' ? eq(matches.league, league) : undefined,
        )
      )
      .orderBy(asc(matches.startTime));

    return allMatches.filter(m => {
      const windowHours = DISPLAY_WINDOW_HOURS[m.league] ?? DEFAULT_DISPLAY_HOURS;
      const windowMs = windowHours * 60 * 60 * 1000;
      return new Date(m.startTime).getTime() - nowMs <= windowMs;
    });
  }

  /**
   * Batch-fetches all picks by a user for a given set of match IDs.
   * Returns a Map<matchId, Pick> for O(1) lookup — replaces N+1 getUserPickForMatch calls.
   */
  async getUserPicksForMatches(userId: string, matchIds: string[]): Promise<Map<string, Pick>> {
    if (matchIds.length === 0) return new Map();
    const rows = await db
      .select()
      .from(picks)
      .where(and(eq(picks.userId, userId), inArray(picks.matchId, matchIds)));
    return new Map(rows.map(p => [p.matchId, p]));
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

  async createPropTip(propTip: InsertPropTip): Promise<PropTip> {
    const [newPropTip] = await db.insert(propTips).values(propTip).returning();
    return newPropTip;
  }

  async getPropTipByMatchId(matchId: string): Promise<PropTip | undefined> {
    const [propTip] = await db.select().from(propTips).where(eq(propTips.matchId, matchId));
    return propTip;
  }

  async gradePropTip(matchId: string, result: string, actualValue: number): Promise<PropTip | undefined> {
    const [updated] = await db
      .update(propTips)
      .set({ result, actualValue })
      .where(eq(propTips.matchId, matchId))
      .returning();
    return updated;
  }

  async upsertPlayerPropLines(lines: InsertPlayerPropLine[]): Promise<void> {
    if (lines.length === 0) return;
    // Group by (matchId, bookmaker). We refresh per slice so stale offers
    // (e.g. a player who was scratched between fetches) don't linger.
    const slices = new Map<string, InsertPlayerPropLine[]>();
    for (const l of lines) {
      const k = `${l.matchId}::${l.bookmaker}`;
      const arr = slices.get(k) ?? [];
      arr.push(l);
      slices.set(k, arr);
    }
    // Wrap the delete+insert per slice in a single transaction so concurrent
    // readers never observe the "empty" window between the two statements.
    for (const batch of Array.from(slices.values())) {
      const { matchId, bookmaker } = batch[0];
      await db.transaction(async (tx) => {
        await tx.delete(playerPropLines).where(and(
          eq(playerPropLines.matchId, matchId),
          eq(playerPropLines.bookmaker, bookmaker),
        ));
        const CHUNK = 500;
        for (let i = 0; i < batch.length; i += CHUNK) {
          await tx.insert(playerPropLines).values(batch.slice(i, i + CHUNK));
        }
      });
    }
  }

  async getPlayerPropLines(matchId: string, maxAgeMinutes?: number): Promise<PlayerPropLine[]> {
    const conditions = [eq(playerPropLines.matchId, matchId)];
    if (maxAgeMinutes !== undefined) {
      const cutoff = new Date(Date.now() - maxAgeMinutes * 60 * 1000);
      conditions.push(gte(playerPropLines.fetchedAt, cutoff));
    }
    return await db.select().from(playerPropLines).where(and(...conditions));
  }

  async cleanupOldPlayerPropLines(olderThanDays: number): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
    const deleted = await db
      .delete(playerPropLines)
      .where(lt(playerPropLines.fetchedAt, cutoff))
      .returning({ id: playerPropLines.id });
    return deleted.length;
  }

  async recordPropLineFetchRun(matchId: string, bookmaker: string, linesReturned: number, windowLabel?: string): Promise<void> {
    await db.insert(propLineFetchRuns).values({
      matchId,
      bookmaker,
      linesReturned,
      windowLabel: windowLabel ?? null,
    });
  }

  async countPropLineFetchRunsToday(matchId: string, bookmaker: string): Promise<number> {
    const startOfUtcDay = new Date();
    startOfUtcDay.setUTCHours(0, 0, 0, 0);
    const rows = await db
      .select({ id: propLineFetchRuns.id })
      .from(propLineFetchRuns)
      .where(and(
        eq(propLineFetchRuns.matchId, matchId),
        eq(propLineFetchRuns.bookmaker, bookmaker),
        gte(propLineFetchRuns.fetchedAt, startOfUtcDay),
      ));
    return rows.length;
  }

  async cleanupOldPropLineFetchRuns(olderThanDays: number): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
    const deleted = await db
      .delete(propLineFetchRuns)
      .where(lt(propLineFetchRuns.fetchedAt, cutoff))
      .returning({ id: propLineFetchRuns.id });
    return deleted.length;
  }

  async createPick(pick: InsertPick): Promise<Pick> {
    const [newPick] = await db.insert(picks).values(pick).returning();
    return newPick;
  }

  async createPickWithTransaction(params: {
    pick: InsertPick;
    powerUpValidation: {
      usedStreakProtection: boolean;
      streakProtectionLimit: number;
      lastResetDate: Date | null;
    };
    choice: "AGREE" | "DISAGREE";
    ledgerEntries: InsertPointsLedger[];
  }): Promise<Pick> {
    return await db.transaction(async (tx) => {
      // 1. Lock user row and re-validate power-up availability inside transaction
      const [userLocked] = await tx
        .select()
        .from(users)
        .where(eq(users.id, params.pick.userId))
        .for('update'); // Lock prevents concurrent picks from bypassing limits

      if (!userLocked) {
        throw new UserNotFoundError();
      }

      // Check if daily reset needed (inside transaction after lock)
      const now = new Date();
      const lastReset = userLocked.lastPowerUpReset ? new Date(userLocked.lastPowerUpReset) : null;
      let needsReset = false;
      
      if (!lastReset) {
        needsReset = true;
      } else {
        const etNow = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));
        const etLastReset = new Date(lastReset.toLocaleString('en-US', { timeZone: 'America/New_York' }));
        const etNowDay = new Date(etNow.getFullYear(), etNow.getMonth(), etNow.getDate());
        const etLastResetDay = new Date(etLastReset.getFullYear(), etLastReset.getMonth(), etLastReset.getDate());
        needsReset = etNowDay > etLastResetDay;
      }

      let currentStreakProtectionsUsed = userLocked.streakProtectionsUsedToday || 0;

      if (needsReset) {
        currentStreakProtectionsUsed = 0;
        await tx
          .update(users)
          .set({
            streakProtectionsUsedToday: 0,
            lastPowerUpReset: now,
          })
          .where(eq(users.id, params.pick.userId));
      }

      // Validate power-up availability after lock (prevents exceeding limits)
      if (params.powerUpValidation.usedStreakProtection) {
        if (currentStreakProtectionsUsed >= params.powerUpValidation.streakProtectionLimit) {
          throw new PowerUpLimitExceededError("Streak Protections");
        }
      }

      // 2. Create pick
      const [newPick] = await tx.insert(picks).values(params.pick).returning();

      // 3. Atomically increment power-up counters
      if (params.powerUpValidation.usedStreakProtection) {
        await tx
          .update(users)
          .set({
            streakProtectionsUsedToday: sql`COALESCE(${users.streakProtectionsUsedToday}, 0) + 1`,
          })
          .where(eq(users.id, params.pick.userId));
      }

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

  async updatePickChoice(matchId: string, userId: string, newChoice: string): Promise<Pick | undefined> {
    const [updated] = await db
      .update(picks)
      .set({ choice: newChoice, updatedAt: new Date() })
      .where(and(eq(picks.matchId, matchId), eq(picks.userId, userId)))
      .returning();
    return updated;
  }

  async updateMatchLineupSnapshot(matchId: string, snapshot: string): Promise<void> {
    await db.update(matches).set({ lineupSnapshot: snapshot }).where(eq(matches.id, matchId));
  }

  async openPickChangeWindow(matchId: string, until: Date): Promise<void> {
    await db.update(matches).set({ pickChangeAllowedUntil: until }).where(eq(matches.id, matchId));
  }

  async getPremiumUsers(): Promise<{ id: string; email: string; username: string }[]> {
    const rows = await db
      .select({ id: users.id, email: users.email, username: users.username })
      .from(users)
      .where(
        and(
          or(
            ne(users.subscriptionStatus, 'free'),
            eq(users.isAdmin, true),
            eq(users.isModerator, true)
          ),
          eq(users.emailNotifications, true),
          eq(users.emailVerified, true)
        )
      );
    return rows;
  }

  async markMatchOddsNotified(matchId: string): Promise<void> {
    await db.update(matches).set({ oddsReadyNotifiedAt: new Date() }).where(eq(matches.id, matchId));
  }

  async getPlayerImpactRecord(teamId: string, playerName: string): Promise<PlayerImpact | undefined> {
    const [record] = await db.select().from(playerImpact)
      .where(and(eq(playerImpact.teamId, teamId), eq(playerImpact.playerName, playerName)))
      .limit(1);
    return record;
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
    // ON CONFLICT DO NOTHING prevents the duplicate-key crash that occurs when two
    // concurrent sync paths (e.g. updateLiveScores + sport-specific sync) both call
    // autoGradeMatch before either write completes.  If the insert is skipped we
    // return the row that already exists — but we ALSO patch in late-arriving
    // wrongPlayerAttributions when the existing row has none yet, so re-grading
    // a previously-graded match never silently drops the player-attribution
    // findings produced by the post-mortem detector.
    const [newGrading] = await db
      .insert(grading)
      .values(gradingData)
      .onConflictDoNothing()
      .returning();
    if (!newGrading) {
      const [existing] = await db
        .select()
        .from(grading)
        .where(eq(grading.matchId, gradingData.matchId))
        .limit(1);
      const existingAttrs = (existing as { wrongPlayerAttributions?: unknown } | undefined)
        ?.wrongPlayerAttributions;
      const incomingAttrs = (gradingData as { wrongPlayerAttributions?: unknown[] | null })
        ?.wrongPlayerAttributions;
      const existingIsEmpty =
        !existingAttrs ||
        (Array.isArray(existingAttrs) && existingAttrs.length === 0);
      const incomingHasFindings = Array.isArray(incomingAttrs) && incomingAttrs.length > 0;
      if (existing && existingIsEmpty && incomingHasFindings) {
        const [patched] = await db
          .update(grading)
          .set({ wrongPlayerAttributions: incomingAttrs })
          .where(eq(grading.matchId, gradingData.matchId))
          .returning();
        if (patched) return patched;
      }
      return existing;
    }
    return newGrading;
  }

  async getGradingByMatchId(matchId: string): Promise<Grading | undefined> {
    const [gradingResult] = await db.select().from(grading).where(eq(grading.matchId, matchId));
    return gradingResult;
  }

  async updateGrading(id: string, updates: Partial<InsertGrading>): Promise<Grading | undefined> {
    const [updated] = await db
      .update(grading)
      .set(updates)
      .where(eq(grading.id, id))
      .returning();
    return updated;
  }

  async createAnalyticsLearning(learningData: InsertAnalyticsLearning): Promise<AnalyticsLearning> {
    const [newLearning] = await db.insert(analyticsLearnings).values(learningData).returning();
    return newLearning;
  }

  // Idempotent insert keyed on (matchId, teamId, factorType, pattern). Used by
  // the player-name hallucination guard so that re-grading the same match never
  // duplicates identical "player_attribution" learning rows.
  async createAnalyticsLearningIfNew(
    learningData: InsertAnalyticsLearning,
  ): Promise<AnalyticsLearning | null> {
    const matchClauses = [
      eq(analyticsLearnings.factorType, learningData.factorType),
      eq(analyticsLearnings.pattern, learningData.pattern),
    ];
    matchClauses.push(
      learningData.matchId
        ? eq(analyticsLearnings.matchId, learningData.matchId)
        : isNull(analyticsLearnings.matchId),
    );
    matchClauses.push(
      learningData.teamId
        ? eq(analyticsLearnings.teamId, learningData.teamId)
        : isNull(analyticsLearnings.teamId),
    );
    const [existing] = await db
      .select()
      .from(analyticsLearnings)
      .where(and(...matchClauses))
      .limit(1);
    if (existing) return null;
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

  async getTeamMemoriesByName(teamName: string, league?: string): Promise<TeamPerformanceMemory[]> {
    const team = league
      ? await this.getTeamByNameAndLeague(teamName, league)
      : await this.getTeamByName(teamName);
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

  async getTeamValidationEvents(teamName: string, league?: string): Promise<MemoryValidationEvent[]> {
    const team = league
      ? await this.getTeamByNameAndLeague(teamName, league)
      : await this.getTeamByName(teamName);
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

  async getTeamGradedMatches(teamName: string, limit: number = 20, league?: string): Promise<any[]> {
    const team = league
      ? await this.getTeamByNameAndLeague(teamName, league)
      : await this.getTeamByName(teamName);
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

  async createPrizeClaim(claim: InsertPrizeClaim): Promise<PrizeClaim> {
    const [newClaim] = await db.insert(prizeClaims).values(claim).returning();
    return newClaim;
  }

  async getPrizeClaimByCompetitionId(competitionId: string): Promise<PrizeClaim | undefined> {
    const [claim] = await db.select().from(prizeClaims).where(eq(prizeClaims.competitionId, competitionId));
    return claim;
  }

  async getPrizeClaimsByUserId(userId: string): Promise<PrizeClaim[]> {
    return await db.select().from(prizeClaims).where(eq(prizeClaims.userId, userId)).orderBy(desc(prizeClaims.createdAt));
  }

  async getAllPrizeClaims(): Promise<PrizeClaim[]> {
    return await db.select().from(prizeClaims).orderBy(desc(prizeClaims.createdAt));
  }

  async updatePrizeClaimStatus(id: string, status: string, adminNote?: string): Promise<PrizeClaim> {
    const [updated] = await db
      .update(prizeClaims)
      .set({ status, adminNote: adminNote ?? null, updatedAt: new Date() })
      .where(eq(prizeClaims.id, id))
      .returning();
    return updated;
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
    // Don't show LIVE/SCHEDULED matches that started more than 48h ago (stale/stuck)
    const cutoff48h = new Date(now.getTime() - 48 * 60 * 60 * 1000);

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
          and(
            inArray(matches.status, ['LIVE', 'SCHEDULED']),
            gte(matches.startTime, cutoff48h)
          )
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

  async getSportChampions(): Promise<SportChampionRow[]> {
    const leagues = ['NBA', 'EPL', 'NFL', 'MLB', 'AFL'];
    const champions: SportChampionRow[] = [];

    for (const league of leagues) {
      const result = await db
        .select({
          userId: pointsLedger.userId,
          username: users.username,
          rank: users.rank,
          subscriptionStatus: users.subscriptionStatus,
          stars: sql<number>`SUM(${pointsLedger.delta})`.as("stars"),
        })
        .from(pointsLedger)
        .innerJoin(users, eq(pointsLedger.userId, users.id))
        .innerJoin(matches, eq(pointsLedger.matchId, matches.id))
        .where(eq(matches.league, league))
        .groupBy(pointsLedger.userId, users.username, users.rank, users.subscriptionStatus)
        .orderBy(desc(sql`SUM(${pointsLedger.delta})`))
        .limit(1);

      if (result.length > 0) {
        const row = result[0];
        champions.push({
          league,
          userId: row.userId,
          username: row.username,
          rank: row.rank, // use global profile rank, not sport-specific star count
          stars: row.stars,
          isPremium: row.subscriptionStatus !== 'free',
        });
      } else {
        champions.push({ league, userId: null, username: null, rank: null, stars: 0, isPremium: false });
      }
    }
    return champions;
  }

  async getLeaderboard(period: string, board: string, league?: string): Promise<any[]> {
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
      if (period === "all" && !league) {
        const result = await db
          .select({
            userId: users.id,
            username: users.username,
            email: users.email,
            rank: users.rank,
            stars: users.stars,
            currentWeeklyChampion: users.currentWeeklyChampion,
            currentMonthlyChampion: users.currentMonthlyChampion,
          })
          .from(users)
          .orderBy(desc(users.stars))
          .limit(100);
        
        // Recalculate ranks from lifetime stars to ensure consistency (same as other endpoints)
        return result.map(entry => ({
          ...entry,
          rank: calculateRank(entry.stars),
        }));
      } else {
        // Build conditions — date range + optional league filter via join to matches
        const conditions: SQL[] = [];
        if (dateFilter) {
          conditions.push(gte(pointsLedger.createdAt, dateFilter));
        }
        if (endDateFilter) {
          conditions.push(lte(pointsLedger.createdAt, endDateFilter));
        }
        if (league) {
          conditions.push(eq(matches.league, league));
        }

        let query = db
          .select({
            userId: pointsLedger.userId,
            username: users.username,
            email: users.email,
            rank: users.rank,
            stars: sql<number>`SUM(${pointsLedger.delta})`.as("stars"),
            currentWeeklyChampion: users.currentWeeklyChampion,
            currentMonthlyChampion: users.currentMonthlyChampion,
          })
          .from(pointsLedger)
          .innerJoin(users, eq(pointsLedger.userId, users.id))
          .$dynamic();

        if (league) {
          query = query.innerJoin(matches, eq(pointsLedger.matchId, matches.id));
        }

        const result = await query
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .groupBy(pointsLedger.userId, users.username, users.email, users.rank, users.currentWeeklyChampion, users.currentMonthlyChampion)
          .orderBy(desc(sql`SUM(${pointsLedger.delta})`))
          .limit(100);

        return result.map(entry => ({
          ...entry,
          rank: calculateRank(entry.stars ?? 0),
        }));
      }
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
          currentWeeklyChampion: users.currentWeeklyChampion,
          currentMonthlyChampion: users.currentMonthlyChampion,
        })
        .from(picks)
        .innerJoin(users, eq(picks.userId, users.id))
        .innerJoin(grading, eq(picks.matchId, grading.matchId))
        .$dynamic();

      if (conditions.length > 0) {
        query = query.where(and(...conditions));
      }

      const result = await query
        .groupBy(picks.userId, users.username, users.email, users.rank, users.currentWeeklyChampion, users.currentMonthlyChampion)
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
            stars: users.stars,
            streak: users.bestStreak,
            currentWeeklyChampion: users.currentWeeklyChampion,
            currentMonthlyChampion: users.currentMonthlyChampion,
          })
          .from(users)
          .orderBy(desc(users.bestStreak))
          .limit(100);
        
        // Recalculate ranks from lifetime stars to ensure consistency
        return result.map(entry => ({
          ...entry,
          rank: calculateRank(entry.stars),
        }));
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
          stars: users.stars,
          followers: sql<number>`COUNT(*)`.as("followers"),
          currentWeeklyChampion: users.currentWeeklyChampion,
          currentMonthlyChampion: users.currentMonthlyChampion,
        })
        .from(follows)
        .innerJoin(users, eq(follows.followeeId, users.id))
        .groupBy(follows.followeeId, users.username, users.email, users.rank, users.stars, users.currentWeeklyChampion, users.currentMonthlyChampion)
        .orderBy(desc(sql`COUNT(*)`))
        .limit(100);
      
      // Recalculate ranks from lifetime stars to ensure consistency
      return result.map(entry => ({
        ...entry,
        rank: calculateRank(entry.stars),
      }));
    }

    return [];
  }

  async getActiveUsers(days: number = 7): Promise<any[]> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - days);

    const result = await db
      .select({
        userId: picks.userId,
        username: users.username,
        email: users.email,
        rank: users.rank,
        stars: users.stars,
        activityCount: sql<number>`COUNT(*)`.as("activity_count"),
        lastActive: sql<Date>`MAX(${picks.createdAt})`.as("last_active"),
        subscriptionStatus: users.subscriptionStatus,
        currentWeeklyChampion: users.currentWeeklyChampion,
        currentMonthlyChampion: users.currentMonthlyChampion,
      })
      .from(picks)
      .innerJoin(users, eq(picks.userId, users.id))
      .where(gte(picks.createdAt, cutoffDate))
      .groupBy(picks.userId, users.username, users.email, users.rank, users.stars, users.subscriptionStatus, users.currentWeeklyChampion, users.currentMonthlyChampion)
      .orderBy(desc(sql`COUNT(*)`))
      .limit(100);

    return result.map(entry => ({
      ...entry,
      rank: calculateRank(entry.stars),
      isPremium: entry.subscriptionStatus !== 'free',
    }));
  }

  async getUserLeaderboardPosition(userId: string, period: string, board: string): Promise<{
    position: number | null;
    stars: number;
    gapToFirst: number;
    topUserStars: number;
    totalUsers: number;
  } | null> {
    try {
      const user = await this.getUser(userId);
      if (!user) {
        return null;
      }

      // For stars board only
      if (board === "stars") {
        // ALL-TIME: Use cumulative stars column
        if (period === "all") {
          const userStars = user.stars || 0;

          // Get top user's stars
          const topUserResult = await db
            .select({ topStars: sql<number>`max(${users.stars})` })
            .from(users);
          
          const topUserStars = topUserResult[0]?.topStars || 0;

          // Count total users with stars > 0
          const totalUsersResult = await db
            .select({ count: sql<number>`count(*)` })
            .from(users)
            .where(gt(users.stars, 0));
          
          const totalUsers = totalUsersResult[0]?.count || 0;

          // If user has 0 stars, return null position but include context
          if (userStars === 0) {
            return {
              position: null,
              stars: 0,
              gapToFirst: topUserStars,
              topUserStars,
              totalUsers,
            };
          }

          // Count users with more stars than current user
          const usersAhead = await db
            .select({ count: sql<number>`count(*)` })
            .from(users)
            .where(gt(users.stars, userStars));
          
          const position = (usersAhead[0]?.count || 0) + 1;

          return {
            position,
            stars: userStars,
            gapToFirst: topUserStars - userStars,
            topUserStars,
            totalUsers,
          };
        }

        // WEEKLY/MONTHLY/DAILY: Calculate from pointsLedger
        let dateFilter: Date | undefined;
        let endDateFilter: Date | undefined;

        if (period === "daily") {
          const now = new Date();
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
          
          dateFilter = this.getETMidnightUTC(year, month, day);
        } else if (period === "weekly") {
          const { start } = this.getCurrentWeekBoundaries();
          dateFilter = start;
        } else if (period === "monthly") {
          const { start, end } = this.getCurrentMonthBoundaries();
          dateFilter = start;
          endDateFilter = end;
        }

        // Build date filter conditions
        const conditions = [];
        if (dateFilter) {
          conditions.push(gte(pointsLedger.createdAt, dateFilter));
        }
        if (endDateFilter) {
          conditions.push(lte(pointsLedger.createdAt, endDateFilter));
        }

        // Sum points for all users in this period
        const periodLeaderboard = await db
          .select({
            userId: pointsLedger.userId,
            totalPoints: sql<number>`CAST(COALESCE(SUM(${pointsLedger.delta}), 0) AS INTEGER)`,
          })
          .from(pointsLedger)
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .groupBy(pointsLedger.userId)
          .orderBy(desc(sql`SUM(${pointsLedger.delta})`));

        console.log(`📊 Period ${period} leaderboard size: ${periodLeaderboard.length} users`);

        // Find user's position in this period
        const userIndex = periodLeaderboard.findIndex(p => p.userId === userId);

        if (userIndex < 0) {
          // User has no points in this period
          console.log(`⚠️ User ${userId} has no points in ${period} period`);
          const topUserStars = periodLeaderboard.length > 0 ? periodLeaderboard[0].totalPoints : 0;
          return {
            position: null,
            stars: 0,
            gapToFirst: topUserStars,
            topUserStars,
            totalUsers: periodLeaderboard.length,
          };
        }

        const position = userIndex + 1;
        const userStars = periodLeaderboard[userIndex].totalPoints;
        const topUserStars = periodLeaderboard[0].totalPoints;

        console.log(`✅ Returning ${period} position: ${position}, stars: ${userStars}`);

        return {
          position,
          stars: userStars,
          gapToFirst: topUserStars - userStars,
          topUserStars,
          totalUsers: periodLeaderboard.length,
        };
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
        usedTripleThreat: picks.usedTripleThreat,
        usedStreakProtection: picks.usedStreakProtection,
        usedSecondChance: picks.usedSecondChance,
        usedInsightPeek: picks.usedInsightPeek,
        usedConsensusPeek: picks.usedConsensusPeek,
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

        // Flat scoring: correct = +1★, wrong = 0★ for both AGREE and DISAGREE
        let starsDelta: number | null = null;
        if (wasCorrect !== null) {
          starsDelta = wasCorrect ? 1 : 0;
        }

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
          starsDelta,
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
      // Delete follows
      await tx.delete(follows).where(or(eq(follows.followerId, userId), eq(follows.followeeId, userId)));
      // Delete user achievements
      await tx.delete(userAchievements).where(eq(userAchievements.userId, userId));
      // Delete points ledger
      await tx.delete(pointsLedger).where(eq(pointsLedger.userId, userId));
      // Delete period multipliers
      await tx.delete(userPeriodMultipliers).where(eq(userPeriodMultipliers.userId, userId));
      // Delete picks
      await tx.delete(picks).where(eq(picks.userId, userId));
      // Delete seen predictions
      await tx.delete(userSeenPredictions).where(eq(userSeenPredictions.userId, userId));
      // Delete daily challenge progress
      await tx.delete(userDailyChallengeProgress).where(eq(userDailyChallengeProgress.userId, userId));
      // Delete messages
      await tx.delete(messages).where(eq(messages.userId, userId));
      // Delete thread participants
      await tx.delete(threadParticipants).where(eq(threadParticipants.userId, userId));
      // Delete password reset tokens
      await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
      // Delete prize claims
      await tx.delete(prizeClaims).where(eq(prizeClaims.userId, userId));
      // Delete arcade scores
      await tx.delete(arcadeScores).where(eq(arcadeScores.userId, userId));
      // Delete arcade room entries for this user
      await tx.delete(arcadeRoomEntries).where(eq(arcadeRoomEntries.userId, userId));
      // Delete arcade rooms created by this user (and their entries)
      const userRooms = await tx.select({ id: arcadeRooms.id }).from(arcadeRooms).where(eq(arcadeRooms.creatorId, userId));
      if (userRooms.length > 0) {
        const roomIds = userRooms.map((r: { id: string }) => r.id);
        await tx.delete(arcadeRoomEntries).where(inArray(arcadeRoomEntries.roomId, roomIds));
        await tx.delete(arcadeRooms).where(eq(arcadeRooms.creatorId, userId));
      }
      // Delete role invite codes assigned to or created by this user
      await tx.delete(roleInviteCodes).where(
        or(eq(roleInviteCodes.assignedToUserId, userId), eq(roleInviteCodes.createdBy, userId))
      );
      // Finally, delete the user record
      await tx.delete(users).where(eq(users.id, userId));
    });
  }
  
  async getAdminStats(): Promise<{ 
    totalUsers: number; 
    activeSubscriptions: number; 
    bannedUsers: number; 
    picksToday: number; 
    picksTotalGraded: number;
    newUsersToday: number;
    newUsersThisWeek: number;
    newUsersThisMonth: number;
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

    // New users today
    const [newTodayResult] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(users)
      .where(gte(users.createdAt, todayStart));
    const newUsersToday = newTodayResult?.count || 0;

    // New users this week (last 7 days)
    const weekStart = new Date();
    weekStart.setUTCDate(weekStart.getUTCDate() - 7);
    weekStart.setUTCHours(0, 0, 0, 0);
    const [newWeekResult] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(users)
      .where(gte(users.createdAt, weekStart));
    const newUsersThisWeek = newWeekResult?.count || 0;

    // New users this month (last 30 days)
    const monthStart = new Date();
    monthStart.setUTCDate(monthStart.getUTCDate() - 30);
    monthStart.setUTCHours(0, 0, 0, 0);
    const [newMonthResult] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(users)
      .where(gte(users.createdAt, monthStart));
    const newUsersThisMonth = newMonthResult?.count || 0;
    
    return {
      totalUsers,
      activeSubscriptions,
      bannedUsers,
      picksToday,
      picksTotalGraded,
      newUsersToday,
      newUsersThisWeek,
      newUsersThisMonth,
    };
  }

  async recordAppInstall(type: string): Promise<void> {
    await db.insert(appInstallPings).values({ type });
  }

  async getAppInstallStats(): Promise<{ pwa: number; android: number; total: number }> {
    const [pwaResult] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(appInstallPings)
      .where(sql`${appInstallPings.type} = 'pwa'`);
    const [androidResult] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(appInstallPings)
      .where(sql`${appInstallPings.type} = 'android'`);
    const pwa = Number(pwaResult?.count || 0);
    const android = Number(androidResult?.count || 0);
    return { pwa, android, total: pwa + android };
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
  ): Promise<UserDailyChallengeProgress | undefined> {
    const challengeDate = new Date();
    challengeDate.setUTCHours(0, 0, 0, 0);
    
    const completedAt = isCompleted ? new Date() : null;
    const challenge = await db.select().from(dailyChallenges).where(eq(dailyChallenges.id, challengeId)).limit(1);
    const bonusStarsAwarded = isCompleted && challenge.length > 0 ? challenge[0].bonusStars : 0;
    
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
    
    return updated;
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
    const weeklyPowerUps: PowerUpType[] = ['DOUBLE_DOWN', 'SAFETY_NET', 'ORACLE_MODE'];
    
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

  async resetMonthlyPowerUps(userId: string, monthStart: Date): Promise<void> {
    const monthlyPowerUps: PowerUpType[] = ['PERFECT_WEEK'];
    
    for (const powerUpType of monthlyPowerUps) {
      const limits = POWER_UP_LIMITS[powerUpType];
      
      await db
        .insert(userPowerUps)
        .values({
          userId,
          powerUpType,
          weekStartDate: monthStart,
          usedCount: 0,
          maxCount: limits.monthly,
        })
        .onConflictDoUpdate({
          target: [userPowerUps.userId, userPowerUps.powerUpType, userPowerUps.weekStartDate],
          set: {
            usedCount: 0,
            maxCount: limits.monthly,
            updatedAt: new Date(),
          },
        });
    }
  }

  async getPowerUpActivation(pickId: string): Promise<PowerUpActivation | undefined> {
    const [activation] = await db
      .select()
      .from(powerUpActivations)
      .where(eq(powerUpActivations.pickId, pickId));
    return activation;
  }

  async getUtilityTier(
    userId: string,
    period: 'weekly' | 'monthly' = 'weekly'
  ): Promise<'assist' | 'standard' | 'leader' | 'baseline'> {
    const leaderboard = await this.getLeaderboard(period, 'stars');
    const total = leaderboard.length;
    
    if (total < 10) return 'baseline';
    
    const userPosition = leaderboard.findIndex(entry => entry.userId === userId);
    
    if (userPosition === -1) return 'baseline';
    
    const position = userPosition + 1;
    const pct = (position / total) * 100;
    
    if (pct > 50) return 'assist';
    if (pct > 10) return 'standard';
    return 'leader';
  }

  async getDailyAllowances(userId: string): Promise<{
    tier: 'assist' | 'standard' | 'leader' | 'baseline';
    bonusInsightPeeks: number;
    bonusConsensusPeeks: number;
    bonusSecondChances: number;
  }> {
    const tier = await this.getUtilityTier(userId, 'weekly');

    // Assist Mode (bottom 50%): Extra daily allowances to help climb
    if (tier === 'assist') {
      return {
        tier,
        bonusInsightPeeks: 2,
        bonusConsensusPeeks: 2,
        bonusSecondChances: 1,
      };
    }

    // Standard (middle 40%): Standard daily allowances
    if (tier === 'standard') {
      return {
        tier,
        bonusInsightPeeks: 1,
        bonusConsensusPeeks: 1,
        bonusSecondChances: 0,
      };
    }

    // Leader Mode (top 10%): No bonuses, proving themselves
    // Baseline: Not enough activity to establish tier
    return {
      tier,
      bonusInsightPeeks: 0,
      bonusConsensusPeeks: 0,
      bonusSecondChances: 0,
    };
  }

  /**
   * Check if user has completed today's bounty (single daily bounty system)
   * Uses lightweight check against ET date key
   */
  async hasCompletedTodaysBounty(userId: string): Promise<boolean> {
    const { DateTime } = await import('luxon');
    const todayETKey = DateTime.now().setZone('America/New_York').toISODate();
    
    const [user] = await db
      .select({ lastBountyDateKey: users.lastBountyDateKey })
      .from(users)
      .where(eq(users.id, userId));
    
    return user?.lastBountyDateKey === todayETKey;
  }

  /**
   * Complete today's daily bounty and grant reward
   * Uses atomic UPDATE with ET date key to prevent all race conditions
   * NULL-safe: first-time users pass the conditional automatically
   */
  async completeDailyBounty(userId: string): Promise<{
    success: boolean;
    reward?: { stars: number };
    message?: string;
  }> {
    const { DateTime } = await import('luxon');
    const { sql: sqlTemplate } = await import('drizzle-orm');
    const { rollBountyStars } = await import('./bounty-rewards');

    const todayETKey = DateTime.now().setZone('America/New_York').toISODate()!;
    const stars = rollBountyStars();

    // Atomic: mark bounty complete and credit stars in one shot
    const [updatedUser] = await db
      .update(users)
      .set({
        lastBountyCompletionDate: new Date(),
        lastBountyDateKey: todayETKey,
        stars: sqlTemplate`${users.stars} + ${stars}`,
      })
      .where(
        sqlTemplate`${users.id} = ${userId} AND (${users.lastBountyDateKey} IS DISTINCT FROM ${todayETKey})`
      )
      .returning();

    if (!updatedUser) {
      return { success: false, message: "You've already completed today's bounty. Come back tomorrow!" };
    }

    // Record in ledger for transparency
    await db.insert(pointsLedger).values({
      userId,
      matchId: null,
      delta: stars,
      reason: 'DAILY_BOUNTY',
      metadata: { stars },
    });

    return { success: true, reward: { stars } };
  }

  async getPowerUpInventory(userId: string, powerUpType?: string): Promise<PowerUpInventory[]> {
    if (powerUpType) {
      return await db
        .select()
        .from(powerUpInventory)
        .where(
          and(
            eq(powerUpInventory.userId, userId),
            eq(powerUpInventory.powerUpType, powerUpType)
          )
        );
    }
    
    return await db
      .select()
      .from(powerUpInventory)
      .where(eq(powerUpInventory.userId, userId));
  }

  async grantPowerUp(userId: string, powerUpType: string, quantity: number = 1): Promise<void> {
    await db
      .insert(powerUpInventory)
      .values({
        userId,
        powerUpType,
        quantity,
      })
      .onConflictDoUpdate({
        target: [powerUpInventory.userId, powerUpInventory.powerUpType],
        set: {
          quantity: sql`${powerUpInventory.quantity} + ${quantity}`,
          updatedAt: new Date(),
        },
      });
  }

  async consumePowerUpFromInventory(userId: string, powerUpType: string, quantity: number = 1): Promise<boolean> {
    const existing = await db
      .select()
      .from(powerUpInventory)
      .where(
        and(
          eq(powerUpInventory.userId, userId),
          eq(powerUpInventory.powerUpType, powerUpType)
        )
      )
      .limit(1);

    if (existing.length === 0 || existing[0].quantity < quantity) {
      return false;
    }

    await db
      .update(powerUpInventory)
      .set({
        quantity: sql`${powerUpInventory.quantity} - ${quantity}`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(powerUpInventory.userId, userId),
          eq(powerUpInventory.powerUpType, powerUpType)
        )
      );

    return true;
  }

  async saveUtilityTier(userId: string, weekStart: Date): Promise<void> {
    const tier = await this.getUtilityTier(userId, 'weekly');
    const leaderboard = await this.getLeaderboard('weekly', 'stars');
    const userPosition = leaderboard.findIndex(entry => entry.userId === userId);
    
    await db
      .insert(userUtilityTiers)
      .values({
        userId,
        weekStartDate: weekStart,
        tier,
        leaderboardPosition: userPosition !== -1 ? userPosition + 1 : null,
        leaderboardTotal: leaderboard.length,
      })
      .onConflictDoUpdate({
        target: [userUtilityTiers.userId, userUtilityTiers.weekStartDate],
        set: {
          tier,
          leaderboardPosition: userPosition !== -1 ? userPosition + 1 : null,
          leaderboardTotal: leaderboard.length,
          calculatedAt: new Date(),
        },
      });
  }

  async initializeNewUserPowerUps(userId: string): Promise<void> {
    await this.grantPowerUp(userId, 'second_chance', 2);
    await this.grantPowerUp(userId, 'insight_peek', 3);
    await this.grantPowerUp(userId, 'consensus_peek', 2);
  }

  async createSocialPost(data: { authorId: string | null, username: string, content: string, parentId?: string | null, matchId?: string | null, isAnonymous: boolean, postAsRole?: string | null }): Promise<SocialPost> {
    // If isAnonymous is true, force username to "Anonymous" regardless of what was passed
    const finalUsername = data.isAnonymous ? "Anonymous" : data.username;
    
    const [post] = await db
      .insert(socialPosts)
      .values({
        authorId: data.authorId,
        username: finalUsername,
        content: data.content,
        parentId: data.parentId || null,
        matchId: data.matchId || null,
        isAnonymous: data.isAnonymous,
        postAsRole: data.postAsRole || null,
      })
      .returning();
    return post;
  }
  
  async getMatchComments(matchId: string, options?: { limit?: number, offset?: number }): Promise<SocialPost[]> {
    const limit = options?.limit || 50;
    const offset = options?.offset || 0;
    
    const comments = await db
      .select()
      .from(socialPosts)
      .where(and(
        eq(socialPosts.matchId, matchId),
        isNull(socialPosts.parentId) // Only top-level comments
      ))
      .orderBy(desc(socialPosts.createdAt))
      .limit(limit)
      .offset(offset);
    
    // Map deleted comments to show placeholder content
    return comments.map(comment => {
      if (comment.deletedAt) {
        return {
          ...comment,
          content: '[deleted]',
          upvotes: 0,
          downvotes: 0,
        };
      }
      return comment;
    });
  }

  async getSocialPosts(options: { limit?: number, offset?: number, parentId?: string | null, sort?: 'newest' | 'oldest' | 'most_liked' }): Promise<SocialPost[]> {
    const { limit = 50, offset = 0, parentId, sort = 'newest' } = options;
    
    const parentCondition = parentId === undefined
      ? isNull(socialPosts.parentId)
      : parentId === null
      ? isNull(socialPosts.parentId)
      : eq(socialPosts.parentId, parentId);
    
    // Exclude match-specific comments from general social feed (matchId must be null)
    const noMatchCondition = isNull(socialPosts.matchId);
    
    // For most_liked, filter by today only when viewing main feed (parentId is null)
    let whereCondition = and(parentCondition, noMatchCondition)!;
    if (sort === 'most_liked' && (parentId === null || parentId === undefined)) {
      const todayStart = new Date(new Date().setHours(0, 0, 0, 0));
      whereCondition = and(parentCondition, noMatchCondition, gte(socialPosts.createdAt, todayStart))!;
    }
    
    // Determine sort order
    let orderByClause;
    if (sort === 'oldest') {
      orderByClause = asc(socialPosts.createdAt);
    } else if (sort === 'most_liked') {
      orderByClause = [desc(socialPosts.upvotes), desc(socialPosts.createdAt)];
    } else {
      // Default to 'newest'
      orderByClause = desc(socialPosts.createdAt);
    }
    
    const posts = await db
      .select()
      .from(socialPosts)
      .where(whereCondition)
      .orderBy(...(Array.isArray(orderByClause) ? orderByClause : [orderByClause]))
      .limit(limit)
      .offset(offset);
    
    // Map deleted posts to show placeholder content
    return posts.map(post => {
      if (post.deletedAt) {
        return {
          ...post,
          content: '[deleted]',
          upvotes: 0,
          downvotes: 0,
        };
      }
      return post;
    });
  }

  async getSocialPostReplies(postId: string): Promise<SocialPost[]> {
    const replies = await db
      .select()
      .from(socialPosts)
      .where(eq(socialPosts.parentId, postId))
      .orderBy(desc(socialPosts.createdAt));
    
    // Map deleted replies to show placeholder content
    return replies.map(reply => {
      if (reply.deletedAt) {
        return {
          ...reply,
          content: '[deleted]',
          upvotes: 0,
          downvotes: 0,
        };
      }
      return reply;
    });
  }

  async voteSocialPost(data: { postId: string, userId: string | null, sessionId: string | null, voteType: 'up' | 'down' }): Promise<void> {
    const { postId, userId, sessionId, voteType } = data;
    
    await db.transaction(async (tx) => {
      const existingVote = userId
        ? await tx
            .select()
            .from(socialPostVotes)
            .where(
              and(
                eq(socialPostVotes.postId, postId),
                eq(socialPostVotes.userId, userId)
              )
            )
            .limit(1)
        : sessionId
        ? await tx
            .select()
            .from(socialPostVotes)
            .where(
              and(
                eq(socialPostVotes.postId, postId),
                eq(socialPostVotes.sessionId, sessionId)
              )
            )
            .limit(1)
        : [];

      const oldVoteType = existingVote.length > 0 ? existingVote[0].voteType : null;

      if (existingVote.length > 0) {
        await tx
          .update(socialPostVotes)
          .set({ voteType })
          .where(eq(socialPostVotes.id, existingVote[0].id));
      } else {
        await tx
          .insert(socialPostVotes)
          .values({
            postId,
            userId: userId || null,
            sessionId: sessionId || null,
            voteType,
          });
      }

      if (oldVoteType === 'up' && voteType === 'down') {
        await tx
          .update(socialPosts)
          .set({
            upvotes: sql`${socialPosts.upvotes} - 1`,
            downvotes: sql`${socialPosts.downvotes} + 1`,
          })
          .where(eq(socialPosts.id, postId));
      } else if (oldVoteType === 'down' && voteType === 'up') {
        await tx
          .update(socialPosts)
          .set({
            upvotes: sql`${socialPosts.upvotes} + 1`,
            downvotes: sql`${socialPosts.downvotes} - 1`,
          })
          .where(eq(socialPosts.id, postId));
      } else if (oldVoteType === null && voteType === 'up') {
        await tx
          .update(socialPosts)
          .set({
            upvotes: sql`${socialPosts.upvotes} + 1`,
          })
          .where(eq(socialPosts.id, postId));
      } else if (oldVoteType === null && voteType === 'down') {
        await tx
          .update(socialPosts)
          .set({
            downvotes: sql`${socialPosts.downvotes} + 1`,
          })
          .where(eq(socialPosts.id, postId));
      }
    });
  }

  async getUserVote(postId: string, userId: string | null, sessionId: string | null): Promise<'up' | 'down' | null> {
    let vote;
    
    if (userId) {
      [vote] = await db
        .select()
        .from(socialPostVotes)
        .where(
          and(
            eq(socialPostVotes.postId, postId),
            eq(socialPostVotes.userId, userId)
          )
        )
        .limit(1);
    } else if (sessionId) {
      [vote] = await db
        .select()
        .from(socialPostVotes)
        .where(
          and(
            eq(socialPostVotes.postId, postId),
            eq(socialPostVotes.sessionId, sessionId)
          )
        )
        .limit(1);
    }
    
    return vote ? (vote.voteType as 'up' | 'down') : null;
  }

  async deleteSocialPost(postId: string, adminId: string, reason?: string): Promise<void> {
    await db
      .update(socialPosts)
      .set({
        deletedAt: new Date(),
        deletedBy: adminId,
        deletionReason: reason || null,
      })
      .where(eq(socialPosts.id, postId));
  }

  // Moderator Tips
  async createModeratorTip(tip: InsertModeratorTip): Promise<ModeratorTip> {
    const [created] = await db.insert(moderatorTips).values(tip).returning();
    return created;
  }

  async getModeratorTips(options?: { status?: string; limit?: number; offset?: number }): Promise<ModeratorTip[]> {
    const { status, limit = 50, offset = 0 } = options || {};
    
    let query = db.select().from(moderatorTips);
    
    if (status) {
      query = query.where(eq(moderatorTips.status, status)) as typeof query;
    }
    
    return await query.orderBy(desc(moderatorTips.createdAt)).limit(limit).offset(offset);
  }

  async getModeratorTipById(id: string): Promise<ModeratorTip | undefined> {
    const [tip] = await db.select().from(moderatorTips).where(eq(moderatorTips.id, id));
    return tip;
  }

  async updateModeratorTip(id: string, data: Partial<ModeratorTip>): Promise<ModeratorTip | undefined> {
    const [updated] = await db.update(moderatorTips).set(data).where(eq(moderatorTips.id, id)).returning();
    return updated;
  }

  async gradeModeratorTip(id: string, status: 'won' | 'lost' | 'push' | 'void', gradedBy: string): Promise<ModeratorTip | undefined> {
    const tip = await this.getModeratorTipById(id);
    if (!tip) return undefined;
    
    // Calculate profit/loss based on American odds
    let profitLoss = 0;
    const stake = tip.stake;
    const odds = tip.odds;
    
    if (status === 'won') {
      // For positive odds: profit = stake * (odds / 100)
      // For negative odds: profit = stake * (100 / Math.abs(odds))
      profitLoss = odds > 0 
        ? stake * (odds / 100) 
        : stake * (100 / Math.abs(odds));
    } else if (status === 'lost') {
      profitLoss = -stake;
    }
    // push and void = 0 profit/loss
    
    const [updated] = await db
      .update(moderatorTips)
      .set({ 
        status, 
        profitLoss, 
        gradedAt: new Date(), 
        gradedBy 
      })
      .where(eq(moderatorTips.id, id))
      .returning();
    
    return updated;
  }

  async getModeratorTipStats(): Promise<{ totalTips: number; won: number; lost: number; push: number; pending: number; winRate: number; unitsProfitLoss: number }> {
    const allTips = await db.select().from(moderatorTips);
    
    const stats = {
      totalTips: allTips.length,
      won: 0,
      lost: 0,
      push: 0,
      pending: 0,
      winRate: 0,
      unitsProfitLoss: 0,
    };
    
    for (const tip of allTips) {
      if (tip.status === 'won') stats.won++;
      else if (tip.status === 'lost') stats.lost++;
      else if (tip.status === 'push') stats.push++;
      else if (tip.status === 'pending') stats.pending++;
      
      if (tip.profitLoss) {
        stats.unitsProfitLoss += tip.profitLoss;
      }
    }
    
    const graded = stats.won + stats.lost;
    stats.winRate = graded > 0 ? (stats.won / graded) * 100 : 0;
    
    return stats;
  }

  async deleteModeratorTip(id: string): Promise<void> {
    await db.delete(moderatorTips).where(eq(moderatorTips.id, id));
  }

  // Historical Matches (football.json)
  async upsertHistoricalMatch(match: InsertHistoricalMatch): Promise<HistoricalMatch> {
    const [result] = await db
      .insert(historicalMatches)
      .values(match)
      .onConflictDoUpdate({
        target: [historicalMatches.season, historicalMatches.matchDate, historicalMatches.homeTeam, historicalMatches.awayTeam],
        set: {
          homeScore: match.homeScore,
          awayScore: match.awayScore,
          homeScoreHT: match.homeScoreHT,
          awayScoreHT: match.awayScoreHT,
          round: match.round,
        },
      })
      .returning();
    return result;
  }

  async getHistoricalHeadToHead(team1: string, team2: string, limit: number = 10): Promise<HistoricalMatch[]> {
    const team1Lower = team1.toLowerCase();
    const team2Lower = team2.toLowerCase();
    
    return await db
      .select()
      .from(historicalMatches)
      .where(
        or(
          and(
            sql`lower(${historicalMatches.homeTeam}) LIKE ${'%' + team1Lower + '%'}`,
            sql`lower(${historicalMatches.awayTeam}) LIKE ${'%' + team2Lower + '%'}`
          ),
          and(
            sql`lower(${historicalMatches.homeTeam}) LIKE ${'%' + team2Lower + '%'}`,
            sql`lower(${historicalMatches.awayTeam}) LIKE ${'%' + team1Lower + '%'}`
          )
        )
      )
      .orderBy(desc(historicalMatches.matchDate))
      .limit(limit);
  }

  async getTeamHistoricalMatches(teamName: string, limit: number = 10): Promise<HistoricalMatch[]> {
    const teamLower = teamName.toLowerCase();
    
    return await db
      .select()
      .from(historicalMatches)
      .where(
        or(
          sql`lower(${historicalMatches.homeTeam}) LIKE ${'%' + teamLower + '%'}`,
          sql`lower(${historicalMatches.awayTeam}) LIKE ${'%' + teamLower + '%'}`
        )
      )
      .orderBy(desc(historicalMatches.matchDate))
      .limit(limit);
  }

  async getHistoricalMatchCount(): Promise<number> {
    const [result] = await db.select({ count: sql<number>`count(*)` }).from(historicalMatches);
    return Number(result?.count || 0);
  }

  // Referral System
  generateReferralCode(): string {
    // Generate a 6-char alphanumeric code (uppercase, no ambiguous chars like O/0, I/1)
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  async getUserByReferralCode(code: string): Promise<User | undefined> {
    const normalizedCode = code.toUpperCase().trim();
    const [user] = await db.select().from(users).where(eq(users.referralCode, normalizedCode));
    return user;
  }

  async createReferral(referral: InsertReferral): Promise<Referral> {
    const [result] = await db.insert(referrals).values(referral).returning();
    return result;
  }

  async getReferralByReferredUserId(userId: string): Promise<Referral | undefined> {
    const [result] = await db.select().from(referrals).where(eq(referrals.referredUserId, userId));
    return result;
  }

  async getReferralsByReferrerId(referrerId: string): Promise<Referral[]> {
    return await db
      .select()
      .from(referrals)
      .where(eq(referrals.referrerId, referrerId))
      .orderBy(desc(referrals.createdAt));
  }

  async updateReferral(id: string, data: Partial<Referral>): Promise<Referral | undefined> {
    const [result] = await db.update(referrals).set(data).where(eq(referrals.id, id)).returning();
    return result;
  }

  async getReferrerMonthlyCompletedCount(referrerId: string): Promise<number> {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const [result] = await db
      .select({ count: sql<number>`count(*)` })
      .from(referrals)
      .where(
        and(
          eq(referrals.referrerId, referrerId),
          eq(referrals.status, 'completed'),
          gte(referrals.completedAt, monthStart)
        )
      );
    return Number(result?.count || 0);
  }

  async getSignupsFromIP(ipAddress: string, hoursAgo: number): Promise<number> {
    const cutoff = new Date(Date.now() - hoursAgo * 60 * 60 * 1000);
    const [result] = await db
      .select({ count: sql<number>`count(*)` })
      .from(referrals)
      .where(
        and(
          eq(referrals.ipAddress, ipAddress),
          gte(referrals.createdAt, cutoff)
        )
      );
    return Number(result?.count || 0);
  }

  async createReferralFlag(flag: InsertReferralFlag): Promise<ReferralFlag> {
    const [result] = await db.insert(referralFlags).values(flag).returning();
    return result;
  }

  async getReferralFlags(options?: { isResolved?: boolean; limit?: number }): Promise<ReferralFlag[]> {
    let query = db.select().from(referralFlags);
    
    if (options?.isResolved !== undefined) {
      query = query.where(eq(referralFlags.isResolved, options.isResolved)) as any;
    }
    
    query = query.orderBy(desc(referralFlags.createdAt)) as any;
    
    if (options?.limit) {
      query = query.limit(options.limit) as any;
    }
    
    return await query;
  }

  async updateReferralFlag(id: string, data: Partial<ReferralFlag>): Promise<ReferralFlag | undefined> {
    const [result] = await db.update(referralFlags).set(data).where(eq(referralFlags.id, id)).returning();
    return result;
  }

  async getReferralStats(userId: string): Promise<{ pending: number; completed: number; total: number }> {
    const myReferrals = await db
      .select()
      .from(referrals)
      .where(eq(referrals.referrerId, userId));
    
    const pending = myReferrals.filter(r => r.status === 'pending').length;
    const completed = myReferrals.filter(r => r.status === 'completed').length;
    
    return { pending, completed, total: myReferrals.length };
  }

  async backfillReferralCodes(): Promise<number> {
    // Find users without referral codes
    const usersWithoutCodes = await db
      .select({ id: users.id })
      .from(users)
      .where(isNull(users.referralCode));
    
    let updated = 0;
    for (const user of usersWithoutCodes) {
      // Generate unique code with retry
      let code: string;
      let attempts = 0;
      do {
        code = this.generateReferralCode();
        const existing = await this.getUserByReferralCode(code);
        if (!existing) break;
        attempts++;
      } while (attempts < 10);
      
      if (attempts < 10) {
        await db.update(users).set({ referralCode: code }).where(eq(users.id, user.id));
        updated++;
      }
    }
    
    return updated;
  }

  async tryCompleteReferral(referralId: string, referrerId: string): Promise<{ completed: boolean; reason?: string }> {
    // Use a database transaction with FOR UPDATE lock to ensure atomicity and serialization
    return await db.transaction(async (tx) => {
      // Lock the referrer row to serialize concurrent completion attempts
      // This prevents multiple concurrent transactions from overshooting the monthly limit
      const referrerResult = await tx
        .select({ id: users.id, stars: users.stars })
        .from(users)
        .where(eq(users.id, referrerId))
        .for('update');
      
      const referrer = referrerResult[0];
      
      if (!referrer) {
        // Referrer doesn't exist - reject the referral
        await tx.update(referrals)
          .set({
            status: 'rejected',
            rejectionReason: 'referrer_not_found',
          })
          .where(eq(referrals.id, referralId));
        return { completed: false, reason: 'referrer_not_found' };
      }
      
      // Check monthly limit inside transaction (with lock held)
      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const [monthlyResult] = await tx
        .select({ count: sql<number>`count(*)` })
        .from(referrals)
        .where(
          and(
            eq(referrals.referrerId, referrerId),
            eq(referrals.status, 'completed'),
            gte(referrals.completedAt, monthStart)
          )
        );
      const monthlyCount = Number(monthlyResult?.count || 0);
      
      if (monthlyCount >= 10) {
        // Reject due to monthly limit (lock still held)
        await tx.update(referrals)
          .set({
            status: 'rejected',
            rejectionReason: 'referrer_monthly_limit_reached',
          })
          .where(
            and(
              eq(referrals.id, referralId),
              eq(referrals.status, 'pending')
            )
          );
        return { completed: false, reason: 'monthly_limit' };
      }

      // Atomic update: Only set completed if still pending AND bonus not awarded
      const updateResult = await tx.update(referrals)
        .set({
          status: 'completed',
          completedAt: new Date(),
          referrerBonusAwarded: true,
          referrerBonusAt: new Date(),
        })
        .where(
          and(
            eq(referrals.id, referralId),
            eq(referrals.status, 'pending'),
            eq(referrals.referrerBonusAwarded, false)
          )
        )
        .returning({ id: referrals.id });

      if (updateResult.length === 0) {
        // No rows updated - already completed or rejected
        return { completed: false, reason: 'already_completed' };
      }

      // Award star to referrer inside same transaction (referrer is already validated)
      await tx.update(users)
        .set({ stars: (referrer.stars || 0) + 1 })
        .where(eq(users.id, referrerId));

      return { completed: true };
    });
  }

  // Community Board implementations
  async createCommunityPost(data: { authorId: string | null; content: string; isAnonymous: boolean; postAsRole?: string | null; category?: string }): Promise<CommunityPost> {
    const [post] = await db.insert(communityPosts).values({
      authorId: data.authorId,
      content: data.content,
      isAnonymous: data.isAnonymous,
      postAsRole: data.postAsRole ?? null,
      category: data.category ?? "general",
      status: "open",
    }).returning();
    return post;
  }

  async getCommunityPosts(options?: { limit?: number; offset?: number; status?: string; excludeResolved?: boolean }): Promise<CommunityPost[]> {
    const conditions = [sql`${communityPosts.deletedAt} IS NULL`];
    if (options?.status) {
      conditions.push(eq(communityPosts.status, options.status));
    }
    if (options?.excludeResolved) {
      conditions.push(sql`${communityPosts.status} != 'resolved'`);
    }
    return await db.select()
      .from(communityPosts)
      .where(and(...conditions))
      .orderBy(desc(communityPosts.createdAt))
      .limit(options?.limit ?? 50)
      .offset(options?.offset ?? 0);
  }

  async updateCommunityPostStatus(postId: string, status: string, resolvedByUserId?: string): Promise<CommunityPost> {
    const isResolving = status === "resolved";
    const [post] = await db.update(communityPosts)
      .set({
        status,
        resolvedBy: isResolving ? (resolvedByUserId ?? null) : null,
        resolvedAt: isResolving ? new Date() : null,
      })
      .where(eq(communityPosts.id, postId))
      .returning();
    return post;
  }

  async deleteCommunityPost(postId: string): Promise<void> {
    await db.update(communityPosts)
      .set({ deletedAt: new Date() })
      .where(eq(communityPosts.id, postId));
  }

  // ===== ARCADE IMPLEMENTATIONS =====

  async createArcadeRoom(data: { creatorId: string; roomCode: string; maxPlayers?: number; gameMode?: string }): Promise<any> {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const safeMode = data.gameMode === 'timed' ? 'timed' : 'classic';
    const res = await pool.query(
      `INSERT INTO arcade_rooms (creator_id, room_code, max_players, status, game_mode, expires_at)
       VALUES ($1, $2, $3, 'waiting', $4, $5) RETURNING *`,
      [data.creatorId, data.roomCode, data.maxPlayers ?? 6, safeMode, expiresAt]
    );
    return res.rows[0];
  }

  async getArcadeRoom(roomCode: string): Promise<any | undefined> {
    const res = await pool.query(
      `SELECT r.*, u.username as creator_username
       FROM arcade_rooms r
       LEFT JOIN users u ON u.id = r.creator_id
       WHERE r.room_code = $1 LIMIT 1`,
      [roomCode]
    );
    return res.rows[0];
  }

  async getArcadeRoomById(id: string): Promise<any | undefined> {
    const res = await pool.query(
      `SELECT r.*, u.username as creator_username
       FROM arcade_rooms r
       LEFT JOIN users u ON u.id = r.creator_id
       WHERE r.id = $1 LIMIT 1`,
      [id]
    );
    return res.rows[0];
  }

  async joinArcadeRoom(roomId: string, userId: string): Promise<void> {
    await pool.query(
      `INSERT INTO arcade_room_entries (room_id, user_id)
       VALUES ($1, $2) ON CONFLICT (room_id, user_id) DO NOTHING`,
      [roomId, userId]
    );
  }

  async getArcadeRoomEntries(roomId: string): Promise<any[]> {
    const res = await pool.query(
      `SELECT e.*, u.username
       FROM arcade_room_entries e
       LEFT JOIN users u ON u.id = e.user_id
       WHERE e.room_id = $1
       ORDER BY e.joined_at ASC`,
      [roomId]
    );
    return res.rows;
  }

  async submitArcadeScore(data: { userId: string; score: number; mode: string; roomId?: string }): Promise<void> {
    await pool.query(
      `INSERT INTO arcade_scores (user_id, score, mode) VALUES ($1, $2, $3)`,
      [data.userId, data.score, data.mode]
    );
    if (data.roomId) {
      await pool.query(
        `UPDATE arcade_room_entries SET score = $1, played_at = NOW()
         WHERE room_id = $2 AND user_id = $3`,
        [data.score, data.roomId, data.userId]
      );
      const pending = await pool.query(
        `SELECT COUNT(*) as cnt FROM arcade_room_entries WHERE room_id = $1 AND played_at IS NULL`,
        [data.roomId]
      );
      if (parseInt(pending.rows[0]?.cnt ?? '1') === 0) {
        await this.completeArcadeRoom(data.roomId);
      }
    }
  }

  async getArcadeLeaderboard(tab: 'alltime' | 'today', mode?: 'classic' | 'timed'): Promise<any[]> {
    // Classic = classic/room-classic/solo/room (legacy). Timed = timed/room-timed.
    const modeClause = mode === 'timed'
      ? `AND s.mode IN ('timed', 'room-timed')`
      : `AND s.mode IN ('classic', 'room-classic', 'solo', 'room')`;
    if (tab === 'today') {
      const res = await pool.query(
        `SELECT s.user_id, u.username, MAX(s.score) as best_score, u.rank
         FROM arcade_scores s
         LEFT JOIN users u ON u.id = s.user_id
         WHERE s.created_at >= NOW() - INTERVAL '1 day' ${modeClause}
         GROUP BY s.user_id, u.username, u.rank
         ORDER BY best_score DESC LIMIT 20`
      );
      return res.rows;
    } else {
      const res = await pool.query(
        `SELECT s.user_id, u.username, MAX(s.score) as best_score, u.rank
         FROM arcade_scores s
         LEFT JOIN users u ON u.id = s.user_id
         WHERE 1=1 ${modeClause}
         GROUP BY s.user_id, u.username, u.rank
         ORDER BY best_score DESC LIMIT 20`
      );
      return res.rows;
    }
  }

  async getArcadePersonalBest(userId: string, mode?: 'classic' | 'timed'): Promise<number> {
    const modeClause = mode === 'timed'
      ? `AND mode IN ('timed', 'room-timed')`
      : `AND mode IN ('classic', 'room-classic', 'solo', 'room')`;
    const res = await pool.query(
      `SELECT MAX(score) as best FROM arcade_scores WHERE user_id = $1 ${modeClause}`,
      [userId]
    );
    return parseInt(res.rows[0]?.best ?? '0') || 0;
  }

  async startArcadeRoom(roomId: string): Promise<void> {
    await pool.query(`UPDATE arcade_rooms SET status = 'playing' WHERE id = $1`, [roomId]);
  }

  async completeArcadeRoom(roomId: string): Promise<void> {
    await pool.query(`UPDATE arcade_rooms SET status = 'complete' WHERE id = $1`, [roomId]);
  }

  async resetArcadeRoom(roomId: string): Promise<void> {
    // Reset room to waiting, extend expiry, clear all scores so everyone can play again
    await pool.query(
      `UPDATE arcade_rooms SET status = 'waiting', expires_at = NOW() + INTERVAL '2 hours' WHERE id = $1`,
      [roomId]
    );
    await pool.query(
      `UPDATE arcade_room_entries SET score = NULL, played_at = NULL WHERE room_id = $1`,
      [roomId]
    );
  }

  // ─── Role Invite Codes ───────────────────────────────────────────────────

  async createRoleInviteCode(data: { code: string; role: string; assignedToUserId: string; createdBy: string; expiresAt: Date }): Promise<RoleInviteCode> {
    const [result] = await db.insert(roleInviteCodes).values(data).returning();
    return result;
  }

  async getRoleInviteCodeByUser(userId: string): Promise<RoleInviteCode | null> {
    const [code] = await db
      .select()
      .from(roleInviteCodes)
      .where(
        and(
          eq(roleInviteCodes.assignedToUserId, userId),
          eq(roleInviteCodes.used, false),
          gt(roleInviteCodes.expiresAt, new Date())
        )
      )
      .orderBy(desc(roleInviteCodes.createdAt))
      .limit(1);
    return code ?? null;
  }

  async getRoleInviteCodeById(id: string): Promise<RoleInviteCode | undefined> {
    const [code] = await db.select().from(roleInviteCodes).where(eq(roleInviteCodes.id, id));
    return code;
  }

  async revokeRoleInviteCode(id: string): Promise<void> {
    await db.delete(roleInviteCodes).where(eq(roleInviteCodes.id, id));
  }

  async redeemRoleInviteCode(code: string, userId: string): Promise<{ success: boolean; role: string }> {
    const [invite] = await db
      .select()
      .from(roleInviteCodes)
      .where(
        and(
          eq(roleInviteCodes.code, code),
          eq(roleInviteCodes.assignedToUserId, userId),
          eq(roleInviteCodes.used, false),
          gt(roleInviteCodes.expiresAt, new Date())
        )
      );

    if (!invite) return { success: false, role: '' };

    // Mark as used
    await db.update(roleInviteCodes)
      .set({ used: true, usedAt: new Date() })
      .where(eq(roleInviteCodes.id, invite.id));

    // Grant role
    if (invite.role === 'admin') {
      await db.update(users).set({ isAdmin: true, updatedAt: new Date() }).where(eq(users.id, userId));
    } else if (invite.role === 'moderator') {
      await db.update(users).set({ isModerator: true, updatedAt: new Date() }).where(eq(users.id, userId));
    }

    return { success: true, role: invite.role };
  }

  // ─── Admin Power Tools ───────────────────────────────────────────────────

  async adminAdjustStars(userId: string, delta: number, reason: string, adminId: string): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.insert(pointsLedger).values({
        userId,
        delta,
        reason: `admin_adjustment: ${reason}`,
        metadata: { adminId },
      });
      await tx.update(users)
        .set({ stars: sql`GREATEST(0, ${users.stars} + ${delta})`, updatedAt: new Date() })
        .where(eq(users.id, userId));
    });
  }

  async adminGrantAchievement(userId: string, achievementId: string): Promise<boolean> {
    // Check if user already has it
    const existing = await db
      .select()
      .from(userAchievements)
      .where(and(eq(userAchievements.userId, userId), eq(userAchievements.achievementId, achievementId)));
    if (existing.length > 0) return false;

    await this.createUserAchievement({ userId, achievementId });
    return true;
  }

  async adminRemoveLeaderboardEntries(userId: string, period: 'weekly' | 'monthly'): Promise<number> {
    const now = new Date();
    let startDate: Date;
    if (period === 'weekly') {
      startDate = new Date(now);
      const day = startDate.getUTCDay();
      const daysToMonday = day === 0 ? 6 : day - 1;
      startDate.setUTCDate(startDate.getUTCDate() - daysToMonday);
      startDate.setUTCHours(4, 0, 0, 0);
    } else {
      startDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 4, 0, 0, 0));
    }

    const result = await db
      .delete(pointsLedger)
      .where(
        and(
          eq(pointsLedger.userId, userId),
          gte(pointsLedger.createdAt, startDate)
        )
      )
      .returning({ id: pointsLedger.id });

    // Recalculate user's total stars from ledger
    const [totalResult] = await db
      .select({ total: sql<number>`COALESCE(SUM(delta), 0)` })
      .from(pointsLedger)
      .where(eq(pointsLedger.userId, userId));

    await db.update(users)
      .set({ stars: totalResult?.total ?? 0, updatedAt: new Date() })
      .where(eq(users.id, userId));

    return result.length;
  }

  async adminRemoveArcadeScores(userId: string): Promise<number> {
    const result = await db
      .delete(arcadeScores)
      .where(eq(arcadeScores.userId, userId))
      .returning({ id: arcadeScores.id });
    return result.length;
  }

  async insertAdminActionLog(entry: InsertAdminActionLog): Promise<void> {
    await db.insert(adminActionLog).values(entry);
  }

  async getAdminActionLog(opts: { limit: number; offset: number; performedBy?: string; actionType?: string }): Promise<{ entries: AdminActionLog[]; total: number }> {
    const conditions: any[] = [];
    if (opts.performedBy) conditions.push(eq(adminActionLog.performedBy, opts.performedBy));
    if (opts.actionType) conditions.push(eq(adminActionLog.actionType, opts.actionType));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [entries, countResult] = await Promise.all([
      db
        .select()
        .from(adminActionLog)
        .where(whereClause)
        .orderBy(desc(adminActionLog.createdAt))
        .limit(opts.limit)
        .offset(opts.offset),
      db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(adminActionLog)
        .where(whereClause),
    ]);

    return { entries, total: countResult[0]?.count ?? 0 };
  }

  async createContentReport(data: { reporterId: string; contentType: string; contentId: string; matchId?: string; reason: string }): Promise<ContentReport> {
    const [report] = await db.insert(contentReports).values({
      reporterId: data.reporterId,
      contentType: data.contentType,
      contentId: data.contentId,
      matchId: data.matchId || null,
      reason: data.reason,
      status: "pending",
    }).returning();
    return report;
  }

  async hasUserReported(reporterId: string, contentType: string, contentId: string): Promise<boolean> {
    const [existing] = await db
      .select({ id: contentReports.id })
      .from(contentReports)
      .where(
        and(
          eq(contentReports.reporterId, reporterId),
          eq(contentReports.contentType, contentType),
          eq(contentReports.contentId, contentId)
        )
      )
      .limit(1);
    return !!existing;
  }

  async getContentReports(opts: { status?: string; limit?: number; offset?: number }): Promise<{ reports: ContentReport[]; total: number }> {
    const limit = opts.limit ?? 50;
    const offset = opts.offset ?? 0;
    const conditions: any[] = [];
    if (opts.status) conditions.push(eq(contentReports.status, opts.status));
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [reports, countResult] = await Promise.all([
      db.select().from(contentReports).where(whereClause).orderBy(desc(contentReports.createdAt)).limit(limit).offset(offset),
      db.select({ count: sql<number>`COUNT(*)::int` }).from(contentReports).where(whereClause),
    ]);

    return { reports, total: countResult[0]?.count ?? 0 };
  }

  async updateContentReport(id: string, data: { status: string; reviewedBy: string }): Promise<ContentReport | undefined> {
    const [updated] = await db
      .update(contentReports)
      .set({ status: data.status, reviewedBy: data.reviewedBy, reviewedAt: new Date() })
      .where(eq(contentReports.id, id))
      .returning();
    return updated;
  }

  // ── API Keys ─────────────────────────────────────────────────────────────────

  async getApiKeyByUserId(userId: string): Promise<ApiKey | undefined> {
    const [key] = await db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)))
      .limit(1);
    return key;
  }

  async getApiKeyByKey(key: string): Promise<ApiKey | undefined> {
    const [record] = await db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.key, key), isNull(apiKeys.revokedAt)))
      .limit(1);
    return record;
  }

  async getAllActiveApiKeys(): Promise<ApiKey[]> {
    return db.select().from(apiKeys).where(isNull(apiKeys.revokedAt));
  }

  async createApiKeyRecord(data: { userId?: string | null; key: string; tier: 'free' | 'pro' }): Promise<ApiKey> {
    const [record] = await db
      .insert(apiKeys)
      .values({ userId: data.userId ?? null, key: data.key, tier: data.tier })
      .returning();
    return record;
  }

  async upgradeApiKeyTier(key: string, tier: 'free' | 'data' | 'pro', stripeSubscriptionId?: string): Promise<ApiKey | undefined> {
    const updateData: Partial<ApiKey> = { tier };
    if (stripeSubscriptionId) updateData.stripeSubscriptionId = stripeSubscriptionId;
    const [updated] = await db
      .update(apiKeys)
      .set(updateData)
      .where(eq(apiKeys.key, key))
      .returning();
    return updated;
  }

  async updateApiKeyAllowedSports(key: string, sports: string[] | null): Promise<ApiKey | undefined> {
    const [updated] = await db
      .update(apiKeys)
      .set({ allowedSports: sports })
      .where(eq(apiKeys.key, key))
      .returning();
    return updated;
  }

  async updateApiKeyTrialEndsAt(key: string, trialEndsAt: Date | null): Promise<ApiKey | undefined> {
    const [updated] = await db
      .update(apiKeys)
      .set({
        trialEndsAt,
        // Reset reminder flags whenever a new trial window is set; clears them when trial ends.
        trialReminder3DaySentAt: null,
        trialReminder1DaySentAt: null,
      })
      .where(eq(apiKeys.key, key))
      .returning();
    return updated;
  }

  async markApiKeyTrialReminderSent(key: string, which: '3day' | '1day'): Promise<void> {
    const patch = which === '3day'
      ? { trialReminder3DaySentAt: new Date() }
      : { trialReminder1DaySentAt: new Date() };
    await db.update(apiKeys).set(patch).where(eq(apiKeys.key, key));
  }

  async getApiKeysWithTrialEndingBetween(fromMs: number, toMs: number): Promise<ApiKey[]> {
    const from = new Date(fromMs);
    const to = new Date(toMs);
    const rows = await db
      .select()
      .from(apiKeys)
      .where(
        and(
          isNull(apiKeys.revokedAt),
          gte(apiKeys.trialEndsAt, from),
          lte(apiKeys.trialEndsAt, to),
        ),
      );
    return rows;
  }

  async revokeApiKeyRecord(key: string): Promise<void> {
    await db
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(eq(apiKeys.key, key));
  }

  async getLatestOddsLog(homeTeam: string, awayTeam: string, opts?: { league?: string; matchId?: string }): Promise<{ fetchedAt: Date; homeMoneyline: number | null; awayMoneyline: number | null } | null> {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const hNorm = norm(homeTeam);
    const aNorm = norm(awayTeam);
    // Only consider entries fetched within the last 2 hours to avoid stale data
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);

    // Fast path: if match_id was backfilled, use it directly for exact lookup
    if (opts?.matchId) {
      const byMatchId = await db
        .select({ fetchedAt: oddsLog.fetchedAt, homeMoneyline: oddsLog.homeMoneyline, awayMoneyline: oddsLog.awayMoneyline })
        .from(oddsLog)
        .where(and(eq(oddsLog.matchId, opts.matchId), gte(oddsLog.fetchedAt, twoHoursAgo)))
        .orderBy(desc(oddsLog.fetchedAt))
        .limit(1);
      if (byMatchId.length > 0) {
        return { fetchedAt: byMatchId[0].fetchedAt, homeMoneyline: byMatchId[0].homeMoneyline, awayMoneyline: byMatchId[0].awayMoneyline };
      }
    }

    // Fuzzy fallback: filter by league if provided to narrow the candidate set
    const whereClause = opts?.league
      ? and(gte(oddsLog.fetchedAt, twoHoursAgo), eq(oddsLog.league, opts.league))
      : gte(oddsLog.fetchedAt, twoHoursAgo);

    const rows = await db
      .select({ fetchedAt: oddsLog.fetchedAt, homeMoneyline: oddsLog.homeMoneyline, awayMoneyline: oddsLog.awayMoneyline, homeTeam: oddsLog.homeTeam, awayTeam: oddsLog.awayTeam })
      .from(oddsLog)
      .where(whereClause)
      .orderBy(desc(oddsLog.fetchedAt))
      .limit(100);
    const matched = rows.find(r =>
      (norm(r.homeTeam).includes(hNorm) || hNorm.includes(norm(r.homeTeam))) &&
      (norm(r.awayTeam).includes(aNorm) || aNorm.includes(norm(r.awayTeam)))
    );
    if (!matched) return null;
    return { fetchedAt: matched.fetchedAt, homeMoneyline: matched.homeMoneyline, awayMoneyline: matched.awayMoneyline };
  }

  async resolveOddsLogMatchId(homeTeam: string, awayTeam: string, matchId: string): Promise<void> {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const hNorm = norm(homeTeam);
    const aNorm = norm(awayTeam);
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const rows = await db
      .select({ id: oddsLog.id, homeTeam: oddsLog.homeTeam, awayTeam: oddsLog.awayTeam })
      .from(oddsLog)
      .where(and(gte(oddsLog.fetchedAt, twoHoursAgo), isNull(oddsLog.matchId)))
      .orderBy(desc(oddsLog.fetchedAt))
      .limit(100);
    const toUpdate = rows
      .filter(r =>
        (norm(r.homeTeam).includes(hNorm) || hNorm.includes(norm(r.homeTeam))) &&
        (norm(r.awayTeam).includes(aNorm) || aNorm.includes(norm(r.awayTeam)))
      )
      .map(r => r.id);
    if (toUpdate.length === 0) return;
    await db.update(oddsLog).set({ matchId }).where(inArray(oddsLog.id, toUpdate));
  }

  async createBacktestRun(data: InsertBacktestRun): Promise<BacktestRun> {
    const [row] = await db.insert(backtestRuns).values(data).returning();
    return row;
  }

  async getBacktestHistory(limit = 12): Promise<BacktestRun[]> {
    // Return the most recent `limit` rows per league (default 12 weeks).
    // A window function partitions by league so no league can crowd out another
    // when there are extra manual or rerun rows.
    const { rows } = await pool.query<BacktestRun>(
      `SELECT id, run_at AS "runAt", model_version AS "modelVersion",
              league, total_matches AS "totalMatches", correct,
              accuracy_pct AS "accuracyPct", avg_brier_score AS "avgBrierScore", notes
       FROM (
         SELECT *,
                ROW_NUMBER() OVER (PARTITION BY league ORDER BY run_at DESC) AS rn
         FROM backtest_runs
       ) sub
       WHERE rn <= $1
       ORDER BY league, run_at DESC`,
      [limit]
    );
    return rows;
  }

  // ── League Stats ─────────────────────────────────────────────────────────────

  async upsertLeagueStat(data: InsertLeagueStat): Promise<LeagueStat> {
    // ON CONFLICT updates all mutable columns, leaving id unchanged.
    const [row] = await db
      .insert(leagueStats)
      .values(data)
      .onConflictDoUpdate({
        target: [leagueStats.league, leagueStats.date],
        set: {
          totalPredictions: data.totalPredictions,
          totalCorrect: data.totalCorrect,
          accuracyPct: data.accuracyPct,
          avgConfidence: data.avgConfidence ?? null,
          avgEdgePct: data.avgEdgePct ?? null,
          brierScore: data.brierScore ?? null,
          sampleSizeNote: data.sampleSizeNote ?? null,
          lastUpdated: new Date(),
        },
      })
      .returning();
    return row;
  }

  async getLeagueStats(): Promise<Array<Omit<LeagueStat, 'lastUpdated'> & { lastUpdated: string }>> {
    // Return the single most-recent row per league (latest date snapshot).
    // last_updated is cast to ISO text inside SQL so the return type is always a string
    // regardless of whether the pg driver returns Date or string for timestamp columns.
    const { rows } = await pool.query<Omit<LeagueStat, 'lastUpdated'> & { lastUpdated: string }>(
      `SELECT id, league, date, total_predictions AS "totalPredictions",
              total_correct AS "totalCorrect", accuracy_pct AS "accuracyPct",
              avg_confidence AS "avgConfidence", avg_edge_pct AS "avgEdgePct",
              brier_score AS "brierScore", sample_size_note AS "sampleSizeNote",
              to_char(last_updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "lastUpdated"
       FROM (
         SELECT *,
                ROW_NUMBER() OVER (PARTITION BY league ORDER BY date DESC) AS rn
         FROM league_stats
       ) sub
       WHERE rn = 1
       ORDER BY league`
    );
    return rows;
  }
}

export const storage = new DatabaseStorage();
