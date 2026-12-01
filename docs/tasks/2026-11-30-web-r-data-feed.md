# Task: Read-only JSON data feed for R (school project)

- **State:** Deployed
- **Lane:** Web
- **Risk:** medium (new public endpoint = exposure, but it shows only what the public game pages show)
- **Slug:** r-data-api (branch `work/r-data-api`, worktree `.claude/worktrees/r-data-api`)
- **Operator approval:** 2026-11-30 (operator asked in a side chat: "make the site easier to scrape or call in R")
- **Operator gate before merge:** yes
- **Needs a deploy:** yes: web (always the operator's OK)

## Goal and visible result

The operator's BTMA 431 R project can get every game's team stats as JSON, not by parsing HTML.
No visible UI change.

- `GET /api/v1`: editions, game counts, endpoints, field dictionary.
- `GET /api/v1/games?title=&mode=&page=&per_page=`: one page of games (newest first), `next` link.
- `GET /api/v1/games/<id>`: one flat object, `bgm_*` / `opp_*` pairs, numbers, `null` = not recorded.
- Each `/games/<id>` page embeds the same object in `<script type="application/json" id="game-data">`
  and links it with `<link rel="alternate" type="application/json">`.

## Paths

- **May edit:** `apps/web/src/app/api/v1/**`, `apps/web/src/lib/game-data*.ts`,
  `apps/web/src/lib/match-recap.ts` (export helpers only), `apps/web/src/app/games/[id]/page.tsx`
- **Must not touch:** everything else

## Done when

- **Done when:** the feed gives the same 376 games and the same stats as the operator's HTML scrape
  of 2026-11-29 (`games_clean.csv`), and the page JSON equals the API JSON.
- **Not done if:** any page-visible number differs from the feed.

## Log

- 2026-11-30: built; web typecheck 0 errors; new files lint-clean; `game-data.test.ts` +
  `match-recap.test.ts` 17/17 pass.
- 2026-11-30: dev server on the live DB (read-only tunnel). Feed: 376 games (NHL 26 143+61, NHL 27
  149+23), 37 Club Finals; every count/stat equal to `games_clean.csv` on all 376 games. Expected
  differences only: 8 no-stats games give faceoffs `null` (CSV 0); game 471 gives stored FO% 100
  (page hides the gauge); 2 dates differ because the main PC's Node tzdata is 2025c (live 2026e is
  correct). Page JSON == API JSON on games 3208, 116, 2664. Error cases give 400/404 with a message.
- 2026-11-30: penalty minutes: the worker stores 0 PIM as null (`transform.ts`); the feed sends 0.

- 2026-11-30: operator said "deploy", feed only (not memory step 2). Merged to `main` (057e569d).
  Web built on Hotel-Echo from `deploy/he-2026-11-30-r-feed` (3d82b2d2 = live 8199d6b5 + this
  feed); HE checkout left detached there. Rollback: `eanhl-team-website-web:rollback-he-2026-11-30-pre-r-feed`.
  Live checks: `/api/v1` counts 149+23 / 143+61, paging `next` null on the last page, game 3480
  date 2026-11-29 (live tzdata correct), `/games/3208` embeds `#game-data`; `/`, `/games`, `/stats` 200.

Resume: done. Next web deploy from `main`: on HE run `git checkout main && git pull` first.
