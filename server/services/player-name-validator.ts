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

export type ViolationKind =
  | "unknown"
  | "wrong_team"
  | "named_but_dnp"
  | "vague_placeholder";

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

/**
 * Single-token capitalised word that COULD be a surname-only player reference.
 * Examples: "Embiid", "Curry", "Doncic", "O'Neal", "Towns".
 * Filtered downstream against stopwords + team words + verb context.
 */
const SURNAME_TOKEN_PATTERN = /\b([A-Z][a-zA-ZÀ-ÿ'’\-]{2,})\b/g;

/**
 * Verbs / state words that strongly indicate the preceding capitalised token
 * is a player reference (not a city, brand, or month). When one of these
 * appears within ~25 chars after a surname-shaped token, we treat the token
 * as a real player mention and require it to be in the verified pool.
 */
const PLAYER_CONTEXT_AFTER_RE = new RegExp(
  // NOTE: every segment must use String.raw — plain template literals
  // mangle `\b` (becomes backspace) and silently break the word boundary.
  String.raw`^\s*(` +
  // shooting / scoring / passing
  String.raw`scored|scores|scoring|averages?|averaged|leads|led|leading|drained|drilled|sank|fired|dropped|dropping|notched|tallied|posted|recorded|finished|knocked|made|netted|netting|hit|homered|struck|threw|pitched|saved|saves|blocking|blocked|blocks|denied|stopped|allowed|conceded|created|forced|stole|dominated|controlled|carried|caught|received|intercepted|fumbled|kicked|headed|tapped|curled|parried|grabbed|dished|rushed|rushing|passing|sets?|set up|put up|hit for` +
  // health / availability — leading word of the next phrase
  String.raw`|is\s+(?:out|active|inactive|questionable|doubtful|expected|listed|set|likely|unlikely|day-to-day|sidelined|cleared|back|playing|starting|ruled|listed)|was\s+(?:out|injured|sidelined|listed|ruled|cleared|back|absent)|missed|injured|sidelined|started|sat|absent|returned|came\s+off|will\s+(?:play|miss|start)|won['’]t\s+(?:play|start)` +
  String.raw`)\b`,
  "i",
);

/**
 * Possessive followed by a stat-shaped word. e.g. "Curry's 28 PPG",
 * "Embiid's defensive rebounding", "Mahomes's 350 yards".
 */
const PLAYER_POSSESSIVE_AFTER_RE = /^['’]s\s+(?:\d+|defensive|offensive|scoring|shooting|passing|rushing|receiving|rebounding|playmaking|paint|three-point|3-point|perimeter|interior|elite|hot|cold|recent|career|season|game|matchup|injury|absence|return|status|availability|presence|impact|role|minutes|usage|efficiency|ability|range|touch|stroke|handle|burst|speed|height|reach|finish|finishing|blocking|defence|defense)/i;

/**
 * Vague-player-placeholder detection.
 *
 * Phrases like "their lead scorer is averaging 12.6 rebounds" or
 * "a key starter is limited due to his injury" are NOT real player references
 * — they're hallucinations the model generates to claim a stat without
 * naming a player (so they bypass name-based validation). Stripping them is
 * essential because they read as confident analysis but are completely
 * unverifiable.
 *
 * The phrase regex matches placeholder noun phrases. We then require it to
 * appear in a SUBJECT position (followed by a verb / possessive / state
 * marker) so generic team-context language ("missing key players from their
 * lineup", "key player availability") is not flagged.
 */
const VAGUE_PLACEHOLDER_PHRASE_RE = new RegExp(
  String.raw`\b(?:their|a|an|the|the\s+team['’]s|opposing\s+team['’]s|opponent['’]s|opposition['’]s)\s+` +
  String.raw`(?:lead|leading|key|star|starting|ace|top|main|primary|best|number\s+one|no\.?\s*1|all-?star|standout|premier|main\s+man)\s+` +
  String.raw`(?:scorer|player|starter|forward|guard|center|centre|point\s+guard|shooting\s+guard|small\s+forward|power\s+forward|big\s+man|pitcher|qb|quarterback|running\s+back|wide\s+receiver|wr|cornerback|cb|striker|defender|midfielder|hitter|batter|skater|goalie|goaltender|winger?|wing|shooter|reliever|closer|catcher|fielder|playmaker|finisher|rebounder|defender|attacker|forward)\b`,
  "i",
);

/**
 * Words that, when they immediately follow a vague-placeholder phrase, mark
 * the phrase as a fabricated player-stat subject. Keep this list narrow to
 * avoid flagging generic noun-phrase usages.
 */
const PLACEHOLDER_SUBJECT_AFTER_RE = new RegExp(
  String.raw`^['’]s\b|` + // possessive: "their lead scorer's scoring prowess"
  String.raw`^\s*\(\s*(?:day-to-day|out|in|active|inactive|questionable|doubtful|probable|game-?time|gtd|ir|injured|sidelined|ruled\s+out|tbd|10-day-il|15-day-il|60-day-il|paternity|bereavement|suspended|personal)\b|` + // injury-list parenthetical: "a key starter (Day-To-Day)"
  String.raw`^\s+(?:is|was|has|had|will|won['’]t|can|could|should|may|might|needs?|must|does|did|gets?|got|seems?|appears?|looks?|remains?|stays?|continues?|tends?|figures?|expects?|projects?|profiles?|grades?|stands?|ranks?|leads?|led|leading|averag(?:e|es|ed|ing)|score[ds]?|scoring|put|posted|posts|recorded|records|records|notched|tallies|tallied|shoots?|shot|shooting|drained|drilled|dropped|drops?|hits?|hit\b|netted|nets|missed|misses|sat|sits|started|starts|returned|returns|came\s+off|playing|played|plays|finished|finishes|finishing|carries|carried|threw|throws|rushed|rushing|caught|catches|grabbed|grabs?|dished|blocks?|blocked|saves?|saved|denied|denies|stopped|stops?|allowed|allows?|conceded|stole|steals?|forced|forces?|created|creates?|dominated|dominates?|controlled|controls?|provides?|provided|brings?|brought|adds?|added|gives?|gave|takes?|took|carried|delivers?|delivered|out\b|in\b|due\b|expected|listed|likely|unlikely|cleared|sidelined|injured|questionable|doubtful|day-to-day|active|inactive|ruled|set\b|primed)`,
  "i",
);

export function detectVaguePlayerPlaceholders(text: string): PlayerViolation[] {
  if (!text) return [];
  const out: PlayerViolation[] = [];
  const seen = new Set<string>();
  for (const rawLine of text.split(/\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    // Skip metric-style bullet rows.
    if (/^[-•*]\s+[^:\n]{1,80}:\s+\S/.test(trimmed)) continue;
    // NOTE: We deliberately do NOT skip VERDICT lines here. The VERDICT is
    // the single most-prominent piece of analysis the user reads, and is
    // also the place the LLM most often dropped a "their lead scorer's
    // 26.7 PPG" claim. Scanning it is mandatory.

    let m: RegExpExecArray | null;
    const re = new RegExp(VAGUE_PLACEHOLDER_PHRASE_RE.source, "ig");
    while ((m = re.exec(rawLine)) !== null) {
      const phrase = m[0];
      const after = rawLine.slice(m.index + phrase.length, m.index + phrase.length + 60);
      if (!PLACEHOLDER_SUBJECT_AFTER_RE.test(after)) continue;
      const key = phrase.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        playerName: phrase,
        kind: "vague_placeholder",
        note: "Vague player placeholder phrase used as a stat subject; cannot be verified against the roster.",
      });
    }
  }
  return out;
}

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
/**
 * Pull every occurrence of a (case-insensitive) literal name out of the text,
 * returning the surrounding sentence for each occurrence. Sentence boundary
 * is the nearest `.` or newline on either side. Used by wrong-team detection
 * so a name that's correct on first mention but wrong-team-attributed on a
 * later mention is still caught.
 */
function findOccurrencesWithSentences(text: string, literal: string): string[] {
  if (!literal) return [];
  const lower = text.toLowerCase();
  const lit = literal.toLowerCase();
  const sentences: string[] = [];
  let from = 0;
  while (true) {
    const idx = lower.indexOf(lit, from);
    if (idx < 0) break;
    const sentenceStart = Math.max(
      text.lastIndexOf(".", idx) + 1,
      text.lastIndexOf("\n", idx) + 1,
      0,
    );
    const dot = text.indexOf(".", idx);
    const nl = text.indexOf("\n", idx);
    const candidates = [dot, nl].filter((n) => n >= 0);
    const sentenceEnd = candidates.length > 0 ? Math.min(...candidates) : text.length;
    sentences.push(text.slice(sentenceStart, sentenceEnd));
    from = idx + lit.length;
  }
  return sentences;
}

/**
 * Surname-only second pass. Scans single capitalised tokens that look like
 * surnames, in narrative lines only (skips bullet/metric rows). A token is
 * flagged as a violation only when:
 *   1. it is NOT in the verified pool's surname set, AND
 *   2. it is NOT a stopword, team token, or month/day token, AND
 *   3. it appears in a player-action context (followed by a stat verb,
 *      health-state phrase, or possessive-stat pattern within ~30 chars).
 *
 * The context check is what stops false positives like "Boston" / "Friday".
 */
function extractSurnameOnlyMentions(
  text: string,
  poolSurnames: Set<string>,
  fullNamesAlreadyCaught: Set<string>,
  dynamicStop: Set<string>,
): string[] {
  if (!text) return [];
  const out = new Set<string>();
  for (const rawLine of text.split(/\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^[-•*]\s+[^:\n]{1,80}:\s+\S/.test(trimmed)) continue;

    let m: RegExpExecArray | null;
    SURNAME_TOKEN_PATTERN.lastIndex = 0;
    while ((m = SURNAME_TOKEN_PATTERN.exec(rawLine)) !== null) {
      const token = m[1].trim();
      if (!token) continue;
      if (STOPWORDS.has(token)) continue;
      const norm = normalise(token);
      if (!norm || norm.length < 4) continue;
      if (dynamicStop.has(norm)) continue;
      // Skip if this token already appears as part of a full-name candidate
      // we caught (and validated) in pass 1 — avoids double-flagging the
      // surname half of a "Joel Embiid" mention.
      let inFull = false;
      for (const full of fullNamesAlreadyCaught) {
        if (full.includes(" " + norm) || full.startsWith(norm + " ")) {
          inFull = true;
          break;
        }
      }
      if (inFull) continue;
      // Pool surnames are allowed even surname-only; a "Curry" in narrative
      // when "Stephen Curry" is in the pool is fine.
      if (poolSurnames.has(norm)) continue;
      // Player-action context check: examine the next ~30 chars.
      const after = rawLine.slice(m.index + token.length, m.index + token.length + 40);
      const isPlayerContext = PLAYER_CONTEXT_AFTER_RE.test(after) || PLAYER_POSSESSIVE_AFTER_RE.test(after);
      if (!isPlayerContext) continue;
      out.add(token);
    }
  }
  return Array.from(out);
}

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

  // Track which full-name candidates we processed so the surname-only pass
  // doesn't re-flag the surname half of a known full name.
  const fullNameKeysSeen = new Set<string>();

  for (const candidate of candidates) {
    const key = normalise(candidate);
    if (seen.has(key)) continue;
    seen.add(key);
    fullNameKeysSeen.add(key);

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

    // Wrong-team: name is known. Check EVERY occurrence's surrounding
    // sentence for an explicit reference to the OTHER team. Previously this
    // only checked the first occurrence (via indexOf), which let a later
    // wrong-team mention slip through silently. Now any single bad mention
    // is enough to flag the candidate.
    const attributedTeam = hit.teamName;
    const otherTeam =
      attributedTeam === homeTeamName ? awayTeamName :
      attributedTeam === awayTeamName ? homeTeamName : null;
    if (!otherTeam) continue;

    const otherLastWord = otherTeam.split(/\s+/).pop() ?? otherTeam;
    const ownLastWord = attributedTeam.split(/\s+/).pop() ?? attributedTeam;
    const sentences = findOccurrencesWithSentences(text, candidate);
    let wrongTeamHit = false;
    for (const sentence of sentences) {
      const lower = sentence.toLowerCase();
      const mentionsOther = lower.includes(otherLastWord.toLowerCase());
      const mentionsOwn = lower.includes(ownLastWord.toLowerCase());
      if (mentionsOther && !mentionsOwn) {
        wrongTeamHit = true;
        break;
      }
    }
    if (wrongTeamHit) {
      violations.push({
        playerName: candidate,
        kind: "wrong_team",
        note: `Attributed to ${otherTeam} in the analysis but actually plays for ${attributedTeam}.`,
      });
    }
  }

  // SURNAME-ONLY SECOND PASS. The 2-token NAME_PATTERN can't catch
  // "Embiid scored 30" or "Curry's 28 PPG" — single-token references
  // bypass the full-name regex. Run a focused second pass that only flags
  // un-pooled surnames in player-action context. Pool surnames are allowed.
  const poolSurnames = new Set<string>();
  for (const kp of known.values()) {
    const tokens = normalise(kp.name).split(" ").filter(Boolean);
    if (tokens.length === 0) continue;
    const last = tokens[tokens.length - 1];
    if (last.length >= 3) poolSurnames.add(last);
  }
  const surnameViolations = extractSurnameOnlyMentions(
    text,
    poolSurnames,
    fullNameKeysSeen,
    dynamicStop,
  );
  for (const surname of surnameViolations) {
    violations.push({
      playerName: surname,
      kind: "unknown",
      note: "Surname-only reference; the surname does not match any player in the verified pool.",
    });
  }

  // VAGUE-PLACEHOLDER PASS. Catches the model's escape hatch: instead of
  // naming a player it can't verify, it writes "their lead scorer is
  // averaging 12.6 rebounds" — fabricated stats with a masked subject.
  // We strip these the same way as un-pooled names.
  for (const v of detectVaguePlayerPlaceholders(text)) {
    violations.push(v);
  }

  return violations;
}

/**
 * Remove unverifiable player references from the analysis text.
 *
 * Strategy (in order):
 * 1. Drop entire sentences containing offending names. This is the cleanest
 *    fix because substituting "a key player" leaves dangling pronouns
 *    ("his injury", "limited") that produce horoscope-style filler like
 *    "if a key starter is limited due to his injury".
 * 2. Preserve the VERDICT line — it carries the prediction and structural
 *    framing the rest of the pipeline expects. If it contains an offending
 *    name, fall back to surgical name substitution + a downstream pronoun
 *    cleanup so the verdict still reads cleanly.
 * 3. If sentence-dropping would remove >60% of body text, fall back to the
 *    legacy substitute behavior so we never ship near-empty analysis.
 */
const STOCK_VERDICT_LINE =
  "VERDICT: Pick is supported by the team-level analytics, projected score, and confidence below; player-specific narrative could not be verified against the live roster and was withheld.";

/**
 * After stripping placeholder sentences, some sections are left with their
 * header but no content (e.g. a bare "The Edge:" line followed by nothing).
 * That looks broken in the UI. For known section headers, fill the empty
 * body with a brief honest stock line that explains why nothing is there
 * and points the user at the team-level signal that IS verified.
 *
 * A header is considered "empty" when the next non-blank line is either
 * another section header, a structural line (Projected Score / Confidence /
 * Key Metrics bullet), or end-of-text — i.e. nothing narrative-shaped
 * survived the strip.
 */
const SECTION_HEADER_PATTERNS: Array<{
  re: RegExp;
  filler: string;
}> = [
  {
    re: /^[^A-Za-z0-9]*The\s+Edge\s*:?\s*$/i,
    filler:
      "The pick is driven by team-level analytics — see Key Metrics and the Projected Score above for the underlying signal. Player-specific edges could not be verified against the live roster.",
  },
  {
    re: /^[^A-Za-z0-9]*X[-\s]?Factor\s*:?\s*$/i,
    filler:
      "No verifiable individual X-factor was identified for this match. The supporting signal is in the team-level metrics above.",
  },
  {
    re: /^[^A-Za-z0-9]*Key\s+Factors?\s*:?\s*$/i,
    filler:
      "Key factors are summarised in the metrics above. Player-specific factors could not be verified against the live roster.",
  },
  {
    re: /^[^A-Za-z0-9]*Injuries\s*:?\s*$/i,
    filler:
      "No verified roster impact information could be confirmed for this match.",
  },
  {
    re: /^[^A-Za-z0-9]*Rationale\s*:?\s*$/i,
    filler:
      "Rationale rests on the team-level metrics, projected score, and confidence shown above. Player-specific narrative could not be verified.",
  },
];

const ANY_SECTION_HEADER_RE = new RegExp(
  SECTION_HEADER_PATTERNS.map((p) => `(?:${p.re.source})`).join("|"),
  "i",
);

function fillEmptySections(text: string): string {
  if (!text) return text;
  const lines = text.split(/\n/);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    out.push(line);
    const trimmed = line.trim();
    if (!trimmed) continue;
    const matched = SECTION_HEADER_PATTERNS.find((p) => p.re.test(trimmed));
    if (!matched) continue;

    // Look ahead for the next non-blank line. If it's another section
    // header (Projected Score:, Confidence:, etc) or end of text, the
    // current section's body is empty — fill it.
    let j = i + 1;
    while (j < lines.length && lines[j].trim().length === 0) j++;
    const nextTrimmed = j < lines.length ? lines[j].trim() : "";
    const nextIsSectionHeader =
      nextTrimmed.length === 0 ||
      ANY_SECTION_HEADER_RE.test(nextTrimmed) ||
      /^[^A-Za-z0-9]*(?:Projected\s+Score|Confidence|Pick\s+Confidence)\s*:/i.test(nextTrimmed);
    if (nextIsSectionHeader) {
      out.push(matched.filler);
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function stripViolations(text: string, violations: PlayerViolation[]): string {
  if (violations.length === 0) return text;

  const escapedNames = violations.map((v) =>
    v.playerName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  const anyNameRe = new RegExp(
    `(^|\\W)(${escapedNames.join("|")})(?=$|\\W)`,
    "i",
  );

  // Split into lines to keep VERDICT / structural sections intact, then
  // split each prose line into sentences for surgical removal.
  const lines = text.split(/\n/);
  const cleanedLines: string[] = [];
  let totalSentences = 0;
  let droppedSentences = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      cleanedLines.push(line);
      continue;
    }

    // VERDICT line: if it contains an offending name OR a vague-placeholder
    // phrase, replace with a stock generic VERDICT — substituting "a key
    // player" (the old behavior) just re-introduces a placeholder phrase
    // the detector itself flags, defeating the whole pipeline.
    if (/^\s*VERDICT\s*:/i.test(trimmed)) {
      const hasOffendingName = anyNameRe.test(trimmed);
      const hasPlaceholder =
        detectVaguePlayerPlaceholders(trimmed).length > 0;
      if (hasOffendingName || hasPlaceholder) {
        droppedSentences += 1;
        totalSentences += 1;
        cleanedLines.push(STOCK_VERDICT_LINE);
      } else {
        totalSentences += 1;
        cleanedLines.push(line);
      }
      continue;
    }

    // For prose lines, split into sentences and drop any sentence that
    // mentions an offending name. Sentence boundary = `.` `!` `?` followed
    // by whitespace or end-of-string.
    const sentences = line.split(/(?<=[.!?])\s+/);
    const kept: string[] = [];
    for (const sent of sentences) {
      totalSentences += 1;
      if (anyNameRe.test(sent)) {
        droppedSentences += 1;
        continue;
      }
      kept.push(sent);
    }
    cleanedLines.push(kept.join(" "));
  }

  let cleaned = cleanedLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();

  // Safety net: if we'd be dropping the majority of the analysis, the
  // original was almost entirely player-driven prose. In that case
  // substituting "a key player" everywhere produces horoscope filler
  // ("if a key starter is limited due to his injury") — worse than honest
  // silence. Replace the body with an explicit, short fallback while
  // preserving any VERDICT line the original carried.
  const dropRatio =
    totalSentences > 0 ? droppedSentences / totalSentences : 0;
  if (dropRatio > 0.6 || cleaned.length < text.length * 0.3) {
    // Preserve the original VERDICT line ONLY if it itself is clean — if it
    // contains an offending name or vague placeholder, fall back to the
    // stock VERDICT so we don't leak the bad text via the safety net.
    const rawVerdict = (text.match(/^\s*VERDICT\s*:[^\n]+/im)?.[0] ?? "").trim();
    const verdictClean =
      rawVerdict.length > 0 &&
      !anyNameRe.test(rawVerdict) &&
      detectVaguePlayerPlaceholders(rawVerdict).length === 0;
    const verdictLine = verdictClean ? rawVerdict : STOCK_VERDICT_LINE;
    const fallbackBody =
      "Player-specific narrative for this match could not be verified against the live roster, so it has been withheld. The pick above is supported by the team-level analytics, projected score, and confidence — see those for the underlying signal.";
    cleaned = `${verdictLine}\n\n${fallbackBody}`;
  }

  // Fill any section headers (Injuries / The Edge / X-Factor / etc.) whose
  // body got fully stripped, so the UI shows a brief honest line instead
  // of a dangling header followed by whitespace.
  cleaned = fillEmptySections(cleaned);

  return cleaned;
}
