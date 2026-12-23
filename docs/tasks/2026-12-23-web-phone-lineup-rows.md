# Task: Phone lineup rows: long names must not run into the numbers

- **State:** Running
- **Lane:** Web (`apps/web/src/components/matches/lineup/`)
- **Risk:** low (layout only, one component, public page)
- **Slug:** phone-lineup-rows (branch `work/phone-lineup-rows`, worktree `.claude/worktrees/phone-lineup-rows`)
- **Operator approval:** 2026-12-23 03:21, relayed by the engine Lead ([LEAD11]): "when in crunch you can take inititive
  and add features you think are best, worst case scenario is I say no". The fault is on the board's "Can start when you
  say so" list since 12-06. A "no" costs nothing: the work stays on its branch
- **Operator gate before merge:** no (layout fix, checked by screenshots). The `web` deploy is a separate operator OK
- **Needs a deploy:** yes, later: `web` (the operator's OK; it can go with the Overall section deploy)
- **Model:** Sonnet

## Goal and visible result

On a phone (360 to 430 px wide), a long gamertag in the game-sheet lineup runs into the numbers on the right. Seen on live
2026-12-23 on `/games/3558` at 390 px: "HENRYTHEBOBJR" covers the "0" of G, and "MATTEO LEHMANN" (goalie row) covers the
SV number. After the fix, the name stops before the numbers (it is cut with "…" or wraps; choose what looks cleaner and
keeps the row height steady). The numbers, the position box, the sweater number and the arrow button stay where they
are. Wide screens look the same as now.

Screenshot of the fault: `/tmp/claude-1000/s/058630686788/scratchpad/lineup-390.png` (Read tool works on images).

## Paths

- **May edit:** `apps/web/src/components/matches/lineup/lineup-row.tsx`, and other files in
  `apps/web/src/components/matches/lineup/` only if the row layout lives there; this task file
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** everything else (in particular `apps/web/src/app/preview/`, the Overall section files, any data or
  query code)

## Checks

- **Checks:** `pnpm --filter web typecheck`; eslint and prettier on the changed files.
- **Evidence:** before and after screenshots at 360, 390 and 1440 px of a game with a long name (for example game 3558),
  from your own `next dev` on a free port (not 3000) against the live database through a read-only tunnel:
  `ssh -f -N -L 127.0.0.1:5435:127.0.0.1:5433 hotel-echo`, `DATABASE_URL` from the repo-root `.env` with host
  `127.0.0.1:5435` and `?default_transaction_read_only=on` added, kept in a mode-600 file in your scratch folder, deleted
  at the end, tunnel killed at the end. Never print the password. If the dev server cannot start, use the live public
  page for "before" and a static check of the class names for "after", and say so in the Report.
- **PC limits tonight:** `nice -n 10`, at most 8 threads, about 6 GB RAM free. Stop your dev server when done.
  Do not run `pnpm --filter web build`.

## Done when (written before the work starts)

- **Done when:** at 360 and 390 px no name overlaps a number in any lineup row (skater and goalie rows, both teams); at
  1440 px the rows look the same as before; checks pass.
- **Not done if:** a number moves or is cut; the row gets taller for short names; the page scrolls sideways.

## Stop conditions

Stop and write "Blocked" in the Log when a path outside "May edit" is needed, or anything live or irreversible comes next.

## Log

- 2026-12-23 Lead5: task written (crunch initiative, see Operator approval). Fault seen on live at 390 px. Resume: a task
  agent takes it.
- 2026-12-23 03:24 task agent: Running in worktree. Resume: install, take before screenshots, fix lineup-row.tsx.
