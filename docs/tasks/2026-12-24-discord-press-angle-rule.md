# Task: Two reporters must not make the same point about one game

- **State:** Running
- **Lane:** Discord news (`apps/discord/src/news/`)
- **Risk:** medium (changes what the 8 game posts say; paid samples needed to judge)
- **Slug:** press-angle-rule (branch `work/press-angle-rule`, worktree `.claude/worktrees/press-angle-rule`)
- **Operator approval:** 2026-12-24, "Same-point fix" (follow-up of the cast v2 dry run)
- **Operator gate before merge:** yes: the operator reads before/after samples
- **Needs a deploy:** yes: `news` and `press`; raise `NEWS_RULES_VERSION` (the Lead, at merge). Always the operator's OK
- **Paid model spend:** operator 2026-12-24 02:35 "budget $5": hard stop at $5.00 for the whole task, counted per call from usage; report the exact total. No other paid calls
- **Model:** Opus

## Goal and visible result

In the cast v2 dry run (12-24), every real game had 2 or 3 reporters on the same point, before and after the new voices.
Examples: 3555 Bergstrom, Rink and Pettibone all on Silky's ended streak; 3547 Gord and Barlow on "top pay delivered",
Mercer and Vale on the goalie's 73.9%; the 7-0 test night Barlow, Mercer and Vale all on the power play. Likely cause:
the assign step hands out different `topFacts` ids that hold the same player fact, so the angle check does not see the
repeat. After the fix, each game's posts make different points; a reply post may answer another post's point but not
restate it.

Start by reading `apps/discord/src/news/assign.ts`, `apps/discord/src/news/prompts.ts` and the cast v2 dry-run tool
`apps/discord/src/news/cast-dryrun-cli.ts` (it can re-run samples; with `--fake` it costs nothing). Fix it in code where
possible (group facts by player and subject before handing out angles), and in the prompt only if code cannot.

## Paths

- **May edit:** `apps/discord/src/news/assign.ts`, `apps/discord/src/news/prompts.ts`, their tests, the dry-run CLI,
  this task file
- **Shared paths needed (Lead OK required):** `packages/db/src/news/*` only if the fact shape must change
- **Must not touch:** everything else; the reporter voices (cast v2, just merged)

## Checks

- discord tests and typecheck, db news tests, prettier.
- A test with the 3555 and 3547 fact shapes: no two posts get the same subject.
- Paid samples only after the operator sets a budget.

## Done when

- The tests above pass, and a sample of 3 game nights shows no two posts on one point.

## Log

- 2026-12-24 02:35 Lead5: operator "start the angle rule task, budget $5". Reuse the cast v2 dry-run fact sheets (scratch folder, outside git); no live database needed. The 3550 sheet still says overtime (made before the 12-24 fix): ignore that fact.
- 2026-12-24 02:36 task agent: started on `work/press-angle-rule` from main `98120600`. State Running.
- 2026-12-24 02:54 task agent: cause found and fixed in code (`b6673f7b`): `pointKeys` groups top facts by subject and topic; failing tests first (3555 and 3547 shapes), now green; discord 2530/2530. Dry-run CLI prints each post's facts; `--verbose` shows drafts. Paid samples running (spend so far $0.8422).
  Resume: finish the after-samples (3555, 3550 without overtime, 7-0 night), then Report.

## Report (task agent fills when state = Verify)
