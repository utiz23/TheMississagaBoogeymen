# Runbook: media scenes with the front office

Status: written 2026-12-07 with task `docs/tasks/2026-12-04-press-front-office-media.md`. Not
deployed. A deploy needs the operator's OK.

Readers: the operator (the GM) and the website Lead.

## 1. What it does

- A reporter asks the front office a question in public. The answer comes in a thread.
- One scene has one question and one answer. It can have one follow-up and its answer.
- The reporter posts the question in the channel with the reporter's own bot. The front-office
  member starts a thread on that message and answers there.
- Who can answer: Ray, Bunk, Sully and Hal. Dot never answers. Hal answers only on a big moment
  (a Club Finals win or a Club Finals round win). Sully answers only about a client (a player).
- The service is `frontoffice`. The scenes do not use the `press` service.

## 2. The switch: `FO_MEDIA_MODE`

| Value          | What happens                                                           |
| -------------- | ---------------------------------------------------------------------- |
| unset or `off` | No scenes. No `/media` command. This is the default.                   |
| `trial`        | Scenes post only in the test channel (`FO_TEST_CHANNEL_ID`).           |
| `live`         | Scenes post in the live channel. Only when `FO_MODE=live` is also set. |

- `FO_MEDIA_MODE=live` with a trial front office (`FO_MODE` not `live`) gives `trial`.
- Scenes also need at least one reporter token (`PRESS_TOKEN_BARLOW` and the others). These are
  the same tokens as the `press` service. A reporter with no token never asks.
- If a setting is missing, the service logs one line, `[frontoffice] media scenes off: ...`, and
  the scenes stay off. The rest of the front office works as before.
- When scenes are on, the service logs `[frontoffice] media scenes on (trial)` or `(live)`.

## 3. The manual scene: `/media` (GM only)

The command is on Ray's app. Only the GM (`FO_GM_USER_ID`) can use it. The reply is private.

| Option     | Required | What it is                                                                     |
| ---------- | -------- | ------------------------------------------------------------------------------ |
| `who`      | yes      | `ray`, `bunk`, `sully` or `hal`.                                               |
| `topic`    | yes      | Your brief to the reporter. It is never posted word for word.                  |
| `reporter` | no       | The reporter who asks. Unset = the service picks one with a token.             |
| `player`   | no       | A gamertag or site name. One player only. Sully needs one.                     |
| `angle`    | no       | `availability`, `contract`, `rumour`, `night`, `big_moment`, `open` (default). |

Example: `/media who: bunk reporter: barlow player: JoeyFlopfish angle: availability topic: Joey
on LTIR since October. Return date?`

The reply says "Scene started: ...". The scene posts in a minute or two.

The command refuses, with no model call and no post, when:

- `who` is Dot.
- The player asked to be left out of the press (press level `out`).
- `who` is Hal and the last night has no big moment.
- `who` is Sully and no player is named.
- The name matches no player, or more than one.
- A scene is being written now.

## 4. The automatic scenes

They run only when the media switch is on AND the talks switch (`talks_on`, on the admin page)
is ON. The service checks every 5 minutes.

- **After a contract event**: at most one scene per day (Edmonton date). Ray answers. The order
  is: a signing, then a default deal at the deadline, then talks that ended. A player with press
  level `out` is skipped. If every player is `out`, the day is closed with no post.
- **After a game night**: at most one scene per night. It runs 3 to 20 hours after the last game
  of the night. A big moment gives Hal. Otherwise the angle turns over: a player who is away
  (Bunk), a rumour about a player of the night (Ray), the night itself (Bunk). The angle of the
  last scene is not used again.
- The contract scene goes first. One pass posts one scene at most.

## 5. The marker (how a scene is not posted twice)

- Before a scene posts, the service writes one audit row: table `news_press_box_audit`, kind
  `fo_media_scene`. The target is `night:<date>`, `contract:<date>` or `manual:<time>`.
- No new table, no migration. A restart does not post the same scene again.
- To see the scenes:

```bash
ssh hotel-echo 'docker exec eanhl-team-website-db-1 psql -U eanhl -d eanhl -c "SELECT target, summary FROM news_press_box_audit WHERE kind = '\''fo_media_scene'\'' ORDER BY id DESC LIMIT 10"'
```

## 6. The checks on each line

- Numbers come only from the data. Names: only the speaker, the player and the reporter.
- Bunk never states money. No swearing. The press levels and the private-state boundary of the
  front office apply.
- A reporter never copies 5 or more words in a row from your brief.
- A rumour must be labelled ("word is", "I'm told"). An answer never confirms a rumour. A rumour
  is never stored as a fact.
- No health words (body parts, doctors). "IR" means time away from games.
- A bad line gets one rewrite. If that is bad too, a fixed line is used and the scene has no
  follow-up.
- Each model call goes through the spend limit of the front office.

## 7. Turn it on (trial)

1. In the host `.env`, set `FO_MEDIA_MODE=trial`. Check that `FO_TEST_CHANNEL_ID` and the
   `PRESS_TOKEN_*` values are set.
2. Rebuild and restart `frontoffice` (see the `docker-redeploy` skill).
3. Check the log for `media scenes on (trial)`.
4. Use `/media` once. Read the scene in the test channel.

## 8. Turn it off

1. In the host `.env`, set `FO_MEDIA_MODE=off` (or remove the line).
2. Restart `frontoffice`. The `/media` command is removed at the next start.

To stop only the automatic scenes, turn the talks switch OFF on the admin page. This also stops
the talks.

## 9. The dry run (no model, no post, no write)

```bash
cd apps/discord
node src/front-office/media-dry-run.ts --live-read /path/snapshot.json > scenes.md
node src/front-office/media-dry-run.ts --replay /path/snapshot.json > scenes.md
```

- `--live-read` reads the live database once, in a read-only transaction, and saves a snapshot.
- `--replay` uses the snapshot only.
- The model is a fake with fixed lines. Three events that the data does not have are staged, and
  the output says so.
