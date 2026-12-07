# Task: Card money tag without the "pretend" tooltip; site names in the all-player-scores table

- **State:** Deployed 2026-12-07 00:00 (`web` at `1dd965b9`; rollback `web:rollback-he-2026-12-06-pre-card-tag`)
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
- 2026-12-06 task agent: both changes made, checks green, screenshots taken, rebased on 9a86f6aa. State Verify.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** (1) The money tag on the player card has no `title` tooltip any more; the tag, its look and its place are the same. (2) The "All player scores" table shows the star-card name for every row: the site name for a member, else the gamertag; opponent rows are unchanged. Game 250: "Z Wang" (was MrHomiecide). The aria-label of the score button uses the same name. How: `scoreRowNames` (new, `match-recap.ts`) builds a `performerKey` -> name map in `games/[id]/page.tsx` with the star cards' own `starDisplayName` and the roster rows already loaded; it goes through `three-stars.tsx` to `all-player-scores.tsx`. No `packages/db` change, no new query. PRETEND_TAG / PRETEND_LINE left as they are.
- **How it was checked (commands, numbers):** `prettier --check` on the 6 changed web files: clean. `pnpm --filter web typecheck`: clean. `pnpm --filter web test:unit`: 1208 pass, 0 fail (one new test for `scoreRowNames`). All re-run after the rebase. Dev server on the live DB through a read-only tunnel (port 3005, `default_transaction_read_only=on`), Chromium by script. Game 250 and game 3489 (NHL 27), at 390 and 1440 wide, table open: the names read from the page for the table rows equal the star card names (250: Z Wang, Silky, shadowassault20; 3489: Matteo Lehmann, Stick Menace, Erb); other members show site names (Jonas Wagner, Erb, Stick Menace), guests/opponents show gamertags (XZ4RKY, RAIDERS G7, FrankBomb11 ...). /roster/2 (Silky, $13.4M tag visible): 0 elements with a "Pretend" title, at 390 and 1440. Screenshots in `/tmp/claude-1000/s/845339393491/scratchpad/shots/`: g250-390.png, g250-1440.png, g3489-390.png, g3489-1440.png, player2-390.png, player2-1440.png. Dev server and tunnel stopped; URL file deleted. No DB write; no `web build`.
- **Tried, no gain:** Playwright MCP could not start (no Chrome at /opt/google/chrome; the fix needs sudo), so I used playwright-core with the cached Chromium instead.
- **Not done:** Nothing from the task. Note: the section screenshots show the sticky site header over the podium (a screenshot artefact of element capture, not a page bug).
- **Git state:** branch `work/card-tag-score-names`, rebased on `main` at 9a86f6aa; checks pass. Code commit af707fc6; the report is in the next commit.
- 2026-12-06 23:53 Lead4: merge checks: paths all in May edit; rebased on main; prettier clean, web typecheck clean, web test:unit 1208/1208; screenshots g250/g3489/player2 at 390 and 1440 looked at (table names = star card names, guests and opponents keep gamertags, no pretend title). Merged ff `43b99d47`.
- 2026-12-07 00:00 Lead4: operator "deploy web" → HE pulled `1dd965b9`, rollback tag `web:rollback-he-2026-12-06-pre-card-tag`, web rebuilt (`--no-deps`), ready in 838 ms; smoke 200 on /, /games/250, /roster, /stats, /api/v1, /roster/2 (307 → /roster/silkyjoker85, 200); live Playwright: table names = star names on games 250 and 3489 at 390/1440, 0 "Pretend" titles on /roster/2. Done.
