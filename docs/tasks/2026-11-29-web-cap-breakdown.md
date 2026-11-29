# Task: Cap breakdown (roster page + fuller breakdown) and player names on contract views

- **State:** Deployed 2026-11-29 (`web` at `4b1674c2`; rollback `:rollback-he-2026-11-29-pre-cap-table`)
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
- 2026-11-29 Task agent: built on work/cap-breakdown. Needs screenshots (Lead: read-only preview) before merge.
- 2026-11-29 Lead3: preview on live data (read only): cap block on /roster and breakdown on /contracts OK; found
  Jimmy Cap missing (22 of 23 deals); fixed in the shared public read (`196a9d35`, also fixes live /contracts).
  Re-check: 23 deals, $84.25M, AI 12 deals. Merged ff `196a9d35` (web 918/918). Waits for the web deploy.
- 2026-11-29 Lead3: operator previewed both on localhost (live data, read only); "deploy web". Merged ff
  `4b1674c2`; rollback tag; web rebuilt; pages 200; cap block on /roster live.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
  - `/roster`: the "Team payroll vs the cap" block (payroll, % used, cap space, share bar) shows above
    the skater table (live titles only), with a prefetched "All contracts" link. It is one shared
    component (`components/contracts/cap-block.tsx`), also used on `/contracts`: same numbers.
  - `/contracts`: new "Payroll breakdown": by position (forwards / defence / goalies; "Position unknown"
    only when someone is in it), team members vs AI, what comes off the books at the end of each of
    the next 4 seasons (amount and names, plus a "Later" row for longer deals), biggest deal, best
    value ($ per point, members with points this title; AI and free agents never count).
  - Names: contract views, the cap block, the breakdown and the CONTRACTS tab show the site name
    (`player_profiles.player_name`, shortened by `headingName`, else the gamertag). AI players keep
    their AI name. Names come from the existing `listNewsProfiles`; no db package change.
  - Running approved deals only; no proposal, expired deal, `why`, `explanation` or `gm_note` is read.
- **How it was checked (commands, numbers):** `pnpm --filter web typecheck` clean; `pnpm --filter web
test:unit` 917 pass, 0 fail (10 new: 9 in `cap.test.ts`, 1 names test in `view.test.ts`); the tests
  prove by-position, members-vs-AI and off-the-books sums each equal the payroll; eslint on changed
  files exit 0; prettier clean on changed files (`pnpm format:check` lists only old files outside this
  diff). `pnpm --filter web build` not run (rule). Screenshots: asked the Lead for a read-only preview.
- **Not done:** screenshots (need the Lead's preview). Positions of members come from the profile's
  preferred position, else EA's position; AI skaters with no position from the GM show under
  "Position unknown" (not guessed). Best value uses the current title's EA season points. The mock-up
  file named in the brief was not found, so the layout follows the existing contracts page style.
- **Git state:** branch `work/cap-breakdown`, worktree `.claude/worktrees/cap-breakdown`, rebased on
  `main`, not pushed.
