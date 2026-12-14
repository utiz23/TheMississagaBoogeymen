# Task: Club insights move to a left rail on /games (like the player page)

- **State:** Ready
- **Lane:** Web
- **Risk:** low (layout only; no rule, query or number changes)
- **Slug:** games-insights-rail (branch `work/games-insights-rail`, worktree `.claude/worktrees/games-insights-rail`)
- **Operator approval:** 2026-12-14 (mockup option F, `insights-rail.html`: "lets keep things consistent and do the left rail")
- **Operator gate before merge:** yes (screenshots: the Lead takes them on a live-data preview)
- **Needs a deploy:** yes: `web` (the operator's OK)

## Why

The top of /games is getting too full (toolbar, last-10 strip, then the club insights panel). The operator wants the
insights at the side, the same way the player page shows its case-file rail.

## Goal and visible result

1. **Wide screens (1680 px and up):** the club insights sit in a rail in the empty margin LEFT of the page column,
   like `PlayerRail` (`apps/web/src/components/roster/player-rail.tsx` + `player-rail.css`): absolutely positioned
   outside the column (`right: calc(100% + 24px)`), so the game list keeps its full width (3 cards a row on xl);
   sticky under the nav (`top: 88px`); thin left border; kicker "Club insights" in the rail's type style. Width:
   about 168–190 px (the margin at 1680 px is 200 px + the 16 px gutter). The panel does not show at the top.
   - Content, look D made narrow: the club tiles stack (one column); each tile = label, big value with arrow, and
     a short sub-line ("season 58.4%", without the first sentence). Hot, then Cold, as groups; each row = the
     headline sentence, then a short metric line ("**6** G · season 0.3/g" style: value, short unit, season).
   - A click on a tile or row still opens the last-10 bars (`<details>`, no client JS), inside the rail.
2. **Below 1680 px (laptops, tablets, phones):** no rail. The insights fold into ONE closed bar where the panel is
   today (under the last-10 strip): "CLUB INSIGHTS" + small chips: the first club line's short label, value and
   arrow (e.g. "Goal share 48.3% ↓", in its tone colour), then "N hot" and "N cold" (leave out a zero count) + ▾.
   A tap opens the full look D panel as it is today (`<details>`, closed by default).
3. Nothing renders when there are no lines (as today). Modes with no insights (dev) stay as today.
4. Only ONE copy of the insights is visible at any width (CSS media query hides the other; the same
   `Insights` data feeds both). Keep `aria-label`s so a screen reader does not read the insights twice:
   the hidden copy is `display: none` (it is then not read).

Mockup (real lines): `.superpowers/brainstorm/1148485-1797245913/content/insights-rail.html`, option F + the
"Phone" frame of option E (the folded bar is the same in both).

## Paths

- **May edit:** `apps/web/src/components/games/club-insights.tsx`, `apps/web/src/components/games/club-insights.test.tsx`,
  new `apps/web/src/components/games/club-insights-rail.css` (or Tailwind only, your call),
  `apps/web/src/app/games/page.tsx` (the wrapper becomes `relative`, the rail and the fold placement only),
  `apps/web/src/lib/games/insights.ts` ONLY to add a pure helper for the short chip / short metric text (with tests in
  `apps/web/src/lib/games/insights.test.ts`), this task file.
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** the rules and thresholds in `insights.ts`, the queries, `player-rail.*` (copy its pattern; do not
  import its CSS classes), everything else.

## Checks

- **Checks (guide section 6):** `pnpm --filter web typecheck`, `pnpm --filter web test:unit`, `prettier --check` on
  changed files, `eslint` on changed files. Do NOT run `next build` (rule).
- **Evidence:** unit tests for the chip text (club line first, zero counts left out) and the short metric text; a
  render test that both the rail and the fold exist in the markup with the media-query classes. The Lead takes the
  screenshots at 1720 px, 1440 px and 390 px (fold closed and open) on a live-data preview.

## Done when (written before the work starts)

- **Done when:** at 1680 px+ the insights show only in the left rail and the game list has its full width; below
  1680 px only the closed bar shows and it opens the full panel; every line still opens its bars; checks green.
- **Not done if:** the game list gets narrower at any width; two copies are visible or read at once; any insight
  number or rule changes.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-14 Lead4: written from the operator's pick (option F).

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:** branch, last commit, rebased on `main` at <hash>, checks pass/fail

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:** pass | fail | pass with notes
