/**
 * Player-name validator
 *
 * Hard server-side backstop behind the Stage A prompt guardrails.
 * After the LLM returns its analysis text, we scan it for capitalised
 * full-name patterns and verify each one against the same roster + injury
 * data that was passed into the prompt.
 *
 * Goal: never introduce false positives. We only flag a candidate when
 *  - it clearly looks like a person's name (Capital First Last, plus optional
 *    suffix or middle initial), and
 *  - it does not appear in the union of (home roster + away roster + injuries
 *    + box-score players, when known).
 *
 * Wrong-team detection: if a name IS known on team A but the surrounding
 * sentence attributes it to team B, we flag a `wrong_team` violation.
 */

import type { InjuryReport } from "./espn-injuries";

export type ViolationKind = "unknown" | "wrong_team" | "named_but_dnp";

export interface PlayerViolation {
  playerName: string;
  kind: ViolationKind;
  note?: string;
}

export interface KnownPlayer {
  /** Canonical display name (e.g. "Stephen Curry"). */
  name: string;
  /** Stable id of the team that owns this player (or "league" for unknown). */
  teamId: string;
  /** Display name of the team that owns this player. */
  teamName: string;
}

/**
 * Tokens that look like capitalised names but never are. Keeps the validator
 * from false-positiving on common headers, sport jargon, and team words.
 */
const STOPWORDS = new Set<string>([
  // Section headers / formatting tokens we know appear in our prompts
  "VERDICT",
  "X-Factor",
  "X",
  "Factor",
  "Projected",
  "Score",
  "Block",
  "Analysis",
  "Rationale",
  "Key",
  "Players",
  "Player",
  "Pre-Match",
  "PRE-MATCH",
  "ATTRIBUTION",
  "ISSUES",
  "Match",
  "Game",
  "Final",
  "Half",
  "Quarter",
  "Period",
  "Inning",
  // Days / months
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
  // League / sport tokens
  "NBA", "NFL", "MLB", "NHL", "EPL", "AFL", "MLS",
  "League", "Conference", "Division", "Eastern", "Western",
  "Premier", "American", "National",
  // Common sports verbs / nouns that get capitalised at sentence start
  "The", "Their", "This", "That", "These", "Those", "He", "She",
  "His", "Her", "They", "Them",
  // Section/metric labels that appear in our prediction prompts and
  // would otherwise be flagged as fake players
  "Edge", "Read", "Outlook", "Verdict", "Pick", "Rating", "Form",
  "Metric", "Metrics", "Comparison", "Breakdown", "Summary",
  "Home", "Away", "Field", "Court", "Pitch", "Advantage", "Disadvantage",
  "Pace", "Offense", "Defense", "Offensive", "Defensive", "Efficiency",
  "Streak", "Run", "Record", "Stats", "Statistic", "Statistics",
  "Hot", "Cold", "Trend", "Trends", "Spread", "Total", "Over", "Under",
  "Prop", "Tip", "Signal", "Signals", "Edge:", "Read:",
  "Lineup", "Bench", "Starting", "Reserve", "Roster",
]);

/**
 * Some sport prose capitalises adjectives at the start of a sentence.
 * Strip leading sentence-start words (already filtered as STOPWORDS)
 * but also recognise that single-word capitalised tokens are NEVER a
 * full player name anyway — we only flag two-word matches.
 */

function normalise(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 .'-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Best-effort split of a roster string formatted by getTeamTopPlayers* helpers.
 * Lines look like: "- Guard: Stephen Curry (#30)" or
 *                  "- Forward: LeBron James (#23)" or
 *                  "- Pitcher: Justin Verlander"
 * For sports without explicit positions we fall back to "any line containing a
 * dash followed by a Capital First Last pattern".
 */
function extractRosterNames(rosterText: string | undefined | null): string[] {
  if (!rosterText) return [];
  if (/roster data unavailable/i.test(rosterText)) return [];
  const out: string[] = [];
  // Roster strings come in two real-world shapes:
  //   A) Newline-separated lines like "- Forward: LeBron James (#23)"
  //   B) Single-line, comma-separated entries like
  //      "Stephen Curry (G) #30, Klay Thompson (G) #11, Draymond Green (F) #23"
  // Split on newline, comma, pipe, and semicolon so both shapes work.
  const segments = rosterText.split(/[\n,;|]+/);
  for (const rawSeg of segments) {
    const seg = rawSeg.trim();
    if (!seg) continue;
    // Pattern A: "- Position: First Last (...)"
    const m1 = seg.match(
      /-\s*[A-Za-z][A-Za-z /-]*:\s+([A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+){1,3})/,
    );
    if (m1 && m1[1]) {
      out.push(m1[1].trim());
      continue;
    }
    // Pattern B: leading optional "- " then "First Last" (followed by anything).
    const m2 = seg.match(
      /^(?:-\s*)?([A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+){1,3})/,
    );
    if (m2 && m2[1]) {
      out.push(m2[1].trim());
    }
  }
  return out;
}

export interface BuildKnownSetInput {
  homeTeamId: string;
  homeTeamName: string;
  awayTeamId: string;
  awayTeamName: string;
  homeRoster: string | null | undefined;
  awayRoster: string | null | undefined;
  injuries: InjuryReport[];
  /** Optional: actual box-score names from playerGameStats (post-mortem only). */
  boxScoreHome?: { teamId: string; playerName: string }[];
  boxScoreAway?: { teamId: string; playerName: string }[];
}

/**
 * Build a Map of normalised name -> KnownPlayer entry.
 *
 * Same player listed twice (e.g. on roster AND injury list) collapses to one
 * entry. Box-score names override roster entries because they prove the player
 * actually plays for that team THIS game.
 */
export function buildKnownPlayerMap(input: BuildKnownSetInput): Map<string, KnownPlayer> {
  const map = new Map<string, KnownPlayer>();

  const add = (name: string, teamId: string, teamName: string) => {
    const key = normalise(name);
    if (!key || key.length < 4) return;
    if (!map.has(key)) {
      map.set(key, { name, teamId, teamName });
    }
  };

  for (const n of extractRosterNames(input.homeRoster)) {
    add(n, input.homeTeamId, input.homeTeamName);
  }
  for (const n of extractRosterNames(input.awayRoster)) {
    add(n, input.awayTeamId, input.awayTeamName);
  }
  for (const inj of input.injuries) {
    if (!inj.playerName) continue;
    const teamName = inj.teamName ?? "";
    let teamId = "unknown";
    if (teamName === input.homeTeamName) teamId = input.homeTeamId;
    else if (teamName === input.awayTeamName) teamId = input.awayTeamId;
    add(inj.playerName, teamId, teamName || "unknown");
  }
  for (const p of input.boxScoreHome ?? []) {
    add(p.playerName, p.teamId, input.homeTeamName);
  }
  for (const p of input.boxScoreAway ?? []) {
    add(p.playerName, p.teamId, input.awayTeamName);
  }

  return map;
}

/**
 * Match runs of 2–4 capitalised tokens. Allows internal lowercase particles
 * ("de", "van", "del") and apostrophes / hyphens in surnames.
 *
 * Examples that match: "Stephen Curry", "Luka Dončić" (after normalisation),
 *   "Karl-Anthony Towns", "De'Aaron Fox", "Jean-Philippe Mateta",
 *   "Trae Young Jr.".
 *
 * Examples that do NOT match: "The Lakers" (filtered by stopwords),
 *   "Curry" (single token), "VERDICT" (single token).
 */
const NAME_PATTERN = /\b([A-Z][A-Za-z'’.-]+(?:\s+(?:de|van|der|del|da|di|le|la|el)\s+)?(?:\s+[A-Z][A-Za-z'’.-]+){1,3})\b/g;

export function extractCandidateNames(text: string): string[] {
  if (!text) return [];
  const out = new Set<string>();
  // Process line-by-line so we can skip structural metric/key-value rows.
  // Bullet rows like "- Cavaliers ELO Rating: 1499" or "• Pace: 105.2"
  // contain capitalised phrases that look like names (e.g. "Cavaliers ELO
  // Rating") but are actually section labels. Validating them flags real
  // labels as fake players, which the retry then rewrites to "a key player"
  // — turning the analysis into generic AI slop. Narrative prose and
  // injury lines like "Toronto Raptors: Donovan Mitchell (Out), …" are
  // never bulleted, so we keep those for validation.
  for (const rawLine of text.split(/\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    // Skip ONLY metric-style bullets: "- Label: value" / "• Stat: 123".
    // A trailing colon-with-value pattern reliably distinguishes label rows
    // from narrative bullets that may legitimately mention players (e.g.
    // "- Curry exploited the switch on the wing"). Narrative bullets without
    // a colon still get validated so post-mortem analysis can attribute
    // named-but-DNP players correctly.
    if (/^[-•*]\s+[^:\n]{1,80}:\s+\S/.test(trimmed)) continue;
    let m: RegExpExecArray | null;
    NAME_PATTERN.lastIndex = 0;
    while ((m = NAME_PATTERN.exec(rawLine)) !== null) {
      let candidate = m[1].trim();
      // Strip leading possessive tokens like "Lakers'" or "Rockets'" so phrases
      // like "the Lakers' LeBron James" yield the player name "LeBron James"
      // (which matches the roster) instead of the un-lookupable 3-token blob
      // "Lakers' LeBron James" — that mismatch was causing the validator to
      // strip real player names and produce "a key player James" prose.
      while (true) {
        const tokens = candidate.split(/\s+/);
        if (tokens.length < 2) break;
        const first = tokens[0];
        // Possessive: ends with straight or curly apostrophe, optionally
        // followed by an "s" (e.g. "Lakers'", "Rockets'", "James's").
        if (!/['’]s?$/.test(first)) break;
        candidate = tokens.slice(1).join(" ");
      }
      if (!candidate.includes(" ")) continue; // require at least 2 tokens
      const tokens = candidate.split(/\s+/);
      // Skip if every token is a stopword (e.g. "Western Conference")
      if (tokens.every((t) => STOPWORDS.has(t))) continue;
      // Skip pure ALL-CAPS runs (likely headers like "PRE-MATCH ATTRIBUTION ISSUES")
      if (tokens.every((t) => t === t.toUpperCase() && t.length > 1)) continue;
      out.add(candidate);
    }
  }
  return Array.from(out);
}

/**
 * Verify each candidate against the known map. Returns:
 *  - `unknown` when the name isn't on either roster, the injury list, or box score
 *  - `wrong_team` when the name IS known but the surrounding sentence
 *    attributes it to the OTHER team
 *
 * Wrong-team detection is intentionally conservative: we only flag when the
 * sentence explicitly names the opposing team within a small window around
 * the player's name. This avoids false positives from generic narrative.
 */
export function validateNames(
  text: string,
  known: Map<string, KnownPlayer>,
  homeTeamName: string,
  awayTeamName: string,
): PlayerViolation[] {
  if (!text) return [];
  const candidates = extractCandidateNames(text);
  const violations: PlayerViolation[] = [];
  const seen = new Set<string>();

  // Build a per-call dynamic stopword set from the team names, plus common
  // city/league/venue tokens so that "Golden State Warriors", "Los Angeles
  // Lakers", "Western Conference" etc. never get flagged.
  const dynamicStop = new Set<string>();
  for (const teamName of [homeTeamName, awayTeamName]) {
    if (!teamName) continue;
    for (const tok of teamName.split(/\s+/)) {
      const norm = normalise(tok);
      if (norm && norm.length >= 2) dynamicStop.add(norm);
    }
  }

  for (const candidate of candidates) {
    const key = normalise(candidate);
    if (seen.has(key)) continue;
    seen.add(key);

    const hit = known.get(key);
    if (!hit) {
      // Skip if EVERY token in the candidate is a known team-name / city /
      // league word (e.g. "Golden State Warriors", "Western Conference",
      // "Los Angeles"). This is the single biggest false-positive class.
      const candTokens = key.split(" ");
      const everyTokenIsTeamWord = candTokens.every((t) => dynamicStop.has(t));
      if (everyTokenIsTeamWord) continue;

      // Skip if the last token is itself a team-word (handles "Phoenix
      // Suns", "Knicks Garden" etc. that slip past the every-token check
      // when paired with a city word).
      const tokens = candidate.split(/\s+/);
      const lastToken = normalise(tokens[tokens.length - 1]);
      if (lastToken.length < 3) continue;
      if (dynamicStop.has(lastToken)) continue;

      // HARD VERIFICATION: a candidate is a violation unless the FULL
      // normalised name matches a roster/injury/box-score entry exactly.
      // We deliberately do NOT accept surname-only matches here — that
      // permissive fallback let hallucinations like "Mike Johnson" sneak
      // through any time some other Johnson was on either roster.
      violations.push({
        playerName: candidate,
        kind: "unknown",
        note: "Name not present on either team's roster, injury list, or box score.",
      });
      continue;
    }

    // Wrong-team: name is known. Check the sentence around it for an
    // explicit reference to the OTHER team.
    const attributedTeam = hit.teamName;
    const otherTeam =
      attributedTeam === homeTeamName ? awayTeamName :
      attributedTeam === awayTeamName ? homeTeamName : null;
    if (!otherTeam) continue;

    const idx = text.toLowerCase().indexOf(candidate.toLowerCase());
    if (idx < 0) continue;
    const sentenceStart = Math.max(
      text.lastIndexOf(".", idx) + 1,
      text.lastIndexOf("\n", idx) + 1,
      0,
    );
    const sentenceEnd = (() => {
      const nextDot = text.indexOf(".", idx);
      const nextNewline = text.indexOf("\n", idx);
      const candidates = [nextDot, nextNewline].filter((n) => n >= 0);
      return candidates.length > 0 ? Math.min(...candidates) : text.length;
    })();
    const sentence = text.slice(sentenceStart, sentenceEnd);

    const otherLastWord = otherTeam.split(/\s+/).pop() ?? otherTeam;
    const ownLastWord = attributedTeam.split(/\s+/).pop() ?? attributedTeam;
    const mentionsOther = sentence.toLowerCase().includes(otherLastWord.toLowerCase());
    const mentionsOwn = sentence.toLowerCase().includes(ownLastWord.toLowerCase());
    if (mentionsOther && !mentionsOwn) {
      violations.push({
        playerName: candidate,
        kind: "wrong_team",
        note: `Attributed to ${otherTeam} in the analysis but actually plays for ${attributedTeam}.`,
      });
    }
  }

  return violations;
}

/**
 * Replace every violation name in `text` with a generic substitute so the
 * analysis is at least readable when the LLM keeps hallucinating after a retry.
 */
export function stripViolations(text: string, violations: PlayerViolation[]): string {
  let out = text;
  for (const v of violations) {
    // Replace all occurrences with a robust boundary that handles names
    // ending in punctuation (e.g. "Trae Young Jr.") or apostrophes
    // ("De'Aaron Fox"). We require a word-char boundary on the LEFT and
    // either whitespace, punctuation, or end-of-string on the RIGHT —
    // a plain `\b` on the right fails when the name ends with a
    // non-word character like `.`.
    const escaped = v.playerName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(^|\\W)${escaped}(?=$|\\W)`, "g");
    out = out.replace(re, (_match, lead) => `${lead}a key player`);
  }
  return out;
}
