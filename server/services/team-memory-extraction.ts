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
