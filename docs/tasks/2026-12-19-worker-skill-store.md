# Task: Player Overall, part 2: store the scores

- **State:** Ready
- **Lane:** Worker + Database + Queries
- **Risk:** high (new migration, and it runs inside the ingestion pass)
- **Slug:** skill-store (branch `work/skill-store`, worktree `.claude/worktrees/skill-store`)
- **Operator approval:** 2026-12-19 ("approved, merge version 1 and start part 2")
- **Operator gate before merge:** no. Gate 2 comes before anything touches the live database
- **Needs a deploy:** yes, later, by the Lead: migration 0097, then `worker` (the operator's OK)

## Goal and visible result

The worker stores the three part scores, the new game score and the Overall after each 6s game, and a tool fills in the old games.
Nobody sees anything new yet.

Build Tasks 4 and 5 of the [build plan](../superpowers/plans/2026-12-19-overall-and-game-score.md), with its Global Constraints and
Review Focus. Design: [spec](../superpowers/specs/2026-12-19-overall-and-game-score-design.md). The recipe is `RECIPE_V1` in
`@eanhl/db/skill` (part 1, merged).

Changed since the plan was written:

- `halfWeightGames` is `null` in version 1. Keep the option in the code and in the stored recipe.
- The pages will show an arrow: the Overall now against the Overall 10 of the player's own counted games ago. It is read from
  `skill_overalls`, so each game needs its own saved copy (the plan's `after_match_id` does this). Do not build the arrow.

## Paths

- **May edit:** `packages/db/migrations/0097_skill_scores.sql`, `packages/db/src/schema/skill.ts`,
  `packages/db/src/queries/skill.ts`, `packages/db/src/queries/__tests__/skill.test.ts`, `apps/worker/src/skill.ts`,
  `apps/worker/src/skill-recompute-cli.ts`, `apps/worker/src/__tests__/skill.test.ts`, `apps/worker/src/ingest.ts` and
  `apps/worker/src/reprocess.ts` (the hooks only), `apps/worker/package.json` (the `skill-recompute` script only), this task file
- **Shared paths needed (Lead OK required):** `packages/db/src/schema/index.ts`, `packages/db/src/queries/index.ts` (one export line
  each): Lead OK 2026-12-19
- **Must not touch:** everything else, `packages/db/src/skill/**` included (the approved recipe), the migration journal included

## Checks

- **Checks (guide section 6):** `@eanhl/db` (build, typecheck, test, and `node --test packages/db/dist/queries/__tests__/skill.test.js` by
  name); `@eanhl/worker` (build, typecheck, the three test files of plan Task 5 Step 4); typecheck of web and discord; prettier on the
  changed files
- **Evidence:** the output of the PGlite script (plan Task 4 Step 5) and of the timing run (Task 5 Step 5)

## Done when (written before the work starts)

- **Done when:** every test named in plan Tasks 4 and 5 exists and passes; 0097 runs twice in PGlite without an error; every point of
  the PGlite list is shown; one new game takes 2 seconds or less in the timing run; a full back-fill of the export
  (`rows.csv`, loaded in PGlite) gives the approved NHL 27 and NHL 26 rankings: same order, same ranks, each Overall within 0.05 of
  the report.
- **Not done if:** a fault in the new code can stop a game from being stored, stop the pass from being marked finished, or
  stop the post; or any stored number is `NaN`, infinite or built from a missing rating.
- **Tolerance for the Verifier:** Overall ±0.05; row counts exact; time ±50%.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an operator decision
is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-19 Lead4: task written. Resume: a task agent takes it.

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
