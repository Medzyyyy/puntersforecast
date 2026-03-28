// Bounty reward: flat star bonus (1-3 stars), equally fair for all users

const STAR_POOL = [1, 1, 1, 2, 2, 3] as const;

export function rollBountyStars(): number {
  return STAR_POOL[Math.floor(Math.random() * STAR_POOL.length)];
}
