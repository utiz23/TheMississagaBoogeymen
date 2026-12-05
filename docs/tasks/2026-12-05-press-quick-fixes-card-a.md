# Task: Card A: press and news quick fixes (less formula, no silence, slimmer screen)

- **State:** Running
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
