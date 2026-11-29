# Task: Contracts v2: NHL cap, club seasons, full backdated roster

- **State:** Deployed 2026-11-29 (`web` at `0bee41d7`; 0089 + 0090 on live; 27 proposals written; rollback `:rollback-he-2026-11-29-pre-contracts-why`); waits for the GM's "Approve all"
- **Lane:** Database (`0089`) + Queries + Web (`apps/web/src/lib/contracts/`, contract pages and admin)
- **Risk:** medium (a migration; replaces the 7 live deals; public text about teammates)
- **Slug:** contracts-v2 (branch `work/contracts-v2`, worktree `.claude/worktrees/contracts-v2`)
- **Operator approval:** 2026-11-28/29 (teammates want higher salaries, "lets model our cap by the nhl"; "1a 2a 3a";
  a roster of ~20-22 incl. AI players; "these contracts are to be backdated"; "awarded based on the total known player
  stat history (all nhl games)"; expired: "adolph, lioin, mjw, bosh"; "the rest are not"; terms: "b")
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (the generated roster of deals; screenshots)
- **Needs a deploy:** migration `0089` on live (operator's OK), then `web`; then the operator approves the deals

## Goal and visible result

`/contracts`, the player pages, cards and the CONTRACTS tab show a full club of pretend deals modelled on the NHL:
27 deals (23 running, 4 expired), each dated back to the player's start with the club, sized on his whole known stat
history, with terms counted in **club seasons** (one EASHL club season, ending with Club Finals, about 70 days).

## Operator answers

- **1a, NHL cap 2026-27:** upper limit $104,000,000; league minimum $850,000; maximum single cap hit $20,800,000 (20%).
  Entry-level deals: up to $1,000,000, always two-way. Team payroll is shown against the $104M cap.
- **2a + "b", club seasons:** every term is a number of club seasons (normal deals 1 to 7). A season calendar holds the
  seasons; years left = seasons left.
- **Roster (27 deals; Gill and Jackson added 2026-11-29, see Log):**
  - Running, real players: Silky (2), Joey Flopfish (5), Erb (1), Stick Menace (3), Raz (6), Z Wang (11), Beev (8),
    DaQuarius McBum (13), Scoot (10), Benson (12), Utiz23 (28).
  - Running, AI: goalies Matteo Lehmann (229, home) and Jonas Wagner (230, away); skaters Jennings, Petrov, Martinez
    (home set), Nagy, Wilson, Dvorak (away set), Lee, Jimmy Cap (231), Gill and Jackson (no row, jersey and side
    unknown). AI positions from the GM: Jackson LD, Nagy RD, Gill RW; the others unknown.
  - Expired (free agents): adolph151 (25), AwesomeLion (20), MJW501 (23), BoshBandrews (21).
- **Backdated:** each player's deal history starts in his first season with the club (first title with games). Beev:
  first games in NHL 25, and he is "on the final year of the ELC": his entry-level deal runs from his first season to
  the end of the current season (NHL 27 Season 2), whatever length that takes (the one allowed exception to 1-7).
- **Sizing:** on the whole known stat history over all titles (EA member season totals NHL 22-27, the member archive,
  and stored games), not only the current title.

## Lead's defaults (the operator may change them)

1. **Season calendar** (new table `club_seasons`: title, number, starts_at, ends_at nullable, `estimated` flag):
   NHL 27 Season 1 2026-09-04 to 2026-11-19 (Club Finals 11-06 to about 11-18), Season 2 from 2026-11-19 (end open).
   Older titles (NHL 22-26) have no published dates: split each title's year (its `launched_at` to the next title's)
   into 5 equal seasons, `estimated = true`. The admin page can set a season's end and start the next one.
2. **Deal history:** per player a chain of deals from his first season: an entry-level deal first (3 seasons,
   two-way, $850K-$1M; Beev's per the rule above), then deals of 1-7 seasons sized by the rule; the deal that covers
   the current season is the running one; earlier ones are history (`replaced`/expired). The expired four: their last
   deal ended at the end of the season of their last known game.
3. **The size rule** (pure, tested, with a "why" line): a value score from the player's all-title history (points
   per game and games for skaters; save %, wins and games for goalies; more weight on recent titles). Scale to NHL
   reality: the club's best about $13M-$16M (Matthews/Makar territory, never above $20.8M), solid regulars $3M-$9M,
   depth $850K-$2M. AI skaters with no stats: league-minimum two-way deals ($850K), shown as "Oregon Outlaws call-up"
   (club lore: the farm team). AI goalies: sized on their own goalie stats.
4. **Replacing today's deals:** the 7 approved deals become history. The generated 25 are written as **proposals**
   (a CLI that runs read-only by default and prints the full table; `--write` only with the Lead's OK). The GM approves
   them on `/admin/contracts` with a new "Approve all" button. Nothing shows until he does.
5. **AI skaters have no `players` row** (only Jimmy Cap, 231, does). Do not add players rows (that table is outside
   this task). Give `player_contracts` a nullable `player_id` plus an `ai_name` (+ jersey, side home/away) for an AI
   skater, with a check that exactly one of the two is set. AI skaters get no player page and no PlayerLink.
6. **Pages:** keep the operator's picks (hero band H2, card tag C1a, card back C2a, CONTRACTS tab, `/contracts`,
   admin). Words change from years to seasons ("2 seasons left", "expires end of Season 4, NHL 28"). `/contracts`
   shows payroll vs the $104M cap and lists free agents. AI deals are marked "AI"; the private-fields rule stays
   (no `gm_note`/`why` on public reads).

## Paths

- **May edit:** `packages/db/migrations/0089_contracts_v2.sql` (hand-written, idempotent, as 0088),
  `packages/db/src/schema/` (contracts and the new seasons table + index export), `packages/db/src/queries/contracts.ts`
  (+ tests) + index export, `apps/web/src/lib/contracts/` (+ tests), `apps/web/src/app/admin/contracts/`,
  `apps/web/src/app/contracts/`, `apps/web/src/components/contracts/`, the contract parts of
  `apps/web/src/components/roster/profile-hero.tsx`, `apps/web/src/components/cards/` (C1a/C2a only),
  `apps/web/src/components/stats/` (CONTRACTS tab only), a CLI under `apps/web/scripts/` or `apps/worker/scripts/`
  for the backfill (read-only by default), this task file.
- **Must not touch:** the worker ingestion, the score formula, the press/news code (part B), everything else.

## Checks

- **Checks (guide section 6):** db build; typecheck db, web; web `test:unit`; db test files by name (dist); prettier;
  eslint on changed files against `main`. Do NOT run `pnpm --filter web build`.
- **Evidence:** the backfill CLI's read-only table for all 27 players (player, deal history, running deal: type, cap
  hit, seasons, signed season, expires season, seasons left; the "why"), computed from the live database through a
  read-only connection the Lead provides (ask; never read `.env`). Screenshots after the Lead applies 0089.

## Done when (written before the work starts)

- **Done when:** the read-only table shows 23 running and 4 expired deals for exactly the listed players; Beev's
  running deal is an entry-level deal in its final season; every cap hit is within $850K-$20.8M and entry-level deals
  ≤ $1M; payroll ≤ $104M; terms are in seasons; tests cover the season maths (seasons left across titles, estimated
  seasons), the size rule, the chain and the expired rule; checks pass.
- **Not done if:** a public page shows a proposal, a GM note or a "why"; the cap or term rules can be broken.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an
operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-11-29 Lead3: written. Research: NHL 2026-27 cap/min/max (NHL.com, ESPN); NHL 27 S1 ≈ 70 days (EA S2 start
  2026-11-19; our Club Finals games 11-06 to 11-14); no public AI persona list; AI names from the operator's bench
  screenshots. Live deals today: 7 approved (ids 1, 3, 4, 5, 7, 8, 9).
- 2026-11-29 Lead3 (message to the task agent): roster now 27 deals: Gill and Jackson added (AI skaters, no row, no stats,
  jersey and side null, league-minimum two-way $850K, "Oregon Outlaws call-up"): 23 running (11 real, Lehmann, Wagner, 10 AI
  skaters incl. Jimmy Cap) + 4 expired. Counts in "Done when" and the Report follow this.
- 2026-11-29 Lead3 (operator rule): members have priority on jersey numbers. An AI player never shows a member's number.
  Known clashes: AI Petrov #7 (Erb #7), AI Wilson #96 (Stick Menace #96). A clashing AI player gets the nearest free number
  (+1, -1, +2, ... within 0-98, skipping members and other AI numbers; deterministic). Done in `jersey.ts` (+ test):
  Petrov -> #8, Wilson -> #97. Only these two AI skaters have a known jersey; the others stay null.
- 2026-11-29 Lead3 (operator): AI skater positions from the GM: Jackson LD, Nagy RD, Gill RW (corrected from "W"); others
  null. New column `ai_position` on `player_contracts` (text, null allowed); shown on /contracts (AI row) and on the admin page.
- 2026-11-29 task agent: built on `work/contracts-v2`. Migration 0089 is a FILE only; it could not be run here (no Postgres on
  the main PC, and a scratch-DB install via npm was denied by the permission system), so its SQL was read against the
  schema and 0088 by hand and tested only as text (`contracts.test.ts`). **The Lead must run it on a scratch copy or in a
  rolled-back transaction before the live apply.**
- 2026-11-29 task agent: evidence = the 3 stat sources read read-only on live (`begin read only; ... rollback;`, one JSON
  document from the CLI's `--print-sql`), saved as `apps/web/src/lib/contracts/fixtures/live-inputs-2026-11-29.json`
  (only the 18 roster players' lines). The backfill CLI and the tests run on that file with no database.
- 2026-11-29 task agent: decisions inside the Lead's defaults. (1) Older titles have no `launched_at` except NHL 26
  (2025-10-01): NHL 22-25 use the public release dates (2021-10-15, 2022-10-14, 2023-10-06, 2024-10-04); seasons are
  estimated. (2) "first season with the club" = Season 1 of the first title with games (the stored games only start
  2026-01-05, so they cannot place a player inside a title). (3) An expired player's last known season = the LAST season of
  his last title with games (archive rows have no dates). (4) NHL 19 gets no seasons (outside NHL 22-27). (5) Utiz23 has
  no known game anywhere: entry-level deal from the current season. (6) AI goalies and Jimmy Cap: AI goalies are sized on
  their goalie stats (so their deals are not league minimum); Jimmy Cap has no stats: league minimum call-up. (7) Public
  reads now show AI goalies (part A hid them); AI deals are marked "AI".
- 2026-11-29 task agent (operator "a"): size rule fix on this branch. (1) Position-aware value: skaters judged against
  forwards or defencemen (main position = group with most games; EA favorite_position per title, profile preferred_position
  as fallback). (2) AI goalies capped at $2M-$3M, sized by their goalie stats inside the band. Everything else unchanged.
  Result: Erb $4.275M -> $11M, Joey $12.65M -> $14.45M (value tops out at 0.9), Lehmann and Wagner $2.7M each, payroll
  $84.3M. The query (`--print-sql`) and `ContractHistoryRow` now carry `position`; the JSON fixture has `pos` and
  `positions` (the stats are the first read's; the positions came from a second read-only query). No schema change.
- 2026-11-29 task agent (operator: "include explanations as to why"): branch `work/contracts-why`, migration 0090 (file only),
  `explanation` per deal, `--explain`, admin "Why this deal". Public pages show none of it. See "Why section".
- 2026-11-29 Lead3: operator "when you are done deploy all and send it to the admin contract page for approval" +
  "include explanations as to why" (admin only). 0089 dry-run twice on a scratch copy on HE (dropped), applied live
  (27 seasons, 25 estimated); web deployed (`642442d6`, incl. games search box removal). 0090 applied; web deployed
  (`0bee41d7`). Backfill read-only run on live = planned table (23 running, 4 expired, $84.25M); `--write`: 93 rows,
  27 proposed + 66 history, all with explanations. Note: the CLI does not exit after it finishes (open DB pool).
- Resume: the GM presses "Approve all" on /admin/contracts; then the Lead checks public pages and the card-back fit.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
  - Migration `packages/db/migrations/0089_contracts_v2.sql` (a FILE; hand-written, idempotent): new table `club_seasons`
    (seeded: NHL 22-26 estimated, NHL 27 S1/S2 as published); `player_contracts` gets `signed_season_id` (existing 9 rows
    back-filled to Season 1 of their title, then NOT NULL), `batch`, `is_ai`, `ai_name`, `ai_jersey`, `ai_side`,
    `ai_position`; `player_id` becomes nullable; checks: cap hit 850000-20800000, length 1-20, entry-level at most 1000000,
    exactly one owner (player or AI name), AI side, AI position length; two partial unique indexes per AI name. The 9 live
    rows (7 approved, 2 replaced) satisfy every new check (all cap hits 850000-10000000, one entry-level at exactly 1000000).
    Nothing deleted. Rollback is in the header.
  - Terms count **club seasons**: seasons left = length - (current season - signed season); "Season 4, NHL 28" names come
    from the calendar, and seasons past the table continue the numbering (5 per title).
  - Size rule (`size.ts`): value 0-1 from the whole known history (skater: points per game + games; goalie: save %, wins,
    games; each title back counts 0.8; small samples count less; the value tops out at 0.9) -> cap hit by a curve ($850K
    floor, best about $13-14.5M, never above $20.8M, $25K steps) and 1-7 seasons; value under 0.22 = two-way, else
    one-way. **Position-aware (operator "a", 2026-11-29):** a skater's points per game is judged against his own group,
    forwards (1.2 to 2.5 points per game = value 0 to 1) or defencemen (0.8 to 2.1). The group is the one with the most
    games over his titles (EA favorite position per title; the profile's preferred position when no title names one;
    forwards otherwise). Erb (a defenceman) is now $11M, in the top tier with Silky ($13.45M), Stick Menace ($12.85M) and
    Joey ($14.45M); Z Wang switched from centre to defence but played more games at centre, so he stays a forward.
    **AI goalies** (Lehmann, Wagner) stay in a $2M-$3M band, sized by their own goalie stats inside it ($2.7M each,
    one-way, 6 seasons); their entry-level deal is unchanged.
  - Chain (`chain.ts`): entry-level first, then deals sized on the history before their signing title; the deal that covers
    the current season uses the whole history. Expired players end exactly with their last known season. Beev: one
    entry-level deal from Season 1, NHL 25 to the end of Season 2, NHL 27 (12 seasons, the one allowed exception).
  - Roster (`roster.ts`): 27 entries (23 running, 4 expired). AI skaters (10): league-minimum two-way $850K, "Oregon
    Outlaws call-up", one season. AI goalies sized on their goalie stats. Jersey rule (`jersey.ts`): members first.
  - Backfill CLI `apps/web/scripts/contracts-backfill.ts`: read-only by default (`--print-sql` for a psql run, `--from-json`
    for no database, `DATABASE_URL` for a read). `--write` stores history rows as `replaced` and each player's last deal as
    `proposed` (nothing public). Second run refuses (batch `contracts-v2-2026-11-29`).
  - Public pages: `/contracts` shows payroll vs the $104M cap, cap space, counts, share bar, a signed table and a free-agents
    table, AI mark, position and "Oregon Outlaws call-up"; hero band, card tag/panel, CONTRACTS tab use seasons words
    ("3 seasons left", "Expires end of Season 4, NHL 28"; card term "3 szn"). AI skaters get no link and no table row;
    AI goalies and Jimmy Cap show their deals marked AI.
  - Admin `/admin/contracts`: "Approve all" (one transaction: every open proposal becomes the approved deal, the old deal
    goes to history), a Seasons panel (set the end of the running season, start the next one), every player or AI skater
    with a deal gets a row, history count. GM edits now limited to the NHL rules (1-7 seasons, 850K-20.8M, entry-level
    up to 1M, entry-level may be longer).
  - Private fields: public SQL still selects no `gm_note`, `why`, `replaced_at`; `PublicContractRow` and `ContractView` have
    no private key; the tests that read the SQL text and the row keys are kept and extended (AI columns).
- **How it was checked (commands, numbers):**
  - `pnpm --filter @eanhl/db build`: ok. `pnpm --filter @eanhl/db typecheck`: ok. `pnpm --filter web typecheck`: ok.
  - `pnpm --filter web test:unit`: 895 pass, 0 fail (new: position groups and a D-man vs forward case, AI goalie band, seasons maths, size rule, history merge, chain, jersey rule,
    backfill over the live inputs, view, admin rows, admin actions incl. approve all and seasons, form limits).
  - `node --test packages/db/dist/queries/__tests__/contracts.test.js`: 10 pass (migration text, no delete in 0089, 27
    seeded seasons, public SQL has no private column, history SQL has no parameters).
  - prettier on every file I touched: clean (`pnpm format:check` is red repo-wide on files I did not touch).
  - eslint on changed files: no error in non-test files; new test files clean (a file-level disable for `!` on fixed
    fixtures); the remaining 1 error (`card-contract.test.ts:86`) is on `main` too.
  - Evidence (read-only live reads, `begin read only; ... rollback;` through `ssh hotel-echo`): the history SQL, run as one
    JSON statement, saved as `apps/web/src/lib/contracts/fixtures/live-inputs-2026-11-29.json`. The table below is
    `node apps/web/scripts/contracts-backfill.ts --from-json apps/web/src/lib/contracts/fixtures/live-inputs-2026-11-29.json --now 2026-11-29T18:00:00Z`.
  - Done-when: 23 running + 4 expired for exactly the listed players; Beev entry-level in its final season (left 1);
    every cap hit 850K-20.8M, entry-level up to 1M, terms 1-7 (Beev's ELC is the exception); payroll $84.3M <= $104M;
    plan problems: none.

| #   | Player                    | State   | Type        | Cap hit | Seasons | Signed    | Expires (end of) | Left | Deals in chain |
| --- | ------------------------- | ------- | ----------- | ------- | ------- | --------- | ---------------- | ---- | -------------- |
| 1   | Silky [F]                 | running | One-way     | $13.45M | 6       | S1 NHL 27 | S1 NHL 28        | 5    | 6              |
| 2   | Joey Flopfish [D]         | running | One-way     | $14.45M | 6       | S1 NHL 27 | S1 NHL 28        | 5    | 6              |
| 3   | Erb [D]                   | running | One-way     | $11M    | 6       | S1 NHL 27 | S1 NHL 28        | 5    | 6              |
| 4   | Stick Menace [F]          | running | One-way     | $12.85M | 6       | S4 NHL 26 | S4 NHL 27        | 3    | 6              |
| 5   | Raz [F]                   | running | One-way     | $8.25M  | 5       | S4 NHL 26 | S3 NHL 27        | 2    | 7              |
| 6   | Z Wang [F]                | running | 2-way deal  | $1.3M   | 3       | S5 NHL 26 | S2 NHL 27        | 1    | 17             |
| 7   | Beev [F]                  | running | Entry-level | $850K   | 12      | S1 NHL 25 | S2 NHL 27        | 1    | 1              |
| 8   | DaQuarius McBum [F]       | running | One-way     | $4.675M | 4       | S4 NHL 26 | S2 NHL 27        | 1    | 4              |
| 9   | Scoot [F]                 | running | One-way     | $1.825M | 3       | S2 NHL 27 | S4 NHL 27        | 3    | 3              |
| 10  | Benson                    | running | 2-way deal  | $900K   | 2       | S2 NHL 27 | S3 NHL 27        | 2    | 6              |
| 11  | Utiz23                    | running | Entry-level | $850K   | 3       | S2 NHL 27 | S4 NHL 27        | 3    | 1              |
| 12  | Matteo Lehmann (AI)       | running | One-way     | $2.7M   | 6       | S4 NHL 26 | S4 NHL 27        | 3    | 2              |
| 13  | Jonas Wagner (AI)         | running | One-way     | $2.7M   | 6       | S4 NHL 26 | S4 NHL 27        | 3    | 2              |
| 14  | Jennings (AI)             | running | 2-way deal  | $850K   | 1       | S2 NHL 27 | S2 NHL 27        | 1    | 1              |
| 15  | Petrov (AI) #8 (was #7)   | running | 2-way deal  | $850K   | 1       | S2 NHL 27 | S2 NHL 27        | 1    | 1              |
| 16  | Martinez (AI)             | running | 2-way deal  | $850K   | 1       | S2 NHL 27 | S2 NHL 27        | 1    | 1              |
| 17  | Nagy (AI) RD              | running | 2-way deal  | $850K   | 1       | S2 NHL 27 | S2 NHL 27        | 1    | 1              |
| 18  | Wilson (AI) #97 (was #96) | running | 2-way deal  | $850K   | 1       | S2 NHL 27 | S2 NHL 27        | 1    | 1              |
| 19  | Dvorak (AI)               | running | 2-way deal  | $850K   | 1       | S2 NHL 27 | S2 NHL 27        | 1    | 1              |
| 20  | Lee (AI)                  | running | 2-way deal  | $850K   | 1       | S2 NHL 27 | S2 NHL 27        | 1    | 1              |
| 21  | Jimmy Cap (AI)            | running | 2-way deal  | $850K   | 1       | S2 NHL 27 | S2 NHL 27        | 1    | 1              |
| 22  | Gill (AI) RW              | running | 2-way deal  | $850K   | 1       | S2 NHL 27 | S2 NHL 27        | 1    | 1              |
| 23  | Jackson (AI) LD           | running | 2-way deal  | $850K   | 1       | S2 NHL 27 | S2 NHL 27        | 1    | 1              |
| 24  | adolph151 [F]             | expired | One-way     | $2.6M   | 2       | S4 NHL 22 | S5 NHL 22        | 0    | 2              |
| 25  | AwesomeLion [F]           | expired | 2-way deal  | $850K   | 1       | S5 NHL 24 | S5 NHL 24        | 0    | 8              |
| 26  | MJW501 [F]                | expired | 2-way deal  | $850K   | 1       | S5 NHL 25 | S5 NHL 25        | 0    | 3              |
| 27  | BoshBandrews [F]          | expired | 2-way deal  | $850K   | 1       | S5 NHL 24 | S5 NHL 24        | 0    | 3              |

Payroll counts the 23 running deals only. "Deals in chain" = how many rows the backfill writes for that player
(all but the last are history). AI jerseys: only Petrov (7) and Wilson (96) have a known number; both clash with a
member (Erb #7, Stick Menace #96) and moved to #8 and #97. AI goalies and Jimmy Cap keep their profile numbers (31, 1, 20): no clash.

Season calendar used (UTC dates; "est." = split from the title year, not published):

- NHL 22 S1: 2021-10-15 to 2021-12-27 (est.)
- NHL 22 S2: 2021-12-27 to 2022-03-10 (est.)
- NHL 22 S3: 2022-03-10 to 2022-05-21 (est.)
- NHL 22 S4: 2022-05-21 to 2022-08-02 (est.)
- NHL 22 S5: 2022-08-02 to 2022-10-14 (est.)
- NHL 23 S1: 2022-10-14 to 2022-12-24 (est.)
- NHL 23 S2: 2022-12-24 to 2023-03-06 (est.)
- NHL 23 S3: 2023-03-06 to 2023-05-16 (est.)
- NHL 23 S4: 2023-05-16 to 2023-07-27 (est.)
- NHL 23 S5: 2023-07-27 to 2023-10-06 (est.)
- NHL 24 S1: 2023-10-06 to 2023-12-18 (est.)
- NHL 24 S2: 2023-12-18 to 2024-02-29 (est.)
- NHL 24 S3: 2024-02-29 to 2024-05-11 (est.)
- NHL 24 S4: 2024-05-11 to 2024-07-23 (est.)
- NHL 24 S5: 2024-07-23 to 2024-10-04 (est.)
- NHL 25 S1: 2024-10-04 to 2024-12-15 (est.)
- NHL 25 S2: 2024-12-15 to 2025-02-26 (est.)
- NHL 25 S3: 2025-02-26 to 2025-05-09 (est.)
- NHL 25 S4: 2025-05-09 to 2025-07-21 (est.)
- NHL 25 S5: 2025-07-21 to 2025-10-01 (est.)
- NHL 26 S1: 2025-10-01 to 2025-12-08 (est.)
- NHL 26 S2: 2025-12-08 to 2026-02-13 (est.)
- NHL 26 S3: 2026-02-13 to 2026-04-22 (est.)
- NHL 26 S4: 2026-04-22 to 2026-06-28 (est.)
- NHL 26 S5: 2026-06-28 to 2026-09-04 (est.)
- NHL 27 S1: 2026-09-04 to 2026-11-19
- NHL 27 S2: 2026-11-19 to open
- **Tried, no gain:** (size rule v1, before the operator's "a") a pure forward scale priced Erb (1,811 GP, 3,545 PTS) at
  $4.275M and Joey at $12.65M; a D scale of 0.8 to 2.1 alone gave Joey $18M (value 1.0), hence the 0.9 top. a first size curve put 6 players near $12-15M and the payroll at $120M; the final rule scales by games
  and a steeper curve (payroll $84.3M). A scratch Postgres (pglite via npm) to run 0089 was denied by the permission system.
- **Not done:**
  - Migration 0089 was NOT executed anywhere (no Postgres on the main PC). Checked by reading only; the Lead should run it
    on a scratch copy or in a rolled-back transaction first. One known risk: the cast of the seed dates and `ON CONFLICT`
    on the unique index.
  - Screenshots (need 0089 applied on live, then a dev server on the read-only tunnel).
  - `--write` of the backfill and "Approve all" (the Lead and the operator, after 0089).
  - Jerseys of AI skaters other than Petrov and Wilson are unknown (null). Sides of Lee, Gill, Jackson unknown (null).
  - The old live deals keep `length_years` as a count of seasons from Season 1, NHL 27 until "Approve all" replaces them.
  - NHL 19 has no seasons (only a goalie archive for Silky; not part of NHL 22-27).
- **Git state:** branch `work/contracts-v2` in `.claude/worktrees/contracts-v2`; commit `feat(contracts): NHL cap, club seasons,
AI deals and backdated roster backfill (0089)` plus this report. Rebased on `main` (see the last commit).

## Why section: in-depth explanation per deal (operator: "include explanations as to why, can be in depth")

Branch `work/contracts-why` (from `main` 642442d6), migration `0090_contract_explanations.sql` (a FILE; not applied).

- **What changed:**
  - New nullable column `player_contracts.explanation` (text, check at most 4000 characters), hand-written idempotent
    `packages/db/migrations/0090_contract_explanations.sql`. The short `why` (600) is unchanged. Existing rows keep NULL.
  - `apps/web/src/lib/contracts/explain.ts` (pure): builds the text when a deal is sized. Plain English, short sentences,
    paragraphs. It names: the stat history used (per title: games, points or goalie numbers, points per game, the 0.8 title
    weight, weighted figures); the position group and its scale; the rank inside the group and overall among the roster's
    players with a record (and the share of the group he is ahead of); quality, sample weight and the value (and the 0.9
    top); the band the cap hit falls in (league minimum, depth, solid regular, top tier) and the curve with its numbers;
    why one-way or two-way; why this term (1 + 6 x value, lengthened to reach the current season, or cut at the last known
    season); the chain of earlier deals; and the special rules (entry-level, Beev's final-season entry-level deal, AI
    call-up with no stats, AI goalie $2M-$3M band, jersey change, the expired rule). Every deal of the chain gets its own
    text (an earlier deal says which history it used and how it ended). Longer than 4000 characters: the chain list is
    cut to a count first.
  - `proposal.ts` ("Propose again"): a proposal now carries its own explanation (same builder, no chain, no rank); the
    action stores it. `backfill.ts`: `PlannedPlayer.explanations`, `toBackfillDeals` sets `explanation`,
    `writeContractBackfill` stores it. CLI: `--explain` prints the explanation of each player's running (last) deal;
    `--write` stores all.
  - Admin `/admin/contracts`: an expandable "Why the current deal", "Why this deal (in depth)" (proposal) and "Why this
    deal" (each history deal). The admin read selects `explanation`.
  - **Private:** no public page, component, view or SQL reads it. `PublicContractRow` and `ContractView` have no such key;
    tests read the public SQL text, the row keys, and the source of the public components for the word "explanation".
- **Checks:** `pnpm --filter @eanhl/db build` ok; db `contracts.test.js` 11 pass; web `typecheck` ok; web `test:unit` 907
  pass, 0 fail (new `explain.test.ts`: numbers the rule used for Erb, entry-level, Beev, AI skater, AI goalie, expired
  player, ranks and bands, the proposal, privacy); prettier and eslint clean on changed files.
- **Not done:** migration 0090 not run anywhere (the Lead applies it, then `--write`). Public display waits for the operator.
  Rank counts only the 27-entry roster (a defenceman is ranked among 2): the stats for all club members are not in the fixture.

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
