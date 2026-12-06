# Task: Chemistry "Lines" tab with honest numbers

- **State:** Running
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
