# Task: "Who's ready to play tonight?" ping on probable game nights

- **State:** Deployed in TRIAL 2026-12-07 (`frontoffice` + `web` at `97628f6b`); live needs the operator's OK
- **Lane:** Discord (front office or press service)
- **Risk:** medium-high (bots @-mention real players; turning a poster on is High, guide section 7)
- **Slug:** whos-ready-ping (branch `work/whos-ready-ping`)
- **Operator approval:** idea 2026-12-07 ("on probable game nights around the time or a couple hours before we typically
  start getting on the coach or gm will @ the players likely to be available and ask them whos ready to play tonight")
- **Operator gate before merge:** yes (sample messages, the night rule)
- **Needs a deploy:** yes (operator's OK); switch OFF by default

## Goal and visible result

On a probable game night, between 16:00 and 17:00 Edmonton time, Bunk (coach) posts once in #chel, @-mentions every
member who played an NHL 27 game, and asks who is ready to play tonight. Players answer with a reaction (in / out).
When enough players are in, Bunk posts the night's lineup card: an image made the same way as the post-game lineup card.

## Operator answers (2026-12-07)

Operator's words: "Bunk or sometimes ray (special nights like club finals) / all players who played a game this year
(nhl27) / Players can drop reactions if they are playing or not / After we get 4-5 players bunk realeses his lineup card
(use the same system as the post game posts) / Lets time the posts for 4-5pm edmonton time."

1. **Who asks:** Bunk. Ray asks instead on special nights: a Club Finals attempt in progress (from the stored Club Finals
   data, `apps/discord/src/club-finals.ts` / `getClubFinalsBadge`: the latest game is inside an open round).
2. **When:** one post between 16:00 and 17:00 America/Edmonton. Lead default: 16:30.
3. **Who is tagged:** every member (not guests, not AI goalies) with at least one NHL 27 game. Joey included.
4. **Answers:** reactions on the post: ✅ playing, ❌ not playing. No buttons, no replies needed.
5. **Lineup card:** when 5 players react ✅, Bunk replies to his post with a lineup card image, rendered like the
   post-game lineup card (`apps/discord/src/render.ts` `renderLineup`: a web internal page, screenshotted). The pregame
   card shows the players who are in (their player cards), with no game stats. Lead default: if only 4 are in at the
   night's usual start time, the card goes out with 4. One card a night; a later ✅ does not post a second card.

## Lead defaults (the operator may change them)

- **Which nights:** Friday and Saturday only (operator 2026-12-07: "i agree this only works fridays and saturdays"). The
  map's 4-of-the-last-8-weeks rule is not used. A GM-only command (`/gm ready`) posts the ping on demand (for tests and
  odd nights), in the current mode.
- **Opt-out:** none in this task (not asked for). A later task can add one.
- **Not enough players:** if fewer than 4 are in by the usual start time, nothing more is posted.
- **Switch:** `READY_PING_MODE` off / trial / live, default off.
- **Trial (operator 2026-12-07: "we can test this in the bot test channel, But DO NOT PING anybody"):** trial posts go
  to the bot test channel (`FO_TEST_CHANNEL_ID`) and **ping nobody**: names are plain text (no `<@id>`), and every
  message sends `allowed_mentions: { parse: [] }`. A test must prove that no trial message holds a mention. Only `live`
  writes `<@id>` mentions, in #chel.

## Scope and paths

- **May edit:** `apps/discord/src/front-office/**` (Bunk and Ray are front office bots), `apps/discord/src/render.ts`,
  `apps/web/src/app/internal/discord/**` (a pregame lineup page next to the post-game one), `packages/db/src/queries/**`
  (read-only queries: NHL 27 members, probable nights, Club Finals state), `docker-compose.yml` (the switch only),
  `docs/operations/runbooks/**`, this task file.
- **Do not:** write to the live database; tag guests; post anywhere but #chel; change the post-game lineup card.

## Checks

- Tests: probable-night rule (weekday counts against the map's numbers), tag list (members with NHL 27 games only),
  reaction count to card (5 at once; 4 at start time; never two cards), Ray on a Club Finals night, timing in Edmonton
  time across a DST change, Friday/Saturday only, trial = no mention anywhere in the payload.
- `pnpm --filter @eanhl/discord test`, typecheck for discord and web, prettier.
- A dry run that prints the ping text, the tag list and the card image path for next Saturday from the live data
  (read-only).

## Done when

Tests pass, the dry run shows the right players and time, and the operator has seen a sample ping and a sample card.
Merge and deploy are the operator's OK.

## Log

- 2026-12-07 Lead4: proposed from the operator's idea; waits for step 1 and the answers.
- 2026-12-07 Lead4: operator answered (Bunk / Ray on Club Finals nights, all NHL 27 members, reactions, lineup card at
  4-5 in, 16:00-17:00). Scope, paths and checks added. State Ready.
- 2026-12-07 Lead4: nights = Friday and Saturday; trial in the bot test channel with no pings (operator).
- 2026-12-07 task agent: branch `work/whos-ready-ping` and worktree made from main 50b22d9d; read the front office, gateway, render and Club Finals code.
- 2026-12-07 task agent: read-only queries added (`packages/db/src/queries/ready-ping.ts`); state is kept in audit lines (no schema change).
- 2026-12-07 task agent: clock rules, texts, REST layer, service, wiring, `/ready` command (on Bunk's application), pregame web page and `renderPregame` built, with tests.
- 2026-12-07 task agent: dry run on live data (read-only tunnel) done; sample card rendered from a dev server on live data (read-only); nothing posted to Discord.
- 2026-12-07 task agent: runbook and the `READY_PING_MODE` switch in docker-compose added; rebased on main; checks run; State = Verify.
- Resume: the Lead repeats the checks and the path check, then shows the operator the sample ping and card. Merge and deploy are the operator's OK.

## Report

**What changed**

- `packages/db/src/queries/ready-ping.ts` (+ test): `listReadyPingMembers` (members with a player page, minus AI goalies, with a game in the title), `getActiveGameTitleId`, `getOpenClubFinalsAttempt`, `listReadyAudit`. Read-only. Exported from `queries/index.ts`.
- `apps/discord/src/front-office/ready-time.ts`, `ready-text.ts`, `ready-rest.ts`, `ready.ts`, `ready-store.ts`, `ready-wire.ts`, `ready-dry-run.ts` (+ tests, `ready-testkit.ts`): the whole feature. Hooks into existing files are small: `front-office-main.ts` (+22 lines: one step, one runtime, the Bunk command), `render.ts` (+`renderPregame`), `docker-compose.yml` (+`READY_PING_MODE`, 5 lines).
- `apps/web/src/app/internal/discord/pregame/page.tsx` and `apps/web/src/lib/discord/pregame.ts` (+ test): the pregame card page. The post-game lineup page is not changed.
- `docs/operations/runbooks/whos-ready-ping.md`: switch, test steps, go-live, limits.
- No `gateway.ts`, `service.ts` or schema edit, so a rebase with `work/press-fo-media` should only touch `docker-compose.yml` and `front-office-main.ts` (both small, separate hunks).

**Choices to know**

- **Reactions: polling the REST reaction list**, not gateway events. The front office clients have fixed intents (Bunk has Guilds only); reaction events need a new intent, partials for uncached messages and a memory of the open post. Polling needs none: the 15 s poll step reads two small lists per open ping, and the state is in the audit lines, so a restart loses nothing.
- **State = audit lines** (`news_press_box_audit`, kinds `fo_ready_*`, through `auditFo`), because a new table is a Database-lane change. A claim line is written before any send and never retried: a crash can lose a post but not double it. Key = `<Edmonton date>:<mode>`; trial and live do not share state.
- **Runs only while `talks_on` is ON** (the service steps need one of the three switches; this one uses `talksOn`). Say if you want a separate switch (needs a DB change).
- **Ray's rule:** newest Club Finals attempt has status `active` AND its last game is at most 14 days old (`FINALS_OPEN_DAYS`). Live data today: attempt 3 is `active` but its last game was 2026-11-15, so by the strict rule Ray would ask every night; with the 14-day limit Bunk asks. Operator may want a different limit.
- **Usual start for the 4-player card:** Friday 18:30, Saturday 19:00 (play-times map: 18:24 and 18:51, rounded up). A ping posted late (a test) waits 30 minutes first.
- Both ✅ and ❌ from one member counts as out. Only tagged members count (a stranger's ✅ is ignored). A ping lives for its own evening (after local midnight no card).
- `/ready` (GM only, on Bunk's application, any day) posts a ping now with its own key. It is registered with Bunk's token; if Bunk's invite has no `applications.commands` scope the log says so and only that command is missing.
- Ping text is fixed (no model call). Trial text starts with "[TRIAL: nobody is pinged]".

**Checks (all in the worktree, rebased on main)**

- `pnpm --filter @eanhl/discord test`: 2111 pass, 0 fail (42 of them new: ready-time 10, ready 21, ready-rest 7, ready-wire 4). `pnpm --filter web test:unit`: 1211 pass (3 new). `pnpm --filter @eanhl/db test`: 452 pass; `ready-ping.test.js` by name: 1 pass.
- Typecheck clean: `@eanhl/db`, `@eanhl/discord`, `web`. Prettier clean on every changed file (`pnpm format:check` lists 8 old files outside this diff, unchanged by me). `pnpm lint` not used (red repo-wide).
- Tests that prove the rules: Friday/Saturday only (all 7 weekdays); window 16:30 to 17:00; DST (spring 2027-03-14 and autumn 2027-11-07: 16:30 follows local time, start-time card follows local time); one ping a night and across a restart; tag list (live pings exactly the members with a Discord ID, guests and AI goalies absent: the SQL test pins the member rule); 5 in = card at once, 4 in = card only at the start time, 3 in = nothing, a 6th ✅ and later polls never post a second card, card write lost then restart = still one card; ❌ cancels ✅; Ray on a fresh Club Finals night, Bunk on a stale one; **no-ping rule**: a trial ping and card carry `allowed_mentions: {parse: []}` and no `<@`, `@everyone`, `@here`, checked in the service output and in the captured HTTP bodies (JSON and multipart), a trial text with a mention is refused before it leaves, hostile names are stripped.

**Dry run (live data, read-only tunnel with `default_transaction_read_only=on`; nothing sent, nothing written)**

`node apps/discord/dist/front-office/ready-dry-run.js --date 2026-12-12 --render`

Tag list (7 members, all with a Discord ID): Stick Menace, Silky, Erb, Beev, Raz, Joey Flopfish, Z Wang. Joey is in. AI goalies (Lehmann, Wagner) and the guests are out. Bunk asks (no fresh Club Finals attempt).

Trial text (allowed_mentions `{"parse":[]}`):

```
[TRIAL: nobody is pinged]
Saturday night. Who is ready to play tonight?
Stick Menace, Silky, Erb, Beev, Raz, Joey Flopfish and Z Wang
✅ if you are playing. ❌ if you are not. When 5 of you are in, Bunk posts the lineup.
```

Live text: same, with `<@id>` for the same 7 members; `allowed_mentions` `{"parse":[],"users":[the 7 ids]}`. Card post (both modes, never pings): `Lineup for tonight. 5 in: Stick Menace, Silky, Erb, Beev and Raz.`

Sample card image (5 players in): `/tmp/claude-1000/s/845339393491/scratchpad/ready-preview/pregame-2026-12-12.png` (compact player cards, 3 + 2, no game stats).

**Not done**

- Not deployed, not turned on, nothing posted to Discord. Not tried on the real Discord (the `/ready` registration and the reaction endpoints are tested against a fake only). First real test = trial in the test channel after a deploy (runbook).
- No opt-out, no "last 8 weeks" rule (as agreed). Lint not run as a gate.
- 2026-12-07 01:45 Lead4: merge check. Paths: all in "May edit" except `apps/discord/src/front-office-main.ts` (the wiring)
  and `apps/web/src/lib/discord/pregame.ts` (+ test, next to the post-game helper): both needed; the Lead's path list was
  too narrow, accepted. Re-run: discord 2111/2111, web pregame 3/3, db ready-ping 1/1, typecheck db/discord/web clean,
  prettier clean. Live `front_office_settings`: talks/goals/deadline all ON. Operator saw text, tag list and card:
  "merge and deploy in trial". Merged `43f8ee02` (rebased over a docs-only commit).
- 2026-12-07 01:49 Lead4: deployed on HE (operator "merge and deploy in trial"): `READY_PING_MODE=trial` in `.env`
  (backup `.env.bak-2026-12-07-pre-ready`), rollback `:rollback-he-2026-12-07-pre-ready` (web, frontoffice). Logs: "ready
  ping: trial (test channel, nobody is pinged)", "/ready registered on Bunk" (Bunk's only command; Ray's set is separate).
  Site 200. Nothing posted.
