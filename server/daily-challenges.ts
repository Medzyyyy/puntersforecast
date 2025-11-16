import { db } from "./db";
import { storage } from "./storage";
import { 
  userDailyChallengeProgress, 
  powerUpInventory, 
  dailyChallenges,
  picks,
  grading,
  predictions,
  pointsLedger,
  users
} from "@shared/schema";
import { eq, and, gte, lte, sql } from "drizzle-orm";

/**
 * Get ET midnight in UTC (DST-aware)
 */
function getETMidnightUTC(year: number, month: number, day: number): Date {
  // Start with a UTC date at noon on the target day
  const seedDate = new Date(Date.UTC(year, month, day, 12, 0, 0, 0));
  
  let offsetHours = null;
  
  // Get ET timezone offset using Intl.DateTimeFormat
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      timeZoneName: 'shortOffset'
    });
    
    const parts = formatter.formatToParts(seedDate);
    const offsetPart = parts.find(p => p.type === 'timeZoneName');
    
    if (offsetPart) {
      const normalized = offsetPart.value.replace(/−/g, '-').replace(/\u2212/g, '-');
      const match = normalized.match(/GMT([+-])(\d+)(?::(\d+))?/);
      
      if (match) {
        const sign = match[1] === '+' ? 1 : -1;
        const hours = parseInt(match[2], 10);
        const minutes = match[3] ? parseInt(match[3], 10) : 0;
        offsetHours = sign * (hours + minutes / 60);
      }
    }
  } catch (e) {
    // Fallback if shortOffset not supported
    console.warn('shortOffset not supported, using longOffset fallback');
  }
  
  // Fallback if shortOffset didn't work
  if (offsetHours === null) {
    try {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        timeZoneName: 'longOffset'
      });
      
      const formatted = formatter.format(seedDate);
      const match = formatted.match(/GMT([+-])(\d+)(?::(\d+))?/);
      
      if (match) {
        const sign = match[1] === '+' ? 1 : -1;
        const hours = parseInt(match[2], 10);
        const minutes = match[3] ? parseInt(match[3], 10) : 0;
        offsetHours = sign * (hours + minutes / 60);
      }
    } catch (e) {
      console.warn('longOffset fallback failed, using default offset');
      offsetHours = -5; // Default to EST
    }
  }
  
  // Calculate midnight UTC
  const midnightUTC = Date.UTC(year, month, day, 0, 0, 0, 0) - (offsetHours * 3600000);
  return new Date(midnightUTC);
}

/**
 * Get ET timezone date key as midnight ET in UTC
 * Returns a Date object representing 00:00:00 ET on the given day
 */
function getETDateKey(date: Date = new Date()): Date {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  
  const parts = formatter.formatToParts(date);
  const year = parseInt(parts.find(p => p.type === 'year')!.value);
  const month = parseInt(parts.find(p => p.type === 'month')!.value) - 1;
  const day = parseInt(parts.find(p => p.type === 'day')!.value);
  
  return getETMidnightUTC(year, month, day);
}

/**
 * Get start and end of today in ET timezone (as UTC dates, DST-aware)
 */
function getTodayBoundariesET(): { start: Date; end: Date } {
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
  
  // Start of day (00:00:00 ET) in UTC
  const startET = getETMidnightUTC(year, month, day);
  
  // End of day - start of next day minus 1ms
  const nextDay = new Date(year, month, day + 1);
  const endET = new Date(getETMidnightUTC(
    nextDay.getFullYear(),
    nextDay.getMonth(),
    nextDay.getDate()
  ).getTime() - 1);
  
  return { start: startET, end: endET };
}

/**
 * Get current week start date (Monday 00:00 ET, DST-aware)
 */
function getCurrentWeekStartET(): Date {
  const now = new Date();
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
  const weekStart = getETMidnightUTC(
    mondayDate.getFullYear(),
    mondayDate.getMonth(),
    mondayDate.getDate()
  );
  
  return weekStart;
}

/**
 * Award random power-up to user
 * 70% common (analysis_peek, consensus_peek, second_chance)
 * 30% rare (analysis_day_pass, consensus_day_pass)
 */
async function awardRandomPowerUp(userId: string): Promise<string> {
  const random = Math.random();
  
  let powerUpType: string;
  
  if (random < 0.7) {
    // 70% chance: Common power-ups
    const commonPowerUps = ['ANALYSIS_PEEK', 'CONSENSUS_PEEK', 'SECOND_CHANCE'];
    powerUpType = commonPowerUps[Math.floor(Math.random() * commonPowerUps.length)];
  } else {
    // 30% chance: Rare power-ups (day passes)
    const rarePowerUps = ['ANALYSIS_DAY_PASS', 'CONSENSUS_DAY_PASS'];
    powerUpType = rarePowerUps[Math.floor(Math.random() * rarePowerUps.length)];
  }
  
  const weekStart = getCurrentWeekStartET();
  
  // Check if entry exists
  const existing = await db
    .select()
    .from(powerUpInventory)
    .where(
      and(
        eq(powerUpInventory.userId, userId),
        eq(powerUpInventory.powerUpType, powerUpType),
        eq(powerUpInventory.weekStartDate, weekStart)
      )
    )
    .limit(1);
  
  if (existing.length > 0) {
    // Increment existing count
    await db
      .update(powerUpInventory)
      .set({ 
        count: sql`${powerUpInventory.count} + 1`,
        updatedAt: new Date()
      })
      .where(eq(powerUpInventory.id, existing[0].id));
  } else {
    // Create new entry
    await db.insert(powerUpInventory).values({
      userId,
      powerUpType,
      count: 1,
      weekStartDate: weekStart
    });
  }
  
  console.log(`🎁 Awarded ${powerUpType} to user ${userId}`);
  
  return powerUpType;
}

/**
 * Check and update all daily challenges for a user after a match is graded
 */
export async function checkAndUpdateDailyChallenges(
  userId: string, 
  matchId: string
): Promise<{ 
  completed: Array<{ title: string; bonusStars: number; powerUp: string }>; 
  starsAwarded: number 
}> {
  
  console.log(`🎯 Checking daily challenges for user ${userId} after match ${matchId}`);
  
  const today = getETDateKey();
  const { start: todayStart, end: todayEnd } = getTodayBoundariesET();
  
  // Get all user's picks for today with grading info
  const todayPicks = await db
    .select({
      pick: picks,
      grading: grading,
      prediction: predictions,
    })
    .from(picks)
    .leftJoin(grading, eq(picks.matchId, grading.matchId))
    .leftJoin(predictions, eq(picks.matchId, predictions.matchId))
    .where(
      and(
        eq(picks.userId, userId),
        gte(picks.createdAt, todayStart),
        lte(picks.createdAt, todayEnd)
      )
    );
  
  if (todayPicks.length === 0) {
    console.log(`⚠️ No picks found for user ${userId} today`);
    return { completed: [], starsAwarded: 0 };
  }
  
  // Get all active daily challenges
  const allChallenges = await db
    .select()
    .from(dailyChallenges)
    .where(eq(dailyChallenges.isActive, true));
  
  const completedChallenges: Array<{ title: string; bonusStars: number; powerUp: string }> = [];
  let totalStarsAwarded = 0;
  
  // Check each challenge
  for (const challenge of allChallenges) {
    // Check if already completed today (use range comparison to avoid timestamp precision issues)
    const todayEnd = new Date(today);
    todayEnd.setHours(23, 59, 59, 999);
    
    const existingProgress = await db
      .select()
      .from(userDailyChallengeProgress)
      .where(
        and(
          eq(userDailyChallengeProgress.userId, userId),
          eq(userDailyChallengeProgress.challengeId, challenge.id),
          gte(userDailyChallengeProgress.challengeDate, today),
          lte(userDailyChallengeProgress.challengeDate, todayEnd)
        )
      )
      .limit(1);
    
    if (existingProgress.length > 0 && existingProgress[0].isCompleted) {
      // Already completed today, skip
      continue;
    }
    
    // Verify challenge condition
    const isComplete = await verifyChallengeCondition(
      challenge.id,
      userId,
      todayPicks,
      todayStart,
      todayEnd
    );
    
    if (isComplete) {
      console.log(`✅ Challenge completed: ${challenge.title}`);
      
      // Award random power-up first (so we have it for the record)
      const powerUp = await awardRandomPowerUp(userId);
      
      // Update or create progress record
      if (existingProgress.length > 0) {
        await db
          .update(userDailyChallengeProgress)
          .set({
            isCompleted: true,
            completedAt: new Date(),
            progress: 1,
            target: 1
          })
          .where(eq(userDailyChallengeProgress.id, existingProgress[0].id));
      } else {
        await db.insert(userDailyChallengeProgress).values({
          userId,
          challengeId: challenge.id,
          challengeDate: today,
          isCompleted: true,
          completedAt: new Date(),
          progress: 1,
          target: 1
        });
      }
      
      // Award bonus stars
      if (challenge.bonusStars > 0) {
        await db.insert(pointsLedger).values({
          userId,
          delta: challenge.bonusStars,
          reason: `CHALLENGE_${challenge.id.toUpperCase()}`,
          matchId: null
        });
        
        totalStarsAwarded += challenge.bonusStars;
        console.log(`⭐ Awarded ${challenge.bonusStars} bonus stars for ${challenge.title}`);
      }
      
      // Add to completed list with power-up (ensures 1:1 mapping)
      completedChallenges.push({ 
        title: challenge.title, 
        bonusStars: challenge.bonusStars,
        powerUp 
      });
    }
  }
  
  console.log(`🎉 Completed ${completedChallenges.length} challenges, awarded ${totalStarsAwarded}★`);
  
  return {
    completed: completedChallenges,
    starsAwarded: totalStarsAwarded
  };
}

/**
 * Verify specific challenge conditions
 */
async function verifyChallengeCondition(
  challengeId: string,
  userId: string,
  todayPicks: any[],
  todayStart: Date,
  todayEnd: Date
): Promise<boolean> {
  
  // Filter only graded picks
  const gradedPicks = todayPicks.filter(p => p.grading !== null);
  
  if (gradedPicks.length === 0) {
    return false; // No graded picks yet
  }
  
  // Determine correctness by comparing pick choice with machine prediction and grading
  const correctPicks = gradedPicks.filter(p => {
    const pickChoice = p.pick.choice;
    const machinePick = p.prediction?.machinePick;
    const isMachineCorrect = p.grading?.isMachineCorrect;
    
    if (pickChoice === "AGREE" && isMachineCorrect) return true;
    if (pickChoice === "DISAGREE" && !isMachineCorrect) return true;
    return false;
  });
  
  const incorrectPicks = gradedPicks.filter(p => !correctPicks.includes(p));
  
  // Get user for streak info
  const user = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const currentStreak = user[0]?.currentStreak || 0;
  
  switch (challengeId) {
    case 'perfect_day':
      // All picks correct today (minimum 3 picks)
      return gradedPicks.length >= 3 && incorrectPicks.length === 0;
    
    case 'streak_keeper':
      // Maintain any active streak (no wrong picks today AND user has active streak)
      return currentStreak > 0 && gradedPicks.length > 0 && incorrectPicks.length === 0;
    
    case 'contrarian_king': {
      // Pick against >70% consensus and go 2/2+
      // For now, check AI disagreement (DISAGREE choice)
      const contrarian = gradedPicks.filter(p => p.pick.choice === "DISAGREE");
      const contrarianCorrect = contrarian.filter(p => correctPicks.includes(p));
      return contrarian.length >= 2 && contrarianCorrect.length >= 2;
    }
    
    case 'ai_whisperer': {
      // Match AI on all picks and go 3/4+
      const aiMatches = gradedPicks.filter(p => p.pick.choice === "AGREE");
      const aiMatchesCorrect = aiMatches.filter(p => correctPicks.includes(p));
      return aiMatches.length === gradedPicks.length &&
             aiMatchesCorrect.length >= 3 &&
             gradedPicks.length >= 4;
    }
    
    case 'high_roller': {
      // Win 2+ HIGH confidence picks
      const highConfidence = correctPicks.filter(p => p.pick.confidenceLevel === 'HIGH');
      return highConfidence.length >= 2;
    }
    
    case 'risk_taker': {
      // Make 3+ HIGH confidence picks and go 2/3+
      const highConfidence = gradedPicks.filter(p => p.pick.confidenceLevel === 'HIGH');
      const highCorrect = highConfidence.filter(p => correctPicks.includes(p));
      return highConfidence.length >= 3 && highCorrect.length >= 2;
    }
    
    case 'mixed_bag': {
      // Win picks at all 3 confidence levels
      const lowWin = correctPicks.some(p => p.pick.confidenceLevel === 'LOW');
      const medWin = correctPicks.some(p => p.pick.confidenceLevel === 'MEDIUM');
      const highWin = correctPicks.some(p => p.pick.confidenceLevel === 'HIGH');
      return lowWin && medWin && highWin;
    }
    
    case 'power_picker': {
      // Use Triple Threat and win (deprecated - skip)
      return false;
    }
    
    case 'safe_bet': {
      // Win 3+ LOW confidence picks (perfect accuracy)
      const lowPicks = gradedPicks.filter(p => p.pick.confidenceLevel === 'LOW');
      const lowCorrect = lowPicks.filter(p => correctPicks.includes(p));
      return lowPicks.length >= 3 && lowCorrect.length === lowPicks.length;
    }
    
    case 'underdog_hunter': {
      // Pick 3+ underdogs (disagree with AI) and go 2/3+
      const underdogs = gradedPicks.filter(p => p.pick.choice === "DISAGREE");
      const underdogWins = underdogs.filter(p => correctPicks.includes(p));
      return underdogs.length >= 3 && underdogWins.length >= 2;
    }
    
    case 'volume_shooter': {
      // Make 5+ picks with 60%+ win rate
      if (gradedPicks.length < 5) return false;
      const winRate = correctPicks.length / gradedPicks.length;
      return winRate >= 0.6;
    }
    
    case 'early_bird': {
      // Make 3+ picks before noon ET and go 2/3+
      const noonET = new Date(todayStart);
      noonET.setHours(noonET.getHours() + 12); // Add 12 hours to midnight ET
      
      const earlyPicks = gradedPicks.filter(p => new Date(p.pick.createdAt) < noonET);
      const earlyCorrect = earlyPicks.filter(p => correctPicks.includes(p));
      
      return earlyPicks.length >= 3 && earlyCorrect.length >= 2;
    }
    
    default:
      console.log(`⚠️ Unknown challenge ID: ${challengeId}`);
      return false;
  }
}
