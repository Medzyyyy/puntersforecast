import bcrypt from "bcrypt";
import { Router } from "express";
import { storage } from "./storage";
import { generateUniqueUsername } from "./username-generator";
import { z } from "zod";

const router = Router();

const signupSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
});

const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1, "Password is required"),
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

    // Generate unique username using Groq
    const username = await generateUniqueUsername();
    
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
      }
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
    });
  } catch (error) {
    console.error("[AUTH] Get user error:", error);
    res.status(500).json({ message: "Failed to get user" });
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
