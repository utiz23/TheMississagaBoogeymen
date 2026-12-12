# Task: Retire June Halberd and give her work to the other reporters

- **State:** Ready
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

## Report
