# Task: Night end, step 2: are the players still in the call?

- **State:** Ready
- **Lane:** Discord + Queries + Database + Ops (compose and `.env.example` only)
- **Risk:** medium
- **Slug:** night-call-check (branch `work/night-call-check`, worktree `.claude/worktrees/night-call-check`)
- **Operator approval:** 2026-12-19 ("yes add the call check as step 2"; save a yes/no only, no names); start: 2026-12-19 ("start the call check, step 2")
- **Operator gate before merge:** no (default off)
- **Needs a deploy:** yes: migration 0096, `press`, `discord`, `news` (the operator's OK); later a second OK to go from `log` to `on`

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

## Details the Lead fixed at the start (2026-12-19)

These fill gaps in the decisions above. They do not change what the operator approved.

1. **Which game.** The game that sets the night's clock: the last game of the night of the active title, any result
   (a DNF too), the same game as `lastGameEndedAt`. The row holds its match id. "Linked players" = the human players of
   that game (no AI goalie) with a Discord user id (`queries/discord-ids.ts`).
2. **One rule, one place.** A pure function next to `nightQuietMs` in `packages/db/src/news/night-end.ts` answers "is the
   night over at `now`?" from the last game's end and a call reading (or none). With no reading it must equal the clock
   rule exactly. In `on`, these four use it: `decideNightCard`, the article wait in it (45 min from the moment the night
   is over, or the simplest equal rule; say which), `isSoFar` (the "so far" label of `/recap`), and
   `endedNights` (the recap article). So `news` reads the switch too. `listEndedNightsSql` filters at 60 min today; in
   `on` it must let a night through from 30 min.
3. **`left` for less than 10 min** = still not over (they may come back), even when 60 min have passed. The 150-min limit
   always ends the night, whatever the state.
4. **What counts as together.** 2 or more linked players in one channel now = `in_call`, in any channel (the group may
   move). The server's AFK channel never counts (`afk_channel_id` in GUILD_CREATE); a person in it has left.
5. **No false signal.** When Barlow's gateway connection is not up, or the tracker is not ready, do not refresh the row:
   it goes stale and counts as `unknown`. Check in the installed discord.js (14.27.0) how to read the live connection
   state; do not guess.
6. **Press restart.** The memory is empty after a restart. 2 or more together now = `in_call`. At most 1 now, and the
   stored row for the same game says `in_call` = `left` since now; it says `left` = keep its `since`. No row for this
   game = `unknown`.
7. **Cost.** `press` writes at most once a minute, only from 19:00 rules on (the clock rule says 60 min), and only while the
   last game ended less than 150 min ago. No Discord REST calls for this.
8. **Off means off.** With `off` (or any other value, or unset) no service reads or writes the new table, so the code can
   run before the migration. In `log` and `on` a failed read or write is logged once (no detail about people) and
   counts as `unknown`; it never stops a pass.
9. **The log line** (`discord`, in `log` and `on`). For each last game: when both rules have said "over", or when a new game
   starts a new clock, write one line with the night, the match id, the state, and the local time each rule said "over"
   (or "not yet"). Add "early" to a rule that said "over" before a later game of the same night. That is what the
   `log` to `on` decision needs. It stays in memory: a restart may lose one line; say so in the Report.
10. **Table** `discord_night_call`, migration 0096, hand-written and idempotent, same form as 0095, one row at most (pinned
    by the primary key and a check). Columns: match id, state, since, refreshed at. No GRANT needed (0094).

## Paths

- **May edit:** `packages/db/migrations/0096_discord_night_call.sql`, `packages/db/src/schema/discord-night-call.ts`,
  `packages/db/src/schema/index.ts`, `packages/db/src/queries/discord-night-call.ts`,
  `packages/db/src/queries/__tests__/discord-night-call.test.ts`, `packages/db/src/queries/index.ts`,
  `packages/db/src/queries/news.ts` and `__tests__/news.test.ts` (only the ended-nights parts),
  `packages/db/src/news/night-end.ts` + `night-end.test.ts`, `packages/db/src/news/index.ts`,
  `apps/discord/src/night-rules.ts`, `cycle-night.ts`, `store.ts`, `config.ts`, `index.ts` and their tests,
  a new `apps/discord/src/night-call.ts` + test (switch, comparison log),
  a new `apps/discord/src/press/night-call.ts` + `night-call-db.ts` + tests, `apps/discord/src/press/bench.ts`,
  `bench-gateway.ts`, `bench.test.ts`, `apps/discord/src/press/config.ts`, `gateway.ts`, `press-main.ts` and their tests
  (smallest possible change: `work/press-game-day` also edits these three),
  `apps/discord/src/news/config.ts`, `news/cycle.ts`, `news/store.ts`, `news-main.ts` and their tests (only the ended-nights
  wiring), `docker-compose.yml` (one variable in `discord`, `news` and `press`), `.env.example`, this task file.
- **Do not touch:** `apps/web`, `apps/worker`, `apps/discord/src/front-office/`, any other press file. No news, press or
  memory code may import from `front-office/` (PRIV-06).

## Checks

- **Checks:** typecheck and test `@eanhl/db` and `@eanhl/discord`; Prettier on changed files.
  Also run `packages/db/dist/queries/__tests__/discord-night-call.test.js` and `news.test.js` by name (the script skips them).
- **SQL:** run migration 0096 twice and each new query in an in-memory Postgres (PGlite, in the scratchpad; not a new
  dependency of the repo). No live writes.
- **Evidence:** a replay test of one night for each state, with a fake clock.

## Done when (written before the work starts)

- **Done when:** tests cover each line of decision 3, the 18:59/19:00 edge, a stale state, a press restart in the middle of
  a call, and the privacy rule; with the switch `off` nothing changes.
- **Not done if:** any name, user id or channel id reaches the database or a log.
- **Deploy note (Lead):** a container rebuild deletes its old log. Before each `discord` deploy, copy the comparison lines
  to this task's Log.
- **To go from `log` to `on`:** at least 5 game nights in the log; the call rule has no more early ends than the clock
  rule; the operator's OK.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an
operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-19 Lead4: task written. Resume: wait for the night card merge, then set the paths and State = Ready.
- 2026-12-19 Lead4: operator said start. Details and paths set, State = Ready. It starts before the first automatic night card:
  the switch is `off` by default, so the live card does not change.

## Report (task agent fills when state = Verify)

## Verifier result (Verifier fills)
