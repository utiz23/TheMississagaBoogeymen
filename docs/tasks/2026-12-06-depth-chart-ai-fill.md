# Task: Depth chart: fill open slots with AI

- **State:** Done (web deployed 12-06)
- **Lane:** Web (`apps/web` depth chart only)
- **Risk:** low
- **Slug:** depth-chart-ai-fill (branch `work/depth-chart-ai-fill`)
- **Operator approval:** 2026-12-06 ("fill open slots with AI if there is not enough people to fill")
- **Operator gate before merge:** screenshot
- **Needs a deploy:** `web` (operator's OK)

## What

After P3 placement, a slot still open (12-06: Pair 3 RD) shows an AI fill-in card instead of the dashed "open slot":
same card frame and size as the other cards, an "AI" look (no photo, "AI FILL-IN", the slot's position), linking to
`/roster/ai`. If an AI skater from the AI roster (`listAiRoster`, approved AI deals) can be named for that position
without guessing, use the name; otherwise a generic AI card. Never put an AI goalie in a skater slot.

## Log

- 2026-12-06 Lead3: written; agent started.
- 2026-12-06 Lead3: merged (`1e70ed0a`, `d7670d01`); web deployed 12-06.
