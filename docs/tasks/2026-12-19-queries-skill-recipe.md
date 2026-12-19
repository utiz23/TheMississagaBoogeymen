# Task: Player Overall, part 1: the recipe and the report

- **State:** Running
- **Lane:** Queries
- **Risk:** medium
- **Slug:** skill-recipe (branch `work/skill-recipe`, worktree `.claude/worktrees/skill-recipe`)
- **Operator approval:** 2026-12-19 ("approved, start part 1, the recipe and the report")
- **Operator gate before merge:** yes (Gate 1: the operator reads the report and says yes)
- **Needs a deploy:** no

Plan: [Tasks 1 to 3](../superpowers/plans/2026-12-19-overall-and-game-score.md). Design:
[spec](../superpowers/specs/2026-12-19-overall-and-game-score-design.md). Read both fully. The plan's Global Constraints and
Review Focus apply.

## Goal and visible result

The rules for the part scores, the new game score and the Overall exist as one tested module. The operator gets one report page:
the ranking, and old stars next to new stars for the last 30 games. The site does not change.

## Paths

- **May edit:** `packages/db/src/skill/**`, `packages/db/package.json` (the `./skill` export only),
  `apps/web/src/lib/match-recap.ts` (move today's skater formula only), `docs/planning/overall/**`, `.gitignore`, this task file
- **Shared paths needed (Lead OK required):** `packages/db/package.json`, `.gitignore`: Lead OK 2026-12-19
- **Must not touch:** everything else, existing web tests included

## Checks

- **Checks (guide section 6):** `@eanhl/db` (build, typecheck, test); `@eanhl/web` (typecheck, `test:unit`); typecheck of worker and
  discord (they use `@eanhl/db`); prettier on the changed files
- **Evidence:** `lab.ts --check` output, and `report.html`

## Done when (written before the work starts)

- **Done when:** every test named in plan Tasks 1 and 2 exists and passes; `lab.ts --check` prints `parity OK` (each regular within
  0.5 of `parts.py`, star table equal to `parts2.py`); each open choice is settled by the plan's fixed rule; the report has its
  five sections.
- **Not done if:** a limit or a rule was changed to make a number fit; an existing web test was edited; a name, `rows.csv` or the
  report is in a commit.
- **Tolerance for the Verifier:** Overall within 0.5; star counts equal; a shared rank may differ only where the "sure" chance is
  within 3 points of 80%.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; no parts share
passes the star rule; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-19 Lead4: task written; exports made read-only (437 games, the last is 3543, the same games as the design's analysis).
  Resume: a task agent takes it.
- 2026-12-19 Task agent: worktree `work/skill-recipe` made; install and builds ok.
- 2026-12-19 Task 1 steps 1-2: tests written first (today-score, parts, boundary); build failed on missing `parts.js` as expected.
- 2026-12-19 Task 1 steps 3-4: today's formula moved to `packages/db/src/skill/today-score.ts`; `match-recap.ts` imports and re-exports it; `recipe.ts`, `parts.ts`, `index.ts` written; `./skill` export added.
- 2026-12-19 Task 1 step 5: db test 480 pass (9 new in skill); web test:unit 1323 pass (no web test edited); typecheck web, worker, discord ok. Committed.
- 2026-12-19 Task 2: `overall.test.ts` (9 tests) written first, build failed; `overall.ts` written; db test 489 pass. Committed.
  Resume: Task 3 step 1, the parity test in `lab.ts --check`.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:**

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
