# Task: Partners block on the player page (line chemistry A4)

- **State:** Merged 2026-12-14; `web` deploy (operator OK)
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
- 2026-12-14 task agent: branch `work/player-partners`. Query `chemistry-partners.ts`, sheet `partners-sheet.tsx`, PRT rail entry done. Live read-only comparison done (Report). State = Verify.
- 2026-12-14 Lead4: Verifier PASS (independent SQL, 6s, Stick Menace + Ordinary_Samich, counts exact, rates within 0.01). Screenshots sent. Accepted: partners-model.ts outside May edit (test runner needs .ts); goalie games in neither side; W-L-OTL. Rebased, query tests 11, web 1284, merged ff.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** `/roster/[id]` (skater view) gets a "Partners" sheet (rail code PRT, after Contribution): a baseline line (points a game over all his counted skater games), then 3 cards for the member teammates with the most games together: name (PlayerLink), games together, team record W-L-OTL, his points a game with, and without (a dash and "too few games" under 10 games without). Title = the newest EA title of the player (same as Club Stats); mode = the page's mode (no mode = all modes of the title, as the other chemistry queries). No sheet and no rail entry under 10 counted games, no partner with 10+ games together, a goalie view, or a failed query (own try/catch, hides only the sheet).
  Query rules: DNF games out of everything; partner = `MEMBER_CONDITION` and `ai_goalie_side is null` and a skater row in the game; "without" = his counted games where the partner has no row at all; a game where the partner played goal is in neither side (6 and 3 such games for the two players below). No score, no rank by a rate. All columns alias-qualified (pinned by the SQL test).
- **How it was checked (commands, numbers):** `pnpm --filter @eanhl/db build`; `node --test packages/db/dist/queries/__tests__/chemistry-partners.test.js` 11/11; `pnpm --filter web typecheck` ok; `pnpm --filter web test:unit` 1273/1273 (4 new in `partners-model.test.ts`); prettier clean on all changed files; eslint clean on new files (page.tsx keeps its 2 old `no-unnecessary-condition` errors in the shot-map block, same on main). No `next build`, no dev server.
  Live, read-only (NHL 27 = title 7, 6s, counted = WIN/LOSS/OTL). Query SQL (rendered with its parameters) vs a separately written hand SQL (one pass over `matches`, partner presence by left join; file `scratchpad/hand.sql`). All numbers equal:
  - Stick Menace (id 3), 158 games, 355 points (2.25 a game). Partners: HenryTheBobJr 136 GP, 86-43-7, 318 P with (2.34), 22 GP / 37 P without (1.68); silkyjoker85 134 GP, 83-44-7, 297 P (2.22), 18 GP / 43 P without (2.39); Ordinary_Samich 106 GP, 71-32-3, 234 P (2.21), 49 GP / 113 P without (2.31).
  - Ordinary_Samich (id 8), 114 games, 157 points (1.38 a game). Partners: Stick Menace 106 GP, 71-32-3, 150 P (1.42), 8 GP / 7 P without (dash, under 10); HenryTheBobJr 97 GP, 65-30-2, 139 P (1.43), 17 GP / 18 P without (1.06); silkyjoker85 96 GP, 64-30-2, 141 P (1.47), 15 GP / 14 P without (0.93).
  - Guests: Stick Menace has 62 different co-skaters in that title and mode; the query (min 1 game) returns only the 6 members (HenryTheBobJr, silkyjoker85, Ordinary_Samich, camrazz, JoeyFlopfish, MrHomiecide). No AI goalie or guest appears.
- **Tried, no gain:** none.
- **Not done:** no screenshots (the Lead takes them on a live-data preview). The sheet was not rendered in a browser by me. Record shows W-L-OTL (the task text); the chemistry tables show W-L with OTL as a loss, so the two differ in form only. Goalie view (`role=goalie`) shows no sheet: my choice, not in the task text.
- **Git state:** branch `work/player-partners`, rebased on `main` (see commit), checks pass. One extra file beyond the "May edit" list: `apps/web/src/components/roster/partners-model.ts` (pure text rules, so `node --test` can run them; `.tsx` files cannot be imported by the test runner here). Lead: accept or ask me to fold it into the sheet.

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:** pass | fail | pass with notes
