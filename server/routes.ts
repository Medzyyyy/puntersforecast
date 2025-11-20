import type { Express } from "express";
import { createServer, type Server } from "http";
import { WebSocketServer, WebSocket } from "ws";
import session from "express-session";
import connectPg from "connect-pg-simple";
import { storage } from "./storage";
import { db } from "./db";
import { pool } from "./db";
import customAuthRouter, { isAuthenticated } from "./custom-auth";
import { updateUserStars, checkAllAchievements } from "./rank-system";
import { seedDatabase } from "./seed-data";
import { initializeCronJobs, getETDateKey, dailyGoldSelection } from "./cron-jobs";
import { notifyFollowerActivity, notifyMatchStart, notifyMatchEnded } from "./notifications";
import { generatePrediction } from "./prediction-engine";
import { insertPickSchema, insertMessageSchema, predictions, users, picks, matches, grading, teamPerformanceMemory, modelMetricsDaily, calibrationIsotonic, modelCoeffs, teamEloDaily, teams, pointsLedger, dailyChallenges, userDailyChallengeProgress, powerUpUsageLog, userBounties } from "@shared/schema";
import { eq, sql, desc, and, inArray, lte, gte, or } from "drizzle-orm";
import { isProfaneUsername } from "./profanity-filter";
import emojiRegexLib from "emoji-regex";
import { registerAdminRoutes } from "./admin-routes";
import Stripe from "stripe";
import { isPremiumUser, requirePremium } from "./utils/premium";

// Initialize Stripe (from javascript_stripe blueprint)
if (!process.env.STRIPE_SECRET_KEY) {
  throw new Error('Missing required Stripe secret: STRIPE_SECRET_KEY');
}
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

let wss: WebSocketServer;

// Track which clients are in which match chat rooms
// Map<matchId, Set<WebSocket>>
const chatRooms = new Map<string, Set<WebSocket>>();

// Helper to get user count for a match chat
function getChatUserCount(matchId: string): number {
  return chatRooms.get(matchId)?.size || 0;
}

// Helper to broadcast user count to all clients in a room
function broadcastUserCount(matchId: string) {
  const count = getChatUserCount(matchId);
  const room = chatRooms.get(matchId);
  
  if (room) {
    room.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({
          type: "user_count",
          data: { matchId, count },
        }));
      }
    });
  }
}

// Helper to check if text contains emojis
function containsEmoji(text: string): boolean {
  const emojiRegex = emojiRegexLib();
  return emojiRegex.test(text);
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Set up session middleware for custom auth
  const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 7 days
  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: false,
    ttl: sessionTtl,
    tableName: "sessions",
  });
  
  const isProduction = process.env.NODE_ENV === "production";
  
  app.set("trust proxy", 1);
  app.use(session({
    secret: process.env.SESSION_SECRET!,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      maxAge: sessionTtl,
    },
  }));

  // Mount custom auth routes
  app.use('/api/auth', customAuthRouter);
  
  // Mount admin routes
  registerAdminRoutes(app);

  // Health check endpoint for deployment monitoring
  app.get('/health', (req, res) => {
    res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/api/health', (req, res) => {
    res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // ===== STRIPE SUBSCRIPTION ROUTES (from javascript_stripe blueprint) =====
  
  /**
   * POST /api/create-setup-intent
   * Creates a SetupIntent to collect payment method before subscription
   */
  app.post("/api/create-setup-intent", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      // If user already has an active subscription, return that status
      if (user.stripeSubscriptionId) {
        const subscription = await stripe.subscriptions.retrieve(user.stripeSubscriptionId);
        
        if (subscription.status === 'active' || subscription.status === 'trialing') {
          return res.json({
            status: 'active',
            subscriptionId: subscription.id,
          });
        }
      }

      // Create or retrieve Stripe customer
      let customerId = user.stripeCustomerId;
      
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: user.email,
          name: user.username || `${user.firstName} ${user.lastName}`.trim() || undefined,
          metadata: {
            userId: user.id,
          },
        });
        
        customerId = customer.id;
        await storage.updateStripeCustomerId(user.id, customerId);
      }

      // Create SetupIntent to collect payment method
      const setupIntent = await stripe.setupIntents.create({
        customer: customerId,
        payment_method_types: ['card'],
        metadata: {
          userId: user.id,
          priceId: process.env.STRIPE_PRICE_ID || '',
        },
      });

      res.json({
        clientSecret: setupIntent.client_secret,
        setupIntentId: setupIntent.id,
      });
    } catch (error: any) {
      console.error("Error creating setup intent:", error);
      res.status(500).json({ 
        error: "Failed to create setup intent",
        message: error.message 
      });
    }
  });

  /**
   * POST /api/confirm-and-subscribe
   * Creates subscription after payment method has been confirmed via SetupIntent
   */
  app.post("/api/confirm-and-subscribe", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      const { setupIntentId } = req.body;
      if (!setupIntentId) {
        return res.status(400).json({ error: "Missing setupIntentId" });
      }

      // Retrieve the SetupIntent to get the payment method
      const setupIntent = await stripe.setupIntents.retrieve(setupIntentId);

      if (setupIntent.status !== 'succeeded') {
        return res.status(400).json({ 
          error: "SetupIntent has not been confirmed yet",
          status: setupIntent.status
        });
      }

      const paymentMethodId = setupIntent.payment_method as string;
      const customerId = user.stripeCustomerId!;

      // Security check: Ensure SetupIntent belongs to this user's customer
      if (setupIntent.customer !== customerId) {
        return res.status(403).json({ 
          error: "SetupIntent does not belong to this customer" 
        });
      }

      // Set as default payment method
      await stripe.customers.update(customerId, {
        invoice_settings: {
          default_payment_method: paymentMethodId,
        },
      });

      // Create subscription with the confirmed payment method
      const subscriptionData: any = {
        customer: customerId,
        default_payment_method: paymentMethodId,
        expand: ['latest_invoice.payment_intent'],
      };

      if (process.env.STRIPE_PRICE_ID) {
        // Use pre-created Price ID from Stripe Dashboard
        subscriptionData.items = [{ price: process.env.STRIPE_PRICE_ID }];
      } else {
        // Fallback: Create product and price inline (for testing/development only)
        // NOTE: In production, create a Price in Stripe Dashboard and set STRIPE_PRICE_ID
        subscriptionData.items = [{
          price_data: {
            currency: 'usd',
            product_data: {
              name: 'Pro Punter',
              description: 'Premium subscription with full analytics, AI analysis, and exclusive features',
            },
            unit_amount: 999, // $9.99 in cents
            recurring: {
              interval: 'month',
            },
          },
        }];
      }

      const subscription = await stripe.subscriptions.create(subscriptionData);

      // Update user with subscription ID and status
      await storage.updateStripeSubscriptionId(user.id, subscription.id);
      
      // Update subscription status based on Stripe response
      if (subscription.status === 'active') {
        await storage.updateUser(user.id, { 
          subscriptionStatus: 'active',
          subscriptionTier: 'pro_punter'
        });
      }

      res.json({
        subscriptionId: subscription.id,
        status: subscription.status,
        currentPeriodEnd: (subscription as any).current_period_end,
      });
    } catch (error: any) {
      console.error("Error creating subscription:", error);
      res.status(500).json({ 
        error: "Failed to create subscription",
        message: error.message 
      });
    }
  });

  /**
   * GET /api/subscription/status
   * Get current user's subscription status
   */
  app.get("/api/subscription/status", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      if (!user.stripeSubscriptionId) {
        return res.json({
          hasSubscription: false,
          status: 'none',
        });
      }

      const subscription = await stripe.subscriptions.retrieve(user.stripeSubscriptionId);

      res.json({
        hasSubscription: true,
        status: subscription.status,
        currentPeriodEnd: (subscription as any).current_period_end,
        cancelAtPeriodEnd: (subscription as any).cancel_at_period_end,
      });
    } catch (error: any) {
      console.error("Error fetching subscription status:", error);
      res.status(500).json({ error: "Failed to fetch subscription status" });
    }
  });

  /**
   * POST /api/subscription/cancel
   * Cancel user's subscription at period end
   */
  app.post("/api/subscription/cancel", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user || !user.stripeSubscriptionId) {
        return res.status(404).json({ error: "No active subscription found" });
      }

      const subscription = await stripe.subscriptions.update(user.stripeSubscriptionId, {
        cancel_at_period_end: true,
      });

      res.json({
        success: true,
        cancelAtPeriodEnd: (subscription as any).cancel_at_period_end,
        currentPeriodEnd: (subscription as any).current_period_end,
      });
    } catch (error: any) {
      console.error("Error cancelling subscription:", error);
      res.status(500).json({ error: "Failed to cancel subscription" });
    }
  });

  /**
   * POST /api/stripe/webhook
   * Stripe webhook handler for subscription events
   * This endpoint must use raw body parser to verify Stripe signatures
   */
  app.post("/api/stripe/webhook", async (req, res) => {
    const sig = req.headers['stripe-signature'];
    
    if (!sig) {
      return res.status(400).json({ error: "Missing stripe-signature header" });
    }

    let event: Stripe.Event;

    try {
      // Note: In production, you should set STRIPE_WEBHOOK_SECRET
      // For now, we'll accept events without signature verification in development
      if (process.env.STRIPE_WEBHOOK_SECRET) {
        event = stripe.webhooks.constructEvent(
          req.body,
          sig,
          process.env.STRIPE_WEBHOOK_SECRET
        );
      } else {
        event = JSON.parse(req.body.toString());
      }
    } catch (err: any) {
      console.error(`Webhook signature verification failed: ${err.message}`);
      return res.status(400).json({ error: `Webhook Error: ${err.message}` });
    }

    // Handle the event
    try {
      switch (event.type) {
        case 'setup_intent.succeeded': {
          // SetupIntent succeeded - payment method has been collected
          const setupIntent = event.data.object as Stripe.SetupIntent;
          const customerId = setupIntent.customer as string;
          const paymentMethodId = setupIntent.payment_method as string;
          
          const user = await storage.getUserByStripeCustomerId(customerId);
          if (!user) {
            console.error(`[Webhook] No user found for customer ${customerId}`);
            break;
          }

          console.log(`[Webhook] SetupIntent succeeded for user ${user.id}, payment method: ${paymentMethodId}`);
          break;
        }

        case 'customer.subscription.created':
        case 'customer.subscription.updated': {
          const subscription = event.data.object as Stripe.Subscription;
          const customerId = subscription.customer as string;
          
          // Find user by customer ID
          const user = await storage.getUserByStripeCustomerId(customerId);
          if (!user) {
            console.error(`No user found for customer ${customerId}`);
            break;
          }

          // Update subscription status
          const status = subscription.status === 'active' || subscription.status === 'trialing' 
            ? 'active' 
            : subscription.status === 'canceled' || subscription.status === 'incomplete_expired'
            ? 'cancelled'
            : subscription.status;

          await storage.updateUserSubscription(user.id, {
            subscriptionStatus: status,
            subscriptionTier: status === 'active' ? 'pro' : null,
            subscriptionExpiresAt: (subscription as any).current_period_end 
              ? new Date((subscription as any).current_period_end * 1000)
              : null,
          });

          console.log(`Updated subscription for user ${user.id}: ${status}`);
          break;
        }

        case 'customer.subscription.deleted': {
          const subscription = event.data.object as Stripe.Subscription;
          const customerId = subscription.customer as string;
          
          const user = await storage.getUserByStripeCustomerId(customerId);
          if (!user) {
            console.error(`No user found for customer ${customerId}`);
            break;
          }

          // Downgrade to free tier
          await storage.updateUserSubscription(user.id, {
            subscriptionStatus: 'free',
            subscriptionTier: null,
            subscriptionExpiresAt: null,
          });

          // Clear subscription ID
          await storage.updateStripeSubscriptionId(user.id, null);

          console.log(`Subscription deleted for user ${user.id}`);
          break;
        }

        case 'invoice.payment_succeeded': {
          const invoice = event.data.object as Stripe.Invoice;
          const customerId = invoice.customer as string;
          
          const user = await storage.getUserByStripeCustomerId(customerId);
          if (!user) {
            console.error(`No user found for customer ${customerId}`);
            break;
          }

          console.log(`Payment succeeded for user ${user.id}`);
          break;
        }

        case 'invoice.payment_failed': {
          const invoice = event.data.object as Stripe.Invoice;
          const customerId = invoice.customer as string;
          
          const user = await storage.getUserByStripeCustomerId(customerId);
          if (!user) {
            console.error(`No user found for customer ${customerId}`);
            break;
          }

          // Update status to past_due
          await storage.updateUserSubscription(user.id, {
            subscriptionStatus: 'past_due',
            subscriptionTier: user.subscriptionTier,
            subscriptionExpiresAt: user.subscriptionExpiresAt,
          });

          console.log(`Payment failed for user ${user.id}`);
          break;
        }

        default:
          console.log(`Unhandled event type: ${event.type}`);
      }

      res.json({ received: true });
    } catch (error: any) {
      console.error('Error processing webhook:', error);
      res.status(500).json({ error: 'Webhook processing failed' });
    }
  });

  // ===== POWER-UPS API ENDPOINTS (Premium Only) =====

  /**
   * Helper function to get current week start date (Sunday at midnight ET)
   */
  function getCurrentWeekStart(): Date {
    const now = new Date();
    
    // Get current date in ET timezone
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
    
    // Map weekday to Sunday = 0
    const weekdayMap: { [key: string]: number } = {
      'Sun': 0, 'Mon': 1, 'Tue': 2, 'Wed': 3, 'Thu': 4, 'Fri': 5, 'Sat': 6
    };
    const daysSinceSunday = weekdayMap[weekday];
    
    // Create date for this Sunday at midnight ET
    const weekStart = new Date(Date.UTC(year, month, day - daysSinceSunday, 0, 0, 0, 0));
    return weekStart;
  }

  /**
   * GET /api/powerups/available
   * Returns user's current utility power-up availability (Second Chance & Consensus View)
   * Note: These are available to ALL users (free + premium), with bonuses from daily challenges
   */
  app.get("/api/powerups/available", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      // Daily limits for utility power-ups (available to all users)
      const SECOND_CHANCE_DAILY_LIMIT = 1;
      const CONSENSUS_VIEW_DAILY_LIMIT = 1;

      // Check if daily reset needed
      const now = new Date();
      const lastReset = user.lastPowerUpReset ? new Date(user.lastPowerUpReset) : null;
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

      let currentSecondChancesUsed = user.secondChancesUsedToday || 0;
      let currentConsensusViewsUsed = user.consensusViewsUsedToday || 0;
      let bonusSecondChances = user.bonusSecondChances || 0;
      let bonusConsensusViews = user.bonusConsensusViews || 0;
      
      if (needsReset) {
        currentSecondChancesUsed = 0;
        currentConsensusViewsUsed = 0;
        bonusSecondChances = 0;
        bonusConsensusViews = 0;
      }

      res.json({
        secondChancesAvailable: Math.max(0, SECOND_CHANCE_DAILY_LIMIT + bonusSecondChances - currentSecondChancesUsed),
        consensusViewsAvailable: Math.max(0, CONSENSUS_VIEW_DAILY_LIMIT + bonusConsensusViews - currentConsensusViewsUsed),
      });
    } catch (error: any) {
      console.error("Error fetching power-ups:", error);
      res.status(500).json({ error: "Failed to fetch power-ups" });
    }
  });

  /**
   * POST /api/powerups/activate
   * Activate a power-up on a match (before making a pick)
   */
  app.post("/api/powerups/activate", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      // Check premium status
      if (user.subscriptionStatus !== 'active' || user.subscriptionTier !== 'pro_punter') {
        return res.status(403).json({ error: "Premium subscription required" });
      }

      const { matchId, powerUpType } = req.body;

      if (!matchId || !powerUpType) {
        return res.status(400).json({ error: "Missing matchId or powerUpType" });
      }

      // Validate power-up type
      const validPowerUps = ['SAFETY_NET'];
      if (!validPowerUps.includes(powerUpType)) {
        return res.status(400).json({ error: "Invalid power-up type" });
      }

      // Check if user already has a pick for this match
      const existingPick = await storage.getUserPickForMatch(userId, matchId);
      if (existingPick) {
        return res.status(400).json({ error: "Cannot activate power-up after making a pick" });
      }

      const weekStart = getCurrentWeekStart();
      
      // Get or initialize power-ups
      let powerUps = await storage.getUserPowerUps(userId, weekStart);
      if (Object.keys(powerUps).length === 0) {
        await storage.initializeUserPowerUps(userId, weekStart);
        powerUps = await storage.getUserPowerUps(userId, weekStart);
      }

      // Check if power-up is available
      const powerUp = powerUps[powerUpType];
      if (!powerUp || powerUp.available <= 0) {
        return res.status(400).json({ error: "Power-up not available" });
      }

      // Create temporary activation record (will be linked to pick when pick is created)
      // For now, we'll store it with a temporary pickId that will be updated when pick is made
      const tempPickId = `temp_${userId}_${matchId}_${Date.now()}`;

      res.json({
        success: true,
        powerUpType,
        message: "Power-up ready to activate on next pick",
        tempActivationId: tempPickId,
      });
    } catch (error: any) {
      console.error("Error activating power-up:", error);
      res.status(500).json({ error: "Failed to activate power-up" });
    }
  });

  /**
   * GET /api/powerups/activations/week
   * Get all power-up activations for current week
   */
  app.get("/api/powerups/activations/week", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      // Check premium status
      if (user.subscriptionStatus !== 'active' || user.subscriptionTier !== 'pro_punter') {
        return res.status(403).json({ error: "Premium subscription required" });
      }

      const weekStart = getCurrentWeekStart();
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekEnd.getDate() + 7);

      const activations = await storage.getPowerUpActivations(userId, weekStart, weekEnd);

      res.json({
        weekStart: weekStart.toISOString(),
        weekEnd: weekEnd.toISOString(),
        activations,
      });
    } catch (error: any) {
      console.error("Error fetching power-up activations:", error);
      res.status(500).json({ error: "Failed to fetch activations" });
    }
  });

  /**
   * GET /api/powerups/inventory
   * Get user's earned power-up inventory (free users earn through challenges)
   */
  app.get("/api/powerups/inventory", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const inventory = await storage.getPowerUpInventory(userId);

      // Transform to camelCase for frontend
      res.json({
        analysisPeek: inventory['ANALYSIS_PEEK'] || 0,
        consensusPeek: inventory['CONSENSUS_PEEK'] || 0,
        secondChance: inventory['SECOND_CHANCE'] || 0,
      });
    } catch (error: any) {
      console.error("Error fetching power-up inventory:", error);
      res.status(500).json({ error: "Failed to fetch inventory" });
    }
  });

  /**
   * GET /api/powerups/peeked-matches
   * Get all matches the user has peeked (for unlocking content)
   */
  app.get("/api/powerups/peeked-matches", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const peekedMatches = await storage.getUserPeekedMatches(userId);

      res.json({ peekedMatches });
    } catch (error: any) {
      console.error("Error fetching peeked matches:", error);
      res.status(500).json({ error: "Failed to fetch peeked matches" });
    }
  });

  /**
   * POST /api/powerups/use-peek
   * Use a single-match peek power-up (Analysis Peek or Consensus Peek)
   */
  app.post("/api/powerups/use-peek", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { powerUpType, matchId } = req.body;

      if (!powerUpType || !matchId) {
        return res.status(400).json({ error: "Missing powerUpType or matchId" });
      }

      const validPeekTypes = ['ANALYSIS_PEEK', 'CONSENSUS_PEEK'];
      if (!validPeekTypes.includes(powerUpType)) {
        return res.status(400).json({ error: "Invalid peek power-up type" });
      }

      await storage.usePowerUp(userId, powerUpType, matchId);

      res.json({ success: true, message: `${powerUpType} used successfully` });
    } catch (error: any) {
      console.error("Error using peek power-up:", error);
      res.status(500).json({ error: error.message || "Failed to use power-up" });
    }
  });

  /**
   * POST /api/powerups/activate-day-pass
   * Activate a day pass (Analysis Day Pass or Consensus Day Pass)
   */
  app.post("/api/powerups/activate-day-pass", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { powerUpType } = req.body;

      if (!powerUpType) {
        return res.status(400).json({ error: "Missing powerUpType" });
      }

      const validDayPassTypes = ['ANALYSIS_DAY_PASS', 'CONSENSUS_DAY_PASS'];
      if (!validDayPassTypes.includes(powerUpType)) {
        return res.status(400).json({ error: "Invalid day pass type" });
      }

      const alreadyActive = await storage.checkDayPassActive(userId, powerUpType);
      if (alreadyActive) {
        return res.status(400).json({ error: "Day pass already active" });
      }

      await storage.activateDayPass(userId, powerUpType);

      res.json({ success: true, message: `${powerUpType} activated until 11:59 PM ET` });
    } catch (error: any) {
      console.error("Error activating day pass:", error);
      res.status(500).json({ error: error.message || "Failed to activate day pass" });
    }
  });

  /**
   * GET /api/powerups/day-pass-status
   * Check if user has active day passes
   */
  app.get("/api/powerups/day-pass-status", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const analysisActive = await storage.checkDayPassActive(userId, 'ANALYSIS_DAY_PASS');
      const consensusActive = await storage.checkDayPassActive(userId, 'CONSENSUS_DAY_PASS');

      res.json({
        analysisActive,
        consensusActive,
      });
    } catch (error: any) {
      console.error("Error checking day pass status:", error);
      res.status(500).json({ error: "Failed to check day pass status" });
    }
  });

  /**
   * GET /api/powerups/active-day-passes
   * Get active day passes with expiration times
   */
  app.get("/api/powerups/active-day-passes", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const activePasses = await storage.getActiveDayPasses(userId);
      
      // Check if analysis or consensus pass is active
      const analysisPass = activePasses.find(p => p.powerUpType === 'ANALYSIS_DAY_PASS');
      const consensusPass = activePasses.find(p => p.powerUpType === 'CONSENSUS_DAY_PASS');

      res.json({
        analysisPassActive: !!analysisPass,
        consensusPassActive: !!consensusPass,
        expiresAt: analysisPass?.expiresAt || consensusPass?.expiresAt || null,
      });
    } catch (error: any) {
      console.error("Error fetching active day passes:", error);
      res.status(500).json({ error: "Failed to fetch active day passes" });
    }
  });

  /**
   * POST /api/powerups/use-second-chance
   * Use Second Chance to undo a pick (premium: 1/day, free: earned inventory)
   */
  app.post("/api/powerups/use-second-chance", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { matchId } = req.body;
      if (!matchId) {
        return res.status(400).json({ error: "Match ID required" });
      }

      const result = await storage.useSecondChance(userId, matchId);

      if (!result.success) {
        return res.status(400).json({ error: result.error || 'Cannot use Second Chance' });
      }

      res.json({
        success: true,
        remainingToday: result.remainingToday,
        message: 'Pick undone successfully',
      });
    } catch (error: any) {
      console.error("Error using Second Chance:", error);
      res.status(500).json({ error: error.message || "Failed to use Second Chance" });
    }
  });

  /**
   * GET /api/powerups/full-inventory
   * Get comprehensive power-up inventory for profile display (owner only)
   */
  app.get("/api/powerups/full-inventory", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const inventory = await storage.getFullPowerUpInventory(userId);

      res.json(inventory);
    } catch (error: any) {
      console.error("Error fetching full power-up inventory:", error);
      res.status(500).json({ error: "Failed to fetch power-up inventory" });
    }
  });

  /**
   * GET /api/powerups/match-unlocks/:matchId
   * Check if analysis/consensus has been unlocked for a specific match
   */
  app.get("/api/powerups/match-unlocks/:matchId", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const { matchId } = req.params;

      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      // Check if user used peek power-ups on this match
      const usageRecords = await db
        .select()
        .from(powerUpUsageLog)
        .where(
          and(
            eq(powerUpUsageLog.userId, userId),
            eq(powerUpUsageLog.matchId, matchId),
            or(
              eq(powerUpUsageLog.powerUpType, 'ANALYSIS_PEEK'),
              eq(powerUpUsageLog.powerUpType, 'CONSENSUS_PEEK')
            )
          )
        );

      const analysisUnlocked = usageRecords.some(r => r.powerUpType === 'ANALYSIS_PEEK');
      const consensusUnlocked = usageRecords.some(r => r.powerUpType === 'CONSENSUS_PEEK');

      res.json({
        analysisUnlocked,
        consensusUnlocked,
      });
    } catch (error: any) {
      console.error("Error checking match unlocks:", error);
      res.status(500).json({ error: "Failed to check match unlocks" });
    }
  });

  // ==================== BOUNTIES (SEASON 2) ====================

  // Get today's 4 daily bounties
  app.get("/api/bounties/daily", isAuthenticated, async (req: any, res) => {
    try {
      const { featureFlags } = await import('./config/feature-flags');
      
      if (!featureFlags.ENABLE_BOUNTIES) {
        return res.status(404).json({ error: "Bounties feature not enabled" });
      }

      const userId = req.session.userId;
      const { getCurrentDateET, getAvailableBountiesForUser } = await import('./bounty-system');
      const dateET = getCurrentDateET();

      const bounties = await getAvailableBountiesForUser(userId, dateET);
      res.json({ bounties, date: dateET });
    } catch (error: any) {
      console.error("Error fetching daily bounties:", error);
      res.status(500).json({ error: "Failed to fetch daily bounties" });
    }
  });

  // Select a bounty for the user
  app.post("/api/bounties/select", isAuthenticated, async (req: any, res) => {
    try {
      const { featureFlags } = await import('./config/feature-flags');
      
      if (!featureFlags.ENABLE_BOUNTIES) {
        return res.status(404).json({ error: "Bounties feature not enabled" });
      }

      const userId = req.session.userId;
      const { bountyId, slot } = req.body;

      if (!bountyId) {
        return res.status(400).json({ error: "Bounty ID is required" });
      }

      const { getCurrentDateET, selectBountyForUser } = await import('./bounty-system');
      const dateET = getCurrentDateET();

      const userBounty = await selectBountyForUser(userId, bountyId, dateET, slot || 1);
      res.json({ userBounty });
    } catch (error: any) {
      console.error("Error selecting bounty:", error);
      res.status(400).json({ error: error.message || "Failed to select bounty" });
    }
  });

  // Get user's active bounties with progress
  app.get("/api/bounties/my-active", isAuthenticated, async (req: any, res) => {
    try {
      const { featureFlags } = await import('./config/feature-flags');
      
      if (!featureFlags.ENABLE_BOUNTIES) {
        return res.status(404).json({ error: "Bounties feature not enabled" });
      }

      const userId = req.session.userId;
      const { getCurrentDateET } = await import('./bounty-system');
      const dateET = getCurrentDateET();

      const activeBounties = await storage.getUserActiveBounties(userId, dateET);
      res.json({ activeBounties, date: dateET });
    } catch (error: any) {
      console.error("Error fetching active bounties:", error);
      res.status(500).json({ error: "Failed to fetch active bounties" });
    }
  });

  // Get user's bounty progress (all statuses) for a date
  app.get("/api/bounties/progress", isAuthenticated, async (req: any, res) => {
    try {
      const { featureFlags } = await import('./config/feature-flags');
      
      if (!featureFlags.ENABLE_BOUNTIES) {
        return res.status(404).json({ error: "Bounties feature not enabled" });
      }

      const userId = req.session.userId;
      const { date } = req.query;
      
      const { getCurrentDateET } = await import('./bounty-system');
      const dateET = date as string || getCurrentDateET();

      // Get all bounties for this date (not just active)
      const bounties = await db
        .select()
        .from(userBounties)
        .where(
          and(
            eq(userBounties.userId, userId),
            eq(userBounties.date, dateET)
          )
        );

      res.json({ bounties, date: dateET });
    } catch (error: any) {
      console.error("Error fetching bounty progress:", error);
      res.status(500).json({ error: "Failed to fetch bounty progress" });
    }
  });

  // ==================== COSMETICS ====================

  // Get all cosmetics with unlock status for current user
  app.get("/api/cosmetics", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const allCosmetics = await storage.getAllCosmetics();
      const userCosmetics = await storage.getUserCosmetics(userId);
      const ownershipCounts = await storage.getCosmeticOwnershipCounts();
      const totalUsers = await storage.getUserCount();

      const userCosmeticMap = new Map(
        userCosmetics.map((uc) => [uc.cosmeticId, uc])
      );

      const cosmeticsWithStatus = allCosmetics.map((cosmetic) => {
        const userCosmetic = userCosmeticMap.get(cosmetic.id);
        return {
          ...cosmetic,
          unlocked: !!userCosmetic,
          equipped: userCosmetic?.isEquipped || false,
          unlockedAt: userCosmetic?.unlockedAt || null,
          expiresAt: userCosmetic?.expiresAt || null, // Include expiration for badges
          ownershipCount: ownershipCounts.get(cosmetic.id) || 0,
        };
      });

      // Disable caching to ensure fresh data after cosmetic updates
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      
      res.json({ cosmetics: cosmeticsWithStatus, totalUsers });
    } catch (error: any) {
      console.error("Error fetching cosmetics:", error);
      res.status(500).json({ error: "Failed to fetch cosmetics" });
    }
  });

  // Get user's cosmetics collection
  app.get("/api/users/:userId/cosmetics", async (req: any, res) => {
    try {
      const { userId } = req.params;
      const userCosmetics = await storage.getUserCosmetics(userId);

      const cosmeticIds = userCosmetics.map((uc) => uc.cosmeticId);
      const allCosmetics = await storage.getAllCosmetics();
      const cosmeticsMap = new Map(allCosmetics.map((c) => [c.id, c]));

      const collection = userCosmetics.map((uc) => {
        const cosmetic = cosmeticsMap.get(uc.cosmeticId);
        return {
          ...cosmetic,
          unlocked: true,
          equipped: uc.isEquipped,
          unlockedAt: uc.unlockedAt,
          expiresAt: uc.expiresAt, // Include expiration for badges (null for colors/titles)
        };
      });

      // Disable caching to ensure fresh data after cosmetic updates
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");

      res.json({ cosmetics: collection });
    } catch (error: any) {
      console.error("Error fetching user cosmetics:", error);
      res.status(500).json({ error: "Failed to fetch user cosmetics" });
    }
  });

  // Equip a cosmetic
  app.post("/api/cosmetics/:id/equip", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { id: cosmeticId } = req.params;

      const userCosmetics = await storage.getUserCosmetics(userId);
      const hasCosmetic = userCosmetics.some((uc) => uc.cosmeticId === cosmeticId);

      if (!hasCosmetic) {
        return res.status(403).json({ error: "Cosmetic not unlocked" });
      }

      await storage.equipCosmetic(userId, cosmeticId);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error equipping cosmetic:", error);
      res.status(500).json({ error: error.message || "Failed to equip cosmetic" });
    }
  });

  // Unequip a cosmetic
  app.post("/api/cosmetics/:id/unequip", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { id: cosmeticId } = req.params;

      await storage.unequipCosmetic(userId, cosmeticId);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error unequipping cosmetic:", error);
      res.status(500).json({ error: "Failed to unequip cosmetic" });
    }
  });

  // Apply multiple cosmetics at once
  app.post("/api/cosmetics/apply", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { badgeId, titleId, colorId } = req.body;
      
      console.log("[COSMETICS] Applying cosmetics for user:", userId);
      console.log("[COSMETICS] Badge:", badgeId, "Title:", titleId, "Color:", colorId);

      await storage.applyMultipleCosmetics(userId, badgeId || null, titleId || null, colorId || null);
      
      console.log("[COSMETICS] Successfully applied cosmetics");
      res.json({ success: true });
    } catch (error: any) {
      console.error("[COSMETICS] Error applying cosmetics:", error);
      res.status(500).json({ error: error.message || "Failed to apply cosmetics" });
    }
  });

  // Admin: Unlock all cosmetics
  app.post("/api/admin/cosmetics/unlock-all", isAuthenticated, async (req: any, res) => {
    try {
      const user = await storage.getUser(req.session.userId);
      if (!user?.isAdmin) {
        return res.status(403).json({ error: "Admin access required" });
      }

      await storage.unlockAllCosmeticsForUser(req.session.userId);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error unlocking all cosmetics:", error);
      res.status(500).json({ error: "Failed to unlock all cosmetics" });
    }
  });

  // Database initialization endpoint - visit this once after deployment to set up production database
  app.get('/api/admin/init-database', async (req, res) => {
    try {
      // Check if already initialized by checking if users table exists
      const result = await pool.query(`
        SELECT EXISTS (
          SELECT FROM information_schema.tables 
          WHERE table_schema = 'public' 
          AND table_name = 'users'
        );
      `);
      
      const tablesExist = result.rows[0].exists;
      
      if (tablesExist) {
        return res.json({ 
          message: 'Database already initialized',
          status: 'already_setup'
        });
      }

      // Run seed-data to initialize all tables and seed data
      await seedDatabase();
      
      // Initialize daily gold lottery
      await dailyGoldSelection();

      res.json({ 
        message: 'Production database initialized successfully! All tables created and seeded.',
        status: 'initialized'
      });
    } catch (error: any) {
      console.error('[DB-INIT] Error initializing database:', error);
      res.status(500).json({ 
        message: 'Failed to initialize database',
        error: error.message
      });
    }
  });

  // Public endpoint for random predictions (no auth required)
  // The :offset parameter is just for cache-busting on the frontend
  app.get('/api/predictions/random/:offset?', async (req: any, res) => {
    // Disable HTTP caching for predictions - they change frequently
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    
    try {
      // Get user ID from custom auth session
      const userId = req.session?.userId;
      
      // Get today's date in Melbourne timezone for gold lottery
      const now = new Date();
      const todayUTC = getETDateKey();
      
      // Get all matches with predictions in the time window
      // ONLY show SCHEDULED matches (hide LIVE/FINAL to prevent cheating)
      // Show from 12 hours before match start until match start time (no grace period)
      const currentTime = now.getTime();
      const matches = await storage.getMatches();
      const activeMatches = matches.filter(m => {
        // Only show SCHEDULED matches - once LIVE, they disappear from hero page
        if (m.status !== "SCHEDULED") return false;
        
        const matchTime = new Date(m.startTime).getTime();
        const twelveHoursBefore = matchTime - (12 * 60 * 60 * 1000);
        
        // Show SCHEDULED matches from 12h before to match start (strict cutoff)
        return currentTime >= twelveHoursBefore && currentTime <= matchTime;
      });
      
      if (activeMatches.length === 0) {
        return res.json({ endOfDay: true });
      }
      
      // Filter matches to only those WITH predictions (prevents 404 errors)
      const matchesWithPredictions = [];
      for (const match of activeMatches) {
        const prediction = await storage.getPredictionByMatchId(match.id);
        if (prediction) {
          matchesWithPredictions.push(match);
        }
      }

      if (matchesWithPredictions.length === 0) {
        return res.json({ endOfDay: true });
      }

      // For logged-in users: filter out matches where they've already made a pick
      // For unauthenticated users: show all predictions (no filtering)
      let availableMatches = matchesWithPredictions;
      if (userId) {
        // Check each match to see if user has already made a pick
        const matchesWithoutPicks = [];
        for (const match of matchesWithPredictions) {
          const userPick = await storage.getUserPickForMatch(userId, match.id);
          if (!userPick) {
            matchesWithoutPicks.push(match);
          }
        }
        
        // If user has picked on all available predictions, return end-of-day message
        if (matchesWithoutPicks.length === 0) {
          return res.json({
            endOfDay: true,
            message: "That's all for today! Check back tomorrow for more predictions.",
          });
        }
        
        availableMatches = matchesWithoutPicks;
      }

      // Get random match from available matches (all have predictions guaranteed)
      const randomMatch = availableMatches[Math.floor(Math.random() * availableMatches.length)];

      // Get prediction (guaranteed to exist due to earlier filtering)
      const prediction = await storage.getPredictionByMatchId(randomMatch.id);
      if (!prediction) {
        // This should never happen due to earlier filtering, but TypeScript needs the check
        return res.status(500).json({ message: "Internal error: prediction not found" });
      }

      const homeTeam = await storage.getTeam(randomMatch.homeTeamId);
      const awayTeam = await storage.getTeam(randomMatch.awayTeamId);
      
      const userPick = userId ? await storage.getUserPickForMatch(userId, randomMatch.id) : null;
      
      // Check if user is today's gold lottery winner
      let isGold = false;
      if (userId) {
        const dailyGold = await storage.getDailyGold(todayUTC);
        
        if (dailyGold && dailyGold.winnerId === userId) {
          // Show gold if:
          // 1. Not claimed yet (first time seeing prediction)
          // 2. Already claimed AND this is the gold match (persist across refreshes)
          if (!dailyGold.claimed) {
            isGold = true;
            console.log(`[GOLD] User ${userId} claiming gold for match ${randomMatch.id}`);
            // Mark gold as claimed when user sees their first prediction
            await storage.updateDailyGold(todayUTC, {
              claimed: true,
              claimedAt: new Date(),
              claimedMatchId: randomMatch.id,
            });
          } else if (dailyGold.claimedMatchId === randomMatch.id) {
            // This is their gold match - keep showing it as gold
            isGold = true;
            console.log(`[GOLD] User ${userId} viewing gold match ${randomMatch.id} - isGold=true`);
          } else {
            console.log(`[GOLD] User ${userId} NOT gold - claimedMatchId: ${dailyGold.claimedMatchId}, currentMatch: ${randomMatch.id}`);
          }
        }
      }

      // Check if user is premium (for other features)
      const user = userId ? await storage.getUser(userId) : null;
      const { isPremiumUser } = await import("./utils/premium");
      const hasAnalysisAccess = isPremiumUser(user);
      
      // Full analysis is now FREE for all users
      // Never expose community stats on public endpoint to prevent data leakage
      res.json({
        match: {
          id: randomMatch.id,
          sport: randomMatch.sport,
          league: randomMatch.league,
          homeTeam: homeTeam?.name || "",
          awayTeam: awayTeam?.name || "",
          startTime: randomMatch.startTime,
          status: randomMatch.status,
        },
        prediction: {
          machinePick: prediction.machinePick,
          confidencePct: prediction.confidencePct,
          rawConfidencePct: prediction.rawConfidencePct,
          rationaleBullets: prediction.rationaleBullets as string[],
          fullAnalysis: prediction.fullAnalysis, // Free for all users
        },
        isGold,
        userPick: userPick ? { choice: userPick.choice } : undefined,
        communityStats: null, // Always null on public endpoint
        isPremium: hasAnalysisAccess,
      });
    } catch (error) {
      console.error("Error fetching random prediction:", error);
      res.status(500).json({ message: "Failed to fetch prediction" });
    }
  });

  app.get('/api/predictions/spotlight', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      
      // Only show SCHEDULED matches that haven't started yet (same logic as random endpoint)
      const currentTime = Date.now();
      const matches = await storage.getMatches();
      const scheduledMatch = matches.find(m => {
        if (m.status !== "SCHEDULED") return false;
        const matchTime = new Date(m.startTime).getTime();
        return currentTime <= matchTime;
      });
      
      if (!scheduledMatch) {
        return res.status(404).json({ message: "No predictions available" });
      }

      const prediction = await storage.getPredictionByMatchId(scheduledMatch.id);
      if (!prediction) {
        return res.status(404).json({ message: "No prediction found" });
      }

      const homeTeam = await storage.getTeam(scheduledMatch.homeTeamId);
      const awayTeam = await storage.getTeam(scheduledMatch.awayTeamId);
      
      const userPick = await storage.getUserPickForMatch(userId, scheduledMatch.id);
      
      const goldDate = getETDateKey();
      const dailyGold = await storage.getDailyGold(goldDate);
      const isGold = dailyGold?.winnerId === userId && dailyGold?.claimedMatchId === scheduledMatch.id;

      let communityStats = null;
      if (userPick) {
        const counter = await storage.getCommunityCounter(scheduledMatch.id);
        if (counter) {
          const totalCount = counter.agreeCount + counter.disagreeCount;
          communityStats = {
            agreeCount: counter.agreeCount,
            disagreeCount: counter.disagreeCount,
            totalCount,
            agreePercent: totalCount >= 25 ? Math.round((counter.agreeCount / totalCount) * 100) : 0,
            disagreePercent: totalCount >= 25 ? Math.round((counter.disagreeCount / totalCount) * 100) : 0,
          };
        }
      }

      // Check if user is premium (for analysis access)
      const user = await storage.getUser(userId);
      const { isPremiumUser } = await import("./utils/premium");
      const hasAnalysisAccess = isPremiumUser(user);
      
      // Match has started - show analysis to everyone
      const now = Date.now();
      const matchStarted = new Date(scheduledMatch.startTime).getTime() < now;
      const showFullAnalysis = matchStarted || hasAnalysisAccess;
      
      res.json({
        match: {
          id: scheduledMatch.id,
          sport: scheduledMatch.sport,
          league: scheduledMatch.league,
          homeTeam: homeTeam?.name || "",
          awayTeam: awayTeam?.name || "",
          startTime: scheduledMatch.startTime,
          status: scheduledMatch.status,
        },
        prediction: {
          machinePick: prediction.machinePick,
          confidencePct: prediction.confidencePct,
          rawConfidencePct: prediction.rawConfidencePct,
          rationaleBullets: prediction.rationaleBullets as string[],
          fullAnalysis: showFullAnalysis ? prediction.fullAnalysis : null,
        },
        isGold,
        userPick: userPick ? { choice: userPick.choice } : undefined,
        communityStats,
        isPremium: hasAnalysisAccess,
      });
    } catch (error) {
      console.error("Error fetching spotlight:", error);
      res.status(500).json({ message: "Failed to fetch prediction" });
    }
  });

  // Export feed for Reddit promotion - no auth required (public endpoint)
  app.get('/api/predictions/export-feed', async (req: any, res) => {
    try {
      const allData = await storage.getAllPredictionsForExport();
      res.json(allData);
    } catch (error) {
      console.error("Error fetching export feed:", error);
      res.status(500).json({ message: "Failed to fetch export feed" });
    }
  });

  app.get('/api/picks/:matchId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { matchId } = req.params;

      const pick = await storage.getUserPickForMatch(userId, matchId);
      
      if (!pick) {
        return res.json(null);
      }

      res.json({ pick: pick.choice });
    } catch (error) {
      console.error("Error fetching user pick:", error);
      res.status(500).json({ message: "Failed to fetch pick" });
    }
  });

  app.post('/api/picks', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      
      // Validate request body
      const parseResult = insertPickSchema.safeParse(req.body);
      if (!parseResult.success) {
        return res.status(400).json({ message: "Invalid request data" });
      }
      const validated = parseResult.data;

      // Validate match status and time
      const match = await storage.getMatch(validated.matchId);
      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }
      if (match.status !== "SCHEDULED") {
        return res.status(400).json({ message: "Cannot pick on matches that have started or finished" });
      }
      
      // Time-based check - reject picks after match start
      const currentTime = Date.now();
      const matchStartTime = new Date(match.startTime).getTime();
      if (currentTime > matchStartTime) {
        return res.status(400).json({ message: "Match has already started" });
      }

      const existingPick = await storage.getUserPickForMatch(userId, validated.matchId);
      if (existingPick) {
        return res.status(400).json({ message: "Pick already made for this match" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // Create pick (no power-up validation needed - confidence levels are free for all)
      await storage.createPickWithTransaction({
        pick: {
          matchId: validated.matchId,
          userId,
          choice: validated.choice,
          confidenceLevel: validated.confidenceLevel,
        },
        choice: validated.choice as "AGREE" | "DISAGREE",
        ledgerEntries: [], // No power-up ledger entries needed
      });

      // Generate username if needed (user already fetched above)
      if (!user.username) {
        const randomUsername = `punter${Math.random().toString(36).substring(2, 8)}`;
        await storage.updateUser(userId, { username: randomUsername });
      }

      const achievements = await storage.getUserAchievements(userId);
      const hasFirstPick = achievements.some(a => a.achievementId === "first_pick");
      if (!hasFirstPick) {
        await storage.createUserAchievement({
          userId,
          achievementId: "first_pick",
          progress: 1,
        });
      }

      res.json({ success: true });

      setImmediate(async () => {
        try {
          const match = await storage.getMatch(validated.matchId);
          if (match) {
            const homeTeam = await storage.getTeam(match.homeTeamId);
            const awayTeam = await storage.getTeam(match.awayTeamId);
            
            await notifyFollowerActivity(userId, "pick", {
              homeTeam: homeTeam?.name || "",
              awayTeam: awayTeam?.name || "",
              result: validated.choice,
            });
          }
        } catch (error) {
          console.error("Error sending follower notifications:", error);
        }
      });
    } catch (error) {
      console.error("Error creating pick:", error);
      res.status(500).json({ message: "Failed to create pick" });
    }
  });

  /**
   * POST /api/picks/undo
   * Undo the most recent pick (Second Chance power-up)
   */
  app.post('/api/picks/undo', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { matchId } = req.body;
      if (!matchId) {
        return res.status(400).json({ message: "Missing matchId" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(401).json({ message: "User not found" });
      }

      // Check premium status
      const isPremium = user.subscriptionStatus === 'active' && user.subscriptionTier === 'pro_punter';
      if (!isPremium) {
        return res.status(403).json({ message: "Premium feature: Second Chance power-up required" });
      }

      // Check if user has Second Chance available
      const SECOND_CHANCE_DAILY_LIMIT = 1;
      const now = new Date();
      const lastReset = user.lastPowerUpReset ? new Date(user.lastPowerUpReset) : null;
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

      let currentSecondChancesUsed = user.secondChancesUsedToday || 0;
      let bonusSecondChances = user.bonusSecondChances || 0;
      if (needsReset) {
        currentSecondChancesUsed = 0;
        bonusSecondChances = 0;
      }

      const secondChancesAvailable = Math.max(0, SECOND_CHANCE_DAILY_LIMIT + bonusSecondChances - currentSecondChancesUsed);
      if (secondChancesAvailable === 0) {
        return res.status(403).json({ message: "No Second Chance power-ups remaining today" });
      }

      // Check if pick exists
      const userPick = await storage.getUserPickForMatch(userId, matchId);
      if (!userPick) {
        return res.status(404).json({ message: "No pick found for this match" });
      }

      // Check if match has started (can't undo after match starts)
      const match = await storage.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      if (match.status !== 'SCHEDULED') {
        return res.status(400).json({ message: "Cannot undo pick after match has started" });
      }

      // Undo pick with transaction (delete + decrement counter atomically)
      await storage.undoPickWithTransaction({
        userId,
        matchId,
        choice: userPick.choice as "AGREE" | "DISAGREE",
      });

      // Increment second chances used
      await storage.updateUser(userId, {
        secondChancesUsedToday: currentSecondChancesUsed + 1,
        lastPowerUpReset: needsReset ? now : user.lastPowerUpReset,
      });

      res.json({ message: "Pick successfully undone" });
    } catch (error) {
      console.error("Error undoing pick:", error);
      res.status(500).json({ message: "Failed to undo pick" });
    }
  });

  app.get('/api/community/:matchId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const { matchId } = req.params;

      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      // Must have made a pick first
      const userPick = await storage.getUserPickForMatch(userId, matchId);
      if (!userPick) {
        return res.status(403).json({ message: "Must make a pick to view community stats" });
      }

      // Check if user has used Consensus View power-up
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(401).json({ message: "User not found" });
      }

      // Check premium status
      const isPremium = user.subscriptionStatus === 'active' && user.subscriptionTier === 'pro_punter';
      if (!isPremium) {
        return res.status(403).json({ message: "Premium feature: Consensus View power-up required" });
      }

      // Check if user has Consensus View available
      const CONSENSUS_VIEW_DAILY_LIMIT = 1;
      const now = new Date();
      const lastReset = user.lastPowerUpReset ? new Date(user.lastPowerUpReset) : null;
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

      let currentConsensusViewsUsed = user.consensusViewsUsedToday || 0;
      let bonusConsensusViews = user.bonusConsensusViews || 0;
      if (needsReset) {
        currentConsensusViewsUsed = 0;
        bonusConsensusViews = 0;
      }

      const consensusViewsAvailable = Math.max(0, CONSENSUS_VIEW_DAILY_LIMIT + bonusConsensusViews - currentConsensusViewsUsed);
      if (consensusViewsAvailable === 0) {
        return res.status(403).json({ message: "No Consensus View power-ups remaining today" });
      }

      // Increment consensus views used
      await storage.updateUser(userId, {
        consensusViewsUsedToday: currentConsensusViewsUsed + 1,
        lastPowerUpReset: needsReset ? now : user.lastPowerUpReset,
      });

      const counter = await storage.getCommunityCounter(matchId);
      res.json(counter || { agreeCount: 0, disagreeCount: 0 });
    } catch (error) {
      console.error("Error fetching community stats:", error);
      res.status(500).json({ message: "Failed to fetch community stats" });
    }
  });

  app.get('/api/completed/live', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const matches = await storage.getMatches();
      
      const completedMatches = await Promise.all(
        matches
          .filter(m => ["LIVE", "PROVISIONAL", "FINAL"].includes(m.status))
          .map(async (match) => {
            const homeTeam = await storage.getTeam(match.homeTeamId);
            const awayTeam = await storage.getTeam(match.awayTeamId);
            const prediction = await storage.getPredictionByMatchId(match.id);
            const userPick = userId ? await storage.getUserPickForMatch(userId, match.id) : null;
            const grading = await storage.getGradingByMatchId(match.id);

            const matchDate = new Date(match.startTime);
            const goldDate = getETDateKey(matchDate);
            const dailyGold = await storage.getDailyGold(goldDate);

            let isMachineCorrect: boolean | undefined;
            let isUserCorrect: boolean | undefined;

            if (grading) {
              isMachineCorrect = grading.isMachineCorrect;
              
              if (userPick) {
                isUserCorrect = 
                  (userPick.choice === "AGREE" && grading.isMachineCorrect) ||
                  (userPick.choice === "DISAGREE" && !grading.isMachineCorrect);
              }
            }

            return {
              id: match.id,
              homeTeam: homeTeam?.name || "",
              awayTeam: awayTeam?.name || "",
              league: match.league,
              startTime: match.startTime,
              status: match.status,
              scoreHome: match.scoreHome,
              scoreAway: match.scoreAway,
              clock: match.clock,
              machinePick: prediction?.machinePick || "",
              userChoice: userPick?.choice,
              isGold: userId && dailyGold?.winnerId === userId && dailyGold?.claimedMatchId === match.id,
              isMachineCorrect,
              isUserCorrect,
            };
          })
      );

      res.json(completedMatches);
    } catch (error) {
      console.error("Error fetching completed matches:", error);
      res.status(500).json({ message: "Failed to fetch completed matches" });
    }
  });

  app.get('/api/completed/:matchId/recap', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const { matchId } = req.params;

      const match = await storage.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);
      const prediction = await storage.getPredictionByMatchId(match.id);
      const userPick = userId ? await storage.getUserPickForMatch(userId, match.id) : null;
      const grading = await storage.getGradingByMatchId(match.id);

      const matchDate = new Date(match.startTime);
      const goldDate = getETDateKey(matchDate);
      const dailyGold = await storage.getDailyGold(goldDate);
      const isGold = userId && dailyGold?.winnerId === userId && dailyGold?.claimedMatchId === match.id;

      let userResult;
      if (userId && userPick && grading) {
        const userWasCorrect = 
          (userPick.choice === "AGREE" && grading.isMachineCorrect) ||
          (userPick.choice === "DISAGREE" && !grading.isMachineCorrect);

        const user = await storage.getUser(userId);
        const starsDelta = userWasCorrect ? (isGold ? 2 : 1) : -1;
        userResult = {
          choice: userPick.choice,
          wasCorrect: userWasCorrect,
          starsDelta,
          newStreak: user?.currentStreak || 0,
          streakProgress: `${user?.currentStreak || 0}/3`,
        };
      }

      res.json({
        match: {
          id: match.id,
          homeTeam: homeTeam?.name || "",
          awayTeam: awayTeam?.name || "",
          league: match.league,
          sport: match.sport,
          startTime: match.startTime,
          status: match.status,
          scoreHome: match.scoreHome,
          scoreAway: match.scoreAway,
          officialResult: match.officialResult || "",
        },
        prediction: prediction ? {
          machinePick: prediction.machinePick,
          confidencePct: prediction.confidencePct,
          rationaleBullets: prediction.rationaleBullets as string[],
          fullAnalysis: prediction.fullAnalysis,
          sources: prediction.sources as any[],
          analysisAt: prediction.analysisAt,
          modelVersion: prediction.modelVersion,
          contentHash: prediction.contentHash,
        } : null,
        grading: grading ? {
          isMachineCorrect: grading.isMachineCorrect,
          postMortemAnalysis: grading.postMortemAnalysis,
        } : null,
        userResult,
        isGold,
      });
    } catch (error) {
      console.error("Error fetching recap:", error);
      res.status(500).json({ message: "Failed to fetch recap" });
    }
  });

  // Get current week info
  app.get('/api/leaderboards/week-info', async (req: any, res) => {
    try {
      const { start, end } = storage.getCurrentWeekBoundaries();
      res.json({
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        weekNumber: Math.ceil((end.getTime() - new Date(end.getFullYear(), 0, 1).getTime()) / (7 * 24 * 60 * 60 * 1000)),
      });
    } catch (error) {
      console.error("Error fetching week info:", error);
      res.status(500).json({ message: "Failed to fetch week info" });
    }
  });

  // Monthly competitions - Get current month's leaderboard
  app.get('/api/competitions/monthly/current', async (req: any, res) => {
    try {
      const { start, end } = storage.getCurrentMonthBoundaries();
      
      const leaderboard = await db
        .select({
          userId: pointsLedger.userId,
          username: users.username,
          rank: users.rank,
          stars: sql<number>`SUM(${pointsLedger.delta})`.as("stars"),
        })
        .from(pointsLedger)
        .innerJoin(users, eq(pointsLedger.userId, users.id))
        .where(and(gte(pointsLedger.createdAt, start), lte(pointsLedger.createdAt, end)))
        .groupBy(pointsLedger.userId, users.username, users.rank)
        .orderBy(desc(sql`SUM(${pointsLedger.delta})`))
        .limit(100);

      const leaderboardWithExtras = await Promise.all(
        leaderboard.map(async (entry, index) => {
          const user = await storage.getUser(entry.userId);
          
          return {
            position: index + 1,
            userId: entry.userId,
            username: entry.username,
            rank: entry.rank,
            stars: entry.stars || 0,
            isPremium: isPremiumUser(user),
          };
        })
      );

      const now = new Date();
      const daysRemaining = Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

      res.json({
        leaderboard: leaderboardWithExtras,
        metadata: {
          startDate: start.toISOString(),
          endDate: end.toISOString(),
          daysRemaining: Math.max(0, daysRemaining),
        },
      });
    } catch (error) {
      console.error("Error fetching monthly leaderboard:", error);
      res.status(500).json({ message: "Failed to fetch monthly leaderboard" });
    }
  });

  // Monthly competitions - Get past monthly winners
  app.get('/api/competitions/monthly/history', async (req: any, res) => {
    try {
      const winners = await storage.getAllMonthlyWinners();
      
      const winnersWithExtras = await Promise.all(
        winners.map(async (winner) => {
          const user = await storage.getUser(winner.userId);
          
          return {
            ...winner,
            isPremium: isPremiumUser(user),
          };
        })
      );
      
      res.json(winnersWithExtras);
    } catch (error) {
      console.error("Error fetching monthly winners history:", error);
      res.status(500).json({ message: "Failed to fetch monthly winners history" });
    }
  });

  // Public endpoint to fetch all weekly winners for Victory Log
  app.get('/api/victory-log', async (req: any, res) => {
    try {
      const winners = await storage.getAllWeeklyWinners();
      
      const winnersWithPremium = await Promise.all(
        winners.map(async (winner) => {
          const user = await storage.getUser(winner.userId);
          return {
            ...winner,
            isPremium: isPremiumUser(user),
          };
        })
      );
      
      res.json(winnersWithPremium);
    } catch (error) {
      console.error("Error fetching weekly winners:", error);
      res.status(500).json({ message: "Failed to fetch weekly winners" });
    }
  });

  app.get('/api/leaderboards/my-position', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Not authenticated" });
      }

      const { period = "weekly", board = "stars" } = req.query;
      
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      
      console.log(`📊 Fetching ${period} position for user ${userId}`);
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const positionData = await storage.getUserLeaderboardPosition(userId, period as string, board as string);
      
      if (!positionData) {
        return res.status(500).json({ message: "Failed to calculate position" });
      }

      console.log(`✅ Returning ${period} position: ${positionData.position}, stars: ${positionData.stars}`);

      res.json({
        position: positionData.position,
        userId: user.id,
        username: user.username || user.email,
        rank: user.rank,
        stars: positionData.stars,
        isPremium: isPremiumUser(user),
        gapToFirst: positionData.gapToFirst,
        topUserStars: positionData.topUserStars,
        totalUsers: positionData.totalUsers,
      });
    } catch (error) {
      console.error("Error fetching user leaderboard position:", error);
      res.status(500).json({ message: "Failed to fetch position" });
    }
  });

  app.get('/api/leaderboards', async (req: any, res) => {
    try {
      const { period = "all", board = "stars" } = req.query;
      const leaderboard = await storage.getLeaderboard(period as string, board as string);
      
      // Cache achievements lookup once for all users
      const allAchievements = await storage.getAllAchievements();
      
      const leaderboardWithExtras = await Promise.all(
        leaderboard.map(async (entry, index) => {
          const userAchievements = await storage.getUserAchievements(entry.userId);
          const user = await storage.getUser(entry.userId);
          
          const achievements = userAchievements
            .map(ua => {
              const achievement = allAchievements.find(a => a.id === ua.achievementId);
              return achievement?.title || "";
            })
            .filter(title => title !== "");
          
          return {
            ...entry,
            position: index + 1,
            achievements,
            isPremium: isPremiumUser(user),
          };
        })
      );
      
      res.json(leaderboardWithExtras);
    } catch (error) {
      console.error("Error fetching leaderboards:", error);
      res.status(500).json({ message: "Failed to fetch leaderboards" });
    }
  });

  // Admin endpoint to export weekly winners for prize distribution
  // TODO: Replace with proper role-based authorization system
  app.get('/api/admin/weekly-winners', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      
      // Simple admin check - only allow specific admin user ID
      // Admin user ID from environment variable or default (set ADMIN_USER_ID in secrets)
      const adminUserId = process.env.ADMIN_USER_ID || '12326046'; // Default to current user for testing
      
      if (userId !== adminUserId) {
        return res.status(403).json({ 
          message: "Forbidden: Admin access required" 
        });
      }

      const { start, end } = storage.getCurrentWeekBoundaries();
      const leaderboard = await storage.getLeaderboard("weekly", "stars");
      
      if (!leaderboard || leaderboard.length === 0) {
        return res.json({
          weekStart: start.toISOString(),
          weekEnd: end.toISOString(),
          winners: [],
        });
      }

      // Get top 10 winners with full details
      const winners = await Promise.all(
        leaderboard.slice(0, 10).map(async (entry, index) => {
          const user = await storage.getUser(entry.userId);
          const userAchievements = await storage.getUserAchievements(entry.userId);
          const allAchievements = await storage.getAllAchievements();
          
          const achievements = userAchievements
            .map(ua => {
              const achievement = allAchievements.find(a => a.id === ua.achievementId);
              return achievement?.title || "";
            })
            .filter(title => title !== "");

          return {
            position: index + 1,
            userId: entry.userId,
            username: entry.username || entry.email || "Unknown",
            email: entry.email,
            stars: entry.stars || 0,
            rank: entry.rank,
            emailVerified: user?.emailVerified || false,
            achievements,
          };
        })
      );

      res.json({
        weekStart: start.toISOString(),
        weekEnd: end.toISOString(),
        exportedAt: new Date().toISOString(),
        winners,
      });
    } catch (error) {
      console.error("Error exporting weekly winners:", error);
      res.status(500).json({ message: "Failed to export weekly winners" });
    }
  });

  // Admin endpoint to backfill totalCareerStars for all-time leaderboard fix
  app.post('/api/admin/backfill-career-stars', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      const adminUserId = process.env.ADMIN_USER_ID || '12326046';
      
      if (userId !== adminUserId) {
        return res.status(403).json({ 
          message: "Forbidden: Admin access required" 
        });
      }

      console.log('[BACKFILL] Starting totalCareerStars backfill...');
      
      // Get all users
      const allUsers = await db.select({ id: users.id }).from(users);
      console.log(`[BACKFILL] Found ${allUsers.length} users to process`);
      
      let updated = 0;
      for (const user of allUsers) {
        // Calculate total stars from points ledger
        const result = await db
          .select({
            totalStars: sql<number>`COALESCE(SUM(${pointsLedger.delta}), 0)`.as('totalStars')
          })
          .from(pointsLedger)
          .where(eq(pointsLedger.userId, user.id));
        
        const totalStars = result[0]?.totalStars || 0;
        
        // Update user's totalCareerStars
        await db
          .update(users)
          .set({ totalCareerStars: totalStars })
          .where(eq(users.id, user.id));
        
        updated++;
        
        if (updated % 10 === 0) {
          console.log(`[BACKFILL] Processed ${updated}/${allUsers.length} users...`);
        }
      }
      
      console.log(`[BACKFILL] ✅ Successfully backfilled totalCareerStars for ${updated} users`);
      
      res.json({
        success: true,
        usersUpdated: updated,
        message: `Successfully backfilled totalCareerStars for ${updated} users`
      });
    } catch (error: any) {
      console.error('[BACKFILL] ❌ Error during backfill:', error);
      res.status(500).json({ 
        success: false,
        message: "Failed to backfill career stars",
        error: error.message 
      });
    }
  });

  // Daily Challenges endpoints (DEPRECATED - replaced by bounty system)
  // Kept for backward compatibility - returns empty arrays
  app.get('/api/challenges/daily', isAuthenticated, async (req: any, res) => {
    // Daily challenges replaced by bounty system in Season 2
    // Return empty array for backward compatibility
    res.json([]);
  });

  app.get('/api/challenges/history', isAuthenticated, async (req: any, res) => {
    // Daily challenges replaced by bounty system in Season 2
    // Return empty array for backward compatibility
    res.json([]);
  });

  app.get('/api/users/search', isAuthenticated, async (req: any, res) => {
    try {
      const { q } = req.query;
      if (!q || typeof q !== "string") {
        return res.json([]);
      }

      const users = await storage.searchUsers(q);
      const results = users.map(user => ({
        id: user.id,
        username: user.username || user.email || "Unknown",
        rank: user.rank,
        stars: user.stars,
        achievements: [],
      }));

      res.json(results);
    } catch (error) {
      console.error("Error searching users:", error);
      res.status(500).json({ message: "Failed to search users" });
    }
  });

  app.patch('/api/user/preferences', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { emailNotifications, notifyRankUp, notifyAchievement, notifyMatchStart, notifyFollowerPick } = req.body;
      
      const updates: any = {};
      if (typeof emailNotifications === 'boolean') updates.emailNotifications = emailNotifications;
      if (typeof notifyRankUp === 'boolean') updates.notifyRankUp = notifyRankUp;
      if (typeof notifyAchievement === 'boolean') updates.notifyAchievement = notifyAchievement;
      if (typeof notifyMatchStart === 'boolean') updates.notifyMatchStart = notifyMatchStart;
      if (typeof notifyFollowerPick === 'boolean') updates.notifyFollowerPick = notifyFollowerPick;

      await storage.updateUser(userId, updates);
      res.json({ success: true });
    } catch (error) {
      console.error("Error updating preferences:", error);
      res.status(500).json({ message: "Failed to update preferences" });
    }
  });

  // Get real-time career stars from points ledger (single source of truth)
  app.get('/api/user/career-stars', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      // Calculate total stars from points ledger (real-time, authoritative source)
      const result = await db
        .select({
          totalStars: sql<number>`COALESCE(SUM(${pointsLedger.delta}), 0)`.as('totalStars')
        })
        .from(pointsLedger)
        .where(eq(pointsLedger.userId, userId));
      
      const totalCareerStars = result[0]?.totalStars || 0;

      res.json({ totalCareerStars });
    } catch (error) {
      console.error("Error fetching career stars:", error);
      res.status(500).json({ message: "Failed to fetch career stars" });
    }
  });

  app.post('/api/user/change-password', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { currentPassword, newPassword } = req.body;
      
      if (!currentPassword || !newPassword) {
        return res.status(400).json({ message: "Current and new password are required" });
      }

      if (newPassword.length < 6) {
        return res.status(400).json({ message: "New password must be at least 6 characters" });
      }

      const user = await storage.getUser(userId);
      if (!user || !user.password) {
        return res.status(400).json({ message: "Cannot change password for this account" });
      }

      const bcrypt = await import('bcrypt');
      const validPassword = await bcrypt.compare(currentPassword, user.password);
      if (!validPassword) {
        return res.status(400).json({ message: "Current password is incorrect" });
      }

      const hashedPassword = await bcrypt.hash(newPassword, 10);
      await storage.updateUser(userId, { password: hashedPassword });
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error changing password:", error);
      res.status(500).json({ message: "Failed to change password" });
    }
  });

  app.get('/api/user/export-data', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const data = await storage.exportUserData(userId);
      res.json(data);
    } catch (error) {
      console.error("Error exporting user data:", error);
      res.status(500).json({ message: "Failed to export data" });
    }
  });

  app.delete('/api/user/account', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      await storage.deleteUserAccount(userId);
      
      req.session.destroy((err: any) => {
        if (err) {
          console.error("Error destroying session after account deletion:", err);
        }
        res.clearCookie("connect.sid");
        res.json({ success: true, message: "Account deleted successfully" });
      });
    } catch (error) {
      console.error("Error deleting account:", error);
      res.status(500).json({ message: "Failed to delete account" });
    }
  });

  app.get('/api/users/:userId/summary', async (req: any, res) => {
    // Disable HTTP caching for user data
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    
    try {
      const currentUserId = req.session?.userId || null;
      const { userId } = req.params;

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const achievements = await storage.getUserAchievements(userId);
      const allAchievements = await storage.getAllAchievements();
      const achievementDetails = achievements
        .map((ua) => {
          const achievement = allAchievements.find(a => a.id === ua.achievementId);
          return achievement ? {
            id: achievement.id,
            title: achievement.title,
            tier: achievement.tier,
            unlockedAt: ua.unlockedAt,
            isSecret: achievement.isSecret,
          } : null;
        })
        .filter(ach => {
          // Filter out null values and secret achievements unless user is viewing own profile
          if (!ach) return false;
          // Only show secret achievements on user's own profile
          if (ach.isSecret && currentUserId !== userId) {
            return false;
          }
          return true;
        });

      const isFollowing = currentUserId ? await storage.isFollowing(currentUserId, userId) : false;
      const stats = await storage.getUserStats(userId);
      
      // Only show recent picks to authenticated users
      // Pass currentUserId as viewerId to filter picks based on what viewer can see
      const recentPicks = currentUserId ? await storage.getUserRecentPicks(userId, 10, currentUserId) : [];

      const isMutualFollow = currentUserId && currentUserId !== userId 
        ? await storage.isFollowing(userId, currentUserId) 
        : false;

      const followers = await storage.getFollowers(userId);
      const following = await storage.getFollowing(userId);
      const weeklyWinCount = await storage.getUserWeeklyWinCount(userId);

      res.json({
        user: {
          id: user.id,
          username: user.username || user.email || "Unknown",
          rank: user.rank,
          stars: user.stars,
          totalCareerStars: user.totalCareerStars || 0,
          currentStreak: user.currentStreak,
          bestStreak: user.bestStreak,
          weeklyWinCount,
          isPremium: isPremiumUser(user),
        },
        stats,
        achievements: achievementDetails.filter(a => a !== null),
        recentPicks,
        isFollowing,
        canMessage: isFollowing && isMutualFollow,
        followersCount: followers.length,
        followingCount: following.length,
        following,
      });
    } catch (error) {
      console.error("Error fetching user summary:", error);
      res.status(500).json({ message: "Failed to fetch user summary" });
    }
  });

  app.post('/api/follow/:userId', isAuthenticated, async (req: any, res) => {
    try {
      const followerId = req.session.userId;
      const { userId } = req.params;

      await storage.createFollow({
        followerId,
        followeeId: userId,
      });

      res.json({ success: true });
    } catch (error) {
      console.error("Error creating follow:", error);
      res.status(500).json({ message: "Failed to follow user" });
    }
  });

  app.delete('/api/follow/:userId', isAuthenticated, async (req: any, res) => {
    try {
      const followerId = req.session.userId;
      const { userId } = req.params;

      await storage.deleteFollow(followerId, userId);

      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting follow:", error);
      res.status(500).json({ message: "Failed to unfollow user" });
    }
  });

  app.get('/api/users/:userId/followers', async (req: any, res) => {
    try {
      const { userId } = req.params;
      
      const followers = await storage.getFollowers(userId);
      const followerDetails = await Promise.all(
        followers.map(async (follow) => {
          const user = await storage.getUser(follow.followerId);
          if (!user) return null;
          
          const legacyMap: Record<string, string> = {
            ROOKIE: "Rookie", APPRENTICE: "Challenger", CHALLENGER: "Elite",
            MASTER: "Master", SLAYER: "Legend", ORACLE: "Oracle",
          };
          const normalizedRank = legacyMap[user.rank] || user.rank || "Rookie";
          
          return {
            id: user.id,
            username: user.username || user.email || "Unknown",
            rank: normalizedRank,
            stars: user.stars || 0,
            isPremium: isPremiumUser(user),
          };
        })
      );

      res.json(followerDetails.filter(user => user !== null));
    } catch (error) {
      console.error("Error fetching followers:", error);
      res.status(500).json({ message: "Failed to fetch followers" });
    }
  });

  app.delete('/api/users/:userId/remove-follower/:followerId', isAuthenticated, async (req: any, res) => {
    try {
      const currentUserId = req.session.userId;
      const { userId, followerId } = req.params;

      if (currentUserId !== userId) {
        return res.status(403).json({ message: "Can only remove followers from your own profile" });
      }

      await storage.deleteFollow(followerId, currentUserId);

      res.json({ success: true });
    } catch (error) {
      console.error("Error removing follower:", error);
      res.status(500).json({ message: "Failed to remove follower" });
    }
  });

  app.get('/api/users/:userId/following', async (req: any, res) => {
    try {
      const { userId } = req.params;
      
      const following = await storage.getFollowing(userId);
      const followingDetails = await Promise.all(
        following.map(async (follow) => {
          const user = await storage.getUser(follow.followeeId);
          if (!user) return null;
          
          const legacyMap: Record<string, string> = {
            ROOKIE: "Rookie", APPRENTICE: "Challenger", CHALLENGER: "Elite",
            MASTER: "Master", SLAYER: "Legend", ORACLE: "Oracle",
          };
          const normalizedRank = legacyMap[user.rank] || user.rank || "Rookie";
          
          return {
            id: user.id,
            username: user.username || user.email || "Unknown",
            rank: normalizedRank,
            stars: user.stars || 0,
            isPremium: isPremiumUser(user),
          };
        })
      );

      res.json(followingDetails.filter(user => user !== null));
    } catch (error) {
      console.error("Error fetching following:", error);
      res.status(500).json({ message: "Failed to fetch following" });
    }
  });

  app.get('/api/machine/stats', async (_req, res) => {
    try {
      const stats = await storage.getMachineStats();
      res.json({
        currentStreak: stats.currentStreak,
        bestStreak: stats.bestStreak,
        totalCorrect: stats.totalCorrect,
        totalGraded: stats.totalGraded,
      });
    } catch (error) {
      console.error("Error fetching machine stats:", error);
      res.status(500).json({ message: "Failed to fetch machine stats" });
    }
  });

  app.get('/api/analytics', requirePremium(storage), async (_req, res) => {
    try {
      // Get all graded matches with full details for analytics
      const allGradedWithDetails = await db
        .select({
          matchId: matches.id,
          league: matches.league,
          startTime: matches.startTime,
          isMachineCorrect: grading.isMachineCorrect,
          machinePick: predictions.machinePick,
          confidencePct: predictions.confidencePct,
        })
        .from(grading)
        .innerJoin(matches, eq(grading.matchId, matches.id))
        .innerJoin(predictions, eq(predictions.matchId, matches.id));
      
      // Daily performance breakdown
      const dailyBreakdown: Record<string, { wins: number; total: number; units: number }> = {};
      allGradedWithDetails.forEach(match => {
        const dateKey = match.startTime.toISOString().substring(0, 10); // YYYY-MM-DD
        if (!dailyBreakdown[dateKey]) {
          dailyBreakdown[dateKey] = { wins: 0, total: 0, units: 0 };
        }
        dailyBreakdown[dateKey].total++;
        if (match.isMachineCorrect) {
          dailyBreakdown[dateKey].wins++;
          dailyBreakdown[dateKey].units += 1.0;
        } else {
          dailyBreakdown[dateKey].units -= 1.1;
        }
      });
      
      const dailyData = Object.entries(dailyBreakdown)
        .map(([date, data]) => ({
          date,
          wins: data.wins,
          losses: data.total - data.wins,
          winRate: ((data.wins / data.total) * 100).toFixed(1),
          units: data.units.toFixed(2),
          roi: ((data.units / data.total) * 100).toFixed(1),
        }))
        .sort((a, b) => b.date.localeCompare(a.date));
      
      // Helper function: Calculate recency decay weight
      const calculateRecencyWeight = (lastValidatedAt: Date | null): number => {
        if (!lastValidatedAt) return 0.4; // Never validated = low weight
        const daysSinceValidation = (Date.now() - new Date(lastValidatedAt).getTime()) / (1000 * 60 * 60 * 24);
        
        if (daysSinceValidation <= 7) return 1.0;   // Last week = full weight
        if (daysSinceValidation <= 30) return 0.85; // Last month = high weight
        if (daysSinceValidation <= 60) return 0.6;  // Last 2 months = medium weight
        return 0.3; // Older = low weight (stale patterns)
      };

      // Helper function: Calculate opponent strength multiplier
      const calculateOpponentMultiplier = (avgOpponentStrength: number): number => {
        // avgOpponentStrength is 0-1 scale (0 = weakest, 1 = strongest)
        // Validations against strong teams worth more
        if (avgOpponentStrength >= 0.75) return 2.0;   // Top 25% teams = 2x weight
        if (avgOpponentStrength >= 0.5) return 1.5;    // Mid-tier teams = 1.5x weight
        if (avgOpponentStrength >= 0.25) return 1.0;   // Lower mid-tier = 1x weight
        return 0.5; // Bottom teams = 0.5x weight
      };

      // Helper function: Calculate sample size confidence multiplier
      const calculateSampleSizeMultiplier = (totalTests: number): number => {
        if (totalTests >= 15) return 1.2;  // High confidence (15+ tests) = bonus
        if (totalTests >= 10) return 1.0;  // Good confidence
        if (totalTests >= 5) return 0.8;   // Acceptable confidence
        return 0.5; // Low confidence (<5 tests) = penalty
      };

      // TEAM POWER RANKINGS - ELO-BASED SYSTEM (SIMPLIFIED)
      // Get all teams
      const allTeams = await db.query.teams.findMany({
        where: (teams, { inArray }) => inArray(teams.league, ['NBA', 'EPL']),
      });
      
      // Get all Elo ratings for all teams (latest)
      const allEloRatings = await db.query.teamEloDaily.findMany({
        orderBy: (teamEloDaily, { desc }) => [desc(teamEloDaily.date)],
      });
      
      // Get all graded matches for W-L records
      const allGradedMatches = await db.query.matches.findMany({
        where: (matches, { eq }) => eq(matches.status, 'FINAL'),
        columns: {
          id: true,
          homeTeamId: true,
          awayTeamId: true,
          scoreHome: true,
          scoreAway: true,
        },
      });
      
      // Build team rankings
      const teamRankings = allTeams.map((team) => {
        // Get latest Elo for this team
        const teamElos = allEloRatings.filter(e => e.teamId === team.id);
        const latestElo = teamElos.length > 0 ? teamElos[0] : null;
        const currentElo = latestElo ? latestElo.eloPost : 1500;
        
        // Get Elo from 7 days ago
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        const sevenDaysAgoStr = sevenDaysAgo.toISOString().substring(0, 10);
        
        const oldElos = teamElos.filter(e => e.date <= sevenDaysAgoStr);
        const oldElo = oldElos.length > 0 ? oldElos[0] : null;
        const eloChange = oldElo ? Math.round(currentElo - oldElo.eloPost) : 0;
        
        // Calculate W-L record
        let wins = 0;
        let losses = 0;
        allGradedMatches
          .filter(match => match.homeTeamId === team.id || match.awayTeamId === team.id)
          .forEach(match => {
            const isHome = match.homeTeamId === team.id;
            const won = isHome 
              ? match.scoreHome > match.scoreAway
              : match.scoreAway > match.scoreHome;
            
            if (won) wins++;
            else losses++;
          });
        
        return {
          teamName: team.name,
          league: team.league,
          eloRating: Math.round(currentElo),
          eloChange: eloChange,
          wins: wins,
          losses: losses,
          record: `${wins}-${losses}`,
        };
      });
      
      // Sort by Elo rating (highest to lowest)
      teamRankings.sort((a, b) => b.eloRating - a.eloRating);
      
      // Identify biggest movers (top riser and biggest faller)
      const biggestMoverUp = teamRankings.reduce((max, team) => 
        team.eloChange > max.eloChange ? team : max
      , teamRankings[0]);
      
      const biggestMoverDown = teamRankings.reduce((min, team) => 
        team.eloChange < min.eloChange ? team : min
      , teamRankings[0]);
      
      res.json({
        teamRankings,
        dailyPerformance: dailyData,
        biggestMovers: {
          up: biggestMoverUp,
          down: biggestMoverDown,
        },
      });
    } catch (error) {
      console.error("Error fetching analytics:", error);
      res.status(500).json({ message: "Failed to fetch analytics" });
    }
  });

  // Team-specific analytics endpoint
  app.get('/api/analytics/team/:teamName', requirePremium(storage), async (req, res) => {
    try {
      const teamName = decodeURIComponent(req.params.teamName);
      
      // Get team info
      const team = await storage.getTeamByName(teamName);
      if (!team) {
        return res.status(404).json({ message: 'Team not found' });
      }
      
      // Get all team memories with validation stats
      const memories = await storage.getTeamMemoriesByName(teamName);
      
      // Get validation events for the team
      const validationEvents = await storage.getTeamValidationEvents(teamName);
      
      // Get recent graded matches
      const recentMatches = await storage.getTeamGradedMatches(teamName, 10);
      
      // Calculate weighted score breakdown
      const totalValidations = memories.reduce((sum, m) => sum + m.timesValidated, 0);
      const totalInvalidations = memories.reduce((sum, m) => sum + m.timesInvalidated, 0);
      const rawNetStrength = totalValidations - totalInvalidations;
      
      // Calculate weighted NET score with recency decay
      const now = new Date();
      const validationWeights = validationEvents
        .filter(event => event.validatedAt !== null)
        .map(event => {
          const daysSinceValidation = (now.getTime() - event.validatedAt!.getTime()) / (1000 * 60 * 60 * 24);
          const recencyWeight = Math.exp(-daysSinceValidation / 30); // Exponential decay
          const opponentMultiplier = event.opponentStrengthScore 
            ? 0.5 + (event.opponentStrengthScore * 1.5) // 0.5x to 2.0x
            : 1.0;
          const weight = recencyWeight * opponentMultiplier * (event.wasValidated ? 1 : -1);
          
          return {
            matchId: event.matchId,
            date: event.validatedAt!,
            wasValidated: event.wasValidated,
            recencyWeight: recencyWeight.toFixed(3),
            opponentMultiplier: opponentMultiplier.toFixed(2),
            finalWeight: weight.toFixed(3),
          };
        });
      
      const weightedNetStrength = validationWeights.reduce((sum, w) => sum + parseFloat(w.finalWeight), 0);
      
      // Calculate average confidence and sample size
      const avgConfidence = memories.length > 0
        ? memories.reduce((sum, m) => sum + (m.confidenceScore || 0), 0) / memories.length
        : 0;
      
      const totalSampleSize = memories.reduce((sum, m) => sum + m.timesValidated + m.timesInvalidated, 0);
      
      res.json({
        team: {
          id: team.id,
          name: team.name,
          league: team.league,
        },
        scoringBreakdown: {
          rawNetStrength,
          weightedNetStrength: weightedNetStrength.toFixed(1),
          avgConfidence: (avgConfidence * 100).toFixed(0),
          totalSampleSize,
          validationCount: validationEvents.length,
        },
        memories: memories.map(m => ({
          id: m.id,
          type: m.memoryType,
          insight: m.insight,
          timesValidated: m.timesValidated,
          timesInvalidated: m.timesInvalidated,
          confidenceScore: ((m.confidenceScore || 0) * 100).toFixed(0),
          avgOpponentStrength: m.avgOpponentStrength?.toFixed(2) || 'N/A',
          lastValidatedAt: m.lastValidatedAt?.toISOString() || null,
          lastSeenAt: m.lastSeenAt.toISOString(),
        })),
        validationHistory: validationWeights.slice(0, 50), // Last 50 validations
        recentMatches: recentMatches.map(m => ({
          matchId: m.match.id,
          date: m.match.startTime.toISOString().split('T')[0],
          opponent: m.match.homeTeamId === team.id ? m.awayTeam : m.homeTeam,
          wasHome: m.match.homeTeamId === team.id,
          score: `${m.match.scoreHome}-${m.match.scoreAway}`,
          machineResult: m.grading.isMachineCorrect ? 'CORRECT' : 'WRONG',
          machinePick: m.prediction?.machinePick || 'N/A',
        })),
      });
    } catch (error) {
      console.error("Error fetching team analytics:", error);
      res.status(500).json({ message: "Failed to fetch team analytics" });
    }
  });

  // Betting Lab analytics endpoint
  app.get('/api/betting-lab', async (_req, res) => {
    try {
      const valueBets = await storage.getAllValueBets();
      const parlays = await storage.getAllParlays();
      const bankrollHistory = await storage.getBankrollHistory();
      const currentBankroll = await storage.getCurrentBankroll();

      // Calculate overall stats
      const gradedValueBets = valueBets.filter(b => b.outcome);
      const gradedParlays = parlays.filter(p => p.outcome);
      
      const totalBets = gradedValueBets.length + gradedParlays.length;
      const totalStaked = gradedValueBets.reduce((sum, b) => sum + b.stake, 0) + gradedParlays.reduce((sum, p) => sum + p.stake, 0);
      const wins = gradedValueBets.filter(b => b.outcome === 'won').length + gradedParlays.filter(p => p.outcome === 'won').length;
      const losses = gradedValueBets.filter(b => b.outcome === 'lost').length + gradedParlays.filter(p => p.outcome === 'lost').length;
      const pushes = gradedValueBets.filter(b => b.outcome === 'push').length + gradedParlays.filter(p => p.outcome === 'push').length;
      
      const totalProfit = gradedValueBets.reduce((sum, b) => sum + (b.payout || 0), 0) + gradedParlays.reduce((sum, p) => sum + (p.payout || 0), 0);
      const winRate = totalBets > 0 ? ((wins / totalBets) * 100).toFixed(1) : '0.0';

      // Peak bankroll
      const peakBankroll = bankrollHistory.reduce((max, h) => Math.max(max, h.balance), 10000);

      // Bet type analysis
      const betTypeStats = ['moneyline', 'spread', 'total'].map(betType => {
        const bets = gradedValueBets.filter(b => b.betType === betType);
        const typeWins = bets.filter(b => b.outcome === 'won').length;
        const typeProfit = bets.reduce((sum, b) => sum + (b.payout || 0), 0);
        
        return {
          betType,
          total: bets.length,
          wins: typeWins,
          losses: bets.filter(b => b.outcome === 'lost').length,
          winRate: bets.length > 0 ? ((typeWins / bets.length) * 100).toFixed(1) : '0.0',
          profit: (typeProfit / 100).toFixed(2),
        };
      });

      // League breakdown
      const leagues = Array.from(new Set([...valueBets.map(b => b.league), ...parlays.map(p => p.league)]));

      // Recent bets (last 20)
      const allBets = [
        ...valueBets.map(b => ({
          id: b.id,
          type: 'value_bet' as const,
          betType: b.betType,
          selection: b.selection,
          odds: b.odds,
          stake: b.stake,
          outcome: b.outcome,
          payout: b.payout,
          confidence: b.confidence,
          league: b.league,
          createdAt: b.createdAt,
          gradedAt: b.gradedAt,
        })),
        ...parlays.map(p => ({
          id: p.id,
          type: 'parlay' as const,
          name: p.name,
          legsCount: p.legsCount,
          odds: p.totalOdds,
          stake: p.stake,
          outcome: p.outcome,
          payout: p.payout,
          createdAt: p.createdAt,
          gradedAt: p.gradedAt,
        }))
      ].sort((a, b) => {
        const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return dateB - dateA;
      }).slice(0, 20);

      // Enrich value bets with team matchup information
      const enrichedValueBets = await Promise.all(
        valueBets.map(async (b) => {
          try {
            const match = await storage.getMatch(b.matchId);
            if (match) {
              const homeTeam = await storage.getTeam(match.homeTeamId);
              const awayTeam = await storage.getTeam(match.awayTeamId);
              return {
                ...b,
                homeTeam: homeTeam?.name || 'Unknown',
                awayTeam: awayTeam?.name || 'Unknown',
                matchup: `${homeTeam?.name || 'Unknown'} vs ${awayTeam?.name || 'Unknown'}`,
              };
            }
            return {
              ...b,
              homeTeam: 'Unknown',
              awayTeam: 'Unknown',
              matchup: 'Unknown Matchup',
            };
          } catch {
            return {
              ...b,
              homeTeam: 'Unknown',
              awayTeam: 'Unknown',
              matchup: 'Unknown Matchup',
            };
          }
        })
      );

      res.json({
        bankroll: {
          starting: 10000,
          current: currentBankroll,
          peak: peakBankroll,
          netProfit: (currentBankroll - 10000),
          netProfitDollars: ((currentBankroll - 10000) / 100).toFixed(2),
        },
        stats: {
          totalBets,
          wins,
          losses,
          pushes,
          winRate,
          totalStaked: (totalStaked / 100).toFixed(2),
          totalProfit: (totalProfit / 100).toFixed(2),
        },
        valueBets: enrichedValueBets.map(b => ({
          id: b.id,
          matchId: b.matchId,
          league: b.league,
          betType: b.betType,
          selection: b.selection,
          matchup: b.matchup,
          homeTeam: b.homeTeam,
          awayTeam: b.awayTeam,
          odds: b.odds,
          line: b.line,
          confidence: b.confidence,
          stake: (b.stake / 100).toFixed(2),
          outcome: b.outcome,
          payout: ((b.payout || 0) / 100).toFixed(2),
          createdAt: b.createdAt,
          gradedAt: b.gradedAt,
        })),
        parlays: gradedParlays.map(p => ({
          id: p.id,
          name: p.name,
          legsCount: p.legsCount,
          totalOdds: p.totalOdds,
          stake: (p.stake / 100).toFixed(2),
          outcome: p.outcome,
          payout: ((p.payout || 0) / 100).toFixed(2),
          createdAt: p.createdAt,
          gradedAt: p.gradedAt,
        })),
        betTypeAnalysis: betTypeStats,
        leagues,
        recentBets: allBets.map(b => ({
          ...b,
          stake: (b.stake / 100).toFixed(2),
          payout: ((b.payout || 0) / 100).toFixed(2),
        })),
        bankrollHistory: bankrollHistory.slice(-50).map(h => ({
          balance: (h.balance / 100).toFixed(2),
          change: (h.change / 100).toFixed(2),
          betType: h.betType,
          description: h.description,
          createdAt: h.createdAt,
        })),
      });
    } catch (error) {
      console.error("Error fetching betting lab data:", error);
      res.status(500).json({ message: "Failed to fetch betting lab data" });
    }
  });

  // Batch validate all team memories against historical graded matches (premium only)
  app.post('/api/analytics/batch-validate', requirePremium(storage), async (req: any, res) => {
    try {
      console.log('[BATCH VALIDATE] Starting batch validation of team memories...');
      
      // Get all team memories
      const allMemories = await db.select().from(teamPerformanceMemory);
      console.log(`[BATCH VALIDATE] Found ${allMemories.length} total memories`);
      
      // Get all graded matches with details
      const gradedMatches = await db
        .select({
          matchId: matches.id,
          homeTeamId: matches.homeTeamId,
          awayTeamId: matches.awayTeamId,
          isMachineCorrect: grading.isMachineCorrect,
          machinePick: predictions.machinePick,
        })
        .from(grading)
        .innerJoin(matches, eq(grading.matchId, matches.id))
        .innerJoin(predictions, eq(predictions.matchId, matches.id));
      
      console.log(`[BATCH VALIDATE] Found ${gradedMatches.length} graded matches`);
      
      let validatedCount = 0;
      let skippedCount = 0;
      
      // Collect all updates to batch them
      const updates: Array<{ id: string; validated: number; invalidated: number }> = [];
      
      // Validate each memory against relevant matches
      for (const memory of allMemories) {
        // Find matches involving this team
        const relevantMatches = gradedMatches.filter(m => 
          m.homeTeamId === memory.teamId || m.awayTeamId === memory.teamId
        );
        
        if (relevantMatches.length === 0) {
          skippedCount++;
          continue;
        }
        
        let memoryValidations = 0;
        let memoryInvalidations = 0;
        
        for (const match of relevantMatches) {
          // Convert machinePick to lowercase for case-insensitive comparison
          const pickLower = match.machinePick?.toLowerCase();
          
          // Skip matches where Machine didn't pick home or away (e.g., draws, null picks)
          if (pickLower !== 'home' && pickLower !== 'away') {
            continue; // Don't count these as validations or invalidations
          }
          
          const teamIsHome = match.homeTeamId === memory.teamId;
          const machinePickedThisTeam = (teamIsHome && pickLower === 'home') || 
                                         (!teamIsHome && pickLower === 'away');
          
          // Validation logic:
          // - Strength + Machine picked team + Machine correct = VALIDATE
          // - Weakness + Machine picked against team + Machine correct = VALIDATE
          // - Otherwise = INVALIDATE
          if (memory.memoryType === 'strength') {
            if (machinePickedThisTeam && match.isMachineCorrect) {
              memoryValidations++;
            } else if (!machinePickedThisTeam && !match.isMachineCorrect) {
              memoryValidations++; // Strength helped even when Machine picked against
            } else {
              memoryInvalidations++;
            }
          } else { // weakness
            if (!machinePickedThisTeam && match.isMachineCorrect) {
              memoryValidations++; // Weakness was correctly identified
            } else if (machinePickedThisTeam && !match.isMachineCorrect) {
              memoryValidations++; // Machine wrongly trusted despite weakness
            } else {
              memoryInvalidations++;
            }
          }
        }
        
        // Collect update for batch processing
        if (memoryValidations > 0 || memoryInvalidations > 0) {
          updates.push({
            id: memory.id,
            validated: memoryValidations,
            invalidated: memoryInvalidations,
          });
          validatedCount++;
        }
      }
      
      // Batch update all memories using optimized SQL with CASE statements for better performance
      console.log(`[BATCH VALIDATE] Applying ${updates.length} updates with bulk SQL...`);
      
      if (updates.length > 0) {
        // Import Bayesian reliability calculator
        const { calculateBayesianReliability } = await import('./services/ml/bayesian-reliability');
        
        // Update each memory individually to calculate and store Bayesian reliability
        for (const update of updates) {
          const memory = allMemories.find(m => m.id === update.id);
          if (!memory) continue;
          
          const newValidated = memory.timesValidated + update.validated;
          const newInvalidated = memory.timesInvalidated + update.invalidated;
          const bayesianReliability = calculateBayesianReliability(newValidated, newInvalidated);
          
          await db
            .update(teamPerformanceMemory)
            .set({
              timesValidated: newValidated,
              timesInvalidated: newInvalidated,
              bayesianReliability,
              lastValidatedAt: new Date(),
            })
            .where(eq(teamPerformanceMemory.id, update.id));
        }
      }
      
      console.log(`[BATCH VALIDATE] Complete! Validated: ${validatedCount}, Skipped: ${skippedCount}`);
      
      res.json({
        success: true,
        memoriesProcessed: allMemories.length,
        memoriesValidated: validatedCount,
        memoriesSkipped: skippedCount,
        matchesAnalyzed: gradedMatches.length,
      });
    } catch (error) {
      console.error('[BATCH VALIDATE] Error:', error);
      console.error('[BATCH VALIDATE] Error stack:', error instanceof Error ? error.stack : 'No stack trace');
      res.status(500).json({ 
        message: "Batch validation failed",
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  });

  // ML Metrics Trends - Get Brier Score and Log Loss over time (Phase 4)
  app.get('/api/ml/metrics-trends', async (req, res) => {
    try {
      const { days } = req.query;
      const dayLimit = days ? parseInt(days as string) : 30;
      
      // Fetch daily metrics
      const metricsData = await db
        .select()
        .from(modelMetricsDaily)
        .orderBy(sql`${modelMetricsDaily.metricDate} DESC`)
        .limit(dayLimit);
      
      // Reverse to show oldest to newest for charts
      const sortedMetrics = metricsData.reverse();
      
      res.json({
        metrics: sortedMetrics.map(m => ({
          date: m.metricDate,
          season: m.season,
          brierScore: m.brier,
          logLoss: m.logloss,
          sampleSize: m.n,
        })),
      });
    } catch (error) {
      console.error("Error fetching ML metrics trends:", error);
      res.status(500).json({ message: "Failed to fetch metrics trends" });
    }
  });

  // Calibration Data - Get data for calibration curve (Phase 4)
  app.get('/api/ml/calibration-curve', async (req, res) => {
    try {
      const { season } = req.query;
      
      // Get calibration isotonic mappings (multiple rows with pIn/pOut pairs)
      const calibrationData = season
        ? await db
            .select()
            .from(calibrationIsotonic)
            .where(eq(calibrationIsotonic.season, season as string))
            .orderBy(calibrationIsotonic.pIn)
        : await db
            .select()
            .from(calibrationIsotonic)
            .orderBy(calibrationIsotonic.pIn);
      
      if (calibrationData.length === 0) {
        return res.json({
          hasData: false,
          message: "No calibration data available yet",
        });
      }
      
      res.json({
        hasData: true,
        season: calibrationData[0].season,
        mappings: calibrationData.map(row => ({
          predicted: row.pIn,
          calibrated: row.pOut,
        })),
        createdAt: calibrationData[0].createdAt,
      });
    } catch (error) {
      console.error("Error fetching calibration curve data:", error);
      res.status(500).json({ message: "Failed to fetch calibration data" });
    }
  });

  // Weight Evolution - Get how learned weights change over time (Phase 4)
  app.get('/api/ml/weight-evolution', async (req, res) => {
    try {
      // Get all model coefficients ordered by season
      const weightsData = await db
        .select()
        .from(modelCoeffs)
        .orderBy(modelCoeffs.updatedAt);
      
      res.json({
        evolution: weightsData.map(w => {
          const coef = w.coef as any;
          // Extract normalized weights from coefficients object
          const normalizedWeights = coef.normalizedWeights || coef;
          
          return {
            season: w.season,
            weights: normalizedWeights,
            sampleSize: w.trainedOn,
            updatedAt: w.updatedAt,
          };
        }),
      });
    } catch (error) {
      console.error("Error fetching weight evolution:", error);
      res.status(500).json({ message: "Failed to fetch weight evolution" });
    }
  });

  // Elo Trends - Get Elo rating trends for top teams (Phase 4)
  app.get('/api/ml/elo-trends', async (req, res) => {
    try {
      const { league, days, teamIds } = req.query;
      const dayLimit = days ? parseInt(days as string) : 30;
      
      // Calculate date range
      const endDate = new Date();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - dayLimit);
      
      const startDateStr = startDate.toISOString().split('T')[0];
      const endDateStr = endDate.toISOString().split('T')[0];
      
      // Build query
      const eloData = await db
        .select({
          teamId: teamEloDaily.teamId,
          teamName: teams.name,
          league: teams.league,
          date: teamEloDaily.date,
          eloPost: teamEloDaily.eloPost,
        })
        .from(teamEloDaily)
        .innerJoin(teams, eq(teamEloDaily.teamId, teams.id))
        .where(sql`${teamEloDaily.date} >= ${startDateStr} AND ${teamEloDaily.date} <= ${endDateStr}`)
        .orderBy(teamEloDaily.date);
      
      // Filter by league if specified
      let filteredData = eloData;
      if (league) {
        filteredData = eloData.filter(e => e.league === league);
      }
      
      // Filter by team IDs if specified
      if (teamIds) {
        const teamIdArray = (teamIds as string).split(',');
        filteredData = filteredData.filter(e => teamIdArray.includes(e.teamId));
      }
      
      // Group by team
      const teamMap = new Map<string, any[]>();
      filteredData.forEach(row => {
        if (!teamMap.has(row.teamId)) {
          teamMap.set(row.teamId, []);
        }
        teamMap.get(row.teamId)!.push({
          date: row.date,
          rating: row.eloPost,
        });
      });
      
      // Convert to array format
      const trends = Array.from(teamMap.entries()).map(([teamId, data]) => {
        const firstEntry = filteredData.find(e => e.teamId === teamId);
        return {
          teamId,
          teamName: firstEntry?.teamName,
          league: firstEntry?.league,
          data: data.sort((a, b) => a.date.localeCompare(b.date)),
        };
      });
      
      res.json({ trends });
    } catch (error) {
      console.error("Error fetching Elo trends:", error);
      res.status(500).json({ message: "Failed to fetch Elo trends" });
    }
  });

  // Team Elo Data - Get individual team Elo rating, rank, and trend (premium only)
  app.get('/api/analytics/team/:teamName/elo', requirePremium(storage), async (req, res) => {
    try {
      const { teamName } = req.params;
      
      // Find the team
      const team = await db
        .select()
        .from(teams)
        .where(eq(teams.name, teamName))
        .limit(1);
      
      if (team.length === 0) {
        return res.status(404).json({ message: "Team not found" });
      }
      
      const teamData = team[0];
      
      // Get the most recent Elo rating for this team
      const latestElo = await db
        .select()
        .from(teamEloDaily)
        .where(eq(teamEloDaily.teamId, teamData.id))
        .orderBy(sql`${teamEloDaily.date} DESC`)
        .limit(1);
      
      if (latestElo.length === 0) {
        return res.json({
          hasData: false,
          message: "No Elo data available for this team yet",
        });
      }
      
      const currentElo = latestElo[0];
      
      // Get all latest Elo ratings for the same league to calculate rank
      const allTeamsLatestElo = await db
        .select({
          teamId: teamEloDaily.teamId,
          teamName: teams.name,
          eloRating: teamEloDaily.eloPost,
          date: teamEloDaily.date,
        })
        .from(teamEloDaily)
        .innerJoin(teams, eq(teamEloDaily.teamId, teams.id))
        .where(
          sql`${teams.league} = ${teamData.league} AND ${teamEloDaily.date} = (
            SELECT MAX(date) FROM team_elo_daily WHERE team_id = ${teamEloDaily.teamId}
          )`
        )
        .orderBy(sql`${teamEloDaily.eloPost} DESC`);
      
      // Find rank
      const rank = allTeamsLatestElo.findIndex(t => t.teamId === teamData.id) + 1;
      
      // Get Elo from 7 days ago for trend calculation
      const sevenDaysAgo = new Date(currentElo.date);
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      const sevenDaysAgoStr = sevenDaysAgo.toISOString().split('T')[0];
      
      const weekAgoElo = await db
        .select()
        .from(teamEloDaily)
        .where(
          sql`${teamEloDaily.teamId} = ${teamData.id} AND ${teamEloDaily.date} <= ${sevenDaysAgoStr}`
        )
        .orderBy(sql`${teamEloDaily.date} DESC`)
        .limit(1);
      
      const eloChange = weekAgoElo.length > 0 
        ? currentElo.eloPost - weekAgoElo[0].eloPost 
        : 0;
      
      // Determine trend
      let trend = 'stable';
      if (eloChange > 5) trend = 'rising';
      else if (eloChange < -5) trend = 'falling';
      
      res.json({
        hasData: true,
        teamId: teamData.id,
        teamName: teamData.name,
        league: teamData.league,
        currentElo: Math.round(currentElo.eloPost),
        rank,
        totalTeams: allTeamsLatestElo.length,
        eloChange7d: Math.round(eloChange),
        trend,
        lastUpdated: currentElo.date,
      });
    } catch (error) {
      console.error("Error fetching team Elo data:", error);
      res.status(500).json({ message: "Failed to fetch team Elo data" });
    }
  });

  // Monte Carlo Uncertainty - Get overall model uncertainty (Phase 5)
  app.get('/api/ml/uncertainty/:season', async (req, res) => {
    try {
      const { season } = req.params;
      const { estimateUncertainty, getUncertaintyCategory } = await import('./services/ml/monte-carlo');
      
      const modelVersion = "v2.0";
      const uncertainty = await estimateUncertainty(modelVersion, season);
      
      if (!uncertainty) {
        return res.json({
          hasData: false,
          message: "Insufficient historical data for uncertainty estimation",
        });
      }
      
      res.json({
        hasData: true,
        season,
        ...uncertainty,
        category: getUncertaintyCategory(uncertainty.riskScore),
      });
    } catch (error) {
      console.error("Error fetching uncertainty estimate:", error);
      res.status(500).json({ message: "Failed to fetch uncertainty estimate" });
    }
  });

  app.get('/api/achievements', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const allAchievements = await storage.getAllAchievements();
      const userAchievements = await storage.getUserAchievements(userId);

      const achievements = allAchievements
        .map(ach => {
          const userAch = userAchievements.find(ua => ua.achievementId === ach.id);
          return {
            ...ach,
            unlocked: !!userAch,
            progress: userAch?.progress || 0,
            unlockedAt: userAch?.unlockedAt,
          };
        })
        .filter(ach => {
          // Only show secret achievements if the user has unlocked them
          if (ach.isSecret) {
            return ach.unlocked;
          }
          return true;
        });

      res.json(achievements);
    } catch (error) {
      console.error("Error fetching achievements:", error);
      res.status(500).json({ message: "Failed to fetch achievements" });
    }
  });

  app.get('/api/match-chats', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const activeChats = await storage.getUserActiveMatchChats(userId);
      res.json(activeChats);
    } catch (error) {
      console.error("Error fetching match chats:", error);
      res.status(500).json({ message: "Failed to fetch match chats" });
    }
  });

  app.get('/api/notifications', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const notifications = await storage.getUserNotifications(userId);

      res.json(notifications.map(n => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        isRead: n.isRead,
        createdAt: n.createdAt,
      })));
    } catch (error) {
      console.error("Error fetching notifications:", error);
      res.status(500).json({ message: "Failed to fetch notifications" });
    }
  });

  app.post('/api/notifications', isAuthenticated, async (req: any, res) => {
    try {
      const { userId, type, title, message, isRead } = req.body;
      
      if (!userId || !type || !title || !message) {
        return res.status(400).json({ message: "Missing required fields" });
      }

      const notification = await storage.createNotification({
        userId,
        type,
        title,
        message,
        isRead: isRead || false,
      });

      res.json(notification);
    } catch (error) {
      console.error("Error creating notification:", error);
      res.status(500).json({ message: "Failed to create notification" });
    }
  });

  // Get active user count for a match chat
  app.get('/api/matches/:matchId/user-count', async (req: any, res) => {
    try {
      const { matchId } = req.params;
      const count = getChatUserCount(matchId);
      res.json({ count });
    } catch (error) {
      console.error("Error fetching user count:", error);
      res.status(500).json({ message: "Failed to fetch user count" });
    }
  });

  app.get('/api/matches/:matchId/chat', async (req: any, res) => {
    try {
      const { matchId } = req.params;
      const match = await storage.getMatch(matchId);
      
      if (!match || !match.roomThreadId) {
        return res.json([]);
      }

      const messages = await storage.getThreadMessages(match.roomThreadId);

      // Gather unique user IDs and fetch weekly win counts in bulk
      const uniqueUserIds = Array.from(new Set(messages.map(msg => msg.userId).filter((id): id is string => !!id)));
      const weeklyWinCountsMap: Record<string, number> = {};
      await Promise.all(
        uniqueUserIds.map(async (userId) => {
          const count = await storage.getUserWeeklyWinCount(userId);
          weeklyWinCountsMap[userId] = count;
        })
      );

      const messagesWithUsers = await Promise.all(
        messages.map(async (msg) => {
          if (msg.kind === "SYSTEM") {
            return {
              id: msg.id,
              kind: msg.kind,
              text: msg.text,
              createdAt: msg.createdAt,
            };
          }

          const user = msg.userId ? await storage.getUser(msg.userId) : null;
          const weeklyWinCount = msg.userId ? (weeklyWinCountsMap[msg.userId] || 0) : 0;
          const legacyMap: Record<string, string> = {
            ROOKIE: "Rookie", APPRENTICE: "Challenger", CHALLENGER: "Elite",
            MASTER: "Master", SLAYER: "Legend", ORACLE: "Oracle",
          };
          const normalizedRank = user?.rank ? (legacyMap[user.rank] || user.rank) : "Rookie";
          
          return {
            id: msg.id,
            userId: msg.userId,
            username: user?.username || user?.email || "Unknown",
            rank: normalizedRank,
            weeklyWinCount,
            isPremium: isPremiumUser(user),
            kind: msg.kind,
            text: msg.text,
            isGuest: msg.isGuest || false,
            guestUsername: msg.guestUsername,
            createdAt: msg.createdAt,
          };
        })
      );

      res.json(messagesWithUsers);
    } catch (error) {
      console.error("Error fetching chat messages:", error);
      res.status(500).json({ message: "Failed to fetch messages" });
    }
  });

  app.post('/api/matches/:matchId/chat', async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      const { matchId } = req.params;
      const { text, isGuest, guestUsername } = req.body;

      // Validate message text
      if (!text || typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ message: "Message text is required" });
      }

      const trimmedText = text.trim();
      if (trimmedText.length > 500) {
        return res.status(400).json({ message: "Message text must be less than 500 characters" });
      }

      const match = await storage.getMatch(matchId);
      if (!match || !match.roomThreadId) {
        return res.status(404).json({ message: "Match not found" });
      }

      // Handle guest messages
      if (isGuest && !userId) {
        // Guest message - validate username
        if (!guestUsername || typeof guestUsername !== 'string' || !guestUsername.trim()) {
          return res.status(400).json({ message: "Guest username is required" });
        }

        const trimmedUsername = guestUsername.trim();
        
        // Server-side validation (matching client-side rules)
        if (trimmedUsername.length < 2) {
          return res.status(400).json({ message: "Username must be at least 2 characters" });
        }
        
        if (trimmedUsername.length > 20) {
          return res.status(400).json({ message: "Username must be less than 20 characters" });
        }
        
        // Check for emojis
        if (containsEmoji(trimmedUsername)) {
          return res.status(400).json({ message: "Username cannot contain emojis" });
        }
        
        if (!/^[a-zA-Z0-9_-]+$/.test(trimmedUsername)) {
          return res.status(400).json({ message: "Username can only contain letters, numbers, dashes, and underscores" });
        }
        
        // Check for profanity
        if (isProfaneUsername(trimmedUsername)) {
          return res.status(400).json({ message: "Username contains inappropriate language" });
        }

        const message = await storage.createMessage({
          threadId: match.roomThreadId,
          userId: null,
          kind: "USER",
          text: trimmedText,
          isGuest: true,
          guestUsername: trimmedUsername,
        });

        if (wss) {
          wss.clients.forEach((client) => {
            if (client.readyState === WebSocket.OPEN) {
              client.send(JSON.stringify({
                type: "chat",
                data: { matchId, messageId: message.id },
              }));
            }
          });
        }

        return res.json(message);
      }

      // Handle authenticated user messages (requires pick)
      if (!userId) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userPick = await storage.getUserPickForMatch(userId, matchId);
      if (!userPick) {
        return res.status(403).json({ message: "Must make a pick to post messages" });
      }

      // Authenticated users cannot spoof guest messages
      const message = await storage.createMessage({
        threadId: match.roomThreadId,
        userId,
        kind: "USER",
        text: trimmedText,
        isGuest: false,
        guestUsername: null,
      });

      if (wss) {
        wss.clients.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
              type: "chat",
              data: { matchId, messageId: message.id },
            }));
          }
        });
      }

      res.json(message);
    } catch (error) {
      console.error("Error posting message:", error);
      res.status(500).json({ message: "Failed to post message" });
    }
  });

  app.get('/api/matches/:matchId/play-by-play', async (req, res) => {
    try {
      const { matchId } = req.params;
      const events = await storage.getPlayByPlayEvents(matchId);
      res.json(events);
    } catch (error) {
      console.error("Error fetching play-by-play:", error);
      res.status(500).json({ message: "Failed to fetch play-by-play events" });
    }
  });

  // Get all matches (with optional status filter)
  app.get('/api/matches', async (req, res) => {
    try {
      const { status } = req.query;
      const allMatches = await storage.getMatches();
      
      // Filter by status if provided
      const matches = status 
        ? allMatches.filter(m => m.status === status)
        : allMatches;
      
      res.json(matches);
    } catch (error) {
      console.error("Error fetching matches:", error);
      res.status(500).json({ message: "Failed to fetch matches" });
    }
  });

  app.get('/api/matches/next-scheduled', async (req, res) => {
    try {
      const match = await storage.getNextScheduledMatch();
      if (!match) {
        return res.json(null);
      }
      res.json(match);
    } catch (error) {
      console.error("Error fetching next scheduled match:", error);
      res.status(500).json({ message: "Failed to fetch next scheduled match" });
    }
  });

  app.get('/api/matches/:matchId', async (req, res) => {
    // Disable HTTP caching for live match data
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    
    try {
      const { matchId } = req.params;
      const match = await storage.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);

      res.json({
        ...match,
        homeTeamAbbr: homeTeam?.abbreviation || homeTeam?.id || "",
        awayTeamAbbr: awayTeam?.abbreviation || awayTeam?.id || "",
        homeTeamName: homeTeam?.name || "",
        awayTeamName: awayTeam?.name || "",
      });
    } catch (error) {
      console.error("Error fetching match:", error);
      res.status(500).json({ message: "Failed to fetch match" });
    }
  });

  app.get('/api/matches/:matchId/player-stats', async (req, res) => {
    try {
      const { matchId } = req.params;
      const match = await storage.getMatch(matchId);
      
      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      // Only return stats for completed matches (ESPN uses "FINAL", we use "completed" after grading)
      const validStatuses = ['completed', 'FINAL'];
      if (!validStatuses.includes(match.status)) {
        return res.json({ playerStats: [] });
      }

      const playerStats = await storage.getPlayerGameStatsByMatch(matchId);
      
      // Separate stats by team
      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);
      
      const homePlayerStats = playerStats.filter(s => s.teamId === match.homeTeamId);
      const awayPlayerStats = playerStats.filter(s => s.teamId === match.awayTeamId);

      res.json({
        match: {
          id: match.id,
          homeTeamName: homeTeam?.name || '',
          awayTeamName: awayTeam?.name || '',
          sport: match.sport,
          league: match.league,
        },
        homePlayerStats,
        awayPlayerStats,
      });
    } catch (error) {
      console.error("Error fetching player stats:", error);
      res.status(500).json({ message: "Failed to fetch player stats" });
    }
  });

  app.patch('/api/notifications/:id/read', isAuthenticated, async (req: any, res) => {
    try {
      const { id } = req.params;
      await storage.markNotificationAsRead(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Error marking notification as read:", error);
      res.status(500).json({ message: "Failed to mark notification as read" });
    }
  });

  app.post('/api/notifications/mark-all-read', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      await storage.markAllNotificationsAsRead(userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error marking all notifications as read:", error);
      res.status(500).json({ message: "Failed to mark all notifications as read" });
    }
  });

  app.get('/api/notifications/unread-count', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const count = await storage.getUnreadNotificationCount(userId);
      res.json({ count });
    } catch (error) {
      console.error("Error fetching unread count:", error);
      res.status(500).json({ message: "Failed to fetch unread count" });
    }
  });

  app.get('/api/messages/unread-count', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const dmThreads = await storage.getUserDMThreads(userId);
      // Check if any thread has unread messages (lastMessage is newer than lastViewedAt)
      const hasUnread = dmThreads.some(thread => {
        if (!thread.lastMessage) return false;
        if (!thread.lastViewedAt) return true; // Never viewed = unread
        return new Date(thread.lastMessage.createdAt) > new Date(thread.lastViewedAt);
      });
      res.json({ count: hasUnread ? 1 : 0 });
    } catch (error) {
      console.error("Error checking unread messages:", error);
      res.status(500).json({ message: "Failed to check unread messages" });
    }
  });

  app.get('/api/dm-threads', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;

      const dmThreads = await storage.getUserDMThreads(userId);
      res.json(dmThreads);
    } catch (error) {
      console.error("Error fetching DM threads:", error);
      res.status(500).json({ message: "Failed to fetch DM threads" });
    }
  });

  app.post('/api/dm-threads', isAuthenticated, async (req: any, res) => {
    try {
      console.log('[DM] Session data:', { 
        sessionId: req.sessionID,
        hasSession: !!req.session,
        userId: req.session?.userId,
        allSessionData: req.session 
      });
      
      const userId = req.session.userId;

      const { participantIds } = req.body;
      
      if (!participantIds || !Array.isArray(participantIds) || participantIds.length === 0) {
        return res.status(400).json({ message: "participantIds is required and must be a non-empty array" });
      }

      const allParticipantIds = Array.from(new Set([userId, ...participantIds]));
      
      for (const targetId of participantIds) {
        const isFollowing = await storage.isFollowing(userId, targetId);
        if (!isFollowing) {
          return res.status(403).json({ message: "Can only DM users you follow" });
        }
      }

      const thread = await storage.findOrCreateDMThread(allParticipantIds);
      const participants = await storage.getThreadParticipants(thread.id);
      
      res.json({ ...thread, participants });
    } catch (error) {
      console.error("Error creating DM thread:", error);
      res.status(500).json({ message: "Failed to create DM thread" });
    }
  });

  app.post('/api/dm-threads/:threadId/mark-viewed', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { threadId } = req.params;

      await storage.markThreadAsViewed(threadId, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error marking thread as viewed:", error);
      res.status(500).json({ message: "Failed to mark thread as viewed" });
    }
  });

  app.post('/api/dm-threads/:threadId/participants', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { threadId } = req.params;
      const { participantIds } = req.body;

      if (!participantIds || !Array.isArray(participantIds) || participantIds.length === 0) {
        return res.status(400).json({ message: "participantIds is required and must be a non-empty array" });
      }

      const existingThread = await storage.getThread(threadId);
      if (!existingThread) {
        return res.status(404).json({ message: "Thread not found" });
      }

      const existingParticipants = await storage.getThreadParticipants(threadId);
      const isParticipant = existingParticipants.some(p => p.userId === userId);
      
      if (!isParticipant) {
        return res.status(403).json({ message: "Must be a participant to add others" });
      }

      for (const newUserId of participantIds) {
        const isFollowing = await storage.isFollowing(userId, newUserId);
        if (!isFollowing) {
          return res.status(403).json({ message: `Cannot add user ${newUserId}: you must be following them` });
        }
      }

      const newParticipantIds = participantIds.filter(
        id => !existingParticipants.some(p => p.userId === id)
      );

      if (newParticipantIds.length === 0) {
        return res.status(400).json({ message: "All users are already participants" });
      }

      if (existingThread.isDM && existingParticipants.length === 2) {
        const allParticipantIds = [
          ...existingParticipants.map(p => p.userId),
          ...newParticipantIds
        ];

        const newThread = await storage.createThread({ isDM: false });
        
        for (const participantId of allParticipantIds) {
          await storage.addThreadParticipant({
            threadId: newThread.id,
            userId: participantId,
          });
        }

        const newParticipants = await storage.getThreadParticipants(newThread.id);
        return res.json({ 
          newThread: true,
          thread: newThread,
          participants: newParticipants 
        });
      }

      for (const newUserId of newParticipantIds) {
        await storage.addThreadParticipant({
          threadId,
          userId: newUserId,
        });
      }

      const updatedParticipants = await storage.getThreadParticipants(threadId);
      res.json({ 
        newThread: false,
        participants: updatedParticipants 
      });
    } catch (error) {
      console.error("Error adding participants:", error);
      res.status(500).json({ message: "Failed to add participants" });
    }
  });

  app.get('/api/dm-threads/:threadId/messages', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { threadId } = req.params;
      
      const participants = await storage.getThreadParticipants(threadId);
      const isParticipant = participants.some(p => p.userId === userId);
      
      if (!isParticipant) {
        return res.status(403).json({ message: "Must be a participant to view messages" });
      }

      const messages = await storage.getThreadMessages(threadId);
      res.json(messages);
    } catch (error) {
      console.error("Error fetching messages:", error);
      res.status(500).json({ message: "Failed to fetch messages" });
    }
  });

  app.post('/api/dm-threads/:threadId/messages', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { threadId } = req.params;
      const { text } = req.body;

      if (!text || typeof text !== 'string' || text.trim().length === 0) {
        return res.status(400).json({ message: "Message text is required" });
      }

      const participants = await storage.getThreadParticipants(threadId);
      const isParticipant = participants.some(p => p.userId === userId);
      
      if (!isParticipant) {
        return res.status(403).json({ message: "Must be a participant to send messages" });
      }

      const message = await storage.createMessage({
        threadId,
        userId,
        kind: "USER",
        text: text.trim(),
      });

      if (wss) {
        wss.clients.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({
              type: "dm",
              data: { threadId, messageId: message.id },
            }));
          }
        });
      }

      res.json(message);
    } catch (error) {
      console.error("Error sending message:", error);
      res.status(500).json({ message: "Failed to send message" });
    }
  });

  app.post('/api/admin/grade-match/:matchId', isAuthenticated, async (req: any, res) => {
    try {
      const { matchId } = req.params;
      const { officialResult } = req.body;

      const match = await storage.updateMatch(matchId, {
        status: "FINAL",
        officialResult,
      });

      if (!match) {
        return res.status(404).json({ message: "Match not found" });
      }

      const prediction = await storage.getPredictionByMatchId(matchId);
      if (!prediction) {
        return res.status(404).json({ message: "Prediction not found" });
      }

      const isMachineCorrect = 
        (prediction.machinePick === "HOME" && officialResult === "HOME") ||
        (prediction.machinePick === "AWAY" && officialResult === "AWAY") ||
        (prediction.machinePick === "DRAW" && officialResult === "DRAW");

      const homeTeam = await storage.getTeam(match.homeTeamId);
      const awayTeam = await storage.getTeam(match.awayTeamId);

      let postMortemAnalysis: string | undefined;
      if (homeTeam && awayTeam) {
        try {
          const { generatePostMortemAnalysis } = await import("./post-mortem-generator");
          postMortemAnalysis = await generatePostMortemAnalysis({
            match,
            prediction,
            homeTeam,
            awayTeam,
            actualWinner: officialResult as "HOME" | "AWAY" | "DRAW",
            isMachineCorrect,
          });
        } catch (error) {
          console.error("[POST-MORTEM] Failed to generate analysis:", error);
          postMortemAnalysis = `The Machine's analysis system encountered an error while processing this ${isMachineCorrect ? 'correct' : 'incorrect'} prediction. A detailed analysis could not be generated at this time.`;
        }
      }

      await storage.createGrading({
        matchId,
        isMachineCorrect,
        postMortemAnalysis,
        finalizedAt: new Date(),
      });

      // Log prediction outcome for ML metrics tracking
      try {
        const { logRawPrediction } = await import("./services/ml/metrics");
        // Use raw confidence (pre-calibration) for ML training, fall back to calibrated if unavailable
        const rawConfidencePct = prediction.rawConfidencePct ?? prediction.confidencePct;
        const pRaw = rawConfidencePct / 100.0; // Convert percentage to probability
        const yActual = officialResult === "HOME"; // true if home won, false otherwise
        
        // Extract season from match date (e.g., "2024-25")
        const matchDate = new Date(match.startTime);
        const year = matchDate.getFullYear();
        const month = matchDate.getMonth() + 1; // 0-indexed
        const season = month >= 8 ? `${year}-${(year + 1) % 100}` : `${year - 1}-${year % 100}`;
        
        await logRawPrediction(
          matchId,
          prediction.modelVersion,
          season,
          pRaw,
          yActual
        );
      } catch (error) {
        console.error("[MANUAL GRADE] Failed to log ML metrics:", error);
      }

      const picks = await storage.getPicksByMatch(matchId);
      
      const matchDate = new Date(match.startTime);
      const goldDate = getETDateKey(matchDate);
      const dailyGold = await storage.getDailyGold(goldDate);

      for (const pick of picks) {
        const userWasCorrect = 
          (pick.choice === "AGREE" && isMachineCorrect) ||
          (pick.choice === "DISAGREE" && !isMachineCorrect);

        // Use confidence level from pick (defaults to LOW if not set)
        const confidenceLevel = pick.confidenceLevel || "LOW";
        
        await updateUserStars(pick.userId, userWasCorrect, confidenceLevel, {
          matchId,
          homeTeam: homeTeam?.name || "",
          awayTeam: awayTeam?.name || "",
        });
        
        // Check all achievements after updating user stars
        await checkAllAchievements(pick.userId);
      }

      await notifyMatchEnded(matchId);

      res.json({ success: true });
    } catch (error) {
      console.error("Error grading match:", error);
      res.status(500).json({ message: "Failed to grade match" });
    }
  });

  app.post('/api/admin/seed', async (req, res) => {
    try {
      await seedDatabase();
      res.json({ success: true });
    } catch (error) {
      console.error("Error seeding database:", error);
      res.status(500).json({ message: "Failed to seed database" });
    }
  });

  // Recalculate Elo ratings from season start
  app.post('/api/admin/recalculate-elo', isAuthenticated, async (req: any, res) => {
    try {
      console.log('[ELO-RECALC] Starting Elo recalculation from season start...');
      
      const { updateEloRatings, saveEloSnapshot, formatDate, getSeasonFromDate } = await import('./services/ml/elo-engine');
      
      // Season start date: October 10, 2025
      const seasonStartDate = new Date('2025-10-10T00:00:00Z');
      console.log(`[ELO-RECALC] Season start date: ${seasonStartDate.toISOString()}`);
      
      // Get all teams
      const allTeams = await db.select().from(teams);
      console.log(`[ELO-RECALC] Found ${allTeams.length} teams`);
      
      // Get all FINAL matches from season start in chronological order
      const finalMatches = await db
        .select()
        .from(matches)
        .where(and(
          eq(matches.status, 'FINAL'),
          sql`${matches.startTime} >= ${seasonStartDate.toISOString()}`
        ))
        .orderBy(matches.startTime);
      
      console.log(`[ELO-RECALC] Found ${finalMatches.length} FINAL matches to process`);
      
      if (finalMatches.length === 0) {
        return res.json({
          success: true,
          message: 'No matches to process',
          teamsProcessed: 0,
          matchesProcessed: 0,
        });
      }
      
      // Initialize all teams at 1500 Elo
      const teamEloMap = new Map<string, number>();
      const teamGamesPlayed = new Map<string, number>();
      
      allTeams.forEach(team => {
        teamEloMap.set(team.id, 1500);
        teamGamesPlayed.set(team.id, 0);
      });
      
      console.log('[ELO-RECALC] All teams initialized at 1500 Elo');
      
      // Group matches by date for daily snapshots
      const matchesByDate = new Map<string, typeof finalMatches>();
      
      finalMatches.forEach(match => {
        const dateKey = formatDate(new Date(match.startTime));
        if (!matchesByDate.has(dateKey)) {
          matchesByDate.set(dateKey, []);
        }
        matchesByDate.get(dateKey)!.push(match);
      });
      
      const dates = Array.from(matchesByDate.keys()).sort();
      console.log(`[ELO-RECALC] Processing ${dates.length} days of matches`);
      
      let matchesProcessed = 0;
      
      // Process matches day by day
      for (const dateKey of dates) {
        const dayMatches = matchesByDate.get(dateKey)!;
        
        // Store pre-game Elo ratings for this day
        const dayPreElo = new Map<string, number>();
        teamEloMap.forEach((elo, teamId) => {
          dayPreElo.set(teamId, elo);
        });
        
        // Process all matches on this day
        for (const match of dayMatches) {
          if (!match.officialResult) {
            console.log(`[ELO-RECALC] Skipping match ${match.id} - no official result`);
            continue;
          }
          
          const homeElo = teamEloMap.get(match.homeTeamId) || 1500;
          const awayElo = teamEloMap.get(match.awayTeamId) || 1500;
          
          // Determine winner/loser and whether it's a draw
          const isDraw = match.officialResult === 'DRAW';
          let newHomeElo: number;
          let newAwayElo: number;
          
          if (isDraw) {
            // For draws, use the updateEloRatings with isDraw=true
            // The function expects winner/loser format, but for draws it doesn't matter
            [newHomeElo, newAwayElo] = updateEloRatings(
              homeElo,
              awayElo,
              true, // isWinnerHome (doesn't matter for draws)
              match.league,
              true // isDraw
            );
          } else {
            const homeWon = match.officialResult === 'HOME';
            const winnerElo = homeWon ? homeElo : awayElo;
            const loserElo = homeWon ? awayElo : homeElo;
            
            const [newWinnerElo, newLoserElo] = updateEloRatings(
              winnerElo,
              loserElo,
              homeWon,
              match.league,
              false
            );
            
            // Assign back to home/away based on who won
            newHomeElo = homeWon ? newWinnerElo : newLoserElo;
            newAwayElo = homeWon ? newLoserElo : newWinnerElo;
          }
          
          // Update Elo map
          teamEloMap.set(match.homeTeamId, newHomeElo);
          teamEloMap.set(match.awayTeamId, newAwayElo);
          
          // Update games played
          teamGamesPlayed.set(match.homeTeamId, (teamGamesPlayed.get(match.homeTeamId) || 0) + 1);
          teamGamesPlayed.set(match.awayTeamId, (teamGamesPlayed.get(match.awayTeamId) || 0) + 1);
          
          matchesProcessed++;
        }
        
        // Save daily snapshots for all teams that played on this day
        const teamsPlayedToday = new Set<string>();
        dayMatches.forEach(match => {
          teamsPlayedToday.add(match.homeTeamId);
          teamsPlayedToday.add(match.awayTeamId);
        });
        
        const season = getSeasonFromDate(new Date(dateKey));
        
        for (const teamId of Array.from(teamsPlayedToday)) {
          const eloPre = dayPreElo.get(teamId) || 1500;
          const eloPost = teamEloMap.get(teamId) || 1500;
          const gamesPlayed = teamGamesPlayed.get(teamId) || 0;
          
          await saveEloSnapshot(teamId, dateKey, season, eloPre, eloPost, gamesPlayed);
        }
        
        console.log(`[ELO-RECALC] Processed ${dateKey}: ${dayMatches.length} matches`);
      }
      
      console.log(`[ELO-RECALC] Recalculation complete!`);
      console.log(`[ELO-RECALC] Processed ${matchesProcessed} matches`);
      console.log(`[ELO-RECALC] Updated Elo for ${allTeams.length} teams`);
      
      // Log top 5 teams by Elo
      const sortedTeams = Array.from(teamEloMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);
      
      console.log('[ELO-RECALC] Top 5 teams by Elo:');
      for (const [teamId, elo] of sortedTeams) {
        const team = allTeams.find(t => t.id === teamId);
        console.log(`  ${team?.name}: ${elo.toFixed(1)}`);
      }
      
      res.json({
        success: true,
        message: 'Elo ratings recalculated successfully',
        teamsProcessed: allTeams.length,
        matchesProcessed,
        daysProcessed: dates.length,
      });
    } catch (error: any) {
      console.error('[ELO-RECALC] Error recalculating Elo:', error);
      res.status(500).json({ 
        message: 'Failed to recalculate Elo ratings',
        error: error.message
      });
    }
  });

  app.post('/api/admin/backfill-achievements', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user?.claims?.sub || req.session?.userId;
      
      // Admin authorization check
      const adminUserId = process.env.ADMIN_USER_ID || '12326046';
      if (userId !== adminUserId) {
        return res.status(403).json({ 
          message: "Forbidden: Admin access required" 
        });
      }
      
      console.log('[ADMIN] Starting achievement backfill for all users...');
      
      // Get all users directly from database
      const { db } = await import("./db");
      const { users } = await import("@shared/schema");
      const allUsers = await db.select().from(users);
      
      let processedCount = 0;
      let errorCount = 0;

      for (const user of allUsers) {
        try {
          await checkAllAchievements(user.id);
          processedCount++;
          console.log(`[ADMIN] Processed achievements for user ${user.id} (${processedCount}/${allUsers.length})`);
        } catch (error) {
          errorCount++;
          console.error(`[ADMIN] Error processing achievements for user ${user.id}:`, error);
        }
      }

      console.log(`[ADMIN] Achievement backfill complete. Processed: ${processedCount}, Errors: ${errorCount}`);
      res.json({ 
        success: true, 
        totalUsers: allUsers.length,
        processed: processedCount,
        errors: errorCount
      });
    } catch (error) {
      console.error("Error backfilling achievements:", error);
      res.status(500).json({ message: "Failed to backfill achievements" });
    }
  });

  app.post('/api/admin/grade-ungraded', isAuthenticated, async (req: any, res) => {
    try {
      const { autoGradeMatch } = await import('./sports-api');
      
      // Find all FINAL matches without grading
      const allMatches = await storage.getMatches();
      const finalMatches = allMatches.filter(m => m.status === 'FINAL');
      
      const ungradedMatches = [];
      for (const match of finalMatches) {
        const existingGrading = await storage.getGradingByMatchId(match.id);
        if (!existingGrading) {
          ungradedMatches.push(match);
        }
      }
      
      console.log(`[ADMIN] Found ${ungradedMatches.length} ungraded FINAL matches`);
      
      // Grade each ungraded match
      for (const match of ungradedMatches) {
        console.log(`[ADMIN] Grading match ${match.id}`);
        await autoGradeMatch(match.id);
      }
      
      res.json({ 
        success: true, 
        gradedCount: ungradedMatches.length,
        matches: ungradedMatches.map(m => m.id)
      });
    } catch (error) {
      console.error("Error grading ungraded matches:", error);
      res.status(500).json({ message: "Failed to grade matches" });
    }
  });

  app.post('/api/admin/generate-prediction/:matchId', isAuthenticated, async (req: any, res) => {
    try {
      const { matchId } = req.params;

      const existingPrediction = await storage.getPredictionByMatchId(matchId);
      if (existingPrediction) {
        return res.status(400).json({ message: "Prediction already exists for this match" });
      }

      const prediction = await generatePrediction(matchId);
      await storage.createPrediction(prediction);

      await storage.updateCommunityCounter(matchId, {
        agreeCount: 0,
        disagreeCount: 0,
      });

      const match = await storage.getMatch(matchId);
      if (match && !match.roomThreadId) {
        const thread = await storage.createThread({ isDM: false });
        await storage.updateMatch(matchId, { roomThreadId: thread.id });
      }

      res.json({ 
        success: true, 
        prediction: {
          machinePick: prediction.machinePick,
          confidencePct: prediction.confidencePct,
          rationaleBullets: prediction.rationaleBullets,
        }
      });
    } catch (error) {
      console.error("Error generating prediction:", error);
      res.status(500).json({ message: "Failed to generate prediction" });
    }
  });

  app.post('/api/admin/generate-predictions', async (req: any, res) => {
    try {
      console.log("[ADMIN] Manually triggering prediction generation...");
      
      const { hourlyPredictionGeneration } = await import('./cron-jobs');
      
      // Run the hourly prediction generation asynchronously
      hourlyPredictionGeneration().catch(err => {
        console.error("[ADMIN] Error in async prediction generation:", err);
      });
      
      res.json({ 
        success: true, 
        message: "Prediction generation started. Check logs for progress." 
      });
    } catch (error) {
      console.error("[ADMIN] Error triggering prediction generation:", error);
      res.status(500).json({ message: "Failed to trigger prediction generation" });
    }
  });

  app.post('/api/admin/regenerate-tomorrow', isAuthenticated, async (req: any, res) => {
    try {
      console.log("[ADMIN] Starting regeneration of tomorrow's predictions...");
      
      // Get Melbourne timezone date for tomorrow
      const now = new Date();
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      
      // Get all matches for tomorrow
      const allMatches = await storage.getMatches();
      const tomorrowMatches = allMatches.filter(m => {
        const matchDate = new Date(m.startTime);
        const matchMelbourneDate = new Intl.DateTimeFormat('en-AU', {
          timeZone: 'Australia/Melbourne',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(matchDate);
        
        const tomorrowMelbourneDate = new Intl.DateTimeFormat('en-AU', {
          timeZone: 'Australia/Melbourne',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(tomorrow);
        
        return matchMelbourneDate === tomorrowMelbourneDate && m.status === 'SCHEDULED';
      });
      
      console.log(`[ADMIN] Found ${tomorrowMatches.length} scheduled matches for tomorrow`);
      
      if (tomorrowMatches.length === 0) {
        return res.json({ success: true, message: "No matches scheduled for tomorrow", regeneratedCount: 0 });
      }
      
      // Delete existing predictions and regenerate
      const results = [];
      for (const match of tomorrowMatches) {
        try {
          // Delete existing prediction if it exists
          const existingPrediction = await storage.getPredictionByMatchId(match.id);
          if (existingPrediction) {
            await storage.deletePrediction(match.id);
            console.log(`[ADMIN] Deleted existing prediction for match ${match.id}`);
          }
          
          // Regenerate prediction
          const prediction = await generatePrediction(match.id);
          await storage.createPrediction(prediction);
          
          // Reset community counter
          await storage.updateCommunityCounter(match.id, {
            agreeCount: 0,
            disagreeCount: 0,
          });
          
          const homeTeam = await storage.getTeam(match.homeTeamId);
          const awayTeam = await storage.getTeam(match.awayTeamId);
          
          results.push({
            matchId: match.id,
            match: `${homeTeam?.name} vs ${awayTeam?.name}`,
            pick: prediction.machinePick,
            confidence: prediction.confidencePct,
            success: true
          });
          
          console.log(`[ADMIN] ✓ Regenerated: ${homeTeam?.name} vs ${awayTeam?.name} - ${prediction.machinePick} (${prediction.confidencePct}%)`);
        } catch (error: any) {
          const homeTeam = await storage.getTeam(match.homeTeamId);
          const awayTeam = await storage.getTeam(match.awayTeamId);
          console.error(`[ADMIN] ✗ Failed to regenerate ${homeTeam?.name} vs ${awayTeam?.name}:`, error.message);
          results.push({
            matchId: match.id,
            match: `${homeTeam?.name} vs ${awayTeam?.name}`,
            success: false,
            error: error.message
          });
        }
      }
      
      const successCount = results.filter(r => r.success).length;
      console.log(`[ADMIN] Regeneration complete: ${successCount}/${tomorrowMatches.length} successful`);
      
      res.json({ 
        success: true, 
        regeneratedCount: successCount,
        totalMatches: tomorrowMatches.length,
        results
      });
    } catch (error: any) {
      console.error("[ADMIN] Error regenerating tomorrow's predictions:", error);
      res.status(500).json({ message: "Failed to regenerate predictions", error: error.message });
    }
  });

  // Backfill team memories from completed games this season
  app.post('/api/admin/backfill-memories', async (req: any, res) => {
    try {
      const { league, limitPerTeam } = req.body;
      
      if (!league || (league !== 'NBA' && league !== 'EPL')) {
        return res.status(400).json({ message: "Invalid league. Must be 'NBA' or 'EPL'" });
      }
      
      const limit = limitPerTeam || 5;
      
      console.log(`[ADMIN] Starting memory backfill for ${league} (${limit} games per team)`);
      
      const { backfillTeamMemories } = await import('./services/memory-backfill');
      
      // Run backfill asynchronously
      backfillTeamMemories(league, limit)
        .then(count => {
          console.log(`[ADMIN] Memory backfill complete: ${count} total memories created`);
        })
        .catch(err => {
          console.error(`[ADMIN] Error in memory backfill:`, err);
        });
      
      res.json({ 
        success: true, 
        message: `Memory backfill started for ${league}. Check logs for progress.`,
        league,
        limitPerTeam: limit
      });
    } catch (error: any) {
      console.error("[ADMIN] Error triggering memory backfill:", error);
      res.status(500).json({ message: "Failed to trigger memory backfill", error: error.message });
    }
  });

  // Backfill player stats for completed NBA games (Phase 4 ML Enhancement)
  app.post('/api/admin/backfill-player-stats', isAuthenticated, async (req: any, res) => {
    try {
      // Admin authorization check
      const userId = req.user?.claims?.sub || req.session?.userId;
      const adminUserId = process.env.ADMIN_USER_ID || '12326046';
      if (userId !== adminUserId) {
        return res.status(403).json({
          success: false,
          message: "Unauthorized: Admin access required"
        });
      }
      
      const { limit, dryRun } = req.body;
      
      const maxLimit = limit || 50;
      const isDryRun = dryRun === true;
      
      console.log(`[ADMIN] Starting player stats backfill (limit: ${maxLimit}, dryRun: ${isDryRun})`);
      
      const { backfillPlayerStats } = await import('./services/player-stats-backfill');
      
      // Run backfill asynchronously
      backfillPlayerStats(maxLimit, isDryRun)
        .then(result => {
          console.log(`[ADMIN] Player stats backfill complete:`, result);
        })
        .catch(err => {
          console.error(`[ADMIN] Error in player stats backfill:`, err);
        });
      
      res.json({ 
        success: true, 
        message: `Player stats backfill started. Processing up to ${maxLimit} matches. Check logs for progress.`,
        limit: maxLimit,
        dryRun: isDryRun
      });
    } catch (error: any) {
      console.error("[ADMIN] Error triggering player stats backfill:", error);
      res.status(500).json({ message: "Failed to trigger player stats backfill", error: error.message });
    }
  });

  // Get player stats backfill progress
  app.get('/api/admin/player-stats-progress', isAuthenticated, async (req: any, res) => {
    try {
      // Admin authorization check
      const userId = req.user?.claims?.sub || req.session?.userId;
      const adminUserId = process.env.ADMIN_USER_ID || '12326046';
      if (userId !== adminUserId) {
        return res.status(403).json({
          success: false,
          message: "Unauthorized: Admin access required"
        });
      }
      
      const { getBackfillProgress } = await import('./services/player-stats-backfill');
      const progress = await getBackfillProgress();
      
      res.json(progress);
    } catch (error: any) {
      console.error("[ADMIN] Error getting backfill progress:", error);
      res.status(500).json({ message: "Failed to get backfill progress", error: error.message });
    }
  });

  const httpServer = createServer(app);

  wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws: WebSocket & { currentMatchId?: string }) => {
    console.log('WebSocket client connected');

    ws.on('message', (data) => {
      try {
        const message = JSON.parse(data.toString());
        
        // Handle join chat room
        if (message.type === 'join_chat' && message.matchId) {
          const matchId = message.matchId;
          
          // Leave previous room if any
          if (ws.currentMatchId) {
            const prevRoom = chatRooms.get(ws.currentMatchId);
            if (prevRoom) {
              prevRoom.delete(ws);
              broadcastUserCount(ws.currentMatchId);
              if (prevRoom.size === 0) {
                chatRooms.delete(ws.currentMatchId);
              }
            }
          }
          
          // Join new room
          if (!chatRooms.has(matchId)) {
            chatRooms.set(matchId, new Set());
          }
          chatRooms.get(matchId)!.add(ws);
          ws.currentMatchId = matchId;
          
          // Broadcast updated count
          broadcastUserCount(matchId);
          console.log(`WebSocket client joined chat ${matchId} (${getChatUserCount(matchId)} users)`);
        }
        
        // Handle leave chat room
        if (message.type === 'leave_chat' && message.matchId) {
          const matchId = message.matchId;
          const room = chatRooms.get(matchId);
          if (room) {
            room.delete(ws);
            broadcastUserCount(matchId);
            if (room.size === 0) {
              chatRooms.delete(matchId);
            }
          }
          if (ws.currentMatchId === matchId) {
            ws.currentMatchId = undefined;
          }
          console.log(`WebSocket client left chat ${matchId}`);
        }
      } catch (error) {
        console.error('WebSocket message error:', error);
      }
    });

    ws.on('close', () => {
      // Clean up when client disconnects
      if (ws.currentMatchId) {
        const room = chatRooms.get(ws.currentMatchId);
        if (room) {
          room.delete(ws);
          broadcastUserCount(ws.currentMatchId);
          if (room.size === 0) {
            chatRooms.delete(ws.currentMatchId);
          }
        }
      }
      console.log('WebSocket client disconnected');
    });
  });

  initializeCronJobs();

  return httpServer;
}

// Export function to broadcast score updates via WebSocket
export function broadcastScoreUpdate(matchId: string) {
  if (wss) {
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({
          type: "score_update",
          data: { matchId },
        }));
      }
    });
  }
}
