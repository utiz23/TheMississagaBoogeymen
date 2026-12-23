# Story editor: an AI that keeps the bots' story memory current (design)

Status: **approved by the operator** (2026-12-23 01:43, "approved, write the plan"). Builder check done; answers in the text. Approach 1 picked by the operator. Decisions are in
`docs/decisions.md` (12-22, "story editor"). Parent design: `2026-11-29-bot-memory-design.md` (memory step 1).

Written for: the builder (a task agent) and the operator.

## 1. Intent and why

On 2026-12-22 the bots wrote six game posts and a night recap, and not one line carried a story. The night before (12-21)
had a long bit in #chel: Stick "suspended" for one game, Erb suspended then reinstated, Joey given the C, Gord at war
with Stick. On 12-22 Ray posted a transaction alert (fafafooey99 signed, Beev sent to the Oregon Outlaws), Beev answered
("I'm on IR til the new year"), and fafafooey99 really joined the EA club. Stick played all six games while "suspended".
The bots knew none of it.

Why: memory today has only rule detectors (absence, return, contract year, feud, Club Finals) plus GM pins and the
"he says" claims from scrum and interview answers. Nothing reads #chel or the hand-posted one-offs. The memory pass
found 0 events in six games.

The operator wants the bots to notice such things by themselves: read the channel, update memory and storylines, and
react, "so that it would automatically notice that a new player has the chel role in the discord, and also is in the
club, or that stick played despite being 'suspended' in the lore". He also wants a command to run it on demand, like his
"keep cooking" on 12-21, when he kept asking the Lead for the next round of content.

Success: after a night like 12-21, the next game wires and replies use the night's story (suspensions, signings, feuds)
without the operator writing it by hand; a contradiction (a suspended player plays) or a new member gets noticed and
answered within one memory pass; the operator sees each saved item and can undo it.

## 2. Goals, non-goals, anti-goals

**Goals**

1. **Read all of #chel** (operator: "All of #chel interaction"): players, reporter bots, front-office bots, Sped Bot and
   the operator's one-off posts.
2. **Save what it reads at once** (operator: "save facts at once with the guards") as one of three kinds:
   - **story fact**: a change in the story's state, from an official post (bot, front office, an operator one-off):
     "Stick Menace is suspended for one game (12-21)", "fafafooey99 signed (12-22)", "Beev assigned to the Oregon
     Outlaws (12-22)", "Joey wears the C (12-21)". Each has a start, an end (or a default age-out) and its source message.
   - **"he says"**: what a player says about himself or the story: "Beev says he is on IR until the new year". Same
     meaning as today's claims (trust `claim`), checked against data when possible.
   - **banter**: trash talk and mood ("Beev is angry at Ray about the send-down"). Writers see it as colour (_Lead's
     call:_ the last 2 nights only, at most 2 lines per writer); never stated as a fact; it never starts a post by
     itself.
3. **Guards** (operator 12-22): every saved item has a one-line "why" and the source message; when the editor is unsure,
   it saves banter, not a fact; a nightly list in the Press Box with one-click undo; facts end on their end date.
4. **Data rules on top of the facts:**
   - **played while out**: a story fact that takes a player out of the lineup (suspended, sent down, on IR) and a club
     game of his inside its window → a `fact_conflict` event ("Stick Menace played 6 games on 12-22 while suspended").
   - **new member**: a player in the EA member list of the active title who was not in it before → a `member_joined`
     event. With the Chel role (when Discord lets the bot see roles, section 6) the event says so.
5. **Act, with the operator's "mixed" split** (12-21, confirmed 12-22):
   - **posts by itself**: reporter wires and replies about the moment; a **new-member welcome** (Ray's signing line plus
     one reporter wire);
   - **waits for the operator's tap**: anything with story consequences: a fine, a longer suspension, a send-down, a
     captaincy change, a reinstatement. The editor drafts it; the operator posts or skips it;
   - **memory only**: banter.
   - **At most 3 editor-started posts a night** (operator: "yes, cap it at 3 a night").
6. **`/gm cook`**: the operator runs the editor now and gets the next beats as drafts to post or skip (section 5.6).

**Non-goals (now)**

- Reading DMs or any channel other than #chel (and the bot test channel in tests).
- Changing EA data, stats, contracts or the roster. A story fact never changes a table outside `news_memory_*` (a
  "suspension" stops nobody from playing; a "signing" writes no contract).
- Real-time live-game commentary (shelved 12-12; waits for the engine).
- Turning on the "he says" claim switches for other writers if the operator has them off (section 8, item 2).

**Anti-goals (a failure even if it works)**

- A bot states a story fact as real life, or banter as a fact.
- A bot quotes a slur, hate, or a threat at a real person; or family, home or health details a player did not say in a
  press answer (example: where a player spends Christmas).
- More than 3 editor-started posts in a night; a post with story consequences without the operator's tap.
- A ping to the wrong person (a wrong Discord-to-player link).
- A "Leave me out" player in any saved item or post; a hard storyline about a "Go easy" player.
- A loop: the editor reads its own posts and saves them again as new facts.
- A runaway cost.

## 3. Constraints

- Lanes: Discord (`apps/discord/`), Queries (`packages/db/` outside schema and migrations), Database (migration).
  Migration number **0099** (0098 is merged, not yet live). Hand-written, idempotent, applied by the Lead with the
  operator's OK. The journal stays frozen at 0045.
- Only Barlow's bot and the front-office bots have the Message Content intent. The editor reads with Barlow's token
  (REST `GET /channels/{id}/messages`), the same way the Lead read the channel on 12-22.
- AI spend stays inside the news desk's monthly cap ($100; December so far $53.45). Target: **$0.30 a game night or
  less**, logged in `news_ai_usage` like every other writer.
- Writers keep their safety layers: the code fact check (every number on the sheet or in the printed memory), the
  review pass, hard lines (`press/hard-lines.ts`: a slur gets no reaction), press levels.
- Times in America/Edmonton (the containers run UTC). A "night" uses the existing night-end rule (`nightQuietMs`).
- Deploys and live writes: the operator's OK. Verification never reads `.env`.

## 4. Approaches (operator picked 1)

| Approach                                                                                                                                                                                                                                | Trade-off                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **1. An AI step inside the existing memory pass** (`news` service, every 30 min). It writes new memory event kinds; the storyline builder, Press Box, fact check, press levels and spend cap apply unchanged. Posts use existing paths. | Picked. Reuses everything. Chat reaches memory up to 30 min late, so two extra triggers are added (game end, `/gm cook`).        |
| 2. A separate story-editor service with its own tables and posting.                                                                                                                                                                     | Cleaner to read alone, but repeats memory, fact check, press levels and spend tracking; two memories can disagree.               |
| 3. No AI: rules plus a `/lore` command where the operator types facts.                                                                                                                                                                  | Cheap and predictable, but it is what failed on 12-22: when the operator is busy nothing is noted, and rules cannot read banter. |

## 5. The design (decided parts and the Lead's calls)

### 5.1 Reading

- Input: every #chel main-channel message after a stored cursor (the last message id read), oldest first, with author
  (member, reporter bot, front-office bot, Sped Bot, other), reply target, mentions, and embeds' title and text.
- _Lead's call:_ main channel only; scrum and interview threads keep their own path (claims from answers).
- _Lead's call:_ the editor's own posts are read as context but never produce new facts (no loop); the posts carry a
  marker the reader can check (author bot + a row in the editor's post log).
- Members are matched to players by `players.discord_user_id`; bots by their known user ids; anything else is "other".

### 5.2 Understanding (one model call per batch)

- One structured call per batch (a batch = the new messages, at most a size the builder picks; more batches if needed).
  The prompt gets: the batch, the open story facts and their end dates, the roster (names, nicknames, press levels), the
  front-office cast, the last few nights' results, and the rules of section 2.
- Output, per item: `kind` (story_fact | he_says | banter), subjects (player ids, a reporter, a front-office character or
  the club), `summary` (≤ 240 chars, plain), `status` for facts that change availability or role (one of: suspended,
  sent_down, injured, captain, signed, released, reinstated, other), `start`, `end` (or null = default age-out), `source`
  message id, `why` (one line), `confidence` (high | low). Low confidence on a fact → saved as banter (the guard).
- **Where a story fact can come from** (_Lead's call_, from the operator's "official posts count as facts"):
  - a front-office bot post (Ray, Bunk, Hal, Dot, Sully) that changes a state: a suspension, a reinstatement, a signing,
    a send-down, a captaincy, a fine. The operator's one-offs are posted through these bot tokens, so they count the
    same; the reader does not need to tell them apart;
  - a reporter post only when it reports a state change made by the front office or the operator; a reporter's own
    opinion ("Stick should sit"), a teaser, a `/media` rumour marked as made up, or a threat ("you are on the bus if
    this goes on") is **banter**, never a fact;
  - a post that repeats an open fact adds its message as a source and does not move the fact's end date;
  - every member's message, Silky's included, is a player message: `he_says` or `banter`. The operator's GM actions go
    through `/gm` commands and the tap buttons, not through his typed chat.
- **How a fact ends** (_Lead's call_): each fact has one of three ends, set by the model from the text:
  - **games**: "a one-game suspension" ends after the next club game night after its start (the night-end rule), whether
    he played or sat. If he played, that night gives **one** `fact_conflict`, then the fact closes. This is the 12-22
    case: Stick played 6 games the night after his one-game suspension.
  - **date**: "until after Christmas", "until the new year": ends on that date (America/Edmonton).
  - **open**: "sent to the Outlaws", "wears the C": open until a later fact lifts it (reinstated, recalled, a new
    captain) or the operator undoes it; it ages out after 30 days without a new source.
- _Lead's call:_ the model is the news desk's usual writer model; the builder may pick a cheaper one if the samples in
  the dry run (section 7) read the same.

### 5.3 Storage (migration 0099)

- New `news_memory_events` kinds: `story_fact`, `chat_banter`, `member_joined`, `fact_conflict`. New source:
  `chel_chat`. `he_says` items reuse kind `claim` (trust `claim`) with source `chel_chat`. New trust `banter`.
- Front-office characters as subjects: in `data.characters` (the reporter column stays reporters only).
- `data` keeps `status`, `start`, `end`, `why`, `confidence`, the source message id and its jump link.
- A small table for the editor's state: the read cursor, the nightly post count, and the post log (what it posted, as
  whom, why, message id). The builder names it.
- Undo = `expires_at = now()` (the existing expiry path; storylines resolve on the next pass, as Joey's did on 12-22).

### 5.4 Storylines and writers

- Open story facts become storylines (new kind `lore`): one per fact, until its end (or the default age-out, _Lead's
  call:_ 14 days), importance from the status (suspension, send-down, captaincy, signing: 4; other: 3). `fact_conflict`
  and `member_joined` become storylines too (importance 4, _Lead's call:_ 7 days).
- Writers get them through the existing assembly (`assembleMemory`): rank, caps, cards. Two changes:
  - wire replies get **1** storyline slot (today 0), so an answer to Beev can know he was sent down;
  - the prompt says in words that story facts are **in-story** ("in the club's story, Stick is suspended"), never real
    life, and banter is mood, never a fact.
- Crude language (operator 12-22: "relax rules on quoting crude language"): a writer may quote a member's crude words
  from #chel; rule C of `news/crude.ts` (no crude quotes) is lifted for those quotes. The slur hard line stays, and hate
  and threats at real people stay out. _Lead's call:_ the relaxation applies to quotes from #chel only; the reporters'
  own voice rules stay as they are.
- **Where chat material goes** (operator 12-23: "facts everywhere, crude in discord only"): story facts,
  `fact_conflict` and `member_joined` reach every writer, the site articles (game, night, week) included. Banter and
  crude quotes reach **only Discord** writers (wires, replies, scrums, interviews, front office). The assembly and the
  crude check need the destination, not only the source.
- **"He says" lines** (operator 12-23: "yes for chat and scrum"): chat and scrum claims both reach the writers. The live
  switches `claims_extract` and `claims_to_writers` stay ON (they are ON since 2026-12-04). Chat claims use the same
  switches and the same path as scrum claims.
- Privacy (Lead's call, unchanged rule): family, home and health details stay out unless the player said them in a press
  answer.

### 5.5 Data rules and actions

- **played while out**: after each saved game (the existing game-post moment), check open facts with status suspended,
  sent_down or injured against the game's lineup. One `fact_conflict` event per fact per night.
- **new member**: the memory pass compares the active title's EA member list (`ea_member_season_stats`) with the
  members it saw before (kept in the editor's state); a new one → `member_joined`. If Discord roles are visible
  (section 6) and a Discord member with the Chel role links to that player, the event says so.
- **Discord link for a new member** (_Lead's call_): when the editor can match a new Chel-role member to a new EA
  member by name, it proposes the link on the Press Box list with one tap to confirm. It never saves a
  `discord_user_id` by itself, because a wrong link sends pings to the wrong person.
- **Actions** after each pass (and after each game):
  - small, posts by itself (counts toward the 3-a-night cap): a reporter wire on a story fact or a `fact_conflict`
    (for example Gord on Stick playing while suspended); a reporter reply to a member's message about a story fact; a
    new-member welcome = Ray's signing line plus one reporter wire (counts as **one** of the 3). _Lead's call:_ a new
    EA member is a real club member (one-night drop-ins never appear in the EA member list), so the EA list alone
    triggers it; Chel role or not. No welcome when an open `signed` fact for that player already exists (as with
    fafafooey99, signed by Ray on 12-22 before he joined): then the event only feeds the writers.
  - big, waits for the tap: a consequence (fine, longer suspension, send-down, captaincy, reinstatement). The editor
    drafts it and sends it to the operator as a private message from Ray with **Post** and **Skip** buttons (the
    front office's existing button routing). Posting it saves the matching story fact.
  - the editor picks the reporter by the existing rules (relationships, who covers whom, press levels).
- Every post goes through the existing fact check and review pass. It never pings anyone except the person it replies
  to, and only where the existing reply rules ping.

### 5.6 `/gm cook`

- A GM-only subcommand (same check as `/gm testscrum`), with an optional `direction` text ("make Gord go after
  Stick").
- It runs the editor at once on the latest messages (reads, saves), then drafts **up to 3** next beats, steered by the
  direction, and shows them to the GM only (ephemeral) with **Post** and **Skip** for each. A posted draft goes out as
  the named bot.
- _Lead's call:_ cooked posts do not count toward the nightly cap (the operator chose them), and big beats in a cook
  are posted only by his Post click.
- _Lead's call, the cap and drafts:_ the cap of 3 counts only posts the editor makes **without** a click. Posts the
  operator clicks (tap drafts, cook drafts) do not count. A draft that nobody clicks expires at the end of its night
  (its buttons then say "expired"). At most 3 drafts wait at a time; a fourth replaces the oldest. Ray sends one
  private message per draft, never a reminder.

### 5.7 Press Box: the nightly list

- A "Story editor" section on the memory admin page: tonight's (and last 7 nights') saved items, each with kind,
  summary, why, a link to the source message, and **Undo**; the posts it made; drafts waiting for a tap; proposed
  Discord links with **Confirm**.
- _Lead's call:_ no Discord message for the nightly list (the page is enough); the operator can ask for a DM later.

### 5.8 Speed and switches

- Runs: inside the 30-minute memory pass when there are new messages; once right after each game post; on `/gm cook`.
- Switch `STORY_EDITOR=off | log | on`. `log`: read, save, draft, and log the posts it would make, but post nothing.
  _Lead's call:_ one game night in `log` mode, the operator reads the list, then `on`.
- Spend: stop the editor for the night when it has spent the nightly limit ($0.50, _Lead's call_); log a line.

## 6. Operator to-do (outside the code)

- Turn on **Server Members Intent** for Barlow's bot in the Discord Developer Portal (about 1 minute). Without it the
  editor cannot see roles; the new-member rule then uses the EA member list alone.

## 7. Evidence before the deploy

- Unit tests for every rule (reading, the three kinds, the guard, the cap, played-while-out, new member, undo, no
  loop, press levels).
- A dry run on the real 12-21 and 12-22 #chel history (read-only): the saved-item list and the posts it would have made.
  Expected at least: Stick suspended (12-21), Erb suspended then reinstated, Joey given the C, fafafooey99 signed, Beev
  sent down, Beev says he is on IR until the new year, Stick played 6 games on 12-22 while suspended, fafafooey99
  joined the club. The operator reads the dry run before the deploy.
- The cost of the dry run per night.

## 8. Side fixes in the same work

1. No new feud events for a retired reporter (June Halberd got one on 12-21, storyline 646).
2. The "he says" claim switches: settled by the operator on 12-23 (section 5.4): both stay ON. Nothing to build.

## 9. Left to the builder

Table and column names, batch size, the prompt text, the cursor details, how the press and news services share the
work (which service registers `/gm cook`, which posts as which bot), the exact Press Box layout, and test structure.
