# Task: Roster cap summary: build mockup R3 (full strip)

- **State:** Running
- **Lane:** Web (`apps/web/src/components/contracts/`, `apps/web/src/lib/contracts/`)
- **Risk:** low (a read-only view of existing data)
- **Slug:** cap-r3 (branch `work/cap-r3`, worktree `.claude/worktrees/cap-r3`)
- **Operator approval:** 2026-11-29 ("I like r3")
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (the Lead's preview on localhost)
- **Needs a deploy:** `web` (operator's OK)

## Goal and visible result

The "Team payroll vs the cap" block on `/roster` becomes mockup R3 (canvas https://claude.ai/artifact/PXc1663APcL4p26qi2JmiU,
artboard `CapC`, file on disk `/tmp/claude-1000/-home-michal-projects-eanhl-team-website/8dba15a2-3dc9-4233-8005-8d9766956197/scratchpad/contracts-mock/project/CapC.dc.html`,
phone view in `CapPhone.dc.html`): five number tiles, the labelled share bar with tap/hover detail, and three panels
(splits by position and members vs AI; top earners; "comes off the books" with payroll and cap space left after each
coming season). All numbers come from the live approved deals through the existing helpers in
`apps/web/src/lib/contracts/cap.ts` (sums must match the payroll); contract-year slices orange; site names; AI marked;
"position not set" slice for AI skaters without a position. `/contracts` keeps its own breakdown (it may reuse
the new parts if that is simpler). Works at phone width (stacks).

## Paths

- **May edit:** `apps/web/src/components/contracts/`, `apps/web/src/lib/contracts/` (+ tests), `apps/web/src/app/roster/page.tsx`
  (placing only), `apps/web/src/app/contracts/` (only if reusing parts), this task file.
- **Must not touch:** the database, queries, everything else.

## Checks

- web typecheck; web `test:unit`; prettier; eslint on changed files against `main`. No `pnpm --filter web build`.
- Tests: every panel's sums equal the payroll; the off-the-books steps match the deals' end seasons.

## Log

- 2026-11-29 Lead3: written from the operator's pick.
- Resume: task agent starts; the Lead runs the preview.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Not done:**
- **Git state:**
