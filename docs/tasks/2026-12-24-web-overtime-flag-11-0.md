# Task: Game 3550 (11-0 win) is marked "overtime" on the reporters' game sheet

- **State:** Deployed 2026-12-24 02:16 (`web`)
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
- 2026-12-24 01:55 CST: fixed and checked; Report written. Resume: Lead checks and merges; `web` deploy is the operator's OK.
- 2026-12-24 01:56 Lead5: checked. Paths OK (match-recap.ts, its test, this file). Re-run: web typecheck OK, web unit 1366/1366, prettier OK. Own read-only SELECT on live: games with TOI over 3600 that are a LOSS or won/lost by 2+ = exactly 3538 and 3550 (matches the Report). Callers of `wentToOvertime` (game page, news facts, Discord game result) all typecheck with the new score fields. Follow-up not in this task: `apps/web/src/components/home/latest-result.tsx` has its own TOI check. Merged; `web` deploy waits for the operator.
- 2026-12-24 02:16 Lead5: operator "yes deploy it". HE pulled `709b09fa`; rollback `web:rollback-he-2026-12-24-pre-overtime`; built, restarted, 0 restarts. Live check: /games/3550 and /games/3538 show no OT badge; /games/3547 (a real OTL) still shows OT.
- 2026-12-24 02:18 Lead5: operator "fix the latest result card too". `apps/web/src/components/home/latest-result.tsx` now uses the shared `wentToOvertime` (its own TOI > 3600 check is gone). Web typecheck 0 errors, eslint clean, web unit 1366/1366. On main; `web` deploy waits for the operator.
- 2026-12-24 02:34 Lead5: operator "yes deploy it". Card fix deployed (`web`, HE at `e608821a`, rollback `web:rollback-he-2026-12-24-pre-card`), 0 restarts; home page 200, card shows "3 Periods · No OT".

## Report (task agent fills when state = Verify)

**Cause (code, not bad data).** The TOI signal fired. 3550 is `WIN` 11-0 with no period rows, and TOI
up to 3829. The raw EA payload also has 3829, so the database stores what EA sent. EA's result code
for 3550 is 1 (regulation win). So TOI over 3600 does not prove overtime. Live raw codes: all 31 OT
wins (code 5) and 21 OT losses (code 6) are one-goal games with TOI 3646 or more. Why EA sends long
TOI in a regulation game is not known.

**Fix** (`wentToOvertime`). After the OTL check: a `LOSS` (EA gives an OT loss its own code, stored
`OTL`) or a margin of 2 or more returns false. No TOI threshold was added.

**Tests.** 3 new tests in `match-recap.test.ts`; the 2 regulation tests failed before the fix.
match-recap 33/33, web unit tests 1366/1366, `web` typecheck and prettier pass. The other web test
scripts (`test:http-*`) were not run.

**Live side by side** (452 matches, old rule against new, SELECT only): flagged 54 → 52, none added.
Falsely flagged before:

| Game | Result   | TOI  |
| ---- | -------- | ---- |
| 3550 | WIN 11-0 | 3829 |
| 3538 | LOSS 1-2 | 3603 |

The sheet for 3550 takes `overtime` from this function, so it stops saying overtime after a `web`
deploy. Not checked on a running server.

**Limit.** A one-goal regulation _win_ with long TOI would still be flagged (none on live). Only the EA
result code (5) can tell that; the database does not keep it, so this needs a schema and worker change.

**Open, outside "May edit".** `apps/web/src/components/home/latest-result.tsx` (about line 63) has its
own `maxToiSeconds > 3600` check. The home page card still shows "3 Periods · OT" when 3550 or 3538 is
the latest result (3550 is not the latest now). Proposed follow-up: use the same rule there.
