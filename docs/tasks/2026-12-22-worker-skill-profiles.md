# Task: Overall section, part 1: the profiles (rules, table 0098, worker)

- **State:** Running
- **Lane:** Queries + Database + Worker
- **Risk:** high (new migration, and code inside the ingestion pass)
- **Slug:** skill-profiles (branch `work/skill-profiles`, worktree `.claude/worktrees/skill-profiles`)
- **Operator approval:** 2026-12-21 ("approved, start part 1 after the deploy"); the Overall part 2 deploy was done 12-21 23:34
- **Operator gate before merge:** no. The live steps (backup, 0098, `worker`, `skill-recompute`) are a separate operator OK
- **Needs a deploy:** yes, later, by the Lead: migration 0098, then `worker`, then `skill-recompute --title nhl26` and `nhl27` (the operator's OK)
- **Model:** Opus (a migration and code in the ingestion pass)

## Goal and visible result

The worker writes one profile per ranked player and title (the numbers behind the player-page Overall section) after each
game, and the back-fill tool fills them. Nobody sees anything new yet: the page is Part 2.

Build Tasks 1, 2 and 3 of the [section plan](../superpowers/plans/2026-12-21-overall-player-section.md), with its Global
Constraints and Review Focus. Design: [spec](../superpowers/specs/2026-12-21-overall-player-section-design.md). Step 6 of
Task 3 is the Lead's, not yours.

Live state to know: 0097 is on live since 12-21 23:34. Active versions: nhl26 = 1, nhl27 = 2 (recipe `v1`). Read-only
queries on live are fine (`ssh hotel-echo 'docker exec eanhl-team-website-db-1 psql -U eanhl -d eanhl -c "SELECT ..."'`).

## Paths

- **May edit:** `packages/db/src/skill/profile.ts` (new), `packages/db/src/skill/profile.test.ts` (new),
  `packages/db/src/skill/index.ts` (one export line), `packages/db/migrations/0098_skill_profiles.sql` (new),
  `packages/db/src/schema/skill.ts`, `packages/db/src/queries/skill.ts`, `packages/db/src/queries/__tests__/skill.test.ts`,
  `apps/worker/src/skill.ts`, `apps/worker/src/skill-recompute-cli.ts`, `apps/worker/src/__tests__/skill.test.ts`, this task file
- **Shared paths needed (Lead OK required):** none (`schema/skill.ts` and `queries/skill.ts` are already exported)
- **Must not touch:** everything else. In particular `RECIPE_V1`, `parts.ts`, `overall.ts`, `today-score.ts` (recipe version 1
  is locked), the migration journal, `apps/worker/src/ingest.ts` (the hook is inside `updateOveralls`)

## Checks

- **Checks (guide section 6):** `@eanhl/db` (build, typecheck, test, and by name
  `node --test packages/db/dist/queries/__tests__/skill.test.js` and the new `dist/skill/profile.test.js`); `@eanhl/worker`
  (build, typecheck, `node --test apps/worker/dist/__tests__/skill.test.js` and the worker test script); typecheck of web and
  discord; prettier on the changed files
- **Evidence:** test names and output; 0098 run twice in PGlite (same way as 0097 in the skill-store task) with the table and
  index list; one `skill-recompute --title nhl27 --dry-run` output from PGlite or from live read-only (the per-part lines)

## Done when (written before the work starts)

- **Done when:** every test named in plan Tasks 1, 2 and 3 exists and passes (the five Review Focus cases included); 0098 runs
  twice in PGlite without an error; all checks above pass. Reason: the page (Part 2) will read only these stored profiles, so
  the points must add up to the shown numbers and never be `NaN`.
- **Not done if:** a fault in the new code can stop a game from being stored, the pass from finishing, the Overalls from being
  saved, or the post; or any stored number is `NaN`, infinite or built from a missing value; or recipe version 1 changes behaviour.
- **Tolerance for the Verifier (and the Lead's Step 6):** totals exact (part − 70); each breakdown row within 1.0 point of the
  mock-up data; Form numbers equal to 2 decimals; row counts exact.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an operator
decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-22 Lead5: task written from plan Part 1 (operator approval 12-21). Resume: a task agent takes it.
- 2026-12-22 00:35 task agent: worktree made, install and builds OK. State = Running.
- 2026-12-22 12:00 task agent: plan Task 1 done (`profile.ts`, 12 tests: the 11 of the plan and one random-players test).
  Red first (no `profile.js`), then green. Mutation checks: wrong game weights, no pretend games, always
  scale, no position mix of the opponents, form and arrow off by one: each makes a test fail. Found: the
  plan's "points add up" passes even with wrong weights (the fit forces the total), so the test also checks
  the rows BEFORE the fit (`plainPoints`) against the unclamped number. `pnpm --filter @eanhl/db test`: 501 pass.
- 2026-12-22 12:09 task agent: plan Task 2 done: migration 0098, Drizzle table `skillProfiles`, `profileGamesQuery`,
  `listProfileGames`, `countProfiles`, `replaceProfiles`, `getTitleProfiles` (and `TitleSkater.playedAt` for the
  dry run). Red first, then 13 of 13 pass in `dist/queries/__tests__/skill.test.js`. `countedGamesQuery` gives the
  same SQL and parameters as main's build (compared). PGlite (scratch folder): all 98 migrations in order, 0 failures,
  then 0098 a second time: no error, same table, index and constraint list (0094's `GRANT CONNECT ON DATABASE`
  block left out: PGlite cannot run it). eanhl_app gets SELECT, INSERT, UPDATE, DELETE on the new table (0094).
- 2026-12-22 12:16 task agent: plan Task 3 Steps 1-5 done: `SkillDeps` gains the three profile queries;
  `updateProfiles`; the hook in `updateOveralls` (inside `skillStep('profiles')`, after the Overalls are saved;
  only after a filled game or when the title has no profile); `skill-recompute` writes them last and prints
  `profiles: N`, and on `--dry-run` builds them in memory and prints the points per part. Red first, then 23 of 23
  pass in `dist/__tests__/skill.test.js` (6 new). Mutation checks: no `skillStep`, always write, never on the first
  run, a dry run that writes: each makes a test fail. Typecheck worker, web, discord: 0 errors.
  Resume: dry-run evidence (PGlite or live read-only), then rebase, checks, Report, Verify.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:** branch, last commit, rebased on `main` at <hash>, checks pass/fail

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:** pass | fail | pass with notes
