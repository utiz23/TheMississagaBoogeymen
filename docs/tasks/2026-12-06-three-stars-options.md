# Task: Three stars of the game — options to bring them back

- **State:** Done (option C picked; build card 2026-12-06-three-stars-podium)
- **Lane:** Web, mock-ups only (`apps/web/src/app/preview/three-stars/**` in the worktree; no change to live pages)
- **Risk:** low (local only)
- **Slug:** three-stars-options (branch `work/three-stars-options`)
- **Operator approval:** 2026-12-06 ("lets mock up some options for reintroducing the old 3 stars of the games")
- **Operator gate:** operator picks an option from screenshots / local preview; a build card follows
- **Needs a deploy:** no (mock-ups)

## Background

The game sheet had "Three Stars" cards (`star-card.tsx`, revamped `fa67d7b4`, spec
`docs/superpowers/specs/2026-05-17-three-stars-revamp-design.md`). Game sheet revamp phase 6 (`0b80a3da`) turned them
into the compact Top Performers rail list (`performer-row.tsx`); phase 11 (`bb476dea`) renamed/deleted the old files.
The star logic still lives (`starsForMatch`, game score with the goalie .900 rule). Discord game posts still show the
3 stars as text plus lineup cards.

## What

3–4 distinct options for where and how the 3 stars come back on the game sheet (`/games/[id]`), rendered on real game
data in a local preview route. Each option: a short name, where it sits, what it shows, phone + desktop look.
At least one option close to the old cards. Keep the Top Performers list unless an option explains why it replaces it
(operator rule: add new pieces into a live section, don't replace it). Design: always-dark, red accents, scoreboard style.

## Log

- 2026-12-06 Lead3: written; agent started.
- 2026-12-06 Lead3: operator picked C (card podium) plus A's detail; built and deployed in the podium task. Mock-up branch `work/three-stars-options` is not merged (preview route only).
