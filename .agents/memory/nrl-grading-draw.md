---
name: NRL grading DRAW bug
description: NRL was absent from noDrawLeagues guard in autoGradeMatch, so 0-0 FINAL matches graded as DRAW instead of being deferred. Machine never picks DRAW so all were wrong.
---

## Rule
NRL must always be in the `noDrawLeagues` array inside `autoGradeMatch` (server/sports-api.ts).

**Why:** NRL uses golden point in extra time; a true 0-0 final is essentially impossible. Any 0-0 score in the DB means scores haven't been populated yet, not a real draw. Without the guard, every 0-0 FINAL is graded as DRAW → machine (which only picks HOME/AWAY) is always marked wrong.

**How to apply:** If adding a new rugby/football league, check whether true 0-0 draws are possible. For NRL they are not, so keep it in noDrawLeagues. If the DB ever shows a league with anomalously low accuracy, check for false DRAW gradings — the tell is official_result=DRAW on matches with real non-zero scores in the DB.

**Recovery SQL (if it happens again):**
```sql
-- Fix official_result on bad DRAW matches
UPDATE matches SET official_result = CASE WHEN score_home > score_away THEN 'HOME' WHEN score_away > score_home THEN 'AWAY' ELSE 'DRAW' END WHERE league = 'NRL' AND official_result = 'DRAW' AND (score_home > 0 OR score_away > 0);
-- Fix grading.is_machine_correct
UPDATE grading g SET is_machine_correct = (p.machine_pick = m.official_result) FROM matches m JOIN predictions p ON p.match_id = m.id WHERE g.match_id = m.id AND m.league = 'NRL';
```
