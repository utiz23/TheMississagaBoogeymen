# Task: Skater and goalie tables show player names, not gamertags

- **State:** Deployed 2026-11-29 (`web` at `d4d232d9`; rollback `:rollback-he-2026-11-29-pre-table-names`)
- **Lane:** Web (`apps/web/src/components/stats/`)
- **Risk:** low (display only)
- **Slug:** table-names (branch `work/table-names`, worktree `.claude/worktrees/table-names`)
- **Operator approval:** 2026-11-29 ("yes": switch the skater table to player names)
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (the Lead's preview)
- **Needs a deploy:** `web` (operator's OK)

## Goal and visible result

On `/roster` and `/stats`, the skater and goalie tables show each player's site name (the same name the player page
heading and the contract views use: `player_profiles.player_name` through `headingName`, else the gamertag), e.g.
"Silky", "Beev", "Erb", instead of "SILKYJOKER85", "ORDINARY_SAMICH", "HENRYTHEBOBJR". Links, sorting and the
member-only rule stay as they are. The gamertag may stay as a small second line or a title/tooltip if the layout
has room (your call; say which in the Report).

## Paths

- **May edit:** `apps/web/src/components/stats/` (+ tests), the loaders that feed these tables only to pass the name
  through (`apps/web/src/app/roster/page.tsx`, `apps/web/src/app/stats/page.tsx`), this task file.
- **Must not touch:** the database, queries' SQL, contracts, everything else.

## Checks

- web typecheck; web `test:unit`; prettier; eslint on changed files. No `pnpm --filter web build`.

## Log

- 2026-11-29 Lead3: written.
- 2026-11-29 task agent: built, checks green, rebased on main. Lead preview on localhost OK; operator "deploy web"; merged ff `d4d232d9`; web rebuilt; pages 200.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** On `/roster` and `/stats` (current and archive titles) the skater
  and goalie tables, the position pills and All Time rows show the site name (`player_profiles.player_name`
  through `headingName`, else the gamertag): "Silky" instead of "SILKYJOKER85". The gamertag stays in the
  row tooltip (the second line keeps jersey and position; it had no room for a third). Links, sorting,
  the member-only rule and the CONTRACTS tab are unchanged. A failed name read leaves the gamertag.
  Code: `siteName` on `PlayerMeta`, `tableName` and `withSiteNames` in
  `components/stats/stats-table/player-label.ts`, server loader `components/stats/load-site-names.ts`
  (uses `listNewsProfiles`, like the contract views), both pages pass the names in `playerMeta`. Archive
  branches had no `playerMeta` before; they now get one that holds only the names.
- **How it was checked:** web typecheck clean; web `test:unit` 953 pass, 0 fail (2 new tests for
  `tableName` and `withSiteNames`); prettier clean on changed files (repo-wide `format:check` already
  fails on 30+ old docs files, none mine); eslint clean on the new and test files. On `stats/page.tsx`
  eslint shows 1 error (line 308, old code, same on `main`). No screenshot: no dev server was started
  (needs the live read-only tunnel); the Lead's preview is the gate. No `build` run.
- **Git state:** branch `work/table-names`, worktree `.claude/worktrees/table-names`, rebased on `main`
  800d5559, not pushed.
