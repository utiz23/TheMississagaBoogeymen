# Task: WMK1 · Claims sheet: what boogeymen.app does today

- **State:** Ready
- **Lane:** Docs
- **Risk:** low
- **Slug:** mk-w1-claims-sheet (branch `work/mk-w1-claims-sheet`)
- **Operator approval:** 2026-12-09, relayed by the engine Lead: "Marketing cards. Write a set of cards that will pave
  the way for marketing efforts. The objective is to be able to share what we have completed."
- **Operator gate before merge:** no (the operator reads it after the merge)
- **Needs a deploy:** no
- **Plan:** `docs/planning/2026-12-09-marketing-cards.md`

## Goal and visible result

One document, `docs/marketing/claims-sheet.md`: what the website does today, in short lines a teammate or a stranger
understands. For each feature: one "can say" line, the honest number behind it (with its source), and a "cannot say yet"
line where a limit exists.

Features to cover (check each one live before you write it): stats by game title and cross-game careers; game pages
(box score, three stars, goals by period); member pages, player cards, badges and awards; the Discord game poster; the
news desk and the 9 reporter bots (stories, scrums, interviews); the front office (5 bots: contracts, talks, goals,
deadline); member logins and admin tools; the public data feed `/api/v1`; video stats from the sister repo (how many
games really have them).

Limits to say plainly: EA keeps only about 5 recent games (missed games are lost); faceoff % and shot locations are not
in the EA data; player IDs are missing, so gamertags are the identity; the site is unlisted today.

## Rules on every marketing card

- Nothing goes public from this card. The operator posts or shares; the Lead never does.
- Honest numbers only: every number has a query or a page as its source, and a Verifier checks it.
- No secrets, no private bot data (interview answers, memory claims, Press Box notes, Discord IDs, emails).

## Scope and paths

- **May edit:** `docs/marketing/claims-sheet.md`, this task file.

## Checks

- Every number: a read-only query (in an appendix) or a page URL. Verifier: all numbers in tolerance (exact for counts).
- No feature claimed that is switched off or in trial (say "in trial" instead).

## Done when

The sheet exists, the Verifier passed, and every "can say" line is true on the live site today.

## Log

- 2026-12-09 Lead4: written (Ready).
