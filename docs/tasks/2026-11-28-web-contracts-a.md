# Task: Pretend player contracts, part A (data, GM approval, site pages)

- **State:** Deployed 2026-11-28 17:33 (`web` at `ce695480`; 0088 on live; rollback `:rollback-he-2026-11-28-pre-contracts-records`)
- **Lane:** Database (`0088`) + Queries + Web
- **Risk:** medium (a new table and migration; public text about teammates)
- **Slug:** contracts-a (branch `work/contracts-a`, worktree `.claude/worktrees/contracts-a`)
- **Operator approval:** 2026-11-28 16:17 (teammates' idea; operator "7 c, 8 b, 9 a")
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (screenshots of the admin page, a player page, the contracts table; the
  proposed deals for every current member)
- **Needs a deploy:** migration `0088` on live (operator's OK, psql), then `web`

## Goal and visible result

Teammates asked for pretend NHL-style contracts, for example "Beev is on a two-way, 1 year, $850K deal". Each
team member gets one contract: type, length, cap hit, years left. The site proposes a deal from stats; the GM
(the operator) approves or changes it on an admin page; only approved deals show. Part B (bots, news, a new
title) is `2026-11-28-discord-contracts-b.md`.

## Operator answers (2026-11-28)

- **D7 c:** the site proposes, the GM approves or edits before anything shows.
- **D8 b:** each new NHL title is a new season: deals run down one year; at 0 the player is a free agent and the
  site proposes a new deal (the news part is part B).
- **D9 a:** the bots use contracts (part B).

## Lead's defaults (the operator may change them)

1. **Labelled as pretend:** every place that shows a contract has the line "Pretend contracts, for fun. Set by the
   GM." No contract is ever shown that the GM did not approve.
2. **Data:** one table `player_contracts`: player, contract type (`entry-level`, `two-way`, `one-way`), cap hit (whole
   dollars), length in years (1 to 8), the title it was signed in (`game_titles.release_order` gives the order),
   status (`proposed`, `approved`, `replaced`), who proposed it (`site` or `gm`), the GM's note, approved time.
   **Years left are computed, not stored:** length minus the titles passed since the signing title (current title =
   the default title). That is D8 b with no yearly job. A deal with 0 years left shows "free agent".
3. **The proposal rule** (`apps/web/src/lib/contracts/`, pure, tested): from the member's club games in the current
   title (count, average game score, skater or goalie). Under 40 club games in all titles: entry-level or two-way,
   1 or 2 years, $775K to $950K. Otherwise a salary band from the player's rank by average game score among
   members in that title, from $1M to $10M, in steps of $25K; length 1 to 5 years, longer for more games. The admin
   page shows why ("rank 2 of 6 by average game score, 61 games"). The rule is fun, not exact: no Verifier on the
   amounts, but the "why" text must match the numbers it used.
4. **Beev's first deal** is the teammates' line: a GM deal for Ordinary_Samich (player 8, sheet name Beev),
   two-way, 1 year, $850K, made on the admin page by the operator after the deploy (not seeded by the migration).
5. **Where it shows** (operator picks 2026-11-28 from https://claude.ai/artifact/PXc1663APcL4p26qi2JmiU):
   - **Player hero: H2** (`profile-hero.tsx`): a contract band in the empty space of the middle column, under the
     pills and above SKATER / GOALIE; always visible. States: contract year (orange), no approved deal (H4), free
     agent (H5: red, shows the last deal).
   - **Player card front: C1a** (`card-front.tsx`): a cap-hit tag at the bottom of the portrait ("$850K · CY";
     grey, orange in a contract year, red "FA"); no deal = no tag. The card size (264 × 421 px) must not change.
   - **Player card back: C2a** (`card-back.tsx`): a CONTRACT panel in the empty space between the season ledger and
     BADGES (about 85 px free on the live card): cap hit, type, term, "Pretend · set by the GM". The card size must
     not change; if the panel does not fit (for example a goalie ledger), it shrinks to 2 lines; nothing else is cut.
   - **Skater table: no. 9** (approved): a CONTRACTS category tab in the existing skater table on `/roster` (cap hit,
     type, term, years left, "$ / PT" = cap hit ÷ points). This is also the roster's contract column (no. 2).
   - **`/contracts`: no. 3** (approved): every approved deal, the team total, years left; linked from `/roster` only
     (no top-nav link).
   - **Admin: no. 4** (approved), see item 6.
   - Mockups 1, 5 and 6 are replaced by H2 (the hero band works at phone width too). No. 10 (news) is part B.
   - **Declined:** no. 7 (roster-ledger payroll cell), no. 8 (depth-chart cap-hit strip).
   - Guests and AI goalies never get a contract (the member-only rule, `PlayerLink`).
6. **Admin page** `/admin/contracts` (admin only, as the other admin pages): every member with the proposal, the
   current deal, buttons "Approve", "Edit and approve", "Propose again"; a short history of replaced deals.

## Paths

- **May edit:** `packages/db/migrations/0088_player_contracts.sql` (hand-written, idempotent, as 0054+; journal frozen
  at 0045), `packages/db/src/schema/player-contracts.ts` + the schema index export, `packages/db/src/queries/contracts.ts`
  (+ test) + the queries index export, `apps/web/src/lib/contracts/` (+ tests), `apps/web/src/app/admin/contracts/`,
  the link list in `apps/web/src/app/admin/page.tsx`, `apps/web/src/app/contracts/`, `apps/web/src/components/contracts/`,
  `apps/web/src/app/roster/page.tsx`, `apps/web/src/app/roster/[id]/` (passing the contract down only),
  `apps/web/src/components/roster/profile-hero.tsx` + `profile-hero.css` (H2 band only),
  `apps/web/src/components/cards/card-front.tsx`, `card-back.tsx`, `card-model.ts`, `card-adapters.ts` (+ tests; C1a
  and C2a only; the card size must not change), `apps/web/src/components/stats/` (the skater table's CONTRACTS tab
  only), this task file.
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** the worker, the score formula, `apps/discord/`, the news contract (part B), everything else.

## Checks

- **Checks (guide section 6):** db build; typecheck db, web; web `test:unit`; db tests by name (dist files explicitly);
  prettier on changed files; eslint on changed files against `main`. Migration: apply twice to a scratch copy is not
  possible (no Docker on the main PC): show the SQL is idempotent (`if not exists`) and get the Lead's read.
- **Evidence:** screenshots (desktop + phone width) of `/admin/contracts`, `/roster/8`, `/roster`, `/contracts`.
  The main PC has no writable database (no Docker) and the live database is read-only for the task agent. So:
  page components get tests with fixture deals, and the screenshots come from `next dev` on the read-only tunnel
  **after the Lead applies the additive `0088` to live** (empty table; the operator's OK). The approve buttons
  are then tested live by the operator after the deploy. Proposed deals for every current member in the Report.

## Done when (written before the work starts)

- **Done when:** the admin page lists every current member with a proposal and its "why"; approve, edit and propose
  again work (tests on the actions); only approved deals show on `/roster`, `/roster/[id]` and `/contracts`, each with
  the "pretend" line; years left follow the title order (tests: signed in NHL 27 for 2 years shows 2 in NHL 27, 1 in
  NHL 28, "free agent" in NHL 29); checks pass.
- **Not done if:** a guest, an AI goalie or an unapproved deal shows anywhere; any existing page changes otherwise.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an
operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-11-28 16:17 Lead3: written from the teammates' idea and the operator's "7 c, 8 b, 9 a". Read only: Beev =
  Ordinary_Samich (player 8, first game 2026-01-31, 129 counted games); `game_titles.release_order` exists; last
  migration file 0087 (0086 reserved for the period import P1).
- 2026-11-28 17:05 Lead3: mockups on https://claude.ai/artifact/PXc1663APcL4p26qi2JmiU. Operator refused no. 7 (payroll cell in
  the roster ledger). Hero and player-card options in design task `2026-11-28-design-contracts-hero-card.md`; the
  picks will update "Where it shows" here.
- 2026-11-28 Lead3: operator picks: H2 (+H4/H5 states), C1a, C2a, no. 9 tab, /contracts, admin; declined 7, 8.
- 2026-11-28 Lead3: operator "start part A"; task agent launched (does not wait for the records merge: no shared paths).
- 2026-11-28 17:17 task agent: built on `work/contracts-a`. Lead's fix applied during the work: the public contract
  read had leaked `gm_note`, `why` and `replaced_at`. Now `PublicContractRow` is an explicit type without them, the
  public SQL has its own column list, the row is built field by field, and tests read the SQL text and the row keys.
  Only the admin page reads the GM note and the "why".
- 2026-11-28 17:17 task agent: state Verify. Not done: screenshots and the card-back fit check (need 0088 on live
  and a dev server). Rebased: branch is on the `main` tip (`b2c691be`).
- 2026-11-28 17:33 Lead3: operator "merge and deploy" (both). Rebased; checks pass (web 838, db contracts 7). Merged ff;
  web rebuilt; `/`, `/roster`, `/roster/ordinary-samich`, `/contracts` 200 on HE.
- Resume: the GM approves deals at `/admin/contracts` (Beev: two-way, 1 yr, $850K); then the Lead checks the card-back
  panel fit on live (fallback `contractPanelMode` → compact) and the admin page; then part B.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
  - Migration `packages/db/migrations/0088_player_contracts.sql`: table `player_contracts` (idempotent, hand-written,
    nothing seeded), two partial unique indexes (one approved deal, one open proposal per player). Schema
    `player-contracts.ts`; queries `contracts.ts` (public reads: approved deals of members, no AI goalies, no private
    columns; admin reads and three writes in transactions).
  - `apps/web/src/lib/contracts/`: the proposal rule (pure; `why` text built from the numbers it used), years left by
    title order, formats ("2-way deal", `$850K`), form parsing, admin rows, page views.
  - `/admin/contracts` (admin only, link on the admin hub): every current member with the site's proposal and why,
    the current deal, "Approve", "Edit and approve", "Propose again", history of replaced deals. Actions: admin check
    first; only current members; "Approve" approves the deal the GM saw (refuses if it changed).
  - `/contracts` (linked from `/roster` only): team total, counts, share bar, one row per approved deal.
  - Player hero: contract band H2 (contract year orange, H4 "no approved deal", H5 free agent red). An AI goalie or a
    failed read shows no band.
  - Card front C1a: cap-hit tag at the bottom of the portrait. Card back C2a: CONTRACT panel between the ledger and
    BADGES; full panel on a skater ledger of 3 rows, 2 lines for a goalie ledger. Only the player page's hero card
    carries a contract (list cards and the depth chart are not changed; `depth-chart.tsx` is outside "May edit").
  - Skater table on `/roster`: CONTRACTS tab (cap hit, type, term, left, $ / PT). Current rows only; All Time rows read
    "—"; free agents read "—" (no current cap hit).
  - Rule: under 40 club games in all titles: under 15 games = entry-level, 2 years; 15 to 39 = 2-way deal, 1 year;
    cap $775K + $25K per 5 games ($775K to $950K). 40 or more: one-way; rank by average game score among members who
    played the current title (same score as the game page): first $10M, last $1M, even steps of $25K; years = 1 + one
    per further 40 games (1 to 5). No game this title: $1M, no rank.
- **How it was checked (commands, numbers):**
  - `pnpm --filter @eanhl/db build`: ok. `node --test packages/db/dist/queries/__tests__/contracts.test.js`: 7 pass.
  - `pnpm --filter web typecheck`: ok. `pnpm --filter web test:unit`: 838 pass, 0 fail (new: years left, proposal and
    why, form, view privacy, admin rows, admin actions with fakes, card fields, table tab).
  - Prettier clean on all changed files (`pnpm format:check` still lists 8 old files outside this task).
  - ESLint on changed non-test files: no new errors (the old errors in `roster/[id]/page.tsx` and `profile-hero.tsx`
    are the same as on `main`). New test files have the same non-null-assertion style errors as old test files.
  - Migration: every create is `IF NOT EXISTS`, checks are drop-then-add, no INSERT. Lead's read needed (no scratch DB).
  - Privacy: public SQL text has no `gm_note`, `why`, `replaced_at`, `'proposed'` or `'replaced'`; test checks the row keys.
- **Tried, no gain:** none.
- **Not done:**
  - No screenshots, no `next dev` run (needs 0088 on live; no database from this machine).
  - The card-back full panel (about 77 px by my sums) is not measured against the real 85 px gap. If it does not fit a
    skater card, change `contractPanelMode` in `card-model.ts` to return `compact`.
  - Beev's deal is not made (GM does it on the admin page after the deploy).
  - Proposed deals for each member: not computable here (needs club game counts and scores from the database). The
    admin page shows them. For six ranked members the rule gives $10M, $8.2M, $6.4M, $4.6M, $2.8M, $1M by rank.
  - Part B (bots, news) not touched.
- **Preview steps for the Lead:** (1) apply `0088` to live with psql (operator's OK); (2) `next dev` on the read-only
  tunnel: the admin page works but its buttons write, so they fail on the read-only tunnel; (3) open `/admin/contracts`:
  read the proposal and the "why" for each member; (4) screenshots of `/roster` (CONTRACTS tab and the Contracts link),
  `/contracts` (empty state), `/roster/8` (H4 band, no tag, no panel); (5) after the deploy the operator approves a deal
  and makes Beev's GM deal (two-way, 1 year, $850K); then screenshots of `/roster/8` (band, card front tag, card back
  panel, skater and goalie), `/roster`, `/contracts`; (6) check the card back panel fits (compare the 85 px gap).
- **Git state:** branch `work/contracts-a`, worktree `.claude/worktrees/contracts-a`, based on `main` `b2c691be`, not pushed.

## Verifier result (Verifier fills)

- Not needed for the amounts (pretend numbers from a stated rule). The Lead checks the "why" text against the rule.
