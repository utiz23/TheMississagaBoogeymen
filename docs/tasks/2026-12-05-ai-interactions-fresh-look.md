# Task: Fresh look at the whole AI interaction system (why it still feels stale)

- **State:** Done 2026-12-05 (review merged; operator decisions F1–F4 open)
- **Lane:** Docs (review and design)
- **Risk:** low (no code)
- **Slug:** ai-fresh-look (branch `work/ai-fresh-look`)
- **Operator approval:** 2026-12-05 ("start a fable 5.2 card with the task of taking a fresh look at this entire
  system. We have figured out a good bit of it but the AI interactions are still a bit stale.")
- **Operator gate:** the operator reads the review

## Goal

An independent review of every place the bots talk with players and each other: press (scrums, interviews, wire and
addressed replies, background questions), news desk (game posts, articles, night recaps, weekly features), front office
(talks, goals, announcements, deadline), bot memory (steps 1–2), relationships and feuds. Why do interactions feel
stale or scripted? Where does code over-constrain the AI? What would make them feel alive (variety, memory use,
initiative, reactions, running storylines)? Concrete, ranked recommendations with cost estimates, aligned with the
card model being built for the front office (character card, player dossier, interaction journal, task card) and the
operator's additive safety stance. Output: `docs/planning/2026-12-05-ai-interactions-fresh-look.md`.

## Log

- 2026-12-05 04:38 Lead3: written; Fable 5.2 agent started.
- 2026-12-05 04:48 Lead3: review merged (`docs/planning/2026-12-05-ai-interactions-fresh-look.md`). Operator decisions F1–F4 asked. Live rule conflict found: locked rule 1 in `packages/db/src/news/character.ts` ("never politics") vs judge rule 11 in `press/asker.ts` (politics not off-limits, operator 2026-11-28).
