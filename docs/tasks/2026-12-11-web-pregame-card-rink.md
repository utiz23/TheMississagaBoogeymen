# Task: Pregame lineup card as a rink lineup (reuse the shelved option C)

- **State:** Merged (12-11, Lead; operator OK on the sample; web 1222/1222, typecheck, prettier re-run)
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
- 2026-12-11 task agent: branch `work/pregame-rink` + worktree made from main a629133d.
- 2026-12-11 task agent: `placePregameRink` / `buildPregameLineup` in `lib/discord/pregame.ts` (P3 rule for 5 skater slots; 12 + 2 unit tests).
- 2026-12-11 task agent: rink card `components/discord/pregame/pregame-rink.{tsx,css}` (option C look, 176px compact cards, G placeholder, name-chip bench); page uses it.
- 2026-12-11 Lead scope add: JSON route `internal/discord/pregame/lineup/route.ts` (same placement, same token); `pregame/load.ts` is the one loader for page and route.
- 2026-12-11 task agent: local `next dev` on live DB read-only (SSH tunnel, `default_transaction_read_only=on`), screenshots taken; server and tunnel stopped.
- 2026-12-11 task agent: checks green (tsc, test:unit 1222/1222, prettier). State = Verify.

## Report

**What changed**

- `apps/web/src/lib/discord/pregame.ts` (+ test): `placePregameRink`, `buildPregameLineup`, `pregameLineupJson`. Removed `pregameColumns` (grid gone).
- New `apps/web/src/components/discord/pregame/pregame-rink.tsx` + `.css`: rink card, same `#discord-pregame` selector.
- `apps/web/src/app/internal/discord/pregame/page.tsx` (rink), new `load.ts` (one loader, read-only), new `lineup/route.ts` (JSON).
- `/roster`, `depth-chart.tsx`, post-game lineup, `apps/discord`, DB: not touched.

**Decisions to confirm**

- Cards are the 176px compact cards, not the full 264px cards: 3 full cards across and 3 rows are about 1300px tall, more than the 1000x1100 viewport the front office renders in (it would clip). The picture is 648x958 (5 in) and 648x1030 (8 in, with bench); today's grid is about 560x540. Taller, same width class.
- G slot is always the "AI / PUCK DROP" placeholder. A goalie-main player who is in is never put in G: he takes a skater slot only if he has 3+ games there, else he goes to the bench strip.
- Bench = name chips (position + name), not cards, to stay under 1100px.
- A player with no roster row shows as an "IN" slot (first open skater slot, then bench), as the old card did.

**Checks**: web `tsc --noEmit` clean; `pnpm --filter web test:unit` 1222/1222 pass (14 tests in pregame.test.ts: 5, 4, 6, 8 in; same main position twice; goalie-main with and without skater games; no-games player; JSON equals card placement for 4, 5, 6 in); prettier clean. eslint only shows the existing `process.env['DISCORD_INTERNAL_TOKEN']` dot-notation error (same line as before; repo lint is known red). No `next build` run.

**Route**: `GET /internal/discord/pregame/lineup?title=7&players=3,2,1,8,5` (header `x-internal-token`, 404 without it). Sample (live data, read-only):
`{"slots":[{"pos":"LW","playerId":3,"name":"Stick Menace","open":false},{"pos":"C","playerId":2,"name":"Silky","open":false},{"pos":"RW","playerId":8,"name":"Beev","open":false},{"pos":"D","playerId":1,"name":"Erb","open":false},{"pos":"D","playerId":5,"name":"Joey Flopfish","open":false},{"pos":"G","playerId":null,"name":null,"open":true}],"bench":[]}`
With 4 in (3,2,1,8) the second D is `{"pos":"D","playerId":null,"name":null,"open":true}`.

**PNGs** (scratchpad): `/tmp/claude-1000/s/845339393491/scratchpad/pregame-5in.png`, `/tmp/claude-1000/s/845339393491/scratchpad/pregame-4in.png` (extra: `pregame-8in.png` with bench).
