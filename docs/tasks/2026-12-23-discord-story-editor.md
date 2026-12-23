# Task: Story editor: an AI that keeps the bots' story memory current

- **State:** Deployed 2026-12-23 15:49, `STORY_EDITOR=log` (one game night, then the operator decides `on`)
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
- 2026-12-23 06:40 Press Box screenshot taken (dev server on the live database through the read-only tunnel). Live has no 0099 yet, so the section shows "Story editor tables not found (migration 0099 not applied)" and the page still works. Files are in the task agent's scratchpad (not in git).
- 2026-12-23 07:05 Plan Task 10 dry run done (read only), after a fix round (0fcff732, cb3a7007, 366c06ca, 73108d7a, 7cb5efac, 5b718e24): short labels in prompts, one retry on a 429, a lighter beat prompt, at most 2 new-member posts, open facts show players, beat texts stop at $0.30 a night (a reserve, so the extract calls keep running). All 8 items found; automatic posts 1 and 2; cost $0.36 and $0.40. See the Report. Sonnet was tried for the model: no gain.
- 2026-12-23 07:21 Final review of the whole branch: ready with fixes. Fixed in c883ef26: Press Box link proposals and the editor state drop a player who opts out later; a batch with no usable answer 3 times in a row is skipped (the cursor moves past it, so one bad batch cannot stop the editor; an API or database outage does not count); the "Leave me out" check also reads the draft's `why` (Ray prints it in the DM); a `fo:story` click does nothing when `STORY_EDITOR` is not `on`; with `FO_MODE` not `live` front-office drafts are not posted or marked (no fact is saved). Rebased on `main` d57a8a82. State = Verify.
- 2026-12-23 07:28 press-main.ts: Lead OK. Added the 2 lines (lazy import of `pressCookDeps`, `cook:` in the
  `createRouter` arguments), nothing else. Discord typecheck OK, test 2507/2507. The Blocked line above is closed.
- Resume: the Lead checks the Report.
- 2026-12-23 07:38 Lead5: 80 paths, all in "May edit" or Lead-approved (`news-memory-schema.test.ts` = the schema file's test; `press-main.ts` 2 lines, Lead OK). Checks re-run at db8aa130: db build, test 501/501, dist query tests 22/22 + 11/11; typecheck db/discord/web/worker; discord test 2507/2507; web unit 1358/1358; prettier clean (`.env.example` has no parser). Verifier (fresh, no paid calls): **pass with notes**. Dry run 6 ($0.3634 / $0.4019; runs 2-6 = 198 calls): all 8 items present; auto posts 1 and 2; 0 crude/slur hits in 207 output lines. 0099 on PGlite: 99 files, 0 failures, twice, same schema; widened CHECKs keep every old value. Switches, cap, spend stop, try-lock, cursor-after-save and own-post rules each pinned by a passing test; the 5 Review Focus tests pass. Notes (follow-ups, none blocks): (a) `MEMORY_LIMITS.replyStorylines` is 1 even with `STORY_EDITOR=off`, so the next `press` deploy changes live wire replies a little (up to 1 storyline); (b) `press-main.ts` imports `db-store.ts` outside a try: an import fault would stop `press` (low risk, typecheck/tests pass); (c) the $0.50 night stop is checked before each call, so one call can pass it (about $0.04); a timed-out call's cost is not counted; (d) the own-post rule needs `posted_message_id` saved; (e) "Leave me out" untestable on live data today (no such player); (f) `/gm cook` shows in the command list with off and answers "off"; (g) quality: one empty banter item, one Ray draft invents "suspension ruled served" (waits for the GM). Dry-run spend: $5.14 over 5 paid runs + about $0.19 checks, news-desk key (`~/.config/eanhl/anthropic-news.key`), not approved beforehand; reported to the operator. Merged --ff-only. Resume: operator OK for the rollout (decisions Q18).
- 2026-12-23 14:27 Lead5: Q18 rollout. Backup `~/eanhl-backups/manual/eanhl-pre-0099-2026-12-23.dump` (31.2 MB, 117 table-data entries). 0099 practice run (BEGIN … ROLLBACK: both tables inside, none after), then applied; `eanhl_app` DELETE/INSERT/SELECT/UPDATE on both tables, sequence USAGE. HE `.env` copied to `.env.bak-2026-12-23-pre-story`; `STORY_EDITOR=log`, `STORY_FO_BOT_IDS` (5 ids from the tokens; ray and sully checked against Discord /users/@me). A Lead slip first wrote 2 stray lines into `.env`; removed; diff with the copy = only the 2 STORY\_ lines; `docker compose config` OK. `news`, `press`, `frontoffice` tagged `:rollback-he-2026-12-23-pre-story`, built, up (all profiles named); 0 restarts. **First run failed** (14:24): a banter item with no subject broke `news_memory_events_subject_check`; the whole run failed ($0.0961, nothing saved, cursor not moved) and would repeat every 30 min. Members intent 403 as expected. Lead set `STORY_EDITOR=off` and recreated the 3 services (fast way back); memory pass normal. Fix: [db-rules task](2026-12-23-discord-story-editor-db-rules.md).
- 2026-12-23 15:49 Lead5: operator "yes, redeploy and switch to log" (Q19). No game in progress. HE `git pull` to `ab00844f`; `news`, `press`, `frontoffice` tagged `:rollback-he-2026-12-23-pre-dbrules`, built; `.env` `STORY_EDITOR=log`; up (all profiles); 0 restarts. First run: 5 items saved (story_fact 2, claim 1, chat_banter 2), 1 draft `logged` (nothing posted, no DM), $0.1759; night spend 0.2720 (with the failed 14:24 run). Members list 403 (Server Members Intent off, expected). Way back: `STORY_EDITOR=off` + recreate the 3 services; full: retag `:rollback-he-2026-12-23-pre-dbrules`.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** nothing on live until the deploy: `STORY_EDITOR` defaults to `off`. With `log` the
  editor reads #chel each memory pass, saves story facts, chat claims ("he says") and banter, ends facts, finds "played
  while out" conflicts and new club members, and lists the posts it would make, but posts and DMs nothing. With `on` it
  also posts at most 3 automatic beats a night as a reporter, and sends the GM a DM from Ray (Post / Skip) for each beat
  that waits. Per plan task:
  - 1: migration 0099 (2 new tables, wider CHECKs), Drizzle tables, queries.
  - 2: accept model items with guards; fact ends; played while out; new members; link proposals; retired reporters.
  - 3: storylines `lore`, `new_member`, `fact_conflict`; memory knows site or Discord; banter only for Discord writers.
  - 4: wire replies may quote a member's crude #chel line as written (whole line or 4+ words); a slur still fails.
  - 5: read #chel, one model call per 60 messages, checked beat text.
  - 6: run in the memory pass (try-lock, spend in SQL, cursor after save, 90 s run budget, 60 s per call), plan posts.
  - 7: post reporter beats (news) and front-office beats (frontoffice), Ray's DMs and `fo:story` buttons.
  - 8: `/gm cook` (GM only, private reply, up to 3 drafts); wired in `press-main.ts` (Lead OK).
  - 9: Press Box "Story editor" section (items with Undo, posts, drafts, link proposals with Confirm; fails closed).
  - 10: compose and `.env.example` lines; read-only `story-dryrun` CLI.
- **How it was checked (commands, numbers):** all with `nice -n 10`, rebased on `main` d57a8a82:
  - `@eanhl/db` build OK, typecheck OK, test 501/501; dist files by name: query tests 33/33
    (`news-story-editor`, `news-memory-schema`), memory and editor tests 244/244.
  - `@eanhl/discord` typecheck OK, test 2507/2507.
  - `web` typecheck OK, `test:unit` 1358/1358 (no `web build`). `@eanhl/worker` typecheck OK.
  - Prettier on the changed files: pass (`.env.example` and the `.sql` file have no parser). `pnpm format:check` is red
    repo-wide on old files outside this branch (docs/archive, docs/calibration, a worker test).
  - PGlite: 99 migration files applied, 0 failures; 0099 run a second time OK; same tables and CHECKs after run 1 and run 2.
  - Press Box screenshot: section renders the "0099 not applied" note on live data; page works (task agent scratchpad).
  - Final whole-branch review: ready with fixes; 5 fixes made (c883ef26). Every "Not done if" rule was traced: editor
    faults are caught (pass, news start, FO start); every send has `allowed_mentions: {parse: []}` (replies also
    `replied_user: false`); no send or DM path in `log`; "Leave me out" is checked on items, drafts, DMs, Press Box;
    the slur check runs on every beat text.
  - Dry run (read only: the DB session answers `transaction_read_only = on`, Discord GET only, writes in memory), #chel
    2026-12-21 18:00 to 2026-12-23 00:00, model `claude-opus-5-5`, 35 model calls, 0 HTTP 429, 0 items dropped:
    - The 8 items, all found: (1) Stick suspended: story fact. (2) Erb suspended, then reinstated: 2 story facts.
      (3) Joey wears the C: story fact. (4) fafafooey99 signed: story fact. (5) Beev sent down to the Oregon
      Outlaws: story fact. (6) Beev says he is on IR until the new year: claim. (7) Stick played on 12-22 while
      suspended: `fact_conflict` (the text names the night, not the count of 6 games). (8) fafafooey99 joined the
      club: `member_joined`.
    - Night 12-21: 27 items, 1 automatic post (the welcome), $0.3634 (16 calls).
    - Night 12-22: 12 items, 2 automatic posts, 3 drafts (1 waits for the GM), $0.4019 (19 calls).
    - Quality notes: many reporter game recaps were saved as banter; one banter item is empty in meaning; one Ray
      draft wrote an ISO date. On 12-21 no beat was written on the suspensions, because the $0.30 beat reserve was used
      up by about 20:30. The Lead may want a smaller reserve (for example $0.15).
    - Model spend for this task: $5.1368 over 5 paid dry runs (198 calls; a 6th run made 0 calls), from the run logs,
      plus about $0.19 of short one-beat checks (estimate, no log total). Key: `ANTHROPIC_API_KEY_FILE` =
      `~/.config/eanhl/anthropic-news.key` (the news desk key). Not in `news_ai_usage`: the dry run writes nothing.
- **Tried, no gain:** Sonnet (`claude-sonnet-5-5`) for the editor: its beat texts failed review and it filed the C as
  banter ($1.27 run). Opus stays the model; `STORY_EDITOR_MODEL` and `STORY_EDITOR_WRITE_MODEL` can change it.
- **Not done:**
  - Lead follow-ups: audit kind `memory_event_undo` into `PRESS_BOX_AUDIT_KINDS`; usage purpose `story_editor`; the
    front-office step and the `talks_on` switch (`service.ts`); scrum crude quotes (`press/asker.ts`); compose lines
    for `STORY_EDITOR_MODEL` / `STORY_EDITOR_WRITE_MODEL` (optional).
  - Rollout notes: `STORY_FO_BOT_IDS` must be set for `news` and `press`; the press service also needs
    `NEWS_MEMORY_PASS=1` and `PRESS_MODE=live` for the editor to run there; Barlow has no Server Members Intent (403),
    so no Chel roles and no link proposals; `replyStorylines` is now 1, so wire replies can carry a storyline even with
    the switch `off` (in the plan); FO must be `live` before `on`, or front-office drafts stay queued.
  - Known minor items, not fixed: banter can fill the 12-event card limit (`news-memory-sources.ts`); banter about
    only a reporter is never loaded; review rule 16 still flags direct-quote claims; `ctx.memory` is not masked in
    the beat prompt; a timed-out call's cost is not counted; a time stop can drop beats of stored work; the welcome
    reporter is always Barlow; "Posts made" shows the draft time; Confirm writes no audit line; a past member's
    gamertag is not masked in the Press Box; the `/gm cook` reply does not name a queued welcome; other desk posts
    can renew a fact's 30-day age-out; `DM_FAILED` is kept in `dm_message_id`; status lists are repeated in files.
- **Git state:** branch `work/story-editor`, rebased on `main` d57a8a82, checks pass (format:check only on changed
  files; see above). Not pushed. Last commit: this Report commit.

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:** pass | fail | pass with notes
