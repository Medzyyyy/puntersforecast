import type { Team, Match } from "@shared/schema";

export interface ExtractedPattern {
  factorType: "defense" | "offense" | "injuries" | "rest" | "home" | "h2h" | "form" | "player_attribution";
  adjustment: number; // -0.1 to +0.1 (e.g., 0.05 = +5% weight increase)
  pattern: string; // The extracted pattern description
  teamId?: string; // If team-specific
  league?: string; // If league-wide
}

/**
 * Pattern keywords for each factor type
 */
const FACTOR_KEYWORDS = {
  defense: [
    'defensive', 'defense', 'defensively', 'defending', 
    'compact', 'organized defense', 'resilience', 'resistant',
    'conceded', 'clean sheet', 'shutout'
  ],
  offense: [
    'offensive', 'offense', 'attack', 'attacking', 'scoring',
    'firepower', 'clinical', 'finishing', 'goals', 'points',
    'possession', 'dominated'
  ],
  injuries: [
    'injury', 'injuries', 'injured', 'absence', 'missing',
    'depleted', 'roster', 'lineup', 'unavailable', 'out',
    'health', 'healthy'
  ],
  rest: [
    'rest', 'fatigue', 'tired', 'exhausted', 'fresh',
    'back-to-back', 'schedule', 'days off', 'recovery'
  ],
  home: [
    'home court', 'home field', 'home advantage', 'road',
    'away', 'traveling', 'venue', 'home crowd'
  ],
  h2h: [
    'head-to-head', 'h2h', 'history', 'past matchups',
    'previous games', 'historical', 'rivalry'
  ],
  form: [
    'form', 'momentum', 'streak', 'recent results',
    'recent performance', 'run of form', 'struggling'
  ]
};

/**
 * Underestimation keywords (should increase weight)
 */
const UNDERESTIMATION_KEYWORDS = [
  'underestimated', 'underweighted', 'overlooked', 'missed',
  'failed to account', 'didn\'t consider', 'ignored',
  'should have weighted', 'neglected', 'underrated'
];

/**
 * Overestimation keywords (should decrease weight)
 */
const OVERESTIMATION_KEYWORDS = [
  'overestimated', 'overweighted', 'overvalued', 'overstated',
  'too much weight', 'exaggerated', 'overrated', 'inflated'
];

/**
 * Extract learning patterns from post-mortem analysis
 */
export function extractPatternsFromPostMortem(
  postMortemText: string,
  match: Match,
  homeTeam: Team,
  awayTeam: Team,
  machinePick: "HOME" | "AWAY" | "DRAW",
  actualWinner: "HOME" | "AWAY" | "DRAW"
): ExtractedPattern[] {
  const patterns: ExtractedPattern[] = [];
  const lowerText = postMortemText.toLowerCase();

  // Determine which team the Machine predicted incorrectly
  const predictedTeam = machinePick === "HOME" ? homeTeam : machinePick === "AWAY" ? awayTeam : null;
  const winningTeam = actualWinner === "HOME" ? homeTeam : actualWinner === "AWAY" ? awayTeam : null;

  // Check each factor type
  for (const [factorType, keywords] of Object.entries(FACTOR_KEYWORDS)) {
    // Check if this factor is mentioned in the post-mortem
    const factorMentioned = keywords.some(keyword => lowerText.includes(keyword));
    
    if (!factorMentioned) continue;

    // Determine if factor was underestimated or overestimated
    const underestimated = UNDERESTIMATION_KEYWORDS.some(keyword => lowerText.includes(keyword));
    const overestimated = OVERESTIMATION_KEYWORDS.some(keyword => lowerText.includes(keyword));

    if (!underestimated && !overestimated) {
      // Factor mentioned but no clear signal about weighting - look for context
      // Check if factor is in same sentence as "reason", "because", "due to", "caused"
      const sentences = postMortemText.split(/[.!?]+/);
      const relevantSentences = sentences.filter(s => {
        const lower = s.toLowerCase();
        return keywords.some(k => lower.includes(k)) && 
               (lower.includes('reason') || lower.includes('because') || 
                lower.includes('due to') || lower.includes('caused'));
      });

      if (relevantSentences.length > 0) {
        // This factor was a key reason for the wrong prediction
        // If Machine predicted team X but team Y won, and this factor is mentioned,
        // it means we underestimated this factor for team Y
        const adjustment = 0.03; // Modest +3% increase
        
        patterns.push({
          factorType: factorType as ExtractedPattern['factorType'],
          adjustment,
          pattern: `${factorType} was a critical factor in actual outcome: ${relevantSentences[0].trim()}`,
          teamId: winningTeam?.id,
          league: match.league,
        });
      }
      continue;
    }

    // Calculate adjustment based on underestimation/overestimation
    let adjustment = 0;
    let patternText = '';

    if (underestimated) {
      // Increase weight for this factor
      adjustment = 0.05; // +5% weight increase
      patternText = `Underestimated ${factorType}: `;
      
      // Extract relevant sentence for context
      const sentences = postMortemText.split(/[.!?]+/);
      const relevantSentence = sentences.find(s => {
        const lower = s.toLowerCase();
        return keywords.some(k => lower.includes(k)) && 
               UNDERESTIMATION_KEYWORDS.some(uk => lower.includes(uk));
      });
      
      if (relevantSentence) {
        patternText += relevantSentence.trim();
      } else {
        patternText += `Factor needs more weight in analysis`;
      }

      // Team-specific or league-wide?
      // If winning team is mentioned in context, make it team-specific
      const teamSpecific = winningTeam && lowerText.includes(winningTeam.name.toLowerCase());
      
      patterns.push({
        factorType: factorType as ExtractedPattern['factorType'],
        adjustment,
        pattern: patternText,
        teamId: teamSpecific ? winningTeam.id : undefined,
        league: teamSpecific ? undefined : match.league,
      });
    }

    if (overestimated) {
      // Decrease weight for this factor
      adjustment = -0.05; // -5% weight decrease
      patternText = `Overestimated ${factorType}: `;
      
      const sentences = postMortemText.split(/[.!?]+/);
      const relevantSentence = sentences.find(s => {
        const lower = s.toLowerCase();
        return keywords.some(k => lower.includes(k)) && 
               OVERESTIMATION_KEYWORDS.some(ok => lower.includes(ok));
      });
      
      if (relevantSentence) {
        patternText += relevantSentence.trim();
      } else {
        patternText += `Factor was given too much weight`;
      }

      const teamSpecific = predictedTeam && lowerText.includes(predictedTeam.name.toLowerCase());
      
      patterns.push({
        factorType: factorType as ExtractedPattern['factorType'],
        adjustment,
        pattern: patternText,
        teamId: teamSpecific ? predictedTeam.id : undefined,
        league: teamSpecific ? undefined : match.league,
      });
    }
  }

  return patterns;
}
