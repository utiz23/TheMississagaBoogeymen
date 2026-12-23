# Task: Story editor: an AI that keeps the bots' story memory current

- **State:** Running
- **Lane:** Discord + Queries + Database + Web + Ops (compose line)
- **Risk:** high (migration 0099, AI that reads all of #chel, automatic posts)
- **Slug:** story-editor (branch `work/story-editor`, worktree `.claude/worktrees/story-editor`)
- **Operator approval:** 2026-12-23 (design "approved, write the plan"; plan "approved, start the task agent")
- **Operator gate before merge:** no. The dry run (plan Task 10) is in the Report before the merge; every live step
  after the merge is a separate operator OK (plan "Rollout")
- **Needs a deploy:** yes, later, by the Lead: backup, 0099, then `news`, `press`, `frontoffice`, `web` with
  `STORY_EDITOR=log`; one game night; then `on` (the operator's OK for each)
- **Model:** Opus (migration, AI prompts, posting rules)

## Goal and visible result

Build the [plan](../superpowers/plans/2026-12-23-story-editor.md) (Tasks 1-10) for the
[design](../superpowers/specs/2026-12-22-story-editor-design.md). When done, nothing changes on live: the switch
`STORY_EDITOR` defaults to `off`. The visible proof is the Task 10 dry run on the real 12-21 and 12-22 #chel history.

Use superpowers:subagent-driven-development inside this task: a fresh helper per plan task and a fresh reviewer before the
next one. Commit after each plan task.

## Paths

- **May edit:** every file the plan's "File map" and each task's **Files** list name, these in particular:
  `packages/db/migrations/0099_story_editor.sql` (new), `packages/db/src/schema/news-memory.ts`,
  `packages/db/src/schema/news-story-editor.ts` (new), `packages/db/src/news/memory/**`, `packages/db/src/news/reporters.ts`
  (the retired list only), `packages/db/src/queries/news-story-editor.ts` (new), `packages/db/src/queries/news-memory-sources.ts`
  (the feud input only), `packages/db/src/queries/__tests__/news-story-editor.test.ts` (new), `apps/discord/src/memory/**`,
  `apps/discord/src/news-main.ts`, `apps/discord/src/news/crude.ts`, `apps/discord/src/news/writer.ts`,
  `apps/discord/src/news/prompts.ts` (the crude rules only), `apps/discord/src/press/wire-replies.ts`,
  `apps/discord/src/press/cook.ts` (new), `apps/discord/src/press/gateway.ts` (the `cook` subcommand and its buttons),
  `apps/discord/src/front-office/story-drafts.ts` (new), `apps/discord/src/front-office/gateway.ts` (the `fo:story` buttons),
  `apps/discord/src/front-office-main.ts`, `apps/discord/src/front-office/media-run.ts` (the retired list, one line, if
  used), their test files, `apps/discord/package.json` (the `story-dryrun` script only),
  `apps/web/src/app/admin/press-box/memory/**`, `apps/web/src/app/admin/press-box/story-editor-actions.ts` (+ test),
  `docker-compose.yml` (the `STORY_EDITOR` lines only), `.env.example`, this task file
- **Shared paths needed (Lead OK required):** `packages/db/src/schema/index.ts`, `packages/db/src/queries/index.ts` (one
  export line each): Lead OK 2026-12-23
- **Must not touch:** everything else. Not the migration journal, not the skill/Overall files, not `ingest.ts`
- **Note:** the parked branches `work/press-card-a` and `work/press-game-day` also change `press/wire-replies.ts` (and
  game-day `press/gateway.ts`). Keep those edits small; the Lead handles the conflict when one of them merges.

## Checks

- **Checks (guide section 6):** `@eanhl/db` build, typecheck, test, and the new `dist/**` test files by name;
  `@eanhl/discord` typecheck and test; `web` typecheck and `test:unit` (no `web build`); worker typecheck (a db change);
  prettier on changed files; 0099 twice in PGlite
- **Evidence:** the test names per plan task; the PGlite table list; one Press Box screenshot (read-only tunnel); the Task
  10 dry run output and its cost

## Done when (written before the work starts)

- **Done when:** every test named in plan Tasks 1-10 exists and passes (the five Review Focus cases included); all checks
  pass; 0099 runs twice in PGlite; the dry run over #chel 12-21 18:00 to 12-23 00:00 (read-only) finds the 8 expected items
  of design section 7 (Stick suspended; Erb suspended then reinstated; Joey given the C; fafafooey99 signed; Beev sent
  down; Beev says he is on IR until the new year; Stick played 6 games on 12-22 while suspended; fafafooey99 joined the
  club), proposes no more than 3 automatic posts per night, and costs $0.50 or less per night. Reason: that night is the
  real case the operator named.
- **Not done if:** a fault in the editor can stop the memory pass, the news cycle, a game post or a press reply; any post
  can ping someone other than the member it replies to; `log` mode can post or DM; a "Leave me out" player can appear in an
  item or a draft; a slur can be posted.
- **Tolerance for the Verifier:** the 8 items: all present (wording free); automatic posts per night ≤ 3 exactly; cost
  ±50%.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an operator
decision is needed; a live write, deploy or anything irreversible comes next. The dry run reads live Discord history
(read-only) and the live database read-only: that is allowed.

## Log

- 2026-12-23 Lead5: task written from the approved plan. Resume: a task agent takes it.
- 2026-12-23 02:32 task agent: branch `work/story-editor` and worktree made from `main` e29f56c5; install and db, ea-client builds OK. State = Running.
- Ruling (Task 3): `load.ts` gets the destination from the writer (`game_article`, `night`, `week` = site; the rest = discord). Reason: the loader callers `news/store.ts` and `press/memory-db.ts` are not in "May edit".
- 2026-12-23 02:52 Plan Task 1 done (278f187d, c09a77a4): 0099 (CHECKs of event kind, source, trust and storyline kind widened; tables `news_story_editor_state`, `news_story_drafts`), Drizzle tables, types, queries. Tests: news-story-editor 12/12, news-memory-schema 11/11, db test 501/501. PGlite: 99 files applied, 0 failures; 0099 run 2 OK; same shape after run 1 and run 2. Ruling: `news-memory-schema.test.ts` is the test file of `schema/news-memory.ts`, so it is in "May edit". Follow-up for the Lead: the Undo audit kind `memory_event_undo` is not in `PRESS_BOX_AUDIT_KINDS` (`schema/news-press-box.ts`, not in "May edit"); no CHECK, so it works. Review: approved.
- 2026-12-23 03:14 Plan Task 2 done (f7b2c185, b913aa90): `editor/items.ts` (accept model items, the guards), `editor/facts.ts` (fact ends, played while out, new members, link proposals), `RETIRED_REPORTER_IDS` and no feud for a retired reporter. Tests: 31/31 editor, 188/188 memory. Review fix: a `games` fact now ends on the first night with a club game that ended after the post (the fact's own night can count; games before the post do not count); a junk item is dropped alone, never a throw. `detectNewMembers` has a 5th argument (title slug, title id, Chel role). Review: approved after 1 fix round.
- 2026-12-23 03:43 Plan Task 3 done (0f70e2d1, 741018ae): storylines `lore`, `new_member`, `fact_conflict`; memory knows its destination (site or Discord); reply gets 1 storyline; lore lines start "In the club's story:"; banter only for Discord writers (last 2 nights, 2 lines). Builder check: game posts are shown on /news ("The Wire", `news/cycle.ts:1322`, `apps/web/src/app/news/page.tsx:22`), so `game_post` = site. Review fix: `interview` = site too (its questions are printed in the site article). Discord writers with banter and chat quotes: reply, scrum. No golden hash changed. Tests: memory and editor 229/229, discord 2347/2347, web test:unit 1323/1323. Ruling: ending a `games` fact (set `expires_at`) is done in plan Task 6. Review: approved after 1 fix round.
- 2026-12-23 03:57 Plan Task 4 done (fb11eaaa, 5b3feb5c): wire replies (and addressed messages) may quote a member's crude #chel line as written; a slur still fails. A quote counts only when it is the whole stored line or at least 4 of its words in a row (review fix: a one-word "quote" passed before). The review rule keeps the ban on swearing aimed at a person, except as the member wrote it. Site prompts unchanged; no golden hash changed. Scrum is not wired (`press/asker.ts` is not in "May edit"); scrum keeps the old, stricter crude rule. Tests: discord 2358/2358. Review: approved after 1 fix round.
- 2026-12-23 04:20 Plan Task 5 done (d0b76dd2, 2b688a24): `memory/editor/read.ts` (read #chel after the cursor, oldest first, classify authors), `extract.ts` (one model call per batch of at most 60 messages; own posts are context only and have no ids; "Leave me out" players are not in the prompt and their names are masked), `write-beat.ts` (checked post text: numbers, slurs, mentions, length, left-out names). Review fix: a beat can point at a fact that is new in the same answer (`aboutSource`); left-out names are masked on the draft path. Ruling: model use is recorded as purpose `write`/`review` (the `news_ai_usage` purpose CHECK is in `schema/news.ts`, not in "May edit"); the editor's nightly spend is kept in `news_story_editor_state`. Follow-up for the Lead: purpose `story_editor`. Tests: discord 2393/2393. Review: approved after 1 fix round.
- 2026-12-23 05:06 Plan Task 6 done (f39bda00, f168b008, 5f48713c): `editor/actions.ts` (plan auto posts and drafts: cap 3 a night, welcome counts once, no welcome after a signing, at most 3 waiting drafts, cook drafts wait), `memory/editor/run.ts` (`runStoryEditor`: read, ask the model, save, end facts, conflicts, new members, link proposals, plan), the memory pass calls it before the detectors (a fault is logged, never thrown), `news-main.ts` switch `STORY_EDITOR` (default off) and a pass right after a post. Runs are kept apart by a database try-lock; spend is added in SQL; the cursor moves only after the items are saved. Review fix: a front-office beat or a beat that saves a fact always waits for a click (only the welcome posts by itself); a run stops new model calls after 90 s and each call times out after 60 s. New env var: `STORY_FO_BOT_IDS`. Tests: db editor and query 67/67, discord 2418/2418. Review: approved after 1 fix round.
- 2026-12-23 05:31 Plan Task 7 done (669bb6bb, 1045a544): the news service posts reporter drafts (`memory/editor/post-reporter.ts`); the frontoffice service posts front-office drafts and sends the GM one DM from Ray per waiting draft with Post and Skip (`front-office/story-drafts.ts`, `fo:story:*` buttons). A row is claimed (`queued`/`approved` to `posted`) before the send, so only one service posts it. No post pings anyone (`allowed_mentions: { parse: [] }`, a reply has `replied_user: false`). Nothing is sent in `log` mode or when the desk is in test mode. Follow-up fixes: the "Leave me out" check runs again before each post and DM (no send when the read fails); id writes get 3 tries; a click on an expired draft says "expired"; cook drafts get no DM. Follow-up for the Lead: the front-office step needs the `talks_on` switch (`service.ts` is not in "May edit"). Tests: discord 2446/2446, db query file 22/22. Review: approved.
- 2026-12-23 05:45 Plan Task 8 code done (49a38bb7): `/gm cook` with an optional `direction` (GM only; the reply is private; up to 3 drafts with Post and Skip; `off` runs nothing; `log` says nothing will post). The press service gets the editor from the same builder as the news service (`memory/editor/db-store.ts`). Tests: discord 2467/2467. Review: approved.
- **Blocked (one path):** `apps/discord/src/press-main.ts` (not in "May edit") needs 2 lines in `main()`, before `createRouter`: `const { pressCookDeps } = await import('./memory/editor/db-store.ts')` and `cook: pressCookDeps(deps, config, process.env)` in the `createRouter` arguments. Reason: a front-office boundary test forbids a lazy import from `press/gateway.ts`, so only the composition root can give the deps. Without these lines `/gm cook` replies "not set up" and runs nothing. I could not reach the Lead from here. I did not edit the file. Plan Tasks 9 and 10 do not need it, so I go on with them.
- 2026-12-23 06:03 Plan Task 9 done (5e32eb5a, d4a8b89a, ad568024): a "Story editor" section on `/admin/press-box/memory`: last 7 nights of items (kind, summary, why, source link, Undo), posts made, drafts waiting or logged, proposed Discord links with Confirm. Admin check first in both actions. Review fixes: a row that names a "Leave me out" player is hidden, and if a name read fails the whole list is hidden (fail closed); Confirm writes no link when the player or the Discord id already has a link. Without the 0099 tables (live today) the section shows a note and the page still works. Tests: web test:unit 1339/1339. Screenshot: not yet (next step). Review: approved after 2 fix rounds.
- 2026-12-23 06:27 Plan Task 10 code done (8c509886, 9d5582c8): `STORY_EDITOR: ${STORY_EDITOR:-off}` for news, press, frontoffice; `STORY_FO_BOT_IDS` for news and press; `.env.example`. Dry-run CLI `story-dryrun`: read only (the database URL must set `default_transaction_read_only=on` and `SHOW transaction_read_only` must answer `on`; a fetch guard refuses every Discord request that is not GET; every store write stays in memory; no usage row). It replays the window as passes every 30 min, each pass sees only what happened before its time. Tests: discord 2477/2477. Review: approved, then hardened.
- Resume: run the dry run (read only) and take the Press Box screenshot. Lead: OK or no for the 2 lines in `press-main.ts`.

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
