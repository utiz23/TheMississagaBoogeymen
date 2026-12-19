# Task: Player Overall, part 2: store the scores

- **State:** Verify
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
- 2026-12-19 task agent: branch `work/skill-store` and worktree made from main 6d4678fb; offline install done. Reading plan Tasks 4 and 5.
- 2026-12-19 task agent: worktree built (ea-client, db). Read plan Tasks 4 and 5, spec, workflow. Grants: 0094 default privileges cover tables AND the sequences of serial columns made by `eanhl`, so 0097 needs no GRANT (checked in PGlite, see Report).
- 2026-12-19 task agent: Task 4 done: `0097_skill_scores.sql`, `schema/skill.ts`, `queries/skill.ts`, 9 SQL tests (`.toSQL()`), PGlite script. Name clash found: `listCountedGames` already exists in the barrel (`front-office-goals`), so the query is `listSkillCountedGames`.
- 2026-12-19 task agent: Task 5 done: `skill.ts`, `skill-recompute-cli.ts`, 17 tests (written first; red until `skill.ts` existed), hooks in `ingest.ts` (persistTransform after commit, normal pass, quick check) and `reprocess.ts`.
- 2026-12-19 task agent: found in PGlite: jsonb does not keep key order, so a recipe read back from the database sums the weights in another order (last digit differs, 1e-14). Fix: the tool makes the version, reads it back (`getSkillVersionById`), and scores from the stored copy.
- 2026-12-19 task agent: ranking check on the export: NHL 27 and NHL 26 equal to the approved report (order, ranks, games, Overall gap 0.0000). Timing: worst new game 264 ms. All checks green. State = Verify.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** Nothing visible. New tables (migration `0097`), their queries, and the worker code that stores the
  part scores and the new game score after each 6s game (inside `persistTransform`, after its transaction), the Overall after the
  aggregates (normal pass, quick check, `reprocess`), and the tool `pnpm --filter @eanhl/worker skill-recompute --title <slug>
[--new-version] [--dry-run]`. With no version in the database the worker does nothing. Every hook is a `skillStep` (never throws).
  Files: `packages/db/migrations/0097_skill_scores.sql`, `packages/db/src/schema/skill.ts`, `packages/db/src/queries/skill.ts`
  (+ test), `apps/worker/src/skill.ts`, `skill-recompute-cli.ts` (+ test), hooks in `ingest.ts` and `reprocess.ts`, script line in
  `apps/worker/package.json`, one export line each in `schema/index.ts` and `queries/index.ts`.
- **Different from the plan (reason):**
  1. `listCountedGames` is named `listSkillCountedGames`: `queries/index.ts` already exports `listCountedGames` (front-office).
  2. New query `getSkillVersionById` (not in the plan): jsonb does not keep key order, the order of the weights changes the last digit of a
     sum (1e-14), so the tool reads a new version back and scores from the stored copy. A dry run of a new version uses the in-memory
     recipe (it has no database copy): its numbers can differ from the stored ones in the 14th digit.
  3. `insertOveralls` deletes this version's rows for the game before it inserts (replace), so a repeated run gives the same rows.
  4. `listPlayerGamertags` (new, for the printed ranking) and `getSkillVersionById` are extra exports of `queries/skill.ts`.
  5. The foreign keys to `players` and `skill_versions` also cascade (the plan only named `matches`): a deleted player or version must not
     block the delete either.
  6. Two small indexes on `match_id` / `after_match_id` (the cascade from `matches` cannot use the unique indexes).
  7. In Drizzle 0.45.2 a `${column}` inside `sql` in a `.where()` of a single-table select is rendered WITH the table name; only the
     select list is bare. The correlated subqueries use `sql.identifier` anyway, and a `.toSQL()` test pins them.
- **How it was checked (commands, numbers):**
  - `pnpm --filter @eanhl/db build` and `test`: 489 of 489 pass. `node --test packages/db/dist/queries/__tests__/skill.test.js`: 9 of 9.
  - `pnpm --filter @eanhl/worker build`; `node --test apps/worker/dist/__tests__/skill.test.js quick-check.test.js live-checks.test.js`:
    34 of 34 (skill 17, the other two 17). Also `ingest-title-eligibility`, `transform`, `ingest-opponents`: 14 of 14.
  - Typecheck: db, worker, web, discord: all 0 errors. Prettier on every changed file: clean. ESLint on the new files: clean
    (the one error left in `ingest.ts` line 198 is old code).
  - Mutation checks on the worker tests: activate-before-fill, `skillStep` that rethrows, a dry run that writes: each makes the named test fail.
  - **The worker's database suite was NOT run (this PC has no Docker).** Nothing was run against a real Postgres: PGlite only.
  - PGlite script for plan Task 4 Step 5 (`/tmp/claude-1000/s/845339393491/scratchpad/skill-store/t4.mjs`, output below).
  - Ranking check (`rank.mjs`) and timing run (`timing.mjs`), output below.

### PGlite output, plan Task 4 Step 5 (`t4.out`)

```
== 1. Migration 0097 runs twice
first run, last result                                                     [{"versions_table":true,"scores_table":true,"overalls_table":true,"versions":0,"score_rows":0,"overall_rows":0}]
second run, last result                                                    [{"versions_table":true,"scores_table":true,"overalls_table":true,"versions":0,"score_rows":0,"overall_rows":0}]
tables / indexes / constraints after run 1 and run 2 (same)                {"tables":["skill_game_scores","skill_overalls","skill_versions"],"indexes":8,"constraints":41}

== 2. Versions: fallback, active only
version A made for title a (inactive): getSkillVersionFor(a)               null
A active: getSkillVersionFor(a) id / title / recipe key / reference        [1,1,"v1",{"stub":true}]
title b has no version of its own: falls back to A (id)                    1
title c falls back to A (id)                                               1
title d has no release order: no earlier title, so null                    null
version B made for title b, NOT active: title b still gets A (id)          1
B active: title b -> B, title c -> B (nearest earlier title, not A)        [2,2]
A2 made and activated: A inactive, A2 active; active rows for title a      [{"id":1,"is_active":false},{"id":3,"is_active":true}]
a second active version of one title is refused by the index               refused
activating an unknown version fails with a clear error                     refused

== 3. replaceGameScores: same rows twice; replacing game 2 of 3
rows of game 102 after the first and the second replace (same)             [3,3]
rows of all games (3 per game x 3 + 3 for title b)                         12
replace with 1 row: game 103 now has                                       1
overalls rows per game (A2: 2 players x (main + C))                        [{"m":101,"n":4},{"m":102,"n":4},{"m":103,"n":4}]
insertOveralls run again for game 101: still                               {"m":101,"n":4}
replace game 102 (of 101,102,103): overalls per game now                   [{"m":101,"n":4}]
other version (A) on game 102, and version B on title b, are untouched     [1,2]
score rows of the other games are untouched                                9

== 4. listGamesWithoutOverall: oldest first by played_at, not by id
A2: games with score rows but no overall (102 and 103 were cleared above, 50 is new) [102,103,50]
after insertOveralls on 102                                                [103,50]
title b with version B: nothing missing                                    []

== 5. Deleting a match removes its rows
before: score rows / overall rows of game 103                              [3,2]
after delete from matches where id=103: score rows / overall rows          [0,0]
a deleted player takes his rows away too (player 2: score rows before/after) [4]
   after delete from players where id=2                                    0

== 6. Counted games: guest, DNF line, player 5 in game 3415 are out
listCountedGames(until 3421): [match, player] oldest first                 [[101,1],[101,5],[3414,1],[3414,4],[3415,1],[3415,4],[3421,1],[3421,5]]
guest (3) in 3415? DNF member (2) in 3415? player 5 in 3415? player 5 in 3421? in 101? [false,false,false,true,true]
until 3414 only: matches                                                   [101,3414]
stored rows on a 3s game (900) and a DNF game (901) do not count           ok
listTitleSkaters(a): games in order                                        [101,3414,3415,3421]
  flags in 3415: [side, player, countsInOverall]                           [["us",1,true],["us",3,false],["us",5,false],["us",4,true]]
  3s game 900 and DNF game 901 present?                                    false

== 7. getMatchSkaters
3414: title / us players / opp ids                                         [1,[1,3,5,4],["e1","e3"]]
  (goalie, AI player 6 and DNF player 2 are not in "us"; the opponent goalie is not in "opp")
  a rating is a number: 75.50 ->                                           [75.5,"number","won",true,false]
  a line with no rating: rating stays null, not 0                          [null,null]
3s game 900 / DNF game 901 / unknown game 77777                            [null,null,null]

== 8. eanhl_app rights (default privileges of 0094, as `eanhl` applies 0097)
as eanhl_app: version (serial), 2 score rows (bigserial), 2 overall rows written [1,2,2]
as eanhl_app: TRUNCATE is denied (as everywhere)                           denied
control: with NO default privileges the same insert is denied              denied

ALL CHECKS PASSED
rc=0
```

### Ranking check on the export (`rank.out`; ids only)

`rows.csv` loaded into PGlite (437 games), the real `MEMBER_CONDITION` gives the same 11 members as `names.csv`, then the tool's own
`--new-version` back-fill for NHL 26 and NHL 27, compared with the approved `results.json`.

```
loaded { matches: 437, ours: 2404, opp: 1902, members: 11, ai: 2 }

== nhl26: back-fill took 3336 ms; version=1 games=119 scoreRows=1002 overallGamesSaved=108 lateGames=0
   versions of the title: [{"id":1,"is_active":true}]
   ranking vs approved report (stored copy after game 2696): players=9 same order=true same ranks=true same games=true
   worst gap: main Overall 0.0000, main parts 0.0000, position Overall 0.0000  (tolerance 0.05)
   ranking (id:rank:overall stored | report): 3:1:84.27|84.27  5:1:83.2|83.2  1:3:81.66|81.66  6:3:80.5|80.5  2:5:78.09|78.09  8:6:73.02|73.02  11:7:69.48|69.48
   not ranked (under 20 games, no number stored): 10(4) 12(14)

== nhl27: back-fill took 7213 ms; version=2 games=190 scoreRows=1684 overallGamesSaved=181 lateGames=0
   versions of the title: [{"id":2,"is_active":true}]
   ranking vs approved report (stored copy after game 3543): players=7 same order=true same ranks=true same games=true
   worst gap: main Overall 0.0000, main parts 0.0000, position Overall 0.0000  (tolerance 0.05)
   ranking (id:rank:overall stored | report): 3:1:86.95|86.95  1:1:86.75|86.75  5:3:82.75|82.75  2:4:81.5|81.5  6:5:79.98|79.98  11:6:71.42|71.42  8:7:69.52|69.52
   not ranked (under 20 games, no number stored):
== nhl26: games with score rows but no saved Overall after the back-fill: 0; the tool's own list: 0
== nhl27: games with score rows but no saved Overall after the back-fill: 0; the tool's own list: 0

== second back-fill (same version, calculated again)
   before: {"scores":[{"h":"47658cd89963773c14bfb25ff81591e7","n":2686}],"overalls":[{"h":"6f6dae6c683f462dc79ced47b578d534","n":7309}]}
   after:  {"scores":[{"h":"47658cd89963773c14bfb25ff81591e7","n":2686}],"overalls":[{"h":"6f6dae6c683f462dc79ced47b578d534","n":7309}]}
   identical rows (count and hash): yes
   storeGameSkill(game 3503): stored
   one game stored by the per-game path equals the tool's rows: yes

== bad numbers: {"nan_scores":0,"nan_overalls":0,"half_null":0,"main_null_over_minimum":0,"main_number_under_minimum":0,"null_ingredient":0}
ALL RANKING CHECKS PASSED
rc=0
```

### Timing run (`timing.out`)

437 invented games, 12 of our players (6 play each game), 260 opponent players, PGlite (WASM Postgres, in one process). The machine was
busy during the run (load average about 32 on 32 cores, an unrelated engine job), so these numbers are likely slower than a quiet run.

```
loaded: 437 games, 12 of our players (6 play each game: 5 skaters + goalie), 260 opponent players; 2622 our lines, 2622 opponent lines

whole back-fill (--new-version): 41420 ms  | games=437 scoreRows=4370 overallGamesSaved=437
  stored rows: { s: 4370, o: 20665 }
a pass with no new game (updateOveralls only), ms: 94 87 78 88 81
one new game (storeGameSkill + updateOveralls), ms:
┌─────────┬──────┬────────────────┬────────────────┬───────┐
│ (index) │ game │ storeGameSkill │ updateOveralls │ total │
├─────────┼──────┼────────────────┼────────────────┼───────┤
│ 0       │ 438  │ 8              │ 244            │ 252   │
│ 1       │ 439  │ 7              │ 257            │ 264   │
│ 2       │ 440  │ 10             │ 215            │ 225   │
│ 3       │ 441  │ 8              │ 256            │ 264   │
│ 4       │ 442  │ 6              │ 210            │ 216   │
└─────────┴──────┴────────────────┴────────────────┴───────┘
worst of 5 new games: 264 ms (limit 2000 ms)
late game (before game 300): store + rebuild of 144 games' Overalls: 20044 ms
```

- **Tried, no gain:** `rank.draws` was not lowered: one new game takes about 0.25 s, far under the 2 s limit.
- **Not done / not checked:**
  - No run on a real Postgres 16, no `psql` apply of 0097, no worker database suite (no Docker here).
  - The hooks in `ingest.ts` and `reprocess.ts` are checked by typecheck and reading, not by a run: `persistTransform` needs a database.
    What is tested is the piece they call (`skillStep`, `storeGameSkill`, `updateOveralls`) and the PGlite run of the real queries.
  - `skill-recompute` was run only for its argument errors (unknown argument, missing `--title`, no database). The code behind it
    (`recomputeTitle`) ran in PGlite with the real queries.
  - Nothing read the live database; no deploy.
  - Doubtful / for the Lead: (a) a late game (before game 300 of 437) rebuilds 144 games of Overalls and takes about 20 s in PGlite,
    inside the pass; rare, but the Lead may want a cap. (b) A game deleted by a quarantine leaves the later saved Overalls with its
    lines in them: run `skill-recompute --title <slug>` (calculate again) after a quarantine. (c) If `storeGameSkill` failed for one
    game (logged `[skill] game N failed`), it is stored again only by `reprocess` or `skill-recompute`; the Overalls after it leave
    that game out until then. (d) The tool and the worker should not run a back-fill at the same moment as a pass: a clash gives a
    logged key error, nothing is lost, and the next pass or run repairs it. (e) A game that has score rows but no counted member (before the first counted game of a title) would be asked for again
    each pass (one cheap query, nothing written). The export has none: after the back-fill no game lacks its Overalls.
- **Git state:** branch `work/skill-store` from main `6d4678fb` (no rebase needed: main has not moved); two commits (db, then worker + this file); the last hash is in the Lead's hand-over.

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
