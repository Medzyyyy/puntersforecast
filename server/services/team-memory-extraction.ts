import type { Team, Match } from "@shared/schema";

export interface ExtractedTeamMemory {
  teamId: string;
  memoryType: "strength" | "weakness";
  category: "offense" | "defense" | "injuries" | "rest" | "situational" | "tactical";
  insight: string;
  context: string;
  shouldValidateExisting?: boolean; // True when prediction was correct and this validates an existing pattern
  existingMemoryId?: string; // ID of existing memory to validate
}

/**
 * Category keywords for classifying memories
 */
const CATEGORY_KEYWORDS = {
  offense: [
    'scoring', 'offensive', 'attack', 'attacking', 'points', 'shooting',
    'ball movement', 'passing', 'assists', 'pace', 'transition offense',
    'three-point', '3pt', 'field goal', 'efg%', 'turnover', 'tov%',
    'free throw', 'ftr'
  ],
  defense: [
    'defensive', 'defense', 'defending', 'perimeter', 'rim protection',
    'rebounding', 'orb%', 'drb%', 'blocks', 'steals', 'transition defense',
    'help defense', 'switching', 'zone', 'man-to-man', 'pressure'
  ],
  injuries: [
    'injury', 'injured', 'absence', 'missing', 'depleted', 'roster',
    'lineup', 'unavailable', 'health', 'replacement'
  ],
  rest: [
    'rest', 'fatigue', 'tired', 'exhausted', 'fresh', 'back-to-back',
    'b2b', 'schedule', 'recovery', 'legs'
  ],
  situational: [
    'close game', 'clutch', 'fourth quarter', 'late game', 'pressure',
    'home court', 'road', 'rivalry', 'matchup'
  ],
  tactical: [
    'formation', 'strategy', 'scheme', 'system', 'coaching', 'adjustment',
    'game plan', 'tactics', 'style', 'approach'
  ]
};

/**
 * Strength keywords
 */
const STRENGTH_KEYWORDS = [
  'dominated', 'excelled', 'strong', 'effective', 'successful', 'advantage',
  'exploited', 'capitalized', 'controlled', 'neutralized', 'shutdown',
  'excellent', 'superior', 'outplayed', 'overpowered'
];

/**
 * Weakness keywords
 */
const WEAKNESS_KEYWORDS = [
  'struggled', 'failed', 'poor', 'weak', 'ineffective', 'vulnerable',
  'exposed', 'allowed', 'couldn\'t', 'unable', 'missed', 'lacked',
  'overwhelmed', 'outmatched', 'breakdown'
];

/**
 * Extract team-specific memories from dual-team analysis
 * When predictions are correct, validates existing patterns
 * When predictions are wrong, creates new learning memories
 */
export async function extractTeamMemoriesFromAnalysis(
  analysisText: string,
  match: Match,
  homeTeam: Team,
  awayTeam: Team,
  actualWinner: "HOME" | "AWAY" | "DRAW",
  isMachineCorrect: boolean = false,
  existingMemories: Array<{id: string, teamId: string, category: string, insight: string, memoryType: string}> = []
): Promise<ExtractedTeamMemory[]> {
  const memories: ExtractedTeamMemory[] = [];
  
  // Split analysis into sections for each team
  // Handle multiple heading formats:
  // Old: "**TeamName Performance Analysis:**"
  // New: "**TeamName Analysis - Validated Factors:**"
  //      "**TeamName Analysis - Missed/Underestimated Factors:**"
  //      "**TeamName Analysis - Overestimated Factors:**"
  // Captures team name (everything before " Analysis" or " Performance Analysis")
  // Supports ASCII hyphen (-), en dash (–), and em dash (—)
  const sections = analysisText.split(/\*\*(.+?)(?:\s+Performance)?\s+Analysis(?:\s+[-–—]\s+[^:]+)?:\*\*/);
  
  // Process each section
  for (let i = 1; i < sections.length; i += 2) {
    const teamName = sections[i].trim();
    const content = sections[i + 1] || '';
    
    // Match team name to actual team
    let team: Team | null = null;
    if (teamName.toLowerCase().includes(homeTeam.name.toLowerCase())) {
      team = homeTeam;
    } else if (teamName.toLowerCase().includes(awayTeam.name.toLowerCase())) {
      team = awayTeam;
    }
    
    if (!team || !content) continue;
    
    // For draws, determine memory type from context (not from winner/loser)
    // For decisive outcomes, winner shows strengths, loser shows weaknesses
    const isDraw = actualWinner === "DRAW";
    
    let defaultMemoryType: "strength" | "weakness";
    if (isDraw) {
      // In draws, we need to infer from the sentence content
      defaultMemoryType = "strength"; // Will be overridden per sentence
    } else {
      const isWinner = (actualWinner === "HOME" && team.id === homeTeam.id) ||
                       (actualWinner === "AWAY" && team.id === awayTeam.id);
      defaultMemoryType = isWinner ? "strength" : "weakness";
    }
    
    // Extract individual insights from the content
    const sentences = content.split(/[.!?]+/).map(s => s.trim()).filter(s => s.length > 20);
    
    for (const sentence of sentences) {
      const lowerSentence = sentence.toLowerCase();
      
      // Check if sentence contains strength or weakness keywords
      const hasStrengthKeyword = STRENGTH_KEYWORDS.some(k => lowerSentence.includes(k));
      const hasWeaknessKeyword = WEAKNESS_KEYWORDS.some(k => lowerSentence.includes(k));
      
      if (!hasStrengthKeyword && !hasWeaknessKeyword) continue;
      
      // For draws, infer memory type from sentence content
      // For decisive outcomes, use default (winner=strength, loser=weakness)
      let sentenceMemoryType: "strength" | "weakness";
      if (isDraw) {
        // In draws, strength keywords → strength, weakness keywords → weakness
        sentenceMemoryType = hasStrengthKeyword ? "strength" : "weakness";
      } else {
        sentenceMemoryType = defaultMemoryType;
      }
      
      // Determine category
      let category: ExtractedTeamMemory['category'] = 'tactical'; // default
      let maxMatches = 0;
      
      for (const [cat, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
        const matches = keywords.filter(k => lowerSentence.includes(k)).length;
        if (matches > maxMatches) {
          maxMatches = matches;
          category = cat as ExtractedTeamMemory['category'];
        }
      }
      
      // Only keep if category was detected
      if (maxMatches === 0) continue;
      
      // Create the memory
      const newMemory: ExtractedTeamMemory = {
        teamId: team.id,
        memoryType: sentenceMemoryType,
        category,
        insight: sentence.substring(0, 300), // Limit length
        context: `From match vs ${team.id === homeTeam.id ? awayTeam.name : homeTeam.name} on ${match.startTime.toISOString().split('T')[0]}`,
      };
      
      // If prediction was CORRECT, check if this validates an existing memory pattern
      if (isMachineCorrect && existingMemories.length > 0) {
        const matchingMemory = findSimilarMemory(newMemory, existingMemories);
        if (matchingMemory) {
          // Mark this as validating an existing pattern instead of creating new
          newMemory.shouldValidateExisting = true;
          newMemory.existingMemoryId = matchingMemory.id;
          console.log(`[MEMORY VALIDATION] Found similar existing memory: ${matchingMemory.insight.substring(0, 50)}...`);
        }
      }
      
      memories.push(newMemory);
    }
  }
  
  // Limit to top 6 most relevant memories per team
  return memories.slice(0, 12);
}

/**
 * Find a similar existing memory based on category and semantic similarity
 */
function findSimilarMemory(
  newMemory: ExtractedTeamMemory,
  existingMemories: Array<{id: string, teamId: string, category: string, insight: string, memoryType: string}>
): {id: string, teamId: string, category: string, insight: string, memoryType: string} | null {
  // Filter to same team, same category, same memory type
  const candidates = existingMemories.filter(
    m => m.teamId === newMemory.teamId 
      && m.category === newMemory.category
      && m.memoryType === newMemory.memoryType
  );
  
  if (candidates.length === 0) return null;
  
  // Check for keyword overlap (simple semantic similarity)
  const newInsightLower = newMemory.insight.toLowerCase();
  const newKeywords = extractKeywords(newInsightLower);
  
  let bestMatch: typeof candidates[0] | null = null;
  let highestSimilarity = 0;
  
  for (const candidate of candidates) {
    const candidateKeywords = extractKeywords(candidate.insight.toLowerCase());
    const commonKeywords = newKeywords.filter(k => candidateKeywords.includes(k));
    const similarity = commonKeywords.length / Math.max(newKeywords.length, candidateKeywords.length);
    
    // Require at least 30% keyword overlap to consider it a match
    if (similarity > highestSimilarity && similarity >= 0.3) {
      highestSimilarity = similarity;
      bestMatch = candidate;
    }
  }
  
  return bestMatch;
}

/**
 * Convert FBref advanced stats into structured team tactical memories.
 * Seeds a set of standardised `ExtractedTeamMemory` objects for a given team
 * based on their season-level npxG, PPDA, shot quality, and pressing metrics.
 *
 * Only produces memories for stats that are statistically meaningful
 * (e.g. npxGPer90 > 0.05 edge vs 1.20 league average).
 */
export function seedFBrefMemories(
  teamId: string,
  fbref: {
    npxGPer90: number | null;
    npxGAPer90: number | null;
    ppda: number | null;
    pressingIntensity: number | null;
    pressureSuccessRate: number | null;
    shotsOnTargetPct: number | null;
    goalsVsXg: number | null;
  }
): ExtractedTeamMemory[] {
  const memories: ExtractedTeamMemory[] = [];

  // ── npxG attack quality ──────────────────────────────────────────────────────
  if (fbref.npxGPer90 !== null) {
    if (fbref.npxGPer90 > 1.55) {
      memories.push({
        teamId,
        memoryType: "strength",
        category: "offense",
        insight: `Elite attacking threat: npxG/90 of ${fbref.npxGPer90.toFixed(2)} (EPL avg ≈1.20) indicates consistently high-quality chance creation`,
        context: "FBref season-level advanced stats",
      });
    } else if (fbref.npxGPer90 < 0.90) {
      memories.push({
        teamId,
        memoryType: "weakness",
        category: "offense",
        insight: `Below-average attack quality: npxG/90 of ${fbref.npxGPer90.toFixed(2)} signals poor chance creation relative to EPL average`,
        context: "FBref season-level advanced stats",
      });
    }
  }

  // ── npxGA defensive quality ──────────────────────────────────────────────────
  if (fbref.npxGAPer90 !== null) {
    if (fbref.npxGAPer90 < 0.90) {
      memories.push({
        teamId,
        memoryType: "strength",
        category: "defense",
        insight: `Strong defensive structure: opponents generate only ${fbref.npxGAPer90.toFixed(2)} npxG/90, well below EPL average`,
        context: "FBref season-level advanced stats",
      });
    } else if (fbref.npxGAPer90 > 1.50) {
      memories.push({
        teamId,
        memoryType: "weakness",
        category: "defense",
        insight: `Porous defence: allowing ${fbref.npxGAPer90.toFixed(2)} npxG/90 — opponents consistently create high-quality chances`,
        context: "FBref season-level advanced stats",
      });
    }
  }

  // ── Pressing intensity (PPDA) ────────────────────────────────────────────────
  if (fbref.ppda !== null) {
    if (fbref.ppda <= 7.5) {
      memories.push({
        teamId,
        memoryType: "strength",
        category: "tactical",
        insight: `Elite high-press: PPDA of ${fbref.ppda.toFixed(1)} (lower = more intense). Forces turnovers high up the pitch`,
        context: "FBref PPDA (passes per defensive action)",
      });
    } else if (fbref.ppda >= 13) {
      memories.push({
        teamId,
        memoryType: "weakness",
        category: "tactical",
        insight: `Deep defensive block: PPDA of ${fbref.ppda.toFixed(1)} indicates passive, low-press setup — vulnerable to high-tempo opposition`,
        context: "FBref PPDA (passes per defensive action)",
      });
    }
  }

  // ── Pressure success rate ────────────────────────────────────────────────────
  if (fbref.pressureSuccessRate !== null) {
    if (fbref.pressureSuccessRate >= 32) {
      memories.push({
        teamId,
        memoryType: "strength",
        category: "tactical",
        insight: `High pressure conversion: ${fbref.pressureSuccessRate.toFixed(1)}% of presses win the ball — effective regain machine`,
        context: "FBref pressing stats",
      });
    } else if (fbref.pressureSuccessRate < 24) {
      memories.push({
        teamId,
        memoryType: "weakness",
        category: "tactical",
        insight: `Low pressure success rate (${fbref.pressureSuccessRate.toFixed(1)}%): presses frequently beaten, allowing opponents to play through`,
        context: "FBref pressing stats",
      });
    }
  }

  // ── Shot on target accuracy ──────────────────────────────────────────────────
  if (fbref.shotsOnTargetPct !== null) {
    if (fbref.shotsOnTargetPct >= 40) {
      memories.push({
        teamId,
        memoryType: "strength",
        category: "offense",
        insight: `Accurate shooting: ${fbref.shotsOnTargetPct.toFixed(1)}% of shots on target (EPL avg ≈32%) — quality over quantity in the final third`,
        context: "FBref shooting stats",
      });
    } else if (fbref.shotsOnTargetPct < 25) {
      memories.push({
        teamId,
        memoryType: "weakness",
        category: "offense",
        insight: `Poor shot accuracy: only ${fbref.shotsOnTargetPct.toFixed(1)}% of shots on target — wasteful in front of goal`,
        context: "FBref shooting stats",
      });
    }
  }

  // ── Goals vs xG (finishing quality) ─────────────────────────────────────────
  if (fbref.goalsVsXg !== null) {
    if (fbref.goalsVsXg >= 3) {
      memories.push({
        teamId,
        memoryType: "strength",
        category: "offense",
        insight: `Clinical finishing: outperforming npxG by ${fbref.goalsVsXg.toFixed(1)} goals this season — exceptional conversion rate`,
        context: "FBref goals vs npxG",
      });
    } else if (fbref.goalsVsXg <= -3) {
      memories.push({
        teamId,
        memoryType: "weakness",
        category: "offense",
        insight: `Underperforming xG by ${Math.abs(fbref.goalsVsXg).toFixed(1)} goals — poor finishing or bad luck likely to revert toward mean`,
        context: "FBref goals vs npxG",
      });
    }
  }

  return memories;
}

/**
 * Convert Transfermarkt transfer context data into structured team memories.
 * Produces memories for statistically meaningful transfer market signals.
 *
 * @param teamId - DB team ID
 * @param transfer - Transfer context object from soccer_transfer_context
 * @returns Array of ExtractedTeamMemory objects
 *
 * Note: Memory generation intentionally covers more signals than just the
 * core high-value departure/signing triggers — it also seeds squad value tier
 * memories (elite vs limited squads), disruption level memories, and net spend
 * memories. This provides richer context for the ML power-ranking system.
 * All generated memories are tagged isBackfilled=true and use "Transfermarkt"
 * prefixed context values so they can be independently pruned/refreshed by the
 * weekly cron without affecting FBref-seeded memories.
 */
export function seedTransferMemories(
  teamId: string,
  transfer: {
    squadMarketValueEur: number | null;
    topPlayerValueEur: number | null;
    recentSignings: Array<{ name: string; valuationEur: number | null; feeEur?: number | null; transferDate?: string | null }>;
    recentDepartures: Array<{ name: string; valuationEur: number | null; feeEur?: number | null; transferDate?: string | null }>;
    netSpend90DaysEur: number | null;
    transferDisruptionScore: number | null;
  }
): ExtractedTeamMemory[] {
  const memories: ExtractedTeamMemory[] = [];
  const m = (v: number) => `€${(v / 1_000_000).toFixed(1)}m`;

  // ── Squad value ──────────────────────────────────────────────────────────────
  if (transfer.squadMarketValueEur !== null) {
    const squadM = transfer.squadMarketValueEur / 1_000_000;
    if (squadM >= 700) {
      memories.push({
        teamId,
        memoryType: "strength",
        category: "tactical",
        insight: `Elite squad depth: combined Transfermarkt squad value of ${m(transfer.squadMarketValueEur)} — one of the most expensive squads in the EPL`,
        context: "Transfermarkt squad valuation",
      });
    } else if (squadM < 200) {
      memories.push({
        teamId,
        memoryType: "weakness",
        category: "tactical",
        insight: `Limited squad depth: combined squad value of ${m(transfer.squadMarketValueEur)} indicates reliance on lower-market-value players`,
        context: "Transfermarkt squad valuation",
      });
    }
  }

  // ── Transfer disruption ──────────────────────────────────────────────────────
  if (transfer.transferDisruptionScore !== null && transfer.transferDisruptionScore > 0) {
    const pct = (transfer.transferDisruptionScore * 100).toFixed(1);
    if (transfer.transferDisruptionScore >= 0.15) {
      memories.push({
        teamId,
        memoryType: "weakness",
        category: "injuries",
        insight: `High squad disruption: ${pct}% of squad market value departed in last 45 days — cohesion and tactical continuity under pressure`,
        context: "Transfermarkt recent departures",
      });
    } else if (transfer.transferDisruptionScore >= 0.07) {
      memories.push({
        teamId,
        memoryType: "weakness",
        category: "situational",
        insight: `Moderate squad turnover: ${pct}% of squad value departed recently — potential adjustment period for new arrivals`,
        context: "Transfermarkt recent departures",
      });
    }
  }

  // ── High-value recent departures (>€10M within last 60 days) ────────────────
  // Generate one memory per qualifying departure (not just the top one).
  if (transfer.recentDepartures && transfer.recentDepartures.length > 0) {
    const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const bigDepartures = transfer.recentDepartures.filter(
      d =>
        d.valuationEur !== null &&
        d.valuationEur >= 10_000_000 &&
        (d.transferDate == null || d.transferDate >= sixtyDaysAgo)
    );
    for (const dep of bigDepartures) {
      memories.push({
        teamId,
        memoryType: "weakness",
        category: "injuries",
        insight: `Key player departed: ${dep.name} (valued at ${m(dep.valuationEur!)}) left within last 60 days — potential quality gap in squad`,
        context: "Transfermarkt transfer window",
      });
    }
  }

  // ── High-value recent signings (>€20M within last 30 days) ──────────────────
  // Generate one memory per qualifying signing (not just the top one).
  if (transfer.recentSignings && transfer.recentSignings.length > 0) {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const bigSignings = transfer.recentSignings.filter(
      s =>
        s.valuationEur !== null &&
        s.valuationEur >= 20_000_000 &&
        (s.transferDate == null || s.transferDate >= thirtyDaysAgo)
    );
    for (const signing of bigSignings) {
      memories.push({
        teamId,
        memoryType: "strength",
        category: "tactical",
        insight: `Elite recent signing: ${signing.name} (valued at ${m(signing.valuationEur!)}) joined within last 30 days — significant squad quality upgrade`,
        context: "Transfermarkt transfer window",
      });
    }
  }

  // ── Net spend signal ─────────────────────────────────────────────────────────
  if (transfer.netSpend90DaysEur !== null) {
    const netM = transfer.netSpend90DaysEur / 1_000_000;
    if (netM >= 80) {
      memories.push({
        teamId,
        memoryType: "strength",
        category: "tactical",
        insight: `Major investment: net transfer spend of ${m(transfer.netSpend90DaysEur)} in last 90 days signals strong ownership commitment to competitiveness`,
        context: "Transfermarkt transfer window",
      });
    } else if (netM <= -50) {
      memories.push({
        teamId,
        memoryType: "weakness",
        category: "tactical",
        insight: `Net seller: sold ${m(Math.abs(transfer.netSpend90DaysEur))} more than invested in last 90 days — squad depth may have declined`,
        context: "Transfermarkt transfer window",
      });
    }
  }

  return memories;
}

/**
 * Extract meaningful keywords from insight text
 */
function extractKeywords(text: string): string[] {
  // Common stop words to ignore
  const stopWords = ['the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'as', 'is', 'was', 'are', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should'];
  
  return text
    .split(/\s+/)
    .filter(word => word.length > 3 && !stopWords.includes(word))
    .slice(0, 10); // Top 10 keywords
}
