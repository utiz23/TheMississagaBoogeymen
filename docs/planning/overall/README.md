# Overall: test scripts (2026-12-19)

Offline tests behind [the design](../../superpowers/specs/2026-12-19-overall-and-game-score-design.md). Throwaway code, kept so
the numbers can be repeated. Not used by the site.

1. Run `export.sql` read-only on the live database and save the output as `rows.csv` next to the scripts (never commit it).
2. `an.py`: today's game score and EA's ratings (games of 50 minutes or more). `rank.py`: four ways to rank (an older blend).
   `parts.py`: the design's three parts and the Overall (20 minutes or more). `parts2.py`: the star mixes, the size of the
   comparison group, the games on Joey's account.

## The recipe lab (`lab.ts`)

`lab.ts` runs the real rules of `packages/db/src/skill/` (the code the worker will use) on the export. It needs `rows.csv` and
`names.csv` (made with `export.sql` and `names.sql`; never commit them, the report or `results.json`).

```
pnpm --filter @eanhl/db build
node docs/planning/overall/lab.ts rows.csv names.csv --check   # parity with parts.py and parts2.py only
node docs/planning/overall/lab.ts rows.csv names.csv           # also the choices, report.html, results.json
```

`--check` must print `parity OK`: each regular within 0.5 of `parts.py`, and the star table equal to `parts2.py`. The parity run uses
the draft recipe with no half-weight, every counted line of ours (no member rule) and the games 3413 to 3420, as `parts.py` does.
The report leaves those games out and counts members only.

### How the open choices are decided

The rules come from the build plan. The exact tests below were written down on 2026-12-19, before the lab ran them. (`parts2.py`
had already shown the NHL 27 star shares for 20%, 30% and 40%.)

Every test changes one thing and keeps the rest of the draft. "Regulars" are our members with 20 or more counted NHL 27 games
(report rules: members only, games 3413 to 3420 of player 5 left out). The sample is small, so the rule is fixed first.

| Choice                  | Test                                                                                                                                                                                                                                                                                                                                                                   | Rule                                                                                                                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Half-weight             | none, 30, 60, 120. For each regular, at game 20, 30, 40 ... (while 10 games remain): predict the mean mixed value of the next 10 games from the games before, as `(main Overall - 70) / 25`. Error = mean absolute error over all pairs.                                                                                                                               | Keep 60 unless another has an error more than 2% lower (then the lowest error wins).                                                                                                  |
| Overall mix             | Draft; equal thirds; the draft with 0.10 moved from one part to another in all three positions (6 ways). Two numbers per mix: the link with goal difference (as `parts.py`: games with 4 or more counted lines a side, both titles, the correlation of the team's mean Overall value minus the opponent's with the goal difference) and the odd/even rank correlation. | Keep the draft unless another is better by 0.05 or more in both numbers. If several qualify, take the one whose smaller gain is largest.                                              |
| Parts in the game score | 20%, 30%, 40%, on NHL 27 and NHL 26. Stars among counted skaters (as `parts2.py`). Big night = 4 or more goals, or 6 or more points.                                                                                                                                                                                                                                   | Passes when no big night misses the stars (both titles) and defencemen get 25% or more of all three stars in NHL 27. If more than one passes, take 30%. If none passes, stop and ask. |
| Cap and constants       | Cap 2.5, 3, 4. Pass and giveaway constants halved and doubled (all four together).                                                                                                                                                                                                                                                                                     | Keep the draft. Report who moves, and flag it when the order of the regulars changes.                                                                                                 |
