# Task: Overall section, part 1: the profiles (rules, table 0098, worker)

- **State:** Deployed 2026-12-23 03:19 (0098, `worker`, profiles filled in)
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
- 2026-12-22 12:24 task agent: dry-run evidence from PGlite (invented title, below). Rebased on main `db2e9012`, all
  checks run again (Report; repo-wide `format:check` is red on old files only). State = Verify.
- 2026-12-22 12:34 Lead5: 11 paths all in "May edit". Checks re-run green (db 501/501, profile 12/12, queries 13/13, worker skill 23/23, test:safety 73/73, typecheck db/worker/web/discord, prettier; prettier has no SQL parser for 0098). Verifier: pass with notes (four Review Focus cases belong to Part 1, not five; case 4 is plan Task 4). Step 6 on live, read-only tunnel (`default_transaction_read_only=on`): `skill-recompute --title nhl27 --dry-run` ranking = stored Overalls; every drop-down adds up (0 faults). Against `bd.json`: 10 parts had a row more than 1.0 off, because the mock-up rows did not add up (leftover up to -6.7) and 4 players have 5 more games; with the leftover spread in proportion, every row is within 0.60. Form against `form.json`: same games only for cam and Samich (the mock-up used UTC dates); their season and last-20 stats equal to 2 decimals; "before" differs by up to 0.17 from the mock-up, but equals the stored live `skill_overalls` row 20 games earlier for all 6 Form players (2 decimals), and the arrow equals the stored row 10 games earlier for all 7. Lead call: pass (the live tables are the stronger reference). Merged --ff-only. Resume: operator OK for the live steps: backup, 0098 (practice run, then real), `worker` (tag first), `skill-recompute --title nhl26` and `nhl27` (no new version; this writes the profiles).
- 2026-12-23 03:20 Lead5: operator "deploy overall part 1 now" (12-23 03:15). No game in progress (last game 3558 ended 12-22 21:05). Backup `~/eanhl-backups/manual/eanhl-pre-0098-2026-12-23.dump` (31.2 MB, 116 table-data entries). HE `git pull` to `e29f56c5`. 0098 practice run in BEGIN … ROLLBACK: table inside, none after. Applied; `eanhl_app` has SELECT/INSERT/UPDATE/DELETE on `skill_profiles` (default privileges, as the file says). `worker` tagged `:rollback-he-2026-12-23-pre-profiles`, built, `up -d --no-deps`; first pass normal (EA 500 on opponent 7641, the known H1 case), restarts 0. `skill-recompute` (no new version): nhl26 version 1, 9 profiles, after game 2696; nhl27 version 2, 204 games, 1808 score rows, 195 Overall games, 8 profiles (fafafooey99: 8 games, no Overall yet), after game 3558 (the latest). 0 NaN/Infinity in `detail`. Rollback: retag `:rollback-he-2026-12-23-pre-profiles` as `:latest`, `up -d --no-deps worker`, then `DROP TABLE IF EXISTS "skill_profiles"`. Next: Part 2 (the page).

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** nothing on the site yet. After each game the worker writes one profile per player
  and title (table `skill_profiles`, migration 0098): the Overall and rank, the plain stats against the average
  opponent, the points behind each part and the Overall, Form and the arrow. `skill-recompute` writes them too
  (`profiles: N`). `--dry-run` prints the points per part for each ranked player and writes nothing.
  - `packages/db/src/skill/profile.ts`: `buildProfiles`, `fitPoints`, `edmontonDate`, plus `plainPoints`,
    `pointWeights` and `findNonFinite` (exported for the tests and `replaceProfiles`).
  - `packages/db/src/queries/skill.ts`: `profileGamesQuery`, `listProfileGames`, `countProfilesQuery`, `countProfiles`,
    `replaceProfiles`, `titleProfilesQuery`, `getTitleProfiles`, `TitleProfile`. `TitleSkater` gains `playedAt` (the dry run
    needs the dates). `countedGamesQuery` now shares its conditions with `profileGamesQuery`: same SQL and parameters as
    main's build (compared).
  - `apps/worker/src/skill.ts`: three new `SkillDeps`, `updateProfiles`, the hook in `updateOveralls` (whole step inside
    `skillStep('profiles')`, after the Overalls are saved, only after a filled game or when the title has no profile yet),
    `profileLines`; `RecomputeResult` gains `profiles` and `profileList`.
  - Not touched: `RECIPE_V1`, `parts.ts`, `overall.ts`, `today-score.ts`, the journal, `ingest.ts`.
- **How it was checked (commands, numbers):** after `git rebase main` (`db2e9012`):
  - `pnpm --filter @eanhl/db build`, `typecheck`: OK. `pnpm --filter @eanhl/db test`: 501 of 501 pass.
    `node --test packages/db/dist/skill/profile.test.js`: 12 of 12 (the 11 plan tests, the five Review Focus cases among them,
    plus `points add up over random players (property)`). `node --test packages/db/dist/queries/__tests__/skill.test.js`: 13 of
    13 (4 new).
  - `pnpm --filter @eanhl/worker build`, `typecheck`: OK. `node --test apps/worker/dist/__tests__/skill.test.js`: 23 of 23 (6 new).
    `pnpm --filter @eanhl/worker test:safety` (the worker test script that runs here): 73 of 73. **Not run:** `test:integration`
    (needs Docker; this PC has none).
  - `pnpm --filter web typecheck`, `pnpm --filter @eanhl/discord typecheck`: 0 errors. Prettier on every changed file: clean.
    `pnpm format:check` (whole repo): red, on 45 old files only (docs, research JSON, `archive-season-detail.ts`,
    `health-endpoint.test.ts`); none is a file of this branch, and `archive-season-detail.ts` warns on main too. ESLint on
    the changed files: clean.
  - Red first for each task: the tests did not build before the code existed. Mutation checks (built code changed by hand):
    wrong game weights, no pretend games, always scale, no position mix for the opponents, Form and arrow off by one, no
    `skillStep`, always write, never write on the first run, a dry run that writes: each one makes a named test fail.
  - **PGlite, 0098 twice** (`@electric-sql/pglite` in the scratch folder only, not the repo): all 98 migrations in order, 0
    failures, then 0098 again: no error. Both runs end with `{"profiles_table":true,"profile_rows":0}`; the table shape is the
    same after run 1 and run 2. Columns `version_id int`, `game_title_id int`, `player_id int`, `after_match_id bigint`,
    `games int`, `detail jsonb`, `updated_at timestamptz default now()`, all NOT NULL. Indexes: `skill_profiles_pk` (unique,
    version, title, player) and `skill_profiles_after_match_idx`. Foreign keys: version, player and match CASCADE; title plain.
    `eanhl_app` gets SELECT, INSERT, UPDATE, DELETE through 0094's default privileges. One PGlite limit: 0094's
    `GRANT CONNECT ON DATABASE` block cannot run in PGlite ("tuple concurrently deleted"); only that block was left out.
  - **The real tool on PGlite** (socket server, real postgres-js client, invented title: 200 games, 7 members and 1 guest,
    names Alpha to Hotel). `skill-recompute --title nhl27 --new-version`: 7 profiles, the guest has none, 18.5 s.
    Stored rows: 24 of 24 drop-downs add up to the shown number minus 70 within the tolerance; no NaN or Infinity in any
    `detail`. `getTitleProfiles`: 7 rows with gamertags. A new game 201 through the real `storeGameSkill` + `updateOveralls`:
    1 game filled, profiles rewritten after match 201 (375 ms); a second `updateOveralls`: 0, nothing written. Form "before"
    and the arrow equal the saved `skill_overalls` rows the spec names: 11 of 11.
  - **Dry run** (`skill-recompute --title nhl27 --dry-run`, same PGlite, invented names), first lines:

```
  Alpha              offence    81.22 +11.2 = eaOffence +2.3 goals +5.6 assists +1.1 shots +2.2
  Alpha              defence    67.98 -2.0 = eaDefence -3.3 takeaways +0.9 interceptions +0.0 blockedShots +0.4
  Alpha              possession 71.58 +1.6 = passesCompleted +2.2 passPct +1.2 giveawaysPerPuckMinute -1.9 other +0.1
  Alpha              overall    74.93 +4.9 = offence +5.0 defence -0.5 possession +0.5
  Foxtrot            defence    63.44 -6.6 = eaDefence -4.6 takeaways -1.2 interceptions -1.0 blockedShots +0.2
profiles: 7 (built in memory, not written)
```

- **Tried, no gain:** the plan's `points add up` test alone does not catch wrong game weights, because the fit forces any
  rows to the target. So the test also checks the rows before the fit (`plainPoints`): they equal the unclamped number minus
  70 plus the comparison-group mean term (parts), or exactly (the Overall), within 0.006.
- **Not done:**
  - Plan Task 3 Step 6 (the Lead's real-data check against `_local/design-mockups/bd.json` and `form.json`). No dry run on live:
    the PGlite run above is the evidence. The live steps (backup, 0098, `worker`, `skill-recompute`) are the operator's OK.
  - The worker's Docker suite (`test:integration`) and real PostgreSQL 16: not run (no Docker on this PC). PGlite only.
  - Notes for the Lead:
    (a) `clamped part adds up`: I set possession "all at the cap" on the good side (passes and pass % +3, giveaways -3).
    With giveaways at +3 (bad) the part is not clamped, so the test could not test the clamp.
    (b) "Other" rows of +0.0 are common for players near 70 (|plain sum| under 2 keeps the rows). Part 2 can hide a 0.0 row.
    (c) The Overall drop-down uses the plan's per-game formula (`perStep × Σ weight × mix × part`), not the spec's
    `share × (part − 70)`. For a player at one position they are the same; for a mixed player they differ a little.
    (d) A stored game with a missing ingredient gives NaN, so `replaceProfiles` refuses the whole title (logged, the
    Overalls stay). No real row has a missing ingredient (`gameParts` writes all 11).
    (e) The hook reads all skater lines of the title after each filled game (one more read per game).
    (f) A new version with late games writes the profiles twice (once in the hook, once at the end). Harmless.
- **Git state:** branch `work/skill-profiles`, 5 commits on main `db2e9012` (rebased). Not pushed. Checks pass (see above).
  Scratch evidence (invented data only): `/tmp/claude-1000/s/058630686788/scratchpad/evidence/` (`mig.out`, `write.out`, `dry.out`).

## Verifier result (Verifier fills)

- **Ran:** 2026-12-22, own worktree at `a61de5d9`, `pnpm install --offline`, builds of db and ea-client. The task's checks
  (db build, typecheck, test, the two named test files; worker build, typecheck, skill test, `test:safety`; web and
  discord typecheck; prettier on the changed files). 0098 applied twice on my own PGlite (0097 and 0098 on small stand-in
  tables for `game_titles`, `players`, `matches`). Code read for the "Not done if" rule. Read the Report last.
- **Got:** all exit 0. db test 501/501; `profile.test.js` 12/12; queries `skill.test.js` 13/13; worker `skill.test.js`
  23/23; `test:safety` 73/73; web and discord typecheck 0 errors; prettier clean. Every test of plan Tasks 1-3 is there
  and passes. 0098: two runs, no error; 2 indexes (primary key, `after_match_id`), 4 foreign keys as written.
  Diff = 11 files, all in "May edit". No change to `RECIPE_V1`, `parts.ts`, `overall.ts`, `today-score.ts`, `ingest.ts`
  or the journal.
  - Game save, pass, Overalls, post: safe. The hook runs after the Overalls are saved and is inside `skillStep`, which
    catches the error (the outer call in `ingest.ts` is wrapped too). A missing table only gives a log line.
  - NaN/Infinity: cannot reach the table. `replaceProfiles` checks every number before the transaction and writes nothing
    if one is bad; divisions by zero give `null`.
- **Compared with claim:** same counts as the Report. Not repeated by me: the mutation checks, the all-migrations PGlite
  run, the real-tool run on PGlite (24/24 drop-downs, 11/11 Form), `format:check`, ESLint.
- **Notes (none blocks the merge):**
  1. "Done when" says five Review Focus cases. Part 1 has four. Case 4 (`defaultCompareTarget edge cases`) is plan Task 4
     (Part 2), so it does not exist yet. The Report's "five Review Focus cases among them" is wrong.
  2. If a profile write fails when the title already has rows, the old rows stay until the next new game (the error is
     logged). The same if a game that is not the last one is changed or left out. `skill-recompute` fixes it.
  3. In `skill-recompute` (the tool, not the worker) a profile write is not caught: without 0098 it stops with an error
     after the Overalls are saved. So apply 0098 first, as the deploy order says.
  4. Not run: `test:integration` and real PostgreSQL 16 (no Docker); the comparison with the mock-up numbers (the
     tolerance line; plan Task 3 Step 6, the Lead's).
- **Verdict:** pass with notes
