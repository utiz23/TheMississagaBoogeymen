# Task: A long-absent player's return game is a "Big" event

- **State:** Deployed 2026-12-07 00:24 (`news`, `press` at `fc4fe629`; rollback `:rollback-he-2026-12-07-pre-big-return`)
- **Lane:** Discord (news + press + memory) and Queries (`packages/db/src/news/memory/`)
- **Risk:** medium (what teammates see on a game night; no migration, no live write)
- **Slug:** big-return (branch `work/big-return`, worktree `.claude/worktrees/big-return`)
- **Operator approval:** 2026-12-06 ("Classify this as a "Big" event, as arguably the teams best player is returning", about Joey Flopfish's return)
- **Operator gate before merge:** yes (dry-run output of a return game: news level, posts planned, scrum ping, the fact line)
- **Needs a deploy:** yes: `news`, `press` (operator's OK). Should be live before Joey's first game back (his storyline says "away until mid-December").
- **Helper model:** Sonnet

## Goal and visible result

When a member plays his first game after a long absence, that game gets at least the **Big** news level (like a Club Finals
round win: a game story, 3 to 5 posts, the scrum opens and the picked player is pinged), the writers and reporters get a
fact line about the return, and the memory `return_game` event has importance 5 (not 3).

**Long absence (Lead default, operator may change):** the member missed 20 or more club games of the same title AND 21 or
more days passed since his previous game. Members only (no guests, no AI goalies). A higher level from another rule
(e.g. Club Finals "huge") wins. A short gap keeps today's behaviour (importance 3, normal buzz).

Joey (player 5) qualifies either way: his own last game is 2026-10-08 (game 3391); his account also shows games
3413–3420 on 11-07/11-08 that the operator likely played (operator question Q4). Use the data as stored; do not special-case
Joey or those games.

## Paths

- **May edit:** `packages/db/src/news/memory/detect-absence.ts` and its test; `apps/discord/src/memory/pass.ts`;
  `apps/discord/src/news/cycle.ts`, `apps/discord/src/news/buzz-tuning.ts`, `apps/discord/src/news/prompts.ts` and their
  tests; `apps/discord/src/press/pass.ts`, `apps/discord/src/press/rules.ts`, `apps/discord/src/press/question.ts`,
  `apps/discord/src/press/asker.ts` and their tests;
  `apps/discord/src/news/store.ts` and `apps/discord/src/press/store.ts` (+ their tests) (Lead OK 2026-12-07);
  `apps/discord/src/press/rules.ts` (`pickScrumPlayer`) and `rules.test.ts` (Lead OK 2026-12-07); a new `apps/discord/src/return-moment.ts` (+ test) modelled on
  `apps/discord/src/club-finals.ts` (`finalsFloor`, `applyFinalsFloor`, `isFinalsBigMoment`); the news desk runbook
  section in `docs/operations/runbooks/news-desk-bots-setup.md`; this task file
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** `packages/db/src/schema/`, `packages/db/migrations/` (no migration), everything else

## Checks

- **Checks (guide section 6):** `pnpm format:check` on changed files; `pnpm --filter @eanhl/db build`; `pnpm --filter @eanhl/db typecheck`;
  run `packages/db/dist/news/memory/__tests__` or the detect-absence test file by name (the db test glob misses some files);
  `pnpm --filter @eanhl/discord typecheck`; `pnpm --filter @eanhl/discord test`; `pnpm --filter web typecheck` (db consumer)
- **Evidence:** dry run (no posting, no live write) of the news + press decision for one real past game where a member
  came back after a long gap (find one in the data with a read-only query, or use Joey's game 3413 as a "return" for the
  test only), and for one normal game: show level, planned posts/articles, scrum ping yes/no, the return fact line.

## Done when (written before the work starts)

- **Done when:** a member's first game after a long absence (rule above) gets news level ≥ big and opens the scrum with a
  ping; the return fact line names the player and the number of club games and days he was out, from data; memory
  `return_game` importance is 5 for a long absence and 3 otherwise; unit tests cover: long gap → big, short gap → normal,
  guest/AI goalie → nothing, finals huge stays huge; **(Lead OK 2026-12-07)** on a long-return game the returning member is
  the preferred scrum pick (after a GM ask), unless he is "out" or not a candidate (then the normal pick), normal games
  unchanged, and `news/store.ts` + `press/store.ts` pass `returnsOf: returnsFromDb`; all checks green.
  Reason: a starter coming back after weeks out is the story of the night, the same size as a playoff round win.
- **Not done if:** a normal game changes level; a guest or AI goalie triggers it; a number in the fact line is not from data.
- **Tolerance for the Verifier:** the club-games-missed and days-out numbers match a read-only SQL count exactly.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-06 Lead4: written from the operator's message. Resume: create the worktree, read `club-finals.ts` and how
  `press/pass.ts` applies its floor, then build `return-moment.ts`.
- 2026-12-06 task agent: State Running. Built: `detect-absence.ts` (`isLongAbsence` 20 games + 21 nights, `scanReturns`,
  `returnsOfMatches`, importance 5 for a long return), `return-moment.ts` (+ test), prompts/cycle/press pass/question
  wiring through an OPTIONAL `returnsOf` store method. Found: the real stores (`news/store.ts`, `press/store.ts`) are
  outside "May edit", so the live wiring (`returnsOf: returnsFromDb`, one line each) needs the Lead's OK. Found: Joey's
  game 3413 has 19 missed club games (30 nights) = NOT long under the 20-game rule. Resume: cycle/press/question tests,
  dry run, checks.
- 2026-12-06 task agent: tests, dry run and checks done (see Report). **Blocked (partial):** the last step needs the
  Lead's OK to edit `apps/discord/src/news/store.ts` and `apps/discord/src/press/store.ts` (add `returnsOf: returnsFromDb`,
  import from `../memory/pass.ts`). Until then the code is a no-op on live (a store without `returnsOf` = as before).
  Resume: Lead says OK (or applies the 2 lines), then merge and deploy `news` + `press`.
- 2026-12-07 task agent: Lead OK received (Lead4): store.ts files wired (`returnsOf: returnsFromDb`); scope added: the returner
  is the preferred scrum pick (`pickScrumPlayer` 4th argument, used by `press/pass.ts` only). No automatic interview.
  Window limit stays as is (see Not done). Tests, dry run, checks done. State Verify. Resume: Lead merges, then deploy `news` + `press` with the operator's OK.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** a long-absence return (20+ missed club games AND 21+ nights, members on the game's
  sheet only) lifts the game to at least Big: 3 to 5 posts + a game story; the scrum opens and the picked player is
  pinged; writers (posts, game articles, night recap) get a RETURN block, the review gets it as a true desk note, the
  scrum question gets a `Return:` desk note; the returning member is the preferred scrum pick (after a GM ask, before the top fact), unless "out" or not a candidate; numbers are allowed in the fact check. Memory `return_game` importance is
  5 for a long return, 3 otherwise. Higher levels (Club Finals huge, historic) stay; an early-ended game stays quiet;
  no return data or a read error = as before. New: `apps/discord/src/return-moment.ts`; `returnsFromDb` in
  `memory/pass.ts`; `isLongAbsence`/`scanReturns`/`returnsOfMatches` in `detect-absence.ts`.
- **How it was checked (commands, numbers):** `pnpm --filter @eanhl/db build` + `typecheck` ok; detect-absence test
  (dist, by name) 17/17; `@eanhl/discord` typecheck ok, test 2065/2065; `web typecheck` ok; prettier
  check ok on all changed files (repo-wide `format:check` is red from 37 old unrelated files, not touched).
  Dry run (real live data read-only, fixture sheet, no model, no post; script `/tmp/claude-1000/s/845339393491/scratchpad/dryrun-return.ts`, run from `apps/discord/src`): `/tmp/claude-1000/s/845339393491/scratchpad/dryrun-return-output.txt`.
  Game 3447 (Z Wang, 36 nights, 48 club games): quiet 1 post -> big 3 posts + game story, scrum ping false -> true, fact
  line (scrum pick before Skater A, after Z Wang) "Z Wang is back after a long absence. He missed 48 club games and had been out for 36 days." Normal game 3448: no
  change. Game 3413 (Joey, 30 nights, **19** club games): NOT long, no change. Matches the live memory events
  (`return_game:11:3447` gapDays 36, clubGamesMissed 48) and an independent SQL count (`q2.sql` in the scratchpad).
- **Tried, no gain:** a DB reader inside `return-moment.ts` (breaks the front-office simulator's "no db import" test);
  moved to `memory/pass.ts`.
- **Not done:** the detector window (previous club season of the active title on): a return whose previous game is older is not seen (Lead 2026-12-07: leave as is). Real fact sheet for the
  dry run (needs the web app); the base level in the dry run is the test fixture's, only the return numbers are real.
  No automatic interview (the GM starts it with /gm interview). No new GM switch. `/scrum random` and `/scrum @player` (interactions.ts) keep the normal pick.
- **Git state:** branch `work/big-return`, see the last commit; rebased on `main` at c02a2ced; checks pass (above)

## Verifier result (Verifier fills)

- **Ran:** (2026-12-07, Verifier, own numbers first) read-only SQL on the live db (`default_transaction_read_only=on`;
  scratchpad `verifier/v1.sql`, `v2.sql`, `v3.sql`): for match 3447 / player 11 and match 3413 / player 5, the previous game
  in the same title (NHL 27, title 7), the club games of that title strictly between the two games, and the Edmonton
  calendar nights between the two dates; counted both ways (all games, and "counted" = `result <> 'DNF'`, the repo's counted-game
  rule in `news-memory-sources.ts`). Code checks on `work/big-return`: `@eanhl/db` build + typecheck; detect-absence test
  `node --test packages/db/dist/news/memory/detect-absence.test.js`; `@eanhl/discord` typecheck + test. Read
  `return-moment.ts`, the `detect-absence.ts` diff, `pickScrumPlayer`, the two store lines, and the floor calls in
  `cycle.ts` and `press/pass.ts`.
- **Got:** Player 11 (MrHomiecide / Z Wang), match 3447: previous game 3394 (2026-10-09 21:34), 36 Edmonton nights,
  club games between: 48 counted (result <> DNF) + 4 DNF = 52 all. Player 5 (Joey), match 3413: previous game 3391
  (2026-10-08 19:31), 30 nights, club games between: 19 counted + 2 DNF = 21 all. Both players are on the sheet of the
  asked game; neither is an AI goalie. Checks: db build + typecheck ok; detect-absence test 17/17; discord typecheck ok,
  test 2069/2069 (the Report says 2065; the branch has 4 more tests since, not a failure).
- **Compared with claim:** 3447: claim 48 games / 36 nights = mine 48 / 36 (exact, counted rule). 3413: claim 19 / 30 =
  mine 19 / 30 (exact, counted rule). The claim uses the repo's counted-game rule (DNF games are not club games). Note:
  with a raw count (DNF included) the numbers are 52 and 21, and Joey's game 3413 would be long (21 >= 20). The rule text
  in the task says "club games" without saying DNF; the code and the live memory events use the counted rule, so the
  desk and the journal agree. Code vs rule: thresholds `>= 21` nights and `>= 20` games (`isLongAbsence`): ok. Members
  only: the detector input takes members only (member condition, no AI goalie, not pinned, no AI deal) and
  `returnsOnSheet` drops anyone not on the sheet: ok. Floor only goes up (`applyReturnFloor`, level order check) and runs
  after `applyFinalsFloor`, so finals huge stays huge: ok; early-ended game stays quiet: ok. Short gap: `long=false`
  dropped, importance 3 unchanged, dry run shows 3448 and 3413 unchanged: ok. `pickScrumPlayer`: GM ask first, then
  returner if a candidate (candidates already drop "out" and no-Discord-ID), then old order; empty list = old behaviour:
  ok. Both stores pass `returnsOf: returnsFromDb`: ok. Window limit (previous club season only) is a known, accepted
  limit.
- **Verdict:** pass with notes. Notes: (1) the "counted, not DNF" reading of "club games" should be written into the
  rule text so nobody expects 52 / 21. (2) Joey's real December return: his last counted game is 3420 (2026-11-08, if
  the operator played 3413-3420); on 2026-12-07 that is 29 nights out and 64 counted club games since, so he
  qualifies when he plays on or after 12-08 (21 nights is long met already). If the 11-07/11-08 games are NOT his, the
  previous game is 3391 and he qualifies by a wide margin.
- 2026-12-07 00:24 Lead4: Verifier pass with notes (48 / 36 exact on 3447; counted games exclude DNF). Lead re-ran checks after rebase: prettier clean, db build + typecheck, detect-absence 17/17, discord typecheck + 2069/2069, web typecheck exit 0. Operator "q7 merge and deploy big return" → merged ff `fc4fe629`, pushed; no open scrum (last closed 20:58) or interview (10 expired); HE: rollback tags `news`/`press` `:rollback-he-2026-12-07-pre-big-return`, built, `up -d --no-deps news press`; both started (live, 9 bots), no errors. Note: "club games" = counted games (DNF not counted). Done; watch Joey's return night.
