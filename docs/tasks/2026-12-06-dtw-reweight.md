# Task: Deserve-to-Win reweight to 70/25/5/0

- **State:** Done (web deployed 12-06)
- **Lane:** Web (`apps/web/src/lib/match-recap.ts` DtW, its tests, every copy of the weights or their wording)
- **Risk:** low (display score only; no DB change)
- **Slug:** dtw-reweight (branch `work/dtw-reweight`)
- **Operator approval:** 2026-12-06 ("No implement the findings, the 70/25/5/0")
- **Operator gate before merge:** none beyond green checks; Lead shows before/after numbers for 3 real games
- **Needs a deploy:** `web` (operator's OK); plus any other service that imports the function

## Why

Operator's BTMA 431 study (12-06, 310 finished NHL 26/27 games, 10-fold CV × 20, grid search over 1,771 weight sets
in 5% steps): best weights 70% shots, 25% time on attack, 5% faceoffs, 0% hits; stable across 200 training splits
(shots 60–85%, hits 0–5%). Prediction is about the same as 40/30/20/10, but these are the weights the data points to.

## What

1. `buildPossessionEdge` (`apps/web/src/lib/match-recap.ts`):
   - full data: shots 0.70 · toa 0.25 · faceoff 0.05 · hits 0
   - no faceoff %: shots 0.75 · toa 0.25 (the main set renormalised, rounded to 5%)
   - no TOA (both sides): shots 0.95 · faceoff 0.05
   - neither: shots 1.00
   - hits weight 0 in every set. Keep hit counts in `inputs` if a view shows them.
   - Hide (return null) when total shots are 0: the score would be a flat number from no real input.
   - Rewrite the header comment: the new sets, the study as the source, and that the old 40/30/20/10 was a judgment call.
2. Colour bands (`apps/web/src/lib/dtw.ts`) stay 75 / 55 / 35. Lead checked on 319 live games: with the new weights the
   bands give 97% / 78% / 45% / 8% wins (old: 100 / 82 / 48 / 17), 12% / 53% / 31% / 4% of games.
3. Every footnote, legend, explainer or doc that shows the weights or says hits/faceoffs count: show only weights > 0.
   Grep the whole repo (web, discord, news, docs, `/game-score`, `/api/v1` docs) for other copies of the weights.
4. Tests updated; add one test per weight set and one for the zero-shot rule.

## Not in scope

Showing DtW as a calibrated win chance (study recommendation 2) — operator did not ask for it.

## Log

- 2026-12-06 Lead3: written; band check done (above); agent started.
- 2026-12-06 Lead3: DtW weights 70/25/5/0 merged (`c99fc1c7`, `5c867215`); web deployed 12-06 (rollback `web:rollback-he-2026-12-06-pre-dtw`).
