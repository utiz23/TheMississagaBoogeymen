# Task: Games page club insights (grouped list)

Guide: `docs/operations/workflow-v2.md`.

- **State:** Running
- **Lane:** Web + Queries
- **Risk:** medium (a new live-data read on a public page; web only, no schema change)
- **Slug:** games-club-insights (branch `work/games-club-insights`, worktree `.claude/worktrees/games-club-insights`)
- **Operator approval:** 2026-12-13 (design and plan: "approved, write the plan and start the build")
- **Operator gate before merge:** yes (the operator approves the look from screenshots)
- **Needs a deploy:** yes: `web` (always the operator's OK)

## Goal and visible result

Under the last-10 strip on `/games`, a grouped list replaces the 2 small trend bullets:

- CLUB, HOT and COLD sections;
- each line has a dot, a headline, one real number with an arrow, and the season value;
- a click opens the player's or the club's last 10 games as bars against the season.

Design: `docs/superpowers/specs/2026-12-13-games-club-insights-design.md`. Plan (follow it task by task):
`docs/superpowers/plans/2026-12-13-games-club-insights.md`. Mockup: layout A in
`.superpowers/brainstorm/795640-1797218756/content/insights-layouts-v2.html`. That file is in the main checkout only
(git-ignored): read it from `/home/michal/projects/eanhl-team-website/.superpowers/...`.

## Paths

- **May edit:**
  - `packages/db/src/queries/games-insights.ts`
  - `packages/db/src/queries/__tests__/games-insights.test.ts`
  - `packages/db/src/queries/index.ts` (one export line)
  - `apps/web/src/lib/games/insights.ts`
  - `apps/web/src/lib/games/insights.test.ts`
  - `apps/web/src/components/games/club-insights.tsx`
  - `apps/web/src/components/games/club-insights.test.ts(x)`
  - `apps/web/src/app/games/page.tsx`
  - this task file
- **Shared paths needed (Lead OK required):** `packages/db/src/queries/index.ts`. Lead OK 2026-12-13 (one added export line only).
- **Must not touch:** everything else.

## Checks

- **Checks (guide section 6):**
  - `pnpm --filter @eanhl/db build`;
  - the db test file, run explicitly: `node --test packages/db/dist/queries/__tests__/games-insights.test.js`;
  - `pnpm --filter web typecheck`;
  - `pnpm --filter web test:unit`;
  - prettier on the changed files.
  - No `next build`.
- **Evidence:** the test output. The Lead does the live preview and screenshots (plan Task 4).

## Done when (written before the work starts)

- **Done when:**
  - plan Tasks 1–3 are done, each with its tests;
  - every rule value in the plan's Global Constraints is a named constant and is covered by a test;
  - all checks pass;
  - `TrendBullets` is removed;
  - the page still renders when the insights read throws.
- **Not done if:**
  - any threshold differs from the spec;
  - a guest or an AI goalie can get a line;
  - the result or opponent filter changes the insights;
  - a path outside "May edit" changed.
- **Tolerance for the Verifier:** the rules are checked against the plan's test cases exactly. On live data, the lines must match a hand query of the same rule (the Lead's preview).

## Stop conditions

Stop and write "Blocked" in the Log when:

- a path outside "May edit" is needed;
- the "done when" rule is unclear;
- an operator decision is needed;
- a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-13 Lead4: task written from the approved spec and plan; State Ready. Resume: plan Task 1.
- 2026-12-13 task agent: started; worktree + branch work/games-club-insights made from main. Resume: plan Task 1.
- 2026-12-13 task agent: Task 1 done (queries + 7 tests pass). Resume: plan Task 2.
- 2026-12-13 task agent: Task 2 done (rules + 37 tests pass, typecheck clean). Resume: plan Task 3.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:**

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
