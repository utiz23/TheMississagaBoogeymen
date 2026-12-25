# Task: No send-down warning in a player's first 10 games after a long absence

- **State:** Parked 2026-12-14 (premise wrong: Joey's last 10 games are his own, 12-12/13; his long return is game 3493 on 12-08, outside the window). Code kept on `work/send-down-absence` (`c38b82f8`), not merged
- **Lane:** Discord (front office) + Queries (read-only)
- **Risk:** medium (public lines about real teammates)
- **Slug:** send-down-absence (branch `work/send-down-absence`, worktree `.claude/worktrees/send-down-absence`)
- **Operator approval:** pending (Lead proposal 2026-12-14 after the first live warning)
- **Operator gate before merge:** yes (the rule in one sentence)
- **Needs a deploy:** yes: `frontoffice` (operator OK)

## Why

The first live warning (2026-12-14 06:51, #chel) went to JoeyFlopfish: "12 points in his last 10 games, norm 1.7".
8 of those 10 games (3413-3420, 11-07/08) were the operator playing on Joey's account; Joey had just returned from a
long absence (his return was a "Big" game). The rule read a window that crossed an absence.

## Goal and visible result

The send-down warning skips a player while any of his last 10 counted games is within his first 10 counted games
after a long absence, using the SAME absence rule the big-return feature uses (task
`docs/tasks/2026-12-06-press-big-return.md`: back after 20+ counted club games and 21+ nights). Find and reuse that
rule's code; do not write a second definition. Narrow and additive: nothing else in the trigger changes.

## Paths

- **May edit:** `apps/discord/src/front-office/send-down.ts`, `apps/discord/src/front-office/send-down.test.ts`,
  `packages/db/src/queries/front-office.ts` and `front-office-goals.ts` (+ their `__tests__`) only if the absence
  data must be read there, this task file.
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** the 4 lines, the other trigger rules, everything else.

## Checks

- **Checks (guide section 6):** db build + the front-office query tests (run those files explicitly), discord
  typecheck + test, prettier.
- **Evidence:** tests: a player with a long absence inside his last-10 window is skipped; the same player 10 games
  after the return is eligible; a player with no absence is unchanged. A read-only check on live: list who would be
  warned now (expected: nobody new, Joey skipped). Put the output in the Report.

## Done when (written before the work starts)

- **Done when:** the Joey case is skipped by the rule and by the read-only check; checks green.
- **Not done if:** any other trigger rule changes.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-14 Lead4: written.
- 2026-12-14 Lead4: checked Joey's last 10 on live (read-only): 3510-3520, all 12-12/13, 12 points. The Lead's claim (8 of 10 were the operator's games) was wrong. Parked; nothing to fix.
- 2026-12-25 Lead5: operator "delete the old branches". `work/send-down-absence` deleted; its commits are kept in the git bundle `_local/branch-archive/2026-12-25-old-branches.bundle` on the main PC (restore: `git fetch _local/branch-archive/2026-12-25-old-branches.bundle work/send-down-absence:work/send-down-absence`).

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
- **Verdict:** pass | fail | pass with notes
