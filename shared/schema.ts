import { sql } from 'drizzle-orm';
import { relations } from 'drizzle-orm';
import {
  index,
  jsonb,
  pgTable,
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
  rank: varchar("rank").notNull().default("Rookie"),
  stars: integer("stars").notNull().default(0),
  bestStreak: integer("best_streak").notNull().default(0),
  currentStreak: integer("current_streak").notNull().default(0),
  emailVerified: boolean("email_verified").notNull().default(false),
  country: varchar("country"),
  emailNotifications: boolean("email_notifications").notNull().default(true),
  notifyRankUp: boolean("notify_rank_up").notNull().default(true),
  notifyAchievement: boolean("notify_achievement").notNull().default(true),
  notifyMatchStart: boolean("notify_match_start").notNull().default(true),
  notifyFollowerPick: boolean("notify_follower_pick").notNull().default(true),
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

// Predictions table
export const predictions = pgTable("predictions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().unique().references(() => matches.id),
  machinePick: varchar("machine_pick").notNull(),
  confidencePct: integer("confidence_pct").notNull(),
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
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  uniqueUserMatch: unique().on(table.matchId, table.userId),
}));

export type Pick = typeof picks.$inferSelect;
export type InsertPick = typeof picks.$inferInsert;

export const insertPickSchema = createInsertSchema(picks, {
  choice: z.enum(["AGREE", "DISAGREE", "HOME", "AWAY", "DRAW"]),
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

export type AnalyticsLearning = typeof analyticsLearnings.$inferSelect;
export type InsertAnalyticsLearning = typeof analyticsLearnings.$inferInsert;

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
