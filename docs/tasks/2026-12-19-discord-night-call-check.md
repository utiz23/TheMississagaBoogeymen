# Task: Night end, step 2: are the players still in the call?

- **State:** Deployed 2026-12-19 in `log` mode (the clock rule still decides)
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
- 2026-12-19 11:01 task agent: started. Worktree `.claude/worktrees/night-call-check`, branch `work/night-call-check`, State = Running.
- 2026-12-19 11:01 task agent: db done (a575e3ff): rule `isNightOver` in `news/night-end.ts`, table 0096, queries, ended-nights cut-off. Migration 0096 twice and each new query run in PGlite.
- 2026-12-19 11:01 task agent: press done (cd00830f): `VoiceTracker.callWindow`, `gatewayUp`, AFK id, `NightCallTicker`.
- 2026-12-19 11:01 task agent: discord + news done (ffcc0e92): switch, rule in `decideNightCard`/`isSoFar`/ended nights, comparison log, compose and `.env.example`.
- 2026-12-19 11:01 task agent: checks green (see Report). State = Verify. Resume: Lead re-runs the checks, then the Verifier; deploy is the operator's OK (migration 0096 first).
- 2026-12-19 Lead4: operator's OK ("proceed"). Dump `eanhl-pre-call-check-2026-12-19.dump` (112 tables), 0096 rehearsed and
  applied, `press`, `discord`, `news` on `8fb71855` with `NIGHT_CALL_CHECK=log`; clean start, the app role can read and write the
  table. Nothing written yet: `press` writes only after a game that ends from 19:00. Resume: after each game night copy the
  `night call:` lines of the `discord` log here (a rebuild deletes them); after 5 nights, the comparison for the operator.

### Comparison lines (game nights in `log` mode)

None yet. The line for 2026-12-18 (game 3543, "service started late") is from the restart and does not count.

- 2026-12-19 (Lead4 read 12-21): games 3544 to 3547, last game ended 20:21. `night call: night 2026-12-19, game 3547, state left: clock
rule over at 21:21, call rule over at 22:32`. Row: `left` since 22:21 (04:21 UTC). The card went out on the clock rule at 21:24. The
  players stayed in the call about 2 hours after the last game, so the call rule would have posted it about 70 minutes later. Night 1 of 5.
- 2026-12-21 (Lead5 read 12-21 23:36, before the `discord` restart): games 3548 to 3552, last game ended 21:03. `night call: night
2026-12-21, game 3552, state left: clock rule over at 22:03, call rule over at 21:59` (logged 22:03). The players left the call
  soon after the last game, so the call rule would have ended the night 4 minutes earlier than the clock rule. Night 2 of 5.

## Report (task agent fills when state = Verify)

**Branch:** `work/night-call-check` (3 commits on `main` 380bd291, no rebase needed): a575e3ff db, cd00830f press, ffcc0e92 discord/news/compose.

**What I built**

- One rule, one place: `packages/db/src/news/night-end.ts` has `nightOverAtMs` / `isNightOver(lastEnd, now, reading|null)` and `nightCallReading(row, game, now)` (stale = older than 5 min, other game = none). No reading = exactly `nightQuietMs`. 18:59 stays 150 min; from 19:00: in_call = 150, left = max(since+10, end+30) capped at 150, unknown = 60.
- Table `discord_night_call` (migration 0096, hand-written, idempotent; one row: primary key + check `id = 1`; columns match_id, state, since, refreshed_at; no FK, no GRANT). Queries in `queries/discord-night-call.ts`: read row, upsert (keeps `since` when game and state are unchanged), latest game (any result, active title), linked user ids (humans, no AI goalie; sign-in id first, then manual id; read in memory by press only).
- `press`: `VoiceTracker.callWindow` (2+ linked players in one non-AFK channel, from the game's end or the start of the memory; null when the tracker is not ready or the gateway is not up). `gatewayUp` checks every shard: in discord.js 14.27.0 `client.isReady()` stays true while a shard reconnects (the manager status is set once), shard status is `Ready` again only after resume or after all guilds (so the voice state) arrived. AFK id comes from GUILD_CREATE `afk_channel_id`. `NightCallTicker` (`press/night-call.ts`): writes at most once a minute, only for a game that ended from 19:00 and less than 150 min ago, never when the connection is down. Press restart rule as in Details 6 (`classifyCall`). Loop started from `press-main` only when the switch is `log` or `on` (dynamic import, so with `off` the DB port is never loaded).
- `discord`: `nightCallMode` in `config.ts` (exactly `log` or `on`, trimmed; else off). `createNightCall` (reads row + latest game, never throws, one log line per outage, digit runs of 15+ cut out of error text). `runNightCycle` takes `deps.call` and `opts.callCheck`: off = never touched; log = read + comparison only, clock decides; on = `decideNightCard`, the card's "so far" flag (`isSoFar`) and the article wait use the call reading. `CallComparison` writes the comparison log line.
- `news`: `createEndedNightsLister` in `news/store.ts`: not `on` = the old call, nothing read; `on` = `listEndedNights` with the call inputs: SQL cut-off 30 min (only a parameter changes) and `endedNights` uses `isNightOver`, the same answer as the card.
- Compose + `.env.example`: one variable `NIGHT_CALL_CHECK` in `discord`, `news`, `press`.

**Checks (all in the worktree, real exit codes)**

- `@eanhl/db` build 0; typecheck 0; test 0, 470 tests, 470 pass, 0 fail; `discord-night-call.test.js` + `news.test.js` by name: 67 pass, 0 fail (and `discord-night-posts.test.js`: 15 pass).
- `@eanhl/discord` typecheck 0; full test 0, 2336 tests, 2336 pass, 0 fail.
- Prettier `--check` on all 32 changed code and compose files: clean (`.env.example` and the `.sql` file have no Prettier parser).
- PGlite (`/tmp/claude-1000/s/845339393491/scratchpad/pg96/t.mjs`): migration 0096 twice OK (`table_exists` true, 0 rows); latest game, read row, upsert (same state keeps `since`, new state or new game moves it, `refreshed_at` moves), one-row check (id 2 rejected), state check, linked user ids (AI goalie and bad ids dropped, sign-in id wins over the manual id) all as expected.
- Replay (`night-call.test.ts`, fake clock, real `runNightCycle`, one pass per minute; minutes after the last game at 22:00): in_call: off 60, log 60, on 150; left (left at +12): off 60, log 60, on 30; unknown: 60, 60, 60. Lines (log and on are the same): `night call: night 2026-12-19, game 9001, state in_call: clock rule over at 23:00, call rule over at 00:30` / `state left: ... call rule over at 22:30` / `state unknown: ... both 23:00`. Off: no read, no line. (Print them with `NIGHT_CALL_REPLAY=1 node --test src/night-call.test.ts`.)
- Privacy test (`press/night-call.test.ts`): a tracker with recognisable user and channel ids, a move, AFK, leaves and failing DB calls whose error text holds ids. The rows written have exactly the keys `matchId`, `state`, `since`, `at`; no id appears in any row or log line (also no 15+ digit run).

**Choices I made**

1. Article wait in `on`: 45 min from the moment the night is over by the current reading (`nightOverAtMs + 45`). No reading = the old rule (due + 45).
2. "Latest game" for press, discord and news is one query: the newest match of the active title by `played_at desc, id desc`. The row speaks only for the latest night's last game; another night, or a game whose end differs, has no reading.
3. `left` since: from the memory the end of the last together stretch; after a press restart with `in_call` in the row = now; with `left` = the row's `since`. The upsert also keeps `since` when game and state did not change.
4. Press writes `unknown` too (not only in_call and left), once a minute, while the connection is up. It writes nothing while down or not ready.
5. Comparison log: the clock rule's time is exact (end + quiet), the call rule's time is the first pass that saw it say "over" (about 1 min grain). A game first seen 30 min or more after its end (service restart) prints "call rule not tracked (service started late)". Two line shapes: one when both rules said over (`... clock rule over at HH:mm, call rule over at HH:mm`), one when a later game starts a new clock (`... not yet` or `over at HH:mm (early)`), plus a follow-up line (`... a later game (N) followed; early: clock rule, call rule`) when the first line was already written. Times in Edmonton `HH:mm`.
6. The comparison runs also when the night card switch is off (it reads the call state only if `NIGHT_CALL_CHECK` is `log` or `on`).
7. `NIGHT_CALL_CHECK` is matched exactly (`on`, not `ON`), like `DISCORD_NIGHT_CARD`.

**What was NOT tested**

- No live run: no Discord gateway, no live database, no Docker (not available), `docker compose config` not run (compose YAML parses with PyYAML; one added line per service).
- `gatewayUp` is tested with fake clients and the real `Status` enum; the real shard states were read in the installed discord.js 14.27.0 source, not exercised against Discord. Not seen: a real reconnect with the real gateway.
- `press-main` wiring and `startNightCallLoop` (dynamic imports, the 60 s loop) have no test beyond typecheck; `ticker.tick()` is tested.
- The comparison log is in memory: a restart can lose one line (or print "not tracked") for the night in progress. The log is also lost when the `discord` container is rebuilt (copy it to this Log before each deploy, as the task says).
- AFK channel changes after start-up (GUILD_UPDATE) are not followed; the id is read from GUILD_CREATE (start-up and each reconnect with a new login).
- `listEndedNights` with `call` was tested as SQL text plus the pure `endedNights`, not run in PGlite (only a parameter changes).

**Doubtful / for the Lead**

- If the voice state is wrong for a stretch (e.g. a missed gateway event during a down connection that resumed), the row can be wrong for up to the next snapshot; the fail-closed rule covers a connection that is down, not a missed event.
- Deploy order: apply 0096, then `press`, `discord`, `news`. With the switch unset nothing reads the table, so the code may also run before 0096.

## Verifier result (Verifier fills)

- **Ran:** Lead4, 2026-12-19: read the full diff; all changed paths are in "May edit". Build, typechecks (db, discord, web,
  worker), tests and Prettier again; migration 0096 twice and every new query in PGlite; the replay.
- **Got:** db 470/470, the query files by name 82/82, discord 2336/2336. Replay: card at 60 min in `off` and `log`; in `on`
  at 150 (`in_call`), 30 (`left`) and 60 (`unknown`).
- **Fixed here:** `left` now always takes the newest "left" time. Before, a short return to the call between two writes
  kept the first time, so the 10 minutes could count from too early.
- **Live data (read-only, counts only):** each of the last 40 games has 3 or more linked players, so the state can be known.
- **Not tested:** the real Discord gateway, a real reconnect, the live database write, the compose file in Docker. Do these at
  the rollout in `log` mode.
- **Verdict:** pass with notes
