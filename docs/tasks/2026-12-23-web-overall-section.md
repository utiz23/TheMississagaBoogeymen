# Task: Overall section, part 2: the section on the player page

- **State:** Deployed 2026-12-23 14:27 (`web`)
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
- 2026-12-23 03:33 task agent: Task 4 and Task 5 Steps 1-3 built and committed. Rebased on `main`. State Verify.
  Resume: the Lead runs plan Task 5 Step 4 (preview), then the checks and the merge.
- 2026-12-23 03:41 Lead5: 16 paths, all in "May edit" (`arrow.tsx` and `position-meta.tsx` are under `components/roster/overall/*`). Checks re-run: db build, web typecheck, section-model 18/18, web unit 1341/1341, prettier, eslint on the new files: pass. Task 5 Step 4 preview: `next dev` on this branch against live through the read-only tunnel (`default_transaction_read_only=on`), Playwright 1440 and 390 px, every tab with every drop-down open, for silkyjoker85 (162 games), MrHomiecide (36 games: Form box "36 counted games. Recent form starts at 40.") and fafafooey99 (8 games: one box "8 counted games. The Overall starts at 20."). 0 page errors, no NaN/undefined/Infinity text, no sideways scroll. Drop-down sums checked by eye on Silky: Offence 7.9+1.7+3.1+1.5 = +14 → 84; Defence +4 → 74; Possession +18 → 88; Overall 5.1+1.5+5.4 = +12 → 82. "3RD · SHARED" for both Joey (83.03) and Silky (81.99) is the stored rank (recipe v1 splits a rank only when it is sure), as the design wants. Note: the agent ran as Sonnet; its commits carry the Opus line. Merged --ff-only. Resume: the operator looks at the screenshots, then his OK for `web`.
- 2026-12-23 14:27 Lead5: operator "yes" + "All 3, editor in log". No game in progress (last 12-22 21:05). HE `git pull` to `fdd2f01b`; `web` tagged `:rollback-he-2026-12-23-pre-overall`, built, `up -d --no-deps`; 0 restarts. Live check (Playwright, boogeymen.app): silkyjoker85 1440/390: 6 tabs, no NaN, "How it works" link; fafafooey99: under-20 box; /games/3558 and /overall: 200, no sideways scroll, 0 page errors.

## Report

### Built

- `apps/web/src/lib/overall/section-model.ts`: the display rules. No skill number is worked out on the page. The
  functions of the plan, plus small ones for what the page shows (number formats, bar lengths, dates, drop-down totals).
- `apps/web/src/components/roster/overall/`: the files of plan Task 5, plus `arrow.tsx` and `position-meta.tsx`.
- `apps/web/src/app/roster/[id]/page.tsx`: loads `getTitleProfiles` for skaters only, inside `try/catch`; rail entry
  `OVR` and the sheet, both directly before Club Stats.

### Tests and checks

- `section-model.test.ts`: 18 of 18 pass. It failed first (module missing). Tests: labels; defaultCompareTarget;
  defaultCompareTarget edge cases (Review Focus 4); rankedProfiles; leader; leadCount; formChange; arrowOf;
  trianglePoints; rankLabel; formatStat; signedPoints and totalLine; comparePointRows; partShare; breakdownShares;
  teamBarShare; dateRange; formNotice.
- All web unit tests: 1341 of 1341 pass.
- `pnpm --filter @eanhl/db build`, `pnpm --filter web typecheck`: pass.
- eslint: the new files are clean. `page.tsx` has 2 errors that `main` also has (the two `selectedRole ===` lines of the
  Zone Map block). Not changed.
- prettier on the changed files: pass.

### Screen check without a dev server

I bundled the section with esbuild into a static page in the session scratchpad
(`/tmp/claude-1000/s/058630686788/scratchpad/ovr-harness/`, screenshots in `shots/`). Data: the 8 live nhl27 profiles
(read-only query). Browser: Chromium at 1440 px and 390 px. Every player, every tab, every drop-down open:

- no page errors, no `NaN` / `Infinity` / `undefined` / `null` text, nothing wider than the section;
- every drop-down total equals its number (Overall, parts, Breakdown boxes, both sides of Compare).

This is not the real player page. The Lead's preview must still check the page, the rail, the fonts and Next.js itself.
I did not run `next dev` or `next build`.

### States seen

- Under 20 games (fafafooey99, 8 games): one box, no tabs.
- Under 40 games (MrHomiecide, 36): Form shows its one line. Positions under 10 games show "needs 10 games".
- No profile row for the player: no section (the page then has no rail entry).
- No Compare (unranked or only ranked player): covered by the test only. No live player has a section with tabs and no
  Overall.
- Guest page: guests have no player page. Compare and Team list only the stored profiles, which the worker writes for
  members only. Names in Team use `PlayerLink`.
- Failed profile load: the page catches it and hides the section. Read in the code only; not forced.
- Goalie view: the profiles are not loaded.

### Differences from the mock-up (for the Lead and the operator)

- The `phone-*` mock-up pictures are 1344 px wide, so they do not show a phone layout. The phone layout follows the
  plan's rules (under 640 px).
- The mock-up's Form tab has a player picker. It is not in the spec. Not built.
- A part drop-down on Overview opens under its own row, in the right column.
- Position colours are the site tokens (a darker red for Centre than in the mock-up).
- Compare shows "1ST · SHARED" (the mock-up shows "1ST"). Team shows the arrows (spec).
- The Breakdown note says "EA's ratings: average per game" (spec). The Overall note says "the positions played".
- Compare stat bars show the place in the team's range; the longer bar is the better value.
- The footer "How it works" link is not shown (that page does not exist yet).

### Not done

- Plan Task 5 Step 4 (preview): the Lead's.
- A Form change of just over 8% can read "▼ 8%" while the note says "steady = within 8%". Rounding only. Left as is.
