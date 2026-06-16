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
  bigint,
  text,
  unique,
  primaryKey,
  real,
  serial,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";

// Enums
// Note: confidence levels removed in Phase 1 simplification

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
  losingStreak: integer("losing_streak").notNull().default(0),
  activityStreak: integer("activity_streak").notNull().default(0),
  bestActivityStreak: integer("best_activity_streak").notNull().default(0),
  lastPickDate: text("last_pick_date"), // ET date string e.g. "2026-04-13"
  streakProtectionsUsedToday: integer("streak_protections_used_today").notNull().default(0),
  lastPowerUpReset: timestamp("last_power_up_reset").defaultNow(),
  emailVerified: boolean("email_verified").notNull().default(false),
  country: varchar("country"),
  emailNotifications: boolean("email_notifications").notNull().default(true),
  notifyRankUp: boolean("notify_rank_up").notNull().default(true),
  notifyAchievement: boolean("notify_achievement").notNull().default(true),
  notifyMatchStart: boolean("notify_match_start").notNull().default(true),
  notifyFollowerPick: boolean("notify_follower_pick").notNull().default(true),
  lastBountyCompletionDate: timestamp("last_bounty_completion_date"), // Track when user last completed daily bounty
  lastBountyDateKey: varchar("last_bounty_date_key"), // ET date key (YYYY-MM-DD) for atomic completion check
  isAdmin: boolean("is_admin").notNull().default(false),
  isSuperAdmin: boolean("is_super_admin").notNull().default(false),
  isModerator: boolean("is_moderator").notNull().default(false),
  isAnalyst: boolean("is_analyst").notNull().default(false),
  subscriptionStatus: varchar("subscription_status").notNull().default("free"),
  subscriptionTier: varchar("subscription_tier"),
  subscriptionExpiresAt: timestamp("subscription_expires_at"),
  stripeCustomerId: varchar("stripe_customer_id"),
  stripeSubscriptionId: varchar("stripe_subscription_id"),
  isBanned: boolean("is_banned").notNull().default(false),
  bannedReason: text("banned_reason"),
  bannedAt: timestamp("banned_at"),
  currentWeeklyChampion: boolean("current_weekly_champion").notNull().default(false),
  currentMonthlyChampion: boolean("current_monthly_champion").notNull().default(false),
  referralCode: varchar("referral_code").unique(), // Unique 6-8 char code for sharing
  referredBy: varchar("referred_by"), // User ID of who referred this user
  referralBonusClaimed: boolean("referral_bonus_claimed").notNull().default(false), // Has user claimed their 1-star signup bonus
  emailVerificationCode: varchar("email_verification_code"), // 6-digit OTP sent on signup
  emailVerificationCodeExpiresAt: timestamp("email_verification_code_expires_at"), // OTP expiry (15 min)
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false), // Email OTP on every login
  welcomeEmailSent: boolean("welcome_email_sent").notNull().default(false), // One-time welcome email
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

// Role invite codes — admin generates a one-time code for a specific user to claim a role
export const roleInviteCodes = pgTable("role_invite_codes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: varchar("code").notNull().unique(),
  role: varchar("role").notNull(), // "admin" | "moderator"
  assignedToUserId: varchar("assigned_to_user_id").notNull().references(() => users.id),
  createdBy: varchar("created_by").notNull().references(() => users.id),
  used: boolean("used").notNull().default(false),
  usedAt: timestamp("used_at"),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export type RoleInviteCode = typeof roleInviteCodes.$inferSelect;
export type InsertRoleInviteCode = typeof roleInviteCodes.$inferInsert;
export const insertRoleInviteCodeSchema = createInsertSchema(roleInviteCodes).omit({ id: true, createdAt: true });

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

// Venue geocoding — used to fetch weather for outdoor matches
export const venueLocations = pgTable("venue_locations", {
  id: serial("id").primaryKey(),
  venueName: varchar("venue_name").notNull(),
  league: varchar("league").notNull(),
  latitude: real("latitude").notNull(),
  longitude: real("longitude").notNull(),
  isDome: boolean("is_dome").default(false),
  altitudeM: integer("altitude_m").default(0),
  parkFactor: real("park_factor").default(1.0),
}, (table) => [
  unique("uniq_venue_league").on(table.venueName, table.league),
]);

export const insertVenueLocationSchema = createInsertSchema(venueLocations).omit({ id: true });
export type InsertVenueLocation = z.infer<typeof insertVenueLocationSchema>;
export type VenueLocation = typeof venueLocations.$inferSelect;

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
  venue: varchar("venue"), // Stadium/venue name (from ESPN/API response)
  // Weather data — populated for outdoor sports (NFL/MLB/EPL/AFL) at prediction time
  weatherTempC: real("weather_temp_c"),
  weatherPrecipMm: real("weather_precip_mm"),
  weatherWindKph: real("weather_wind_kph"),
  weatherWindDir: integer("weather_wind_dir"),
  weatherConditions: varchar("weather_conditions"), // 'clear' | 'rain' | 'snow' | 'windy' | 'cold'
  isDomeGame: boolean("is_dome_game"),
  lineupSnapshot: text("lineup_snapshot"), // JSON: { home: InjuryReport[], away: InjuryReport[], capturedAt: string }
  pickChangeAllowedUntil: timestamp("pick_change_allowed_until"), // Non-null = re-vote window is open for this match
  oddsReadyNotifiedAt: timestamp("odds_ready_notified_at"), // Non-null = premium odds-ready notification already sent
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_matches_home_team").on(table.homeTeamId),
  index("idx_matches_away_team").on(table.awayTeamId),
  index("idx_matches_status").on(table.status),
  index("idx_matches_start_time").on(table.startTime),
]);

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
// One persistent record per player per team; updated by moderators after each match via player_impact_jobs
export const playerImpact = pgTable("player_impact", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  teamId: varchar("team_id").notNull().references(() => teams.id),
  playerName: varchar("player_name").notNull(),
  position: varchar("position", { length: 30 }), // PG, SG, SF, PF, C, GK, DEF, MID, ATK, QB, etc.
  playerApiId: varchar("player_api_id"), // External API ID for tracking
  
  // Game context
  matchId: varchar("match_id").references(() => matches.id),
  gameDate: timestamp("game_date").notNull(),
  
  // Availability
  status: varchar("status").notNull().default("ACTIVE"), // 'ACTIVE', 'OUT', 'QUESTIONABLE', 'DOUBTFUL'
  injuryDescription: text("injury_description"),
  
  // Staff-entered rating (1-10)
  rating: real("rating"),
  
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
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("uniq_player_team_name").on(table.teamId, table.playerName),
  index("idx_player_impact_team_date").on(table.teamId, table.gameDate),
  index("idx_player_impact_match").on(table.matchId),
  index("idx_player_impact_status").on(table.status),
]);

export type PlayerImpact = typeof playerImpact.$inferSelect;
export type InsertPlayerImpact = typeof playerImpact.$inferInsert;

// ── Player Impact Workflow System ─────────────────────────────────────────────

// Jobs auto-created when a non-NBA match goes FINAL (one per team)
export const playerImpactJobs = pgTable("player_impact_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  teamId: varchar("team_id").notNull().references(() => teams.id),
  league: varchar("league", { length: 10 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default("PENDING"), // PENDING | COMPLETED
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedBy: varchar("completed_by").references(() => users.id),
  completedAt: timestamp("completed_at"),
}, (table) => [
  unique("uniq_player_impact_job").on(table.matchId, table.teamId),
  index("idx_player_impact_jobs_status").on(table.status),
  index("idx_player_impact_jobs_match").on(table.matchId),
]);

export type PlayerImpactJob = typeof playerImpactJobs.$inferSelect;
export type InsertPlayerImpactJob = typeof playerImpactJobs.$inferInsert;

// Audit trail for player roster edits and job completions
export const playerImpactAudit = pgTable("player_impact_audit", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  jobId: varchar("job_id").references(() => playerImpactJobs.id),
  playerImpactId: varchar("player_impact_id").references(() => playerImpact.id),
  action: varchar("action", { length: 30 }).notNull(), // PLAYER_ADDED | PLAYER_UPDATED | JOB_COMPLETED
  performedBy: varchar("performed_by").notNull().references(() => users.id),
  performedAt: timestamp("performed_at").defaultNow().notNull(),
  summary: text("summary"),
});

export type PlayerImpactAuditEntry = typeof playerImpactAudit.$inferSelect;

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

  // AFL-specific stats
  disposals: integer("disposals"),
  kicks: integer("kicks"),
  handballs: integer("handballs"),
  marks: integer("marks"),
  behinds: integer("behinds"),
  hitOuts: integer("hit_outs"),

  // NFL-specific stats
  passingYards: integer("passing_yards"),
  passingTouchdowns: integer("passing_touchdowns"),
  passAttempts: integer("pass_attempts"),
  passCompletions: integer("pass_completions"),
  interceptionsThrown: integer("interceptions_thrown"),
  rushingYards: integer("rushing_yards"),
  rushingTouchdowns: integer("rushing_touchdowns"),
  rushingAttempts: integer("rushing_attempts"),
  receivingYards: integer("receiving_yards"),
  receivingTouchdowns: integer("receiving_touchdowns"),
  receptions: integer("receptions"),
  targets: integer("targets"),
  // Sacks is `real` (Postgres float4) because ESPN reports half-sacks
  // (0.5, 1.5) when two defenders share a sack. Storing as integer would
  // round to whole numbers and distort per-game defender impact stats.
  sacks: real("sacks"),

  // MLB-specific stats (batting)
  atBats: integer("at_bats"),
  hits: integer("hits"),
  runs: integer("runs"),
  rbi: integer("rbi"),
  homeRuns: integer("home_runs"),
  walks: integer("walks"),
  strikeoutsBatter: integer("strikeouts_batter"),
  stolenBases: integer("stolen_bases"),
  // MLB pitching
  inningsPitched: varchar("innings_pitched"),
  earnedRuns: integer("earned_runs"),
  strikeoutsPitcher: integer("strikeouts_pitcher"),
  walksPitcher: integer("walks_pitcher"),
  hitsAllowed: integer("hits_allowed"),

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
  analyticsWinProb: real("analytics_win_prob"), // Analytics engine home win probability (0-1), stored for v3.0-analytics training
  analysisAt: timestamp("analysis_at").notNull(),
  modelVersion: varchar("model_version").notNull(),
  rationaleBullets: jsonb("rationale_bullets").notNull(),
  fullAnalysis: text("full_analysis"),
  sources: jsonb("sources").notNull(),
  contentHash: varchar("content_hash").notNull(),
  leagueInjuries: jsonb("league_injuries"),
  createdAt: timestamp("created_at").defaultNow(),
  // Crowd consensus snapshot — captured at grading time (final pick count)
  crowdAgreePercent: integer("crowd_agree_percent"), // % who picked AGREE (0-100)
  crowdTotalPicks: integer("crowd_total_picks"),     // total community picks at grading
  // Odds data freshness — timestamp of the odds_log entry used when this prediction was generated
  oddsLoggedAt: timestamp("odds_logged_at"),
  // Serialized 23-dim feature vector (named keys) — stored for audit trail and backtesting
  featureVector: jsonb("feature_vector"),
  // Which calibration curve was applied: "league" = league-specific PAV curve; "global" = global fallback
  calibrationScope: varchar("calibration_scope"),
  // Count of past matchups (predictions + grading) injected into the LLM prompt as context.
  // Used to surface a "Limited history" / "No prior matchups" warning in the UI when low.
  historicalSampleSize: integer("historical_sample_size"),
  // Confidence the user actually sees BEFORE the late-stage shrinkage step.
  // Null when no shrinkage was applied (i.e. confidencePct == preShrinkageConfidencePct).
  preShrinkageConfidencePct: integer("pre_shrinkage_confidence_pct"),
  // How many points were shaved off `preShrinkageConfidencePct` to reach the
  // displayed `confidencePct`. Always positive (shrinkage only reduces). Null
  // when no shrinkage was applied.
  confidenceShrinkagePct: integer("confidence_shrinkage_pct"),
});

export type Prediction = typeof predictions.$inferSelect;
export type InsertPrediction = typeof predictions.$inferInsert;

// Prop Tips table - one prop tip per match (any supported league)
export const propTips = pgTable("prop_tips", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().unique().references(() => matches.id),
  playerName: varchar("player_name").notNull(),
  market: varchar("market").notNull(), // "points", "rebounds", "assists", "threes"
  line: real("line").notNull(), // e.g., 25.5
  pick: varchar("pick").notNull(), // "OVER" or "UNDER"
  odds: integer("odds").notNull(), // American odds for the pick
  confidence: integer("confidence").notNull(), // Calibrated AI confidence 50-100 (the value users see)
  rawConfidence: integer("raw_confidence"), // Pre-calibration heuristic confidence (57/65/72/78); null for tips emitted before calibration shipped
  calibrationScope: varchar("calibration_scope"), // "league" = trained on this league's tips; "global" = pooled fallback; "raw" = no calibration applied (insufficient samples)
  rationale: text("rationale").notNull(), // Brief explanation
  playerRecentAvg: real("player_recent_avg"), // Player's recent average for this stat
  bookmaker: varchar("bookmaker"), // Source bookmaker
  edge: real("edge"), // Signed edge in stat units at time of pick: projection − chosen book's line. Null for legacy rows.
  result: varchar("result"), // "WIN", "LOSS", "PUSH", or null if not graded
  actualValue: real("actual_value"), // Actual stat value after game
  createdAt: timestamp("created_at").defaultNow(),
});

export type PropTip = typeof propTips.$inferSelect;
export type InsertPropTip = typeof propTips.$inferInsert;

export const insertPropTipSchema = createInsertSchema(propTips).omit({
  id: true,
  createdAt: true,
  result: true,
  actualValue: true,
});
export type InsertPropTipType = z.infer<typeof insertPropTipSchema>;

// Player Prop Lines — real bookmaker lines fetched from sportsbook public APIs
// (DraftKings, FanDuel, Sportsbet AU). One row per (match, normalized player
// name, market, bookmaker). The selection engine reads these when picking
// which prop tip to emit, applies an abstain rule, and persists the chosen
// bookmaker + odds back into prop_tips.
export const playerPropLines = pgTable("player_prop_lines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  playerNameNormalized: varchar("player_name_normalized").notNull(), // lowercase a-z only, see normalizePlayerName()
  playerNameDisplay: varchar("player_name_display").notNull(), // raw name from book, kept for debugging
  market: varchar("market").notNull(), // matches StatType: points, rebounds, assists, threes, goals, shots, disposals, tackles, passes, hockeyPts
  bookmaker: varchar("bookmaker").notNull(), // "DraftKings" | "FanDuel" | "Sportsbet AU"
  line: real("line").notNull(),
  overOdds: integer("over_odds").notNull(), // American odds for OVER side
  underOdds: integer("under_odds").notNull(), // American odds for UNDER side
  fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
}, (t) => ({
  matchPlayerMarketBookIdx: index("ppl_match_player_market_book_idx")
    .on(t.matchId, t.playerNameNormalized, t.market, t.bookmaker),
  fetchedAtIdx: index("ppl_fetched_at_idx").on(t.fetchedAt),
}));

export type PlayerPropLine = typeof playerPropLines.$inferSelect;
export type InsertPlayerPropLine = typeof playerPropLines.$inferInsert;

// Audit log of every sportsbook fetch *attempt*. Distinct from
// `player_prop_lines` because that table is delete-then-insert per
// (match,bookmaker) on each refresh, which would otherwise erase fetch
// history. We need durable history to enforce the "at most 2 fetches per
// match per book per day" throttle from the spec.
export const propLineFetchRuns = pgTable("prop_line_fetch_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  bookmaker: varchar("bookmaker").notNull(),
  windowLabel: varchar("window_label"), // "T-90" | "T-15" | "manual"
  linesReturned: integer("lines_returned").notNull().default(0),
  fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
}, (t) => ({
  matchBookFetchedIdx: index("plfr_match_book_fetched_idx")
    .on(t.matchId, t.bookmaker, t.fetchedAt),
}));

export type PropLineFetchRun = typeof propLineFetchRuns.$inferSelect;
export type InsertPropLineFetchRun = typeof propLineFetchRuns.$inferInsert;

// Spread Predictions table - AI-generated spread and totals predictions
export const spreadPredictions = pgTable("spread_predictions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().unique().references(() => matches.id),
  league: varchar("league").notNull(),
  predictedHomeScore: real("predicted_home_score").notNull(),
  predictedAwayScore: real("predicted_away_score").notNull(),
  predictedSpread: real("predicted_spread").notNull(), // Negative = home favored (e.g., -5.5)
  predictedTotal: real("predicted_total").notNull(), // Combined score prediction
  spreadConfidence: integer("spread_confidence").notNull(), // 50-100
  totalConfidence: integer("total_confidence").notNull(), // 50-100
  marketTotalLine: real("market_total_line"), // Market O/U line from odds API (e.g., 230.5)
  marketSpreadLine: real("market_spread_line"), // Market spread line from odds API (e.g., -5.5)
  aiTotalPick: varchar("ai_total_pick"), // AI's prediction: "OVER" or "UNDER" vs market line
  actualHomeScore: integer("actual_home_score"),
  actualAwayScore: integer("actual_away_score"),
  spreadResult: varchar("spread_result"), // "WON", "LOST", "PUSH", null = pending
  totalResult: varchar("total_result"), // "OVER_WON", "OVER_LOST", "UNDER_WON", "UNDER_LOST", "PUSH", null = pending
  spreadError: real("spread_error"), // Difference between predicted and actual margin
  totalError: real("total_error"), // Difference between predicted and actual total
  analysis: text("analysis"), // AI-generated analysis explaining key factors
  homeTeamForm: varchar("home_team_form"), // Recent form e.g. "W-W-L-W-W"
  awayTeamForm: varchar("away_team_form"), // Recent form e.g. "L-W-L-W-L"
  keyFactors: text("key_factors"), // JSON array of key factors
  injuries: text("injuries"), // JSON array of injury impacts
  h2hSummary: varchar("h2h_summary"), // Head-to-head summary
  modelVersion: varchar("model_version").notNull().default("1.0"),
  closingMarketSpread: real("closing_market_spread"),
  clvSpread: real("clv_spread"),
  closingCapturedAt: timestamp("closing_captured_at"),
  createdAt: timestamp("created_at").defaultNow(),
  gradedAt: timestamp("graded_at"),
});

export type SpreadPrediction = typeof spreadPredictions.$inferSelect;
export type InsertSpreadPrediction = typeof spreadPredictions.$inferInsert;

export const insertSpreadPredictionSchema = createInsertSchema(spreadPredictions).omit({
  id: true,
  createdAt: true,
  actualHomeScore: true,
  actualAwayScore: true,
  spreadResult: true,
  totalResult: true,
  spreadError: true,
  totalError: true,
  gradedAt: true,
});
export type InsertSpreadPredictionType = z.infer<typeof insertSpreadPredictionSchema>;

// Picks table
export const picks = pgTable("picks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  choice: varchar("choice").notNull(),
  usedTripleThreat: boolean("used_triple_threat").notNull().default(false),
  usedStreakProtection: boolean("used_streak_protection").notNull().default(false),
  usedSecondChance: boolean("used_second_chance").notNull().default(false),
  usedInsightPeek: boolean("used_insight_peek").notNull().default(false),
  usedConsensusPeek: boolean("used_consensus_peek").notNull().default(false),
  usedSafetyNet: boolean("used_safety_net").notNull().default(false),
  updatedAt: timestamp("updated_at"), // null = pick never changed; set when user re-votes during lineup-change window
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  uniqueUserMatch: unique().on(table.matchId, table.userId),
  idxPicksUserId: index("idx_picks_user_id").on(table.userId),
}));

export type Pick = typeof picks.$inferSelect;
export type InsertPick = typeof picks.$inferInsert;

export const insertPickSchema = createInsertSchema(picks, {
  choice: z.enum(["AGREE", "DISAGREE", "HOME", "AWAY", "DRAW"]),
  usedTripleThreat: z.boolean().optional().default(false),
  usedStreakProtection: z.boolean().optional().default(false),
  usedSecondChance: z.boolean().optional().default(false),
  usedInsightPeek: z.boolean().optional().default(false),
  usedConsensusPeek: z.boolean().optional().default(false),
  usedSafetyNet: z.boolean().optional().default(false),
}).omit({ id: true, createdAt: true, userId: true });

// Grading table
export const grading = pgTable("grading", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().unique().references(() => matches.id),
  isMachineCorrect: boolean("is_machine_correct").notNull(),
  postMortemAnalysis: text("post_mortem_analysis"),
  // Players named in pre-match analysis but missing from the actual box score, plus
  // any pre-generation wrong-team / unknown-name violations the validator caught.
  // Shape: Array<{ playerName: string, kind: "named_but_dnp" | "wrong_team" | "unknown", note?: string }>
  wrongPlayerAttributions: jsonb("wrong_player_attributions"),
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
  matchId: varchar("match_id").references(() => matches.id), // Source match for this memory (null for FBref-seeded memories)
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
  metadata: jsonb("metadata"), // For storing multiplier info, etc.
  createdAt: timestamp("created_at").defaultNow(),
});

export type PointsLedger = typeof pointsLedger.$inferSelect;
export type InsertPointsLedger = typeof pointsLedger.$inferInsert;

// User period multipliers table - Phase 1: Stores daily frozen multipliers
export const userPeriodMultipliers = pgTable("user_period_multipliers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  period: varchar("period").notNull(), // "weekly" or "monthly"
  effectiveDate: timestamp("effective_date").notNull(), // Date this multiplier applies (ET midnight)
  multiplier: real("multiplier").notNull(), // 1.0, 1.08, 1.15, etc.
  rank: integer("rank"), // User's rank at freeze time
  picksCount: integer("picks_count").notNull().default(0), // Picks made in period to qualify
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_user_period_mult_lookup").on(table.userId, table.period, table.effectiveDate),
  unique("unique_user_period_date").on(table.userId, table.period, table.effectiveDate),
]);

export type UserPeriodMultiplier = typeof userPeriodMultipliers.$inferSelect;
export type InsertUserPeriodMultiplier = typeof userPeriodMultipliers.$inferInsert;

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
  postAsRole: varchar("post_as_role"), // "admin" | "moderator" | null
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
  yActual: boolean("y_actual"), // Actual outcome: true = home won, false = away won. Null until match is graded.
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
  league: varchar("league"), // NULL = global curve; "NBA"/"EPL" etc = league-specific curve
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
  league: varchar("league").notNull().default("NBA"), // Per-sport weight storage (Task #121)
  coef: jsonb("coef").notNull(), // Learned feature coefficients
  calibration: jsonb("calibration"), // Optional calibration metadata
  trainedOn: integer("trained_on").notNull(), // Number of samples used for training
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("unique_model_coeff_season").on(table.modelVersion, table.season, table.league),
  index("idx_coeffs_model").on(table.modelVersion),
]);

export type ModelCoeffs = typeof modelCoeffs.$inferSelect;
export type InsertModelCoeffs = typeof modelCoeffs.$inferInsert;

// Coefficient history — append-only snapshots written after every training run (Task #253)
// NEVER upsert this table. Each training run inserts a new row. Pure history log.
// Cost: ~10 rows/day. Missing today's run cannot be recovered.
// Matches task spec: league, trained_at, trained_on, coefficients.
export const modelCoeffsHistory = pgTable("model_coeffs_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  league: varchar("league").notNull(),
  trainedAt: timestamp("trained_at").defaultNow().notNull(),
  trainedOn: integer("trained_on").notNull(),
  coefficients: jsonb("coefficients").notNull(),
}, (table) => [
  index("idx_coeffs_history_league").on(table.league, table.trainedAt),
]);

export type ModelCoeffsHistory = typeof modelCoeffsHistory.$inferSelect;
export type InsertModelCoeffsHistory = typeof modelCoeffsHistory.$inferInsert;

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

// Daily challenges table (defines available challenges/bounties)
export const dailyChallenges = pgTable("daily_challenges", {
  id: varchar("id").primaryKey(),
  title: varchar("title").notNull(),
  description: text("description").notNull(),
  bonusStars: integer("bonus_stars").notNull().default(0), // Legacy - now using power-up rewards
  rewardType: varchar("reward_type").default("power_up"), // "power_up" or "stars" (legacy)
  rewardRarity: varchar("reward_rarity"), // "common", "rare", "epic"
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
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

// User power-ups table (tracks power-up usage per week - LEGACY for old power-ups)
export const userPowerUps = pgTable("user_power_ups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  powerUpType: varchar("power_up_type").notNull(), // "DOUBLE_DOWN", "SAFETY_NET", "ORACLE_MODE", "PERFECT_WEEK"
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

// Power-up inventory table (new system - tracks owned power-ups as inventory items)
export const powerUpInventory = pgTable("power_up_inventory", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  powerUpType: varchar("power_up_type").notNull(), // "second_chance", "insight_peek", "consensus_peek", etc.
  quantity: integer("quantity").notNull().default(0),
  grantedAt: timestamp("granted_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_powerup_inventory_user").on(table.userId),
  unique("unique_user_powerup_type").on(table.userId, table.powerUpType),
]);

export type PowerUpInventory = typeof powerUpInventory.$inferSelect;
export type InsertPowerUpInventory = typeof powerUpInventory.$inferInsert;

// User utility tier tracking (leaderboard-based allowances)
export const userUtilityTiers = pgTable("user_utility_tiers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  weekStartDate: timestamp("week_start_date").notNull(),
  tier: varchar("tier").notNull(), // "assist", "standard", "leader", "baseline"
  leaderboardPosition: integer("leaderboard_position"),
  leaderboardTotal: integer("leaderboard_total"),
  calculatedAt: timestamp("calculated_at").defaultNow(),
}, (table) => [
  index("idx_utility_tier_user_week").on(table.userId, table.weekStartDate),
  unique("unique_user_week_tier").on(table.userId, table.weekStartDate),
]);

export type UserUtilityTier = typeof userUtilityTiers.$inferSelect;
export type InsertUserUtilityTier = typeof userUtilityTiers.$inferInsert;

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

// Social posts table (public feed for anonymous and authenticated users)
export const socialPosts = pgTable("social_posts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  authorId: varchar("author_id").references(() => users.id), // Nullable for anonymous posts
  username: varchar("username"), // Display name (can be "Anonymous" for guests)
  content: text("content").notNull(),
  upvotes: integer("upvotes").notNull().default(0),
  downvotes: integer("downvotes").notNull().default(0),
  parentId: varchar("parent_id").references((): any => socialPosts.id), // For threading/replies
  matchId: varchar("match_id").references(() => matches.id), // Nullable - when set, this is a match-specific comment
  isAnonymous: boolean("is_anonymous").notNull().default(false), // True when authenticated user posts anonymously
  postAsRole: varchar("post_as_role"), // "admin" | "moderator" | null — official role posting identity
  createdAt: timestamp("created_at").defaultNow(),
  deletedAt: timestamp("deleted_at"), // Soft delete timestamp
  deletedBy: varchar("deleted_by").references(() => users.id), // Admin who deleted it
  deletionReason: text("deletion_reason"), // Optional reason for deletion
}, (table) => [
  index("idx_social_posts_created").on(table.createdAt),
  index("idx_social_posts_parent").on(table.parentId),
  index("idx_social_posts_deleted").on(table.deletedAt),
  index("idx_social_posts_match").on(table.matchId),
]);

export type SocialPost = typeof socialPosts.$inferSelect;
export type InsertSocialPost = typeof socialPosts.$inferInsert;

// Social post votes table (track who voted on what)
export const socialPostVotes = pgTable("social_post_votes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  postId: varchar("post_id").notNull().references(() => socialPosts.id),
  userId: varchar("user_id").references(() => users.id), // Nullable for anonymous votes
  sessionId: varchar("session_id"), // Track anonymous voters by session
  voteType: varchar("vote_type").notNull(), // "up" or "down"
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_social_votes_post").on(table.postId),
  unique("unique_user_post_vote").on(table.userId, table.postId),
  unique("unique_session_post_vote").on(table.sessionId, table.postId),
]);

export type SocialPostVote = typeof socialPostVotes.$inferSelect;
export type InsertSocialPostVote = typeof socialPostVotes.$inferInsert;

// Moderator Tips table (manual betting tips with performance tracking)
export const moderatorTips = pgTable("moderator_tips", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  moderatorId: varchar("moderator_id").notNull().references(() => users.id),
  tipType: varchar("tip_type").notNull(), // "prop", "moneyline", "spread", "total", "parlay"
  league: varchar("league"), // "NBA", "EPL", "NFL", "MLB" or null for parlays
  matchId: varchar("match_id").references(() => matches.id), // Optional - for game-specific tips
  description: text("description").notNull(), // e.g., "LeBron James OVER 25.5 Points"
  odds: integer("odds").notNull(), // American odds format (e.g., -110, +150)
  stake: real("stake").notNull().default(1), // Units wagered (default 1 unit)
  status: varchar("status").notNull().default("pending"), // "pending", "won", "lost", "push", "void"
  profitLoss: real("profit_loss"), // Calculated after grading
  notes: text("notes"), // Optional moderator notes/reasoning
  eventDate: timestamp("event_date").notNull(), // When the bet settles
  gradedAt: timestamp("graded_at"), // When the tip was graded
  gradedBy: varchar("graded_by").references(() => users.id), // Who graded it
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_mod_tips_status").on(table.status),
  index("idx_mod_tips_event_date").on(table.eventDate),
  index("idx_mod_tips_moderator").on(table.moderatorId),
]);

export type ModeratorTip = typeof moderatorTips.$inferSelect;
export type InsertModeratorTip = typeof moderatorTips.$inferInsert;
export const insertModeratorTipSchema = createInsertSchema(moderatorTips).omit({ 
  id: true, 
  createdAt: true,
  gradedAt: true,
  gradedBy: true,
  profitLoss: true 
});
export type InsertModeratorTipInput = z.infer<typeof insertModeratorTipSchema>;

// Historical EPL matches from football.json (openfootball)
export const historicalMatches = pgTable("historical_matches", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  season: varchar("season").notNull(), // e.g., "2024-25"
  league: varchar("league").notNull().default("EPL"),
  round: varchar("round"), // e.g., "Matchday 1"
  matchDate: timestamp("match_date").notNull(),
  homeTeam: varchar("home_team").notNull(), // Team name as stored in football.json
  awayTeam: varchar("away_team").notNull(),
  homeScore: integer("home_score"),
  awayScore: integer("away_score"),
  homeScoreHT: integer("home_score_ht"), // Half-time score
  awayScoreHT: integer("away_score_ht"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_hist_matches_season").on(table.season),
  index("idx_hist_matches_teams").on(table.homeTeam, table.awayTeam),
  index("idx_hist_matches_date").on(table.matchDate),
  unique("unique_hist_match").on(table.season, table.matchDate, table.homeTeam, table.awayTeam),
]);

export type HistoricalMatch = typeof historicalMatches.$inferSelect;
export type InsertHistoricalMatch = typeof historicalMatches.$inferInsert;

// Referral status enum
export const referralStatusEnum = pgEnum("referral_status", ["pending", "completed", "rejected"]);

// Referrals table - tracks referral relationships and bonus status
export const referrals = pgTable("referrals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  referrerId: varchar("referrer_id").notNull().references(() => users.id), // User who referred
  referredUserId: varchar("referred_user_id").notNull().references(() => users.id), // User who signed up
  referralCodeUsed: varchar("referral_code_used").notNull(), // The code that was used
  status: varchar("status").notNull().default("pending"), // "pending", "completed", "rejected"
  rejectionReason: varchar("rejection_reason"), // Why referral was rejected (if applicable)
  
  // Fraud prevention fields
  ipAddress: varchar("ip_address"), // IP used during signup
  deviceFingerprint: varchar("device_fingerprint"), // Browser fingerprint
  predictionCount: integer("prediction_count").notNull().default(0), // Tracks predictions made by referred user
  
  // Bonus tracking
  referrerBonusAwarded: boolean("referrer_bonus_awarded").notNull().default(false), // Has referrer received star
  referredBonusAwarded: boolean("referred_bonus_awarded").notNull().default(false), // Has new user received star
  
  // Timestamps for fraud detection
  createdAt: timestamp("created_at").defaultNow(), // When referral was created
  completedAt: timestamp("completed_at"), // When referral was completed (5 predictions + 7 days)
  referrerBonusAt: timestamp("referrer_bonus_at"), // When referrer got their star
}, (table) => [
  index("idx_referrals_referrer").on(table.referrerId),
  index("idx_referrals_referred").on(table.referredUserId),
  index("idx_referrals_status").on(table.status),
  index("idx_referrals_ip").on(table.ipAddress),
  unique("unique_referral_pair").on(table.referrerId, table.referredUserId),
]);

export type Referral = typeof referrals.$inferSelect;
export type InsertReferral = typeof referrals.$inferInsert;

export const insertReferralSchema = createInsertSchema(referrals).omit({
  id: true,
  createdAt: true,
  completedAt: true,
  referrerBonusAt: true,
  predictionCount: true,
  referrerBonusAwarded: true,
  referredBonusAwarded: true,
});
export type InsertReferralInput = z.infer<typeof insertReferralSchema>;

// Prize claims table (winners submit payment details to receive cash prizes)
export const prizeClaims = pgTable("prize_claims", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  competitionType: varchar("competition_type").notNull(), // 'weekly' | 'monthly'
  competitionId: varchar("competition_id").notNull(), // ID from weekly_winners or monthly_winners
  prizeAmount: real("prize_amount").notNull(),
  paymentMethod: varchar("payment_method").notNull(), // 'paypal'
  paymentHandle: varchar("payment_handle").notNull(), // email or phone number
  status: varchar("status").notNull().default('pending'), // 'pending' | 'paid' | 'rejected'
  adminNote: text("admin_note"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_prize_claims_user").on(table.userId),
  index("idx_prize_claims_competition").on(table.competitionId),
  index("idx_prize_claims_status").on(table.status),
]);

export type PrizeClaim = typeof prizeClaims.$inferSelect;
export type InsertPrizeClaim = typeof prizeClaims.$inferInsert;

// Suspicious referral activity tracking
export const referralFlags = pgTable("referral_flags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id), // User flagged (can be null for IP-based flags)
  ipAddress: varchar("ip_address"), // IP flagged
  flagType: varchar("flag_type").notNull(), // "multiple_signups_same_ip", "rapid_referrals", "bot_pattern"
  details: text("details"), // JSON details of the suspicious activity
  isResolved: boolean("is_resolved").notNull().default(false),
  resolvedBy: varchar("resolved_by").references(() => users.id),
  resolvedAt: timestamp("resolved_at"),
  resolutionNote: text("resolution_note"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_referral_flags_user").on(table.userId),
  index("idx_referral_flags_ip").on(table.ipAddress),
  index("idx_referral_flags_resolved").on(table.isResolved),
]);

export type ReferralFlag = typeof referralFlags.$inferSelect;
export type InsertReferralFlag = typeof referralFlags.$inferInsert;

// EPL match stats from Understat (xG, shots, possession per completed match)
export const eplMatchStats = pgTable("epl_match_stats", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").references(() => matches.id),
  understatMatchId: varchar("understat_match_id").unique(),
  homeTeamName: varchar("home_team_name").notNull(),
  awayTeamName: varchar("away_team_name").notNull(),
  matchDate: varchar("match_date").notNull(),
  homeXg: real("home_xg"),
  awayXg: real("away_xg"),
  homeGoals: integer("home_goals"),
  awayGoals: integer("away_goals"),
  fetchedAt: timestamp("fetched_at").defaultNow(),
}, (table) => [
  index("idx_epl_match_stats_match").on(table.matchId),
  index("idx_epl_match_stats_date").on(table.matchDate),
]);

export type EplMatchStat = typeof eplMatchStats.$inferSelect;
export type InsertEplMatchStat = typeof eplMatchStats.$inferInsert;

// Community Board posts (public board, optional anonymous, admin/mod can delete)
export const communityPosts = pgTable("community_posts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  authorId: varchar("author_id").references(() => users.id),
  content: text("content").notNull(),
  isAnonymous: boolean("is_anonymous").notNull().default(false),
  postAsRole: varchar("post_as_role"),
  category: varchar("category").notNull().default("general"), // 'bug' | 'feature' | 'question' | 'other' | 'general'
  status: varchar("status").notNull().default("open"), // 'open' | 'in_progress' | 'resolved'
  resolvedBy: varchar("resolved_by").references(() => users.id), // mod/admin who resolved it
  resolvedAt: timestamp("resolved_at"), // when it was resolved
  upvotes: integer("upvotes").notNull().default(0),
  downvotes: integer("downvotes").notNull().default(0),
  deletedAt: timestamp("deleted_at"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_community_posts_author").on(table.authorId),
  index("idx_community_posts_created").on(table.createdAt),
  index("idx_community_posts_status").on(table.status),
]);

export type CommunityPost = typeof communityPosts.$inferSelect;
export type InsertCommunityPost = typeof communityPosts.$inferInsert;
export const insertCommunityPostSchema = createInsertSchema(communityPosts).omit({ id: true, createdAt: true, deletedAt: true, upvotes: true, downvotes: true, status: true });

// App install pings — lightweight anonymous install tracking (no PII)
export const appInstallPings = pgTable("app_install_pings", {
  id: serial("id").primaryKey(),
  type: varchar("type", { length: 20 }).notNull(), // 'pwa' | 'android'
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_app_install_pings_type").on(table.type),
  index("idx_app_install_pings_created").on(table.createdAt),
]);

export type AppInstallPing = typeof appInstallPings.$inferSelect;
export type InsertAppInstallPing = typeof appInstallPings.$inferInsert;

// Per-team score bias cache — updated nightly, used by calculateProjectedScores()
export const teamScoreBias = pgTable("team_score_bias", {
  id: serial("id").primaryKey(),
  teamId: varchar("team_id").notNull().references(() => teams.id),
  league: varchar("league", { length: 10 }).notNull(),
  avgTotalBias: real("avg_total_bias").notNull().default(0),   // signed (pred-actual total)
  avgSpreadBias: real("avg_spread_bias").notNull().default(0), // signed (pred-actual spread, team perspective)
  maeHome: real("mae_home"),      // avg |predicted_home - actual_home| when team is home
  maeAway: real("mae_away"),      // avg |predicted_away - actual_away| when team is away
  avgHomeBias: real("avg_home_bias"), // signed home directional bias
  avgAwayBias: real("avg_away_bias"), // signed away directional bias
  sampleCount: integer("sample_count").notNull().default(0),
  lastUpdated: timestamp("last_updated").defaultNow(),
}, (table) => [
  unique("unique_team_score_bias").on(table.teamId, table.league),
]);

export type TeamScoreBias = typeof teamScoreBias.$inferSelect;

// Daily score-projection MAE metrics — one row per league per day
export const scoreProjectionMetricsDaily = pgTable("score_projection_metrics_daily", {
  id: serial("id").primaryKey(),
  league: varchar("league", { length: 10 }).notNull(),
  dateKey: varchar("date_key", { length: 10 }).notNull(), // YYYY-MM-DD
  maeHome: real("mae_home"),
  maeAway: real("mae_away"),
  maeSpread: real("mae_spread"),
  maeTotal: real("mae_total"),
  avgTotalBias: real("avg_total_bias"),
  sampleCount: integer("sample_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  unique("unique_score_proj_metrics").on(table.league, table.dateKey),
]);

export type ScoreProjectionMetricsDaily = typeof scoreProjectionMetricsDaily.$inferSelect;

// ===== ARCADE TABLES =====

export const arcadeRooms = pgTable("arcade_rooms", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  creatorId: varchar("creator_id").notNull().references(() => users.id),
  roomCode: varchar("room_code", { length: 8 }).notNull().unique(),
  maxPlayers: integer("max_players").notNull().default(6),
  status: varchar("status").notNull().default("waiting"), // "waiting"|"playing"|"complete"
  gameMode: varchar("game_mode").notNull().default("classic"), // "classic"|"timed"
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_arcade_rooms_code").on(table.roomCode),
  index("idx_arcade_rooms_status").on(table.status),
]);

export type ArcadeRoom = typeof arcadeRooms.$inferSelect;
export type InsertArcadeRoom = typeof arcadeRooms.$inferInsert;
export const insertArcadeRoomSchema = createInsertSchema(arcadeRooms).omit({ id: true, createdAt: true });

export const arcadeRoomEntries = pgTable("arcade_room_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  roomId: varchar("room_id").notNull().references(() => arcadeRooms.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  score: integer("score"),
  playedAt: timestamp("played_at"),
  joinedAt: timestamp("joined_at").defaultNow(),
}, (table) => [
  index("idx_arcade_entries_room").on(table.roomId),
  unique("unique_arcade_entry").on(table.roomId, table.userId),
]);

export type ArcadeRoomEntry = typeof arcadeRoomEntries.$inferSelect;
export type InsertArcadeRoomEntry = typeof arcadeRoomEntries.$inferInsert;

export const arcadeScores = pgTable("arcade_scores", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  score: integer("score").notNull(),
  mode: varchar("mode").notNull().default("solo"), // canonical: "solo" (classic solo), "timed" (solo timed), "room-classic", "room-timed"; legacy values "solo"|"room" treated as classic
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_arcade_scores_user").on(table.userId),
  index("idx_arcade_scores_date").on(table.createdAt),
]);

// Admin Action Log — immutable audit trail for all admin/mod actions
export const adminActionLog = pgTable("admin_action_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  performedBy: varchar("performed_by").notNull().references(() => users.id),
  actionType: varchar("action_type").notNull(), // e.g. BAN_USER, DELETE_SOCIAL_POST
  targetUserId: varchar("target_user_id"),       // optional: affected user
  detail: text("detail"),                        // optional: free-text context
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_admin_action_log_by").on(table.performedBy),
  index("idx_admin_action_log_date").on(table.createdAt),
]);

export type AdminActionLog = typeof adminActionLog.$inferSelect;
export type InsertAdminActionLog = typeof adminActionLog.$inferInsert;

// Content Reports — users can flag social posts, community posts, or chat messages for mod review
export const contentReports = pgTable("content_reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  reporterId: varchar("reporter_id").notNull().references(() => users.id),
  contentType: varchar("content_type").notNull(), // "social_post" | "community_post" | "chat_message"
  contentId: varchar("content_id").notNull(),
  matchId: varchar("match_id"), // for chat_message reports: the match id for context
  reason: text("reason").notNull(),
  status: varchar("status").notNull().default("pending"), // "pending" | "reviewed" | "dismissed"
  reviewedBy: varchar("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_content_reports_status").on(table.status),
  index("idx_content_reports_type_id").on(table.contentType, table.contentId),
  unique("uq_content_report_user_content").on(table.reporterId, table.contentType, table.contentId),
]);

export type ContentReport = typeof contentReports.$inferSelect;
export type InsertContentReport = typeof contentReports.$inferInsert;

// System Settings table — key/value store for platform configuration
export const systemSettings = pgTable("system_settings", {
  key: varchar("key").primaryKey(), // e.g., "confidence_public"
  value: jsonb("value").notNull(),  // JSON value, e.g., true / false / number / string
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type SystemSetting = typeof systemSettings.$inferSelect;
export type InsertSystemSetting = typeof systemSettings.$inferInsert;

// ── Site Visitor Tracking ──────────────────────────────────────────────────
// One row per unique visitor (hashed IP) per day
export const siteVisits = pgTable("site_visits", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  date: varchar("date", { length: 10 }).notNull(),
  visitorHash: varchar("visitor_hash", { length: 64 }).notNull(),
  country: varchar("country", { length: 2 }),
  device: varchar("device", { length: 10 }),    // 'mobile' | 'tablet' | 'desktop'
  referrer: varchar("referrer", { length: 20 }), // 'direct' | 'google' | 'social' | 'other'
  path: varchar("path", { length: 100 }),        // top-level route e.g. '/', '/teams', '/picks'
}, (table) => [
  unique("site_visits_date_hash_uniq").on(table.date, table.visitorHash),
]);

export type SiteVisit = typeof siteVisits.$inferSelect;

// ── Staff Data Management System ────────────────────────────────────────────

// Pre-match intel entries (injury reports, lineup data) collected by analysts
export const staffMatchIntel = pgTable("staff_match_intel", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id, { onDelete: "cascade" }),
  sport: varchar("sport", { length: 10 }).notNull(), // NBA | EPL | NFL | MLB | AFL
  submittedBy: varchar("submitted_by").references(() => users.id), // null for cron-created pending rows
  submittedAt: timestamp("submitted_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  // Injury data: JSON array of player injury entries per team
  homeInjuries: jsonb("home_injuries").default([]).notNull(), // [{playerName, status, injuryNote, minutesPerGame}]
  awayInjuries: jsonb("away_injuries").default([]).notNull(),
  // Lineup data: JSON array of player names in lineup order
  homeLineup: jsonb("home_lineup").default([]).notNull(),     // string[]
  awayLineup: jsonb("away_lineup").default([]).notNull(),
  // Extra context note (optional)
  notes: text("notes"),
  // Market lines manually entered by analysts (especially for AFL/NFL/MLB where odds API is unavailable)
  lineSpread: real("line_spread"),  // Home-team perspective: negative = home favored (e.g. -4.5)
  lineTotal: real("line_total"),    // Over/Under total line (e.g. 220.5)
  status: varchar("status", { length: 20 }).notNull().default("draft"), // pending | draft | submitted | expired
});

export const insertStaffMatchIntelSchema = createInsertSchema(staffMatchIntel).omit({
  id: true,
  submittedAt: true,
  updatedAt: true,
});
export type InsertStaffMatchIntel = z.infer<typeof insertStaffMatchIntelSchema>;
export type StaffMatchIntel = typeof staffMatchIntel.$inferSelect;

// Completed game player stats manually entered by analysts
export const staffPlayerStats = pgTable("staff_player_stats", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id, { onDelete: "cascade" }),
  sport: varchar("sport", { length: 10 }).notNull(),
  playerName: varchar("player_name", { length: 100 }).notNull(),
  teamName: varchar("team_name", { length: 100 }).notNull(),
  submittedBy: varchar("submitted_by").notNull().references(() => users.id),
  submittedAt: timestamp("submitted_at").defaultNow().notNull(),
  // Flexible stats blob keyed by sport
  stats: jsonb("stats").notNull().default({}),
  // e.g. AFL: {disposals, goals, behinds, tackles, marksInside50}
  //      NFL: {passingYards, rushingYards, receivingYards, touchdowns, interceptions}
  //      MLB: {atBats, hits, homeRuns, rbi, era, strikeouts, walks}
  //      EPL: {goals, assists, shots, yellowCards, minutesPlayed}
});

export const insertStaffPlayerStatsSchema = createInsertSchema(staffPlayerStats).omit({
  id: true,
  submittedAt: true,
});
export type InsertStaffPlayerStats = z.infer<typeof insertStaffPlayerStatsSchema>;
export type StaffPlayerStats = typeof staffPlayerStats.$inferSelect;

// Per-team betting and score pattern data (computed daily from actual match results)
export const teamBettingPatterns = pgTable("team_betting_patterns", {
  id: serial("id").primaryKey(),
  teamId: varchar("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  league: varchar("league").notNull(),
  computedAt: timestamp("computed_at").defaultNow().notNull(),

  // ATS (Against the Spread) record — from graded spread_predictions
  atsWins: integer("ats_wins").notNull().default(0),
  atsLosses: integer("ats_losses").notNull().default(0),
  atsPushes: integer("ats_pushes").notNull().default(0),
  atsHomeWins: integer("ats_home_wins").notNull().default(0),
  atsHomeLosses: integer("ats_home_losses").notNull().default(0),
  atsAwayWins: integer("ats_away_wins").notNull().default(0),
  atsAwayLosses: integer("ats_away_losses").notNull().default(0),

  // Score pattern accuracy: how accurately our projections matched real results
  scorePredictionsTotal: integer("score_predictions_total").notNull().default(0),
  scoreValidatedCount: integer("score_validated_count").notNull().default(0),
  scorePatternConfidence: real("score_pattern_confidence"), // validated/total as %
  avgScoreError: real("avg_score_error"), // mean absolute error in pts/goals/runs

  // Home vs away scoring (from actual completed match scores)
  avgScoredHome: real("avg_scored_home"),
  avgScoredAway: real("avg_scored_away"),
  avgAllowedHome: real("avg_allowed_home"),
  avgAllowedAway: real("avg_allowed_away"),
  avgMarginHome: real("avg_margin_home"),
  avgMarginAway: real("avg_margin_away"),
  scoreStdDev: real("score_std_dev"), // scoring consistency metric

  // Rest-day scoring splits (from start_time gaps between consecutive games)
  avgScore1DayRest: real("avg_score_1day_rest"),   // back-to-back (key for NBA)
  avgScore2_3DayRest: real("avg_score_2_3day_rest"),
  avgScore4PlusRest: real("avg_score_4plus_rest"),

  // Opponent strength tier scoring (using ELO at match time)
  avgScoreVsElite: real("avg_score_vs_elite"),   // opponent ELO ≥ 1650
  avgScoreVsStrong: real("avg_score_vs_strong"),  // 1500–1649
  avgScoreVsAverage: real("avg_score_vs_average"), // 1350–1499
  avgScoreVsWeak: real("avg_score_vs_weak"),     // < 1350

  // Recent scoring trend (last 10 completed matches, oldest→newest)
  last10Scored: real("last10_scored").array(),
  last10Allowed: real("last10_allowed").array(),
  last10Results: varchar("last10_results").array(), // ['W','L','D',...]
  last5AvgScored: real("last5_avg_scored"),

  // Injury impact on scoring
  avgScoreFullRoster: real("avg_score_full_roster"),
  avgScoreKeyOut: real("avg_score_key_out"),
  keyPlayerAbsenceGames: integer("key_player_absence_games").notNull().default(0),

  // Sport-specific extras stored as JSON
  sportData: jsonb("sport_data"),
  // NBA:  { pace, offRating, defRating, b2bAvgScore, b2bWins, b2bLosses }
  // EPL:  { cleanSheetsHome, cleanSheetsAway, bttsRate, over2GoalsRate, fbrefNpxGPer90, ... }
  // MLB:  { runsPerGameHome, runsPerGameAway, parkFactor }
  // NFL:  { ptsForHome, ptsForAway, isDomeTeam }
  // AFL:  { avgScoreHome, avgScoreAway, avgAllowedHome, avgAllowedAway, homeGames, awayGames,
  //          winRateHome, winRateAway, avgMarginWin, avgMarginLoss, blowoutRate,
  //          playerImpactScore (0-100), playerImpactRaw, quarterBias, quarterAvgDiffs,
  //          dominantQuarter, venueWinRate, highCrowdAvgScore, lowCrowdAvgScore, aflGamesTracked }
},
(table) => [
  unique("uniq_team_betting_patterns_team_id").on(table.teamId),
  index("idx_team_betting_patterns_league").on(table.league),
]);

export const insertTeamBettingPatternsSchema = createInsertSchema(teamBettingPatterns).omit({
  id: true,
  computedAt: true,
});
export type InsertTeamBettingPatterns = z.infer<typeof insertTeamBettingPatternsSchema>;
export type TeamBettingPatterns = typeof teamBettingPatterns.$inferSelect;

// FBref advanced squad stats — scraped daily for soccer leagues
// Stores season-level per-90 metrics: npxG, xA, progressive play, PPDA pressing
export const fbrefTeamStats = pgTable("fbref_team_stats", {
  id: serial("id").primaryKey(),
  teamId: varchar("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  league: varchar("league", { length: 20 }).notNull(),
  season: varchar("season", { length: 10 }).notNull().default("2024-2025"),

  // Shooting (per 90)
  npxGPer90: real("npxg_per90"),         // Non-penalty xG per 90
  npxGAPer90: real("npxga_per90"),        // Non-penalty xGA per 90
  xAPer90: real("xa_per90"),              // Expected assists per 90

  // Progressive play (per 90)
  progCarriesPer90: real("prog_carries_per90"),
  progPassesPer90: real("prog_passes_per90"),

  // Pressing intensity
  ppda: real("ppda"),                     // Passes per defensive action (raw, lower=better)
  pressingIntensity: real("pressing_intensity"), // Derived 0–10 score
  pressureSuccessRate: real("pressure_success_rate"), // % of pressures that win the ball

  // Shooting quality
  shotsOnTargetPct: real("shots_on_target_pct"),   // Shots on target / total shots
  goalsVsXg: real("goals_vs_xg"),                  // Goals scored minus npxG (positive = overperforming)

  // Metadata
  gamesPlayed: integer("games_played"),
  minutesPlayed: integer("minutes_played"),
  fbrefFetchedAt: timestamp("fbref_fetched_at").defaultNow().notNull(),
  computedAt: timestamp("computed_at").defaultNow().notNull(),
}, (table) => [
  unique("uniq_fbref_team_league_season").on(table.teamId, table.league, table.season),
  index("idx_fbref_league").on(table.league),
]);

export const insertFBrefTeamStatsSchema = createInsertSchema(fbrefTeamStats).omit({
  id: true,
  computedAt: true,
  fbrefFetchedAt: true,
});
export type InsertFBrefTeamStats = z.infer<typeof insertFBrefTeamStatsSchema>;
export type FBrefTeamStats = typeof fbrefTeamStats.$inferSelect;

// ── Transfermarkt transfer context ────────────────────────────────────────────
// Stores per-team transfer market context fetched weekly from Transfermarkt
// public datasets (dcaribou/transfermarkt-datasets CDN).
// Scope: EPL only (domestic_competition_id = 'GB1').
/**
 * Transfer record stored in soccer_transfer_context.recentSignings and
 * soccer_transfer_context.recentDepartures JSONB columns.
 *
 * Canonical field names (used throughout service code and API consumers):
 *   - transferDate  — ISO date "YYYY-MM-DD" (spec also refers to signedAt/departedAt;
 *                      transferDate is the single unified field for both directions)
 *   - valuationEur  — Transfermarkt player market value at time of transfer (EUR)
 *   - feeEur        — Actual transfer fee paid/received (EUR; may be null for loans)
 *   - counterpartClub — Name of the other club in the transfer
 */
export interface TmTransfer {
  name: string;
  valuationEur: number | null;
  feeEur: number | null;
  transferDate: string | null;  // canonical date field (ISO YYYY-MM-DD)
  counterpartClub: string | null;
}

export const soccerTransferContext = pgTable("soccer_transfer_context", {
  id: serial("id").primaryKey(),
  teamId: varchar("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  league: varchar("league", { length: 20 }).notNull(),
  season: varchar("season", { length: 12 }).notNull().default("2024-2025"),

  // Transfermarkt internal club ID (for cache reconciliation)
  transfermarktClubId: varchar("transfermarkt_club_id"),

  // Squad valuation (total current market value of all players, EUR)
  squadMarketValueEur: bigint("squad_market_value_eur", { mode: "number" }),

  // Top individual player value in squad (EUR)
  topPlayerValueEur: bigint("top_player_value_eur", { mode: "number" }),

  // Recent incoming transfers (last 90 days)
  recentSignings: jsonb("recent_signings").$type<TmTransfer[]>(),

  // Recent outgoing transfers (last 90 days)
  recentDepartures: jsonb("recent_departures").$type<TmTransfer[]>(),

  // Net transfer spend over last 90 days (signing fees paid minus sale fees received, EUR)
  netSpend90DaysEur: bigint("net_spend_90_days_eur", { mode: "number" }),

  // Disruption score: sum of departed player valuations (last 45 days) / squad value, 0–1
  transferDisruptionScore: real("transfer_disruption_score"),

  refreshedAt: timestamp("refreshed_at").defaultNow().notNull(),
}, (table) => [
  unique("uniq_soccer_transfer_context_team_season").on(table.teamId, table.season),
  index("idx_stc_league").on(table.league),
]);

export const insertSoccerTransferContextSchema = createInsertSchema(soccerTransferContext).omit({
  id: true,
  refreshedAt: true,
});
export type InsertSoccerTransferContext = z.infer<typeof insertSoccerTransferContextSchema>;
export type SoccerTransferContext = typeof soccerTransferContext.$inferSelect;

// Staff-specific audit log for data submissions
export const staffAuditLog = pgTable("staff_audit_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  performedBy: varchar("performed_by").notNull().references(() => users.id),
  actionType: varchar("action_type", { length: 50 }).notNull(),
  // e.g. SUBMIT_INTEL | UPDATE_INTEL | SUBMIT_PLAYER_STATS | UPDATE_PLAYER_STATS
  targetId: varchar("target_id"), // matchId or staffMatchIntelId etc.
  detail: text("detail"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// API Keys table — persistent storage for developer API keys
export const apiKeys = pgTable("api_keys", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id), // nullable: admin-created keys have no userId
  key: varchar("key").notNull().unique(),
  tier: varchar("tier").notNull().default("free"), // 'free' | 'data' | 'pro'
  stripeSubscriptionId: varchar("stripe_subscription_id"),
  // null = unrestricted (legacy Pro / admin keys). Array = specific sport slugs this key can access on Pro endpoints.
  allowedSports: text("allowed_sports").array(),
  // When the 14-day free trial converts to paid billing. Null = no trial / already converted.
  trialEndsAt: timestamp("trial_ends_at"),
  // Reminder e-mails we have already sent so the cron does not double-send.
  trialReminder3DaySentAt: timestamp("trial_reminder_3day_sent_at"),
  trialReminder1DaySentAt: timestamp("trial_reminder_1day_sent_at"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export type ApiKey = typeof apiKeys.$inferSelect;
export type InsertApiKey = typeof apiKeys.$inferInsert;
export const insertApiKeySchema = createInsertSchema(apiKeys).omit({ id: true, createdAt: true });

// ── Ingestion Runs — observability for external API/data fetches ──────────────
// Each row = one ingestion attempt against an external source (Odds-API, ESPN,
// NHL stats, NRL feed, nightly backfills, etc). Powers the admin Ingestion
// Health panel (last-24h success rate, failure cadence, last_success_at).
// Insert is fire-and-forget — failures here are silently swallowed so a logging
// hiccup never breaks the actual ingestion pipeline.
export const ingestionRuns = pgTable("ingestion_runs", {
  id: serial("id").primaryKey(),
  source: varchar("source", { length: 80 }).notNull(),         // e.g. "odds-api:moneyline", "nightly-backfill:NHL"
  league: varchar("league", { length: 20 }),                   // optional — e.g. "NHL", "NBA"
  status: varchar("status", { length: 20 }).notNull(),         // "success" | "failure"
  rowsIn: integer("rows_in"),                                  // count returned from source (raw)
  rowsOut: integer("rows_out"),                                // count actually persisted
  durationMs: integer("duration_ms"),
  errorMessage: text("error_message"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at").defaultNow().notNull(),
}, (table) => [
  index("idx_ingestion_runs_source_started").on(table.source, table.startedAt),
  index("idx_ingestion_runs_started").on(table.startedAt),
]);

export type IngestionRun = typeof ingestionRuns.$inferSelect;
export type InsertIngestionRun = typeof ingestionRuns.$inferInsert;

// ── Odds Log — records every fresh odds fetch from ESPN/Odds-API after cache miss ──
// Used for transparency ("Odds as of …") and future backtesting signal quality audits.
export const oddsLog = pgTable("odds_log", {
  id: serial("id").primaryKey(),
  matchId: varchar("match_id"),                           // nullable — may not be known at batch-fetch time
  league: varchar("league", { length: 20 }).notNull(),
  homeTeam: varchar("home_team", { length: 120 }).notNull(),
  awayTeam: varchar("away_team", { length: 120 }).notNull(),
  homeMoneyline: integer("home_moneyline"),
  awayMoneyline: integer("away_moneyline"),
  drawOdds: integer("draw_odds"),                         // American odds for draw (soccer leagues only)
  homeImpliedPct: real("home_implied_pct"),               // Implied win probability from moneyline (0–100)
  awayImpliedPct: real("away_implied_pct"),
  bookmaker: varchar("bookmaker", { length: 60 }),
  fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
}, (table) => [
  index("idx_odds_log_league_fetched").on(table.league, table.fetchedAt),
  index("idx_odds_log_teams").on(table.homeTeam, table.awayTeam),
]);

export type OddsLogEntry = typeof oddsLog.$inferSelect;

// ── Backtest Runs — weekly accuracy snapshot per league ───────────────────────
export const backtestRuns = pgTable("backtest_runs", {
  id: serial("id").primaryKey(),
  runAt: timestamp("run_at").defaultNow().notNull(),
  modelVersion: varchar("model_version", { length: 20 }).notNull(),
  league: varchar("league", { length: 20 }).notNull(),
  totalMatches: integer("total_matches").notNull(),
  correct: integer("correct").notNull(),
  accuracyPct: real("accuracy_pct").notNull(),
  avgBrierScore: real("avg_brier_score").notNull(),
  notes: text("notes"),
}, (table) => [
  index("idx_backtest_runs_league_run").on(table.league, table.runAt),
]);

export type BacktestRun = typeof backtestRuns.$inferSelect;
export type InsertBacktestRun = typeof backtestRuns.$inferInsert;

// ── League Stats — daily per-league accuracy snapshot ─────────────────────────
// One row per league per day (upserted by nightly cron at 01:00 UTC).
// Powers the /api/accuracy byLeague read with pre-aggregated numbers + freshness timestamp.
export const leagueStats = pgTable("league_stats", {
  id: serial("id").primaryKey(),
  league: varchar("league", { length: 20 }).notNull(),
  date: varchar("date", { length: 10 }).notNull(), // YYYY-MM-DD snapshot date
  totalPredictions: integer("total_predictions").notNull(),
  totalCorrect: integer("total_correct").notNull(),
  accuracyPct: real("accuracy_pct").notNull(),
  avgConfidence: real("avg_confidence"),   // average confidencePct across all graded predictions
  avgEdgePct: real("avg_edge_pct"),        // average (confidencePct - 50) — edge above coin flip
  brierScore: real("brier_score"),         // avg (p - outcome)^2
  sampleSizeNote: varchar("sample_size_note", { length: 120 }),
  lastUpdated: timestamp("last_updated").defaultNow().notNull(),
}, (table) => [
  unique("uniq_league_stats_date").on(table.league, table.date),
  index("idx_league_stats_league_date").on(table.league, table.date),
]);

export type LeagueStat = typeof leagueStats.$inferSelect;
export type InsertLeagueStat = typeof leagueStats.$inferInsert;
export const insertLeagueStatSchema = createInsertSchema(leagueStats).omit({ id: true, lastUpdated: true });
export type InsertLeagueStatType = z.infer<typeof insertLeagueStatSchema>;

// ── Player Prop Predictions — tamper-proof ledger written before match starts ──
// created_at is set at prediction-generation time (before kickoff). Never backdated.
// graded_at is set by the automated grading cron after the match ends.
// Extend to other leagues by changing `league` field — schema is league-agnostic.
export const playerPropPredictions = pgTable("player_prop_predictions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  playerId: varchar("player_id"),
  playerName: varchar("player_name", { length: 120 }).notNull(),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  league: varchar("league", { length: 20 }).notNull().default("NBA"),
  propType: varchar("prop_type", { length: 30 }).notNull(), // "points" | "assists" | "rebounds" | "threes"
  contextTags: jsonb("context_tags"), // { home_away, rest_days, opponent_tier, minutes_last_game }
  predictedValue: real("predicted_value").notNull(),
  confidence: varchar("confidence", { length: 10 }).notNull(), // "LOW" | "MEDIUM" | "HIGH"
  sampleSizeAtPrediction: integer("sample_size_at_prediction").notNull().default(0),
  // ── Grading fields (null until post-match cron runs) ──
  actualValue: real("actual_value"),
  errorMargin: real("error_margin"),      // actual_value - predicted_value
  wasCorrect: boolean("was_correct"),     // |error_margin| within prop-type tolerance
  createdAt: timestamp("created_at").defaultNow().notNull(), // written BEFORE match starts
  gradedAt: timestamp("graded_at"),
}, (table) => [
  index("idx_ppp_match").on(table.matchId),
  index("idx_ppp_player_prop").on(table.playerName, table.propType),
  index("idx_ppp_league_graded").on(table.league, table.gradedAt),
  index("idx_ppp_created").on(table.createdAt),
]);

export type PlayerPropPrediction = typeof playerPropPredictions.$inferSelect;
export type InsertPlayerPropPrediction = typeof playerPropPredictions.$inferInsert;
export const insertPlayerPropPredictionSchema = createInsertSchema(playerPropPredictions).omit({
  id: true,
  actualValue: true,
  errorMargin: true,
  wasCorrect: true,
  createdAt: true,
  gradedAt: true,
});
export type InsertPlayerPropPredictionType = z.infer<typeof insertPlayerPropPredictionSchema>;

// ── Score Predictions — team score predictions, graded by error margin ────────
// One row per match. created_at set before match starts. Never backdated.
// Extend to other leagues by changing `league` field.
export const scorePredictions = pgTable("score_predictions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  matchId: varchar("match_id").notNull().references(() => matches.id),
  league: varchar("league", { length: 20 }).notNull().default("NBA"),
  homeTeamId: varchar("home_team_id"),
  awayTeamId: varchar("away_team_id"),
  predictedHomeScore: real("predicted_home_score").notNull(),
  predictedAwayScore: real("predicted_away_score").notNull(),
  predictedTotal: real("predicted_total").notNull(),
  contextTags: jsonb("context_tags"), // { pace_factor, home_defensive_tier, away_defensive_tier }
  // ── Grading fields (null until post-match cron runs) ──
  actualHomeScore: integer("actual_home_score"),
  actualAwayScore: integer("actual_away_score"),
  actualTotal: integer("actual_total"),
  homeError: real("home_error"),          // actual_home_score - predicted_home_score
  awayError: real("away_error"),
  totalError: real("total_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  gradedAt: timestamp("graded_at"),
}, (table) => [
  unique("uniq_score_prediction_match").on(table.matchId),
  index("idx_sp_match").on(table.matchId),
  index("idx_sp_league_graded").on(table.league, table.gradedAt),
  index("idx_sp_created").on(table.createdAt),
]);

export type ScorePrediction = typeof scorePredictions.$inferSelect;
export type InsertScorePrediction = typeof scorePredictions.$inferInsert;
export const insertScorePredictionSchema = createInsertSchema(scorePredictions).omit({
  id: true,
  actualHomeScore: true,
  actualAwayScore: true,
  actualTotal: true,
  homeError: true,
  awayError: true,
  totalError: true,
  createdAt: true,
  gradedAt: true,
});
export type InsertScorePredictionType = z.infer<typeof insertScorePredictionSchema>;
