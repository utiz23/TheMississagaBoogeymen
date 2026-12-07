# Task: A long-absent player's return game is a "Big" event

- **State:** Running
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
  `apps/discord/src/press/asker.ts` and their tests; a new `apps/discord/src/return-moment.ts` (+ test) modelled on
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
  guest/AI goalie → nothing, finals huge stays huge; all checks green.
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
  outside "May edit", so the live wiring (`returnsOf: await createReturnsReader()`) needs the Lead's OK. Found: Joey's
  game 3413 has 19 missed club games (30 nights) = NOT long under the 20-game rule. Resume: cycle/press/question tests,
  dry run, checks.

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
