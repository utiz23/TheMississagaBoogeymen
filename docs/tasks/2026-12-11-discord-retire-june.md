# Task: Retire June Halberd and give her work to the other reporters

- **State:** Merged (12-11, Lead; discord 2147/2147, db 452/452, typecheck, prettier re-run; lists checked word for word; Lead added the cycle.ts retired guard fea7db83)
- **Lane:** Discord (`apps/discord/src/news/`, `apps/discord/src/press/`)
- **Risk:** low-medium (public bot posts on every game night; who writes, not what is written)
- **Slug:** retire-june (branch `work/retire-june`, worktree `.claude/worktrees/retire-june`)
- **Operator approval:** 2026-12-11 ("yes retire june, go ahead with the new lists"); first decision 2026-11-29
  ("lets axe halberd, and keep price")
- **Helper model:** Sonnet
- **Operator gate before merge:** no new text, so no sample gate. The Lead checks a dry run: June is never picked.
- **Needs a deploy:** yes: `news` and `press` (operator's OK).

## Why

June Halberd was cut on 11-29, but only the paused cast-v2 work (`work/cast-v2`, point 5) retires her, so she still
writes almost every night. This task takes point 5 out of cast v2 and does it alone. Cast v2 must rebase on this.

## Goal and visible result

1. **She is never picked** for posts, articles, replies, scrums, panels, interviews, `/gm` asks, wire replies or
   name-addressed messages ("June, ..."). Her old posts and her reporter page stay as history. Do not delete her from
   `REPORTERS` or from the DB checks: old rows name `'halberd'`.
2. **New lists in `apps/discord/src/news/assign.ts`** (operator-approved, word for word):
   - `GAME_STORY_PREFERENCE`: ot_loss, blowout_loss, loss = `['barlow', 'quill', 'mercer']`; goalie_steal =
     `['barlow', 'voss', 'bergstrom']`; quiet_win = `['barlow', 'quill', 'bergstrom']`; routine_win =
     `['barlow', 'vale', 'bergstrom']`; ot_win does not change.
   - `GAME_PREFERENCE`: quiet_win = `['quill', 'barlow', 'vale']`; routine_win = `['barlow', 'quill', 'vale']`;
     the others do not change.
   - `NIGHT_PREFERENCE`: winning = `['barlow', 'bergstrom', 'voss']`; even = `['quill', 'mercer']`; single =
     `['barlow', 'quill', 'voss']`; the others do not change.
   - `FALLBACK` = `['barlow', 'quill', 'bergstrom']`.
   - Remove `halberd` from every other picking list you find (`ANGLE_FIT` may keep her entry only if the type needs it).
3. **The switch is obeyed everywhere.** The news cycle, interviews, passes, questions and `/gm` already read
   `listDisabledReporters`. Find every path that picks or answers as a reporter without it (at least
   `press/addressed.ts` and `press/wire-replies.ts`; also check `asker.ts`, `background-ask.ts`,
   `interview-asker.ts`, `gateway.ts`) and make it skip a switched-off reporter. A message addressed to a
   switched-off reporter by name gets no answer from her (no other reporter answers in her place).
4. **Relationship lines** that name her (`packages/db/src/news/reporters.ts` `RELATIONSHIPS`: Halberd-Quill,
   Vale-Halberd; `press/relationships.ts`) are removed, so no other reporter talks about her.
5. **A test that she can never be picked**, even with the switch row missing: walk every situation in every list and
   the fallback, and assert `halberd` is absent. Plus switch tests for addressed messages and wire replies.

## Paths

- **May edit:** `apps/discord/src/news/assign.ts`, `apps/discord/src/press/*.ts` that pick or answer as a reporter
  (and their tests), `apps/discord/src/press/relationships.ts`, `apps/discord/src/press/fallbacks.ts` (only to
  drop her entries if the type allows), `packages/db/src/news/reporters.ts` (`RELATIONSHIPS` only), this task file.
- **Must not touch:** bios, voice briefs, typical words, any other reporter's text, the web, the schema, the DB.
  No other cast-v2 work.
- **Do not:** post to Discord, write to the live DB, deploy.

## Checks

- `pnpm --filter @eanhl/db build`, then discord typecheck and the full discord test suite; prettier on changed files.
- A dry run of the news assignment for each game and night situation (no DB writes, nothing posted) that shows who
  is picked; `halberd` never appears. Put its output in the Report.

## Live step (the Lead, not the agent)

The operator OK'd switching her off now (12-11): `news_reporter_switch` row `('halberd', enabled=false)`, the same
upsert as the Press Box switch. The Lead does it when Hotel-Echo is reachable.

## Log

- 2026-12-11 21:58 Started in worktree `.claude/worktrees/retire-june` (offline install, db + ea-client built).
- Added `RETIRED_REPORTERS`, `isRetired`, `withRetired` to `news/assign.ts`; wrote the approved lists; every picker skips a retired reporter, with or without a switch row.
- Made `rules.ts` (scrum reporter, panel), `interview-rules.ts`, `interview.ts`, `interview-gateway.ts`, `gm.ts`, `wire-replies.ts` and `addressed.ts` obey the switch and the retired list.
- Removed the two relationship lines that name her (`reporters.ts` `RELATIONSHIPS`).
- Tests: updated old ones that expected her; added the "never picked" walk and switch tests. Mutation check: with `RETIRED_REPORTERS = []` 18 tests fail.
- Dry run of the news assignment: 0 picks of June (see Report).
- Rebased on `main`; checks pass. State = Verify.
- Resume: the Lead repeats the checks, merges, then does the live step (switch row) and the deploy with the operator's OK.

## Report

**What changed.** June Halberd is never picked, never asked, never answers. Her bio, voice, old posts and `REPORTERS`/`REPORTER_IDS` entries are untouched.

**Design.** `news/assign.ts` exports `RETIRED_REPORTERS = ['halberd']`, `isRetired`, `withRetired(disabled)`. A retired reporter is excluded in code, so it holds even when no `news_reporter_switch` row exists. The DB switch row still works for all other reporters.

**New lists** (word for word from the task): `GAME_PREFERENCE` quiet_win and routine_win; `GAME_STORY_PREFERENCE`; `NIGHT_PREFERENCE` winning, even, single; `FALLBACK`. `ANGLE_FIT` keeps her entry (the type is `Record<ReporterId, ...>`). `fallbacks.ts` keeps her entries for the same reason (not edited). Lists, `NIGHT_PREFERENCE`, `FALLBACK` and `GAME_STORY_PREFERENCE` are now exported so a test can walk them.

**Paths made to obey the switch (and the retired list):**

- `news/assign.ts`: `pickFromQueue` (also the REPORTER_IDS last-resort pool), `assignGamePosts` extra-post pool; so recap, posts, articles, night recap and feature.
- `press/rules.ts`: `chooseScrumReporter`, `choosePanel` (a GM `first` that is retired is dropped).
- `press/interview-rules.ts`: `chooseInterviewReporter`.
- `press/interview.ts`: both `disabled` reads (so `/gm interview reporter:June` says "switched off").
- `press/interview-gateway.ts`: June is no longer a choice of `/gm interview`.
- `press/gm.ts`: `ASK_REPORTER_IDS` (so `/gm ask` and its choices drop her) and the "is off" check.
- `press/wire-replies.ts`: a Reply to a post by an off or retired reporter gets no answer (new `reporterIsOff`, `offReporters`).
- `press/addressed.ts`: a message that names only off reporters (bot mention, strong name, weak name like "June", role tag whose latest post is hers) gets no answer and no other reporter answers. If it also names a live reporter, the live one answers. This runs before the screen model call.
- Checked, no change needed: `asker.ts`, `background-ask.ts`, `interview-asker.ts` (writers: the caller gives the reporter), `gateway.ts` (only the `/gm ask` choices, fixed through `gm.ts`), `relationships.ts` (ALIASES is a `Record`, kept; no relationship lines of hers in this file), `pass.ts`/`question.ts`/`test-scrum.ts`/`interview-pass.ts` (call the fixed pickers with the DB list).

**Relationship lines removed:** Halberd-Quill and Vale-Halberd (`RELATIONSHIPS` 13 -> 11).

**Dry run** (no DB, nothing posted, `disabled = []` = no switch row; script in the scratchpad, not committed):

- Game recap (clean record, normal / historic): ot_win vale/vale; ot_loss mercer/mercer; blowout_loss mercer/mercer; goalie_steal voss/voss; quiet_win quill/quill; routine_win barlow/barlow; loss barlow/barlow.
- Game articles (game, spotlight, column): ot_win vale, voss, bergstrom; ot_loss, blowout_loss, loss, goalie_steal, quiet_win, routine_win: barlow, voss, bergstrom.
- Night recap: sweep vale; winning barlow; even quill; losing quill; winless mercer; single barlow.
- Extra posts: 7 situations x 3 seeds, 7 distinct reporters each, no halberd. 20,300 posts over 7 situations x 4 levels x 100 seeds: 0 picks of halberd.

**Checks (in the worktree, after rebase on main):**

- `pnpm --filter @eanhl/db build`, `@eanhl/db typecheck`: pass. `@eanhl/db test`: 452 pass, 0 fail (`dist/news/contract.test.js` run by name too: 51 pass).
- `@eanhl/discord typecheck`: pass. `@eanhl/discord test`: 2147 pass, 0 fail (baseline on main before the work: 2134).
- Prettier `--check` on every changed file: pass. (A full-repo `pnpm format:check` was slow on this machine; the changed files are clean.)
- Mutation check: with `RETIRED_REPORTERS = []` 18 tests fail; with the real value 0 fail.

**Tests changed outside the literal "may edit" list (decision for the Lead):** `news/assign.test.ts`, `packages/db/src/news/contract.test.ts` (relationship count 13 -> 11, plus a no-halberd check) and the press `*.test.ts` files. I read "and their tests" as the tests of the files I may edit. Say if you want the `contract.test.ts` edit moved.

**Open points for the Lead:**

1. `news/cycle.ts` (not in my paths) still builds two pools from the DB list only: the reply-job pool (`REPORTER_IDS.filter(!disabled ...)`, ~line 1717) and the taste-hit reporters (~line 1567). The live switch row covers them. With the row missing, a "reply" job could still pick June. Also `backfill.ts` calls the fixed `assign*` functions (covered). If you want it closed in code, add `withRetired(disabled)` where `disabled` is read at ~line 963: a one-line follow-up task.
2. The live step is still open: `news_reporter_switch` row `('halberd', enabled=false)`, then deploy `news` and `press`.
3. A scrum or interview thread that June already opened before the deploy is finished by her (the judge and closing lines still use the thread's own reporter). Not changed.
4. If every other reporter is switched off, `assign*` throws "no reporter available" instead of falling back to June (tested).
