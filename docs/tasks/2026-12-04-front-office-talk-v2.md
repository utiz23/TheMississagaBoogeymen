# Task: Front office talk v2: explain the why, deal options, GM–agent opening

- **State:** Running (operator "approved" 2026-12-04)
- **Lane:** Discord (+ packages/db/src/front-office for pure rules)
- **Risk:** medium (public bot text, contract terms; zero-tolerance rules unchanged)
- **Slug:** fo-talk-v2 (branch `work/fo-talk-v2`, worktree `.claude/worktrees/fo-talk-v2`)
- **Operator approval:** 2026-12-04 ("explain the why", "offer the player multiple deals", "the opening should be done
  between the gm and our agent before going to the player")
- **Operator gate before merge:** yes (a sample talk transcript from the simulator, fake model + one real-model run)
- **Needs a deploy:** `frontoffice` (operator's OK)

## Why

Trial talk 4 (2026-12-04): the operator ended below his current pay with no explanation; he could not tell why
(a down year, a 6-season term, patience), and he only saw one offer at a time.

## Goal and visible result

1. **Explain the why** (plain words, never "ceiling", "range", "fair value", never Ray's maximum):
   - his numbers: "You're having a down year: X points a game this season against Y last season. That is what
     this offer reflects." (or an up year). Numbers only from the data (the snapshot inputs / sheet), the player's own.
   - term trade-off in the first offer: "A shorter deal pays more per season."
   - patience: when it drops, Ray says so ("That's the second number with no reason. My patience is running out.");
     before Hal steps in, a warning line.
   - good will: when a met goal moves the offer up, Ray says so; when a missed goal moves it down, he says that.
2. **Deal options.** Ray's offers (opening, a move, the final) come as 2 options from code, e.g. "We can do
   $13.375M a season for 6 seasons, or $14.45M a season for 2 seasons." The options are the same offer at two terms
   (the existing term rule; one long, one short), both inside the range and never above Ray's maximum at that term.
   The player picks one in words or by a button per option ("Take 6 seasons" / "Take 2 seasons"); a pick makes the
   code-made term sheet for that option with Accept / Not yet. "Ray never lowers an offer" and "never above the
   player's own ask" hold for each option.
3. **GM–agent opening.** Before the player is asked anything, Ray and Sully have a short exchange in the thread
   (2–3 lines): Sully argues for the player with his real numbers (or concedes a down year), Ray answers, then Ray
   presents the opening options to the player. Template lines or one writer call each (cost counted; spend gate);
   Sully never promises a number; nothing here binds a deal.

## Paths

- **May edit:** `apps/discord/src/front-office/` (+ tests, sim cases), `packages/db/src/front-office/` (pure
  rules + tests), docs `docs/operations/front-office-*.md` and the design doc lines that change, this task file.
- **Must not touch:** schema/migrations (say so first if needed), press/news code, web.

## Checks

- discord typecheck + test; db front-office tests; fake sims (all cases + codex) 0 fail; a new sim case replaying
  trial talk 4 with the new flow; one real-model sim run of FAIR and SULLY cases (the Lead runs it, under $1).
- **Evidence:** a sample transcript (opening exchange, options, why-lines, patience warning, pick, sheet).

## Done when

- **Done when:** every offer post shows 2 code-made options with their terms; the opening exchange happens before the
  player's first question; the why-lines name the real reason (stats trend, term, patience, good will) with numbers
  from the data only; all zero-tolerance checks still 0 in the sims.
- **Not done if:** an option is outside the range or above Ray's maximum at its term; a line reveals the maximum or a
  private word; Sully promises a number; a pick makes a sheet for terms the code did not offer.

## Log

- 2026-12-04 02:35 Lead3: written from operator feedback on trial talk 4. Waits for FIX-G (same files).

- 2026-12-04 Lead3: operator: the media-blowup patterns also guide how bots answer PLAYERS (call out curt answers, snap back, refuse one player, walk out, ending a talk). See the "Bots responding to players" table in `docs/research/2026-12-04-media-blowups-guide.md`.
