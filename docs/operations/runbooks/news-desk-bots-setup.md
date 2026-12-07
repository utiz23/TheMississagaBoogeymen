# News Desk Bots — Discord Setup Runbook

## Purpose

Each news desk reporter becomes a Discord bot. This runbook shows how to create
the bot accounts, invite them to the server, and give the program their tokens.
Spec: `docs/superpowers/specs/2026-10-25-news-desk-bots-design.md`, section 8.

You do this one time, before the first trial night. It takes about 30 minutes.

## Cost

Prices come from `apps/discord/src/news/cost.ts` (model `claude-opus-5-5`): input $4 and output
$20 per million tokens. One scrum (2 questions + 2 follow-ups, each written and reviewed) is about
8 calls, about **$0.25**. A GM note is about $0.03; a reaction follow-up about $0.06.

Real spend of the news desk alone (updated 2026-11-13): $1–5 per game night (November $15.17 by
11-13). The monthly cap is `NEWS_MONTHLY_LIMIT_USD=100` on Hotel-Echo (operator, 2026-11-13); the
Anthropic workspace limit must be the same or higher. Scrums add about $0.25–1 per game night.

The 80% rule (spec section 10): when the month's spend reaches 80% of the cap ($80), scrums and
reaction follow-ups stop first. Posts and night recaps continue.

## What you need

- A Discord account with "Manage Server" on the team server.
- The server `.env` on Hotel-Echo (`~/eanhl-team-website/.env`).
- 30 minutes of quiet. Do not paste tokens in chat or in git.

## The nine applications

Create **nine** applications. The name of each application must match exactly:

| Reporter id | Application name |
| ----------- | ---------------- |
| barlow      | Wade Barlow      |
| voss        | Talia Voss       |
| mercer      | Dex Mercer       |
| halberd     | June Halberd     |
| vale        | Rico Vale        |
| quill       | Mara Quill       |
| rink        | Father Rink      |
| pettibone   | Gord Pettibone   |
| bergstrom   | Lyle Bergstrom   |

There is no tenth "desk" bot. The slash commands (`/scrum` and the others) live
on the Wade Barlow application. The other eight applications have no commands.

## Step 1: Create the application (do this for each of the nine)

1. Open `https://discord.com/developers/applications`.
2. Click **New Application**.
3. Type the name from the table. Copy it exactly.
4. Accept the terms. Click **Create**.
5. On the **General Information** tab, click the app icon.
6. Upload the picture for this reporter. Download it first from
   `https://boogeymen.app/news/avatar/<id>`. Use the reporter id from the table.
   Example: `https://boogeymen.app/news/avatar/barlow`. Each picture is a
   256 x 256 PNG.
7. Click **Save Changes**.

## Step 2: Set up the bot (each application)

1. Open the **Bot** tab.
2. Check that the bot username is the reporter name. If not, change it.
3. Upload the same picture as the bot avatar. Click **Save Changes**.
4. Turn **Public Bot** off. Only you invite these bots. Discord then shows "Private
   application cannot have a default authorization link": open **Installation**,
   set **Install Link** to **None**, click **Save Changes**, and come back to the
   Bot tab (found 2026-11-13).
5. Find **Privileged Gateway Intents**. Make sure all three are **off**:
   - **Presence Intent**: off
   - **Server Members Intent**: off
   - **Message Content Intent**: off

   This is true for all nine bots at first. The bots do not read chat. Players
   answer through a pop-up (modal), not in chat.

   Exception, only for typed answers (2026-11-13): to let a player type the
   answer in the scrum thread, turn **Message Content Intent** on for
   **Wade Barlow only**. Then set `PRESS_TYPED_ANSWERS=1` in `.env` and
   restart `press`. Never set it before the portal switch is on: Discord
   refuses Barlow's login (the log says so, close code 4014). The Answer
   button keeps working. Without the flag the bots read no chat.

6. Click **Reset Token**. Click **Copy**. Put the token in a safe place for
   Step 4. Discord shows it one time only. If you lose it, click Reset Token
   again.

Reactions need reaction events. There is no switch for them in the portal. The
program turns on reaction events for Wade Barlow's bot itself. You do nothing.

## Step 3: Invite each bot to the server

1. Open the **OAuth2** tab. Click **URL Generator**.
2. Under **Scopes**, tick `bot` and `applications.commands`.
3. Under **Bot Permissions**, tick these seven:
   - View Channel
   - Send Messages
   - Send Messages in Threads
   - Create Public Threads
   - Read Message History
   - Add Reactions
   - Embed Links
4. Copy the **Generated URL** at the bottom. Open it in your browser.
5. Choose the team server. Click **Authorize**.

Shortcut: you can build the URL yourself. Replace `<APPLICATION_ID>` with the
**Application ID** on the General Information tab:

```
https://discord.com/oauth2/authorize?client_id=<APPLICATION_ID>&scope=bot%20applications.commands&permissions=309237730368
```

The number `309237730368` is the sum of the seven permissions above. If the URL
generator shows a different number, use the one the generator shows.

After you invite all nine, the server member list shows nine new bots.

## Step 4: Put the tokens in the server `.env`

Connect to Hotel-Echo: `ssh hotel-echo`. Open `~/eanhl-team-website/.env`.
Add one line for each bot. The variable name is `PRESS_TOKEN_` plus the
reporter id in capital letters:

```
PRESS_TOKEN_BARLOW=
PRESS_TOKEN_VOSS=
PRESS_TOKEN_MERCER=
PRESS_TOKEN_HALBERD=
PRESS_TOKEN_VALE=
PRESS_TOKEN_QUILL=
PRESS_TOKEN_RINK=
PRESS_TOKEN_PETTIBONE=
PRESS_TOKEN_BERGSTROM=
```

Paste each token after the `=`. No quotes. No spaces. Do not commit this file.
Do not send a token in chat. If a token leaks, click **Reset Token** in the
portal and put the new token in the `.env`.

## Step 5: Copy the Discord IDs

1. In Discord, open **User Settings**, then **Advanced**.
2. Turn **Developer Mode** on.
3. Right-click the item below. Click **Copy ID** (or **Copy Server ID**,
   **Copy Channel ID**, **Copy User ID**).

| Variable                | What to right-click                                     |
| ----------------------- | ------------------------------------------------------- |
| `PRESS_GUILD_ID`        | The team server icon in the left bar                    |
| `PRESS_TEST_CHANNEL_ID` | The bot test channel (only you are in it)               |
| `PRESS_LIVE_CHANNEL_ID` | the game channel (where the game results and news post) |
| `PRESS_GM_USER_ID`      | Your own name in the member list (you are the GM)       |

Add them to the same `.env`:

```
PRESS_GUILD_ID=
PRESS_TEST_CHANNEL_ID=
PRESS_LIVE_CHANNEL_ID=
PRESS_GM_USER_ID=
PRESS_MODE=trial
```

`PRESS_MODE` decides where the bots post. Only the exact value `live` makes the
bots post in the game channel. Any other value, or no value, is trial mode: the
bots post in the bot test channel only. **Open trial** (operator, 2026-11-13): the
picked player is pinged there and anyone in that channel may take part; taking
part is agreement. Trial scrums and answers are marked test and are never used in
public stories. Teammates you want in the trial must be able to see the bot test
channel. Keep `trial` until a trial night goes well. You change it to `live`
yourself.

## Step 6: Check

- The server shows nine bots. They look offline until the program starts.
- Each bot has the right name and picture.
- In the portal, every bot shows all three privileged intents **off** (Wade Barlow
  may show Message Content **on** when typed answers are in use).
- The `.env` has nine `PRESS_TOKEN_*` lines, four ID lines, and `PRESS_MODE`.
- The bot test channel lets all nine bots view it and send messages. Check the
  channel permissions if a bot cannot see it.

Do not start the bots yet. Follow the release checklist below.

## Problems

- **Invite link says "Integration requires code grant"**: on the **Bot** tab,
  turn **Requires OAuth2 Code Grant** off.
- **A bot cannot post in a channel**: open the channel settings. Give the bot's
  role View Channel, Send Messages, and Create Public Threads.
- **Token lost or leaked**: Bot tab, Reset Token, update the `.env`.
- **`/gm` is missing in Discord**: the command is for administrators by
  default. Open **Server Settings**, then **Integrations**, then **Wade
  Barlow**. Find `/gm` and allow yourself.

## Release checklist

Do these steps in order. Run all commands on Hotel-Echo (`ssh hotel-echo`, then
`cd ~/eanhl-team-website`). Docker is not on the main PC. Do the steps above
(nine bots, tokens, IDs) first.

Deploy from `main`, after the `feat/news-desk-bots` branch is merged. Do not
deploy from the feature branch. Run `git pull` on `main` first.

Replace `<date>` in the commands with today's date (`YYYY-MM-DD`).

0. **Approve the privacy text.** The new text about scrum answers and Discord
   reactions is in `apps/web/src/content/legal/privacy.tsx` and
   `data-collection.tsx` (section "News posts written by an AI service"). It is
   a **draft**. Read it. Approve it, or change the words. Do this **before** you
   build the `web` image in step 4: the text goes to the site with that image. If you change the words
   later, rebuild and restart `web` again:

   ```
   docker compose build web
   docker compose up -d --no-deps web
   ```

1. **Check the compose file.** Run:

   ```
   docker compose --profile press config --services
   ```

   The list must include `press`. If it does not, stop: the compose file is not
   the new one.

2. **Take a fresh database backup.** Do this before the migration.

   ```
   docker exec eanhl-team-website-db-1 pg_dump -U eanhl -d eanhl -Fc > ~/eanhl-pre-press-<date>.dump
   ```

   Check that the file is not empty: `ls -l ~/eanhl-pre-press-<date>.dump`. If
   the size is 0 bytes, **stop**. Do not continue. The backup failed: find out
   why first. The normal backup procedure is in
   `docs/operations/backup-producer.md`.

3. **Apply migration 0072 on the live database.** Do this before the new code
   runs. The command is in the header of the file. It is safe to run twice.

   ```
   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
     eanhl-team-website-db-1 psql -U eanhl -d eanhl -v ON_ERROR_STOP=1 -f - \
     < packages/db/migrations/0072_news_press.sql
   ```

4. **Rebuild the images.** Tag a rollback image first. Rebuild `web` as well:
   it holds the nickname list and the privacy text. `docker compose up -d`
   alone reuses the old image, so always build.

   ```
   docker tag eanhl-team-website-web:latest eanhl-team-website-web:rollback-he-<date>-pre-press
   docker tag eanhl-team-website-news:latest eanhl-team-website-news:rollback-he-<date>-pre-press
   docker compose --profile news --profile press build web news press
   docker compose --profile news --profile press up -d --no-deps web news press
   ```

   The `press` image is new, so it has no old version to tag. Check the logs:

   ```
   docker logs eanhl-team-website-web-1 --tail 20
   docker logs eanhl-team-website-news-1 --tail 20
   docker logs eanhl-team-website-press-1 --tail 20
   ```

5. **Trial night.** Leave `PRESS_MODE` unset (or `trial`) in `.env`. Play one
   game night. The bots post in the bot test channel only. The picked players
   are pinged there (open trial); anyone in that channel may take part.
6. **Read the trial.** Read the trial posts in the test channel and on
   `/admin/news`. Check the scrum questions, the answers, the nicknames and the
   spending. Delete anything wrong.
7. **Go live.** Check that the approved privacy text is on the site (the
   `web` image from step 4, or a later rebuild). Check that `.env` has
   `NEWS_DRY_RUN=0`. The bots post only what the news desk writes for real:
   while the desk is in dry run, live press mode posts nothing in the game channel.
   Then set `PRESS_MODE=live` in `.env` and restart the two services:

   ```
   docker compose --profile news --profile press up -d --no-deps news press
   ```

   The bots now post in the game channel.

## Rollback

If something goes wrong:

1. Stop the press bots:

   ```
   docker compose stop press
   ```

2. Remove `PRESS_MODE` from `.env` (or set it to `trial`).
3. Put the old images back and restart `web` and `news`. The news desk posts
   through the webhook again:

   ```
   docker tag eanhl-team-website-web:rollback-he-<date>-pre-press eanhl-team-website-web:latest
   docker tag eanhl-team-website-news:rollback-he-<date>-pre-press eanhl-team-website-news:latest
   docker compose --profile news up -d --no-deps web news
   ```

Bot posts that are already in the channel stay. Their buttons no longer work.
Delete them by hand if you want to.

The migration stays. It does no harm. To undo it, use the rollback SQL in the
header of `packages/db/migrations/0072_news_press.sql`.

## Panel scrums and `/gm ask` (migration 0073)

A player is now asked by a panel of reporters. A picked player gets 3 reporters, one question
each. A volunteer ("Talk to the press", `/scrum`) gets 2 reporters and no follow-up. Each
reporter posts in their own name, in the player's own scrum thread (T6, below). Each picked player has a target
of 3 to 6 questions and follow-ups (3: 10%, 4: 25%, 5: 50%, 6: 15%). A follow-up is always
by the reporter who asked the question before it. An unusable answer gets no follow-up, so
that round is shorter.

Every reporter bot must be able to post in threads of the game channel (the same
permission that lets the bots post in the channel). Check this in the first live scrum.

**Apply the migration before the new code runs**, after a fresh backup (same steps as
migration 0072 above). It is safe to run twice, and it only adds things:

```
docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
  eanhl-team-website-db-1 psql -U eanhl -d eanhl -v ON_ERROR_STOP=1 -f - \
  < packages/db/migrations/0073_press_panel.sql
```

To undo it, roll the code back first, then run the rollback SQL in the header of
`packages/db/migrations/0073_press_panel.sql`.

`/gm ask player:<user> question:<text> [reporter] [exact] [game]` (GM only): the player joins
that game's scrum as a GM request, and the chosen reporter asks the question as the player's
first question. `exact` is on by default: the question goes out word for word. With `exact`
off, the reporter writes it as a topic in their own voice. A "Leave me out" player, a question
that names such a player, and a "Go easy" player with a critical question (or no AI check)
are refused in private.

Pop-up answers are shown in the thread as soon as they are sent. The one exception is an
answer that names a "Leave me out" or forbidden person. An unusable answer is acknowledged
with a short line and is never quoted later.

## Interviews (task T3, 2026-11-13)

An interview is a long question round: one reporter asks one player about 7
questions in a thread. Then the reporter writes a Q&A article for `/news`. Its
teaser goes to the channel like other articles. Task file:
`docs/tasks/2026-11-13-discord-press-interviews.md`.

How an interview starts:

- **`/gm interview player:<user> reporter:<optional> topic:<optional>`**: the GM
  only. The reporter posts an offer with an Accept button within 15 seconds.
- **`/interview`**: a player starts their own. No Accept: the first question
  comes at once. At most one per player in 7 days.
- **Automatic**: after a night recap, when a player reached a milestone or
  played a "Historic" game. At most one offer for the club in 7 days.

Rules in the code:

- The player has 30 minutes to accept. No answer is a no. No reminder.
- 30 minutes for each answer. A typed answer in the thread counts when
  `PRESS_TYPED_ANSWERS=1`. With it on, the questions have no Answer button
  (T6); an Answer button on an older message still opens the pop-up.
- A short "I'm done" or "that's it" ends the interview politely. No answer in
  30 minutes ends it too.
- The article is written only with 3 or more usable or joke answers. Answers
  are only shortened (each cut is marked "…"). The quote check and the review
  apply.
- Never for "Leave me out" players, guests or AI goalies. "Go easy" players get
  no criticism. Interviews stop at 80% of the monthly money limit.
- Trial (`PRESS_MODE` not `live`): everything is test. The article is a test
  item. Only the trial mirror posts its teaser in the test channel.

Deploy (operator's OK first):

1. Take a fresh database backup (step 2 of the release checklist, file name
   `~/eanhl-pre-interviews-<date>.dump`). Check that it is not empty.
2. Apply migration 0074. It adds two new tables only. It is safe to run twice.

   ```
   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
     eanhl-team-website-db-1 psql -U eanhl -d eanhl -v ON_ERROR_STOP=1 -f - \
     < packages/db/migrations/0074_press_interviews.sql
   ```

3. Tag rollback images for `web`, `news` and `press`. Then rebuild and restart
   the three services (`docker compose --profile news --profile press build web
news press`, then `up -d --no-deps web news press`). The press service puts
   `/interview` and `/gm interview` on the server when it starts. Look for
   `[press] commands registered` in its log.

Rollback: put the old `press` image back and restart `press`. The commands go
away at the next start. Articles already written stay as normal news items. The
tables do no harm. To remove them, use the rollback SQL in the header of
`packages/db/migrations/0074_press_interviews.sql`.

## Discord replies (task T4, 2026-11-13)

Task file: `docs/tasks/2026-11-13-discord-press-replies.md`. Three changes, and a
fix for typed answers.

**Typed answers fix.** Players still had to press Answer. Cause found in the
code (not proven live): Wade Barlow reads the messages, but discord.js drops a
message whose thread is not in Barlow's channel cache. Now:

- Barlow reads the raw gateway message event, so the cache does not matter.
- Barlow joins every thread a reporter starts, and at start-up every open thread
  under the press channel. Look for
  `[press] thread join: Barlow is in N of M open threads` in the `press` log.
- Each message in a thread gets one log line, never its text:
  `[press] thread message: thread <id> user <id>: ... taken` or
  `not taken (<why>)`.

**1. Reply to a question.** In a scrum or interview thread, a Discord Reply to
the reporter's question message is the answer to that question, for the asked
player only. A reply to an earlier question, to someone else's question or to
any other message is ignored. A plain message still answers. Needs
`PRESS_TYPED_ANSWERS=1`.

**2. Reporter lines reply to answers.** The reporter's follow-up, its
acknowledgement and its closing line are Discord replies to the player's answer
(the typed message, or the bots' echo of a pop-up answer).

**3. Replies to wire posts** (off by default). A team member replies to a
reporter's post in the press channel; the reporter may answer, as a reply. On
only with `PRESS_TYPED_ANSWERS=1` **and** `PRESS_WIRE_REPLIES=1` in `.env`.

- Only members with a linked Discord. Never "Leave me out"; "Go easy" gets no
  criticism.
- About half of the replies get an answer (the same person on the same post
  always gets the same result). One answer per person per post. At most 8 a
  night. None after the 80% budget stop. No answer to a correction or to a post
  older than 24 hours. The answer pings nobody.
- The reply text goes to Claude as data and is not stored. The answer and the
  message IDs are stored in `news_wire_replies` (migration 0075).
- Log: `[press] wire reply: item <id> user <id>: answered by <reporter>` or
  `no answer (<why>)`.

Deploy (operator's OK first):

1. Take a fresh database backup (step 2 of the release checklist). Check that
   it is not empty.
2. Apply migration 0075. It adds one new table only. It is safe to run twice.

   ```
   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
     eanhl-team-website-db-1 psql -U eanhl -d eanhl -v ON_ERROR_STOP=1 -f - \
     < packages/db/migrations/0075_press_wire_replies.sql
   ```

3. Set `lastUpdated` of the privacy policy and the data collection policy
   (`apps/web/src/lib/legal/legal-docs.ts`) to the release day, if it is not
   already that day.
4. Tag rollback images for `web`, `news` and `press`. Rebuild and restart the
   three services. To turn on item 3, add `PRESS_WIRE_REPLIES=1` to `.env`
   before the restart (turning a poster on is a High step: the operator's OK).

Rollback: remove `PRESS_WIRE_REPLIES` (item 3 stops at the next start), or put
the old `press` image back. The table does no harm; its rollback SQL is in the
header of `packages/db/migrations/0075_press_wire_replies.sql`.

## Hard lines and feuds (task T5, 2026-11-13)

Task file: `docs/tasks/2026-11-13-discord-press-hard-lines-feuds.md`.

**A. Hard lines: never acknowledged.** A player message with a slur, a threat, a
real person outside the club (a politician, a celebrity, any public figure),
politics, family or a real-life private matter gets no reaction at all: no reply,
no acknowledgement, no echo of a pop-up answer, never quoted, never stored, no
feud points. It does not count as an answer: the open question stays open and
the player can still answer properly in the window. This covers scrum answers
(pop-up and typed), interview answers and replies to wire posts.

- Two checks run before any reaction: a short slur list in code (no model
  call), then one cheap Claude call that says "off-limits" and whether the
  message insults a reporter. The answer judge also has an `offlimits` class as
  a second line.
- The check fails closed. If it cannot run (API error, refusal, the extras
  budget spent), the message is treated as off-limits: the bots stay silent.
  Each answer now costs one more small call.
- Log line, never the text: `... off-limits, not acknowledged (<slur | model |
check failed | judge>)`.
- "Unusable" (no content, abuse of a teammate, a crude answer) is still
  acknowledged briefly, as before.

**B. Feuds.** A message that insults a reporter (and is not off-limits) adds
points between that player and that reporter: 1 for a rude or cheeky message,
2 for swearing or a hard insult. Points fade by half every 7 days. Levels:
simmering from 2 points, feud from 5, open war from 10 (top 12).

- The reporter's questions, judgements, interview questions and wire answers get
  cooler and sharper at any level (professional, hockey only, never profanity,
  never about real life, never naming the insult).
- At feud and above, the night recap and the weekly column may tell it as that
  reporter's view ("Erb and Pettibone are not on speaking terms"), and that
  reporter is three times likelier on the player's scrum panel.
- "Go easy" players: points may be stored, nothing is ever used. "Leave me out":
  nothing, not even points.
- Messages that are not answers (no question open for that player) in a press
  thread count too, by a code check only: a reporter's name plus a rude word.
- The GM sees the feuds on `/admin/news` ("Press feuds (GM only)").
- Log: `[press] feud: <where>: <reporter> +2 (strong insult)`.

**C. No crude quotes.** The recap, column, interview and wire pieces never quote
or paraphrase profanity, slurs or crude lines, also not as a joke (a clean joke
may be quoted as a joke). The judge marks a crude answer `unusable`; code also
drops any stored answer with a swear word or slur from the quote material, and
every written text with such a word fails the check. Mild words (hell, damn,
crap) are not crude. `NEWS_RULES_VERSION` is `2026-11-13.4`.

Deploy (operator's OK first):

1. Take a fresh database backup (step 2 of the release checklist). Check that
   it is not empty.
2. Apply migration 0076. It adds one new table only. It is safe to run twice.

   ```
   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
     eanhl-team-website-db-1 psql -U eanhl -d eanhl -v ON_ERROR_STOP=1 -f - \
     < packages/db/migrations/0076_press_feuds.sql
   ```

3. Tag rollback images for `web`, `news` and `press`. Rebuild and restart the
   three services (`web` for the admin line, `news` for the recap and column,
   `press` for the rest).

Without the table, nothing breaks: feud points are not saved (one log line per
insult), every level reads "none", the admin line says "not available yet", and
the recap is written without a storyline. Hard lines and "no crude quotes" do
not need the table.

Rollback: put the old `press` and `news` images back. The table does no harm;
its rollback SQL is in the header of `packages/db/migrations/0076_press_feuds.sql`.

## Relationships: from open war to glazing (task T9, 2026-11-14)

Task file: `docs/tasks/2026-11-14-discord-press-relationships.md`. Replaces T5's feud-only
points with one signed number per player and reporter. Needs a migration; deploy `press`,
`news` and `web` after it.

- Levels: open war (-10 or lower), feud (-5), simmering (-2), neutral, warm (+2), fan (+5),
  glazing (+10). Top +-12. Half-life 7 days (toward zero).
- Down: an insult (as T5). Up: thanks or a compliment to that reporter (the hard-line check
  reads it), a usable answer the judge rates strong, a big night that matches the reporter's
  taste (once per night recap). Off-limits never moves it. "Leave me out": nothing stored.
  "Go easy": never the feud side, favour allowed. A test scrum changes nothing.
- Each reporter has a disposition (homer +2 .. critic -2: scales the steps, small lean) and a
  range (floor and ceiling). Father Rink never goes below neutral (hard rule). Values are in
  `packages/db/src/news/reporters.ts` (code, no override until the Press Box L4).
- Effects: warm, fan, glazing give warmer questions and replies (tone only, facts from the
  sheet); fan and glazing reporters are likelier on the panel and as interviewer; the night
  recap and the weekly column may tell feud, open war, fan and glazing as that reporter's view.
- The GM sees it on `/admin/news` ("Press relationships (GM only)").
- Log: `[press] relationship: <where>: <reporter> +1.5 (praiseNice)`.
- Deploy (operator's OK first): backup, then apply `0078` (it renames `news_press_feuds`,
  turns the T5 points negative and works also when 0076 was never applied; safe to re-run):

  ```
  docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
    eanhl-team-website-db-1 psql -U eanhl -d eanhl -v ON_ERROR_STOP=1 -f - \
    < packages/db/migrations/0078_press_relationships.sql
  ```

  Then tag rollback images and rebuild `web`, `news`, `press`. Apply 0078 BEFORE the new code:
  the old code reads `news_press_feuds`, which 0078 renames. `NEWS_RULES_VERSION` is `2026-11-14.2`.

- Rollback: the SQL is in the header of the 0078 file (run it before putting the old images back).

## One thread per player (task T6, 2026-11-14)

No migration. Deploy `press` only.

- Each player's scrum has a thread of its own. A pinged player (automatic, GM note,
  `/gm ask`, `/scrum @player`, `/scrum random`): the thread starts from their ping
  message and is named `<Player> — press scrum`. A volunteer ("Talk to the press",
  `/scrum`): the reporter first posts a short line under the recap ("<Player> steps up
  to the mic", as a reply to the recap) and the thread starts from it. The recap keeps
  its "Talk to the press" button.
- In a player's thread only that player's messages count. Another person's message
  gets one log line (`a player's own thread`) and nothing else.
- Every reporter line after the player's first message is a Discord reply to the
  player's latest message and mentions only the player. This holds for scrums and
  interviews. The "no answer" closing replies to the latest message the press process
  remembers; after a restart it is a plain line.
- With `PRESS_TYPED_ANSWERS=1` the questions have no Answer button: the player just
  types. With it off the button is posted as before. An Answer button on an older
  message still opens the pop-up.
- A scrum made before this release keeps its one shared thread until it closes (every
  scrum of an older recap, up to 6 hours).
- To check after the deploy: accept one ping and confirm that the thread is named
  `<Player> — press scrum`, that the question has no button, and that the reporter's
  next line replies to your message.

## The bench: people in the call who did not play (task T7, 2026-11-14)

Migration 0077. Deploy `press`, `news` (shared recap code) and `web` (privacy text). The migration
is hand-applied with psql, before the code. It is idempotent: it makes `player_id` optional on the
five press tables and adds `person_role` / `display_name`. Rollback is in its header (it deletes the
rows made for bench people and the coach, then restores the old shape).

- **Who is "bench" for a game:** a Discord user who was in the same voice channel as the game's
  players from 20 minutes before to 30 minutes after the game's end, has the Chel role, did not play,
  is not a bot, and (a known player) is not on "Leave me out". The bot reads the guild's voice states
  (`GuildVoiceStates`, not privileged, no portal switch) and keeps them in memory only for 12 hours.
  Nothing about the call is stored. The privacy pages say so.
- **The coach:** set `PRESS_COACH_USER_IDS` in `.env` (a comma list; the coach is Discord user
  `431630903048011777`). The coach is named "Coach <server nickname>" and asked as the coach. The GM can
  ask or interview the coach any time; the coach steps up on their own only when in the call.
  `PRESS_BENCH_ROLE_ID` is optional (default: the Chel role `1423500221148696659`).
- **GM:** `/gm ask`, `/gm note` (a known player) and `/gm interview` accept a bench person. The
  private reply ends with "In the call, not playing: ...". "Call check unavailable" means the bot has
  no voice data yet (a restart): the GM may still name a known player or the coach.
- **Volunteers:** a bench person presses "Talk to the press" on the game's recap, or types `/scrum`.
  They get the volunteer round (2 reporters, no follow-up).
- **How they are asked:** the reporters are told the person did not play and ask about the team, the
  plan and what they saw. The night recap may quote them as "said Joey, watching from the call" or
  "said Coach Mike".
- **Log lines:** `[press] scrums: item N: GM ask for a bench person not used (<why>)`. Never a user id
  list of the call.
- **To check after the deploy:** join the team's voice channel with a second account that has the Chel
  role during or after a game, run `/gm ask` on that account: the reply should list it under "In the
  call, not playing".

## `/gm testscrum`: a free test scrum (task T8, 2026-11-14)

Deploy `press` only. No migration, no new switch. `PRESS_TEST_CHANNEL_ID` must be set in live mode too
(the compose file already passes it). Without it the command says "No test channel is set".

- **What it is:** a scrum that costs nothing and posts only in the bot test channel, also while
  `PRESS_MODE=live`. Use it to try the scrum steps (own threads, no Answer button, reporter replies,
  other users ignored, volunteers, bench people) without waiting for a game.
- **How:** `/gm testscrum [game] [player] [player2] [player3] [player4] [bench]`. Only the GM, only in the
  server (it is hidden from everyone else). `game` is a match id (default: the latest game, any age).
  `player..player4` are the people to ping (default: you). `bench` is one person to treat as watching
  from the call. The reply says what was made and where.
- **What happens:** a reporter posts a made-up recap line marked "(test scrum)" in the test channel,
  with the "Talk to the press" button. The scrum is open for 60 minutes. Each named person gets a ping
  there ("(test scrum) ... has a question for you") within one pass (15 seconds) and then their own
  thread. A named person who did not play, and the `bench` person, get the bench questions. The call
  is not checked in a test.
- **No AI at all:** questions, follow-ups, acknowledgements and closings are fixed lines from the
  reporters' own pools (never the same line twice in a thread). The hard-line check is the slur list
  only. Every usable answer is kept as a test row. No feud points, no articles, no quotes: the db
  queries for the night recap, its wait and `/scrum` leave test scrums out. The extras budget does not
  stop it. The model is never called (a test proves it with a model that throws).
- **Hidden item:** the scrum needs a news item to hang on. It is a hidden test row (soft-deleted, not a
  recap, never sent by the desk, no message id), so no feed, mirror, reaction or wire reply sees it.
  `deleteTestNewsItems` removes it with the rest of the test rows.
- **Not covered:** fan reactions and wire replies on the test recap do nothing (by design: they would
  call the model). Interviews are not part of it.

## A long-absence return is a Big event (task press-big-return, 2026-12-06)

Deploy `news` and `press` (and `memory` if it runs as its own service). No migration, no new switch.

- **Rule:** a member's game is a "long-absence return" when he missed 20 or more counted club games of
  the title AND 21 or more Edmonton nights passed since his previous game (`isLongAbsence`,
  `packages/db/src/news/memory/detect-absence.ts`). Members only: a guest, an AI goalie or a player who
  is not on the game's sheet never counts. The numbers come from the memory detector (`scanReturns`), so
  the desk, the scrum and the memory journal agree.
- **Effect:** the game gets at least the **Big** news level (3 to 5 posts and a game story), the same
  floor as a Club Finals round win. A higher level from another rule stays (Club Finals "huge",
  historic). A game that ended early stays quiet. The scrum opens with a ping for the picked player (the
  press uses the same floor). The writers get a RETURN block with one fact line: "<name> is back after a
  long absence. He missed N club games and had been out for D days." The scrum question gets the same
  line as a desk note. The returning member is the preferred scrum pick (after a GM ask, before the top
  fact), unless he is "Leave me out" or has no linked Discord ID (then the normal pick). No automatic
  interview: the GM starts it with `/gm interview`. The memory `return_game` event has importance 5 (3 for a short gap).
- **A short gap changes nothing.** Example (live data): Joey Flopfish's game 3413 had 30 nights but only
  19 missed club games, so it is not a long return. Z Wang's game 3447 (36 nights, 48 club games) is.
- **Limit:** the detector reads games from the start of the previous club season of the active title. A
  return whose previous game is older than that is not seen.
- **Wiring:** set `returnsOf` on the news store (`news/store.ts`) and the press store (`press/store.ts`)
  to `returnsFromDb` (`apps/discord/src/memory/pass.ts`, read-only). A store without
  `returnsOf` behaves as before (no return facts, no extra weight).
- **To check after the deploy:** the next return game (the log line "return state not read" must not
  appear); the game's posts show 3 to 5 posts, and the scrum recap pings the picked player.
