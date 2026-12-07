# Task: Card money tag without the "pretend" tooltip; site names in the all-player-scores table

- **State:** Ready
- **Lane:** Web
- **Risk:** low
- **Slug:** card-tag-score-names (branch `work/card-tag-score-names`, worktree `.claude/worktrees/card-tag-score-names`)
- **Operator approval:** 2026-12-06 ("Q1 remove, Q2 site names")
- **Operator gate before merge:** no (the Lead looks at the screenshots)
- **Needs a deploy:** yes: `web` (always the operator's OK)
- **Helper model:** Sonnet

## Goal and visible result

1. The player card's money tag (`apps/web/src/components/cards/card-front.tsx`, the `<span title="Pretend contract, set by the GM">`) has no "pretend" tooltip. The tag itself stays. Same reason as the hero band (`44926a2c`, operator 12-06: "axe Pretend · set by the GM bloated info").
2. The "All player scores" table on the game page (`apps/web/src/components/matches/all-player-scores.tsx`) shows the same name as the star cards (the site name: on game 250 "Z Wang", not "MrHomiecide"). Players with no site name keep the name they show now. The opponent's players are unchanged.

## Paths

- **May edit:** `apps/web/src/components/cards/card-front.tsx`, `apps/web/src/components/matches/all-player-scores.tsx`, `apps/web/src/components/matches/three-stars.tsx`, `apps/web/src/lib/match-recap.ts`, `apps/web/src/lib/match-recap.test.ts`, `apps/web/src/app/games/[id]/page.tsx`, `apps/web/src/lib/contracts/format.ts`, `apps/web/src/lib/contracts/format.test.ts`, this task file
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** everything else (no `packages/db` change: use the name the star cards already get)

## Checks

- **Checks (guide section 6):** `pnpm format:check` on the changed files; `pnpm --filter web typecheck`; `pnpm --filter web test:unit`
- **Evidence:** screenshots from the dev server (live database, read-only tunnel, `docs/operations` / memory "Dev server preview DB"): a player page card with a contract (hover shows no "pretend" text), and game 250 with "All player scores" open at 390 and 1440 wide. Do not run `pnpm --filter web build` while a dev server uses the checkout.

## Done when (written before the work starts)

- **Done when:** no "Pretend contract" text in a `title` on the card front; on game 250 and one recent NHL 27 game the scores table shows, for every member row, the same name as the star cards; non-members and the opponent show as before; checks green.
- **Not done if:** the money tag disappears or moves; a name in the table differs from the star card for the same player.
- **Tolerance for the Verifier:** none (no number claimed)

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-06 Lead4: task written from the operator's Q1/Q2 answers. Resume: create the worktree, make both changes, checks, screenshots, Report, state Verify.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:** branch, last commit, rebased on `main` at <hash>, checks pass/fail
