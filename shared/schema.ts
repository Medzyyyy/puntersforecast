import { sql } from 'drizzle-orm';
import { relations } from 'drizzle-orm';
import {
  index,
  jsonb,
  pgTable,
  pgEnum,
  timestamp,
  varchar,
  boolean,
  integer,
  text,
  unique,
  primaryKey,
  real,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";

// Enums
export const confidenceLevelEnum = pgEnum("confidence_level", ["LOW", "MEDIUM", "HIGH"]);

// Session storage table (mandatory for Replit Auth)
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// User storage table (extended for PuntersForecast with custom auth)
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email").unique().notNull(),
  password: varchar("password"),
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  profileImageUrl: varchar("profile_image_url"),
  username: varchar("username").unique(),
  rank: varchar("rank").notNull().default("Rookie I"),
  stars: integer("stars").notNull().default(0), // Stars within current tier (resets on rank up)
  earnedStars: integer("earned_stars").notNull().default(0), // Total career earned stars (never resets)
  purchasedStars: integer("purchased_stars").notNull().default(0),
  totalCareerStars: integer("total_career_stars").notNull().default(0), // Total lifetime stars for stats
  bestStreak: integer("best_streak").notNull().default(0),
  currentStreak: integer("current_streak").notNull().default(0),
  losingStreak: integer("losing_streak").notNull().default(0),
  secondChancesUsedToday: integer("second_chances_used_today").notNull().default(0),
  consensusViewsUsedToday: integer("consensus_views_used_today").notNull().default(0),
  bonusSecondChances: integer("bonus_second_chances").notNull().default(0),
  bonusConsensusViews: integer("bonus_consensus_views").notNull().default(0),
  lastPowerUpReset: timestamp("last_power_up_reset").defaultNow(),
  emailVerified: boolean("email_verified").notNull().default(false),
  country: varchar("country"),
  emailNotifications: boolean("email_notifications").notNull().default(true),
  notifyRankUp: boolean("notify_rank_up").notNull().default(true),
  notifyAchievement: boolean("notify_achievement").notNull().default(true),
  notifyMatchStart: boolean("notify_match_start").notNull().default(true),
  notifyFollowerPick: boolean("notify_follower_pick").notNull().default(true),
  isAdmin: boolean("is_admin").notNull().default(false),
  subscriptionStatus: varchar("subscription_status").notNull().default("free"),
  subscriptionTier: varchar("subscription_tier"),
  subscriptionExpiresAt: timestamp("subscription_expires_at"),
  stripeCustomerId: varchar("stripe_customer_id"),
  stripeSubscriptionId: varchar("stripe_subscription_id"),
  isBanned: boolean("is_banned").notNull().default(false),
  bannedReason: text("banned_reason"),
  bannedAt: timestamp("banned_at"),
  lastActiveDate: timestamp("last_active_date").defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type UpsertUser = typeof users.$inferInsert;
export type User = typeof users.$inferSelect;

export const insertUserSchema = createInsertSchema(users);
export const selectUserSchema = createSelectSchema(users);

// Password reset tokens table
export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  token: varchar("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;
export type InsertPasswordResetToken = typeof passwordResetTokens.$inferInsert;

// Teams table
export const teams = pgTable("teams", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name").notNull(),
  shortCode: varchar("short_code").notNull(),
  abbreviation: varchar("abbreviation"),
  espnTeamId: varchar("espn_team_id"), // ESPN numeric team ID for API lookups
  logo: varchar("logo"),
  league: varchar("league").notNull(),
});

export type Team = typeof teams.$inferSelect;
export type InsertTeam = typeof teams.$inferInsert;

// Matches table
export const matches = pgTable("matches", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  externalId: varchar("external_id").unique(), // ESPN event ID
  apiSportsFixtureId: varchar("api_sports_fixture_id"), // API-Sports fixture ID for EPL
  sport: varchar("sport").notNull(),
  league: varchar("league").notNull(),
  homeTeamId: varchar("home_team_id").notNull().references(() => teams.id),
  awayTeamId: varchar("away_team_id").notNull().references(() => teams.id),
  startTime: timestamp("start_time").notNull(),
  status: varchar("status").notNull().default("SCHEDULED"),
  scoreHome: integer("score_home").notNull().default(0),
  scoreAway: integer("score_away").notNull().default(0),
  clock: varchar("clock"),
  officialResult: varchar("official_result"),
  feedUrl: varchar("feed_url"),
  roomThreadId: varchar("room_thread_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export type Match = typeof matches.$inferSelect;
export type InsertMatch = typeof matches.$inferInsert;

// Team Game Stats - Advanced analytics (Four Factors, shot zones, possession metrics)
export const teamGameStats = pgTable("team_game_stats", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  teamId: varchar("team_id").notNull().references(() => teams.id),
  matchId: varchar("match_id").references(() => matches.id), // Null for rolling/season stats
  gameDate: timestamp("game_date").notNull(),
  
  // Game context
  isHome: boolean("is_home").notNull(),
  opponentId: varchar("opponent_id").references(() => teams.id),
  
  // Rest & schedule factors
  restDays: integer("rest_days").notNull().default(0),
  isBackToBack: boolean("is_back_to_back").notNull().default(false),
  isThreeInFour: boolean("is_three_in_four").notNull().default(false),
  isFourInSix: boolean("is_four_in_six").notNull().default(false),
  
  // Possession-based metrics (per 100 possessions)
  possessions: real("possessions"), // Estimated possessions
  pace: real("pace"), // Possessions per 48 minutes
  
  // Four Factors - Offense
  efgPctOff: real("efg_pct_off"), // Effective FG% = (FGM + 0.5*3PM) / FGA
  tovPctOff: real("tov_pct_off"), // Turnover %
  orbPctOff: real("orb_pct_off"), // Offensive rebound %
  ftrOff: real("ftr_off"), // Free throw rate (FTA / FGA)
  
  // Four Factors - Defense
  efgPctDef: real("efg_pct_def"), // Opponent eFG% allowed
  tovPctDef: real("tov_pct_def"), // Opponent TOV% forced
  drbPctDef: real("drb_pct_def"), // Defensive rebound %
  ftrDef: real("ftr_def"), // Opponent FT rate allowed
  
  // Shot zone distribution - Offense (attempt rates)
  rimAttRateOff: real("rim_att_rate_off"), // % of FGA at rim
  shortMidAttRateOff: real("short_mid_att_rate_off"), // % of FGA short mid
  longMidAttRateOff: real("long_mid_att_rate_off"), // % of FGA long mid
  corner3AttRateOff: real("corner3_att_rate_off"), // % of FGA corner 3
  aboveBreak3AttRateOff: real("above_break3_att_rate_off"), // % of FGA above-break 3
  
  // Shot zone efficiency - Offense (FG% by zone)
  rimFgPctOff: real("rim_fg_pct_off"),
  shortMidFgPctOff: real("short_mid_fg_pct_off"),
  longMidFgPctOff: real("long_mid_fg_pct_off"),
  corner3FgPctOff: real("corner3_fg_pct_off"),
  aboveBreak3FgPctOff: real("above_break3_fg_pct_off"),
  
  // Shot zone distribution - Defense (opponent rates allowed)
  rimAttRateDef: real("rim_att_rate_def"),
  shortMidAttRateDef: real("short_mid_att_rate_def"),
  longMidAttRateDef: real("long_mid_att_rate_def"),
  corner3AttRateDef: real("corner3_att_rate_def"),
  aboveBreak3AttRateDef: real("above_break3_att_rate_def"),
  
  // Shot zone efficiency - Defense (opponent FG% allowed)
  rimFgPctDef: real("rim_fg_pct_def"),
  shortMidFgPctDef: real("short_mid_fg_pct_def"),
  longMidFgPctDef: real("long_mid_fg_pct_def"),
  corner3FgPctDef: real("corner3_fg_pct_def"),
  aboveBreak3FgPctDef: real("above_break3_fg_pct_def"),
  
  // Play style metrics
  transitionPppOff: real("transition_ppp_off"), // Transition points per possession
  transitionPppDef: real("transition_ppp_def"),
  halfCourtPppOff: real("half_court_ppp_off"), // Half-court points per possession
  halfCourtPppDef: real("half_court_ppp_def"),
  
  // Expected shot quality
  expectedEfgOff: real("expected_efg_off"), // Weighted by zone attempt shares
  expectedEfgDef: real("expected_efg_def"),
  
  // Bench performance
  benchNetRating: real("bench_net_rating"), // Net rating when bench plays
  
  // Rolling window indicator
  window: varchar("window").notNull(), // 'L5', 'L10', 'SEASON', or 'GAME'
  
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_team_game_stats_team_date").on(table.teamId, table.gameDate),
  index("idx_team_game_stats_match").on(table.matchId),
  index("idx_team_game_stats_window").on(table.window),
]);

export type TeamGameStats = typeof teamGameStats.$inferSelect;
export type InsertTeamGameStats = typeof teamGameStats.$inferInsert;

// Player Impact - For lineup impact calculations
export const playerImpact = pgTable("player_impact", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  teamId: varchar("team_id").notNull().references(() => teams.id),
  playerName: varchar("player_name").notNull(),
  playerApiId: varchar("player_api_id"), // External API ID for tracking
  
  // Game context
  matchId: varchar("match_id").references(() => matches.id),
  gameDate: timestamp("game_date").notNull(),
  
  // Availability
  status: varchar("status").notNull(), // 'ACTIVE', 'OUT', 'QUESTIONABLE', 'DOUBTFUL'
  injuryDescription: text("injury_description"),
  
  // Minutes projection
  projectedMinutes: real("projected_minutes").notNull().default(0),
  avgMinutesL5: real("avg_minutes_l5"), // Rolling 5-game average
  avgMinutesL10: real("avg_minutes_l10"), // Rolling 10-game average
  
  // Impact metrics (per 100 possessions)
  impactOffPer100: real("impact_off_per100"), // Offensive impact
  impactDefPer100: real("impact_def_per100"), // Defensive impact
  impactNetPer100: real("impact_net_per100"), // Net impact
  
  // Role tags
  roleTag: varchar("role_tag"), // 'PRIMARY_HANDLER', 'SECONDARY_HANDLER', 'WING', 'BIG', 'RIM_PROTECTOR'
  
  // Archetype metrics
  spacingIndex: real("spacing_index"), // 3PA rate weighted contribution
  rimPressureIndex: real("rim_pressure_index"), // Drives + FTr contribution
  switchabilityIndex: real("switchability_index"), // Defensive versatility
  
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_player_impact_team_date").on(table.teamId, table.gameDate),
  index("idx_player_impact_match").on(table.matchId),
  index("idx_player_impact_status").on(table.status),
]);

export type PlayerImpact = typeof playerImpact.$inferSelect;
export type InsertPlayerImpact = typeof playerImpact.$inferInsert;

// Player Game Statistics - Boxscore data for completed games
export const playerGameStats = pgTable("player_game_stats", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  teamId: varchar("team_id").notNull().references(() => teams.id),
  playerName: varchar("player_name").notNull(),
  playerApiId: varchar("player_api_id"), // External API ID
  
  // Universal stats (both NBA and EPL)
  minutes: varchar("minutes"), // Playing time (e.g., "32:15" or "90")
  
  // NBA-specific stats
  points: integer("points"),
  rebounds: integer("rebounds"),
  assists: integer("assists"),
  steals: integer("steals"),
  blocks: integer("blocks"),
  turnovers: integer("turnovers"),
  fouls: integer("fouls"),
  fieldGoalsMade: integer("field_goals_made"),
  fieldGoalsAttempted: integer("field_goals_attempted"),
  threePointersMade: integer("three_pointers_made"),
  threePointersAttempted: integer("three_pointers_attempted"),
  freeThrowsMade: integer("free_throws_made"),
  freeThrowsAttempted: integer("free_throws_attempted"),
  plusMinus: integer("plus_minus"),
  
  // EPL/Soccer-specific stats
  goals: integer("goals"),
  shots: integer("shots"),
  shotsOnTarget: integer("shots_on_target"),
  passes: integer("passes"),
  passesCompleted: integer("passes_completed"),
  tackles: integer("tackles"),
  interceptions: integer("interceptions"),
  foulsCommitted: integer("fouls_committed"),
  foulsSuffered: integer("fouls_suffered"),
  yellowCards: integer("yellow_cards"),
  redCards: integer("red_cards"),
  saves: integer("saves"), // For goalkeepers
  
  // Metadata
  isStarter: boolean("is_starter").notNull().default(false),
  position: varchar("position"), // Position played
  
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_player_game_stats_match").on(table.matchId),
  index("idx_player_game_stats_team").on(table.teamId),
  index("idx_player_game_stats_player").on(table.playerName),
]);

export type PlayerGameStats = typeof playerGameStats.$inferSelect;
export type InsertPlayerGameStats = typeof playerGameStats.$inferInsert;

export const insertPlayerGameStatsSchema = createInsertSchema(playerGameStats).omit({
  id: true,
  createdAt: true,
});
export type InsertPlayerGameStatsType = z.infer<typeof insertPlayerGameStatsSchema>;

// Predictions table
export const predictions = pgTable("predictions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().unique().references(() => matches.id),
  machinePick: varchar("machine_pick").notNull(),
  confidencePct: integer("confidence_pct").notNull(), // Calibrated confidence shown to users
  rawConfidencePct: integer("raw_confidence_pct"), // Pre-calibration confidence for ML training
  analysisAt: timestamp("analysis_at").notNull(),
  modelVersion: varchar("model_version").notNull(),
  rationaleBullets: jsonb("rationale_bullets").notNull(),
  fullAnalysis: text("full_analysis"),
  sources: jsonb("sources").notNull(),
  contentHash: varchar("content_hash").notNull(),
  leagueInjuries: jsonb("league_injuries"),
  createdAt: timestamp("created_at").defaultNow(),
});

export type Prediction = typeof predictions.$inferSelect;
export type InsertPrediction = typeof predictions.$inferInsert;

// Picks table
export const picks = pgTable("picks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  choice: varchar("choice").notNull(),
  confidenceLevel: confidenceLevelEnum("confidence_level").notNull().default("LOW"),
  scoringVersion: varchar("scoring_version").default("v1"), // "v1" (confidence-based) or "v2" (agree/disagree)
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  uniqueUserMatch: unique().on(table.matchId, table.userId),
}));

export type Pick = typeof picks.$inferSelect;
export type InsertPick = typeof picks.$inferInsert;

export const insertPickSchema = createInsertSchema(picks, {
  choice: z.enum(["AGREE", "DISAGREE", "HOME", "AWAY", "DRAW"]),
  confidenceLevel: z.enum(["LOW", "MEDIUM", "HIGH"]),
}).omit({ id: true, createdAt: true, userId: true });

// Grading table
export const grading = pgTable("grading", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().unique().references(() => matches.id),
  isMachineCorrect: boolean("is_machine_correct").notNull(),
  postMortemAnalysis: text("post_mortem_analysis"),
  finalizedAt: timestamp("finalized_at").notNull(),
});

export type Grading = typeof grading.$inferSelect;
export type InsertGrading = typeof grading.$inferInsert;

// Analytics learnings table - stores patterns extracted from post-mortems
export const analyticsLearnings = pgTable("analytics_learnings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").references(() => matches.id), // Optional: specific match this learning came from
  teamId: varchar("team_id").references(() => teams.id), // Optional: team-specific learning
  league: varchar("league"), // NBA or EPL - for league-wide learnings
  factorType: varchar("factor_type").notNull(), // defense, offense, injuries, rest, home, h2h
  adjustment: real("adjustment").notNull(), // Weight adjustment (-0.1 to +0.1, e.g., 0.05 = +5%)
  confidence: real("confidence").notNull().default(1.0), // Confidence in this learning (starts at 1.0)
  pattern: text("pattern").notNull(), // The extracted pattern text from post-mortem
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_learnings_team").on(table.teamId),
  index("idx_learnings_league").on(table.league),
  index("idx_learnings_factor").on(table.factorType),
]);

// Team performance memory - stores team-specific insights from match analysis
export const teamPerformanceMemory = pgTable("team_performance_memory", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  teamId: varchar("team_id").notNull().references(() => teams.id),
  matchId: varchar("match_id").notNull().references(() => matches.id), // Source match for this memory
  league: varchar("league").notNull(), // NBA or EPL
  
  // Memory classification
  memoryType: varchar("memory_type").notNull(), // "strength" or "weakness"
  category: varchar("category").notNull(), // "offense", "defense", "injuries", "rest", "situational", "tactical"
  
  // Memory content
  insight: text("insight").notNull(), // Specific actionable insight (e.g., "Struggles against zone defense")
  context: text("context").notNull(), // Match context that revealed this pattern
  
  // Validation tracking
  timesValidated: integer("times_validated").notNull().default(0), // How many times this pattern proved true
  timesInvalidated: integer("times_invalidated").notNull().default(0), // How many times pattern failed
  
  // Enhanced tracking (added for sophisticated power rankings)
  confidenceScore: real("confidence_score").notNull().default(0.0), // Calculated: timesValidated / (timesValidated + timesInvalidated)
  avgOpponentStrength: real("avg_opponent_strength").notNull().default(0.5), // Average ranking of opponents this was validated against (0-1 scale)
  lastValidatedAt: timestamp("last_validated_at"), // When this memory was last tested (null if never validated)
  
  // ML Phase 1: Bayesian reliability tracking
  bayesianReliability: real("bayesian_reliability").notNull().default(0.5), // Bayesian smoothed reliability: (validated + α) / (validated + invalidated + α + β)
  reliabilityAlpha: real("reliability_alpha").notNull().default(2.0), // Prior validated count (α)
  reliabilityBeta: real("reliability_beta").notNull().default(2.0), // Prior invalidated count (β)
  
  // Recency and relevance
  lastSeenAt: timestamp("last_seen_at").notNull(), // When this pattern was last observed
  createdAt: timestamp("created_at").defaultNow(),
  
  // Backfill tracking
  isBackfilled: boolean("is_backfilled").notNull().default(false), // True if memory was backfilled from historical data, false if from post-game analysis
}, (table) => [
  index("idx_memory_team").on(table.teamId),
  index("idx_memory_league").on(table.league),
  index("idx_memory_category").on(table.category),
  index("idx_memory_last_seen").on(table.lastSeenAt),
  index("idx_memory_confidence").on(table.confidenceScore),
]);

export type AnalyticsLearning = typeof analyticsLearnings.$inferSelect;
export type InsertAnalyticsLearning = typeof analyticsLearnings.$inferInsert;

export type TeamPerformanceMemory = typeof teamPerformanceMemory.$inferSelect;
export type InsertTeamPerformanceMemory = typeof teamPerformanceMemory.$inferInsert;

// Memory validation events - tracks each time a memory is tested with full context
export const memoryValidationEvents = pgTable("memory_validation_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  memoryId: varchar("memory_id").notNull().references(() => teamPerformanceMemory.id),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  
  // Validation result
  wasValidated: boolean("was_validated").notNull(), // true = pattern proved correct, false = pattern failed
  
  // Context tracking for weighted scoring
  opponentTeamId: varchar("opponent_team_id").notNull().references(() => teams.id),
  opponentRanking: integer("opponent_ranking"), // 1-30 (NBA) or 1-20 (EPL) - opponent's position in power rankings at time of validation
  opponentStrengthScore: real("opponent_strength_score"), // 0.0-1.0 normalized strength score
  
  // Match context
  wasHome: boolean("was_home").notNull(), // Was the team playing at home?
  confidenceAtTime: real("confidence_at_time"), // Memory's confidence score at time of validation
  
  validatedAt: timestamp("validated_at").defaultNow(),
}, (table) => [
  index("idx_validation_memory").on(table.memoryId),
  index("idx_validation_match").on(table.matchId),
  index("idx_validation_date").on(table.validatedAt),
]);

export type MemoryValidationEvent = typeof memoryValidationEvents.$inferSelect;
export type InsertMemoryValidationEvent = typeof memoryValidationEvents.$inferInsert;

// Points ledger table
export const pointsLedger = pgTable("points_ledger", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  matchId: varchar("match_id").references(() => matches.id),
  delta: integer("delta").notNull(),
  reason: varchar("reason").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export type PointsLedger = typeof pointsLedger.$inferSelect;
export type InsertPointsLedger = typeof pointsLedger.$inferInsert;

// Achievements table
export const achievements = pgTable("achievements", {
  id: varchar("id").primaryKey(),
  title: varchar("title").notNull(),
  description: text("description").notNull(),
  tier: varchar("tier").notNull(),
  type: varchar("type").notNull(),
  progressNeeded: integer("progress_needed"),
  isSecret: boolean("is_secret").notNull().default(false),
  isLegacy: boolean("is_legacy").notNull().default(false), // Mark old confidence-based achievements
  season: integer("season").notNull().default(1), // Season 1 = confidence-based, Season 2 = agree/disagree
});

export type Achievement = typeof achievements.$inferSelect;
export type InsertAchievement = typeof achievements.$inferInsert;

// User achievements table
export const userAchievements = pgTable("user_achievements", {
  userId: varchar("user_id").notNull().references(() => users.id),
  achievementId: varchar("achievement_id").notNull().references(() => achievements.id),
  unlockedAt: timestamp("unlocked_at").defaultNow(),
  progress: integer("progress").notNull().default(0),
}, (table) => ({
  pk: primaryKey({ columns: [table.userId, table.achievementId] }),
}));

export type UserAchievement = typeof userAchievements.$inferSelect;
export type InsertUserAchievement = typeof userAchievements.$inferInsert;

// Cosmetics catalog table
export const cosmetics = pgTable("cosmetics", {
  id: varchar("id").primaryKey(),
  type: varchar("type").notNull(), // BADGE, COLOR, TITLE, EFFECT
  name: varchar("name").notNull(),
  description: text("description"),
  rarity: varchar("rarity").notNull(), // COMMON, RARE, LEGENDARY
  unlockMethod: varchar("unlock_method").notNull(), // BOUNTY, ACHIEVEMENT, PREMIUM
  cssData: jsonb("css_data"), // Styling info (colors, icons, animations)
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export type Cosmetic = typeof cosmetics.$inferSelect;
export type InsertCosmetic = typeof cosmetics.$inferInsert;

// User cosmetics table
export const userCosmetics = pgTable("user_cosmetics", {
  userId: varchar("user_id").notNull().references(() => users.id),
  cosmeticId: varchar("cosmetic_id").notNull().references(() => cosmetics.id),
  unlockedAt: timestamp("unlocked_at").defaultNow(),
  isEquipped: boolean("is_equipped").notNull().default(false),
  expiresAt: timestamp("expires_at"), // Badges expire after 7 days, colors/titles are permanent (null)
}, (table) => ({
  pk: primaryKey({ columns: [table.userId, table.cosmeticId] }),
}));

export type UserCosmetic = typeof userCosmetics.$inferSelect;
export type InsertUserCosmetic = typeof userCosmetics.$inferInsert;

// Daily gold table (lottery winner per day)
export const dailyGold = pgTable("daily_gold", {
  goldDate: timestamp("gold_date").primaryKey(),
  winnerId: varchar("winner_id").notNull().references(() => users.id),
  claimed: boolean("claimed").notNull().default(false),
  claimedAt: timestamp("claimed_at"),
  claimedMatchId: varchar("claimed_match_id").references(() => matches.id),
  createdAt: timestamp("created_at").defaultNow(),
});

export type DailyGold = typeof dailyGold.$inferSelect;
export type InsertDailyGold = typeof dailyGold.$inferInsert;

// Weekly winners table (permanent record of weekly competition winners)
export const weeklyWinners = pgTable("weekly_winners", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  weekStartDate: timestamp("week_start_date").notNull(),
  weekEndDate: timestamp("week_end_date").notNull(),
  userId: varchar("user_id").notNull().references(() => users.id),
  username: varchar("username").notNull(),
  stars: integer("stars").notNull(),
  rank: varchar("rank").notNull(),
  prizeAmount: real("prize_amount"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("weekly_winners_week_idx").on(table.weekEndDate),
]);

export type WeeklyWinner = typeof weeklyWinners.$inferSelect;
export type InsertWeeklyWinner = typeof weeklyWinners.$inferInsert;

// User seen predictions table (for prediction rotation)
export const userSeenPredictions = pgTable("user_seen_predictions", {
  userId: varchar("user_id").notNull().references(() => users.id),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  seenDate: varchar("seen_date").notNull(), // YYYY-MM-DD format
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  pk: primaryKey({ columns: [table.userId, table.matchId, table.seenDate] }),
  seenDateIdx: index("user_seen_date_idx").on(table.userId, table.seenDate),
}));

export type UserSeenPrediction = typeof userSeenPredictions.$inferSelect;
export type InsertUserSeenPrediction = typeof userSeenPredictions.$inferInsert;

// Community counter table
export const communityCounter = pgTable("community_counter", {
  matchId: varchar("match_id").primaryKey().references(() => matches.id),
  agreeCount: integer("agree_count").notNull().default(0),
  disagreeCount: integer("disagree_count").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type CommunityCounter = typeof communityCounter.$inferSelect;
export type InsertCommunityCounter = typeof communityCounter.$inferInsert;

// Machine stats table (singleton for tracking The Machine's performance)
export const machineStats = pgTable("machine_stats", {
  id: varchar("id").primaryKey().default("singleton"),
  currentStreak: integer("current_streak").notNull().default(0),
  bestStreak: integer("best_streak").notNull().default(0),
  totalCorrect: integer("total_correct").notNull().default(0),
  totalGraded: integer("total_graded").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type MachineStats = typeof machineStats.$inferSelect;
export type InsertMachineStats = typeof machineStats.$inferInsert;

// Threads table (for chat rooms and DMs)
export const threads = pgTable("threads", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  isDM: boolean("is_dm").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

export type Thread = typeof threads.$inferSelect;
export type InsertThread = typeof threads.$inferInsert;

// Thread participants table
export const threadParticipants = pgTable("thread_participants", {
  threadId: varchar("thread_id").notNull().references(() => threads.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  lastViewedAt: timestamp("last_viewed_at"),
}, (table) => ({
  pk: primaryKey({ columns: [table.threadId, table.userId] }),
}));

export type ThreadParticipant = typeof threadParticipants.$inferSelect;
export type InsertThreadParticipant = typeof threadParticipants.$inferInsert;

// Messages table
export const messages = pgTable("messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  threadId: varchar("thread_id").notNull().references(() => threads.id),
  userId: varchar("user_id").references(() => users.id),
  kind: varchar("kind").notNull(),
  text: text("text").notNull(),
  isGuest: boolean("is_guest").notNull().default(false),
  guestUsername: varchar("guest_username"),
  createdAt: timestamp("created_at").defaultNow(),
});

export type Message = typeof messages.$inferSelect;
export type InsertMessage = typeof messages.$inferInsert;

export const insertMessageSchema = createInsertSchema(messages, {
  kind: z.enum(["USER", "SYSTEM"]),
}).omit({ id: true, createdAt: true });

// Play-by-play events table
export const playByPlayEvents = pgTable("play_by_play_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  espnId: varchar("espn_id"),
  eventType: varchar("event_type").notNull(),
  description: text("description").notNull(),
  period: integer("period"),
  clock: varchar("clock"),
  scoreHome: integer("score_home"),
  scoreAway: integer("score_away"),
  eventTime: timestamp("event_time").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export type PlayByPlayEvent = typeof playByPlayEvents.$inferSelect;
export type InsertPlayByPlayEvent = typeof playByPlayEvents.$inferInsert;

// Follows table
export const follows = pgTable("follows", {
  followerId: varchar("follower_id").notNull().references(() => users.id),
  followeeId: varchar("followee_id").notNull().references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  pk: primaryKey({ columns: [table.followerId, table.followeeId] }),
}));

export type Follow = typeof follows.$inferSelect;
export type InsertFollow = typeof follows.$inferInsert;

// Notifications table
export const notifications = pgTable("notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  type: varchar("type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  isRead: boolean("is_read").notNull().default(false),
  relatedMatchId: varchar("related_match_id").references(() => matches.id),
  relatedUserId: varchar("related_user_id").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
});

export type Notification = typeof notifications.$inferSelect;
export type InsertNotification = typeof notifications.$inferInsert;

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  picks: many(picks),
  pointsLedger: many(pointsLedger),
  userAchievements: many(userAchievements),
  following: many(follows, { relationName: "follower" }),
  followers: many(follows, { relationName: "followee" }),
  messages: many(messages),
  notifications: many(notifications),
}));

export const teamsRelations = relations(teams, ({ many }) => ({
  homeMatches: many(matches, { relationName: "homeTeam" }),
  awayMatches: many(matches, { relationName: "awayTeam" }),
}));

export const matchesRelations = relations(matches, ({ one, many }) => ({
  homeTeam: one(teams, {
    fields: [matches.homeTeamId],
    references: [teams.id],
    relationName: "homeTeam",
  }),
  awayTeam: one(teams, {
    fields: [matches.awayTeamId],
    references: [teams.id],
    relationName: "awayTeam",
  }),
  prediction: one(predictions),
  picks: many(picks),
  grading: one(grading),
  communityCounter: one(communityCounter),
  dailyGold: one(dailyGold),
}));

export const predictionsRelations = relations(predictions, ({ one }) => ({
  match: one(matches, {
    fields: [predictions.matchId],
    references: [matches.id],
  }),
}));

// Value Bets - High-confidence, high-payout single bets
export const valueBets = pgTable("value_bets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  league: varchar("league").notNull(), // NBA, EPL, etc.
  betType: varchar("bet_type").notNull(), // 'moneyline', 'spread', 'total'
  selection: varchar("selection").notNull(), // e.g., 'home', 'away', 'over', 'under', 'home -4.5'
  odds: integer("odds").notNull(), // American odds (e.g., +150, -110)
  line: real("line"), // For spreads and totals (e.g., -4.5, 225.5)
  confidence: real("confidence").notNull(), // Machine confidence percentage (70-100)
  stake: integer("stake").notNull().default(500), // $5.00 in cents
  outcome: varchar("outcome"), // 'won', 'lost', 'push', null = pending
  payout: integer("payout"), // Winnings in cents (negative for losses)
  createdAt: timestamp("created_at").defaultNow(),
  gradedAt: timestamp("graded_at"),
});

export type ValueBet = typeof valueBets.$inferSelect;
export type InsertValueBet = typeof valueBets.$inferInsert;

// Parlays - Multi-leg combination bets
export const parlays = pgTable("parlays", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name").notNull(), // e.g., '3-Leg NBA Parlay'
  league: varchar("league").notNull(), // NBA, EPL, etc. (all legs must be same league)
  legsCount: integer("legs_count").notNull(), // 2-5
  totalOdds: integer("total_odds").notNull(), // Combined American odds
  stake: integer("stake").notNull().default(500), // $5.00 in cents
  outcome: varchar("outcome"), // 'won', 'lost', null = pending
  payout: integer("payout"), // Winnings in cents (negative for losses)
  createdAt: timestamp("created_at").defaultNow(),
  gradedAt: timestamp("graded_at"),
});

export type Parlay = typeof parlays.$inferSelect;
export type InsertParlay = typeof parlays.$inferInsert;

// Parlay Legs - Individual picks within a parlay
export const parlayLegs = pgTable("parlay_legs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  parlayId: varchar("parlay_id").notNull().references(() => parlays.id),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  league: varchar("league").notNull(),
  betType: varchar("bet_type").notNull(), // 'moneyline', 'spread', 'total'
  selection: varchar("selection").notNull(),
  odds: integer("odds").notNull(),
  line: real("line"),
  confidence: real("confidence").notNull(),
  outcome: varchar("outcome"), // 'won', 'lost', 'push', null = pending
});

export type ParlayLeg = typeof parlayLegs.$inferSelect;
export type InsertParlayLeg = typeof parlayLegs.$inferInsert;

// Bankroll History - Track bankroll changes over time
export const bankrollHistory = pgTable("bankroll_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  balance: integer("balance").notNull(), // Balance in cents (starts at 10000 = $100)
  change: integer("change").notNull(), // Change from previous balance (can be negative)
  betType: varchar("bet_type").notNull(), // 'value_bet' or 'parlay'
  betId: varchar("bet_id").notNull(), // ID of the value bet or parlay
  description: varchar("description").notNull(), // e.g., 'Lakers ML +150 (Won)', 'Parlay Lost'
  createdAt: timestamp("created_at").defaultNow(),
});

export type BankrollHistory = typeof bankrollHistory.$inferSelect;
export type InsertBankrollHistory = typeof bankrollHistory.$inferInsert;

export const picksRelations = relations(picks, ({ one }) => ({
  match: one(matches, {
    fields: [picks.matchId],
    references: [matches.id],
  }),
  user: one(users, {
    fields: [picks.userId],
    references: [users.id],
  }),
}));

export const threadsRelations = relations(threads, ({ many }) => ({
  participants: many(threadParticipants),
  messages: many(messages),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  thread: one(threads, {
    fields: [messages.threadId],
    references: [threads.id],
  }),
  user: one(users, {
    fields: [messages.userId],
    references: [users.id],
  }),
}));

export const followsRelations = relations(follows, ({ one }) => ({
  follower: one(users, {
    fields: [follows.followerId],
    references: [users.id],
    relationName: "follower",
  }),
  followee: one(users, {
    fields: [follows.followeeId],
    references: [users.id],
    relationName: "followee",
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
  relatedMatch: one(matches, {
    fields: [notifications.relatedMatchId],
    references: [matches.id],
  }),
  relatedUser: one(users, {
    fields: [notifications.relatedUserId],
    references: [users.id],
  }),
}));

// ML System Tables

// Model predictions raw - stores pre-calibration probabilities for training
export const modelPredictionsRaw = pgTable("model_predictions_raw", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  modelVersion: varchar("model_version").notNull(),
  season: varchar("season").notNull(), // e.g., "2024-25"
  pRaw: real("p_raw").notNull(), // Pre-calibration home win probability (0-1)
  yActual: boolean("y_actual").notNull(), // Actual outcome: true = home won, false = away won
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_predictions_raw_model_season").on(table.modelVersion, table.season),
  index("idx_predictions_raw_created").on(table.createdAt),
]);

export type ModelPredictionRaw = typeof modelPredictionsRaw.$inferSelect;
export type InsertModelPredictionRaw = typeof modelPredictionsRaw.$inferInsert;

// Calibration isotonic - stores isotonic regression mapping for calibration
export const calibrationIsotonic = pgTable("calibration_isotonic", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  modelVersion: varchar("model_version").notNull(),
  season: varchar("season").notNull(),
  pIn: real("p_in").notNull(), // Input probability breakpoint
  pOut: real("p_out").notNull(), // Calibrated output probability
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_calib_model_season_pin").on(table.modelVersion, table.season, table.pIn),
]);

export type CalibrationIsotonic = typeof calibrationIsotonic.$inferSelect;
export type InsertCalibrationIsotonic = typeof calibrationIsotonic.$inferInsert;

// Model metrics daily - stores daily performance metrics
export const modelMetricsDaily = pgTable("model_metrics_daily", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  modelVersion: varchar("model_version").notNull(),
  season: varchar("season").notNull(),
  metricDate: varchar("metric_date").notNull(), // YYYY-MM-DD
  brier: real("brier").notNull(), // Brier score (lower = better, 0-1)
  logloss: real("logloss").notNull(), // Log loss (lower = better)
  n: integer("n").notNull(), // Number of predictions
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  unique("unique_model_season_date").on(table.modelVersion, table.season, table.metricDate),
  index("idx_metrics_model_season").on(table.modelVersion, table.season),
]);

export type ModelMetricsDaily = typeof modelMetricsDaily.$inferSelect;
export type InsertModelMetricsDaily = typeof modelMetricsDaily.$inferInsert;

// Team Elo daily - stores Elo ratings over time (Phase 2)
export const teamEloDaily = pgTable("team_elo_daily", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  teamId: varchar("team_id").notNull().references(() => teams.id),
  date: varchar("date").notNull(), // YYYY-MM-DD
  season: varchar("season").notNull(), // e.g., "2024-25"
  eloPre: real("elo_pre").notNull(), // Elo before games on this date
  eloPost: real("elo_post").notNull(), // Elo after games on this date
  homeAdvEst: real("home_adv_est").notNull().default(0), // Estimated home court advantage
  gamesPlayed: integer("games_played").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  unique("unique_team_date").on(table.teamId, table.date),
  index("idx_elo_team_season").on(table.teamId, table.season),
  index("idx_elo_date").on(table.date),
]);

export type TeamEloDaily = typeof teamEloDaily.$inferSelect;
export type InsertTeamEloDaily = typeof teamEloDaily.$inferInsert;

// Feature audit - snapshots all features used for each prediction (Phase 3)
export const featureAudit = pgTable("feature_audit", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  modelVersion: varchar("model_version").notNull(),
  features: jsonb("features").notNull(), // All features used for prediction
  probRaw: real("prob_raw").notNull(), // Raw probability before calibration
  probCalibrated: real("prob_calibrated").notNull(), // Calibrated probability shown to users
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_feature_audit_match").on(table.matchId),
  index("idx_feature_audit_model").on(table.modelVersion),
]);

export type FeatureAudit = typeof featureAudit.$inferSelect;
export type InsertFeatureAudit = typeof featureAudit.$inferInsert;

// Model coefficients - stores learned weights from logistic regression (Phase 3)
export const modelCoeffs = pgTable("model_coeffs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  modelVersion: varchar("model_version").notNull(),
  season: varchar("season").notNull(),
  coef: jsonb("coef").notNull(), // Learned feature coefficients
  calibration: jsonb("calibration"), // Optional calibration metadata
  trainedOn: integer("trained_on").notNull(), // Number of samples used for training
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("unique_model_coeff_season").on(table.modelVersion, table.season),
  index("idx_coeffs_model").on(table.modelVersion),
]);

export type ModelCoeffs = typeof modelCoeffs.$inferSelect;
export type InsertModelCoeffs = typeof modelCoeffs.$inferInsert;

// Team performance metrics - aggregated from player stats for enhanced predictions
export const teamPerformanceMetrics = pgTable("team_performance_metrics", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  teamId: varchar("team_id").notNull().references(() => teams.id),
  season: varchar("season").notNull(),
  gameWindow: integer("game_window").notNull(), // 5, 10, or 15 games
  gamesAnalyzed: integer("games_analyzed").notNull(),
  
  // Offensive metrics
  offensiveRating: real("offensive_rating").notNull(),
  trueShootingPct: real("true_shooting_pct").notNull(),
  effectiveFieldGoalPct: real("effective_field_goal_pct").notNull(),
  
  // Defensive metrics
  defensiveRating: real("defensive_rating").notNull(),
  
  // Rebounding
  offensiveReboundPct: real("offensive_rebound_pct").notNull(),
  defensiveReboundPct: real("defensive_rebound_pct").notNull(),
  totalReboundPct: real("total_rebound_pct").notNull(),
  
  // Ball security
  turnoverRate: real("turnover_rate").notNull(),
  assistToTurnoverRatio: real("assist_to_turnover_ratio").notNull(),
  
  // Depth metrics
  benchPointsPct: real("bench_points_pct").notNull(),
  benchMinutesPct: real("bench_minutes_pct").notNull(),
  depthScore: real("depth_score").notNull(),
  
  // Pace
  pace: real("pace").notNull(),
  
  // Recent form
  recentFormScore: real("recent_form_score").notNull(),
  
  // Metadata
  calculatedAt: timestamp("calculated_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_team_metrics_team_window").on(table.teamId, table.gameWindow),
  index("idx_team_metrics_season").on(table.season),
  unique("unique_team_window_season").on(table.teamId, table.gameWindow, table.season),
]);

export type TeamPerformanceMetrics = typeof teamPerformanceMetrics.$inferSelect;
export type InsertTeamPerformanceMetrics = typeof teamPerformanceMetrics.$inferInsert;

export const insertTeamPerformanceMetricsSchema = createInsertSchema(teamPerformanceMetrics);
export const selectTeamPerformanceMetricsSchema = createSelectSchema(teamPerformanceMetrics);

// Monthly winners table (permanent record of monthly competition winners)
export const monthlyWinners = pgTable("monthly_winners", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  monthStartDate: timestamp("month_start_date").notNull(),
  monthEndDate: timestamp("month_end_date").notNull(),
  userId: varchar("user_id").notNull().references(() => users.id),
  username: varchar("username").notNull(),
  rank: varchar("rank").notNull(),
  stars: integer("stars").notNull(),
  prizeAmount: real("prize_amount"),
  isPremium: boolean("is_premium").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

export type MonthlyWinner = typeof monthlyWinners.$inferSelect;
export type InsertMonthlyWinner = typeof monthlyWinners.$inferInsert;

// Daily challenges table (defines available challenges)
export const dailyChallenges = pgTable("daily_challenges", {
  id: varchar("id").primaryKey(),
  title: varchar("title").notNull(),
  description: text("description").notNull(),
  bonusStars: integer("bonus_stars").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  isLegacy: boolean("is_legacy").notNull().default(false), // Season 1 confidence-based challenges
  season: integer("season").default(2), // null=all seasons, 1=Season 1, 2=Season 2
});

export type DailyChallenge = typeof dailyChallenges.$inferSelect;
export type InsertDailyChallenge = typeof dailyChallenges.$inferInsert;

// User daily challenge progress (tracks completion per user per day)
export const userDailyChallengeProgress = pgTable("user_daily_challenge_progress", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  challengeId: varchar("challenge_id").notNull().references(() => dailyChallenges.id),
  challengeDate: timestamp("challenge_date").notNull(), // Date this challenge is for (ET midnight)
  progress: integer("progress").notNull().default(0), // e.g., 2/3 correct picks
  target: integer("target").notNull(), // e.g., 3 total picks needed
  isCompleted: boolean("is_completed").notNull().default(false),
  completedAt: timestamp("completed_at"),
  bonusStarsAwarded: integer("bonus_stars_awarded").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_user_daily_challenge_date").on(table.userId, table.challengeDate),
  unique("unique_user_challenge_date").on(table.userId, table.challengeId, table.challengeDate),
]);

export type UserDailyChallengeProgress = typeof userDailyChallengeProgress.$inferSelect;
export type InsertUserDailyChallengeProgress = typeof userDailyChallengeProgress.$inferInsert;

// Bounties table (Season 2 system - replaces daily challenges)
export const bounties = pgTable("bounties", {
  id: varchar("id").primaryKey(),
  name: varchar("name").notNull(),
  description: text("description").notNull(),
  criteriaJson: jsonb("criteria_json").notNull(), // Stores bounty completion criteria
  difficulty: varchar("difficulty").notNull(), // "EASY", "MEDIUM", "HARD"
  rewardType: varchar("reward_type").notNull(), // "COMMON" (70%) or "RARE" (30%)
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

export type Bounty = typeof bounties.$inferSelect;
export type InsertBounty = typeof bounties.$inferInsert;

// Daily bounty offers (global rotation - same 4 bounties for all users each day)
export const dailyBountyOffers = pgTable("daily_bounty_offers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  date: varchar("date").notNull(), // YYYY-MM-DD in ET timezone
  bountyId: varchar("bounty_id").notNull().references(() => bounties.id),
  slot: integer("slot").notNull(), // 1-4 (position in daily offer)
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_daily_bounty_date").on(table.date),
  unique("unique_date_slot").on(table.date, table.slot),
]);

export type DailyBountyOffer = typeof dailyBountyOffers.$inferSelect;
export type InsertDailyBountyOffer = typeof dailyBountyOffers.$inferInsert;

// User bounties (tracks user selection and progress)
export const userBounties = pgTable("user_bounties", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  bountyId: varchar("bounty_id").notNull().references(() => bounties.id),
  date: varchar("date").notNull(), // YYYY-MM-DD in ET timezone
  slot: integer("slot").notNull().default(1), // 1 for free users, 1 or 2 for premium users
  status: varchar("status").notNull().default("PENDING"), // "PENDING", "COMPLETED", "FAILED", "EXPIRED"
  progressJson: jsonb("progress_json"), // Stores progress data (e.g., {correctPicks: 2, targetPicks: 3})
  powerUpAwarded: varchar("power_up_awarded"), // Type of power-up awarded on completion
  cosmeticAwarded: varchar("cosmetic_awarded"), // Cosmetic ID awarded on completion (premium users only)
  rewardGrantedAt: timestamp("reward_granted_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_user_bounty_date").on(table.userId, table.date),
  index("idx_user_bounty_status").on(table.status),
  unique("unique_user_bounty_date_slot").on(table.userId, table.date, table.slot), // Free users: slot 1 only, Premium: slots 1-2
]);

export type UserBounty = typeof userBounties.$inferSelect;
export type InsertUserBounty = typeof userBounties.$inferInsert;

// User power-ups table (tracks premium tactical power-up usage per week/day)
export const userPowerUps = pgTable("user_power_ups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  powerUpType: varchar("power_up_type").notNull(), // "SAFETY_NET" for premium users
  weekStartDate: timestamp("week_start_date").notNull(),
  usedCount: integer("used_count").notNull().default(0),
  maxCount: integer("max_count").notNull(), // Weekly limit
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_user_powerups_week").on(table.userId, table.weekStartDate),
  unique("unique_user_powerup_week").on(table.userId, table.powerUpType, table.weekStartDate),
]);

export type UserPowerUp = typeof userPowerUps.$inferSelect;
export type InsertUserPowerUp = typeof userPowerUps.$inferInsert;

// Power-up inventory table (tracks earned power-ups for free users with weekly reset)
export const powerUpInventory = pgTable("power_up_inventory", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  powerUpType: varchar("power_up_type").notNull(), // "ANALYSIS_PEEK", "ANALYSIS_DAY_PASS", "CONSENSUS_PEEK", "CONSENSUS_DAY_PASS", "SECOND_CHANCE"
  count: integer("count").notNull().default(0), // How many of this power-up the user has
  weekStartDate: timestamp("week_start_date").notNull(), // Week this inventory belongs to (resets Sunday 11:59 PM ET)
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_powerup_inventory_user_week").on(table.userId, table.weekStartDate),
  unique("unique_user_powerup_inventory_week").on(table.userId, table.powerUpType, table.weekStartDate),
]);

export type PowerUpInventory = typeof powerUpInventory.$inferSelect;
export type InsertPowerUpInventory = typeof powerUpInventory.$inferInsert;

// Day pass activations table (tracks active day passes with expiration)
export const dayPassActivations = pgTable("day_pass_activations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  powerUpType: varchar("power_up_type").notNull(), // "ANALYSIS_DAY_PASS" or "CONSENSUS_DAY_PASS"
  activatedAt: timestamp("activated_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at").notNull(), // 11:59 PM ET on the day of activation
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_day_pass_user_type").on(table.userId, table.powerUpType),
  index("idx_day_pass_expiry").on(table.expiresAt),
]);

export type DayPassActivation = typeof dayPassActivations.$inferSelect;
export type InsertDayPassActivation = typeof dayPassActivations.$inferInsert;

// Match peek tracking (tracks which matches users have used peek power-ups on)
export const matchPeekUsage = pgTable("match_peek_usage", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  powerUpType: varchar("power_up_type").notNull(), // "ANALYSIS_PEEK" or "CONSENSUS_PEEK"
  usedAt: timestamp("used_at").notNull().defaultNow(),
}, (table) => [
  index("idx_match_peek_user_match").on(table.userId, table.matchId),
  unique("unique_user_match_peek_type").on(table.userId, table.matchId, table.powerUpType),
]);

export type MatchPeekUsage = typeof matchPeekUsage.$inferSelect;
export type InsertMatchPeekUsage = typeof matchPeekUsage.$inferInsert;

// Power-up activations table (tracks which picks have power-ups applied)
export const powerUpActivations = pgTable("power_up_activations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  pickId: varchar("pick_id").notNull().references(() => picks.id),
  powerUpType: varchar("power_up_type").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  unique("unique_pick_powerup").on(table.pickId),
]);

export type PowerUpActivation = typeof powerUpActivations.$inferSelect;
export type InsertPowerUpActivation = typeof powerUpActivations.$inferInsert;

// Power-up usage log (tracks all power-up usage for analytics and daily limits)
export const powerUpUsageLog = pgTable("power_up_usage_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  powerUpType: varchar("power_up_type").notNull(), // Type of power-up used
  matchId: varchar("match_id"), // Optional: which match it was used on (null for day passes)
  usedAt: timestamp("used_at").notNull().defaultNow(),
}, (table) => [
  index("idx_powerup_usage_user_date").on(table.userId, table.usedAt),
  index("idx_powerup_usage_type").on(table.powerUpType),
]);

export type PowerUpUsageLog = typeof powerUpUsageLog.$inferSelect;
export type InsertPowerUpUsageLog = typeof powerUpUsageLog.$inferInsert;
