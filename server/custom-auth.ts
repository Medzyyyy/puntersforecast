import bcrypt from "bcrypt";
import { Router } from "express";
import crypto from "crypto";
import { storage } from "./storage";
import { generateUniqueUsername } from "./username-generator";
import { sendPasswordResetEmail } from "./email-service";
import { isProfaneUsername } from "./profanity-filter";
import { z } from "zod";
import emojiRegexLib from "emoji-regex";

const router = Router();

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
    
    // Create user
    const user = await storage.upsertUser({
      email: validated.email,
      password: hashedPassword,
      firstName: validated.firstName,
      lastName: validated.lastName,
      username,
    });
    
    // Set session
    (req.session as any).userId = user.id;
    
    res.status(201).json({ 
      message: "Account created successfully",
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
      },
      usernameGenerated,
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
    
    // Set session
    (req.session as any).userId = user.id;
    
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
    
    // TEMPORARY: Bootstrap admin access for user 12326046
    // TODO: Remove this after running rank migration in production
    if (user.id === '12326046') {
      user.isAdmin = true;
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
      subscriptionStatus: user.subscriptionStatus,
      subscriptionTier: user.subscriptionTier,
      subscriptionExpiresAt: user.subscriptionExpiresAt,
      isAdmin: user.isAdmin,
    });
  } catch (error) {
    console.error("[AUTH] Get user error:", error);
    res.status(500).json({ message: "Failed to get user" });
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

// Middleware to check if user is authenticated
export function isAuthenticated(req: any, res: any, next: any) {
  const userId = req.session?.userId;
  
  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  
  next();
}

export default router;
