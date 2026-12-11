# Task: Pregame lineup card as a rink lineup (reuse the shelved option C)

- **State:** Ready
- **Lane:** Web
- **Risk:** low-medium (the internal card page only; `/roster` does not change)
- **Slug:** pregame-rink (branch `work/pregame-rink`, worktree `.claude/worktrees/pregame-rink`)
- **Operator approval:** 2026-12-11 ("maybe refernce the recent rejected roster depth chart rink lineup layout")
- **Operator gate before merge:** yes (a rendered sample card)
- **Needs a deploy:** yes, `web` (operator's OK); the front office does not change

## Goal and visible result

The "who's ready" lineup card (Bunk's reply when 5 are in) shows the players **on a rink by position** instead of a
grid of cards: 3 forwards (LW, C, RW), 2 D (LD, RD) and the goalie, in the look of the shelved depth chart option C
(rink drawing, full cards, dark/red). The code is in git: `apps/web/src/components/roster/depth-options/option-c.tsx`
and `option-parts.tsx`, `depth-options.css` at commit `5f39fa93` (`git show 5f39fa93:<path>`). Reuse it; do not
restore the preview routes or touch `/roster`.

## Rules

- **Placement:** each player who is in gets one slot, main position first, then the best open slot (the P3 rule on
  `/roster`: `apps/web/src/lib/depth-chart-build.ts`). Never the same player twice.
- **Goalie:** pregame we do not know who plays goal. The G slot shows an "AI / puck drop" placeholder card (no AI
  goalie name), unless a player who is in has goalie as main position; then the Lead's default is still the placeholder
  (the team decides at puck drop). Say what you did.
- **4 in:** the empty skater slot is a dashed "open" slot.
- **6+ in:** the 5 skaters by the rule; the rest on a short bench strip under the rink.
- Same page and selector the front office already screenshots (`/internal/discord/pregame`, `#discord-pregame`,
  `renderPregame` in `apps/discord/src/render.ts`), same URL parameters. Picture size about the same as today
  (Discord shows it well on a phone).

## Scope and paths

- **May edit:** `apps/web/src/app/internal/discord/pregame/**`, `apps/web/src/lib/discord/pregame.ts` (+ test), new
  files under `apps/web/src/components/discord/pregame/**`, this task file.
- **Do not:** edit `/roster`, `depth-chart.tsx`, the post-game lineup page, `apps/discord/**`, or the live DB.

## Checks

- Unit tests for the placement (5 in, 4 in, 6 in, two players with the same main position, a goalie-main player).
- Web typecheck, `pnpm --filter web test:unit`, prettier. No `pnpm --filter web build` if a dev server is running.
- Render a sample: run a local `next dev` against the live DB **read-only** (memory: SSH tunnel with
  `?default_transaction_read_only=on`) and screenshot `#discord-pregame` for players 3,2,1,8,5 (and 4 in: 3,2,1,8).
  Save PNGs in the scratchpad and give the paths.

## Done when

Tests pass, the two sample PNGs look right, the Report lists what changed. The operator sees the sample before merge.

## Log

- 2026-12-11 Lead4: written (Ready). The 16:30 go-live uses today's grid card; this replaces it after the operator's OK.
