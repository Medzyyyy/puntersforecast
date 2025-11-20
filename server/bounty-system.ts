import { storage } from "./storage";
import type { Bounty, UserBounty, User } from "@shared/schema";
import { featureFlags } from "./config/feature-flags";

// Bounty criteria types
interface BountyCriteria {
  type: string;
  target: number;
  params?: Record<string, any>;
}

// Bounty definitions (10-bounty pool)
export const BOUNTY_POOL: Array<Omit<Bounty, "createdAt">> = [
  {
    id: "bounty_perfect_day",
    name: "Perfect Day",
    description: "Win all your picks today (minimum 3 picks)",
    criteriaJson: { type: "PERFECT_DAY", target: 3 } as BountyCriteria,
    difficulty: "HARD",
    rewardType: "RARE",
    isActive: true,
    sortOrder: 1,
  },
  {
    id: "bounty_streak_builder",
    name: "Streak Builder",
    description: "Win 5 picks in a row",
    criteriaJson: { type: "STREAK", target: 5 } as BountyCriteria,
    difficulty: "MEDIUM",
    rewardType: "COMMON",
    isActive: true,
    sortOrder: 2,
  },
  {
    id: "bounty_disagree_dynamo",
    name: "Disagree Dynamo",
    description: "Win 3 DISAGREE picks today",
    criteriaJson: { type: "WIN_DISAGREE", target: 3 } as BountyCriteria,
    difficulty: "HARD",
    rewardType: "RARE",
    isActive: true,
    sortOrder: 3,
  },
  {
    id: "bounty_volume_trader",
    name: "Volume Trader",
    description: "Make 8 picks today (any result)",
    criteriaJson: { type: "MAKE_PICKS", target: 8 } as BountyCriteria,
    difficulty: "EASY",
    rewardType: "COMMON",
    isActive: true,
    sortOrder: 4,
  },
  {
    id: "bounty_underdog_hunter",
    name: "Underdog Hunter",
    description: "Win 2 DISAGREE picks on underdogs today",
    criteriaJson: { type: "WIN_DISAGREE_UNDERDOG", target: 2 } as BountyCriteria,
    difficulty: "HARD",
    rewardType: "RARE",
    isActive: true,
    sortOrder: 5,
  },
  {
    id: "bounty_consensus_rebel",
    name: "Consensus Rebel",
    description: "Make 5 DISAGREE picks today (any result)",
    criteriaJson: { type: "MAKE_DISAGREE", target: 5 } as BountyCriteria,
    difficulty: "MEDIUM",
    rewardType: "COMMON",
    isActive: true,
    sortOrder: 6,
  },
  {
    id: "bounty_league_specialist",
    name: "League Specialist",
    description: "Win 4 picks in the same league today",
    criteriaJson: { type: "WIN_SAME_LEAGUE", target: 4, params: { league: "any" } } as BountyCriteria,
    difficulty: "MEDIUM",
    rewardType: "COMMON",
    isActive: true,
    sortOrder: 7,
  },
  {
    id: "bounty_balanced_player",
    name: "Balanced Player",
    description: "Win at least 1 AGREE and 1 DISAGREE pick today",
    criteriaJson: { type: "WIN_BOTH_CHOICES", target: 2 } as BountyCriteria,
    difficulty: "EASY",
    rewardType: "COMMON",
    isActive: true,
    sortOrder: 8,
  },
  {
    id: "bounty_comeback_kid",
    name: "Comeback Kid",
    description: "Win 3 picks after having a losing streak of 3+",
    criteriaJson: { type: "COMEBACK", target: 3, params: { minLosingStreak: 3 } } as BountyCriteria,
    difficulty: "MEDIUM",
    rewardType: "COMMON",
    isActive: true,
    sortOrder: 9,
  },
  {
    id: "bounty_hot_hand",
    name: "Hot Hand",
    description: "Win 6 picks today",
    criteriaJson: { type: "WIN_COUNT", target: 6 } as BountyCriteria,
    difficulty: "HARD",
    rewardType: "RARE",
    isActive: true,
    sortOrder: 10,
  },
];

// Power-up reward pools
const COMMON_POWER_UPS = ["ANALYSIS_PEEK", "CONSENSUS_PEEK", "SECOND_CHANCE"];
const RARE_POWER_UPS = ["ANALYSIS_DAY_PASS", "CONSENSUS_DAY_PASS"];

/**
 * Select random power-up based on rarity and premium status
 */
export function selectPowerUpReward(
  rewardType: "COMMON" | "RARE",
  isPremium: boolean
): string {
  const rarityRoll = Math.random();
  
  if (isPremium) {
    // Premium: 60% common, 40% rare
    const isRare = rarityRoll < 0.4;
    const pool = isRare ? RARE_POWER_UPS : COMMON_POWER_UPS;
    return pool[Math.floor(Math.random() * pool.length)];
  } else {
    // Free: 70% common, 30% rare
    const isRare = rarityRoll < 0.3;
    const pool = isRare ? RARE_POWER_UPS : COMMON_POWER_UPS;
    return pool[Math.floor(Math.random() * pool.length)];
  }
}

/**
 * Select random cosmetic based on rarity
 */
export async function selectCosmeticReward(
  rewardType: "COMMON" | "RARE"
): Promise<string | null> {
  const allCosmetics = await storage.getAllCosmetics();
  const eligibleCosmetics = allCosmetics.filter(
    (c) => c.rarity === rewardType && c.unlockMethod === "BOUNTY"
  );
  
  if (eligibleCosmetics.length === 0) {
    return null;
  }
  
  return eligibleCosmetics[Math.floor(Math.random() * eligibleCosmetics.length)].id;
}

/**
 * Generate daily bounty rotation (same 4 for all users)
 * Called by cron job at midnight ET
 */
export async function rotateDailyBounties(dateET: string): Promise<void> {
  if (!featureFlags.ENABLE_BOUNTIES) {
    console.log("[BOUNTIES] Feature disabled, skipping rotation");
    return;
  }

  console.log(`[BOUNTIES] Rotating daily bounties for ${dateET}`);

  // Check if already rotated today
  const existing = await storage.getDailyBountyOffers(dateET);
  if (existing.length > 0) {
    console.log(`[BOUNTIES] Already rotated for ${dateET}, skipping`);
    return;
  }

  // Select 4 random bounties from the pool
  const activeBounties = BOUNTY_POOL.filter((b) => b.isActive);
  const shuffled = [...activeBounties].sort(() => Math.random() - 0.5);
  const selected = shuffled.slice(0, 4);

  // Create daily offers
  for (let i = 0; i < selected.length; i++) {
    await storage.createDailyBountyOffer({
      date: dateET,
      bountyId: selected[i].id,
      slot: i + 1,
    });
  }

  console.log(
    `[BOUNTIES] Rotated ${selected.length} bounties for ${dateET}:`,
    selected.map((b) => b.name)
  );
}

/**
 * Get available bounties for user to select
 */
export async function getAvailableBountiesForUser(
  userId: string,
  dateET: string
): Promise<Array<Omit<Bounty, "createdAt">>> {
  if (!featureFlags.ENABLE_BOUNTIES) {
    return [];
  }

  const offers = await storage.getDailyBountyOffers(dateET);
  const bountyIds = offers.map((o: { bountyId: string }) => o.bountyId);

  // Get full bounty definitions
  const bounties = BOUNTY_POOL.filter((b) => bountyIds.includes(b.id));

  // Sort by slot order
  const sortedBounties = bounties.sort((a, b) => {
    const slotA = offers.find((o: { bountyId: string; slot: number }) => o.bountyId === a.id)?.slot || 0;
    const slotB = offers.find((o: { bountyId: string; slot: number }) => o.bountyId === b.id)?.slot || 0;
    return slotA - slotB;
  });

  return sortedBounties;
}

/**
 * Select bounty for user (premium users can select 2 via slots)
 */
export async function selectBountyForUser(
  userId: string,
  bountyId: string,
  dateET: string,
  slot: number = 1
): Promise<UserBounty> {
  if (!featureFlags.ENABLE_BOUNTIES) {
    throw new Error("Bounty system is currently disabled");
  }

  // Verify bounty is available today
  const offers = await storage.getDailyBountyOffers(dateET);
  const isAvailable = offers.some((o) => o.bountyId === bountyId);
  if (!isAvailable) {
    throw new Error("Bounty not available today");
  }

  // Get user to check premium status
  const user = await storage.getUser(userId);
  if (!user) throw new Error("User not found");

  const isPremium = user.subscriptionStatus === "active";

  // Validate slot (free users: slot 1 only, premium: slots 1-2)
  if (slot < 1 || slot > 2) {
    throw new Error("Invalid slot number");
  }
  if (!isPremium && slot !== 1) {
    throw new Error("Only premium users can select multiple bounties");
  }

  // Check if user already has a bounty in this slot today
  const existing = await storage.getUserBountyForDate(userId, dateET, slot);
  if (existing) {
    throw new Error(`Bounty already selected for slot ${slot} today`);
  }

  // Create user bounty
  const bounty = BOUNTY_POOL.find((b) => b.id === bountyId);
  if (!bounty) throw new Error("Bounty not found");

  const criteria = bounty.criteriaJson as BountyCriteria;
  const initialProgress = {
    type: criteria.type,
    current: 0,
    target: criteria.target,
    params: criteria.params || {},
  };

  const userBounty = await storage.createUserBounty({
    userId,
    bountyId,
    date: dateET,
    slot,
    status: "PENDING",
    progressJson: initialProgress,
  });

  console.log(
    `[BOUNTIES] User ${userId} selected bounty ${bounty.name} for ${dateET} (slot ${slot})`
  );

  return userBounty;
}

/**
 * Update bounty progress after a pick is graded
 */
export async function updateBountyProgress(
  userId: string,
  pickData: {
    isCorrect: boolean;
    choice?: "AGREE" | "DISAGREE";
    matchId: string;
    league: string;
    dateET: string;
    priorLosingStreak?: number; // Losing streak BEFORE this pick was graded
  }
): Promise<void> {
  if (!featureFlags.ENABLE_BOUNTIES) {
    return;
  }

  // Get user's active bounties for this date
  const activeBounties = await storage.getUserActiveBounties(userId, pickData.dateET);
  if (activeBounties.length === 0) return;

  const user = await storage.getUser(userId);
  if (!user) return;

  for (const userBounty of activeBounties) {
    const bounty = BOUNTY_POOL.find((b) => b.id === userBounty.bountyId);
    if (!bounty) continue;

    const criteria = bounty.criteriaJson as BountyCriteria;
    const progress = (userBounty.progressJson as any) || {
      type: criteria.type,
      current: 0,
      target: criteria.target,
    };

    let updated = false;
    let completed = false;

    // Update progress based on criteria type
    switch (criteria.type) {
      case "PERFECT_DAY": {
        // Track all picks today - if any loses, fail the bounty permanently
        if (userBounty.status === "FAILED") {
          // Already failed, don't process further
          break;
        }
        
        if (!progress.picks) progress.picks = [];
        progress.picks.push({ isCorrect: pickData.isCorrect });
        
        const totalPicks = progress.picks.length;
        const wins = progress.picks.filter((p: any) => p.isCorrect).length;
        
        if (!pickData.isCorrect && totalPicks >= 1) {
          // Failed - had a loss, persist failure permanently
          userBounty.status = "FAILED";
          progress.failed = true;
          updated = true;
        } else if (pickData.isCorrect && wins >= criteria.target) {
          // Completed - all picks won and hit minimum
          completed = true;
        }
        break;
      }

      case "STREAK": {
        // Current streak must reach target
        if (pickData.isCorrect) {
          progress.current = user.currentStreak;
          if (progress.current >= criteria.target) {
            completed = true;
          }
          updated = true;
        }
        break;
      }

      case "WIN_DISAGREE": {
        if (pickData.isCorrect && pickData.choice === "DISAGREE") {
          progress.current = (progress.current || 0) + 1;
          if (progress.current >= criteria.target) {
            completed = true;
          }
          updated = true;
        }
        break;
      }

      case "WIN_DISAGREE_UNDERDOG": {
        // Note: Requires underdog flag in pickData (to be implemented with odds integration)
        // For now, treat all DISAGREE picks as potential underdogs
        if (pickData.isCorrect && pickData.choice === "DISAGREE") {
          progress.current = (progress.current || 0) + 1;
          if (progress.current >= criteria.target) {
            completed = true;
          }
          updated = true;
        }
        break;
      }

      case "MAKE_PICKS": {
        progress.current = (progress.current || 0) + 1;
        if (progress.current >= criteria.target) {
          completed = true;
        }
        updated = true;
        break;
      }

      case "MAKE_DISAGREE": {
        if (pickData.choice === "DISAGREE") {
          progress.current = (progress.current || 0) + 1;
          if (progress.current >= criteria.target) {
            completed = true;
          }
          updated = true;
        }
        break;
      }

      case "WIN_COUNT": {
        if (pickData.isCorrect) {
          progress.current = (progress.current || 0) + 1;
          if (progress.current >= criteria.target) {
            completed = true;
          }
          updated = true;
        }
        break;
      }

      case "WIN_SAME_LEAGUE": {
        if (pickData.isCorrect) {
          if (!progress.leagueWins) progress.leagueWins = {};
          progress.leagueWins[pickData.league] = (progress.leagueWins[pickData.league] || 0) + 1;
          
          const leagueWinsValues = Object.values(progress.leagueWins) as number[];
          const maxLeagueWins = Math.max(...leagueWinsValues);
          progress.current = maxLeagueWins;
          
          if (progress.current >= criteria.target) {
            completed = true;
          }
          updated = true;
        }
        break;
      }

      case "WIN_BOTH_CHOICES": {
        if (pickData.isCorrect) {
          if (!progress.agreeWins) progress.agreeWins = 0;
          if (!progress.disagreeWins) progress.disagreeWins = 0;
          
          if (pickData.choice === "AGREE") {
            progress.agreeWins++;
          } else if (pickData.choice === "DISAGREE") {
            progress.disagreeWins++;
          }
          
          if (progress.agreeWins >= 1 && progress.disagreeWins >= 1) {
            completed = true;
          }
          updated = true;
        }
        break;
      }

      case "COMEBACK": {
        // Use priorLosingStreak from pickData (before grading updated it)
        const priorLosingStreak = pickData.priorLosingStreak ?? 0;
        
        if (!progress.startedComeback) {
          // Check if user had enough losing streak to qualify for comeback
          if (!pickData.isCorrect) {
            // Still losing, track it for future
            progress.trackingLosingStreak = priorLosingStreak + 1;
            updated = true;
          } else {
            // First win - check if we qualified
            if (priorLosingStreak >= (criteria.params?.minLosingStreak || 3)) {
              progress.startedComeback = true;
              progress.comebackWins = 1; // Count this win
              progress.current = 1;
              updated = true;
              
              if (progress.current >= criteria.target) {
                completed = true;
              }
            }
          }
        } else if (progress.startedComeback && pickData.isCorrect) {
          // Already in comeback mode, count wins
          progress.comebackWins = (progress.comebackWins || 0) + 1;
          progress.current = progress.comebackWins;
          
          if (progress.current >= criteria.target) {
            completed = true;
          }
          updated = true;
        } else if (progress.startedComeback && !pickData.isCorrect) {
          // Lost during comeback - fail the bounty
          userBounty.status = "FAILED";
          updated = true;
        }
        break;
      }
    }

    // Handle completion
    if (completed) {
      const isPremium = user.subscriptionStatus === "active";
      userBounty.status = "COMPLETED";
      userBounty.rewardGrantedAt = new Date();
      
      if (isPremium) {
        // Premium users: 60% power-up, 40% cosmetic
        const rewardTypeRoll = Math.random();
        const grantCosmetic = rewardTypeRoll < 0.4;
        
        if (grantCosmetic) {
          // Grant cosmetic
          const cosmeticId = await selectCosmeticReward(bounty.rewardType as "COMMON" | "RARE");
          
          if (cosmeticId) {
            userBounty.cosmeticAwarded = cosmeticId;
            await storage.unlockCosmeticForUser(userId, cosmeticId);
            console.log(
              `[BOUNTIES] User ${userId} completed bounty ${bounty.name}, awarded cosmetic ${cosmeticId}`
            );
          } else {
            // Fallback to power-up if no cosmetic available
            const powerUp = selectPowerUpReward(bounty.rewardType as "COMMON" | "RARE", isPremium);
            userBounty.powerUpAwarded = powerUp;
            await storage.grantPowerUpToInventory(userId, powerUp);
            console.log(
              `[BOUNTIES] User ${userId} completed bounty ${bounty.name}, awarded power-up ${powerUp} (cosmetic fallback)`
            );
          }
        } else {
          // Grant power-up
          const powerUp = selectPowerUpReward(bounty.rewardType as "COMMON" | "RARE", isPremium);
          userBounty.powerUpAwarded = powerUp;
          await storage.grantPowerUpToInventory(userId, powerUp);
          console.log(
            `[BOUNTIES] User ${userId} completed bounty ${bounty.name}, awarded power-up ${powerUp}`
          );
        }
      } else {
        // Free users: always power-up (70% common, 30% rare)
        const powerUp = selectPowerUpReward(bounty.rewardType as "COMMON" | "RARE", isPremium);
        userBounty.powerUpAwarded = powerUp;
        await storage.grantPowerUpToInventory(userId, powerUp);
        console.log(
          `[BOUNTIES] User ${userId} completed bounty ${bounty.name}, awarded power-up ${powerUp}`
        );
      }
      
      updated = true;
    }

    // Update bounty if changed
    if (updated) {
      userBounty.progressJson = progress;
      await storage.updateUserBounty(userBounty.id, {
        status: userBounty.status,
        progressJson: progress,
        powerUpAwarded: userBounty.powerUpAwarded,
        rewardGrantedAt: userBounty.rewardGrantedAt,
      });
    }
  }
}

/**
 * Get current date in ET timezone (YYYY-MM-DD format)
 */
export function getCurrentDateET(): string {
  const now = new Date();
  const etDate = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const year = etDate.getFullYear();
  const month = String(etDate.getMonth() + 1).padStart(2, "0");
  const day = String(etDate.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Initialize bounty system (seed bounties on first run)
 */
export async function initializeBountySystem(): Promise<void> {
  if (!featureFlags.ENABLE_BOUNTIES) {
    return;
  }

  console.log("[BOUNTIES] Initializing bounty system...");

  // Seed bounties if they don't exist
  for (const bounty of BOUNTY_POOL) {
    await storage.upsertBounty(bounty);
  }

  console.log(`[BOUNTIES] Initialized ${BOUNTY_POOL.length} bounties`);
}
