# Task: The review accepts a feud that the MEMORY block shows

- **State:** Running
- **Lane:** Discord (`apps/discord/src/news/prompts.ts`, review prompt only)
- **Risk:** low (review rule wording; no new facts)
- **Slug:** feud-review (branch `work/feud-review`, worktree `.claude/worktrees/feud-review`)
- **Operator approval:** 2026-11-29 ("fix the feud rule")
- **Operator gate before merge:** no (the Lead checks a review sample)
- **Needs a deploy:** `news` (operator's OK); raise `NEWS_RULES_VERSION` (the Lead)

## Why

With memory ON, a writer may voice a feud from its MEMORY block (relationship line "X and Y: feud" or a feud
storyline). The review prompt (`buildReviewPrompt`, `apps/discord/src/news/prompts.ts` ~952 and rule 11 ~991) still
says "The writer was offered no reporter take: a running grudge or beef against a player is a problem" and "A grudge
against a player without an offered take." In the memory-nudge Opus sample, Gord's article on game 3482 ("Beev and I
are not on speaking terms, but 6 points is 6 points") was rejected for that reason.

## Goal

A grudge or beef between the **writing reporter** and a player is acceptable when the MEMORY lines given to that
writer show a feud (or war) between exactly that reporter and that player; everything else in rule 11 stays. Without
such a memory line the rule stays as today. Keep the change confined to the review prompt; when memory is OFF or has
no feud line, the review prompt text is unchanged.

## Paths

- **May edit:** `apps/discord/src/news/prompts.ts` (review prompt only) + `prompts.test.ts`, this task file.

## Checks

- discord typecheck and tests (writer-prompt switch-OFF hashes must still pass); prettier.
- Evidence: one review call (Opus, nothing posted) on Gord's feud article draft with its memory lines: accepted for
  the feud (or rejected only for other reasons); spend under $0.50. The memory-nudge harness has `SAMPLE_REVIEW=1`.

## Log

- 2026-11-29 Lead3: written.
