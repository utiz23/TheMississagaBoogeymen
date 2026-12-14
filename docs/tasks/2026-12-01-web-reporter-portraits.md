# Task: Reporter portraits on the site and as the Discord bot avatars

- **State:** Merged 2026-12-14 (`8db44c84`); `web` deploy approved ("deploy portraits")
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
- 2026-12-04: task agent, WIP commit `27fb5aea` (stopped early on the Lead's order, account usage):
  8 portraits, `ReporterAvatar`, the avatar route, the `avatars` CLI.
- 2026-12-04: task agent resumed on the Lead's order. All checks green on `27fb5aea` (see Report).
  The Lead accepted: no 64 px files, no front office portraits, the Fable co-author line.
- 2026-12-14: task agent rebased the branch on `main` (`6b0e2ae0`), no conflicts. June Halberd was
  retired on main since the build: `REPORTERS` keeps her entry and shape (only two relationship
  lines changed), the avatar route and `ReporterAvatar` did not change on main, so her initials
  badge still works. All checks re-run green (see Report).
  Resume: the Lead takes the screenshots on port 3001, the operator looks at them, then merge and
  deploy `web`.
- 2026-12-14 Lead4: rebased on main, checks re-run (web 1269, discord 2162, typecheck clean), merged ff `8db44c84`. Operator: "deploy portraits". Avatar CLI real run still needs its own OK.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
  - The 8 active reporters show their portrait where the initials badge was: the News Desk wire,
    the lead story, "More stories", a story page, a reporter page, and the Press Box reporters list
    and reporter page. All of them use `ReporterAvatar`, and no other file changed. June Halberd
    keeps her initials badge.
  - Files: `apps/web/public/assets/news/reporters/<id>-256.png`, 8 files, 256x256 palette PNG, 35 to
    56 KB each, 380,095 bytes in total. No original and no 64 px file is committed: `next/image`
    makes the small sizes (32 to 128 px WebP) from the 256 px file and browsers keep them 7 days.
    Measured: 1.6 KB at 64 px, 5.0 KB at 128 px.
  - The avatar route `/news/avatar/<id>` (same URL) returns the portrait PNG for the 8 reporters and
    the initials PNG for Halberd. A missing or bad file falls back to the initials.
  - `alt` is the reporter's name, as the task says.
  - New CLI `avatars` in `apps/discord/src/press/avatars-cli.ts`:
    `pnpm --filter @eanhl/discord build`, then `pnpm --filter @eanhl/discord avatars`. Dry run is
    the default (`--dry-run` is also accepted): it lists the 8 bots, each file and if a token is
    set, and sends nothing. `--apply` sends one `PATCH /users/@me` per bot with its
    `PRESS_TOKEN_<ID>`, with no second try (a rate limit is reported, then `--only <id>` later).
    `--only barlow,voss` limits the bots. `--dir <folder>` names another portrait folder. Halberd is
    never changed. No token is printed. The CLI was never run with `--apply`.
- **Re-check after the rebase (2026-12-14, on `main` `6b0e2ae0` + the 2 branch commits):**
  `pnpm --filter web typecheck` clean (after removing a stale generated `apps/web/.next/types`
  that still pointed at the removed Game Score page); `pnpm --filter web test:unit` 1269 pass, 0
  fail; `pnpm --filter @eanhl/discord typecheck` clean; `pnpm --filter @eanhl/discord test` 2162
  pass, 0 fail; `prettier --check` on the 9 changed source/doc files clean; `eslint` on the 7
  changed source files 0 problems; `git diff --check main HEAD` clean. No `next build`, no dev
  server, no CLI run.
- **How it was checked (commands, numbers):** first run, all on `27fb5aea`, 2026-12-04.
  - `pnpm exec eslint <the 7 changed source files>`: 0 problems. `prettier --check` on the changed
    files: clean. `git diff --check 548afd64 HEAD`: clean.
  - `pnpm --filter web typecheck` and `pnpm --filter @eanhl/discord typecheck`: no errors.
  - `pnpm --filter web test:unit`: 1094 pass, 0 fail (11 new in `portraits.test.ts`).
  - `pnpm --filter @eanhl/discord test`: 1945 pass, 0 fail (15 new in `avatars-cli.test.ts`; Discord
    is a fake in every test).
  - The route over HTTP (`next dev` in this worktree, placeholder database, port 3947, stopped
    after): `pettibone` 200 `image/png` 52,754 bytes, the same bytes as the committed file;
    `bergstrom` 200 `image/png` 54,651 bytes; `halberd` 200 `image/png` 2,284 bytes (initials);
    `nobody` 404; `cache-control: public, max-age=86400` as before. The optimizer returned
    `image/webp` for the portrait at 64 and 128 px.
  - CLI dry run with an empty environment (from source, `node src/press/avatars-cli.ts --dry-run`):
    8 bots listed, 8 files usable, 0 with a token, exit 0. `--apply --dry-run` together: refused,
    exit 2.
- **Tried, no gain:** full-colour PNG (about 138 KB a file, 1.1 MB in total) looks the same as the
  palette PNG (about 48 KB a file) at this size (compared by eye on one portrait). WebP at 256 px is
  smaller (about 18 KB), but PNG is the safe format for a Discord bot avatar and the route returned
  PNG before. From memory the Discord API lists JPEG, PNG and GIF for an avatar upload; that was
  not looked up again. So the 256 px file stays PNG.
- **Not done:**
  - No screenshots (the Lead takes them). The pages were not opened in a browser by the task agent.
  - No front office portraits: this task file excludes them and the admin page is outside "May edit".
  - `pnpm --filter web build` was not run (rule). `pnpm --filter @eanhl/discord build` was not run:
    the CLI ran from source only, so `node dist/press/avatars-cli.js` is not tried.
  - No Discord call. The `--apply` path is tested only against a fake.
- **Not sure:**
  - `alt` = the name: a screen reader reads the name twice, because the name is printed next to the
    picture. `alt=""` would stop that. The task asks for the name, so the name stays.
  - The discord container has no web files, so on Hotel-Echo the CLI needs a repo checkout with
    Node, or `--dir` with the 8 files.
  - To replace a portrait later, use a new file name (the 7-day image cache goes by URL). The note
    is in `apps/web/src/lib/news/portraits.ts`.
- **Git state:** branch `work/reporter-portraits`, two commits on top of `main` `6b0e2ae0`: the
  WIP commit with all code and images (was `27fb5aea`, now `56071f67` after the rebase) and the
  report commit. Rebased 2026-12-14 with no conflicts (the hashes changed, content did not). Not
  pushed. Checks pass.

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
