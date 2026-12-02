# Task: Season 2 wrap: preview, retrospective and reporter awards

Source: `docs/planning/2026-12-01-chatgpt-pack-review.md` (ideas R98, R99).

- **State:** Proposed
- **Lane:** Discord (`apps/discord/src/news/`)
- **Risk:** medium (public bot text that names players)
- **Slug:** press-season2-wrap (branch `work/press-season2-wrap`, worktree `.claude/worktrees/press-season2-wrap`)
- **Operator approval:** pending (ask first whether he wants awards: they name players)
- **Operator gate before merge:** yes (dry-run drafts, nothing posted)
- **Needs a deploy:** yes: `news` (always the operator's OK)

**Deadline:** must run before 2027-01-14, when season 2 ends (`docs/decisions.md`, 2026-11-29; club_seasons 27).

## Goal and visible result

Players like trophies. Near the end of the 70-day club season the desk publishes a small set of articles:

1. **Season-2 retrospective (R98):** one article that looks back on the season. A short preview of
   the closing stretch may come with it. Numbers only from the sheet.
2. **Reporter awards (R99):** each reporter gives one award in his own voice. The bible's examples: Gord's
   Player of the Season, Talia's Most Underrated, Mara's Statistical Standout, Lyle's Championship Standard.
   Pick the awards that the data can support (a plain rule for each, written down). One article each.
3. **Prediction results (R98, optional):** only if a simple form of Wire predictions exists by then
   (R58, see "Later" in the review). Otherwise skip. Never score Father Rink's cryptic lines or a joke.

## Rules

- Awards name players, so they obey press levels: only players with press level "full" win or are
  named in an award. "Go easy" and "Leave me out" players are not named.
- No unsupported comparison: compare only like with like (same position and mode; see
  `docs/tasks/2026-12-01-press-same-position-compare.md`).
- No wrong number: every figure is on the sheet. No "overpaid" or "underpaid" and no salary mocking (rule 41).
- Cost: a few articles. Stay far below the extras stop at 80% of the $100 cap.

## Paths

- **May edit:** `apps/discord/src/news/` (a new season-wrap kind and its prompt), their tests, this task file.
- **Shared paths needed (Lead OK required):** `packages/db/src/news/` if a query for award data is needed.
- **Must not touch:** everything else.

## Checks

- **Checks:** `pnpm --filter @eanhl/db build` (if db changed); discord typecheck and tests; prettier on changed files.
- **Evidence:** dry-run drafts of the retrospective and each award on the real season-2 data.

## Done when (written before the work starts)

- **Done when:** the dry-run drafts exist, every number is on the sheet, each award has a written rule and
  a winner who has press level "full", and the operator has read the drafts. Reason: awards are public and
  name players.
- **Not done if:** a "Go easy" or "Leave me out" player is named; an award compares across positions or
  modes; the task is not ready to deploy before 2027-01-14.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed (does he want awards?); a live write, deploy or anything
irreversible comes next.

## Log

Newest last. One line each: date, what was done, result. End with `Resume: <the next step>` (keep
only the latest Resume line).

- 2026-12-01: task written from the ChatGPT pack review (Lead3 request). Not on the board yet. Operator
  approval pending.
  Resume: the Lead asks the operator whether he wants awards, then puts it on the board with a start date
  early enough to deploy before 2027-01-14.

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
- 2026-12-02 17:36 Lead3: operator: no awards in this task ("the awards are jan 11th, annual"). Scope: preview and look back only.
