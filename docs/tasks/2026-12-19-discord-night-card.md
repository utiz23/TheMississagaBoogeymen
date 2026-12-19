# Task: Night card (end-of-night recap image)

- **State:** Deployed
- **Lane:** Discord + Web + Queries + Database
- **Risk:** medium
- **Slug:** night-card (branch `work/night-card`, worktree `.claude/worktrees/night-card`)
- **Operator approval:** 2026-12-19 (look and build; "SPD Bot" posts it)
- **Operator gate before merge:** no (the switch is OFF by default)
- **Needs a deploy:** yes: migration 0095, `web`, `discord`, `press` (the operator's OK; a sample from the real code in `#bot-test` first)

## Goal and visible result

After a game night, Sped Bot (the `discord` service, `DISCORD_WEBHOOK_URL`) posts one image with the night's
numbers and a link to the night recap article when there is one. No AI. `/recap` posts it on demand.

Approved look: `docs/planning/night-card/approved-look.png` (640 px wide, scale 2); markup and CSS of the mock-up:
`docs/planning/night-card/mock.html`. Copy the look exactly; use the site's fonts and colour variables.

## Decisions (do not change)

1. **Data.** A pure builder in `apps/web/src/lib/discord/night-card.ts` turns rows into a typed card; a loader reads
   them. Do not build from `NewsFacts`: it leaves out "Leave me out" names and caps milestones at 3.
   - Night = `nightKey` (America/Edmonton, 06:00 cut). Active title only.
   - Record, goals, shots, shutouts and the game count use counted games only (WIN, LOSS, OTL). A DNF is listed in
     Results with a grey "DNF" tag and counts in nothing else.
   - Shutout = a counted game with 0 goals against and a win.
   - Player totals join all positions and both modes of the night. Sort: points, then goals, then fewer games, then
     name. Table: at most 4 players with 1 point or more. Highlight: the first one; hidden when nobody has a point.
     AI goalies never appear. Guests (not members) appear as plain names.
   - Names: the display names the site already uses (Silky, Erb, Stick Menace, Joey Flopfish), never raw gamertags
     for members.
   - Milestones: every tier crossed this night (`milestoneCrossed`: goals, assists, points, games in the title), no cap
     of 3; show at most 6, ranked by `rankMilestones`' order. Section hidden when empty.
   - Mode label: "6s", "3s" or "6s and 3s". Footer: the title name and the title record after the night (counted
     games of all modes), "boogeymen.app".
   - Long opponent names end with an ellipsis. Text must never overflow with 1 to 20 games.
   - In progress (`?soFar=1`): the sub line starts with "So far".
2. **Web.** Page `/internal/discord/night/[night]` (element `#discord-night`, backdrop and token gate as the lineup
   page) and `/internal/discord/night/[night]/data` (JSON, parsed by a strict parser in `packages/db/src/discord`).
   Both answer 404 without the token and for a night with no counted game.
3. **Database.** Migration `0095_discord_night_posts.sql`, hand-written and idempotent like 0093 (no GRANT needed, see
   0094). Table `discord_night_posts`: `id` bigserial, `night` date, `kind` ('auto','manual'), `status` ('requested',
   'pending','posted','failed','skipped'), `attempts`, `last_error`, `discord_message_id`, `requested_by` text,
   `created_at`, `updated_at`, `posted_at`, `covers_until` (end of the last counted game the card covers),
   `deleted_at` (an old auto card deleted from Discord). Unique on (`night`, `covers_until`) where
   `kind = 'auto'`; at most one manual row in 'requested' or 'pending' (partial unique index). `discord_posts` semantics: a pending row is never picked again
   (no double post); failed is retried up to 3 attempts.
4. **Automatic post** (third pass in `apps/discord/src/index.ts`, after games and unlocks):
   - Due when `now - last game end >= nightQuietMs(last game end)` and the last game ended 6 h or less ago.
     `nightQuietMs` (new file `packages/db/src/news/night-end.ts`, exported from `@eanhl/db/news`; operator,
     2026-12-19, from 91 nights / 437 games) = 150 min when the last game ended before 19:00 America/Edmonton
     (and at or after the 06:00 cut), else 60 min (19:00 up to 06:00). The last game counts any result.
   - Then wait until the night's `news_jobs` row (kind 'night', not test) is done, failed or skipped, so the article
     link is right; wait 45 min at most, then post without the link.
   - Skip ('skipped') when a manual card was posted after the night's last game ended.
   - A night with one counted game still gets a card.
5. **`/recap`** (guild command on Barlow's application, next to `/scrum`; same people as `/scrum`): writes a manual
   'requested' row and answers only the caller: "The night card posts in about a minute." It is for the latest night
   with a counted game. Refuse, only to the caller, when no game in the last 24 h, when a request already waits, or
   when a card was posted in the last 10 min. It counts as "so far" when the night is not yet over by `nightQuietMs`. The
   `discord` service sends the post, so it always comes from Sped Bot, never from a reporter.
   When the card switch is off, `/recap` is not registered.
6. **Switch.** `DISCORD_NIGHT_CARD`: on only when exactly `1`; default off, for `discord` and `press` (compose,
   `.env.example`). `DISCORD_DRY_RUN` still wins.
7. **Message.** Embed as the game results: title "Friday night: 8-2-1", `url` = the article, else `/games`; colour by
   the record (more wins than losses + OTL = win colour, equal = OTL colour, else loss colour); description "[Read the
   night recap →](…)" when there is an article, then "[All games →](…/games)". The image is a plain attachment
   `night.png`. `allowed_mentions: { parse: [] }` always. A render failure: no post, mark failed (the image is the
   point).
8. `preview-cli.ts` gets `--night YYYY-MM-DD` (writes the files, no DB, no Discord).

## Paths

- **May edit:** `packages/db/migrations/0095_discord_night_posts.sql`, `packages/db/src/schema/` (new file + index),
  `packages/db/src/queries/` (new file `discord-night-posts.ts` + index + its test), `packages/db/src/discord*`, `packages/db/src/news/night-end.ts` (+ test, + the news index export; Lead OK 2026-12-19),
  `apps/web/src/app/internal/discord/night/`, `apps/web/src/lib/discord/` (new night files),
  `apps/web/src/components/discord/night/`, `apps/discord/src/` top-level files, and in `apps/discord/src/press/` only
  `gateway.ts`, `interactions.ts`, `config.ts`, `store` files for `/recap` with their tests (a new `recap.ts` is best),
  `docker-compose.yml`, `.env.example`, this task file.
- **Shared paths needed (Lead OK required):** schema index, queries index, compose, `.env.example`: Lead OK 2026-12-19.
- **Must not touch:** everything else, above all `news/`, `front-office/`, `HANDOFF.md`, `docs/board.md`.

## Checks

- **Checks:** build `@eanhl/ea-client` and `@eanhl/db`; typecheck and test `@eanhl/db`, `web`, `@eanhl/discord`;
  Prettier on changed files. Run `dist/queries/__tests__/discord-night-posts.test.js` by hand: the db test glob misses it.
- **Evidence:** screenshots from the real page (read-only live DB) of 2026-12-18 and of a one-game night, a night with a
  DNF or both modes if one exists, and a night with no milestones. Put them in
  `/tmp/claude-1000/s/845339393491/scratchpad/night-card-evidence/`.

## Done when (written before the work starts)

- The 2026-12-18 card shows exactly: 8-2-1; goals 44-15; shots 207-99; shutouts 3; Silky 10 GP 14-13-27, Erb 11 GP
  8-17-25, Stick Menace 11 GP 14-10-24, Joey Flopfish 11 GP 6-15-21; the 11 results in the picture; NHL 27 record
  137-62-9; milestones Erb 100 goals, Silky 300 points, Joey 50 goals, 100 assists, 100 games. If a number differs,
  do not force it: report which one is right and why.
- Tests cover: due/wait/skip rules, no double post, retry cap, sort and ties, DNF, both modes, empty milestones, 1 and
  20 games, `/recap` refusals, no mentions in any payload, switch off = no pass and no command.
- **Not done if:** any live write or Discord post was made by the task agent.
- **Tolerance for the Verifier:** none; the numbers are exact.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an
operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-19 Lead4: task written from the approved mock-up.
- 2026-12-19 Lead4: decisions 3 and 4 changed (timing from playing habits: `nightQuietMs`; `covers_until`; an early card is replaced by a new one and the old auto card deleted). Lead OK for `packages/db/src/news/night-end.ts` + test + index export.
- 2026-12-19 task agent: State = Running.
- 2026-12-19 task agent: built, checked, rebased on main. State = Verify. No live write, no deploy, no Discord post. Resume: Lead merges after the Verifier; the operator OKs the deploy (migration 0095 first).

## Report (task agent fills when state = Verify)

- Branch `work/night-card`, 3 code commits + this task commit. Checks run: `@eanhl/db` build, typecheck, test (463 pass) and
  `discord-night-posts.test.js` by hand (15 pass); `web` typecheck and `test:unit` (1323 pass); `@eanhl/discord` typecheck and test
  (2295 pass); Prettier on all changed files.
- The 2026-12-18 card, built from live rows (read-only) with the same SQL and the same builder as the loader: 8-2-1; goals 44-15;
  shots 207-99; shutouts 3; Silky 10 GP 14-13-27, Erb 11 GP 8-17-25, Stick Menace 11 GP 14-10-24, Joey Flopfish 11 GP 6-15-21;
  11 results as in the picture; NHL 27 record 137-62-9. All numbers equal the list. Milestones: the same 5, in the rank order of
  `compareMilestones` (300 points, 100 goals, 100 assists, 100 games, 50 goals); the mock listed them in another order and
  wrote "Joey" where the table says "Joey Flopfish". The card uses one name per player.
- Not run: the migration and every write query (no database here), the real `/internal/discord/night/...` page on live data
  (no read-only tunnel credentials; the page was shown through a temporary route that renders the same component from the live
  numbers, and the loader SQL ran through `ssh ... psql` read-only), a real Discord send or delete, `/recap` in Discord.
- Evidence: `/tmp/claude-1000/s/845339393491/scratchpad/night-card-evidence/`.

## Verifier result (Verifier fills)

- **Ran:** Lead4, 2026-12-19: read the full diff; migration 0095 twice and every new query in an in-memory Postgres (PGlite;
  live is 16.16); six cards rendered with the real component.
- **Got:** all SQL checks pass (claim once, cap of 3, replaced card, one open request, stale sweep); no overflow at 1, 11, 14
  and 20 games. Fixed here: the dashes of a record touched a "4" (letter spacing), one old comment.
- **Compared with claim:** the 12-18 card equals the task's numbers, checked against the Lead's own live query.
- **Not tested:** the page on the live database, a real webhook send or delete, `/recap` in Discord. Do these at the rollout.
- **Verdict:** pass with notes
