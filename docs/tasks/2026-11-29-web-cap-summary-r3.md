# Task: Roster cap summary: build mockup R3 (full strip)

- **State:** Deployed 2026-11-29 (`web` at `70491aea`; rollback `:rollback-he-2026-11-29-pre-r3-b-iq`)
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
- 2026-11-29 task agent: built, checks green, committed. Resume: the Lead runs the preview on localhost, then merges.
- 2026-11-29 Lead3: operator "deploy all three". R3 merged; contracts-b rebased; interview-quality rebased on it
  (conflict in interview-asker: kept both checks); rules 2026-11-29.1; web 951, discord 1066, db 256+287 pass (3 db
  files need a DATABASE_URL, same on main). Merged ff `70491aea`; web, press, news rebuilt. Live sheet 3480 has
  contract lines; Barlow in 11 of 11 threads.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** `/roster` shows mockup R3 in place of the old cap block: five tiles (payroll with
  used bar, cap space with "N more minimum deals", next season, biggest deal, best value), the labelled share bar
  (hover, tap or keyboard focus shows the detail line; contract years orange; AI marked "AI G" / "AI RD" / "AI skater"),
  and three panels (Forwards/Defence/Goalies/"Position not set" and Members vs AI; top 5 earners + "Other N deals";
  "Comes off the books": Now and after each of the next 4 seasons with payroll and cap space left). Phone: tiles 2-wide
  (payroll full width), panels stack. `/contracts` is unchanged (still uses CapBlock + CapBreakdownSection). If the
  summary read fails, /roster falls back to the old CapBlock. Only visible text change on /contracts: the
  "Position unknown" label now reads "Position not set".
- **How it was checked (commands, numbers):** `pnpm --filter web typecheck` clean; `pnpm --filter web test:unit` 933 pass,
  0 fail (cap.test.ts: 19 tests, 10 new: shares, by-position, members+AI, top earners+other, share bar all sum to the
  payroll; steps match the deals' end seasons and the breakdown's comingOff; AI marks; contract-year count; best value;
  over-the-cap; no private text); prettier clean on changed files (`pnpm format:check` lists 8+ old docs files only);
  eslint clean on the 6 changed/new files. No screenshot: no dev server run here (the Lead runs the preview).
- **Not done:** no visual check of the page in a browser; mockup's label for the "Room for" tile says "minimum deals"
  ($850K each) not "entry-level", because entry-level hits can be up to $1M. Segment text threshold is 5% of payroll.
- **Git state:** branch `work/cap-r3`, worktree `.claude/worktrees/cap-r3`, 2 code commits on `main` 756d9ab3 (rebased, no
  conflict); report commit follows. Not pushed.
