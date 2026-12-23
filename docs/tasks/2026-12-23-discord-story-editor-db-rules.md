# Task: Story editor: items must pass the database rules (first live run failed)

- **State:** Deployed 2026-12-23 15:49 (`news`, `press`, `frontoffice`; `STORY_EDITOR=log`)
- **Lane:** Discord + Database (`apps/discord/src/memory/editor/`, `packages/db/src/news/memory/`)
- **Risk:** medium (code that runs on live; no migration)
- **Slug:** story-editor-db-rules (branch `work/story-editor-db-rules`, worktree `.claude/worktrees/story-editor-db-rules`)
- **Operator approval:** Q18 rollout "All 3, editor in log" (2026-12-23 14:15). This fixes the fault that stopped it
- **Operator gate before merge:** no. The redeploy of `news` (and `press`/`frontoffice` if their code changes) and the
  switch back to `log` need the operator's OK
- **Needs a deploy:** yes: `news` (and the services whose code changes), then `STORY_EDITOR=log` again
- **Model:** Opus

## What happened

2026-12-23 14:24 MDT, first live run in `log` mode. The model gave a banter item "Ray tells Beev his IR seat is in
Oregon" with no subject. The insert into `news_memory_events` failed on
`news_memory_events_subject_check`: `CHECK (cardinality(subject_player_ids) > 0 OR subject_club OR subject_reporter IS NOT NULL)`.
One bad item made the whole run fail (spend $0.0961, nothing saved, cursor not moved). The run would repeat every 30
minutes and pay each time. The Lead switched `STORY_EDITOR=off`. The tests and the dry run used an in-memory store, so no
database rule was checked. The log line cut the error at 200 characters, so the cause was only in the database log.

## Goal

1. **No item reaches the database that breaks a rule.** Find every CHECK, NOT NULL and foreign key on the tables the
   editor writes (`news_memory_events`, `news_story_drafts`, `news_story_editor_state`, and any other) in the migrations
   (0091, 0092, 0099 and later). For each rule an item could break, the item gate (or the save) must fix or drop that item
   before the insert. For this case: an item with no player, club or reporter subject is dropped (or given a subject only
   when one is certain, e.g. a named member in the message; your call, write it in the Log).
2. **One bad item never fails the run.** If a single insert still fails, that item is dropped and logged, the others are
   saved, and the cursor moves as the plan says. A database outage still stops the run as before (no cursor move).
3. **A real-database test.** A test that applies the migrations to PGlite (`@electric-sql/pglite`, as the earlier tasks did
   in a scratch folder; if it can live in the repo test set without a new dependency, put it there, else write the
   evidence in the Report) and saves one item of every kind the editor makes (fact, claim, banter, conflict, new member,
   drafts, state), including the failing case above. It must fail before the fix and pass after.
4. **The log shows the cause.** The "run failed" line includes the database error's message and constraint name (no data
   values from members' chat), not only the first 200 characters of the SQL.

## Paths

- **May edit:** `apps/discord/src/memory/editor/**`, `packages/db/src/news/memory/**`,
  `packages/db/src/queries/news-story-editor.ts`, `packages/db/src/queries/__tests__/news-story-editor.test.ts`, their test
  files, this task file
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** migrations (no new migration), `docker-compose.yml`, `.env*`, everything else

## Checks

- db build, typecheck, test; the changed dist query tests by name; discord typecheck and test; web typecheck; prettier.
- **No paid model call of any kind.** No dry run against the model. PGlite only, no live database writes.
- PC limits: `nice -n 10`, at most 8 threads.

## Done when (written before the work starts)

- **Done when:** the PGlite test saves one item of every kind and the failing banter case without an error (the bad item
  dropped or fixed); a run with one item that breaks a rule saves the rest; the log line names the constraint; all checks
  pass.
- **Not done if:** any rule on those tables can still fail the whole run from model output; a paid call was made.

## Log

- 2026-12-23 Lead5: task written after the first live run failed (see "What happened"). Resume: a task agent takes it.
- 2026-12-23 task agent: State Running. Worktree `.claude/worktrees/story-editor-db-rules`, branch
  `work/story-editor-db-rules`. Resume: read the rules in 0091/0092/0099, write the failing PGlite test.
- 2026-12-23 14:35 task agent: PGlite script written first (scratch folder); on `main` code it fails 11 of 14 checks and
  shows the live fault (run stopped by `news_memory_events_subject_check`, nothing saved, cursor not moved, the log line
  is SQL text). Ruling for goal 1: an item about characters only is **dropped**, never given a subject: the gate has no
  certain player (the model gave none, and a name in the text is a guess), and `subject_club` would make a joke a club
  event.
- 2026-12-23 14:49 task agent: fix commit `c8c49d2b` (rebased on `main` `8b1f3140`). All checks pass (Report). PGlite
  18 of 18. State Verify. Resume: Lead check, then the redeploy and `STORY_EDITOR=log` with the operator's OK.
- 2026-12-23 14:58 Lead5: 14 paths, all in "May edit". Checks re-run at a285eafe: db build, test 501/501, editor dist tests 56/56, query 26/26; discord typecheck, test 2526/2526; web typecheck; prettier: pass. Verifier (own PGlite check, all 99 migrations, the app's postgres-js/drizzle client, no paid calls): **pass with notes**. 24/24 pass on the branch (the same script on main: 4/12, reproduces the live fault). 7 good + 14 bad memory rows in one batch: good saved, bad dropped with the rule name, no throw; drafts 4 good / 13 bad likewise; full `runStoryEditor` in log mode with the real store: saves, drops and logs the character-only item, cursor moves; outage stops the run, no cursor move. Every CHECK and NOT NULL covered by `db-rules.ts`; FKs, bad jsonb and duplicates by the one-row retry / ON CONFLICT. Log line shows code, constraint, table; no SQL, no values. Notes: (a) a lone surrogate in jsonb is caught only by the retry (works); (b) log mode lists a draft the database refused (cosmetic); (c) state writes and `addFactSource` are not row-checked (not model output; as before); (d) saves run outside the run-lock transaction (as before). Merged --ff-only. Resume: operator OK for Q19.
- 2026-12-23 15:49 Lead5: operator "yes, redeploy and switch to log" (Q19). No game in progress. HE `git pull` to `ab00844f`; `news`, `press`, `frontoffice` tagged `:rollback-he-2026-12-23-pre-dbrules`, built; `.env` `STORY_EDITOR=log`; up (all profiles); 0 restarts. First run: 5 items saved (story_fact 2, claim 1, chat_banter 2), 1 draft `logged` (nothing posted, no DM), $0.1759; night spend 0.2720 (with the failed 14:24 run). Members list 403 (Server Members Intent off, expected). Way back: `STORY_EDITOR=off` + recreate the 3 services; full: retag `:rollback-he-2026-12-23-pre-dbrules`.

## Report

### The rules the editor's rows must pass, and how the code handles each now

Tables the editor writes: `news_memory_events` (items, conflicts, new members), `news_story_drafts`,
`news_story_editor_state`. Migrations 0091 and 0099 define them; 0092 only adds claim switches and
`news_memory_claim_runs` (the editor does not write it); no migration after 0099 touches them (a test checks this).
The rules are now in code in `packages/db/src/news/memory/editor/db-rules.ts` (`memoryEventRuleProblem`,
`storyDraftRuleProblem`), pinned to the SQL text of 0091 and 0099 by `db-rules.test.ts`.

| Table, rule                                                              | Can model output break it?                                       | Now                                                                                                                     |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| events `subject_check` (player, club or reporter)                        | **Yes: the live fault.** The gate took "characters" as a subject | Gate: characters alone are no subject, item dropped ("no subject: characters only"). Rule check again before the insert |
| events `kind`, `source`, `trust` CHECKs                                  | No (code sets them)                                              | Rule check before the insert                                                                                            |
| events `reporter_check`                                                  | Model gives the reporter; the gate checks the list               | Same list in the rule check                                                                                             |
| events `summary_check` 1 to 240 code points                              | Model text; the gate checked 240                                 | Rule check (code points, as `char_length`)                                                                              |
| events `importance_check` 1 to 5                                         | No (code)                                                        | Rule check                                                                                                              |
| events NOT NULL columns, `night` (date), `occurred_at`, `expires_at`     | A bad date from the reader                                       | Rule check (valid date, real day)                                                                                       |
| events `subject_player_ids` int4[]                                       | Model ids; gate checks known ids                                 | Rule check (int4)                                                                                                       |
| events text and `data` jsonb: no U+0000 (SQLSTATE 22021 / 22P05)         | Yes (model text, `why`, characters)                              | Rule check: NUL in summary or any data string drops the item                                                            |
| events FK `game_title_id`, FK `match_id`                                 | No (code sets null or a read id)                                 | Shape checked; a missing row is caught at the insert (below)                                                            |
| events UNIQUE `dedupe_key`                                               | Repeats                                                          | `ON CONFLICT DO NOTHING` (as before)                                                                                    |
| drafts `night_check`, `origin_check`, `status_check`, `author_check`     | Author from the model (checked in extract)                       | `storyDraftRuleProblem` in the run before `insertDrafts`, and in `saveEditorDrafts`                                     |
| drafts `body_check` 1 to 2000, `why_check` at most 300, NUL in text      | Body is model text                                               | Same; a bad draft is dropped and logged ("draft not saved (<author>): <rule>")                                          |
| drafts `fact_to_save` jsonb                                              | A gate draft                                                     | Checked with the event rules                                                                                            |
| state `single_row_check`, `numeric(8,4)` spend, int[] members            | No (code)                                                        | Unchanged: `checkState`, `least(..., 9999.9999)`, positive-integer check (already there)                                |
| `news_memory_storylines` (written by the memory pass from editor events) | No: title cut to 80, angle empty                                 | Read only, not changed (not in the PGlite script)                                                                       |

Saves (goal 2): new `insertEditorMemoryEvents` and `saveEditorDrafts` (`packages/db/src/queries/news-story-editor.ts`).
A row that breaks a rule is dropped before the insert. If the database still refuses a batch for a row's fault
(SQLSTATE class 22 or 23, e.g. a foreign key), each row is tried alone and only the refused one is dropped, with its
constraint name. Any other error (lost connection, timeout, no Postgres error) throws, so the run stops before the
cursor moves (as before). The run (`run.ts`) uses them through the store (`db-store.ts`), logs each dropped row as
`[story] item not saved (<kind>): <rule>` (no text), and gives no welcome or beat for an item that was not stored.
`insertMemoryEvents` and `insertDrafts` (other callers) are unchanged.

Log (goal 4): `describeError` reads the Postgres error inside Drizzle's wrapper: code, constraint, table, column and the
server message with every quoted value masked. Never `detail` (it holds the row), never the SQL or its parameters
(Drizzle's message holds both, and the parameters hold chat text). Live case now logs:
`[story] run failed: database error 23514 (constraint news_memory_events_subject_check, table news_memory_events): new row for relation "news_memory_events" violates check constraint "news_memory_events_subject_check"`.
An outage logs e.g. `database query failed (CONNECTION_CLOSED)`. The same text is used for "night spend not stored" and
"memory read failed".

Fakes: `FakeStore` (run-fakes.ts) and the dry-run store now drop rows that break the rules, as the real store does;
`FakeStore.insertDrafts` refuses a bad draft, as the database would. So the in-memory tests and the dry run check the
rules too.

### Tests (written first; each failed before its fix)

- `packages/db/src/news/memory/editor/items.test.ts`: "an item whose only subject is a character is dropped
  (news_memory_events_subject_check)"; "every draft the gate gives passes the database rules; a NUL in the text drops
  the item".
- `packages/db/src/news/memory/editor/db-rules.test.ts` (new, 7 tests): each rule names its constraint; good rows of
  each subject kind and each draft origin/author pass; "the mirrored rules are the ones in migrations 0091 and 0099";
  wrapped Postgres error gives code and constraint, never SQL or values; quoted values masked (postgres-js and PGlite
  error shapes); an outage is not a row rule.
- `packages/db/src/queries/__tests__/news-story-editor.test.ts`: `insertEditorMemoryEvents` drops a bad row before the
  insert; a rule the code cannot see fails one row, the others are saved; an outage still throws; `saveEditorDrafts`
  drops a bad draft, the others are saved in order.
- `apps/discord/src/memory/editor/run.test.ts`: "the live case: a banter about a character only is dropped, the rest is
  saved, the cursor moves"; "the fake store keeps the database rules"; "one item the database refuses is dropped and
  logged; the others are saved and the cursor moves"; "a new member whose event is refused gets no welcome"; "a
  database outage at the save stops the run, the cursor stays, the log names the cause only"; `"run failed" names
the database error and its constraint, never SQL or values`; "a draft that breaks a rule is dropped and logged before
  the insert; the run goes on".
- `apps/discord/src/memory/editor/dryrun.test.ts`: the dry-run store drops a row with no subject.

### PGlite (goal 3; `@electric-sql/pglite` 0.6.4 + `pglite-socket` 0.3.5 in the scratch folder only, not the repo)

Script: `/tmp/claude-1000/s/058630686788/scratchpad/pglite/story-db-rules.ts` (run: `node story-db-rules.ts <worktree>`).
All 99 migration files in order (only 0094's `GRANT CONNECT ON DATABASE` block left out: PGlite cannot run it). The
production driver (postgres-js) over the socket; invented data only; no model, no Discord. Part 1 runs
`runStoryEditor` with the real DB store (`createDbEditorStore`; roster, levels, nights from the fakes; the run lock is a
plain call because PGlite has one session) on a batch with a story fact, a "he says", a banter and the live-case banter.
Part 2 saves one of every kind (story_fact, claim, chat_banter with player, club and reporter subjects, fact_conflict,
member_joined; drafts auto/tap/cook, reporter and front office, with a fact to save; every state column). Part 3: one
foreign-key fault in a batch of three. Parts 4 and 5 (after the fix only): the log text of a real refused insert, and an
outage.

Before the fix (`main` code):

```
migrations: 99 of 99 applied
  log: [story] run failed: Failed query: insert into "news_memory_events" ("id", "dedupe_key", "kind", "source", "trust", "occurred_at", "night", "match_id", "game_title_id", "subject_player_ids", "subject_club", "subject_repor
  result: saved 1, drafts 0, stopped error
  events by kind: [{"kind":"member_joined","n":1}]
FAIL run: not stopped by an error (stopped error)
FAIL run: story_fact, claim, chat_banter and member_joined saved
PASS run: the character-only banter is not saved
FAIL run: the cursor moved to the last message (cursor null)
FAIL run: drafts saved
FAIL run: the dropped item is logged with its reason
FAIL run: no log line holds SQL text
  gate: 6 drafts, dropped []
  to save: story_fact, claim, chat_banter, chat_banter, chat_banter, chat_banter, fact_conflict, member_joined
  save threw: 23514 news_memory_events_subject_check new row for relation "news_memory_events" violates check constraint "news_memory_events_subject_check"
  save: null
FAIL every kind: one save of the batch does not throw
FAIL every kind: story_fact, claim, chat_banter, fact_conflict, member_joined saved
FAIL every kind: club and reporter banter saved
PASS drafts: every origin and author kind saved ([1,2,3,4])
PASS state: cursor, members, proposals and spend saved
  save threw: 23503 news_memory_events_game_title_id_fkey
  save: null
FAIL one bad insert: the other two are saved
FAIL one bad insert: dropped with its constraint name

3 of 14 checks pass
```

After the fix:

```
migrations: 99 of 99 applied
  log: [story] item 3 dropped: no subject: characters only (the database needs a player, the club or a reporter)
  log: [story] log mode: would post as ray (auto): In the club story Stick Menace sits. Gord has notes.
  log: [story] log mode: would post as barlow (auto): In the club story Stick Menace sits. Gord has notes.
  log: [story] log mode: would post as pettibone (auto): In the club story Stick Menace sits. Gord has notes.
  log: [story] run: 4 item(s) saved, 3 draft(s), $0.0560
  result: saved 4, drafts 3, stopped null
  events by kind: [{"kind":"chat_banter","n":1},{"kind":"claim","n":1},{"kind":"member_joined","n":1},{"kind":"story_fact","n":1}]
PASS run: not stopped by an error (stopped null)
PASS run: story_fact, claim, chat_banter and member_joined saved
PASS run: the character-only banter is not saved
PASS run: the cursor moved to the last message (cursor 1000000000000000002)
PASS run: drafts saved
PASS run: the dropped item is logged with its reason
PASS run: no log line holds SQL text
  gate: 5 drafts, dropped [{"index":5,"why":"no subject: characters only (the database needs a player, the club or a reporter)"}]
  to save: story_fact, claim, chat_banter, chat_banter, chat_banter, fact_conflict, member_joined
  save: {"inserted":7,"existing":0,"dropped":[]}
PASS every kind: one save of the batch does not throw
PASS every kind: story_fact, claim, chat_banter, fact_conflict, member_joined saved (chat_banter,claim,fact_conflict,member_joined,story_fact)
PASS every kind: club and reporter banter saved
PASS drafts: every origin and author kind saved ([4,5,6,7])
PASS state: cursor, members, proposals and spend saved
  save: {"inserted":2,"existing":0,"dropped":[{"dedupeKey":"p3:b","kind":"chat_banter","why":"news_memory_events_game_title_id_fkey"}]}
PASS one bad insert: the other two are saved
PASS one bad insert: dropped with its constraint name
  run-failed text: database error 23514 (constraint news_memory_events_subject_check, table news_memory_events): new row for relation "news_memory_events" violates check constraint "news_memory_events_subject_check"
PASS log: names the code and the constraint
PASS log: no SQL and no value of the row
PASS log: a refused row is a row rule, not an outage
  outage text: database query failed (CONNECTION_ENDED)
PASS outage: the save throws (the run stops, the cursor stays)

18 of 18 checks pass
```

### Checks (at `c8c49d2b`)

- `pnpm --filter @eanhl/db build`: ok. `typecheck`: ok. `test`: 501/501 (its glob does not reach
  `news/memory/editor/*` or `queries/__tests__/*`), so by name: `dist/news/memory/editor/*.test.js` 56/56,
  `dist/queries/__tests__/news-story-editor.test.js` + `news-memory*.test.js` 115/115.
- `@eanhl/discord` typecheck: ok. test: 2526/2526.
- `web` typecheck: ok. `@eanhl/worker` typecheck: ok.
- Prettier: every changed file clean. `pnpm format:check` is red repo-wide on files this task does not touch (same as
  `main`).
- ESLint on the changed files alone: no new finding except the repo's old `dot-notation` / `no-confusing-void-expression`
  drift (same pattern as the code around it).
- No paid model call, no live database access, no Discord call, no push.

### For the Lead

- Deploy: the change is in `@eanhl/db` and the editor code that `news` (30-minute pass), `press` (`/gm cook`) and
  `frontoffice` (draft buttons) load. Then `STORY_EDITOR=log` again (operator's OK).
- Branch head: `work/story-editor-db-rules` (fix `c8c49d2b`, this Report on top).
