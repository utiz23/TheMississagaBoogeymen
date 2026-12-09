# Task: WMK6 · Measure interest (views), if wanted

- **State:** Proposed
- **Lane:** Ops / Web
- **Risk:** medium
- **Slug:** mk-w6-interest (branch `work/mk-w6-interest`)
- **Operator approval:** 2026-12-09, relayed by the engine Lead: "Marketing cards. Write a set of cards that will pave
  the way for marketing efforts. The objective is to be able to share what we have completed."
- **Operator gate before merge:** yes (the operator decides if we measure at all)
- **Needs a deploy:** maybe
- **Plan:** `docs/planning/2026-12-09-marketing-cards.md`

## Goal and visible result

The site has no analytics today, by choice (launch decision). If the operator wants to see whether shared links get
visits, the options are:

1. **Nothing** (today). No data, no privacy question.
2. **Cloudflare's own traffic numbers** for the tunnel (already there, no code, no cookies): visits per day, top pages,
   countries. Lead advice: this one, if any.
3. A small privacy-friendly counter on the site (no cookies): more detail, but code and a new service.

The card waits for the operator's choice. Then it writes how to read the numbers (and, for option 3, a build task).

## Rules on every marketing card

- Nothing goes public from this card. The operator posts or shares; the Lead never does.
- Honest numbers only: every number has a query or a page as its source, and a Verifier checks it.
- No secrets, no private bot data (interview answers, memory claims, Press Box notes, Discord IDs, emails).

## Scope and paths

- **May edit:** `docs/marketing/measuring.md`, this task file (option 3 would be a new task).

## Checks

- The chosen option is written down with the operator's words; nothing personal is stored.

## Done when

The operator chose an option and the page says how to read the numbers.

## Log

- 2026-12-09 Lead4: written (Proposed).
