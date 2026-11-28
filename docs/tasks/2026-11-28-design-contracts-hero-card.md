# Task: Contracts mockups: hero and player-card options (design only)

- **State:** Verify (options on the canvas; the operator picks)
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
- 2026-11-28 design agent: mockup 7 (Ledger) removed. 7 artboards added in a new row (y 4600 and below, titles at y 4300 and 7240). Checked the markup in a local render only; not opened on the canvas.
- Resume: the operator picks options.

## Report (agent fills)

- **What changed (artboard links):** mockup 7 removed. New, all on https://claude.ai/artifact/PXc1663APcL4p26qi2JmiU:
  - H1 hero, CONTRACT as a 4th tab in the right column: https://claude.ai/artifact/PXc1663APcL4p26qi2JmiU#artboard-HeroTab
  - H2 hero, contract band ("lower third") under the pills: https://claude.ai/artifact/PXc1663APcL4p26qi2JmiU#artboard-HeroBand
  - H3 hero, contract ribbon in the bottom bar: https://claude.ai/artifact/PXc1663APcL4p26qi2JmiU#artboard-HeroRibbon
  - H4 hero state, no approved deal (sample player): https://claude.ai/artifact/PXc1663APcL4p26qi2JmiU#artboard-HeroNoDeal
  - H5 hero state, free agent (sample player, sample last deal): https://claude.ai/artifact/PXc1663APcL4p26qi2JmiU#artboard-HeroFreeAgent
  - C1 card front, three options (a corner tag, b contract strip, c cap hit in the jersey block): https://claude.ai/artifact/PXc1663APcL4p26qi2JmiU#artboard-CardFront
  - C2 card back, two options (a CONTRACT panel, b CAP column in the season ledger): https://claude.ai/artifact/PXc1663APcL4p26qi2JmiU#artboard-CardBack
- **Notes for the operator:**
  - Beev's real deal is the only real one: 2-WAY DEAL, 1 year, $850K, signed NHL 27, contract year, free agent after NHL 27. H4, H5 and the "$1.2M" tag in C1a are samples and say so.
  - "Pretend · set by the GM" is on every contract place except the tiny card tags (C1a, C1c), where it shows on tap or hover; the strip C1b and both backs carry it in full.
  - Mockup 6 (pill + CONTRACT block) is unchanged; H2 plus its pill is a good pair.
  - C2b needs an NHL 26 season row (derived from Beev's career minus this season); its CAP column fits $850K but is tight for larger numbers.
  - Card level, badges, flag and logo in the card mockups are placeholders. The hero's left card is a grey placeholder (see C1/C2).
