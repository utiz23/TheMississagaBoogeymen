# Task: "Who's ready to play tonight?" ping on probable game nights

- **State:** Ready (map done; operator answered 2026-12-07, see below; task agent started 2026-12-07)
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
