import OpenAI from "openai";
import { storage } from "./storage";
import { isProfaneUsername } from "./profanity-filter";

const groq = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: "https://api.groq.com/openai/v1",
});

export async function generateUniqueUsername(): Promise<string> {
  const maxAttempts = 10;
  
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const completion = await groq.chat.completions.create({
        model: "llama-3.1-8b-instant",
        messages: [
          {
            role: "system",
            content: `You are a creative username generator for a sports prediction platform called PuntersForecast. Generate ONE unique, catchy username that:
- Is 6-15 characters long
- Combines sports/prediction themes with creative elements
- Is memorable and cool
- Examples: SportsOracle, PredictorPro, OddsWhisperer, ProphetPunter, VisionaryBet
- NO numbers, NO special characters, just letters
- MUST be family-friendly and appropriate (NO profanity, offensive, or inappropriate content)
- Return ONLY the username, nothing else`
          },
          {
            role: "user",
            content: "Generate a unique sports prediction username"
          }
        ],
        temperature: 1.5, // High temperature for maximum randomness
        max_tokens: 20,
      });

      const username = completion.choices[0]?.message?.content?.trim();
      
      if (!username) {
        console.error("[USERNAME] Groq returned empty username");
        continue;
      }

      // Clean the username (remove any unwanted characters)
      const cleanUsername = username.replace(/[^a-zA-Z]/g, '');
      
      if (cleanUsername.length < 6 || cleanUsername.length > 15) {
        console.log(`[USERNAME] Generated username "${cleanUsername}" invalid length, retrying...`);
        continue;
      }

      // Check for profanity
      if (isProfaneUsername(cleanUsername)) {
        console.log(`[USERNAME] Generated username "${cleanUsername}" contains profanity, retrying...`);
        continue;
      }

      // Check if username already exists
      const existingUser = await storage.getUserByUsername(cleanUsername);
      
      if (!existingUser) {
        console.log(`[USERNAME] Generated unique username: ${cleanUsername}`);
        return cleanUsername;
      }
      
      console.log(`[USERNAME] Duplicate username "${cleanUsername}" (attempt ${attempt}/${maxAttempts}), generating new one...`);
    } catch (error) {
      console.error(`[USERNAME] Error on attempt ${attempt}:`, error);
    }
  }
  
  // Fallback: generate random username with timestamp
  const fallbackUsername = `Punter${Date.now().toString().slice(-8)}`;
  console.log(`[USERNAME] Max attempts reached, using fallback: ${fallbackUsername}`);
  return fallbackUsername;
}
