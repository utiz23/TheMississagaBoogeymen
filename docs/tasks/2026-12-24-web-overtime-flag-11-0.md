# Task: Game 3550 (11-0 win) is marked "overtime" on the reporters' game sheet

- **State:** Running
- **Lane:** Web (`apps/web/src/lib/match-recap.ts` and its tests)
- **Risk:** low (one function, read-only data; but it feeds every reporter post and the public game page)
- **Slug:** overtime-flag (branch `work/overtime-flag`, worktree `.claude/worktrees/overtime-flag`)
- **Operator approval:** 2026-12-24, "Overtime data bug" (follow-up of the cast v2 dry run)
- **Operator gate before merge:** no. The `web` deploy is a separate operator OK
- **Needs a deploy:** yes: `web` (the reporters read the sheet through web's internal routes)
- **Model:** Sonnet

## Goal and visible result

The cast v2 dry run (12-24) showed the fact sheet for game 3550 (W 11-0, 6s, 12-21) with `overtime: true` and a top fact
"11-0 overtime win". A game cannot go to overtime and end 11-0. The flag comes from `wentToOvertime` in
`apps/web/src/lib/match-recap.ts` (about line 702). Find which of its three signals fires for 3550 (OTL result, an OCR
period-4+ row with play, or a player's TOI over 3600) and why, then fix it so that a regulation game is never flagged.
Check how many other games on live have the same false flag (read-only query), and list them in the Report. If the
cause is bad stored data rather than the code, say so and stop: a data fix is a live write and the operator's call.

## Paths

- **May edit:** `apps/web/src/lib/match-recap.ts`, its tests, this task file
- **Shared paths needed (Lead OK required):** none expected
- **Must not touch:** everything else

## Checks

- `pnpm --filter web typecheck`; the web tests for match-recap; prettier on changed files.
- Evidence: a failing test first that reproduces the 3550 shape, then the fix. Read-only live queries only, through a
  read-only link the Lead gives you (ask the Lead; do not read the database password yourself).

## Done when

- A regulation game with the 3550 data shape is not flagged; real overtime games (OTL, OT goals) still are.
- The Report lists the other live games that were falsely flagged, and the reporters' sheet for 3550 no longer says
  overtime.

## Log

- 2026-12-24 01:53 CST: started (task agent). Worktree and branch made, install and db build done.
  Resume: query 3550 on live (SELECT only) and find the signal.

## Report (task agent fills when state = Verify)
