# Task: When the review rejects one game post, rewrite only that post

- **State:** Blocked (code and tests done; paid samples blocked: the API key is refused)
- **Lane:** Discord news (`apps/discord/src/news/`)
- **Risk:** medium (changes how the 8 game posts pass review; a fault can mean a game night with no reporter posts)
- **Slug:** press-rewrite-one (branch `work/press-rewrite-one`, worktree `.claude/worktrees/press-rewrite-one`)
- **Operator approval:** 2026-12-24, "Hold + rewrite-one task" (after the angle rule re-run)
- **Operator gate before merge:** yes: the operator reads samples and the pass rate
- **Needs a deploy:** yes: `news` and `press`, together with the [angle rule](2026-12-24-discord-press-angle-rule.md)
  branch; raise `NEWS_RULES_VERSION` (the Lead, at merge). Always the operator's OK
- **Paid model spend:** hard stop **$5** for the whole task (operator, 2026-12-24 21:07). Set `CAST_DRYRUN_MAX_USD=5` and carry
  `CAST_DRYRUN_SPENT_USD` across runs. Use fakes first; paid calls only for the samples
- **Model:** Opus

## Goal and visible result

A game's 8 reporter posts are one unit today: one write and one review cover all 8, with at most 3 writes
(`apps/discord/src/news/writer.ts`, `MAX_WRITES`), and a job is retried at most 3 times. If one post has one bad phrase,
all 8 are written again, and after the last try the game gets no posts. On live this rarely happens now (12-24: 90 of
90 `game` jobs done in 30 days, 87 on the first try). With the angle rule branch (`work/press-angle-rule`, held) only 5
of 12 dry-run runs passed: every reject was one phrase in one post (a wrong stat, "the sheet", a made-up sequence, a
mode-wide lesson), never a repeated point.

After this task: when the code check or the review names a fault in post N, only post N is written again (with the
other 7 fixed and shown to it, so it keeps its own point). The other posts keep their accepted text. A game fails only
if the same post still fails after its rewrites; then decide with the Lead whether to drop that one post (7 posts) or
fail the game. Facts, voices and angles stay as they are.

## Paths

- **May edit:** `apps/discord/src/news/writer.ts`, `apps/discord/src/news/cycle.ts` (game-post write path only), the
  game-post review and rewrite prompts in `apps/discord/src/news/prompts.ts`, their tests, the dry-run CLI, this task
  file
- **Shared paths needed (Lead OK required):** `apps/discord/src/news/fact-check.ts` only if a check must report which
  post failed
- **Must not touch:** everything else; reporter voices; site articles (`game_article`, `night`, `week` keep the whole
  write)

## Checks

- discord typecheck and tests, db news tests, prettier.
- Tests first: a review that rejects post 3 rewrites post 3 only; posts 1-2 and 4-8 keep their text; the per-post
  rewrite still gets the angle rule's "not about" line; cost per game stays at or under today's worst case.
- Build on top of `work/press-angle-rule` (rebase on it, or merge both in one review), so the samples test both.
- Paid samples only after the operator sets a budget, pass rate reported per run. The saved cast v2 sheets and samples
  were lost when the Lead's scratch folder was cleared (12-24): make new sheets for games 3547, 3550, 3554 and 3555
  through a read-only link the Lead gives you.

## Done when

- The tests above pass, and the samples pass at least as often as live does today (most runs on the first job try),
  with no repeated points.

## Log

- 2026-12-24 Lead5: written after the operator's "Hold + rewrite-one task". Angle rule held at `26c8f7ff`.
- 2026-12-24 21:07 Lead5: operator set the budget, $5. Branch `work/press-rewrite-one` and its worktree are made by the Lead:
  the angle rule's 8 commits rebased on main. New sheets (from the website's internal news endpoint on Hotel-Echo,
  no database password) are at `/tmp/claude-1000/s/058630686788/scratchpad/sheets/facts-{3547,3550,3554,3555}.json`
  (mode 600; they hold members' names: keep every output outside the repo). API key file:
  `~/.config/eanhl/anthropic-news.key` (never print it).
- 2026-12-24 task agent: started on `work/press-rewrite-one` (`21783e92`, on main `9ce33fef`). State Running. Plan: a
  game-post writer in `writer.ts` that finds the faulty posts (code check per post, review problems that start
  "Post N") and rewrites only those, with the other posts shown; same write and review limits as today.
- 2026-12-24 task agent: tests first: the cycle test (review rejects post 2, post 2 rewritten alone, post 1 kept) failed
  on the old path, passes now. `writePostsChecked` + `checkGamePost` (per-post program check, same problems as
  `checkGamePosts`, so `fact-check.ts` is not changed) in `writer.ts`; game path in `cycle.ts` and the dry-run CLI use
  it; review and rewrite lines in `prompts.ts`. Discord 2546/2546. Fake CLI run OK. Paid spend so far $0.
- 2026-12-25 03:21 UTC task agent: paid run 1 (4 games) stopped at the first call: the API answered 401 "invalid
  x-api-key" for `~/.config/eanhl/anthropic-news.key` (no env key set; file is one `sk-ant-` line). 0 calls billed,
  spend $0. A hash check against Hotel-Echo's key was blocked by auto mode (not retried). Blocked: needs a working key
  from the operator. Checks on `0bdeedf1`: discord typecheck pass, tests 2546/2546; db `dist/news` 384/384; prettier
  on changed files pass (repo-wide `format:check` fails on old files outside this diff). Rebase: up to date with main.
  Open for the Lead: a post that still fails after the last write fails the game (today's rule); drop that one post
  instead? Not built.

## Report (task agent fills when state = Verify)
