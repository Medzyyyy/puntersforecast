// Longer profane words that are safe to check as substrings
const profaneSubstrings = [
  'fuck',
  'shit',
  'bitch',
  'bastard',
  'cunt',
  'nigger',
  'nigga',
  'retard',
  'whore',
  'nazi',
  'hitler',
  'suicide',
];

// Shorter words that need word-boundary matching to avoid false positives
const profaneWords = [
  'damn',
  'dick',
  'cock',
  'piss',
  'slut',
  'fag',
  'crap',
  'prick',
  'pussy',
  'tits',
  'boobs',
  'porn',
  'sex',
  'rape',
  'kill',
  'die',
  'kys',
];

// Words that commonly appear as suffixes in compound curse words
const profaneSuffixes = [
  'ass', // catches: badass, jackass, dumbass, etc.
];

// Legitimate words to whitelist (contain profane substrings but are acceptable)
const whitelist = [
  'passion',
  'classic',
  'pass',
  'class',
  'bass',
  'glass',
  'assassin',
  'assembly',
  'assess',
  'assist',
  'compass',
];

export function containsProfanity(text: string): boolean {
  const lowerText = text.toLowerCase();
  
  // Check for profane substrings (safe to check anywhere)
  for (const word of profaneSubstrings) {
    if (lowerText.includes(word)) {
      return true;
    }
  }
  
  // Check for profane words with word boundaries
  for (const word of profaneWords) {
    const regex = new RegExp(`\\b${word}\\b`, 'i');
    if (regex.test(lowerText)) {
      return true;
    }
  }
  
  // Check for profane suffixes - but allow whitelisted words
  for (const suffix of profaneSuffixes) {
    if (lowerText.endsWith(suffix)) {
      // Check if this is an exact match to a whitelisted word
      const isWhitelisted = whitelist.some(word => lowerText === word.toLowerCase());
      
      if (!isWhitelisted) {
        return true;
      }
    }
  }
  
  return false;
}

export function isProfaneUsername(username: string): boolean {
  return containsProfanity(username);
}
