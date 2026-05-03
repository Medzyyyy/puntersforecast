import { newsSignalsToReason, type TeamNewsSignals } from '../news-signals';

const blank = (): TeamNewsSignals => ({
  injuryArticleCount: 0,
  suspensionFlag: false,
  lineupOutFlag: false,
  breakingNewsCount: 0,
  positiveNewsCount: 0,
  signalScore: 0,
  reasons: [],
});

let passed = 0;
let failed = 0;
const cases: Array<[string, () => boolean]> = [];

function test(name: string, fn: () => boolean) {
  cases.push([name, fn]);
}

function assertEq<T>(actual: T, expected: T, label: string): boolean {
  if (actual === expected) return true;
  console.error(`  ✗ ${label} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  return false;
}

test('balanced signals (Δ < 0.5) returns null reason', () => {
  const home = { ...blank(), signalScore: 0.5 };
  const away = { ...blank(), signalScore: 0.2 };
  return assertEq(newsSignalsToReason(home, away), null, 'should be null');
});

test('home favored by lineup-out on away team', () => {
  const home = { ...blank(), signalScore: 0 };
  const away = { ...blank(), signalScore: -2.5, lineupOutFlag: true };
  const r = newsSignalsToReason(home, away);
  if (r === null) {
    console.error('  ✗ expected non-null reason');
    return false;
  }
  return assertEq(r.includes('home') && r.includes('key player ruled out'), true, 'home favored + ruled-out mentioned');
});

test('away favored by suspension + injury reports on home team', () => {
  const home = { ...blank(), signalScore: -3, suspensionFlag: true, injuryArticleCount: 2 };
  const away = { ...blank(), signalScore: 0 };
  const r = newsSignalsToReason(home, away);
  if (r === null) {
    console.error('  ✗ expected non-null reason');
    return false;
  }
  return (
    assertEq(r.includes('away'), true, 'away favored') &&
    assertEq(r.includes('suspension'), true, 'suspension mentioned') &&
    assertEq(r.includes('2 injury'), true, 'injury count mentioned')
  );
});

test('breaking news flag is surfaced in reason', () => {
  const home = { ...blank(), signalScore: 0 };
  const away = { ...blank(), signalScore: -1.5, injuryArticleCount: 1, breakingNewsCount: 2 };
  const r = newsSignalsToReason(home, away);
  if (r === null) {
    console.error('  ✗ expected non-null reason');
    return false;
  }
  return assertEq(r.includes('breaking item'), true, 'breaking news mentioned');
});

test('reason is null when only positive news drives the gap (no adverse on either side)', () => {
  const home = { ...blank(), signalScore: 1.5, positiveNewsCount: 2 };
  const away = { ...blank(), signalScore: 0 };
  return assertEq(newsSignalsToReason(home, away), null, 'no adverse → null');
});

console.log('News signals reason builder tests:');
for (const [name, fn] of cases) {
  let ok = false;
  try {
    ok = fn();
  } catch (err) {
    console.error(`  ✗ ${name} — threw:`, err);
  }
  if (ok) {
    console.log(`  ✓ ${name}`);
    passed++;
  } else {
    console.log(`  ✗ ${name}`);
    failed++;
  }
}
console.log(`  ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
