# Task: Roster skater table: "All time" view cuts off most rows

- **State:** Running
- **Lane:** Web (`apps/web/src/components/stats/`, `apps/web/src/app/roster/page.tsx`) + Queries only if the cause is there
- **Risk:** low (a display bug)
- **Slug:** roster-alltime (branch `work/roster-alltime`, worktree `.claude/worktrees/roster-alltime`)
- **Operator approval:** 2026-11-29 ("we have to fix the stats table on the roster page, all time stats truncates most
  of the table, it only works per position")
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (screenshots: before and after)
- **Needs a deploy:** `web` (operator's OK)

## Bug

On `https://boogeymen.app/roster`, SKATERS table: with the **ALL TIME** view and position **ALL**, most players are
missing from the table. With a single position (C, LW, RW, W, D) the rows look right. Expected: ALL shows every
player that any position shows (the union), with the same totals.

## Goal and visible result

ALL TIME + ALL lists every skater with all-time totals, in every category tab (ALL STATS, SCORING, ...), TOTALS and
PER GP. CURRENT keeps working. Goalie table: check the same view and fix it the same way if it has the bug.

## Paths

- **May edit:** `apps/web/src/components/stats/` (+ tests), `apps/web/src/app/roster/page.tsx`, the all-time skater
  query in `packages/db/src/queries/` only if the cause is there (+ test), this task file.
- **Must not touch:** everything else.

## Checks

- First reproduce on the live site (public, read only; local Playwright package at
  `node_modules/.pnpm/playwright@1.64.0/node_modules/playwright`) and write the cause in the Log before changing code.
- web typecheck; web `test:unit`; db build + db test by dist name if a query changes; prettier; eslint on changed
  files against `main`. No `pnpm --filter web build`.
- A test that pins the fix (ALL rows = union of the position rows, no player dropped).

## Done when

- **Done when:** ALL TIME + ALL shows every skater the position views show (count checked against live data, read
  only), the test passes, checks pass.

## Log

- 2026-11-29 Lead3: written from the operator's report.
- Resume: task agent starts.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Not done:**
- **Git state:**
