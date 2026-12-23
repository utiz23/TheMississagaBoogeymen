# Task: Story editor hardening before the rollout (Verifier notes)

- **State:** Verify (5 of 6 fixes done; fix 2 Blocked: it needs a Lead decision)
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
- 2026-12-23 task agent: fixes 1, 3, 4, 5 and 6 done, each with a test that failed first. No paid call.
- 2026-12-23 task agent: **Blocked (fix 2 only).** The rule as written stops the editor on Opus. Every call
  has `max_tokens` 16000 (`MAX_TOKENS` in `apps/discord/src/news/writer.ts`). At the Opus 5.5 output price
  ($20 per 1M) the output alone can cost $0.32. With the input, one call can cost about $0.35-0.40. So:
  (a) a read starts only when the night spend is at most about $0.10-0.15; (b) a beat text must fit under
  $0.30 (limit minus reserve), so no beat text can ever start. The fix that keeps the editor useful lets a
  request carry its own `maxTokens` (for example 4000 for the read, 1500 for a beat text and its review).
  That is `apps/discord/src/news/writer.ts`, outside "May edit". `callCeilingUsd` (fix 3) is ready for the
  guard. Resume: the Lead decides (writer.ts in the paths, or accept the soft limit), then fix 2 is about
  20 lines in `run.ts` plus a test.

## Report

**Branch head:** see the last commit on `work/story-editor-hardening` (the Report commit). Fix commits:
`590858ff` (1), `7579297f` (4), `128b1335` (6), `9df3da71` (5), `7e14db79` (3).

**The fixes:**

1. **`press` does not stop if the cook wiring fails.** New `apps/discord/src/memory/editor/press-cook.ts`
   (`loadPressCook`): the lazy import of `db-store.ts` and `pressCookDeps` run in a try. A failure logs one
   line (`[press] /gm cook is not set up: ...`) and gives no cook. `press-main.ts` calls it and starts the
   router without `cook` then (`/gm cook` answers "not set up"). Nothing else in `press-main.ts` changed.
   Tests: `press cook wiring: a failed import or build logs one line and gives no cook`,
   `press cook wiring: the real module gives the cook deps, nothing logged` (`press-cook.test.ts`).
2. **Night limit with the highest possible cost: Blocked** (see the Log). Not done.
3. **A timed-out call counts.** `run.ts`: a call that times out adds `callCeilingUsd(req)` to the night
   spend and the run's spend (16000 output tokens at the model's output price, plus the input at 1 token
   per 2 characters + 1000, at the dearer of the input and cache-write prices; an unknown model is priced
   as Opus). No usage row is written for it (its real usage is not known), so the monthly total does not
   include it. Tests: `a timed-out call adds its highest possible cost to the night spend`,
   `the highest possible cost uses the max_tokens of the real model call` (it reads `MAX_TOKENS` from
   writer.ts, so a change there fails the test). Changed test: `a call that times out every time counts
too` now names Haiku, so its three time-outs stay under the night limit (on Opus, two time-outs end the
   night).
4. **Undo is a known audit kind.** `memory_event_undo` added to `PRESS_BOX_AUDIT_KINDS`. No test listed the
   full set (they check single kinds). Test: `story editor: the undo audit kind is a known audit kind`
   (`news-memory-schema.test.ts`).
5. **Own post without `posted_message_id`.** `read.ts`: a reporter or front-office bot message whose text
   (trimmed, spaces folded: `ownTextKey`) equals the body of a `posted` or `failed` draft of the last 14
   days is own (context only, no items). `run.ts` reads those bodies with the existing `listDrafts`; no
   new query. A member who quotes the text is still read. Tests: `a bot message with the text of a stored
draft is own, even without its message id` (`read.test.ts`), `an own post whose message id was not
saved is still read as own (its text)` (`run.test.ts`).
6. **No empty items.** `packages/db/src/news/memory/editor/items.ts`: an item (banter, claim or fact) whose
   summary is punctuation only or only a placeholder ("Placeholder removed", "[placeholder]", "N/A", "TBD",
   "(none)", "Removed.") is dropped (`empty summary: a placeholder`). A real summary that uses the word is
   kept. Test: `an empty or placeholder summary drops the item, for every kind` (`items.test.ts`).

**Checks (all on the branch, no paid call, no dry run):**

- `pnpm --filter @eanhl/db build`: pass. db typecheck: pass. db test: 501/501.
- Dist tests by name: `news-memory-schema` 12/12, `news-story-editor` 22/22, `news/memory/editor/items`
  14/14 (the db test script does not run it), `actions` 15/15, `facts` 18/18; every `press-*` file passes
  (8, 17, 11, 13, 16, 15, 3).
- `@eanhl/discord` typecheck: pass. test: 2513/2513.
- web typecheck: pass.
- Prettier on every changed file: clean.
- Paths: every changed file is in "May edit". Main had no new commits, so no rebase was needed.
