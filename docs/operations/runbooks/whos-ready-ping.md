# Runbook: "Who's ready to play tonight?" ping

Task: `docs/tasks/2026-12-07-discord-whos-ready-ping.md`. Code: `apps/discord/src/front-office/ready*.ts`.

## What it does

On a **Friday or Saturday**, at **16:30 America/Edmonton**, one post asks the members who played an
NHL 27 game who is in tonight. Members answer with a reaction: ✅ in, ❌ out.

- **Voice (task `2026-12-11-discord-ready-ping-bunk-voice.md`):** Bunk speaks in first person, terse and
  gruff, no swearing. Bunk has 5 openers and 3 closers (`BUNK_OPENERS`, `BUNK_CLOSERS` in
  `ready-text.ts`); the pair is chosen from the Edmonton date, so a restart gives the same text and
  two ping nights in a row never share an opener or a closer. Opener 4 ("{streak} straight") is used only
  when the live win streak (`getWinStreak`, DNF games skipped) is 3 or more; if that read fails the ping
  goes without it. The lineup card post has two lines for 5 or more in (by night) and one for 4 in.
  Ray (Club Finals nights) has one fixed text.
- **Positions on the card post:** the card text names who starts where ("Starting tonight: LW a, C b, RW c,
  D d and e."), read from the web route `/internal/discord/pregame/lineup` (`ready-lineup.ts`, 10 s limit).
  With 6 or more in it adds "Bench: ...". Open slots and the goalie are never named. If the route fails the
  card names the players only, and the log has one line `lineup positions unreadable`.

- **Who asks:** Bunk. Ray asks when a Club Finals attempt is open and its last game is at most 14
  days old (`FINALS_OPEN_DAYS` in `ready.ts`).
- **Who is tagged:** members (a player page exists) with at least one NHL 27 game, who have a Discord
  ID stored. Never guests, never the AI goalies. A member with no Discord ID is not tagged.
- **Lineup card:** Bunk replies to the ping with the pregame card (the players who are in, on their
  player cards, no game stats). 5 in: the card goes out at once. 4 in: it goes out at the usual start
  (Friday 18:30, Saturday 19:00). Fewer than 4 at that time: nothing more is posted. One card a ping.
- **Window:** the ping is posted from 16:30 up to 17:00 only. If the service is down for the whole
  window, that night has no ping.

## The switch

`READY_PING_MODE` in `.env` (default empty = OFF). Passed to the `frontoffice` container.

| Value   | Channel                      | Pings                                       |
| ------- | ---------------------------- | ------------------------------------------- |
| (empty) | none                         | none                                        |
| `trial` | `FO_TEST_CHANNEL_ID`         | **nobody** (names as plain text)            |
| `live`  | `FO_LIVE_CHANNEL_ID` (#chel) | the members (`<@id>`); needs `FO_MODE=live` |

The ping also needs the front office to run: the `talks_on` switch must be ON (same as the other
front office jobs) and the `frontoffice` profile must be up. Turning `talks_on` OFF stops the ping.

Turning the ping on, off or to a new channel is a **High** change (guide section 7). The operator
approves each step.

## No-ping rule (trial)

Every message sends `allowed_mentions` explicitly. Trial: `{ "parse": [] }`, the text has no `<@`,
`@everyone` or `@here`, and the REST layer refuses a trial text that holds one. Live: `{ "parse": [],
"users": [<the tagged ids>] }`. The lineup card post never pings, in either mode.
Tests: `ready.test.ts` ("NO-PING RULE"), `ready-rest.test.ts` ("NO-PING RULE at the wire").

## Test on the bot test channel (trial)

1. In `.env` on Hotel-Echo: `READY_PING_MODE=trial`. Rebuild and redeploy `frontoffice` (skill
   `docker-redeploy`; operator's OK first).
2. In Discord, the GM types `/ready` (registered on Bunk's application; only the GM may use it).
   Bunk posts the trial ping in the test channel. Nobody is pinged.
3. React ✅ on the post. At 5 ✅ from tagged members, Bunk replies with the card.
4. Look at the post and the card. Set `READY_PING_MODE=` (empty) to stop.

`/ready` posts at any time and on any day (a test or an odd night). It has its own key
(`<date>:<mode>:m<HHMM>`), so it does not use up the scheduled ping.

Dry run with no Discord and no database write (reads members, title and Club Finals state):

```
DATABASE_URL='…read-only connection…' node apps/discord/dist/front-office/ready-dry-run.js \
  --date 2026-12-12 [--in 3,2,1,8,6] [--render --out ./ready-preview]
```

`--render` needs `DISCORD_INTERNAL_TOKEN` and `WEB_INTERNAL_URL` (a web server on the same data).

## Go live (operator's OK)

1. Trial worked on at least one test post.
2. `.env`: `READY_PING_MODE=live` (and `FO_MODE=live`). Redeploy `frontoffice`.
3. The next Friday or Saturday at 16:30 the ping goes to #chel. To stop: `READY_PING_MODE=` and
   redeploy, or `talks_on` OFF.

## How state is kept

No new table. Each ping writes lines in `news_press_box_audit` with kind `fo_ready_claim`,
`fo_ready_post`, `fo_ready_cardclaim`, `fo_ready_card` and `fo_ready_end` (target = `<date>:<mode>`).
A claim line is written BEFORE any send and is never retried: a crash can lose a post but never
double it. A restart reads the lines back and carries on. Reactions are read by polling the REST
reaction list every poll (15 s) while a ping is open (no gateway intent change, nothing to lose on a
restart).

## Known limits

- Both ✅ and ❌ from one member counts as out.
- A ping lives for its own evening: after local midnight no card goes out.
- `/ready` is a guild command on Bunk's application. If Bunk's invite lacks the
  `applications.commands` scope, the log shows "command registration failed" and the command is
  missing (the scheduled ping still works).
- A ping whose send fails is not retried (the claim stays). The log line names the status only.
