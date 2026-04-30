/**
 * Regression tests for the player-name validator's two known false-positive
 * patterns:
 *
 *   1. Sentence-starter words (If/When/By/The/Their) get concatenated with
 *      the player name that follows, then the validator can't find the blob
 *      in the roster and strips real player content.
 *
 *   2. Wrong-team detection used to flag any sentence that mentioned the
 *      other team without mentioning the own team — including matchup
 *      descriptions like "Brunson must defend the Hawks' guards", which is
 *      NOT wrong-team attribution. That stripped legitimate Brunson lines.
 *
 * These tests exercise extractCandidateNames + checkNames directly with a
 * synthesized known-player map, no LLM or DB required.
 */

import {
  extractCandidateNames,
  validateNames,
  type KnownPlayer,
} from "../player-name-validator";

let pass = 0;
let fail = 0;

function ok(name: string, cond: boolean, detail?: string) {
  if (cond) {
    console.log(`  \u2713 ${name}`);
    pass++;
  } else {
    console.log(`  \u2717 ${name}${detail ? " — " + detail : ""}`);
    fail++;
  }
}

function known(entries: Array<[string, string, string]>): Map<string, KnownPlayer> {
  // entries: [name, teamId, teamName]
  const m = new Map<string, KnownPlayer>();
  for (const [name, teamId, teamName] of entries) {
    const key = name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9 .'-]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    m.set(key, { name, teamId, teamName });
  }
  return m;
}

console.log("Player-name validator regression tests:");

// ---- Bug 1: sentence-starter strip ----
{
  const text = "If Nickeil Alexander-Walker plays heavy minutes, the Knicks bench gets thinner.";
  const cands = extractCandidateNames(text);
  ok(
    "sentence-starter 'If' is stripped from player name candidate",
    cands.includes("Nickeil Alexander-Walker") && !cands.some((c) => c.startsWith("If ")),
    `got: ${JSON.stringify(cands)}`,
  );
}

{
  const text = "When Jayson Tatum gets going, Boston pulls away.";
  const cands = extractCandidateNames(text);
  ok(
    "sentence-starter 'When' is stripped",
    cands.includes("Jayson Tatum") && !cands.some((c) => c.startsWith("When ")),
    `got: ${JSON.stringify(cands)}`,
  );
}

{
  const text = "By Joel Embiid the Sixers' offense flows.";
  const cands = extractCandidateNames(text);
  ok(
    "sentence-starter 'By' is stripped",
    cands.includes("Joel Embiid") && !cands.some((c) => c.startsWith("By ")),
    `got: ${JSON.stringify(cands)}`,
  );
}

{
  const text = "The Lakers' LeBron James controls the floor.";
  const cands = extractCandidateNames(text);
  ok(
    "leading possessive AND determiner both stripped: 'The Lakers' LeBron James' -> 'LeBron James'",
    cands.includes("LeBron James"),
    `got: ${JSON.stringify(cands)}`,
  );
}

{
  // Mid-sentence proper noun must NOT be stripped just because it
  // happens to be in the leading-non-name set if used as a real first
  // name. Our strip is leading-only and case-sensitive — actual first
  // names like "Will Smith" or "May Mendez" should still be captured
  // intact when they appear mid-sentence (so they're not at the
  // candidate's leading position).
  const text = "Jamal Murray scored 30 against Will Barton.";
  const cands = extractCandidateNames(text);
  ok(
    "real player names mid-sentence are preserved (Will Barton not corrupted)",
    cands.includes("Jamal Murray") && cands.includes("Will Barton"),
    `got: ${JSON.stringify(cands)}`,
  );
}

// ---- Bug 2: wrong-team detection requires explicit attribution ----
{
  const text =
    "Jalen Brunson will need to defend the Hawks' guards tonight, and his playmaking is the swing factor.";
  const k = known([
    ["Jalen Brunson", "nyk", "New York Knicks"],
    ["Trae Young", "atl", "Atlanta Hawks"],
  ]);
  const violations = validateNames(text, k, "Atlanta Hawks", "New York Knicks");
  const wrongTeam = violations.filter((v) => v.kind === "wrong_team");
  ok(
    "matchup phrase 'defend the Hawks' guards' does NOT flag Brunson as wrong-team",
    wrongTeam.length === 0,
    `violations: ${JSON.stringify(violations)}`,
  );
}

{
  const text = "The Hawks' Jalen Brunson dropped 30 in transition.";
  const k = known([
    ["Jalen Brunson", "nyk", "New York Knicks"],
  ]);
  const violations = validateNames(text, k, "Atlanta Hawks", "New York Knicks");
  const wrongTeam = violations.filter((v) => v.kind === "wrong_team");
  ok(
    "explicit 'Hawks' Brunson' DOES flag Brunson as wrong-team",
    wrongTeam.length === 1 && wrongTeam[0].playerName === "Jalen Brunson",
    `violations: ${JSON.stringify(violations)}`,
  );
}

{
  const text = "Hawks guard Jalen Brunson controls the pace.";
  const k = known([
    ["Jalen Brunson", "nyk", "New York Knicks"],
  ]);
  const violations = validateNames(text, k, "Atlanta Hawks", "New York Knicks");
  const wrongTeam = violations.filter((v) => v.kind === "wrong_team");
  ok(
    "explicit role 'Hawks guard Brunson' DOES flag wrong-team",
    wrongTeam.length === 1,
    `violations: ${JSON.stringify(violations)}`,
  );
}

{
  const text = "Jalen Brunson of the Hawks keeps the ball moving.";
  const k = known([
    ["Jalen Brunson", "nyk", "New York Knicks"],
  ]);
  const violations = validateNames(text, k, "Atlanta Hawks", "New York Knicks");
  const wrongTeam = violations.filter((v) => v.kind === "wrong_team");
  ok(
    "post-name 'Brunson of the Hawks' DOES flag wrong-team",
    wrongTeam.length === 1,
    `violations: ${JSON.stringify(violations)}`,
  );
}

{
  // Verify the combined behaviour on the original failing line: a known
  // player in a sentence that legitimately mentions the matchup. Pre-fix
  // this would have been double-flagged (sentence-starter capture +
  // wrong-team co-mention). Post-fix: zero violations.
  const text =
    "When Jalen Brunson catches fire, the Hawks' defensive scheme falls apart.";
  const k = known([
    ["Jalen Brunson", "nyk", "New York Knicks"],
  ]);
  const violations = validateNames(text, k, "Atlanta Hawks", "New York Knicks");
  ok(
    "legit 'When Brunson... the Hawks defence' produces no violations",
    violations.length === 0,
    `violations: ${JSON.stringify(violations)}`,
  );
}

// ---- Bug 3: trailing possessive 's strips real player ----
{
  const text =
    "Jayson Tatum's recent form has been excellent, averaging 24.3 PPG.";
  const k = known([["Jayson Tatum", "bos", "Boston Celtics"]]);
  const violations = validateNames(text, k, "Boston Celtics", "Philadelphia 76ers");
  ok(
    "trailing possessive 'Jayson Tatum's' looks up correctly (no unknown violation)",
    violations.length === 0,
    `violations: ${JSON.stringify(violations)}`,
  );
}

{
  const text = "Jayson Tatum's matchup against the Sixers' frontcourt is decisive.";
  const cands = extractCandidateNames(text);
  ok(
    "extractCandidateNames strips both leading 'Sixers'' and trailing ''s on Tatum",
    cands.includes("Jayson Tatum"),
    `cands: ${JSON.stringify(cands)}`,
  );
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
