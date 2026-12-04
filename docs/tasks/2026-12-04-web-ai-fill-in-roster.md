# Task: Read-only "AI fill-in roster" page (Oregon Outlaws call-ups and AI goalies)

- **State:** Running (Lead's own card in the 2026-12-04 autonomous run; idea from the engine Lead [LEAD5])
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
