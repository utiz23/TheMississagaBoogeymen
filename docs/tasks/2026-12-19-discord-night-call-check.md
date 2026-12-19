# Task: Night end, step 2: are the players still in the call?

- **State:** Proposed (Ready when `2026-12-19-discord-night-card.md` is merged)
- **Lane:** Discord + Queries + Database
- **Risk:** medium
- **Slug:** night-call-check (branch `work/night-call-check`, worktree `.claude/worktrees/night-call-check`)
- **Operator approval:** 2026-12-19 ("yes add the call check as step 2"; save a yes/no only, no names)
- **Operator gate before merge:** no (default off)
- **Needs a deploy:** yes: migration 0096, `press`, `discord` (the operator's OK); later a second OK to go from `log` to `on`

## Goal and visible result

The night card comes sooner when the players have left the Discord call, and waits when they are still in it. First the
bots only log what they would do, so we can compare that with the real end of the night.

## Decisions (do not change)

1. **Signal.** `press` already follows the voice calls in memory (`VoiceTracker`, `press/bench.ts`). For the latest
   counted game it works out one state: `in_call` (2 or more of that game's linked players are in the same channel),
   `left` (2 or more were in the same channel when the game ended or later, and now at most 1 is), or `unknown`
   (the call was not used, fewer than 2 linked players, or the voice state is not available).
2. **Privacy.** Store one row only: the match id, the state, since when, and when it was last refreshed. No names, user
   ids, channel ids, counts or history, in the database or in a log line. The voice history stays in memory. A test
   pins this.
3. **Rule**, on top of `nightQuietMs` (clock rule, step 1):
   - Last game ended before 19:00 Edmonton: the clock rule only (150 min). Players often leave the call for a long
     break and come back.
   - From 19:00: `in_call` = not over until 150 min after the last game. `left` for 10 min or more, and 30 min or more
     after the last game = over. `unknown` = the clock rule (60 min).
   - A state older than 5 min (the press service is down), or one for another game, counts as `unknown`.
4. **Switch** `NIGHT_CALL_CHECK`: `off` (default) | `log` | `on`, for `press` and `discord`. `log`: the clock rule
   decides; the `discord` log gets one line per night with the time each rule would have ended the night. `on`: decision 3.
5. An early card still corrects itself (step 1). The recap article must use the same answer as the card.
6. Xbox or Discord activity status is out of scope (operator told 12-19: not worth it).

## Paths

The Lead sets "May edit" after the night card is merged (it touches the same files).

## Checks

- **Checks:** typecheck and test `@eanhl/db` and `@eanhl/discord`; Prettier on changed files.
- **Evidence:** a replay test of one night for each state, with a fake clock.

## Done when (written before the work starts)

- **Done when:** tests cover each line of decision 3, the 18:59/19:00 edge, a stale state, a press restart in the middle of
  a call, and the privacy rule; with the switch `off` nothing changes.
- **Not done if:** any name, user id or channel id reaches the database or a log.
- **To go from `log` to `on`:** at least 5 game nights in the log; the call rule has no more early ends than the clock
  rule; the operator's OK.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an
operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-19 Lead4: task written. Resume: wait for the night card merge, then set the paths and State = Ready.

## Report (task agent fills when state = Verify)

## Verifier result (Verifier fills)
