# Task: "How the Overall works" page

- **State:** Running
- **Lane:** Web (a new page; one link in the Overall section)
- **Risk:** low (a static text page; no database change)
- **Slug:** overall-how-it-works (branch `work/overall-how-it-works`, worktree `.claude/worktrees/overall-how-it-works`)
- **Operator approval:** 2026-12-19, design point 5 ("A 'How it works' page", linked from the Overall), in
  [the Overall design](../superpowers/specs/2026-12-19-overall-and-game-score-design.md). Started 2026-12-23 by the Lead
  during the crunch night (operator via the engine Lead: "take initiative ... worst case scenario is I say no")
- **Operator gate before merge:** yes: **the operator reads the text before it goes live** (design point 5). The Lead
  shows him the text; the branch is merged only after his OK
- **Needs a deploy:** yes, later: `web` (the operator's OK)
- **Model:** Opus

## Goal and visible result

A page at `/overall` that explains the Overall in plain words, and the "How it works" link in the footer of the Overall
section on the player page, which points to it (the section hides the link until this page exists).

The page answers, in this order, as design point 5 lists them: what 70 means; what is in each part (Offence, Defence,
Possession) and the weights; why hits and plus-minus are left out; why 20 games; what a shared rank means; what the arrow
means; what Form means (40 games, last 20, steady within 8%); that the mix for each position is fixed and the top 4 stayed
the same under all eight mixes tried on 2026-12-21; that centre is harder (design line 81); that EA does not explain its own
ratings (section design line 214); and that the number is for comparing teammates, not for comparing with other sites.

Every number on the page comes from the code, not from memory: `packages/db/src/skill/recipe.ts` (`RECIPE_V1`: weights,
minimum games, the 70 anchor, shared-rank rule) and the two designs. Read them; quote values exactly. If the code and a design
disagree, the code wins; write the difference in the Log.

## Rules for the text

- Plain English, short active sentences, one term for one thing (the operator's style: ASD-STE100 / plain language).
- No summary sentences, no hype, no "AI" tone (operator: "too noisy", "too AI"). Headings are the questions.
- No player names and no live numbers (the page must stay true as numbers change). One worked example with invented round
  numbers is fine (for example a part at 84 = "70 average +14").
- Look: the site's dark style (see `apps/web/src/app/legal/*/page.tsx` for a plain text page and the site's type scale).
  Server Component, no client code. Add `metadata` (title "How the Overall works").

## Paths

- **May edit:** `apps/web/src/app/overall/page.tsx` (new), other new files under `apps/web/src/app/overall/`,
  `apps/web/src/components/roster/overall/overall-section.tsx` (the footer link only), this task file
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** everything else (`packages/db/`, other pages, `apps/web/src/app/preview/`)

## Checks

- `pnpm --filter web typecheck`; web unit tests (`cd apps/web && node --test "src/**/*.test.ts"`); eslint and prettier on the
  changed files. Do not run `pnpm --filter web build`.
- PC limits tonight: `nice -n 10`, at most 8 threads; about 6 GB RAM free.
- **Evidence:** the full page text in the Report (so the operator can read it there), and a table: each number on the page →
  the code line it comes from.

## Done when (written before the work starts)

- **Done when:** the page answers every point in "Goal" above; every number matches `RECIPE_V1` or the design as the evidence
  table shows; the footer link points to `/overall`; checks pass.
- **Not done if:** a number on the page differs from the code; the page names a player or shows a live number; the text
  claims something the bots or the site do not do.

## Stop conditions

Stop and write "Blocked" in the Log when a path outside "May edit" is needed, the code and the designs disagree in a way that
changes the meaning, or anything live or irreversible comes next.

## Log

- 2026-12-23 Lead5: task written from design point 5 (operator 2026-12-19). The section's footer link is hidden until this
  page exists. Resume: a task agent takes it.
- 2026-12-23 task agent: State Running. Worktree `.claude/worktrees/overall-how-it-works`, branch
  `work/overall-how-it-works` from `e372a264`. Resume: read recipe.ts and the two designs, then write the page.
