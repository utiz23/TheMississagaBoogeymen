# Task: Read-only "AI fill-in roster" page (Oregon Outlaws call-ups and AI goalies)

- **State:** Ready (AIP1 data received 2026-12-04; not started)
- **Lane:** Web + Queries (read only)
- **Risk:** low (new read-only page, no live write)
- **Slug:** ai-roster (branch `work/ai-roster`)
- **Operator approval:** pending — built under the operator's 2026-12-04 directive ("plan your own cards ... I will
  evaluate them when I come back"); not merged-to-live without the operator's look
- **Operator gate before merge:** yes (screenshots)
- **Needs a deploy:** `web` (operator's OK)

## Goal and visible result

A page that shows the club's AI fill-ins: the AI goalies (Lehmann, Wagner) and the AI skaters who appear on the cap
sheet as "Oregon Outlaws call-ups": name, position (where known), games with the club this title, their pretend deal
(type, cap hit, length), and a short line "the Oregon Outlaws are the Boogeymen's farm club" (lore). A clearly marked
empty column "Engine positions (coming)" is ready for the engine card AIP1 (positions of our AI players), which will
send a table later; the page reads it from a typed placeholder input so wiring it is one change.

## Paths

- **May edit:** a new page under `apps/web/src/app/` (route: choose a clear one, e.g. `/roster/ai` or
  `/outlaws`; check nav and the roster menu for where it fits — a link from the Roster menu "AI fill-ins" if the menu
  has room), new components, a new read-only query file in `packages/db/src/queries/` (+ test), this task file.
- **Must not touch:** existing pages' behaviour, the front office code, migrations.

## Done when

- The page lists every AI player the site already knows (AI goalies via `players.ai_goalie_side`; AI skaters via
  `player_contracts.is_ai`), with numbers only from the database; no live write; members-only rules respected (AI
  players are not members); every Link has `prefetch`; phone width without horizontal scroll; tests for the query and
  the view model.

## Log

- 2026-12-04 04:32 Lead3: written; agent started.

## Input: engine AIP1 table (received 2026-12-04 from [LEAD5], operator approval D102)

Source: engine repo `docs/planning/2026-11-29-ai-player-positions.md` (main `aa59bfa0`). AI players of our club, read
from video (21 Overhead 6v6 club games, 96 frames, +1 Dynamic High game shown apart). Read-only data for this page.

| Surname  | Position | How sure | Faceoffs seen             | Games seen                  | Number                | Title                                | Side set |
| -------- | -------- | -------- | ------------------------- | --------------------------- | --------------------- | ------------------------------------ | -------- |
| KEITH    | C        | sure     | 5                         | 1                           | 88 (2nd digit 8 or 6) | NHL 26                               | home     |
| WILSON   | C        | sure     | 3 (named in faceoff rows) | 1                           | 88 (2nd digit 8 or 6) | NHL 26                               | away     |
| NAGY     | RD       | sure     | 5                         | 2                           | 4                     | NHL 26                               | away     |
| PETROV   | RD       | sure     | 5 (+2 on Dynamic High)    | 1 (+1 Dynamic High)         | 7                     | NHL 26 (NHL 27 on Dynamic High only) | home     |
| HUBER    | LD       | likely   | 2                         | 1                           | 79                    | NHL 26                               | away     |
| MARTINEZ | RW       | likely   | 1                         | 1                           | 24                    | NHL 27                               | home     |
| BRUNNER  | LW       | likely   | 1 (Dynamic High only)     | 1                           | not readable          | NHL 27                               | home     |
| LEHMANN  | G        | sure     | in net at 6+              | 2 on video, 15 in text rows | 1 (site data says 31) | NHL 26 + 27                          | home     |
| WAGNER   | G        | sure     | in net at 3               | 2 on video, 10 in text rows | 1                     | NHL 26 (NHL 27 text only)            | away     |

Notes from the engine: JENKINS, NIEWSKI, IAFALLO are HUMAN in-game names (HenryTheBobJr, Wisdy8136, Drygoon-Ducks), not
AI. JACKSON was not seen (the operator read Jackson = LD; the away LD on video was HUBER). GILL, BAUMGARTNER, CAP, LEE,
DVORAK, DUPUIS, LINDGREN appear only on other clubs. Names tied by eye (NHL 26: jersey name in close crops; NHL 27: the
AI name label while carrying the puck). The page shows "how sure" next to each position and never writes to the DB.

- 2026-12-04 Lead3: AIP1 table received and stored here; the page agent has not started (held for usage); start it
  with a fresh short brief when the operator wants.
