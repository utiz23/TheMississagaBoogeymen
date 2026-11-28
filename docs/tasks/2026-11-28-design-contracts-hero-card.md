# Task: Contracts mockups: hero and player-card options (design only)

- **State:** Running
- **Lane:** Design (the claude.ai canvas only; no repo code)
- **Risk:** low (mockups; nothing on the site changes)
- **Slug:** contracts-hero-card (no branch; the canvas is https://claude.ai/artifact/PXc1663APcL4p26qi2JmiU)
- **Operator approval:** 2026-11-28 ("flesh out the hero component and the player card integration options";
  "no. 7 refused"; "launch agents")
- **Operator gate before merge:** not a merge: the operator picks options; the Lead writes the picks into
  `2026-11-28-web-contracts-a.md`.
- **Needs a deploy:** no

## Goal and visible result

On the canvas: mockup 7 (roster ledger payroll cell) is gone, and a new row shows several ways to put a contract
into the **player page hero** (`apps/web/src/components/roster/profile-hero.tsx`, `hero-pills.tsx`) and the
**player card** (`apps/web/src/components/cards/card-front.tsx`, `card-back.tsx`, `player-card.tsx`), so the
operator can pick.

## Lead's brief

- Hero options (at least 3 besides mockup 6): e.g. a CONTRACT tab in the right column (Last 10 / Season / Career /
  Contract); a "lower third" contract band in the empty space under the pills; a contract ribbon in the hero's
  bottom bar ("SOURCE EA NHL — BOOGEYMEN ROSTER CARD —"); a variant for a player with no approved deal and one for
  a free agent.
- Player card options (at least 3): the front's tier tag or a corner tag showing the cap hit; a contract strip on the
  front; the back with a CONTRACT panel and a cap-hit column in its season ledger, like a real hockey card back.
- Match the live look: screenshot `https://boogeymen.app/roster/ordinary-samich` and `/roster` (public, read only)
  and read the components above. Beev's deal is the only real one: two-way, 1 year, $850K, signed in NHL 27. Use the
  contract type words "2-WAY DEAL" (the archetype pill "TWO-WAY FWD" clashes). Label sample numbers as samples.
- Keep every existing artboard except 7 as it is.

## Log

- 2026-11-28 Lead3: written; handed to a design agent.
- Resume: the operator picks options.

## Report (agent fills)

- **What changed (artboard links):**
- **Notes for the operator:**
