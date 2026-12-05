# Task: Card A: press and news quick fixes (less formula, no silence, slimmer screen)

- **State:** Built (branch, not merged)
- **Lane:** Discord (press + news prompt files and screen)
- **Risk:** medium (live public bot text)
- **Slug:** press-card-a (branch `work/press-card-a`)
- **Operator approval:** 2026-12-05 ("F yes all, start card A"; F1 long cards, F2 slim the press screen + drop the
  second review for short lines, F3 "you said" callbacks with a delete button, F4 at most 3 bot starts a week)
- **Operator gate before merge:** yes (dry run of 3 real nights, read side by side)
- **Needs a deploy:** `press`, `news` (operator's OK); the Lead raises `NEWS_RULES_VERSION`

## Goal (from docs/planning/2026-12-05-ai-interactions-fresh-look.md, R1 + R2 + F2)

- Catchphrases and the formula out: remove quoted stock lines from the reporter voices; show each reporter his own
  last N lines (questions/lines) so he does not repeat himself; an opener-repeat and "X, or Y?" ending check across
  his recent lines (rewrite once, then accept).
- No silence in the press: an off-limits or unusable answer gets one short line (never quoting it), like the front
  office; remove the seeded half of replies (the code that answers only a random half).
- Slim the press screen to slurs, hate and threats at real people (F2); drop the second AI review for short lines
  (scrum questions, replies, acks); keep the full review for articles.
- Fix the politics conflict: the locked rule in `packages/db/src/news/character.ts` ("never politics") vs judge rule 11
  in `apps/discord/src/press/asker.ts` (politics allowed, neutral, reaction only; operator 2026-11-28).
- Must not touch: `apps/discord/src/front-office/` (talk v3 runs there), schema.

## Log

- 2026-12-05 05:04 Lead3: written from the review and the operator's "F yes all, start card A"; agent started.
- 2026-12-05 05:49 Lead3: agent done. 7 commits on `work/press-card-a` (on main `e5967037`); discord tests 2013 pass,
  db/news 588 pass, typecheck + prettier green. Fake-model dry run only (2 saved nights). Open: the Lead real-model
  side-by-side (needs a read-only live read for the reporters' own lines; the new SQL has not run yet), operator gate,
  `NEWS_RULES_VERSION` bump, deploy. Agent notes: the front-office screen is unchanged (press uses a new
  `PRESS_SCREEN_SYSTEM`); abuse replies and judge lines also lose the review; the declined-line limit is in memory.
