# Task: Three stars podium with the full breakdown on the game sheet

- **State:** Done (deployed 2026-12-06)
- **Lane:** Web (`apps/web` game sheet `/games/[id]`: a new three-stars module and what it needs)
- **Risk:** low–medium (live page; read-only data)
- **Slug:** three-stars-podium (branch `work/three-stars-podium`)
- **Operator approval:** 2026-12-06 ("I like the card podium, however I also want the detailed breakdown that A used to
  have on the older version of the game sheet")
- **Operator gate before merge:** screenshots (desktop + phone, a win and a loss with an opponent star)
- **Needs a deploy:** `web` (operator's OK)

## Background

Mock-ups on `work/three-stars-options` (`b2b5592a`, `apps/web/src/app/preview/three-stars/`): option C (card podium)
picked, plus option A's detail (the old `star-card.tsx`, revamp `fa67d7b4`): big game score, "vs season avg", stat
line (skater G A +/- SOG HITS/FO% TOI; goalie SV SA SV% GA), "where the score came from" bar with its chips.

## What

1. Three-stars module at the top of the main column, above the lineup (as in mock C), on the live game sheet.
2. Podium 2-1-3: each star's house player card with this game's numbers (members: their own card; AI goalies, guests,
   opponents: the plain card), stars above.
3. Under the podium, A's full breakdown for each star. Desktop: one panel per star under its podium column. Phone:
   panels stacked 1st, 2nd, 3rd. No side scroll at 360/390px.
4. Names: site names (display alias) on the card and the panel — the same name in both places. Members link via
   `PlayerLink`; others are plain text.
5. Top Performers list in the rail: unchanged.
6. Star rules unchanged (`starsForMatch`, goalie .900 rule; AI goalies can be stars as today). Fewer than 3 stars:
   show the ones there are. DNF: no module.
7. Export the breakdown helpers from `performer-row.tsx` (no copy). Add stored goals against for the goalie GA.
8. Cache: `/games/[id]` is `revalidate = false`, so card theme/tier freeze at the first render. Accepted for now.
9. Do not merge the preview route.

## Log

- 2026-12-06 Lead3: written; agent started.
- 2026-12-06 Lead3: built (case A podium / case B rail tiles). Operator: "more compact, hide some things in drop downs" + "the old, more detailed all player scores". Star panels now score + season difference, the rest in "Score details"; the old table (show-all-player-scores.tsx, phase 6) is back with the factor table per row. `8f7b3cdf`, typecheck + 1209 tests pass, no side scroll at 360/390/1440. Waits for "approve podium".
- 2026-12-06 Lead3: operator "approve podium, lets have the main rail version for all games, not just non ocr". OCR games now get the podium too; rail star tiles removed. Merged `0efbbb93`, pushed; web deployed on HE (rollback `eanhl-team-website-web:rollback-he-2026-12-06-pre-podium`). Live check: /games/3489 and /games/250 at 360/390/1440 — podium, 11-row table, no side scroll.
