# Task: Story editor: items must pass the database rules (first live run failed)

- **State:** Running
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
