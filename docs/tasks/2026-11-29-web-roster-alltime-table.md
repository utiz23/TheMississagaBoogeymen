# Task: Roster skater table: "All time" view cuts off most rows

- **State:** Deployed 2026-11-29 (rows `4b1674c2`, columns `bdbdb474`; rollback `:rollback-he-2026-11-29-pre-cap-table`)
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
  W 36, D 91. Union of the pills = 122 players.
- **Cause:** two sources. ALL rows come from `getAllTimeSkaterStats` = `ea_member_season_stats` + reviewed `all_skaters`
  card rows = 13 players (all members). The pills come from `getAllTimePositionSkaterStats` = `player_position_stats`
  (tracked games, incl. 109 guests and drop-ins) + reviewed archive position rows = 122 players. The table fed the
  shell only the career rows for ALL. Not a render or sort truncation. Wing GP = LW + RW GP in all 125 player-title rows.
- 2026-11-29 operator decision "a": members only everywhere (MEMBER_CONDITION, AI goalies out), /roster and /stats.
  ALL = union of the pills; members keep their official career totals.
- **Fix:** (1) `positions.ts`: both position loaders (`getPositionSkaterStats`, `getAllTimePositionSkaterStats`) drop
  non-members with `onlyMembers` (pure, in `position-model.ts`) before any table is built. (2) `buildCareerPositionRows`
  also returns `ALL` (C + W + D line per player; LW/RW are inside W). (3) `SkaterStatsTable` adds a member the career
  rows miss (`mergeAllTimeRows`); the career row wins for a member in both. Added rows drop the "at this position"
  marker; the source gets a note. On live data today all 13 members already have career rows, so nothing is added.
  The CONTRACTS tab is not touched. Goalies: no change.
- 2026-11-29 Lead3: operator previewed both on localhost (live data, read only); "deploy web". Merged ff
  `4b1674c2`; rollback tag; web rebuilt; pages 200; cap block on /roster live.

## Columns (operator follow-up 2026-11-29: "its about the columns")

Branch `work/roster-alltime-cols` (from main `c34540d5`, worktree `.claude/worktrees/roster-alltime-cols`).

- **Reproduced** on live (read only, Playwright), ALL TIME, columns per tab (without PLAYER and GP): ALL vs each
  position (C, LW, RW, W, D show the same set):
  ALL STATS 15 vs 43; SCORING 4 vs 8 (ALL lacks PPG SHG GWG HAT); SHOOTING 3 vs 5 (lacks S%, SOG%); PASSING 1 vs 4
  (lacks PASS PATT SPASS); POSSESSION 2 vs 6 (lacks POSS DKA DK DEFL); FACEOFFS 1 vs 3 (lacks FOW FOL); DEFENSE 2 vs 5
  (lacks BS INT PKZC); DISCIPLINE 1 vs 5 (lacks PD OFF FHT FHTW); BREAKAWAYS · PS: no tab for ALL vs 6 columns
  (BRK BRKG BRK% PS PSG PS%); USAGE 1 vs 1 (same).
- **Cause:** `SkaterStatsTable` gave the All Time ALL dataset `hasExpanded: false` and the career rows carry
  `expanded: null` (the career query only returns the basic counts). `resolveViews` drops every expanded-only metric
  when `hasExpanded` is false, so those columns vanish. The position datasets are built from position lines that carry
  the detail counts, so their columns stay.
- **Fix:** `mergeAllTimeRows` now fills each career row's `expanded` from that member's summed all-position line
  (C + W + D, members only) and sets `hasExpanded`. Career totals stay for every field they have (GP, G, A, PTS, +/-,
  SOG, SATT, HITS, TA, GV, PIM, FO%, PASS%, TOI/GP). S% and SOG% are worked out from the career goals, shots and
  attempts. Per GP of a filled column divides by `expandedGp` (the position GP the counts cover), not the career GP.
  A footnote says the filled columns can be lower than the full career. A count with a missing season in any source
  stays null (a dash): for example dekes, game-winning goals, offsides and fights are not in tracked games, so a
  member with a tracked season shows a dash there, as the position views do.
- **After:** the ALL column set equals the position column set in every tab (test), 43 columns in ALL STATS.
- Resume: Lead previews for the operator.
- 2026-11-29 Lead3: columns fix (`bdbdb474`) previewed by the operator (ALL TIME + ALL: 45 headers incl. HAT,
  Breakaways tab back); "deploy web"; rollback `:rollback-he-2026-11-29-pre-cols`; web rebuilt; pages 200.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** every skater view on /roster and /stats is members only (guests and drop-ins are
  gone). ALL TIME + ALL = the union of the pills. Live read-only SQL (members = MEMBER_CONDITION minus AI goalies;
  archive wins per player and title): ALL 13 before, 13 after (no change, all members). Pills before to after:
  C 12 to 9, LW 30 to 11, RW 17 to 12, W 36 to 13, D 91 to 8 (union of pills 122 to 13). Removed rows: C 3, LW 19,
  RW 5, W 23, D 83. Members keep their EA/card career totals.
- **How it was checked (commands, numbers):** the SQL above (read only). Tests: db `position-model.test.js` 9/9 (new:
  ALL = union with no LW/RW double count; guest in no list and not in ALL, `onlyMembers`); `pnpm --filter @eanhl/db
test` 254/254 (does not run this file; run by name); web `test:unit` 920/920 (new: merge adds missing members,
  career wins, no marker, note); web + db typecheck clean; prettier clean on changed files (`format:check` lists only
  old files); eslint clean on changed files. The member filter itself is SQL-side (`loadMemberIds`) and has no DB
  test (no Docker); the tests cover `onlyMembers` and the builders.
- **Not done:** no after screenshot (the Lead runs the preview). Goalie table unchanged: no pills, member-only sources
  already. /stats gets the same fix through the shared component (page file untouched).
- **Git state (columns follow-up: see the Columns section; branch `work/roster-alltime-cols`):** branch `work/roster-alltime`, worktree `.claude/worktrees/roster-alltime`, based on main `5fe0b2c5`
  (has the cap-breakdown merge), not pushed. Touched: `packages/db/src/queries/position-model.ts`, `positions.ts`,
  its test; `apps/web/src/components/stats/` (skater table, position-adapters + test, notes.ts).
