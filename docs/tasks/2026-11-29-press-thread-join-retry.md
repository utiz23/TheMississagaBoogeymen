# Task: Press start: thread joins retry after Discord 429

- **State:** Deployed 2026-11-29 (`press` at `9c566316`; rollback `:rollback-he-2026-11-29-pre-thread-join`)
- **Lane:** Discord (`apps/discord/src/press/`)
- **Risk:** low (start-up behaviour of the press bots; no data change)
- **Slug:** press-thread-join (branch `work/press-thread-join`, worktree `.claude/worktrees/press-thread-join`)
- **Operator approval:** 2026-11-29 ("fix thread joins")
- **Helper model:** Sonnet
- **Operator gate before merge:** no (the Lead checks the start-up log after the deploy)
- **Needs a deploy:** `press` (the operator's OK)

## Why

At every press restart (seen 2026-11-28 17:35 and 23:2x) Discord answers some thread joins with HTTP 429 and the
log says "thread join: Barlow is in 5 of 7 / 5 of 9 open threads". Barlow is the only client with the
message-content intent, so typed answers in a thread he did not join can be missed until something else joins him.
The failed joins are not retried.

## Goal and visible result

After a restart Barlow ends up in every open press thread: joins are spaced, a 429 waits the `retry_after` Discord
sends (or a backoff) and retries, and a periodic check (for example every 5 minutes) joins any open thread he is not
in. The start-up log ends with "Barlow is in N of N open threads" (or names how many still fail after the retries).

## Paths

- **May edit:** the thread-join code in `apps/discord/src/press/` (find the "thread join" log line) and its tests,
  this task file.
- **Must not touch:** everything else.

## Checks

- discord typecheck; `pnpm --filter @eanhl/discord test`; prettier and eslint on changed files against `main`.
- Tests: a 429 with `retry_after` is retried after that wait; a second 429 backs off; joins are spaced; the periodic
  check joins a missed thread; a non-429 error is logged and not retried forever.

## Done when

- **Done when:** tests above pass; checks pass; after the deploy the start-up log shows Barlow in all open threads.
- **Not done if:** the retries can loop without end or flood Discord.

## Log

- 2026-11-29 Lead3: written from the press start-up logs.
- 2026-11-29 task agent: done, State Verify. Branch rebased on main (no drift).
- 2026-11-29 Lead3: merged ff `9c566316` (1041 tests); operator "deploy press"; rollback tag; press rebuilt. Start log: one
  429, "retry 1 of 3 in 787 ms", then "Barlow is in 9 of 9 open threads".

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** `apps/discord/src/press/thread-join.ts` (call site in `gateway.ts`). Joins are spaced
  600 ms. A 429 waits Discord's `retry_after` (JSON or header, capped 30 s), else 2 s then 4 s then 8 s; max 4 tries per
  thread; other errors are not retried. `watchOpenThreads` joins at start-up, then re-checks every 5 min and joins
  open threads Barlow is not in (silent when nothing is missing). New log lines:
  `thread X: rate limited (429), retry N of 3 in MS ms`; start-up `Barlow is in N of M open threads` (adds
  ` (K failed after retries, next check in 5 min)` when K > 0); re-check `recheck: Barlow is in N of M open threads`.
- **How it was checked (commands, numbers):** `pnpm --filter @eanhl/discord typecheck` clean; `pnpm --filter @eanhl/discord test`
  1041 pass, 0 fail (thread-join file: 13 tests, 6 new); prettier clean on `apps/discord/src/press/*.ts`; eslint clean on
  `thread-join.ts` (remaining eslint errors in `gateway.ts` and the test file's old helpers were there before).
- **Not done:** Thread joins at creation (`withBarlowJoin`) are not retried inline (would delay the thread); the 5-min re-check
  covers them. No live check (needs the deploy).
- **Git state:** branch `work/press-thread-join`, worktree `.claude/worktrees/press-thread-join`, not pushed.
