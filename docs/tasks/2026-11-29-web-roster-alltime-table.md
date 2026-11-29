# Task: Roster skater table: "All time" view cuts off most rows

- **State:** Verify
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
- 2026-11-29 task agent: reproduced on live (read only, Playwright): ALL TIME + ALL = 13 rows; C 12, LW 30, RW 17,
  W 36, D 91. Union of the pills = 122 players. Every ALL player is also in the pills, not the other way round.
- **Cause:** two sources. ALL rows come from `getAllTimeSkaterStats` = `ea_member_season_stats` (10 players) +
  reviewed `all_skaters` card rows (10 players) = 13 players: members only. The pills come from
  `getAllTimePositionSkaterStats` = `player_position_stats` (tracked games, 118 players incl. drop-ins/guests) + reviewed
  archive position rows. `SkaterStatsTable` fed the shell only the career rows for ALL, so guests were missing.
  Not a render or sort truncation. Data check on live: wing = leftWing + rightWing GP in all 125 player-title rows.
- **Fix:** `buildCareerPositionRows` now also returns `ALL` (C + W + D line per player; LW/RW are inside W).
  `SkaterStatsTable` adds the players the career rows miss (`mergeAllTimeRows`); career row wins for players in both
  (so the 13 keep their EA/card totals). Added rows drop the "at this position" marker; the source gets a note
  (`ALL_TIME_TRACKED_ONLY_NOTE`). Goalies: no change (see Report).
- Resume: Lead merges after the operator sees the screenshots.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** ALL TIME + ALL on the roster skater table (and /stats, same component) lists
  every skater the position pills list. Rows before: 13. After (expected, from live data): 122. The 13 keep their
  EA/card career totals; the other 109 show tracked-game totals with a footnote.
- **How it was checked (commands, numbers):** live repro with Playwright (counts above); live read-only SQL: distinct
  players in ea_member (skater_gp>0) + all_skaters + position stats (C/W/D) + archive position rows = 122, equal to
  the union of the five pills. Tests: db `position-model.test.js` 8/8 (new: ALL = union, no LW/RW double count, sorted);
  `pnpm --filter @eanhl/db test` 254/254; web `test:unit` 909/909 (new: merge adds missing players, career wins,
  no marker, note); web + db typecheck clean; prettier clean on changed files (format:check lists only old files);
  eslint clean on changed files (contract-metrics.test.ts has old errors, not mine).
- **Not done:** no after screenshot (no dev server; it needs the DB URL from `.env`, which I may not read). The Lead
  or operator should check `/roster` ALL TIME after a preview. Goalie table not changed: it has no position pills,
  its All Time rows come from the same member-only sources, and no guest goalie history exists (4 guests have 1
  goalie game each; the AI goalies are excluded on purpose), so there is no second view to disagree with.
  /stats page gets the same fix through the shared component (page file untouched).
- **Git state:** branch `work/roster-alltime`, worktree `.claude/worktrees/roster-alltime`, not pushed. Touched:
  `packages/db/src/queries/position-model.ts`, `positions.ts`, its test; `apps/web/src/components/stats/` (skater
  table, position-adapters + test, notes.ts).
