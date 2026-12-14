# Task: Games page club insights (grouped list)

Guide: `docs/operations/workflow-v2.md`.

- **State:** Deployed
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
- 2026-12-13 task agent: Task 3 done (component, page wired, TrendBullets removed; web test:unit 1265 pass). Rebased on main, checks pass, State = Verify. Resume: Lead does plan Task 4 (preview, screenshots) and the Verifier.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** (look D, operator pick 2026-12-14) club lines are stat tiles in a 2-column grid, Hot and Cold are two side-by-side columns; each tile and row still opens the last-10 bars. Earlier first build: `/games` shows a grouped Club / Hot / Cold list under the last-10 strip in place of the 2 trend bullets. Each line has a dot, headline, `metric · value arrow` and the season value; a click opens the last 10 games as bars against a dashed season line, with opponent names and facts. Mode `dev` shows nothing; a failed insights read is caught and logged, and the page renders without the section. `TrendBullets` and `FormMatch` are removed.
- **How it was checked (commands, numbers):** `pnpm --filter @eanhl/db build` ok; `node --test packages/db/dist/queries/__tests__/games-insights.test.js` 7 pass; `pnpm --filter web typecheck` clean; `pnpm --filter web test:unit` 1265 pass (includes `lib/games/insights.test.ts` 37 tests: every rule value at the line and just under; `components/games/club-insights.test.ts` 6 tests); prettier check clean on all changed files. No `next build`. Not run: a render of the page (Lead's preview, Task 4).
- **Tried, no gain:** a component render test with react-dom/server: the node test runner cannot load .tsx, so the draw logic is a pure view model (`insightView` in `lib/games/insights.ts`) and the test reads that.
- **Not done:** Task 4 (live preview and screenshots, the Lead's). The component's real render was not run. Notes for the Lead: (1) added `CLUB_MIN_GAMES`, `PLUS_MINUS_MIN_MOVE`, `COUNT_FORM_BELOW`, `MAX_*` constants and a 1e-9 float guard on "at least" tests; (2) the first rules commit message has a stray backslash ("hot\/cold"), not amended; (3) commit trailer uses Claude Sonnet 5.5 per the session attribution, not the plan's Opus 5.5.
- **Git state:** branch `work/games-club-insights`, worktree `.claude/worktrees/games-club-insights`, 3 commits on top of `main` (db queries, web rules, web component + page; the task file changes ride in them); not pushed.

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
- 2026-12-14 Lead4: Lead checks re-run (db 7/7, web 1265/1265, typecheck, prettier); paths all in May edit. Live preview (read-only DB): plus/minus outranked clearer moves (Stick hits +85%, Erb goals -80%) and gave 2 same-text cold lines. Lead fix: plus/minus = fallback only, max 1 plus/minus line; +2 tests (web 1267/1267). Preview lines match hand queries (Stick hits 7.4 vs 4.0, MrHomiecide 6 goals L10 vs 0.31/g, Erb 1 vs 0.50/g, Silky hits 0.7 vs 2.99, club goal share 48.3 vs 58.4, wins 4 vs 62%); 3s shows 2 lines, dev none. Waits for the operator's look OK. Resume: operator gate, then merge + `web` deploy.
- 2026-12-14 task agent: State Running again for look D (club tiles + Hot/Cold columns); built on Lead commit 9ec63c6a. Resume: run checks, rebase, Verify.
- 2026-12-14 task agent: look D done: club stat tiles (2-col, 1-col below sm), Hot/Cold side-by-side columns, details kept; `tileKey` added to the view model, +2 tests. db 7/7, typecheck clean, web test:unit 1269/1269, prettier clean. State = Verify. Resume: Lead preview of look D, operator gate.
- 2026-12-14 Lead4: look D (operator pick) re-checked (db 7/7, web 1269/1269, typecheck, prettier; paths in May edit) and previewed on live data read-only (desktop, 375 px, open panels). Operator: "yes merge and deploy it". Merged ff to main at 0824587a. Resume: `web` deploy.
- 2026-12-14 Lead4: `web` deployed on Hotel-Echo at d43257da (rollback `:rollback-he-2026-12-14-pre-club-insights`); smoke: /, /games, 3s, dev all 200; section on /games and 3s, none on dev; no insight errors. Done.
