# Task: Skater and goalie tables show player names, not gamertags

- **State:** Running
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
- Resume: task agent starts.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked:**
- **Git state:**
