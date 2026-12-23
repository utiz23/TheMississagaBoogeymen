# Task: Overall section, part 2: the section on the player page

- **State:** Running
- **Lane:** Web (`apps/web/src/lib/overall/`, `apps/web/src/components/roster/overall/`, the player page)
- **Risk:** medium (a new section on a public page; read-only, no database change)
- **Slug:** overall-section (branch `work/overall-section`, worktree `.claude/worktrees/overall-section`)
- **Operator approval:** 2026-12-21 (section design and plan approved; "Part 2 after Part 1 is live"). Part 1 is live
  since 2026-12-23 03:19
- **Operator gate before merge:** no. The `web` deploy is a separate operator OK, after he looks at the preview
- **Needs a deploy:** yes, later, by the Lead: `web` only (the operator's OK)
- **Model:** Opus

## Goal and visible result

A new "Overall" section on the player page (`/roster/[id]`), for skaters, directly before Club Stats, with the tabs
Overview, Breakdown, Positions, Form, Compare and Team. It only reads the stored profiles (`skill_profiles`, filled by the
worker since 12-23). Nobody sees it before the `web` deploy.

Build Tasks 4 and 5 of the [section plan](../superpowers/plans/2026-12-21-overall-player-section.md), with its Global
Constraints and Review Focus (case 4 is yours). Design:
[spec](../superpowers/specs/2026-12-21-overall-player-section-design.md). Task 5 Step 4 (the preview) is the Lead's.

**The look:** screenshots of the approved mock-up (v10) are in
`/tmp/claude-1000/s/058630686788/scratchpad/overall-mockup/` (16 PNG files: `desk-*` at 1440 px, `phone-*` at 390 px;
`*-open` = with two drop-downs open). Read them with the Read tool. Match them. Do not open `_local/`. The mock-up's
numbers are from 12-21 and its notes line at the top ("Mockup: ...") is not part of the section.

Live state to know: `skill_profiles` on live has nhl26 version 1 (9 profiles) and nhl27 version 2 (8 profiles, one of them
fafafooey99 with 8 games and no Overall). Read-only queries on live are fine
(`ssh hotel-echo 'docker exec eanhl-team-website-db-1 psql -U eanhl -d eanhl -c "SELECT ..."'`). Never write.

## Paths

- **May edit:** `apps/web/src/lib/overall/section-model.ts` (new), `apps/web/src/lib/overall/section-model.test.ts` (new),
  `apps/web/src/components/roster/overall/*` (new: the files plan Task 5 names), `apps/web/src/app/roster/[id]/page.tsx`
  (load, rail entry, sheet), this task file
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** everything else. In particular `packages/db/` (the queries and the recipe are done and live),
  `apps/web/src/app/preview/` (not ours), other pages and other roster components

## Checks

- **Checks (guide section 6):** `pnpm --filter @eanhl/db build`; `pnpm --filter web typecheck`;
  `cd apps/web && node --test "src/**/*.test.ts"` (or the runner the web tests already use); eslint on the new and changed
  files only (repo lint is red for old reasons); prettier on the changed files. Do not run `pnpm --filter web build` while
  a dev server is up (shared `.next`).
- **PC limits tonight:** run every build and test with `nice -n 10` and at most 8 threads; about 6 GB RAM is free.
- **Evidence:** test names and output; typecheck output; a list of the states you built (under 20 games, under 40 games,
  no Compare, guest page).

## Done when (written before the work starts)

- **Done when:** every test named in plan Task 4 exists and passes (Review Focus case 4 included); the section renders
  every tab and state that plan Task 5 lists; typecheck, the web tests, eslint on the new files and prettier pass.
  Reason: the page must show only stored numbers, and every drop-down must add up to the number it explains.
- **Not done if:** the page computes a skill number on read; a guest appears in Compare or Team; a failed profile load
  breaks the player page (it must only hide the section); a drop-down total differs from its shown number; the page
  shows `NaN`, `Infinity` or an empty box where "–" belongs.
- **Tolerance for the Lead's preview:** every drop-down total equals its number exactly (whole numbers); the section
  matches the mock-up's layout at 1440 px and 390 px (the Lead and the operator judge by eye).

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an
operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-23 Lead5: task written from plan Part 2 (operator approval 12-21; Part 1 live 03:19). Mock-up screenshots taken
  with Playwright from v10. No other branch changes the player page. Resume: a task agent takes it.
- 2026-12-23 task agent: started. Worktree and branch from main 7d435b75. Resume: plan Task 4 (tests first).
