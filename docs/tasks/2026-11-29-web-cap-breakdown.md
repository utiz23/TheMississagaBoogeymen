# Task: Cap breakdown (roster page + fuller breakdown) and player names on contract views

- **State:** Running
- **Lane:** Web (`apps/web/src/components/contracts/`, `apps/web/src/app/contracts/`, `apps/web/src/app/roster/page.tsx`)
- **Risk:** low (read-only views of existing data)
- **Slug:** cap-breakdown (branch `work/cap-breakdown`, worktree `.claude/worktrees/cap-breakdown`)
- **Operator approval:** 2026-11-29 ("c": the cap block on the roster page and a fuller breakdown)
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (screenshots)
- **Needs a deploy:** `web` (operator's OK)

## Goal and visible result

1. **Cap block on `/roster`:** the "Team payroll vs the cap" block from `/contracts` (payroll of $104M, % used, cap
   space, the share-of-payroll bar) also shows on `/roster`, above the skater table, with a link to `/contracts`.
   One shared component, not a copy.
2. **Fuller breakdown on `/contracts`:** payroll split by forwards / defence / goalies; real players vs AI; what comes
   off the books at the end of each coming season (the next 4 seasons: amount and names); the biggest deal and the
   best value ($ per point). Running approved deals only; never proposals, expired deals, `why`, `explanation` or
   `gm_note`.
3. **Names:** `/contracts`, the CONTRACTS tab and the cap block show the player's site name (the same name the
   player page heading uses, e.g. "Beev", "Erb", "Silky"), not the gamertag. AI players keep their AI name.

## Paths

- **May edit:** `apps/web/src/components/contracts/`, `apps/web/src/app/contracts/`, `apps/web/src/lib/contracts/`
  (view helpers + tests), `apps/web/src/app/roster/page.tsx` (placing the block), the CONTRACTS tab code in
  `apps/web/src/components/stats/` (names only), this task file.
- **Must not touch:** the database, migrations, queries' private-field rules, everything else.

## Checks

- web typecheck; web `test:unit`; prettier; eslint on changed files against `main`. No `pnpm --filter web build`.
- Evidence: screenshots of `/roster` (cap block) and `/contracts` (breakdown) from `next dev` on the read-only live
  tunnel (ask the Lead for the URL; never read `.env`).

## Done when

- **Done when:** the cap block shows on `/roster` and `/contracts` with the same numbers; the breakdown sums match the
  payroll (tests); names are site names; checks pass.
- **Not done if:** a proposal, an expired deal or a private field shows.

## Log

- 2026-11-29 Lead3: written. Live: 23 approved deals (13 real, 2 AI goalies, 10 AI skaters); expired four moved to
  history (status replaced) on the operator's word.
- Resume: task agent starts.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Not done:**
- **Git state:**
