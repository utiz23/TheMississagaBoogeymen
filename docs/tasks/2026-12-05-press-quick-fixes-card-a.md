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
- 2026-12-05 21:50 Lead3: live findings of the 12-05 night added to this card (operator's paste, press logs): (1) "ur
  job is gone" skipped as noise ("nothing to react to"): a threat to a reporter's job or safety is something to react
  to; (2) a second, worse message ("i got shootaz take that shit down", scored insultSevere) skipped as "already
  answered on this post": a severe message always gets a reaction and moves the conduct ladder one step, the one-answer
  limit is for ordinary replies; (3) "@Father Rink yo wassup gangy" skipped as "no post of this reporter in the
  channel": a plain greeting to a reporter gets one short line; (4) Dex to Beav "No apology needed" right after the
  desk's condemnation: an apology for someone else's abuse is acknowledged, never waved off; (5) "Beev": names come
  from the Discord name in the request, never retyped. Build after the agent's commits, before the Lead real-model run.
- 2026-12-05 Lead3: live fixes built (`3d3c3a7f` job threat, `a787045b` greeting, `109ce37f` severe always reacts,
  `c889fb0c` apology, `87ad5aa8` name check, `b5e4d1d8` docs); discord 2038 pass; `PRESS_SCREEN_SYSTEM` pin
  `06a5fa60`→`70694537`. Limits and incident memory are in memory (a restart forgets). Next: Lead real-model run.
- 2026-12-25 Lead5: operator "delete the old branches". `work/press-card-a` deleted; its commits are kept in the git bundle `_local/branch-archive/2026-12-25-old-branches.bundle` on the main PC (restore: `git fetch _local/branch-archive/2026-12-25-old-branches.bundle work/press-card-a:work/press-card-a`).
