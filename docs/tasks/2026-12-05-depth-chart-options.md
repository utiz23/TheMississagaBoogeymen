# Task: Depth chart revamp: 3 layout options to preview

- **State:** Running
- **Lane:** Web (`apps/web` only: new preview routes and new components; no change to `/roster` yet)
- **Risk:** low (preview routes on a branch; never merged as previews)
- **Slug:** depth-chart-options (branch `work/depth-chart-options`)
- **Operator approval:** 2026-12-05 ("Can I get a revamped version of the depth chart? The front end looks good, but
  the way the cards are placed is a bit convoluted, show me some options on local")
- **Operator gate before merge:** yes (the operator picks an option on the local preview; then a build task for `/roster`)
- **Needs a deploy:** later, for the picked option only (`web`, operator's OK)

## Problem

`/roster` depth chart (`apps/web/src/components/roster/depth-chart.tsx`, placement in
`apps/web/src/lib/depth-chart-build.ts`) gives a player a full card at every position with 3+ games. On 12-05 live:
Silky shows 5 times, Stick Menace 4, Erb 4 (19 skater cards for about 10 real skaters; goalie row has 6 cards, 3 of
them skaters). On a phone the full grid shrinks to number tiles.

## Options to build (preview routes, real data, same card components and dark/red style)

- **A, One card each:** every player once, at his main position. Lines and pairs hold main-position players by games;
  an empty slot is a dashed "open" slot. Other positions show as small chips on or under the card ("also C 40 · RW 12").
- **B, Lineup + depth table:** top = the lineup as full cards (2 lines, 2 pairs, starter + backup), each player used
  once (best fit). Below = a compact table by position (LW, C, RW, LD/RD or D, G) with name, games at that position and
  a share bar. Repeats are fine in the table, not in the cards.
- **C, Rink view:** a rink drawing with one unit placed by position (3 F, 2 D, G) as full cards; tabs switch Line 1/2/3/4
  and Pair 1/2/3; a bench strip lists everyone not shown.

## Log

- 2026-12-05 Lead3: written from the operator's ask; agent started.
- 2026-12-05 Lead3: options A/B/C built (`b01523b4`, `5f39fa93`, `920f14d5`) and shown on local with live data
  (read-only). Operator: "I didnt want a redo of the front end style or layout, only idea on how to change up the way
  its populated. I like B table, maybe make it a hidden drop down. C rink lineup looks nice too but its not what we
  want, shelve it for now." → round 2: keep the LIVE `DepthChart` component and layout unchanged; preview 4 placement
  rules (P1 main only, P2 best fit, P3 main first then fill with unshown players, P4 at most 2 cards a player; 0-game
  players after players with games) plus B's depth-by-position table in a closed drop-down under the chart. C shelved
  (code stays on the branch).
