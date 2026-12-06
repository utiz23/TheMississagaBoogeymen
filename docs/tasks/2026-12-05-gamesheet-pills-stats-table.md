# Task: Game sheet archetype pills + stats tables only on the roster page

- **State:** Deployed (12-06)
- **Lane:** Web (`apps/web` only)
- **Risk:** low
- **Slug:** web-gamesheet-stats (branch `work/web-gamesheet-stats`)
- **Operator approval:** 2026-12-05 ("player archetype pills are being confused for the build in the gamesheet"; "lets
  axe the stats table from stats and only have it on the roster page")
- **Operator gate before merge:** screenshots of a game sheet and `/stats` (Lead)
- **Needs a deploy:** `web` (operator's OK)

## 1. Archetype pills on the game sheet

Cause: when a game has no loadout read from video (most games since OCR moved to the engine repo), the game sheet
falls back to the player's PROFILE archetype and shows it as that game's build: `apps/web/src/lib/match-recap.ts`
(`applyLoadoutOverrides` `archetype ?? row.archetype`, and the lineup fallback that sets `buildClassCanonical` from the
profile archetype), shown by `components/matches/lineup/lineup-row.tsx` / `lineup-module.tsx` and Three Stars.

Fix (Lead's call, cosmetic-safe): on the game sheet, show an archetype pill / build only when it comes from that game's
own loadout data. No loadout for the game → no pill and no build text (keep jersey and position). Profile pages keep
the profile archetype.

## 2. Stats tables off `/stats`

Remove the skater and goalie stats tables from `/stats` (active title and archive titles); `/roster` keeps them. Fix the
nav Stats menu targets that point at `#stats-skaters` / `#stats-goalies` (point them at the roster tables, or drop
them). Keep everything else on `/stats` (team history, chemistry, shot map, recent games, career sections that are not
the player tables — check with the Lead in the report if unsure).

## Log

- 2026-12-05 Lead3: written from the operator's two asks; agent started.
- 2026-12-06 Lead3: operator "approve" + "deploy web with P3"; merged and deployed (web at `496487f9`); smoke 200.
