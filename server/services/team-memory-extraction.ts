import type { Team, Match } from "@shared/schema";

export interface ExtractedTeamMemory {
  teamId: string;
  memoryType: "strength" | "weakness";
  category: "offense" | "defense" | "injuries" | "rest" | "situational" | "tactical";
  insight: string;
  context: string;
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
 */
export async function extractTeamMemoriesFromAnalysis(
  analysisText: string,
  match: Match,
  homeTeam: Team,
  awayTeam: Team,
  actualWinner: "HOME" | "AWAY" | "DRAW"
): Promise<ExtractedTeamMemory[]> {
  const memories: ExtractedTeamMemory[] = [];
  
  // Split analysis into sections for each team
  const sections = analysisText.split(/\*\*([^*]+) Performance Analysis:\*\*/);
  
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
    
    // Determine if this is about the winner (strengths) or loser (weaknesses)
    const isWinner = (actualWinner === "HOME" && team.id === homeTeam.id) ||
                     (actualWinner === "AWAY" && team.id === awayTeam.id);
    
    const memoryType: "strength" | "weakness" = isWinner ? "strength" : "weakness";
    
    // Extract individual insights from the content
    const sentences = content.split(/[.!?]+/).map(s => s.trim()).filter(s => s.length > 20);
    
    for (const sentence of sentences) {
      const lowerSentence = sentence.toLowerCase();
      
      // Skip if sentence doesn't contain relevant keywords
      const hasStrengthKeyword = STRENGTH_KEYWORDS.some(k => lowerSentence.includes(k));
      const hasWeaknessKeyword = WEAKNESS_KEYWORDS.some(k => lowerSentence.includes(k));
      
      if (!hasStrengthKeyword && !hasWeaknessKeyword) continue;
      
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
      memories.push({
        teamId: team.id,
        memoryType,
        category,
        insight: sentence.substring(0, 300), // Limit length
        context: `From match vs ${team.id === homeTeam.id ? awayTeam.name : homeTeam.name} on ${match.startTime.toISOString().split('T')[0]}`,
      });
    }
  }
  
  // Limit to top 6 most relevant memories per team
  return memories.slice(0, 12);
}
