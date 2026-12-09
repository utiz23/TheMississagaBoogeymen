# Task: WMK3 · Showcase section on the site (hosts the engine's MK6 package)

- **State:** Proposed
- **Lane:** Web
- **Risk:** medium
- **Slug:** mk-w3-showcase (branch `work/mk-w3-showcase`)
- **Operator approval:** 2026-12-09, relayed by the engine Lead: "Marketing cards. Write a set of cards that will pave
  the way for marketing efforts. The objective is to be able to share what we have completed."
- **Operator gate before merge:** yes (layout + each package before it shows)
- **Needs a deploy:** yes (web; the operator's OK)
- **Plan:** `docs/planning/2026-12-09-marketing-cards.md`

## Goal and visible result

A `/showcase` page on the site that lists showcase packages: pictures, captions with sources, and video links. The
first package is the engine's MK6. **This card owns the showcase format on the website side**; the format is agreed
with the engine Lead before the build.

**Proposed format** (folder `apps/web/public/showcase/<date>-<name>/`, one `manifest.json`): `title`, `date`,
`summary`, `items[]` (`file` or `video_url`, `caption`, `source`, `footage_line`, `game_date`, `opponent_club`,
`blur_rule`, `blur_checked_by`), `public` (false until the operator says yes).

**Website limits** (proposal for the engine Lead):

- Pictures: WebP or PNG, at most 1 MB each and 15 MB for a package (the site runs on a home server behind a tunnel).
- **Video is not served from the site.** It is a link (for example an unlisted YouTube video on the operator's
  account) with a poster picture. Big video over the home connection and the tunnel is slow and against the tunnel's
  terms.
- Uploads land in this repo through a normal website task: the engine hands files to `_local/showcase-inbox/`
  (git-ignored); the Lead checks blur and sizes, then a branch adds them to `public/showcase/`. Nothing goes from the
  engine straight onto the site.
- A package with `public: false` does not show.

## Rules on every marketing card

- Nothing goes public from this card. The operator posts or shares; the Lead never does.
- Honest numbers only: every number has a query or a page as its source, and a Verifier checks it.
- No secrets, no private bot data (interview answers, memory claims, Press Box notes, Discord IDs, emails).

## Scope and paths

- **May edit:** `apps/web/src/app/showcase/**`, `apps/web/public/showcase/**`, `apps/web/src/lib/showcase/**` (+ tests), this task file.

## Checks

- Manifest check in code (missing fields, files over the limit, `public: false` hides the package): unit tests.
- Web typecheck, unit tests, prettier. Screenshots at phone and desktop width for the operator.

## Done when

The page shows a sample package (no real footage needed), the tests pass, the engine Lead agreed the format, and the operator saw the screenshots.

## Log

- 2026-12-09 Lead4: written (Proposed).
- 2026-12-09 Lead4: format agreed with the engine Lead ([LEAD6]): MK6 manifest has `blur_checked_by` and `public`;
  limits 1 MB a picture, 15 MB a package, video as `video_url` + poster (MK3 posters at most 1 MB); MK6 writes to the
  engine's `out/showcase/`, and the operator (or a step the operator OKs) copies it to `_local/showcase-inbox/`.
  The gamertag rule comes from WMK2, word for word, on both sides.
