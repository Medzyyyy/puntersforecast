import bcrypt from "bcrypt";
import { Router } from "express";
import crypto from "crypto";
import { storage } from "./storage";
import { generateUniqueUsername } from "./username-generator";
import { grantMayPromoIfEligible } from "./utils/promo";
import {
  sendPasswordResetEmail,
  sendVerificationEmail,
  sendPasswordChangedEmail,
  sendWelcomeEmail,
  sendLoginOtpEmail,
} from "./email-service";
import { isProfaneUsername } from "./profanity-filter";
import { z } from "zod";
import emojiRegexLib from "emoji-regex";

const router = Router();

// ── In-memory store for pending 2FA login OTPs ──────────────────────────────
// Key: userId, Value: { code, expiresAt }
// This is intentionally in-memory so OTPs are wiped on server restart.
interface PendingOtp {
  code: string;
  expiresAt: Date;
}
const pendingLoginOtps = new Map<string, PendingOtp>();

function generateCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function containsEmoji(text: string): boolean {
  const emojiRegex = emojiRegexLib();
  return emojiRegex.test(text);
}


const signupSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  username: z.string().optional(),
  referralCode: z.string().optional(), // Optional referral code from another user
});

const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1, "Password is required"),
});

const forgotPasswordSchema = z.object({
  email: z.string().email("Invalid email address"),
});

const resetPasswordSchema = z.object({
  token: z.string().min(1, "Token is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

// Signup endpoint
router.post("/signup", async (req, res) => {
  try {
    const validated = signupSchema.parse(req.body);
    
    // Check if user already exists
    const existingUser = await storage.getUserByEmail(validated.email);
    if (existingUser) {
      return res.status(400).json({ message: "Email already registered" });
    }

    let username: string;
    let usernameGenerated = false;

    // If username provided, check if it's available
    if (validated.username && validated.username.trim()) {
      const trimmedUsername = validated.username.trim();
      
      // Check for emojis
      if (containsEmoji(trimmedUsername)) {
        return res.status(400).json({ message: "Username cannot contain emojis" });
      }
      
      // Check for profanity
      if (isProfaneUsername(trimmedUsername)) {
        return res.status(400).json({ message: "Username contains inappropriate content" });
      }
      
      const existingUsername = await storage.getUserByUsername(trimmedUsername);
      
      if (existingUsername) {
        return res.status(400).json({ message: "Username already taken" });
      }
      
      username = trimmedUsername;
    } else {
      // Generate unique username using Groq
      username = await generateUniqueUsername();
      usernameGenerated = true;
    }
    
    // Hash password
    const hashedPassword = await bcrypt.hash(validated.password, 10);
    
    // Generate unique referral code for this user
    let referralCodeForUser: string;
    let codeAttempts = 0;
    do {
      referralCodeForUser = storage.generateReferralCode();
      const existing = await storage.getUserByReferralCode(referralCodeForUser);
      if (!existing) break;
      codeAttempts++;
    } while (codeAttempts < 10);
    
    // Create user
    const user = await storage.upsertUser({
      email: validated.email,
      password: hashedPassword,
      firstName: validated.firstName,
      lastName: validated.lastName,
      username,
      referralCode: referralCodeForUser,
    });
    
    // Handle referral code if provided
    let referralBonus = false;
    if (validated.referralCode && validated.referralCode.trim()) {
      const referralCode = validated.referralCode.trim().toUpperCase();
      const referrer = await storage.getUserByReferralCode(referralCode);
      
      if (referrer && referrer.id !== user.id) {
        // Get client IP for fraud detection
        const clientIP = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() 
          || req.socket?.remoteAddress 
          || 'unknown';
        
        // Check if referrer account is old enough (14 days)
        const referrerAge = referrer.createdAt ? Date.now() - new Date(referrer.createdAt).getTime() : 0;
        const minReferrerAgeDays = 14;
        const referrerOldEnough = referrerAge >= minReferrerAgeDays * 24 * 60 * 60 * 1000;
        
        // Check monthly referral limit (10 per month)
        const monthlyCount = await storage.getReferrerMonthlyCompletedCount(referrer.id);
        const underMonthlyLimit = monthlyCount < 10;
        
        // Check if IP has too many signups (3 in 24 hours = suspicious)
        const recentIPSignups = await storage.getSignupsFromIP(clientIP, 24);
        const ipNotSuspicious = recentIPSignups < 3;
        
        // Create referral record regardless (for tracking)
        try {
          await storage.createReferral({
            referrerId: referrer.id,
            referredUserId: user.id,
            referralCodeUsed: referralCode,
            status: 'pending',
            ipAddress: clientIP,
          });
          
          // Award immediate 1-star bonus to new user (no conditions)
          await storage.updateUser(user.id, {
            stars: (user.stars || 0) + 1,
            referredBy: referrer.id,
            referralBonusClaimed: true,
          });
          referralBonus = true;
          
          // Flag suspicious activity if needed
          if (!ipNotSuspicious) {
            await storage.createReferralFlag({
              userId: user.id,
              ipAddress: clientIP,
              flagType: 'multiple_signups_same_ip',
              details: JSON.stringify({ 
                referrerId: referrer.id, 
                signupsFromIP: recentIPSignups + 1,
                referrerOldEnough,
                underMonthlyLimit
              }),
            });
          }
          
          if (!referrerOldEnough) {
            await storage.createReferralFlag({
              userId: referrer.id,
              flagType: 'referrer_account_too_new',
              details: JSON.stringify({
                accountAgeDays: Math.floor(referrerAge / (24 * 60 * 60 * 1000)),
                requiredDays: minReferrerAgeDays
              }),
            });
          }
        } catch (refError) {
          console.error("[AUTH] Failed to create referral:", refError);
          // Don't fail signup if referral creation fails
        }
      }
    }
    
    // Grant onboarding power-ups (second_chance=2, insight_peek=3, consensus_peek=2)
    await storage.initializeNewUserPowerUps(user.id);

    // Generate and store email verification code
    const verificationCode = generateCode();
    const codeExpiry = new Date(Date.now() + 15 * 60 * 1000);
    await storage.updateUser(user.id, {
      emailVerificationCode: verificationCode,
      emailVerificationCodeExpiresAt: codeExpiry,
    });

    // Send verification email (non-blocking — user is in session, /verify-email page handles it)
    try {
      await sendVerificationEmail(user.email!, verificationCode, user.username!);
    } catch (emailErr) {
      console.error('[AUTH] Failed to send verification email on signup:', emailErr);
      // Continue — user can request a resend from /verify-email
    }

    // Set session (user is logged in but emailVerified=false until they confirm)
    (req.session as any).userId = user.id;
    (req.session as any).emailVerified = false;
    
    res.status(201).json({ 
      message: "Account created successfully",
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        referralCode: referralCodeForUser,
        stars: referralBonus ? 1 : 0,
        emailVerified: false,
      },
      usernameGenerated,
      referralBonus,
      requiresEmailVerification: true,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: error.errors[0].message });
    }
    console.error("[AUTH] Signup error:", error);
    res.status(500).json({ message: "Failed to create account" });
  }
});

// Login endpoint
router.post("/login", async (req, res) => {
  try {
    const validated = loginSchema.parse(req.body);
    
    // Find user
    const user = await storage.getUserByEmail(validated.email);
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }
    
    // Check if user has password (for Replit Auth users, password is null)
    if (!user.password) {
      return res.status(401).json({ message: "Please use Replit login for this account" });
    }
    
    // Verify password
    const isValid = await bcrypt.compare(validated.password, user.password);
    if (!isValid) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    // 2FA: if enabled, send OTP and pause login until code is verified
    if (user.twoFactorEnabled) {
      const otp = generateCode();
      pendingLoginOtps.set(user.id, { code: otp, expiresAt: new Date(Date.now() + 10 * 60 * 1000) });
      try {
        await sendLoginOtpEmail(user.email!, otp, user.username!);
      } catch (emailErr) {
        console.error('[AUTH] Failed to send login OTP:', emailErr);
        return res.status(500).json({ message: "Failed to send verification code. Please try again." });
      }
      return res.json({ requiresOtp: true, pendingUserId: user.id });
    }
    
    // Set session
    (req.session as any).userId = user.id;
    (req.session as any).emailVerified = user.emailVerified ?? false;

    // Send one-time welcome email for already-verified users who missed it
    if (user.emailVerified && !user.welcomeEmailSent) {
      await storage.updateUser(user.id, { welcomeEmailSent: true });
      sendWelcomeEmail(user.email!, user.username!).catch(err =>
        console.error('[AUTH] Welcome email (login) failed:', err)
      );
    }
    
    res.json({
      message: "Logged in successfully",
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        rank: user.rank,
        stars: user.stars,
      }
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: error.errors[0].message });
    }
    console.error("[AUTH] Login error:", error);
    res.status(500).json({ message: "Failed to login" });
  }
});

// Logout endpoint
router.post("/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error("[AUTH] Logout error:", err);
      return res.status(500).json({ message: "Failed to logout" });
    }
    res.clearCookie("connect.sid");
    res.json({ message: "Logged out successfully" });
  });
});

// Get current user endpoint
router.get("/user", async (req, res) => {
  try {
    const userId = (req.session as any)?.userId;
    
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    
    const user = await storage.getUser(userId);
    if (!user) {
      return res.status(401).json({ message: "User not found" });
    }
    
    // Compute a single role string instead of exposing internal boolean flags.
    // The frontend uses this to conditionally render admin/moderator UI.
    const role: "superadmin" | "admin" | "analyst" | "moderator" | "user" =
      user.isSuperAdmin ? "superadmin"
      : user.isAdmin    ? "admin"
      : user.isAnalyst  ? "analyst"
      : user.isModerator ? "moderator"
      : "user";

    // Lazy-grant the May 2026 free Pro Punter promo for any verified user who
    // qualifies. Idempotent — no-op once granted, no-op for paid subscribers,
    // no-op after the promo ends.
    let effectiveUser = user;
    try {
      const promoUser = await grantMayPromoIfEligible(user, storage);
      if (promoUser) effectiveUser = promoUser;
    } catch (promoErr) {
      console.error('[AUTH] May promo lazy-grant failed:', promoErr);
    }

    // Paying API customers (data/pro key tier) get the consumer Pro Punter
    // subscription bundled in. Synthesise an active subscription on the
    // response so every existing client check (useAuth.isPremium,
    // PremiumGuard, etc.) just works without extra wiring.
    let effectiveSubscriptionStatus = effectiveUser.subscriptionStatus;
    let effectiveSubscriptionTier = effectiveUser.subscriptionTier;
    let effectiveSubscriptionExpiresAt = effectiveUser.subscriptionExpiresAt;
    let proViaApiKey = false;
    if (effectiveSubscriptionStatus !== 'active' && effectiveSubscriptionStatus !== 'trialing') {
      try {
        const apiKey = await storage.getApiKeyByUserId(userId);
        if (apiKey && (apiKey.tier === 'data' || apiKey.tier === 'pro')) {
          effectiveSubscriptionStatus = 'active';
          effectiveSubscriptionTier = effectiveSubscriptionTier ?? 'pro';
          effectiveSubscriptionExpiresAt = null;
          proViaApiKey = true;
        }
      } catch (err) {
        // Best-effort lookup — fall through to the user's actual status.
      }
    }

    res.json({
      id: user.id,
      email: user.email,
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      rank: user.rank,
      stars: user.stars,
      currentStreak: user.currentStreak,
      bestStreak: user.bestStreak,
      profileImageUrl: user.profileImageUrl,
      canChangePassword: !!user.password,
      emailNotifications: user.emailNotifications,
      notifyRankUp: user.notifyRankUp,
      notifyAchievement: user.notifyAchievement,
      notifyMatchStart: user.notifyMatchStart,
      notifyFollowerPick: user.notifyFollowerPick,
      subscriptionStatus: effectiveSubscriptionStatus,
      subscriptionTier: effectiveSubscriptionTier,
      subscriptionExpiresAt: effectiveSubscriptionExpiresAt,
      proViaApiKey,
      emailVerified: user.emailVerified,
      twoFactorEnabled: user.twoFactorEnabled ?? false,
      role,
    });
  } catch (error) {
    console.error("[AUTH] Get user error:", error);
    res.status(500).json({ message: "Failed to get user" });
  }
});

// Email verification — confirm OTP code
router.post("/verify-email", async (req, res) => {
  try {
    const userId = (req.session as any)?.userId;
    if (!userId) return res.status(401).json({ message: "Not logged in" });

    const { code } = req.body;
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ message: "Verification code is required" });
    }

    const user = await storage.getUser(userId);
    if (!user) return res.status(401).json({ message: "User not found" });

    if (user.emailVerified) {
      return res.json({ message: "Email already verified" });
    }

    if (!user.emailVerificationCode || !user.emailVerificationCodeExpiresAt) {
      return res.status(400).json({ message: "No verification code found. Please request a new one." });
    }

    if (new Date() > new Date(user.emailVerificationCodeExpiresAt)) {
      return res.status(400).json({ message: "Verification code has expired. Please request a new one." });
    }

    if (code.trim() !== user.emailVerificationCode) {
      return res.status(400).json({ message: "Incorrect code. Please try again." });
    }

    // Mark verified and clear the code
    await storage.updateUser(userId, {
      emailVerified: true,
      emailVerificationCode: null,
      emailVerificationCodeExpiresAt: null,
    });

    // Grant the May 2026 free Pro Punter promo (no-op if user is on a paid sub
    // or the promo has ended).
    try {
      const verifiedUser = await storage.getUser(userId);
      await grantMayPromoIfEligible(verifiedUser, storage);
    } catch (promoErr) {
      console.error('[AUTH] May promo grant on verify failed:', promoErr);
    }

    // Send one-time welcome email (non-blocking)
    if (!user.welcomeEmailSent) {
      await storage.updateUser(userId, { welcomeEmailSent: true });
      sendWelcomeEmail(user.email!, user.username!).catch(err =>
        console.error('[AUTH] Welcome email failed:', err)
      );
    }

    // Update session so isAuthenticated no longer blocks them
    (req.session as any).emailVerified = true;

    console.log(`[AUTH] Email verified for user ${userId}`);
    res.json({ message: "Email verified successfully" });
  } catch (error) {
    console.error("[AUTH] Verify email error:", error);
    res.status(500).json({ message: "Failed to verify email" });
  }
});

// Email verification — resend a fresh code
router.post("/resend-verification", async (req, res) => {
  try {
    const userId = (req.session as any)?.userId;
    if (!userId) return res.status(401).json({ message: "Not logged in" });

    const user = await storage.getUser(userId);
    if (!user) return res.status(401).json({ message: "User not found" });

    if (user.emailVerified) {
      return res.json({ message: "Email already verified" });
    }

    const newCode = Math.floor(100000 + Math.random() * 900000).toString();
    const newExpiry = new Date(Date.now() + 15 * 60 * 1000);
    await storage.updateUser(userId, {
      emailVerificationCode: newCode,
      emailVerificationCodeExpiresAt: newExpiry,
    });

    try {
      await sendVerificationEmail(user.email!, newCode, user.username!);
    } catch (emailErr) {
      console.error('[AUTH] Failed to resend verification email:', emailErr);
      return res.status(500).json({ message: "Failed to send email. Please try again." });
    }

    console.log(`[AUTH] Resent verification code to user ${userId}`);
    res.json({ message: "Verification code sent" });
  } catch (error) {
    console.error("[AUTH] Resend verification error:", error);
    res.status(500).json({ message: "Failed to resend verification code" });
  }
});

// Forgot password endpoint
router.post("/forgot-password", async (req, res) => {
  try {
    const validated = forgotPasswordSchema.parse(req.body);
    
    console.log(`[AUTH] Forgot password request for email: ${validated.email}`);
    
    // Find user by email
    const user = await storage.getUserByEmail(validated.email);
    
    console.log(`[AUTH] User lookup result:`, user ? `Found user ${user.id}` : 'No user found');
    
    // Always return success to prevent email enumeration
    if (!user) {
      console.log('[AUTH] No user found, returning success (email enumeration protection)');
      return res.json({ message: "If that email exists, a password reset link has been sent" });
    }
    
    // Check if user has password (not Replit Auth user)
    if (!user.password) {
      console.log(`[AUTH] User ${user.id} has no password (Replit Auth user), returning success`);
      return res.json({ message: "If that email exists, a password reset link has been sent" });
    }
    
    // Generate reset token (plaintext for email)
    const plaintextToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour from now
    
    console.log(`[AUTH] Generated token for user ${user.id}, expires at ${expiresAt}`);
    
    // Hash the plaintext token before storing (security best practice)
    const hashedToken = await bcrypt.hash(plaintextToken, 10);
    
    // Delete any existing tokens for this user
    await storage.deleteUserPasswordResetTokens(user.id);
    
    // Create new reset token (store hashed version)
    const createdToken = await storage.createPasswordResetToken({
      userId: user.id,
      token: hashedToken,
      expiresAt,
    });
    
    console.log(`[AUTH] Created password reset token with ID: ${createdToken.id}`);
    
    // Combine token ID and plaintext for URL (format: {tokenId}:{plaintextToken})
    const resetTokenForEmail = `${createdToken.id}:${plaintextToken}`;
    
    // Send email with combined token (catch errors to prevent email enumeration and handle test environment restrictions)
    try {
      await sendPasswordResetEmail(validated.email, resetTokenForEmail, user.username || 'User');
      console.log(`[AUTH] Sent password reset email to ${validated.email}`);
    } catch (emailError: any) {
      console.error(`[AUTH] Failed to send email (continuing anyway for security):`, emailError.message);
      // Continue anyway - don't reveal if email failed for enumeration protection
    }
    
    res.json({ message: "If that email exists, a password reset link has been sent" });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: error.errors[0].message });
    }
    console.error("[AUTH] Forgot password error:", error);
    res.status(500).json({ message: "Failed to process request" });
  }
});

// Reset password endpoint
router.post("/reset-password", async (req, res) => {
  try {
    const validated = resetPasswordSchema.parse(req.body);
    
    // Token format is: {tokenId}:{plaintextToken}
    const tokenParts = validated.token.split(':');
    
    if (tokenParts.length !== 2) {
      return res.status(400).json({ message: "Invalid or expired reset link" });
    }
    
    const [tokenId, plaintextToken] = tokenParts;
    
    if (!tokenId || !plaintextToken) {
      return res.status(400).json({ message: "Invalid or expired reset link" });
    }
    
    // Get specific token by ID (efficient lookup)
    const resetToken = await storage.getPasswordResetTokenById(tokenId);
    
    if (!resetToken) {
      return res.status(400).json({ message: "Invalid or expired reset link" });
    }
    
    // Check if token is expired
    if (new Date() > resetToken.expiresAt) {
      await storage.deletePasswordResetTokenById(resetToken.id);
      return res.status(400).json({ message: "Reset link has expired" });
    }
    
    // Verify token matches (compare plaintext against hashed)
    const isValid = await bcrypt.compare(plaintextToken, resetToken.token);
    if (!isValid) {
      return res.status(400).json({ message: "Invalid or expired reset link" });
    }
    
    // Hash new password
    const hashedPassword = await bcrypt.hash(validated.password, 10);
    
    // Update user password
    await storage.updateUser(resetToken.userId, {
      password: hashedPassword,
    });

    // Send security notification (non-blocking, non-fatal)
    const resetUser = await storage.getUser(resetToken.userId);
    if (resetUser?.email) {
      sendPasswordChangedEmail(resetUser.email, resetUser.username || 'User').catch(err =>
        console.error('[AUTH] Password changed notification failed:', err)
      );
    }
    
    // Delete the used token
    await storage.deletePasswordResetTokenById(resetToken.id);
    
    res.json({ message: "Password reset successfully" });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: error.errors[0].message });
    }
    console.error("[AUTH] Reset password error:", error);
    res.status(500).json({ message: "Failed to reset password" });
  }
});

// Verify 2FA login OTP and complete the login session
router.post("/verify-otp", async (req, res) => {
  try {
    const { pendingUserId, code } = req.body;
    if (!pendingUserId || !code) {
      return res.status(400).json({ message: "User ID and code are required" });
    }

    const pending = pendingLoginOtps.get(pendingUserId);
    if (!pending) {
      return res.status(400).json({ message: "No pending verification. Please log in again." });
    }

    if (new Date() > pending.expiresAt) {
      pendingLoginOtps.delete(pendingUserId);
      return res.status(400).json({ message: "Code has expired. Please log in again." });
    }

    if (code.trim() !== pending.code) {
      return res.status(400).json({ message: "Incorrect code. Please try again." });
    }

    // Code correct — clear OTP and create session
    pendingLoginOtps.delete(pendingUserId);
    (req.session as any).userId = pendingUserId;

    const user = await storage.getUser(pendingUserId);
    if (!user) {
      return res.status(401).json({ message: "User not found" });
    }

    (req.session as any).emailVerified = user.emailVerified ?? false;

    // Send one-time welcome email for already-verified users who missed it
    if (user.emailVerified && !user.welcomeEmailSent) {
      await storage.updateUser(user.id, { welcomeEmailSent: true });
      sendWelcomeEmail(user.email!, user.username!).catch(err =>
        console.error('[AUTH] Welcome email (otp) failed:', err)
      );
    }

    res.json({
      message: "Logged in successfully",
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        rank: user.rank,
        stars: user.stars,
      },
    });
  } catch (error) {
    console.error("[AUTH] Verify OTP error:", error);
    res.status(500).json({ message: "Failed to verify code" });
  }
});

// Middleware to check if user is authenticated AND email-verified.
// Routes that must remain accessible before verification (e.g. verify-email,
// resend-verification) do NOT use this middleware — they do their own
// session checks directly.
//
// NOTE: This middleware enforces *login only*. It does NOT require email
// verification — voting, picking, social interaction, etc. all work with an
// unverified account so the funnel stays open. Email verification is enforced
// separately by `requireEmailVerified` below, which is layered on top of
// `isAuthenticated` for paid actions only (premium subscription / API key
// purchase).
export function isAuthenticated(req: any, res: any, next: any) {
  const userId = req.session?.userId;

  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  return next();
}

// Use ONLY for endpoints that require a verified email address — currently
// limited to paid purchase flows (Stripe checkout for premium / API tiers).
// Must be chained AFTER `isAuthenticated` in the route handler list.
export function requireEmailVerified(req: any, res: any, next: any) {
  const userId = req.session?.userId;
  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  if (req.session?.emailVerified === true) {
    return next();
  }

  if (req.session?.emailVerified === false) {
    return res.status(403).json({
      message: "Email verification required",
      requiresEmailVerification: true,
    });
  }

  // Legacy session: emailVerified not cached yet — check DB and backfill.
  storage.getUser(userId).then((user) => {
    if (!user) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    req.session.emailVerified = user.emailVerified ?? false;
    if (!req.session.emailVerified) {
      return res.status(403).json({
        message: "Email verification required",
        requiresEmailVerification: true,
      });
    }
    next();
  }).catch(() => res.status(500).json({ message: "Internal server error" }));
}

export default router;
