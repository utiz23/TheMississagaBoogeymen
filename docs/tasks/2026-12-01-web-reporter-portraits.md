# Task: Reporter portraits on the site and as the Discord bot avatars

- **State:** In progress (WIP commit, checks not finished)
- **Lane:** Web (`apps/web/`) + Discord (one small CLI in `apps/discord/`)
- **Risk:** low-medium (public images; no data change; the bot avatar change is a live write)
- **Slug:** reporter-portraits (branch `work/reporter-portraits`, worktree `.claude/worktrees/reporter-portraits`)
- **Operator approval:** 2026-12-01 (final portraits picked: `_local/character-art/lineup-final-2026-12-01.png`; "yes add the avatar card for the lead")
- **Operator gate before merge:** yes (screenshots of the News Desk and the Press Box with the portraits)
- **Needs a deploy:** yes: `web`. The Discord bot avatars are set once by the CLI with the operator's OK, or by the operator in the Discord Developer Portal. Always the operator's OK.

## Goal and visible result

The 8 active reporters show their portrait instead of initials: on the News Desk (wire, stories,
reporter pages), in the Press Box, and as the avatar of each reporter bot in Discord. June Halberd
(retired) keeps her initials badge, so her old posts look as they did.

## Inputs

- Final portraits (git-ignored, main PC only): `_local/character-art/{pettibone,mercer,vale,barlow,quill,bergstrom,voss,rink}.png`
  (1254x1254 PNG, about 3.5 MB each). `bergstrom.png` is Lyle Bergstrom (`REPORTERS` id `bergstrom`).
  `voss.png` is Talia Voss. The front office portraits (`dufresne`, `vasquez`, `mcallister`, `brennan`,
  `price`) are NOT part of this task: they go with the front office build.
- Today: `apps/web/src/app/news/avatar/[reporter]/route.tsx` draws initials on the tint. Its URL must
  stay the same. `apps/discord/src/news/messages.ts` sends it as `avatar_url` (webhook mode only).
  `apps/web/src/components/news/reporter-avatar.tsx` draws the initials badge on the site.
- Live Discord uses `PRESS_MODE=live`: each reporter posts as its own bot account
  (`PRESS_TOKEN_<ID>`), so the Discord avatar is the bot user's avatar, not `avatar_url`.

## Work

1. Commit small copies only: 256 px and 64 px WebP (or PNG) per reporter in
   `apps/web/public/assets/news/reporters/`. Never the 3.5 MB originals.
2. `ReporterAvatar` shows the portrait (same sizes and square shape as now, `alt` = the reporter's
   name); falls back to initials when a reporter has no portrait (Halberd).
3. The avatar route returns the 256 px portrait for the 8 reporters, initials for Halberd. Same URL.
4. A CLI (for example `pnpm --filter @eanhl/discord avatars --dry-run`) sets each bot user's avatar
   from the 256 px file with its own `PRESS_TOKEN_<ID>`. Dry run prints what it would change and
   changes nothing. It never prints a token. Skips Halberd. Mind the Discord avatar rate limit: one
   change per bot, no retry loop.

## Paths

- **May edit:** `apps/web/public/assets/news/reporters/` (new), `apps/web/src/components/news/reporter-avatar.tsx`,
  `apps/web/src/app/news/avatar/[reporter]/route.tsx`, `apps/web/src/lib/news/` (a small portrait map
  if needed), a new CLI file in `apps/discord/src/press/` and its `package.json` script, their tests,
  this task file.
- **Must not touch:** everything else. No change to `REPORTERS`, prompts or the press prompt files (so
  this task can run beside the cast-v2 task).

## Checks

- **Checks:** web typecheck and tests; discord typecheck and tests; prettier on changed files. Do not
  run `pnpm --filter web build` while a dev server is live (shared `.next`).
- **Evidence:** screenshots (desktop and phone width) of the News Desk wire, a story, a reporter page
  and the Press Box reporters list; the avatar route for `pettibone` (portrait) and `halberd`
  (initials); the CLI dry-run output.

## Done when (written before the work starts)

- **Done when:** the 8 reporters show their portrait in every place that shows the initials badge
  today, Halberd still shows initials, the avatar URL is unchanged, and the dry-run lists 8 bots.
- **Not done if:** an original 3.5 MB file is committed, a page gets slower to load because of full-size
  images, or a token appears in output or logs.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.
Running the CLI without `--dry-run` changes the live bots: the operator does it or says OK.

## Log

Newest last. One line each: date, what was done, result. End with `Resume: <the next step>` (keep
only the latest Resume line).

- 2026-12-01: task written after the operator picked the final portraits (non-Lead chat). Not on the
  board yet.
- 2026-12-04: task agent, WIP commit (stopped early on the Lead's order, account usage). Written: 8
  portraits as 256 px palette PNG (380 KB in total, no 64 px files: `next/image` makes the small
  sizes), `ReporterAvatar` with the portrait, the avatar route with the portrait PNG, the `avatars`
  CLI (dry run is the default; never run for real). Checked before the last edits: web and discord
  typecheck, the 2 new test files (11 + 15 tests). NOT checked after the last lint fixes: eslint,
  both typechecks, the full web and discord test suites, the route over HTTP. No Report yet.
  Resume: run the checks in "Checks" on the WIP commit, fix what fails, then write the Report.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:** branch, last commit, rebased on `main` at <hash>, checks pass/fail

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
