# Task: Worker skips an opponent club whose clubs/info keeps failing (H1)

- **State:** Ready
- **Lane:** Worker
- **Risk:** low (opponent names and logos only; match ingest untouched)
- **Slug:** opponent-info-backoff (branch `work/opponent-info-backoff`, worktree `.claude/worktrees/opponent-info-backoff`)
- **Operator approval:** 2026-12-14 ("next HE fixes approved"; plan `docs/planning/2026-12-14-hotel-echo-checkup.md` H1)
- **Operator gate before merge:** no
- **Needs a deploy:** yes: `worker` (operator OK given with the H fixes)

## Goal and visible result

EA answers 500 for `clubs/info` of opponent club 7641 every pass: 288 warning lines a day in the worker log, which hide
real errors. After 4 failed attempts for a club, the worker does not ask EA for that club again for 24 hours (in
memory; a restart may ask once more). It logs one line when it starts to skip a club, not one per pass. Clubs that
answer are unchanged. Match ingest, its retries and its timing do not change.

## Paths

- **May edit:** `apps/worker/src/ingest-opponents.ts`, a test next to it (new or existing), this task file.
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** `packages/ea-client`, match ingest, everything else.

## Checks

- **Checks (guide section 6):** `pnpm --filter @eanhl/worker typecheck`, the worker tests, prettier on changed files.
- **Evidence:** a unit test: a club that fails is skipped for 24 h (fake clock), then asked again; a good club is
  asked every time; one "skipping" log line per club per skip window.

## Done when (written before the work starts)

- **Done when:** a failing club is asked at most once per 24 h after its failure; checks green.
- **Not done if:** match ingest changes; a good club is skipped.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-14 Lead4: written.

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
