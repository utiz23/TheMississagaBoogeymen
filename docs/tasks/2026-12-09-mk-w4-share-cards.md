# Task: WMK4 · Link previews and share cards

- **State:** Proposed
- **Lane:** Web
- **Risk:** low-medium
- **Slug:** mk-w4-share-cards (branch `work/mk-w4-share-cards`)
- **Operator approval:** 2026-12-09, relayed by the engine Lead: "Marketing cards. Write a set of cards that will pave
  the way for marketing efforts. The objective is to be able to share what we have completed."
- **Operator gate before merge:** yes (the look, before deploy)
- **Needs a deploy:** yes (web; the operator's OK)
- **Plan:** `docs/planning/2026-12-09-marketing-cards.md`

## Goal and visible result

Shared links look good in Discord, iMessage and social apps. Today the site has no Open Graph pictures.

- One preview picture per page type: home, a game (score, opponent, three stars), a player (the player's card), showcase.
  Next.js makes them from the data (`opengraph-image`), in the site's look (dark, red, scoreboard).
- Page titles and short descriptions for previews.
- Post templates: 3–4 short texts the operator can paste with a link (a game, a player, the showcase).
- Unlisted stays as WMK2 decides: link previews work without search engines.

## Rules on every marketing card

- Nothing goes public from this card. The operator posts or shares; the Lead never does.
- Honest numbers only: every number has a query or a page as its source, and a Verifier checks it.
- No secrets, no private bot data (interview answers, memory claims, Press Box notes, Discord IDs, emails).

## Scope and paths

- **May edit:** `apps/web/src/app/**/opengraph-image.tsx`, `apps/web/src/app/**/twitter-image.tsx`, page `metadata` exports, `apps/web/src/lib/og/**` (+ tests), `docs/marketing/post-templates.md`, this task file.

## Checks

- Previews checked with a local preview tool for the 4 page types; pictures under 300 KB.
- No guest gamertag in a preview picture (WMK2 rule).

## Done when

4 preview pictures and the post templates exist, checked, and the operator approved the look.

## Log

- 2026-12-09 Lead4: written (Proposed).
