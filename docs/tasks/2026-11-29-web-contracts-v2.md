# Task: Contracts v2: NHL cap, club seasons, full backdated roster

- **State:** Running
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
25 deals (21 running, 4 expired), each dated back to the player's start with the club, sized on his whole known stat
history, with terms counted in **club seasons** (one EASHL club season, ending with Club Finals, about 70 days).

## Operator answers

- **1a, NHL cap 2026-27:** upper limit $104,000,000; league minimum $850,000; maximum single cap hit $20,800,000 (20%).
  Entry-level deals: up to $1,000,000, always two-way. Team payroll is shown against the $104M cap.
- **2a + "b", club seasons:** every term is a number of club seasons (normal deals 1 to 7). A season calendar holds the
  seasons; years left = seasons left.
- **Roster (25 deals):**
  - Running, real players: Silky (2), Joey Flopfish (5), Erb (1), Stick Menace (3), Raz (6), Z Wang (11), Beev (8),
    DaQuarius McBum (13), Scoot (10), Benson (12), Utiz23 (28).
  - Running, AI: goalies Matteo Lehmann (229, home) and Jonas Wagner (230, away); skaters Jennings, Petrov, Martinez
    (home set), Nagy, Wilson, Dvorak (away set), Lee, Jimmy Cap (231).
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
- **Evidence:** the backfill CLI's read-only table for all 25 players (player, deal history, running deal: type, cap
  hit, seasons, signed season, expires season, seasons left; the "why"), computed from the live database through a
  read-only connection the Lead provides (ask; never read `.env`). Screenshots after the Lead applies 0089.

## Done when (written before the work starts)

- **Done when:** the read-only table shows 21 running and 4 expired deals for exactly the listed players; Beev's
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
- Resume: task agent starts (P2).

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:**

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
