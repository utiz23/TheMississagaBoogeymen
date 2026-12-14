# Task: Partners block on the player page (line chemistry A4)

- **State:** Ready
- **Lane:** Queries + Web
- **Risk:** low-medium (new read-only numbers on a member page)
- **Slug:** player-partners (branch `work/player-partners`, worktree `.claude/worktrees/player-partners`)
- **Operator approval:** 2026-12-14 ("lets go with your pick for line chem" = A4, the Partners block)
- **Operator gate before merge:** yes (screenshots; the Lead takes them on a live-data preview)
- **Needs a deploy:** yes: `web` (operator OK)

## Goal and visible result

Read `docs/planning/2026-12-05-chemistry-brainstorm.md` first: section 1.4 (small samples), 3 (row A4) and 4. On
`/roster/[id]`, a new sheet "Partners" (rail code `PRT`, after Contribution) shows the player's top 3 member
teammates by games together in the active game title and the page's mode (skaters; this player as a skater):

- Name (PlayerLink), games together, the team record together (W-L-OTL, the form the chemistry tables use).
- **His points a game with that partner, and without him** (the without number only when both sides have 10+
  counted games; otherwise "—" and a short "too few games" note).
- One plain baseline line on top: his points a game over all his games in that title and mode.

No 0-100 score, no ranking by a rate, no model (brainstorm section 4 "Do not build"). Guests and AI skaters are never
partners. DNF games do not count (same as the other chemistry tables). A player with fewer than 10 counted games, or
no partner with 10+ games together, gets no sheet (and no rail entry).

## Paths

- **May edit:** new `packages/db/src/queries/chemistry-partners.ts` + its `__tests__` file, the queries index
  export line, new `apps/web/src/components/roster/partners-sheet.tsx` (+ test), `apps/web/src/app/roster/[id]/page.tsx`
  (the fetch with its own try/catch, the sheet and the rail entry only), this task file.
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** `chemistry.ts`, `chemistry-lines.ts`, other sheets, everything else.

## Checks

- **Checks (guide section 6):** `pnpm --filter @eanhl/db build`, the new query test (run the file explicitly), web
  typecheck + `test:unit`, prettier and eslint on changed files. No `next build`, no dev server on 3001.
- **Evidence:** for 2 real players, hand SQL (read-only on live) next to the query's numbers in the Report: games
  together, record, points a game with and without. The Lead checks them with a Verifier before merge.

## Done when (written before the work starts)

- **Done when:** the sheet shows the top 3 partners with numbers that match hand SQL for 2 players; checks green.
- **Not done if:** a guest or AI appears as a partner; a rate shows on under 10 games; another sheet changes.
- **Tolerance for the Verifier:** exact counts; rates within 0.01.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-14 Lead4: written.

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
