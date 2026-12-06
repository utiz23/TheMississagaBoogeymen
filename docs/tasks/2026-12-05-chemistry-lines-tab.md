# Task: Chemistry "Lines" tab with honest numbers

- **State:** Deployed (12-06)
- **Lane:** Web + Queries (`apps/web` chemistry section, one new query file in `packages/db/src/queries/`)
- **Risk:** low (new read-only query and a new tab; no migration)
- **Slug:** chemistry-lines (branch `work/chemistry-lines`, on top of `work/web-gamesheet-stats` because both touch
  `/stats`)
- **Operator approval:** 2026-12-05 ("go lines")
- **Operator gate before merge:** screenshots (desktop + phone)
- **Needs a deploy:** `web` (operator's OK)

## Spec

`docs/planning/2026-12-05-chemistry-brainstorm.md`, section 4, "The first card: Lines tab" and "How to stop small
samples from lying". Lead defaults for its 3 operator questions: "too close to call" labels are fine (honest); a
clean list now, no rink picture; one title and one mode at a time (no all-titles view yet).

## Log

- 2026-12-05 Lead3: written from the operator's "go lines"; agent started.
- 2026-12-05 Lead3: built (`556e3e60` query, `1ae296c1` honest-numbers helper, `418e4f51` tab); web 1137 unit pass, db
  13/13. Query run read-only on live (NHL 27 6s): team 83-47-6, 18 DNF (spec 81-47-6 + tonight's 2 wins); top trio
  Stick Menace-Silky-Raz 28 GP 17-9-0, 2 DNF (spec 26/15/9/2 + 2); 35 forward lines, 22 D pairs, 0 unplaced; top D
  pair Erb + guest 32 GP. Matches the brainstorm's counts. Screenshots wait until OBS stops (house rule).
- 2026-12-06 Lead3: operator "approve" + "deploy web with P3"; merged and deployed (web at `496487f9`); smoke 200.
