# Task: Reporters compare a player only with the same position and the same mode

- **State:** Proposed
- **Lane:** Discord (`apps/discord/src/news/`, `apps/discord/src/press/`)
- **Risk:** low-medium (prompt text and one review rule of public bots; no data change)
- **Slug:** same-position-compare (branch `work/same-position-compare`, worktree `.claude/worktrees/same-position-compare`)
- **Operator approval:** pending (from the character bible v2 rule "separate game modes, positions and shortened/full-length games", 2026-12-01)
- **Operator gate before merge:** no
- **Needs a deploy:** yes: `news`, then `press`; the Lead raises `NEWS_RULES_VERSION` at merge. Always the operator's OK.

## Goal and visible result

On 2026-11-28 Gord Pettibone called silkyjoker85 (a defenceman) "overrated" against a forward's
points per game (1.3 against 2.5, both 6s). Position is on the sheet (`games[].players[].position`), but
no rule stops a comparison across positions. After this task, a writer compares a player's numbers only
with players of the same position (F, D or G) and the same mode (3s or 6s). When a writer compares
across positions anyway, the second check rejects the text.

## Paths

- **May edit:** `apps/discord/src/news/prompts.ts` (the writer rules and the second-check rules),
  `apps/discord/src/press/asker.ts`, `apps/discord/src/press/interview-asker.ts`, the reply and
  addressed-message prompts only if they carry their own copy of the rules, their tests, this task file.
- **Shared paths needed (Lead OK required):** none expected. If the sheet lacks position for a season or
  career comparison, stop and report (do not add it to the sheet in this task).
- **Must not touch:** everything else.

## Checks

- **Checks:** discord typecheck and tests (`apps/discord`); prettier on changed files.
- **Evidence:** dry-run of the 2026-11-28 game night: the Pettibone post (or its replacement) makes no
  cross-position comparison. One made-up text "D X is overrated next to forward Y's 2.5 points a game" sent
  to the second check is rejected.

## Done when (written before the work starts)

- **Done when:** the writer, scrum and interview rules say "compare only within the same position and
  mode", a test pins that text, and the second check names a cross-position comparison as a reason to
  reject.
- **Not done if:** the rule bans all comparisons, or it blocks a club total (team points, team shots) that
  is not a player-against-player comparison.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

Newest last. One line each: date, what was done, result. End with `Resume: <the next step>` (keep
only the latest Resume line).

- 2026-12-01: task written from the ChatGPT handoff review (non-Lead chat). Not on the board yet.
  Resume: the Lead puts it on the board and assigns a task agent.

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
