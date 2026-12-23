# Task: Story editor hardening before the rollout (Verifier notes)

- **State:** Running
- **Lane:** Discord (`apps/discord/src/memory/editor/`, `apps/discord/src/press-main.ts`) + Database (one list entry)
- **Risk:** medium (code that will post in #chel; no migration, no live step)
- **Slug:** story-editor-hardening (branch `work/story-editor-hardening`, worktree
  `.claude/worktrees/story-editor-hardening`)
- **Operator approval:** the story editor design and plan (2026-12-23). The fixes close the notes of the story editor
  Verifier (task [story editor](2026-12-23-discord-story-editor.md), Lead Log line). Started during the crunch night
  (operator via the engine Lead: "take initiative ... worst case scenario is I say no"). A "no" costs nothing: it stays on
  its branch
- **Operator gate before merge:** no. It goes live only with Q18 (the operator's OK)
- **Needs a deploy:** yes, with Q18: `news`, `press`, `frontoffice`
- **Model:** Opus

## Goal and visible result

Nothing visible. Six small fixes, so that the story editor fails safe when it goes live:

1. **`press` must not stop if the cook wiring fails.** In `apps/discord/src/press-main.ts` the lazy import of
   `./memory/editor/db-store.ts` and `pressCookDeps(...)` run outside a try. Put them in a try: on a failure, log one line
   and start the router without `cook` (then `/gm cook` answers "not set up", as before). Change nothing else in that file.
2. **The night spend limit must hold.** Today the $0.50 night limit (`STORY_NIGHT_LIMIT_USD`, `run.ts`) is checked before
   each call, so one call can pass it (about $0.04). Stop a call when the night spend plus that call's highest possible
   cost (its `max_tokens` at the model's output price, plus its input) would pass the limit. Same for the write reserve.
3. **A timed-out call counts.** Today its cost is not added. Add a cost for it (the highest possible cost of the call, as
   in 2), so the night total is never too low.
4. **Undo is a known audit kind.** Add `memory_event_undo` (`STORY_EDITOR_UNDO_AUDIT_KIND`) to `PRESS_BOX_AUDIT_KINDS`
   in `packages/db/src/schema/news-press-box.ts`, and update any test that lists the kinds. (The column has no CHECK; no
   migration.)
5. **The editor never reads its own post as news, even when `posted_message_id` was not saved.** When the save of the
   posted message id fails, a later run must still treat that post as its own: for example, a message from a reporter or
   front-office bot whose text equals a stored draft's text counts as an own post (context only, no items).
6. **No empty items.** Drop a banter, claim or fact item whose summary is empty or only a placeholder (the dry run had one
   "Placeholder removed" banter item).

## Paths

- **May edit:** `apps/discord/src/press-main.ts` (fix 1 only), `apps/discord/src/memory/editor/**` (code and tests),
  `packages/db/src/news/memory/**` (only if fix 5 or 6 lives there, and its tests), `packages/db/src/schema/news-press-box.ts`
  (one list entry), `packages/db/src/queries/news-story-editor.ts` (only if fix 5 needs a read), the tests that list the
  audit kinds (`packages/db/src/queries/__tests__/*press*`, `news-memory-schema.test.ts`), this task file
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** everything else; no migration; `docker-compose.yml`; `.env*`

## Checks

- `pnpm --filter @eanhl/db build`, typecheck, test; the dist query tests by name
  (`node --test packages/db/dist/queries/__tests__/<file>.test.js` for each changed file); `@eanhl/discord` typecheck and test;
  web typecheck (it imports the audit kinds); prettier on the changed files.
- **No paid model call of any kind** (operator rule 2026-12-23). No dry run. Tests use fakes only.
- PC limits: `nice -n 10`, at most 8 threads, about 6 GB RAM free.
- **Evidence:** a new test for each fix (name it in the Report) that fails before and passes after.

## Done when (written before the work starts)

- **Done when:** each of the 6 fixes has a test that failed before the fix and passes after; every check above passes;
  the existing story editor tests still pass.
- **Not done if:** a path outside "May edit" changed; a paid call was made; `press` can still stop because of the cook
  wiring; any run can spend more than $0.50 in a night in the tests.

## Stop conditions

Stop and write "Blocked" in the Log when a path outside "May edit" is needed, a fix needs a migration, or anything live
or paid comes next.

## Log

- 2026-12-23 Lead5: task written from the story editor Verifier notes (b, c, d, g) and the agent's follow-up
  (`memory_event_undo`). Resume: a task agent takes it.
- 2026-12-23 task agent: Running. Worktree `.claude/worktrees/story-editor-hardening`, branch `work/story-editor-hardening`.
